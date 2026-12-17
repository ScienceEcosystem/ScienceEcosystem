// server/refcheck.js — the reference list checker (reference-checker.html).
//
// POST /api/references/check { refs: ["Beechie, T.J., … 2010. Process-based …", …] }
//   -> { results: [{ status, reason, source, match?, spec?, retracted? }] }
//
// Each pasted reference is matched to a real record:
//   1. A DOI in the text is looked up directly (Crossref, then OpenAlex for
//      DataCite DOIs such as Zenodo). If the record's title doesn't appear in
//      the reference, the DOI is flagged as pointing to a different work — a
//      common sign of an AI-written or copy-pasted reference.
//   2. Otherwise Crossref's query.bibliographic (built for exactly this) is
//      asked, with the same acceptance rules as the search bar's citation
//      matching (scripts/search.js matchCitationDoi / citationDetailsMatch).
//   3. Still nothing: OpenAlex title search, which also covers many books,
//      theses and reports without a DOI.
// Statuses: "found" (confident match), "check" (a close but imperfect match,
// or a DOI/title mismatch), "notfound". "notfound" means "not in Crossref or
// OpenAlex" — the page explains that books and grey literature are often
// missing; it never claims a reference is fake.
//
// Nothing is stored except a 24h in-memory cache of answers per reference.

import express from "express";
import { sanitizeCsl } from "./cite.js";
import { crossrefFetch } from "./crossref.js";
import { BoundedCache } from "./memcache.js";

const MAILTO = process.env.OPENALEX_MAILTO || "info@scienceecosystem.org";
const OPENALEX = process.env.OPENALEX_BASE || "https://api.openalex.org";
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY || "";
const MAX_REFS = 10;            // per request — the page sends batches
const MAX_REF_LENGTH = 2000;
const TIMEOUT_MS = 10000;
const CACHE = new BoundedCache({ name: "refcheck", maxEntries: 3000, maxBytes: 4 * 1024 * 1024 });
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 5000;

const CROSSREF_SELECT = [
  "DOI", "title", "subtitle", "author", "editor", "issued", "published-print", "container-title",
  "volume", "issue", "page", "type", "score", "publisher", "ISBN", "updated-by",
].join(",");
const OPENALEX_SELECT = "id,doi,display_name,publication_year,authorships,primary_location,biblio,type";

const STOP = new Set(["the", "and", "for", "from", "with", "into", "onto", "that", "this", "its", "are", "was", "were", "has", "have", "not", "but", "between", "within"]);

function words(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/<[^>]+>/g, " ").toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}
// Share of the record's title words that appear in the pasted reference.
function titleOverlap(title, refWordSet) {
  const w = words(title);
  if (!w.length) return 0;
  return w.filter((x) => refWordSet.has(x)).length / w.length;
}
function yearsIn(s) {
  return (String(s).match(/\b(1[5-9]\d{2}|20\d{2})\b/g) || []).map(Number);
}
function first(v) { return Array.isArray(v) ? v[0] : v; }
function crossrefYears(item) {
  return [item.issued, item["published-print"]]
    .map((d) => d?.["date-parts"]?.[0]?.[0]).filter(Boolean).map(Number);
}
function yearOk(candidateYears, refYears) {
  if (!refYears.length || !candidateYears.length) return true;
  return candidateYears.some((y) => refYears.some((r) => Math.abs(r - y) <= 1));
}

export function extractDoi(s) {
  const m = String(s).match(/10\.\d{4,9}\/[^\s"<>]+/i);
  return m ? m[0].replace(/[.,;:)\]]+$/, "") : "";
}

// Same rule as the search bar: first author's surname + year + volume +
// first page all in the text is as good as a title match.
function detailsMatch(item, ref, refWordSet) {
  const surname = words(item.author?.[0]?.family);
  const volume = String(item.volume || "").trim();
  const firstPage = String(item.page || "").split(/[-–]/)[0].trim();
  const years = crossrefYears(item).map(String);
  if (!surname.length || !/^\d+$/.test(volume) || !/^\d+$/.test(firstPage) || !years.length) return false;
  const nums = new Set(String(ref).match(/\d+/g) || []);
  return surname.every((w) => refWordSet.has(w)) && years.some((y) => nums.has(y)) && nums.has(volume) && nums.has(firstPage);
}

// The title most likely to be in a reference: "(2010). Title. Journal" or
// "Author. 2010. Title. Journal" (as the search bar), else the longest
// sentence-like segment (Vancouver: "Smith J, Doe A. Title. Journal. 2010;").
function probableTitle(ref) {
  const str = String(ref).replace(/10\.\d{4,9}\/\S+/g, "").replace(/https?:\/\/\S+/g, "").trim();
  const m = str.match(/\((?:1[5-9]|20)\d{2}[a-z]?\)\.?\s*(.+)/) || str.match(/(?:^|[\s.,])(?:1[5-9]|20)\d{2}[a-z]?\.\s+(.+)/);
  if (m) {
    const rest = m[1].trim();
    const t = (rest.match(/^(.{15,}?)[.?!]\s/) || [null, rest.replace(/\.+$/, "")])[1].trim();
    if (t.length >= 10) return t;
  }
  const segs = str.split(/(?<=[.?!])\s+/).map((x) => x.replace(/[.?!]+$/, "").trim())
    .filter((x) => x.split(/\s+/).length >= 4 && (x.match(/\d/g) || []).length < 6);
  segs.sort((a, b) => b.length - a.length);
  return segs[0] || "";
}

