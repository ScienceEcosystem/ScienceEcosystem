// scripts/pdf-stats.js — "Check statistics" in the PDF reader: runs the
// statcheck-style check (scripts/stats-check.js) over the open PDF's text and
// lists every APA-style result with its recomputed p, page links, copy + CSV.
// Reads the reader's global pdfDoc (pdf-reader.js). Nothing leaves the browser.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const doc = () => (typeof pdfDoc !== "undefined" ? pdfDoc : null);
  let last = null; // { doc, results, summary }

  function panel() {
    let p = $("statsPanel");
    if (p) return p;
    p = document.createElement("section");
    p.id = "statsPanel"; p.className = "tbl-panel sc-panel"; p.setAttribute("aria-label", "Statistics check");
    document.body.appendChild(p);
    p.addEventListener("click", onClick);
    return p;
  }
  function close() { const p = $("statsPanel"); if (p) p.hidden = true; }

  async function run() {
    const d = doc();
    if (!d || !window.SEStatCheck) return;
    window.SE_pdfTable?.close?.(); window.SE_pdfPlot?.close?.();
    const p = panel(); p.hidden = false; p.classList.remove("tbl-collapsed");
    if (last && last.doc === d) return render();
    const head = (msg) => { p.innerHTML = `<header class="tbl-head"><strong>Statistics check</strong><button type="button" class="tbl-x" data-act="close" aria-label="Close">✕</button></header><p class="tbl-msg">${msg}</p>`; };
    const texts = [];
    let textChars = 0;
    for (let n = 1; n <= d.numPages; n++) {
      head(`Reading page ${n} of ${d.numPages}…`);
      try { texts[n] = await window.SEStatCheck.textFromPage(await d.getPage(n)); } catch (_) { texts[n] = ""; }
      textChars += texts[n].trim().length;
      if (doc() !== d) return; // another PDF was opened
    }
    // one-tailed tests count only when the paper says it used them (anywhere)
    const oneTailed = texts.some((t) => t && window.SEStatCheck.mentionsOneTailed(t));
    const results = [];
    for (let n = 1; n <= d.numPages; n++) for (const r of window.SEStatCheck.run(texts[n] || "", { oneTailed }).results) results.push({ ...r, page: n });
    const summary = { total: results.length, ok: 0, error: 0, decision: 0, onetail: 0, skip: 0 };
    for (const r of results) { summary[r.status]++; if (r.decision) summary.decision++; }
    last = { doc: d, results, summary, noText: textChars < 200 * d.numPages * 0.1 };
    render();
  }

  function render() {
    const p = panel();
    const { results, summary, noText } = last;
    const C = window.SEStatCheck;
    const collapsed = p.classList.contains("tbl-collapsed");
    const body = results.length
      ? `<div class="tbl-scroll">${C.tableHtml(results, { pages: true })}</div>
         <div class="tbl-actions">
           <button type="button" class="btn btn-primary btn-xs" data-act="copy">Copy report</button>
           <button type="button" class="btn btn-secondary btn-xs" data-act="csv">↓ CSV</button>
           <span class="tbl-status muted" role="status" aria-live="polite"></span>
         </div>`
      : `<p class="tbl-msg">${noText
          ? "This PDF has (almost) no text layer — it is probably a scan. Use “Recognize text” first, then check again."
          : "No APA-style results found (like <code>t(28) = 2.20, p = .036</code> or <code>F(2, 57) = 3.1, p &lt; .05</code>). Results reported only in tables, or without degrees of freedom, can’t be checked."}</p>`;
    p.innerHTML = `
      <header class="tbl-head"><strong>Statistics check</strong><span class="muted"> · ${esc(C.summaryText(summary))}</span><button type="button" class="tbl-min" data-act="min" aria-label="Shrink panel" title="Shrink / expand">${collapsed ? "▴" : "▾"}</button><button type="button" class="tbl-x" data-act="close" aria-label="Close">✕</button></header>
      <p class="tbl-tip">Each p is recomputed from the test statistic and its degrees of freedom, allowing for rounding. A mismatch is often a typo or a one-tailed test — check the paper before drawing conclusions. Method as in statcheck (Nuijten et al., 2016).</p>
      ${body}`;
  }

  function reportText() {
    const C = window.SEStatCheck;
    const lines = last.results.map((r) => `p. ${r.page}\t${C.reported(r)}\trecomputed p = ${C.fmtP(r.pComputed)}\t${r.decision ? "DECISION ERROR" : { ok: "consistent", onetail: "consistent if one-tailed", error: "INCONSISTENT", skip: "not checked" }[r.status]}${r.note ? " — " + r.note : ""}`);
    return `Statistics check (${document.title.replace(/\s*[|·–-]\s*ScienceEcosystem.*$/i, "")})\n${C.summaryText(last.summary)}\n\n${lines.join("\n")}`;
  }
  function status(msg) { const s = document.querySelector("#statsPanel .tbl-status"); if (s) { s.textContent = msg; setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, 3000); } }

  async function onClick(e) {
    const b = e.target.closest("[data-act], .sc-page");
    if (!b) return;
    if (b.classList.contains("sc-page")) { try { window.jumpToPageWithFlash(Number(b.dataset.page)); } catch (_) {} return; }
    const act = b.dataset.act;
    if (act === "close") return close();
    if (act === "min") { const pn = $("statsPanel"); pn.classList.toggle("tbl-collapsed"); b.textContent = pn.classList.contains("tbl-collapsed") ? "▴" : "▾"; return; }
    if (act === "copy") { try { await navigator.clipboard.writeText(reportText()); status("Copied"); } catch (_) { status("Copy blocked by the browser — use ↓ CSV"); } return; }
    if (act === "csv") {
      const blob = new Blob(["﻿" + window.SEStatCheck.csv(last.results)], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = ((document.title || "paper").replace(/\s*[|·–-]\s*ScienceEcosystem.*$/i, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "paper") + "-statcheck.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      status("Downloaded");
    }
  }

  function init() {
    $("statsCheckBtn")?.addEventListener("click", run);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("statsPanel") && !$("statsPanel").hidden && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) close(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.SE_pdfStats = { run, close, get state() { return last; } };
})();
