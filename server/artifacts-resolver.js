// server/artifacts-resolver.js
import fetch from "node-fetch";
import { crossrefFetch } from "./crossref.js";

const REPO_PREFIXES = {
  "10.5281": { name: "Zenodo", url: "https://zenodo.org/record/", type: "auto" },
  "10.6084": { name: "Figshare", url: "https://figshare.com/", type: "auto" },
  "10.17605": { name: "OSF", url: "https://osf.io/", type: "auto" },
  "10.7910": { name: "Harvard Dataverse", url: "https://dataverse.harvard.edu/", type: "Dataset" },
  "10.15468": { name: "GBIF", url: "https://www.gbif.org/", type: "Dataset" },
  "10.26008": { name: "Dryad", url: "https://datadryad.org/", type: "Dataset" },
  "10.48550": { name: "arXiv", url: "https://arxiv.org/", type: "Preprint" },
  "10.25080": { name: "SciPy Proceedings", url: "https://proceedings.scipy.org/", type: "Software" },
  "10.22002": { name: "CaltechDATA", url: "https://data.caltech.edu/", type: "auto" },
  "10.4121": { name: "4TU.ResearchData", url: "https://data.4tu.nl/", type: "auto" },
  "10.5061": { name: "Dryad", url: "https://datadryad.org/", type: "Dataset" },
  "10.17632": { name: "Mendeley Data", url: "https://data.mendeley.com/", type: "auto" },
  "10.24433": { name: "Code Ocean", url: "https://codeocean.com/", type: "Software" },
  "10.1594": { name: "PANGAEA", url: "https://www.pangaea.de/", type: "Dataset" },
  "10.18150": { name: "OpenNeuro", url: "https://openneuro.org/", type: "Dataset" },
  "10.34894": { name: "DataverseNL", url: "https://dataverse.nl/", type: "auto" },
  "10.25919": { name: "CSIRO Data Access Portal", url: "https://data.csiro.au/", type: "auto" }
};

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// OpenAlex throttles anonymous calls from shared hosting IPs (Render): use
// the site's key like the /api/openalex proxy does.
function withOpenAlexKey(url) {
  const key = process.env.OPENALEX_API_KEY;
  if (!key || !/^https:\/\/api\.openalex\.org\//.test(url) || /[?&]api_key=/.test(url)) return url;
  return url + (url.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(key);
}

async function safeFetch(url, opts = {}, timeoutMs = 8000) {
  const keyed = withOpenAlexKey(url);
  if (keyed !== url) {
    // key's daily budget used up (429) → same call on the free pool
    return (await safeFetchOnce(keyed, opts, timeoutMs)) ?? safeFetchOnce(url, opts, timeoutMs);
  }
  return safeFetchOnce(url, opts, timeoutMs);
}

async function safeFetchOnce(url, opts = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      ...opts,
      signal: controller.signal,
      headers: {
        "Accept": "application/json",
        "User-Agent": "ScienceEcosystem/1.0 (+https://scienceecosystem.org)",
        ...(opts.headers || {})
      }
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

async function safeFetchText(url, opts = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      ...opts,
      signal: controller.signal,
      headers: {
        "User-Agent": "ScienceEcosystem/1.0 (+https://scienceecosystem.org)",
        ...(opts.headers || {})
      }
    });
    if (!r.ok) return null;
    return await r.text();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

function normDOI(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/^doi:/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/&[^;]+;/g, "")
    .replace(/&#xa/gi, "")
    .replace(/[\s\u00a0\u2028\u2029]+/g, "")
    .trim()
    .toLowerCase();
}
function doiPrefix(doi) {
  return doi ? doi.split("/")[0] : "";
}
function classifyType(str) {
  const s = String(str || "").toLowerCase();
  if (/\bsoftware\b|\bcode\b|\bscript\b|\bpackage\b|\blibrary\b/.test(s)) return "Software";
  if (/\bdataset\b|\bdata\b|\bdatabase\b/.test(s)) return "Dataset";
  if (/\bworkflow\b|\bpipeline\b/.test(s)) return "Workflow";
  if (/\bpreprint\b|\bpaper\b/.test(s)) return "Preprint";
  return "Other";
}
function jaccard(a, b) {
  const tokenize = s => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
  const A = tokenize(a), B = tokenize(b);
  let inter = 0;
  A.forEach(t => { if (B.has(t)) inter++; });
  const uni = A.size + B.size - inter;
  return uni ? inter / uni : 0;
}
const STOP = new Set(["a","an","the","of","in","on","at","to","for","and","or","with","from","by","is","are","was","were","that","this","these","those","it","its"]);
function shortTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOP.has(w))
    .slice(0, 5)
    .join(" ");
}
function firstAuthorSurname(authors) {
  if (!authors) return "";
  const first = String(authors).split(/[,;]|\band\b/i)[0].trim();
  if (first.includes(",")) return first.split(",")[0].trim();
  const parts = first.split(/\s+/);
  return parts[parts.length - 1] || "";
}

