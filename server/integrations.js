// server/integrations.js — data from outside tools shown inside the site
// (see CLAUDE.md "INTEGRATIONS BACKLOG"). All are open APIs, no keys.
//
// Paper pages
//   GET /api/integrations/huggingface?arxiv=1810.04805[&title=…]
//       models / datasets / Spaces on Hugging Face that cite the paper's arXiv id
//   GET /api/integrations/preprint?doi=…
//       preprint ↔ published version (bioRxiv/medRxiv API, then Crossref relations)
//   GET /api/integrations/code?repo=owner/name
//       Software Heritage archive status + whether the GitHub repo can run on Binder
// Topic pages
//   GET /api/integrations/alphafold?acc=P01308      predicted structure summary
//   GET /api/integrations/alphafold/model?acc=…     the model file (PDB text) for the 3D viewer
//   GET /api/integrations/string?acc=…&taxon=9606   protein interaction partners
//   GET /api/integrations/phylopic?name=Panthera leo   silhouette + attribution
//   GET /api/integrations/opentree?name=Panthera leo  closest relatives (pruned tree)
//   GET /api/integrations/who?name=Malaria | Netherlands   WHO Global Health Observatory
//
// Every answer (also "nothing found") is cached in memory, so outside rate
// limits (Software Heritage: 120/hour anonymous, GitHub: 60/hour) are rarely hit.

import express from "express";
import { crossrefFetch } from "./crossref.js";
import { BoundedCache } from "./memcache.js";
import { load as loadYaml } from "js-yaml";

const router = express.Router();
const UA = "ScienceEcosystem/1.0 (https://scienceecosystem.org; mailto:info@scienceecosystem.org)";
const DAY = 24 * 60 * 60 * 1000;
// Holds AlphaFold models (≤1.5 MB) and STRING images too — bounded by size.
const CACHE = new BoundedCache({ name: "integrations", maxEntries: 2000, maxBytes: 16 * 1024 * 1024, maxItemBytes: 3.5 * 1024 * 1024 });

function cacheGet(key) {
  const hit = CACHE.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.exp) { CACHE.delete(key); return undefined; }
  return hit.val;
}
function cacheSet(key, val, ttl = DAY) {
  CACHE.set(key, { val, exp: Date.now() + ttl });
  return val;
}

async function getJSON(url, { timeoutMs = 10000, method = "GET", body, headers = {} } = {}) {
  const r = await fetch(url, {
    method,
    headers: { "User-Agent": UA, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (r.status === 404) return null;
  if (!r.ok) { const e = new Error(`HTTP ${r.status} from ${new URL(url).host}`); e.status = r.status; throw e; }
  return r.json();
}

// Wraps a handler: cache by key, send {} with 404 when the loader returns null.
function cached(keyFn, loader, ttlFn) {
  return async (req, res) => {
    let key;
    try { key = keyFn(req); } catch (e) { return res.status(400).json({ error: e.message }); }
    const hit = cacheGet(key);
    if (hit !== undefined) return hit ? res.json(hit) : res.status(404).json({ error: "not found" });
    try {
      const val = await loader(req);
      cacheSet(key, val || null, ttlFn ? ttlFn(val) : (val ? 7 * DAY : DAY));
      return val ? res.json(val) : res.status(404).json({ error: "not found" });
    } catch (e) {
      // Outside service down / rate limited: short negative cache, honest error
      cacheSet(key, null, 10 * 60 * 1000);
      console.error(`integrations ${key} failed:`, e.message);
      return res.status(502).json({ error: "source unavailable" });
    }
  };
}

const normTitle = (s) => String(s || "").toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// ───────────────────────────── Hugging Face ─────────────────────────────
const ARXIV_RE = /^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})$/i;

router.get("/api/integrations/huggingface", cached(
  (req) => {
    const arxiv = String(req.query.arxiv || "").trim().replace(/v\d+$/i, "");
    const title = String(req.query.title || "").trim().slice(0, 300);
    if (arxiv && !ARXIV_RE.test(arxiv)) throw new Error("bad arxiv id");
    if (!arxiv && title.length < 12) throw new Error("arxiv or title required");
    return `hf:${arxiv || "t:" + normTitle(title)}`;
  },
  async (req) => {
    let arxiv = String(req.query.arxiv || "").trim().replace(/v\d+$/i, "");
    const title = String(req.query.title || "").trim().slice(0, 300);
    let paperPage = false;
    if (!arxiv) {
      // No arXiv location in OpenAlex: Hugging Face's paper search, exact title only
      const hits = await getJSON(`https://huggingface.co/api/papers/search?q=${encodeURIComponent(title)}`).catch(() => null);
      const want = normTitle(title);
      const m = (hits || []).find((h) => normTitle(h?.paper?.title) === want);
      if (!m) return null;
      arxiv = m.paper.id;
      paperPage = true;
    }
    const f = encodeURIComponent(`arxiv:${arxiv}`);
    const [models, datasets, spaces, paper] = await Promise.all([
      getJSON(`https://huggingface.co/api/models?filter=${f}&sort=downloads&direction=-1&limit=100`).catch(() => []),
      getJSON(`https://huggingface.co/api/datasets?filter=${f}&sort=downloads&direction=-1&limit=100`).catch(() => []),
      getJSON(`https://huggingface.co/api/spaces?filter=${f}&sort=likes&direction=-1&limit=100`).catch(() => []),
      paperPage ? Promise.resolve(true) : getJSON(`https://huggingface.co/api/papers/${arxiv}`).then((p) => !!p).catch(() => false),
    ]);
    const pick = (arr, kind) => (Array.isArray(arr) ? arr : []).slice(0, 6).map((x) => ({
      id: x.id,
      url: `https://huggingface.co/${kind ? kind + "/" : ""}${x.id}`,
      downloads: x.downloads ?? null,
      likes: x.likes ?? null,
      task: x.pipeline_tag || null,
    }));
    const n = (arr) => (Array.isArray(arr) ? arr.length : 0);
    if (!n(models) && !n(datasets) && !n(spaces)) return null;
    return {
      arxiv,
      paperUrl: paper ? `https://huggingface.co/papers/${arxiv}` : null,
      models: { total: n(models), more: n(models) >= 100, items: pick(models, "") },
      datasets: { total: n(datasets), more: n(datasets) >= 100, items: pick(datasets, "datasets") },
      spaces: { total: n(spaces), more: n(spaces) >= 100, items: pick(spaces, "spaces") },
      searchUrl: `https://huggingface.co/models?other=arxiv:${arxiv}`,
    };
  },
));

// ───────────────────────────── Preprint ↔ published ─────────────────────────────
function cleanDoi(d) {
  return String(d || "").trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, "").toLowerCase();
}

