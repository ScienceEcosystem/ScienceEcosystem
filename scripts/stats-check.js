// scripts/stats-check.js — statcheck-style consistency check of reported
// statistics (after Nuijten et al. 2016, Behav Res Methods 48:1205; the R
// package statcheck). Finds APA-style results in text —
//   t(28) = 2.20, p = .036 · F(2, 57) = 3.12, p < .05 · r(48) = .30, p = .03
//   χ2(1, N = 90) = 4.1, p = .04 · z = 2.5, p = .012
// recomputes p from the test statistic and its degrees of freedom, and
// compares, allowing for the rounding of the reported numbers.
// Runs entirely in the browser. Needs scripts/stats-lib.js (window.SEStats).
// Exposes window.SEStatCheck = { normalize, extract, check, run }.
(function () {
  "use strict";
  const S = () => window.SEStats;

  // ───────── text clean-up ─────────
  // PDF text: minus signs as − – —, "=" as "¼" and "<" as "\u0003" in some
  // publisher fonts (Elsevier), ligatures, line breaks anywhere.
  function normalize(text) {
    return String(text || "")
      .replace(/­/g, "")                       // soft hyphen
      .replace(/[−–—‒‐‑]/g, "-")
      .replace(/¼(?=\s*[-.\d])/g, "=")          // ¼ used for =
      .replace(/\u0003(?=\s*[.\d])/g, "<")
      .replace(/[≤]/g, "<=").replace(/[≥]/g, ">=")
      .replace(/ | | | | /g, " ")
      .replace(/[χΧ]\s*²|[χΧ]\s*2\b|\bchi[- ]?square[d]?|\bchi\s*\^?\s*2/gi, "χ2")
      .replace(/(\d)\s*\.\s+(\d)/g, "$1.$2")         // "0. 036" from line breaks
      .replace(/\s+/g, " ");
  }

  // a number as written: "-2.20", ".036", "1,234.5" (thousands commas), "1.2e-5", "1.2 × 10-5"
  const NUM = String.raw`-?\s?(?:\d{1,3}(?:,\d{3})+|\d*)\.?\d+(?:\s?(?:[eE]|[×x*]\s?10\^?)\s?-?\s?\d+)?`;
  const DF = String.raw`\d+(?:\.\d+)?`;
  // between the statistic and p: at most one effect size (", d = 0.53",
  // ", η2p = .12", ", MSE = 4.1") or a confidence interval (", 95% CI [0.1, 0.9]")
  const BETWEEN = String.raw`(?:\s?[,;]\s?(?:[A-Za-z\u03b7\u03c9\u03b5\u03b2]{1,4}[p2\u00b2]?\s?=\s?-?\d*\.?\d+|\d{2}%\s?CI\s?[\[(][^\])]{0,40}[\])]))?`;
  const P = String.raw`${BETWEEN}\s?[,;:]?\s?(?:two-tailed\s|one-tailed\s)?(?:p|P)\s?(=|<=|>=|<|>)\s?(${NUM})`;
  const OP = String.raw`(=|<=|>=|<|>)`;
  const PATTERNS = [
    { type: "t", re: new RegExp(String.raw`\bt\s?\(\s?(${DF})\s?\)\s?${OP}\s?(${NUM})\s?${P}`, "g"), df: 1 },
    { type: "F", re: new RegExp(String.raw`\bF\s?\(\s?(${DF})\s?,\s?(${DF})\s?\)\s?${OP}\s?(${NUM})\s?${P}`, "g"), df: 2 },
    { type: "r", re: new RegExp(String.raw`\br\s?\(\s?(${DF})\s?\)\s?${OP}\s?(${NUM})\s?${P}`, "g"), df: 1 },
    { type: "χ2", re: new RegExp(String.raw`χ2\s?\(\s?(${DF})(?:\s?,\s?(?:N|n)\s?=\s?[\d,]+)?\s?\)\s?${OP}\s?(${NUM})\s?${P}`, "g"), df: 1 },
    { type: "z", re: new RegExp(String.raw`\b[zZ]\s?${OP}\s?(${NUM})\s?${P}`, "g"), df: 0 },
  ];

  function num(s) {
    const t = String(s).replace(/\s/g, "").replace(/,(?=\d{3}\b)/g, "");
    const m = t.match(/^(-?\d*\.?\d+)(?:(?:[eE]|[×x*]10\^?)(-?\d+))?$/);
    if (!m) return NaN;
    return m[2] != null ? parseFloat(m[1]) * Math.pow(10, parseInt(m[2], 10)) : parseFloat(m[1]);
  }
  // decimals as written (the rounding of the reported number)
  function decimals(s) {
    const t = String(s).replace(/\s/g, "");
    if (/[eE×x*]/.test(t)) { const m = t.match(/\.(\d+)/); return { sci: true, d: m ? m[1].length : 0 }; }
    const m = t.match(/\.(\d+)$/);
    return { sci: false, d: m ? m[1].length : 0 };
  }

  function extract(text) {
    const s = normalize(text);
    const out = [];
    for (const P of PATTERNS) {
      P.re.lastIndex = 0;
      let m;
      while ((m = P.re.exec(s))) {
        const g = m.slice(1);
        let df1 = null, df2 = null, k = 0;
        if (P.df >= 1) df1 = num(g[k++]);
        if (P.df === 2) df2 = num(g[k++]);
        const statOp = g[k++], statStr = g[k++].replace(/\s/g, ""), pOp = g[k++], pStr = g[k++].replace(/\s/g, "");
        const stat = num(statStr), p = num(pStr);
        if (!isFinite(stat) || !isFinite(p) || p > 1) continue;
        if ((df1 != null && !(df1 > 0)) || (df2 != null && !(df2 > 0))) continue;
        out.push({ type: P.type, df1, df2, statOp, statStr, stat, pOp, pStr, p, raw: m[0].trim(), index: m.index });
      }
    }
    return out.sort((a, b) => a.index - b.index);
  }

  // ───────── p from a test statistic ─────────
  function pFor(type, stat, df1, df2) {
    const st = S();
    const a = Math.abs(stat);
    if (type === "t") return st.ibeta(df1 / (df1 + a * a), df1 / 2, 0.5);           // two-tailed
    if (type === "z") return 2 * st.pnorm(-a);
    if (type === "F") return a <= 0 ? 1 : st.ibeta(df2 / (df2 + df1 * a), df2 / 2, df1 / 2); // upper tail
    if (type === "χ2") return a <= 0 ? 1 : Math.max(0, 1 - st.gammp(df1 / 2, a / 2));
    if (type === "r") {
      if (a >= 1) return 0;
      const t = a * Math.sqrt(df1 / (1 - a * a));
      return st.ibeta(df1 / (df1 + t * t), df1 / 2, 0.5);
    }
    return NaN;
  }

  // ───────── one result ─────────
  // The reported statistic 2.20 stands for anything in [2.195, 2.205), so
  // the true p lies in a range; the reported p is consistent if it fits
  // that range at its own rounding (p = .036 covers [.0355, .0365]).
  function check(x, opts = {}) {
    const alpha = opts.alpha ?? 0.05;
    const dec = decimals(x.statStr);
    const h = dec.sci ? 0 : 0.5 * Math.pow(10, -dec.d);
    let lo = Math.max(0, Math.abs(x.stat) - h), hi = Math.abs(x.stat) + h;
    if (x.type === "r") hi = Math.min(hi, 0.999999);
    const p0 = pFor(x.type, x.stat, x.df1, x.df2);
    // p falls as the statistic grows (all these tests)
    const pMax = pFor(x.type, lo, x.df1, x.df2), pMin = pFor(x.type, hi, x.df1, x.df2);
    const pd = decimals(x.pStr);
    const ph = pd.sci ? Math.abs(x.p) * 0.05 : 0.5 * Math.pow(10, -pd.d);
    const fits = (mn, mx) => {
      if (x.pOp === "=") return mx >= x.p - ph && mn <= x.p + ph;
      if (x.pOp === "<" || x.pOp === "<=") return mn < x.p || (x.pOp === "<=" && mn <= x.p);
      return mx > x.p || (x.pOp === ">=" && mx >= x.p);                       // > or >=
    };
    // a "<" or ">" on the statistic itself (t > 2) can't be checked exactly
    const statExact = x.statOp === "=";
    let status, note = "";
    if (x.pOp === "=" && x.p === 0) {
      status = fits(pMin, pMax) || pMin < Math.pow(10, -pd.d) / 2 ? "ok" : "error";
      note = "p is never exactly 0 — report p < .001";
    } else if (!statExact) status = "skip";
    else if (fits(pMin, pMax)) status = "ok";
    else if (x.type !== "F" && x.type !== "χ2" && fits(pMin / 2, pMax / 2)) {
      // as statcheck: a one-tailed reading only counts when the paper says it
      // used one-tailed (one-sided, directional) tests somewhere
      if (opts.oneTailed) { status = "onetail"; note = "Matches a one-tailed test (the paper mentions one-tailed tests)"; }
      else { status = "error"; note = "Would match a one-tailed test, but the paper doesn't say it used one"; }
    }
    else status = "error";
    // decision error: the mismatch moves the result across α
    const repSig = x.pOp === "=" ? x.p < alpha : (x.pOp === "<" || x.pOp === "<=") ? x.p <= alpha : false;
    const compSig = status === "onetail" ? pMax / 2 < alpha : pMax < alpha;
    const compNonSig = status === "onetail" ? pMin / 2 >= alpha : pMin >= alpha;
    let decision = false;
    if (status === "error") decision = (repSig && compNonSig) || (!repSig && (x.pOp === "=" || x.pOp === ">" || x.pOp === ">=") && compSig);
    return { ...x, pComputed: p0, pMin, pMax, status, decision, note };
  }

  const ONE_TAILED = /\bone[- ]?(?:tailed|sided)\b|\bdirectional (?:test|hypothes)/i;
  function mentionsOneTailed(text) { return ONE_TAILED.test(String(text || "")); }
  function run(text, opts = {}) {
    if (opts.oneTailed == null) opts = { ...opts, oneTailed: mentionsOneTailed(text) };
    const found = extract(text);
    const res = found.map((x) => check(x, opts));
    const sum = { total: res.length, ok: 0, error: 0, decision: 0, onetail: 0, skip: 0 };
    for (const r of res) { sum[r.status]++; if (r.decision) sum.decision++; }
    return { results: res, summary: sum };
  }

  // p formatted for display
  function fmtP(p) {
    if (!isFinite(p)) return "—";
    if (p < 0.0001) return p.toExponential(1).replace("e", "×10^");
    return p.toFixed(p < 0.001 ? 5 : 4).replace(/^0\./, ".");
  }

  // ───────── PDF page → text ─────────
  // pdf.js text pieces joined by their positions: a space only where there
  // is a real gap, so "2", ".20" from one number stay "2.20"
  async function textFromPage(page) {
    const tc = await page.getTextContent();
    let out = "", prev = null;
    for (const it of tc.items) {
      if (!it.str) { if (it.hasEOL) out += " "; continue; }
      const [a, b, , , e, f] = it.transform;
      const fs = Math.hypot(a, b) || 10;
      if (prev) {
        const sameLine = Math.abs(f - prev.f) < fs * 0.5;
        const gap = e - prev.end;
        if (!sameLine || gap > fs * 0.12 || gap < -fs) out += /-$/.test(out) && !sameLine && /^[a-z]/.test(it.str) ? "" : " ";
      }
      out += it.str;
      prev = { f, end: e + (it.width || 0) };
      if (it.hasEOL) { out += " "; prev = null; }
    }
    return out;
  }

  // ───────── shared output ─────────
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LABEL = { ok: "Consistent", onetail: "OK if one-tailed", error: "Inconsistent", skip: "Not checked" };
  function statusHtml(r) {
    if (r.status === "error" && r.decision) return `<span class="sc-st sc-dec" title="The reported p and the recomputed p fall on different sides of .05">✕ Decision error</span>`;
    const cls = { ok: "sc-ok", onetail: "sc-one", error: "sc-err", skip: "sc-skip" }[r.status];
    const mark = { ok: "✓", onetail: "~", error: "!", skip: "–" }[r.status];
    return `<span class="sc-st ${cls}">${mark} ${LABEL[r.status]}</span>`;
  }
  function reported(r) {
    const df = r.type === "F" ? `(${r.df1}, ${r.df2})` : r.type === "z" ? "" : `(${r.df1})`;
    return `${r.type === "χ2" ? "χ²" : r.type}${df} ${r.statOp} ${r.statStr}, p ${r.pOp} ${r.pStr}`;
  }
  function summaryText(sum) {
    if (!sum.total) return "No APA-style test results found.";
    const bits = [`${sum.ok} consistent`];
    if (sum.onetail) bits.push(`${sum.onetail} only if one-tailed`);
    bits.push(`${sum.error} inconsistent${sum.decision ? ` (${sum.decision} change the conclusion at p < .05)` : ""}`);
    if (sum.skip) bits.push(`${sum.skip} not checkable`);
    return `${sum.total} result${sum.total === 1 ? "" : "s"}: ` + bits.join(", ");
  }
  function tableHtml(results, opts = {}) {
    const rows = results.map((r, i) => `<tr class="sc-row-${r.decision ? "dec" : r.status}">
      ${opts.pages ? `<td>${r.page ? `<button type="button" class="sc-page" data-page="${r.page}" title="Go to page ${r.page}">p. ${r.page}</button>` : ""}</td>` : ""}
      <td><code>${esc(reported(r))}</code>${r.raw.length > reported(r).length + 12 ? `<div class="sc-raw muted">${esc(r.raw)}</div>` : ""}</td>
      <td class="sc-num">${esc(fmtP(r.pComputed))}</td>
      <td>${statusHtml(r)}${r.note ? `<div class="sc-note muted">${esc(r.note)}</div>` : ""}</td></tr>`).join("");
    return `<table class="sc-table"><thead><tr>${opts.pages ? "<th>Page</th>" : ""}<th>As reported</th><th>Recomputed p</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  function csv(results) {
    const c = (v) => { const t = String(v == null ? "" : v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const head = ["page", "test", "df1", "df2", "statistic", "reported_p", "recomputed_p", "recomputed_p_min", "recomputed_p_max", "result", "decision_error", "note", "text"];
    return [head.join(",")].concat(results.map((r) => [r.page || "", r.type, r.df1 ?? "", r.df2 ?? "", `${r.statOp} ${r.statStr}`, `${r.pOp} ${r.pStr}`,
      r.pComputed.toPrecision(4), r.pMin.toPrecision(4), r.pMax.toPrecision(4), LABEL[r.status], r.decision ? "yes" : "no", r.note, r.raw].map(c).join(","))).join("\r\n");
  }

  window.SEStatCheck = { normalize, extract, check, run, mentionsOneTailed, pFor, fmtP, textFromPage, tableHtml, summaryText, csv, reported };
})();