async function fetchDataCite(doi) {
  if (!doi) return [];
  const q = `relatedIdentifiers.identifier:"${doi.replace(/"/g, '\\"')}"`;
  const data = await safeFetch(`https://api.datacite.org/works?query=${encodeURIComponent(q)}&page[size]=100`);
  if (!data?.data?.length) return [];
  return data.data.map(rec => {
    const a = rec.attributes || {};
    const title = (Array.isArray(a.titles) && a.titles[0]?.title) ? a.titles[0].title : (a.title || "");
    const typeGen = String(a.types?.resourceTypeGeneral || "").toLowerCase();
    return {
      source: "DataCite",
      type: typeGen.includes("software") ? "Software" : typeGen.includes("dataset") ? "Dataset" : "Other",
      title: title || a.doi || "DataCite record",
      doi: a.doi || "",
      url: a.url || (a.doi ? `https://doi.org/${a.doi}` : ""),
      repository: a.publisher || "",
      confidence: 90
    };
  });
}

async function fetchZenodoByDOI(doi) {
  if (!doi) return [];
  const queries = [
    `metadata.related_identifiers.identifier:"${doi}"`,
    `related.identifiers.identifier:"${doi}"`
  ];
  for (const q of queries) {
    const data = await safeFetch(`https://zenodo.org/api/records/?q=${encodeURIComponent(q)}&size=50`);
    const hits = data?.hits?.hits;
    if (hits?.length) {
      return hits.map(h => {
        const md = h.metadata || {};
        const typeGen = String(md.resource_type?.type || "").toLowerCase();
        const doiZ = md.doi || h.doi || "";
        return {
          source: "Zenodo",
          type: typeGen.includes("software") ? "Software" : typeGen.includes("dataset") ? "Dataset" : "Other",
          title: md.title || doiZ || "Zenodo record",
          doi: doiZ,
          url: h.links?.html || (doiZ ? `https://doi.org/${doiZ}` : ""),
          repository: "Zenodo",
          version: md.version || "",
          licence: (md.license && (md.license.id || md.license)) || "",
          confidence: 88
        };
      });
    }
  }
  return [];
}

