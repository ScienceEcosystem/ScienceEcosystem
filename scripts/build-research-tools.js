// Regenerates the pre-rendered <article class="tool-card"> blocks in
// research-tools.html from scripts/tools-catalog-data.js.
//
// research-tools.html MUST stay a static, pre-rendered HTML file (no runtime
// fetch of tool data) — Safari has a parser bug on very long lines that, in a
// past version of this page, corrupted the DOM when tool data was loaded as a
// big inline JSON/JS blob, leaving the page with no tools showing for over a
// week. This script only runs at edit time, on your machine; its output is
// committed like any other file.
//
// Usage:
//   1. Edit scripts/tools-catalog-data.js (add/change a tool entry)
//   2. node scripts/build-research-tools.js
//   3. Check the diff, then commit research-tools.html + the data file.
'use strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { toolCategories } from './tools-catalog-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const targetPath = path.join(__dirname, '..', 'research-tools.html');

const START = '<!-- TOOLS:AUTOGEN:START -->';
const END = '<!-- TOOLS:AUTOGEN:END -->';

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Field (discipline) filter: each category belongs to one field; tools in
// general-purpose categories (writing, reference managers, search…) are
// "General (any field)". A tool can override with its own `field`.
const GENERAL = 'General (any field)';
const FIELD_BY_CAT = {
  'Biodiversity & ecology': 'Ecology & environment', 'Citizen science': 'Ecology & environment',
  'Environment & land cover': 'Ecology & environment', 'Ocean & marine': 'Ecology & environment',
  'Water & limnology': 'Ecology & environment', 'Agriculture & land use': 'Ecology & environment',
  'Climate data & modeling': 'Earth & climate science', 'Earth observation & remote sensing': 'Earth & climate science',
  'Risk & hazards': 'Earth & climate science', 'Mapping & GIS': 'Earth & climate science',
  'Open data portals': 'Earth & climate science',
  'Genomics & phylogenetics': 'Biology & life sciences', 'Molecular & cell biology': 'Biology & life sciences',
  'Lab notebooks & protocols': 'Biology & life sciences', 'Imaging & analysis': 'Biology & life sciences',
  'Medicine & public health': 'Medicine & health', 'Systematic reviews': 'Medicine & health',
  'Chemistry & materials': 'Chemistry & materials',
  'Physics & astronomy': 'Physics & astronomy',
  'Mathematics': 'Mathematics & statistics', 'Computation & math': 'Mathematics & statistics',
  'Statistics': 'Mathematics & statistics', 'Stats & modeling': 'Mathematics & statistics',
  'Computer science & ML': 'Computer science & engineering', 'Engineering & simulation': 'Computer science & engineering',
  'Experiment design': 'Psychology & social sciences', 'Surveys & online studies': 'Psychology & social sciences',
  'Qualitative analysis': 'Psychology & social sciences', 'Social science data': 'Psychology & social sciences',
  'Study design & randomization': 'Psychology & social sciences',
  'Digital humanities': 'Humanities & languages', 'Linguistics': 'Humanities & languages',
  'Digital collections': 'Humanities & languages',
};


