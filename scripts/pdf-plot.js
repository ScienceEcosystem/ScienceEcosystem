// scripts/pdf-plot.js — "Plot → data" in the PDF reader (pdf-viewer.html).
//
// Draw a box around one chart and its data come back as numbers.
//  • Vector charts (most figures made in R, Python, Excel, Prism…): the
//    lines, markers and bars are read straight from the PDF's drawing
//    commands (pdf.js getOperatorList), so values are exact, not traced.
//    Axes are calibrated from the numeric tick labels in the PDF text,
//    snapped to the tick marks / grid lines next to them; linear and log.
//    Series are grouped by colour and style, named from the legend.
//  • Charts embedded as an image: set the axes by clicking two known points
//    on each, then click a line/point colour to trace it from the pixels.
//  • Any chart: click to add points by hand.
// Export as CSV (series, x, y) or copy for Excel/Sheets.
//
// Loaded after pdf-reader.js and pdf-table.js; uses the reader's globals
// (pdfDoc, scale, pdfjsLib). The analysis (window.SE_pdfPlot.core) is pure
// and also runs in Node for tests.
(function () {
  "use strict";
  const HAS_DOM = typeof document !== "undefined" && typeof document.createElement === "function";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const G = {
    pdfDoc: () => (typeof pdfDoc !== "undefined" ? pdfDoc : null),
    scale: () => (typeof scale !== "undefined" ? scale : 1.5),
    lib: () => (typeof pdfjsLib !== "undefined" ? pdfjsLib : null),
  };
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

  // ═════════════════ core (no DOM) ═════════════════

  // Every painted path and image on a page, in PDF user space.
  // shape = { subs:[{pts,ctl,closed,curved,rect}], stroke, fill, paint:'S'|'F'|'B', lw, bbox }
  function shapesFrom(ol, OPS) {
    const mul = (m, t) => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
    const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    let st = { ctm: [1, 0, 0, 1, 0, 0], fill: [0, 0, 0], stroke: [0, 0, 0], lw: 1 };
    const stack = [], shapes = [], images = [];
    let pending = [];
    const paintOf = {
      [OPS.stroke]: "S", [OPS.closeStroke]: "S", [OPS.fill]: "F", [OPS.eoFill]: "F",
      [OPS.fillStroke]: "B", [OPS.eoFillStroke]: "B", [OPS.closeFillStroke]: "B", [OPS.closeEOFillStroke]: "B",
    };
    const closing = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].filter((x) => x != null));
    const rgb = (a) => (a && a.length >= 3 ? [a[0], a[1], a[2]] : null);
    const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    for (let i = 0; i < ol.fnArray.length && shapes.length < 60000; i++) {
      const fn = ol.fnArray[i], a = ol.argsArray[i];
      if (fn === OPS.save) stack.push({ ...st });
      else if (fn === OPS.restore) st = stack.pop() || st;
      else if (fn === OPS.transform) st = { ...st, ctm: mul(st.ctm, a) };
      else if (fn === OPS.paintFormXObjectBegin) { stack.push({ ...st }); const m = a?.[0]; if (m && m.length === 6) st = { ...st, ctm: mul(st.ctm, Array.from(m)) }; }
      else if (fn === OPS.paintFormXObjectEnd) st = stack.pop() || st;
      else if (fn === OPS.setFillRGBColor) st = { ...st, fill: rgb(a) };
      else if (fn === OPS.setStrokeRGBColor) st = { ...st, stroke: rgb(a) };
      else if (fn === OPS.setFillTransparent) st = { ...st, fill: null };
      else if (fn === OPS.setStrokeTransparent) st = { ...st, stroke: null };
      else if (fn === OPS.setLineWidth) st = { ...st, lw: a[0] };
      else if (fn === OPS.setGState) { for (const [k, v] of a?.[0] || []) if (k === "LW") st = { ...st, lw: v }; }
      else if (imageOps.has(fn)) {
        const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ap(st.ctm, x, y));
        const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
        images.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
      else if (fn === OPS.constructPath) {
        const ops = a[0], co = a[1];
        let j = 0, cur = null, sub = null;
        const start = (p) => { sub = { pts: [p], ctl: [], closed: false, curved: false }; pending.push(sub); };
        for (const op of ops) {
          if (op === OPS.moveTo) { cur = ap(st.ctm, co[j], co[j + 1]); j += 2; start(cur); }
          else if (op === OPS.lineTo) { cur = ap(st.ctm, co[j], co[j + 1]); j += 2; if (!sub) start(cur); else sub.pts.push(cur); }
          else if (op === OPS.curveTo || op === OPS.curveTo2 || op === OPS.curveTo3) {
            const n = op === OPS.curveTo ? 6 : 4;
            const c = []; for (let k = 0; k < n; k += 2) c.push(ap(st.ctm, co[j + k], co[j + k + 1]));
            j += n;
            const end = c[c.length - 1];
            if (!sub) start(cur || end);
            sub.ctl.push(...c.slice(0, -1)); sub.pts.push(end); sub.curved = true; cur = end;
          }
          else if (op === OPS.rectangle) {
            const [x, y, w, h] = [co[j], co[j + 1], co[j + 2], co[j + 3]]; j += 4;
            const p = [ap(st.ctm, x, y), ap(st.ctm, x + w, y), ap(st.ctm, x + w, y + h), ap(st.ctm, x, y + h)];
            pending.push({ pts: p, ctl: [], closed: true, curved: false, rect: true });
            sub = null; cur = p[0];
          }
          else if (op === OPS.closePath) { if (sub) { sub.closed = true; cur = sub.pts[0]; sub = null; } }
        }
      }
      else if (fn === OPS.endPath) pending = [];
      else if (paintOf[fn]) {
        if (pending.length) {
          if (closing.has(fn)) pending.forEach((s) => { s.closed = true; });
          const paint = paintOf[fn];
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const s of pending) {
            let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
            for (const p of s.pts.concat(s.ctl)) { a0 = Math.min(a0, p[0]); b0 = Math.min(b0, p[1]); a1 = Math.max(a1, p[0]); b1 = Math.max(b1, p[1]); }
            s.bbox = [a0, b0, a1, b1];
            x0 = Math.min(x0, a0); y0 = Math.min(y0, b0); x1 = Math.max(x1, a1); y1 = Math.max(y1, b1);
          }
          shapes.push({ subs: pending, paint, stroke: paint === "F" ? null : st.stroke, fill: paint === "S" ? null : st.fill, lw: st.lw * scaleOf(st.ctm), bbox: [x0, y0, x1, y1], i: shapes.length });
        }
        pending = [];
      }
    }
    return { shapes, images };
  }

  // Reading direction as a quarter turn, and a frame where it is upright.
  function frame(q) {
    const t = q * Math.PI / 2, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t));
    return { q, to: (x, y) => [x * c + y * s, -x * s + y * c], from: (u, v) => [u * c - v * s, u * s + v * c] };
  }
  function textBox(it, F) {
    const [a, b, c, d, e, f] = it.transform;
    const dir = Math.atan2(b, a);
    const h = it.height || Math.hypot(c, d) || 8, w = it.width || 0;
    const q = ((Math.round(dir / (Math.PI / 2)) % 4) + 4) % 4;
    const rel = ((q - F.q) % 4 + 4) % 4;            // 0 upright in the frame, 1 = rotated left (reads bottom→top)
    const [u, v] = F.to(e, f);
    const ux = Math.cos(dir), uy = Math.sin(dir);
    const [cu, cv] = F.to(e + ux * w / 2 - uy * h * 0.35, f + uy * w / 2 + ux * h * 0.35);
    let box;
    if (rel === 0) box = [u, v - 0.2 * h, u + w, v + 0.8 * h];
    else if (rel === 1) box = [u - 0.8 * h, v, u + 0.2 * h, v + w];
    else if (rel === 3) box = [u - 0.2 * h, v - w, u + 0.8 * h, v];
    else box = [u - w, v - 0.8 * h, u, v + 0.2 * h];
    return { str: it.str, h, w, rel, u, v, cu, cv, box };
  }

  function parseNum(s) {
    let t = String(s).trim().replace(/[−‒–—]/g, "-").replace(/\s+/g, "");
    let pct = false;
    if (/%$/.test(t)) { pct = true; t = t.slice(0, -1); }
    if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
    else if (/^[-+]?\d+,\d+$/.test(t)) t = t.replace(",", ".");
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? { n, pct } : null;
  }

  // Numeric labels, with "10" + superscript n read as 10^n (log axes).
  function numericLabels(texts) {
    const used = new Set(), out = [];
    // "−" drawn as its own text item before the digits
    texts = texts.map((t, i) => {
      if (t.rel !== 0 || !/^[-\u2212\u2013]$/.test(t.str.trim())) return t;
      const k = texts.findIndex((s) => s !== t && s.rel === 0 && Math.abs(s.v - t.v) < 0.3 * t.h && s.box[0] >= t.box[2] - 1 && s.box[0] <= t.box[2] + 0.5 * t.h && /^\d/.test(s.str.trim()));
      if (k < 0) return t;
      const s = texts[k];
      texts[k] = { ...s, str: "", gone: true };
      const box = [t.box[0], Math.min(t.box[1], s.box[1]), s.box[2], Math.max(t.box[3], s.box[3])];
      return { ...s, str: "-" + s.str.trim(), box, w: box[2] - box[0], cu: (box[0] + box[2]) / 2, u: box[0] };
    }).filter((t) => !t.gone && t.str);
    texts.forEach((t, i) => {
      if (used.has(i)) return;
      const p = parseNum(t.str);
      if (!p) return;
      if (t.rel === 0 && t.str.trim() === "10") {
        const k = texts.findIndex((s, j) => j !== i && !used.has(j) && s.rel === 0 && /^[-−]?\d+$/.test(s.str.trim()) && s.h < t.h * 0.9 &&
          s.u >= t.box[2] - 1 && s.u <= t.box[2] + t.h * 0.8 && s.v > t.v + 0.15 * t.h && s.v < t.v + t.h);
        if (k >= 0) {
          used.add(k);
          const e = Number(texts[k].str.trim().replace("−", "-"));
          out.push({ ...t, box: [t.box[0], t.box[1], texts[k].box[2], Math.max(t.box[3], texts[k].box[3])], val: Math.pow(10, e), pow: true });
          return;
        }
      }
      out.push({ ...t, val: p.n });
    });
    return out;
  }

  function fitAxis(pos, val) {
    const n = pos.length;
    const tryFit = (vs) => {
      const mp = pos.reduce((s, x) => s + x, 0) / n, mv = vs.reduce((s, x) => s + x, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (pos[i] - mp) * (vs[i] - mv); sxx += (pos[i] - mp) ** 2; }
      if (!sxx) return null;
      const b = sxy / sxx, a = mv - b * mp;
      const range = Math.max(...vs) - Math.min(...vs) || 1;
      const err = Math.max(...vs.map((v, i) => Math.abs(a + b * pos[i] - v))) / range;
      return { a, b, err };
    };
    const lin = tryFit(val);
    if (lin && (n === 2 || lin.err < 0.012)) return { ...lin, log: false };
    if (val.every((v) => v > 0)) {
      const lg = tryFit(val.map((v) => Math.log10(v)));
      if (lg && lg.err < 0.012) return { ...lg, log: true };
    }
    return null;
  }

  // Split a run of labels (sorted by position) into monotonic, evenly growing pieces.
  function monotonicRuns(labels) {
    const runs = [];
    let run = [];
    for (const l of labels) {
      const last = run[run.length - 1];
      const dir = run.length >= 2 ? Math.sign(run[1].val - run[0].val) : 0;
      const d = last ? Math.sign(l.val - last.val) : 0;
      if (last && (!d || (dir && d !== dir))) { runs.push(run); run = []; }
      run.push(l);
    }
    if (run.length) runs.push(run);
    return runs.filter((r) => r.length >= 2);
  }

  function cluster(items, key, tol) {
    const s = [...items].sort((a, b) => key(a) - key(b));
    const out = [];
    for (const it of s) {
      const last = out[out.length - 1];
      if (last && Math.abs(key(it) - key(last[last.length - 1])) <= tol(it)) last.push(it);
      else out.push([it]);
    }
    return out;
  }

  // Straight horizontal/vertical segments in frame coords: ticks, grid lines, axes.
  function straightLines(shapes) {
    const H = [], V = [];
    for (const sh of shapes) {
      if (sh.paint === "F" && !sh.subs.some((s) => s.rect)) continue;
      for (const s of sh.subs) {
        if (s.curved) continue;
        const p = s.fpts;
        if (s.rect || (sh.paint !== "S" && s.closed && p.length >= 4)) {
          const [u0, v0, u1, v1] = s.fbox;
          if (v1 - v0 < 1.2 && u1 - u0 > 1) H.push({ v: (v0 + v1) / 2, u0, u1 });
          else if (u1 - u0 < 1.2 && v1 - v0 > 1) V.push({ u: (u0 + u1) / 2, v0, v1 });
          continue;
        }
        for (let k = 1; k < p.length; k++) {
          const [a, b] = [p[k - 1], p[k]];
          if (Math.abs(a[1] - b[1]) < 0.15 && Math.abs(a[0] - b[0]) > 1) H.push({ v: (a[1] + b[1]) / 2, u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]) });
          else if (Math.abs(a[0] - b[0]) < 0.15 && Math.abs(a[1] - b[1]) > 1) V.push({ u: (a[0] + b[0]) / 2, v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) });
        }
      }
    }
    return { H, V };
  }

  function calibrate(labels, lines) {
    // X: labels sharing a baseline, read left → right
    let best = { x: null, y: null };
    const up = labels.filter((l) => l.rel === 0);
    for (const grp of cluster(up, (l) => l.v, (l) => 0.3 * l.h)) {
      for (const run of monotonicRuns([...grp].sort((a, b) => a.cu - b.cu))) {
        const pos = run.map((l) => {
          const tol = Math.max(0.35 * l.w, 1.5);
          const c = lines.V.filter((s) => Math.abs(s.u - l.cu) <= tol && s.v1 >= l.box[3] - 1 && s.v0 <= l.box[3] + 4 * l.h)
            .sort((a, b) => Math.abs(a.u - l.cu) - Math.abs(b.u - l.cu))[0];
          return c ? { p: c.u, snap: true } : { p: l.cu, snap: false };
        });
        const fit = fitAxis(pos.map((p) => p.p), run.map((l) => l.val));
        if (!fit) continue;
        const snapped = pos.filter((p) => p.snap).length;
        const score = run.length + (snapped * 2 >= run.length ? 0.5 : 0);
        const lowV = Math.min(...run.map((l) => l.v));
        if (!best.x || score > best.x.score + 1e-9 || (Math.abs(score - best.x.score) < 1e-9 && lowV < best.x.lowV))
          best.x = { ...fit, score, lowV, labels: run, pos: pos.map((p) => p.p), snapped, top: Math.max(...run.map((l) => l.box[3])) };
      }
    }
    // Y: upright labels sharing a right edge, or labels turned 90° sharing a baseline
    const yGroups = [
      ...cluster(labels.filter((l) => l.rel === 0), (l) => l.box[2], (l) => 0.6 * l.h),
      ...cluster(labels.filter((l) => l.rel === 1), (l) => l.u, (l) => 0.4 * l.h),
    ];
    for (const grp of yGroups) {
      for (const run of monotonicRuns([...grp].sort((a, b) => a.cv - b.cv))) {
        const pos = run.map((l) => {
          const tol = Math.max(0.35 * l.h, 1.5);
          const c = lines.H.filter((s) => Math.abs(s.v - l.cv) <= tol && s.u1 >= l.box[2] - 1 && s.u0 <= l.box[2] + 4 * l.h)
            .sort((a, b) => Math.abs(a.v - l.cv) - Math.abs(b.v - l.cv))[0];
          return c ? { p: c.v, snap: true } : { p: l.cv, snap: false };
        });
        const fit = fitAxis(pos.map((p) => p.p), run.map((l) => l.val));
        if (!fit) continue;
        const snapped = pos.filter((p) => p.snap).length;
        const score = run.length + (snapped * 2 >= run.length ? 0.5 : 0);
        const leftU = Math.min(...run.map((l) => l.box[0]));
        if (!best.y || score > best.y.score + 1e-9 || (Math.abs(score - best.y.score) < 1e-9 && leftU < best.y.leftU))
          best.y = { ...fit, score, leftU, labels: run, pos: pos.map((p) => p.p), snapped, right: Math.max(...run.map((l) => l.box[2])) };
      }
    }
    // two or more full axes side by side / stacked = more than one chart in the box
    best.multi = false;
    {
      const xr = [], yr = [];
      for (const grp of cluster(up, (l) => l.v, (l) => 0.3 * l.h)) for (const run of monotonicRuns([...grp].sort((a, b) => a.cu - b.cu))) if (run.length >= 3) xr.push(run);
      for (const grp of yGroups) for (const run of monotonicRuns([...grp].sort((a, b) => a.cv - b.cv))) if (run.length >= 3) yr.push(run);
      best.multi = xr.length > 1 || yr.length > 1;
    }
    // a lone pair is too easy to get wrong (legend entries, panel letters…)
    if (best.x && best.x.labels.length < 3 && !best.x.snapped) best.x = null;
    if (best.y && best.y.labels.length < 3 && !best.y.snapped) best.y = null;
    return best;
  }

  const toVal = (ax, p) => (ax.log ? Math.pow(10, ax.a + ax.b * p) : ax.a + ax.b * p);
  const nearWhite = (c) => !c || Math.min(c[0], c[1], c[2]) >= 235;
  const hex = (c) => (c ? "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("") : "#000000");

  // The whole analysis for one box. rect is in PDF user space.
  function analyze({ shapes, images }, items, rect) {
    const inRect = (x, y, pad = 0) => x >= rect[0] - pad && x <= rect[2] + pad && y >= rect[1] - pad && y <= rect[3] + pad;
    // reading direction: the most common among text inside the box
    const raw = items.filter((it) => it.str && it.str.trim() && it.transform && inRect(it.transform[4], it.transform[5], 2));
    const qs = [0, 0, 0, 0];
    items.forEach((it) => { if (it.str && it.transform) qs[((Math.round(Math.atan2(it.transform[1], it.transform[0]) / (Math.PI / 2)) % 4) + 4) % 4] += it.str.length; });
    const F = frame(qs.indexOf(Math.max(...qs)));
    const [ra, rb] = [F.to(rect[0], rect[1]), F.to(rect[2], rect[3])];
    const R = [Math.min(ra[0], rb[0]), Math.min(ra[1], rb[1]), Math.max(ra[0], rb[0]), Math.max(ra[1], rb[1])];
    const texts = raw.map((it) => textBox(it, F));
    const inR = (u, v, pad = 0) => u >= R[0] - pad && u <= R[2] + pad && v >= R[1] - pad && v <= R[3] + pad;

    // shapes inside the box, in frame coords
    const sh = [];
    for (const s of shapes) {
      const cx = (s.bbox[0] + s.bbox[2]) / 2, cy = (s.bbox[1] + s.bbox[3]) / 2;
      if (!inRect(cx, cy, 1)) continue;
      const subs = s.subs.map((b) => {
        const fpts = b.pts.map((p) => F.to(p[0], p[1]));
        const all = fpts.concat(b.ctl.map((p) => F.to(p[0], p[1])));
        const us = all.map((p) => p[0]), vs = all.map((p) => p[1]);
        return { ...b, fpts, fbox: [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] };
      });
      sh.push({ ...s, subs });
    }
    const lines = straightLines(sh);
    const labels = numericLabels(texts.filter((t) => inR(t.cu, t.cv, 1)));
    const cal = calibrate(labels, lines);

    // plotting area: right of the y tick labels, above the x tick labels
    const fr = [R[0], R[1], R[2], R[3]];
    if (cal.y) fr[0] = Math.max(fr[0], cal.y.right + 0.5);
    if (cal.x) fr[1] = Math.max(fr[1], cal.x.top + 0.5);
    const inFr = (u, v, pad = 1) => u >= fr[0] - pad && u <= fr[2] + pad && v >= fr[1] - pad && v <= fr[3] + pad;
    const frW = fr[2] - fr[0], frH = fr[3] - fr[1];
    const mk = Math.max(3, Math.min(16, 0.07 * Math.min(frW, frH)));   // largest marker size

    // ── classify ──
    const markers = [], polylines = [], bars = [], areas = [], hsegs = [];
    const axisAligned = (p) => p.every((q, k) => !k || Math.abs(q[0] - p[k - 1][0]) < 0.15 || Math.abs(q[1] - p[k - 1][1]) < 0.15);
    for (const s of sh) {
      const col = s.paint === "S" ? s.stroke : s.fill;
      if (nearWhite(col)) continue;
      const big = s.subs.filter((b) => Math.max(b.fbox[2] - b.fbox[0], b.fbox[3] - b.fbox[1]) > mk);
      if (!big.length) {
        // all small: marker(s). Overlapping pieces form one marker; a lone straight dash is a tick, not a marker.
        const groups = [];
        for (const b of s.subs) {
          const g = groups.find((G0) => b.fbox[0] <= G0.box[2] + 0.3 && b.fbox[2] >= G0.box[0] - 0.3 && b.fbox[1] <= G0.box[3] + 0.3 && b.fbox[3] >= G0.box[1] - 0.3);
          if (g) { g.subs.push(b); g.box = [Math.min(g.box[0], b.fbox[0]), Math.min(g.box[1], b.fbox[1]), Math.max(g.box[2], b.fbox[2]), Math.max(g.box[3], b.fbox[3])]; }
          else groups.push({ subs: [b], box: [...b.fbox] });
        }
        for (const g of groups) {
          const w = g.box[2] - g.box[0], h = g.box[3] - g.box[1];
          if (Math.max(w, h) < 0.8) continue;
          const one = g.subs.length === 1 && !g.subs[0].closed && !g.subs[0].curved && g.subs[0].fpts.length <= 2;
          if (one) {
            const p = g.subs[0].fpts;
            if (p.length === 2 && Math.abs(p[0][1] - p[1][1]) < 0.15) hsegs.push({ u0: g.box[0], u1: g.box[2], v: p[0][1], color: col, lw: s.lw });
            continue;
          }
          const cu = (g.box[0] + g.box[2]) / 2, cv = (g.box[1] + g.box[3]) / 2;
          if (!inFr(cu, cv)) continue;
          markers.push({ u: cu, v: cv, w, h, color: col, paint: s.paint, curved: g.subs.some((b) => b.curved), key: `m|${s.paint}|${hex(col)}|${Math.round(w * 2)}|${Math.round(h * 2)}` });
        }
        continue;
      }
      for (const b of s.subs) {
        const [u0, v0, u1, v1] = b.fbox, w = u1 - u0, h = v1 - v0;
        const p = b.fpts;
        const isRect = b.rect || (b.closed && !b.curved && p.length >= 4 && p.length <= 5 && axisAligned(p.concat([p[0]])));
        if (s.paint !== "S" && isRect) {
          if (w * h > 0.4 * frW * frH) continue;                     // panel background
          if (Math.max(w, h) <= mk) continue;
          if (!inFr((u0 + u1) / 2, (v0 + v1) / 2)) continue;
          bars.push({ u0, v0, u1, v1, color: s.fill, key: `b|${hex(s.fill)}` });
          continue;
        }
        if (s.paint === "S" && !b.closed) {
          if (p.length < 2) continue;
          if (axisAligned(p) && p.length <= 5) {                      // axes, ticks, grid, error bars, frames
            if (p.length === 2 && Math.abs(p[0][1] - p[1][1]) < 0.15) hsegs.push({ u0, u1, v: p[0][1], color: col, lw: s.lw });
            continue;
          }
          const pts = p.filter((q) => inFr(q[0], q[1], 0.5));
          if (pts.length >= 2) polylines.push({ pts, color: col, lw: s.lw, key: `l|${hex(col)}|${Math.round(s.lw * 4)}` });
          continue;
        }
        if (s.paint === "S" && b.closed && isRect) continue;          // frame box
        if (p.length >= 6 && s.paint !== "S" && w * h < 0.6 * frW * frH) areas.push({ pts: p, color: s.fill, key: `a|${hex(s.fill)}` });
      }
    }

    // ── legend: a sample with text right next to it names its series and isn't data ──
    const names = {};
    const tickSet = new Set([...(cal.x?.labels || []), ...(cal.y?.labels || [])].map((l) => `${l.str}|${l.u.toFixed(1)}|${l.v.toFixed(1)}`));
    const rowTexts = texts.filter((t) => t.rel === 0 && !tickSet.has(`${t.str}|${t.u.toFixed(1)}|${t.v.toFixed(1)}`));
    const legendText = (u1, v, size) => {
      const c = rowTexts.filter((t) => t.box[0] >= u1 - 0.5 && t.box[0] <= u1 + Math.max(3 * size, 2.5 * t.h) && Math.abs((t.box[1] + t.box[3]) / 2 - v) <= 0.6 * t.h)
        .sort((a, b) => a.box[0] - b.box[0]);
      if (!c.length) return null;
      // the rest of that line of text
      let s = c[0].str, end = c[0].box[2];
      for (const t of rowTexts.filter((t) => t !== c[0] && Math.abs(t.v - c[0].v) < 0.3 * t.h && t.box[0] >= end - 0.5).sort((a, b) => a.box[0] - b.box[0])) {
        if (t.box[0] - end > 1.5 * t.h) break;
        // a space at a gap, or where the size changes (BERT + subscript BASE → "BERT BASE")
        const sizeChange = Math.abs(t.h - c[0].h) > 0.15 * c[0].h;
        s += (t.box[0] - end > 0.15 * t.h || sizeChange ? " " : "") + t.str; end = t.box[2];
      }
      return s.trim();
    };
    const keep = (arr, size, center) => arr.filter((m) => {
      const [u1, v] = center(m);
      const nm = legendText(u1, v, size(m));
      if (!nm) return true;
      names[m.key] = names[m.key] || nm; m.legendName = nm; return false;
    });
    const mk2 = keep(markers, (m) => m.w, (m) => [m.u + m.w / 2, m.v]);
    // a group of the same marker style with one sample beside text
    const legendLines = hsegs.filter((s) => s.u1 - s.u0 < 0.2 * frW).map((s) => ({ ...s, name: legendText(s.u1, s.v, s.u1 - s.u0) })).filter((s) => s.name);
    legendLines.forEach((s) => { names[`l|${hex(s.color)}|${Math.round(s.lw * 4)}`] = names[`l|${hex(s.color)}|${Math.round(s.lw * 4)}`] || s.name; });
    // legend markers drawn on top of the legend line sample (marker + line legends)
    for (const m of mk2.slice()) {
      const s = legendLines.find((L) => Math.abs(L.v - m.v) < 1 && m.u >= L.u0 - 1 && m.u <= L.u1 + 1);
      if (s) { names[m.key] = names[m.key] || s.name; mk2.splice(mk2.indexOf(m), 1); }
    }
    const bars2 = keep(bars, (b) => Math.max(b.u1 - b.u0, b.v1 - b.v0), (b) => [b.u1, (b.v0 + b.v1) / 2]);
    const polys2 = polylines.filter((p) => {
      if (p.pts.length > 3) return true;
      const L = p.pts[p.pts.length - 1];
      const nm = legendText(Math.max(...p.pts.map((q) => q[0])), L[1], 10);
      if (nm) { names[p.key] = names[p.key] || nm; return false; }
      return true;
    });

    // ── series ──
    const series = [];
    const groupBy = (arr) => { const m = new Map(); arr.forEach((x) => { if (!m.has(x.key)) m.set(x.key, []); m.get(x.key).push(x); }); return m; };
    for (const [key, ps] of groupBy(polys2)) series.push({ key, type: "line", color: ps[0].color, pts: ps.flatMap((p) => p.pts.map((q) => [q[0], q[1]])), parts: ps.length });
    for (const [key, ms] of groupBy(mk2)) {
      const pts = ms.map((m) => [m.u, m.v]);
      // markers sitting on a line's vertices are that line's markers
      const line = series.find((s) => s.type === "line" && s.color && ms[0].color && hex(s.color) === hex(ms[0].color));
      if (line) {
        // a triangle's box isn't centred on its point, so allow a third of the marker size
        const tol = Math.max(0.6, 0.35 * Math.max(ms[0].w, ms[0].h));
        const hit = pts.filter((p) => line.pts.some((q) => Math.abs(q[0] - p[0]) < tol && Math.abs(q[1] - p[1]) < tol)).length;
        if (hit >= 0.8 * pts.length) { line.markers = true; names[line.key] = names[line.key] || names[key]; continue; }
      }
      series.push({ key, type: "points", color: ms[0].color, pts: pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]) });
    }
    // bars: vertical when most share a bottom edge, horizontal when most share a left edge
    if (bars2.length) {
      const near = (a, b) => Math.abs(a - b) < 0.75;
      const mode = (vals) => { let best = null, n = 0; vals.forEach((x) => { const c = vals.filter((y) => near(x, y)).length; if (c > n) { n = c; best = x; } }); return [best, n]; };
      const [bot, nb] = mode(bars2.flatMap((b) => [b.v0, b.v1]));
      const [left, nl] = mode(bars2.flatMap((b) => [b.u0, b.u1]));
      const vertical = nb >= nl;
      const base = vertical ? bot : left;
      // category labels: the row of text just past the baseline
      let cats = [];
      if (vertical && !cal.x) {
        const below = texts.filter((t) => t.cv < base - 0.5 && t.cv > base - 60 && inR(t.cu, t.cv, 1) && !parseNum(t.str));
        const rows = cluster(below, (t) => -t.cv, (t) => 0.5 * t.h);
        cats = rows[0] || [];
      } else if (!vertical && !cal.y) {
        const left2 = texts.filter((t) => t.cu < base - 0.5 && inR(t.cu, t.cv, 1) && !parseNum(t.str));
        const cols = cluster(left2, (t) => -(t.rel === 0 ? t.box[2] : t.cu), (t) => 0.8 * t.h);
        cats = cols[0] || [];
      }
      for (const [key, bs] of groupBy(bars2)) {
        const pts = bs.map((b) => {
          const far = vertical ? (near(b.v0, base) ? b.v1 : b.v0) : (near(b.u0, base) ? b.u1 : b.u0);
          const mid = vertical ? (b.u0 + b.u1) / 2 : (b.v0 + b.v1) / 2;
          const cat = cats.length ? cats.slice().sort((a, c) => Math.abs((vertical ? a.cu : a.cv) - mid) - Math.abs((vertical ? c.cu : c.cv) - mid))[0] : null;
          return vertical ? [mid, far, cat?.str] : [far, mid, cat?.str];
        }).sort((a, b) => (vertical ? a[0] - b[0] : b[1] - a[1]));
        series.push({ key, type: "bars", color: bs[0].color, pts, vertical, base });
      }
    }
    // R's type="b": short dashes between the points — the points are the data
    for (const L of series.filter((x) => x.type === "line")) {
      const parts = polys2.filter((p) => p.key === L.key);
      if (parts.length >= 3 && parts.every((p) => p.pts.length === 2) && series.some((x) => x.type === "points" && hex(x.color) === hex(L.color))) L.off = true;
    }
    for (const [key, as] of groupBy(areas)) series.push({ key, type: "area", color: as[0].color, pts: as.flatMap((a) => a.pts.map((q) => [q[0], q[1]])), off: true });

    const typeName = { line: "Line", points: "Points", bars: "Bars", area: "Area" };
    series.forEach((s, i) => {
      s.name = names[s.key] || `${typeName[s.type]} ${hex(s.color)}`;
      if (s.pts.length < 2 && s.type !== "bars") s.off = true;
    });
    series.sort((a, b) => (a.off ? 1 : 0) - (b.off ? 1 : 0) || b.pts.length - a.pts.length);
    const imageArea = images.reduce((s, im) => {
      const w = Math.max(0, Math.min(im[2], rect[2]) - Math.max(im[0], rect[0])), h = Math.max(0, Math.min(im[3], rect[3]) - Math.max(im[1], rect[1]));
      return s + w * h;
    }, 0);
    const raster = imageArea > 0.35 * (rect[2] - rect[0]) * (rect[3] - rect[1]) && !series.some((s) => !s.off && s.type !== "area");
    return { F, R, fr, cal, series, raster, texts, multi: cal.multi };
  }

  // ═════════════════ UI ═════════════════
  let mode = null;            // "box" | "cal" | "pick" | "add"
  let P = null;               // current plot
  let cacheDoc = null, cache = {};

  function pageData(n) {
    const doc = G.pdfDoc();
    if (cacheDoc !== doc) { cacheDoc = doc; cache = {}; }
    if (!cache[n]) cache[n] = (async () => {
      const page = await doc.getPage(n);
      const [tc, ol] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
      return { page, items: tc.items.filter((it) => it.str && it.str.trim() && it.transform), shapes: shapesFrom(ol, G.lib().OPS) };
    })();
    cache[n].catch(() => { delete cache[n]; });
    return cache[n];
  }
  const wrapFor = (n) => document.querySelector(`#pdfPages .pdf-page-wrap[data-page="${n}"]`);
  const viewportFor = (page) => page.getViewport({ scale: G.scale() || 1.5 });

  // Axis in use: manual calibration wins over the automatic one.
  function axis(which) {
    const m = P?.manual?.[which];
    if (m && m.ok) return m.fit;
    return P?.res?.cal?.[which] || null;
  }
  function manualFit(m) {
    if (!m || m.p1 == null || m.p2 == null || !Number.isFinite(m.v1) || !Number.isFinite(m.v2) || Math.abs(m.p2 - m.p1) < 1e-6) return null;
    if (m.log && (m.v1 <= 0 || m.v2 <= 0)) return null;
    const a1 = m.log ? Math.log10(m.v1) : m.v1, a2 = m.log ? Math.log10(m.v2) : m.v2;
    const b = (a2 - a1) / (m.p2 - m.p1);
    return { a: a1 - b * m.p1, b, log: !!m.log, manual: true };
  }
  // Rounding follows how finely a chart can be drawn or read: 0.2 pt when the
  // value comes from the PDF's drawing (R writes coordinates to 0.01 pt), 1 pt
  // when it was clicked or traced from pixels. More digits would be noise.
  function digitsFor(ax, exact) {
    if (!ax) return { d: 3 };
    const step = Math.abs(ax.b) * (exact ? 0.2 : 1);          // axis units (or log10 units) per step
    if (!step) return { d: 3 };
    if (ax.log) return { sig: Math.max(2, Math.min(8, Math.ceil(-Math.log10(step * 2.303)) + 1)) };
    return { d: Math.max(0, Math.min(8, Math.ceil(-Math.log10(step)))) };
  }
  const fmt = (v, r) => (r.sig ? Number(v.toPrecision(r.sig)).toString() : Number(v.toFixed(r.d)).toString());

  function rows() {
    if (!P?.res) return [];
    const ax = axis("x"), ay = axis("y");
    const out = [];
    const all = P.res.series.concat(P.extra || []).filter((s) => !s.off);
    for (const s of all) {
      const exact = !(s.key === "manual" || s.key.startsWith("trace"));
      const dx = digitsFor(ax, exact), dy = digitsFor(ay, exact);
      for (const p of s.pts) {
        const x = p[2] != null && !ax ? p[2] : ax ? fmt(toVal(ax, p[0]), dx) : "";
        const y = ay ? fmt(toVal(ay, p[1]), dy) : "";
        out.push([s.name, x, y]);
      }
    }
    return out;
  }

  async function extract(pageNum, rect, preset) {
    const { page, items, shapes } = await pageData(pageNum);
    const res = analyze(shapes, items, rect);
    P = { page: pageNum, pageObj: page, rect, res, manual: P?.page === pageNum ? P.manual : null, extra: [], number: preset?.number || null };
    render(); drawOverlay();
    return P;
  }

  // ── overlay on the page ──
  function clearOverlay() { document.querySelectorAll(".plot-ov").forEach((e) => e.remove()); }
  function drawOverlay() {
    clearOverlay();
    if (!P) return;
    const wrap = wrapFor(P.page), canvas = wrap?.querySelector("canvas");
    if (!wrap || !canvas) return;
    const vp = viewportFor(P.pageObj);
    const F = P.res.F;
    const V = (u, v) => vp.convertToViewportPoint(...F.from(u, v));
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "plot-ov");
    svg.setAttribute("viewBox", `0 0 ${vp.width} ${vp.height}`);
    svg.style.width = canvas.offsetWidth + "px"; svg.style.height = canvas.offsetHeight + "px";
    const poly = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => V(u, v).join(",")).join(" ");
    let html = `<polygon class="plot-ov-box" points="${poly(P.res.R)}"/>`;
    // axis ticks used
    const ax = axis("x"), ay = axis("y");
    if (ax && !ax.manual) P.res.cal.x.pos.forEach((u) => { const [a, b] = [V(u, P.res.fr[1] - 2), V(u, P.res.fr[1] + 6)]; html += `<line class="plot-ov-tick" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`; });
    if (ay && !ay.manual) P.res.cal.y.pos.forEach((v) => { const [a, b] = [V(P.res.fr[0] - 2, v), V(P.res.fr[0] + 6, v)]; html += `<line class="plot-ov-tick" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`; });
    for (const k of ["x", "y"]) {
      const m = P.manual?.[k];
      if (!m) continue;
      [[m.p1, "1"], [m.p2, "2"]].forEach(([p, n]) => {
        if (p == null) return;
        const [a, b] = k === "x" ? [V(p, P.res.R[1]), V(p, P.res.R[3])] : [V(P.res.R[0], p), V(P.res.R[2], p)];
        html += `<line class="plot-ov-cal" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/><text class="plot-ov-caltxt" x="${(k === "x" ? a[0] : a[0]) + 3}" y="${(k === "x" ? b[1] : a[1]) + 12}">${k.toUpperCase()}${n}</text>`;
      });
    }
    const r = Math.max(2.5, 3 * (G.scale() || 1.5) / 1.5);
    for (const s of P.res.series.concat(P.extra || [])) {
      if (s.off) continue;
      const c = hex(s.color);
      for (const p of s.pts) { const [x, y] = V(p[0], p[1]); html += `<circle class="plot-ov-pt" cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`; }
    }
    svg.innerHTML = html;
    wrap.appendChild(svg);
  }

  // ── page interaction: draw a box / click points ──
  function setMode(m, hint) {
    mode = m;
    document.body.classList.toggle("plot-drawing", !!m);
    $("plotExtractBtn")?.classList.toggle("btn-primary", m === "box");
    document.querySelectorAll(".plot-capture").forEach((e) => e.remove());
    // while clicking on the chart the panel shrinks to its header, so it can't cover the chart
    $("plotPanel")?.classList.toggle("plot-picking", !!m && m !== "box");
    if (!m) return;
    if (m === "box") document.querySelectorAll("#pdfPages .pdf-page-wrap").forEach(addCapture);
    else { const w = wrapFor(P.page); if (w) addCapture(w); }
    if (hint) flashHint(hint, m === "box" ? 4000 : 6000);
  }
  function pdfPointFrom(ev, wrap, page) {
    const vp = viewportFor(page);
    const c = wrap.querySelector("canvas");
    const r = c.getBoundingClientRect();
    const k = vp.width / (r.width || vp.width);
    return vp.convertToPdfPoint((ev.clientX - r.left) * k, (ev.clientY - r.top) * k);
  }
  function addCapture(wrap) {
    if (wrap.querySelector(".plot-capture")) return;
    const cap = document.createElement("div");
    cap.className = "plot-capture" + (mode === "box" ? "" : " plot-capture-click");
    wrap.appendChild(cap);
    let start = null, rb = null;
    cap.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      if (mode !== "box") return;
      cap.setPointerCapture(ev.pointerId);
      const r = cap.getBoundingClientRect();
      start = [ev.clientX - r.left, ev.clientY - r.top, ev];
      rb = document.createElement("div"); rb.className = "tbl-rubber"; cap.appendChild(rb);
    });
    cap.addEventListener("pointermove", (ev) => {
      if (!start) return;
      const r = cap.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      Object.assign(rb.style, { left: Math.min(x, start[0]) + "px", top: Math.min(y, start[1]) + "px", width: Math.abs(x - start[0]) + "px", height: Math.abs(y - start[1]) + "px" });
    });
    cap.addEventListener("pointerup", async (ev) => {
      const n = Number(wrap.dataset.page);
      if (mode !== "box") return onPageClick(ev, wrap, n);
      if (!start) return;
      const r = cap.getBoundingClientRect();
      const s = start; start = null; rb?.remove();
      if (Math.abs(ev.clientX - r.left - s[0]) < 8 || Math.abs(ev.clientY - r.top - s[1]) < 8) return;
      const { page } = await pageData(n);
      const a = pdfPointFrom(s[2], wrap, page), b = pdfPointFrom(ev, wrap, page);
      setMode(null);
      const hint = $("tblHint"); if (hint) hint.hidden = true;
      await extract(n, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], { number: pendingNumber });
      pendingNumber = null;
    });
  }
  let pendingNumber = null;

  async function onPageClick(ev, wrap, n) {
    if (!P || n !== P.page) return;
    const [x, y] = pdfPointFrom(ev, wrap, P.pageObj);
    const [u, v] = P.res.F.to(x, y);
    if (mode === "cal") {
      const step = P.calStep;                       // "x1" | "x2" | "y1" | "y2"
      const k = step[0], m = (P.manual = P.manual || {})[k] = P.manual[k] || {};
      m[step[1] === "1" ? "p1" : "p2"] = k === "x" ? u : v;
      setMode(null); render(); drawOverlay();
      const inp = document.querySelector(`#plotPanel [data-cal="${step}"]`);
      inp?.focus(); inp?.select?.();
      return;
    }
    if (mode === "add") {
      let s = P.extra.find((e) => e.key === "manual");
      if (!s) { s = { key: "manual", type: "points", color: [220, 38, 38], name: "Clicked points", pts: [] }; P.extra.push(s); }
      const i = s.pts.findIndex((p) => Math.hypot(p[0] - u, p[1] - v) < 4);
      if (i >= 0) s.pts.splice(i, 1); else s.pts.push([u, v]);
      s.pts.sort((a, b) => a[0] - b[0]);
      render(); drawOverlay();
      return;
    }
    if (mode === "pick") {
      setMode(null);
      traceColour(ev, wrap);
    }
  }

  // ── charts that are pictures: trace one colour from the rendered page ──
  function traceColour(ev, wrap) {
    const c = wrap.querySelector("canvas");
    const r = c.getBoundingClientRect();
    const sx = c.width / r.width, sy = c.height / r.height;
    let ctx;
    try { ctx = c.getContext("2d", { willReadFrequently: true }); } catch (_) { ctx = c.getContext("2d"); }
    const px = Math.round((ev.clientX - r.left) * sx), py = Math.round((ev.clientY - r.top) * sy);
    // the clicked pixel may be anti-aliased: take the most saturated/dark pixel nearby
    const around = ctx.getImageData(Math.max(0, px - 3), Math.max(0, py - 3), 7, 7).data;
    let col = null, bestScore = -1;
    for (let i = 0; i < around.length; i += 4) {
      const [R0, G0, B0] = [around[i], around[i + 1], around[i + 2]];
      const score = (Math.max(R0, G0, B0) - Math.min(R0, G0, B0)) + (255 - Math.max(R0, G0, B0)) * 0.5;
      if (score > bestScore) { bestScore = score; col = [R0, G0, B0]; }
    }
    if (!col || Math.min(...col) > 235) { flashHint("That’s background — click right on a line or point."); return; }
    // plotting area in canvas pixels
    const vp = viewportFor(P.pageObj);
    const toCanvas = (u, v) => { const [x, y] = vp.convertToViewportPoint(...P.res.F.from(u, v)); return [x * c.width / vp.width, y * c.height / vp.height]; };
    const fr = P.res.fr;
    const corners = [toCanvas(fr[0], fr[1]), toCanvas(fr[2], fr[3])];
    const x0 = Math.max(0, Math.floor(Math.min(corners[0][0], corners[1][0]))), x1 = Math.min(c.width - 1, Math.ceil(Math.max(corners[0][0], corners[1][0])));
    const y0 = Math.max(0, Math.floor(Math.min(corners[0][1], corners[1][1]))), y1 = Math.min(c.height - 1, Math.ceil(Math.max(corners[0][1], corners[1][1])));
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    if (W < 4 || H < 4) return;
    const data = ctx.getImageData(x0, y0, W, H).data;
    const tol = 70;
    const hit = new Uint8Array(W * H);
    for (let i = 0, k = 0; k < W * H; i += 4, k++) {
      const d = Math.hypot(data[i] - col[0], data[i + 1] - col[1], data[i + 2] - col[2]);
      if (d <= tol) hit[k] = 1;
    }
    // canvas pixel → frame coords
    const toFrame = (X, Y) => { const [x, y] = vp.convertToPdfPoint(X * vp.width / c.width, Y * vp.height / c.height); return P.res.F.to(x, y); };
    let pts = [];
    if (P.traceAs === "points") {
      const seen = new Uint8Array(W * H);
      for (let k = 0; k < W * H; k++) {
        if (!hit[k] || seen[k]) continue;
        const stack = [k]; seen[k] = 1; let n = 0, sxp = 0, syp = 0;
        while (stack.length) {
          const q = stack.pop(); n++; sxp += q % W; syp += (q / W) | 0;
          for (const d of [1, -1, W, -W]) { const t = q + d; if (t >= 0 && t < W * H && hit[t] && !seen[t] && !(d === 1 && t % W === 0) && !(d === -1 && q % W === 0)) { seen[t] = 1; stack.push(t); } }
        }
        if (n >= 6) pts.push(toFrame(x0 + sxp / n, y0 + syp / n));
      }
    } else {
      const step = Math.max(1, Math.round(W / 150));
      for (let X = 0; X < W; X += step) {
        let n = 0, sum = 0;
        for (let dx = 0; dx < step && X + dx < W; dx++) for (let Y = 0; Y < H; Y++) if (hit[Y * W + X + dx]) { n++; sum += Y; }
        if (n) pts.push(toFrame(x0 + X + (step - 1) / 2, y0 + sum / n));
      }
    }
    pts = pts.map((p) => [p[0], p[1]]).sort((a, b) => a[0] - b[0]);
    if (!pts.length) { flashHint("Nothing of that colour inside the chart."); return; }
    const n = (P.extra.filter((e) => e.key.startsWith("trace")).length) + 1;
    P.extra.push({ key: "trace" + n, type: P.traceAs === "points" ? "points" : "line", color: col, name: `Traced ${hex(col)}`, pts });
    render(); drawOverlay();
  }

  function flashHint(msg, ms = 4000) {
    let h = $("tblHint");
    if (!h) { h = document.createElement("div"); h.id = "tblHint"; h.className = "tbl-hint"; h.setAttribute("role", "status"); document.body.appendChild(h); }
    h.textContent = msg; h.hidden = false;
    const area = document.querySelector(".pdf-main-body")?.getBoundingClientRect();
    if (area && area.width > 0) { h.style.top = Math.max(8, area.top + 12) + "px"; h.style.left = (area.left + area.width / 2) + "px"; }
    clearTimeout(flashHint._t); flashHint._t = setTimeout(() => { h.hidden = true; }, ms);
  }

  // ── panel ──
  function panel() {
    let p = $("plotPanel");
    if (p) return p;
    p = document.createElement("section");
    p.id = "plotPanel"; p.className = "tbl-panel plot-panel"; p.setAttribute("aria-label", "Data from chart");
    document.body.appendChild(p);
    p.addEventListener("click", onPanelClick);
    p.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.inc != null) { const s = allSeries()[+t.dataset.inc]; s.off = !t.checked; render(); drawOverlay(); }
      if (t.dataset.log) { const m = ((P.manual = P.manual || {})[t.dataset.log] = P.manual[t.dataset.log] || {}); m.log = t.checked; refit(); }
      if (t.name === "plotTraceAs") P.traceAs = t.value;
    });
    p.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.name != null) { allSeries()[+t.dataset.name].name = t.value; renderPreview(); }
      if (t.dataset.cal) {
        const k = t.dataset.cal[0], m = ((P.manual = P.manual || {})[k] = P.manual[k] || {});
        m[t.dataset.cal[1] === "1" ? "v1" : "v2"] = parseFloat(String(t.value).replace(",", ".").replace("−", "-"));
        refit(true);
      }
    });
    return p;
  }
  function refit(quiet) {
    for (const k of ["x", "y"]) {
      const m = P.manual?.[k];
      if (!m) continue;
      const f = manualFit(m);
      m.ok = !!f; m.fit = f;
    }
    if (quiet) { renderPreview(); renderAxes(); drawOverlay(); } else { render(); drawOverlay(); }
  }
  const allSeries = () => P.res.series.concat(P.extra || []);
  function axisText(k) {
    const a = axis(k);
    const m = P.manual?.[k];
    if (a?.manual) return `${k.toUpperCase()}: set by hand${a.log ? " (log)" : ""}`;
    if (a) {
      const L = P.res.cal[k].labels;
      return `${k.toUpperCase()}: ${L[0].str} … ${L[L.length - 1].str} from ${L.length} tick labels${a.log ? " (log)" : ""}`;
    }
    return `${k.toUpperCase()}: not found${m ? " — finish setting it below" : ""}`;
  }
  function renderAxes() {
    const el = document.querySelector("#plotPanel .plot-axes-sum");
    if (el) el.innerHTML = `<span class="${axis("x") ? "" : "plot-bad"}">${esc(axisText("x"))}</span><span class="${axis("y") ? "" : "plot-bad"}">${esc(axisText("y"))}</span>`;
  }
  function renderPreview() {
    const el = document.querySelector("#plotPanel .plot-preview");
    if (!el) return;
    const R0 = rows();
    const head = `<tr><th>Series</th><th>x</th><th>y</th></tr>`;
    el.innerHTML = R0.length
      ? `<table class="tbl-grid"><thead>${head}</thead><tbody>${R0.slice(0, 400).map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>${R0.length > 400 ? `<p class="muted small">…and ${R0.length - 400} more rows in the CSV.</p>` : ""}`
      : `<p class="tbl-msg">No data yet.</p>`;
    const cnt = document.querySelector("#plotPanel .plot-count");
    if (cnt) cnt.textContent = `${R0.length} points`;
  }
  function render() {
    const p = panel();
    p.hidden = false;
    const collapsed = p.classList.contains("tbl-collapsed");
    const S = allSeries();
    const needCal = !axis("x") || !axis("y");
    const calOpen = P.calOpen || (needCal && !S.some((s) => !s.off && s.type === "bars"));
    const m = P.manual || {};
    const calRow = (k, n) => {
      const mm = m[k] || {}, have = mm[n === "1" ? "p1" : "p2"] != null, v = mm[n === "1" ? "v1" : "v2"];
      return `<span class="plot-calpt"><button type="button" class="btn btn-secondary btn-xs" data-act="cal" data-step="${k}${n}" title="Then click that point on the chart">${have ? "✓ " : ""}Pick ${k.toUpperCase()}${n}</button><input type="text" inputmode="decimal" size="6" data-cal="${k}${n}" placeholder="value" value="${Number.isFinite(v) ? v : ""}" aria-label="${k.toUpperCase()}${n} value"></span>`;
    };
    const title = P.number ? `Figure ${P.number}` : "Chart";
    p.innerHTML = `
      <header class="tbl-head"><strong>${esc(title)} → data</strong><span class="muted"> · page ${P.page} · <span class="plot-count"></span></span>${mode === "add" ? `<button type="button" class="btn btn-primary btn-xs plot-done" data-act="add">Done adding</button>` : ""}<button type="button" class="tbl-min" data-act="min" aria-label="Shrink panel" title="Shrink / expand">${collapsed ? "▴" : "▾"}</button><button type="button" class="tbl-x" data-act="close" aria-label="Close">✕</button></header>
      ${P.res.multi ? `<p class="tbl-tip plot-warn">This box holds more than one chart — the axes of one were used. For the right numbers, use <em>New box</em> around a single panel.</p>` : ""}
      ${P.res.raster ? `<p class="tbl-tip"><strong>This chart is a picture.</strong> Set the axes (click two known points on each and type their values), then <em>Trace a colour</em> and click a line or point.</p>` : ""}
      <div class="plot-axes"><div class="plot-axes-sum"></div><button type="button" class="btn btn-secondary btn-xs" data-act="calopen">${calOpen ? "Hide axis settings" : "Set axes by hand"}</button></div>
      ${calOpen ? `<div class="plot-cal">
        <div>${calRow("x", "1")}${calRow("x", "2")}<label><input type="checkbox" data-log="x"${m.x?.log ? " checked" : ""}> log</label></div>
        <div>${calRow("y", "1")}${calRow("y", "2")}<label><input type="checkbox" data-log="y"${m.y?.log ? " checked" : ""}> log</label></div>
        ${m.x || m.y ? `<button type="button" class="tbl-mini plot-reset" data-act="calreset">Use the automatic axes again</button>` : ""}
      </div>` : ""}
      <ul class="plot-series">${S.map((s, i) => `<li${s.off ? ' class="off"' : ""}><label><input type="checkbox" data-inc="${i}"${s.off ? "" : " checked"} aria-label="Include ${esc(s.name)}"><span class="plot-sw" style="background:${hex(s.color)}"></span></label><input type="text" class="plot-name" data-name="${i}" value="${esc(s.name)}" aria-label="Series name"><span class="muted small">${s.type === "bars" ? "bars" : s.type === "line" ? (s.markers ? "line + markers" : "line") : s.type === "area" ? "area outline" : "points"} · ${s.pts.length}</span>${s.key === "manual" || s.key.startsWith("trace") ? `<button type="button" class="tbl-mini" data-act="delseries" data-i="${i}" title="Remove">✕</button>` : ""}</li>`).join("") || `<li class="muted">No lines, points or bars found in the box${P.res.raster ? " (it’s an image)" : ""}.</li>`}</ul>
      <div class="tbl-opts">
        <button type="button" class="btn btn-secondary btn-xs" data-act="pick">Trace a colour</button>
        <span class="plot-traceas"><label><input type="radio" name="plotTraceAs" value="line"${P.traceAs !== "points" ? " checked" : ""}> as line</label><label><input type="radio" name="plotTraceAs" value="points"${P.traceAs === "points" ? " checked" : ""}> as points</label></span>
        <button type="button" class="btn btn-secondary btn-xs${mode === "add" ? " btn-primary" : ""}" data-act="add">${mode === "add" ? "Done adding" : "Click to add points"}</button>
        <button type="button" class="btn btn-secondary btn-xs" data-act="redraw">New box</button>
      </div>
      <div class="tbl-scroll plot-preview"></div>
      <div class="tbl-actions">
        <button type="button" class="btn btn-primary btn-xs" data-act="copy">Copy for Excel / Sheets</button>
        <button type="button" class="btn btn-secondary btn-xs" data-act="csv">↓ CSV</button>
        <span class="tbl-status muted" role="status" aria-live="polite"></span>
      </div>`;
    renderAxes(); renderPreview();
  }
  function status(msg) { const s = document.querySelector("#plotPanel .tbl-status"); if (s) { s.textContent = msg; setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, 3000); } }

  function onPanelClick(e) {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "close") return close();
    if (act === "min") { const pn = $("plotPanel"); pn.classList.toggle("tbl-collapsed"); b.textContent = pn.classList.contains("tbl-collapsed") ? "▴" : "▾"; return; }
    if (act === "redraw") { $("plotPanel").hidden = true; clearOverlay(); return setMode("box", "Drag a box around one chart, including its axis numbers. Esc to cancel."); }
    if (act === "calopen") { P.calOpen = !(P.calOpen || ((!axis("x") || !axis("y")) && !allSeries().some((s) => !s.off && s.type === "bars"))); return render(); }
    if (act === "cal") { P.calStep = b.dataset.step; P.calOpen = true; return setMode("cal", `Click the point on the chart for ${b.dataset.step.toUpperCase()} (a tick on the ${b.dataset.step[0] === "x" ? "x" : "y"} axis whose value you know).`); }
    if (act === "calreset") { P.manual = null; render(); drawOverlay(); return; }
    if (act === "pick") {
      if (!axis("x") || !axis("y")) { P.calOpen = true; render(); status("Set both axes first"); return; }
      return setMode("pick", "Click on a line or point of the colour to trace.");
    }
    if (act === "add") {
      if (mode === "add") { setMode(null); return render(); }
      setMode("add", "Click on the chart to add a point; click a red point again to remove it. Click “Done adding” to stop.");
      return render();
    }
    if (act === "delseries") { const s = allSeries()[+b.dataset.i]; P.extra = P.extra.filter((x) => x !== s); render(); drawOverlay(); return; }
    if (act === "csv") return downloadCsv();
    if (act === "copy") return copyData();
  }

  function csvText() {
    const cell = (v) => { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [["series", "x", "y"]].concat(rows()).map((r) => r.map(cell).join(",")).join("\r\n");
  }
  function fileBase() {
    const t = (document.title || "paper").replace(/\s*[|·–-]\s*ScienceEcosystem.*$/i, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "paper";
    return `${t}-${P.number ? "figure-" + P.number : "chart"}-p${P.page}`;
  }
  function downloadCsv() {
    if (!rows().length) return status("Nothing to export yet");
    const blob = new Blob(["﻿" + csvText()], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = fileBase() + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    status("Downloaded");
  }
  async function copyData() {
    const R0 = [["series", "x", "y"]].concat(rows());
    if (R0.length < 2) return status("Nothing to copy yet");
    const tsv = R0.map((r) => r.join("\t")).join("\n");
    const html = `<table>${R0.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</table>`;
    try {
      if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([tsv], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      else await navigator.clipboard.writeText(tsv);
      status("Copied — paste into Excel, Sheets or Word");
    } catch (_) {
      try { await navigator.clipboard.writeText(tsv); status("Copied"); } catch (e2) { status("Copy blocked by the browser — use ↓ CSV"); }
    }
  }

  function close() {
    const p = $("plotPanel"); if (p) p.hidden = true;
    clearOverlay(); setMode(null); P = null;
  }
  function start(number) {
    window.SE_pdfTable?.close?.(); window.SE_pdfStats?.close?.();
    $("plotPanel") && ($("plotPanel").hidden = true);
    clearOverlay(); P = null; pendingNumber = number || null;
    setMode("box", number ? `Drag a box around the chart in Figure ${number} (one panel, with its axis numbers). Esc to cancel.` : "Drag a box around one chart, including its axis numbers. Esc to cancel.");
  }

  function init() {
    $("plotExtractBtn")?.addEventListener("click", () => { if (mode === "box") setMode(null); else start(); });
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".plot-extract-btn");
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      try { typeof jumpToPageWithFlash === "function" && jumpToPageWithFlash(Number(b.dataset.page)); } catch (_) {}
      start(b.dataset.num);
    }, true);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (mode) { const was = mode; setMode(null); e.stopPropagation(); if (P && was !== "box") render(); }
      else if (P && !$("plotPanel")?.hidden && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.isContentEditable) close();
    });
    const host = $("pdfPages") || document.querySelector(".pdf-main-body") || document.body;
    if (host) new MutationObserver(() => {
      if (mode === "box") document.querySelectorAll("#pdfPages .pdf-page-wrap").forEach(addCapture);
      else if (mode && P) { const w = wrapFor(P.page); if (w) addCapture(w); }
      if (P && !document.querySelector(".plot-ov")) {
        const c = wrapFor(P.page)?.querySelector("canvas");
        if (c && c.offsetWidth) drawOverlay();
      }
    }).observe(host, { childList: true, subtree: true });
  }
  if (HAS_DOM) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }

  const api = { start, close, extract, get state() { return P; }, csv: () => (P ? csvText() : ""), rows, core: { shapesFrom, analyze, parseNum, fitAxis, toVal } };
  (typeof window !== "undefined" ? window : globalThis).SE_pdfPlot = api;
})();
