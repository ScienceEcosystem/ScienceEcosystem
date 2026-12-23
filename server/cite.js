// server/cite.js — the one citation engine for the whole site.
//
// Every formatted citation (paper page, search/profile/journal cards, the
// library, the MCP se_cite tool) is rendered here by citeproc-js — the same
// CSL processor and style files Zotero uses — from CSL-JSON items. This
// replaced the hand-written per-style formatters that used to live in
// scripts/components.js and scripts/library-page.js (two disagreeing copies
// of each style, see CLAUDE.md 2026-12-08).
//
// Items arrive as CSL-JSON built by the client (scripts/cite.js) from
// whatever data it has — OpenAlex for cards, the user's own edited metadata
// for library items. A spec can ask for Crossref's record to be used instead
// ({doi, prefer:"crossref"}), which has structured names ("van Bijsterveldt"
// as a family name) and publisher-deposited volume/issue/pages.

import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import CSL from "citeproc";
import { crossrefFetch } from "./crossref.js";
import { BoundedCache } from "./memcache.js";
import { safeFetch } from "./safe-fetch.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSL_DIR = path.join(__dirname, "../assets/csl");

export const BUNDLED_STYLES = {
  apa: "apa",
  mla: "modern-language-association",
  chicago: "chicago-author-date",
  harvard: "harvard-cite-them-right",
  vancouver: "vancouver",
  ieee: "ieee",
  nature: "nature",
};

const LOCALE = fs.readFileSync(path.join(CSL_DIR, "locales/locales-en-US.xml"), "utf8");
const STYLE_CACHE = new BoundedCache({ name: "csl-style", maxEntries: 100, maxBytes: 8 * 1024 * 1024 });    // style key or URL -> style XML
const CROSSREF_CACHE = new BoundedCache({ name: "crossref", maxEntries: 3000, maxBytes: 8 * 1024 * 1024 }); // doi -> { value, expiresAt }
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 2000;           // a whole library view
const MAX_CROSSREF_LOOKUPS = 50;  // beyond this, specs fall back to the CSL they were sent with

export class CiteError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function normalizeDoi(raw) {
  return String(raw || "").trim()
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .trim();
}