// Supplementary files a publisher registers as Crossref "components" of the
// paper (Frontiers, PLOS, …: <paper DOI>.s001 …). Their own record names the
// file ("Data_Sheet_1.xlsx", "S1 Dataset"), so data files can be told apart
// from figures and documents.
const DATA_FILE_RE = /\.(xlsx?|csv|tsv|ods|txt|zip|gz|tar|7z|rar|json|xml|rdata|rda|rds|sav|dta|sas7bdat|nc|h5|hdf5|mat|fasta|fa|fastq|fq|vcf|gb|gpx|kml|shp|geojson|sqlite|db)$/i;
const DATA_TITLE_RE = /\b(data ?sets?|data ?sheets?|raw data|source data|s\d+ data)\b/i;
async function describeComponent(compDoi) {
  try {
    const r = await crossrefFetch(`https://api.crossref.org/works/${encodeURIComponent(compDoi)}`, { timeoutMs: 6000 });
    if (!r.ok) return null;
    const m = (await r.json())?.message || {};
    let name = String((m.title || [])[0] || "").trim();
    const link = String(m.resource?.primary?.URL || "");
    let file = link.split(/[?#]/)[0];
    // No file name in the record (PLOS): the publisher's redirect names the file.
    if (!name && /^https:\/\//i.test(link) && !DATA_FILE_RE.test(file)) {
      let at = link;
      for (let hop = 0; hop < 4; hop++) {
        const h = await fetch(at, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) }).catch(() => null);
        const loc = h?.headers?.get("location") || "";
        if (!loc) break;
        at = new URL(loc, at).href;
        if (/\.[a-z0-9]{2,8}$/i.test(new URL(at).pathname)) { file = new URL(at).pathname; break; }
      }
    }
    if (!name) {
      const base = decodeURIComponent(file.split("/").pop() || "");
      if (/\.[a-z0-9]{2,8}$/i.test(base)) name = "Supplementary file " + (base.match(/\.s0*(\d+)\./i)?.[1] || "") + " (" + base.split(".").pop().toLowerCase() + ")";
    }
    const isData = DATA_FILE_RE.test(name) || DATA_FILE_RE.test(file) || DATA_TITLE_RE.test(name);
    return { name: name.replace(/ \(/, " (").replace(/file  \(/, "file ("), isData };
  } catch { return null; }
}

async function fetchCrossrefRelations(doi) {
  if (!doi) return [];
  const data = await safeFetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=info@scienceecosystem.org`);
  const rel = data?.message?.relation || {};
  const out = [];
  const components = [];
  for (const [k, arr] of Object.entries(rel)) {
    if (!Array.isArray(arr)) continue;
    for (const r of arr) {
      const rid = normDOI(r.DOI || r.id || "");
      const url = rid ? `https://doi.org/${rid}` : (r.url || "");
      if (!url && !rid) continue;
      const prefix = doiPrefix(rid);
      const fromRepo = !!REPO_PREFIXES[prefix];
      const item = {
        source: "Crossref",
        type: classifyType(k),
        title: rid || k || "Related item",
        doi: rid || "",
        url,
        repository: REPO_PREFIXES[prefix]?.name || "",
        confidence: fromRepo ? 85 : 60
      };
      if (/^has-review$/i.test(k)) {
        item.title = prefix === "10.3410" ? "Faculty Opinions recommendation" : "Published review of this paper";
        if (prefix === "10.3410") item.repository = "Faculty Opinions";
      }
      if (/^has-(component|part)$/i.test(k) && rid) {
        const sn = rid.match(/\.s0*(\d+)$/i);
        if (sn) { item.title = "Supplementary file " + sn[1]; item.repository = "Supplementary material (journal)"; }
        // The article's own figures and tables (PLOS .g001 / .t001) aren't research objects.
        if (/\.[gt]\d{3}$/i.test(rid)) continue;
        components.push(item);
      }
      out.push(item);
    }
  }
  // Name each supplementary file; data files count as datasets.
  const described = await Promise.all(components.slice(0, 12).map(c => describeComponent(c.doi)));
  components.slice(0, 12).forEach((c, i) => {
    const d = described[i];
    if (!d) return;
    if (d.name) c.title = d.name;
    c.repository = "Supplementary material (journal)";
    if (d.isData) { c.type = "Dataset"; c.confidence = 75; }
  });
  return out;
}