router.get("/api/integrations/preprint", cached(
  (req) => {
    const doi = cleanDoi(req.query.doi);
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) throw new Error("doi required");
    return `pp:${doi}`;
  },
  async (req) => {
    const doi = cleanDoi(req.query.doi);
    // 1) bioRxiv / medRxiv publication links (work for both the preprint and the published DOI)
    for (const server of ["biorxiv", "medrxiv"]) {
      const d = await getJSON(`https://api.biorxiv.org/pubs/${server}/${doi}`, { timeoutMs: 8000 }).catch(() => null);
      const c = d?.collection?.[0];
      if (!c) continue;
      const platform = c.preprint_platform || (server === "medrxiv" ? "medRxiv" : "bioRxiv");
      if (cleanDoi(c.preprint_doi) === doi && c.published_doi) {
        return { role: "preprint", published: { doi: cleanDoi(c.published_doi), journal: c.published_journal || null, date: c.published_date || null }, source: platform };
      }
      if (cleanDoi(c.published_doi) === doi && c.preprint_doi) {
        return { role: "published", preprint: { doi: cleanDoi(c.preprint_doi), platform, date: c.preprint_date || null }, source: platform };
      }
    }
    // 2) Crossref relations (Research Square, SSRN, Preprints.org, arXiv-registered, …)
    const r = await crossrefFetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { timeoutMs: 10000 }).catch(() => null);
    if (r && r.ok) {
      const rel = (await r.json())?.message?.relation || {};
      const hasPre = (rel["has-preprint"] || []).find((x) => x["id-type"] === "doi");
      const isPre = (rel["is-preprint-of"] || []).find((x) => x["id-type"] === "doi");
      if (isPre) return { role: "preprint", published: { doi: cleanDoi(isPre.id), journal: null, date: null }, source: "Crossref" };
      if (hasPre) return { role: "published", preprint: { doi: cleanDoi(hasPre.id), platform: null, date: null }, source: "Crossref" };
    }
    return null;
  },
));

// ───────────────────────────── Code: Software Heritage + Binder ─────────────────────────────
const BINDER_FILES = {
  "environment.yml": "conda", "environment.yaml": "conda", "requirements.txt": "pip",
  "Pipfile": "pipenv", "pyproject.toml": "Python project", "setup.py": "Python package",
  "install.R": "R", "DESCRIPTION": "R package", "renv.lock": "renv", "Project.toml": "Julia",
  "runtime.txt": "runtime", "apt.txt": "apt", "postBuild": "postBuild", "Dockerfile": "Docker",
};

// What the reproducibility score looks for in a repo's top level. Reported
// by name so the paper page can say what it found (GitHub issue #1: a Calkit
// compendium with a dev container, dvc.lock and calkit.yaml scored "no
// environment specs" because the old check only read the link's own text).
const ENV_FILE_RE = new RegExp("^(" + [
  "environment[-_.\\w]*\\.ya?ml", "conda[-_.\\w]*\\.ya?ml", "requirements[-_.\\w]*\\.(txt|in)",
  "Pipfile(\\.lock)?", "pyproject\\.toml", "setup\\.py", "setup\\.cfg", "poetry\\.lock", "uv\\.lock", "pixi\\.(toml|lock)",
  "install\\.R", "DESCRIPTION", "renv\\.lock", "Project\\.toml", "Manifest\\.toml",
  "Cargo\\.toml", "Cargo\\.lock", "go\\.mod", "go\\.sum", "Gemfile(\\.lock)?", "package\\.json",
  "package-lock\\.json", "yarn\\.lock", "pnpm-lock\\.yaml", "composer\\.(json|lock)", "pom\\.xml", "build\\.gradle(\\.kts)?",
  "runtime\\.txt", "apt\\.txt", "postBuild",
  "Dockerfile[-_.\\w]*", "[-_.\\w]*\\.Dockerfile", "(docker-)?compose[-_.\\w]*\\.ya?ml", "Containerfile",
  "Singularity[-_.\\w]*", "[-_.\\w]*\\.def", "Apptainer[-_.\\w]*",
  "flake\\.nix", "flake\\.lock", "shell\\.nix", "default\\.nix", "guix\\.scm", "manifest\\.scm", "spack\\.ya?ml",
  "calkit\\.ya?ml", "dvc\\.ya?ml", "dvc\\.lock", "Snakefile", "nextflow\\.config", "renku\\.ini",
].join("|") + ")$", "i");
const ENV_DIRS = [".devcontainer", "binder", ".binder", "requirements", "env", "envs", "environment", "docker", ".renku", ".calkit"];
const LOCK_FILE_RE = /(\.lock|lock\.ya?ml|-lock\.json|^go\.sum|^Manifest\.toml)$/i;
const DOC_FILE_RE = /^(readme|vignette|tutorial)([-_.\w]*)$|^mkdocs\.ya?ml$|^CITATION\.cff$/i;
const DOC_DIRS = ["docs", "doc", "documentation", "vignettes", "notebooks", "examples", "tutorials"];
const GH_HEADERS = () => ({
  Accept: "application/vnd.github+json",
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
});