async function getJson(url) {
  const r = /^https:\/\/api\.crossref\.org\//.test(url)
    ? await crossrefFetch(url, { timeoutMs: TIMEOUT_MS })
    : await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

// Some publishers deposit names in capitals ("LODGE") — they'd print that
// way in every citation style and in the BibTeX key.
function fixCaps(s, minRun = 2) {
  if (!s || s !== s.toUpperCase() || !new RegExp(`[A-Z]{${minRun}}`).test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s'’\-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
}
function crossrefToCsl(item) {
  const raw = { ...item };
  for (const k of ["author", "editor"]) {
    if (Array.isArray(raw[k])) raw[k] = raw[k].map((n) => ({ ...n, family: fixCaps(n.family), given: fixCaps(n.given, 3) }));
  }
  const title = first(raw.title);
  const sub = first(raw.subtitle);
  if (title && sub) raw.title = `${title}: ${sub}`;
  if (raw.type === "journal-article" && raw["published-print"]) raw.issued = raw["published-print"];
  return sanitizeCsl(raw);
}
function crossrefMatch(item) {
  const csl = crossrefToCsl(item);
  return {
    match: {
      doi: item.DOI,
      title: csl?.title || first(item.title) || "",
      authors: (csl?.author || []).map((a) => a.family ? [a.given, a.family].filter(Boolean).join(" ") : a.literal).filter(Boolean),
      year: crossrefYears(item)[0] || null,
      container: csl?.["container-title"] || "",
      volume: item.volume || "", issue: item.issue || "", page: item.page || "",
      type: item.type || "",
    },
    spec: csl ? { csl, doi: item.DOI, prefer: "given" } : null,
    retracted: (item["updated-by"] || []).some((u) => /retraction/i.test(u.type || "")),
  };
}
function openalexMatch(work) {
  const doi = work.doi ? String(work.doi).replace(/^https?:\/\/doi\.org\//i, "") : "";
  return {
    match: {
      doi, openalex: String(work.id || "").split("/").pop(),
      title: work.display_name || "",
      authors: (work.authorships || []).map((a) => a?.author?.display_name).filter(Boolean),
      year: work.publication_year || null,
      container: work.primary_location?.source?.display_name || "",
      volume: work.biblio?.volume || "", issue: work.biblio?.issue || "",
      page: [work.biblio?.first_page, work.biblio?.last_page].filter(Boolean).join("-"),
      type: work.type || "",
    },
    openalexWork: work, // the page builds the citation with SE.cite.fromOpenAlex
  };
}

async function openalexByDoi(doi) {
  const qs = new URLSearchParams({ select: OPENALEX_SELECT, mailto: MAILTO });
  if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
  return getJson(`${OPENALEX}/works/doi:${encodeURIComponent(doi)}?${qs}`);
}

async function checkByDoi(ref, doi, refWordSet) {
  let rec = null;
  const cr = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`).catch(() => undefined);
  if (cr && cr.message) rec = { kind: "crossref", item: cr.message };
  else {
    const oa = await openalexByDoi(doi).catch(() => undefined);
    if (oa) rec = { kind: "openalex", work: oa };
    else if (cr === undefined && oa === undefined) throw new Error("lookup failed");
  }
  if (!rec) {
    return { status: "notfound", source: "doi", reason: `The DOI ${doi} doesn't exist in Crossref or OpenAlex.` };
  }
  const out = rec.kind === "crossref" ? crossrefMatch(rec.item) : openalexMatch(rec.work);
  // A reference that is little more than the DOI can't disagree with it.
  const rest = String(ref).replace(/10\.\d{4,9}\/\S+/gi, "").replace(/https?:\/\/\S+/g, "").replace(/\bdoi:?/gi, "");
  if (words(rest).length < 4) return { status: "found", source: "doi", reason: "DOI resolves.", ...out };
  const overlap = titleOverlap(out.match.title, refWordSet);
  if (overlap >= 0.6) return { status: "found", source: "doi", reason: "DOI resolves and matches the title.", ...out };
  return { status: "check", source: "doi", reason: "The DOI exists but belongs to a different work than the title you cited.", ...out };
}

// How well a candidate title fits the reference, both ways: `cand` = share
// of the candidate's title words found anywhere in the reference; `back` =
// share of the reference's own title words found in the candidate (1 when
// no title could be extracted). A close-but-wrong record like "Quantum
// operations" for a made-up "Quantum entanglement as a driver of eel
// migration…" scores cand 0.5 / back 0.13 and is rejected.
// Book-review records (Choice Reviews, 10.5860/choice.*) carry the reviewed
// book's exact title and would otherwise "match" the book itself.
function isReviewNoise(doi) { return /^(https?:\/\/doi\.org\/)?10\.5860\/choice/i.test(String(doi || "")); }

function fit(candTitle, refWordSet, refTitleWords) {
  const cand = titleOverlap(candTitle, refWordSet);
  const cw = new Set(words(candTitle));
  const back = refTitleWords.length ? refTitleWords.filter((w) => cw.has(w)).length / refTitleWords.length : 1;
  return { cand, back, size: cw.size };
}

async function checkBySearch(ref, refWordSet, refYears) {
  const title = probableTitle(ref);
  const refTitleWords = words(title);
  const url = `https://api.crossref.org/works?rows=3&select=${CROSSREF_SELECT}`
    + `&query.bibliographic=${encodeURIComponent(ref.slice(0, 1000))}`;
  const data = await getJson(url);
  const [top, second] = (data?.message?.items || []).filter((it) => !isReviewNoise(it.DOI));
  let close = null;
  const consider = (f, out, yOk) => {
    if (f.cand >= 0.6 && f.back >= 0.5) {
      const rank = f.cand + f.back + (yOk ? 0.5 : 0);
      if (!close || rank > close.rank) close = { rank, out, yOk };
    }
  };
  if (top?.DOI) {
    const f = fit(first(top.title), refWordSet, refTitleWords);
    const yOk = yearOk(crossrefYears(top), refYears);
    const details = detailsMatch(top, ref, refWordSet);
    const clearWinner = !second || top.score >= second.score * 1.5;
    if (details || (f.cand >= 0.9 && f.back >= 0.7 && yOk && f.size >= 3)
        || (f.cand >= 0.8 && f.back >= 0.6 && yOk && top.score >= 60 && clearWinner)) {
      return { status: "found", source: "crossref", reason: "Matched in Crossref.", ...crossrefMatch(top) };
    }
    consider(f, crossrefMatch(top), yOk);
  }

  // OpenAlex title search: books, theses and reports without a DOI.
  if (refTitleWords.length >= 2) {
    const qs = new URLSearchParams({
      filter: `title.search:${title.replace(/[,:|]/g, " ").slice(0, 300)}`,
      per_page: "5", select: OPENALEX_SELECT, mailto: MAILTO,
    });
    if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
    const oa = await getJson(`${OPENALEX}/works?${qs}`).catch(() => null);
    for (const w of oa?.results || []) {
      if (isReviewNoise(w.doi)) continue;
      const f = fit(w.display_name, refWordSet, refTitleWords);
      const wy = w.publication_year ? [w.publication_year] : [];
      const yOk = yearOk(wy, refYears);
      // Short titles ("Numerical Ecology") need an exact title and year.
      const exactShort = f.size <= 3 && f.cand === 1 && f.back === 1 && refYears.length && wy.some((y) => refYears.includes(y));
      if ((f.size > 3 && f.cand >= 0.85 && f.back >= 0.7 && yOk) || exactShort) {
        return { status: "found", source: "openalex", reason: "Matched in OpenAlex.", ...openalexMatch(w) };
      }
      consider(f, openalexMatch(w), yOk);
    }
  }

  if (close) {
    return {
      status: "check", source: close.out.spec ? "crossref" : "openalex",
      reason: close.yOk
        ? "Closest match differs from what you cited — compare the title and authors."
        : "Closest match has a different year — check which edition or version you mean.",
      ...close.out,
    };
  }
  return {
    status: "notfound", source: "search",
    reason: "Not found in Crossref or OpenAlex. Books, reports, theses and older papers are often missing there; if it isn't one of those, check that this reference exists.",
  };
}

export async function checkReference(rawRef) {
  const ref = String(rawRef || "").replace(/\s+/g, " ").trim().slice(0, MAX_REF_LENGTH);
  if (ref.length < 15) return { status: "skipped", reason: "Too short to be a reference." };
  const key = ref.toLowerCase();
  const hit = CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const refWordSet = new Set(words(ref));
  const doi = extractDoi(ref);
  const value = doi ? await checkByDoi(ref, doi, refWordSet) : await checkBySearch(ref, refWordSet, yearsIn(ref));
  if (CACHE.size >= CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

const router = express.Router();
router.post("/api/references/check", async (req, res) => {
  const refs = req.body && req.body.refs;
  if (!Array.isArray(refs) || !refs.length) return res.status(400).json({ error: "refs required" });
  if (refs.length > MAX_REFS) return res.status(413).json({ error: `At most ${MAX_REFS} references per request` });
  const results = new Array(refs.length);
  let next = 0;
  async function worker() {
    while (next < refs.length) {
      const i = next++;
      try { results[i] = await checkReference(refs[i]); }
      catch (e) { results[i] = { status: "error", reason: "Lookup failed (Crossref/OpenAlex didn't answer). Try again." }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, refs.length) }, worker));
  res.json({ results });
});

export default router;