// The paper's own reference list (OpenAlex referenced_works): deposits on
// known data/code repositories, plus anything OpenAlex itself types as a
// dataset or software. A cited DataCite deposit that points at its code
// (relatedIdentifiers → GitHub/GitLab, e.g. a Calkit/Zenodo compendium)
// also brings that repository in, so the paper page can check its files.
const CODE_HOST_RE = /^https?:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/\s]+\/[^/\s#?]+/i;
async function codeLinksOfDeposit(doi) {
  const rec = await safeFetch(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, {}, 6000);
  const a = rec?.data?.attributes;
  if (!a) return { typeGeneral: "", repos: [], about: "" };
  const repos = (a.relatedIdentifiers || [])
    .map(r => String(r.relatedIdentifier || ""))
    .map(u => (u.match(CODE_HOST_RE) || [])[0])
    .filter(Boolean)
    .map(u => u.replace(/\.git$/i, ""));
  const about = [(a.descriptions || []).map(d => d.description || "").join(" "), a.types?.resourceType || ""].join(" ");
  return { typeGeneral: String(a.types?.resourceTypeGeneral || "").toLowerCase(), repos: [...new Set(repos)], about };
}

// Single OpenAlex records cost nothing on the key's budget (list calls do).
// 8 at a time keeps well under OpenAlex's 30 requests/second.
async function singleWorks(refs) {
  const out = [];
  const queue = refs.map(r => String(r).split("/").pop());
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const id = queue.shift();
      const w = await safeFetch(`https://api.openalex.org/works/${encodeURIComponent(id)}?select=id,doi,display_name,type&mailto=info@scienceecosystem.org`, {}, 6000);
      if (w?.id) out.push(w);
    }
  }));
  return out;
}

