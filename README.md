# ScienceEcosystem

**A free, open-source research platform built on open scholarly data.**
Find papers and see how they are cited, what data and code sit behind them and how trustworthy the journal is; keep a reference library with PDFs; read and annotate papers; and check your own work before you submit it — all in one place, without ads or tracking.

**Live site:** https://scienceecosystem.org · **Licence:** [AGPL-3.0](LICENSE) · **Sign-in:** ORCID (only needed for the library and your profile)

---

## Contents

- [Search and discovery](#search-and-discovery)
- [Paper pages](#paper-pages)
- [Researcher profiles](#researcher-profiles)
- [Topic pages](#topic-pages)
- [Journals, institutions, publishers and funders](#journals-institutions-publishers-and-funders)
- [Library](#library)
- [PDF reader](#pdf-reader)
- [Citing and exporting](#citing-and-exporting)
- [Tools for checking and planning research](#tools-for-checking-and-planning-research)
- [Dashboard and following](#dashboard-and-following)
- [Browser extension](#browser-extension)
- [For AI assistants (MCP)](#for-ai-assistants-mcp)
- [How it is built](#how-it-is-built)
- [Data sources](#data-sources)
- [Run it yourself](#run-it-yourself)

---

## Search and discovery

- Search **300M+ works** from [OpenAlex](https://openalex.org) by keyword, title, author or DOI, with filters for author, journal, institution, publisher, funder, minimum citations and "has a free PDF".
- **Paste a whole reference** ("Lodge et al. 1998 Australian Journal of Ecology 23:53–67") and it is matched to the right paper through Crossref.
- Researchers, journals, institutions, publishers, funders and topics are searchable too.

## Paper pages

Every paper has its own page with:

- Title, authors, journal and institutions (with hover cards), year, abstract and figures (Europe PMC).
- **References and citing papers**, each searchable, sortable and filterable by type, with open-access PDF links found automatically (Unpaywall and more).
- **How the paper is being cited** — the actual sentences from citing papers (Semantic Scholar), not just a count.
- **Similar Papers Map** — an interactive citation network.
- **Reproducibility**: linked datasets and code (Zenodo, Dryad, Figshare, OSF, GitHub, DataCite), whether the code is archived in Software Heritage, and a one-click Binder launch when a repository can run.
- **Journal & quality**: Journal Trust Index, peer-review reports and post-publication reviews where published, retraction and correction notices (Retraction Watch via Crossref), and a link between a preprint and its published version (bioRxiv/medRxiv, Crossref).
- **Real-world impact**: Altmetric attention score; for machine-learning papers, the Hugging Face models, datasets and Spaces that cite them.
- **Author's note** — authors can add a public note to their own paper (for example to point to a correction or follow-up).
- Pages are rendered on the server too, so search engines, reference managers (Google Scholar tags, Zotero) and AI tools can read them.

## Researcher profiles

- Publications, citation and publication trends, co-authors, career timeline, research areas and an Open Science Portfolio.
- **"Who cited me"**, with the citing sentence where available.
- Researchers can **claim their profile** with ORCID, **merge duplicate author IDs** into one profile, and add links (GitHub, Google Scholar, website…) and several affiliations — prefilled from ORCID and OpenAlex.
- Export the publication list as BibTeX or as a printable CV.

## Topic pages

A page for any concept, species, protein, disease, place or field:

- Wikipedia overview with linked terms, influential papers, key people, related topics and the research landscape over time.
- **Field data panels**, depending on the topic:
  - **Species** — GBIF occurrence map, iNaturalist observations and photos, IUCN Red List status, eBird, xeno-canto sounds, OBIS/WoRMS for marine life, Catalogue of Life, a PhyloPic silhouette and an Open Tree of Life cladogram.
  - **Proteins and molecules** — UniProt, PDB structures, AlphaFold 3D model with confidence colouring, STRING interaction network, ChEMBL compounds, Materials Project.
  - **Health** — WHO Global Health Observatory indicators, ClinicalTrials.gov studies.
  - **Places and the Earth** — World Bank and WHO country indicators, GeoNames, USGS earthquakes, PANGAEA data sets.
  - **Space** — NASA Exoplanet Archive.

## Journals, institutions, publishers and funders

- **Journal Trust Index (JTI)** — a 0–100 score from openness, recognition, scale and integrity, with a hover card that explains each part; known predatory publishers are flagged.
- Journal pages: metadata, subjects, trends, all articles (search and year filter), and the journal's own **citation style** — download the `.csl` or use it straight away in the Cite panel.
- **Journal finder** to choose where to publish.
- Pages for institutions, publishers and funders with their output, top researchers and trends.

## Library

A full reference manager in the browser:

- Save papers from anywhere on the site (or with the browser extension); the "Saved ✓" button opens the entry in the library and lets you put a paper in **several folders** at once.
- Nested folders, **shared folders** (viewer or editor roles, invite links), trash, notes, tags and a "recently added" list.
- **Add by DOI, ISBN or PDF** — metadata is retrieved automatically, and missing volume, issue, pages, publisher, place and edition are filled in from OpenAlex, Crossref, the Library of Congress and Open Library.
- **Zotero's 42 item types and their fields** (book section, thesis, report, patent, dataset, software…), with editors, translators and other creator roles.
- **Zotero sync** — import your Zotero library with all fields.
- PDF storage, so your papers open in the reader on any device.
- **Systematic-review screening** of any folder: title/abstract then full text, keyboard shortcuts, exclusion reasons, keyword highlighting, and a **PRISMA 2020 flow diagram** (SVG/PNG) built from your decisions.
- Cite or export the whole library, a folder or a selection.

## PDF reader

- Highlights, notes and pinned comments, search, outline, and lists of figures, tables and references.
- **Clickable in-text citations** — "(Smith et al., 2019)" or "[12]" opens the cited paper with its abstract and a Save button, even when the PDF itself has no links.
- **Table → CSV** — draw a box around a table (or pick it from the list) and get an editable grid to copy into Excel or download; works on rotated tables and, through text recognition, on tables that are images.
- **Plot → data** — read the numbers behind a chart (vector charts are read exactly; picture charts by setting the axes and tracing a colour).
- **Statistics check** — recompute every reported p-value in the paper (see below).
- Text recognition (OCR) for scanned pages, all in the browser.

## Citing and exporting

- One Cite panel everywhere: **APA, MLA, Chicago, Harvard, Vancouver, IEEE, Nature, the journal's own style, or any of Zotero's ~10,000 CSL styles**.
- **BibTeX and RIS** for any selection; copies keep italics when pasted into Word or Google Docs.
- Metadata is taken from the publisher record (Crossref) and your own edits, so exports are complete.

## Tools for checking and planning research

| Tool | What it does |
|---|---|
| [Reference checker](https://scienceecosystem.org/reference-checker.html) | Paste a reference list; each entry is looked up in Crossref and OpenAlex. Flags references that can't be found, DOIs that belong to a different paper, and **retracted** papers; export the verified list or add it to your library. |
| [Statistics check](https://scienceecosystem.org/stats-check.html) | Recomputes p-values from reported t, F, r, χ² and z tests (statcheck-style) and flags inconsistencies and decision errors. Paste text or open a PDF — nothing is uploaded. |
| [Sample size & power](https://scienceecosystem.org/sample-size.html) | t-tests, ANOVA, correlation, proportions and chi-square; sample size or power, power curves and a ready methods sentence (matches G\*Power and R `pwr`). |
| [Randomizer](https://scienceecosystem.org/randomizer.html) | Random group assignment (permuted blocks, balanced, simple) and random numbers, reproducible with a seed. |
| Screening + PRISMA | In the library — see above. |
| [Journal finder](https://scienceecosystem.org/journal-finder.html) | Find a fitting journal and check its Journal Trust Index. |
| [Research tools directory](https://scienceecosystem.org/research-tools.html) | ~400 hand-checked tools across 10 fields (from ecology and chemistry to humanities and machine learning), filterable by field, task and price. |

## Dashboard and following

- Follow researchers and journals and see their new papers.
- **Saved search alerts**.
- **Recently cited you** — new papers citing your work.

## Browser extension

The ScienceEcosystem extension for [Chrome](https://chromewebstore.google.com/detail/scienceecosystem/ikeadbmhdgbfknpppbcbfggghpmmnfjp) and [Firefox](https://addons.mozilla.org/firefox/addon/scienceecosystem/) saves the paper you are reading — and its PDF — from any publisher site in one click (Alt+Shift+S), and shows the journal's Trust Index.

## For AI assistants (MCP)

ScienceEcosystem is also a remote **MCP server** (`https://scienceecosystem.org/mcp`). With a personal token from your profile settings, Claude or any MCP-compatible assistant can search papers, read paper details, look up journals, check reproducibility, format citations, and search, list and add to your library.

## How it is built

- **Open data only**: everything shown comes from open, documented sources (below); nothing is scraped from behind paywalls.
- **Private by design**: one sign-in cookie, no ads, no trackers, no selling of data. Visitor counts are anonymous daily totals ([privacy policy](https://scienceecosystem.org/privacy.html)).
- **Accessible**: WCAG 2.1 AA pass; works on phones; installable as an app (PWA) with an offline fallback.
- **Stack**: Node.js + Express, PostgreSQL, plain JavaScript in the browser (no framework), pdf.js, citeproc-js, vis-network, Tesseract.js; PDFs stored in Cloudflare R2.

## Data sources

OpenAlex · Crossref · DataCite · Unpaywall · Semantic Scholar · OpenCitations · CORE · Europe PMC · Retraction Watch (via Crossref) · bioRxiv/medRxiv · Zenodo · OSF · GitHub · Software Heritage · Hugging Face · Altmetric · ORCID · Zotero styles (CSL) · Library of Congress · Open Library · Wikipedia & Wikidata · GBIF · iNaturalist · IUCN Red List · eBird · xeno-canto · OBIS · WoRMS · Catalogue of Life · PhyloPic · Open Tree of Life · UniProt · RCSB PDB · AlphaFold · STRING · ChEMBL · Materials Project · WHO GHO · ClinicalTrials.gov · World Bank · GeoNames · USGS · PANGAEA · NASA Exoplanet Archive

Thank you to all of them for making their data open.

## Run it yourself

Requirements: Node.js 18–22 and PostgreSQL. The server creates its tables on first start.

```bash
git clone https://github.com/ScienceEcosystem/ScienceEcosystem.git
cd ScienceEcosystem
npm install
cp .env.example .env   # then edit it
npm start              # http://localhost:5173
```

Settings in `.env`:

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | PostgreSQL connection (required) |
| `SESSION_SECRET` | signing session cookies (required) |
| `ORCID_CLIENT_ID`, `ORCID_CLIENT_SECRET`, `ORCID_REDIRECT_URI` | sign-in with ORCID (library, profiles) |
| `OPENALEX_MAILTO`, `OPENALEX_API_KEY` | OpenAlex polite pool / higher limits (optional) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_KEY`, `R2_BUCKET` | storing uploaded PDFs in Cloudflare R2 (optional; local disk otherwise) |
| `SEMANTIC_SCHOLAR_API_KEY`, `CORE_API_KEY`, `LENS_API_KEY` | higher limits for those sources (optional) |
| `IUCN_API_TOKEN`, `EBIRD_API_KEY`, `XENO_CANTO_API_KEY`, `GEONAMES_USERNAME`, `MATERIALS_PROJECT_API_KEY` | extra panels on topic pages (optional) |

Code layout: `server/` (Express app, API routes, citation engine, integrations), `routes/` (paper routes), `scripts/` (browser JavaScript per page), `*.html` (pages), `assets/csl/` (citation styles and locales), `extension/` (browser extension).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Ideas and bug reports from researchers are just as valuable as code.

## Licence

[GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a public service, you must share its source code.
