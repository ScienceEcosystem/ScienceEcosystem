// scripts/reference-checker.js — reference-checker.html.
//
// Splits pasted text into references, sends them to POST /api/references/check
// (server/refcheck.js) in batches of 10, and renders each result as it
// arrives. Selected results go to the shared Cite panel (SE.cite: any style,
// BibTeX, RIS) or into the user's library via /api/library/add-by-doi.
(function () {
  "use strict";
  var BATCH = 10;
  var MAX_REFS = 300;
  var EXAMPLE = [
    "Beechie, T.J., Sear, D.A., Olden, J.D., Pess, G.R., Buffington, J.M., Moir, H., Roni, P., Pollock, M.M. 2010. Process-based principles for restoring river ecosystems. BioScience 60(3):209-222.",
    "Lodge et al. 1998 Australian Journal of Ecology 23:53-67",
    "Smith, J. (2019). Microplastic ingestion by freshwater crayfish in alpine lakes. Freshwater Biology, 64(2), 101-115. https://doi.org/10.1051/alr:2005033",
    "Legendre, P. & Legendre, L. 2012. Numerical Ecology. 3rd English edition. Elsevier, Amsterdam.",
    "Wakefield AJ, Murch SH, Anthony A, et al. Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children. Lancet. 1998;351(9103):637-641.",
    "Van der Berg, K., Moana, T. & Okafor, P. (2021). Quantum entanglement as a driver of eel migration timing in Dutch polders. Journal of Freshwater Quantum Ecology, 12(4), 233-251.",
  ].join("\n\n");

  var STATUS = {
    found: { label: "Found", cls: "found" },
    check: { label: "Check", cls: "check" },
    notfound: { label: "Not found", cls: "notfound" },
    error: { label: "Error", cls: "notfound" },
    skipped: { label: "Skipped", cls: "check" },
  };

  var state = { refs: [], results: [], run: 0, filter: "all" };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------- splitting ----------
  var NUMBERED = /^\s*(\[\d{1,4}\]|\(\d{1,4}\)|\d{1,4}[.)])\s+/;
  // "Surname, A." / "Surname, Anne" / "van der Berg, K." (APA, Harvard, journal styles)
  var APA_START = /^(?:(?:van|von|de|der|den|da|del|di|du|la|le|ten|ter)\s+)*[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+(?:\s+[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+)*,\s*(?:[A-ZÀ-ÖØ-Þ]\.|[A-ZÀ-ÖØ-Þ][\p{L}]+)/u;
  // "Smith JA," / "Smith J." (Vancouver)
  var VANC_START = /^[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+\s+[A-Z]{1,3}[,.]/u;
  // "Lodge et al. 1998", "WHO (2020)", "IPBES 2019"
  var OTHER_START = /^[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+(?:\s+et al\.?)?\s*\(?(?:1[5-9]|20)\d{2}/u;

  function looksLikeStart(line) { return APA_START.test(line) || VANC_START.test(line) || OTHER_START.test(line); }
  function endsReference(line) { return /[.)\]\d]\s*$/.test(line) || /(doi\.org\/|https?:\/\/)\S+\s*$/i.test(line); }

  function joinLines(lines) {
    return lines.reduce(function (acc, l) {
      l = l.trim();
      if (!acc) return l;
      // PDF hyphenation: "ecosys-\ntems" → "ecosystems" (letters only, so page ranges survive)
      if (/[a-z]-$/.test(acc) && /^[a-z]/.test(l)) return acc.slice(0, -1) + l;
      return acc + " " + l;
    }, "").replace(/\s+/g, " ").trim();
  }
  function stripNumber(s) { return s.replace(NUMBERED, "").trim(); }

  function splitRefs(text, mode) {
    text = String(text || "").replace(/\r/g, "");
    var lines = text.split("\n");
    var out = [];
    if (mode === "line") {
      out = lines.map(function (l) { return l.trim(); });
    } else if (mode === "blank" || (mode === "auto" && /\n\s*\n/.test(text.trim()) && text.trim().split(/\n\s*\n/).length >= 2)) {
      out = text.split(/\n\s*\n/).map(function (b) { return joinLines(b.split("\n")); });
    } else {
      var numbered = lines.filter(function (l) { return NUMBERED.test(l); }).length >= 2;
      var cur = [];
      lines.forEach(function (raw) {
        var l = raw.trim();
        if (!l) return;
        var isStart = numbered ? NUMBERED.test(l) : (looksLikeStart(l) && (!cur.length || endsReference(cur[cur.length - 1])));
        if (isStart && cur.length) { out.push(joinLines(cur)); cur = []; }
        cur.push(l);
      });
      if (cur.length) out.push(joinLines(cur));
    }
    return out.map(stripNumber).filter(function (s) { return s.length >= 15; });
  }

  // ---------- checking ----------
  async function csrfFetch(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
  }

  async function checkBatch(refs) {
    for (var attempt = 0; attempt < 3; attempt++) {
      var res = await csrfFetch("/api/references/check", { refs: refs });
      if (res.status === 429) { await new Promise(function (r) { setTimeout(r, 4000 * (attempt + 1)); }); continue; }
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !Array.isArray(data.results)) throw new Error(data.error || "HTTP " + res.status);
      return data.results;
    }
    throw new Error("Too many requests — wait a minute and try again.");
  }

  async function run() {
    var refs = splitRefs($("rcText").value, $("rcSplit").value);
    if (!refs.length) { $("rcText").focus(); return; }
    var truncated = refs.length > MAX_REFS;
    refs = refs.slice(0, MAX_REFS);
    var runId = ++state.run;
    state.refs = refs;
    state.results = refs.map(function () { return null; });
    state.filter = "all";
    document.querySelectorAll(".rc-filters .tab-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.filter === "all"); });
    $("rcResults").hidden = false;
    $("rcToolbar").hidden = true;
    $("rcRun").disabled = true;
    renderList();
    renderSummary();
    $("rcResults").scrollIntoView({ behavior: "smooth", block: "start" });

    for (var i = 0; i < refs.length; i += BATCH) {
      if (runId !== state.run) return;
      setProgress("Checking " + Math.min(i + BATCH, refs.length) + " of " + refs.length + (truncated ? " (only the first " + MAX_REFS + " are checked)" : "") + "…");
      var slice = refs.slice(i, i + BATCH);
      var results;
      try { results = await checkBatch(slice); }
      catch (e) { results = slice.map(function () { return { status: "error", reason: e.message || "Lookup failed. Try again." }; }); }
      if (runId !== state.run) return;
      results.forEach(function (r, j) {
        r.selected = r.status === "found" && !r.retracted;
        state.results[i + j] = r;
        updateItem(i + j);
      });
      renderSummary();
    }
    setProgress(truncated ? "Only the first " + MAX_REFS + " references were checked." : "");
    $("rcRun").disabled = false;
    $("rcToolbar").hidden = false;
    renderSelNote();
  }

  function setProgress(msg) { $("rcProgress").textContent = msg; }

  // ---------- rendering ----------
  function counts() {
    var c = { found: 0, check: 0, notfound: 0, retracted: 0, done: 0 };
    state.results.forEach(function (r) {
      if (!r) return;
      c.done++;
      if (r.status === "found") c.found++;
      else if (r.status === "check") c.check++;
      else c.notfound++;
      if (r.retracted) c.retracted++;
    });
    return c;
  }
  function renderSummary() {
    var c = counts();
    var parts = [
      '<span class="rc-chip rc-k-found">' + c.found + " found</span>",
      '<span class="rc-chip rc-k-check">' + c.check + " to check</span>",
      '<span class="rc-chip rc-k-notfound">' + c.notfound + " not found</span>",
    ];
    if (c.retracted) parts.push('<span class="rc-chip rc-k-retracted">' + c.retracted + " retracted</span>");
    $("rcSummary").innerHTML = "<strong>" + state.refs.length + " references</strong> " + parts.join(" ");
  }

  function matchHtml(m) {
    if (!m) return "";
    var authors = m.authors || [];
    var who = authors.length > 3 ? authors.slice(0, 3).join(", ") + " et al." : authors.join(", ");
    var where = [m.container, m.volume ? m.volume + (m.issue ? "(" + m.issue + ")" : "") : "", m.page].filter(Boolean).join(", ");
    var id = m.doi ? "doi:" + m.doi : m.openalex;
    var titleHtml = id
      ? '<a href="paper.html?id=' + encodeURIComponent(id) + '" target="_blank" rel="noopener">' + esc(m.title || "Untitled") + "</a>"
      : esc(m.title || "Untitled");
    return '<div class="rc-match">' + titleHtml
      + '<div class="rc-meta">' + esc([who, m.year, where].filter(Boolean).join(" · ")) + "</div>"
      + (m.doi ? '<div class="rc-meta">DOI: <a href="https://doi.org/' + esc(m.doi) + '" target="_blank" rel="noopener">' + esc(m.doi) + "</a></div>" : "")
      + "</div>";
  }

  function itemHtml(i) {
    var ref = state.refs[i];
    var r = state.results[i];
    if (!r) {
      return '<li class="rc-item rc-pending" data-i="' + i + '"><div class="rc-badge">…</div>'
        + '<div class="rc-body"><div class="rc-original">' + esc(ref) + "</div></div></li>";
    }
    var st = STATUS[r.status] || STATUS.error;
    var canSelect = !!(r.spec || r.openalexWork);
    return '<li class="rc-item rc-' + st.cls + (r.retracted ? " rc-is-retracted" : "") + '" data-i="' + i + '">'
      + (r.retracted
          ? '<div class="rc-badge rc-k-retracted">Retracted</div>'
          : '<div class="rc-badge rc-k-' + st.cls + '">' + st.label + "</div>")
      + '<div class="rc-body">'
      + '<div class="rc-original">' + esc(ref) + "</div>"
      + (r.retracted ? '<div class="rc-retracted">⚠ Retracted — this paper has been withdrawn by the publisher.</div>' : "")
      + matchHtml(r.match)
      + '<div class="rc-reason">' + esc(r.reason || "") + "</div>"
      + "</div>"
      + (canSelect ? '<label class="rc-select"><input type="checkbox" data-sel="' + i + '"' + (r.selected ? " checked" : "") + ' aria-label="Select reference ' + (i + 1) + '"> Select</label>' : '<span class="rc-select"></span>')
      + "</li>";
  }

  function visible(i) {
    var r = state.results[i];
    if (state.filter === "all" || !r) return true;
    if (state.filter === "found") return r.status === "found" && !r.retracted;
    return r.status !== "found" || r.retracted;
  }
  function renderList() {
    $("rcList").innerHTML = state.refs.map(function (_, i) { return itemHtml(i); }).join("");
    applyFilter();
  }
  function updateItem(i) {
    var li = $("rcList").querySelector('[data-i="' + i + '"]');
    if (!li) return;
    li.outerHTML = itemHtml(i);
    applyFilter();
  }
  function applyFilter() {
    $("rcList").querySelectorAll(".rc-item").forEach(function (li) { li.hidden = !visible(Number(li.dataset.i)); });
  }

  function selected() {
    return state.results.map(function (r, i) { return { r: r, i: i }; })
      .filter(function (x) { return x.r && x.r.selected && (x.r.spec || x.r.openalexWork); });
  }
  function renderSelNote() {
    var n = selected().length;
    $("rcSelNote").textContent = n
      ? n + " selected for export. Found references are selected automatically (retracted ones are not); tick the ones marked Check after comparing them."
      : "Nothing selected. Tick the references you want to export or add to your library.";
    $("rcCite").disabled = !n;
    $("rcAddLibrary").disabled = !n;
  }

  // ---------- actions ----------
  function specFor(r) {
    if (r.spec) return r.spec;
    if (r.openalexWork && globalThis.SE && SE.cite) return SE.cite.fromOpenAlex(r.openalexWork);
    return null;
  }
  function openCite() {
    var specs = selected().map(function (x) { return specFor(x.r); }).filter(Boolean);
    if (!specs.length || !(globalThis.SE && SE.cite)) return;
    SE.cite.open(specs, { opener: $("rcCite"), title: "Export " + specs.length + " checked references", filename: "checked_references" });
  }

  async function addToLibrary() {
    var btn = $("rcAddLibrary");
    var me = await fetch("/api/me", { credentials: "include" }).catch(function () { return null; });
    if (!me || !me.ok) {
      setProgress("Log in with ORCID (top right) to add references to your library. Exporting works without an account.");
      return;
    }
    var items = selected();
    btn.disabled = true;
    var added = 0, dup = 0, failed = 0;
    for (var k = 0; k < items.length; k++) {
      var m = items[k].r.match || {};
      var identifier = m.doi || m.openalex;
      setProgress("Adding to your library: " + (k + 1) + " of " + items.length + "…");
      if (!identifier) { failed++; continue; }
      try {
        var res = await csrfFetch("/api/library/add-by-doi", { identifier: identifier });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.duplicate) dup++;
        else if (res.ok) added++;
        else failed++;
      } catch (_) { failed++; }
      await new Promise(function (r) { setTimeout(r, 150); });
    }
    btn.disabled = false;
    setProgress("Library: " + added + " added" + (dup ? ", " + dup + " already there" : "") + (failed ? ", " + failed + " couldn't be added" : "") + ". ");
    var link = document.createElement("a");
    link.href = "library.html"; link.textContent = "Open your library →";
    $("rcProgress").appendChild(link);
  }

  function reportText() {
    var c = counts();
    var lines = ["Reference check (ScienceEcosystem) — " + state.refs.length + " references: "
      + c.found + " found, " + c.check + " to check, " + c.notfound + " not found" + (c.retracted ? ", " + c.retracted + " retracted" : "") + "."];
    state.results.forEach(function (r, i) {
      if (!r || (r.status === "found" && !r.retracted)) return;
      var st = r.retracted ? "RETRACTED" : (STATUS[r.status] || STATUS.error).label.toUpperCase();
      lines.push("", "[" + (i + 1) + "] " + st + ": " + state.refs[i]);
      if (r.reason) lines.push("    " + r.reason);
      if (r.match) lines.push("    Matched record: " + [r.match.title, r.match.year, r.match.doi ? "https://doi.org/" + r.match.doi : ""].filter(Boolean).join(" · "));
    });
    if (lines.length === 1) lines.push("", "All references were found and none are retracted.");
    return lines.join("\n");
  }
  async function copyReport() {
    try { await navigator.clipboard.writeText(reportText()); setProgress("Report copied."); }
    catch (_) { setProgress("Couldn't access the clipboard."); }
  }

  // ---------- wiring ----------
  document.addEventListener("DOMContentLoaded", function () {
    $("rcRun").addEventListener("click", run);
    $("rcExample").addEventListener("click", function () { $("rcText").value = EXAMPLE; $("rcSplit").value = "auto"; run(); });
    $("rcText").addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(); });
    $("rcCite").addEventListener("click", openCite);
    $("rcAddLibrary").addEventListener("click", addToLibrary);
    $("rcCopyReport").addEventListener("click", copyReport);
    $("rcList").addEventListener("change", function (e) {
      var i = e.target.getAttribute && e.target.getAttribute("data-sel");
      if (i == null) return;
      state.results[Number(i)].selected = e.target.checked;
      renderSelNote();
    });
    document.querySelectorAll(".rc-filters .tab-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        state.filter = b.dataset.filter;
        document.querySelectorAll(".rc-filters .tab-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
        applyFilter();
      });
    });
  });

  (globalThis.SE ??= {}).refcheck = { splitRefs: splitRefs };
})();