async function fetchOpenAlexCitedRepos(openAlexId) {
  if (!openAlexId) return [];
  const id = String(openAlexId).replace(/^https?:\/\/openalex\.org\//i, "");
  const data = await safeFetch(`https://api.openalex.org/works/${encodeURIComponent(id)}?select=referenced_works,doi&mailto=info@scienceecosystem.org`);
  const refs = (data?.referenced_works || []).slice(0, 200);
  if (!refs.length) return [];

  const BATCH = 50;
  const batches = [];
  for (let i = 0; i < refs.length; i += BATCH) batches.push(refs.slice(i, i + BATCH));
  const results = (await Promise.all(batches.map(async slice => {
    const ids = slice.map(r => `https://openalex.org/${String(r).split("/").pop()}`).join("|");
    const page = await safeFetch(`https://api.openalex.org/works?filter=ids.openalex:${encodeURIComponent(ids)}&select=id,doi,display_name,type&per_page=${BATCH}&mailto=info@scienceecosystem.org`);
    if (page?.results) return page.results;
    // List calls cost budget; when the key's daily budget is used up (429)
    // they fail, single records are free → read this batch one by one.
    return singleWorks(slice);
  }))).flat();

  const picked = [];
  for (const w of results) {
    const doi = normDOI(w.doi || "");
    if (!doi) continue;
    const repo = REPO_PREFIXES[doiPrefix(doi)];
    const oaType = String(w.type || "").toLowerCase();
    if (!repo && oaType !== "dataset" && oaType !== "software") continue;
    if (repo && repo.type === "Preprint") continue; // arXiv: a paper, not a research object
    picked.push({ w, doi, repo, oaType });
  }

  const out = [];
  await Promise.all(picked.slice(0, 12).map(async ({ w, doi, repo, oaType }) => {
    const dc = await codeLinksOfDeposit(doi);
    let type = repo && repo.type !== "auto" ? repo.type
      : oaType === "software" || dc.typeGeneral === "software" ? "Software"
      : oaType === "dataset" || dc.typeGeneral === "dataset" ? "Dataset"
      : classifyType(w.display_name || "");
    // A deposit that archives a code repository / says it reproduces the
    // results is code, whatever its generic type says ("Other" here).
    if (type !== "Software" && dc.repos.length && /reproduc|compendium|\bcode\b|software|script|analysis|pipeline/i.test(dc.about)) type = "Software";
    const name = repo?.name || "";
    out.push({ source: name ? `Cited (${name})` : "Cited in paper", type, title: w.display_name || doi, doi, url: `https://doi.org/${doi}`, repository: name, confidence: 80 });
    for (const u of dc.repos) {
      out.push({ source: `Linked from ${name || "cited deposit"}`, type: "Software", title: u.replace(/^https?:\/\/(www\.)?/i, ""), doi: "", url: u, repository: /github\.com/i.test(u) ? "GitHub" : /gitlab\.com/i.test(u) ? "GitLab" : "", confidence: 80 });
    }
  }));
  return out;
}

async function fetchFigshare(doi, title) {
  const out = [];
  const prefix = doiPrefix(normDOI(doi || ""));
  if (doi && prefix === "10.6084") {
    const data = await safeFetch(`https://api.figshare.com/v2/articles/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ search_for: `"${doi}"`, page_size: 10 })
    });
    if (data?.length) {
      for (const item of data) {
        const sim = title ? jaccard(title, item.title || "") : 0;
        if (title && sim < 0.7) continue;
        out.push({
          source: "Figshare",
          type: classifyType(item.defined_type_name || item.defined_type || ""),
          title: item.title || "Figshare item",
          doi: item.doi ? normDOI(item.doi) : "",
          url: item.url_public_html || (item.doi ? `https://doi.org/${normDOI(item.doi)}` : ""),
          repository: "Figshare",
          confidence: Math.max(60, Math.round(sim * 80))
        });
      }
    }
  }
  if (!out.length && title) {
    const q = shortTitle(title);
    if (q.length > 5) {
      const data = await safeFetch(`https://api.figshare.com/v2/articles/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ search_for: q, page_size: 5 })
      });
      if (data?.length) {
      for (const item of data) {
        const sim = jaccard(title, item.title || "");
        if (sim < 0.7) continue;
        out.push({
            source: "Figshare",
            type: classifyType(item.defined_type_name || ""),
            title: item.title || "Figshare item",
            doi: item.doi ? normDOI(item.doi) : "",
            url: item.url_public_html || "",
            repository: "Figshare",
            confidence: Math.round(40 + sim * 40)
          });
        }
      }
    }
  }
  return out;
}

async function fetchPublisherDoiLinks(doi) {
  if (!doi) return [];
  const html = await safeFetchText(`https://doi.org/${encodeURIComponent(doi)}`, {
    headers: { "Accept": "text/html,application/xhtml+xml" }
  });
  if (!html) return [];
  const out = [];
  const re = /10\.(5281|6084|17605|7910|26008|15468)\/[^\s"<>]+/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = String(m[0]).replace(/[),.;]+$/g, "");
    const clean = normDOI(raw);
    const prefix = doiPrefix(clean);
    const repo = REPO_PREFIXES[prefix];
    if (!repo) continue;
    if (clean.includes("\\xa") || clean.includes("xa")) continue;
    out.push({
      source: "Publisher page",
      type: repo.type === "auto" ? "Dataset" : repo.type,
      title: clean,
      doi: clean,
      url: `https://doi.org/${clean}`,
      repository: repo.name,
      confidence: 70
    });
  }
  return out;
}

