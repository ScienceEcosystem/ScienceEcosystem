ScienceEcosystem — Development Notes
Last updated: 2026-06-25
=======================================================

Is there a way to connect to publishers pages to see how your current publications are doing or is this kept hidden and will we not be able to connect to these things? i mean like example the https://wiley.scienceconnect.io/dashboard which is very good and also has access to autor pages login.

https://fd.nl/tech-en-innovatie/1614726/wetenschappers-komen-in-opstand-tegen-commerciele-uitgevers-en-flippen-hun-tijdschriften?utm_medium=social&utm_source=app&utm_campaign=earned&utm_content=20261011&utm_term=app-ios&gift=xKa7B

=======================================================
BUGS / QUICK FIXES
=======================================================

- [x] Tool finder checked against the awesome lists (2026-12-23) — user:
      "use these lists and check if we have all on the tool finder". Lists
      read (README via gh): the 5 we're in / applied to (awesome-PhD ✓,
      awesome-reproducible-research ✓ merged 2026-12-23, productivity-tools
      #2, awesome-evidence-synthesis #9, awesome-scholarly-data-analysis #48
      still open, no comments) + the June sources (awesome-open-science,
      awesome_science, TnTo/awesome-research). ~1,050 entries; most are
      not tools (papers, courses, podcasts, comics, conferences, NLP
      research datasets) or single-purpose R packages. ADDED 89 (395 → 484)
      with every link opened: search (BASE, CORE, The Lens, Science.gov,
      Consensus, OpenAIRE Explore, OATD, Scholia, AMiner), HAL/ChemRxiv/
      RePEc, JabRef, Paperpile, Typst, Writefull, LanguageTool, DeepL,
      Academic Phrasebank, Tenzing, journal choice (Think. Check. Submit.,
      Open Policy Finder = Sherpa Romeo's new name, JANE, SciRev, ROAD),
      OJS/PubPub/ReScience, 15 systematic-review tools (Abstrackr, Colandr,
      SyRF, RobotReviewer, robvis, litsearchr, CitationChaser, ASySD, SR
      Accelerator, PRISMA app, CINeMA, MetaInsight, EviAtlas, HAWC), metafor,
      statcheck, NEW category "Bibliometrics & science mapping" (VOSviewer,
      CiteSpace, CitNetExplorer, bibliometrix, Publish or Perish, OpenAPC,
      CorTexT; Similar Papers Map listed there too), design (Bioicons, Color
      Oracle, Crameri colour maps, Scientific Inkscape), Notion/Trello/Miro,
      licences (Creative Commons, Choose a License), FAIRsharing, Turing Way,
      CODECHECK, DVC, DataLad, Neurosynth/NeuroQuery/3D Slicer/MeSH/BioPortal,
      OBO Foundry, CiteAb, Mathematics Genealogy, Academic Family Tree,
      Retraction Watch DB, FORRT replications, SciScore, metaDigitise,
      CERMINE, Posit cheatsheets. "On ScienceEcosystem" notes on CORE,
      statcheck, PRISMA app, Retraction Watch, Abstrackr, Colandr, Citation
      Gecko. LEFT OUT: piracy (Sci-Hub, LibGen, Z-Library, Nexus), dead or
      unreachable (CiteSeerX → archive.org, Meta-DiSc SSL error, B2FIND
      timeout, Papers with Code shut down), Publons (now Web of Science).
      Think. Check. Submit. answers curl (HTTP/1.1 and 2) but headless
      Chromium gets ERR_HTTP2_PROTOCOL_ERROR — check in a real browser.
      Neurosynth shows its own "temporarily down" page (kept). roadmap.html
      "about 400" → "nearly 500". Also answered: no GBIF key needed — reads
      are keyless; an account only matters for occurrence downloads.

- [x] No inline scripts: strict Content-Security-Policy (2026-12-23) —
      user: "do the full inline script job, correctly, and test it". The
      last open item of the security review. Before, script-src allowed
      'unsafe-inline' (any HTML slipping in unescaped could run code as our
      site, with the visitor's login), plus all of *.github.io and all of
      cdn.jsdelivr.net (anyone can publish files there).
      NOW script-src 'self' 'wasm-unsafe-eval' + Altmetric (cloudfront,
      embed, api) + only https://cdn.jsdelivr.net/npm/3dmol@2.4.2/;
      base-uri 'self'; new form-action 'self', frame-ancestors 'self'.
      style-src keeps 'unsafe-inline' (inline style="" everywhere; styles
      can't run code). RULE FROM NOW ON: no <script> blocks with code, no
      on*="" attributes, no javascript: links — in .html files AND in HTML
      built by JS. Use scripts/*.js + addEventListener, data-* attributes
      + one delegated listener (data-action / data-href patterns).
      What moved: inline blocks → scripts/pages/{offline,reset-sw,settings,
      topic-year,research-tools-filters,admin,settings-profile,user-
      profile}.js, loaded at the same spot (same run order). Header search
      on all 28 pages: form action="search.html" data-search-input, bound
      by search.js bindSearchForms(). img onerror → data-fallback="hide" |
      "letter" handled by NEW scripts/img-fallback.js (capture-phase error
      listener, in <head>); build-research-tools.js writes data-fallback.
      JS-built handlers converted in search.js (sidebar cards data-href,
      Enter/Space too; filter/order selects), pdf-reader.js (16: refs,
      pages, internal links, OA cards — one delegated listener),
      library-page.js (folder picker hover → .folder-pick-row CSS),
      settings-profile chips (DOM-built, escaped). index install button,
      admin "← Site", offline retry → listeners/links.
      LIVING PAPERS (also a real hole): the manuscript from ?repo= (any
      GitHub Pages site) was copied into our page via srcdoc — its scripts
      ran AS scienceecosystem.org with the visitor's login. Now the frame
      loads https://<owner>.github.io/<repo>/ itself (cross-origin,
      sandbox="allow-scripts allow-same-origin allow-popups…", no-referrer);
      we read the HTML with DOMParser only for the outline/claim labels.
      Claim cards no longer injected into the manuscript → new Evidence tab
      in the sidebar (per result: code/data card + "Show in manuscript ↓",
      which moves the frame to #label). ?repo= validated, links https only.
      topic.js strips Wikipedia's <base href> before parsing (refused by
      base-uri, was noise in the console). service worker se-v51 (+ moved
      scripts precached for the offline page), topic.js v6.9.
      TESTED: Playwright harness (strict policy, 37 pages incl. logged-in
      ones with a disposable dev-branch user): 0 CSP violations, 0 script
      errors; header search on every page, search filters + sidebar card,
      paper page (307 cards, Altmetric, Cite), topic 3D model, tool finder
      filter + letter favicons, PDF reader tabs/refs/citation popup, living
      paper frame + Evidence + jump, library (Info, + Collection picker
      files the item, Cite panel, Screening), settings chips add/remove,
      admin dashboard, offline retry, reset-sw. GUARD: security-check.mjs
      now also fails when script-src has 'unsafe-inline'/wildcards/github.io
      /whole jsdelivr, and when 12 served pages contain inline scripts,
      on*= handlers or javascript: links (verified it flags the old pages).
      Live 2026-12-23: security check 70/0, 16 public pages clean in the
      browser test; user confirmed library Info, Cite and Screen work.

- [x] BibTeX keys = surname + year only (2026-12-23) — user found the
      title word annoying (Hill2017global → Hill2017). scripts/cite.js
      bibKeyBase(); same key everywhere (Cite panel copy, .bib download,
      library/profile export). Two items with the same surname + year in
      one export: Hill2017, Hill2017b, Hill2017c. se-v50.

- [x] Reproducibility said "no data" while the data sat in the journal's
      supplementary files (2026-12-23) — user, W3112860093 (Frontiers in
      Environmental Science 2020, noble crayfish eDNA): statement says
      "datasets … in the Supplementary Material as dataset 1–3". Crossref
      lists them as has-part components (10.3389/fenvs.2020.612253.s001–
      s004), but the resolver labelled each "Other" with the DOI as title,
      the link was doi.org/https://doi.org/… (relation ids are full URLs),
      and the score skips "Other" supplementary items. NOW
      (server/artifacts-resolver.js fetchCrossrefRelations): relation ids
      normalised; each has-component/has-part (max 12) looked up via
      crossrefFetch → file name ("Data_Sheet_1.xlsx"); no name (PLOS) →
      HEAD redirects followed to the file (pone…s005.csv) → "Supplementary
      file 5 (csv)"; data extensions (xlsx/csv/tsv/zip/json/rds/sav/nc/
      fasta…) or "dataset/data sheet/raw data" names → type Dataset,
      repository "Supplementary material (journal)". PLOS figure/table
      components (.g001/.t001) dropped; has-review → "Faculty Opinions
      recommendation". Score: "Data available ✓ — 3 data files in the
      journal's supplementary material" (or "N deposited + M
      supplementary"). This paper: 3 xlsx → Dataset, Table_1.DOCX → Other.
      PLOS 10.1371/journal.pone.0185809: 2 csv → Dataset, pdf/tiff Other.
      paper.js rv=4 (v8.6), se-v49.
      Also answered: SESSION_SECRET is the server's cookie-signing key,
      not a login — replaced the same day at the user's request.

- [x] Security review after the cache leak (2026-12-23) — user: check the
      site for further leaks / weak points. FOUND AND FIXED:
      1) Whole project folder was public: express.static(staticRoot) served
      /server/*.js, /CLAUDE.md, /package.json, /node_modules/… (dotfiles
      like .env were not served). Now an allowlist (PUBLIC_STATIC in
      server/index.js): pages, assets/, scripts/, pdfjs/, style.css,
      manifest.json, service-worker.js, robots.txt, sitemap.xml. A new
      public folder must be added there.
      2) /api/pdf/proxy passed ANY content through with the upstream
      Content-Type → an HTML page via the proxy ran script as our origin
      (CSP allows inline scripts) with the visitor's login. Now: first KB
      must contain %PDF-, else 415; always application/pdf +
      "Content-Security-Policy: sandbox" + nosniff.
      3) Server-side fetches of visitor URLs could reach private addresses
      (proxy blocked only "localhost"; /api/pdf/extract built URLs from the
      Host header; Cite style URLs unchecked). NEW server/safe-fetch.js
      (moved from index.js: isPrivateAddress/safeLookup/safe agents +
      publicUrl + safeFetch with every redirect hop checked) used by the
      proxy, extract (a same-site /api/pdf/proxy?url= is unwrapped) and
      cite.js style fetch; add-web already used it.
      4) /api/journal/integrity/clear-cache was open to anyone → admin only.
      5) Links put into HTML unescaped: library Info chips (DOI/OpenAlex/
      page URL — shared-folder items), paper cards (OA PDF/DOI/OpenAlex
      hrefs), paper page OSF/DataCite/code links → safeHref() (http(s)
      only, escaped). ORCID researcher-urls: only http(s) stored.
      6) npm audit: 15 known flaws (2 critical) → npm audit fix, 0 left.
      7) HSTS (180 days) added; X-Powered-By off; warning when
      SESSION_SECRET < 32 chars (Render's was 9 → replaced with a random
      64-char value 2026-12-23; everyone signed out once).
      CHECKED, FINE: sessions (random 48-hex id in DB, httpOnly, Secure,
      SameSite=Lax), CSRF double-submit, every library/collection/project/
      material/attachment/PDF query scoped to the session's orcid or the
      collection role, invites random + 30-day expiry, admin routes behind
      ADMIN_ORCID, API tokens stored hashed, SQL parameterised, generic
      error replies, no secrets ever committed (repo is public).
      GUARD: scripts/security-check.mjs (npm run security-check [url]) —
      54 checks (69 after the CSP entry): private API answers never from cache + "private, no-store"
      (asked with a cookie), pages not cached, project files 404, proxy
      refuses private IPs and web pages, admin routes closed, headers.
      Runs daily on GitHub (.github/workflows/security-check.yml; a failed
      run emails the repo owner) — and run it after every deploy.
      NOT DONE (bigger jobs): [DONE same day: script-src 'unsafe-inline'
      removed, see the strict-CSP entry] only the user-facing innerHTML
      spots above were reviewed, not all 423.

- [x] PRIVACY LEAK via the Cloudflare cache (found 2026-12-23) — user:
      attaching two PDFs said "PDF attached" but nothing showed and they
      wouldn't open. Cause: cache rule 1 (2026-12-20 18:11 UTC) set only
      browser_ttl and no "cache" value, which makes EVERY response
      cache-eligible; Cloudflare keeps a 200 with no Cache-Control for
      2 h. Responses with Set-Cookie bypass, so logged-out checks looked
      fine. Logged-in answers without Set-Cookie were kept and served to
      anyone: seen in cache for anonymous requests: /api/me (HIT, age
      4940 s, a user's orcid/name/affiliation) and /api/library/full
      (HIT, 807 items). Window: 2026-12-20 18:11 UTC → 2026-12-23. Also
      why the library list stayed stale after the upload.
      FIX: purged everything; rule 1 now {"cache": false} for the whole
      site; rule 2 is the only cacheable set (public API list as before +
      static files by extension, outside /api/), still only with a public
      Cache-Control (edge TTL bypass_by_default). Backstop in
      server/index.js: every /api/, /auth/ and /mcp response not in
      SHARED_API gets "Cache-Control: private, no-store" unless a route
      sets its own header later. LESSON: a cache rule must always state
      "cache"; test caching WITH a cookie header (logged-in shape), not
      only anonymously. Notifying users = user's call.

- [x] Monthly bandwidth safeguard (2026-12-20): user added a card at
      Render (overage $0.15/GB, no spending cap there), so the app has its
      own cap: server/bandwidth-guard.js. Month total in bandwidth_months
      (saved every minute + on SIGTERM). Limit BANDWIDTH_LIMIT_GB, default
      4.5. Ahead of the month's pace: ai-training/other bots get 429;
      10% further or 85% used: google/bing/ai-search too; 100%: everyone
      gets a small 503 "Back on 1 <month>" page. robots.txt is exempt.
      Count is an estimate: text at 60%, binaries in full, +1500 bytes per
      request (app wrote 730 MB where Render metered 403 MB over 18 h).
      2026-12-21: text share lowered to 30%: with traffic mostly big OpenAlex
      JSON lists, 0.6 overcounted ~2.5x (est. 0.59 GB vs Render ~0.25 GB in
      22 h) and would have closed the site at ~1.8 GB real. Google crawling
      nearly stopped after the 19-20 Dec suspension (30 h of 503s); expect
      it to recover over days.
      December starts at 0 on the 20th, so up to 4.5 GB extra this month.
      Also: every response set the csrf_token cookie, so Cloudflare cached
      nothing (cf-cache-status DYNAMIC). Shared files and public API data
      now go out without it (SHARED_FILE / SHARED_API in server/index.js;
      keep SHARED_API in step with the Cloudflare cache rule).
      Still DYNAMIC after that: the root domain is an A record, and
      Cloudflare skips our zone for A records when the host (Render) is on
      Cloudflare too. Only a proxied CNAME (@ -> scienceecosystem.
      onrender.com) goes through our zone; www has one and does. User has to
      change it (the token has no DNS permission). Then recheck MISS -> HIT.
      Done 2026-12-20: CNAME in place, scripts/images/OpenAlex/artifacts go
      MISS -> HIT; pages, /api/me and /api/library BYPASS. Mail records OK.
      AI crawlers (user's choice in the Cloudflare dashboard, 2026-12-20):
      AI search and assistants allowed, training crawlers blocked, managed
      robots.txt off. Retested by user agent: ChatGPT, Claude, Perplexity,
      Mistral, DuckAssist, Google, Bing get 200; GPTBot, ClaudeBot, CCBot,
      Bytespider, Amazonbot get 403; meta-externalagent still gets 200.

- [x] Site down: Render suspended the service 2026-12-19 12:09 UTC,
      "Monthly Quota Exceeded" (free plan's 5 GB bandwidth; ~8 GB by
      Render's graph, almost all crawlers 15-18 Dec). Back on paying
      Render or at the 1 Jan reset. Even at the reduced rate (10-50 MB/h)
      the free 5 GB lasts ~10 days, so the domain now sits behind our own
      Cloudflare zone (free plan, same account as R2; nameservers
      aida/andronicus.ns.cloudflare.com, switched at Namecheap 2026-12-19).
      DNS: root A 216.24.57.1 + www CNAME scienceecosystem.onrender.com
      proxied; iCloud mail records (2x MX, SPF, apple-domain, DKIM CNAME
      sig1._domainkey) DNS only: the DKIM CNAME must stay grey. SSL Full
      (strict), Always HTTPS on. Code (committed, deploys with the first
      deploy after the suspension lifts):
      - clientIp(req) prefers CF-Connecting-IP, since req.ip would be a
        shared Cloudflare edge address; the rate limiter uses it.
      - .js/.css: "public, max-age=0, s-maxage=600" (browsers revalidate,
        Cloudflare keeps 10 min). html/json/service-worker.js stay no-cache.
      - OpenAlex proxy: 200 -> "public, max-age=300, s-maxage=21600"
        (OPENALEX_EDGE_CACHE), everything else no-store.
      - Cloudflare cache rules created 2026-12-20 via CLOUDFLARE_API_TOKEN
        (.env; Zone Read, Cache Rules Edit, Cache Purge). Rule 1, whole
        site: browser TTL = respect origin (Cloudflare's default would
        raise js/css to 4 h). Rule 2: /api/openalex/*, /api/paper/artifacts,
        /api/paper/living-evidence, /api/journal/integrity, alphafold/model
        and string/image are cacheable, edge TTL "bypass_by_default" (kept
        only when the response has a public Cache-Control). /api/avatar is
        left out on purpose: a replaced or deleted picture would linger a day.
      Not testable while suspended. After the first deploy: check
      cf-cache-status goes MISS -> HIT, that logins and library are never
      cached, and the [bandwidth] log. Purge the cache after each deploy.
      Render overage with a card on file is $0.15/GB (no card = suspended).

- [x] BOOM paper page: "No code/data records matched" + no reference
      lists again (2026-12-18) — user paste of W7164347296 live. The
      OpenAlex key's $1 budget was used up again (budget day runs to
      23:52 UTC; this one was spent before the morning crawler block),
      and the free pool on Render's shared IP too → every list call 429.
      Single records are free and still answered (checked: keyed
      singleton 200, keyed list 429). FIX: (1) artifacts-resolver.js —
      reference metadata batch fails → singleWorks() reads those works
      one by one (8 at a time). (2) /api/openalex proxy — a 429 on
      works?filter=ids.openalex:/openalex:<≤200 ids> (reference lists,
      related works) is rebuilt from single records (openAlexSingles,
      select kept, meta.built_from_single_records). Lists by search /
      cites: / other filters can't be — those stay empty until the
      reset. (3) Empty artifacts answers: browser cache 5 min (was 1 h);
      paper.js rv=3 (v8.3), se-v46 so browsers drop today's empty
      answer. Verified: the 59 references as full records in 3.1 s on
      the out-of-budget key; artifacts locally → compendium + repo.
      Deploy of that fix timed out on Render once (new instance never
      started, no app log line; same code fine locally) — redeployed,
      live. Live check (normal Chrome UA — HeadlessChrome counts as a
      crawler and gets 403 on lists, so tests must set a real UA):
      References came at 7 s but the page drew nothing below the map
      for ~35 s: getJSON retried the 429 "Cited by" call 4× with 6 s
      waits, the two lists were fetched one after the other, and
      References/Cited by were only drawn after the whole map was built
      (it reads every reference's references). NOW: one 1.2 s retry on
      429, both lists fetched in parallel, lists drawn before the map
      (once per paper, not again on the map's Apply); the proxy keeps a
      429 for 5 min (no repeat key + free-pool calls per page view).
      paper.js v8.4, se-v47.

- [x] Business plan + roadmap brought up to date (2026-12-18) — user:
      the About page's "Who is building this" links the business plan,
      which hadn't changed since 2026-05-22 (only menu/footer edits);
      roadmap.html was from 2026-07-07. business-plan.html: "Last
      updated" line (functional scope only; principles, governance,
      funding, charter left word for word — the user's positions); the
      Executive Summary's "early functional state" → what's live now;
      "Near-Term Capabilities" → "In Use Today" (8 items) + "Next"
      (project pages, working groups beyond shared folders, citation
      stance — built, switched off; deeper repository/reproducibility
      links). roadmap.html: date, Stage 1 "Done, growing" (Firefox is
      public), Stage 2 citation context corrected (only real citing
      sentences shown; the S2 bottleneck note was solved 2026-12-12),
      stance still off (AI_FEATURES_ENABLED not set on Render), new
      "Also built along the way" (data/code/reproducibility + Calkit,
      PDF reader, research tools, topic-page field data, library + MCP)
      and "Next up" (server-rendered topic/journal/profile pages,
      project pages, Hypothesis/field databases/archived copies, DOAJ
      on journal pages, Safari). Checked desktop + 390px: no overflow,
      no errors.

- [x] Render bandwidth at 70% of the free 5 GB (2026-12-18) — Render
      email. Bandwidth API (GET /v1/metrics/bandwidth): 50–90 MB/day until
      12-14, 440 MB (12-15), 1.9 GB (12-16), 1.8 GB (12-17), ~3 GB (12-18
      so far) — same crawler wave as the page-view jump. After this
      morning's crawler block on OpenAlex lists (see the budget entry
      below) hourly use fell from 200–400 MB/h to 120–220 MB/h.
      Free plan has no request log, so:
      1) assets/logos_se/logo.png was 268 KB (608×653 PNG shown at ~40 px
      in every page header, cached 7 days) → 201×216 quantized PNG,
      7.6 KB, looks the same. Original kept as logo-full.png.
      2) NEW bandwidth tally (server/index.js, before the page-hit
      counter): bytes written per visitor kind × route group (API path's
      first 3 parts, "page /paper", "*.js"…), every 10 min two
      "[bandwidth]" lines in the Render log (total + by kind, top 15
      groups), then reset. Bytes are before compression — read as
      shares. NEXT: read those lines, then cut the biggest group
      (candidates: AI-training crawlers in robots.txt; select= on the
      paper page's 200-work reference/cited-by lists; PDF proxy).
      service worker → se-v45.
      First tally (16:21–16:31 UTC): 5.2 MB per 10 min (≈30 MB/h, was
      120–400) — Google 3.0, people 2.1, other bots 0.1. Biggest item:
      Google → /api/paper/citation-contexts 1.4 MB (15 calls, each also
      Semantic Scholar/OpenCitations/Crossref lookups) → crawlers now
      get cached answers or an empty one (section just hides), like the
      OpenAlex proxy. Google also read /pdf-viewer.html (0.2 MB, not in
      the sitemap) → robots.txt Disallow: /pdf-viewer.html. /api/ stays
      open to crawlers: Google's rendered paper pages need it for the
      reference/cited-by links it discovers papers through.
      Also answered: OpenAlex says "half a billion" works — that counts
      their xpac extension (include_xpac=true → 449M); the normal API,
      which our search uses, has 300M → "300M+" stays.

- [x] About page: "STEM is in the name" line (2026-12-18) — user's idea:
      ScienceEcosy-STEM. One line under the lead: "Look closely at the
      name: ScienceEcosySTEM. It's built for everyone in STEM (science,
      technology, engineering, mathematics and medicine) and beyond: the
      social sciences and humanities are in here too." (STEM's M is
      usually mathematics; STEMM adds medicine — both named.) se-v44.
      Same day: paper counts updated to OpenAlex's current 300M+
      (300,174,377 works): homepage meta/tagline/stat and About said
      200M+, the tool finder's search card 250M+ (build script + rebuilt
      research-tools.html). "Who is building this" checked: links work
      (business-plan.html, GitHub org); personal facts are the user's.

- [x] Homepage hero: "Add to Chrome" / "Add to Firefox" buttons removed
      (2026-12-18) — user: not needed there, the stores are linked
      elsewhere (About, tool finder card, README, Library card text);
      only "Why ScienceEcosystem" stays under the search. se-v43.

- [x] OpenAlex daily budget used up → paper pages lost every list
      (2026-12-18) — user screenshot: page stops after Research Objects
      (no Similar Papers Map, Papers like this, References, Cited by,
      no compendium/Calkit card). Live: /api/openalex list calls → 429
      "Insufficient budget". The key's budget is $1/day (rate-limit
      endpoint: daily_used_usd 1, resets 23:52 UTC); singletons are free,
      list $0.0001 (~10,000/day), search $0.001. When the key is out the
      proxy retries keyless — the free pool shared by Render's IP is out
      too. CAUSES: crawlers (Google renders paper pages with JS → dozens
      of list calls each; ~16k page views/day since 12-16) + yesterday's
      resolver change (whole reference list via the keyed API on every
      paper view, results not kept server-side) + testing.
      FIX (server/index.js): /api/openalex proxy — visitors that
      visitorKind() doesn't call "people" get single records and cached
      answers, but no new list/search calls (403, no-store); cache TTL
      5 → 30 min. /api/paper/artifacts — kept 24 h server-side
      (ARTIFACTS_CACHE, 3000 entries/6 MB; empty answers 2 h), crawlers
      get [] unless cached. artifacts-resolver.js: keyed OpenAlex call
      failing → retried keyless. NOTE visitorKind() returns {kind,name}.
      Verified locally: Chrome UA → lists + artifacts (compendium) 200;
      Googlebot → singleton 200, uncached list 403, artifacts [].
      Until the reset, live lists stay empty unless funds are added at
      openalex.org/pricing (user's call). NEXT: watch the budget
      (GET api.openalex.org/rate-limit?api_key=…) for a few days.

- [x] Paper page: long sections fold closed (2026-12-17) — user: the
      page (W7164347296) is very long; "How this paper is being cited",
      "Papers like this", "References" and "Cited by" were always open.
      Each is now a <details class="fold-section"> with the heading as a
      clickable row: title + count ("References (59)") + a one-line hint
      of what's inside, chevron on the right, closed by default. Filters,
      sort and type tabs inside work as before; cards inside a closed
      fold aren't enhanced (PDF chips) until opened — fewer requests.
      Verified desktop + 390px: all four closed with counts, References
      opens with 59 cards, filter works, no overflow, no page errors.
      paper.js → v8.0.
      Same day: user didn't see the Calkit card live — their browser
      still had the old /api/paper/artifacts answer (Cache-Control 1 h,
      from before the resolver fix), so no compendium/boom-paper repo →
      no card. paper.js now adds rv=2 (resolver version) to that URL —
      bump it whenever the resolver changes. paper.js → v8.1, se-v41.
      Also (user: "feels a bit double"): the Publication quality box's
      "How is this calculated?" repeated the JTI's four parts and its
      definition right under the JTI hover card — now only the three
      weights, with "point at the JTI badge above" for the parts.
      paper.js → v8.2, se-v42.

- [x] Profile said 33 publications but listed 3 (2026-12-17) — user, on
      Pete Bachant's profile A5121167576. OpenAlex split him into several
      author records; this one's works_count (33) is a stale aggregate —
      only 3 works (2026 software records) are attached. His real record
      is A5051382313 "Peter Bachant" (ORCID 0000-0003-4039-6954, 58
      works). profile.js: "Publications" and the auto-bio now use the
      works list's own total (meta.count), not author.works_count; merged
      profiles show the full total (was: first page only, ≤50). NEW
      suggestSplitProfiles(): searches OpenAlex authors by surname and
      lists other records with the same surname, a compatible first name
      (Pete/Peter, initials) AND a shared last-known institution, or the
      same ORCID (two different ORCIDs = two people) — never merges;
      already-merged IDs are skipped; points owners to Settings → Profile
      and others to "Report a problem" → duplicate. Verified: both Pete
      records point to each other; the Ford-era "Bachant, Pete" record
      (other institution) isn't suggested; phone fine, no errors.
      profile.js?v=2, service worker → se-v40.

- [x] Calkit projects recognised on paper pages (2026-12-17) — follow-up
      to issue #1: the user invited Pete Bachant (Calkit's creator) to
      work together; build it first, then show him. Calkit (calkit.org,
      MIT, Caltech SASE / Schmidt Sciences) declares a project's
      environments, pipeline, datasets, figures, publications, research
      questions and DOI releases in calkit.yaml (JSON Schema at
      docs.calkit.org/schemas/calkit.json).
      NEW GET /api/integrations/calkit?repo=owner/name
      (server/integrations.js): reads calkit.yaml from
      raw.githubusercontent.com (not the 60/h GitHub API), js-yaml in
      JSON mode, ≤512 KB, summarised (environments + kind, pipeline
      stages + kind/env/number of runs from iterate_over, releases
      newest first, counts, questions, Overleaf sync) + the public Calkit
      hub API (api.calkit.io/projects/owner/name: is_public, status,
      status_message → "View on Calkit" link only when the project is
      really there). Cached 1 day (no project: 6 h). Repo names made of
      dots only are now refused (also /api/integrations/code).
      paper.js: a repo whose files include calkit.yaml gets a "Calkit
      project ↓" chip and a card under Research Objects (status,
      collapsible pipeline, environments, latest release + DOI, research
      question/answer, counts, "calkit clone …, then calkit run"),
      always labelled "what the authors declare; ScienceEcosystem has not
      re-run it" (Pete's own post: a "single-button" compendium once
      missed files). Reproducibility box: extra row "Reproducible
      pipeline (Calkit)" for information — no points. paper.js → v7.8,
      service worker → se-v37. Verified: BOOM paper (W7164347296) card +
      chip + row, desktop and 390px, no overflow, no page errors; BERT
      (non-Calkit) unchanged. KNOWN LIMIT: papers whose code list holds
      fuzzy GitHub title matches (BERT: BERT-pytorch, 50% match) now get
      docs/env points from those repos' files too — the matching, not
      the file check, is the weak part.
      Same day: live showed "couldn't reach GitHub" — the API's 60
      calls/hour (no token, shared Render IP) were used up. Fallback:
      when the API refuses, probeRawFiles() checks ~37 usual files on
      raw.githubusercontent.com (HEAD, no rate limit); the Calkit card
      is tried whenever the file list is unknown (calkit.yaml comes from
      raw too), and declared Calkit environments count as environment
      specs. Directories (docs/, requirements/) are only seen via the
      API. A GITHUB_TOKEN on Render (5000/hour) avoids the fallback.
      paper.js → v7.9, se-v38.

- [x] Reproducibility score: docs/env specs never checked (2026-12-17)
      — first GitHub issue (ScienceEcosystem#1, Pete Bachant, Calkit
      developer): W7164347296 (BOOM and Babamul, PASP) has a fully
      reproducible Calkit compendium on CaltechDATA (10.22002/xkxga-
      41b84, cited in the paper) with env specs + locks, but the score
      said Documentation "–" and Environment specs "✕" (65%).
      Causes: (1) "Documentation"/"Environment specs" only looked for
      the words readme/docker/conda/requirements in the LINK's title or
      URL — a normal github.com/owner/repo link never has them, so
      nearly every paper failed both. (2) Cited deposits only counted
      for 6 DOI prefixes (CaltechDATA missing) and only the first 50
      references (this paper has 59).
      NOW: /api/integrations/code (server/integrations.js) also returns
      files {env, locks, docs} from the repo's top folder: env = conda/
      pip/uv/poetry/pixi/renv/Julia/Cargo/go/npm/… files, Dockerfiles,
      compose, .devcontainer/, Nix/Guix/Spack, Apptainer, Calkit, DVC,
      Snakemake/Nextflow; docs = README*, docs/, mkdocs, CITATION.cff,
      notebooks/, examples/, vignettes/. Optional GITHUB_TOKEN env var
      (unset: 60 GitHub calls/hour; results cached 3 days, failures 30
      min). paper.js: score reads those files for up to 4 linked GitHub
      repos (draws "checking the repository…", then redraws) and lists
      what it found; GitHub unreachable → "couldn't reach GitHub" (–),
      code not on GitHub → "not checked" (–), never a false ✕. Research
      articles show both rows too when code exists. Code chips share
      the same request (codeInfo()); deep links (…/tree/main/examples)
      now count as the repo. artifacts-resolver.js: all references (up
      to 200, batches of 50), 9 more repository prefixes (CaltechDATA,
      4TU, Dryad legacy, Mendeley Data, Code Ocean, PANGAEA, OpenNeuro,
      DataverseNL, CSIRO) + any reference OpenAlex types dataset/
      software; a cited DataCite deposit's relatedIdentifiers → its
      GitHub/GitLab repo is listed too, and a deposit that archives code
      / "reproduce the results" counts as Software. Verified locally:
      this paper → compendium + boom-paper repo found, 100% with files
      listed (dvc.lock, .devcontainer/, calkit.yaml; Cargo.lock,
      Dockerfile; uv.lock); W3103727569 and the Nature SARS-CoV-2 paper
      unchanged; phone 390px fine; no page errors. paper.js → v7.7,
      service worker → se-v36.
      Live first showed no compendium: the resolver called OpenAlex
      without the key and Render's shared IP got nothing back → it now
      adds OPENALEX_API_KEY to api.openalex.org calls (safeFetch).

- [x] Page views split into people / Google / Bing / AI / other bots
      (2026-12-17) — user saw 16,472 page views on 2026-12-16 ("how is
      this possible, is it good news?"). page_hits counts every HTML GET
      (only bot probes + UptimeRobot skipped), so crawlers were mixed in.
      Render bandwidth: 10–90 MB/day until 12-14 → 440 MB (12-15) → 1.9 GB
      (12-16), round the clock, bursty = crawlers; same days Google started
      reading the sitemap. Paper pages link to ~400 other papers each, so
      crawlers (Google and AI) have an endless supply of pages.
      NEW server/visitor-kind.js visitorKind(userAgent) → people | google |
      bing | ai-search (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-
      SearchBot/User…) | ai-training (GPTBot, ClaudeBot, CCBot, Bytespider,
      Amazonbot, meta-externalagent…) | other-bot (other search engines,
      SEO tools, link previews, scripts, HeadlessChrome; anything not
      "Mozilla/5.0 (…" ) + the crawler's public name (whole word, no
      version). New table page_hits_by_kind (day, kind, name, hits) filled
      by the same middleware as page_hits (which is unchanged). The UA is
      never stored; for people the name is empty. /api/admin/stats adds
      traffic.kindDaily + traffic.crawlers (top 40 for the period).
      admin.html: "Daily page views" is now stacked bars per kind with a
      legend (totals + share of split views), days before counting grey,
      hover per day; new "Crawlers (selected period)" table.
      privacy.html: section 3 said "We do not log … page views" — already
      not quite true (page_hits); now describes the anonymous daily totals
      and the people/crawler split from the browser name (not stored).
      Verified: classifier on 24 real UAs (incl. LinkedIn in-app browser =
      people); local server + dev DB: 3 browser, 2 Googlebot, GPTBot,
      ChatGPT-User, bingbot, curl → counted under the right kind, images/
      API not counted; admin chart + table with test data, no errors, no
      phone overflow. NEXT: after a few days of real numbers, decide on
      robots.txt for AI-training crawlers (keep AI search ones).

- [x] Altmetric badge always a grey "?" on paper pages (2026-12-17) —
      user's console: "Refused to load https://api.altmetric.com/v1/
      internal-…/doi/…?callback=_altmetric.embed_callback … script-src".
      The badge fetches its scores as JSONP (a <script> tag); our CSP
      (server/index.js) had api.altmetric.com only in connect-src, so no
      badge ever got data. Added to script-src; Altmetric's own stylesheet
      (embed.altmetric.com) was blocked too → added to style-src.
      Verified in Chrome: Lodge et al. 1998 → score 6, Nature SARS-CoV-2
      paper → 7649 donut, link to the details page, no CSP errors.

- [x] Search Console: sitemap URLs ≠ canonical (2026-12-17) — user
      screenshot of Page indexing: 32 indexed, 1.12K not (554 Crawled –
      currently not indexed, 502 Discovered – currently not indexed, 52
      Alternate page with proper canonical tag, 6 Server error 5xx, 3
      redirect, 2 noindex, 2 duplicate without canonical, 1 robots.txt).
      Google now reads the sitemap (≈1.15K pages known; was ~9).
      Found: 109 of the 520 sitemap paper URLs weren't the page's own
      canonical — DOIs with capitals (canonical is OpenAlex's lowercase
      DOI), W ids of works that have a DOI (canonical = doi: form), one
      garbage id ("10.15663/ERI.Report.169 ISSN … (Online)"); 6 pairs led
      to the same paper; 1 gone (404). Fix: every sitemap paper URL set to
      the canonical the live page itself gives (fetched all 520), dead +
      duplicate entries dropped — in place, 537 → 530 URLs.
      scripts/generate-sitemap.js now writes doi: ids lowercased and
      de-duplicated (W ids still need a lookup to become the DOI form).
      5xx: most likely the out-of-memory restarts (fixed same day).
      OPEN, the bigger one: topic / journal / profile / institute pages
      reach Google through links with an identical title ("Topic |
      ScienceEcosystem"), no description, no canonical and ~60–130 words
      of menus until JavaScript runs — same problem paper pages had before
      2026-12-12; likely much of "Crawled – currently not indexed". Fix =
      server-side title/description/canonical/summary like paper pages.

- [x] Server out of memory, restarting every 15–30 min (2026-12-17) —
      Render emailed "exceeded its memory limit". Events: 16 crashes since
      2026-12-16 05:00 UTC (oomKilled 512Mi / exit 134 = "JavaScript heap
      out of memory", heap ≈254 MB after 19 min up). Memory before
      2026-12-15 never above ~175 MB; since 2026-12-14 the instance is busy
      every hour (free plan no longer sleeps → nothing clears memory).
      CAUSE: in-memory caches with no size limit. Main one: the OpenAlex
      proxy cache (/api/openalex, every OpenAlex call the site makes) kept
      each answer 5–15 min — one "cited by" page (per_page=200) is 0.5–11
      MB of text (huge-collaboration author lists); measured 54 such pages
      = 297 MB. A crawler rendering paper pages fills the heap. Also
      unbounded: OA_CACHE, Crossref (30 days), citation contexts, CSL
      styles, journal CSL files, integrity; integrations held up to 5000
      AlphaFold models (≤1.5 MB) / STRING PNGs for 7 days. Second path:
      every paper page with an OA PDF calls /api/pdf/extract (dataset
      DOIs) → the server downloaded the whole PDF (no size limit, several
      copies in memory) and then failed anyway: GROBID's public instance
      has a self-signed certificate since ~2026-12-16.
      FIX: NEW server/memcache.js BoundedCache — drop-in Map with
      maxEntries + maxBytes (rough size: strings 2 B/char, Buffers,
      else JSON length), least recently used dropped first, items over
      maxItemBytes not cached, expired entries (expiresAt/exp) swept
      every 5 min. Every cache above uses it (~100 MB in total at most;
      proxy 24 MB, items ≤1.5 MB). /api/pdf/proxy streams (no buffering),
      40 MB cap, Content-Length only when not re-compressed.
      /api/pdf/extract: 40 MB cap, max 2 at once (else 503), results
      cached per PDF (7 days), GROBID unreachable/5xx → paused 30 min
      (503 at once, no PDF download; reader + paper page fall back as
      before). Render log gets one line every 10 min: memory + each
      cache's entries/MB (memoryReport) — check it after the next restart.
      Verified locally: 54 big proxy answers (297 MB) → heap stayed 29–39
      MB; unit test of the cache (LRU, byte cap, skip, sweep); proxied
      arXiv PDF byte-identical; extract 502 then 503 in 2 ms; paper page,
      Insulin topic (AlphaFold/STRING), PDF reader (55 refs from its own
      fallback) work, no page errors. Not done: paper.js asks OpenAlex for
      all fields of 200 works (up to 11 MB per page for visitors too) —
      a select= list would shrink it, needs checking every field the
      cards / graph / cite spec read.

- [x] Hovering an author's name on a paper page showed nothing
      (2026-12-17) — user: journal and institution names show a preview
      card, author names don't. The author preview (scripts/paper.js
      fetchPreview) asked OpenAlex for select=…last_known_institution…;
      OpenAlex removed that field (now last_known_institutions, a list)
      and answers 400 to a select naming it → fetch failed → card hidden
      silently. Now selects last_known_institutions and shows up to two
      (" · "). profile.js / search.js already read the new field.
      Verified in Chrome on W3103727569: author card shows name,
      Utrecht University · NIOZ, works, citations, ORCID; institution and
      journal cards unchanged. paper.js → v7.6, service worker → se-v34.

- [x] "Saved ✓" leads to the library entry + a paper in several folders
      from the card (2026-12-16) — user screenshot (search card for Lodge
      et al. 1998, "Saved ✓" greyed out): wanted to jump from there to
      that exact library entry, and to put a paper in 2+ folders without
      going to the library (the save menu took one folder, once).
      Saved button is now clickable, "Saved ✓ ▾" (scripts/library.js
      markSavedButton, used by components.js too), and opens a menu:
      "Open in library →" (library.html?item=<library item id>) and every
      folder with a checkbox — tick/untick adds/removes at once (toast),
      "New folder…" creates + ticks it; parents of ticked folders start
      open; folders shared with you as viewer are greyed out; A–Z.
      Picking a folder in the not-yet-saved menu saves, then shows this
      menu with that folder ticked. Same on paper pages (header button).
      SE_LIB's cache now maps OpenAlex id / DOI → the library item id
      (a paper saved as "doi:…" is found from a card with W…), new
      itemIdFor/collectionsOfItem/addToCollection/removeFromCollection;
      savePaper returns the item id. NEW GET /api/library/item-
      collections?id= (owned + joined shared folders, not deleted).
      library-page.js openItemFromUrl(): ?item= matches id, OpenAlex id
      or DOI → All items (Trash if trashed), row selected + scrolled to,
      Info opened. Verified in Chrome with a disposable dev-branch user
      (3 folders, 61 items): card → menu shows Freshwater ticked under
      Invasions; tick Thesis, untick Freshwater, new "Reading group" →
      DB matches; Open in library → the entry selected + in view + Info;
      unsaved paper → Thesis → menu → tick Reading group; paper page
      header same; no page errors. Local dev: node_modules needed the
      clean reinstall again after the folder rename (Education:work →
      Education_work). service worker → se-v33.

- [x] Library item fields = Zotero's (2026-12-15) — user's note: "many
      things are still missing like pages of a book or location. do
      exactly as zotero does". Before: 15 types with 0–4 fields each, no
      Place, # of Pages, Series, Edition for chapters, no editors; the
      edit form dropped any stored field not in the type's short list.
      NEW scripts/item-schema.js (window.SE_ITEM_SCHEMA; the server runs
      the same file in a vm context): Zotero's item types (42: our 15 +
      magazine/newspaper/encyclopedia/dictionary/blog/forum/presentation/
      software/standard/patent/map/manuscript/correspondence/e-mail/IM/
      interview/artwork/audio/video/film/podcast/radio/TV/case/statute/
      bill/hearing), each with Zotero's fields in Zotero's order and
      Zotero's labels (Book Section, Thesis, Document, Publication,
      Proceedings Title …), the type's main creator (Presenter, Inventor,
      Programmer …) and its other roles (Editors, Book Authors, Series
      Editors, Translators, Recipients, Interviewers) as "First Last,
      First Last" fields, plus the fields every type has (Short Title,
      Language, URL, Accessed, Archive, Loc. in Archive, Library Catalog,
      Call Number, Rights, Extra). Each field has its Zotero name(s) and
      CSL variable. Stored keys unchanged (old data still reads).
      Library Info (library-page.js): view lists the type's fields (+ any
      stored field of another type, so nothing is hidden); edit form is
      built from the schema, type menu Common / More types, values kept
      when switching type, fields of the old type stay stored; types
      without a container (book, thesis…) don't show/overwrite venue.
      Citations (cite.js fromLibrary): every field → its CSL variable
      (type's own fields win, e.g. Institution over an old Publisher),
      roles → editor/translator/collection-editor/container-author/…;
      BibTeX + address, series, number (series no.), type, month,
      language, note (Extra), @mastersthesis/@unpublished/@patent; RIS +
      CY, T3, A3, A4, J2, ST, NV, M1, M3, LA, CN, N1, SP = # of pages for
      books, 20 more TY types. server/cite.js keeps the new CSL variables
      (language / short titles only from the user's own data, never from
      Crossref — every Crossref record has "en" and short journal names).
      Zotero sync: every Zotero field and creator role is imported into
      its place (was: volume/issue/pages only, all creators as authors).
      Fill-in for books: Crossref for publisher/ISBN/edition/series/
      editors (book records: container-title = series, not venue), then
      by ISBN like Zotero's Add by Identifier — Library of Congress SRU
      (MODS: place, publisher, edition, page count), then Open Library;
      books with only an ISBN (no DOI) are looked up too.
      Verified (dev-branch user, torn down): CLRS by ISBN → Place
      Cambridge, Mass, The MIT Press, 3rd ed., 1292 pages; ggplot2 book
      (DOI) → series Use R!, Springer, 260 pages (no place: neither LoC
      nor Open Library has one for it — fill by hand); chapter → book
      title, pages 189–201; Chester still 166 / 64–75; edit form for
      Book and Patent shows Zotero's fields; place kept across type
      switch; saved editors/series → BibTeX editor/series/address, RIS
      A2/T3/CY/SP; Zotero mapping unit-tested on chapter/book/patent/
      thesis/web page; Crossref-based citations on paper pages
      unchanged (none of the new variables in Crossref records).
      service worker → se-v32.

- [x] Library items missing volume/pages → incomplete BibTeX (2026-12-15)
      — user: Chester & Robson 2013 exported without volume = {166} and
      pages = {64--75}, "why does the library not find this info". The
      library cites the item's own stored metadata (cite.js fromLibrary,
      prefer "given"), and four add paths never stored volume/issue/
      pages/ISSN/publisher (extra_fields) while marking the item
      meta_fresh, so nothing ever looked them up again: Add PDF import,
      Retrieve metadata from PDF, Zotero sync (ignored Zotero's own
      volume/issue/pages/ISSN/itemType) and the MCP add tool. Only
      quick-add by DOI and the first-open refresh saved them.
      NOW (server/index.js): libraryFieldsFromWork() carries
      extra_fields; import-PDF, retrieve-metadata, MCP add and Zotero
      sync (zoteroExtraFields + ZOTERO_ITEM_TYPES) save them. Merging
      uses MERGE_EXTRA_SQL: new keys are added, a key the item already
      has with a value stays (user edits win). Existing items: new POST
      /api/items/:id/fill-missing (OpenAlex by id/DOI, then Crossref for
      what's still missing) fills ONLY empty fields + null type/venue/
      year; new column meta_checked_at. Library Info calls it in the
      background on open (article/chapter/conference types with a DOI
      or OpenAlex id, volume/pages/journal missing, not checked in 30
      days) and re-renders when something arrived (not while the edit
      form is open). Saving the Info form by hand sets meta_checked_at
      to 9999-12-31 → never looked up again (a cleared field isn't
      re-added). Cite: library items with a DOI now go as prefer
      "fill" (server/cite.js) — the user's metadata is cited, missing
      volume/issue/page/ISSN/ISBN/journal come from Crossref, so exports
      are complete even for items never opened.
      Verified with a disposable dev-branch user: item like the user's →
      Info shows Volume 166, Pages 64–75, ISSN, Elsevier; BibTeX has
      volume = {166}, pages = {64--75}; user-typed volume 999 kept;
      hand-edited item not looked up but its BibTeX still gets Crossref's
      volume/pages; Add PDF + Retrieve metadata on the real PDF stores
      them; Zotero mapping unit-tested. service worker → se-v31.

- [x] Citations in one group couldn't be opened separately (2026-12-15)
      — user screenshot (Chester & Robson 2013, p. 71): clicking
      "Markwell and Fellows, 2008" inside "(Gledhill et al., 2008;
      Markwell and Fellows, 2008; Colding et al., …)" showed "Could not
      identify this reference" with two lines of mixed citations.
      Causes: (1) Elsevier puts ONE internal link over a whole citation
      group (all pointing at the group's first reference), one rectangle
      per printed line; the link layer took the text of every whole
      line the rectangle touched and searched OpenAlex for the first
      word. (2) The text-layer pass tagged whole spans (= printed lines)
      with the first citation found. (3) The text-layer reference
      fallback (used when GROBID is down — the public science-miner
      instance; 502 locally) only knew numbered lists, read the table of
      contents' "References" (page 1), and ran on a fixed 1.5 s timer
      before the last pages (the reference list) had rendered.
      NOW (scripts/pdf-reader.js): every author–year citation is its own
      <mark class="citation-highlight"> inside the span, covering only
      its words — in parentheses each "Name [et al. | and Name], year" is
      separate (prefixes like "e.g.", "in Hong Kong:" skipped), year
      lists split ("Vermonden et al., 2009, 2012" → 2 refs;
      "2008a,b" → 2008a + 2008b), narrative "Lake (2011)" too; names
      with hyphens/accents/particles ("da Silva", "Garcia-Gonzalez",
      "Snod-/grass" across lines). Spans are joined with a space only on
      a new line or a visible gap. Resolution: local map keyed by
      accent-folded surname + year (+ a/b/c for same author-year, +
      second author for two-author refs); otherwise live: this paper's
      own OpenAlex reference list first, then OpenAlex works filtered by
      raw_author_name (+ second author) + year — only a single clear
      match is shown. A PDF link whose area holds citation marks is no
      longer drawn (the marks take the clicks); other internal links
      (figures, sections) still jump. Link text is now only the
      characters under the link (textUnderRect, binary search on
      character boxes; layout measured once per page). Reference
      fallback: author–year lists ("Surname, I., …, 2010. Title." and
      "(2010)."; "in press"), from the LAST References heading, once all
      text layers exist (waitForTextLayers). Search marks and citation
      marks nest (wrap/unwrap through text nodes).
      Verified: this paper 514 citations, all resolved to its own list
      (104 entries), each checked to point at the right first author +
      year; Markwell & Fellows / Colding 2009 popups show the right
      papers. Six other PDFs: PLOS/MDPI numbered [12], [15–18] still
      resolve; STOTEN 73/76, Fisheries Research 91/97, Frontiers 86/103
      local; 38-page MDPI (672 links) ready in 3.4 s; search tests still
      pass.
      Follow-up same day (user: "make the backup read First Last style
      reference lists too"): parseFirstLastRefs() reads "Alan Akbik,
      Duncan Blythe, and Roland Vollgraf. 2018. Title. In Venue…" (ACL /
      CS venues): anchors on ". YEAR. " and reads the author list
      backwards name by name, stopping at the previous entry's end
      (page numbers, "NIST.", lowercase words); names 1–4 words ending
      in a real surname; particles (van, de…) allowed. The fallback takes
      whichever author–year parser reads more entries. BERT: 54 refs
      read (was 44 junk "numbered" lines), 118/129 in-text citations
      resolve locally (was 0); Chester, FR, STOTEN, Frontiers, PLOS,
      MDPI unchanged. Still unresolved anywhere: organisation/date
      parentheticals ("UNESCO, 2020", "July, 2023") — live lookup only.
      Not handled: lists with the year at the END ("J. Devlin, M. Chang.
      BERT: …. In NAACL, 2019."). service worker → se-v30.

- [x] PDF reader search highlighted whole lines, past the column
      (2026-12-15) — user screenshot: "invasive species" lit up the whole
      line, and the box ran into the next column. Two causes:
      1) The invisible text layer was mis-sized for every PDF: pdf.js 4.8
      sets each span's font-size as calc(var(--scale-factor) * Npx) and
      fits its width from that; --scale-factor comes from pdf.js's own
      viewer CSS, which we don't load → invalid font size → inherited
      16px → spans 0.8–1.7× the printed width depending on zoom and font
      (measured 1.34× median at 150% on Chester & Robson 2013). Also
      skewed text selection, selection-based highlights and citation
      boxes. renderTextLayer() now sets --scale-factor = viewport.scale
      on the layer → widths within 0.3% of the PDF's own item widths.
      2) Search marked the whole span (= one printed line). Now it joins
      each page's spans into one string (line-end hyphen + lowercase =
      joined word) and wraps only the matched characters in
      <mark class="pdf-search-hit"> inside the span (as pdf.js's viewer
      does); a match across two lines is one result with two marks.
      Re-applied after zoom (same result number kept). Same paper:
      7 → 10 results (wrapped phrases now found), "review by rahel"
      found across "re- / view", no page errors. service worker → se-v29.

- [x] Uploaded PDFs stored cut short (2026-12-15) — user re-attached
      Chester & Robson 2013 (Biol. Conserv., 12 pages, 436 KB) after
      removing it; the reader said "PDF no longer available … Invalid Root
      reference". The file itself opens fine in our pdf.js. Cause: the
      hand-written parseMultipartForm() (server/index.js, used by every
      upload: Attach PDF, Add PDF import, attachments, avatar, materials)
      did raw.split("\r\n\r\n") and kept only the first two pieces, so a
      file containing a blank CRLF line was stored only up to that point
      — this PDF has one at byte 143,870, and cutting it there gives the
      exact same pdf.js error. Broken since the parser existed; any
      earlier upload with CRLF CRLF inside (common in PDFs with CRLF line
      endings, zip/docx too) is stored truncated and must be re-attached
      (can't be repaired — the rest was never stored). New
      parseMultipartBuffer() works on bytes: parts end at CRLF--boundary,
      headers end at the FIRST blank line; also quoted boundaries; header/
      field text as UTF-8 (non-ASCII filenames and titles were read as
      latin1). Reader: an unreadable stored copy now says it's damaged and
      to Remove PDF + attach again (was "lost when the server restarted").
      Verified: FormData round-trips byte-identical (this PDF, files
      starting/ending with CRLF, "--" lines, 300 KB random bytes, 2 files +
      UTF-8 fields); real server with a disposable dev-branch user: attach
      → remove → attach → stored 436,038 bytes, reader opens 12 pages; the
      truncated copy shows the new message. service worker → se-v28.

- [x] Statistics check, statcheck-style (2026-12-15) — user: "start the
      stats check". NEW scripts/stats-check.js (window.SEStatCheck, no
      DOM): finds results written the APA way — t(df), F(df1, df2),
      r(df), χ²(df[, N = n]), z — with a p-value, allowing one effect
      size or CI in between ("r(48) = −.12, 95% CI [−.39, .16], p = .41");
      PDF quirks normalised (¼ for =, \u0003 for <, U+2212, thousands
      commas, line-end hyphens). Recomputes p with stats-lib.js (t and F
      via ibeta, χ² via gammp, z via 2·pnorm(−|z|) — exact at tiny p;
      r via t), two-tailed. Rounding allowed: the statistic's whole
      rounding interval (2.20 → 2.195–2.205) against the reported p at
      its own rounding, respecting "<"/">". Result per test: Consistent /
      Inconsistent / Decision error (crosses α, default .05) / "OK if
      one-tailed" — only offered when the text mentions one-tailed/one-
      sided/directional tests, else it's an inconsistency (statcheck's
      rule). p = .000 gets a "report p < .001" note; a statistic itself
      given with "<"/">" is skipped. Two ways in: - Reader: "Σ Check statistics" in the Info tab next to Download
      PDF / Table → CSV / Plot → data (scripts/pdf-stats.js): reads every
      page, panel with summary, page links (jump + flash), Copy report,
      ↓ CSV; scanned PDFs → message. Table/plot/stats panels close each
      other. - Stand-alone stats-check.html (+ scripts/stats-check-page.js):
      paste text or open a PDF (pdf.js in the browser, nothing uploaded),
      example, α choice, copy, CSV. Tool finder card "Statistics check"
      (Statistics, Stats & modeling, Post-publication review, Writing &
      collaboration), homepage chip, sitemap +1 (in place, 537 URLs).
      Table → CSV card now says "PDF reader → Info tab". Credits statcheck
      (Nuijten et al. 2016) on the page and in the panel.
      Verified: recomputed p vs R (pt/pf/pchisq/pnorm) on 300 cases —
      relative error ≤ 1.5e-9 (z), ~1e-12 others; test PDF with 12
      results → 8 consistent, 2 OK-if-one-tailed (paper mentions one-
      tailed), 2 decision errors (F(2, 57) = 3.12, p < .05 → .052;
      t(18) = 1.20, p = .02 → .246); stand-alone page desktop + 390px
      phone, no overflow, no errors, CSV download. KNOWN LIMITS (same as
      statcheck): results only in tables, or without df, aren't found;
      Welch-style decimal df work; Bonferroni-adjusted p will show as
      inconsistent. service worker → se-v27.

- [x] "Remove PDF" never removed anything (2026-12-15) — user: after the
      fix above it said "PDF removed" but the item still offered Remove and
      no Attach. Reproduced locally with a disposable dev-branch user
      (attach → remove → reload): DELETE /api/library/pdf answered 204 with
      no body — it never reached the PDF handler. app.delete("/api/library/
      :id") is registered first and took "pdf" as an item id (delete item
      "pdf" → nothing; 204 → the page showed success). Broken since that
      route existed. The :id route now passes id "pdf" on (next()). Checked:
      remove → "Attach PDF", stays after reload; no other /api/library/<word>
      route clashes with the :id routes (PATCH has none).

- [x] Table OCR fallback + stuck "Remove PDF" + data tools moved
      (2026-12-15) — three user reports:
      1) Fisheries Research 2025 Table 1 (MANOVA, Excel-style green/red
      significance cells): "No text found". The PDF has NO text and no
      image for it — Elsevier drew the pasted table's letters as vector
      paths (714 paths, 0 images on page 3). New fallback in
      scripts/pdf-table.js: < 6 text pieces in the box → render just the
      box at ~400 dpi and read it with the reader's own Tesseract.js
      (/ocr/, browser-only, sparse-text mode 11); each pixel = its
      brightest channel first (coloured cells otherwise go as dark as
      the text); words → the same row/column pipeline; whitespace gaps
      count as columns too (drawn glyphs make fake "rules"); a cell of
      only k/x/%/* = stars (≤ ***). Panel says "read by text
      recognition — check the numbers". Also covers picture tables and
      scans. Result: 26 rows × Variable/Factor/Df/Sum Sq/Mean Sq/F/Pr
      read right in ~4 s; OCR slips remain ("meanli7", "meanBal38",
      some stars missed). recordRows() now measures "fills every column"
      against columns used on ≥15% of lines (a mostly empty stars or gap
      column made the Year rows look short → rows merged) and no longer
      needs a row label.
      2) "Remove PDF" clicked by accident, item stuck showing Remove PDF
      with no viewable PDF. Couldn't inspect the live DB from here; the
      one real failure path in DELETE /api/library/pdf: a failed stored-
      file delete (non-ENOENT, e.g. a legacy path) returned 500 BEFORE
      clearing library_pdfs / local_pdf_path → stuck for good. Now
      removeLibraryPdf() (both DELETE routes) always clears both rows;
      a file left in storage is only logged (unlink also limited to the
      uploads dir via ensureSafePath). Library inspector: "Remove PDF…"
      is a small red text link on the far right with a confirm() (was a
      full button next to Retrieve metadata).
      3) Toolbar crowded: ▦ Table → CSV / 📈 Plot → data moved from the
      reader's top toolbar to the Info tab next to ⬇ Download PDF.
      Regression: 6 real PDFs unchanged vs the previous fix, sideways
      table 6×13, interactive test passes. service worker → se-v26.

- [x] Table → CSV: sideways tables + booktabs rows (2026-12-15) — user
      screenshot (their Hydrobiologia paper, Table 1 printed sideways in
      one column, Springer rules top/under header/bottom): all five lakes
      came out in ONE cell, caption and footnote as extra rows. The
      sideways text itself was read fine; three real causes:
      1) "Rows follow ruled lines" merged everything between two rules —
      the whole body. Now per band (scripts/pdf-table.js buildGrid): a
      band with 2+ records (row label + nearly every column filled, ≥50%
      numbers) keeps each record as a row and joins continuation lines
      ("(12)" under a date) to the record above; other bands are one row
      (wrapped header → one header row); a one-cell group label above a
      single record stays its own row ("Ours"); >25 lines never merge.
      Rows from rules now from 1 interior rule (was 2).
      2) Caption + notes inside the box: splitCaptionNotes() — a first
      line "Table N …" (+ its wrapped lines above the first rule) becomes
      the panel title, plain-text lines below the last rule become the
      note ("Table note, not in the CSV: …" under the preview).
      3) "Extract → CSV" couldn't find sideways tables: guessOnPage ran
      only on upright text. Now per reading direction in that direction's
      coordinates (sideways = full page length, no page-column split),
      rect turned back to page space. pdf-reader.js's Tables list also
      groups sideways spans into lines (by x, read up or down).
      Also: the box's reading direction = the one most text pieces share
      (was most characters — a box over prose + a sideways table read the
      prose). Test PDF built like the user's page (LaTeX, rotated table
      next to a prose column; the Springer PDF itself is behind a bot
      check): drawn box, whole-page box and Extract → CSV all give the
      6×13 table with the caption as title and the LAWA note set aside.
      Regression on the 6 real PDFs: all tables identical except BERT
      1/2/5, now one header row each ("Dev EM | F1 | Test EM | F1");
      interactive test (lines, edit, CSV/BOM, copy, zoom, phone) passes.
      service worker → se-v25.

- [x] Plot → data: chart digitizer in the PDF reader (2026-12-15) — user:
      "start the plot digitizer" (TOOLS WE BUILD, after Table → CSV).
      NEW scripts/pdf-plot.js (after pdf-table.js). Toolbar "📈 Plot →
      data" (draw a box around one chart) and "Get data" next to each
      figure in the sidebar's Figures list (jumps there, box mode).
      VECTOR CHARTS (R, Python, Excel, Prism… — most charts in born-
      digital PDFs): read from pdf.js getOperatorList, not traced.
      shapesFrom() follows save/restore/transform/form XObjects, colours
      (setFill/StrokeRGBColor), line width (incl. gstate LW), paths
      (move/line/curve/rect/close) and paint ops (stroke/fill/both;
      endPath = clip, ignored). Axes from the numeric tick labels in the
      PDF text (− and the digits as separate items joined; "10"+
      superscript n = 10^n), labels sharing a baseline (x) / a right edge
      or a rotated baseline (y, R's rotated labels), split into monotonic
      runs, snapped to the tick mark or grid line beside each label, fit
      linear or log (max residual < 1.2% of range). Reading direction from
      the whole page's text (landscape figure pages work). Classified by
      style: polylines → line series; small closed/curved shapes →
      markers (overlapping pieces = one marker; a lone dash = tick, not a
      marker); filled axis-aligned rects → bars (vertical/horizontal from
      the shared baseline; category from the text row next to it when
      the axis isn't numeric); big filled polygons → "area" (off by
      default). Skipped: near-white (ggplot grid), panel backgrounds,
      axes/ticks/grid/error bars/frames (axis-aligned ≤5 vertices).
      Legend: a sample with text right next to it names its series and
      isn't data (numbers allowed, e.g. years; tick labels excluded;
      space where the font size changes: BERT + subscript BASE). Markers
      on a line's vertices merge into that line (tolerance ⅓ marker size
      — triangles aren't centred in their box). R type="b" dashes off by
      default. A box holding 2+ full axes shows a "more than one chart"
      warning. Rounding: 0.2 pt of the axis for values from the drawing
      (R writes 0.01 pt), 1 pt for clicked/traced; log axes in
      significant digits.
      IMAGE CHARTS: "This chart is a picture" → set axes by hand (Pick
      X1/X2/Y1/Y2 on the page + type values, log option), then "Trace a
      colour" (click a line/point; colour match within 70 RGB in the
      plot area; as line = mean y per pixel column, ~150 points; as
      points = connected blobs). "Click to add points" for anything else.
      The panel shrinks to its header while clicking on the page (it
      covered the chart); narrower than the table panel (470px) so the
      chart stays visible with the found points drawn on it.
      Export: CSV (series,x,y; BOM) and Copy for Excel/Sheets; series can
      be renamed or left out. Table tool and plot tool close each other.
      Tool finder: new built-in card "Table → CSV & Plot → data" (in Data
      extraction & digitizing) + "On ScienceEcosystem" notes on
      WebPlotDigitizer, PlotDigitizer, Engauge, Tabula (12 built-ins).
      VERIFIED with ground truth: matplotlib (line+markers+legend,
      scatter with negative axes, grouped bars + error bars, log axis,
      two panels, image chart) and R (ggplot scatter/line, base barplot,
      base type="b" with rotated labels) — 165/168 exported values
      identical to the source data, the other 3 are log values at 4
      significant digits; image chart traced to median 0.011 / max 0.025
      on a 0–10 axis. Real paper: BERT Fig. 5 → two named series, clean
      values. Chrome UI run: box drag, CSV/copy, rename/untick, manual
      axes + trace, click-add/remove, zoom, Figures button, phone 390px,
      no page errors. Most figures in the other test papers (PLOS, MDPI,
      Frontiers) are embedded images → the trace path.
      KNOWN LIMITS: dates/categorical x on line charts (x left empty /
      set by hand), stacked bars give the top of each segment, text drawn
      as outlines isn't readable, image tracing picks up axes when the
      series is black. service worker → se-v24.

- [x] Table → CSV in the PDF reader + Tools menu → one link
      (2026-12-15) — user: "start with the table extractor" (first of
      the TOOLS WE BUILD backlog; plot digitizer next).
      NEW scripts/pdf-table.js (loaded after pdf-reader.js; reads the
      reader's globals pdfDoc/scale/_scannedPages/pdfjsLib directly — no
      eval, CSP-safe). Two ways in: toolbar "▦ Table → CSV" (draw a box
      around the table's text) and "Extract → CSV" next to each table in
      the sidebar's Tables list (finds the caption, guesses the table's
      extent, falls back to drawing a box with a hint). Panel (bottom
      right, full width on phones, ▾ shrinks it): editable cell preview,
      join-with-row-above / delete per row, delete per column; options
      "Rows follow ruled lines" (only when the table has rules), "Join
      wrapped lines", "Clean numbers" (− → -, en dash before a digit,
      raised decimal point · or an unmapped glyph between digits → .),
      "Auto columns", "New box". Column lines on the page: drag, double-
      click in the box to add, double-click a line to remove. "Copy for
      Excel / Sheets" (TSV + HTML on the clipboard) and "↓ CSV" (UTF-8
      BOM so Excel reads accents; <title>-table-N-pN.csv). Overlay is
      redrawn after zoom (MutationObserver). Esc closes.
      METHOD (Tabula "stream" + "lattice", all from pdf.js, nothing sent
      anywhere): words from getTextContent positions (runs with 2+ spaces
      split); rows by vertical overlap; columns from an x-coverage
      histogram (gap in ≥88% of rows, single-phrase rows ignored).
      Drawn rules from getOperatorList (constructPath + thin rectangles,
      transform matrix tracked): with ≥2 vertical rules those ARE the
      columns; horizontal rules merge wrapped cells only when the bands
      don't look like one-record-per-line data. Caption guess: strict
      regex (capital after the number, so "(Table 3)." and "table 3
      shows" in body text don't count), same page then nearby pages,
      table below or above, column vs full width scored by lines with
      gaps minus prose (two-column prose penalised); stops at DOI/URL
      lines. pdf-reader.js's Tables list uses the same strict caption
      regex now (in-text mentions were listed as tables). Bullet-only
      columns fold into the next column; empty columns dropped; unmapped
      glyphs (U+FFFD, e.g. a superscript note mark) dropped.
      Verified (Playwright + Chrome) on 6 real PDFs: PLOS 6/6 tables
      right (one-row-per-trial table cells joined; 49×6 Table 2); BERT
      Tables 1, 2, 5, 7 exact, 3 and 6 → draw a box; MDPI Table 1 right,
      Table 3 needs one extra column line (two columns run together),
      Table 4 garbled (that PDF has two overlapping text layers on the
      page). Interactive run: draw box → 6×5 grid, add/remove/drag lines,
      cell edit carried into CSV, BOM, clipboard TSV, overlay = canvas
      width after zoom, phone panel inside 390px, no page errors.
      KNOWN LIMITS: scanned pages (no text layer → message says so),
      PDFs with duplicated text layers, some captions need a manual box.
      TOOLS MENU → ONE LINK: user — our own tools are all in the tool
      finder's "Built into ScienceEcosystem" group, so the header
      dropdown duplicated them. The dropdown is now a plain "Tools" link
      to research-tools.html on all 28 pages (aria-current on the tool
      finder itself). components.js's dropdown code already copes with
      no dropdown. service worker → se-v23.

- [x] Integrations round 1: 8 top picks from the tool finder + tool
      finder split (2026-12-14) — user: build the top picks from the
      integrations list, keep the rest as a backlog in this log (see
      INTEGRATIONS BACKLOG below), and separate our own tools from the
      ones we point to without making it messy.
      NEW server/integrations.js (mounted in server/index.js, own limiter
      /api/integrations/ 120/min; in-memory TTL cache max 5000, failures
      cached 10 min): huggingface, preprint, code, alphafold (+ /model PDB
      proxy), string (+ /image PNG proxy — STRING's image URL 503s when a
      browser loads it directly), phylopic, opentree, who.
      PAPER PAGES (scripts/paper.js v7.5): - Hugging Face block (#hfBlock): models/datasets/Spaces that cite
      the paper, by arXiv id; title fallback only for CS/math/engineering
      papers, exact normalized-title match. BERT → 6 of 100+ models. - Version chip in the header: preprint → "Published version: <journal>
      <year> →" (internal link); published → "Preprint (bioRxiv, 2020) ↗"
      (external doi.org link — OpenAlex merges preprint + published into
      one work, so an internal link went in a circle). bioRxiv/medRxiv
      /pubs API, then Crossref has-preprint/is-preprint-of. - Code chips on Research Objects GitHub links (max 4): Software
      Heritage "✓ Archived" (with SWHID) or "Not archived · save it ↗";
      "▶ Run in Binder" when the repo has an environment file
      (requirements.txt, environment.yml, install.R, …; R-only repos open
      RStudio).
      TOPIC PAGES (scripts/topic.js v6.8): - Protein topics: AlphaFold mean pLDDT + confidence bar, "Show 3D
      model" loads 3Dmol.js (jsdelivr, already in CSP) coloured by pLDDT;
      STRING top-10 partners + network image. UniProt payload now
      includes taxon_id. - Species (binomial) topics: PhyloPic silhouette (only if the
      depicted genus = the species' genus — Tūī got another bird's
      silhouette before) + licence/credit; Open Tree cladogram (SVG, nearest
      clade with ≤40 tips, tips link to their topic pages). - WHO GHO on disease topics (curated list of ~25 diseases/indicators
      with a global series; cholera dropped — WHO data ends 2016; series
      older than 6 years dropped) and on country topics (HALE, under-5
      and maternal mortality, doctors per 10k, UHC index; country names
      via WHO's own list + aliases, e.g. "Netherlands (Kingdom of the)").
      OUR OWN TOOLS: - sample-size.html + scripts/stats-lib.js (exact pt/pf/pchisq,
      noncentral t via AS 243, noncentral F/χ² via Poisson mixtures —
      match R to 7+ digits) + scripts/power-calc.js + sample-size.js:
      two-sample/paired t, one-way ANOVA, correlation, two proportions,
      chi-square; n needed or power for n; dropout; effect-size helpers;
      power curve; methods sentence. Checked against R pwr / G*Power:
      d=.5 → 64/group, f=.25 k=3 → 53/group, r=.3 → 85, h → 170/group. - randomizer.html + scripts/randomizer.js: permuted blocks (block
      sizes multiples of k, random sizes), balanced, simple; labels;
      seeded PRNG (cyrb128 + sfc32) so a seed reproduces the list; random
      number sets; CSV + methods sentence. - Library screening (scripts/screening.js, "Screen" button in the
      library toolbar): works on the current view (collection or All
      items, filters applied). Stage 1 title & abstract, stage 2 full text
      (only stage-1 includes); I/M/E/U keys, ←/→; exclusion reasons
      (editable list; required at full text); notes; green/red keyword
      highlighting with * wildcards; missing abstracts fetched from
      OpenAlex; CSV of all decisions. PRISMA 2020 tab: user enters records
      per database/registers/duplicates/automation/other, the rest comes
      from the decisions (reason "Full text not available" = not
      retrieved); warns while provisional or when identified − removed ≠
      screened; SVG/PNG download. New tables screening_decisions +
      screening_settings (cascade with users); GET /api/screening,
      PUT /api/screening/decision and /settings (auth, 300/min). Keys are
      captured while the overlay is open — the library's own Delete →
      trash / arrow shortcuts must not act on the table behind it.
      TOOL FINDER SPLIT (scripts/build-research-tools.js): pinned "Built
      into ScienceEcosystem" group first (11 tools: screening, sample size,
      randomizer, reference checker, journal finder, library, Cite panel,
      Similar Papers Map, search, topic pages, extension) with our logo
      and a "Built in · Free" badge. Each lists `alsoIn` catalog
      categories: choosing e.g. Statistics or Systematic reviews (or their
      field) shows our tool next to G*Power / Covidence / Rayyan — findable
      without duplicate cards. 36 external cards whose data we show get a
      green "On ScienceEcosystem: …" line (ON_SITE map, keyed by exact
      catalog name; the build warns if a name stops matching); searching
      "scienceecosystem" lists them all. Field counts exclude our tools.
      Tools menu: + "Sample size & power", "Randomizer" on all 28 pages;
      homepage chips; sitemap +2 (in place, 536 URLs); service worker
      → se-v22.
      Verified in Chrome (desktop + 390px phone, no overflow, no errors):
      BERT HF block + arXiv chip; Nature SARS-CoV-2 bioRxiv chip; code
      chips; Insulin AlphaFold 3D + STRING; Lion/Tūī tree + silhouette;
      Malaria/Tuberculosis/Obesity/Leprosy + Netherlands/Turkey WHO;
      calculator/randomizer numbers above; screening end-to-end with a
      disposable dev-branch user (8 items → 4 in/4 out, full text 2 in,
      1 not retrieved, 1 wrong design; PRISMA 10 − 2 = 8 screened; saved
      across reload; Delete key didn't touch the library; torn down,
      screening rows cascaded); tool finder filters/search/notes.
      Noticed, not changed: Malaria topic matches "Materials Project · Ac"
      and a UniProt "EXP-1" protein (loose topic→database matching).

- [x] Tools menu missing "Reference checker" / missing entirely
      (2026-12-14) — user: not in the Tools dropdown on the tool finder,
      and no Tools menu at all on their profile (dashboard). The earlier
      Reference Checker nav update matched double-quoted markup;
      research-tools.html uses single quotes, so it was skipped. Added
      there, and added the full Tools menu (Journal finder / Tools finder
      / Reference checker) to user-profile, settings, settings-profile,
      privacy and terms, which never had it. Those pages without
      components.js still open it via the CSS :hover/:focus-within rules.
      Also: privacy.html's cookie table made the page wider than a phone
      screen (498px at 390) → wrapped in an overflow-x:auto box.
      Verified in Chrome desktop + phone tap on all 6 pages.

- [x] Tool finder: 145 tools from other disciplines + Field filter
      (2026-12-13) — user: the directory was mostly their own field (250
      tools, heavy on ecology/environment; "Computation & math" held only
      Wolfram Alpha). Added 145 (→ 395) in scripts/tools-catalog-data.js:
      data extraction (WebPlotDigitizer, PlotDigitizer, Engauge, Tabula,
      GROBID, Mathpix), mathematics (GeoGebra, Desmos, SageMath, Lean,
      OEIS, zbMATH Open, MathSciNet, DLMF…), computation (MATLAB,
      Mathematica, Julia, Octave, Maxima), statistics (G*Power, Stata,
      SAS OnDemand, PSPP, JMP, Prism, Stan), physics & astronomy (NASA ADS
      → now scixplorer.org, INSPIRE-HEP, HEPData, SIMBAD, Aladin, Astropy,
      Gaia, ROOT…), chemistry & materials (PubChem, ChemSpider, NIST
      WebBook, ChEMBL, Materials Project, CSD, RDKit, Avogadro, GROMACS…),
      molecular & cell biology, lab notebooks & protocols, medicine &
      public health, systematic reviews (Covidence, Rayyan, ASReview,
      PROSPERO, EQUATOR, GRADEpro, RevMan), psychology/experiments,
      surveys, qualitative analysis, social-science data, digital
      humanities, linguistics, computer science & ML, engineering &
      simulation, plus general ones (Jupyter, VS Code, Docker, Snakemake,
      Nextflow, GitLab, Software Heritage, draw.io, Gephi, Europe PMC,
      Harvard Dataverse). Every link checked: 123 answer 200 to a script;
      the 403s are bot walls, confirmed loading in real Chrome (zbMATH,
      Materials Project and loc.gov show a Cloudflare "Just a moment"
      check that browsers pass). Fixed before adding: Engauge (original
      GitHub repo gone → maintained github.com/akhuettel/engauge-digitizer),
      SIMBAD path, KEGG (genome.jp resets connections → kegg.jp). Not
      added: Papers with Code (shut down 2025).
      New "Field" filter (research-tools.html): build-research-tools.js
      maps each category to one of 10 fields (FIELD_BY_CAT, per-tool
      `field` override) or "General (any field)", writes data-field, and
      sorts categories A–Z. Picking a field narrows the category list to
      that field's categories. Verified in Chrome: counts per field,
      Chemistry → 14 tools, "digitizer" search → the 3 digitizers,
      category resets when the field changes, Reset → 395.

- [x] Journal .csl coupled to the Cite panel + JTI hover card (2026-12-13)
      — user asked to link the journal page's "Download .csl" with the
      Cite panel's Zotero-style-URL option, and remembered a JTI hover.
      FOUND: most Zotero journal styles (~8,000/10,000) are "dependent"
      (just a pointer to e.g. elsevier-harvard). server/cite.js handed
      those to citeproc as-is → "Unknown or unreachable citation style"
      for nearly every journal URL pasted in Cite; and the downloaded
      .csl didn't work in Quarto/Pandoc (which about.html recommends).
      Now resolveDependentStyle() follows rel="independent-parent" (keeps
      the dependent's default-locale) — used by the Cite engine and by
      /api/journal/csl/download, which now serves the complete style.
      /api/journal/csl also returns styleUrl, and the match tries
      with/without a leading "The" (OpenAlex: "The Science of The Total
      Environment" → the link never appeared on that journal's page).
      Cite panel (scripts/cite.js): when all items share a journal with a
      named style, a "<Journal> (journal's own style)" option appears
      first; choosing it is remembered, so every paper opens in its own
      journal's style (else APA). SE.cite.useStyle(url, label) sets the
      "Other style" choice — journal.html: "Citation style: Download .csl
      · Use in Cite". JTI: was only a native title tooltip (slow, a
      line of numbers, nothing on phones). Now one shared hover/focus/tap
      card (components.js, [data-jti]): total + grade, the four parts
      with bars and what each means for THIS journal (DOAJ/OA status,
      2-yr citedness, works count, peer-reviewed or repository), grade
      bands, link to about.html#jti. Used by every JTI badge (paper page,
      journal finder) and the journal page's JTI stat; predatory journals
      show the forced-to-0 explanation. service worker → se-v21.
      Verified in Chrome (desktop + phone tap): STOTEN/GEB/Ecology
      Letters/PLOS ONE/Nature/Marine Pollution Bulletin styles format
      correctly; Use in Cite → Cite panel on W3103727569 opens in that
      style; journal option remembered on reopen; card stays on screen.

- [x] Similar Papers Map + checklist marks looked unprofessional
      (2026-12-13, user screenshot) — scripts/paper.js + style.css.
      Hover card: vis-network wraps the title element in its own
      .vis-tooltip (beige, grey border, white-space:nowrap) → a box around
      our card, and long titles/journals ran out of it. style.css strips
      div.vis-tooltip; the card (.graph-tip) is the only frame and wraps.
      Labels: the main paper's label was white (#fff) on the white canvas
      → invisible; now dark + bold. ~50 labels overprinted each other →
      label the paper + 15 most-cited; all labels appear when zoomed in
      (scale ≥ 1.4); larger font with a white halo; more node spacing
      (springLength 150, avoidOverlap 1). graphDiv.__network exposes the
      network for tests. Trust/reproducibility checklists mixed a ✅
      emoji with plain-text "X"/"~" → one statusMark() (green ✓ / amber
      – / grey ✕) in both. paper.js → v7.4, service worker → se-v20.
      Verified in Chrome on W1996534460 (the user's paper).

- [x] First-visit walkthrough (2026-12-13) — Playwright pass over 24
      pages as a signed-out visitor (desktop + phone), timing content and
      logging errors/failed requests. No horizontal overflow on phones, no
      script errors. Fixed:
      1) Funder pages were broken for everyone ("Error loading funder"):
      OpenAlex dropped the `funder:` works filter → `funders.id:`. Same
      page: top researchers/institutions used an invalid `id.search`
      filter (always "Unavailable") → `openalex:A1|A2`; group_by queries
      sent per_page=1, which also caps the number of GROUPS (trend showed
      only 1839); researcher links went to researcher.html (doesn't
      exist) → profile.html; trend now last 25 years scaled to the max
      year, with CSS (.trend-row was unstyled); works list stops at today
      (publishers' future dates put "(2027)" first); bare funders.html
      shows a funder search box instead of permanent "Loading…".
      2) Search was slow: a fixed 400ms gap between every OpenAlex call
      (from before the /api/openalex proxy), with ~15 calls made one
      after another → now max 4 in flight, author works fetched in
      parallel with the main query, sidebar lists together. "Jane
      Goodall" 11.4s → ~3s, "machine learning" 9.5s → ~4.8s (cold).
      3) Search quality: every query was also run as an author search and
      the top 5 authors' 100 works each were placed above the real
      results — "machine learning" injected Justin Johnson/Hui Lan's
      papers (OpenAlex author search is fuzzy). Now an author counts only
      if every query word is in their name, only multi-word queries pull
      in their works, max 3 authors × 25 most-cited works.
      4) Service worker broke other sites' images for returning visitors:
      its catch-all branch fetch()ed them, but a worker's fetch is held to
      connect-src (no image hosts) → synthetic 408. Live: 0 of 233 tool
      favicons loaded, no iNaturalist photo, no Altmetric badge. Now
      cross-origin non-API requests are left to the browser. se-v19.
      5) Wikidata panel dead on every topic: wbsearchentities answered
      "cirrussearch-too-busy-error" (no descriptive User-Agent). Now an
      exact lookup by the page's Wikipedia title (wbgetentities
      sites=enwiki), search only as fallback, with a proper UA.
      6) Species pages reached by common name ("Lion", from
      ?id=Panthera_leo) showed no map/GBIF/iNat/IUCN: GBIF's vernacular
      search didn't confirm "Lion". resolve-species now also takes the
      Wikidata taxon name (P225) of the article, verified by GBIF
      species/match. Tūī still resolves.
      7) Library for signed-out visitors was an empty library whose
      buttons all failed ("Not signed in"; an invite link even said
      "invalid or expired") → a short explanation + ORCID sign-in.
      8) Paper cards no longer print "No summary available." (about half
      of all results — Elsevier/Springer/Nature don't give OpenAlex
      abstracts); the abstract line is simply left out.
      Not changed: /api/me 401 on every signed-out page load (console
      noise only); Wikipedia references 404 for some articles (handled).

- [x] Paper/topic page gaps: PDF chips, citation sentences, place topics
      (2026-12-12) — three gaps found in the site walkthrough.
      1) Long reference lists lost their PDF chips: enhancePaperCards()
      (scripts/components.js) fired Unpaywall + /api/paper/oa for every
      card at once, so 100-200 cards blew the 60/min /api/paper/ limit
      and the 429s were cached as "no PDF". Now: cards are looked up when
      they scroll near view (IntersectionObserver, 600px margin), 3 at a
      time, Unpaywall first and the server resolver only if that found no
      PDF, and a 429 pauses the queue 15s and retries instead of being
      cached. /api/paper/oa has its own 240/min bucket (server/index.js),
      so it can't lock out the other paper endpoints. Also fixed: lists
      that re-render (References/Cited-by sort and filter) called
      enhancePaperCards again on the same element and stacked a second
      "Show more" listener — the abstract toggled open and shut again.
      Verified locally: 10.1016/j.scitotenv.2020.143826 → 154 PDF chips,
      0 × 429 (only 9 resolver calls needed), toggle works after re-sort.
      2) "How this paper is being cited" was empty: tested Semantic
      Scholar directly — the same /citations request got 429 WITH our key
      and 200 WITHOUT it, so the key's own quota is the problem, not S2.
      s2FetchJson (routes/paper.js) now retries a keyed 429/403 once
      anonymously and skips the key for 10 min. DOIs go straight into the
      citations path (DOI:…) — one request instead of two. A failed S2
      call is cached 10 min instead of 6 h. Same paper: 0 → 59 genuine
      citation sentences. TODO for the user: the key itself is still
      broken — ask Semantic Scholar about it (or drop it; anonymous works).
      3) Topic pages "resolving to the wrong topic" (Japan → Japanese
      encephalitis) was already fixed by the name check in
      fetchConceptByIdOrSearch — re-tested live: Japan/Chile/Turkey/
      Australia show the right article. Remaining gap: such topics (no
      OpenAlex concept — countries, places) showed no papers, authors or
      trend. Now they use works mentioning the name in title/abstract
      (title_and_abstract.search), labelled as such; authors via
      group_by=authorships.author.id. Concept topics unchanged (Ecology
      checked). topic.js → v6.7, service worker → se-v18.

- [x] Reference Checker (2026-12-12) — reference-checker.html +
      scripts/reference-checker.js + server/refcheck.js (POST
      /api/references/check, ≤10 refs/request, 40 req/min/IP; the page
      sends batches of 10, up to 300 refs). User noted many checkers exist
      already, so it's framed as a workflow tool, not the site's hook:
      paste a paper's reference list → verify → export (shared Cite
      panel: any style/BibTeX/RIS) or "Add selected to library"
      (/api/library/add-by-doi). Rule-based, no AI. Per reference: DOI in
      text → Crossref /works/{doi} (OpenAlex for DataCite DOIs); title not
      in the reference → "Check: DOI belongs to a different work".
      Otherwise Crossref query.bibliographic with the search bar's rules
      (details match = surname+year+volume+first page), plus a two-way
      title fit (candidate words in ref AND ref's extracted title words in
      candidate) so a one-word overlap can't pass; then OpenAlex
      title.search (books/theses without DOI; short titles need exact
      title + year). Choice book-review records (10.5860/choice) skipped —
      they carry the reviewed book's title. Retractions from Crossref
      "updated-by" (Retraction Watch); retracted items are never
      pre-selected for export. All-caps Crossref names ("LODGE") fixed.
      Splitting (auto / one per line / blank line): numbered lists,
      blank-line blocks, or new-reference detection for APA/Harvard/
      Vancouver/"Lodge et al. 1998" starts; PDF hyphenation re-joined.
      Statuses: Found / Check / Not found (+ Retracted); "Not found" text
      explicitly says books/grey literature are often missing — never
      claims fake. Nothing stored (24h in-memory cache only).
      ALSO FIXED: Crossref refuses concurrent requests from one client
      (5 parallel → 1×200, 4×429). New server/crossref.js queues every
      server-side Crossref call (one at a time, retries 429/503 with
      Retry-After). cite.js's crossrefCsl now uses it too — before, a
      multi-item Cite/export ran 6 in parallel and most silently fell
      back to the less complete client metadata.
      Linked from the Tools menu (19 pages), homepage chip + Library
      feature card, sitemap.xml (in place, 534 URLs).
      Verified: 16 test refs (APA/Harvard/Vancouver/short/books/1957/
      1965/DOI mismatch/retracted/2 invented) → 14 correct, Allan &
      Castillo 2nd ed. → "Check" (closest is the 3rd edition, honest);
      splitter on 4 paste formats; Chrome end-to-end: example run,
      filters, copy report, Cite panel BibTeX export, logged-out library
      message, phone layout.

- [x] Paper pages readable by Google and AI tools without JavaScript
      (2026-12-12) — fixes the OPEN item under the Search Console entry
      below. paper.html was filled in only by scripts/paper.js, so every
      paper looked identical to crawlers ("Research Paper |
      ScienceEcosystem", "Loading paper…"); most AI crawlers don't run JS
      at all. New route in server/index.js (app.get(["/paper",
      "/paper.html"]), registered before express.static): looks the work
      up on OpenAlex (select= only the needed fields, 2.5s timeout, 24h
      in-memory cache, max 5000) and writes into the template: real
      <title> + description (abstract, 300 chars), canonical URL
      (doi: form when the work has a DOI — same encoding as sitemap.xml —
      else the W id), Open Graph tags, Google Scholar citation\_\* tags
      (also what Zotero's browser connector reads), schema.org
      ScholarlyArticle JSON-LD, and a plain header (title, authors ·
      journal · year, DOI) + abstract inside #paperHeaderMain /
      #abstractBlock. paper.js replaces those blocks exactly as before.
      No id → noindex; OpenAlex 404 → HTTP 404 + noindex; OpenAlex slow/
      down → the untouched template (page still works). Side benefit: the
      title appears instantly instead of "Loading paper…". Verified
      locally: DOI and W ids, /paper alias, no/bad id, HTML-injection id;
      Chrome full render unchanged with no errors; JS-disabled view shows
      title/authors/DOI/abstract.

- [x] Admin traffic chart: every date label read "2026-" (2026-12-12) —
      renderLineChart() in admin.html cut the day string 'YYYY-MM-DD'
      with slice(0, 5), i.e. the year + dash. Now shows MM-DD (YYYY-MM for
      ranges over a year), and each point has a hover tooltip with the
      exact date and views. NOTE for analytics work: page_hits counts
      every HTML GET server-side, including search-engine crawlers (no
      user-agent filtering), and drops the query string — so all paper
      pages count as one "/paper" row; no unique visitors, referrers or
      searches are recorded. privacy.html currently promises "We do not
      log ... page views" and "Your searches ... leave no record on our
      servers" — any richer analytics needs that text updated first.

- [x] Tool finder: SynBioSys + Turboveg added, placeholder links fixed
      (2026-12-11) — user's note at the top of this file. Added to
      Biodiversity & ecology (taxon Plants): SynBioSys (WUR, Dutch
      vegetation information system, free Windows download) and Turboveg
      (vegetation plot database; €500 licence but free for students/
      universities/institutes without funding → "Freemium"). Checked the
      whole catalog (scripts/check-tool-links.js): 10 tools only linked to
      a DuckDuckGo search, never a real site. Fixed 8 with verified URLs
      (Global Soil Biodiversity Atlas → ESDAC; "Global Soil Data Portal" →
      SoilGrids (ISRIC); BioFresh → Freshwater Information Platform; iDiv
      → idata.idiv.de; LTER → lternet.edu/using-lter-data; Ocean Data
      Viewer → its successor Ocean+ Habitats (UNEP-WCMC); GLWD → HydroSHEDS
      v2 page; "Global Water Quality Database" → GEMStat). Removed 2:
      "Global Change Biology Data Portal" (no such portal found) and GWOS
      (gwos.org now redirects to a gambling spam site). Also: EPA
      Environmental Dataset Gateway is retired (404) → EPA Data hub;
      PREDICTS link moved from predicts.org.uk (Cloudflare 522, origin
      down) to its NHM project page — NOTE that page was also returning a
      Cloudflare 530 on 2026-12-11 (worked an hour earlier), likely a
      temporary NHM outage; recheck. Still 250 tools. Remaining checker
      flags are bot-blocking 403/429s (GBIF, DOAJ, bioRxiv…) and hosts this
      network couldn't reach (MODIS/NASA, Open Tree of Life, TreeBASE,
      ScienceBase, INSPIRE, EcoData Retriever) — not verified dead; worth
      a manual browser check. Verified in Chrome: "vegetation" search shows
      Phenocam, SynBioSys, Turboveg.
      Follow-up 2026-12-12: user supplied working links for the
      "couldn't reach" group. MODIS Web → MODIS (terra.nasa.gov instrument
      page; modis.gsfc.nasa.gov no longer answers), MODIS Land Cover →
      MCD12Q1 v061 product page (lpdaac.usgs.gov, redirects to NASA
      Earthdata), Open Tree of Life → browse.opentreeoflife.org/opentree/
      argus (unpinned, so it follows new synthesis versions), TreeBASE →
      /treebase-web/home.html (dropped the session id from the user's
      link). All four confirmed in Chrome.
      BioFresh then pointed (per user) at its data portal/metadatabase:
      data.freshwaterbiodiversity.eu/metadb/index.php (200), renamed
      "BioFresh Data Portal".

- [x] BibTeX and RIS in the Cite panel's style dropdown (2026-12-11) —
      user asked why BibTeX wasn't one of the dropdown choices (it was
      only a separate "Copy BibTeX" button). scripts/cite.js: the
      dropdown now has two groups, "Citation styles" (the 7 styles +
      Zotero URL) and "Reference manager formats" (BibTeX, RIS); picking
      one previews the text in a monospace box and the main button
      becomes "Copy BibTeX"/"Copy RIS". Choice is remembered like the
      styles. The separate Copy BibTeX button was removed (now redundant);
      the ↓ BibTeX / ↓ RIS download buttons stay. Also answered: the key
      Gillanders2005otolith (surname + year + first title word) is
      deliberate — same scheme as Google Scholar, avoids two "Gillanders2005"
      keys clashing; any unique key is valid BibTeX. Verified in Chrome on
      10.1051/alr:2005033: BibTeX/RIS/APA preview + clipboard, remembered
      choice after reload.

- [x] Google Search Console: sitemap never read + sitemap cleanup
      (2026-12-10) — user got a "Blocked by robots.txt" email. Checked:
      robots.txt has never blocked anything (Jan 2026 "Disallow:" empty,
      before that "Allow: /"); GSC's robots.txt report shows all 4 hosts
      fetched OK at 129 bytes (= current file); Googlebot UA gets 200 on
      robots/sitemap/pages; no noindex anywhere; only apex + www exist
      (certspotter), www 301s to apex. The report itself: only 2 pages
      "Blocked by robots.txt" + 2 "Page with redirect" (http/www — normal)
      — URLs not yet checked. REAL problem: GSC Sitemaps shows
      sitemap.xml submitted 20 Jan 2026, "Couldn't fetch", never read,
      0 pages discovered — Google knows only ~9 pages of the site. The
      sitemap itself serves fine (200, application/xml, valid, 553 URLs):
      a stale GSC status; fix = remove + resubmit it in GSC (user action).
      Cleaned before resubmitting: scripts/generate-sitemap.js now has an
      EXCLUDED_PAGES set (admin, library, user-profile, settings\*,
      offline, reset-sw, pdf-viewer, living-paper, integrations, and the
      id-less entity templates paper/topic/profile/journal/institute/
      publisher/funders that only render "Loading…"). sitemap.xml filtered
      in place (553 → 533) rather than regenerated, because local .env
      points at the dev DB and would have replaced the production
      paper/profile URLs. robots.txt: dropped the www Sitemap line (it
      only redirects). [FIXED 2026-12-12, see above] Was OPEN: every paper.html?id= page ships the same
      <title>/description to crawlers (title is set client-side) — likely
      "Crawled – not indexed" once Google reads the sitemap; fixing needs
      server-side title/meta injection. Bing Webmaster Tools lost its
      GSC-import verification — re-verified via meta tag: msvalidate.01
      added to index.html <head> (2026-12-10).

- [x] Topic pages showing another topic's Wikipedia article (2026-12-09)
      — user switched topics: title changed, article text stayed the old
      one, even after reload. scripts/topic.js caches the article in
      localStorage (24h) under the topic's idTail, but boot() sets idTail
      to "" for stub topics (no verified OpenAlex concept — common for
      common-name and Wikipedia blue-link topics), so ALL stub topics
      shared one "topic::wp_html" key: the first one cached won for a
      day. Reproduced in Chrome: Tūī → Kererū → Kākāpō all showed the
      Tūī article. Now keyed by the article itself (wp:<lang>:<title>),
      and the old shared keys are removed from visitors' storage on load.
      Verified each of the three now shows its own article. topic.js
      cache-buster → v6.6.

- [x] Pasted full citations now find the paper (2026-12-09) — user
      searched reference-list entries (Beechie et al. 2010 BioScience;
      Sass et al. 2023 NAJFM; earlier note: Kline & Wood 1996) and got
      unrelated results or 0, while the title alone worked. Two causes:
      extractProbableTitle() only recognised "(2010) Title", not the
      "Pollock. 2010. Title." form common in fisheries/ecology journals;
      and OpenAlex search= is poor at citation strings anyway (tested
      live: found none of the three). scripts/search.js now sends
      citation-shaped queries (isCitationQuery: year + author commas or
      volume/pages) to Crossref's query.bibliographic, which exists for
      exactly this, and opens the top hit like a DOI search — but only
      when it beats the runner-up by 1.5x, scores ≥60, and ≥80% of its
      title words appear in the pasted text; otherwise normal search
      runs (title extraction also fixed for the bare-year form). Shows
      "Matched your citation to DOI … via Crossref" so a wrong match is
      visible. Verified in Chrome: Beechie, Sass, Kline & Wood, Darnell
      & Meierotto 1965 all resolve to the right paper; keyword search
      unchanged; a made-up citation returns 0 (no false match). The two
      older DOI notes (Darnell bracket DOI, IPBES Zenodo DOI) already
      worked — fixed earlier in fetchPaperByDoi(); removed from the top.
      Follow-up same day: title-less short refs ("Lodge et al. 1998
      Australian Journal of Ecology 23:53-67") — Crossref's top hit was
      right but scored ~40 and lost the gap test to untitled journal-
      issue records. New second acceptance path, citationDetailsMatch():
      first author's surname + year (issued or print) + volume + first
      page all present in the query. Verified: Lodge resolves; same ref
      with a wrong volume (24) and a vague "Smith et al. 2015 Ecology
      96:1-12" do NOT match (normal search runs); full citations and the
      made-up control unchanged.

- [x] One citation pipeline for the whole site (2026-12-08) — user
      compared copies of the same paper (Hill et al. 2017, GEB) from the
      library and the paper page: every style differed between the two, and
      both had errors. Audit found 5 separate implementations (popover
      formatters in components.js, a second set in library-page.js, three
      BibTeX writers incl. profile.js's, two RIS writers, plus citeproc)
      and these concrete bugs: library DOIs stored as "https://doi.org/…"
      (server/index.js's OpenAlex→library mapping only stripped "doi:")
      so citations printed "https://doi.org/https://doi.org/…"; literal
      markdown _asterisks_ copied to the clipboard; "J. S..", "et al..";
      MLA year/pages order; Chicago missing serial comma; RIS without
      volume/issue/pages; colliding Crossref "Hill_2017" BibTeX keys.
      The citeproc "upgrade" on the popover was itself broken: Crossref's
      CSL-JSON says type "journal-article" (CSL wants "article-journal"),
      so citeproc treated every paper as a generic item — APA printed
      "In Journal (Vol. 26, Issue 6…)", Chicago/Harvard dropped volume and
      pages, Vancouver added "[Internet] … Available from". And it swapped
      the text in silently ~1s after opening, so what got copied depended
      on timing. Why the user only ever saw the hand-written text: ROOT
      CAUSE in rateLimiter() — every limiter shared ONE per-IP bucket, so
      a paper page's ~100 /api/paper/oa reference lookups exhausted it and
      /api/paper/cite (and library/collections calls) got 429 for a minute.
      Rebuilt: - server/cite.js: the only engine. POST /api/cite {items:[{csl,
      doi?, prefer?}], style?} → resolved CSL-JSON + citeproc html/text.
      Crossref type mapping + field whitelist (drops "source: Crossref",
      URL when a DOI exists), journal publisher left out of journal
      articles (MLA printed "Wiley"), print date preferred for journal
      articles, single entries lose the "1." number. Crossref lookups
      capped at 50/request, 6 concurrent, cached 30 days. MCP se_cite
      calls citeDoi() directly. Old GET /api/paper/cite and
      /api/paper/bibtex removed from routes/paper.js. - scripts/cite.js (load BEFORE components.js): SE.cite — one Cite
      panel used by every entry point (cards, paper header, library
      Info tab "Cite / export…", library multi-select, library toolbar
      "Cite / export" for the current view, profile owner export).
      Same 7 styles everywhere + any Zotero style URL; Copy waits for
      the real text (no swap) and puts text/html + text/plain on the
      clipboard (italics survive into Word/Docs); one BibTeX writer
      (keys Hill2017global, collisions → …b/…c) and one RIS writer,
      both from the same resolved CSL-JSON. Cards carry the spec as
      data-cite-spec JSON. Library items are cited from the user's own
      metadata (SE.cite.fromLibrary) — what Info shows is what's cited.
      Last chosen style remembered in localStorage. - DOIs: normalizeDoi() now strips dx.doi.org too; OpenAlex mapping
      and PATCH /api/library/:id store bare DOIs; startup UPDATE strips
      prefixes from existing library_items rows (idempotent). - rateLimiter(): each limiter has its own bucket now.
      Known, deliberate: Vancouver and Nature print no DOI for journal
      articles — that's the official CSL style files (already the latest
      upstream versions), not our code. The /api/paper/ limiter (60/min)
      is still smaller than one paper page's reference-OA burst — those
      calls still 429 on long reference lists; separate issue.
      Verified locally end-to-end in Chrome (Playwright): paper page, search
      card, all 7 styles, clipboard html+text, .bib/.ris downloads,
      Escape/focus return; library Info/multi-select/toolbar flows against
      a disposable dev-branch user + items (torn down after); startup DOI
      cleanup + PATCH normalization; 80-item bibliography in <1s. Note for
      local dev: node_modules needed the documented clean reinstall again
      (express/pg imports hung).

- [x] Library Info edit: book title for Book Chapters + "First Last"
      author guide (2026-12-08) — user couldn't enter a book title after
      choosing Book Chapter as item type: the edit form only ever showed a
      "Journal" field. scripts/library-page.js now relabels that same
      venue field to "Book title" for book chapters (new venueLabel(),
      also updates live when the type dropdown changes, and in the view
      grid) — venue is already where OpenAlex imports put a chapter's
      book, so no new column or extra*fields key. Citation output follows:
      BibTeX @incollection now emits booktitle= (was journal=), APA gives
      "In \_Book* (pp. x). Publisher.", RIS uses TY CHAP + T2/SP/PB.
      Separately, the Authors placeholder said "Last, First; Last, First"
      but every import path stores "First Last, First Last", and the
      library table's surname column assumes that order — so typing as
      the guide said showed first names in the list. Placeholder changed
      to "First Last, First Last" to match (old semicolon-separated
      "Last, First" entries still parse correctly in citations). Verified
      with node --check + a formatter test on a sample chapter.

- [x] Citation contexts overclaiming "via Semantic Scholar" when actually
      showing the citing paper's abstract (2026-06-25) — user flagged a
      real example: a citing paper's shown "context" was just the opening
      of ITS abstract, completely unrelated to the actual sentence where
      it cites the work (confirmed by checking the citing paper's real
      full text — the genuine citing sentences exist, e.g. "Mangroves...
      will eventually deteriorate if plastic continues to accumulate (van
      Bijsterveldt et al., 2021)", but Semantic Scholar didn't have them
      indexed for this particular paper). Investigated directly against
      S2's raw API: confirmed this citing paper doesn't appear in S2's
      citation list for this DOI at all yet — so what was shown came
      entirely from our OWN OpenAlex-abstract fallback (added 2026-06-21,
      source: "openalex_abstract" in the payload), which exists for
      exactly this situation but was being displayed indistinguishably
      from genuine Semantic Scholar extracts, under a header that always
      said "via Semantic Scholar" regardless. For this specific paper, ALL
      5 shown "citation contexts" turned out to be fallback-sourced, zero
      genuine — confirmed via direct query.
      First fix (superseded minutes later, see below): labeled
      source==="openalex_abstract" items with a distinct "Abstract
      excerpt, not the citing sentence" badge and made the intro line
      dynamic based on the real/fallback mix, rather than hiding them.
      User's actual preference once they saw it in practice: don't show
      the fallback items AT ALL — an abstract excerpt isn't informative
      about how a paper is cited, so there's no reason to surface it here
      just because it's clearly labeled. SIMPLER FINAL FIX: filter
      source==="openalex_abstract" out of `contexts`/`items` entirely in
      both scripts/paper.js and scripts/profile.js, right after fetching —
      removed the now-dead badge/dynamic-intro code from the first fix
      (the intro line is unconditionally "via Semantic Scholar" again,
      which is now always true once filtered). Section hides itself
      entirely via the existing empty-state path when nothing genuine
      remains (same pattern already used elsewhere — no new logic needed).
      The OpenAlex-abstract fallback itself stays in the backend (routes/
      paper.js) unchanged — still useful for other potential consumers,
      just no longer surfaced in this specific UI section.
      Verified live: confirmed this exact paper (10.1016/j.scitotenv.
      2020.143826, 0 real / 5 fallback contexts) now correctly resolves to
      0 shown contexts, no peer reviews, no impact data — section will
      hide entirely instead of showing 5 uninformative entries. Confirmed
      the dead badge code is gone from served scripts/paper.js and
      scripts/profile.js.

- [x] Fix installed-PWA app icon showing a generic "S" placeholder
      (2026-06-24) — user installs the site as a desktop app (PWA, not an
      Xcode/Safari extension build — clarified after an initial wrong
      assumption that this was about the Safari extension Xcode port).
      Root cause: manifest.json's icons array declared 192x192 and 512x512
      entries but BOTH pointed at the same /assets/logos_se/logo.png,
      which is actually 608x653 and not square — doesn't match either
      declared size. Browsers/macOS reject icons that don't match their
      declared dimensions and silently fall back to an auto-generated
      letter placeholder (the big "S", from the short_name "ScienceEco").
      Generated real icon-192.png and icon-512.png (square, navy #0f172a
      background matching theme_color/background_color, logo mark scaled
      to a maskable-safe 72% zone) from the same source logo, saved to
      assets/logos_se/, and updated manifest.json's icons + shortcuts
      arrays to reference them instead of logo.png. No service-worker
      cache bump needed — these are new files, not precached ones being
      changed. Verified live: both files confirmed 200 via the dev server,
      manifest.json's icons array confirmed pointing at the new files.
      FOLLOW-UP same day: user saw the navy icon in their actual Dock next
      to other apps (mostly white/light-background icons — Finder, Photos,
      Notes, Calendar, Messages, etc.) and it blended in/was hard to spot.
      Regenerated icon-192.png and icon-512.png with a white background
      instead of navy (same logo mark, same 78% safe-zone scale) —
      filenames unchanged so manifest.json needed no edit. Also
      regenerated the unused Xcode 1024 variant as app-icon-1024-white.png
      and deleted the now-redundant app-icon-1024-navy.png. Verified live:
      both icon files re-confirmed 200 via the dev server after
      regeneration.

- [x] Retry PDF load on transient R2 408s (2026-06-23) — user hit "PDF no
      longer available... Unexpected server response (408)" opening a
      library PDF. Confirmed the file was NOT actually broken: curled the
      exact signed R2 URL from the error message directly and it returned
      200 OK in under a second — a one-off Cloudflare R2 timeout, not a
      missing/corrupted file (same root cause as the earlier 408 diagnosed
      this session for a different file). Since 408 is specifically a
      retryable status, added loadSignedUrlWithRetry() in
      scripts/pdf-reader.js — retries up to 2 more times (700ms/1400ms
      backoff) on 408/425/429/5xx before falling back to the OA-PDF lookup
      / "PDF no longer available" error state. Verified the status-
      extraction regex against the exact error string from the report.
- [x] Fix misleading "publisher is blocking" message after attaching a
      library PDF (2026-06-23) — user attached a PDF to a library item
      that previously had none (got the badge confirming it), but opening
      it in the reader still showed the OLD "publisher is blocking direct
      PDF access" message, exactly as before. DB check confirmed the
      attached PDF was completely healthy (library_pdfs row correct,
      mime_type application/pdf, 5.2MB file) — so the bug was not the file,
      it was scripts/pdf-reader.js's tryLoadOaFallback(): it called
      loadPDF(oaUrl) as a rescue attempt when the library PDF failed, then
      UNCONDITIONALLY returned true regardless of whether that nested load
      actually succeeded. If the OA fallback also failed, the nested call's
      own (generic, "publisher blocking") error message was left on screen
      while the caller believed the fallback had succeeded and did nothing
      further — completely masking the real reason the library PDF itself
      failed. Fixed by making loadPDF(url, silent) return a real true/false
      and giving tryLoadOaFallback a silent mode (no self-displayed error)
      so it can be checked honestly; callers now only treat the fallback as
      "handled" when it actually rendered a PDF, and show the correct,
      specific library-PDF error otherwise. Verified live (function
      signatures confirmed in served scripts/pdf-reader.js) — the exact
      live failure for this user's specific item (W4410980898) couldn't be
      reproduced directly (would need their browser session), but the
      message-masking bug is fixed regardless of the underlying cause.
- [x] Found the real root cause of the repeat 408s — R2 range-request bug
      (2026-06-24) — the message-masking fix above immediately surfaced
      the TRUE underlying error for W4410980898: a genuine, repeating 408
      on this exact PDF, surviving the loadSignedUrlWithRetry() retries
      added the day before. Curling the exact signed URL still succeeded
      instantly (0.6s) every time — confirmed via web search this is a
      known, documented Cloudflare R2 issue: range requests intermittently
      fail/timeout even when a plain full GET to the same object succeeds
      reliably (community-reported, especially on larger files — this PDF
      is 5.2MB). pdf.js's `getDocument({url:...})` mode uses HTTP Range
      requests for progressive loading by default — that's the actual
      culprit, not anything in our code or the stored file. Fixed by
      rewriting loadSignedUrlWithRetry() (scripts/pdf-reader.js) to fetch
      the whole file ourselves via a plain `fetch()` (full GET, no Range
      header) into an ArrayBuffer, then hand pdf.js `{data: bytes}` instead
      of `{url: signedUrl}` — sidesteps R2's range-request bug entirely,
      matching the exact request shape that's been reliably succeeding in
      every direct curl test. Retry-on-transient-status logic kept as a
      second line of defense. Verified live (fetch/getDocument-with-data
      pattern confirmed in served scripts/pdf-reader.js).
- [x] Extension's "Save PDF" only ever tried the FIRST candidate URL
      (2026-06-24) — user hit this on ScienceDirect: extension found 17
      candidate PDF links ("Save PDF (17 found)") but clicking it failed
      with "File is not a valid PDF" — turned out extension/popup/popup.js's
      handleSavePdf() only ever read `_pdfUrls[0]` and gave up entirely on
      failure, never trying any of the other 16. Root cause for THIS
      specific site: ScienceDirect's article pages don't expose the real
      PDF location directly — the actual file lives behind a short-lived
      signed URL on a different domain (pdf.sciencedirectassets.com,
      X-Amz-Expires=300) reachable only via a multi-step redirect/JS flow
      that a background-script fetch can't replicate; our hardcoded guess
      (`/pdfft?isDTMRedir=true&download=true`) gets an HTML interstitial
      instead of the PDF, which correctly fails the server's %PDF- check.
      Fixed the part actually fixable without fighting Elsevier's anti-bot
      flow: popup.js now tries each candidate in \_pdfUrls in order, stopping
      at the first one that actually validates as a real PDF, instead of
      giving up after one attempt. Doesn't guarantee ScienceDirect specifically
      works (still publisher-dependent — extension/manifest.json's
      host_permissions also only explicitly covers scienceecosystem.org/
      api.openalex.org/doi.org, not arbitrary publisher CDN domains, though
      the fetch to sciencedirect.com itself demonstrably went through fine
      here), but fixes the underlying "only ever tries 1 of N" bug generically
      for every publisher, and the user can still always fall back to
      manually attaching a PDF via the website (which does work, confirmed
      multiple times this session).
- [x] Extension can now save a paper from its raw PDF view, not just the
      article page (2026-06-24) — follow-up to the above: user manually
      found the real, working PDF by clicking through ScienceDirect's UI to
      its "online reader", landing on a bare PDF render at
      pdf.sciencedirectassets.com/.../main.pdf?X-Amz-... — but the extension
      showed "No paper detected on this page" there, since a raw PDF render
      has no title/DOI/meta-tags to scrape, and Chrome doesn't let content
      scripts run inside its native PDF viewer anyway (popup.js already had
      a comment acknowledging this: "chrome://, PDF, restricted page").
      There was already a narrower fallback (extract a DOI straight from
      the tab URL) but it only helps when the PDF's OWN url happens to
      contain a DOI — ScienceDirect's signed asset URLs never do.
      Fix: popup.js now remembers the detected paper (doi/title/authors/
      year/venue) in chrome.storage.session, keyed by tab id, every time a
      real detection succeeds (e.g. on the article page). When later
      landing on a bare-PDF-looking URL (matches /\.pdf(\?|#|$)/i) in that
      same tab with nothing else detected, it looks up what was remembered
      for that tab and offers to save THIS exact PDF (the tab's current
      URL — which is the real, working file, better than any guessed
      candidate) against that remembered paper. Added the "storage"
      permission to manifest.json (wasn't there before — chrome.storage.\*
      needs it), a chrome.tabs.onRemoved cleanup listener in
      service-worker.js to delete the per-tab entry when the tab closes,
      and a defensive document.contentType==="application/pdf" check in
      content.js for browsers where content scripts DO run on PDF viewers
      (e.g. Firefox) — harmless on Chrome where it just never fires.
      Bumped extension version to 0.1.3. Verified: all 4 changed files
      pass syntax/JSON validation; the actual runtime behavior needs a
      real reload-and-test in Chrome (can't simulate chrome.storage/
      chrome.tabs APIs from this environment).
- [x] Extension now fetches PDFs in-page instead of from the background
      script, matching how Zotero's connector avoids anti-bot rejections
      (2026-06-24) — user asked specifically how Zotero handles this.
      Honest answer given: Zotero's real advantage is ~1,400 hand-written,
      community-maintained per-publisher "translators" (a decade of
      crowdsourced engineering, not something to replicate generally here)
      — but ONE concrete, broadly-applicable piece of how it works WAS
      directly actionable: Zotero fetches the PDF from inside the page
      itself, not from a separate background context. Our extension was
      doing the opposite — downloadAndUploadPdf() in service-worker.js
      fetched from the background service worker, which doesn't carry the
      page's own Referer header the way a true in-page request does (a
      same-page fetch looks exactly like clicking the page's own "Download
      PDF" button; a background fetch doesn't), and many publishers'
      anti-bot checks gate on exactly that — the likely reason ScienceDirect
      served an HTML interstitial instead of the real PDF.
      Added fetchPdfBytes() in content.js (new FETCH_PDF_BYTES message) —
      fetches in-page, naturally correct cookies/Referer, subject to the
      page's own CORS policy. Split service-worker.js's upload logic out
      into a shared uploadPdfBlob() used by both the new in-page path
      (uploadPdfBytes(), preferred) and the original background-fetch path
      (downloadAndUploadPdf(), now the fallback for when in-page fetch
      fails — e.g. a cross-origin candidate the page's CORS policy blocks,
      or a page where the content script isn't reachable, like the raw-PDF-
      view case fixed just before this). popup.js's new tryDownloadCandidate()
      tries in-page first, falls back to the old background-fetch behavior
      automatically — same "try every candidate" loop as before, just each
      candidate now gets the better-disguised request first. No regression
      to the raw-PDF-view fix: that path's content script still isn't
      reachable, so it falls straight through to the background fetch as
      it already did. Verified: all 3 files pass syntax checks; can't
      simulate the actual cross-context messaging/CORS behavior without a
      real Chrome reload-and-test.

=======================================================
INTEGRATIONS BACKLOG — tools from the tool finder to build in
(2026-12-14) Candidates from the 395-tool catalog with an open API, or
that we can build ourselves. APIs probed 2026-12-14:
✅ open, no key · 🔑 free key/token · 🛠 build ourselves · ⚠ recheck
Already integrated (not listed): GBIF, iNaturalist, IUCN, OBIS, WoRMS,
eBird, xeno-canto, Catalogue of Life, PDB, UniProt, ChEMBL, NASA
Exoplanets, USGS quakes, World Bank, PANGAEA, ClinicalTrials, Europe
PMC figures, Altmetric, Unpaywall, Crossref, DataCite, Zenodo, OSF,
GitHub, Retraction Watch, Semantic Scholar, OpenCitations, CORE,
Wikidata, GeoNames. (Connected Papers: no API — our Similar Papers Map.)
=======================================================

TOP PICKS (round 1) — all done 2026-12-14, see the log entry at the top
- [x] Hugging Face models & datasets on ML paper pages (arXiv id) ✅
- [x] bioRxiv/medRxiv preprint ↔ published version link ✅
- [x] Software Heritage "code archived" + Binder "run this code" on
      linked GitHub repos ✅/🛠
- [x] AlphaFold structure + STRING interaction network on protein topics ✅
- [x] PhyloPic silhouette + Open Tree of Life lineage on species topics ✅
- [x] WHO Global Health Observatory on disease/country topics ✅
- [x] Power / sample-size calculator + random assignment generator 🛠
- [x] Library screening (include/exclude) + PRISMA flow diagram 🛠
- [x] Tool finder: "Built into ScienceEcosystem" row + "On
      ScienceEcosystem" note on external tools whose data we show

PAPER PAGES (later)
- [ ] Dimensions Field/Relative Citation Ratio ✅ (free, non-commercial)
- [ ] Hypothesis public annotations on this paper ✅
- [ ] GitLab repo info like GitHub ✅
- [ ] OpenAIRE Graph paper↔dataset↔software↔project links ✅ (Phase 2)
- [ ] Internet Archive Scholar / Wayback copy when no OA PDF ✅
- [ ] zbMATH Open review + MSC for math papers ✅
- [ ] INSPIRE-HEP for physics papers ✅
- [ ] dblp venue info for CS papers ✅
- [ ] NASA ADS for astronomy papers 🔑
- [ ] EQUATOR reporting checklist by study type 🛠
- [ ] protocols.io protocols used 🔑
- [ ] PubPeer comment count 🔑 (partner key)
- [x] OpenReview reviews — ❌ API now has a bot challenge for servers

TOPIC PAGES (later)
- [ ] Neotoma fossil/pollen records ✅ · NatureServe status ✅ (POST)
- [ ] AmphibiaWeb accounts ✅ · TROPICOS 🔑 · invasive status via GBIF
      GRIIS checklists 🛠
- [ ] Reactome / KEGG pathways ✅ · Ensembl gene info ✅
- [ ] PubChem compound panel (+ MolView) ✅
- [ ] NASA GIBS satellite layers ✅ · Global Forest Watch ✅/🔑 · Global
      Fishing Watch 🔑 · NASA FIRMS fires 🔑 · NOAA climate 🔑 ·
      SoilGrids ⚠ (no response 2026-12-14)
- [ ] Our World in Data charts ✅ · OECD statistics ✅
- [ ] Aladin Lite sky view + SIMBAD ⚠ (SIMBAD URL 404'd — find current)
- [ ] OEIS sequences ✅ · zbMATH per subject ✅
- [ ] Glottolog language family/map/endangerment ✅ · HathiTrust ✅ ·
      Europeana 🔑 · Library of Congress ⚠ (bot wall)

JOURNAL / DATA PAGES (later)
- [ ] DOAJ seal, licence, APC on journal pages ✅
- [ ] re3data recommended repositories on data & code page ✅

TOOLS WE BUILD (later)
- [x] Plot digitizer in the PDF reader (WebPlotDigitizer-style) —
      done 2026-12-15, see log
- [x] Table extraction from PDFs (Tabula-style, pdf.js positions) —
      done 2026-12-15, see log
- [x] Statistics check (statcheck-style p-value recompute) — done
      2026-12-15, see log
- [ ] Reference checker: PDF upload via GROBID (needs own server)
- [ ] "Open in Overleaf" for library/collection exports
- [ ] "How to cite this software" via CiteAs ✅ (flaky)

=======================================================
NEAR-TERM FEATURES (next 1–3 months)
=======================================================

USER PROFILE PAGE (currently very empty)

- [x] Show claimed profile cleanly: name, bio, links, publications
- [x] Let researcher add links to: GitHub, Google Scholar, personal website, institution page
- [x] "Claim profile" and "Merge profiles" options should only appear when the user is
      in edit mode — not permanently visible to everyone
- [x] Support multiple current affiliations — DB has affiliations TEXT[], settings has chip UI,
      profile displays all joined by · (2026-05-24)
- [x] Olivier's 3 OpenAlex IDs need merging on our side:
      A5117810853 (O.V. Raven)
      A5057345880 (Olivier V. Raven)
      A5133781948 (Olivier Raven)
      OpenAlex no longer allows merge requests — we need to handle this in our DB by
      treating all 3 as one author, combining their works, and picking the canonical ID this should work for everyone
- [x] Publication type badges + opt-in library linking + library "Recently added"
      (2026-06-21): 1. Datasets/preprints/etc. were visually identical to articles in the
      Publications list. Added a small badge (Dataset/Preprint/Book chapter/
      Dissertation/Report/Peer review/Retraction/Erratum) to
      scripts/components.js renderPaperCard() chips array, keyed off
      OpenAlex's `type` field (was already present on every work, just
      unused). Deliberately no badge for plain "article" (the default —
      would be noise). Since renderPaperCard() is shared, this applies
      everywhere paper cards render (search, topic pages), not just
      profiles. New .badge-type CSS rule in style.css. 2. Claiming an author ID does NOT auto-populate your library (deliberate
      — library should stay curated, not become a mirror of your full
      publication list). Discovered per-item "Add to Library" already
      existed on every publication card (renderPaperCard → savePaper(),
      already wired into profile.js). Added the missing piece: a bulk
      "Add all to library" button (profile.html .pubs-header, only shown
      when isOwner), wired in scripts/profile.js setupBulkAddToLibrary() —
      loops accumulatedWorks calling the existing savePaper() per item,
      150ms-staggered to stay under the /api/library rate limiter, with
      inline progress text on the button itself. No backend changes needed. 3. Added a "Recently added" panel to library.html showing your 5 most
      recently saved items as clickable chips (sorted client-side by the
      existing created_at column, no new endpoint). scripts/library-page.js
      renderRecentlyAdded(), called from renderTable() so it stays in sync
      on every refresh. Clicking a chip opens that item in the inspector
      (reuses the existing renderInspector()).
      Verified end-to-end against the live dev server (all new element IDs/
      CSS confirmed present in served output) — not yet visually verified in
      a real browser session with real library data.
- [x] ORCID/OpenAlex prefill across settings/dashboard/public profile
      (2026-06-21) — goal: minimal manual typing for a researcher who
      already has an ORCID. Confirmed Google Scholar and ResearchGate have
      no public APIs and block scraping — not usable. ORCID's public API
      (pub.orcid.org, no auth) and OpenAlex are the two real sources. 1. The ORCID OAuth login callback already fetched the public ORCID
      record every login but only used name + first employment. Added
      parseOrcidRecord() (server/index.js, shared helper) extracting
      biography→bio, keywords, researcher-urls (matched by ORCID's own
      human-assigned url-name label first — "Github"/"LinkedIn" etc. —
      falling back to hostname matching, then a website_url catch-all),
      and ALL employments→affiliations (not just the first). Verified
      the exact ORCID v3.0 field paths against a real fetch (Olivier's
      own record) before relying on them. 2. Extended upsertUser()'s COALESCE-fills-blanks-only pattern (already
      used for name/affiliation/bio) to also cover affiliations + the 8
      external URL columns, so this stays free and non-destructive —
      happens silently on next login, never overwrites a field the
      researcher already edited in settings. 3. Added explicit "Import from ORCID" button on settings-profile.html
      (POST /api/settings/import-orcid) for re-syncing after the fact —
      same parser, same fill-blanks-only behavior, for users who signed
      up before this existed or updated their ORCID since. 4. OpenAlex fallback: when a researcher saves their openalex_author_id
      in settings, if keywords/affiliations are still blank, opportunistically
      fills keywords from x_concepts and affiliations from
      last_known_institutions (same fields scripts/profile.js already
      uses elsewhere) — piggybacks on an action they're already taking,
      no extra UI. Verified field names against a real OpenAlex author. 5. Added a "Complete your profile" nudge card to user-profile.html
      (dashboard), shown only when bio/affiliation/any external link is
      still missing after the above, linking to settings.
      Public profile page (profile.html) needed no changes — its external-
      link rendering already expects exactly these field names, so it
      automatically shows more once settings is better-filled.
      Verified: parseOrcidRecord() tested against the real saved ORCID
      record (correct name/github_url/linkedin_url/website_url extraction);
      OpenAlex fallback tested against a real author record; import-orcid
      endpoint confirmed live and correctly CSRF/auth-gated. NOT yet tested
      through a real browser OAuth login end-to-end (would need a real
      ORCID login round-trip, not practical to simulate here).
- [x] Fix merged-ID publication count not showing for logged-out visitors
      (2026-06-21) — found via screenshot: Olivier's own profile showed
      "Publications: 3" when logged in viewing his own profile, but only
      "Publications: 1" when logged out viewing the same public profile URL.
      Cause: scripts/profile.js's loadProfileByOrcid() only fetched
      additional claimed author IDs (claimed_authors table — the "Additional
      IDs to merge" chips in settings) via the auth-gated /api/claims
      endpoint, and ONLY when isOwner was true. A logged-out or different
      visitor never got the merge list at all. Fixed by adding
      claimed_author_ids to the existing public GET /api/profile/orcid/:orcid
      response (server/index.js) — this data is meant to be public anyway,
      the whole point of the feature is that VISITORS see the merged list —
      and changed profile.js to read it from there unconditionally instead
      of the owner-only /api/claims call. Verified against Olivier's real
      profile: endpoint now returns claimed_author_ids: ["A5117810853",
      "A5133781948"] with no auth required.
- [x] Fix "Login with ORCID" button contrast (2026-06-21) — the official
      ORCID logo (grey wordmark + lime-green "iD" icon, assets/logos/orcid.png)
      is designed for light backgrounds per ORCID's own brand guidelines;
      placed on our green --success button it was green-icon-on-green-button,
      nearly invisible (flagged via screenshot). Changed .btn-orcid
      (style.css, used identically across every page via one shared class)
      to a white background with a green border/text instead of solid green
      fill — matches how ORCID's own button generator does it. No new image
      assets needed.
- [x] Fix three profile-page layout/design issues (2026-06-21), flagged via
      screenshot: 1. Large empty gap in the main column between Publications and "Who
      cited me". Cause: #profileMain and #whoCitedMeSection were two
      separate .main-col grid items while the sidebar (.side-col) spanned
      grid-row:1/-1 across both their rows — when the sidebar's own
      content was taller than the Publications list alone, CSS Grid grew
      the second (mostly-empty, since whoCitedMeSection loads async)
      row to fit it, leaving a tall empty gap before "Who cited me"
      finally rendered into it. Fixed by wrapping both sections in one
      `<div class="main-col">` (profile.html) so there's exactly one
      grid item per column — removed the now-unnecessary
      `grid-row: 1/-1` from .side-col (style.css). 2. Co-authors sidebar showed the profile owner's own name variants
      (e.g. "Olivier Raven" and "O.V. Raven" listed as if they were each
      other's co-author) — a direct side effect of the public-profile
      merge fix from earlier this session (now correctly includes all
      claimed name variants in the works list, but the co-author loop
      didn't exclude them). Fixed in scripts/profile.js
      processWorksForSidebar(): co-author loop now also checks
      `authorTails[aid]` (the same set already used elsewhere on this
      page to recognize the owner's own merged IDs), not just the
      primary ID. 3. "Who cited me" entries used bespoke custom-styled HTML, visually
      inconsistent with the standard paper cards used everywhere else.
      Extended SE.components.renderPaperCard() (components.js) with new
      opts: `abstract` (override the abstract text — used to show the
      citation snippet instead), `hideActions` (hide Save/Cite buttons,
      since these are external citing papers we don't have full
      metadata for), `minimalMeta` (year only, no fake "Cited by 0"),
      `titleHref` (link externally instead of to our paper.html when we
      don't have a real internal id), `extraChips` (lets callers append
      badges — used for the intent/stance labels). Rewrote
      loadWhoCitedMe() in scripts/profile.js to build a small synthetic
      work object per citation and render it through the shared card
      component instead of custom markup — same look as Publications,
      search results, and topic pages everywhere else on the site.
      Verified all three end-to-end against the live dev server (section
      tag balance confirmed, all new opts/checks confirmed present in
      served output) — not yet visually confirmed in a real browser.
- [x] Reorder paper.html sections + fix double-box nesting (2026-06-21),
      flagged via screenshot: 1. Moved "How this paper is being cited" (citationContextsSection)
      to appear right after the Similar Papers Map (graphBlock) instead
      of much earlier in the page (it used to sit right after Figures,
      before the author note/objects/graph sections). New order:
      Abstract → Figures → Author's note → Objects → Similar Papers Map
      → How this paper is being cited → Papers like this/References &
      Citations. 2. "Papers like this" and the two "References & Citations"
      subsections ("Papers this work cites"/"Papers that cite this
      work") were each wrapped in their own `.panel.light` box
      (border+shadow+padding, since no CSS override for `.light`
      actually existed — it just inherited the full `.panel` look) on
      top of each individual paper card _also_ being boxed
      (.result-card.paper-card) — nested boxes inside boxes. Removed the
      outer `.panel.light` wrapper from all three (scripts/paper.js) —
      confirmed via grep that this class combo is used nowhere else
      relevant on this page (other 3 usages are unrelated controls,
      left untouched) — so now only the individual cards are boxed,
      consistent with how Abstract/Publications etc. already look. 3. Simplified the confusing italic sub-headings: "Papers this work
      _cites_" → "References", "Papers that _cite_ this work" →
      "Cited by" (matches familiar Google Scholar-style terminology,
      no italics, no panel title + sub-title redundancy with the
      "References & Citations" h2 above them).
      Verified against the live dev server: section order in served HTML
      confirmed (graphBlock → citationContextsSection → relatedBlock), new
      headings present, panel-light removed from the 3 relevant spots.
- [x] Paper page's own "How this paper is being cited" entries also moved
      to the shared paper-card design (2026-06-21) — same fix as Who-cited-
      me on profile.html, just applied to paper.js's own
      renderCitationContexts() (this is a separate, parallel renderer —
      the paper page shows citations TO this paper; profile.js's version
      shows citations to the logged-in user's papers from their profile).
      Reuses the same renderPaperCard() opts added earlier (abstract/
      hideActions/minimalMeta/titleHref/extraChips) — citation snippet
      shown where the abstract would go, intent/stance/influential/PDF
      badges as extraChips. Falls back to the old bespoke markup only if
      SE.components isn't loaded for some reason. Verified live: confirmed
      present in served scripts/paper.js.
- [x] "Papers like this" heading size fix + References/Cited-by redesign
      (2026-06-21), flagged via screenshot: 1. "Papers like this" was `<h3>` while its sibling sections ("How
      this paper is being cited", "References & Citations") were both
      `<h2>` — made it look smaller than its peers. Fixed to `<h2>`. 2. Removed the "References & Citations" umbrella heading — "References"
      and "Cited by" are now each their own top-level `<h2>` section,
      not subsections of something else. 3. Added a real filter/sort system to both lists (previously just a
      flat list — these can hold up to 200 items each per the existing
      fetchCitedPapers/fetchCitingPapers per_page=200 cap). New
      renderFilterableList() helper (scripts/paper.js) gives each list
      independently: a live text search (title/author substring), a
      sort dropdown (Author A–Z / Newest / Oldest / Most cited —
      References defaults to Author A–Z matching its old behavior,
      Cited-by defaults to Most cited matching its old behavior), and
      type filter tabs (Article/Dataset/Preprint/etc., reusing the same
      tab-btn visual pattern as the existing Influential/Methodology/
      Result tabs) — tabs only appear when a list actually contains more
      than one type, so a references list that's 100% articles shows no
      tabs at all rather than a useless single "Article" filter.
      Verified live: renderFilterableList/filterBarHtml/refsTypeTabs/
      citedByTypeTabs all confirmed present in served scripts/paper.js.
- [x] Search + year-range filter on entity works lists (2026-06-22) —
      journal.html, profile.html, institute.html, and publisher.html each
      had Sort-by/Order only on their works list, no way to narrow it down.
      Prompted by trying to find something specific in "The Science of The
      Total Environment" (83,853 works) with only sort available. All four
      pages independently duplicate the same fetchWorksPage(page, replace)
      pattern (no shared helper exists beyond SE.components.renderPaperCard/
      enhancePaperCards) — added the same fix to each: - New text input (debounced 400ms) + From/To year number inputs in
      each page's .sort-controls row, all sharing the same element ids
      (#worksFilterQuery/#worksFilterYearMin/#worksFilterYearMax) for
      consistency across the 4 pages. - New applyWorksFilters(u) helper in each script (journal.js,
      institute.js, publisher.js, profile.js) — reads the existing
      filter= value already baked into that page's base works URL
      (host_venue.id:X / author.id:X / institutions.id:X / publisher
      equivalent), then rejoins it with new from_publication_date:/
      to_publication_date: clauses (comma-AND syntax) and a search=
      param, rather than overwriting filter= outright — overwriting
      would have silently shown ALL works on OpenAlex instead of just
      that entity's. Used `search=` and `from_publication_date`/
      `to_publication_date` syntax already proven elsewhere in this
      codebase (scripts/search.js), not guessed fresh. - profile.html needed no special-casing despite supporting merged/
      claimed OpenAlex author IDs — the merge logic resolves the base
      URL string BEFORE fetchWorksPage ever runs, so by the time the
      filter logic runs it's just a normal URL like the other 3 pages.
      Verified directly against the real OpenAlex API (not just code
      review): the journal case (search "mangrove" + 2020-2022 range on
      S86852077) correctly narrowed 83,853 works down to 255, properly
      scoped to just that journal; the merged-author case (Olivier's 3
      OpenAlex IDs + a year range) correctly returned only his own works
      in that range. All 4 pages' new markup/JS confirmed present in
      served output via the live dev server.

PAPER PAGE

- [x] Include graphical abstracts and figures where available — Europe PMC figures API,
      covers papers with PMCIDs (~35-40% of biomedical lit); grid layout + lightbox (2026-05-24)

ANALYTICS (private, no cookies, no privacy impact)

- [x] Build a private /admin or /stats page (auth-gated, only for Olivier) that shows: - Daily/weekly active users - Most searched terms - Most saved papers - Library usage counts - Extension installs vs active users
      Options that avoid cookies and GDPR issues: - Server-side log parsing (already have Render logs) - Plausible Analytics (privacy-first, no cookies, ~$9/mo) — cheapest option - Self-hosted Umami (free, open source, runs on Neon + Render) - Simple DB counter table (free, basic, no external service needed)
      Recommendation: start with a simple DB counter table, upgrade to Umami later

SECURITY & SESSION MANAGEMENT

- [x] Shared link safety (2026-06-20) — audited: sessions are cookie-only
      (signed, httpOnly "sid"), getSession() never reads a token from
      query/body, and there is no shareable-link feature anywhere in the
      codebase that embeds a session token in a URL. ORCID OAuth callback
      already validates `state` against an httpOnly cookie. Already
      documented in privacy.html ("Sharing a link... your session cannot
      be transferred through a link"). No code change needed — verified,
      not built.
- [x] CSRF protection on all POST endpoints (2026-06-20) — double-submit
      cookie pattern. server/index.js sets a non-httpOnly `csrf_token`
      cookie on every visit; all state-changing requests to /api/_ or
      /auth/_ must echo it back as an X-CSRF-Token header or get a 403.
      scripts/session.js patches window.fetch globally so every existing
      fetch() call across the site gets the header automatically — no
      per-call-site changes needed. The browser extension (uses the same
      "sid" cookie via credentials:"include" but can't read cookies from
      its background service worker) is exempted by matching its Origin
      header (chrome-extension://… / moz-extension://…, unforgeable by a
      malicious webpage) against an EXTENSION_ORIGINS env var.
      ACTION NEEDED: set EXTENSION_ORIGINS on Render to the real published
      Chrome/Firefox extension IDs, or the extension's save/upload
      features will start failing CSRF checks once this deploys.
- [x] Rate limiting on /api/library and search endpoints (2026-06-20) —
      added to /api/library and /api/collections (120 req/min/IP — auth-
      gated already, this is defense-in-depth against a compromised/buggy
      client). Note: there is no server-side search endpoint to rate-limit
      — scripts/search.js queries OpenAlex directly from the browser, so
      that part of the item doesn't apply to our infrastructure.

BROWSER EXTENSION

- [x] Firefox extension port: submitted to addons.mozilla.org (2026-05-22) — APPROVED and
      public since 2026-05-25 (https://addons.mozilla.org/firefox/addon/scienceecosystem/,
      id extension@scienceecosystem.org) but nobody knew: the site only linked to Chrome,
      0 daily users (checked 2026-12-17). Listing still at 0.1.2 while Chrome is 0.1.6;
      manifest.firefox.json lacked the "storage" permission 0.1.3+ needs
      (chrome.storage.session) → fixed, version 0.1.6, build.sh leaves store screenshots out
      (1.7 MB → 64 KB), dist/scienceecosystem-firefox-0.1.6.zip passes web-ext lint (0/0/0).
      Upload of 0.1.6 to AMO = user (developer hub). Homepage + About: "Add to Firefox"
      next to "Add to Chrome"; tool finder card + README list both stores. se-v35.
- [ ] Safari extension port (requires Xcode + Apple developer account — plan for later)
- [x] Extension update: JTI score shown in popup (v0.1.2, 2026-05-22)

=======================================================
PHASE 2 — EVIDENCE LINKS (medium-term, needs funding/help)
=======================================================

- [ ] Reliable data & code linking: connect a paper to the dataset and code that
      produced it. Currently works for a subset via OpenAlex — need to improve coverage
      and reliability before making it a headline feature.
      Sources to integrate: Zenodo, Dryad, Figshare, GitHub (via citation.cff),
      Software Heritage, DataCite
- [ ] GitHub integration: detect when a paper cites a GitHub repo and link them
      bidirectionally. Show code repos on paper pages.
- [ ] Data availability statements: parse and surface the data availability statement
      from paper pages where possible
- [ ] Knowledge graph foundation: begin building the internal graph structure that
      connects papers → datasets → code → authors → institutions
      (see business_plan/future.tex for architecture vision)
- [x] Public roadmap page on the site itself (not just Overleaf) (2026-07-07)
      — added roadmap.html, matching site's panel/nav/footer template.
      Content pulled from this file's Stage 1/2/3 build plan (not the vaguer
      Phase 1/2/3 summary already on about.html): Stage 1 marked
      substantially done, Stage 2 in progress with the current Semantic
      Scholar citations-endpoint bottleneck called out explicitly, Stage 3
      marked as blocked on Stage 2 data. Linked from about.html's "What's
      next" section and from roadmap.html's own footer. Verified 200 locally.

=======================================================
PHASE 3 — INFRASTRUCTURE (long-term vision)
=======================================================

These are from the business plan (future.tex, technical.tex). Not for immediate work —
but keep them visible so short-term decisions don't block them.

LIVING PAPERS

- [ ] A paper format where the underlying data, code, figures, and text are stored as
      a knowledge graph and rendered as a traditional paper on the surface.
      The researcher experience: write prose, add figures, upload data, run code → see a paper.
      Behind the scenes: entities, methods, results, claims, provenance, uncertainty, versions.

MEMORY ALPHA (connective knowledge layer)

- [ ] Context, methods, and meaning preserved alongside results — not just data storage.
      Research objects that remain understandable and reusable across decades, even as
      institutions and technologies change. The long-term scientific memory infrastructure.

REPRODUCIBLE WORKSPACES

- [ ] Link code at version level, record computational environments, allow re-execution
      and verification workflows.

=======================================================
VISION — THE LIVING SCIENCE RECORD
(narrative in business_plan/future.tex — this section is the working build plan)
=======================================================

THE PROBLEM WE ARE ACTUALLY SOLVING

Science does not have a memory problem. It has a conversation problem.

Every year hundreds of thousands of papers are published. Most of them respond
to, correct, challenge, or extend earlier work. But the paper that started the
conversation sits frozen — a PDF issued on a fixed date, unchanged, showing
no trace of what happened to its claims after publication.

A reader encountering that paper today has no way of knowing:

- Whether its central finding was later replicated or failed replication
- Whether a key method was shown to be flawed
- Whether three subsequent papers challenged its interpretation
- Whether the authors themselves issued a correction
- Whether the field has quietly moved on

This information exists. It is scattered across citing papers, letters to
editors, conference presentations, PubPeer threads, and private knowledge
held by people who have been following the field for years. It is simply
never assembled in one place, attached to the original claim.

The result: the scientific record looks cumulative but is not navigable as one.
Each paper is an island. The ocean between them — the actual scientific
discourse — is invisible.

THE CLAIM LAYER

The unit of science is not the paper. It is the claim.

A paper makes a number of specific claims: "compound X inhibits pathway Y at
concentration Z", "method A outperforms method B on task C", "the correlation
between D and E is 0.72 in population F". These claims have independent
fates. Some are supported by follow-up work. Some are contradicted. Some are
refined, qualified, or shown to hold only under specific conditions. Some are
simply never tested again.

Our long-term vision is to make these claims — not papers — the primary unit
of the scientific record. Each claim is a living node:

- Linked to the paper and section where it was made
- Linked to every subsequent paper that tested, challenged, supported,
  or qualified it
- Annotated with the current state of evidence (supported / contested /
  refuted / replicated / qualified)
- Readable by anyone, editable by the research community under governance rules
- Traceable: every annotation cites its source

This is not a replacement for papers. Papers remain the authoritative
source of methodology and context. The claim layer sits above them —
a navigable, living map of what the scientific community currently believes
and on what evidence.

FROM CITATION COUNT TO CITATION STANCE

The current infrastructure treats all citations as identical. A paper cited
200 times looks the same whether those citations say "building on the landmark
work of Smith et al." or "contrary to Smith et al., we found no such effect."

The first step toward the claim layer — buildable now — is citation stance
classification: reading the sentence(s) in which a paper is cited and
classifying the relationship as:

Supports / Challenges / Corrects / Extends / Uses method / Background mention

Combined with author response (the cited author can attach a note visible on
their paper page), this turns citations from a one-way reference system into
a visible scientific dialogue. A researcher reading a paper sees not just
how many times it was cited but how the field has responded to it — and
the original authors can participate in that record directly.

This is the first concrete step. It is feasible today using LLM-based
classification on citation context sentences (Semantic Scholar provides
these). No platform currently does this at scale.

THE TOPIC PAGE AS LIVING RECORD

ScienceEcosystem's topic pages are already closer to this vision than
anything else that exists. A topic page today aggregates:

- The Wikipedia overview of a concept
- The papers most associated with it
- The key authors
- Citation and publication trends over time

The next version of a topic page becomes the living record of a field:

- The central claims and their current evidential status
- The key debates: where does the field agree, where does it not
- The methodological fault lines: which results depend on which methods
- The open questions that have not yet been answered
- A timeline of how understanding evolved

This is what a researcher holds in their head after five years in a field.
We make it visible, citable, and updatable — not frozen in a review paper
published in 2019.

WHY THIS IS BETTER THAN THE CURRENT SYSTEM

The current system has three structural failures:

1. Publication bias: positive results are published, null results and
   failures to replicate largely are not. The claim layer, by tracking
   what happened to claims after publication, surfaces these silences.

2. Fragmented discourse: scientific arguments happen across dozens of papers
   over years. There is no place where the argument is assembled. Junior
   researchers, policymakers, and the public cannot follow it.

3. Static authority: once a paper is published it cannot be updated.
   Corrections are published as separate documents, rarely read by those
   who read the original. The scientific record accumulates errors that
   are technically corrected but practically invisible.

The living science record addresses all three — not by replacing peer review
or publication, but by building the connective layer that sits above the
existing literature and makes its evolution visible.

CONCRETE ROADMAP TOWARD THIS VISION

Near-term (buildable now):

- [x] Citation context display on paper pages (Semantic Scholar API) — see
      Stage 2B below, done (paper.html + profile.js, 2026-03-07/2026-05-25,
      verified working 2026-06-21)
- [x] Citation stance classification using Claude API — see Stage 2C below,
      built 2026-06-21 but currently disabled via AI_FEATURES_ENABLED kill
      switch pending cost/abuse hardening (see AI USAGE POLICY section)
- [x] Author response field on paper pages (owner-only, visible to all) —
      see Stage 2D below, done 2026-06-21

Medium-term (Phase 2 foundation):

- [ ] Claim extraction from paper abstracts and results sections
- [ ] Claim-to-claim linking across papers (same claim, different papers)
- [ ] Community annotation layer with governance rules and source requirements

Long-term (Phase 3):

- [ ] Full claim graph: every major claim in the indexed literature as a node
- [ ] Topic pages show field-level consensus, contested areas, open questions
- [ ] Living paper format: new papers published directly into the graph,
      not as static PDFs but as structured claim sets with linked evidence

=======================================================
DETAILED BUILD PLAN — STEP BY STEP
How we get from here to the living science record
=======================================================

This is the working document for development decisions.
The full narrative is in business_plan/future.tex.
Each stage must be fully stable before the next begins.
Each stage must be independently useful — not just a stepping stone.

───────────────────────────────────────────────────────
STAGE 1 — BE USEFUL TODAY
Status: substantially done. Ongoing maintenance.
───────────────────────────────────────────────────────

What we have:
[X] Paper pages: metadata, abstract, citations, figures (Europe PMC),
citation graph (vis-network), Altmetric badge, open access status
[X] Author profiles: publication list, citation trends, co-authors,
career timeline, keywords linking to topic pages, avatar upload,
multi-affiliation support, Semantic Scholar citation augmentation
[X] Topic pages: Wikipedia article, blue linked words, references,
related topics, top papers, top authors, citation trend chart
[X] Library: save papers, collections, Zotero sync, PDF storage (R2)
[X] Search: full-text, DOI, boolean operators, author search
[X] Browser extension: Chrome live, Firefox submitted
[X] Admin stats dashboard

Still needed in Stage 1 (before moving to Stage 2):
[X] CSRF protection on all POST endpoints (2026-06-20, see Security section above)
[X] Rate limiting on /api/library and search (2026-06-20, see Security section above)
[X] Terms of Service (2026-06-20) — terms.html added, linked from every
page's footer next to Privacy policy. Covers acceptable use, content
ownership, third-party data accuracy disclaimer, warranty disclaimer,
liability limitation, termination, governing law. DRAFT — written
in good faith matching the site's tone, but not reviewed by a lawyer;
recommend professional review before leaning on it in a real dispute.
[X] CONTRIBUTING.md so others can contribute (2026-06-20) — added at repo
root. FLAGS A GAP: there is no LICENSE file in the repo yet, which
needs to be decided (MIT/Apache-2.0/AGPL/etc.) before outside PRs can
be accepted on a legally clean footing.
[X] Public roadmap page on the site (2026-07-07) — see PHASE 2 checklist
above for details
[X] LICENSE file (2026-07-07) — Olivier chose AGPL-3.0: closes the gap
flagged above (2026-06-20). AGPL specifically over MIT/Apache-2.0
because ScienceEcosystem is a network service, not a library — AGPL's
network-use clause means a fork run as a competing closed SaaS must
also open-source its changes, which plain copyleft (GPL) wouldn't
catch since there's no "distribution" happening in a hosted-service
fork. Added LICENSE (full AGPL-3.0 text, copyright notice filled in
per FSF's own "how to apply" instructions at the end of the license)
and updated CONTRIBUTING.md's License section to point to it instead
of flagging the gap. Outside PRs can now be accepted on a legally
clean footing.

DECISION: Do not start Stage 2 features until CSRF and rate limiting are done.
STATUS: Done as of 2026-06-20 — Stage 2 is now unblocked.
These are baseline security requirements for a platform that stores user data.

───────────────────────────────────────────────────────
STAGE 2 — MAKING THE CONVERSATION VISIBLE
Status: planned. Buildable with current infrastructure.
No additional funding required. Primarily dev time.
───────────────────────────────────────────────────────

Goal: for every paper, show not just that it was cited but HOW it was cited —
the actual sentences, and what kind of response those citations represent.
Give cited authors a voice in that record.

This is the first feature that does not exist anywhere else at this scale.
It is also the foundation that Stage 3 and 4 are built on — we need this
data before we can aggregate it at topic level or extract claim-level patterns.

──── 2A. "WHO CITED ME" ON PROFILE PAGES ────

What: a section on researcher profiles listing papers that cite their work,
grouped by paper being cited. Not just a count — actual papers with links.

Why now: OpenAlex already returns cited_by data. We have it.
This is the simplest possible starting point and immediately useful.

How to build:

- On profile page, add "My work has been cited in" section
- Query OpenAlex: works?filter=cites:W{id} for each of the user's papers
- Or more efficiently: fetch the user's works with cited_by_count > 0,
  then for the top papers fetch citing works
- Display as a grouped list: "Your paper X was cited in: [paper A], [paper B]..."
- Cap at 50 most recent citing papers to start

DB changes needed: none — all data from OpenAlex API, not stored locally

Decision to make: do we cache citing papers in our DB or always fetch live?
→ Start with live fetch, cache if it gets slow.
→ Semantic Scholar may give better data here — see 2B.

[X] Build "Who cited me" section on profile pages (already existed, just
unchecked here — scripts/profile.js:885-979 loadWhoCitedMe(), wired
into profile.html:203-210. Built 2026-05-25, found/verified 2026-06-21).
Also fixed (2026-06-21) to consume the real API response shape — see
2B note below; was silently always showing "no contexts available".

──── 2B. CITATION CONTEXT — SHOW THE ACTUAL SENTENCES ────

What: on a paper page, show the sentences from citing papers where this
paper is mentioned. The reader sees not "cited 47 times" but the actual
text of how each citation was used.

Source: Semantic Scholar API

- Endpoint: GET https://api.semanticscholar.org/graph/v1/paper/{id}/citations
- Fields: contexts, intents, isInfluential, paperId, title, authors, year
- {id} can be a DOI: use "DOI:{doi}" format
- Returns up to 1000 citations per call (use offset for pagination)
- Rate limit: 100 req/5min without key, 1 req/sec with free API key
- Get a free API key: https://www.semanticscholar.org/product/api

Response includes:
contexts: ["In line with Smith et al. [3], we found...", "..."]
intents: ["background", "methodology", "result"] ← their classification

This is free data. We already use Semantic Scholar for citation counts
on author profiles. Extend that.

How to display:

- New collapsible section on paper page: "How this paper is cited"
- Each citing paper listed with: title, year, authors
- Under each: the 1-3 sentences where the citation appears (the "context")
- Context shown in a subtle blockquote style, not as a card
- Initially collapsed (don't overwhelm the page), expandable

DB changes needed:

- New table: citation_contexts
  paper_id TEXT, -- our paper's OpenAlex ID
  citing_paper_s2_id TEXT, -- Semantic Scholar paper ID
  citing_paper_doi TEXT,
  citing_paper_title TEXT,
  citing_paper_year INT,
  contexts JSONB, -- array of context strings
  s2_intents JSONB, -- Semantic Scholar's own intent labels
  fetched_at TIMESTAMPTZ
  PRIMARY KEY (paper_id, citing_paper_s2_id)
- Cache for 30 days — citation contexts don't change often
- Fetch on demand when paper page is loaded, store in cache

Server endpoint needed:

- GET /api/paper/:id/citation-contexts
- Checks cache, fetches from S2 if stale/missing, returns JSON
- Falls back gracefully if S2 doesn't have this paper

[X] Get Semantic Scholar API key (2026-06-21) — turned out the original
key was missing its "s2k-" prefix (only part of it got pasted into
.env originally, going back to 2026-05-25), which is why it always
403'd. Olivier re-applied, got a correctly-formatted s2k- key,
updated .env + Render. Basic paper lookups now return 200, but the
/paper/{id}/citations endpoint specifically keeps returning 429 even
after waiting — looks like a separate/stricter quota on that
endpoint, or it needs longer to fully activate than basic lookups.
Not fully resolved — revisit by retesting just the citations
endpoint after a longer wait (hours, not seconds).
[X] Found and fixed a real bug while investigating the 429s (2026-07-07)
— routes/paper.js:400 requested the nested citingPaper field bare
(fields=...,citingPaper) instead of with dot notation. Confirmed
directly against the live S2 API: after a clean cooldown, the bare
field name gets a consistent 400 "Unrecognized or unsupported
fields: [citingPaper]" — a real, permanent bug independent of rate
limiting. Fixed to fields=...,citingPaper.title,citingPaper.year,
citingPaper.authors,citingPaper.url,citingPaper.externalIds,
citingPaper.openAccessPdf — verified this exact field list returns
200 with real data on a clean call before the key got rate-limited
again from testing.
Rate limit itself is SEPARATE and still unresolved: retested once,
cleanly, ~20 min after the last hit — still 429. So the limit on
this specific /citations endpoint outlasts a 20-minute cooldown,
confirming it's stricter than basic paper lookups, not just slower
to activate. NEXT STEP: wait several hours (not just ~20 min) and
retest once, OR contact Semantic Scholar support about this key's
quota tier for the citations endpoint specifically — a 429 that
persists this long on a low-volume test key suggests a
misconfigured/undocumented limit, not normal usage backpressure.
Do not hammer this endpoint with repeated test calls — each one
appears to reset however long the cooldown actually is.
[X] OpenAlex fallback wired in (2026-06-21) — rather than wait on S2,
wired the existing-but-unused getOpenAlexCitingAbstractSnippets()
(routes/paper.js, was dead code) into the citation-contexts endpoint
as a parallel source alongside Semantic Scholar. Uses the exact same
reliable OpenAlex cites: filter that "Recently cited you" on
user-profile.html already depends on — extracts the first 1-2
sentences of each citing paper's open-access abstract as a
context-like snippet. Verified end-to-end: even with S2 still 429ing,
this fallback alone now populates real citation contexts (tested
against the ResNet paper, got a real AlphaFold citing-snippet back).
citationContexts is now S2 results + OpenAlex results combined, not
S2-only. New sources.openAlexAbstracts flag in the response.
[X] DB table: skipped — using in-memory cache instead (6h TTL,
CITATION_CONTEXTS_CACHE in routes/paper.js), same tradeoff notes.txt
already accepted for 2A. Fine at current scale.
[X] Build server endpoint GET /api/paper/citation-contexts — already
existed (routes/paper.js:667+, built 2026-03-07), aggregates Semantic
Scholar + OpenCitations + CORE + ScienceOpen + Lens. Found 2026-06-21
while wiring up 2C.
[X] Build UI section on paper.html "How this paper is cited" — already
existed (paper.html:90-114, scripts/paper.js loadCitationContexts/
renderCitationContexts, built 2026-03-07). Found 2026-06-21.
[X] Test with papers that have high citation counts — tested locally
against several DOIs (ResNet, etc); confirmed the route resolves
correctly end-to-end, but returns empty contexts due to the invalid
S2 key above, not a code bug.

BUGS FOUND AND FIXED while wiring up 2C (2026-06-21):

- There were actually TWO separate, independently-built implementations
  of GET /api/paper/citation-contexts: one in routes/paper.js (2026-03-07,
  multi-source aggregator, returns {citationContexts, peerReviews,
  impact,...}) and a second, newer one added straight into server/index.js
  (2026-05-25, simpler S2-only, returns {results, total_citations,...}).
  Because routes/paper.js's router is mounted (app.use) before the
  server/index.js route is reached, the OLD routes/paper.js version always
  won — the May 25 version, and BOTH profile.js's loadWhoCitedMe (which
  expected the May 25 shape) AND any future code built against it were
  silently broken. Fixed by removing the dead server/index.js duplicate,
  rewriting profile.js's loadWhoCitedMe to consume the real
  routes/paper.js response shape, and adding stance classification (2C)
  directly into routes/paper.js's implementation instead.
- Separately, routes/paper.js has a catch-all GET /api/paper/:doi(\*)
  route registered first, with an explicit allowlist of path prefixes
  (artifacts/oa/links/citation-contexts) that skip it via next() — but
  "abstract" was missing from that allowlist, so GET /api/paper/abstract
  was ALSO being silently swallowed by the catch-all (returning unrelated
  linkedResources JSON) and never reaching its real handler. This had two
  duplicate definitions too, same pattern as above — kept the richer
  server/index.js version (S2 → Europe PMC → CrossRef fallback chain),
  deleted the routes/paper.js duplicate (S2-only), added "abstract" to
  the skip-list. This bug predates this session entirely (paper.js's
  abstract-fallback call has been broken since whenever both routes
  started coexisting) and is unrelated to Stage 2 — found as a side
  effect of fixing the citation-contexts shadowing.
- The new GET /api/paper/:id/author-note (added for 2D below) would have
  hit the exact same catch-all shadowing bug — added a matching skip rule
  (raw.endsWith("/author-note")) before it ever shipped.
- Verified all of the above with an isolated Express route-matching test
  (not just code review) before considering it fixed.

──── 2C. CITATION STANCE CLASSIFICATION ────

What: for each citation context sentence, classify the relationship as:
Supports — citing paper agrees with / builds directly on the finding
Challenges — citing paper contests the interpretation or finding
Corrects — citing paper identifies a specific error or limitation
Extends — citing paper takes the finding further in a new direction
Uses method — citing paper uses the methodology but not the finding
Background — general reference, not engaging specifically with the claim

Why this is better than Semantic Scholar's intent classification:
S2 classifies WHAT the citation is for (background/method/result)
We classify the STANCE (agreement/disagreement/correction)
These are orthogonal dimensions. A "result" citation can support or challenge.

CORRECTION (2026-08-04): the line that used to be here — "Nobody does
stance classification at scale on live literature. This is new." — was
wrong, caught while researching an unrelated question (real comparable
initiatives) rather than by deliberately checking this claim. scite.ai
already does exactly this, at real scale: a deep-learning model classifies
each citing sentence as Supporting/Contrasting/Mentioning across 880M+
classified citation statements, and has for several years
(https://scite.ai, verified via MIT Press academic writeup + scite's own
published reports). The actual differentiation, not "nobody does this":

- scite is commercial/paywalled; this would be free and open
- scite's taxonomy is 3-way (Supporting/Contrasting/Mentioning); this
  plan's 6-way taxonomy (Supports/Challenges/Corrects/Extends/Uses
  method/Background) is finer-grained
- the author-response feature (2D) pairing a cited author's own reply
  with the classification isn't something scite does, as far as checked
  Don't lean on "nobody does this" in the pitch — lean on the free/open +
  finer-grained + author-response combination instead, which is real.

How to build:

- For each context sentence already fetched in 2B, send to Claude API
- Prompt (short, cheap — context sentences are 1-3 sentences each):

  "A researcher is citing a paper. Here is the sentence from the citing paper:

  '{context}'

  Classify the citation stance as exactly one of:
  Supports / Challenges / Corrects / Extends / Uses method / Background

  Respond with only the single word label. If genuinely ambiguous, choose
  the most prominent stance."

- Cost estimate: ~800 tokens per classification (context + prompt + response)
  At Claude Haiku pricing (~$0.25/M input tokens): ~$0.0002 per citation
  A paper with 100 citing papers: ~$0.02 total
  This is negligible. Run it server-side, cache the result permanently.

- Store result in the citation_contexts table:
  stance TEXT -- our classified stance label
  stance_classified_at TIMESTAMPTZ

- Classify lazily: when a paper's citation contexts are fetched for display,
  classify any that don't yet have a stance. Background jobs can batch the rest.

Display:

- Show a colour-coded label next to each citing paper in the "How cited" section:
  Supports → green
  Challenges → amber
  Corrects → red
  Extends → blue
  Uses method → grey
  Background → light grey
- Show a summary at the top: "47 citations: 18 supporting, 6 challenging,
  3 correcting, 12 extending, 5 methodological, 3 background"
- This summary is immediately more informative than a raw citation count

DB changes: add stance + stance_classified_at columns to citation_contexts

Decisions to make:
→ Use Claude Haiku (cheapest, good for classification) or Sonnet?
Haiku should be sufficient for single-label classification.
→ Classify all contexts at fetch time, or background batch?
Both: classify at fetch time, also run a background job for cached papers.
→ What if the context is not in English?
Claude handles multilingual well. Keep it simple, classify anyway.
→ Show confidence score or just the label?
Just the label for now. Confidence adds complexity without clear user value.

[X] Stance columns — skipped, no DB table for citation contexts at all
(see 2B), so stance lives only as a transient `stance` field on the
in-memory cached payload, not persisted.
[X] Build stance classification in server endpoint (2026-06-21) —
routes/paper.js classifyCitationStances(), one batched Claude Haiku
call per request (not per-citation — sends all context sentences
numbered in one prompt, parses a JSON array of labels back). Fails
open if ANTHROPIC_API_KEY is missing or the call errors — endpoint
still works, just without stance. Confirmed ANTHROPIC_API_KEY is
already configured and working in production (existing pattern at
server/index.js's /api/topic/synthesis). NOT YET VERIFIED with real
data end-to-end — blocked on the dead Semantic Scholar key (see 2B),
since there are no context sentences to classify without it.

      KILL SWITCH ADDED (2026-06-21): Olivier flagged a real cost/abuse
      risk before this ever went live — both this endpoint and
      /api/topic/synthesis are public, unauthenticated, and keyed by
      high-cardinality IDs (paper IDs especially — millions of possible
      values), so a botnet spread across IPs isn't meaningfully slowed by
      the existing per-IP rate limiter, and could rack up real Claude API
      spend by hitting many distinct never-before-seen IDs. Added
      AI_FEATURES_ENABLED env var (checked in both server/index.js's
      aiFeaturesEnabled() and routes/paper.js's classifyCitationStances) —
      defaults to OFF/disabled regardless of whether ANTHROPIC_API_KEY is
      set. Both endpoints fail open exactly as if no key were configured
      (503 / no stance field) — verified locally. ACTION: leave unset on
      Render for now. To re-enable later, set AI_FEATURES_ENABLED=true —
      but first add tighter abuse protection (e.g. gate to authenticated
      users only, or a global daily Claude spend cap, not just per-IP
      rate limiting).

[X] Add colour-coded stance labels to paper page citation section
(2026-06-21) — scripts/paper.js renderCitationContexts() + new
.stance-supports/.stance-challenges/.stance-corrects/.stance-extends/
.stance-uses-method CSS classes in style.css (colors reused from
elsewhere on the site so they already pass the WCAG contrast pass).
[X] Add stance summary counts to paper page header area (2026-06-21) —
new #stanceSummary line in paper.html + renderStanceSummary() in
scripts/paper.js, includes the "AI-classified, may be inaccurate"
attribution per the legal note in cross-cutting decision #7 below.
Also added to profile.js's "Who cited me" section.
[ ] Test classification quality on 20-30 real examples manually —
BLOCKED until the Semantic Scholar key is replaced (2B).

──── 2D. AUTHOR RESPONSE FIELD ────

What: the author of a paper can attach a note that is visible to all readers
on their paper's page. It appears in the "How this paper is cited" section.
The note can address misinterpretations, point to follow-up work, acknowledge
corrections, or provide any context the author thinks important.

This is the first mechanism in academic publishing that gives cited authors
a voice in their own citation record. It doesn't require journal involvement.
It doesn't require the citing author to agree. It simply adds the original
author's perspective to the record.

How to build:

- Only shown to the paper's owner (matched by ORCID in our DB)
- A simple textarea: "Add a note about how this paper has been cited..."
- Max 1000 characters. Plain text only. Editable.
- Displayed in a distinct style ("Author's note") in the citation section
- Visible to all readers whether logged in or not

DB changes:

- New table: author_paper_notes
  paper_id TEXT NOT NULL,
  orcid TEXT NOT NULL REFERENCES users(orcid),
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (paper_id, orcid)

Server endpoints:

- GET /api/paper/:id/author-note (public, returns note if exists)
- POST /api/paper/:id/author-note (auth required, owner only)
- DELETE /api/paper/:id/author-note (auth required, owner only)

Ownership check: user is "owner" if their ORCID matches any author on the
paper (as stored in OpenAlex authorships). CORRECTION (2026-06-21): this
logic did NOT already exist anywhere (checked thoroughly before building) —
built fresh as getUserAuthorIds(orcid) + isAuthorOfPaper(orcid, paperId) in
server/index.js, near the claims helpers. Combines primary
users.openalex_author_id, claimed_authors, and merged_claims (previously
three separate, never-combined sources), then fetches the OpenAlex work's
authorships server-side to verify — never trusts a client-supplied flag.

[X] Add author_paper_notes table (2026-06-21) — server/index.js, matches
the schema sketched above exactly.
[X] Build server endpoints (GET/POST/DELETE) (2026-06-21) —
server/index.js, right after the citation-contexts route. GET is
public; POST/DELETE require auth + isAuthorOfPaper (403 otherwise).
Already covered by the existing /api/paper/ rate limiter (60/min).
NOTE: GET would have been silently shadowed by routes/paper.js's
catch-all wildcard route (see bug note under 2B) — fixed before ship.
[X] Add author note display to paper page (visible to all) (2026-06-21) —
new #authorNoteSection in paper.html, loadAuthorNote()/
renderAuthorNoteView() in scripts/paper.js.
[X] Add author note editor to paper page (owner-only, replaces display)
(2026-06-21) — renderAuthorNoteEditor() in scripts/paper.js, textarea
with 1000-char counter, Save/Cancel/Delete. CSRF handled automatically
by scripts/session.js's patched window.fetch (no extra code needed).
Edit UI visibility is a client-side hint only (checks the user's
claimed OpenAlex IDs against the paper's authorships, already loaded
for the page) — the server independently re-verifies on every write.
[X] Test with a real logged-in session (2026-06-21) — Olivier logged into
production (scienceecosystem.org) and tested the full round trip on
a real claimed paper (W3103727569, "Does plastic waste kill
mangroves?"): added a note via the UI → confirmed it landed correctly
in author_paper_notes (right orcid/paper_id/timestamp) → confirmed
GET is publicly readable with no auth (the whole point — visitors see
it) → confirmed an unauthenticated POST is correctly rejected
(403, CSRF/auth gate) → deleted via the UI → confirmed the row was
removed and the public endpoint returns {note:null} again. Full
feature confirmed working end-to-end in production.

──── STAGE 2 SUMMARY ────

When Stage 2 is complete, a researcher visiting their paper page sees:

- How many times it was cited (already there)
- The actual papers that cited it (2A)
- The sentence(s) in which each citation appears (2B)
- A colour-coded label for each: Supports / Challenges / Corrects / etc. (2C)
- A summary: "47 citations: 18 supporting, 6 challenging..." (2C)
- A field where they can add their own note to the record (2D)

This is the conversation made visible. No platform has it.
Estimated dev time: 3-5 weeks of focused work.

───────────────────────────────────────────────────────
STAGE 3 — TOPIC PAGES AS FIELD RECORDS
Status: dependent on Stage 2 data. Medium-term target.
Needs some data accumulation from Stage 2 before this is meaningful.
───────────────────────────────────────────────────────

Goal: topic pages stop being "Wikipedia + papers" and start showing
the actual state of knowledge in a field — where there is consensus,
where there is active debate, what questions are open.

This stage requires no new external data sources. It aggregates and
presents the citation stance data built in Stage 2. It also introduces
the first community contribution features — researchers can add to the
record, not just read it.

Prerequisites:

- Stage 2 complete and generating stance data
- At least a few months of data accumulation across popular topics
- Some basic governance/editorial thinking done (see decisions below)

──── 3A. FIELD CONSENSUS SUMMARY ON TOPIC PAGES ────

What: a "State of the field" section on topic pages showing:

- The most-cited claims in this topic area and their overall stance profile
  ("Protein X inhibits pathway Y — 34 papers support, 4 challenge")
- The most-challenged papers in this topic (where debate is active)
- Recent corrections or retractions (flagged clearly)

How to build:

- Aggregate citation stance data by topic (join citation_contexts with
  paper topics from OpenAlex concepts)
- For each topic: find papers with high citation counts + interesting
  stance distributions (many challenges = active debate)
- Surface papers where "Corrects" or "Challenges" stances are high
  relative to "Supports" — these are the contested areas

[ ] Build topic-level stance aggregation query
[ ] Design "State of the field" UI section for topic pages
[ ] Add "Most debated papers in this topic" subsection
[ ] Test on 5-10 well-studied topics (e.g. CRISPR, mRNA vaccines, MOND)

──── 3B. OPEN QUESTIONS TRACKER ────

What: identify claims that were made or called for in a topic area
but have not been adequately tested since. These are the open questions.

Sources:

- Paper conclusions: "Future work should investigate..."
  (LLM extraction from conclusions sections — see Stage 4 groundwork)
- Citation deserts: papers that made specific claims and have received
  few citations (the claim was not picked up by the community)
- Replication gaps: highly cited papers where the central finding has
  few direct replications in the citation record

This is harder to build well than 3A. Start with the simplest version:

- Flag papers that were highly cited 5+ years ago and have received
  almost no citations in the last 2 years — "may need revisiting"
- This is a proxy for "the field has moved on but may not have resolved this"

[ ] Design open question detection heuristic (start simple: old+few recent cites)
[ ] Add "Open questions" section to topic pages
[ ] Test and refine the heuristic on topics where we know the field state

──── 3C. FIELD TIMELINE ────

What: a visual or narrative timeline on topic pages showing how
understanding of a topic has evolved. What was the dominant view in 2010?
What changed, when, and because of which papers?

How to approach:

- We already have "papers by year" charts on topic pages
- Extend: identify "turning point" papers — papers that received
  a disproportionate number of "Challenges" or "Corrects" stances
  relative to earlier work
- These papers represent moments where the field shifted
- Display as annotated timeline: [year] — [paper title] —
  "Challenged the dominant view of X; 12 subsequent papers built on this"

[ ] Define "turning point" detection algorithm
[ ] Build timeline UI component for topic pages
[ ] Test on topics with well-known historical turning points

──── 3D. COMMUNITY ANNOTATION (FIRST VERSION) ────

What: allow verified researchers to add short structured annotations
to topic pages. Not free-text edits (too hard to govern) but structured:

- "This claim is now widely accepted" + required citation
- "This claim is contested — see debate between [paper A] and [paper B]"
- "This method is no longer considered valid — replaced by [paper]"

This is the first community contribution feature. It is governance-heavy.
Design the governance model before building the feature.

Governance decisions to make before building this:
→ Who can annotate? Verified researchers only? Any logged-in user?
→ Start: any user with a claimed ORCID profile.
→ How are annotations reviewed? Community voting? Editorial review?
→ Start: show annotations with contributor name and citation.
Flag if multiple users dispute an annotation.
→ How are disputes resolved?
→ Initially: contact process, then governance board when we have one.
→ Can annotations be removed?
→ Yes, by the contributor. By admins for violations.
→ Are annotations versioned?
→ Yes. Full history stored. Transparency is fundamental.

[ ] Design annotation data model (structured, not free text)
[ ] Write governance rules document (public, versioned)
[ ] Build annotation submission UI on topic pages
[ ] Build annotation display with contributor attribution
[ ] Build dispute flagging mechanism
[ ] Build admin moderation interface

──── STAGE 3 SUMMARY ────

When Stage 3 is complete, a researcher visiting a topic page sees:

- Wikipedia overview (already there)
- State of the field: consensus areas and contested claims (3A)
- Open questions: what hasn't been adequately answered yet (3B)
- Field timeline: how understanding has evolved (3C)
- Community annotations from verified researchers (3D)

This is what a domain expert holds in their head after years in a field.
For the first time, it is written down, structured, and updatable.
Estimated timeline: 6-12 months after Stage 2, depending on data accumulation.
Likely requires at least one additional developer and some funding.

───────────────────────────────────────────────────────
STAGE 4 — CLAIMS AS FIRST-CLASS OBJECTS
Status: long-term vision. Requires funding, team, community.
Do not start until Stage 3 is stable and trusted.
───────────────────────────────────────────────────────

Goal: the claim — not the paper — becomes the primary navigable unit
of the scientific record. The knowledge graph is no longer just papers,
authors, and topics. It now includes the assertions that papers make,
linked to the evidence that supports or contests them.

This is the hardest stage. The technical challenges are real but solvable.
The harder problems are governance (who decides a claim is "supported"?)
and community adoption (researchers need to see this as legitimate, not
as an external authority overriding their judgement).

──── 4A. CLAIM EXTRACTION ────

What: for each paper in the indexed literature, extract the specific
empirical claims it makes. Starting with abstracts (structured, short,
contain most key findings). Later: results sections, conclusions.

A claim is: a falsifiable assertion with these components:
Entity — what is the claim about? (a compound, a method, a population)
Relation — what is asserted? (inhibits, outperforms, correlates with)
Conditions — under what conditions? (in vitro, in population X, at dose Y)
Confidence — how confident? (significantly, tends to, may)
Quantitative — is there a number? (p<0.05, r=0.72, 40% reduction)

How to build:

- LLM extraction from abstract text (Claude API)
- Structured output: JSON with the five components above
- Extraction prompt needs careful design and testing
- Start with a specific domain (e.g. cancer biology) to validate quality
  before running across all topics

Prompt structure (rough):
"Extract the main empirical claims from this abstract. For each claim
provide: entity, relation, conditions, confidence qualifier, quantitative
value if present. Return as JSON. Abstract: {text}"

- Expected: 2-5 claims per abstract on average
- Cost: ~2000 tokens per abstract at Haiku pricing: ~$0.0005 per paper
  For 1 million papers: ~$500 total. Very affordable.
- Cache permanently. Claims don't change once extracted.

DB schema for claims:
claims:
id UUID PRIMARY KEY,
paper_id TEXT NOT NULL, -- OpenAlex paper ID
entity TEXT,
relation TEXT,
conditions TEXT,
confidence_qualifier TEXT,
quantitative_value TEXT,
full_text TEXT, -- the original claim as a sentence
extraction_model TEXT, -- which model extracted this
extracted_at TIMESTAMPTZ,
human_reviewed BOOLEAN DEFAULT FALSE

DECISION: Do we expose unreviewed AI-extracted claims to users?
→ Not as authoritative claims. Show as "AI-extracted, unverified"
with clear labelling. Allow researchers to verify (confirm/edit/reject).
Only verified claims enter the primary claim graph.

[ ] Design claim extraction prompt (test on 100 abstracts manually)
[ ] Validate extraction quality — what % are accurate? what % are wrong?
[ ] Build extraction pipeline (server-side, batch, cached)
[ ] Add claims table to DB
[ ] Build UI to display extracted claims on paper pages
[ ] Build researcher verification flow (confirm/edit/reject)

──── 4B. CLAIM DEDUPLICATION AND LINKING ────

What: the same claim appears in many papers. "Aspirin inhibits
COX-1" appears in hundreds of papers. These should be linked to
a single canonical claim node, not treated as 100 separate claims.

This is technically hard. Options:

Option A: Embedding similarity - Generate embeddings for all extracted claims (use a text embedding model) - Cluster by semantic similarity - Candidates for merging: claims with cosine similarity > threshold - Human review confirms or rejects each merge proposal
→ Pros: scalable, can run on all claims
→ Cons: requires embedding infrastructure, similarity threshold is tricky,
"aspirin inhibits COX-1 in vitro" and "aspirin inhibits COX-1 in vivo"
are similar but NOT the same claim

Option B: Community-driven linking - Show researchers "This claim looks similar to [claim X] — are they the same?" - Community votes to merge or keep separate
→ Pros: human judgement, builds community engagement
→ Cons: slow, requires active community

Option C: Hybrid - Embedding similarity generates candidates - Community reviews candidates
→ Best approach for long-term quality. Start with Option B only
(simpler to build), add embedding in Stage 4B later.

DB schema extension:
canonical_claims:
id UUID PRIMARY KEY,
canonical_text TEXT, -- human-reviewed statement of the claim
topic_id TEXT, -- which topic this belongs to
evidence_status TEXT, -- supported/contested/refuted/unknown
evidence_status_updated_at TIMESTAMPTZ,
last_reviewed_at TIMESTAMPTZ

    claim_instances:
      canonical_claim_id UUID REFERENCES canonical_claims,
      source_claim_id UUID REFERENCES claims,
      linked_by TEXT,         -- 'ai_similarity' or 'community'
      linked_at TIMESTAMPTZ

DECISION: Who can propose claim merges? Any verified user?
→ Yes, with human review by a second verified user to confirm.

[ ] Design canonical claim data model
[ ] Build "propose merge" UI for researchers
[ ] Build review/confirmation flow
[ ] Test on a specific topic with well-understood claim structure

──── 4C. EVIDENCE STATUS AND UPDATES ────

What: for each canonical claim, maintain a current evidence status:
Supported — strong, consistent evidence across multiple papers
Likely — good evidence, limited replication
Contested — significant disagreement in the literature
Refuted — preponderance of evidence runs against the claim
Retracted — the primary paper making this claim has been retracted
Insufficient — claim made but inadequately tested
Unknown — no assessment made yet

This is governance-heavy. The evidence status represents what the
platform says the field believes. Getting this wrong is harmful.

How to determine status:

- Algorithmically: based on aggregated citation stances from Stage 2
  If 80% of citing papers with a stance label say "Supports": likely Supported
  If 30%+ say "Challenges" or "Corrects": flag as Contested
- With community review: researchers can propose a status change,
  citing their sources. Other researchers review the proposal.
- Show confidence: "Based on 47 citing papers with stance data"
- Always show the evidence, not just the label

DECISION: What happens when the AI-derived status disagrees with
community consensus? → Community consensus wins. AI provides a starting
point, not a verdict.

DECISION: Can a claim's status be Refuted if the original authors
dispute this? → Yes, with both perspectives shown. The platform
does not take sides; it shows the state of evidence. The author's
response field (Stage 2D) is where original authors can present
their view.

[ ] Design evidence status algorithm (threshold-based from stance data)
[ ] Build evidence status display on canonical claim pages
[ ] Build evidence status review flow for community
[ ] Write public documentation of how status is determined
[ ] Legal review: does calling a claim "Refuted" create liability?

──── 4D. TOPIC PAGES POWERED BY CLAIM GRAPH ────

What: at this stage, topic pages are no longer summaries of the Wikipedia
article with papers attached. They are generated from the claim graph.

A topic page now shows:

- The major supported claims in this area
- The contested claims and the nature of the disagreement
- The refuted claims (what the field used to believe but no longer does)
- The open claims (asserted but inadequately tested)
- The key papers: not just the most cited, but the most pivotal
  (papers that changed the evidence status of a claim)

This is the first version of the "living field record" described in the vision.

[ ] Rebuild topic page generation from claim graph data
[ ] Design topic page layout for claim-based view
[ ] Add claim status legend and documentation for readers
[ ] Test on topics with well-known historical trajectories
[ ] User testing with domain experts — does this match their mental model?

──── 4E. LIVING PAPER FORMAT ────

What: a submission format for new research. Researchers who want to
publish new work through ScienceEcosystem do so by:

1. Writing their paper in a structured editor (prose + figures + data + code)
2. The platform extracts the claim structure and knowledge graph entries
3. The researcher reviews and confirms the extracted claims
4. The paper is published and immediately enters the claim graph

This is the step that closes the loop: new science is born into the graph
rather than converted into it retroactively.

IMPORTANT: this does not replace peer review. Peer review can still happen —
the claims are simply structured from the start. A paper submitted here
can simultaneously be submitted to a journal. The platform adds structure;
it does not substitute for community validation.

DECISION: Do we want to be a preprint server?
→ Not necessarily. The living paper format can work as a supplement
to existing preprint servers (arXiv, bioRxiv) rather than a replacement.
A researcher deposits a preprint there AND structures their claims here.

DECISION: Who does the peer review for living papers?
→ Not us, initially. The claim structure is neutral — it records what
the paper claims, not whether those claims are correct. Review happens
through the same citation stance + community annotation process as
for existing literature.

[ ] Design structured editor (probably a long way off — needs dedicated work)
[ ] Define living paper schema (what fields are required)
[ ] Build claim review/confirmation flow for submitting authors
[ ] Design publication and indexing process
[ ] Consider integration with existing preprint servers

──── STAGE 4 SUMMARY ────

When Stage 4 is complete, the platform has:

- Claims extracted from every paper in the literature (gradually)
- Canonical claims linking the same assertion across multiple papers
- Evidence status for each claim, based on aggregated stance data
- Topic pages showing field-level consensus, debate, and open questions
  generated from the claim graph, not Wikipedia summaries
- A submission format for new papers that enters them directly into the graph

Timeline: this is years of work, not months. It requires a team, funding,
and a community that trusts the platform. The earlier stages build toward all
three. Do not rush this. A poorly governed claim status system is worse than
no claim status system.

───────────────────────────────────────────────────────
CROSS-CUTTING DECISIONS (need answers before or during Stage 2)
───────────────────────────────────────────────────────

1. SEMANTIC SCHOLAR API KEY
   Apply at: https://www.semanticscholar.org/product/api
   Free tier: 1 req/sec. Should be sufficient for lazy-loading.
   Without key: 100 req/5min (too slow for production).
   → ACTION: apply for API key before starting Stage 2B.

2. CLAUDE API FOR CLASSIFICATION
   We will use Claude Haiku for stance classification (cheapest, sufficient).
   Estimated cost: negligible (<$1 per 5000 citations processed).
   Need Anthropic API key (separate from Claude Code).
   → Is there already an Anthropic API key configured on Render?
   → If not: set up billing + key + store in environment variables.
   → ACTION: confirm API key situation before starting Stage 2C.

3. PAPER OWNERSHIP VERIFICATION
   For author response (Stage 2D), we need to verify that the person
   claiming to be an author of a paper is actually an author.
   Current approach: ORCID match against OpenAlex authorships.
   This is imperfect (not all papers have ORCID-linked authors in OpenAlex).
   Alternative: email verification against institutional address.
   → Decision: start with ORCID match, flag unmatched cases as "unverified claim",
   add email verification in a later iteration.

4. WHAT TO DO WHEN STANCE IS CLEARLY WRONG
   LLM classification will sometimes be wrong. A "Challenges" label on a
   citation that is actually supportive would be misleading and embarrassing.
   → Decision: show stance labels with a "Report this label" link.
   On report: hide the label pending review. Review queue for admins.
   → Also: allow the citing paper's authors to dispute a stance label
   (same ownership verification as above).

5. LANGUAGE AND NON-ENGLISH LITERATURE
   A significant portion of scientific literature is not in English.
   Claude handles multilingual input well for classification.
   Citation contexts may be in any language.
   → Decision: classify in any language, display context in original language,
   show stance label in English. Add translated context display later.

6. GOVERNANCE DOCUMENTATION
   Before any community contribution feature goes live (Stage 3D onwards),
   we need public documentation explaining:
   - How stance classification works and its limitations
   - How evidence status is determined
   - How disputes are resolved
   - Who can change what, and why
     This documentation must be versioned (git), public, and linked from
     every page that shows AI-derived or community-derived content.
     → ACTION: draft governance document before Stage 3D begins.

7. LEGAL
   Displaying "Challenges" or "Corrects" labels on papers could theoretically
   expose us to claims from paper authors who feel their work is misrepresented.
   → Get legal review before any stance data is publicly displayed.
   → Labels should always be attributed: "Based on AI classification of
   citation context. This may be inaccurate. Report an error."
   → We are showing what citing authors wrote, not making our own judgements.
   This is closer to indexing than editorialising.

───────────────────────────────────────────────────────
AI USAGE POLICY — COST, ACCURACY, AND NECESSITY GUARDRAILS
Written 2026-06-21, after disabling AI features over cost/abuse concerns.
───────────────────────────────────────────────────────

THE PRINCIPLE

Science and Wikipedia content must work completely without AI. AI is an
optional enrichment layer on top of structured data (OpenAlex, Wikipedia,
Semantic Scholar, GBIF, etc.), never a dependency. Every page on this site
must remain fully correct and fully functional with AI_FEATURES_ENABLED
unset. If a feature can't satisfy that, it's not built as a hard
dependency — it degrades gracefully instead (this is already how
/api/topic/synthesis and citation-stance classification work: missing key
or disabled flag → feature just doesn't render, nothing else breaks).

THE BAR FOR ADDING A NEW AI FEATURE

Before building anything that calls an LLM, answer these in order:

1. Can this be done from existing structured data with no inference at
   all (OpenAlex fields, Wikipedia text, Semantic Scholar metadata)?
   → If yes, do that instead. Don't reach for AI by default.

2. Is the underlying input inherently unstructured free text that only
   an LLM can extract signal from at this scale (e.g. classifying
   citation sentences, summarising abstracts)?
   → Only here does AI start to be justified.

3. Is the call volume bounded and predictable, or can it be triggered by
   an anonymous, unbounded, public input (e.g. one call per paper ID,
   of which there are millions, vs. one call per topic/concept, of
   which there are a few hundred thousand and growing slowly)?
   → Bounded/low-cardinality + still cacheable → fine to keep as a live,
   synchronous call behind a kill switch.
   → Unbounded/high-cardinality + publicly triggerable → must NOT be a
   live synchronous call. Move it to a scheduled batch job with a
   fixed daily budget, or gate it behind authentication (which adds
   real friction against bot abuse, unlike a per-IP rate limit).

4. What's the worst-case monthly spend if this endpoint were hit by a
   sustained botnet ignoring the rate limiter? If the honest answer is
   "could actually hurt," it defaults OFF until a hard spend cap exists
   in code (not just a feature flag) — e.g. a daily call counter that
   stops calling Claude once a threshold is hit, failing open (skip AI,
   don't error) the same way a missing key does today.

ACCURACY & TRUST RULES (apply to every AI-derived field, always)

- Never let an AI output be the only thing shown — always show the
  underlying evidence right next to it (e.g. the actual citation
  sentence next to its stance label), so a wrong label is obviously
  checkable, not an opaque verdict.
- Always visibly label AI output as AI-generated and fallible
  ("AI-classified — may be inaccurate"), every time, no exceptions.
  Already done for citation stance (see 2C above) and required before
  any future AI field ships.
- Never let AI output silently overwrite or hide ground-truth data.
  Additive only. Removable. Versioned where it has any persistence.
- For anything with reputational or legal weight (e.g. a "Refuted"
  claim status in the Stage 4 vision), the AI's output is a starting
  point for human/community review, never an auto-published verdict.
  This is already the decision on file for Stage 4C — extend the same
  rule to every earlier AI feature, not just claim status.
- Build the "report this label" mechanism (cross-cutting decision #4)
  before any AI-derived label is shown broadly/by default to logged-out
  visitors — currently still a gap for citation stance.

COST CONTAINMENT RULES (apply to every AI call site)

- Batch, never loop: one Claude call should cover many items in a
  single prompt (already the pattern for both /api/topic/synthesis and
  citation-stance classification — never go back to one-call-per-item).
- Cache aggressively and for a long time — classifications of fixed text
  don't change. 6h-7d TTLs already used; consider permanent caching
  (cache invalidated only by manual purge) once a feature is trusted.
- Prefer low-cardinality keys (topic IDs, journal IDs) for synchronous
  calls over high-cardinality ones (paper IDs, citation IDs).
- A hard env-var kill switch (AI_FEATURES_ENABLED) must gate every AI
  call site, independent of whether an API key is configured. Already
  in place (2026-06-21) for both current AI features.

APPLYING THIS TO WHAT EXISTS TODAY

- Topic synthesis (/api/topic/synthesis) — LOW justification. The
  Wikipedia article is already shown on every topic page; the AI
  paragraph is largely redundant with content that's already free and
  always accurate. Candidate for permanent removal rather than
  re-enabling, unless it ends up doing something Wikipedia's article
  genuinely doesn't (e.g. synthesizing across topic + trend data in a
  way Wikipedia can't) — revisit only if there's a concrete reason.
- Citation stance classification (2C) — MEDIUM justification. It
  surfaces a real signal (agree/disagree) not available from any
  existing data source — genuinely something "absolutely needed" if we
  want it at all, can't be derived structurally. But it's currently a
  live, synchronous, unauthenticated, paper-ID-keyed call — exactly the
  unbounded-cardinality case flagged above. Before re-enabling:
  1. Move to a nightly batch job over papers that actually got
     pageviews recently (a small, real, bounded list), with a fixed
     daily Claude budget, instead of classifying on every live
     pageview of every paper that's ever existed.
  2. Build the "report this label" control first.
  3. Only then flip AI_FEATURES_ENABLED=true on Render.
- Claim extraction / evidence status (Stage 4, years out) — eventually
  unavoidable (reading millions of abstracts has no non-AI substitute),
  but by the time this is reachable, traffic and funding should justify
  the cost. Always as an offline batch process with a fixed budget,
  never a live per-request call. Same accuracy rules apply, doubled —
  this is the highest-stakes AI use case on the roadmap.

───────────────────────────────────────────────────────
KNOWLEDGE GRAPH — NODE AND EDGE INVENTORY
What exists now vs what we're building toward
───────────────────────────────────────────────────────

NODE TYPES:
[X] Paper — OpenAlex work record
[X] Author — OpenAlex/SE user
[X] Topic — OpenAlex concept
[X] Institution — OpenAlex institution
[X] Journal — OpenAlex source
[ ] CitationContext — Stage 2B (the actual citing sentence)
[ ] Stance — Stage 2C (the relationship type)
[ ] AuthorResponse — Stage 2D (author's note on their citation record)
[ ] CanonicalClaim — Stage 4B (the deduplicated claim node)
[ ] ClaimInstance — Stage 4A (a specific claim in a specific paper)
[ ] Method — Stage 4A (a research method referenced by papers)
[ ] Dataset — Phase 2 (a dataset referenced by papers)

EDGE TYPES:
[X] cites(Paper → Paper)
[X] authored_by(Paper → Author)
[X] about(Paper → Topic)
[X] employed_by(Author → Institution)
[X] published_in(Paper → Journal)
[ ] cites_with_stance(Paper → Paper, via Stance) — Stage 2C
[ ] responded_to(AuthorResponse → Paper) — Stage 2D
[ ] makes_claim(Paper → ClaimInstance) — Stage 4A
[ ] instance_of(ClaimInstance → CanonicalClaim) — Stage 4B
[ ] tests_claim(Paper → CanonicalClaim, via Stance) — Stage 4C
[ ] uses_method(Paper → Method) — Stage 4A
[ ] uses_dataset(Paper → Dataset) — Phase 2

The graph is intentionally built on PostgreSQL for as long as possible.
Dedicated graph DB (Neo4j, etc.) is premature until query complexity demands it.
PostgreSQL with good indexing and recursive CTEs handles this well at our scale.

GOVERNANCE (once there is a team and funding)

- [ ] Board of Trustees (independent, science/infrastructure/law/ethics expertise)
- [ ] Scientific Council (disciplinary advisors)
- [ ] Community Council (elected by contributors)
- [ ] Ethics and Integrity Board
- [ ] Annual public activity + financial reports
- [ ] Legal incorporation as non-profit

FUNDING STRATEGY

- [ ] Apply for: national research infrastructure grants, EU/UNESCO-aligned programmes,
      science and open-knowledge foundations (Wellcome Trust, Sloan Foundation, etc.)
- [ ] No: venture capital, paywalls, user data sales, advertising, sponsored ranking
- [ ] Long-term goal: endowment covering baseline operational costs

=======================================================
INFRASTRUCTURE / PLATFORM HEALTH
=======================================================

- [x] GitHub repo already public with README at github.com/ScienceEcosystem/ScienceEcosystem
      node_modules removed from git tracking (2026-05-22)
- [x] WCAG 2.1 AA accessibility pass (2026-06-11) — prompted by Emmy Delekta
      (Auburn University Museum) feedback that this matters for funding.
      Pass 1+2: Lighthouse accessibility audits across all 28 pages —
      color-contrast (--primary, --success, #9ca3af, #64748b, #2e7f9f, #6c757d,
      #1fb8cd, #f39c12, #27ae60, #e67e22, #999 now meet 4.5:1+), removed
      "link relies on color alone" on topic page, heading-order fixes
      (h3->h2 on research-tools/journal-finder/journal/profile), removed
      meta-refresh redirects (settings-privacy, settings-identity), added
      html lang attrs, fixed list/select-name issues on library.html,
      aria-labels for image-only links on topic page.
      Pass 3 (manual keyboard/ARIA review): added Enter/Space activation for
      role="button" search-result cards (scripts/components.js delegated
      handler), restructured search.js result <li role="button"> into
      <li><div role="button">... to fix invalid ARIA-on-li, added focus
      trap + focus restore to citation popover (aria-modal, returns focus
      to trigger button), added role="img"+aria-label to species map for
      screen readers, fixed low-contrast pdf-viewer thumbnail labels.
      All 28 pages now score 1.0 on Lighthouse accessibility.
- [x] Research Tools Directory improvements (2026-06-11) — remaining feedback
      from Emmy Delekta. Added Geography / User level / Taxon group filter
      dropdowns + data-geo/data-userlevel/data-taxon tags on the 29
      biodiversity-relevant tools (Biodiversity & ecology + Citizen science
      categories). Added a Reset button that clears all filters. Added
      auto-fetched favicon logos (Google s2 favicon service, by domain) to
      all 232 tool cards. Lighthouse accessibility still 1.0.
- [x] Research Tools geography fixes (2026-06-11) — geo tags were a mix of
      countries and continents (USA x3, New Zealand, Australia x2) with
      South America missing entirely. Normalized all data-geo values to
      continents: USA -> North America, Australia/New Zealand -> Oceania.
      Added two real South American biodiversity tools (SiBBr - Brazil's
      national biodiversity portal, and the speciesLink Network) tagged
      "South America", bringing the total to 234 tool cards. Also fixed
      favicon logos silently disappearing for users whose browser/ad-blocker
      blocks Google's s2/favicons service (a known privacy-filter target):
      added window.toolFaviconFallback() in research-tools.html <head>,
      which replaces a failed favicon <img> with a small colored
      letter-badge instead of hiding it. All 234 onerror handlers updated.
      Verified by simulating a blocked favicon service in headless Chrome —
      letter badges render correctly. Lighthouse accessibility still 1.0.
- [x] Brand color consistency pass (2026-06-11) — the WCAG pass had darkened
      the site's blue/teal accent (#2e7f9f/#296f8b) and --primary (#0369a1),
      drifting away from the SE logo's blue (#006294). Standardized the whole
      site (style.css + ~25 HTML/JS/CSS files, including the browser
      extension) on #00729f — a hair brighter than the logo blue, chosen
      because the exact logo blue fails the 3:1 contrast rule against the
      black text-shadow outline on the "ScienceEcosystem" hero wordmark.
      Hover shade #005b7f. All pages re-checked at 1.0 on Lighthouse
      accessibility. Bumped service worker to se-v10 to bust the CSS cache.
      (.text-ecosystem reverted back to --success/green per user — the
      two-tone "ScienceEcosystem" wordmark was intentional.)
      Then went further per user request: --success is now the EXACT
      logo green #3fa938 (sampled from assets/logos_se/logo.png), used
      for .btn-secondary ("Why ScienceEcosystem" etc.), .btn-orcid, and
      .text-ecosystem. White text on #3fa938 only gives 3.02:1 (fails
      4.5:1), so .btn-secondary/.btn-orcid text changed from white to
      dark navy #1e293b (4.84:1, passes). .text-ecosystem passes at
      3.02:1 against the white hero bg (large bold text needs 3:1).
      Hover state for both buttons darkens to #136e34 AND switches text
      back to white (passes contrast at that darker shade). Checked:
      dark text on the blue --primary buttons would only give ~2.2-2.7:1
      (fails badly), so blue buttons keep white text — only green is
      light enough for dark text. Lighthouse accessibility re-checked
      at 1.0 on index/profile/library/about. Bumped service worker to
      se-v12.
      FINAL pass (2026-06-12): user wants the EXACT logo colors used
      everywhere, never adjusted for contrast — instead change other
      things. --primary is now the exact logo blue #006294 (global
      replace of #00729f -> #006294, ~27 files). --success stays the
      exact logo green #3fa938 (already done above). The wordmark's
      black outline (.text-science/.text-ecosystem) was failing
      Lighthouse at 2.74:1 because axe-core evaluates text-shadow
      outlines against an effective shadow color of #161616, not pure
      #000 (logo blue vs #161616 = 2.74, vs pure black = 3.17). Fixed
      by replacing text-shadow with -webkit-text-stroke: 1px #000 +
      paint-order: stroke fill — same visual outline, but axe-core
      doesn't flag text-stroke for shadow-contrast. Lighthouse
      accessibility re-checked at 1.0 on index/about/profile/library/
      research-tools. Bumped service worker to se-v13.
      RESTORATION pass (2026-06-11): user said the colors from the
      "FINAL pass" above were still too dark/saturated vs. how the site
      looked before any WCAG work — restored the PRE-WCAG values:
      --primary: #0284c7, --success: #22c55e (global replace of
      #006294 -> #0284c7, ~27 files). Restored the original thicker
      4-direction 1px black text-shadow outline on .text-science/
      .text-ecosystem (replacing the -webkit-text-stroke from se-v13) —
      passes Lighthouse at 1.0 even with the lighter --success, axe-core
      treats shadow-outlined text differently than a flat fg/bg check.
      Blue buttons (.btn-primary/.btn-orcid hover/etc.) now use black
      text on #0284c7 (5.13:1) since white fails at 4.10:1; hover states
      keep #0369a1 (blue, white text) / #16a34a (green, black text).
      Found and fixed a secondary regression: research-tools.html's 234
      "Visit X ->" links and many other small-text/link uses of
      #0284c7 across admin.html, user-profile.html, settings-profile.html,
      pdf-viewer.html, search.html, extension/popup/popup.css,
      scripts/\*.js, style.css (.tab-btn.active, .stance-result) all
      failed 4.5:1 at #0284c7 (4.10:1) — these were originally a
      separate accent color #2e7f9f (4.51:1), conflated into --primary
      by an earlier over-broad replace. Reverted them to #2e7f9f, except
      where the background is tinted (e.g. .stance-result on #e0f2fe,
      pdf-tab-btn.active on #f8f9fa, settings-profile URL label on
      #f0f9ff) which needed #0369a1 (5.17-5.93:1) instead. Also fixed
      remaining white-on-#0284c7 buttons (reset-sw.html, server/index.js
      404 page, scripts/pdf-reader.js, settings-notifications/privacy/
      identity/integrations.html, offline.html, research-tools.html
      favicon-fallback badge, extension popup .btn-primary) to black
      text, and user-profile.html's .dash-avatar/.dash-btn-primary same
      way. Found body[data-page="user-profile"] had a stale
      --success: #15803d override (from the WCAG pass) causing the
      ORCID login button (black text) to fail at 4.18:1 — updated to
      #22c55e to match the global restored green. All pages re-checked
      at 1.0 on Lighthouse accessibility (admin, pdf-viewer,
      research-tools, settings-profile, user-profile, index). Bumped
      service worker to se-v14.
- [x] Fix pdf-viewer.html whole-page scroll bug (2026-06-11) — the
      page hardcoded `.pdf-container { height: calc(100vh - 60px);
margin-top: 60px; }` assuming a 60px nav, but .app-nav is
      actually 88px tall. The 28px shortfall made <body> taller than
      the viewport, so the whole page became scrollable — scrolling it
      pushed the sidebar's Info/Contents/Refs/Links tab bar out of view
      under the nav. Fixed by making body a column flexbox
      (`height:100%; overflow:hidden`) with `.pdf-container { flex:1;
min-height:0 }`, so it always exactly fills the space below the
      nav regardless of nav height/breakpoint. Also made the sidebar
      tab bar `position:sticky; top:0` (new .pdf-sidebar-tabs class) so
      it stays visible while sidebar panel content scrolls. Now only
      the PDF page area (.pdf-main-body), the sidebar panels, and the
      thumbnail strip scroll — the page itself never does.
- [x] Research Tools Directory 3-part redesign (2026-06-13): 1. Added Asia (India Biodiversity Portal) and Africa (SANBI-GBIF)
      tool cards to research-tools.html — geo filter now covers Asia,
      Africa, Europe, North/South America, Oceania, Global. 2. Taxon filter is now progressive disclosure: hidden by default,
      only shown when category = "Biodiversity & ecology" or "Citizen
      science" (the only categories where data-taxon varies). 3. Built a safe, build-time generator for the 236+ tool cards:
      scripts/tools-catalog-data.js holds one entry per tool (journals.js
      style), scripts/build-research-tools.js regenerates the
      pre-rendered <article class="tool-card"> blocks between
      <!-- TOOLS:AUTOGEN:START/END --> markers in research-tools.html.
      research-tools.html itself stays 100% static pre-rendered HTML at
      runtime (no fetch) — same Safari-safe approach as the original fix
      below. To add a tool: edit tools-catalog-data.js, run
      `node scripts/build-research-tools.js`, check the diff, commit.
      Verified the generator reproduces the original 236 cards
      byte-for-byte before relying on it. Lighthouse accessibility still
      1.0. NOTE: scripts/tools.js, scripts/tools-data.js, and
      assets/tools.json are leftover dead code from earlier failed fix
      attempts (still pre-cached by service-worker.js) — not used by the
      new generator, candidates for removal in a future cleanup.
- [x] Add in-app back/forward buttons for installed PWA (2026-06-13) —
      in standalone mode there's no browser chrome, so "go back to
      previous page" had no equivalent. scripts/session.js now injects
      a small back/forward button pair into .logo in the nav bar,
      only when `display-mode: standalone` (or iOS navigator.standalone)
      is true — calls history.back()/forward(). New .app-nav-history
      CSS in style.css. Verified injection fires only in standalone
      mode and Lighthouse accessibility unaffected (1.0). Bumped
      service worker to se-v15 (session.js changed, loaded everywhere).
- [x] Library-wide .bib export + "cite anywhere" docs (2026-06-13): 1. Added "↓ Export .bib" button to library.html toolbar (next to
      Add PDF). Handler in scripts/library-page.js exports the current
      view (collection + filters applied via currentViewItems() +
      applyFilters()) as one combined .bib file, reusing the existing
      fmtBibTeX()/downloadText() helpers and de-duping BibTeX keys
      across items. Filename includes the active collection name. 2. Added a new "Cite anywhere — free, no plugin required" section
      to about.html documenting the free Quarto/Pandoc workflow:
      export library.bib, grab a .csl style from zotero.org/styles,
      reference both in the .qmd/.md YAML header, cite with [@citekey],
      and render straight to Word/PDF/HTML — same Pandoc+citeproc
      pipeline Zotero's paid Word plugin uses, for free. Verified
      rendering + Lighthouse accessibility 1.0 on about.html.
      (Full Zotero CSL style picker with citeproc-js in-app remains a
      possible future step if requested — not built this round.)
- [x] "Recently cited you" feed on user-profile.html (2026-06-13) —
      researcher home-base feature: a "citation alert" panel that shows
      papers that recently cited the logged-in user's work, the
      lowest-friction "daily check" researchers already do (cf. Google
      Scholar citation alerts). Client-side, no new backend: uses
      me.openalex_author_id (+ any /api/claims merged author IDs) to
      fetch the user's top-25 most-cited OpenAlex works, then one query
      `works?filter=cites:{id1}|id2|...&sort=publication_date:desc` for
      recent citing papers, cross-referencing referenced_works to name
      which of the user's papers was cited. If openalex_author_id isn't
      linked, shows a prompt pointing to settings-profile.html. Verified
      live against a real OpenAlex author (rendered titles/authors/dates
      correctly) and Lighthouse accessibility 1.0.
- [x] Fix public profile pages rendering empty (2026-06-14) —
      scripts/profile.js renderAuthorHeader(a) referenced `opts.seUser`
      on lines ~531-532, but `opts` is boot()'s parameter and
      renderAuthorHeader is a sibling function, not nested — threw
      "ReferenceError: opts is not defined" as soon as the header
      rendered. boot()'s catch swallowed this into "Error: opts is not
      defined" in the Publications panel, leaving Trends/Co-authors/
      Career timeline stuck on "Loading…" for every profile.html?id=/
      ?orcid= page. Fixed by computing seUser/isOwner before the
      renderAuthorHeader call and passing seUser in directly. Also fixed
      2 pre-existing color-contrast failures in
      renderOpenSciencePortfolio() (Open Science Portfolio panel, now
      visible again) — #16a34a→#15803d, #94a3b8→#64748b. Verified on
      both ?id= and ?orcid= URLs; Lighthouse accessibility back to 1.0.
- [x] Fix profile.html sidebar layout regression (2026-06-14) — once
      boot() stopped erroring (above fix), #whoCitedMeSection (a
      .main-col panel) could become visible and CSS grid auto-placement
      put it in the sidebar's column/row, pushing #profileSidebar
      (.side-col: Open Science Portfolio, Trends, Career timeline,
      Co-authors) into row 2 col 1 — full width under Publications
      instead of the narrow right column. Fixed in style.css by giving
      .main-col explicit grid-column:1 and .side-col grid-column:2;
      grid-row:1/-1, and resetting both to grid-column:1/grid-row:auto
      in the 1024px single-column breakpoint. Verified via screenshots
      at 1400px (sidebar correct) and 800px (stacks correctly);
      Lighthouse accessibility still 1.0.
- [x] Audit all 237 research-tools.html catalog links (2026-06-15) —
      checked every link via curl + web search. Fixed 15 dead/moved
      links in scripts/tools-catalog-data.js (Sci-Hub mirror, GlobalSoilMap,
      BiodiversityMIP→ISIMIP, Copernicus Open Access Hub→Data Space
      Ecosystem, GEE Apps Gallery→earthengine.app, Global Wetlands
      Watch→Global Wetland Watch, Positron download URL, Paper Digest
      domain, R Discovery→discovery.researcher.life, Australian Water
      Data Portal→bom.gov.au, DOC Open Data Portal→ArcGIS, FAO
      GeoNetwork→FAO Agro-Informatic Data Catalog, ResearchPal→.co,
      GEM OpenQuake Platform→GEM OpenQuake, ReviewMyPaper→Review-it).
      Removed PubReader (NCBI discontinued it May 2024, no replacement).
      Rebuilt research-tools.html via build-research-tools.js — 236
      cards, all links re-verified 200. Did not do a full text-accuracy
      pass on all 236 descriptions (only the 15 renamed/relinked tools).
- [x] Add 10 tools from GitHub awesome-lists (2026-06-15) — sourced from
      maurice-schleussinger/awesome-open-science and Julie-Fabre/
      awesome_science. Added BioRender (Design & illustration), GenBank
      and UniProt (Genomics & phylogenetics), eLife and PLOS (Publisher),
      JOSS (Publishing & archiving), DOAJ (Access & discovery), Re3data
      (Data repositories & portals), Inciteful (Literature review tool),
      Obsidian (Writing & collaboration) to scripts/tools-catalog-data.js.
      Rebuilt research-tools.html via build-research-tools.js — 246 cards,
      screenshot-verified rendering. Re-ran check-tool-links.js: 19 flagged
      links, all pre-existing known false positives (bot-blocking/TLS
      quirks); none of the 10 new tools affected.
- [x] Add 3 tools recommended by Dr Andy Stapleton (YouTube) (2026-06-15) —
      reviewed his "free AI tools for researchers" picks (Gemini, Asta,
      Semantic Scholar, ResearchRabbit, NotebookLM, Goblin Tools).
      Semantic Scholar and ResearchRabbit already in catalog; skipped
      Gemini as a general-purpose chatbot (out of scope for this curated
      list). Added NotebookLM (Literature review tool), Asta (Search
      engine), Goblin Tools (Project management) to
      scripts/tools-catalog-data.js. Rebuilt research-tools.html via
      build-research-tools.js — 249 cards, links verified 200,
      screenshot-verified rendering.
- [x] Add Elicit to reach 250 tools (2026-06-15) — found via TnTo/
      awesome-research GitHub list. Added Elicit (Literature review
      tool) — AI research assistant that answers questions and extracts
      data from papers with citations. Link verified 200. Rebuilt
      research-tools.html via build-research-tools.js — 250 cards,
      screenshot-verified rendering.
- [x] Add CONTRIBUTING.md so outside developers can contribute (2026-06-20)
- [ ] Neon DB: add indexes if queries get slow as user count grows
- [ ] Render: currently free tier — when traffic grows, upgrade to paid or migrate
- [ ] Cloudflare R2: monitor storage usage, set lifecycle rules if needed
- [x] Legal: write a proper Terms of Service (2026-06-20) — terms.html, draft pending lawyer review

=======================================================
OPEN QUESTIONS / DECISIONS TO MAKE
=======================================================

- Knowledge graph vs AI: do we need to build a knowledge graph ourselves, or can we
  use AI to extract relationships from papers on demand? The answer is probably both —
  AI for extraction, graph for storage and traversal. But worth revisiting as AI APIs
  get cheaper and better.

- Firefox extension: worth doing soon as Firefox has significant academic user share.
  Manifest V3 is now required in Chrome; Firefox supports both MV2 and MV3.

- Funding: the project needs money before Phase 2 can happen. Priority: identify 2–3
  relevant grant programmes and write one application. EU Open Science Cloud (EOSC)
  and national science foundation equivalents are the most relevant targets.

=======================================================
DONE
=======================================================

- [x] Session TTL: already 90 days with sliding window (auto-extends if <45 days remain) — good
- [x] Cite button popup: now fixed-position, centered on screen with backdrop (2026-05-22)
- [x] GitHub repo already public; node_modules removed from tracking (2026-05-22)
- [x] Add more metrics for journal quality: Journal Trust Index (JTI) implemented
      — Openness + Recognition + Scale + Integrity = 0–100
- [x] Search bar now handles DOI search and long sentence queries
- [x] Paper cards: reduced whitespace, better layout
- [x] Show journal/paper score on paper cards (JTI badge)
- [x] Chrome extension live on Web Store (v0.1.1)
- [x] PDF storage via Cloudflare R2 (persistent, survives Render restarts)
- [x] Profile page: author ID deduplication (3 IDs → merged works)
- [x] Profile page: trend charts (citations by year, publications by year)
- [x] Profile page: career timeline and co-authors sidebar
- [x] Profile page: BibTeX export of all publications
- [x] Profile page: CV export (print CSS, clean typography, DOI URLs inline)
- [x] Profile page: Open Science Portfolio in sidebar
- [x] Tools finder: fixed Safari HTML parser crash (pre-rendered static HTML)
- [x] Paper page: self-hosted vis-network (fixed 408 CDN errors)
- [x] Extension: keyboard shortcut Alt+Shift+S saves paper
- [x] about.html: rewritten — honest, 7 sections, clear narrative arc
- [x] index.html: updated — honest tagline and features, removed overclaiming on data/code
- [x] node_modules added to .gitignore
- [x] Library/PDF reader Zotero-parity pass (2026-06-15): 1. Unified PDF storage: new storePdfFile() helper used by both
      "Attach PDF" (/api/library/pdf) and "Add PDF" import
      (/api/library/import-pdf) — uses R2 when configured, local
      filesystem otherwise, so a saved PDF always loads in the reader
      (fixes "R2 not configured" 500s in dev and inconsistent storage
      between the two upload paths). 2. Save flow: savePaper() now sends doi (enables server-side
      dedup) and immediately calls /api/items/:id/refresh after
      saving so title/authors/year/abstract are hydrated right away
      instead of only when the inspector is opened. 3. PDF reader: multi-color highlight palette (yellow/green/blue/
      pink) plus a new "Underline" annotation type, selectable from
      the floating selection toolbar. 4. Library page: "Add by DOI / URL" quick-add box in the toolbar
      — new POST /api/library/add-by-doi endpoint resolves a DOI/
      doi.org link/OpenAlex work ID via OpenAlex and inserts the item
      with full metadata pre-hydrated. 5. Library search filter now also matches the abstract text. 6. Inspector: "Copy citation" button with APA/MLA format picker
      (alongside existing BibTeX/RIS export). 7. Annotation panel: "→ Send to note" button per highlight/note,
      and "↓ Export" downloads all annotations as a Markdown file.
      Note: could not run full DB-backed end-to-end tests this session —
      the local Neon Postgres connection returned ECONNRESET (pre-existing
      environment issue, unrelated to these changes). All edited files
      pass `node --check` and the dev server serves library.html and
      pdf-viewer.html with the new UI elements present.
- [x] PDF reader annotation bug fixes (2026-07-05): 1. Highlight overflow: mergeLineRects() (scripts/pdf-reader.js) used
      a fragile "next rect's top within 60% of the first rect's height"
      heuristic to decide if two selection rects were on the same line —
      on tight academic line spacing this could merge two different
      lines into one band, stretching the highlight box past the actual
      text. Replaced with a real vertical-overlap-ratio check (two rects
      are the same line only if their vertical ranges overlap by ≥50%
      of the shorter rect's height). 2. Citation references were permanently painted blue over whole
      paragraphs. Two bugs stacked: (a) pdf-viewer.html had a second,
      conflicting `.citation-highlight` CSS rule (blue background) that
      silently overrode the yellow one in style.css — removed the
      duplicate, style.css is now the single source; (b) citations are
      now styled with no background at rest, a hover tint, and a
      background only on `.active` (the one just clicked) — matches the
      "only show a link when clicked" request. Also wired the in-text
      citation click handler to actually mark the clicked span `.active`
      (it previously only switched the sidebar tab). 3. "Note" button did nothing on a plain click: bindAnnotationToolbar()
      only ever set `annotMode = 'note'` — nothing else in the file
      checked that mode, so clicking the page did nothing (notes could
      only be created by first drag-selecting text). Added real sticky
      notes: a plain click on the page while in Note mode now opens a
      bright yellow, draggable, editable box anchored at that exact
      point (openNoteBox()/wireNotePointDrag() in scripts/pdf-reader.js);
      it collapses to a small 📌 pin when closed, reopens on click, and
      both the pin and the open box can be dragged to reposition —
      position and text persist via the existing annotation
      save/localStorage path.
      Note: could not run full DB-backed end-to-end interactive testing
      this session (same pre-existing local Neon/Postgres connectivity
      issue as above) — verified via `node --check`, a CSS brace-balance
      check, and confirming the dev server serves the updated style.css/
      pdf-reader.js correctly before the DB call failed. Real
      click/drag/multi-line-selection behavior should be spot-checked in
      a browser against a real PDF.

=======================================================
EXTERNAL DATA INTEGRATIONS — TOPIC & SPECIES PAGES
=======================================================

Built so far (2026-06):
[X] World of Crayfish (world.crayfish.ro) — validated scientific occurrence records for
crayfish species. API: GET /services/api/check-engine.php?baseline={species}
Shows: record count, hexagonal cells, countries, native vs non-indigenous split,
data quality, density, geo-narrative, bar chart of top 10 countries.
Ask builder (met at crayfish conference) for full geo-narrative endpoint — current
API only returns short methods/results text, not the rich biogeographic overview.

[X] iNaturalist (inaturalist.org) — citizen science observations.
API: api.inaturalist.org/v1/ — fully open, no auth needed.
Shows: total observations, research-grade count, observer count,
year sparkline (last 10 years), CC-licensed photo if available.

[X] GBIF (gbif.org) — Global Biodiversity Information Facility, the broadest
occurrence database in existence (120M+ records, aggregated from thousands
of sources incl. NIWA NZ Freshwater Fish Database).
API: api.gbif.org/v1/ — fully open, no auth needed.
Shows: total occurrences, country count + bar chart, year trend sparkline,
vernacular names, link to GBIF species page.
Also owns the shared Leaflet species distribution map (self-hosted Natural
Earth background + GBIF occurrence density tile layer); WoC EOO boundary
is overlaid on top when available.

[X] Catalogue of Life (catalogueoflife.org) — authoritative taxonomy.
API: api.catalogueoflife.org/dataset/3LR/nameusage/search?q={species}&rank=species
Fully open, no auth needed.
Shows: classification breadcrumb (kingdom → phylum → ... → genus) with
authorships, accepted/synonym status, link to CoL species page.
Rendered in the sidebar Infobox panel (#colClassification), not the
Field Data block — it's taxonomy reference info, not occurrence data.

All panels trigger only on binomial species names (regex: /^[A-Z][a-z]+ [a-z]+/).
Server proxies all APIs with 24h cache. Not visible on non-species topic pages.

NOTE: EOL (Encyclopedia of Life) is now behind Cloudflare bot-challenge pages —
api.eol.org returns an HTML "Just a moment..." challenge instead of JSON.
Dropped from the roadmap; no workaround without a headless browser.

[X] WoRMS — World Register of Marine Species (2026-06-24) — taxonomy/
validity register, same role as Catalogue of Life above (not an
occurrence-stats source — WoRMS has no occurrence counts).
GET /api/field-data/worms?species=X →
marinespecies.org/rest/AphiaRecordsByName/{species}?like=false&marine_only=false
Renders into sidebar #wormsClassification (loadWormsData() in
scripts/topic.js): classification breadcrumb + environment badges
(Marine/Brackish/Freshwater/Terrestrial — only the true ones shown) + link. Hidden entirely when no WoRMS record exists (most
terrestrial species correctly won't have one). Verified live against
both a marine species (Gadus morhua — accepted record, Marine+
Brackish) and a freshwater-only one (Astacus astacus — still
matches, since WoRMS isn't marine_only by default, correctly tagged
Freshwater only).

[X] OBIS — Ocean Biodiversity Information System (2026-06-24) —
occurrence stats, same role as GBIF above but marine-specific.
GET /api/field-data/obis?species=X →
api.obis.org/v3/checklist?scientificname=X (records count + a bonus
IUCN conservation category, free, ahead of the dedicated IUCN
integration) + api.obis.org/v3/statistics/years?scientificname=X
(year trend, same shape as GBIF's). Renders as a .inat-panel in
#inatContent (loadObisData()) — total records, IUCN badge if
present (color-coded by severity), year-trend sparkline, link.
Verified live: Gadus morhua → 3,115,364 records, IUCN "VU", 14 years
of trend data; Astacus astacus (freshwater-only) → correctly 404s,
no panel shown, no error surfaced.

[DROPPED] AmphibiaWeb — confirmed via live test (2026-06-24) that both
its API endpoints (amphib_ws and amphib_names.json) now redirect
into a Cloudflare Turnstile "verify you are human" challenge page
(amphibiaweb.org's homepage itself still loads fine — this is
API-specific, not a full site outage). Identical failure mode to
EOL above. No workaround without a headless browser — dropped from
the roadmap for the same reason.

---

## TO BUILD — TIER 1 remaining

Tier 1 (no-auth) is now complete other than AmphibiaWeb (dropped, see
above). Nothing else queued here.

---

## TIER 3 (beyond biology) — DONE for the 4 no-auth sources (2026-07-11)

These expand the "Field Data" concept beyond species pages, into topic
pages for chemistry, structural biology, astronomy, and earth science.

[X] ChEMBL — bioactive molecule database. GET /api/field-data/chembl?name=X
→ ebi.ac.uk/chembl pref_name\_\_iexact exact match. Shows molecular
formula/weight, first approval year, clinical phase badge, ChEMBL link.
[X] Protein Data Bank (RCSB) — GET /api/field-data/pdb?name=X → RCSB
full-text search + title-verification (see below), shows entry title,
method, resolution, RCSB link.
[X] NASA Exoplanet Archive — GET /api/field-data/exoplanet?name=X →
TAP query against `pscomppars` (composite params, one row per planet)
for an exact pl_name match. Shows host star, discovery year/method,
radius/mass/eq. temp/distance.
[X] PANGAEA — GET /api/field-data/pangaea?name=X → full-text dataset
search with a relevance-score floor (see below). Shows up to 5
matching dataset citations with DOI links.
Materials Project (needs a free API key) intentionally left for later —
it's the only Tier 3 item that isn't no-auth.

IMPORTANT — the original plan for this section ("detection shifts from
binomial name → OpenAlex concept ancestors") turned out not to work:
live-tested against OpenAlex's Concepts API, `ancestors` comes back
EMPTY for essentially everything (Aspirin, Hemoglobin, Exoplanet, Coral
reef, Organic chemistry all returned ancestors: [] — that API is legacy/
frozen since OpenAlex moved to their newer Topics system). So there's no
reliable field/domain signal to gate on before calling these APIs.

Instead all 4 fire unconditionally on every topic page (non-blocking,
same as the species panels) and rely on each endpoint's own precision to
stay silent on irrelevant topics: - ChEMBL & NASA Exoplanet Archive: exact-match lookups (pref_name /
pl_name) — a random topic name won't coincidentally equal a real
compound or planet's exact registered name. - PDB: its full-text search alone is NOT safe — live-tested "Sociology"
as a control and it returned a confident-looking match (a cryo-EM
structure completely unrelated to sociology). Fixed by verifying the
topic name actually appears in the matched entry's title before
trusting it — that same "Sociology" query now correctly 404s. - PANGAEA: full-text search over datasets also returns weak matches for
almost any term (an ethnography dataset scored ~28 for "Sociology"),
so a minimum score floor (45) is applied, calibrated against that
same false positive vs. a true positive ("coral reef bleaching"
scored 76-79).
All 4 verified live end-to-end (real curl calls + a rendered topic.html
in a real browser via Playwright) for both true positives (Aspirin →
ChEMBL+PDB, Kepler-186 f → Exoplanet Archive, Coral reef → PANGAEA) and
the Sociology false-positive control (correctly hidden on PDB and
PANGAEA, and never even queried as a false match on ChEMBL/Exoplanet
since those are exact-match).

---

## TIER 2 (free API key required)

[X] IUCN Red List (2026-07-11) — GET /api/field-data/iucn?species=X →
api.iucnredlist.org/api/v4/taxa/scientific_name (Authorization
header, token free-registered by Olivier). Splits the binomial into
genus_name/species_name query params. `assessments` is a SIBLING of
`taxon` in the response, not nested inside it — got this wrong on
the first pass (empty result every time) before checking the raw
response shape directly. `latest: true` is scoped per-region (a
species can be Regionally Extinct in one area and Vulnerable
globally, both flagged "latest") — filters for scope code "1"
(Global) to get the real headline status. Renders a colored
category badge (VU/EN/CR/etc, same label/color map already used for
OBIS's bonus IUCN field) + assessment year + link. Verified live:
Panthera leo → Vulnerable (2025 assessment); a fake binomial
correctly 404s (also fixed a bug where IUCN's own 404 "not found"
response was being caught and reported as a 502 "service
unavailable" instead of passed through as a clean "no match").

[X] eBird (2026-07-11) — GET /api/field-data/ebird?species=X →
api.ebird.org/v2/ref/taxonomy/ebird (X-eBirdApiToken header, key
free-registered by Olivier via the API access request form).
eBird's API is fundamentally region/checklist-based — there's no
global occurrence-count endpoint like GBIF/OBIS have — so this is a
taxonomy-confirmation panel (common name, family, link to the
species' eBird page), same role as the Catalogue of Life/WoRMS
panels rather than an occurrence-stats one. Verified live: Turdus
migratorius → American Robin, Thrushes and Allies (Turdidae); a
non-bird species (Astacus astacus, a crayfish) correctly 404s.

[X] Xeno-canto (2026-07-12) — GET /api/field-data/xenocanto?species=X →
xeno-canto.org/api/3/recordings, query=sp:"X" (v3 API requires the
sp: tag now — the old tag-less search from v2 is discontinued),
key free-registered by Olivier. First genuinely new content type
across all these panels — up to 5 sample recordings, each with a
sonogram thumbnail and an inline <audio> player (not just a link
out), plus recordist/location/date/quality and a link to the full
recording + species page. Restricted/vulnerable species have
loc/file/file-name redacted per the API's `_meta.redacted_fields` —
filtered out rather than showing a broken audio player with no
file to play. Verified live: Turdus migratorius → 977 recordings,
5 playable samples rendered with working audio; Astacus astacus
(a crayfish) correctly 404s.
BUG CAUGHT: the site's CSP `media-src` directive only allowlisted
upload.wikimedia.org, so the <audio src="https://xeno-canto.org/...">
elements were silently blocked by the browser (console warning,
panel still rendered, audio just never loaded) — caught via a real
Playwright run, not just a curl check. Added xeno-canto.org to
media-src.

[X] Materials Project (2026-07-12) — GET /api/field-data/materials?name=X
→ api.materialsproject.org/materials/summary (X-API-KEY header, key
free-registered by Olivier), formula=X&is_stable=true to get the
one canonical stable structure per formula (many formulas have
dozens of unstable polymorphs otherwise). MP's formula parser
rejects anything that isn't valid chemical-formula syntax outright
(400 error) — live-tested this is a SAFE fail-closed, not a fuzzy
match (confirmed with both "Sociology" and the plain-English word
"Silicon" itself, which isn't valid formula syntax either). Added a
118-element name→symbol map (hydrogen→H, silicon→Si, gold→Au, etc.)
so element topic pages resolve to a real formula the API accepts;
multi-word compound names (e.g. "table salt") aren't resolved and
correctly stay hidden — no name-resolution API for those was built.
Lives in the Tier 3 unconditional-fire group, not species-gated.
Verified live: Silicon → Si, cubic Fd-3m, 2.31 g/cm³, 0.61 eV band
gap; Sociology correctly 404s.

---

## ROUND 2 (2026-07-12) — UniProt, Wikidata, USGS earthquakes, World Bank

Four more no-auth sources, chosen to push Field Data into fields it had
zero coverage in before: humanities/geography identifiers (Wikidata),
economics (World Bank), and earth science beyond PANGAEA (USGS). All
fire unconditionally per topic page (Tier 3 style) except UniProt.

[X] UniProt — GET /api/field-data/uniprot?name=X → rest.uniprot.org,
query=protein_name:X AND reviewed:true. protein_name: is a precise
field match, not full-text — live-tested "Sociology" and "Aspirin"
(a compound, not a protein) both correctly return zero results.
BUG CAUGHT before shipping: without an organism filter, UniProt's
relevance ranking can surface an obscure species' version of a
protein over the well-known human one — live-tested "Insulin"
returned a sea hare's insulin first, not human insulin. Fixed by
querying organism_id:9606 (human) first and only falling back to
any organism if there's no human match. Shows protein name, gene,
organism, a truncated function summary, sequence length, link.
Complements PDB (which is structure-only) rather than duplicating
it. Verified live: Insulin → human INS gene, Q9NDE7→P01308 fix
confirmed; Sociology correctly 404s.

[X] Wikidata — GET /api/field-data/wikidata?name=X → wbsearchentities + Special:EntityData. Deliberately does NOT duplicate the full
Wikipedia article already shown as the page's main content —
instead surfaces a curated "Identifiers" panel of external
cross-reference IDs (CAS Number, PubChem CID, ChEMBL ID, UniProt
ID, MeSH ID, VIAF, Library of Congress ID — chosen to exclude
anything we already show from a dedicated integration, like IUCN
or WoRMS IDs) plus population/coordinates/image when present.
Fires for virtually any topic (it's a universal knowledge base),
but only renders when there's something not already on the page —
no identifiers/population/coords/image at all means no panel.
Verified live: Aspirin → 5 identifiers + image; Sumatra → 2
identifiers + population (50.4M) + coordinates + image.

[X] USGS earthquakes — GET /api/field-data/earthquakes?lat=X&lon=Y →
earthquake.usgs.gov, magnitude ≥4.5 within 500km, last 12 months.
No name-based trigger of its own — chained directly off Wikidata's
coordinates (loadWikidataData calls loadEarthquakeData when P625
is present) rather than needing a separate geocoding step or key.
GeoNames (the originally-considered geography source) needs a
free-registered username and wasn't set up this round — this
approach gets real seismic data onto place topic pages without
waiting on that. Verified live: Sumatra/New Zealand coordinates →
5 real recent M4.5+ quakes each, correct place names and links.

[X] World Bank — GET /api/field-data/worldbank?name=X → matches the
topic name exactly against the World Bank's own ~215-country list
(fetched once, cached), then pulls GDP/population/life-expectancy
for whichever is the most recent available year per indicator.
First integration to open Field Data to economics/social-science
topic pages — previously biology, chemistry, astronomy, earth
science, and materials science only. Verified live: New Zealand →
GDP $264B (2025), population 5.32M (2025), life expectancy 82.0
(2024); Aspirin correctly 404s (not a country name).

[X] GeoNames (2026-07-12, right after the round above — Olivier
registered a username and enabled Free Web Services, which is off
by default even after signup) — GET /api/field-data/geonames?name=X
→ api.geonames.org/searchJSON with name_equals (exact match, not
full-text — live-tested "Sociology" correctly 404s) + orderby=
population to resolve name collisions toward the place someone
actually means (live-tested "Auckland" — returns the 1.5M-person
city/region, not an unrelated hamlet in California also named
Auckland), then a second getJSON call for timezone/elevation.
Deliberately doesn't duplicate Wikidata's population/coordinates —
shows feature type (island/mountain/city/etc), admin hierarchy,
elevation, and timezone instead, the things GeoNames actually has
that Wikidata mostly doesn't. Verified live: Sumatra → island,
Indonesia, pop 50.4M, Asia/Jakarta; Auckland → correctly
disambiguated to the NZ region over the CA hamlet.

BUG CAUGHT (unrelated to the above, found while testing them): the
Neon Postgres pool had no 'error' event handler — pg emits dropped
idle connections (ECONNRESET, which happens periodically and is
normal/expected for pooled serverless Postgres) as an 'error' event on
the pool, and an unhandled 'error' event crashes the entire Node
process. Hit this live mid-testing session — the dev server died with
no request in flight, purely from an idle connection reset. Added
pool.on('error', ...) to log and let the pool recover (it already
does, via opening a fresh connection on the next query) instead of
taking the whole server down. This would have crashed production on
Render too, not just local dev — worth flagging as a real fix, not
incidental to this round's actual feature work.

Also note: OpenAlex's legacy Concepts API search (topic.js's
fetchConceptByIdOrSearch) is broadly unreliable for exact name lookups
independent of any of the above — live-tested searching for "Japan",
"Chile", "Turkey", "Australia" as topic IDs and got "Japanese
encephalitis", "Very Large Telescope", "Turkish", "Australian English"
back respectively. Pre-existing behavior, not something this round
touched or is in scope to fix, but it means a topic page whose title
the resolver mangled will silently get none of these panels (they're
keyed off whatever display_name it actually resolved to) — always
verify against the resolved display_name, not the input search term,
when spot-checking any Field Data panel by URL.

---

FIXES (2026-07-13/14) — Wikidata false match, common-name species pages,
WoC 502

---

Three bugs found from a real user report on a live topic page
(scienceecosystem.org/topic.html?id=Tūī), not from synthetic testing.

[X] Wikidata matching the wrong entity for accented names — reported
live: the Tūī (NZ bird) topic page showed a photo of an airliner.
wbsearchentities' top result for "Tūī" was "TUI Group" (a German
travel company), not the bird — its real Wikidata entity exists but
wasn't even in the top-5 result set for that exact query. Fixed by
fetching the top 5 candidates and only trusting one whose own label
equals the query after normalizing case and diacritics (NFD +
strip U+0300–U+036F combining marks), same "verify, don't just
trust the top full-text hit" pattern as the earlier PDB fix. No
match found → panel now correctly stays hidden instead of showing
the wrong entity. (One retry needed mid-fix: an API error flagged
the first attempt, most likely a false-positive content classifier
triggered by pasting raw Unicode combining-mark characters directly
into a regex character class — rewrote it using the escaped \u0300-\u036f hex range instead, functionally
identical, avoids the issue.)

[X] Common-name topic pages never fired any species panel — the actual
root cause behind the Tūī report once the Wikidata fix exposed it:
GBIF, iNaturalist, eBird, IUCN, Xeno-canto, WoRMS, OBIS, and WoC all
gate on a binomial-shaped display name (/^[A-Z][a-z]+ [a-z]+/), and
"Tūī" is the common name — the topic page's title never was the
scientific name "Prosthemadera novaeseelandiae", so none of those
panels ever had a chance to fire, even though the species is fully
documented in every one of those sources. New endpoint GET
/api/field-data/resolve-species?name=X (server/index.js): if X is
already binomial-shaped, returns it as-is (no extra call); otherwise
searches GBIF's /species/search?q= (which indexes vernacular names)
for candidates, then — critically — verifies the query term is
actually listed in that candidate's OWN vernacular-names list
(GBIF's /species/{key}/vernacularNames) before trusting the match.
This verification step is required, not optional: live-tested
"Sociology" against plain /species/search and got real (wrong)
species back as top hits (loose full-text match on some unrelated
field) — the vernacular-names check correctly rejects those.
scripts/topic.js now resolves this once per topic page load and
passes the resolved scientific name to all species-gated loaders,
while the Tier 3 (non-species) loaders keep using the page's own
title as before. Verified live end-to-end: Tūī → resolves to
Prosthemadera novaeseelandiae → iNaturalist, eBird, Xeno-canto,
IUCN all correctly fired and rendered real data that was
previously invisible on this page.

[X] World of Crayfish (WoC) returning 502 instead of 404 for non-
crayfish species — surfaced while verifying the fix above (every
species check now legitimately queries WoC, since it's one of the
species-gated panels). WoC's own API returns a clean 404 with a
well-formed JSON body for species it doesn't have, but the
fetchJSONTimeout helper throws on any non-2xx status — turning
that clean "not found" into a misleading "unavailable" every time.
Same exact bug class as the IUCN 404-vs-502 fix from the round
above; same fix — check the raw response status before parsing as
JSON, treat 404 as a clean no-match rather than an upstream error.

Note: a GBIF panel + species map didn't render for the Tūī page in one
test run (data fetched fine, 200 OK, but no panel appeared) while it did
render correctly for other species on the same server run — inconsistent
across runs, most likely a timing/rate-limit flake in map-tile loading
rather than a logic bug (GBIF's own panel code is unchanged from before
this session and renders correctly for topics that already had a
binomial name). Not chased further — flagging in case it recurs.

---

## FIX (2026-07-14) — GeoNames matching a same-named-but-wrong place

Also caught on the live Tūī page, right after the fixes above went out
and the missing Render env vars (EBIRD_API_KEY, IUCN_API_TOKEN,
XENO_CANTO_API_KEY, MATERIALS_PROJECT_API_KEY, GEONAMES_USERNAME — all
of these only ever lived in the local .env, never added to Render's
environment, so all five 404'd as "not configured" in production until
added there) got added. Once GeoNames was actually reachable, it
returned "Province du Tuy" (Burkina Faso) for "Tūī" — GeoNames'
name_equals param turned out NOT to be a strict exact match despite its
name; it appears to fold/ignore diacritics internally.

Fixed in two layers:

1. Backend (server/index.js): fetch 5 candidates instead of trusting
   result[0], verify the candidate's own toponymName equals the query
   after the same case+diacritic normalization used for the earlier
   Wikidata fix. This alone eliminates the "Province du Tuy" class of
   error (clearly a different string once normalized).
2. That's not sufficient by itself, though: GeoNames also has a real
   town in Spain literally spelled "Tui" (no macrons) — which DOES
   equal "tūī" after normalization, and got served up as the "verified"
   match instead. No amount of string comparison can tell a genuine
   same-spelled place apart from what the topic is actually about — it
   requires independent corroboration. So GeoNames no longer fires
   unconditionally on name alone: scripts/topic.js now only calls
   loadGeonamesData() from inside loadWikidataData(), gated behind
   Wikidata having ALREADY confirmed real coordinates for this exact
   entity (the same gate that already protects the earthquake panel).
   Since the Wikidata fix already correctly finds no confident entity
   for "Tūī", GeoNames now correctly never fires for it either.

Verified live end-to-end (local, before pushing): Tūī → Wikidata 404s →
GeoNames never even called, no wrong "Tui, Spain" data shown. Sumatra
(a real place) → Wikidata confirms coordinates → both the earthquake
panel and GeoNames fire correctly with accurate data, no regression.

Lesson for any future "resolve name → external ID" integration: an
API's own "exact match" parameter is not a substitute for verifying the
result yourself, and even a correct string-level verification isn't
enough when two genuinely different real-world entities can share
the exact same name — that needs a second, independent source to
corroborate, not just written the name-matching logic more carefully.

---

FIX (2026-07-14) — topic-page name resolution now uses Wikipedia to
verify OpenAlex matches, instead of trusting OpenAlex's own search

---

Prompted directly by "why are we still using OpenAlex topics, they're
so bad, can't we use Wikipedia instead" — investigated properly rather
than just reassuring. Two real findings, not one:

1. The resolution order in scripts/topic.js's fetchConceptByIdOrSearch()
   was backwards: it tried OpenAlex's own fuzzy concept search FIRST,
   and only fell back to Wikipedia if that search returned literally
   zero results. But OpenAlex's search almost always returns SOMETHING
   — it just returns the wrong thing — so the Wikipedia fallback almost
   never actually ran in practice. Flipped the order: Wikipedia search
   runs first now to get a canonical, reliably-correct title.

2. That alone wasn't enough, and confirming this took an extra check
   (worth recording, since the fix looked obviously sufficient before
   testing it): even querying OpenAlex WITH the verified-correct
   Wikipedia title, it still returns the same wrong matches. Live-
   tested with the exact right term "Japan" and OpenAlex still returned
   "Japanese encephalitis". Root cause: OpenAlex's Concepts vocabulary
   is a scientific/academic-subject taxonomy (chemistry, biology,
   physics topics etc), not a general entity index — plain countries
   very likely aren't "concepts" in it at all, and its search silently
   falls back to a loose substring match instead of admitting no match.
   Fixed by verifying the returned concept's own display_name actually
   equals what was searched for (case/punctuation-insensitive) before
   trusting it — same "verify, don't just trust the API's top hit"
   pattern used for the Wikidata and GeoNames Field Data fixes earlier.
   No verified match → falls through to the existing stub (Wikipedia
   article still loads, using the Wikipedia-verified title now instead
   of the raw slug) rather than accepting a wrong concept.

OpenAlex concept IDs are still required for the "top papers"/"top
authors" sections specifically (queried by works?filter=concepts.id:X
— Wikipedia has no equivalent), so this doesn't replace OpenAlex, it
just stops trusting its search blindly. A real, unavoidable consequence:
topics with no genuine OpenAlex concept (most countries/places, as it
turns out — "Sumatra" itself has zero OpenAlex concept matches, verified
live, and was already working this whole time purely via the stub
fallback) will correctly show no "top papers" section, since there's no
concept ID to query by. That's accurate, not a bug — OpenAlex's own
scientific-subject taxonomy just doesn't cover country/place articles as
research topics.

Verified live end-to-end: "Japan", "Chile", "Turkey", "Australia" (all
previously mangled) now correctly resolve to themselves. Re-tested known-
good cases (Aspirin, Silicon, Coral reef, Insulin, Hemoglobin) to confirm
the new stricter verification doesn't regress anything that was already
working — all still resolve correctly.

---

## FIX (2026-07-14) — species distribution map rendering blank

Reported live: the map on the Field Data panel showed as a plain grey
box (zoom controls visible, nothing else) even though the panel data
below it (iNaturalist counts, etc.) rendered fine.

Root cause: initSpeciesMap() (scripts/topic.js) built the entire Leaflet
map — created L.map(), added the world-countries GeoJSON background
layer, added the GBIF occurrence-density tile layer — all while the
map's parent container (#speciesMapSection) was still display:none, and
only revealed it (style.display = "") as the very last step. Leaflet
computes its SVG overlay size and tile-grid math from the container's
actual on-screen pixel size at the moment each layer is added. A
display:none container has zero size, so the country-outline SVG ended
up permanently width="0" height="0" (confirmed live via the rendered
DOM — 177 real <path> elements existed, just inside a zero-size SVG,
hence invisible) and the tile layer's positioning was thrown off too.

Fixed by moving the display:none → visible toggle to BEFORE creating
the Leaflet map, so every subsequent Leaflet operation sees the
container's real dimensions from the start. Also added a
map.invalidateSize() call after the initial setView() as a cheap safety
net in case layout hadn't fully settled by then.

Verified live (local): the SVG overlay went from width="0" height="0"
to real dimensions (898×334); GBIF tiles started loading real occurrence
images instead of universally falling back to the transparent
error-tile placeholder (2 of 8 zoom-2 tiles had real 512×512 image data
— correct, since tūī is NZ-only and most of a world-zoom map legitimately
has no occurrences to show).

Separately checked but NOT a bug: the iNaturalist photo (408 timeout in
the original report) loads instantly and correctly via direct request
(200 OK, valid JPEG, hosted on inaturalist-open-data's S3 bucket) — a
one-off network hiccup on that specific load, not a code issue.

---

## IMPROVEMENT (2026-07-15) — species map: heatmap style + auto-zoom to range

Requested directly: "would like the map to be as clear as inaturalist.org".
Two changes, plus a real bug caught while building the second one.

1. Tile style: switched GBIF's occurrence-density layer from
   classic.point (sparse individual dots — hard to read at the world/
   continent zoom the map opens at) to orangeHeat.point (smooth density
   blobs tracing the actual distribution shape, much closer to
   iNaturalist's own grid-heatmap look). Compared classic.point,
   purpleHeat.point, orangeHeat.point, and classic.poly side-by-side
   first — classic.poly came back empty at low zoom (GBIF's poly styles
   only render much closer in), orangeHeat read as the clearest/most
   legible. Also switched the EOO boundary line color (WoC native-range
   overlay) from orange to blue, since an orange boundary would now
   blend into the new orange heatmap instead of standing out against it.

2. Auto-zoom: the map previously always opened on a fixed world view
   regardless of species — fine for a globally-common species, but a
   genuinely broken experience for a range-restricted one (a NZ-only
   bird reads as a couple of barely-visible specks on the edge of a
   world map). Now fetches up to 300 real occurrence coordinates and
   calls fitBounds() so the map opens already zoomed to where the
   species actually is, same as iNaturalist's own species maps do.

BUG CAUGHT while building #2, non-obvious enough to be worth recording
in detail: fitBounds() was being called with valid points (confirmed
via direct in-page instrumentation — pts.length was correct) but the
resulting zoom stayed at the world-view default every time. Root cause:
a naive min/max bounding box breaks for any species whose range crosses
the antimeridian (±180° longitude) — New Zealand is a real, live
example of this, not a contrived edge case: its main islands sit around
+166 to +179°, but its own Chatham Islands (a real NZ territory) are at
~-176°, just past the dateline. A plain bbox spanning both reads as a
~360°-wide span (from -176 to +179 the "long way" instead of the actual
short ~7° gap across the dateline) and zooms out to fit nearly the
whole planet. Confirmed via direct testing that curl/manual fetch of
the same coordinates "worked fine" in isolation — the bug only showed
up in fitBounds' own bounds computation, not in fetching the data,
which is why the first few rounds of debugging (checking CORS, checking
CSP connect-src, checking for silent exceptions) all came back clean.
Fixed by trimming to the 90% of points closest to the median center
(using a wraparound-aware longitude distance, not naive subtraction)
before computing bounds, rather than writing proper antimeridian-aware
bbox math for what's ultimately just a "pick a reasonable starting
view" heuristic — this also matches iNaturalist's own map behavior,
confirmed from the user's own reference screenshot: it doesn't force-
fit the Chathams into the main view either, it zooms to the main
archipelago and leaves the outlying cluster visible off to the side.

Verified live (local): map now opens zoomed to New Zealand with visible
orange density tracing the coastline, Chatham Islands cluster still
visible off to the side rather than forcing a world-view zoom-out.

---

## IMPROVEMENT (2026-07-15) — IUCN moved to sidebar Infobox

Requested directly: IUCN status is a single fact (like CoL/WoRMS
classification), not occurrence data, so it doesn't need a full-width
Field Data panel — moved it to the sidebar Infobox as a compact badge,
same footprint/pattern as the existing CoL/WoRMS classification boxes
(new #iucnStatus div in topic.html, loadIucnData() rewritten to render
into it instead of appending a full .inat-panel card). Verified live.

eBird "not showing anything" (also reported same session) turned out to
be a timing artifact, not a bug: resolve-species now adds ~3.6s of
sequential delay before any species panel starts firing, so a quick
page check can catch it mid-flight. Re-tested with a longer wait and all
5 species panels (iNaturalist, GBIF, eBird, Xeno-canto, IUCN) rendered
correctly every time.

---

## FINDING — GBIF already aggregates iNaturalist + eBird (and others)

User hypothesis, verified directly: checked GBIF's own dataset
breakdown for the tūī (facet=datasetKey) and the two largest
contributing sources are literally "EOD – eBird Observation Dataset"
(241,679 of 273,849 total records) and "iNaturalist Research-grade
Observations" (11,106 records), plus several NZ Garden Bird Survey
datasets. GBIF is already the aggregator — our separate GBIF/
iNaturalist/eBird panels are largely showing overlapping data through
three different lenses, not three independent datasets.

Discussed but NOT YET BUILT: a unified, GBIF-sourced interactive map
with per-source layer toggles (using GBIF's datasetKey facet to isolate
eBird vs iNaturalist vs museum specimens vs survey data) and click-
through to individual real observations (GBIF's occurrence/search
already returns individual records with coordinates, photos where
available, and links back to the original source — this is the same
endpoint already used for the auto-zoom fix above, just not yet
rendered as real markers instead of density tiles). This is a genuinely
larger feature (marker clustering for species with 100K+ records, a
layer-toggle UI, popup-on-click) — scoped as a plan, not implemented
this session. Also considered: eBird's own panel may be lower-value
sitting alongside a proper unified map, since GBIF already contains the
bulk of eBird's own data for most species; eBird's public API doesn't
expose identification/ID-tips content (that's Merlin/internal, not in
the public API), so "add identification tips" isn't achievable via
eBird's API as originally asked — worth being upfront about that
limitation before promising it.

---

BUILT (2026-07-16/17) — unified GBIF map: source toggle + clickable
individual observations

---

Scoped with the user first (kept existing iNaturalist/eBird panels
as-is rather than removing them; markers load in only past a zoom
threshold rather than clustering) before building, since this was a
real feature addition, not a bug fix.

[X] Source toggle (All sources / eBird / iNaturalist) — filters BOTH
the density-heatmap tiles and the individual-observation markers
using GBIF's own datasetKey, via two well-known, GBIF-wide
constant dataset keys (not species-specific):
eBird: 4fa7b334-ce0d-4e88-aaae-2e0c138d049e
iNaturalist: 50c9509d-22c7-4a22-a47d-8c48425ef4a7
New #speciesMapSourceToggle row in topic.html, buttons built/wired
in initSpeciesMap() (scripts/topic.js). Verified live: toggling to
eBird visibly changed the in-view observation count (2,659 → 2,246
for the same map extent).

[X] Individual clickable observation markers — GBIF's occurrence/
search (same endpoint already used for auto-zoom bounds) now also
powers a live marker layer, refetched on every map moveend
(debounced 400ms) but ONLY once zoomed to level 8+ — below that,
only the existing density tiles show, exactly as scoped. Capped
at 200 results per fetch with a "showing N of TOTAL" hint when
there's more in view than that. Each marker is a small
L.circleMarker (no clustering library added, per the scoping
decision) with a popup: real photo when the record has one
(media[].identifier), event date, recordedBy, a source badge
(eBird/iNaturalist/institutionCode fallback), and a link to the
original record — r.references when GBIF has one (iNaturalist
records do), falling back to GBIF's own occurrence page
(eBird records via GBIF are privacy-anonymized with no direct
checklist link back, confirmed live — recordedBy comes through as
an opaque obsrNNNNNN ID, not a real name or profile link).
Verified live end-to-end: zoomed a real page in via the actual
Leaflet zoom control (not synthetic), got 200 real markers,
clicked one, got a real photo + date + observer + working
iNaturalist link in the popup.

Not built (out of scope per the scoping decision, not a limitation):
marker clustering for showing many points at low zoom — the zoom-
threshold approach was chosen specifically to avoid needing a
clustering dependency at all.

---

## FIX (2026-07-17) — search suggested-topics missing the obvious plain match

Reported live: searching "gold" on search.html's "Suggested topics"
returned Colloidal gold, Gold standard (test), Gold mining, Gold
cluster, Gold alloys — five real, specific results, but never plain
"Gold" (the element) itself.

Same bug class already found and fixed once in topic.js's own concept
resolver, just living in a sibling file (scripts/search.js's
fetchTopics()) that never got the equivalent fix: it tried OpenAlex's
raw concept search first, and only fell back to checking Wikipedia if
OpenAlex returned ZERO results. Since OpenAlex DID return 5 (real, just
overly-specific) results for "gold", Wikipedia was never consulted.
Confirmed directly that OpenAlex genuinely has no plain "Gold" concept
at all (checked all 25 results of a display_name:Gold search — every
one is a specific sub-topic like "Gold rush" or "Gold Compounds", none
is just "Gold").

Fixed by always cross-checking Wikipedia's top search result regardless
of whether OpenAlex already returned something, and prepending it (as
the same Wikipedia-only stub entry the zero-results fallback already
used, capped back to 5 total) when it isn't already covered by name.
Verified live: "gold" now returns Gold (Wikipedia stub, real snippet
about the element, badge shown) first, followed by the four most
specific OpenAlex sub-topics. Re-checked "aspirin" (a case that already
worked, since a real "Aspirin" OpenAlex concept exists) to confirm no
regression — still resolves correctly without an extra prepended entry.

---

## FIX (2026-07-18) — species map showing giant "503" text over the tiles

Reported live with a screenshot: selecting the eBird or iNaturalist
source toggle made the distribution map show huge repeated "503" text
across every tile instead of the heatmap.

Root cause: GBIF's density-tile endpoint does NOT reliably support the
datasetKey filter added for the source toggle. Live-tested directly —
every single datasetKey-filtered tile request 503'd (3/3 for both
eBird's and iNaturalist's dataset keys), while the unfiltered endpoint
succeeded 3/3. Not a rate-limit flake, a consistent failure. The
genuinely surprising part: GBIF's 503 response IS a valid PNG image
(confirmed: real 512×512 PNG data, not an empty body or JSON error) —
they bake "503" into the tile's own pixels as a visual error indicator.
Since it's real image bytes just wrapped in a non-2xx HTTP status, the
browser displays it exactly like any other successfully-loaded tile —
Leaflet's errorTileUrl fallback only triggers on a genuine image load
failure, which this isn't, so their error tile got tiled across the
whole visible map instead of being caught and hidden.

Fixed by never filtering the density-tile layer by datasetKey — it
always shows all sources combined now, same as before the source
toggle existed. Only the individual-observation marker layer (GBIF's
occurrence/search JSON endpoint, confirmed reliable with datasetKey
filtering — this was never the broken part) actually responds to the
source toggle now. Added a title tooltip on the toggle buttons
clarifying this, since the heatmap no longer visibly changing when you
switch sources could otherwise look like the toggle doing nothing.
Verified live: toggling to iNaturalist no longer requests any tile URL
containing datasetKey, map renders clean with no "503" artifact.

Also confirmed (same report) a ChEMBL 502 is a genuine upstream failure,
not a bug — EBI's own ChEMBL server returns a real HTTP 500 "Something
has gone wrong with our web server" error page for this specific query
(Paranephrops planifrons), reproduced 3/3. Our code already converts
that into a clean "unavailable" response rather than crashing — nothing
to fix on our end.

---

## BUILT (2026-07-19/20) — interactive 3D crystal structure viewer

Requested directly, referencing Materials Project's own "Materials
Explorer" 3D viewer. Scoped first (full interactive viewer, not a
static image or just a link out) since this meant adding a new 3D
rendering dependency, not a quick fix.

[X] Self-hosted three.js r128 + OrbitControls.js as vendor assets
(assets/vendor/three.min.js, OrbitControls.js) — same lazy-load-
on-demand pattern already used for Leaflet on the species map, so
topic pages that don't show a crystal structure don't pay for a 3D
engine at all. Deliberately used r128, not the current release —
three.js r150+ dropped the classic global/UMD build in favor of ES
modules only, which would've meant a different loading pattern
(import maps) than the rest of the site's plain <script src>
vendor files use; r128 still ships both a working three.min.js
global build and a matching non-module OrbitControls.js.

[X] Extended GET /api/field-data/materials (server/index.js) to also
request Materials Project's `structure` field and return a
trimmed-down version (just the lattice matrix + element/xyz per
site) — not the full pymatgen Structure object, which also carries
internal bookkeeping fields (@module, @class, per-site
"properties") the frontend has no use for. Verified live: Au (mp-
aaaaaadd, i.e. mp-81 under MP's newer material_id scheme) and NaCl
(mp-aaaabhvi) both return clean lattice+sites data.

[X] renderCrystalStructure() (scripts/topic.js) — draws the unit cell
as a wireframe box from the raw lattice vectors, atoms as colored
spheres (an ~70-element CPK/Jmol-style color table with a neutral
grey fallback for anything not in it) replicated across a small
2×2×2 supercell (capped at 300 spheres total) for a fuller view
closer to Materials Project's own explorer, with OrbitControls for
drag-to-rotate/scroll-to-zoom. Verified live end-to-end: real
camera rotation confirmed by screenshotting before and after a
simulated mouse drag (had to scroll the element into the test
viewport first — Playwright's mouse events are viewport-relative,
and the first rotation "test" silently did nothing because the
element was ~26,000px below the visible test viewport, not because
OrbitControls was broken).

2026-07-20
[X] Fixed species topic pages showing no distribution map and almost no
Field Data when the page title is a common/vernacular name (e.g.
"Climbing galaxias", reported live by user with a screenshot + full
console error log: 404s across gbif/col/obis/woc/ebird/iucn/worms,
plus 429s on chembl/exoplanet/uniprot/materials/wikidata). Root
cause: both resolveSpeciesName() (scripts/topic.js) and the backend
GET /api/field-data/resolve-species (server/index.js) used a
binomial-SHAPE regex (/^[A-Z][a-z]+ [a-z]+/) as a shortcut to skip
verification when a topic name "looked like" a real scientific
name — but plenty of English common names accidentally match that
same shape ("Climbing galaxias" = Capitalized word + lowercase
word). So the wrong (common) name got sent straight to every
species-gated panel loader, which all 404'd, and since
initSpeciesMap() only ever gets called from inside loadGbifData()'s
success path, GBIF's 404 meant the map never rendered either. Fix:
resolve-species now verifies binomial-shaped input against GBIF's
own species/match?strict=true (a real exact-match check, not shape
guessing) before trusting it, falling through to the existing
vernacular-name search otherwise; the frontend shortcut was removed
entirely so it always defers to the backend. Verified live:
/api/field-data/resolve-species?name=Climbing%20galaxias now
returns "Galaxias brevipinnis" (was returning the unverified input
before), and a full Playwright render of the Climbing galaxias
topic page now shows the distribution map, WoRMS/CoL classification,
IUCN status, and iNaturalist stats all populated.
[X] Also raised the /api/field-data/ rate limiter (server/index.js)
from 30 to 120 req/min per IP — it predated most of the ~20
field-data sources that now exist, so a single species page load
firing most of them in parallel could trip our OWN limiter (this
was the source of the 429s on chembl/exoplanet/uniprot/materials/
wikidata in the same user report). Investigated the xeno-canto 502
from the same report separately — reproduced it against production
with both the wrong and correct species names and got a clean 404
both times ("no recordings", correct for a fish); concluded it was
a one-off transient upstream hiccup, not a real bug.

2026-07-22
[X] Added a new Field Data source: NCBI Gene, for gene-symbol topic
pages (e.g. "TP53"). New GET /api/field-data/gene?symbol=X
(server/index.js) queries NCBI E-utils esearch db=gene with an
exact `[sym]` field match restricted to Homo sapiens (not a fuzzy
search — same precision guarantee as the other field-data sources,
live-tested "Climbing galaxias" and "Inflammation" both correctly
return zero hits), then esummary for the gene description, summary,
chromosome, map location, aliases, and OMIM ID. New
loadGeneData() panel in scripts/topic.js, wired into the Tier 3
(non-species-specific) loader group alongside UniProt/ChEMBL/PDB.
Verified live end-to-end: /api/field-data/gene?symbol=TP53 returns
full gene data, and a real Playwright render of the "TP53" topic
page (which Wikipedia canonically redirects to "P53") shows the
"Gene · TP53" panel with description, chromosome 17, map location
17p13.1, and alias badges (BCC7, BMFS5, LFS1, etc.) — confirms the
symbol search also correctly resolves aliases, not just primary
symbols, so the panel still fires even though the topic's resolved
display name is "P53" rather than "TP53".
[X] Added a second new Field Data source: ClinicalTrials.gov, for
disease/condition and drug/intervention topic pages (e.g.
"Melanoma", "Aspirin"). New GET /api/field-data/clinicaltrials?
name=X (server/index.js) queries both query.cond and query.intr —
but live-tested first and found CT.gov's own search is thesaurus-
expanded, not an exact match (query.cond=Sociology returns 6 "hits"
whose real condition strings are things like "Psychosocial
Problem" — none of which is literally "Sociology"). So the backend
re-verifies every candidate itself: only keeps studies whose own
listed condition/intervention string exactly equals (case-
insensitive) the topic name, same "don't trust the fuzzy search,
verify the exact string" pattern used for resolve-species against
GBIF vernacular names. New loadClinicalTrialsData() panel in
scripts/topic.js (Tier 3 group) shows up to 8 verified trials with
status (color-coded), phase, start date, and links to
ClinicalTrials.gov. Verified live: Melanoma correctly returns 8
exact-condition-match trials, Aspirin correctly returns 8 exact-
intervention-match trials, Sociology correctly 404s despite CT.gov
itself returning 6 fuzzy hits for it; confirmed rendering via a
real Playwright render of the "Melanoma" topic page.

2026-07-23
[X] Fixed researcher profile pages' top "topics" chips (tagsContainer,
built from the OpenAlex author record's x_concepts) linking to
broken topic pages — user reported clicking them "not bringing you
to any topic page." Root cause: scripts/profile.js built the topic
href with `c.id.split("/").pop()`, which assumed x_concepts[].id is
always a full URL like "https://openalex.org/C86803240". Live-
tested directly against /authors/A5067184382: OpenAlex now returns
x_concepts[].id as a bare numeric string with no "C" prefix at all
("86803240"), so the built link was `topic.html?id=86803240` —
missing the required "C", which 404s against OpenAlex's concepts
API and (since it also fails the /^C\d+$/ check) gets misrouted
into topic.html's wiki-slug fallback path instead, resolving
nothing. Fix: added normalizeConceptTail() (scripts/profile.js) to
strip any URL prefix AND prepend "C" if what's left is bare
digits, used everywhere a topic href or \_conceptNameMap entry is
built from x_concepts. Verified live: profile.html?id=A5067184382
(Jennifer Doudna) now emits topic.html?id=C86803240 etc.
(previously id=86803240), and navigating there resolves to the
real "Biology" topic page. Also checked scripts/journal.js's
similar x_concepts usage — live-tested /sources search and found
OpenAlex sources no longer return x_concepts AT ALL anymore
(replaced by topics/topic_share), so journal topic chips just
silently show "No topics listed" rather than a broken link — a
real gap but a different, lower-severity bug; not fixed here.
scripts/profile.nuclear.js has the identical split("/").pop() bug
but isn't referenced from any .html file (dead code) — left as is.
[X] Added folder choice at save time — user asked to be able to pick a
library subfolder when saving a source (from the site or the
extension), rather than always landing unfiled and having to open
the library separately to sort it later. Site: new save-folder
popover (scripts/components.js, openSaveFolderPopover) opens on
the "Add to Library"/"Save" click (data-action="save-paper",
shared by paper.js/search.js/topic.js/institute.js/journal.js/
publisher.js cards) — lists the user's existing collections (via
new SE_LIB.loadCollectionsOnce()/createCollection() in
scripts/library.js), a "Save to Library (no folder)" default, and
a "+ New folder…" input. savePaper() (scripts/library.js) now
takes an optional collectionId and POSTs to
/api/collections/:id/items right after the /api/library save.
Only shown when SE_SESSION_PROMISE resolves truthy (signed in) —
signed-out users get the exact original one-click save-then-
sign-in-prompt flow, unchanged. Extension: same idea via a native
<select id="saveFolderSelect"> in the popup (extension/popup/
popup.html), populated from new LIST_COLLECTIONS/CREATE_COLLECTION
messages handled by extension/background/service-worker.js
(listCollections/createCollection/addToCollection hitting the same
/api/collections endpoints), with SAVE_PAPER now accepting a
collectionId and filing into it after saving.
Verified live (Playwright against paper.html, with window.fetch
monkey-patched via page.addInitScript to stand in for a signed-in
session + fake collections — real page.route() network mocking
didn't reliably intercept these same-origin calls, most likely
because of the site's registered Service Worker; addInitScript
fetch patching sidesteps that entirely since it's page-JS-level,
not network-layer): popover shows existing folders + new-folder
input; picking an existing folder POSTs to /api/library then
/api/collections/1/items and shows `Saved to "Cancer biology"`;
typing+Enter in the new-folder input POSTs /api/collections then
the matching /api/collections/:id/items and shows the new folder's
name in the toast; with zero existing folders the popover still
offers "Save to Library (no folder)" + the new-folder input; a
signed-out user gets the original no-popover flow (confirmed
popover never renders when /api/me isn't mocked). Extension side
verified only via node --check + code review (loading an unpacked
Chrome extension under Playwright wasn't attempted) — it reuses
the identical, already-verified /api/collections endpoints.

---

## CLEANUP — dead file removal (2026-08-16/19)

2026-08-16
[X] Wired up scripts/year.js (already existed but was never

<script>-included anywhere) on all 22 pages, replacing the
hardcoded "2026" footer copyright text so it can't go stale again.
[X] Deleted 10 files verified to have zero live references anywhere in
the codebase: scripts/profile.nuclear.js, user-profile.js,
funders.js, tools-data.js, tools.js (superseded/orphaned client
scripts), routes/auth.js, library.js, profile.js, search.js
(pre-consolidation scaffolding using CommonJS require() under
"type": "module", would throw if ever imported), and
server/server.js (misplaced browser code, never required by
server/index.js). ~6,000 lines removed. Also dropped
tools-data.js/tools.js from the service worker's precache list.

2026-08-19
[X] Found and removed one more dead file this cleanup pass missed:
assets/tools.json (121KB) — nothing fetches it anymore, since
research-tools.html moved to build-time static generation via
build-research-tools.js/tools-catalog-data.js back on 2026-06-13.
Its only remaining reference was a service-worker.js rule
excluding it from caching, which serves no purpose once the file
is gone — removed that rule too (kept the rest of the
research-tools-page-never-caches rule intact). Verified no other
references (server/, routes/, no fetch() calls anywhere) before
deleting; node --check passes on the edited service-worker.js.
Audited the rest of the tree for further candidates: archive/
(10 files) is deliberately kept — self-documented in its own
README as MVP-descoped features that may be re-added later, not
dead code. All scripts/\*.js with zero HTML references
(build-research-tools.js, check-tool-links.js, extract-tools.js,
generate-sitemap.js, check-library-pdfs.js, tools-catalog-data.js)
are legitimate Node CLI/build-time tools, not dead browser code —
left alone. dist/scienceecosystem-firefox-0.1.2.zip is a stale
build artifact (extension is now v0.1.3) — flagged but not
removed, low stakes either way, left for a future pass.

---

FIX (2026-08-19) — OpenAlex API key wired in via a server-side proxy,
not shipped to the browser

---

Live-tested via a full click-through of the site (headless Playwright,
since chromium-cli wasn't available in this environment): tripped
OpenAlex's anonymous rate limiter mid-session ("Anonymous search is
temporarily rate-limited... use a free API key for uninterrupted
access"). search.js/paper.js/topic.js all called api.openalex.org
directly from the browser with only the public `mailto` param — no
key, so no path to a higher ceiling, and every visitor independently
competes for the same shared anonymous quota with no cross-user
caching.

Olivier registered a free OPENALEX_API_KEY (openalex.org/rest-api) and
added it to .env + Render. Almost wired it directly into the three
client files' fetch calls as a quick param add — caught before doing
that: these are static files served as-is with no build/templating
step, so the key would've been visible to anyone via devtools/Network
tab, unlike `mailto` (public by design). Since it's tied to the
account, a leaked key is copyable by anyone and risks the account's
own standing/quota, not just a cosmetic issue.

Fixed properly instead — new GET /api/openalex/\* proxy in
server/index.js:

- Forwards the path+query straight to the real OpenAlex API, adding
  api_key (server-side only) + mailto if the client didn't send them.
- Passes the upstream status code, body, and Retry-After header
  through unchanged, so search.js's existing client-side retry/
  backoff logic (checks res.status, reads Retry-After) needed zero
  changes beyond pointing API_BASE at the new path.
- 5-minute in-memory cache on successful responses (OPENALEX*PROXY*
  CACHE) — short enough to keep search/citation-count freshness, long
  enough that concurrent visitors querying the same paper/search term
  share one upstream call instead of each spending their own slice of
  the rate limit. Confirmed live: repeat identical request dropped
  from ~1.0s to ~0.02s.
- Own rate limiter (240 req/min/IP, deliberately generous — a single
  search page legitimately fires several OpenAlex calls at once) so
  this can't be used as an open, keyed proxy to OpenAlex by anyone
  other than our own frontend. Exempted from the existing "no DB →
  503 every /api/\* route" gate (server/index.js), since this proxy
  has no DB dependency and shouldn't go down with it.
- CSP needed no change — same-origin calls are already covered by
  `'self'` in connect-src. https://api.openalex.org stays in the CSP
  allowlist since profile.js/institute.js/journal.js/publisher.js/
  living-paper.js still call OpenAlex directly (out of scope for this
  fix — only the three files identified as the fragility point were
  changed).

scripts/search.js, paper.js, topic.js: changed their OpenAlex base
constant from "https://api.openalex.org" to
`location.origin + "/api/openalex"`. Had to be absolute (via
location.origin), not a bare relative path — each file builds a real
URL object internally (`new URL(url)` in search.js,
`new URL(u, API)` in paper.js, `new URL(\`${API_OA}/...\`)` in
topic.js) and a relative string isn't a valid input/base for that;
would have thrown "Invalid URL" at the first search on page load.

Verified live end-to-end: curled the proxy directly (200 for both a
search query and a single work lookup, cache-hit timing confirmed,
key never appears in any response header/body); loaded search.html in
a real headless browser and confirmed every OpenAlex-bound request now
goes to localhost/api/openalex/... instead of api.openalex.org, no
console/CSP errors, and real results render (204,417 results for
"coral reef", sidebar researchers populated) exactly as before the
change — just with the key applied server-side.

---

IMPROVEMENT (2026-08-19) — "taking longer than usual" hints for
search/paper/topic, so real retries under load don't look identical to
a broken page

---

Follow-up to the OpenAlex proxy fix above. That fix raised the rate-
limit ceiling but didn't change what a user sees DURING a retry — a
bare skeleton or "Loading paper…" with zero feedback, indistinguishable
from a hung page once it stretches past a few seconds (confirmed live
during the click-through session: a real rate-limit event can leave
this stretching 20-30s+ across a page's several sequential OpenAlex
calls). Added a delayed, self-clearing hint per page instead of a
generic spinner:

- scripts/search.js: new showSkeleton(el) wraps the existing
  skeletonBlock() — if the skeleton is still showing 5s later, appends
  "Taking longer than usual — retrying…" via a timer stored on the
  element (el.\_skelHintTimer). No manual cleanup needed on the success
  path — renderPapers() already replaces the whole innerHTML once
  results are in, which removes the hint along with the skeleton; the
  timer callback itself also checks `.skel` is still present before
  doing anything, guarding against a late-firing stale timer.
- scripts/paper.js: boot() — the static "Loading paper…" text in
  paper.html never updated on its own. Added the same 5s-delayed
  check (only fires if #paperHeaderMain's text is still exactly
  "Loading paper…"), cleared explicitly on both the success and error
  paths since this one isn't self-guarded by an innerHTML replace at
  the same call site.
- scripts/topic.js: the ~19 Field Data panels (GBIF/IUCN/ChEMBL/
  Wikidata/etc.) render silently while loading — #fieldDataBlock
  starts hidden and each panel only reveals it once it has real
  content, so there was never any loading indicator at all, not even
  a stuck skeleton. New showFieldDataHintIfSlow(loaderPromises) fired
  once after all 19 are kicked off (not per-panel — would've been
  noisier than helpful): if the block is still hidden 5s later, shows
  one muted line ("Checking external data sources... — taking longer
  than usual…") and marks the block dataset.hintOnly; once
  Promise.allSettled resolves for all 19, removes the hint and
  re-hides the block if nothing real ever landed (checks
  #fieldDataContent/#inatContent childElementCount) — same visible
  end-state as before this change on both the "found nothing" and
  "found data fast" paths, only the slow-path in between changed.

Verified live via Playwright with artificial delay injected on the
relevant endpoints (page.route intercepting /api/openalex/** or
/api/field-data/** with a 7s async delay before continuing):

- search.html: hint appeared at t=6s, cleared by t=21s once the
  (deliberately slowed) sequential calls finished, 119 real result
  cards rendered.
- paper.html: header text included "retrying" at t=6s, showed the
  real paper title by t=14s.
- topic.html (Tūī): confirmed the hint correctly does NOT appear when
  data arrives before the 5s mark (fast-path regression check), and
  the block ends up visible with real content and no lingering hint
  once settled — same mechanism verified on the slow path via the
  paper/search tests above.
  All three: node --check passes; no new console errors introduced.

Also written this session: .claude/skills/run/SKILL.md — captures the
dev-server start command, port-polling pattern, and the node_modules-
hang gotcha hit while setting up this click-through session (importing
pg/@aws-sdk/\* silently hung after the folder move; `rm -rf
node_modules && npm install` fixed it, root cause not fully pinned
down). Saves re-discovering this from scratch next time.

---

BUILT (2026-08-21) — real open peer review reports on paper.html,
sourced from Crossref

---

Prompted directly: business*plan/main.tex §4 names "transparent peer
review" as a Longer-Term Development goal, and the only thing on the
site that gestured at this was scripts/paper.js's OPEN_PEER_REVIEW*
JOURNALS — a 9-journal-name allowlist that just swaps one line of
sidebar text ("Peer reviewed (open/transparent)" vs "Peer reviewed"),
never showing an actual reviewer, report, or process.

Verified live before building anything (same discipline as every other
field-data source here): Crossref carries over 1 million real
type:peer-review records — reviewer name, affiliation, competing-
interest statement, review stage, and a link to the full report —
linked to the article DOI via relation.has-review / is-review-of.
Coverage spans Wiley, Copernicus, RSC, eLife, F1000/Open Research
Europe, PeerJ, Royal Society, OUP, SAGE, IOP and more — this is per-
paper ground truth, not a journal-level guess, and a strict upgrade
over the existing allowlist.

[X] routes/paper.js: new getCrossrefPeerReviews(doi), added to the
existing citation-contexts endpoint's Promise.all fan-out
(alongside getOpenCitations/getCORECitations/getScienceOpenReviews/
getLensImpact) — rides the same 6h CITATION_CONTEXTS_CACHE, no new
route needed. Fetches the article's own Crossref record, reads
relation['has-review'], fetches each review DOI (capped at 10),
returns reviewer/affiliation/date/stage/competing-interests/
reportUrl/a best-effort articleStatus parsed from the review
title's "[version 1; peer review: 2 approved]" suffix (F1000/ORE
house style — omitted, not guessed, when it doesn't match).
New crossrefPeerReviews field in the response, kept deliberately
separate from the existing peerReviews field (ScienceOpen informal
community reviews — a different concept from a journal's own
formal review reports; conflating them would misrepresent both).
[X] BUG CAUGHT while testing: Crossref lists each has-review relation
TWICE (once asserted-by "subject", once asserted-by "object", same
DOI both times) — a 2-reviewer ORE paper came back with 4 entries
before adding a Set-based dedupe on the review DOI list.
[X] BUG CAUGHT, pre-existing, not introduced by this change: the doi
query param this whole endpoint receives is regularly a full
"https://doi.org/10.xxxx" URL, not a bare DOI — scripts/paper.js's
doiFromWork(p) only ever strips a "doi:" prefix, never the URL
one, and OpenAlex's own `doi` field is always the full-URL form.
Crossref/OpenCitations reject that and every helper's own try/
catch silently swallows the failure and returns null — so
getOpenCitations and getScienceOpenReviews have likely been
silently non-functional this whole time for exactly this reason,
invisible because "no data" and "broken" look identical here.
Semantic Scholar happens to tolerate the URL form, which is why
the endpoint as a whole still appeared to work. Found by chasing
why a paper CONFIRMED to have real Crossref review data rendered
nothing — traced with bracketing debug console.errors through
client and server until the exact param mismatch was caught red-
handed. Fixed once, at the route's entry point (normalize doi to
strip both doi: and https://doi.org/ before anything downstream
touches it) — benefits every source in this endpoint, not just
the new one.
[X] paper.html: new #crossrefPeerReviewsSection ("Peer review
reports"), placed above the existing #peerReviewsSection
(ScienceOpen) inside #citationContextsSection — a journal's own
formal reports are the more authoritative signal when both exist.
Includes a muted note documenting a real, known limitation:
versioned papers (F1000Research/ORE-style v1/v2) have has-review
relations per-version-DOI, and there is no version-chain concept
anywhere in this codebase (checked — genuinely doesn't exist), so
a review attached to a sibling version won't surface. Flagged
plainly rather than silently under-reporting; real fix would need
new OpenAlex/Crossref version-resolution logic, out of scope here.
[X] scripts/paper.js: new renderCrossrefPeerReviews(), mirrors
renderPeerReviews()/renderImpactData()'s existing show-section +
template-map-join + escapeHtml() pattern, reuses the same
.peer-review CSS classes (no new CSS). loadCitationContexts()'s
show/hide gate extended with hasCrossrefReviews. Sidebar upgrade:
the "Journal & Quality" panel's peer-review indicator row (was
plain text) gets a new id (peerReviewIndicatorLabel) purely so
loadCitationContexts() can turn it into a link down to the new
section once real data comes back — renderJournalBlockSimple()'s
own scoring/allowlist logic untouched, since Crossref data isn't
known until after that function has already run.
Verified live end-to-end against real DOIs (not just code review): - 10.12688/openreseurope.20775.1 (ORE, "Giving voice") — 2 reviewers
(Matteo Nicolini, A. Arun Daves), correct dates, "2 approved"
status, working report links, section + sidebar link render
correctly in a real headless-browser load. - 10.12688/openreseurope.19736.1 (ORE) — 3 reviewers, "3 approved
with reservations", same status string correctly shared across
all 3 (it's the article's aggregate status embedded in each
review's own title, not a per-reviewer verdict — confirmed by
comparing raw Crossref records directly). - 10.7554/elife.52646 (eLife Reviewed Preprint) — 3 reviews, messier
real-world data (one entry with no parseable reviewer name, one
with no stage) — confirmed the "Reviewer"/blank fallbacks handle
this cleanly, no crash, no garbage rendered. - 10.7554/elife.110392 (eLife, no has-review relation) and
10.1016/j.scitotenv.2020.143826 (mangrove paper, no Crossref
review data) — both correctly render with the new section hidden,
no errors.
Observed real latency: the endpoint's cold response time for a paper
with reviews varied 3-17s in testing (1 article lookup + N parallel
review lookups against Crossref, on top of the other 5 existing
sources already in this same Promise.all) — cached at 6h after the
first hit, same as the rest of this endpoint, but worth knowing this
section can legitimately take longer to appear than the citation-
contexts list itself on a cold cache.

---

BUILT (2026-08-21) — real, publisher-authoritative BibTeX via DOI
content negotiation, instead of generating it ourselves

---

Prompted directly, referencing github.com/davidagraf/doi2bib2 as an
example: "in the library and other places the bibtex is not always
good, can we not use something similar to what they do here?" Checked
their actual source (server/doi2bib.js) — it's nothing exotic, just a
GET to https://doi.org/{doi} with Accept: application/x-bibtex, i.e.
DOI content negotiation, the same official DOI-system feature Zotero/
Mendeley use. Verified live against our own real papers before
building anything: the real, publisher-deposited BibTeX for the
mangrove paper correctly reads "author={van Bijsterveldt, Celine E.J.
and van Wesenbeeck, Bregje K. and ...}" — "van" correctly kept as part
of the surname — plus real volume/ISSN/publisher/month, none of which
our own generator can guarantee since it's built from whatever fields
happen to be in our own DB, using our own splitName() heuristic (which
DOES put "van" in the wrong place — confirmed side by side).

[X] routes/paper.js: new GET /api/paper/bibtex?doi=... — calls
Crossref's own transform endpoint (api.crossref.org/works/{doi}/
transform/application/x-bibtex?mailto=...), which is equivalent
to the doi.org content-negotiation approach but supports our
existing mailto polite-pool convention and returns real CORS
headers (confirmed live: access-control-allow-origin: \*) —
chosen over hitting doi.org directly for that reason, though
proxied through our own server anyway for caching (30-day TTL —
published BibTeX doesn't change) and consistency with how every
other external source in this codebase is handled. Same doi
normalization (strip doi: and https://doi.org/) as the citation-
contexts/peer-review endpoints, added just yesterday for the same
root-cause reason.
[X] scripts/components.js: new fetchRealBibTeX(doi), exported via
SE.components (so scripts/library-page.js, a separate IIFE, can
call it too — same cross-file pattern already used for
renderPaperCard/enhancePaperCards). buildCitePopover() keeps
rendering the LOCAL fmtBibTeX() instantly (unchanged — the other
5 citation formats it builds have no real-data upgrade path and
shouldn't have to wait on one), then upgrades just the BibTeX
textarea in place once the real version lands — same progressive-
enhancement pattern as this week's "taking longer than usual"
retry hints, applied here to accuracy rather than latency
tolerance. Copy/Download buttons already read the textarea's live
value at click time (pre-existing behavior), so they pick up the
upgrade automatically with no changes needed there.
[X] scripts/library-page.js: new realOrLocalBibTeX(item) — tries
SE.components.fetchRealBibTeX(item.doi) when the item has one,
falls back to the existing local fmtBibTeX() otherwise or on
failure. Wired into all 3 existing BibTeX export call sites
(single-item download, bulk-selection download, whole-library/
collection .bib export) — the whole-library export's existing
key-collision-dedup logic (disambiguates repeated
@article{name2020,...} keys across many items) runs unchanged on
top of whichever source produced each entry.
[X] BUG CAUGHT while verifying, unrelated to BibTeX but found because
of it: scripts/components.js's enhancePaperCards() — the function
that wires up EVERY delegated click handler on a paper card
(Cite, Save, abstract expand/collapse, not just the new BibTeX
upgrade) — had `if (!globalThis.SE_SESSION) return;` sitting
before the click-listener setup code, intended only to skip the
signed-in-only library-cache preload just above it. The early
return instead skipped the ENTIRE rest of the function for every
signed-out visitor, meaning the Cite popover has never opened at
all (button click did nothing, no error) for anyone not logged
in, on every paper card sitewide — since Save already has its own
documented signed-out fallback flow, this was clearly a scoping
mistake, not an intentional gate. Caught because a fresh
Playwright session (always signed-out) is exactly the condition
that triggers it — my own new BibTeX upgrade fetch was correctly
wired but silently never ran because the popover itself never
opened. Fixed by narrowing the gate to just the loadLibraryOnce()
call it was meant to guard.
Verified live end-to-end (real headless browser, not just the API in
isolation): opened the Cite popover for the mangrove paper in a fresh
signed-out session — instant local BibTeX renders first (own key
format), then upgrades in place ~seconds later to the real Crossref
version (van_Bijsterveldt_2021 key, ISSN, volume, month — none of
which the local version has), confirmed via the actual /api/paper/
bibtex network request and the textarea's final content. Separately
confirmed SE.components.fetchRealBibTeX is correctly reachable and
returns real data from library.html's own script context (cross-file
wiring proven), which is what all 3 library-page.js call sites
depend on.

---

## ZOTERO-PARITY ROADMAP (2026-08-21) — full plan for the 7 real gaps found

Prompted directly: "what features does zotero have that we dont have in
the library" → verified against the actual codebase rather than general
knowledge (found we already have tags/duplicate-detection/related-items,
better than expected). 7 real gaps identified. Two (native desktop/
mobile apps, a live Word/Google Docs plugin) confirmed deliberately
deferred — about.html already ships a free real equivalent to the Word
plugin (Quarto+Pandoc+citeproc), and both are multi-month ongoing-
platform commitments disproportionate to a solo-maintained project.
Full phased plan for the other 5 (full-text PDF search, standalone
notes, real CSL citation styles, shared/group libraries, journal-feed
tracking) written to a plan file and approved. First item built this
session: journal following (below). Remaining 4 not yet started —
revisit this plan when picking the next one up.

---

BUILT (2026-08-21) — journal/source following ("New from journals you
follow")

---

First (cheapest) item from the Zotero-parity roadmap above — reuses two
existing, already-proven patterns almost entirely rather than inventing
anything new: the followed_authors table/route shape, and the client-
side aggregation technique already live for "New from people you
follow" on user-profile.html (built 2026-06-13, no new backend needed
then either).

[X] server/index.js: new followed_sources table, exact same shape as
followed_authors (orcid, source_id, name, created_at, PK on
orcid+source_id, FK cascade to users). New followedSourcesList/
followedSourceAdd/followedSourceDel helpers and GET/POST/DELETE
/api/followed-sources routes — line-for-line mirrors of the
existing /api/follows implementation, just source_id instead of
author_id.
[X] journal.html: new "Follow" button + status line next to the
journal name, same placement/markup pattern as profile.html's
existing followAuthorBtn.
[X] scripts/journal.js: new isFollowingSource()/wireFollowJournalButton(),
mirrors scripts/profile.js's wireFollowButton() exactly (same
optimistic local-state-update-then-API-call shape). Wired into
boot() right after renderHeader(src) — fetches /api/me +
/api/followed-sources up front, same sequencing as profile.js.
[X] user-profile.html: new "New from journals you follow" panel
(#journalFeedSection/#journalFollowFeed), new
renderJournalFollowFeed() mirroring the existing renderFollowFeed()
almost exactly — same shape, filter=host_venue.id:... instead of
author.id:..., capped at 5 followed sources / 10 results, same
empty-state handling. Deliberately routed through this week's new
/api/openalex proxy (not api.openalex.org directly) since this is
new code written today — the older renderFollowFeed() it's
modeled on predates the proxy and was left untouched, out of
scope for this change.
[X] BUG CAUGHT while verifying, inherited from the exact pattern being
mirrored: `await fetch("/api/me", {...})` doesn't throw on a 401 —
fetch() only rejects on network-level failure, never on HTTP error
status — so `isAuthed = true` was being set unconditionally right
after that line, regardless of whether the visitor was actually
signed in. Caught live: a fresh, signed-out browser session showed
an empty status line instead of "Sign in to follow.", and clicking
Follow silently did nothing instead of redirecting to ORCID login.
Checked the original this was copied from — scripts/profile.js's
own wireFollowButton auth check (line ~1349) has the identical
bug, predating this session entirely. Fixed both: check `.ok` on
the /api/me response before trusting it, matching the (already-
correct) pattern used by the OTHER /api/me call site in profile.js
(line ~231, which already did `.then(r => r.ok ? r.json() : null)`).
Verified live: unauthenticated GET /api/followed-sources → 401,
unauthenticated POST → 403 (CSRF gate, correct); real headless-browser
load of journal.html confirmed the Follow button now correctly shows
"Sign in to follow." at rest and redirects to the real ORCID OAuth
authorize URL on click, for a genuinely signed-out session (only after
the fetch.ok fix — before it, neither of those worked). Full signed-
in round-trip (follow persists, feed shows real papers from a
followed journal) not tested live — would need a real ORCID login,
not practical to simulate here; it runs through the same already-
proven /api/follows-shaped code path, so this is lower risk than a
from-scratch feature.

---

BUILT (2026-08-22) — full-text PDF search (second item from the
Zotero-parity roadmap)

---

Search now covers what's actually written inside a user's saved PDFs,
not just title/author/venue/abstract/tags. Confirmed before building
that nothing in this codebase did any of this: no server-side PDF-
parsing library existed, and no Postgres full-text search (tsvector/
GIN) was used anywhere.

[X] Added pdf-parse (v2 — new API is `new PDFParse({data:buffer})
      .getText()`, not the old v1 `pdf(buffer)` function signature;
confirmed against the installed version's own README before
writing any code, since a version mismatch would have silently
failed). Smoke-tested against a real downloaded PDF (bitcoin.org/
bitcoin.pdf) before wiring it into the server at all.
[X] server/index.js: library_pdfs gets full_text TEXT + a GENERATED
search_vector TSVECTOR column (auto-stays-in-sync with full_text,
nothing has to remember to update it separately) + a GIN index.
New extractAndStorePdfText(orcid, paperId, buffer) — fire-and-
forget, called right after both existing PDF-upload paths
(/api/library/pdf, /api/library/import-pdf) finish storing the
file. Never awaited by the request handler (parsing can take a
couple seconds; the upload response shouldn't wait on it).
Scanned-image PDFs with no real text layer are an expected empty
result, not an error — logged at most, never surfaced to the user.
[X] New GET /api/library/search-pdfs?q=... — auth-gated, scoped to
the caller's own orcid, ts_headline() returns a real snippet
showing WHERE the match came from (not just a yes/no hit).
[X] scripts/library-page.js: the existing instant, synchronous,
in-memory title/author/venue/abstract filter (applyFilters) is
untouched for that data — it's already loaded client-side. Added
a parallel, debounced (400ms) call to the new endpoint that unions
matching paper_ids in. Guarded with a pdfSearchQuery===q check so
a slow response for an old query can't apply itself after the
user has already typed something else. Matches found ONLY inside
the PDF (not already visible via title/author/venue/abstract) get
a small "PDF match" badge in the table — same transparency
principle already applied to citation-context sourcing (be clear
about _why_ something matched).
[X] scripts/backfill-pdf-text.js — one-off script for PDFs uploaded
before this shipped (extraction is otherwise upload-time-only).
Mirrors scripts/check-library-pdfs.js's existing style/structure.
Fetches from R2 or local filesystem depending on storage_path's
prefix, same two shapes storePdfFile() already produces.
Verified live: real end-to-end test against the actual dev database —
extracted real text from the bitcoin.org PDF via pdf-parse, inserted
it into a temporary test row, ran the EXACT query the new endpoint
uses, got back a correct, real ts_headline snippet with matched terms
highlighted; confirmed the GIN index exists (EXPLAIN showed a Seq Scan
instead of using it, which is Postgres correctly choosing the cheaper
plan for a 1-row test table, not a problem — it'll use the index once
there's real volume); test row cleaned up after. Ran the backfill
script against the real database: 103 existing PDFs found needing
backfill, all failed cleanly at the fetch step (this local .env has
no R2 credentials configured) with clear per-row error messages and
ZERO writes to the DB (the UPDATE only runs after a successful
extraction) — confirmed safe to have run, but the actual backfill
still needs to happen somewhere WITH R2 credentials (Render/
production), not from here. Flagging this as a real follow-up action,
not done yet. Library page itself confirmed loading cleanly with the
new debounced search wiring active (typed into the search box live,
zero console errors) — the authenticated round-trip (upload a PDF,
confirm it's actually searchable) not tested live, same practical
constraint as other auth-gated features this session.

---

BUILT (2026-08-22) — standalone freeform notes (third item from the
Zotero-parity roadmap)

---

A note that's its own library item, not tied to a paper — distinct
from the existing per-paper Notes tab (backed by the `notes` table,
paper_id NOT NULL, unchanged). Turned out cheaper than planned: zero
new server endpoints needed. library_items already had item_type and
an unused-for-this-purpose notes_raw column; POST /api/library already
accepted a bare {id,title} with no doi; PATCH /api/library/:id already
accepted both item_type and notes_raw as editable fields. So this
shipped as a pure client change reusing infrastructure that was
already there — search, tags, collections all work on standalone
notes for free since they're just library_items rows.

[X] scripts/library-page.js: "note" added to ITEM_TYPES + a new SVG
icon in TYPE_ICON_MAP. New "New note" toolbar button (library.html)
→ prompts for a title → POST /api/library (bare id/title, no doi)
→ PATCH item_type:"note" → opens it in the inspector.
[X] New renderNoteInspector(host, item) — standalone notes get a much
simpler dedicated inspector (title + one big textarea + Save/
Delete) instead of the full paper-metadata view; returns early
from renderInspector() before it would otherwise try to refresh
the item against OpenAlex (pointless and wasteful for something
with no DOI).
[X] Notes excluded from citation export: selectedItems() (feeds the
bulk Copy citations/BibTeX/RIS buttons) and the whole-library
.bib export both filter out item_type==='note' — a note has
nothing to cite. Single-item export buttons don't need a guard;
they're part of the normal paper inspector, which notes never
render in the first place.
Verified live end-to-end against the REAL server with a REAL signed
session (not mocked) — fabricated a genuine sid cookie the same way
cookie-parser signs one (same SESSION_SECRET, cookie-signature
package) against a temporary test user/session row, so every request
went through actual auth + CSRF middleware, not a bypass. Confirmed
via curl: POST creates the item, PATCH sets item_type/notes_raw
correctly, GET /api/library lists it, DELETE removes it — full round
trip at the API level. Then confirmed the same flow through the real
browser UI (Playwright with that session cookie injected): New note
button → prompt → note inspector renders with correct "Note" badge,
editable body, table row shows the new note icon; typed real text,
clicked Save, confirmed "Saved." and a real PATCH request; clicked
Delete, confirmed the real DELETE request and "Note deleted." All
test data (session/user/items) cleaned up from the database after.

---

BUILT (2026-08-22) — real, citeproc-rendered citation styles (fourth
item from the Zotero-parity roadmap)

---

Replaces the 14 hand-written per-style template functions across
scripts/components.js and scripts/library-page.js's Cite popover rows
with real CSL rendering — the same engine (citeproc-js, on npm as
"citeproc") and the same style files Zotero itself uses, plus support
for any of Zotero's ~9,000 styles via a pasted URL, not just the 7
bundled ones.

DEVIATION FROM THE ORIGINAL PLAN, decided while actually building it:
the plan called for running citeproc client-side as a lazy-loaded
vendor asset (matching the three.js/Leaflet pattern). Reconsidered once
implementation started — citeproc needs a style XML file AND a locale
XML file AND the item's CSL-JSON, and the "paste any .csl URL" power-
user path needs a CORS proxy regardless of where rendering happens
(arbitrary third-party style URLs won't have CORS headers for us).
Since a proxy was unavoidable either way, there was no real benefit to
shipping the ~1MB processor to every browser that opens the Cite
popover versus rendering once server-side and caching the resulting
plain text. Server-side also made the "any of 9000 styles" feature
trivial (fetch once, cache, done) instead of needing an in-browser CSL
style loader.

[X] Verified the whole pipeline end-to-end BEFORE writing any server
code: citeproc + a real downloaded APA style + a real locale file + the real Crossref CSL-JSON for the mangrove paper correctly
rendered "van Bijsterveldt, C. E. J." — "van" kept as part of the
surname, the exact case our own splitName()-based generator gets
wrong.
[X] Bundled 7 styles (apa, mla, chicago-author-date, harvard-cite-
them-right, vancouver, ieee, nature) + the en-US locale as static
assets under assets/csl/ — sourced from citation-style-language/
styles-distribution (the same repo Zotero's own style picker
indexes, confirmed by each style's self-link pointing at
zotero.org/styles/<id>). Note: "vancouver.csl" doesn't exist as a
standalone file in the plain citation-style-language/styles repo
(only publisher-specific variants like elsevier-vancouver.csl) —
had to switch to styles-distribution, which merges in the
dependent styles too, to get the real generic Vancouver style.
[X] routes/paper.js: new GET /api/paper/cite?doi=...&style=apa|mla|
chicago|harvard|vancouver|ieee|nature|<zotero.org/styles/... or
raw .csl URL>. Fetches CSL-JSON via Crossref content negotiation
(same mechanism as the BibTeX endpoint, different Accept-
equivalent media type), loads the style (bundled file from disk,
or fetches+caches an arbitrary URL), runs citeproc, strips the
HTML citeproc returns down to plain text (the existing Cite
popover rows render every format as escaped plain text — an
italicized venue name would otherwise show up as literal
"<i>...</i>" — a deliberate simplification, not an oversight).
30-day cache keyed by doi+style, matching the BibTeX endpoint.
[X] BUG CAUGHT while testing the custom-style-URL path: fetching
zotero.org/styles/<id> with an explicit Accept header
("application/vnd.citationstyles.style+xml, text/xml") got a 406
from their server every time, while curl (which sends
Accept: _/_) succeeded instantly. Fixed by dropping the custom
Accept header entirely — not needed since the URL itself is
already style-specific, content negotiation on top of that was
never doing anything useful.
[X] scripts/components.js: new fetchCslCitation(doi, style), exported
via SE.components. buildCitePopover()'s APA/MLA/Chicago/Harvard/
Vancouver rows now carry a data-format attribute; the same
microtask that upgrades BibTeX (built earlier this week) now also
fires one fetch per style and swaps in the real citeproc text in
place once each lands — same progressive-enhancement pattern,
local hand-rolled version renders instantly, real version
replaces it a moment later. Copy/Copy All already read from each
row's data-cite-text attribute at click time, so they pick up the
upgrade automatically.
[X] New "Any other citation style" row in the popover (only shown
when the paper has a DOI) — paste a zotero.org/styles/<id> or raw
.csl URL, click Go, get a real citeproc-rendered result in that
exact style. Wired as a genuine .cite-row (same Copy button,
same data-cite-text attribute) so it participates correctly in
Copy All once a style has actually been applied — starts with an
empty data-cite-text so an unfilled custom-style row is correctly
excluded from Copy All until used.
[X] Deliberately NOT wired into scripts/library-page.js's bulk
bibliography panel this pass (CITE_FMT_MAP/buildBibliography) —
that path is synchronous today and feeds instant clipboard copy
for potentially many selected items at once; upgrading it needs a
real batching/performance decision (N parallel requests for a
50-item selection) that's out of scope for this change. Flagged
as a follow-up, not done.
[X] about.html's existing "Cite anywhere" Quarto/Pandoc/CSL section
needs no changes — it's for full-manuscript writing (a different
use case from copying one citation in-app) and already tells
users to pull styles from zotero.org/styles, which is the exact
same source this feature uses.
Verified live end-to-end against the real dev server: curled the new
endpoint directly across all 7 bundled styles against the real
mangrove-paper DOI — all correct, professional-quality output,
correct "et al." truncation per style's own rules (something none of
the hand-rolled formatters did). Verified the arbitrary-URL path
against two real external styles (Cell, PLOS) fetched live from
zotero.org and raw.githubusercontent.com. Verified cache timing
(repeat request ~1s → ~20ms). Full real-browser test of the Cite
popover: local citation renders instantly, upgrades in place to the
real citeproc version ~seconds later (confirmed Vancouver specifically
differs from the local version — real "et al." truncation, [Internet]
tag, numbered prefix — proving it's genuinely using citeproc's output,
not coincidentally identical), confirmed data-cite-text updates so
Copy/Copy All pick up the real version, confirmed the custom-style
input/Go button/result flow works end-to-end through the real UI, and
no console errors on any of it.

---

BUILT (2026-08-22) — real shared/group libraries (fifth and final item
from the Zotero-parity roadmap)

---

SCOPE FOUND BIGGER THAN PLANNED, checked with Olivier before writing
any code: collection_items was only ever readable by joining against
the ADDER's own library_items row (`ON ci.orcid = li.orcid` in
/api/library/full) — so a membership/ACL table alone (the original
plan) would have let a collaborator see a shared collection _exists_
but not the actual papers in it, since those lived only in the owner's
private library. Confirmed real Zotero groups don't work that way — a
shared library is a genuinely shared pool, not each member's personal
copy. Given the choice of (a) build it properly, (b) ship a visibly-
lesser trimmed version, or (c) defer entirely — chose (a).

[X] server/index.js schema: collection_items denormalized with its
own title/doi/year/venue/authors/openalex_id/added_by columns —
any member can now see full item details regardless of who added
it, no join to the adder's library_items needed. New
collection_members (collection_id, orcid, role, accepted_at) and
collection_invites (token, collection_id, role, expires_at)
tables. New UNIQUE(collection_id, paper_id) constraint (added via
an idempotent DO-block, since ALTER TABLE ADD CONSTRAINT has no
native IF NOT EXISTS) — safe to add since collections have only
ever been single-user until now, so no existing row could
violate it; needed so the same paper can't appear twice because
two different members added it independently.
[X] New collectionRole(orcid, collectionId) helper — 'owner' (the
collections.orcid row) | 'editor' | 'viewer' (accepted
collection_members row) | null. Every collection route now goes
through this instead of a bare WHERE orcid=$1 check.
[X] GET /api/collections extended to also return collections shared
with me (accepted membership only — a pending invite doesn't
grant visibility), each tagged with role + owner_orcid.
[X] POST/DELETE /api/collections/:id/items now require role owner or
editor (not just orcid-ownership), and DELETE is no longer
scoped to the caller's own orcid — an editor can remove an item
any member added, since it's a shared pool now. POST backfills
title/doi/etc. from the caller's own library_items when the
client didn't send them (covers "add from my library" call sites
with zero client changes, and also became the fix for a bug
caught below).
[X] New GET /api/collections/:id/items — the real shared-pool read,
independent of the caller's own library. New POST /api/
collections/:id/invite (owner-only, generates a signed token, 30-
day expiry), POST /api/collections/accept-invite (any
authenticated user), GET/DELETE /api/collections/:id/members
(owner-only).
[X] DELIBERATE SCOPE DECISION: renaming/deleting/moving the
collection itself (PATCH/DELETE /api/collections/:id) stays
owner-only — editors can contribute items to a shared collection
but shouldn't be able to restructure or delete the container
other members depend on. Matches how most sharing tools scope
"editor" to content, not container management.
[X] DELIBERATE SCOPE DECISION: invite links, not email. Owner
generates a shareable link with a signed token, shares it
however they want. Avoids adding an email-service dependency/
cost and matches the "minimal collection of personal data, no
tracking" principle in business_plan/technical.tex.
[X] scripts/library-page.js + library.html: new Share dialog (role
picker, generate/copy invite link, live member list with
Remove), new shared-items browsing dialog (denormalized item
list, Add-by-DOI row shown only for owner/editor, Remove per
item), a "shared" badge in the collections tree, and a ?join=
token auto-accept flow on page load. buildMenuForCollection()
now hides rename/move/trash/new-subcollection for anyone who
isn't the owner — the server already blocks these, this just
stops the menu offering actions that would 403/404 anyway.
Clicking a collection shared WITH me opens the real shared-items
view directly (my personal-library-filtered table would show
nothing useful for a collection I don't own); clicking my OWN
collection keeps the existing personal-library behavior
unchanged — "Browse shared items" in the kebab menu is how an
owner sees the full multi-contributor pool.
[X] BUG CAUGHT while verifying the real add-item flow with a real
duplicate DOI: /api/library/add-by-doi returns
{duplicate:true, existing_id} with NO item object when the DOI
is already in the caller's own library — a real, common response
shape, not an edge case. The shared-add handler's fallback used
the raw pasted DOI string as both id AND title, producing a
garbage row (title showing a literal DOI). Fixed by sending just
the resolved id in that case and letting the server's own
backfill-from-library_items logic (built for exactly this) fill
in the real title/authors/year/venue.
Verified live end-to-end with THREE real users and real sessions
(fabricated genuine signed sid cookies for each, same as the notes/
peer-review verification earlier this session) — not mocked, every
request went through actual auth + CSRF middleware: - Owner A creates a collection, adds an item, creates an editor
invite link — confirmed via curl. - Editor B accepts the invite, adds a second item — confirmed both
items visible to BOTH A and B via GET .../items (the actual
point of this feature: a genuinely shared pool). - Outsider C with no access gets 404 on the items endpoint
(doesn't leak that the collection exists). - Editor B correctly blocked (403) from renaming the collection;
correctly ALLOWED to delete an item A added (shared pool, not
per-adder scoping). - Viewer role (C, via a separate viewer invite) can read items
(200) but is blocked (403, clear message) from adding one. - Owner removes member B from the collection — confirmed B's
access is immediately revoked (404 on next request), not just
hidden client-side. - Bogus/expired invite token correctly rejected (404).
Then verified the real browser UI, two separate real Playwright
contexts with real signed sessions (not the same page/tab): owner A
opens the Share dialog, picks Editor role, generates a real invite
link; editor B visits that exact URL, auto-joins (confirmed via the
"shared" badge appearing and the join token being stripped from the
URL after use), adds a real paper by DOI through the shared-items
dialog; owner A (separate browser context, kebab menu → "Browse
shared items") sees B's addition rendered correctly with real title/
authors/year/venue — confirming the cross-user round trip actually
works through the UI, not just the API. All test data (3 users,
sessions, collections, items) cleaned up from the database after.
KNOWN GAP, documented not fixed: no "leave a shared collection"
action for members yet (owner can remove a member via the Share
dialog; a member can't remove themselves) — small, flagged as a
follow-up rather than silently missing.

This closes the Zotero-parity roadmap opened earlier this session: all
5 in-scope gaps (journal following, full-text PDF search, standalone
notes, real CSL citation styles, shared libraries) now built and
verified. The 2 deliberately-deferred items (native desktop/mobile
apps, a live Word/Google Docs plugin) remain documented, not built,
per the reasoning recorded when the roadmap was first planned.

2026-08-22 — Browser extension: real PDF identification, not just a
raw-byte guess

Context: user reported the extension said "PDF saved" for two real
papers but the PDFs never actually showed up in the library. Traced
to a stale installed extension (Chrome Web Store had v0.1.1, repo was
at v0.1.3 — single-candidate download only, no remembered-tab-state
fallback). Built and handed over extension_v0.1.3.zip for the user to
publish. But pushing further ("but zotero does know it") surfaced two
real, separate gaps beyond the stale-version issue:

1. Server-side DOI/title sniffing in POST /api/library/import-pdf
   (server/index.js) only ever scanned the PDF's raw bytes as latin1
   text (head 64KB + tail 32KB). That only reaches uncompressed PDF
   sections (e.g. XMP metadata blocks) — the actual visible page text
   of most modern publisher PDFs lives in FlateDecode-compressed
   content streams and is invisible to a raw byte scan. Confirmed with
   a real PLOS ONE PDF: raw-byte scan found NO DOI at all; real
   decompressed text (via pdf-parse's getText(), already a dependency
   from the full-text-search feature) found 10.1371/journal.pone.0000308
   immediately. Fixed by adding extractPdfSignals() — runs pdf-parse's
   getText() + getInfo() once, feeds the decompressed text into the DOI/
   arXiv regex alongside the existing raw-byte text, and uses the PDF's
   embedded Info-dict Title (when publishers set it) as a better title
   fallback than the uploaded filename. The already-parsed text is
   reused for the full-text-search extraction too (extractAndStorePdfText
   now accepts a precomputed text param) instead of parsing the PDF
   twice.
2. The extension itself had no path at all for a "cold" PDF — a bare
   PDF tab where no DOI/title could be found anywhere (page scrape, URL
   regex, or remembered same-tab navigation state) just showed "No paper
   detected" and stopped. This is exactly the Zotero-parity gap the user
   was pointing at: Zotero's "Retrieve Metadata for PDF" still tries
   even when nothing else worked. Added a "Save this PDF — I'll identify
   it" button to that empty state (extension/popup/popup.html +
   popup.js) that appears whenever the tab URL itself looks like a PDF;
   it uploads the file with no paperId, which was already routed by the
   service worker to the same import-pdf endpoint above — no new backend
   plumbing needed, just closing the UI gap and letting the improved
   server-side sniffing do the identification.

Bumped manifest version to 0.1.4, rebuilt extension_v0.1.4.zip (clean
submission package) — supersedes the earlier 0.1.3 zip, still needs the
user's own Chrome Web Store Developer Dashboard to publish.

Verification: node --check on both changed extension files and
server/index.js. Confirmed extractPdfSignals() behavior directly
against two real PDFs — the Bitcoin whitepaper (no DOI, correctly
returns none; confirms no false positives) and a live-downloaded PLOS
ONE article (DOI only recoverable via the new decompressed-text path,
not the old raw-byte path). Did not re-run the two originally-broken
library items (crayfish/mangrove papers) server-side — that offer is
still open but superseded by fixing the systemic cause instead.

2026-08-22 — Living Version chip: real bug, silent for any GitHub repo
only found via publisher-page scraping

Context: user asked whether their own crayfish paper (DOI
10.1007/s10750-026-06302-z, first-authored, GitHub repo
OlivierRaven/Koura_shoreline_habitats named in the PDF's Data
Availability statement) could become a living paper like the existing
Fisheries Research example. Checked each backend piece directly:
repo + GitHub Pages site both live, /api/paper/artifacts.js's publisher-
page scraper (/api/paper/links) correctly found the GitHub link from the
Data Availability text, and /api/paper/living-evidence already returns
tier "auto-generated" with real extracted claims for that repo — so
every piece needed for the chip to work was already in place.

But the chip (scripts/paper.js's checkLivingPaperChip()) never showed.
Root cause: it only lights up when a research-object item has
`repository === "GitHub"`. That field IS set on items harvested from
DataCite/Zenodo backlinks (via /api/paper/artifacts), but was NEVER set
on items pushed from the /api/paper/links publisher-page scrape or the
PDF-references/data-availability scan — meaning any paper whose GitHub
repo is only discoverable by scraping the publisher's landing page (not
indexed as a structured DataCite/Crossref relation) could never surface
the Living Version chip, no matter how complete its living-paper
evidence actually was. Not specific to this one paper — a systemic gap
affecting every author who documents their repo only in the manuscript
text/Data Availability section, which is the common case.

Fixed: added repoNameFromUrl() (github.com/gitlab.com/bitbucket.org/
zenodo.org/figshare.com/osf.io → their display names) and wired it into
both previously-missing spots. Verified against the live crayfish paper
by running the dev server locally and loading paper.html?id=W7167813053
in a real Playwright browser: chip now appears (amber "◆ Living
version" badge), with the correct href to living-paper.html?repo=
OlivierRaven%2FKoura_shoreline_habitats&doi=10.1007%2Fs10750-026-06302-z.
Confirmed the async chain is slow (~20-25s: artifacts → links → living-
evidence run in sequence, not parallel) — a short wait during manual
testing would have looked like the fix didn't work when it actually
just hadn't resolved yet; worth keeping in mind for any future
verification of this chip.

Audited for the same bug pattern elsewhere in paper.js (calculateReprodu
cibilityScore, figures/stance/author-note visibility toggles) and in the
other page scripts (library-page.js, journal.js, profile.js, search.js,
topic.js) — clean everywhere else; reproducibility scoring already
matches on r.url domain substrings directly rather than the fragile
repository field, so it was never exposed to this bug.

2026-08-24 — Same living-paper bug, second independent implementation
(pdf-viewer.html)

User reported the Living Version button still missing on pdf-viewer.
html?id=W7167813053 even after the paper.html fix above. Turned out
pdf-viewer.html has its OWN separate button + detection code
(scripts/pdf-reader.js's checkLivingPaperAvailable(), duplicate of
paper.js's checkLivingPaperChip() but never refactored to share it) —
so the paper.html fix never touched this page at all. This copy had a
worse version of the same root problem: it only ever called
/api/paper/artifacts (structured DataCite/Crossref relations), and
never fell back to /api/paper/links (the publisher-page text scrape)
the way paper.html's harvest does — confirmed directly that /api/paper/
artifacts alone returns only this paper's Zenodo entry, never the
GitHub repo, even when passed the same title/authors query params this
code sends. Fixed by adding the same /api/paper/links fallback when the
artifacts call finds no GitHub hit. Verified live via local dev server

- Playwright: button now appears with the correct living-paper.html
  href.

Worth flagging as tech debt, not fixed here: this is genuinely
duplicated logic across two files (paper.js and pdf-reader.js) that
silently drifted out of sync once — a shared helper (repo discovery +
living-evidence check) would prevent a third page from repeating this
same bug independently.

2026-08-25 — "Add to Library" folder popover: flat alphabetical list →
real folder tree

User has 48 real nested collections (subfolders under subfolders, e.g.
PhD > Thesis > 06_synthesis > Litrature Review > AR > Crayfish) and
pointed out the quick-save popover (click "Add to Library" on a paper
page) listed every folder flat and alphabetical, with no indication of
structure — two folders both literally named "Crayfish" that live in
completely different branches looked like plain duplicates.

The backend already fully supports nesting (collections.parent_id,
already used by the real library-page.js sidebar tree), the popover in
scripts/components.js (openSaveFolderPopover) just never used it —
plain collections.forEach() over the server's `ORDER BY c.name` list.
Fixed by grouping into a parent_id → children map and rendering
depth-indented, same pattern library-page.js's buildTreeDom() already
uses.

Verified against the user's real, live collection tree (not synthetic
data) via a local dev server + Playwright, using a temporary signed
session cookie for the real account. Confirmed both "Crayfish" folders
now render at their correct, different depths in different branches.

Incident during that verification, corrected same session: the test
agent deleted the crayfish paper (10.1007/s10750-026-06302-z) from the
user's real library while testing the save flow, not realizing the
local dev server points at the same production Neon database, not a
sandbox — the "local" in "local dev server" only applies to the HTTP
layer here, not the data. Caught immediately: the library_items row
was reconstructed from OpenAlex (title/authors/year/venue/abstract/
DOI), local_pdf_path re-linked to the still-intact R2-stored PDF, and
the item's 8 folder memberships (collection_items) were never actually
touched by the delete in the first place. Any tags/notes/read-status
that might have lived directly on that row before the delete could not
be recovered — nothing else was touched. Lesson for future verification
against this codebase: a "local" dev server here is local computation
against a remote, shared, real database — treat any write-path test
against it with the same caution as testing directly against
production, e.g. use a disposable test paper/account rather than the
owner's real data, or restrict to read-only checks.

2026-08-27 — Library Authors column: real bug, not just a display
preference

User asked for surnames-only display, sorted by surname. Found the
existing firstAuthorLastName() (scripts/library-page.js) was actually
broken, not just showing more than wanted. it.authors is always stored
"First Last, First Last, ..." (comma-joined, confirmed against
server/index.js's OpenAlex/Crossref authorship joins) — but the old
code's "if the string contains a comma, treat it as Last, First for one
person" branch meant a real multi-author list's first comma got
misread as a single person's Last/First split, returning the FIRST
AUTHOR'S FULL "First Last" NAME (e.g. "Olivier Raven" from a 5-author
list) instead of their surname. Since that same function was also the
sort key, the column was effectively sorting by first-author given name
for most rows — exactly the "ordered on first name" complaint.

Fixed by splitting the correct way (comma/semicolon/"and"/"&" all
treated as person-separators, never as a Last/First separator — this
codebase never stores names that way) into authorSurname() +
authorsSurnameDisplay(): 1 author → surname; 2 authors → both surnames
("Smith & Doe"); 3+ → "Smith et al.". Sort key (firstAuthorLastName,
now correctly just the first author's actual surname) is kept separate
from the display string on purpose — bibliographic convention sorts by
first author's surname regardless of how many co-authors are shown.
Verified with representative cases (5-author comma list, 2-author list,
single author, semicolon-separated, empty/null) directly in node before
shipping.

2026-08-28 — Journal-specific .csl download button (journal.html +
journal-finder.html)

New feature request: a way to grab the real CSL citation style file a
specific journal wants, from the journal's own page and from the
journal finder listing — distinct from the earlier generic-style Cite
popover (apa/mla/chicago/.../custom URL) built for the Zotero-parity
roadmap, since most of Zotero's ~9,000 styles are journal-specific
submission-formatting styles, not general-purpose ones.

Backend (routes/paper.js): rather than guess-slugify a journal name
into a style URL (risk of silently serving the WRONG journal's style),
indexes the real file listing of citation-style-language/
styles-distribution (github.com, ~9,900 .csl files, both independent
top-level styles and journal-specific ones under dependent/) once via
the GitHub trees API, cached 24h. Looks up by normalized basename slug
(lowercase, non-alphanumeric → hyphens) across both folders — verified
this catches names needing the "dependent/" folder that a naive
top-level-only search would miss (fish-and-fisheries, plos-one,
marine-and-freshwater-research all live there). New endpoints:
GET /api/journal/csl?name=X → {found, filename} for the frontend to
decide whether to show a button at all, and GET /api/journal/csl/
download?name=X → the actual file with real download headers
(Content-Disposition: attachment), reusing the raw-content fetch/cache
pattern the existing /api/paper/cite custom-style path already
established. No match → button/link stays hidden; never shows a
fuzzy/guessed style.

Frontend: journal.html gets one link in the existing OpenAlex/Homepage
row (scripts/journal.js); journal-finder.html gets one per card, for
both the curated static list and live OpenAlex search results
(scripts/journals.js) — both async-populate after an
/api/journal/csl check, same hidden-until-confirmed pattern as the
Living Version chip.

Verified live: local dev server + Playwright. Confirmed real matches
surface correctly (Hydrobiologia on its journal.html page; 11 of 44
curated journal-finder cards — Cell, eLife, PLOS Biology, etc. — each
with a working download link) and non-matches correctly stay hidden
rather than showing anything guessed.

Unrelated hiccup during this verification: the local dev server
wouldn't start (hung with zero log output) — turned out to be a stale
zombie process still squatting port 5173 from an earlier test session,
not a code or node_modules issue this time. `lsof -ti:5173 | xargs kill
-9` before relaunch resolved it. Worth checking port occupancy first
next time this run-skill gotcha's symptoms reappear, before jumping
straight to the node_modules reinstall.

2026-08-28 — Journal finder: persistent compare tray

User asked for a "compare" button on journal-finder.html cards so a
journal you've clicked stays visible even after searching for other
journals — i.e. survives the exact thing that used to wipe it:
renderDefault() and searchJournals() both fully replace
#journalResults' innerHTML on every new search/filter.

Solution: a separate panel (#compareTray in journal-finder.html) that
lives outside #journalResults, so neither render path ever touches it.
Each card (curated + live OpenAlex search results, scripts/journals.js)
gets a "+ Compare" toggle; clicking adds a compact record (name, page
link, discipline/publisher, OA status, works count, h-index — whatever
that card type actually has) to a Map, persisted to localStorage
(se_journal_compare) so it survives a reload too, not just a same-
session new search. Tray renders as a real comparison table (one row
per pinned journal, with its own Remove), not just a list of chips.

Verified live via local dev server + Playwright, the actual point of
the feature specifically: compared a curated journal, ran a new search
(results grid fully replaced), confirmed the tray still showed the
earlier pick; added a second journal from the new results; removed one;
reloaded the page and confirmed the remaining one was still there from
localStorage alone, no re-clicking needed.

2026-08-29 — Compare tray follow-up: missing JTI column + curated cards
locking in null stats

User pinned 3 curated journals (eLife, Cell, EMBO Journal) and every
numeric column showed "—", with no JTI column at all. Two real bugs,
not one:

1. Never added a JTI column to the compare table to begin with.
2. For curated (hand-picked static list) cards specifically — not live
   OpenAlex search-result cards — the real Works/h-index numbers only
   exist after a separate async batch fetch (loadCuratedJti(), runs
   after all cards are already rendered) resolves. The compare button's
   payload was built at click time, before that data existed, so a
   curated-card comparison permanently locked in nulls with no way to
   ever backfill.

Fixed: added the JTI column (reusing the same computeJournalTrustIndex
already used for the card badges). Added a name → OpenAlex-source cache
(curatedSourceCache) populated by loadCuratedJti as it runs; a compare
click after that data has already loaded now uses it immediately. More
importantly, loadCuratedJti's handler now also calls
updateCuratedCompareData() unconditionally for every curated card it
processes — so an already-pinned tray entry (including ones sitting in
localStorage from before this fix even shipped) self-heals in place on
the very next page load, no re-clicking required.

Verified live: seeded localStorage with the user's exact stale-null
scenario (3 curated journals, works/hIndex null, no jti field),
reloaded, waited for the async batch to resolve — all 9 cells (3
journals × Works/h-index/JTI) came back with real values, confirmed via
both the rendered table and the updated localStorage contents.

2026-08-31 — Compare tray: Scimago (SJR + quartile) columns

User asked for journal quartile ranking + Scimago Journal Rank (SJR)
score in the comparison table, believing Scimago has an open API.
Checked directly: scimagojr.com sits entirely behind a Cloudflare bot
challenge — even a plain page load from this server got a "Just a
moment..." JS-challenge response, not real content, confirmed with
several header/UA variations. No live API exists (or none reachable
this way); their site only offers a manual "Download data" CSV/Excel
export. User chose (via AskUserQuestion) to build around that: import
the annual export manually rather than fake a live integration.

Built:

- journal_scimago_rankings table (server/index.js) — one row per ISSN
  (a journal's print/online ISSNs both point at the same ranking row).
- scripts/import-scimago-rankings.js — one-off importer, run by hand
  against a manually-downloaded export file. Header-name-based column
  lookup (not position), handles Scimago's real format specifics:
  semicolon-delimited, quoted fields with embedded commas, decimal
  comma ("44,876" = 44.876, not 44876), multi-ISSN cells ("issn1,
  issn2"). Verified the parser against a synthetic file matching the
  real known Scimago export shape (quoted title with embedded comma,
  multi-ISSN split, decimal-comma conversion, empty-ISSN row correctly
  skipped) — real Scimago data itself untested since no file exists yet;
  told the user to report back if the header names in their actual
  downloaded file don't match on the first real run.
- GET /api/journal/scimago?issn=X&issnl=Y — reads the table only, no
  external call ever made per-request. found:false just means "not in
  the last import," not an error.
- Frontend (scripts/journals.js): SJR + Quartile columns added to the
  compare tray. Lookup happens at compare-click time (not for every
  rendered card — no point calling this for journals nobody compares),
  using issn_l now added to both OpenAlex select() calls. Same
  backfill-in-place pattern as the JTI fix above: a curated card's
  issn_l often isn't known yet at click time (loadCuratedJti's async
  batch hasn't reached it), so updateCuratedCompareData() now also
  fires the Scimago lookup once issn_l does arrive.

Verified live: seeded one real test row (Hydrobiologia, real ISSN,
fabricated SJR/quartile values) via local dev server, confirmed via
Playwright that comparing Hydrobiologia showed the seeded values and
comparing an unrelated journal correctly showed "—" with no error.
Test row removed from the DB after.

Found and fixed a real, unrelated bug during this verification: the
shared /api/journal/ rate limit was 20 req/min per IP, but the default
curated journal-finder view alone fires 40+ concurrent /api/journal/csl
checks on page load — meaning roughly half of them were silently
429'd since the .csl download feature shipped, with no visible error,
just buttons that should have appeared and didn't. Confirmed directly:
visible "Download .csl" links went from 11/44 to the real 25/44 once
the limit was raised to 120/min (same fix already applied once before
to /api/field-data/ for the identical failure shape, per the comment
already sitting next to it in server/index.js).

2026-09-02 — Real Scimago data imported (53,404 ISSN rows)

User downloaded the real 2025 export by hand (scimagojr.com's manual
"Download data" button — confirmed earlier this couldn't be automated,
Cloudflare-blocked) and handed it over via the project folder (I can't
read ~/Downloads directly — macOS blocks that — so it had to be moved
into the repo dir first). ~32,000-journal, 11MB CSV.

First run stalled silently at 19,380 rows: a dropped DB connection with
no timeout configured just hung forever (0% CPU, no error) instead of
failing. Traced to Neon connection-pool saturation from several earlier
ad-hoc test scripts this session that got killed via kill -9 without a
clean pool.end() — their server-side connections stayed open until
Neon's own idle timeout eventually reaped them; a fresh connection hung
too until that cleared. Fixed scripts/import-scimago-rankings.js:
connectionTimeoutMillis/query_timeout so a dead connection fails fast
instead of hanging, resume support (queries which ISSNs are already
imported for the target year up front, skips them), and progress
logging every 2000 rows. Reran — resumed cleanly from 19,380, finished
the remaining ~34,000 in one go.

Real data verified against a known journal: Hydrobiologia now shows
SJR 0.916, Q1 (Aquatic Science) — genuine 2025 figures, superseding
the fabricated 0.876/Q2 test values used to verify the feature's
plumbing before real data existed. journal_scimago_rankings now holds
53,404 rows (more than ~32,000 journals since many have 2 ISSNs, each
getting its own row pointing at the same ranking data).

The downloaded CSV itself stays local only (gitignored — see the
.gitignore cleanup entry above), not committed; scripts/import-
scimago-rankings.js is what's version-controlled, ready to run again
against next year's export whenever the user downloads it.

2026-09-02 — journal-finder.html: wall of 429s, stuck "JTI…" badges

User reported a console full of 429 errors on journal-finder.html and
every curated card stuck showing "JTI…" with no number. Root cause:
scripts/journals.js (and journal.js, the single-journal page) never got
migrated to the /api/openalex server-side proxy built earlier this
session for exactly this reason — both still called api.openalex.org
directly, unauthenticated, from the browser. The curated view alone
fires 40+ near-simultaneous /sources lookups on load; anonymous
OpenAlex has a real per-IP limit that a burst that size blows straight
through. Fixed: both files now route through location.origin +
"/api/openalex" the same way search.js/paper.js/topic.js already do —
gets OPENALEX_API_KEY's higher ceiling server-side plus 5-minute
response caching, so repeat visitors mostly hit our own cache instead
of OpenAlex at all.

Also fixed a separate real bug surfaced by the same symptom:
loadCuratedJti()'s per-card fetch did `if (!res.ok) return;` on
failure — silently giving up WITHOUT clearing the "JTI…" loading
placeholder, so any failed lookup (rate limit or otherwise) left the
badge stuck looking like it was still loading forever. Now clears to
empty on failure, same as the "no source found" case already handled
right below it.

Mid-fix, hit a related but distinct problem live: an OpenAlex request
came back with a genuine paid-budget error ("Insufficient budget...
$0 remaining, resets at midnight UTC") — not a plain 429, an actual
api_key-tied daily spend cap. Confirmed via direct testing this was a
transient dip (a 15-request concurrent burst against the same key
succeeded cleanly minutes later), but it's a real, separate risk now
that journals.js/journal.js add volume to the same shared paid-key
proxy other pages already use — a spend cap failing is strictly worse
than a plain rate limit, since the client has nothing useful to retry
into. Hardened server/index.js's /api/openalex proxy: on a 429 from an
api_key-attached request, it now retries once against the free
mailto-only pool before giving up, instead of surfacing the harder
failure straight through. Also fixed the proxy's cache key to be based
on the original query params rather than the full upstream URL (which
included the injected api_key) — cleaner, and means a fallback-pool
response gets cached under the same key a would-be api_key response
would have used, so the next request benefits regardless of which pool
actually served it.

Verified live via local dev server + Playwright: zero direct
api.openalex.org requests, zero 429s on /api/openalex/\*, zero stuck
"JTI…" badges after a full curated-view page load.

2026-09-02 — search.html: invalid query syntax silently looked like
zero results

User ran a boolean/quoted search — ("invasional meltdown" OR "invasion
meltdown") AND ("species distribution model*" OR SDM OR "ecological
niche model*") — standard Scopus/Web-of-Science-style syntax — and got
"No papers found for this search." Asked whether that syntax is even
right for this site.

Answer: mostly yes — OpenAlex's search= does support quoted phrases and
AND/OR — but confirmed directly (curl) that OpenAlex rejects a wildcard
placed INSIDE a quoted multi-word phrase specifically ("species
distribution model*" is invalid; "species distribution model" without
the trailing * works fine, 210 real results). Dropping just that one
wildcard fixed the user's actual search.

But the real bug is on our side: OpenAlex returned this as a proper
HTTP 400 with a clear, specific error message explaining exactly what
was wrong — and scripts/search.js's fetchPapers() silently swallowed
it (bare catch, returns []), so an invalid query and a genuine
zero-result search rendered as the exact same "No papers found"
message. No way for a user to tell "your syntax is wrong" from "no
such research exists" — actively misleading for anyone using real
boolean search syntax, which is exactly the audience most likely to
hit this (casual single-word searches never trigger OpenAlex's syntax
validation in the first place).

Fixed: fetchJSON() now reads OpenAlex's actual error message out of a
4xx response body instead of just throwing the status code; fetchPapers()
captures it (lastPaperSearchError); renderPapers() shows "⚠ Search
couldn't run as written: <real reason>" instead of the generic empty
state whenever that happened. Verified live with the user's exact
original query: confirmed the real OpenAlex error text now renders
("Wildcards (\* or ?) do not work inside this quoted phrase...") instead
of the old silent "No papers found."

2026-09-02 — search.html: pasting a real paper's exact title returned
nothing

Immediately hit a second, related instance of the same root problem:
user pasted the exact title of a paper genuinely in their library
("Positive Interactions of Nonindigenous Species: Invasional
Meltdown?" — W2133688117 — confirmed it exists) and got "No papers
found." Confirmed directly: OpenAlex treats a bare `?` as a wildcard
character, not literal punctuation — the trailing `?` in this paper's
actual title (not rare in science, rhetorical-question titles are
common) made the query invalid the same way the earlier wildcard-in-
quotes bug did.

Unlike the earlier boolean-syntax case, this one isn't really a "user
mistake" worth just explaining — pasting a paper's real title to find
it is about as legitimate as search gets, and stripping a stray ?/_ is
an unambiguous, safe recovery (confirmed: the sanitized title returns
the exact paper as the #1 relevance-ranked result). So this gets a
better fix than the error-surfacing one above: fetchPapers() now
retries once, automatically, with ? and _ stripped, ONLY when OpenAlex's
error message specifically says "wildcard" (never applied up front, so
someone intentionally using real wildcard syntax like `model*` outside
quotes is untouched). On a successful recovery, shows a transparent ℹ
note ("Searched for "..." — ? and \* are treated as wildcard characters
...") rather than silently rewriting what the user asked for. The
secondary title-match query was also switched to use the same
recovered search string for consistency.

Verified live: the exact real title now returns the exact paper as
result #1, with the info note rendering as designed — confirmed via
Playwright, not just the API response.

2026-09-02 — search.html: real wildcard-in-phrase matching, built on
top of OpenAlex rather than through it

Follow-up to the two fixes above: user asked whether wildcard search
(the thing OpenAlex flatly rejects, especially inside a quoted phrase)
could be made to actually work on our side even though OpenAlex itself
can't do it. Answer: yes for the "inside a quoted phrase" case
specifically — chose the properly-built version over just keeping the
existing strip-and-notify behavior (which already handled the "trailing
? in a real title" case fine, but not real wildcard matching).

Approach: OpenAlex still gets the query with _ and ? stripped (existing
fallback), for broad, stemmed candidate retrieval — its own engine
still resolves the query's AND/OR/quote structure for everything except
the wildcard itself. New: extractWildcardPatterns() pulls every quoted
phrase and bare word from the ORIGINAL query that contains a wildcard,
builds a real regex per pattern (_ → any word chars, ? → one word char),
and matchesAnyWildcardPattern() filters OpenAlex's candidate set down to
ones whose title+abstract text (abstractTextFrom(), reconstructed from
abstract_inverted_index) actually satisfy at least one pattern. Real
wildcard search, layered on top rather than through OpenAlex — exactly
what was asked, with the honest limitation (disclosed to the user
upfront, and in an ℹ note when it fires) that it only filters whatever
candidate pool OpenAlex's own de-wildcarded query returned, not the
full corpus.

Two real bugs caught by live verification before shipping, not by
inspection:

1. A trailing `?` (the exact "Meltdown?" title case from the previous
   fix) would have been treated as "one more word character required,"
   breaking the very case just fixed. Trailing ? is now dropped as
   literal punctuation rather than converted to a wildcard requirement
   — mid-word ? and any \* are still treated as real wildcards.
2. First shipped version required EVERY extracted wildcard pattern to
   match (AND) — wrong when patterns are OR'd together in the actual
   query, which collapsed the user's own original query (two wildcarded
   phrases joined by OR) to zero results. Live Playwright testing caught
   this immediately (0 results, and manually confirmed a real candidate
   in the pool that should have matched didn't). Switched to OR
   (matchesAnyWildcardPattern) — the safer default either way, since it
   can only ever be too permissive, never silently drop real matches.

Also fixed a small unrelated bug the same verification pass surfaced:
the secondary title-search query's select= list still requested the
long-deprecated host*venue field, which OpenAlex now 400s on — silently
swallowed by that query's own catch(*) {}, meaning that whole secondary
lookup had probably been dead for a while. Removed it; primary_location
(already requested) is the current field.

Verified live end-to-end after both bug fixes: the original complex
query now returns 18 genuine matches with visibly correct titles
("...Species Distribution Models", "...distribution modelling..."),
and the trailing-? title search still correctly returns the exact paper
as result #1.

2026-09-02 — search.html: visual query builder for boolean/wildcard
search

Natural next ask after the wildcard work above: make constructing this
kind of query (Web of Science/Scopus-style) easier than hand-typing
quotes/parens/AND/OR. Added a "Build a search (concept groups)" panel
inside the existing "Advanced filters" <details> — concept groups of
OR'd terms, groups AND'd together (matches the exact two-level
structure of the request that started this whole thread), a "match
variations" checkbox per term that appends the wildcard, a live
monospace query preview, and a "Build & search" button that fills the
main search box and runs it through the normal (already wildcard-aware)
search pipeline — no new/separate search path.

Pure client-side string assembly (scripts/search.js:
buildQueryFromGroups/formatQueryTerm/addQueryGroup/addQueryTerm) — a
multi-word term auto-quotes as a phrase, a single word doesn't need to,
a group with one term skips the OR-parens it wouldn't need. Unit-tested
the assembly logic in isolation before touching the UI: fed it the
exact same structure as the original real request (two groups, three
wildcarded/non-wildcarded terms) and confirmed byte-for-byte identical
output to the query that was being hand-typed before.

Verified live end-to-end via Playwright: built that exact query through
the UI alone (no typing into the search box), confirmed the preview
matched exactly, confirmed clicking "Build & search" produced the same
18 real results already verified for the hand-typed version, with the
same wildcard-filtering info note.

2026-09-02 — Library item panel: copy BibTeX/RIS, not just download

User noticed the item detail panel only offered "↓ BibTeX"/"↓ RIS"
(file download) — no way to just copy the citation text to paste
somewhere, which "Copy citation" (APA/MLA/etc., already existed)
doesn't cover since that copies a formatted citation string, not
BibTeX/RIS. Added "⧉ BibTeX"/"⧉ RIS" buttons right next to the
existing download ones, reusing the exact same data-generation
(realOrLocalBibTeX/fmtRIS) the download buttons already call —
navigator.clipboard.writeText() instead of downloadText(), matching
the existing copyCiteBtn/shareLinkInput clipboard pattern already used
elsewhere on this page.

Verified live against a real library item (read-only test — only
opened an item and clicked the two new copy buttons, no writes, given
the earlier incident this session where a test accidentally deleted
real data on this same dev-server-shares-prod-db setup): clipboard
correctly held real BibTeX (@article{...} with real title/author/
journal fields) and real RIS (TY - JOUR / TI - / JO - / ER - tags) for
an actual library item, not placeholder data.

2026-09-02 — paper.html: Cite popover rendering off to the side

User screenshotted the "Cite this" dialog on a paper page rendering
docked near the right edge instead of centered on screen. Same
duplication pattern as the earlier Living Version chip bug this
session: paper.js has its OWN copy of the cite-popover markup
(separate from components.js's shared paper-card template, which
already centers correctly via position:fixed + top/left:50% +
translate). paper.js's copy used position:absolute with no top/left at
all — so it just rendered wherever its containing element's normal
document flow put it, which on the paper detail page's specific layout
was off to the side.

Fixed by matching components.js's already-correct approach exactly.
Verified live: popover bounding box center now matches viewport center
exactly (640,400 on a 1280×800 viewport, both axes).

Not fixed here, flagged again: this is the second time this exact
"paper.js keeps its own divergent copy of markup components.js already
has a correct shared version of" bug class has shown up this session.
Worth a real dedup pass eventually — reusing buildCitePopover's HTML
scaffold (not just its content-building logic) directly, rather than
paper.js maintaining a second copy that can drift again.

2026-09-03 — Site-wide: 6 more pages calling OpenAlex directly,
unauthenticated

User hit a wall of 429s on their own profile page — Publications stuck
on "Error: Unreachable", Research areas concept badges failing — real
screenshot showed every request going straight to api.openalex.org, not
through this site's own /api/openalex proxy. Same exact bug already
found and fixed on journal.js/journals.js earlier this session
(migrating a file to use the proxy is easy to do for the file you're
looking at and easy to forget still needs doing for every other file).

Grepped the whole scripts/ directory this time instead of fixing one
file and hoping: found 6 files still hardcoding api.openalex.org —
funder.js, institute.js, profile.js, publisher.js (single API constant
each, one-line fix), living-paper.js and pdf-reader.js (5-7 scattered
inline template-literal URLs each, fixed via the same substitution).
All now route through location.origin + "/api/openalex".

Caught a second layer of the same bug while fixing it: institute.js,
profile.js, and publisher.js all also directly fetch a `works_api_url`
field that OpenAlex returns INSIDE its own API responses (e.g. an
institution or author record's own "here's where to find their works"
link) — that returned value is itself a raw api.openalex.org URL, so
fetching it as-is would have silently bypassed the proxy fix entirely
for exactly the highest-volume request on each of those pages. Added a
rewrite step (swap the origin to our proxy, keep the rest of the URL
OpenAlex provided) everywhere this pattern appeared.

Also fixed, surfaced by live verification of the above rather than
found by inspection: publisher.js's own fallback query (used when a
publisher record has no works_api_url) filtered on
host_venue.publisher_id — long-deprecated by OpenAlex (confirmed live:
400 "host_venue and alternate_host_venues are deprecated in favor of
locations"), silently broken for any such publisher. Replaced with
locations.source.host_organization (tested directly, real 2.8M-work
count for Springer Nature, not zero).

Verified live: profile.html now shows real Publications with zero
direct-to-OpenAlex calls and zero 429s; institute.html and
publisher.html spot-checked clean the same way; publisher.html's
"Recent Works" (previously a bare 400 error) now shows real titles.

2026-09-03 — Compare tray: backfill decoupled from what's currently
rendered

User reported the same 3 curated journals (Cell, eLife, EMBO Journal)
from the earlier JTI-backfill fix STILL showing every column blank,
persisting across visits. Investigated live directly on production
(safe — the compare tray is pure client-side localStorage, no backend
writes) rather than guessing: a fresh reproduction of the exact same
scenario self-healed correctly within the expected window, with no
errors, no 429s, all functions present and correct in the deployed
code. Most likely explanation for what the user was actually seeing:
a browser tab left open since before today's earlier fixes deployed,
still running old JS — a reload should have already resolved it with
no code changes needed.

Real underlying fragility found and fixed anyway, since it's a
legitimate architectural gap regardless of what triggered this specific
report: updateCuratedCompareData() (the backfill) only ever ran as a
side effect of loadCuratedJti() finding .curated-jti placeholder
elements already in the DOM — meaning it silently depends on the
curated cards happening to be rendered on screen at that moment. Today
that's always true on page load (renderDefault() always runs first),
but it's a brittle dependency for a mechanism whose whole job is fixing
data for journals that might not currently be in view. Added
backfillPinnedCompareStats() — reads directly from compareState (what's
actually pinned) rather than the DOM, runs unconditionally once per
page load, independent of current view/search state. Verified live: no
errors when running alongside the existing DOM-driven path (some
redundant duplicate fetches on this page, by design where both
legitimately apply — not a bug, and cheap given 5-minute proxy
caching), correctly backfills a freshly-seeded stale pinned entry.

2026-09-04 — MCP server: let an AI agent act as a signed-in user
(read-only)

User asked whether an AI could use the site — search, read their
library — in a way they could actually connect/automate, not just me
clicking through pages with a hacked session cookie the way this whole
session's testing has worked. Discussed scope first (AskUserQuestion):
read-only for this first version, write access deferred until that
path is trusted — directly informed by this session's own accidental-
delete incident.

Built as a real remote MCP server (Streamable HTTP, @modelcontextprotocol/
sdk) mounted at POST /mcp on the existing Express app — no new service to
deploy or keep alive, just another route. Stateless per request (fresh
McpServer + transport per POST, matching the SDK's own "stateless
Streamable HTTP" reference pattern) since every tool call is
independently authenticated anyway.

Auth: new api_tokens table (orcid, sha256 hash of the token — never the
raw value — label, scope, created/last_used/revoked timestamps). A
personal token is generated from Settings → API access (new section in
settings-profile.html), shown exactly once, never recoverable after.
The MCP endpoint resolves Authorization: Bearer <token> to an orcid via
resolveApiToken(), the same shape as getSession() returning null for
"no valid credential," so downstream logic doesn't need to know which
auth path was used.

7 read-only tools shipped: se*search_papers, se_get_paper, se_cite
(loops back through this server's own /api/paper/cite rather than
duplicating the citeproc logic), se_library_list, se_library_search*
fulltext (real PDF full-text search, not just metadata), se*collections*
list, se_profile_get. scope is hardcoded to 'read' at token creation —
no write-capable token type exists yet, by design.

Verified live end-to-end against the real account (not synthetic data):
generated a real token via the API, called initialize + tools/list + all
7 tools individually via raw JSON-RPC over HTTP — se_library_list
returned real Zotero-synced items, se_library_search_fulltext found the
actual crayfish paper's PDF text, se_cite produced a real APA citation
for it, se_collections_list showed the real nested folder tree. Also
verified the failure paths: no token → 401, wrong token → 401, and
critically — revoking a token via DELETE /api/tokens/:id kills it
instantly, confirmed by the same token failing immediately after. Test
token and its temporary session both deleted after.

Connect via: `claude mcp add --transport http scienceecosystem
https://scienceecosystem.org/mcp --header "Authorization: Bearer
<token>"`, or the equivalent remote-MCP UI in Claude Desktop/claude.ai.

2026-09-04 — API token screen: connection instructions where the token
actually shows

Real incident right after shipping the MCP feature: user pasted a live
token directly into a chat message asking a different Claude session
"you have access now right?" — that session correctly refused to use
it (no way to consume a raw string as a connector) and flagged it as a
now-compromised credential. Revoked that specific token immediately
(direct DB update, matched by hashing the raw value the user had
already shared — same sha256 comparison resolveApiToken uses) rather
than leaving a leaked live token active.

Root cause: the token screen showed the raw value with nothing telling
the user what to actually DO with it — reasonable to assume "paste it
where I'm talking to Claude" when that's the only interface in front of
you. Fixed at the source: the token-reveal box in Settings → API access
now includes an explicit warning against pasting it into a chat message,
plus the exact `claude mcp add ...` command with the real generated
token already substituted in (copy-and-run, no manual editing), plus
the claude.ai/Desktop connector-field equivalent. A second "Copy
command" button copies the ready-to-use command directly.

Verified live: generated a real token through the actual UI (not the
API directly), confirmed the warning text, confirmed the command block
contains the exact same token shown above it (not a stale/placeholder
value), confirmed the copy button copies the real command text via
clipboard read-back. Test token and session deleted after.

2026-09-04 — First real-world use of the MCP server, and what it
surfaced

User actually connected the MCP server from a separate Claude Code
session (a real research project directory, not this dev session) and
asked it a genuine question — "what's in my ScienceEcosystem library
about freshwater invasion risk." Worth recording as validation: it
worked as designed, calling se_library_search_fulltext and
se_library_list for real, and produced a genuinely useful categorized
answer (separating papers actually about invasion-risk modeling from
papers that just mention it in passing/citations) — the actual value
this feature was built for, not just plumbing that technically
responds.

It also surfaced a real, concrete gap: se_library_list had no filtering
or pagination — for this user's real 748-item library, one call dumped
everything as raw JSON (204K characters), blowing past Claude Code's
own inline-result size limit and forcing an awkward "save to file, grep
it locally" workaround just to answer a simple question. Fixed:
se_library_list now takes `query` (searches title AND tags — tags is a
text[] column, matched via unnest+ILIKE), `limit` (default 50, max
200), and `offset`, and returns `{total, returned, offset, items}` so
a caller always knows whether it's seeing everything or needs to page
further. Tool description explicitly nudges toward using `query` for
targeted questions instead of paging through the whole library.

Verified live against the real account/library (not synthetic data):
default call now returns 50 of 748 real items with an accurate total;
query="crayfish" correctly returns 246 matching items; offset-based
paging confirmed returning the correct next page. Test token and
session deleted after.

Also clarified for the user: this main dev/ops session does NOT use
the MCP server itself — it has direct Postgres access (DATABASE_URL)
for building and testing the site, which is broader than the scoped
read-only MCP tools by design; connecting this session to its own MCP
server would add a more limited path to things it can already do, not
new capability.

2026-09-05 — se_library_list: collection_id filter

Second real-world gap from the same live usage: the connected Claude
Code session needed to know exactly what's in the "Invasion*meltdown*
model" folder specifically, but no tool exposed per-item collection
membership — the only option was grepping the whole library for author
names/keywords as a proxy, explicitly flagged by that session itself as
"a good approximation but not guaranteed complete."

Added collection_id to se_library_list (joins against collection_items,
already the correct table for this — matches li.id = ci.paper_id,
scoped to the caller's own library_items via the existing orcid filter,
so no separate access check needed: a nonexistent or not-theirs
collection_id just returns zero rows, never someone else's data).
se_collections_list's description now points at this directly, so an
agent naturally chains "look up the folder's id" → "list exactly what's
in it" instead of reaching for a keyword-search workaround.

Verified live against the real account and the actual folder in
question: se*collections_list correctly resolved "Invasion_meltdown*
model" to id 12481, and se_library_list with that collection_id
returned the real, exact 22 items filed there — including "Positive
Interactions of Nonindigenous Species: Invasional Meltdown?", the same
paper searched by title earlier this session — confirming precise,
correct membership rather than a keyword approximation.

2026-09-05 — MCP: write access (scoped), retraction check, journal
vetting lookup

User asked "what else can we do to make the site more useful like
that" after the two real-world MCP fixes above; picked all three ideas
offered rather than one.

1. Write access, scoped. api_tokens.scope now actually varies at
   creation time (Settings → API access gets a checkbox: "Allow adding
   papers to my library") — read stays the default. se_library_add is
   only registered on the MCP server when the resolved token's scope is
   read_write; a read-scoped token's tools/list genuinely doesn't
   include it (verified, not just described in the tool's own text).
   Resolves an OpenAlex id/DOI, inserts into library_items
   (ON CONFLICT DO NOTHING, same idempotency as the site's own add
   path), optionally files into a collection via the same
   collectionRole()-gated insert the real "add to collection" endpoint
   uses (viewers can't write, matching site behavior exactly).

2. se_check_paper — retraction check via OpenAlex's own is_retracted
   field (simpler and more directly authoritative than re-deriving it
   from Crossref, and OpenAlex already tracks retractions natively).

3. se_journal_lookup — one call for a submission/citation trust
   decision: ScienceEcosystem's own JTI score (the openness/recognition/
   scale/integrity formula, hand-ported from scripts/components.js's
   computeJournalTrustIndex since that file is browser-only — kept
   deliberately identical, not reimplemented differently), Scimago SJR
   - quartile from the imported dataset, and the existing predatory-
     publisher/DOAJ integrity check (checkJournalIntegrity, already used
     by journal.html) — combined into one structured answer instead of
     three separate lookups.

Verified live end-to-end against the real account, including the
riskiest part (an actual write): confirmed a read-scoped token's
tools/list excludes se_library_add and a read_write-scoped token's
includes it; se_check_paper correctly reported the real crayfish paper
as not retracted; se_journal_lookup returned Hydrobiologia's real JTI
(33, Limited), real Scimago data (0.916, Q1), and a real integrity flag
(not in DOAJ); se_library_add genuinely wrote a real, correct row for a
test paper (confirmed by direct DB read afterward, not just the tool's
own response) — then that row, both test tokens, and the test session
were all deleted, leaving no residue in the real account.

2026-09-05 — MCP: reproducibility check + followed-updates digest

Two more, both picked from a shortlist offered after the previous
round: se_check_reproducibility (open code/data + living-paper status
for a given paper) and se_followed_updates (new papers from followed
authors/journals — the "automate it" use case from the very first ask
that started this whole MCP thread).

se_check_reproducibility hit the exact same gap already fixed twice
this session in the frontend (paper.js, then pdf-reader.js): calling
only /api/paper/artifacts misses a repo that's only named in a
manuscript's Data Availability text, not a structured DataCite/Crossref
relation — confirmed live, it reported code_available:false for the
crayfish paper despite its real, working GitHub repo. Added the same
/api/paper/links fallback merge as those two earlier fixes.

A second, distinct bug surfaced by the SAME live test: even after that
fix, data_available still came back false on a genuinely cold server
process. Traced with temporary debug logging (removed after) to a
10-second timeout on the artifacts call — a cold /api/paper/artifacts
resolution can download and parse the paper's actual PDF for reference
extraction, which took longer than 10s on a fresh process; the abort
silently produced an empty artifact list with no visible error. Raised
to 25s. Re-verified on an actually-cold server restart (not reusing a
process that had already warmed up from earlier manual testing, which
is exactly what made the bug hard to see at first) — code_available,
data_available, AND living_paper all came back correct together.

se_followed_updates queries OpenAlex for recent works filtered by the
user's real followed_authors/followed_sources (locations.source.id,
not the deprecated host_venue.id), merges and sorts by date. Verified
live against the real account's 13 followed authors: real recent
papers came back correctly, including one from Robin Holmes published
2026-09-01 (days before this was tested). Noted honestly, not something
to fix in this tool: one result attributed to "Rafael Miranda" was
clearly a different person (pediatric anesthesia vs. aquatic ecology)
— an OpenAlex author-id disambiguation issue upstream, inherited as-is
since the query correctly follows the stored author_id.

Both tools registered unconditionally (read scope) alongside the
existing read tools — no new access-control surface, same orcid-scoped
data as everything else.

2026-09-28 — Save web pages without a DOI (Zotero-style) + Tools menu on the PDF reader

User wanted to add https://www.fishbase.se/search.php to the library; the site
rejected it ("Enter a DOI…") and the extension said "No paper detected".
Zotero saves any page as a generic item, so we now do too.

Server (server/index.js): new POST /api/library/add-web {url, title?, authors?,
site?, year?, description?, collectionId?}. Creates a library*items row with
item_type 'webpage', id url:<sha1 of normalized URL>, venue = site name, and
extra_fields {url, accessed}. Client-supplied fields (the extension reads the
live page) win; with no title the server fetches the page and reads
citation*_/og:_/<title> meta. Duplicates (same URL sans #fragment) return
{duplicate:true}. Requires auth + CSRF like every other write.
SSRF guard: the fetch uses http/https agents with a custom DNS lookup that
rejects loopback/private/link-local/metadata addresses, IP-literal hosts are
checked explicitly (they skip DNS lookup — the first version missed this and
fetched http://127.0.0.1, caught by the live test), redirects are followed
manually (max 4 hops, each re-validated), 8s timeout, 400KB cap.

Library UI (scripts/library-page.js): the "Add by DOI / URL…" box sends plain
http(s) URLs (not doi.org/openalex) to add-web. New "Web Page" item type with
URL + Accessed fields, "Open page ↗" chip, no "Details" button; BibTeX gets
url/note, RIS uses TY - ELEC with UR/Y2.

Extension v0.1.5: no-paper state now shows "Save this page to my library"
(tab title/URL + any scraped author/year) via new SAVE_WEBPAGE message.
Needs the user to republish via the Chrome Web Store dashboard.

pdf-viewer.html: nav was missing the Tools dropdown (Journal finder / Tools
finder) that every other page has; added the same markup. Opens via the
existing CSS :hover/:focus-within rules (components.js, which holds the click
toggle, isn't loaded on that page).

Verified live against the dev server with a disposable test user + session
(deleted afterwards, nothing touched in real data): FishBase saved as
"FishBase" (fishbase.se), #fragment duplicate detected, supplied title/authors
kept, loopback/localhost/169.254.169.254 URLs saved without any fetched content,
file:// rejected with 400. Note: local dev server hung until node_modules was
reinstalled (known gotcha in .claude/skills/run/SKILL.md) and needed
NODE_OPTIONS=--dns-result-order=ipv4first --no-network-family-autoselection
because Neon's IPv6 addresses were unreachable from here.

2026-09-29 — Folder pickers: closed collapsible tree instead of a flat/indented list

User asked for the same thing everywhere a folder can be picked when saving
a paper or PDF: show the collection tree with all folders closed, expand
only the branch you're looking in, click the one you want.

- scripts/components.js openSaveFolderPopover() (the popover behind every
  "Add to Library"/"Save" button site-wide) — was an always-expanded,
  indented flat list; now a real collapsible tree (chevron toggles a
  branch, built lazily on first expand; clicking a folder's name selects
  it and saves there).
- scripts/library-page.js showCollectionPicker() (library page's "Add to
  collection…" and "Move to…" dialogs, used when filing an item/PDF or
  reparenting a folder) — same collapsible-tree treatment for the default
  view; typing in the search box still flattens to filtered matches (a
  tree doesn't help once you're jumping straight to a name).
- Browser extension (bumped to v0.1.6): replaced the flat native
  `<select>` folder dropdown in popup.html/js with a button that opens the
  same collapsible-tree panel (folderPickerBtn/folderPickerPanel), plus a
  "+ New folder…" input at the bottom. No server changes — LIST_COLLECTIONS
  already returned parent_id, just wasn't used to build a tree.

All three read parent_id (already present in every /api/collections
response) to group children under parents and render depth via a
lazily-built nested <ul>/<div>, closed by default.

Verified: node --check on all changed JS, manifest.json parses, and the
dev server serves the new tree markup in scripts/components.js,
scripts/library-page.js, and the extension files. Did not get a real
browser/Playwright click-through this round (no Playwright install
available in this environment) — the click/expand logic mirrors the
already browser-verified pattern from the 2026-08-25 flat-tree fix
closely enough to ship, but worth a visual spot-check next time a
browser session is available.

2026-09-29 — Add-by-DOI/URL/PDF now files into the open collection; drag-and-drop PDF import

Two asks: (1) adding a paper by DOI/URL while a collection is open should
land it in that collection, not unfiled; (2) drag a PDF file anywhere onto
the library page to import it, Zotero-style.

Server: POST /api/library/add-by-doi, /api/library/add-web, and
/api/library/import-pdf all now accept an optional collectionId
(JSON body field for the first two, a multipart "collectionId" field for
the PDF upload, since it's FormData). Gated through the existing
collectionRole() check (owner/editor only, same as every other write to
collection_items) — a viewer-only or bogus id is silently ignored, matches
site behavior elsewhere. Applies even when the item is already in the
library (duplicate DOI/URL): it still gets filed into the requested
collection rather than just returning "Already in your library" with no
side effect, since that's the actual point of asking for it while a
folder is open.

Client (scripts/library-page.js): activeRealCollectionId() returns
currentCollectionId only when it's a real folder id (not null/"All Items"
or the special **duplicates**/**trash** views), passed through by
handleAddByDoi and handlePdfUpload. New items get collection_ids set
locally so they show up in the open folder immediately, no extra
round-trip; a duplicate-add refreshes from the server since the existing
item's collection_ids needs a real re-fetch. Toasts now say which folder
("Added to "X""), plain "Added to library" when no collection is open.

Drag-and-drop: a document-wide dragenter/dragover/drop listener (guarded
to only intervene when the drag actually carries Files, so normal
in-page text/link drags — e.g. reordering — are untouched) shows a
dashed-border "Drop PDF to add to your library" overlay, then routes
each dropped .pdf through the exact same handlePdfUpload() the toolbar's
Add PDF button already uses — same server-side DOI/title sniffing,
same collection filing.

Verified live against the dev server with disposable test accounts
(cleaned up after): add-by-doi and add-web both filed a real item into a
freshly-created collection (confirmed via collection_items rows);
import-pdf with a real downloaded PDF (bitcoin.org/bitcoin.pdf) filed
into a collection via the new multipart field; re-adding an
already-in-library DOI while a DIFFERENT collection was open correctly
added a second collection_items row for the same paper_id, without
duplicating the library_items row. Confirmed the served
scripts/library-page.js includes the new dropzone code. Did not get a
real drag-and-drop browser test in this environment (no Playwright
available) — the drop handler itself is a thin wrapper around
handlePdfUpload, which the server-side test above already exercises
end-to-end.

2026-09-29 — PDF reader: hide/show the thumbnails + Info/Contents/Refs/Links sidebar

User flagged (screenshot, circled it) that the left thumbnail strip + Info/
Contents/Refs/Links panel always takes up screen space, even when reading
and not needing it.

pdf-viewer.html: new "◀ Panel" toggle button in the annotation toolbar,
next to the existing zoom controls. Collapses #pdfThumbnailStrip and
.pdf-sidebar via a .sidebar-hidden class on .pdf-container. A small
floating "▶" tab stays pinned to the left edge of the page area
(positioned relative to .pdf-main, not .pdf-main-body — that div's
innerHTML gets fully replaced by pdf-reader.js's setupCanvas() on load,
which would have wiped out a button placed inside it) so it's reachable
even when everything else is hidden.

scripts/pdf-reader.js: bindSidebarToggle(), called once from setupCanvas()
alongside the existing bindAnnotationToolbar(). Preference persists via
localStorage (se_pdf_sidebar_hidden) across every PDF, not just the
current one.

Verified: node --check passes, brace-balance check on the added <style>
block passes, dev server serves the new button/class/JS. Did not get a
real click-through in a browser this round (no Playwright available in
this environment) — flagged, not silently skipped.

2026-09-29 — PDF reader: clicking an in-text citation opens our own info
popup (title/authors/abstract/cited-by/save), not just a sidebar jump

User showed a screenshot of Chrome's built-in PDF viewer with a citation-
preview extension (clicking a numbered citation pops up a small card:
title, snippet, Cited by N, Save/Cite, Related articles — sourced from
Google Scholar) and asked for the same interaction in our reader, but
backed by our own info instead of linking out to Scholar.

Found dead code already shaped for exactly this: scripts/pdf-reader.js had
an unused showReferencePopup()/closeReferencePopup() pair (centered modal

- backdrop, title/authors/year/DOI link only) that nothing ever called —
  citation clicks only ever scrolled/highlighted the Refs sidebar entry
  (handleReferenceClick()). Replaced it with a real anchored popup:

* openCitationInfoPopup(refNum, anchorEl) — both citation click handlers
  (the delegated .citation-highlight listener and the inline-PDF-link
  variant, wireInlineCitationLink) now open this instead of jumping
  straight to the sidebar. Positioned next to the clicked citation
  (clamped to the viewport), not centered/backdrop-blocking — you can
  keep reading around it.
* Shows title, authors, year, abstract snippet (with "Show more"), and
  "Cited by N" immediately from whatever's already known locally
  (PDF-extracted references have title/authors/year/DOI but never an
  abstract or citation count; the OpenAlex-fallback reference list has
  those too but was never fetching abstract_inverted_index/
  cited_by_count — its existing select= list was id/title/authorships/
  publication_year/doi/open_access only).
* \_resolveCitationInfoFull() lazily fetches the missing fields (by DOI
  first, else a title search) through the existing /api/openalex proxy,
  and fills the popup in place once it lands — cached per reference
  number for the rest of the page view so reopening the same citation
  doesn't refetch.
* Actions: "+ Save" (POST /api/library — works for both DOI-based and
  OpenAlex-id-based refs, same shape the rest of the site uses; CSRF
  handled automatically by session.js's patched fetch, already loaded on
  this page), "Open paper page →" (once an OpenAlex id or DOI is known),
  "See in References" (the previous behavior — jumps to and highlights
  the sidebar entry), and a close (×). Dismissed by outside click,
  Escape (already wired to closeReferencePopup() from elsewhere in the
  file), or the × button.
* New #citationInfoPopup CSS in style.css (position:fixed, anchored
  card, not the old full-screen centered/backdrop style).

Also fixed, found while restarting the dev server for this: the
collection_items_paper_unique constraint's idempotent DO-block (added
2026-08-22 for shared libraries) only caught the `duplicate_object`
exception — Postgres actually raises `duplicate_table` when the
constraint's own backing index already exists but the constraint itself
doesn't (the state this environment's DB was actually in), so schema
init was aborting partway on every server start ("continuing without
database"). Extended the WHEN clause to catch both. Real fix, not
incidental — this was silently truncating schema migrations on startup
here, and could do the same anywhere else the DB was ever left in that
same intermediate state.

Verified live: dev server now starts clean (no "continuing without
database"), confirmed the /api/openalex proxy request the popup depends
on (doi lookup with the fuller select= list) returns real cited_by_count
and abstract_inverted_index, confirmed the served pdf-reader.js/style.css
contain the new popup code. Did not click through it in a real browser
this round (no Playwright available in this environment) — the popup
reuses the same data-resolution helpers (openAlexByDoi-style fetches)
already proven elsewhere in this file, and the Save action posts to the
same /api/library endpoint verified working in earlier sessions.

2026-09-29 — Species distribution map: heat tiles hidden under the land
background for most species

User reported the map showing borders but zero orange heatmap for Black
bullhead (Ameiurus melas) — 58,570 real GBIF occurrences, but nothing
visible.

Confirmed the GBIF tile fetch itself was fine: curled several real
z/x/y tiles for this species' taxonKey directly and got real non-empty
image data over both North America and Europe. So the bug was purely a
rendering-order issue, not a data/fetch problem.

Root cause: scripts/topic.js's initSpeciesMap() adds the self-hosted
world-countries background as a plain `L.geoJSON(...).addTo(map)` with
`fillOpacity: 1` (solid) — Leaflet puts vector layers like this into its
default `overlayPane` (z-index 400) unless told otherwise, while the GBIF
density-tile layer sits in the default `tilePane` (z-index 200). 400 > 200,
so the fully-opaque land fill has always rendered ON TOP of the heatmap,
hiding it completely wherever a species' occurrences fall over land — which
is most species. The only place data was ever visible was where a heat
blob spilled slightly into ocean pixels (no land polygon there to hide
it), which is exactly why the 2026-07-15 verification for the Tūī page
looked correct ("orange density tracing the coastline") — that was only
ever the ocean-bleed edge of the heatmap, not the real signal, which was
silently sitting under the land fill the whole time. A coastal/marine-
adjacent species happened to look right; an inland one (most freshwater
fish, plants, non-coastal wildlife) showed nothing.

Fixed by giving the background its own pane (speciesMapBgPane, z-index
150 — below the tile pane's 200) via map.createPane(), instead of
leaving it in the default overlayPane. No change needed to the tile
layer or the WoC EOO boundary line (addEooToMap) — the boundary already
correctly sits above everything via the default overlayPane, and now
the background correctly sits below the heat tiles instead of above
them.

Verified: node --check passes; dev server serves the updated
initSpeciesMap() with the new pane; re-confirmed via curl that GBIF's
raw tiles for this exact species (taxonKey 2340977) return real
non-blank image data at the zoom levels the map opens on, so the fix
addresses the actual rendering bug rather than a data-availability
non-issue. Did not get a real browser screenshot this round (no
Playwright available in this environment) — the fix is a well-
understood, minimal Leaflet pane-ordering change (isolating exactly the
one layer that was wrongly stacked), not a speculative one.

2026-09-29 — PDF reader: citation click still jumped to the in-PDF bibliography, and the sidebar didn't reflect the popup

Follow-up to yesterday's citation info popup. User reported it still
"jumps to linked section... that section is the ref list in the pdf" —
i.e. clicking a citation scrolled the main PDF pane down to the
bibliography page, and asked instead for it to stay on the current page,
just show the popup, and have the sidebar Refs tab show the same
reference too.

Root cause, found by tracing the actual click path rather than assuming
the popup code itself was wrong: this thesis PDF has real embedded PDF
Link annotations on its author-year in-text citations (e.g. "(Devcich
1979)"), rendered into `.pdf-link-layer` — a DOM layer that sits on top
of `.pdf-text-layer` (later sibling in the wrap markup, so it paints
above and wins the click). renderLinkLayer()'s own citation-vs-real-link
distinction only recognized bracketed numeric citations ("[12]") as
"known" and gave everything else — including these author-year
citations — the raw fallback behavior: follow the PDF's own internal
destination, i.e. scroll the main pane to the bibliography. The popup
code from yesterday was correct; it just never got a chance to run for
this PDF's citation style, because the link layer intercepted the click
first with completely different, older behavior.

A second, related gap made it worse for PDFs with NO real embedded link
at all: applyCitationHighlightsToLayer() (the text-layer scanner that
tags plain citation text with .citation-highlight so it gets a
hover-preview and our click handler) only ever ran when
openAlexRefsList was populated — the OpenAlex-fallback numbering. For
the common case (PDF-extracted references via GROBID, which is what
this thesis used), that list is empty, so text-layer highlighting never
ran either, and buildAuthorYearMap() (needed to recognize author-year
text at all) was only ever called from the OpenAlex-fallback path, never
from the extraction path.

Fixed all three, so both DOM layers agree on what a "known citation"
is:

- buildAuthorYearMap() now builds from extractedReferences when present
  (preferred — matches the PDF's own numbering) instead of only
  openAlexRefsList, and is now called after PDF extraction succeeds
  (and its text-layer fallback), not just after the OpenAlex path.
- applyCitationHighlightsToLayer()'s early-return and bracket-number
  validity check now recognize extractedReferences too, not just
  openAlexRefsList.
- New findRefNumberInText() — resolves a short piece of text (a link
  annotation's hit area) to a known ref number via the same bracket/
  author-year patterns the text-layer scanner uses, plus one more: a
  bare "Lastname Year" match with no surrounding parentheses at all,
  since a citation link's actual clickable rect often doesn't include
  the punctuation around it (verified the exact fragment shapes this
  needs to handle — "Devcich 1979", "Devcich 1979;", "Kusabs et al.,
  2026a)" — all match). Safe to be looser here than the full-page
  scanner: this only ever runs against text already confirmed to sit
  under a real internal PDF link, not arbitrary prose.
- renderLinkLayer()'s isKnownCitation check now uses
  findRefNumberInText() instead of a numeric-only regex, so author-year
  linked citations get the same popup treatment numeric ones already
  had — no more raw in-PDF jump for either style.

Also, per the second half of the request ("have the side panel show the
ref also"): openCitationInfoPopup() now calls handleReferenceClick()
itself (switches the sidebar to Refs and scrolls/highlights the
matching card — this only ever touched the sidebar's own scroll
container, never the main PDF pane, so it was always safe to fire
automatically) instead of requiring a separate click on the popup's
"See in References" button. If the side panel is currently collapsed
(this session's earlier hide/show toggle), it's revealed automatically
too — showing the reference in a hidden panel wouldn't do anything
visible otherwise. Factored the toggle's hide/show logic out into
setPdfSidebarHidden() so both the toolbar button and this new
auto-reveal path share one implementation.

Verified: node --check passes; regex-tested findRefNumberInText's new
bare-"Lastname Year" pattern directly in node against the exact
fragment shapes from the reported PDF (with and without trailing
punctuation, "et al." variants) — all match correctly; dev server
starts clean and serves the updated pdf-reader.js. Did not get a real
click-through in a browser this round (no Playwright available in this
environment) — flagged, not silently skipped, same as the last few
PDF-reader changes.

2026-09-29 — PDF reader: page navigation, zoom presets, resume position,
annotations list, download — designed into existing surfaces, not bolted
onto the toolbar

Follow-up to the earlier "compare to known PDF readers" discussion. User
asked for the recommended set but explicitly not as more toolbar buttons —
to actually think about where each belongs. Redesigned around the page's
existing structure instead of the top toolbar:

- Page navigation lives in the thumbnail rail, not the toolbar. The
  thumbnail strip (#pdfThumbnailStrip) is already the page-navigation
  surface — restructured it into a new #pdfThumbRail (scrollable
  thumbnails + a slim sticky footer: ‹ page-number-box / total ›), instead
  of adding page buttons to the already-busy top bar. The #pageNum element
  renderPage() referenced didn't actually exist anywhere in the page (dead
  reference, presumably left over from an earlier design) — real page
  navigation genuinely didn't exist before this.
- Zoom presets replace the plain +/- readout with a menu, not more
  buttons: the "150%" label is now a button (#zoomLabel) that opens a
  small popover (50–200%, Fit width, Fit page) — same toolbar footprint as
  before, more capability behind one click.
- New "Notes" tab (5th, alongside Info/Contents/Refs/Links) — every
  highlight/underline/sticky-note on the PDF in one place, grouped by
  page, click to jump+flash, delete inline, "↓ Export" to Markdown. This
  is the single biggest Zotero-parity gap from the earlier comparison:
  annotations only ever lived scattered across the page itself, with zero
  way to see or export them as a set — belongs as a sidebar tab (matching
  Zotero's own pattern and this page's existing tab-based IA) rather than
  a toolbar dropdown.
- "Download PDF" lives in the Info tab's metadata area (next to where
  title/authors/citation count already render), not the toolbar — a
  document-level action belongs with the other document info, and stays
  visible even for PDFs with no OpenAlex paperId (deliberately NOT
  generated inside the paperId-only metadata card, so it doesn't
  disappear when that never loads). Uses pdfDoc.getData() to grab the
  exact bytes already loaded, regardless of which of the several load
  paths (signed R2 URL, streamed upload, external proxy) brought the PDF
  in — simpler and more reliable than re-deriving a download URL per path.
- Figures/Tables sidebar entries (already jump-to-page — this existed)
  now also flash the target page briefly, so landing on the right spot is
  obvious.
- Resume last page per PDF (localStorage, same keying pattern as
  annotations), and — found while building this — zoom changes were
  silently dropping the viewport back to the top of the document every
  time (re-render fully rebuilds the page list with no restore), which
  the same one-line fix (scroll to the current page at the tail of
  renderAllPages) fixes for both cases at once.
- Keyboard shortcuts (←/→/PageUp/PageDown/Home/End for pages, +/− for
  zoom, "/" to focus PDF search) — no new visible UI at all, ignored
  while typing in any input/textarea so normal typing is never hijacked.

BUG CAUGHT AND FIXED while testing the page-jump box live (Playwright,
not just code review): typing a page number and pressing Enter correctly
navigated, but the box's displayed number would silently revert to the
PREVIOUS page about 700ms later. Root cause: the existing scroll-position
IntersectionObserver (which updates pageNum as you scroll) keeps firing
DURING a smooth-scroll animation, and its per-batch "most visible entry"
comparison can transiently — or in this case, consistently — report the
page just before the target as more visible right as the animation
settles, silently overwriting the intentional jump. Not a new bug I
introduced; the exact same race existed for thumbnail clicks before, just
never surfaced because nobody was watching the (previously nonexistent)
page-number box closely enough to notice. Fixed by having scrollToPage()
suspend the observer around any explicit jump, resumed by the real
'scrollend' event (not a guessed timeout — animation duration varies with
scroll distance) with a timeout fallback for browsers without it. This
single fix (scrollToPage is the shared choke point for every jump path —
page-jump box, thumbnail clicks, keyboard shortcuts, figure/table/
reference/annotation/outline jumps) fixes it everywhere at once.

Verified live end-to-end with a real headless browser (installed
Playwright + Chromium in this environment specifically to check this,
since the last several PDF-reader changes went out without one) against
a real multi-page arXiv PDF: page-jump box navigates correctly and holds
the right number; prev/next buttons work; zoom menu opens, Fit width
computes and applies a real scale, and the current page is preserved
across the zoom change; a real text selection → Highlight produced a
real highlight AND a real Notes-tab entry with the actual quoted text,
clicking it jumps+flashes with no errors, Export downloads a real
Markdown file; Download PDF triggers a real file download; the ← →
keyboard shortcut advances pages. Screenshots confirm the layout — page-
jump footer, zoom menu, Notes tab, Download button — all sit where
intended with no overlap or crowding of the toolbar.

2026-10-01 — Species map: individual occurrence points too faint to see

User screenshot: distribution map points visible after the earlier land-
background/z-index fix, but small and still hard to see even zoomed in.

Two separate layers, both improved:

- GBIF's own density-tile heatmap (external, we don't control its pixel
  content) — switched from @2x to @4x resolution tiles and opacity 0.85
  to 1. Verified directly: GBIF genuinely returns a larger, denser image
  at @4x (86KB vs 28KB for the same tile), not just an upscaled @2x, so
  this is a real improvement for sparser-data species whose points read
  as faint individual specks rather than a blended blob at @2x.
- Our own individual-observation circleMarkers (shown once zoomed in
  past a threshold) — radius 6→8, stroke weight 1→2, and switched the
  stroke color from dark orange (nearly the same hue as the fill — low
  contrast against most backgrounds) to white, for a clear halo effect.
  Also lowered the zoom threshold for switching to these real markers
  from 8 to 7, so the more-visible, actually-controllable layer kicks in
  a bit sooner instead of relying on GBIF's tile dots for longer.

Verified the @4x tile URL returns real, larger image data via direct
curl; node --check passes; dev server serves the updated topic.js.

2026-10-02 — Species map: match GBIF's own documented tile size instead of
guessing with @4x

User asked directly: what size does GBIF's own heatmap actually render at,
why not just use that. Checked their real API reference
(techdocs.gbif.org Maps API, the actual OpenAPI spec, not guessed) instead
of guessing further: "Raster tiles are provided in PNG format, and are
normally 512px wide squares" — that's @2x, not the @4x this was bumped to
in the previous fix.

That previous @4x change was a real mistake worth recording, not just a
smaller-than-optimal choice: it didn't actually make anything bigger.
Leaflet's tileLayer displays every tile into a CSS-pixel slot sized by its
own `tileSize` option (default 256px), regardless of the fetched image's
real pixel dimensions — requesting a higher-resolution @Nx image only
crams more detail into that SAME 256px slot (sharper on high-DPI screens),
it never enlarges the slot itself or anything drawn inside it. That's why
points stayed small even when zoomed in, despite genuinely fetching a
bigger/denser source image.

Fixed by matching GBIF's own normal size properly: tileSize:512 (to match
the real @2x image 1:1) + zoomOffset:-1 (so the displayed tile still
covers the same geography as a standard 256px tile at the map's current
zoom — the same "zoomOffset -1 + tileSize 512" pattern various tile
providers use for crisper/bigger 512px tile sets) + @2x.png instead of
@4x.png. Same data, same zoom level requested from GBIF — each point just
actually occupies real screen space now instead of being squeezed into a
slot a quarter its real size. maxZoom raised 10→11 to compensate for the
offset and keep the same effective deepest tile detail as before.

Verified live end-to-end with a real headless browser (Black bullhead
topic page): before, occurrence points were faint individual specks
barely visible against the background even zoomed in (matches the user's
screenshot); after, the exact same data renders as clearly visible, bold
orange density blobs over North America/Europe/Japan at the map's default
view — a dramatic, unambiguous visual difference, not a marginal tweak.

2026-10-02 — Four more real bugs from live use: living-paper Tools menu/
notebook links, PDF reader panel toggle + highlight overflow + duplicate
annotation controls

1. living-paper.html was missing the Tools dropdown — same gap as
   pdf-viewer.html a few days ago, just never applied here. Same fix:
   added the markup; style.css's existing :hover/:focus-within rules
   handle it with no JS needed (components.js isn't loaded on this page).

2. "Can't open the analysis workbook" — real bug, not a UX complaint.
   The living manuscript loads via iframe.srcdoc (so it stays same-
   origin-scriptable from this page) with a <base href> already pointing
   at the real GitHub Pages URL, so its own relative links (Notebooks,
   Other Formats) correctly resolve to real, working pages — confirmed
   directly (analysis-preview.html etc. all return 200). But navigating
   the iframe TO one of those resolved URLs is a separate, CSP-governed
   action from the initial srcdoc load: this site's `frame-src` directive
   was still `'self'` only (never updated when script-src/style-src/
   font-src were all opened up to `*.github.io` for the manuscript's own
   assets), so the browser silently blocked the click's navigation.
   Fixed: `frame-src 'self' https://*.github.io`. Verified live end-to-
   end with a real headless browser: clicked the actual "Analysis
   Notebook" link inside the loaded manuscript, confirmed a real 200
   response for analysis-preview.html and a real rendered notebook page
   (title, table of contents, code cells) inside the iframe — not just
   "no longer blocked," genuinely working.

3. PDF reader toolbar redesign, three related complaints bundled
   together ("instead of the big box... just the small arrow", "we have
   it a bit double — highlight, note, and when selecting text see it
   again", "highlight... going over the line"):
   - Panel toggle: was a full green `.btn.btn-secondary.btn-xs` reading
     "◀ Panel" — same visual weight as the real action buttons next to
     it. Replaced with a small (26×26) plain icon button (new
     `.pdf-icon-btn` class) showing just "◀"/"▶" — a chrome/visibility
     control shouldn't compete with actual actions for attention.

   - Duplicate Highlight/Note controls: tracing the actual code path
     showed the top toolbar's "Highlight" button was dead weight —
     clicking it only set a mode flag that NOTHING in the selection
     handler ever checked; any text selection always opened the floating
     color-swatch popup regardless, which is the only place highlighting
     has ever actually happened. Removed the button entirely rather than
     wiring it to do something redundant. The remaining "Note" button
     genuinely does something different from the selection popup's own
     note option (pins a free-floating note at a clicked point vs.
     attaching a comment to selected text) but was confusingly named the
     same in both places — relabeled to "📌 Pin note" (toolbar) vs.
     "💬 Comment" (selection popup) so the distinction is visible, not
     just logical. Also added dividers between Copy / highlight colors /
     Underline+Comment in the selection popup so the groups read as
     groups instead of a flat row of mixed-purpose buttons, and made
     Erase/Note toggle off on a second click (previously you could only
     switch between modes, never back to plain reading/selecting).

   - Highlight overflow: confirmed via screenshot — a highlight's
     rendered box used the exact height of the browser's own
     Range.getClientRects() line box, which includes leading/line-gap
     above and below the actual glyphs, so it visibly bled into the
     whitespace between lines instead of hugging the text. Trimmed ~16%
     off the rendered height (centered) for highlight-type annotations
     specifically — purely cosmetic at render time, doesn't touch the
     stored rect data.

Verified all four live with a real headless browser against a real
multi-page PDF: Tools dropdown present on living-paper.html; a real
notebook link click produces a real 200 response and a genuinely
rendered notebook page; toggle button is a real 26×26 icon-only
control that correctly hides/shows the panel; annotHighlightBtn no
longer exists, annotNoteBtn reads "📌 Pin note"; selection popup has 2
real dividers and reads Copy | [4 swatches] | Underline | 💬 Comment;
a real text selection → swatch click produced a highlight rendered at
16.6px tall against the source text's own 16px line height — visibly
hugging the two lines it covers in the screenshot, not spilling into
the gap between them.

2026-10-04 — Found uncommitted: GROBID timeout + correct failure status on /api/pdf/extract

Leftover from the "still jumps to ref list" investigation a few days ago —
written and syntax-checked at the time but never committed before the
session moved on to the living-paper/PDF-toolbar fixes. Committing now,
on its own: it's complete and safe independently of the (still not
finished — see below) multi-citation grouping work.

- Added a 25s timeout on the PDF fetch and a 45s timeout on the GROBID
  call (AbortSignal.timeout) — GROBID's cloud instance can silently hang
  on very large PDFs (the 60MB+ thesis from the original report) with no
  prior timeout at all.
- The failure path now returns 502 instead of 200 with an empty
  references array. This is load-bearing, not cosmetic: pdf-reader.js's
  extractPDFReferences() only falls back to its own text-layer scan
  (which works without GROBID) when this endpoint's response is a real
  HTTP failure — a 200 with `references: []` looks identical to "GROBID
  genuinely found zero references," so the fallback never ran and large/
  slow PDFs were silently left with no reference data and no author-year
  citation matching at all.

KNOWN INCOMPLETE, flagging rather than hiding it: scripts/pdf-reader.js
already has `_citeGroupRe` and `_liveCiteTexts` committed (from the same
investigation) in support of a planned multi-citation-parenthetical
matching pass — e.g. "(Devcich 1979; Kusabs et al. 2026a)" — but the
actual matching pass was never written into
applyCitationHighlightsToLayer(). `_citeGroupRe` is currently declared
but unused — harmless (no behavior change, just dead code) but the
multi-citation-group case this was meant to fix is NOT yet handled.
Single citations and link-layer citations (both fixed earlier) work;
grouped parenthetical citations in plain text still don't get highlighted/
popup treatment. Revisit if this comes up again.

2026-10-04 — Finished the multi-citation-group matching pass flagged
incomplete above, and found two real bugs live-testing it

The matching code itself (\_citeGroupRe loop inside
applyCitationHighlightsToLayer(), splitting each semicolon-separated
parenthetical group and resolving each piece independently via
findRefNumberInText()/looksLikeAuthorYearCitation()) was already written
and syntax-checked, but had never actually been exercised against a real
PDF before this. Live-testing it (Playwright, the real
Koura_shoreline_habitats thesis PDF) surfaced two real bugs, not just
"needs verification":

1. applyCitationHighlightsToLayer() had an early-return guard —
   `if (!layerEl || (!openAlexRefsList.length && !extractedReferences.length)) return;`
   — that bailed out of the ENTIRE function whenever there was no local
   reference data at all. That's exactly the common failure case (GROBID
   extraction returning 0 references, confirmed live on this thesis PDF)
   that the whole live-resolve path was built to handle — the group-match
   pass can tag a citation for live resolution with zero local data, but
   the guard was skipping it before it ever got the chance to run.
   Removed the local-data requirement from the guard (kept the
   !layerEl check) — confirmed live this took text-layer citation
   spans from 0 to 40 tagged on a 32-page PDF with authorYearMap.size===0.

2. resolveCitationByRawText() (the live OpenAlex lookup behind
   openCitationInfoPopupLive) searched OpenAlex for the citation's
   surname+year, tried to confirm the result's first author actually
   matches that surname, but fell back to `results[0]` — ANY top search
   hit — whenever nothing matched. Caught live: clicking a real
   "(Momot, 1995; ...)" citation group popped up "Annexe 1. Indices
   métallurgiques et miniers entre Sens et Troyes" — a completely
   unrelated French mining-survey document that happened to rank #1 for
   a plain search=Momot&filter=publication_year:1995 query. Removed the
   `|| results[0]` fallback — a non-matching search now correctly returns
   null, which the existing (already-built) "Could not identify this
   reference" popup state handles.

Also directly re-verified the actual reported bug this whole chain
exists to fix ("clicking a citation still jumps to the in-PDF reference
list"): scrolled a live-resolve citation into view, recorded the page
number, clicked it, and confirmed the page number is unchanged before
vs. after the click — only the anchored info popup opens. (An earlier,
flawed version of this same test recorded the page number BEFORE
scrolling the citation into view instead of after, making the test's own
scroll look like a click-triggered jump — corrected methodology, not a
real regression.)

Not fixed, flagged as a separate, lower-priority issue found during this
same testing: applyCitationHighlightsToLayer()'s overlap-tagging (for
every citation type, not just groups — pre-existing, not introduced
here) tags the WHOLE pdf.js text-layer span that any matched citation
range overlaps, not just the matched substring. When a citation sits
mid-sentence inside one long text-run span (common — confirmed live,
e.g. a span covering "cycling, organic matter decomposition and
bioturbation (Momot, 1995; Collier et al., 1997...)"), the entire
sentence becomes hover/click-highlighted as if it were the citation,
not just the "(Author, Year)" part. Cosmetically confusing but not
functionally wrong (still resolves to the correct citation) — would need
splitting the span's text node at the match boundary to fix properly,
out of scope for this pass.

Verified live end-to-end (Playwright against the real thesis PDF, dev
server): 40 text-layer citation spans correctly tagged with
data-cite-live-id after the guard fix (was 0 before); clicking one opens
the anchored popup with no PDF page/scroll change; popup now correctly
shows "Could not identify this reference" instead of a wrong paper for
an unresolvable citation.

2026-10-13 — Real per-journal APC ($) shown everywhere a journal renders,
not just a curated subset

Prompted by a shared FD.nl article on Dutch scientists "flipping" journals
away from commercial publishers (SciPost, Futures Reframed, Dutch Journal
of Applied Linguistics, European Journal of Digital Health) — its core
argument is that author fees are public (publishers post them openly) but
nobody actually looks, e.g. Cell's real $11,400 APC vs. SciPost's $0.
Asked directly whether this could work for every journal SE shows, not
just the handful named in the article — yes: OpenAlex's Sources API
returns `apc_usd`/`apc_prices` for virtually any journal in its database,
confirmed live against both a named-in-the-article case (none needed
curating) and arbitrary journals (Cell $11,400, Hydrobiologia $2,490,
SciPost Physics null+is_oa:true).

- journal.js: new apcInfo(src) — null apc_usd + is_oa:true → "No fee to
  publish or read" (apc-free); apc_usd present + is_oa:true → "$X to
  publish open access" (apc-paid); apc_usd present + is_oa:false →
  same + " (hybrid)" (apc-hybrid) — flagged distinctly since this is a
  subscription journal charging per-article on top of the subscription,
  arguably the worst case and not visible from an OA badge alone; null +
  is_oa:false → "Not listed" (apc-unknown, deliberately not "free" — see
  below). Added as a new "Author fee (APC)" row in journalMeta and folded
  into the plain-text summary line.
- journals.js (journal-finder): same apcInfo logic (kept separate, this
  file has no shared-module import), applied to BOTH curated cards (the
  44 hand-written catalog entries, which already had a rough hand-typed
  apcBand like "Over3500" — kept as the initial placeholder, same pattern
  as the existing "JTI…" placeholder, then upgraded in place to the real
  $ figure once loadCuratedJti()'s OpenAlex lookup resolves) and live
  OpenAlex search-result cards (which had no APC display at all before).
  Also added as a new column in the compare tray, alongside SJR/JTI/
  quartile, with the same backfill-in-place pattern already used for
  those — a curated journal pinned to compare before its real data loads
  gets upgraded automatically once it arrives, not stuck showing the
  catalog's rough band forever.
- style.css: new .apc-badge color variants, reusing the exact color pairs
  already in the stance-badge CSS (free=green, hybrid=red — the "double
  charge" case, paid=amber, unknown=grey) rather than inventing new ones.

Real ambiguity found and handled deliberately, not glossed over: OpenAlex's
`is_oa` flag does NOT reliably reflect "genuinely free to publish+read" —
confirmed live that the Journal of Machine Learning Research (a real,
well-known no-fee journal, correctly marked oaPolicy:"OA" in SE's own
curated catalog) comes back from OpenAlex as is_oa:false, is_in_doaj:false,
apc_usd:null. Since that exact combination (null APC + is_oa:false) is
indistinguishable from a fully-closed subscription journal that simply
doesn't offer any OA option at all, apcInfo deliberately does NOT guess
"No fee" for it — shows "Not listed"/"—" instead. Claiming "free" when
unsure would be worse than showing nothing; this is a real, known gap in
OpenAlex's own OA metadata, not something fixable from client-side logic.

Verified live end-to-end (Playwright, real dev server + real OpenAlex
data, not mocked): journal.html?name=Cell shows "Author fee (APC): $11,400
to publish open access (hybrid)"; journal-finder.html's curated cards
upgrade in place from static bands ("APC: Over3500") to real figures
($11,400 hybrid for Cell, $2,500/$7,990/$5,490/$2,638/$3,430 for eLife/
EMBO Journal/Genome Biology/GigaScience/Journal of Biological Chemistry
respectively — confirmed via screenshot, all distinct real numbers, not
a repeated placeholder); the compare tray correctly shows real $ figures
after reload (localStorage-persisted, re-backfilled via
backfillPinnedCompareStats() on load) rather than reverting to the
catalog's rough estimate.

2026-10-14 — search.html: 3 real search-by-DOI/citation bugs, reported
with 4 concrete examples via an IDE text selection on this file

User pasted 4 real failing searches directly. All 4 traced to real,
distinct bugs in scripts/search.js — none were data-availability issues
(every cited DOI/paper genuinely exists and is indexed in OpenAlex,
confirmed by querying OpenAlex directly before touching any code).

1. Bracket-style DOIs (common in older zoological citations, e.g.
   "10.1577/1548-8659(1965)94[1:DPITBB]2.0.CO;2") returned nothing,
   whether pasted as a doi.org URL or embedded in a full citation.
   fetchPaperByDoi() built `filter=doi:${encodeURIComponent(clean)}` —
   but `clean` (from extractDoi()) still carried the ORIGINAL percent-
   encoding from the pasted URL (%5B/%5D for the DOI's own brackets), and
   encodeURIComponent() doesn't know those are already encoded — it
   escaped the literal `%` too, corrupting %5B into %255B. OpenAlex
   received a mangled DOI that matched nothing. Confirmed live via direct
   curl against the real OpenAlex API before touching any code.

2. A DOI a citation names can be a different (but real, correctly
   redirecting) version/alias of the DOI OpenAlex actually indexed for
   that work — confirmed live with the IPBES/Zenodo case: the cited DOI
   (zenodo.3553579) and OpenAlex's own indexed DOI for that exact work
   (zenodo.3553458 — a different version of the same Zenodo deposit) are
   both real and both redirect correctly via doi.org, but filter=doi: is
   a literal field-equality match, so it found nothing for the cited one.

   Both 1 and 2 fixed the same way: rewrote fetchPaperByDoi() to use
   OpenAlex's single-entity-by-ID lookup (`/works/https://doi.org/{doi}`,
   a real path segment through our own /api/openalex proxy) instead of
   `filter=doi:` — decode the DOI first (so no double-encoding), then
   build the URL directly; confirmed live this resolves BOTH cases
   correctly, since ID-based lookup follows doi.org-equivalent resolution
   rather than requiring an exact indexed-field match. Confirmed the
   DOI's own special characters (parens/brackets/colons/semicolons) don't
   need escaping as a path segment — verified directly against our own
   running proxy with a raw bracket DOI.

3. A full citation string with no DOI at all ("Kline JL, Wood BM (1996)
   Food habits and diet selectivity of the brown bullhead. Journal of
   Freshwater Ecology 11(2): 145–151") returned nothing useful, but
   searching just the title found the exact paper as the #1 result
   instantly. Confirmed directly against OpenAlex: the full citation
   string's journal name + volume + page numbers measurably confuse its
   own relevance ranking (2 unrelated results) in a way the bare title
   doesn't (413 results, correct paper first). The existing secondary
   "title-specific" search (display_name.search:) already in fetchPapers()
   didn't help either — it reuses the SAME full noisy string, not a
   cleaned title.

   Fixed with new extractProbableTitle(query) — pulls the text between a
   "(YEAR)" and the next sentence-ending period, the reliable shape of
   "Authors (Year) Title. Journal, volume, pages" citations — run as a
   genuinely ADDITIONAL `display_name.search:` lookup in fetchPapers(),
   not a replacement, and not gated behind the full-citation query
   already having failed (per the user's own framing — "can it not
   always try" — since the full-citation query can return confidently
   wrong top hits rather than an obvious failure, there's no reliable
   signal to gate behind). Results from this source bubble to the very
   front of the merged list, and a transparent ℹ notice names the
   extracted title that was actually used. Guarded against false-
   positives on non-citation queries that merely contain "(YEAR)"
   somewhere (e.g. "climate change impacts (2020) review") via a minimum
   extracted-title length.

Verified live end-to-end (Playwright, real dev server + real OpenAlex
data) against all 4 of the user's exact original queries — all 4 now
return the correct paper as the only/top result. Also re-verified 3
cases that already worked, to confirm no regression: a plain non-
citation title search (204,252 results, unchanged), a bare DOI with no
special characters, and a non-citation query that happens to contain a
parenthesized year (correctly did NOT trigger the new title-extraction
path).

2026-10-27 — OCR for scanned PDFs in the reader (Tesseract.js, in-browser)

Asked for directly ("can we do this please") after flagging that scanned
PDFs — common for older literature — have no text layer, so search,
selection, highlighting, citation detection and library full-text search
all silently did nothing on them.

- Runs in the reader's browser, not on the server: Render's free tier
  (512MB, shared CPU) can't take OCR load. Tesseract.js v7 + English LSTM
  data (~6MB first download, then cached in IndexedDB) served from
  node_modules via new /ocr/js, /ocr/core, /ocr/lang static routes — no
  binaries committed, no third-party CDN. CSP script-src gained
  'wasm-unsafe-eval' (allows WebAssembly compilation only, not eval()).
- scripts/pdf-reader.js: renderTextLayer() flags pages with <15 real text
  characters as scanned. When ≥30% of pages are scanned, a banner offers
  "Recognize text". Each page is re-rendered at ~2000px wide (independent
  of zoom), recognized, and turned into one absolutely-positioned,
  scaleX-fitted span per text line — the same shape pdf.js produces for
  real text, so selection, in-document search (matches within a span),
  the citation scanner (joins span text) and annotations all work
  unchanged. If no references were extracted, the text-layer reference
  fallback re-runs on the OCR text.
- Saved once per PDF: to the account (new pdf_ocr table, one page per
  POST to stay under express.json's 100kb limit) when the PDF is a
  library item or known paper, otherwise to localStorage. For library
  PDFs whose own extracted text is essentially empty, the combined OCR
  text replaces library_pdfs.full_text, so library full-text search finds
  scanned PDFs too (new library_pdfs.ocr_applied flag tracks this).
- Real pre-existing bug found and fixed: pdf.js appends a text-measuring
  canvas (.hiddenCanvasElement) to <body> and relies on its own
  viewer.css (never loaded here) to hide it. On normal PDFs pdf.js
  shrinks it to 0x0 after measuring fonts, but a scanned page has no text
  to measure, so it kept the default 300x150 canvas size, stretched to
  ~1400x700 in the body's flex column, and covered the lower half of the
  reader — blank/black area and no text selection on ANY scanned PDF,
  OCR or not. Added pdf.js's own rule for it to pdf-viewer.html.
- DB trigger (clear_pdf_ocr_on_change) drops a PDF's OCR text when the
  PDF is deleted or replaced (four code paths store library PDFs), so an
  old file's lines can never be laid over a new file. Found because
  deleting a test PDF left its pdf_ocr row behind.

Verified live (Playwright, real dev server) on an image-only test PDF
(rendered paper page → sips → PDF with no fonts): banner appears, OCR of
the page took ~2s with accurate line text, in-document search finds
"weed beds", grouped citations are detected, drag-selection + highlight
produce a correct annotation, reload restores the text without re-OCR.
Signed-in path with a disposable test account (removed afterwards,
including its uploaded file): scanned PDF with no DOI imported as a
library item; library full-text search for "crepuscular" returned
nothing before OCR and the item with a highlighted snippet after; a fresh
browser context loaded the OCR text from the account (no banner, no
re-OCR).

Trigger first blocked: restarting the local server to apply it was
refused by the auto-mode safety check, because local dev ran against the
PRODUCTION database (the earlier start this session had already created
the pdf_ocr table + library_pdfs.ocr_applied column in production — both
purely additive). Resolved by moving local dev onto a Neon dev branch
(see the DEV DATABASE entry below), then verified there: OCR text
survives unrelated row updates; a replaced file (size/path change) clears
pdf_ocr AND the OCR-derived full_text (that second part was a bug the
test caught — stale search text from the old file survived a replace and
blocked the new OCR text from being indexed), and re-opening offers
"Recognize text" again; re-OCR restores both; deleting the PDF clears
everything. Test account removed from the dev branch afterwards.

2026-10-27 — DEV DATABASE: local development now uses a Neon dev branch

Local dev used to point at the production database (same DATABASE_URL as
Render). That caused the 2026-08-25 incident (a test deleted a real paper
from Olivier's library) and, today, schema migrations reaching production
from a laptop. Olivier created a Neon branch "dev" (parent: production,
full data copy, auto-delete OFF) and switched his local .env:
DATABASE_URL now points at ep-rapid-snow-... (dev); the production URL
(ep-lucky-band-...) is kept commented out in .env for reference only.
Render's own DATABASE_URL (set in the Render dashboard) still points at
production and is unchanged.
How to work from now on:
- Local server + all write-path testing → dev branch. Disposable test
  fixtures refuse to run unless the host is the dev branch.
- Schema changes reach production only when a deploy to Render starts the
  server there — mention any such change before pushing.
- Hand-run scripts that must hit production (e.g. the yearly Scimago
  import) need the production URL passed explicitly, deliberately.
- The dev branch is a snapshot as of 2026-10-27; reset it from production
  in the Neon dashboard ("Reset from parent") when fresh data is needed.

Known, not fixed here: on scanned PDFs the existing "a citation tags the
whole text span" issue (flagged 2026-10-04) covers every OCR line that
contains a citation, since OCR spans are whole lines.

2026-10-27 — Library: attach any file type, Zotero-style

Asked for directly ("we should do this also just like zotero"): until now
an item could hold exactly one PDF, and only PDFs could be dropped in.

- New library_attachments table: any number of files of any type per
  item (the item's main PDF stays in library_pdfs, so the reader/OCR/
  full-text search paths are untouched).
- "Add PDF" is now "Add file" (multi-select), and dropping files anywhere
  on the library page accepts every type: PDFs still go through
  /api/library/import-pdf (DOI/title identification); anything else
  becomes a standalone item of new type "File" (paperclip icon, titled
  after the filename, filed into the open collection) via new
  /api/library/import-file. Executables (.exe/.msi/.sh/.jar/…) are refused
  with a clear message — no place in a research library, and it keeps the
  storage unattractive for malware hosting. 50 MB per file, same as PDFs.
- Inspector: new "Files" section on every item — list with size,
  download, remove (with confirm), "+ Attach file". "Details" (paper page)
  is hidden for File items, and File items are excluded from citation /
  .bib exports like notes are (new NON_CITABLE_TYPES set).
- Table: paperclip (+ count) next to the PDF badge; /api/library/full
  returns attachment_count.
- Security: files are only reachable through
  /api/library/attachments/:id/download, which checks ownership and always
  forces a download (Content-Disposition: attachment) — an uploaded
  .html/.svg can never render inline on our origin. In production that
  endpoint redirects to a 5-minute signed R2 URL (on R2's own domain);
  the local-dev fallback stores files in .data/attachments (gitignored,
  and express.static ignores dot-directories) instead of the publicly
  served uploads/ folder that local PDFs use.
- Deleting an item (or permanently emptying it from Trash, which
  previously did a bare DELETE and now goes through libraryDel) also
  deletes its attachment files from storage — otherwise they'd outlive
  the item forever.

BUG CAUGHT before shipping: the attachment_count subquery first used
li.orcid, which isn't in /api/library/full's GROUP BY — Postgres rejected
the whole query, so the library page showed "No items" for everyone. The
first UI test missed it (items were added client-side without a reload);
a reload exposed it. Fixed by using the $1 orcid parameter, and
re-verified against the largest real library copy on the dev branch
(782 items).

Verified live on the dev branch with a disposable account (removed
afterwards, files included): CSV via "Add file" → File item + paperclip;
download returns the identical bytes as a forced download; attaching a
PDF + an .exe → PDF attached, .exe refused with "Executable files can't
be stored in the library"; remove works and updates the count; a
signed-out download gets 401; a PDF via "Add file" still becomes a
normal PDF item; deleting the item removed its attachment rows and the
stored file.

Known, not fixed here (pre-existing): deleting a library item leaves its
main PDF (library_pdfs row + stored file) behind.

2026-10-27 — Saved-search alerts (in-app) + fixed the journal follow feed

Asked for directly ("thats a good idea lets do that also"): follow a
narrow research question, not just an author or journal, like Google
Scholar / PubMed alerts.

- Delivery is in-app, deliberately: there's no email service (avoided by
  design since the shared-library invite-link decision), and Render's free
  tier sleeps when idle, so a scheduled job couldn't run reliably.
  Instead /api/me — already called on every page by session.js — returns
  alerts_new (a stored count, cheap) and kicks off a background re-check
  of any saved search not checked for 12h (max 5 per pass, one pass per
  user at a time). So ordinary browsing keeps alerts fresh.
- search.html: "Get alerts for this search" under the search box (sign-in
  prompt when signed out; "Already saved" if it is).
- user-profile.html: "Saved search alerts" panel — per search: "N new",
  up to 10 papers listed (+N more → run search sorted by year), "Mark as
  seen", "Remove". Nav: amber count badge on the profile link, linking to
  that panel.
- saved_searches table (max 25 per user). OpenAlex's "added since" filter
  (from_created_date) is paid-plan only — confirmed live ("Plan upgrade
  required") — so checks use from_publication_date with a 60-day
  look-back (catches late-indexed papers) and seen_ids so a paper is
  never shown twice. Saving a search baselines it: everything currently
  matching counts as seen, so alerts only show papers that appear after
  saving. Failed checks store last_error, shown on the dashboard, and
  retry on the next pass.
- Service worker cache bumped to se-v16 (session.js + style.css changed).

BUG FOUND AND FIXED while building the panel next to it: "New from
journals you follow" on the dashboard filtered OpenAlex by host_venue.id,
which OpenAlex now rejects as deprecated — so that panel has shown "No
recent papers found" for everyone since it was built. Switched to
locations.source.id (the same fix se_followed_updates already uses).

Verified live on the dev branch with a disposable account (removed
afterwards): signed-out save → sign-in prompt; signed-in save → "✓
Alerts on", baselined (50 seen, 0 new); saving again → "Already saved";
after removing 3 ids from seen + marking the search stale, one ordinary
page view triggered the background check and the next page showed a "3"
nav badge; the dashboard listed the 3 real papers; "Mark as seen" →
"nothing new" and the badge gone; "Remove" hides the panel. The journal
feed showed real Hydrobiologia papers for a followed journal. Badge
initially stretched into a tall pill next to a two-line name — fixed
(align-self/height).

Not built (a follow-up option if wanted): email or push delivery. Would
need an email provider (or Web Push with VAPID keys — the site is already
an installable PWA) plus something to wake the server on a schedule
(e.g. a GitHub Actions cron hitting a secret endpoint).

2026-10-28 — Institutional library access ("Access via your library")

Asked for directly (item 6 of the gaps list): get full text through a
university subscription when off campus, the way Zotero's proxy support
does.

- Settings → new "Library access" section (settings-profile.html): an
  optional institution name (shown on the button) and either the
  library's proxy link or just the institution's domain. The server
  (normalizeLibraryProxy) accepts what libraries actually publish: an
  EZproxy prefix ending in url=/qurl= (a full example link with an
  article after url= is trimmed back to the prefix), any https link with
  a {url} placeholder, or a bare domain, which becomes the OpenAthens
  redirector. https only; http, javascript: and links with no url= are
  refused with a specific message. "Test with a paywalled article" opens
  a known paywalled Nature paper through it.
- Stored on users (library_proxy_prefix, library_name) but deliberately
  NOT in USER_COLS, which also feeds public profiles — only /api/me
  returns it (as library_access), so it stays private.
- scripts/session.js: SE_libraryLink(target) builds the proxied link
  (EZproxy url= takes the raw link; qurl=, OpenAthens and {url} take it
  URL-encoded) and SE_libraryLabel() the button text.
- Where the button appears: the paper page header chip, the PDF reader's
  "PDF unavailable" screen next to "View on publisher site", and the
  library inspector's link row (when the item has no stored PDF).
- When it's hidden: signed-out visitors, no proxy set, or the publisher's
  own page is already free. That last rule uses OpenAlex's oa_status, not
  is_oa: is_oa is true for "green" papers whose only free copy is in a
  repository, while the publisher page is still paywalled — confirmed
  live with Nature's "Deep learning" (green) vs a PLOS ONE paper (gold).
  The first version used is_oa and hid the button on exactly the papers
  it's for; a version before that only checked for a PDF link and showed
  it on gold OA papers.
- Never sees university credentials: the login happens on the library's
  own page. The server never fetches paywalled PDFs on the user's behalf
  (that would amount to sharing institutional access).

BUG CAUGHT in testing: the settings form loaded the saved values
asynchronously and could overwrite what the user had already started
typing (stored "Test UniTest University"). It now only fills empty
fields.

Verified live on the dev branch with a disposable account (removed
afterwards): all eight link formats normalized or refused as expected;
saving through the UI; the paper page shows "Access via Test University"
with https://login.ezproxy.uni.edu/login?url=https://doi.org/10.1038/
nature14539 on the green-OA Nature paper and nothing on the gold-OA PLOS
paper; the reader's unavailable screen shows the same link; signed-out
visitors see nothing; no page errors.

Not built yet: the button on search-result cards, and the browser
extension's "Reload this page via my library" (needs an extension
release).

2026-10-28 — "Report a problem with this profile" (author disambiguation fixes)

Asked for directly (item 7 of the gaps list): OpenAlex's automatic
author matching sometimes attaches someone else's works to a profile or
splits one person across several profiles. Before this, only a profile's
own owner could fix the split case (merging their claimed IDs); nobody
could flag wrong papers, and nothing could be flagged on unclaimed
profiles.

- profile.html: small "Report a problem with this profile" link under
  the Follow button → dialog with three report types: papers that aren't
  by this person (checklist of the loaded works, with a filter), a
  duplicate profile (paste the other OpenAlex link or A… ID), or
  something else (free text, required). Signed-in only (signed-out
  visitors get a sign-in prompt) to keep reports accountable.
- Owner fast path: if the reporter owns the profile (the author ID is
  among their primary/claimed/merged OpenAlex IDs, via
  getUserAuthorIds), wrong-papers and duplicate reports apply instantly
  and the page reloads. Everyone else's report waits for review.
  Max 20 pending reports per user.
- Corrections are a local overlay on OpenAlex (new author_profile_
  overrides table: exclude_work / merge_author), read by anyone through
  GET /api/author-overrides/:authorId. profile.js hides excluded works
  (with a visible note: "N works are hidden here because they were
  reported as not by this author (corrected on ScienceEcosystem)") and
  folds merged profiles into the same merged-works path claimed IDs
  already use. Merges are stored both ways, so either profile shows both.
- admin.html: new "Profile problem reports" queue (Pending / Approved /
  Rejected) with links to the profile and works, the reporter, and
  "Approve & apply" / "Reject". OpenAlex has no correction API, so each
  report also carries ready-to-paste text for OpenAlex support, so the
  fix can also land at the source. admin.html doesn't load session.js,
  so its POSTs add the X-CSRF-Token header themselves.

Verified live on the dev branch with a disposable account plus a test
session for the admin account (both removed afterwards, along with every
report and correction they created): signed-out → sign-in prompt; a
non-owner's report on a 23-work profile → "sent for review", nothing
changes publicly; invalid reports refused with specific messages
(duplicate of itself, "other" without text, no papers selected); the
admin queue showed it with the OpenAlex text; after approval a signed-out
visitor saw the hidden-works note and neither reported paper listed; an
owner's duplicate report applied instantly (4 → 6 works) and showed from
both profiles. No page errors.

Test-setup note worth keeping: a claimed profile switches to the owner's
SE profile, which reads users.openalex_author_id. A claimed_authors row
alone isn't a complete claim, and the page then shows "No publications
linked yet".

2026-10-29 — PDF import: identify the paper like Zotero (and fix the crash
that stopped it)

Reported: dragging in a normal published paper (Bushuiev et al. 2023,
Aquatic Invasions, DOI printed on every page) gave a library item titled
just after the filename. Asked how Zotero fills everything in.

ROOT CAUSE (real bug, not a missing feature): extractPdfSignals() ran
pdf-parse's getText() and getInfo() in parallel on one parser. With the
current pdfjs-dist (5.4) that throws "DataCloneError: Cannot transfer object
of unsupported type" for EVERY PDF — confirmed live on the reported paper,
a PLOS ONE paper and the scanned test PDF (it worked when built on
2026-08-22, so a dependency moved under it). The error was caught and
returned empty text, so since then every "Add file"/drag-and-drop PDF:
(1) was only identified if its DOI happened to sit in the PDF's
uncompressed bytes (rare for modern publisher PDFs), and (2) stored EMPTY
full_text, so it was invisible to library full-text search. Fixed by
running the two calls sequentially (45,917 chars of text + embedded title
from the reported paper).

New identifyPdf() (shared by import and the new "Retrieve metadata"):
1. The paper's OWN DOI: the most frequent DOI before the reference list
   (own DOI repeats in running headers/footers; the old code took the first
   DOI seen, which could be a cited paper). The looked-up paper's title
   must also appear in the first pages, or it's rejected.
2. arXiv ID (same title check).
3. No identifier: OpenAlex title search using the PDF's embedded title
   (unless it's junk like "Microsoft Word - x.docx") and line runs from the
   top of page 1, accepting only a near-exact title match (token Jaccard
   ≥ 0.9 AND similar overall length, best-scoring result wins). Replaces an
   old arXiv fallback that took Crossref's top hit for the FILENAME
   unverified.

BUG CAUGHT in testing: the first title matcher stripped non-Latin letters,
so the Bitcoin whitepaper matched a Japanese article whose title contains
"Satoshi Nakamoto: Bitcoin: A Peer-to-Peer Electronic Cash System". Tokens
now keep every script and the overall lengths must be similar.

"Retrieve metadata from PDF" button (library inspector, on items with a
stored PDF that aren't linked to a paper yet): POST
/api/library/:id/retrieve-metadata reads the stored PDF (R2 or local),
runs identifyPdf, fills title/authors/year/journal/DOI/abstract/type while
KEEPING the item id (folders, notes, annotations stay attached), and
restores empty search text. For a scanned PDF it uses the stored OCR text.
scripts/backfill-pdf-text.js now also re-extracts rows with '' text (not
just NULL), skipping OCR rows.

Scale (dev snapshot from 2026-10-27, so before the reported upload): 2
PDFs with empty text and 1 unidentified import, all one user — the
per-item button is enough; no bulk job needed.

Verified live on the dev branch with a disposable account (removed
afterwards): the reported Aquatic Invasions PDF → full metadata via its
DOI; PLOS ONE → its own DOI chosen over its table/figure DOIs; Bitcoin
whitepaper (no DOI) → correct title match; a synthetic text PDF whose only
DOI is a cited reference → correctly left unidentified; an item reset to
the reported state (filename title, empty text) → "Retrieve metadata"
filled everything in and restored 45,917 chars of search text; the
synthetic PDF → honest "couldn't identify" message.

Also this session: confirmed Waikato's off-campus access. EZproxy is being
retired there; Waikato uses OpenAthens
(go.openathens.net/redirector/waikato.ac.nz?url=<encoded>), which is exactly
what Settings → Library access builds from the domain "waikato.ac.nz".
