// scripts/sample-size.js — UI for sample-size.html (uses stats-lib.js + power-calc.js)
(function () {
  "use strict";
  const P = window.SEPower;
  const $ = (id) => document.getElementById(id);

  // Each test: effect-size label, Cohen's benchmarks, which fields apply
  const TESTS = {
    t2: { name: "independent-samples t-test", es: "Cohen's d", sym: "d", bench: [0.2, 0.5, 0.8], tails: true, ratio: true, unit: "per group", helper: "means",
      hint: "Difference between the two group means divided by their (pooled) standard deviation." },
    tp: { name: "paired-samples t-test", es: "Cohen's dz", sym: "dz", bench: [0.2, 0.5, 0.8], tails: true, unit: "pairs", helper: "paired",
      hint: "Mean of the differences divided by the standard deviation of the differences." },
    anova: { name: "one-way ANOVA (fixed effects)", es: "Cohen's f", sym: "f", bench: [0.1, 0.25, 0.4], groups: true, unit: "per group", helper: "eta",
      hint: "Spread of the group means relative to the spread within groups. f = √(η² / (1 − η²))." },
    corr: { name: "correlation (H0: ρ = 0)", es: "Correlation r", sym: "r", bench: [0.1, 0.3, 0.5], tails: true, unit: "total",
      hint: "The correlation you expect to find (Pearson's r)." },
    prop: { name: "comparison of two proportions (z-test, arcsine)", es: "Proportions", sym: "p", props: true, tails: true, unit: "per group",
      hint: "The expected proportion (e.g. survival, success rate) in each group." },
    chi: { name: "chi-square test", es: "Cohen's w", sym: "w", bench: [0.1, 0.3, 0.5], df: true, unit: "total",
      hint: "Effect size for a contingency table or goodness-of-fit test. df = (rows − 1) × (columns − 1)." },
  };

  const num = (id) => parseFloat(String($(id).value).replace(",", "."));
  const fmtP = (x) => (x >= 0.9995 ? ">0.999" : x.toFixed(3));
  // APA style: no leading zero, at least two decimals (.05, .80)
  const fmtA = (a) => { let t = String(a); if (/^0\.\d$/.test(t)) t += "0"; return t.replace(/^0\./, "."); };

  function readInputs() {
    const test = $("ssTest").value;
    const T = TESTS[test];
    const mode = document.querySelector('input[name="ssMode"]:checked').value;
    const o = {
      test, T, mode,
      es: num("ssEffect"),
      p1: num("ssP1"), p2: num("ssP2"),
      alpha: num("ssAlpha"),
      power: num("ssPower"),
      n: Math.round(num("ssN")),
      tails: Number($("ssTails").value),
      ratio: num("ssRatio") || 1,
      k: Math.round(num("ssGroups")),
      df: Math.round(num("ssDf")),
      dropout: Math.max(0, Math.min(90, num("ssDropout") || 0)),
    };
    return o;
  }

  function validate(o) {
    if (!(o.alpha > 0 && o.alpha < 0.5)) return "α must be between 0 and 0.5.";
    if (o.mode === "n" && !(o.power > o.alpha && o.power < 1)) return "Power must be between α and 1 (e.g. 0.80).";
    if (o.mode === "power" && !(o.n >= 2)) return "Enter a sample size of at least 2.";
    if (o.T.props) {
      if (!(o.p1 > 0 && o.p1 < 1 && o.p2 > 0 && o.p2 < 1)) return "Proportions must be between 0 and 1.";
      if (o.p1 === o.p2) return "The two proportions must differ.";
    } else {
      if (!(o.es > 0)) return "The effect size must be larger than 0.";
      if (o.test === "corr" && !(o.es < 1)) return "r must be smaller than 1.";
    }
    if (o.T.groups && !(o.k >= 2 && o.k <= 100)) return "Number of groups must be 2–100.";
    if (o.T.df && !(o.df >= 1 && o.df <= 500)) return "df must be 1 or more.";
    if (o.T.ratio && !(o.ratio > 0 && o.ratio <= 20)) return "Group size ratio must be between 0.05 and 20.";
    return null;
  }

  // power as a function of the "base" n (per group, pairs, or total — see unit)
  function powerFn(o) {
    switch (o.test) {
      case "t2": return (n) => P.powerT({ d: o.es, n1: n, n2: Math.max(2, Math.ceil(n * o.ratio)), alpha: o.alpha, tails: o.tails });
      case "tp": return (n) => P.powerT({ d: o.es, n1: n, alpha: o.alpha, tails: o.tails, paired: true });
      case "anova": return (n) => P.powerAnova({ f: o.es, k: o.k, N: n * o.k, alpha: o.alpha });
      case "corr": return (n) => P.powerCorr({ r: o.es, N: n, alpha: o.alpha, tails: o.tails });
      case "prop": return (n) => P.powerProp({ p1: o.p1, p2: o.p2, n, alpha: o.alpha, tails: o.tails });
      case "chi": return (n) => P.powerChisq({ w: o.es, df: o.df, N: n, alpha: o.alpha });
    }
  }
  const minN = (o) => (o.test === "corr" ? 4 : o.test === "anova" ? 2 : o.test === "chi" ? 2 : 2);

  function totals(o, n) {
    if (o.test === "t2") { const n2 = Math.max(2, Math.ceil(n * o.ratio)); return { n1: n, n2, total: n + n2 }; }
    if (o.test === "anova") return { total: n * o.k };
    if (o.test === "prop") return { total: 2 * n };
    return { total: n };
  }

  function sizeText(o, n) {
    const t = totals(o, n);
    if (o.test === "t2") return o.ratio === 1 ? `${n} per group (${t.total} in total)` : `${t.n1} in group 1 and ${t.n2} in group 2 (${t.total} in total)`;
    if (o.test === "anova") return `${n} per group (${t.total} in total, ${o.k} groups)`;
    if (o.test === "prop") return `${n} per group (${t.total} in total)`;
    if (o.test === "tp") return `${n} pairs (participants measured twice)`;
    return `${n} in total`;
  }

  function effectText(o) {
    if (o.T.props) return `p₁ = ${o.p1}, p₂ = ${o.p2} (Cohen's h = ${Math.abs(2 * Math.asin(Math.sqrt(o.p1)) - 2 * Math.asin(Math.sqrt(o.p2))).toFixed(2)})`;
    return `${o.T.sym} = ${o.es}`;
  }

  function methodsSentence(o, n, pw) {
    const tails = o.T.tails ? (o.tails === 2 ? "two-tailed " : "one-tailed ") : "";
    const extra = o.test === "anova" ? `, ${o.k} groups` : o.test === "chi" ? `, df = ${o.df}` : "";
    const dropTxt = o.dropout > 0
      ? ` Allowing for ${o.dropout}% dropout, we aim to recruit ${sizeText(o, Math.ceil(n / (1 - o.dropout / 100)))}.`
      : "";
    if (o.mode === "n") {
      return `An a priori power analysis for a ${tails}${o.T.name} (${effectText(o)}${extra}, α = ${fmtA(o.alpha)}, power = ${fmtA(o.power)}) indicated a required sample size of ${sizeText(o, n)}; achieved power ${fmtA(pw.toFixed(3))}.${dropTxt} Calculated with the ScienceEcosystem sample-size calculator (https://scienceecosystem.org/sample-size.html).`;
    }
    return `With ${sizeText(o, n)}, a ${tails}${o.T.name} has a power of ${fmtA(pw.toFixed(3))} to detect ${effectText(o)}${extra} at α = ${fmtA(o.alpha)} (ScienceEcosystem sample-size calculator, https://scienceecosystem.org/sample-size.html).`;
  }

  function curveSvg(fn, nMark, o) {
    const nMax = Math.max(10, Math.ceil(nMark * 2));
    const step = Math.max(1, Math.floor(nMax / 60));
    const pts = [];
    for (let n = minN(o); n <= nMax; n += step) pts.push([n, fn(n)]);
    const W = 520, H = 200, L = 40, B = 28, R = 10, Tm = 10;
    const x = (n) => L + (W - L - R) * (n - minN(o)) / Math.max(1, nMax - minN(o));
    const y = (p) => Tm + (H - Tm - B) * (1 - p);
    const line = pts.map(([n, p]) => `${x(n).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
    const grid = [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => `<line x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}" class="pc-grid"/><text x="${L - 6}" y="${y(p) + 4}" class="pc-lab" text-anchor="end">${p.toFixed(1)}</text>`).join("");
    const ticks = [minN(o), Math.round(nMax / 2), nMax].map((n) => `<text x="${x(n)}" y="${H - 8}" class="pc-lab" text-anchor="middle">${n}</text>`).join("");
    const pm = fn(nMark);
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Power rises with sample size; ${nMark} gives power ${pm.toFixed(2)}">
      ${grid}${ticks}
      <polyline points="${line}" class="pc-line"/>
      <line x1="${x(nMark)}" x2="${x(nMark)}" y1="${y(0)}" y2="${y(pm)}" class="pc-mark"/>
      <circle cx="${x(nMark)}" cy="${y(pm)}" r="4.5" class="pc-dot"/>
      <text x="${W - R}" y="${y(0) - 6}" class="pc-lab" text-anchor="end">sample size (${o.T.unit}) →</text>
    </svg>`;
  }

  function render() {
    const o = readInputs();
    const T = o.T;
    // show/hide fields
    $("ssEffectRow").hidden = !!T.props;
    $("ssPropRow").hidden = !T.props;
    $("ssTailsRow").hidden = !T.tails;
    $("ssRatioRow").hidden = !T.ratio;
    $("ssGroupsRow").hidden = !T.groups;
    $("ssDfRow").hidden = !T.df;
    $("ssPowerRow").hidden = o.mode !== "n";
    $("ssNRow").hidden = o.mode !== "power";
    $("ssDropoutRow").hidden = o.mode !== "n";
    $("ssNLabel").textContent = `Sample size (${T.unit})`;
    $("ssEffectLabel").textContent = T.es;
    $("ssEffectHint").textContent = T.hint;
    $("ssPropHint").textContent = T.hint;
    $("ssBench").innerHTML = T.bench ? ["small", "medium", "large"].map((w, i) =>
      `<button type="button" class="ss-bench${Number(o.es) === T.bench[i] ? " on" : ""}" data-v="${T.bench[i]}">${w} ${T.bench[i]}</button>`).join("") : "";
    $("ssHelperMeans").hidden = T.helper !== "means";
    $("ssHelperPaired").hidden = T.helper !== "paired";
    $("ssHelperEta").hidden = T.helper !== "eta";

    const err = validate(o);
    const out = $("ssResult");
    if (err) { out.innerHTML = `<p class="ss-error">${err}</p>`; return; }
    const fn = powerFn(o);
    let n, pw;
    if (o.mode === "n") {
      const r = P.solveN(fn, o.power, minN(o));
      if (!r) { out.innerHTML = `<p class="ss-error">The effect is too small to reach this power with fewer than 10 million participants.</p>`; return; }
      n = r.n; pw = r.power;
    } else {
      n = o.n; pw = fn(n);
    }
    const sentence = methodsSentence(o, n, pw);
    const withDrop = o.mode === "n" && o.dropout > 0 ? Math.ceil(n / (1 - o.dropout / 100)) : null;
    out.innerHTML = `
      ${o.mode === "n"
        ? `<p class="ss-big">${sizeText(o, n)}</p><p class="ss-sub">needed for power ${fmtA(o.power)} · achieved power <strong>${fmtP(pw)}</strong></p>`
          + (withDrop ? `<p class="ss-sub">Recruit <strong>${sizeText(o, withDrop)}</strong> to allow for ${o.dropout}% dropout.</p>` : "")
        : `<p class="ss-big">Power ${fmtP(pw)}</p><p class="ss-sub">with ${sizeText(o, n)} — ${pw >= 0.8 ? "meets the usual 0.80 target" : "below the usual 0.80 target"}</p>`}
      <div class="ss-curve">${curveSvg(fn, n, o)}</div>
      <p class="ss-methods-label">For your methods section</p>
      <p class="ss-methods" id="ssSentence">${sentence}</p>
      <button type="button" class="btn btn-secondary" id="ssCopy" style="font-size:.85rem;">Copy sentence</button>`;
    $("ssCopy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(sentence); $("ssCopy").textContent = "✓ Copied"; }
      catch (_) { $("ssCopy").textContent = "Select the text above to copy"; }
      setTimeout(() => { if ($("ssCopy")) $("ssCopy").textContent = "Copy sentence"; }, 2000);
    });
  }

  // Effect-size helpers
  function helperMeans() {
    const m1 = num("ssM1"), m2 = num("ssM2"), s1 = num("ssSd1"), s2 = num("ssSd2") || num("ssSd1");
    if ([m1, m2, s1].some((v) => !isFinite(v)) || s1 <= 0 || s2 <= 0) return;
    const pooled = Math.sqrt((s1 * s1 + s2 * s2) / 2);
    $("ssEffect").value = (Math.abs(m1 - m2) / pooled).toFixed(3);
    render();
  }
  function helperPaired() {
    const md = num("ssMdiff"), sd = num("ssSdDiff");
    if (!isFinite(md) || !(sd > 0)) return;
    $("ssEffect").value = (Math.abs(md) / sd).toFixed(3);
    render();
  }
  function helperEta() {
    const e = num("ssEta");
    if (!(e > 0 && e < 1)) return;
    $("ssEffect").value = Math.sqrt(e / (1 - e)).toFixed(3);
    render();
  }

  function init() {
    if (!P) return;
    // Remember-friendly: read test from ?test=
    const q = new URLSearchParams(location.search).get("test");
    if (q && TESTS[q]) $("ssTest").value = q;
    document.querySelectorAll("#ssForm input, #ssForm select").forEach((el) => {
      el.addEventListener("input", render);
      el.addEventListener("change", render);
    });
    $("ssTest").addEventListener("change", () => {
      const T = TESTS[$("ssTest").value];
      if (T.bench) $("ssEffect").value = T.bench[1];
      render();
    });
    $("ssBench").addEventListener("click", (e) => {
      const b = e.target.closest(".ss-bench");
      if (!b) return;
      $("ssEffect").value = b.dataset.v;
      render();
    });
    ["ssM1", "ssM2", "ssSd1", "ssSd2"].forEach((id) => $(id).addEventListener("input", helperMeans));
    ["ssMdiff", "ssSdDiff"].forEach((id) => $(id).addEventListener("input", helperPaired));
    $("ssEta").addEventListener("input", helperEta);
    render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