// Europe PMC: structured data links + full-text DOI scan
async function fetchEPMCDataLinks(doi) {
  if (!doi) return [];
  const out = [];
  const RE_REPO = /10\.(5281|6084|17605|7910|26008|15468|25080|7910)\/[^\s"'<>),;]+/gi;

  // 1. Core search — returns dataLinksData and fullTextUrlList
  const data = await safeFetch(
    `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:${encodeURIComponent(doi)}&resultType=core&format=json`,
    {}, 10000
  );
  const result = data?.resultList?.result?.[0];
  if (!result) return [];

  // 1a. dataLinksData — directly linked datasets
  const dataLinks = result.dataLinksData || [];
  for (const dl of dataLinks) {
    const url = dl.url || dl.entityUrl || "";
    const rawDoi = dl.accessionNumber || dl.identifier || "";
    const repoName = dl.dataBank || dl.dataSource || "";
    const doiInUrl = url.match(RE_REPO);
    const resolvedDoi = normDOI(rawDoi.includes("/") ? rawDoi : (doiInUrl?.[0] || ""));
    const prefix = doiPrefix(resolvedDoi);
    const repo = REPO_PREFIXES[prefix];
    out.push({
      source: "Europe PMC",
      type: repo ? (repo.type === "auto" ? classifyType(repoName) : repo.type) : classifyType(repoName + " " + (dl.entityType || "")),
      title: dl.entityTitle || dl.identifier || repoName || url,
      doi: resolvedDoi || "",
      url: url || (resolvedDoi ? `https://doi.org/${resolvedDoi}` : ""),
      repository: repoName || repo?.name || "",
      confidence: 90
    });
  }

  // 1b. Scan the abstract for repo DOIs (data availability often ends up in abstracts)
  const abstract = result.abstractText || "";
  if (abstract) {
    let m;
    RE_REPO.lastIndex = 0;
    while ((m = RE_REPO.exec(abstract)) !== null) {
      const clean = normDOI(m[0].replace(/[),.;]+$/, ""));
      if (!clean) continue;
      const prefix = doiPrefix(clean);
      const repo = REPO_PREFIXES[prefix];
      if (!repo) continue;
      const exists = out.some(x => x.doi && normDOI(x.doi) === clean);
      if (!exists) {
        out.push({
          source: "Europe PMC",
          type: repo.type === "auto" ? "Dataset" : repo.type,
          title: clean,
          doi: clean,
          url: `https://doi.org/${clean}`,
          repository: repo.name,
          confidence: 82
        });
      }
    }
  }

  // 2. Full-text XML scan for data availability DOIs (OA papers only)
  const pmcId = result.pmcid || result.pmcId || "";
  if (pmcId && !out.length) {
    const xml = await safeFetchText(
      `https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcId.replace(/^PMC/i,"")}/fullTextXML`,
      {}, 12000
    );
    if (xml) {
      let m2;
      RE_REPO.lastIndex = 0;
      while ((m2 = RE_REPO.exec(xml)) !== null) {
        const clean = normDOI(m2[0].replace(/[),.;]+$/, ""));
        if (!clean) continue;
        const prefix = doiPrefix(clean);
        const repo = REPO_PREFIXES[prefix];
        if (!repo) continue;
        const exists = out.some(x => x.doi && normDOI(x.doi) === clean);
        if (!exists) {
          out.push({
            source: "Europe PMC",
            type: repo.type === "auto" ? "Dataset" : repo.type,
            title: clean,
            doi: clean,
            url: `https://doi.org/${clean}`,
            repository: repo.name,
            confidence: 78
          });
        }
      }
    }
  }

  return out;
}