const RAW_PROBE = {
  docs: ["README.md", "README.rst", "README.txt", "README", "readme.md", "docs/index.md", "CITATION.cff", "mkdocs.yml"],
  env: ["calkit.yaml", "environment.yml", "environment.yaml", "requirements.txt", "pyproject.toml", "setup.py", "Pipfile",
    "uv.lock", "poetry.lock", "pixi.toml", "renv.lock", "DESCRIPTION", "install.R", "Project.toml", "Manifest.toml",
    "Cargo.toml", "Cargo.lock", "package.json", "go.mod", "Dockerfile", "docker-compose.yml", "compose.yaml",
    ".devcontainer/devcontainer.json", "binder/environment.yml", "dvc.yaml", "dvc.lock", "flake.nix", "Snakefile"],
};
async function probeRawFiles(repo) {
  const has = async (path) => {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
      return r.ok;
    } catch { return null; }
  };
  // found → name, missing → null, couldn't ask → undefined
  const check = (list) => Promise.all(list.map(async (f) => { const v = await has(f); return v ? f : v === null ? undefined : null; }));
  const [docs, env] = await Promise.all([check(RAW_PROBE.docs), check(RAW_PROBE.env)]);
  if ([...docs, ...env].every((x) => x === undefined)) return null; // raw host unreachable too
  const tidy = (arr) => arr.filter(Boolean).map((f) => (f.includes("/") ? f.split("/")[0] + "/" : f));
  const envList = [...new Set(tidy(env))];
  return { env: envList, locks: envList.filter((n) => LOCK_FILE_RE.test(n)), docs: [...new Set(tidy(docs))], probed: true };
}

