// scripts/stats-check-page.js — stats-check.html: paste text or open a PDF
// (read locally with pdf.js), run SEStatCheck, show / copy / download.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let last = null;
  const EXAMPLE = "Crayfish density was higher on rocky than on sandy shores, t(28) = 2.20, p = .036, d = 0.80. " +
    "The interaction was significant, F(2, 57) = 3.12, p < .05. Juvenile counts correlated with cobble cover, r(48) = .30, p = .034. " +
    "Habitat use differed from availability, χ2(2, N = 210) = 10.50, p = .005. Survival was lower in the warm treatment, t(18) = 1.20, p = .02.";

  function show(results, label) {
    const C = window.SEStatCheck;
    const summary = { total: results.length, ok: 0, error: 0, decision: 0, onetail: 0, skip: 0 };
    for (const r of results) { summary[r.status]++; if (r.decision) summary.decision++; }
    last = { results, summary, label };
    $("scOut").hidden = false;
    $("scSummary").textContent = C.summaryText(summary);
    $("scTable").innerHTML = results.length
      ? C.tableHtml(results, { pages: results.some((r) => r.page) })
      : `<p class="muted">Nothing found in the APA format this tool reads (like <code>t(28) = 2.20, p = .036</code>). Results only in tables, or written without degrees of freedom, can’t be checked.</p>`;
    $("scCopy").hidden = $("scCsv").hidden = !results.length;
    $("scOut").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const alpha = () => Number($("scAlpha").value) || 0.05;

  function runText() {
    const t = $("scText").value;
    if (!t.trim()) { $("scProgress").textContent = "Paste some text first (or open a PDF)."; return; }
    $("scProgress").textContent = "";
    show(window.SEStatCheck.run(t, { alpha: alpha() }).results, "pasted text");
  }

  async function runPdf(file) {
    const prog = $("scProgress");
    try {
      prog.textContent = "Opening the PDF…";
      const lib = await import("/pdfjs/build/pdf.mjs");
      lib.GlobalWorkerOptions.workerSrc = "/pdfjs/build/pdf.worker.mjs";
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const texts = [];
      for (let n = 1; n <= doc.numPages; n++) {
        prog.textContent = `Reading page ${n} of ${doc.numPages}…`;
        texts[n] = await window.SEStatCheck.textFromPage(await doc.getPage(n));
      }
      const oneTailed = texts.some((t) => t && window.SEStatCheck.mentionsOneTailed(t));
      const results = [];
      for (let n = 1; n <= doc.numPages; n++) for (const r of window.SEStatCheck.run(texts[n] || "", { alpha: alpha(), oneTailed }).results) results.push({ ...r, page: n });
      const chars = texts.join("").trim().length;
      prog.textContent = chars < 100 ? "This PDF has no text layer (a scan?) — open it in the PDF reader and use “Recognize text” first." : `${file.name}: ${doc.numPages} pages read.`;
      show(results, file.name);
    } catch (e) {
      prog.textContent = "Couldn't read this PDF: " + (e?.message || e);
    }
  }

  function status(msg) { const s = $("scStatus"); s.textContent = msg; setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, 3000); }

  function init() {
    $("scRun").addEventListener("click", runText);
    $("scExample").addEventListener("click", () => { $("scText").value = EXAMPLE; runText(); });
    $("scFile").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) runPdf(f); e.target.value = ""; });
    $("scAlpha").addEventListener("change", () => { if (last) { if (last.label === "pasted text") runText(); else $("scProgress").textContent = "Open the PDF again to apply the new α."; } });
    $("scTable").addEventListener("click", (e) => { if (e.target.closest(".sc-page")) e.preventDefault(); });
    $("scCopy").addEventListener("click", async () => {
      const C = window.SEStatCheck;
      const lines = last.results.map((r) => `${r.page ? "p. " + r.page + "\t" : ""}${C.reported(r)}\trecomputed p = ${C.fmtP(r.pComputed)}\t${r.decision ? "DECISION ERROR" : { ok: "consistent", onetail: "consistent if one-tailed", error: "INCONSISTENT", skip: "not checked" }[r.status]}${r.note ? " — " + r.note : ""}`);
      try { await navigator.clipboard.writeText(`Statistics check (${last.label})\n${C.summaryText(last.summary)}\n\n${lines.join("\n")}`); status("Copied"); } catch (_) { status("Copy blocked by the browser — use ↓ CSV"); }
    });
    $("scCsv").addEventListener("click", () => {
      const blob = new Blob(["﻿" + window.SEStatCheck.csv(last.results)], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (String(last.label).replace(/\.pdf$/i, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "text") + "-statcheck.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      status("Downloaded");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