// ── Our own tools ─────────────────────────────────────────────────────────
// Shown first, in a pinned "Built into ScienceEcosystem" group. `alsoIn` lists
// catalog categories the tool also belongs to: picking one of those categories
// (or its field) in the filters keeps our tool visible next to the external
// ones, so it is findable without being duplicated.
const BUILT_IN_CAT = 'Built into ScienceEcosystem';
const BUILT_IN = [
  { name: 'Screening & PRISMA diagram', href: 'library.html', where: 'Library → Screen',
    desc: 'Screen a collection for a systematic review: title/abstract then full text, include/maybe/exclude with keyboard shortcuts, exclusion reasons, keyword highlighting, and a PRISMA 2020 flow diagram (SVG/PNG).',
    alsoIn: ['Systematic reviews', 'Literature review tool'], search: 'screening systematic review prisma flow diagram include exclude covidence rayyan abstract full text' },
  { name: 'Sample size & power calculator', href: 'sample-size.html',
    desc: 'Sample size or power for t-tests, ANOVA, correlation, proportions and chi-square — exact noncentral distributions (matches G*Power and R pwr), power curve, dropout, and a methods sentence.',
    alsoIn: ['Statistics', 'Stats & modeling', 'Experiment design', 'Study design & randomization'], search: 'sample size power analysis calculator g*power effect size cohen t-test anova chi-square correlation proportions' },
  { name: 'Randomizer', href: 'randomizer.html',
    desc: 'Random group assignment (permuted blocks, balanced or simple) and random number sets, reproducible from a seed, with CSV download and a methods sentence.',
    alsoIn: ['Study design & randomization', 'Experiment design'], search: 'randomizer random assignment allocation blocks seed random numbers randomization trial' },
  { name: 'Reference checker', href: 'reference-checker.html',
    desc: 'Paste a reference list: each reference is checked against Crossref and OpenAlex, with DOI mismatches and retractions flagged; export to any style or add to your library.',
    alsoIn: ['Citation helper', 'Reference management'], search: 'reference checker verify citations doi retraction bibliography fake references' },
  { name: 'Journal finder', href: 'journal-finder.html',
    desc: 'Find a journal for your manuscript, with open-access status, APCs and the Journal Transparency Index (JTI).',
    alsoIn: ['Publisher', 'Publishing & archiving'], search: 'journal finder where to publish open access apc jti journal selection' },
  { name: 'Library & PDF reader', href: 'library.html',
    desc: 'Save papers into collections with tags and notes, store and read PDFs, find duplicates, sync with Zotero, and export BibTeX/RIS.',
    alsoIn: ['Reference management', 'Reading'], search: 'library reference manager pdf reader collections zotero sync bibtex ris duplicates' },
  { name: 'Table → CSV & Plot → data', href: 'library.html', where: 'PDF reader → Info tab',
    desc: 'In the PDF reader: draw a box around a table to get it as CSV/Excel, or around a chart to get its data points — read exactly from the PDF for vector charts (axes from the tick labels, series named from the legend), traced by colour for charts that are images.',
    alsoIn: ['Data extraction & digitizing'], search: 'table extraction pdf csv excel tabula plot digitizer graph chart data points extract numbers webplotdigitizer scatter line bar meta-analysis' },
  { name: 'Statistics check', href: 'stats-check.html',
    desc: 'Recomputes the p-value of every t, F, r, χ² and z result reported the APA way (statcheck method) and flags inconsistencies and decision errors — paste text, open a PDF, or check the paper you are reading.',
    alsoIn: ['Statistics', 'Stats & modeling', 'Post-publication review', 'Writing & collaboration'], search: 'statcheck statistics check p-value recompute consistency apa t-test f-test anova chi-square correlation z decision error reporting errors peer review manuscript' },
  { name: 'Cite panel', href: 'paper.html?id=W3103727569', where: 'every paper',
    desc: 'Cite any paper in APA, MLA, Chicago, Harvard, Vancouver, IEEE, Nature or any of 10,000 journal styles (CSL); BibTeX and RIS; pastes into Word with formatting.',
    alsoIn: ['Citation helper', 'Reference management'], search: 'cite citation formatter apa mla chicago harvard vancouver csl bibtex ris' },
  { name: 'Similar Papers Map', href: 'paper.html?id=W3103727569', where: 'every paper',
    desc: 'A citation-network map of related papers on every paper page — references, citing papers and their links, to explore a field from one paper.',
    alsoIn: ['Literature review tool', 'Bibliometrics & science mapping'], search: 'similar papers map citation network graph connected papers literature map related' },
  { name: 'Paper search', href: 'search.html',
    desc: 'Search 300M+ works (OpenAlex) by keyword, author or DOI — or paste a full reference to go straight to the paper.',
    alsoIn: ['Search engine'], search: 'search papers openalex doi citation author scholarly search engine' },
  { name: 'Topic pages with live data', href: 'topic.html?id=Panthera_leo', where: 'topic pages',
    desc: 'Every topic brings together Wikipedia, key papers and authors, and live data: GBIF maps, iNaturalist, IUCN, eBird, xeno-canto, PhyloPic and Open Tree for species; UniProt, AlphaFold, STRING for proteins; WHO and World Bank for diseases and countries.',
    alsoIn: ['Biodiversity & ecology', 'Research database'], search: 'topic pages species biodiversity gbif inaturalist iucn protein alphafold who health wikipedia' },
  { name: 'Browser extension', href: 'https://chromewebstore.google.com/detail/scienceecosystem/ikeadbmhdgbfknpppbcbfggghpmmnfjp', external: true,
    desc: 'Save papers and PDFs to your library from publisher pages, with the journal\'s JTI shown in the popup. For Chrome and Firefox (addons.mozilla.org/firefox/addon/scienceecosystem).',
    alsoIn: ['Reference management'], search: 'browser extension chrome firefox save paper pdf connector' },
];