async function getStyle(styleParam) {
  const bundled = BUNDLED_STYLES[styleParam];
  if (bundled) {
    if (!STYLE_CACHE.has(bundled)) {
      STYLE_CACHE.set(bundled, fs.readFileSync(path.join(CSL_DIR, `styles/${bundled}.csl`), "utf8"));
    }
    return STYLE_CACHE.get(bundled);
  }
  // Any of Zotero's ~9000 styles, pasted as a zotero.org/styles/<id> or raw
  // .csl URL. Only hand citeproc something that actually looks like a style.
  if (!/^https?:\/\//i.test(styleParam)) return null;
  if (STYLE_CACHE.has(styleParam)) return STYLE_CACHE.get(styleParam);
  const text = await fetchStyleXml(styleParam);
  if (!text) return null;
  const resolved = await resolveDependentStyle(text);
  if (!resolved) return null;
  STYLE_CACHE.set(styleParam, resolved);
  return resolved;
}

async function fetchStyleXml(styleUrl) {
  const url = styleUrl.includes("zotero.org/styles/")
    ? `https://www.zotero.org/styles/${styleUrl.split("zotero.org/styles/")[1].split(/[?#]/)[0]}`
    : styleUrl;
  // No custom Accept header — zotero.org returns 406 for the CSL media type.
  const r = await safeFetch(url, {
    headers: { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" },
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const text = await r.text();
  if (!text.includes("<style") || text.length > 2_000_000) return null;
  return text;
}

// Most journal styles in Zotero's repository (~8,000 of ~10,000) are
// "dependent" styles: an <info> block naming the journal plus a link to the
// independent style that holds the actual formatting rules. citeproc can't
// render one of those on its own — Zotero itself swaps in the parent. Do
// the same: follow rel="independent-parent" (one level; parents are always
// independent) and keep the dependent's default-locale if it sets one.
export async function resolveDependentStyle(xml) {
  if (/<citation[\s>]/.test(xml)) return xml;
  const m = xml.match(/<link[^>]*href="([^"]+)"[^>]*rel="independent-parent"/)
    || xml.match(/<link[^>]*rel="independent-parent"[^>]*href="([^"]+)"/);
  if (!m) return null;
  const parentUrl = m[1].replace(/^http:\/\//, "https://");
  if (!/^https:\/\/www\.zotero\.org\/styles\/[a-z0-9-]+$/.test(parentUrl)) return null;
  let parent = STYLE_CACHE.get(parentUrl) || await fetchStyleXml(parentUrl);
  if (!parent || !/<citation[\s>]/.test(parent)) return null;
  STYLE_CACHE.set(parentUrl, parent);
  const locale = (xml.match(/<style[^>]*default-locale="([^"]+)"/) || [])[1];
  if (locale) {
    parent = /<style[^>]*default-locale="/.test(parent)
      ? parent.replace(/(<style[^>]*default-locale=")[^"]+"/, `$1${locale}"`)
      : parent.replace(/<style\b/, `<style default-locale="${locale}"`);
  }
  return parent;
}

// Crossref's CSL-JSON uses Crossref work types ("journal-article"), not CSL
// types ("article-journal"). citeproc treats an unknown type as a generic
// item — that's what made APA print "In Journal (Vol. 26, Issue 6, ...)" and
// Chicago/Harvard drop volume and pages entirely.
const CROSSREF_TYPES = {
  "journal-article": "article-journal",
  "book-chapter": "chapter",
  "book-section": "chapter",
  "book-part": "chapter",
  "proceedings-article": "paper-conference",
  "posted-content": "article",
  "dissertation": "thesis",
  "report": "report",
  "report-component": "report",
  "book": "book",
  "monograph": "book",
  "edited-book": "book",
  "reference-book": "book",
  "book-set": "book",
  "book-series": "book",
  "reference-entry": "entry-encyclopedia",
  "dataset": "dataset",
  "standard": "standard",
  "peer-review": "review",
  "component": "article",
  "journal": "periodical",
  "journal-issue": "periodical",
  "other": "document",
};

const CSL_TYPES = new Set([
  "article", "article-journal", "article-magazine", "article-newspaper", "bill", "book",
  "broadcast", "chapter", "classic", "collection", "dataset", "document", "entry",
  "entry-dictionary", "entry-encyclopedia", "event", "figure", "graphic", "hearing",
  "interview", "legal_case", "legislation", "manuscript", "map", "motion_picture",
  "musical_score", "pamphlet", "paper-conference", "patent", "performance", "periodical",
  "personal_communication", "post", "post-weblog", "regulation", "report", "review",
  "review-book", "software", "song", "speech", "standard", "thesis", "treaty", "webpage",
]);

// Only the variables a bibliography can print. Everything else Crossref
// sends (references, funders, licences, "source": "Crossref" — which MLA
// printed as a database name) is dropped.
const STRING_FIELDS = [
  "title", "container-title", "collection-title", "volume", "issue", "page", "number",
  "edition", "publisher", "publisher-place", "event-title", "event-place", "genre",
  "DOI", "URL", "ISBN", "ISSN", "archive", "medium", "note",
  // Zotero-style library fields (scripts/item-schema.js)
  "collection-number", "number-of-pages", "number-of-volumes", "section", "authority",
  "version", "dimensions", "scale", "status", "chapter-number", "references",
  "archive_location", "call-number",
];
// Kept only from the user's own metadata, never from Crossref: Crossref sends
// "language": "en" and "container-title-short" for every record (styles that
// use the short form would switch silently), and "source": "Crossref".
const USER_ONLY_FIELDS = ["language", "title-short", "container-title-short", "source"];
const NAME_FIELDS = ["author", "editor", "translator", "collection-editor", "container-author", "recipient", "interviewer"];
const DATE_FIELDS = ["issued", "accessed", "submitted"];

// citeproc understands a few inline tags in titles; Crossref titles can
// carry others (<scp>, MathML, JATS) that would otherwise print literally.
function cleanMarkup(s) {
  return String(s)
    .replace(/<(?!\/?(i|b|sup|sub)>)[^>]*>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanName(n) {
  if (!n || typeof n !== "object") return null;
  const out = {};
  for (const k of ["family", "given", "literal", "non-dropping-particle", "dropping-particle", "suffix"]) {
    if (n[k]) out[k] = String(n[k]).trim();
  }
  if (!out.family && !out.literal) return out.given ? { literal: out.given } : null;
  return out;
}

function cleanDate(d) {
  const parts = d && Array.isArray(d["date-parts"]) && d["date-parts"][0];
  if (!Array.isArray(parts) || !parts.length || !parts[0]) {
    return d && d.literal ? { literal: String(d.literal) } : null;
  }
  return { "date-parts": [parts.slice(0, 3).map(Number).filter(Number.isFinite)] };
}

// Turns any CSL-ish object (client-built or Crossref) into a clean item.
export function sanitizeCsl(raw, opts = {}) {
  if (!raw || typeof raw !== "object") return null;
  const type = CROSSREF_TYPES[raw.type] || (CSL_TYPES.has(raw.type) ? raw.type : "document");
  const it = { type };
  for (const k of opts.user ? STRING_FIELDS.concat(USER_ONLY_FIELDS) : STRING_FIELDS) {
    let v = raw[k];
    if (Array.isArray(v)) v = v[0];
    if (v === null || v === undefined || v === "") continue;
    v = cleanMarkup(v);
    if (v) it[k] = v.slice(0, 2000);
  }
  for (const k of NAME_FIELDS) {
    if (!Array.isArray(raw[k])) continue;
    const names = raw[k].map(cleanName).filter(Boolean).slice(0, 500);
    if (names.length) it[k] = names;
  }
  for (const k of DATE_FIELDS) {
    const d = raw[k] && cleanDate(raw[k]);
    if (d) it[k] = d;
  }
  if (it.DOI) {
    it.DOI = normalizeDoi(it.DOI);
    // Styles print both, and Vancouver labels a URL "[Internet] … Available
    // from:" — for a DOI'd work the DOI is the link.
    delete it.URL;
  }
  return it;
}

export async function crossrefCsl(doi) {
  const key = normalizeDoi(doi).toLowerCase();
  if (!key) return null;
  const cached = CROSSREF_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let value = null;
  try {
    const r = await crossrefFetch(
      `https://api.crossref.org/works/${encodeURIComponent(key)}/transform/application/vnd.citationstyles.csl+json`,
      { timeoutMs: 8000 }
    );
    if (r.ok) {
      const raw = await r.json();
      if (Array.isArray(raw.subtitle) && raw.subtitle[0] && raw.title) {
        const title = Array.isArray(raw.title) ? raw.title[0] : raw.title;
        raw.title = `${title}: ${raw.subtitle[0]}`;
      }
      // "issued" is the earliest of online/print. For a journal article the
      // print date is the one that matches the volume and issue.
      if (raw.type === "journal-article" && raw["published-print"]) raw.issued = raw["published-print"];
      value = sanitizeCsl(raw);
    }
  } catch { /* network/timeout: caller falls back to the CSL it was given */ }
  // Cache misses too (shorter), so a DOI Crossref doesn't know isn't re-asked on every open.
  CROSSREF_CACHE.set(key, { value, expiresAt: Date.now() + (value ? TTL_MS : 60 * 60 * 1000) });
  return value;
}

// Keys "fill" may add from Crossref — bibliographic details only; the
// title, authors, year and type stay exactly as the user has them.
const FILL_KEYS = ["volume", "issue", "page", "ISSN", "ISBN", "container-title"];
// Books and chapters also take publisher, place, series, edition, editors
const FILL_KEYS_BOOKISH = FILL_KEYS.concat(["publisher", "publisher-place", "collection-title", "edition", "editor"]);
const BOOKISH = new Set(["book", "chapter", "paper-conference", "entry-encyclopedia", "entry-dictionary"]);
const FILL_TYPES = new Set(["article-journal", ...BOOKISH]);
function needsFill(csl) {
  if (!csl || !FILL_TYPES.has(csl.type)) return false;
  if (csl.type === "article-journal") return !csl.volume || !csl.page || !csl["container-title"];
  if (csl.type === "book") return !csl.publisher || !csl["publisher-place"] || !csl.ISBN;
  return !csl.page || !csl["container-title"] || !csl.publisher || !csl["publisher-place"];
}
function fillMissing(given, ref) {
  if (!ref) return given;
  const out = { ...given };
  for (const k of BOOKISH.has(given.type) ? FILL_KEYS_BOOKISH : FILL_KEYS) {
    // Crossref's book records hold the series in container-title
    if (given.type === "book" && k === "container-title") continue;
    const cur = out[k], val = ref[k];
    const empty = cur == null || (Array.isArray(cur) ? !cur.length : String(cur).trim() === "");
    const has = val != null && (Array.isArray(val) ? val.length > 0 : String(val).trim() !== "");
    if (empty && has) out[k] = val;
  }
  return out;
}

// specs: [{ csl, doi?, prefer?: "crossref" | "given" | "fill" }]
//   crossref — Crossref's record replaces the given CSL (paper pages, search)
//   given    — the given CSL as is
//   fill     — the given CSL, with missing volume/issue/pages/ISSN/journal
//              taken from Crossref (library items: the user's own metadata
//              wins, but an export is never short of details Crossref has)
export async function resolveItems(specs) {
  let lookups = 0;
  const jobs = specs.map((spec) => {
    const given = sanitizeCsl(spec && spec.csl, { user: true });
    const doi = normalizeDoi((spec && spec.doi) || (given && given.DOI));
    const prefer = spec && spec.prefer;
    if (doi && lookups < MAX_CROSSREF_LOOKUPS && (prefer === "crossref" || (prefer === "fill" && needsFill(given)))) {
      lookups++;
      return { given, doi, fill: prefer === "fill" };
    }
    return { given };
  });
  // Small concurrency pool so a multi-item request doesn't burst Crossref.
  const out = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i];
      if (job.fill) out[i] = fillMissing(job.given, await crossrefCsl(job.doi));
      else out[i] = (job.doi && await crossrefCsl(job.doi)) || job.given;
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, worker));
  return out.filter(Boolean);
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function entryToText(html) {
  return decodeEntities(
    html
      .replace(/<\/div>\s*<div class="csl-right-inline">/g, " ")
      .replace(/<[^>]+>/g, "")
  ).replace(/\s+/g, " ").trim();
}

// Returns entries in the style's own bibliography order (alphabetical for
// author-date styles, input order for numbered ones).
export async function renderBibliography(items, style) {
  const xml = await getStyle(style);
  if (!xml) throw new CiteError(404, "Unknown or unreachable citation style");
  if (!items.length) return { entries: [], html: "", text: "" };
  const byId = new Map(items.map((it, i) => {
    const copy = { ...it, id: `ITEM-${i + 1}` };
    // A journal's publisher isn't part of a journal-article reference; MLA's
    // style file prints it whenever it's present ("…, Wiley, June 2017").
    if (copy.type === "article-journal") delete copy.publisher;
    return [copy.id, copy];
  }));
  let bib;
  try {
    const engine = new CSL.Engine({
      retrieveLocale: () => LOCALE,
      retrieveItem: (id) => byId.get(id),
    }, xml);
    engine.updateItems([...byId.keys()]);
    bib = engine.makeBibliography();
  } catch (e) {
    console.error("citeproc render error:", e);
    throw new CiteError(422, "This style could not be rendered");
  }
  if (!bib) throw new CiteError(422, "This style has no bibliography format");
  const single = bib[1].length === 1;
  const entries = bib[1].map((raw) => {
    // A single citation shouldn't carry a "1." / "[1]" list number.
    const html = (single ? raw.replace(/<div class="csl-left-margin">[\s\S]*?<\/div>/, "") : raw).trim();
    return { html, text: entryToText(html) };
  });
  return {
    entries,
    html: entries.map((e) => e.html).join("\n"),
    text: entries.map((e) => e.text).join("\n"),
  };
}

// Convenience for single-DOI callers (MCP se_cite).
export async function citeDoi(doi, style = "apa") {
  const [item] = await resolveItems([{ doi, prefer: "crossref", csl: { type: "document", DOI: doi } }]);
  if (!item || !item.title) throw new CiteError(404, "No metadata found for this DOI");
  return renderBibliography([item], style);
}

// POST /api/cite  { items: [{csl, doi?, prefer?}], style? }
//   -> { items: resolved CSL-JSON, entries?, html?, text? }
// Without a style it only resolves (used for BibTeX/RIS export).
const router = express.Router();
router.post("/api/cite", async (req, res) => {
  const specs = req.body && req.body.items;
  if (!Array.isArray(specs) || !specs.length) return res.status(400).json({ error: "items required" });
  if (specs.length > MAX_ITEMS) return res.status(413).json({ error: `At most ${MAX_ITEMS} items per request` });
  try {
    const items = await resolveItems(specs);
    const style = req.body.style ? String(req.body.style).slice(0, 500) : null;
    if (!style) return res.json({ items });
    const rendered = await renderBibliography(items, style);
    res.json({ items, style, ...rendered });
  } catch (e) {
    if (e instanceof CiteError) return res.status(e.status).json({ error: e.message });
    console.error("POST /api/cite failed:", e);
    res.status(500).json({ error: "Failed to render citation" });
  }
});

export default router;
