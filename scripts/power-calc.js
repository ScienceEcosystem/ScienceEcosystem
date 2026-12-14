// scripts/power-calc.js — power / sample-size formulas (needs stats-lib.js).
// Conventions follow G*Power 3.1 (Faul et al., 2007/2009):
//   t-tests        noncentral t, δ = d·√(n1·n2/(n1+n2)) (two groups) or dz·√n
//   one-way ANOVA  noncentral F, λ = f²·N, df = (k−1, N−k)
//   chi-square     noncentral χ², λ = w²·N
//   correlation    Fisher z with the (n−3) and bias terms of R's pwr.r.test
//   2 proportions  arcsine / Cohen's h, as R's pwr.2p.test (normal approximation)
// Checked 2026-12-14 against R (pt/pf/pchisq with ncp — identical to 7
// digits) and G*Power: d=.5 two groups → 64/group (power .8015) · dz=.5
// paired → 34 · one-tailed → 51 · f=.25 k=3 → 53/group = 159 total (.8049)
// · w=.3 df=1 → 88 · r=.3 → 85 (pwr 84.07) · p .50 vs .65 → 170/group
(function () {
  "use strict";
  const S = window.SEStats;

  function powerT({ d, n1, n2, alpha, tails, paired }) {
    const df = paired ? n1 - 1 : n1 + n2 - 2;
    if (df < 1) return 0;
    const ncp = paired ? d * Math.sqrt(n1) : d * Math.sqrt(n1 * n2 / (n1 + n2));
    if (tails === 2) {
      const tc = S.qt(1 - alpha / 2, df);
      return (1 - S.pnt(tc, df, ncp)) + S.pnt(-tc, df, ncp);
    }
    const tc = S.qt(1 - alpha, df);
    return 1 - S.pnt(tc, df, Math.abs(ncp));
  }

  function powerAnova({ f, k, N, alpha }) {
    const d1 = k - 1, d2 = N - k;
    if (d2 < 1) return 0;
    const fc = S.qf(1 - alpha, d1, d2);
    return 1 - S.pnf(fc, d1, d2, f * f * N);
  }

  function powerChisq({ w, df, N, alpha }) {
    const xc = S.qchisq(1 - alpha, df);
    return 1 - S.pnchisq(xc, df, w * w * N);
  }

  function powerCorr({ r, N, alpha, tails }) {
    if (N < 4) return 0;
    // as R pwr.r.test: z' = atanh(r) + r/(2(n−1))
    const zr = Math.atanh(r) + r / (2 * (N - 1));
    const se = 1 / Math.sqrt(N - 3);
    if (tails === 2) {
      const rc = Math.sqrt(Math.pow(S.qt(alpha / 2, N - 2), 2) / (Math.pow(S.qt(alpha / 2, N - 2), 2) + N - 2));
      const zc = Math.atanh(rc) + rc / (2 * (N - 1));
      return S.pnorm((zr - zc) / se) + S.pnorm((-zr - zc) / se);
    }
    const rc = Math.sqrt(Math.pow(S.qt(alpha, N - 2), 2) / (Math.pow(S.qt(alpha, N - 2), 2) + N - 2));
    const zc = Math.atanh(rc) + rc / (2 * (N - 1));
    return S.pnorm((zr - zc) / se);
  }

  function powerProp({ p1, p2, n, alpha, tails }) {
    const h = Math.abs(2 * Math.asin(Math.sqrt(p1)) - 2 * Math.asin(Math.sqrt(p2)));
    const z = h * Math.sqrt(n / 2);
    if (tails === 2) {
      const zc = S.qnorm(1 - alpha / 2);
      return S.pnorm(z - zc) + S.pnorm(-z - zc);
    }
    return S.pnorm(z - S.qnorm(1 - alpha));
  }

  // Smallest n with power(n) ≥ target; power is increasing in n.
  function solveN(powerOf, target, nMin) {
    let lo = nMin, hi = nMin;
    if (powerOf(lo) >= target) return { n: lo, power: powerOf(lo) };
    while (powerOf(hi) < target) {
      lo = hi; hi *= 2;
      if (hi > 1e7) return null;
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (powerOf(mid) >= target) hi = mid; else lo = mid;
    }
    return { n: hi, power: powerOf(hi) };
  }

  window.SEPower = { powerT, powerAnova, powerChisq, powerCorr, powerProp, solveN };
})();