async function fetchGitHub(title, authors, doi) {
  const surname = firstAuthorSurname(authors);
  const st = shortTitle(title);
  if (!st && !surname) return [];
  const queryParts = [];
  if (st) queryParts.push(st);
  if (surname) queryParts.push(surname);
  const q = queryParts.join(" ").trim();
  if (q.length < 4) return [];

  const data = await safeFetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=5`, {
    headers: {
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
  if (!data?.items?.length) return [];

  const out = [];
  for (const repo of data.items) {
    const repoText = `${repo.name} ${repo.description || ""}`;
    const sim = jaccard(title, repoText);
    const descHasDOI = doi && String(repo.description || "").includes(doi.split("/").pop());
    const score = descHasDOI ? 75 : Math.round(sim * 80);
    if (score < 30) continue;
    out.push({
      source: "GitHub",
      type: "Software",
      title: repo.full_name,
      doi: "",
      url: repo.html_url,
      repository: "GitHub",
      stars: repo.stargazers_count,
      language: repo.language || "",
      confidence: score
    });
  }
  return out;
}

async function fetchZenodoByTitle(title) {
  if (!title) return [];
  const q = shortTitle(title);
  if (q.length < 6) return [];

  const data = await safeFetch(`https://zenodo.org/api/records/?q=${encodeURIComponent(q)}&size=10&sort=mostrecent`);
  const hits = data?.hits?.hits;
  if (!hits?.length) return [];

  return hits
    .map(h => {
      const md = h.metadata || {};
      const sim = jaccard(title, md.title || "");
      const doiZ = md.doi || h.doi || "";
      return {
        source: "Zenodo",
        type: classifyType(String(md.resource_type?.type || "")),
        title: md.title || doiZ || "Zenodo record",
        doi: doiZ,
        url: h.links?.html || (doiZ ? `https://doi.org/${doiZ}` : ""),
        repository: "Zenodo",
        version: md.version || "",
        confidence: Math.round(sim * 70)
      };
    })
    .filter(x => x.confidence >= 30);
}

function dedup(items) {
  const seen = new Map();
  const out = [];
  for (const item of items) {
    const key = item.doi
      ? `doi:${normDOI(item.doi)}`
      : `url:${String(item.url || "").toLowerCase().replace(/\/$/, "")}`;
    if (!key || key === "doi:" || key === "url:") { out.push(item); continue; }
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
      out.push(item);
    } else if (item.confidence > existing.confidence) {
      existing.confidence = item.confidence;
      existing.source = item.source;
    }
  }
  return out;
}

export async function resolveArtifacts({ doi, title, authors, openAlexId, minConfidence = 25 } = {}) {
  const cleanDOI = normDOI(doi || "");

  const [
    datacite,
    zenodoDOI,
    crossref,
    openalexCited,
    figshare,
    github,
    publisherDois,
    epmcLinks
  ] = await Promise.all([
    fetchDataCite(cleanDOI),
    fetchZenodoByDOI(cleanDOI),
    fetchCrossrefRelations(cleanDOI),
    fetchOpenAlexCitedRepos(openAlexId || ""),
    fetchFigshare(cleanDOI, title || ""),
    fetchGitHub(title || "", authors || "", cleanDOI),
    fetchPublisherDoiLinks(cleanDOI),
    fetchEPMCDataLinks(cleanDOI)
  ]);

  let all = [
    ...datacite,
    ...zenodoDOI,
    ...crossref,
    ...openalexCited,
    ...figshare,
    ...github,
    ...publisherDois,
    ...epmcLinks
  ];

  const hasHighConfidence = all.some(x => x.confidence >= 70);
  if (!hasHighConfidence && title) {
    const zenodoTitle = await fetchZenodoByTitle(title);
    all.push(...zenodoTitle);
  }

  all = all.filter(x => {
    if (!x.url && !x.doi) return false;
    if (x.url && !x.url.startsWith("http")) return false;
    return true;
  });

  all = dedup(all);
  all = all.filter(x => x.confidence >= minConfidence);

  const typeOrder = { Software: 0, Dataset: 1, Workflow: 2, Other: 3, Preprint: 4 };
  all.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return (typeOrder[a.type] ?? 5) - (typeOrder[b.type] ?? 5);
  });

  return all.map(x => ({
    provenance: x.source || "Unknown",
    type: x.type || "Other",
    title: x.title || x.doi || x.url || "Untitled",
    doi: x.doi || "",
    url: x.url || (x.doi ? `https://doi.org/${x.doi}` : ""),
    repository: x.repository || "",
    version: x.version || "",
    licence: x.licence || "",
    confidence: x.confidence,
    ...(x.stars !== undefined ? { stars: x.stars, language: x.language || "" } : {})
  }));
}