// ── External tools whose data we show on our own pages ───────────────────
// Keyed by the exact catalog name. A small note on the card says where.
const ON_SITE = {
  'WebPlotDigitizer': ['PDF reader → Plot → data: chart data read straight from the PDF', null],
  'PlotDigitizer': ['PDF reader → Plot → data: chart data read straight from the PDF', null],
  'Engauge Digitizer': ['PDF reader → Plot → data: chart data read straight from the PDF', null],
  'Tabula': ['PDF reader → Table → CSV', null],
  'GBIF': ['species topic pages: occurrence map and records', 'topic.html?id=Panthera_leo'],
  'iNaturalist': ['species topic pages: recent observations and photos', 'topic.html?id=Panthera_leo'],
  'IUCN Red List': ['species topic pages: Red List status', 'topic.html?id=Panthera_leo'],
  'eBird': ['bird topic pages: recent sightings', null],
  'OBIS': ['marine species topic pages', null],
  'World Register of Marine Species (WoRMS)': ['marine species topic pages: taxonomy', null],
  'PhyloPic': ['species topic pages: silhouette', 'topic.html?id=Panthera_leo'],
  'Open Tree of Life': ['species topic pages: family tree of close relatives', 'topic.html?id=Panthera_leo'],
  'UniProt': ['protein topic pages', 'topic.html?id=Insulin'],
  'AlphaFold Protein Structure Database': ['protein topic pages: confidence and 3D model', 'topic.html?id=Insulin'],
  'STRING': ['protein topic pages: interaction partners', 'topic.html?id=Insulin'],
  'RCSB Protein Data Bank': ['protein and compound topic pages: structures', null],
  'ChEMBL': ['compound topic pages', null],
  'Materials Project': ['material topic pages', null],
  'NASA Exoplanet Archive': ['astronomy topic pages', null],
  'WHO Global Health Observatory': ['disease and country topic pages: global trends', 'topic.html?id=Malaria'],
  'World Bank Open Data': ['country topic pages: indicators', null],
  'ClinicalTrials.gov': ['medical topic pages: trials', null],
  'PANGAEA': ['earth-science topic pages: datasets', null],
  'Hugging Face': ['machine-learning paper pages: models, datasets and demos that use the paper', null],
  'Software Heritage': ['paper pages: whether linked code is archived', null],
  'Binder': ['paper pages: "Run in Binder" for linked code', null],
  'bioRxiv': ['paper pages: preprint ↔ published version link', null],
  'Unpaywall': ['every paper: free legal PDF links', null],
  'Crossref': ['paper pages, Cite panel and Reference checker', null],
  'DataCite': ['paper pages: dataset and software DOIs', null],
  'Zenodo': ['paper pages: linked data and code', null],
  'Open Science Framework (OSF)': ['paper pages: linked projects', null],
  'GitHub': ['paper pages: linked repositories', null],
  'Semantic Scholar': ['paper pages: how a paper is cited (citing sentences)', null],
  'Altmetric': ['paper pages: attention badge', null],
  'Europe PMC': ['paper pages: figures', null],
  'OpenAlex': ['search, paper, author, journal and topic pages (our main data source)', null],
  'ORCID': ['sign-in and profile import', null],
  'Zotero': ['library: two-way sync; Cite panel: any Zotero style', null],
  'Connected Papers': ['similar idea built in: the Similar Papers Map on every paper page', null],
  'CORE': ['paper pages: open-access PDF links', null],
  'statcheck': ['same check built in: Statistics check page and PDF reader → Σ Check statistics', 'stats-check.html'],
  'PRISMA 2020 flow diagram app': ['built in: Library → Screen → PRISMA 2020 tab', null],
  'Retraction Watch Database': ['paper pages and Reference checker flag retracted papers', 'reference-checker.html'],
  'Abstrackr': ['similar idea built in: Library → Screen (include/exclude, reasons, PRISMA)', null],
  'Colandr': ['similar idea built in: Library → Screen (include/exclude, reasons, PRISMA)', null],
  'Citation Gecko': ['similar idea built in: the Similar Papers Map on every paper page', null],
};

function renderTool(t, cat) {
  const field = t.field || FIELD_BY_CAT[cat] || GENERAL;
  let attrs = `data-cat="${escAttr(cat)}" data-field="${escAttr(field)}" data-cost="${escAttr(t.cost)}" data-search="${escAttr(t.search + ' ' + field.toLowerCase() + (ON_SITE[t.name] ? ' scienceecosystem integrated on site' : ''))}"`;
  if (t.geo) attrs += ` data-geo="${escAttr(t.geo)}"`;
  if (t.userlevel) attrs += ` data-userlevel="${escAttr(t.userlevel)}"`;
  if (t.taxon) attrs += ` data-taxon="${escAttr(t.taxon)}"`;

  const linkText = t.linkText || t.name;
  let html = '';
  html += `<article class="tool-card" ${attrs} style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:1rem;display:flex;flex-direction:column;gap:.5rem;">\n`;
  html += `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem;"><span style="display:flex;align-items:center;gap:.4rem;min-width:0;"><img src="https://www.google.com/s2/favicons?sz=32&amp;domain=${escAttr(t.domain)}" alt="" loading="lazy" width="16" height="16" style="border-radius:3px;flex-shrink:0;" data-fallback="letter"><span style="font-size:.9rem;font-weight:700;color:#0f172a;">${escText(t.name)}</span></span><span style="font-size:.72rem;background:#f1f5f9;color:#374151;padding:2px 7px;border-radius:10px;flex-shrink:0;">${escText(t.cost)}</span></div>\n`;
  html += `<p style="font-size:.82rem;color:#475569;margin:0;line-height:1.45;">${escText(t.desc)}</p>\n`;
  if (t.openSource) {
    html += `<span style="font-size:.72rem;background:#dcfce7;color:#166534;padding:2px 7px;border-radius:10px;display:inline-block;">Open-source</span>\n`;
  }
  const on = ON_SITE[t.name];
  if (on) {
    const what = on[1] ? `<a href="${escAttr(on[1])}">${escText(on[0])}</a>` : escText(on[0]);
    html += `<p class="tool-onsite"><img src="assets/logos_se/icon-192.png" alt="" width="14" height="14"><span>On ScienceEcosystem: ${what}</span></p>\n`;
  }
  html += `<div style="margin-top:auto;padding-top:.25rem;"><a href="${escAttr(t.link)}" target="_blank" rel="noopener noreferrer" style="font-size:.8rem;color:#2e7f9f;text-decoration:none;font-weight:600;">Visit ${escText(linkText)} →</a></div>\n`;
  html += `</article>`;
  return html;
}