router.get("/api/integrations/code", cached(
  (req) => {
    const repo = String(req.query.repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || repo.split("/").some((p) => /^\.+$/.test(p))) throw new Error("repo must be owner/name");
    return `code2:${repo.toLowerCase()}`;
  },
  async (req) => {
    const repo = String(req.query.repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const origin = `https://github.com/${repo}`;

    const swhP = getJSON(`https://archive.softwareheritage.org/api/1/origin/${origin}/visit/latest/?require_snapshot=true`, { timeoutMs: 10000 })
      .then((v) => v && v.snapshot
        ? { archived: true, lastVisit: v.date, swhid: `swh:1:snp:${v.snapshot}`, browseUrl: `https://archive.softwareheritage.org/browse/origin/directory/?origin_url=${encodeURIComponent(origin)}` }
        : { archived: false, saveUrl: "https://archive.softwareheritage.org/save/" })
      .catch((e) => ({ archived: null, error: e.status === 429 ? "rate limited" : "unavailable" }));

    const ghP = getJSON(`https://api.github.com/repos/${repo}/contents/`, { timeoutMs: 8000, headers: GH_HEADERS() })
      .then((list) => {
        if (!Array.isArray(list)) return { exists: false };
        const files = list.filter((x) => x.type !== "dir").map((x) => x.name);
        const names = list.map((x) => x.name);
        const dirs = new Set(list.filter((x) => x.type === "dir").map((x) => x.name));
        const config = names.filter((n) => BINDER_FILES[n]).map((n) => n);
        if (dirs.has("binder") || dirs.has(".binder")) config.unshift(dirs.has("binder") ? "binder/" : ".binder/");
        const notebooks = names.filter((n) => /\.(ipynb|Rmd|qmd)$/i.test(n)).length;
        const isR = names.includes("DESCRIPTION") || names.includes("install.R") || names.includes("renv.lock") || names.some((n) => /\.(Rproj|Rmd)$/i.test(n));
        const env = [...ENV_DIRS.filter((d) => dirs.has(d)).map((d) => d + "/"), ...files.filter((n) => ENV_FILE_RE.test(n))];
        const locks = files.filter((n) => LOCK_FILE_RE.test(n));
        const docs = [...files.filter((n) => DOC_FILE_RE.test(n)), ...DOC_DIRS.filter((d) => dirs.has(d)).map((d) => d + "/")];
        return { exists: true, config, notebooks, isR, env, locks, docs };
      })
      .catch((e) => (e.status === 404 ? { exists: false } : { exists: null }));

    const [swh, gh] = await Promise.all([swhP, ghP]);
    if (gh.exists === false && swh.archived === false) return null; // no such repo anywhere
    // GitHub didn't answer (rate limit/outage): say so, and don't keep the
    // half answer for days — the page shows "couldn't check", not "missing".
    let files = gh.exists ? { env: gh.env, locks: gh.locks, docs: gh.docs } : null;
    // Without GITHUB_TOKEN the API allows 60 calls/hour for the whole server;
    // when it refuses, look for the usual files one by one on
    // raw.githubusercontent.com, which has no such limit.
    if (gh.exists === null) files = await probeRawFiles(repo);

    let binder = null;
    if (gh.exists && (gh.config.length || gh.notebooks)) {
      const base = `https://mybinder.org/v2/gh/${repo}/HEAD`;
      binder = {
        url: gh.isR && !gh.notebooks ? `${base}?urlpath=rstudio` : base,
        config: gh.config,
        notebooks: gh.notebooks,
        // Binder builds from these files; without one it still starts, but
        // the paper's packages won't be installed.
        ready: gh.config.length > 0,
      };
    }
    return { repo, url: origin, swh, binder, files };
  },
  // Repo state changes; a rate-limited answer should not stick for a week
  (val) => (!val ? DAY : (val.swh?.archived === null || !val.files ? 30 * 60 * 1000 : 3 * DAY)),
));

// ───────────────────────────── Calkit ─────────────────────────────
// Calkit (calkit.org) projects declare their environments, pipeline,
// datasets, figures, publications and DOI releases in calkit.yaml at the
// repo root (schema: docs.calkit.org/schemas/calkit.json). We read that
// file from raw.githubusercontent.com (not the rate-limited GitHub API)
// and, if the project is public on the Calkit hub, its status from
// api.calkit.io. All of it is what the authors DECLARE — we don't re-run it.
const ENV_KIND_LABEL = {
  "docker": "Docker", "uv-venv": "uv", "uv": "uv", "venv": "Python venv", "conda": "conda", "pixi": "pixi",
  "renv": "renv (R)", "julia": "Julia", "matlab": "MATLAB", "ssh": "remote (SSH)", "slurm": "Slurm",
};
function str(v, max = 300) {
  if (v == null) return "";
  const t = String(v).replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}
function summarizeCalkit(y) {
  if (!y || typeof y !== "object") return null;
  const envs = Object.entries(y.environments && typeof y.environments === "object" ? y.environments : {})
    .slice(0, 20)
    .map(([name, e]) => ({ name: str(name, 60), kind: str(e?.kind, 30), label: ENV_KIND_LABEL[e?.kind] || str(e?.kind, 30) || "environment", image: str(e?.image, 80) }));
  const stagesObj = y.pipeline?.stages && typeof y.pipeline.stages === "object" ? y.pipeline.stages : {};
  const stages = Object.entries(stagesObj).slice(0, 40).map(([name, st]) => {
    const iters = Array.isArray(st?.iterate_over)
      ? st.iterate_over.reduce((n, it) => n * (Array.isArray(it?.values) ? it.values.length : 1), 1) : 1;
    return { name: str(name, 60), kind: str(st?.kind, 30), environment: str(st?.environment, 60), runs: iters };
  });
  const rel = Object.entries(y.releases && typeof y.releases === "object" ? y.releases : {})
    .map(([name, r]) => ({ name: str(name, 40), kind: str(r?.kind, 20), date: str(r?.date, 20), doi: str(r?.doi, 120), publisher: str(r?.publisher, 40), url: str(r?.url, 200) }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const list = (k) => (Array.isArray(y[k]) ? y[k].filter(Boolean) : []);
  const questions = list("questions").slice(0, 5).map((q) => ({ question: str(q?.question, 300), answer: str(q?.answer, 300) })).filter((q) => q.question);
  const pubs = list("publications").slice(0, 10).map((p) => ({ title: str(p?.title, 200), kind: str(p?.kind, 40), doi: str(p?.doi, 120) }));
  return {
    name: str(y.name, 80), title: str(y.title, 300), description: str(y.description, 400),
    environments: envs, stages, releases: rel.slice(0, 10), releaseCount: rel.length,
    datasets: list("datasets").length, figures: list("figures").length, notebooks: list("notebooks").length,
    publications: pubs, questions, overleaf: !!y.overleaf_sync,
  };
}
router.get("/api/integrations/calkit", cached(
  (req) => {
    const repo = String(req.query.repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || repo.split("/").some((p) => /^\.+$/.test(p))) throw new Error("repo must be owner/name");
    return `calkit:${repo.toLowerCase()}`;
  },
  async (req) => {
    const repo = String(req.query.repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/calkit.yaml`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return null;
    if (!r.ok) { const e = new Error(`HTTP ${r.status} from GitHub`); e.status = r.status; throw e; }
    const text = await r.text();
    if (text.length > 512 * 1024) return null;
    let y;
    try { y = loadYaml(text, { json: true }); } catch { return null; } // invalid YAML: treat as no project
    const summary = summarizeCalkit(y);
    if (!summary) return null;
    let hub = null;
    try {
      const h = await getJSON(`https://api.calkit.io/projects/${repo}`, { timeoutMs: 6000 });
      if (h && h.is_public) hub = { url: `https://calkit.io/${repo}`, status: str(h.status, 40), statusMessage: str(h.status_message, 300), statusUpdated: str(h.status_updated, 30) };
    } catch { /* hub down or private: the yaml alone is enough */ }
    return { repo, url: `https://github.com/${repo}`, ...summary, hub };
  },
  (val) => (val ? DAY : 6 * 60 * 60 * 1000),
));

// ───────────────────────────── AlphaFold ─────────────────────────────
const ACC_RE = /^[A-Z0-9]{6,10}$/;

router.get("/api/integrations/alphafold", cached(
  (req) => {
    const acc = String(req.query.acc || "").trim().toUpperCase();
    if (!ACC_RE.test(acc)) throw new Error("UniProt accession required");
    return `af:${acc}`;
  },
  async (req) => {
    const acc = String(req.query.acc || "").trim().toUpperCase();
    const arr = await getJSON(`https://alphafold.ebi.ac.uk/api/prediction/${acc}`);
    const d = Array.isArray(arr) ? arr[0] : null;
    if (!d) return null;
    return {
      accession: acc,
      entryId: d.entryId || d.modelEntityId,
      meanPlddt: d.globalMetricValue ?? null,
      fractions: {
        veryHigh: d.fractionPlddtVeryHigh ?? null,
        confident: d.fractionPlddtConfident ?? null,
        low: d.fractionPlddtLow ?? null,
        veryLow: d.fractionPlddtVeryLow ?? null,
      },
      length: (d.uniprotEnd && d.uniprotStart) ? d.uniprotEnd - d.uniprotStart + 1 : (d.sequence || "").length || null,
      version: d.latestVersion ?? null,
      paeImageUrl: d.paeImageUrl || null,
      pageUrl: `https://alphafold.ebi.ac.uk/entry/${acc}`,
      modelUrl: `/api/integrations/alphafold/model?acc=${acc}`,
    };
  },
));

// The model file, proxied so the page's connect-src stays narrow. Cached as text.
router.get("/api/integrations/alphafold/model", async (req, res) => {
  const acc = String(req.query.acc || "").trim().toUpperCase();
  if (!ACC_RE.test(acc)) return res.status(400).json({ error: "UniProt accession required" });
  const key = `afm:${acc}`;
  let pdb = cacheGet(key);
  try {
    if (pdb === undefined) {
      const arr = await getJSON(`https://alphafold.ebi.ac.uk/api/prediction/${acc}`);
      const url = Array.isArray(arr) && arr[0]?.pdbUrl;
      if (!url || !/^https:\/\/alphafold\.ebi\.ac\.uk\/files\//.test(url)) { cacheSet(key, null); return res.status(404).end(); }
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) return res.status(502).end();
      pdb = await r.text();
      if (pdb.length > 6_000_000) return res.status(413).end(); // giant proteins: use the AlphaFold page
      // Big files would crowd the cache; keep only modest ones
      if (pdb.length < 1_500_000) cacheSet(key, pdb, 7 * DAY);
    }
    if (!pdb) return res.status(404).end();
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.send(pdb);
  } catch (e) {
    console.error("alphafold model failed:", e.message);
    res.status(502).end();
  }
});

// ───────────────────────────── STRING ─────────────────────────────
router.get("/api/integrations/string", cached(
  (req) => {
    const acc = String(req.query.acc || "").trim().toUpperCase();
    const taxon = String(req.query.taxon || "").trim();
    if (!ACC_RE.test(acc)) throw new Error("UniProt accession required");
    if (!/^\d{1,8}$/.test(taxon)) throw new Error("taxon id required");
    return `string:${acc}:${taxon}`;
  },
  async (req) => {
    const acc = String(req.query.acc || "").trim().toUpperCase();
    const taxon = String(req.query.taxon || "").trim();
    const base = "https://string-db.org/api";
    const ids = await getJSON(`${base}/json/get_string_ids?identifiers=${acc}&species=${taxon}&limit=1&caller_identity=scienceecosystem`).catch((e) => {
      if (e.status === 400) return null; // species not in STRING
      throw e;
    });
    const sid = ids?.[0]?.stringId;
    if (!sid) return null;
    const partners = await getJSON(`${base}/json/interaction_partners?identifiers=${encodeURIComponent(sid)}&species=${taxon}&limit=10&caller_identity=scienceecosystem`) || [];
    if (!partners.length) return null;
    return {
      stringId: sid,
      name: ids[0].preferredName || acc,
      annotation: ids[0].annotation ? String(ids[0].annotation).slice(0, 300) : null,
      partners: partners.map((p) => ({ name: p.preferredName_B, score: p.score })),
      // Proxied: string-db.org answered browser image requests with 503 (2026-12-14)
      imageUrl: `/api/integrations/string/image?id=${encodeURIComponent(sid)}&taxon=${taxon}`,
      pageUrl: `https://string-db.org/network/${encodeURIComponent(sid)}`,
    };
  },
));

router.get("/api/integrations/string/image", async (req, res) => {
  const id = String(req.query.id || "").trim();
  const taxon = String(req.query.taxon || "").trim();
  if (!/^\d{1,8}\.[A-Za-z0-9_.-]{3,40}$/.test(id) || !/^\d{1,8}$/.test(taxon)) return res.status(400).end();
  const key = `string-img:${id}`;
  let buf = cacheGet(key);
  try {
    if (buf === undefined) {
      const r = await fetch(`https://string-db.org/api/image/network?identifiers=${encodeURIComponent(id)}&species=${taxon}&add_white_nodes=10&network_flavor=confidence&caller_identity=scienceecosystem`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (!r.ok || !/image\/png/.test(r.headers.get("content-type") || "")) return res.status(502).end();
      buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 800_000) cacheSet(key, buf, 7 * DAY);
    }
    if (!buf) return res.status(404).end();
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.send(buf);
  } catch (e) {
    console.error("string image failed:", e.message);
    res.status(502).end();
  }
});

// ───────────────────────────── PhyloPic ─────────────────────────────
const SPECIES_RE = /^[A-Z][a-z]+ [a-z][a-z-]+( [a-z][a-z-]+)?$/;

async function gbifKeys(name) {
  const m = await getJSON(`https://api.gbif.org/v1/species/match?name=${encodeURIComponent(name)}&strict=true`, { timeoutMs: 8000 });
  if (!m || m.matchType === "NONE" || !m.usageKey) return null;
  return m;
}

router.get("/api/integrations/phylopic", cached(
  (req) => {
    const name = String(req.query.name || "").trim();
    if (!SPECIES_RE.test(name)) throw new Error("scientific name required");
    return `pp-img:${name.toLowerCase()}`;
  },
  async (req) => {
    const name = String(req.query.name || "").trim();
    const m = await gbifKeys(name);
    if (!m) return null;
    // Most specific first; PhyloPic answers with the closest taxon that has a silhouette
    const keys = [m.speciesKey || m.usageKey, m.genusKey, m.familyKey, m.orderKey].filter(Boolean);
    const index = await getJSON("https://api.phylopic.org/", { timeoutMs: 8000 });
    const build = index?.build;
    if (!build) return null;
    // One call: PhyloPic answers for the first (most specific) key it knows
    const d = await getJSON(`https://api.phylopic.org/resolve/gbif.org/species?objectIDs=${keys.join(",")}&build=${build}&embed_primaryImage=true`, { timeoutMs: 8000 }).catch(() => null);
    const img = d?._embedded?.primaryImage;
    if (!img) return null;
    const L = img._links || {};
    const thumb = (L.rasterFiles || []).slice(-1)[0]?.href || (L.thumbnailFiles || [])[0]?.href;
    if (!thumb) return null;
    const depicted = L.specificNode?.title || L.self?.title || name;
    // A silhouette of another genus would mislead on a species page
    if (depicted.split(" ")[0] !== name.split(" ")[0]) return null;
    const uuid = (L.self?.href || "").match(/\/images\/([0-9a-f-]{36})/)?.[1];
    return {
      name,
      depicted,
      exact: depicted.toLowerCase() === name.toLowerCase(),
      image: thumb,
      contributor: L.contributor?.title || null,
      license: L.license?.href || null,
      pageUrl: uuid ? `https://www.phylopic.org/images/${uuid}` : "https://www.phylopic.org/",
    };
    return null;
  },
));

// ───────────────────────────── Open Tree of Life ─────────────────────────────
// Newick → {name, children}. Labels arrive as "Panthera_leo" or "mrcaott1ott2".
function parseNewick(s) {
  let i = 0;
  function label() {
    let t = "";
    while (i < s.length && !",();:".includes(s[i])) t += s[i++];
    if (s[i] === ":") { i++; while (i < s.length && !",();".includes(s[i])) i++; }
    return t.replace(/^'|'$/g, "").replace(/_/g, " ").trim();
  }
  function node() {
    const n = { name: "", children: [] };
    if (s[i] === "(") {
      i++;
      n.children.push(node());
      while (s[i] === ",") { i++; n.children.push(node()); }
      if (s[i] === ")") i++;
    }
    n.name = label();
    return n;
  }
  return node();
}

const isBinomial = (n) => /^[A-Z][a-z]+ [a-z][a-z-]+$/.test(n);
const speciesPart = (n) => (n.match(/^([A-Z][a-z]+ [a-z][a-z-]+)/) || [])[1] || null;

// Keep one tip per species: a species-labelled node becomes a tip; a lone
// subspecies tip is shown as its species. Unnamed one-child nodes collapse.
function pruneToSpecies(n) {
  if (isBinomial(n.name)) return { name: n.name, children: [] };
  if (!n.children.length) {
    const sp = speciesPart(n.name);
    return sp ? { name: sp, children: [] } : null;
  }
  const kids = n.children.map(pruneToSpecies).filter(Boolean);
  // merge duplicate species tips (several subspecies without a species node)
  const seen = new Set();
  const uniq = kids.filter((k) => (k.children.length ? true : (seen.has(k.name) ? false : (seen.add(k.name), true))));
  if (!uniq.length) return null;
  if (uniq.length === 1) return uniq[0];
  return { name: /^mrca|^ott\d/.test(n.name) ? "" : n.name, children: uniq };
}
const countTips = (n) => (n.children.length ? n.children.reduce((a, c) => a + countTips(c), 0) : 1);

router.get("/api/integrations/opentree", cached(
  (req) => {
    const name = String(req.query.name || "").trim();
    if (!SPECIES_RE.test(name)) throw new Error("scientific name required");
    return `ott:${name.toLowerCase()}`;
  },
  async (req) => {
    const name = speciesPart(String(req.query.name || "").trim());
    const API = "https://api.opentreeoflife.org/v3";
    const t = await getJSON(`${API}/tnrs/match_names`, { method: "POST", body: { names: [name], do_approximate_matching: false } });
    const match = t?.results?.[0]?.matches?.find((m) => !m.is_approximate_match && m.taxon?.name === name);
    const ott = match?.taxon?.ott_id;
    if (!ott) return null;
    const info = await getJSON(`${API}/tree_of_life/node_info`, { method: "POST", body: { ott_id: ott, include_lineage: true } }).catch(() => null);
    if (!info?.lineage?.length) return null; // not placed in the synthetic tree
    // Largest ancestor that is still small enough to draw (≤ 40 tips incl. subspecies)
    let chosen = info.lineage[0];
    for (const n of info.lineage) { if ((n.num_tips || 0) <= 40) chosen = n; else break; }
    const sub = await getJSON(`${API}/tree_of_life/subtree`, { method: "POST", body: { node_id: chosen.node_id, format: "newick", label_format: "name" } });
    if (!sub?.newick) return null;
    const tree = pruneToSpecies(parseNewick(sub.newick.replace(/;\s*$/, "")));
    if (!tree || countTips(tree) < 2) return null;
    return {
      name,
      ottId: ott,
      clade: chosen.taxon?.name || null,
      tips: countTips(tree),
      tree,
      pageUrl: `https://tree.opentreeoflife.org/opentree/argus/ottol@${ott}`,
    };
  },
));

// ───────────────────────────── WHO Global Health Observatory ─────────────────────────────
const GHO = "https://ghoapi.azureedge.net/api";

// Curated: topic name (lower case) → indicators. Only indicators checked to
// have data (2026-12-14). `global: false` = WHO publishes no world total, so
// only the country ranking is shown. dim1 = the "both sexes" etc. breakdown.
const WHO_DISEASES = [
  { names: ["malaria"], ind: [
    { code: "MALARIA_EST_CASES", label: "Estimated malaria cases", unit: "count" },
    { code: "MALARIA_EST_DEATHS", label: "Estimated malaria deaths", unit: "count" } ] },
  { names: ["tuberculosis", "tb"], ind: [
    { code: "TB_e_inc_num", label: "New tuberculosis cases (estimated)", unit: "count" },
    { code: "MDG_0000000020", label: "Tuberculosis incidence per 100 000", unit: "rate" } ] },
  { names: ["hiv/aids", "hiv", "aids", "hiv infection"], ind: [
    { code: "HIV_0000000001", label: "People living with HIV", unit: "count" },
    { code: "HIV_0000000026", label: "New HIV infections", unit: "count" },
    { code: "HIV_0000000006", label: "Deaths from HIV-related causes", unit: "count" } ] },
  { names: ["measles"], ind: [
    { code: "WHS3_62", label: "Reported measles cases", unit: "count" },
    { code: "WHS8_110", label: "Measles vaccine (1st dose) coverage, 1-year-olds", unit: "%" } ] },
  { names: ["polio", "poliomyelitis"], ind: [
    { code: "VACCINEPREVENTABLE_WILDPOLIO", label: "Cases of wild poliovirus", unit: "count" },
    { code: "WHS3_49", label: "Reported polio cases (all)", unit: "count" } ] },
  { names: ["leprosy"], ind: [{ code: "NTD_LEPR2", label: "New leprosy cases per 1 000 000", unit: "rate", global: false }] },
  { names: ["obesity"], ind: [{ code: "NCD_BMI_30A", label: "Adults with obesity (BMI ≥ 30), age-standardised", unit: "%", dim1: "SEX_BTSX" }] },
  { names: ["hypertension", "high blood pressure"], ind: [{ code: "NCD_HYP_PREVALENCE_A", label: "Hypertension, adults 30–79, age-standardised", unit: "%", dim1: "SEX_BTSX" }] },
  { names: ["diabetes", "diabetes mellitus"], ind: [{ code: "NCD_GLUC_04", label: "Raised fasting blood glucose, age-standardised", unit: "%", dim1: "SEX_BTSX" }] },
  { names: ["suicide"], ind: [{ code: "MH_12", label: "Suicide rate per 100 000, age-standardised", unit: "rate", dim1: "SEX_BTSX" }] },
  { names: ["traffic collision", "road traffic accident", "road traffic collision", "car accident"], ind: [
    { code: "RS_198", label: "Road traffic deaths per 100 000", unit: "rate", dim1: "SEX_BTSX" } ] },
  { names: ["stunted growth", "stunting", "malnutrition", "undernutrition"], ind: [
    { code: "NUTSTUNTINGPREV", label: "Stunting, children under 5", unit: "%", dim1: "SEX_BTSX" } ] },
  { names: ["hepatitis b"], ind: [{ code: "SDGHEPHBSAGPRV", label: "Hepatitis B (HBsAg) prevalence, children under 5", unit: "%" }] },
  { names: ["yellow fever"], ind: [{ code: "WHS3_50", label: "Reported yellow fever cases", unit: "count" }] },
  { names: ["diphtheria"], ind: [{ code: "WHS3_41", label: "Reported diphtheria cases", unit: "count" }] },
  { names: ["whooping cough", "pertussis"], ind: [{ code: "WHS3_43", label: "Reported pertussis cases", unit: "count" }] },
  { names: ["mumps"], ind: [{ code: "WHS3_53", label: "Reported mumps cases", unit: "count" }] },
  { names: ["rubella"], ind: [{ code: "WHS3_57", label: "Reported rubella cases", unit: "count" }] },
  { names: ["rabies"], ind: [{ code: "NTD_RAB2", label: "Reported human rabies deaths", unit: "count", global: false }] },
  { names: ["tobacco smoking", "smoking", "tobacco"], ind: [{ code: "M_Est_tob_curr", label: "Current tobacco use (estimate)", unit: "%", global: false }] },
  { names: ["maternal death", "maternal mortality"], ind: [{ code: "MDG_0000000026", label: "Maternal deaths per 100 000 live births", unit: "rate" }] },
  { names: ["child mortality", "infant mortality"], ind: [{ code: "MDG_0000000007", label: "Under-5 deaths per 1000 live births", unit: "rate", dim1: "SEX_BTSX" }] },
  { names: ["life expectancy"], ind: [{ code: "WHOSIS_000001", label: "Life expectancy at birth (years)", unit: "years", dim1: "SEX_BTSX" }] },
  { names: ["anemia", "anaemia"], ind: [{ code: "NUTRITION_ANAEMIA_REPRODUCTIVEAGE_PREV", label: "Anaemia, women 15–49", unit: "%" }] },
];

const WHO_COUNTRY_IND = [
  { code: "WHOSIS_000002", label: "Healthy life expectancy", unit: "years", dim1: "SEX_BTSX" },
  { code: "MDG_0000000007", label: "Under-5 deaths per 1000 live births", unit: "rate", dim1: "SEX_BTSX" },
  { code: "MDG_0000000026", label: "Maternal deaths per 100 000 births", unit: "rate" },
  { code: "HWF_0001", label: "Medical doctors per 10 000", unit: "rate" },
  { code: "UHC_INDEX_REPORTED", label: "Health service coverage index (0–100)", unit: "index" },
];

// Common topic (Wikipedia) names → WHO country code
const WHO_COUNTRY_ALIASES = {
  "united states": "usa", "usa": "usa", "united kingdom": "gbr", "uk": "gbr", "russia": "rus",
  "south korea": "kor", "north korea": "prk", "iran": "irn", "vietnam": "vnm", "turkey": "tur",
  "tanzania": "tza", "syria": "syr", "laos": "lao", "moldova": "mda", "czech republic": "cze",
  "ivory coast": "civ", "côte d'ivoire": "civ", "democratic republic of the congo": "cod",
  "republic of the congo": "cog", "bolivia": "bol", "venezuela": "ven", "micronesia": "fsm",
  "palestine": "pse", "state of palestine": "pse", "east timor": "tls", "cape verde": "cpv",
  "eswatini": "swz", "swaziland": "swz", "brunei": "brn",
};

let whoCountries = null; // {code → name}
async function getWhoCountries() {
  if (whoCountries && Date.now() - whoCountries.at < 7 * DAY) return whoCountries.map;
  const d = await getJSON(`${GHO}/DIMENSION/COUNTRY/DimensionValues`, { timeoutMs: 15000 });
  const map = new Map((d?.value || []).map((v) => [v.Code, v.Title]));
  whoCountries = { at: Date.now(), map };
  return map;
}

const odata = (f) => encodeURIComponent(f).replace(/'/g, "%27");

function rowsFor(values, dim1) {
  return (values || []).filter((v) => v.NumericValue != null && (!dim1 || !v.Dim1 || v.Dim1 === dim1));
}

async function whoIndicator(ind) {
  const out = { code: ind.code, label: ind.label, unit: ind.unit, url: `https://www.who.int/data/gho/data/indicators/indicator-details/GHO/${ind.code}` };
  if (ind.global !== false) {
    const g = await getJSON(`${GHO}/${ind.code}?$filter=${odata("SpatialDimType eq 'GLOBAL'")}`, { timeoutMs: 15000 });
    const rows = rowsFor(g?.value, ind.dim1).sort((a, b) => a.TimeDim - b.TimeDim);
    if (rows.length) {
      out.series = rows.slice(-25).map((r) => ({ year: r.TimeDim, value: r.NumericValue }));
      out.latest = out.series[out.series.length - 1];
    }
  }
  // Country ranking: each country's latest value within 5 years of the
  // newest data point (older series are dropped — e.g. WHO cholera stops in 2016)
  const since = (out.latest?.year || new Date().getFullYear()) - 8;
  const c = await getJSON(`${GHO}/${ind.code}?$filter=${odata(`SpatialDimType eq 'COUNTRY' and TimeDim ge ${since}`)}`, { timeoutMs: 15000 });
  const cRows = rowsFor(c?.value, ind.dim1);
  const maxYear = cRows.reduce((m, r) => Math.max(m, r.TimeDim), 0);
  if (maxYear && maxYear < new Date().getFullYear() - 6) return out.latest ? out : null;
  const byCountry = new Map();
  for (const r of cRows.filter((r) => r.TimeDim >= maxYear - 4)) {
    const prev = byCountry.get(r.SpatialDim);
    if (!prev || r.TimeDim > prev.TimeDim) byCountry.set(r.SpatialDim, r);
  }
  if (byCountry.size) {
    const names = await getWhoCountries().catch(() => new Map());
    out.top = [...byCountry.values()]
      .sort((a, b) => b.NumericValue - a.NumericValue)
      .slice(0, 5)
      .map((r) => ({ code: r.SpatialDim, country: names.get(r.SpatialDim) || r.SpatialDim, value: r.NumericValue, year: r.TimeDim }));
    out.countries = byCountry.size;
  }
  return (out.latest || out.top) ? out : null;
}

router.get("/api/integrations/who", cached(
  (req) => {
    const name = String(req.query.name || "").trim().toLowerCase();
    if (!name || name.length > 80) throw new Error("name required");
    return `who:${name}`;
  },
  async (req) => {
    const name = String(req.query.name || "").trim().toLowerCase();
    const disease = WHO_DISEASES.find((d) => d.names.includes(name));
    if (disease) {
      const inds = (await Promise.all(disease.ind.map((i) => whoIndicator(i).catch(() => null)))).filter(Boolean);
      return inds.length ? { kind: "topic", indicators: inds } : null;
    }
    // Country?
    const countries = await getWhoCountries();
    const want = WHO_COUNTRY_ALIASES[name] || name;
    let code = /^[a-z]{3}$/.test(want) ? want.toUpperCase() : null;
    if (!code || !countries.has(code)) {
      code = null;
      for (const [c, t] of countries) {
        const full = String(t).toLowerCase();
        if (full === want || full.replace(/\s*\(.*\)\s*$/, "") === want) { code = c; break; }
      }
    }
    if (!code) return null;
    const results = await Promise.all(WHO_COUNTRY_IND.map(async (ind) => {
      const d = await getJSON(`${GHO}/${ind.code}?$filter=${odata(`SpatialDim eq '${code}'`)}`, { timeoutMs: 15000 }).catch(() => null);
      const rows = rowsFor(d?.value, ind.dim1).sort((a, b) => b.TimeDim - a.TimeDim);
      return rows.length ? { code: ind.code, label: ind.label, unit: ind.unit, value: rows[0].NumericValue, year: rows[0].TimeDim } : null;
    }));
    const indicators = results.filter(Boolean);
    return indicators.length ? { kind: "country", country: countries.get(code), iso3: code, indicators, url: `https://data.who.int/countries/${code}` } : null;
  },
));

export default router;
