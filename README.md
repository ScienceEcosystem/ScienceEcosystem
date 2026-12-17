# ScienceEcosystem

A free, open-source research platform built on open scholarly data: find papers, see how they are cited and what data and code sit behind them, keep a reference library, and check your own work.

**Live site:** https://scienceecosystem.org · **Licence:** [AGPL-3.0](LICENSE)

## What it does

**Find and understand research**
- Search 300M+ works from [OpenAlex](https://openalex.org), including pasted citations and DOIs
- Paper pages: abstract, figures, references and citing papers (filterable), a similar-papers map, how the paper is being cited (citation sentences), open-access PDF links, linked datasets and code, retraction notices
- Pages for researchers, journals (with a Journal Trust Index), institutions, funders and topics
- Built-in PDF reader with annotations, clickable in-text citations, table → CSV, plot → data and a statistics check

**Organise your reading**
- Personal library with folders (shared folders too), PDFs, notes, Zotero sync and Zotero-style item types and fields
- Citations in any CSL style (APA, Vancouver, Nature… or any of Zotero's ~10,000 styles), BibTeX and RIS
- [Browser extension](https://chromewebstore.google.com/detail/scienceecosystem/ikeadbmhdgbfknpppbcbfggghpmmnfjp) for Chrome to save papers and PDFs from publisher pages

**Check and plan**
- [Reference checker](https://scienceecosystem.org/reference-checker.html): looks up every entry of a reference list in Crossref and OpenAlex, flags DOIs that belong to a different work and retracted papers
- [Statistics check](https://scienceecosystem.org/stats-check.html): recomputes p-values from reported t, F, r, χ² and z tests (statcheck-style)
- Screening of a library for systematic reviews (title/abstract and full text) with a PRISMA 2020 flow diagram
- [Sample size & power calculator](https://scienceecosystem.org/sample-size.html) and [randomizer](https://scienceecosystem.org/randomizer.html)
- [Journal finder](https://scienceecosystem.org/journal-finder.html) and a [directory of ~400 research tools](https://scienceecosystem.org/research-tools.html) by field

Data comes from open sources: OpenAlex, Crossref, DataCite, Unpaywall, Semantic Scholar, OpenCitations, Europe PMC, Retraction Watch (via Crossref), GBIF, UniProt and others. Nothing is sold, and there are no ads or trackers ([privacy policy](https://scienceecosystem.org/privacy.html)).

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

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a public service, you must share its source code.