function renderBuiltIn(t) {
  const fields = [...new Set(t.alsoIn.map((c) => FIELD_BY_CAT[c] || GENERAL))];
  const attrs = `data-cat="${escAttr(BUILT_IN_CAT)}" data-also-cats="${escAttr(t.alsoIn.join('|'))}" data-field="${GENERAL}" data-also-fields="${escAttr(fields.join('|'))}" data-cost="Free" data-builtin="1" data-search="${escAttr((t.name + ' ' + t.desc + ' ' + t.search + ' scienceecosystem built in ' + t.alsoIn.join(' ')).toLowerCase())}"`;
  const target = t.external ? ' target="_blank" rel="noopener"' : '';
  let html = `<article class="tool-card tool-card-builtin" ${attrs}>\n`;
  html += `<div class="tb-head"><span class="tb-name"><img src="assets/logos_se/icon-192.png" alt="" width="18" height="18"> ${escText(t.name)}</span><span class="tb-badge">Built in · Free</span></div>\n`;
  html += `<p class="tb-desc">${escText(t.desc)}</p>\n`;
  html += `<p class="tb-cats">Also in: ${t.alsoIn.map(escText).join(' · ')}</p>\n`;
  html += `<div class="tb-go"><a href="${escAttr(t.href)}"${target}>Open${t.where ? ' (' + escText(t.where) + ')' : ''} →</a></div>\n`;
  html += `</article>`;
  return html;
}
function renderBuiltInGroup() {
  let html = `<div class="tool-category tool-category-builtin" data-cat="${escAttr(BUILT_IN_CAT)}">\n`;
  html += `<h2>${escText(BUILT_IN_CAT)} <span>our own tools, free, no account needed for most</span></h2>\n`;
  html += `<div class="tb-grid">\n` + BUILT_IN.map(renderBuiltIn).join('\n') + `\n</div>\n</div>`;
  return html;
}

function renderCategory(c) {
  let html = '';
  html += `<div class="tool-category" data-cat="${escAttr(c.cat)}">\n`;
  html += `<h2 style="font-size:.95rem;font-weight:700;color:#374151;margin:0 0 .75rem;padding-bottom:.4rem;border-bottom:1px solid #e5e7eb;">${escText(c.cat)}</h2>\n`;
  html += `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:.75rem;">\n`;
  html += c.tools.map((t) => renderTool(t, c.cat)).join('\n') + '\n';
  html += `</div>\n`;
  html += `</div>`;
  return html;
}

let total = 0;
const sorted = [...toolCategories].sort((a, b) => a.cat.localeCompare(b.cat));
const generated = renderBuiltInGroup() + '\n' + sorted.map((c) => {
  total += c.tools.length;
  return renderCategory(c);
}).join('\n');

const src = fs.readFileSync(targetPath, 'utf8');
const startIdx = src.indexOf(START);
const endIdx = src.indexOf(END);
if (startIdx === -1 || endIdx === -1) {
  console.error(`Could not find ${START} / ${END} markers in research-tools.html`);
  process.exit(1);
}

const before = src.slice(0, startIdx + START.length);
const after = src.slice(endIdx);
const out = before + '\n' + generated + '\n' + after;

fs.writeFileSync(targetPath, out);
console.log(`Regenerated ${total} tool cards across ${toolCategories.length} categories, plus ${BUILT_IN.length} built-in tools.`);
const missing = Object.keys(ON_SITE).filter((n) => !toolCategories.some((c) => c.tools.some((t) => t.name === n)));
if (missing.length) console.warn('ON_SITE names not in the catalog:', missing.join(', '));
