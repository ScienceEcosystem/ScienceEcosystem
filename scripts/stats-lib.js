// scripts/stats-lib.js — distributions for the sample-size calculator.
// Exact noncentral t (Lenth's AS 243, as in R's pt(ncp=)), noncentral F and
// noncentral chi-square (Poisson mixtures), so results match G*Power.
// Exposes window.SEStats. Checked against G*Power/R values — see
// scripts/sample-size.js header and CLAUDE.md.
(function () {
  "use strict";
  const LN_SQRT_PI = 0.5723649429247001;

  function lgamma(x) {
    // Lanczos approximation (g=7, n=9)
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1;
    let a = c[0];
    const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  // Regularized incomplete beta I_x(a, b) (Numerical Recipes betacf)
  function betacf(x, a, b) {
    const MAXIT = 1000, EPS = 1e-15, FPMIN = 1e-300;
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  function ibeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(x, a, b) / a : 1 - bt * betacf(1 - x, b, a) / b;
  }

  // Regularized lower incomplete gamma P(a, x)
  function gammp(a, x) {
    if (x <= 0) return 0;
    const gln = lgamma(a);
    if (x < a + 1) {
      let ap = a, sum = 1 / a, del = sum;
      for (let n = 0; n < 2000; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-15) break; }
      return sum * Math.exp(-x + a * Math.log(x) - gln);
    }
    let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
    for (let i = 1; i < 2000; i++) {
      const an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
  }

  // Normal
  function erfc(x) {
    // W. J. Cody-style rational approximation via complementary error function (|err| < 1.2e-7 is not enough) —
    // use the high-precision continued fraction for |x| > 3, series otherwise.
    const z = Math.abs(x);
    let r;
    if (z < 3) {
      // erf series
      let sum = z, term = z, n = 0;
      while (Math.abs(term) > 1e-17 * Math.abs(sum) && n < 200) {
        n++;
        term *= -z * z / n;
        sum += term / (2 * n + 1);
      }
      r = 1 - 2 / Math.sqrt(Math.PI) * sum;
    } else {
      // continued fraction (Lentz)
      let f = z, C = z, D = 0;
      for (let i = 1; i < 300; i++) {
        const an = i / 2;
        D = z + an * D; D = 1 / D;
        C = z + an / C;
        const del = C * D;
        f *= del;
        if (Math.abs(del - 1) < 1e-16) break;
      }
      r = Math.exp(-z * z) / Math.sqrt(Math.PI) / f;
    }
    return x >= 0 ? r : 2 - r;
  }
  const pnorm = (x) => 0.5 * erfc(-x / Math.SQRT2);
  function qnorm(p) {
    // Acklam's algorithm + one Newton refinement
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425;
    let x;
    if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p <= 1 - pl) { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const e = pnorm(x) - p;
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
  }

  // Central t, F, chi-square
  function pt(t, df) {
    const x = df / (df + t * t);
    const tail = 0.5 * ibeta(x, df / 2, 0.5);
    return t >= 0 ? 1 - tail : tail;
  }
  const pf = (f, d1, d2) => (f <= 0 ? 0 : ibeta(d1 * f / (d1 * f + d2), d1 / 2, d2 / 2));
  const pchisq = (x, k) => gammp(k / 2, x / 2);

  // Generic quantile by bisection on a monotone CDF
  function quantile(cdf, p, lo, hi) {
    while (cdf(hi) < p) hi *= 2;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (cdf(mid) < p) lo = mid; else hi = mid;
      if (hi - lo < 1e-12 * Math.max(1, Math.abs(mid))) break;
    }
    return (lo + hi) / 2;
  }
  const qt = (p, df) => (p === 0.5 ? 0 : p > 0.5 ? quantile((t) => pt(t, df), p, 0, 10) : -quantile((t) => pt(t, df), 1 - p, 0, 10));
  const qf = (p, d1, d2) => quantile((f) => pf(f, d1, d2), p, 0, 10);
  const qchisq = (p, k) => quantile((x) => pchisq(x, k), p, 0, Math.max(10, k * 3));

  // Noncentral t CDF — AS 243 (Lenth 1989), following R's pnt.c
  function pnt(t, df, ncp) {
    if (!ncp) return pt(t, df);
    let negdel = false, tt = t, del = ncp;
    if (t < 0) { negdel = true; tt = -t; del = -ncp; }
    if (df > 4e5 || del * del > 2 * Math.LN2 * 1021) {
      const s = 1 / (4 * df);
      const v = pnorm((tt * (1 - s) - del) / Math.sqrt(1 + tt * tt * 2 * s));
      return negdel ? 1 - v : v;
    }
    const x = t * t / (t * t + df);
    let tnc = 0;
    if (x > 0) {
      const lambda = del * del;
      let p = 0.5 * Math.exp(-0.5 * lambda);
      let q = Math.sqrt(2 / Math.PI) * p * del;
      let s = 0.5 - p;
      if (s < 1e-7) s = -0.5 * Math.expm1(-0.5 * lambda);
      let a = 0.5;
      const b = 0.5 * df;
      const rxb = Math.pow(1 - x, b);
      const albeta = LN_SQRT_PI + lgamma(b) - lgamma(0.5 + b);
      let xodd = ibeta(x, a, b);
      let godd = 2 * rxb * Math.exp(a * Math.log(x) - albeta);
      tnc = b * x;
      let xeven = tnc < 2.2e-16 ? tnc : 1 - rxb;
      let geven = tnc * rxb;
      tnc = p * xodd + q * xeven;
      for (let it = 1; it <= 1000; it++) {
        a += 1;
        xodd -= godd;
        xeven -= geven;
        godd *= x * (a + b - 1) / a;
        geven *= x * (a + b - 0.5) / (a + 0.5);
        p *= lambda / (2 * it);
        q *= lambda / (2 * it + 1);
        tnc += p * xodd + q * xeven;
        s -= p;
        if (s < -1e-10) break;
        if (s <= 0 && it > 1) break;
        if (Math.abs(2 * s * (xodd - godd)) < 1e-12) break;
      }
    }
    tnc += pnorm(-del);
    const v = negdel ? 1 - tnc : tnc;
    return Math.min(1, Math.max(0, v));
  }

  // Poisson-mixture CDFs for noncentral F and chi-square
  function poissonMix(lambda, termFn) {
    const h = lambda / 2;
    if (h === 0) return termFn(0);
    const jMax = Math.ceil(h + 12 * Math.sqrt(h) + 60);
    let sum = 0;
    for (let j = 0; j <= jMax; j++) {
      const w = Math.exp(-h + j * Math.log(h) - lgamma(j + 1));
      sum += w * termFn(j);
    }
    return Math.min(1, Math.max(0, sum));
  }
  const pnf = (f, d1, d2, lambda) => (f <= 0 ? 0 : poissonMix(lambda, (j) => ibeta(d1 * f / (d1 * f + d2), d1 / 2 + j, d2 / 2)));
  const pnchisq = (x, k, lambda) => (x <= 0 ? 0 : poissonMix(lambda, (j) => gammp(k / 2 + j, x / 2)));

  window.SEStats = { lgamma, ibeta, gammp, pnorm, qnorm, pt, qt, pf, qf, pchisq, qchisq, pnt, pnf, pnchisq };
})();
