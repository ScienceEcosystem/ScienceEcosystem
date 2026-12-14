// scripts/screening.js — systematic-review screening inside the library
// (library.html "Screen" button). Works on whatever the library shows: a
// collection (scope "c:<id>") or All items (scope "all"), with filters applied.
//   Stage 1  Title & abstract: Include / Maybe / Exclude (reason optional)
//   Stage 2  Full text: only items included in stage 1; excluding needs a reason
//   PRISMA   PRISMA 2020 flow diagram from the decisions + numbers the user
//            enters (records per database, duplicates removed…); SVG/PNG download
// Decisions are saved per user on the server (/api/screening*). Keyboard:
// I include · E exclude · M maybe · U clear · ←/→ (or J/K) previous/next.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const DEFAULT_REASONS = ["Wrong population", "Wrong intervention / exposure", "Wrong comparator", "Wrong outcome",
    "Wrong study design", "Not primary research", "Duplicate", "Not in the language criteria", "Full text not available", "Other"];
  const NOT_RETRIEVED = "Full text not available";
  const STAGES = { ta: "Title & abstract", ft: "Full text" };

  let S = null; // state while open
  let lastFocus = null;

  // ───────── data ─────────
  const key = (stage, id) => stage + ":" + id;
  const dec = (stage, id) => S.decisions.get(key(stage, id)) || null;
  const statusOf = (stage, id) => (dec(stage, id)?.decision) || "todo";

  function stageItems(stage) {
    if (stage === "ta") return S.items;
    return S.items.filter((it) => statusOf("ta", it.id) === "include");
  }
  function counts(stage) {
    const c = { todo: 0, include: 0, exclude: 0, maybe: 0, total: 0 };
    for (const it of stageItems(stage)) { c[statusOf(stage, it.id)]++; c.total++; }
    return c;
  }
  function filteredList() {
    const f = S.filter;
    return stageItems(S.stage).filter((it) => f === "all" || statusOf(S.stage, it.id) === f);
  }

  async function api(method, url, body) {
    const r = await fetch(url, { method, credentials: "include", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || ("HTTP " + r.status));
    return r.json();
  }

  let settingsTimer = null;
  function saveSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      api("PUT", "/api/screening/settings", { scope: S.scope, data: S.settings }).catch(() => flash("Could not save settings — check your connection."));
    }, 600);
  }

  async function setDecision(item, decision, reason) {
    const k = key(S.stage, item.id);
    const prev = S.decisions.get(k) || null;
    const note = prev?.note || "";
    if (decision) S.decisions.set(k, { decision, reason: reason || null, note });
    else S.decisions.delete(k);
    try {
      await api("PUT", "/api/screening/decision", { scope: S.scope, item_id: item.id, stage: S.stage, decision: decision || null, reason: reason || null, note: note || null });
    } catch (e) {
      if (prev) S.decisions.set(k, prev); else S.decisions.delete(k);
      flash("Not saved: " + e.message);
      render();
      return false;
    }
    return true;
  }
  async function saveNote(item, note) {
    const d = dec(S.stage, item.id);
    if (!d) { flash("Make a decision first — the note is saved with it."); return; }
    d.note = note;
    try { await api("PUT", "/api/screening/decision", { scope: S.scope, item_id: item.id, stage: S.stage, decision: d.decision, reason: d.reason, note }); }
    catch (e) { flash("Note not saved: " + e.message); }
  }

  // ───────── UI shell ─────────
  function buildShell() {
    const el = document.createElement("div");
    el.id = "scrOverlay";
    el.className = "scr-overlay";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "scrTitle");
    el.innerHTML = `
      <div class="scr-box">
        <header class="scr-head">
          <h2 id="scrTitle">Screening <span class="scr-scope"></span></h2>
          <div class="scr-tabs" role="tablist">
            <button type="button" role="tab" data-tab="ta">1 · Title &amp; abstract</button>
            <button type="button" role="tab" data-tab="ft">2 · Full text</button>
            <button type="button" role="tab" data-tab="prisma">PRISMA diagram</button>
          </div>
          <button type="button" class="scr-close" aria-label="Close screening">✕</button>
        </header>
        <div class="scr-flash" role="status" aria-live="polite"></div>
        <div class="scr-main"></div>
      </div>`;
    document.body.appendChild(el);
    el.querySelector(".scr-close").addEventListener("click", close);
    el.querySelectorAll(".scr-tabs button").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.tab !== "prisma" && b.dataset.tab !== S.stage) {
        S.stage = b.dataset.tab;
        S.filter = counts(S.stage).todo ? "todo" : "all";
        S.idx = 0;
      }
      S.tab = b.dataset.tab;
      render();
    }));
    // capture phase + stopPropagation: while open, the library's own shortcuts
    // (arrows, Delete → trash) must not act on the table behind the overlay
    document.addEventListener("keydown", onKey, true);
    return el;
  }

  function flash(msg) {
    const f = document.querySelector("#scrOverlay .scr-flash");
    if (!f) return;
    f.textContent = msg;
    f.classList.add("on");
    clearTimeout(flash._t);
    flash._t = setTimeout(() => f.classList.remove("on"), 3500);
  }

  // ───────── highlighting ─────────
  function termsRegex(list) {
    const parts = (list || "").split(",").map((t) => t.trim()).filter(Boolean)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === "*" ? "\u0000" : "\\" + m)).replace(/\u0000/g, "\\w*"));
    return parts.length ? new RegExp("\\b(" + parts.join("|") + ")", "gi") : null;
  }
  function highlight(text) {
    let h = esc(text);
    const inc = termsRegex(S.settings.include), exc = termsRegex(S.settings.exclude);
    // mark with placeholders first so the two passes don't touch each other's tags
    if (inc) h = h.replace(inc, "\u0001$1\u0002");
    if (exc) h = h.replace(exc, "\u0003$1\u0004");
    return h.replace(/\u0001/g, '<mark class="scr-hi-in">').replace(/\u0002/g, "</mark>")
      .replace(/\u0003/g, '<mark class="scr-hi-ex">').replace(/\u0004/g, "</mark>");
  }

  // ───────── render ─────────
  function render() {
    const root = $("scrOverlay");
    root.querySelector(".scr-scope").textContent = "· " + S.label + (S.filtered ? " (filtered)" : "");
    root.querySelectorAll(".scr-tabs button").forEach((b) => {
      const on = b.dataset.tab === S.tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on);
    });
    if (S.tab === "prisma") return renderPrisma();
    const main = root.querySelector(".scr-main");
    const c = counts(S.stage);
    const done = c.total - c.todo;
    const list = filteredList();
    if (S.idx >= list.length) S.idx = Math.max(0, list.length - 1);
    const item = list[S.idx];
    const pct = c.total ? Math.round(done / c.total * 100) : 0;
    const fopt = (v, label, n) => `<option value="${v}"${S.filter === v ? " selected" : ""}>${label}${n != null ? ` (${n})` : ""}</option>`;

    main.innerHTML = `
      <div class="scr-progress">
        <div class="scr-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Screened"><div style="width:${pct}%"></div></div>
        <span><strong>${done}</strong> of ${c.total} screened · <span class="scr-c-in">${c.include} included</span> · <span class="scr-c-ex">${c.exclude} excluded</span> · <span class="scr-c-mb">${c.maybe} maybe</span></span>
      </div>
      ${S.stage === "ft" && !c.total ? `<p class="scr-empty">No records were included at the title &amp; abstract stage yet. Include records there first; they then appear here for full-text screening.</p>` : `
      <div class="scr-body">
        <aside class="scr-list">
          <label class="scr-small">Show
            <select class="input scr-filter">
              ${fopt("todo", "To screen", c.todo)}${fopt("include", "Included", c.include)}${fopt("maybe", "Maybe", c.maybe)}${fopt("exclude", "Excluded", c.exclude)}${fopt("all", "All", c.total)}
            </select>
          </label>
          <ol class="scr-items">${list.map((it, i) => `<li><button type="button" data-i="${i}" class="${i === S.idx ? "on" : ""}"><span class="scr-dot scr-${statusOf(S.stage, it.id)}" aria-hidden="true"></span>${esc(it.title || "(untitled)")}</button></li>`).join("") || `<li class="scr-small muted" style="padding:.5rem;">Nothing here.</li>`}</ol>
        </aside>
        <section class="scr-card">${item ? cardHtml(item) : doneHtml(c)}</section>
      </div>`}
      <details class="scr-settings"${S.settingsOpen ? " open" : ""}>
        <summary>Highlight keywords &amp; exclusion reasons</summary>
        <div class="scr-set-grid">
          <label>Highlight in green (inclusion terms, comma-separated; * = any ending)<input class="input" id="scrInc" value="${esc(S.settings.include || "")}" placeholder="e.g. randomi*, trial, mangrove*"></label>
          <label>Highlight in red (exclusion terms)<input class="input" id="scrExc" value="${esc(S.settings.exclude || "")}" placeholder="e.g. review, mouse, in vitro"></label>
          <label>Exclusion reasons (one per line)<textarea class="input" id="scrReasons" rows="5">${esc((S.settings.reasons || DEFAULT_REASONS).join("\n"))}</textarea></label>
        </div>
        <div class="scr-actions"><button type="button" class="btn btn-secondary" id="scrCsv">↓ Decisions as CSV</button></div>
      </details>
      <p class="scr-small muted scr-keys">Keys: <kbd>I</kbd> include · <kbd>M</kbd> maybe · <kbd>E</kbd> exclude · <kbd>U</kbd> clear · <kbd>←</kbd>/<kbd>→</kbd> previous/next. Decisions are saved as you go and are only visible to you.</p>`;
    wire(main, list, item);
  }

  function reasons() { return (S.settings.reasons && S.settings.reasons.length) ? S.settings.reasons : DEFAULT_REASONS; }

  function cardHtml(it) {
    const d = dec(S.stage, it.id);
    const status = d?.decision || "todo";
    const href = it.openalex_id ? "paper.html?id=" + encodeURIComponent(String(it.openalex_id).replace(/^https?:\/\/openalex\.org\//, ""))
      : it.doi ? "paper.html?id=" + encodeURIComponent("doi:" + it.doi) : "";
    const ta = S.stage === "ft" ? dec("ta", it.id) : null;
    const abs = it.abstract ? `<p class="scr-abs">${highlight(it.abstract)}</p>`
      : `<p class="scr-abs muted" data-need-abstract="1">No abstract saved for this item${it.openalex_id || it.doi ? " — looking it up…" : "."}</p>`;
    const reasonOpts = `<option value="">${S.stage === "ft" ? "Reason (required)…" : "Reason (optional)…"}</option>` + reasons().map((r) => `<option${d?.reason === r ? " selected" : ""}>${esc(r)}</option>`).join("");
    return `
      <p class="scr-pos scr-small muted">${S.idx + 1} of ${filteredList().length} · ${esc(STAGES[S.stage])}${ta?.note ? ` · stage-1 note: “${esc(ta.note)}”` : ""}</p>
      <h3 class="scr-title">${highlight(it.title || "(untitled)")}</h3>
      <p class="scr-meta">${esc(it.authors || "")}${it.year ? " · " + esc(it.year) : ""}${it.venue ? " · <em>" + esc(it.venue) + "</em>" : ""}</p>
      <p class="scr-links scr-small">${href ? `<a href="${href}" target="_blank" rel="noopener">Open paper page ↗</a>` : ""}${it.doi ? ` · <a href="https://doi.org/${esc(it.doi)}" target="_blank" rel="noopener">DOI ↗</a>` : ""}${(it.tags || []).length ? " · tags: " + it.tags.map(esc).join(", ") : ""}</p>
      ${abs}
      <div class="scr-decide" role="group" aria-label="Decision">
        <button type="button" class="scr-btn scr-b-in${status === "include" ? " on" : ""}" data-d="include"><kbd>I</kbd> Include</button>
        <button type="button" class="scr-btn scr-b-mb${status === "maybe" ? " on" : ""}" data-d="maybe"><kbd>M</kbd> Maybe</button>
        <button type="button" class="scr-btn scr-b-ex${status === "exclude" ? " on" : ""}" data-d="exclude"><kbd>E</kbd> Exclude</button>
        <select class="input scr-reason" aria-label="Exclusion reason">${reasonOpts}</select>
      </div>
      <label class="scr-small scr-note-l">Note<textarea class="input scr-note" rows="2" placeholder="Why? (saved with the decision)">${esc(d?.note || "")}</textarea></label>
      <div class="scr-nav">
        <button type="button" class="btn btn-secondary" data-nav="-1">← Previous</button>
        <button type="button" class="btn btn-secondary" data-nav="1">Next →</button>
      </div>`;
  }

  function doneHtml(c) {
    if (S.filter !== "todo") return `<p class="scr-empty">No records in this view.</p>`;
    const next = S.stage === "ta"
      ? (c.maybe ? `Resolve the ${c.maybe} “maybe” record${c.maybe > 1 ? "s" : ""} (Show → Maybe), then continue with <strong>2 · Full text</strong>.` : `Continue with <strong>2 · Full text</strong> for the ${c.include} included record${c.include === 1 ? "" : "s"}.`)
      : `See the <strong>PRISMA diagram</strong> tab for your flow diagram.`;
    return `<div class="scr-empty"><p><strong>All ${c.total} records screened at this stage.</strong></p><p>${next}</p></div>`;
  }

  function wire(main, list, item) {
    const f = main.querySelector(".scr-filter");
    if (f) f.addEventListener("change", () => { S.filter = f.value; S.idx = 0; render(); });
    main.querySelectorAll(".scr-items button").forEach((b) => b.addEventListener("click", () => { S.idx = Number(b.dataset.i); render(); }));
    main.querySelectorAll(".scr-decide .scr-btn").forEach((b) => b.addEventListener("click", () => decide(b.dataset.d)));
    const rs = main.querySelector(".scr-reason");
    if (rs) rs.addEventListener("change", async () => {
      if (!item) return;
      const d = dec(S.stage, item.id);
      if (rs.value && (!d || d.decision !== "exclude")) return decide("exclude", rs.value);
      if (d && d.decision === "exclude") { await setDecision(item, "exclude", rs.value); render(); }
    });
    const note = main.querySelector(".scr-note");
    if (note) note.addEventListener("change", () => item && saveNote(item, note.value.trim()));
    main.querySelectorAll("[data-nav]").forEach((b) => b.addEventListener("click", () => move(Number(b.dataset.nav))));
    const det = main.querySelector(".scr-settings");
    det.addEventListener("toggle", () => { S.settingsOpen = det.open; });
    const inc = $("scrInc"), exc = $("scrExc"), rsn = $("scrReasons");
    inc.addEventListener("change", () => { S.settings.include = inc.value; saveSettings(); render(); });
    exc.addEventListener("change", () => { S.settings.exclude = exc.value; saveSettings(); render(); });
    rsn.addEventListener("change", () => { S.settings.reasons = rsn.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 30); saveSettings(); render(); });
    $("scrCsv").addEventListener("click", exportCsv);
    // keep the current item visible in the list
    main.querySelector(".scr-items button.on")?.scrollIntoView({ block: "nearest" });
    // fetch a missing abstract once
    const need = main.querySelector("[data-need-abstract]");
    if (need && item && !item._absTried && (item.openalex_id || item.doi)) fetchAbstract(item);
  }

  async function fetchAbstract(item) {
    item._absTried = true;
    const id = item.openalex_id ? String(item.openalex_id).replace(/^https?:\/\/openalex\.org\//, "") : "doi:" + item.doi;
    try {
      const r = await fetch("/api/openalex/works/" + encodeURIComponent(id) + "?select=abstract_inverted_index");
      const d = r.ok ? await r.json() : null;
      const inv = d && d.abstract_inverted_index;
      if (inv) {
        const words = [];
        for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
        item.abstract = words.filter(Boolean).join(" ");
      }
    } catch (_) {}
    if (!item.abstract) item.abstract = "";
    if (S && filteredList()[S.idx] === item) {
      const el = document.querySelector("#scrOverlay [data-need-abstract]");
      if (el) {
        if (item.abstract) { el.outerHTML = `<p class="scr-abs">${highlight(item.abstract)}</p>`; }
        else el.textContent = "No abstract available — decide on the title, or open the paper page.";
      }
    }
  }

  async function decide(decision, reason) {
    const list = filteredList();
    const item = list[S.idx];
    if (!item) return;
    const cur = dec(S.stage, item.id);
    if (!reason && decision === "exclude") reason = document.querySelector("#scrOverlay .scr-reason")?.value || cur?.reason || "";
    if (decision === "exclude" && S.stage === "ft" && !reason) {
      flash("Full-text exclusions need a reason (PRISMA reports them). Pick one in the list.");
      document.querySelector("#scrOverlay .scr-reason")?.focus();
      return;
    }
    if (cur && cur.decision === decision && (cur.reason || "") === (reason || "")) { move(1); return; }
    const ok = await setDecision(item, decision, decision === "exclude" ? reason : null);
    if (!ok) return;
    // In the "To screen" view the item leaves the list, so the same index is the next one
    if (S.filter === "all" || S.filter === decision) S.idx = Math.min(S.idx + 1, filteredList().length - 1);
    render();
    document.querySelector("#scrOverlay .scr-decide .scr-btn")?.focus({ preventScroll: true });
  }
  function move(step) {
    const n = filteredList().length;
    if (!n) return;
    S.idx = Math.max(0, Math.min(n - 1, S.idx + step));
    render();
  }

  function onKey(e) {
    if (!S || $("scrOverlay")?.hidden) return;
    e.stopPropagation();
    if (e.key === "Escape") {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.target.blur(); return; }
      close(); return;
    }
    if (e.key === "Tab") { trapFocus(e); return; }
    if (S.tab === "prisma" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "i") { e.preventDefault(); decide("include"); }
    else if (k === "e") { e.preventDefault(); decide("exclude"); }
    else if (k === "m") { e.preventDefault(); decide("maybe"); }
    else if (k === "u") {
      e.preventDefault();
      const it = filteredList()[S.idx];
      if (it && dec(S.stage, it.id)) setDecision(it, null).then(render);
    }
    else if (k === "arrowright" || k === "j") { e.preventDefault(); move(1); }
    else if (k === "arrowleft" || k === "k") { e.preventDefault(); move(-1); }
  }
  function trapFocus(e) {
    const f = Array.from($("scrOverlay").querySelectorAll("button, select, input, textarea, a[href], summary")).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function exportCsv() {
    const cell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [["title", "authors", "year", "venue", "doi", "title_abstract_decision", "title_abstract_reason", "title_abstract_note", "full_text_decision", "full_text_reason", "full_text_note"]];
    for (const it of S.items) {
      const a = dec("ta", it.id) || {}, b = dec("ft", it.id) || {};
      rows.push([it.title, it.authors, it.year, it.venue, it.doi, a.decision || "", a.reason || "", a.note || "", b.decision || "", b.reason || "", b.note || ""]);
    }
    const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "screening-" + S.label.replace(/[^\w-]+/g, "_").slice(0, 40) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ───────── PRISMA 2020 flow diagram ─────────
  function prismaNumbers() {
    const p = S.settings.prisma || {};
    const dbLines = String(p.databases || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(.*?)[\s:=(-]*\(?n?\s*=?\s*(\d[\d,. ]*)\)?\s*$/i);
      return m ? { name: m[1].trim().replace(/[:\s]+$/, "") || "Database", n: parseInt(m[2].replace(/[,. ]/g, ""), 10) } : { name: l, n: null };
    });
    const dbSum = dbLines.reduce((a, d) => a + (d.n || 0), 0);
    const registers = Number(p.registers) || 0;
    const dup = Number(p.duplicates) || 0, auto = Number(p.automation) || 0, other = Number(p.otherRemoved) || 0;
    const ta = counts("ta"), ft = counts("ft");
    const ftDecided = stageItems("ft").map((it) => dec("ft", it.id)).filter(Boolean);
    const notRetrieved = ftDecided.filter((d) => d.decision === "exclude" && d.reason === NOT_RETRIEVED).length;
    const byReason = {};
    for (const d of ftDecided) if (d.decision === "exclude" && d.reason !== NOT_RETRIEVED) byReason[d.reason || "No reason given"] = (byReason[d.reason || "No reason given"] || 0) + 1;
    const identified = dbSum + registers;
    return {
      dbLines, dbSum, registers, dup, auto, other, identified,
      screened: ta.total, taExcluded: ta.exclude, taTodo: ta.todo, taMaybe: ta.maybe,
      sought: ta.include, notRetrieved, assessed: ta.include - notRetrieved,
      byReason, ftExcluded: Object.values(byReason).reduce((a, b) => a + b, 0),
      included: ft.include, ftTodo: ft.todo, ftMaybe: ft.maybe,
    };
  }

  function wrapText(text, maxChars) {
    const words = String(text).split(/\s+/), lines = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function prismaSvg(N) {
    const W = 820, MX = 70, MW = 330, RX = 470, RW = 320, LH = 15, PAD = 10, GAP = 34;
    const F = 'font-family="Arial, Helvetica, sans-serif"';
    let y = 50;
    const out = [];
    const boxH = (lines) => lines.length * LH + PAD * 2;
    function box(x, yy, w, lines, opts = {}) {
      const h = boxH(lines);
      out.push(`<rect x="${x}" y="${yy}" width="${w}" height="${h}" rx="3" fill="${opts.fill || "#fff"}" stroke="#334155" stroke-width="1.2"/>`);
      lines.forEach((l, i) => out.push(`<text x="${x + PAD}" y="${yy + PAD + LH * (i + 1) - 4}" ${F} font-size="12.5" fill="#0f172a"${l.bold ? ' font-weight="bold"' : ""}>${esc(l.t ?? l)}</text>`));
      return h;
    }
    const L = (t, bold) => ({ t, bold });
    const n = (v) => `(n = ${v})`;
    const wrapL = (t, max) => wrapText(t, max).map((x) => L(x));
    const rows = [];

    // Identification
    const idLines = [L("Records identified from:", true)];
    if (N.dbLines.length) N.dbLines.forEach((d) => idLines.push(...wrapL(`${d.name} ${n(d.n ?? "?")}`, 46)));
    else idLines.push(L(`Databases ${n("?")}`));
    if (N.registers) idLines.push(L(`Registers ${n(N.registers)}`));
    const rmLines = [L("Records removed before screening:", true), L(`Duplicate records removed ${n(N.dup)}`),
      ...wrapL(`Records marked as ineligible by automation tools ${n(N.auto)}`, 44), ...wrapL(`Records removed for other reasons ${n(N.other)}`, 44)];
    rows.push({ phase: "Identification", left: idLines, right: rmLines });
    rows.push({ phase: "Screening", left: [L("Records screened", true), L(n(N.screened))], right: [L("Records excluded", true), L(n(N.taExcluded))] });
    rows.push({ phase: "", left: [L("Reports sought for retrieval", true), L(n(N.sought))], right: [L("Reports not retrieved", true), L(n(N.notRetrieved))] });
    const exLines = [L("Reports excluded:", true)];
    const reasonsList = Object.entries(N.byReason);
    if (reasonsList.length) reasonsList.forEach(([r, c]) => exLines.push(...wrapL(`${r} ${n(c)}`, 44)));
    else exLines.push(L(n(0)));
    rows.push({ phase: "", left: [L("Reports assessed for eligibility", true), L(n(N.assessed))], right: exLines });
    rows.push({ phase: "Included", left: [L("Studies included in review", true), L(n(N.included))], right: null });

    const phaseSpans = [];
    out.push(`<text x="${MX}" y="28" ${F} font-size="14" font-weight="bold" fill="#0f172a">Identification of studies via databases and registers</text>`);
    rows.forEach((r, i) => {
      const hL = boxH(r.left), hR = r.right ? boxH(r.right) : 0, h = Math.max(hL, hR);
      const yL = y + (h - hL) / 2, yR = y + (h - hR) / 2;
      box(MX, yL, MW, r.left);
      if (r.right) {
        box(RX, yR, RW, r.right);
        out.push(`<line x1="${MX + MW}" y1="${y + h / 2}" x2="${RX - 6}" y2="${y + h / 2}" stroke="#334155" stroke-width="1.2" marker-end="url(#arr)"/>`);
      }
      if (i < rows.length - 1) {
        out.push(`<line x1="${MX + MW / 2}" y1="${yL + hL}" x2="${MX + MW / 2}" y2="${y + h + GAP - 6}" stroke="#334155" stroke-width="1.2" marker-end="url(#arr)"/>`);
      }
      if (r.phase) phaseSpans.push({ phase: r.phase, y0: y, y1: y + h });
      else phaseSpans[phaseSpans.length - 1].y1 = y + h;
      y += h + GAP;
    });
    phaseSpans.forEach((p) => {
      const cy = (p.y0 + p.y1) / 2;
      if (p.y1 - p.y0 < 76) { p.y0 = cy - 38; p.y1 = cy + 38; } // room for the rotated label
      out.push(`<rect x="8" y="${p.y0}" width="34" height="${p.y1 - p.y0}" rx="4" fill="#bfdbfe" stroke="#60a5fa"/>`);
      out.push(`<text x="25" y="${cy}" ${F} font-size="12.5" font-weight="bold" fill="#1e3a8a" text-anchor="middle" dominant-baseline="middle" transform="rotate(-90 25 ${cy})">${p.phase}</text>`);
    });
    const H = y - GAP + 30;
    out.push(`<text x="${MX}" y="${H - 8}" ${F} font-size="10" fill="#64748b">PRISMA 2020 flow diagram (Page et al., BMJ 2021;372:n71) · made with ScienceEcosystem</text>`);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="max-width:100%;height:auto;background:#fff">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#334155"/></marker></defs>
      <rect width="100%" height="100%" fill="#fff"/>${out.join("")}</svg>`;
  }

  function renderPrisma() {
    const main = $("scrOverlay").querySelector(".scr-main");
    const p = S.settings.prisma || (S.settings.prisma = {});
    const N = prismaNumbers();
    const warn = [];
    if (N.taTodo) warn.push(`${N.taTodo} record${N.taTodo > 1 ? "s" : ""} still to screen at title & abstract.`);
    if (N.taMaybe) warn.push(`${N.taMaybe} “maybe” at title & abstract (not counted as included or excluded).`);
    if (N.ftTodo) warn.push(`${N.ftTodo} report${N.ftTodo > 1 ? "s" : ""} still to assess at full text.`);
    if (N.ftMaybe) warn.push(`${N.ftMaybe} “maybe” at full text.`);
    const removed = N.dup + N.auto + N.other;
    if (N.identified && N.identified - removed !== N.screened) {
      warn.push(`Identified (${N.identified}) minus removed (${removed}) is ${N.identified - removed}, but ${N.screened} records are being screened here. Check the numbers, or the collection's contents.`);
    }
    if (!N.dbLines.length) warn.push("Add the number of records from each database you searched (left).");
    main.innerHTML = `
      <div class="scr-prisma">
        <div class="scr-prisma-form">
          <p class="scr-small">Screening numbers come from your decisions. Add what happened before screening:</p>
          <label>Records per database (one per line, e.g. “Scopus: 230”)<textarea class="input" id="prDb" rows="4" placeholder="Scopus: 230&#10;Web of Science: 180&#10;PubMed: 95">${esc(p.databases || "")}</textarea></label>
          <label>Records from registers <input class="input" id="prReg" type="number" min="0" value="${esc(p.registers || 0)}"></label>
          <label>Duplicates removed <input class="input" id="prDup" type="number" min="0" value="${esc(p.duplicates || 0)}"></label>
          <label>Removed by automation tools <input class="input" id="prAuto" type="number" min="0" value="${esc(p.automation || 0)}"></label>
          <label>Removed for other reasons <input class="input" id="prOther" type="number" min="0" value="${esc(p.otherRemoved || 0)}"></label>
          <p class="scr-small muted">Exclude a full-text report with the reason “${NOT_RETRIEVED}” to count it as <em>not retrieved</em>.</p>
        </div>
        <div class="scr-prisma-out">
          ${warn.length ? `<div class="scr-warn"><strong>Provisional:</strong><ul>${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : `<p class="scr-ok">✓ All records screened — the diagram is complete.</p>`}
          <div class="scr-svg">${prismaSvg(N)}</div>
          <div class="scr-actions">
            <button type="button" class="btn btn-secondary" id="prSvg">↓ SVG</button>
            <button type="button" class="btn btn-secondary" id="prPng">↓ PNG</button>
          </div>
        </div>
      </div>`;
    const bind = (id, field, isNum) => $(id).addEventListener("change", (e) => {
      p[field] = isNum ? Math.max(0, parseInt(e.target.value, 10) || 0) : e.target.value.slice(0, 3000);
      saveSettings(); renderPrisma();
    });
    bind("prDb", "databases"); bind("prReg", "registers", true); bind("prDup", "duplicates", true); bind("prAuto", "automation", true); bind("prOther", "otherRemoved", true);
    $("prSvg").addEventListener("click", () => downloadBlob(new Blob([prismaSvg(N)], { type: "image/svg+xml" }), "prisma-flow.svg"));
    $("prPng").addEventListener("click", () => {
      const svg = prismaSvg(N);
      const img = new Image();
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      img.onload = () => {
        const scale = 2, c = document.createElement("canvas");
        c.width = img.width * scale; c.height = img.height * scale;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => downloadBlob(b, "prisma-flow.png"), "image/png");
      };
      img.src = url;
    });
  }
  function downloadBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ───────── open / close ─────────
  async function open() {
    const view = typeof globalThis.SE_libraryView === "function" ? globalThis.SE_libraryView() : null;
    if (!view) { alert("Open a collection (or All items) to screen it — screening isn't available in Duplicates or Trash."); return; }
    if (!view.items.length) { alert("There are no items in this view to screen."); return; }
    lastFocus = document.activeElement;
    let data;
    try { data = await api("GET", "/api/screening?scope=" + encodeURIComponent(view.scope)); }
    catch (e) { alert("Could not load screening: " + e.message); return; }
    S = {
      scope: view.scope, label: view.label, filtered: view.filtered, items: view.items,
      decisions: new Map(), settings: data.settings || {}, stage: "ta", tab: "ta", filter: "todo", idx: 0, settingsOpen: false,
    };
    for (const d of data.decisions || []) S.decisions.set(key(d.stage, d.item_id), { decision: d.decision, reason: d.reason, note: d.note });
    if (!counts("ta").todo) S.filter = "all";
    const el = $("scrOverlay") || buildShell();
    el.hidden = false;
    document.body.classList.add("scr-open");
    render();
    el.querySelector(".scr-tabs button.active")?.focus();
  }
  function close() {
    const el = $("scrOverlay");
    if (el) el.hidden = true;
    document.body.classList.remove("scr-open");
    S = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function init() {
    const btn = $("screenBtn");
    if (btn) btn.addEventListener("click", open);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
