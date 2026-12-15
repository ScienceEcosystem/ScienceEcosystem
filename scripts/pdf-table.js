// scripts/pdf-table.js — "Table → CSV" in the PDF reader (pdf-viewer.html).
//
// Draw a box around a table (or click "Extract" next to a table caption in
// the Info tab) and the words inside are grouped into rows and columns from
// their positions in the PDF (pdf.js getTextContent), like Tabula's "stream"
// mode. Column lines are drawn on the page and can be dragged, added
// (double-click in the box) or removed (double-click a line). The preview is
// editable; export as CSV or copy for Excel/Sheets/Word.
//
// Loaded after scripts/pdf-reader.js and uses its globals (pdfDoc, scale,
// _scannedPages). Everything here stays inside this IIFE so no top-level
// names clash with pdf-reader.js.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // pdf-reader.js globals (top-level let in a classic script = shared global scope)
  const G = {
    pdfDoc: () => (typeof pdfDoc !== "undefined" ? pdfDoc : null),
    scale: () => (typeof scale !== "undefined" ? scale : 1.5),
    scanned: () => (typeof _scannedPages !== "undefined" ? _scannedPages : null),
    lib: () => (typeof pdfjsLib !== "undefined" ? pdfjsLib : null),
  };
  const g = (name) => (name === "pdfDoc" ? G.pdfDoc() : name === "scale" ? G.scale() : name === "_scannedPages" ? G.scanned() : undefined);
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

  let mode = false;            // drawing a box
  let T = null;                // current extraction
  let cacheDoc = null, cache = {};

  // ───────── PDF text access ─────────
  function pageData(n) {
    const doc = g("pdfDoc");
    if (cacheDoc !== doc) { cacheDoc = doc; cache = {}; }
    if (!cache[n]) cache[n] = (async () => {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      return { page, items: tc.items.filter((it) => it.str && it.str.trim() && it.transform) };
    })();
    return cache[n];
  }
  function geom(it) {
    const [a, b, c, d, e, f] = it.transform;
    const dir = Math.atan2(b, a);
    const h = it.height || Math.hypot(c, d) || Math.hypot(a, b) || 8;
    const w = it.width || 0;
    const q = ((Math.round(dir / (Math.PI / 2)) % 4) + 4) % 4; // quarter turn 0..3
    return { dir, h, w, e, f, q,
      cx: e + Math.cos(dir) * w / 2 - Math.sin(dir) * h * 0.35,
      cy: f + Math.sin(dir) * w / 2 + Math.cos(dir) * h * 0.35 };
  }
  function frame(q) {
    const t = q * Math.PI / 2, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t));
    return { q, to: (x, y) => [x * c + y * s, -x * s + y * c], from: (u, v) => [u * c - v * s, u * s + v * c] };
  }


  // Straight lines and thin rectangles drawn on a page (table rules), in PDF
  // user space. pdf.js 4.x operator list: constructPath args = [ops, coords].
  const rulesCache = {};
  function pageSegments(n) {
    const doc = g("pdfDoc");
    const key = n;
    if (cacheDoc !== doc) { cacheDoc = doc; cache = {}; }
    if (rulesCache._doc !== doc) { for (const k in rulesCache) delete rulesCache[k]; rulesCache._doc = doc; }
    if (!rulesCache[key]) rulesCache[key] = (async () => {
      const OPS = G.lib()?.OPS;
      if (!OPS) return [];
      const { page } = await pageData(n);
      const ol = await page.getOperatorList();
      const mul = (m, t) => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
      const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack = [], segs = [];
      for (let i = 0; i < ol.fnArray.length && segs.length < 20000; i++) {
        const fn = ol.fnArray[i], a = ol.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = mul(ctm, a);
        else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(a?.[0]) || a?.[0]?.length === 6) ctm = mul(ctm, Array.from(a[0])); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.constructPath) {
          const ops = a[0], co = a[1];
          let j = 0, cur = null, start = null;
          for (const op of ops) {
            if (op === OPS.moveTo) { cur = start = ap(ctm, co[j], co[j + 1]); j += 2; }
            else if (op === OPS.lineTo) { const nx = ap(ctm, co[j], co[j + 1]); j += 2; if (cur) segs.push([cur[0], cur[1], nx[0], nx[1]]); cur = nx; }
            else if (op === OPS.rectangle) {
              const [x, y, w, h] = [co[j], co[j + 1], co[j + 2], co[j + 3]]; j += 4;
              const p = [ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x + w, y + h), ap(ctm, x, y + h)];
              const W = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), H = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]);
              if (H <= 2.5 && W > 4 * H) segs.push([(p[0][0] + p[3][0]) / 2, (p[0][1] + p[3][1]) / 2, (p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2]);
              else if (W <= 2.5 && H > 4 * W) segs.push([(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, (p[3][0] + p[2][0]) / 2, (p[3][1] + p[2][1]) / 2]);
              else if (W > 4 && H > 4 && W < 2000) { segs.push([p[0][0], p[0][1], p[1][0], p[1][1]], [p[3][0], p[3][1], p[2][0], p[2][1]], [p[0][0], p[0][1], p[3][0], p[3][1]], [p[1][0], p[1][1], p[2][0], p[2][1]]); }
              cur = null;
            }
            else if (op === OPS.curveTo) { j += 6; cur = null; }
            else if (op === OPS.curveTo2 || op === OPS.curveTo3) { j += 4; cur = null; }
            else if (op === OPS.closePath) { if (cur && start) segs.push([cur[0], cur[1], start[0], start[1]]); cur = start; }
          }
        }
      }
      return segs;
    })().catch(() => []);
    return rulesCache[key];
  }

  // Horizontal cuts (frame v) and vertical cuts (frame u) inside the table
  function rulesInFrame(segs, F, ext, rows) {
    const all = rows.flatMap((r) => r.frags);
    const tu0 = Math.min(...all.map((f) => f.u0)), tu1 = Math.max(...all.map((f) => f.u1));
    const tv0 = Math.min(...rows.map((r) => r.bot)), tv1 = Math.max(...rows.map((r) => r.top));
    const hs = [], vs = [];
    const inBox = (u, v) => u >= ext.u0 - 3 && u <= ext.u1 + 3 && v >= ext.v0 - 3 && v <= ext.v1 + 3;
    for (const [x0, y0, x1, y1] of segs) {
      const [u0, v0] = F.to(x0, y0), [u1, v1] = F.to(x1, y1);
      if (!inBox((u0 + u1) / 2, (v0 + v1) / 2)) continue;
      if (Math.abs(v1 - v0) < 0.8) hs.push({ at: (v0 + v1) / 2, a: Math.min(u0, u1), b: Math.max(u0, u1) });
      else if (Math.abs(u1 - u0) < 0.8) vs.push({ at: (u0 + u1) / 2, a: Math.min(v0, v1), b: Math.max(v0, v1) });
    }
    // per-cell borders: join pieces on the same line that touch or nearly touch
    const joinRuns = (list) => {
      list.sort((p, q) => p.at - q.at || p.a - q.a);
      const out = [];
      for (const sg of list) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.at - sg.at) < 1 && sg.a <= last.b + 3) last.b = Math.max(last.b, sg.b);
        else out.push({ ...sg });
      }
      return out;
    };
    const H = joinRuns(hs).filter((r) => r.b - r.a >= 0.5 * (tu1 - tu0)).map((r) => r.at);
    const V = joinRuns(vs).filter((r) => r.b - r.a >= 0.5 * (tv1 - tv0)).map((r) => r.at);
    const uniq = (arr) => { const s = [...arr].sort((a, b) => a - b), out = []; for (const x of s) if (!out.length || x - out[out.length - 1] > 2) out.push(x); return out; };
    return {
      h: uniq(H).filter((v) => v > tv0 + 1 && v < tv1 - 1),   // interior horizontal rules
      v: uniq(V).filter((u) => u > tu0 + 1 && u < tu1 - 1),   // interior vertical rules
    };
  }

  // ───────── extraction ─────────
  function fragsIn(items, rect) {
    const [x0, y0, x1, y1] = rect;
    const inside = items.map((it) => ({ it, gm: geom(it) })).filter(({ gm }) => gm.cx >= x0 && gm.cx <= x1 && gm.cy >= y0 && gm.cy <= y1);
    if (!inside.length) return null;
    // reading direction = the one most pieces of text share (a sideways table
    // next to a column of prose: the table has many short pieces, prose few long ones)
    const qc = [0, 0, 0, 0];
    inside.forEach(({ gm }) => (qc[gm.q] += 1));
    const F = frame(qc.indexOf(Math.max(...qc)));
    const frags = [];
    for (const { it, gm } of inside) {
      if (gm.q !== F.q) continue; // e.g. a rotated axis label inside a landscape table
      const [u, v] = F.to(gm.e, gm.f);
      const str = it.str.replace(/[   ]/g, " ");
      const cw = str.length ? gm.w / str.length : 0;
      // pdf.js sometimes returns several cells as one run separated by 2+ spaces
      const re = /\S+(?:\s\S+)*/g; let m;
      while ((m = re.exec(str))) {
        frags.push({ t: m[0], u0: u + m.index * cw, u1: u + (m.index + m[0].length) * cw, v, h: gm.h, font: it.fontName });
      }
    }
    // frame extent of the box (for drawing lines across it)
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => F.to(x, y));
    const ext = { u0: Math.min(...corners.map((c) => c[0])), u1: Math.max(...corners.map((c) => c[0])), v0: Math.min(...corners.map((c) => c[1])), v1: Math.max(...corners.map((c) => c[1])) };
    return { F, frags, ext };
  }

  function groupRows(frags) {
    const sorted = [...frags].sort((a, b) => b.v - a.v || a.u0 - b.u0);
    const rows = [];
    for (const f of sorted) {
      const top = f.v + f.h * 0.8, bot = f.v - f.h * 0.2;
      const r = rows[rows.length - 1];
      if (r) {
        const ov = Math.min(top, r.top) - Math.max(bot, r.bot);
        if (ov >= 0.45 * Math.min(f.h, r.h)) {
          r.frags.push(f); r.top = Math.max(r.top, top); r.bot = Math.min(r.bot, bot);
          if (f.h > r.h) { r.h = f.h; r.v = f.v; }
          continue;
        }
      }
      rows.push({ frags: [f], top, bot, h: f.h, v: f.v });
    }
    rows.forEach((r) => r.frags.sort((a, b) => a.u0 - b.u0));
    return rows;
  }

  function autoColumns(rowsIn, fs) {
    // single-phrase rows (group labels like "Published", spanning headers)
    // would bridge every gap; find the columns from rows that have gaps
    const gapped = rowsIn.filter((r) => r.frags.slice(1).some((f, k) => f.u0 - r.frags[k].u1 > 0.6 * fs));
    const rows = gapped.length >= 2 ? gapped : rowsIn;
    const all = rows.flatMap((r) => r.frags);
    if (!all.length) return [];
    const uMin = Math.min(...all.map((f) => f.u0)), uMax = Math.max(...all.map((f) => f.u1));
    const step = 0.5, N = Math.ceil((uMax - uMin) / step) + 2;
    const cnt = new Uint16Array(N);
    for (const r of rows) {
      const mark = new Uint8Array(N);
      for (const f of r.frags) for (let i = Math.floor((f.u0 - uMin) / step); i <= Math.ceil((f.u1 - uMin) / step) && i < N; i++) mark[i] = 1;
      for (let i = 0; i < N; i++) cnt[i] += mark[i];
    }
    // a gap may be crossed by a few rows (spanning headers, notes)
    const thr = rows.length >= 4 ? Math.max(1, Math.round(rows.length * 0.12)) : 0;
    const minGap = Math.max(0.6 * fs, 2.5);
    const out = [];
    let i = 0;
    while (i < N) {
      if (cnt[i] > thr) { i++; continue; }
      let j = i; while (j < N && cnt[j] <= thr) j++;
      if (i > 0 && j < N && (j - i) * step >= minGap) out.push(uMin + ((i + j) / 2) * step);
      i = j;
    }
    return out;
  }

  // The caption ("Table 1 …") above and the notes below a table are often
  // inside the box (always when the box comes from the caption guess or the
  // user draws generously). They aren't rows: take them out.
  function splitCaptionNotes(rows, rules, fs) {
    const none = { rows, caption: "", notes: "" };
    if (rows.length < 3) return none;
    const all = rows.flatMap((r) => r.frags);
    const W = Math.max(...all.map((f) => f.u1)) - Math.min(...all.map((f) => f.u0));
    const bigGap = Math.max(0.9 * fs, 4);
    const phrase = (r) => !r.frags.slice(1).some((f, k) => f.u0 - r.frags[k].u1 > bigGap);
    const span = (r) => r.frags[r.frags.length - 1].u1 - r.frags[0].u0;
    const text = (r) => r.frags.map((f) => f.t).join(" ").replace(/\s+/g, " ").trim();
    const mid = (r) => (r.top + r.bot) / 2;
    const topRule = rules.h.length ? Math.max(...rules.h) : null, botRule = rules.h.length ? Math.min(...rules.h) : null;
    let a = 0;
    if (/^\s*(table|tab\.)\s*S?\d+[a-z]?\b/i.test(text(rows[0]))) {
      a = 1;
      // caption lines that wrap: no column gaps, paragraph-wide (or the short
      // last line of one), and above the table's first rule when it has one
      while (a < rows.length - 2 && phrase(rows[a]) && (topRule == null || mid(rows[a]) > topRule) &&
        (span(rows[a]) > 0.5 * W || (span(rows[a - 1]) > 0.6 * W && rows[a - 1].v - rows[a].v < 1.8 * fs))) a++;
    }
    let z = rows.length;
    // notes: a block of plain text lines at the bottom (below the last rule)
    if (rows.slice(a).some((r) => !phrase(r))) {
      while (z - 1 > a + 1 && phrase(rows[z - 1]) && (botRule == null || mid(rows[z - 1]) < botRule)) z--;
      if (!rows.slice(z).some((r) => span(r) > 0.5 * W)) z = rows.length;
    }
    if (!a && z === rows.length) return none;
    return { rows: rows.slice(a, z), caption: rows.slice(0, a).map(text).join(" "), notes: rows.slice(z).map(text).join(" ").replace(/(\w)- (\w)/g, "$1$2") };
  }

  // A line "is a record" when it has a row label and fills (nearly) every
  // column, mostly with numbers or the usual "no value" marks (-, –, NA, n/a,
  // NR). A second header line ("| 392k | 363k |…") has no row label.
  function recordRows(grid, nc) {
    const isNum = (x) => /^[\s(\[]*(?:[-−–+<>≤≥~]?\s*[\d.,]+|[-–—]+\s*$|n\.?\s?a\.?\s*$|NR\s*$)/i.test(x);
    return grid.map((row) => { const f = row.filter((x) => x.trim()); return !!(row[0] || "").trim() && f.length >= Math.max(2, nc <= 4 ? nc : nc - 1) && f.filter(isNum).length >= 0.5 * f.length; });
  }
  function textRowCells() {
    const B = [...T.bounds].sort((a, b) => a - b), nc = B.length + 1, fs = T.fs;
    return T.rows.map((r) => {
      const cells = Array.from({ length: nc }, () => []);
      for (const f of r.frags) { const c = (f.u0 + f.u1) / 2; let k = 0; while (k < B.length && c > B[k]) k++; cells[k].push(f); }
      return cells.map((fs_) => fs_.reduce((s, f, i) => s + (i && f.u0 - fs_[i - 1].u1 > 0.2 * fs ? " " : "") + f.t, ""));
    });
  }
  function bandOf(r) { const m = (r.top + r.bot) / 2; return T.rules.h.filter((c) => c > m).length; }

  function buildGrid() {
    const { rows } = T;
    const nc = T.bounds.length + 1;
    let grid = textRowCells();
    if (T.ruled) {
      // Rows follow the printed horizontal rules, band by band:
      // - a band holding several records (lines filling the columns with
      //   numbers, e.g. booktabs tables with only top/mid/bottom rules) keeps
      //   each record as a row; a line in between that only continues a cell
      //   ("(12)" under a date) joins the record above it
      // - any other band is one row whose cells wrapped over several lines
      //   (a wrapped header, one row per trial…)
      const rec = recordRows(grid, nc);
      const join = (dst, row) => row.forEach((x, k) => { if (x) dst[k] = dst[k] ? (/-$/.test(dst[k]) && /^[a-z]/.test(x) ? dst[k] + x : dst[k] + " " + x) : x; });
      const bands = [];
      grid.forEach((row, i) => { const b = bandOf(rows[i]), last = bands[bands.length - 1]; if (last && last.b === b) last.ix.push(i); else bands.push({ b, ix: [i] }); });
      const out = [];
      for (const { ix } of bands) {
        const nrec = ix.filter((i) => rec[i]).length;
        const filled = (i) => grid[i].filter((x) => x.trim()).length;
        if (nrec >= 2) {
          // lines before the first record stay rows of their own (a group label like "Published")
          let cur = null, seen = false;
          for (const i of ix) { if (rec[i] || !seen) out.push((cur = [...grid[i]])); else join(cur, grid[i]); seen = seen || rec[i]; }
        } else if (ix.length > 25) ix.forEach((i) => out.push([...grid[i]])); // a long unruled stretch: not one cell
        else {
          let k = 0;
          if (nrec === 1 && !rec[ix[0]] && filled(ix[0]) === 1) out.push([...grid[ix[k++]]]); // group label above one record ("Ours")
          const cur = [...grid[ix[k]]]; ix.slice(k + 1).forEach((i) => join(cur, grid[i])); out.push(cur);
        }
      }
      grid = out;
    }
    if (T.opts.join) {
      const merged = [];
      for (const row of grid) {
        const filled = row.filter((x) => x.trim()).length;
        const prev = merged[merged.length - 1];
        if (prev && filled && filled <= Math.floor(nc / 2) && nc > 1) {
          row.forEach((x, k) => { if (x.trim()) prev[k] = (prev[k] ? prev[k] + " " : "") + x; });
        } else merged.push([...row]);
      }
      grid = merged;
    }
    if (T.opts.clean) {
      // − → -, a dash before a number → -, and a raised decimal point (\u00b7, or a glyph
      // the PDF's font never mapped to Unicode, which pdf.js gives as U+FFFD) → .
      grid = grid.map((r) => r.map((x) => x.replace(/−/g, "-").replace(/(^|[\s(\[])[–‒](?=\d)/g, "$1-")
        .replace(/(\d)\s?[\u00b7\u2219\ufffd]\s?(?=\d)/g, "$1.").replace(/\s+/g, " ").trim()));
    }
    // any other unmapped glyph (often a superscript note mark) is unreadable: drop it
    grid = grid.map((r) => r.map((x) => x.replace(/\ufffd/g, "").replace(/\s{2,}/g, " ").trim()));
    // a column of nothing but bullet marks belongs to the text next to it
    for (let k = nc - 2; k >= 0; k--) {
      const vals = grid.map((r) => (r[k] || "").trim()).filter(Boolean);
      if (vals.length && vals.every((x) => /^([•\u00b7▪◦‣●○■□–-]\s*)+$/.test(x))) grid.forEach((r) => { if ((r[k] || "").trim()) { r[k + 1] = r[k].trim() + " " + (r[k + 1] || ""); r[k] = ""; } });
    }
    // drop empty columns
    const keep = Array.from({ length: nc }, (_, k) => grid.some((r) => (r[k] || "").trim()));
    T.grid = grid.map((r) => r.filter((_, k) => keep[k]));
    T.edited = false;
  }

  async function extract(pageNum, rect, preset) {
    const { page, items } = await pageData(pageNum);
    const scanned = g("_scannedPages");
    const res = fragsIn(items, rect);
    T = { page: pageNum, rect, pageObj: page, opts: T?.opts || { join: false, clean: true }, caption: preset?.caption || null, number: preset?.number || null };
    if (!res || !res.frags.length) {
      T.empty = true;
      T.message = scanned && scanned.has && scanned.has(pageNum)
        ? "This page is a scan, so there is no text to read the table from. Table extraction needs a PDF with real text."
        : "No text found in this box. Draw the box around the table's text (a table that is a picture can't be read).";
      T.grid = []; T.bounds = []; T.rows = [];
      render(); drawOverlay();
      return T;
    }
    T.F = res.F; T.ext = res.ext;
    T.fs = median(res.frags.map((f) => f.h)) || 8;
    const segs = await pageSegments(pageNum);
    const allRows = groupRows(res.frags);
    const cut = splitCaptionNotes(allRows, rulesInFrame(segs, T.F, T.ext, allRows), T.fs);
    T.rows = cut.rows;
    if (cut.caption && !T.caption) { T.caption = cut.caption; const m = cut.caption.match(/^\s*(?:table|tab\.)\s*(S?\d+[a-z]?)/i); if (m && !T.number) T.number = m[1]; }
    T.notes = cut.notes;
    T.rules = rulesInFrame(segs, T.F, T.ext, T.rows);
    // Ruled tables: vertical rules are the columns, horizontal rules the rows
    // vertical rules win; whitespace gaps fill in columns that have no rule
    const ws = autoColumns(T.rows, T.fs);
    T.bounds = T.rules.v.length >= 2 ? [...T.rules.v]
      : [...T.rules.v, ...ws.filter((u) => !T.rules.v.some((r) => Math.abs(r - u) < Math.max(6, T.fs)))].sort((a, b) => a - b);
    T.autoBounds = [...T.bounds];
    T.canRule = T.rules.h.length >= 1;
    T.ruled = T.canRule;
    buildGrid();
    render(); drawOverlay();
    return T;
  }

  // Guess a table's box from its caption ("Table 2. …") on a page
  async function guessFromCaption(pageNum, number) {
    // Try the given page, then the others nearest first (the reader's caption
    // list can point at an in-text mention like "(Table 3)")
    const n = g("pdfDoc").numPages;
    const order = [pageNum, ...Array.from({ length: n }, (_, i) => i + 1).filter((x) => x !== pageNum).sort((a, b) => Math.abs(a - pageNum) - Math.abs(b - pageNum))];
    for (const pg of order.slice(0, 12)) {
      const r = await guessOnPage(pg, number);
      if (r) return { ...r, page: pg };
    }
    return null;
  }
  async function guessOnPage(pageNum, number) {
    const { page, items } = await pageData(pageNum);
    const all = items.map((it) => ({ it, gm: geom(it) }));
    const n0 = String(number || "").replace(/[^\w]/g, "");
    // a caption, not a mention: "Table 2." / "Table 2:" / "Table 2 Baseline…" / "TABLE 2 |"
    // no "i" flag: the word after the number must really start with a capital
    const capRe = new RegExp("^\\s*[Tt][Aa][Bb][Ll][Ee]\\s*" + n0 + "(?:\\s*[.:|–—]|\\s+(?=[A-Z])|\\s*$)");
    let best = null;
    // each reading direction on its own: a landscape table printed sideways
    // has its caption and text turned a quarter
    for (const q of [0, 1, 2, 3]) {
      const F = frame(q);
      const hs = all.filter((x) => x.gm.q === q).map(({ it, gm }) => {
        const [u, v] = F.to(gm.e, gm.f), [cu] = F.to(gm.cx, gm.cy);
        return { it, gm: { ...gm, e: u, f: v, cx: cu } };
      });
      if (!hs.length) continue;
      const vw = page.view, cs = [[vw[0], vw[1]], [vw[2], vw[1]], [vw[0], vw[3]], [vw[2], vw[3]]].map(([x, y]) => F.to(x, y));
      const px0 = Math.min(...cs.map((c) => c[0])), px1 = Math.max(...cs.map((c) => c[0]));
      const mid = (px0 + px1) / 2;
      const caps = [];
      for (let k = 0; k < hs.length; k++) {
        const t = hs[k].it.str;
        if (/^\s*table\s*$/i.test(t) && hs[k + 1]) { if (capRe.test("Table " + hs[k + 1].it.str + (hs[k + 2] ? " " + hs[k + 2].it.str : ""))) caps.push(hs[k]); }
        else if (capRe.test(t + (hs[k + 1] && /^\s*table\s*\S+\s*$/i.test(t) ? " " + hs[k + 1].it.str : ""))) caps.push(hs[k]);
      }
      for (const cap of caps) {
        // the table can sit in the caption's column or span the page; try both
        const full = Object.assign([px0, px1], { full: true });
        // (page columns only exist for upright text: a sideways table runs the page's length)
        const ranges = q !== 0 ? [full, full] : cap.gm.e > mid - 5 ? [[mid - 5, px1], full] : [[px0, mid + 5], full];
        for (const dir of [1, -1]) { // 1 = table below the caption, -1 = above
          const col = bodyFor(hs, cap, ranges[0], dir), wide = bodyFor(hs, cap, ranges[1], dir);
          // a wide table also scores well in one column (just cut off): prefer the full width when it's about as good
          const r = wide && (!col || wide.score >= col.score - 0.1) ? wide : col;
          if (r && (!best || r.score > best.score)) {
            // back to page coordinates
            const pc = [[r.rect[0], r.rect[1]], [r.rect[2], r.rect[1]], [r.rect[0], r.rect[3]], [r.rect[2], r.rect[3]]].map(([u, v]) => F.from(u, v));
            best = { ...r, rect: [Math.min(...pc.map((c) => c[0])), Math.min(...pc.map((c) => c[1])), Math.max(...pc.map((c) => c[0])), Math.max(...pc.map((c) => c[1]))] };
          }
        }
      }
    }
    return best && best.score >= 0.35 ? best : null;
  }

  function bodyFor(hs, cap, xr, dir) {
    const inCol = hs.filter((x) => x.gm.cx >= xr[0] && x.gm.cx <= xr[1]);
    const frags = inCol.map(({ it, gm }) => ({ t: it.str, u0: gm.e, u1: gm.e + gm.w, v: gm.f, h: gm.h, it }));
    const lines = groupRows(frags);
    const ci = lines.findIndex((l) => l.frags.some((f) => f.it === cap.it));
    if (ci < 0) return null;
    const fs = median(frags.map((f) => f.h)) || 8;
    const colW = xr[1] - xr[0];
    const bigGap = Math.max(0.9 * fs, 4);
    const hasGaps = (l) => l.frags.slice(1).some((f, k) => f.u0 - l.frags[k].u1 > bigGap);
    const paragraphLike = (l) => (l.frags[l.frags.length - 1].u1 - l.frags[0].u0) > 0.6 * colW && !hasGaps(l);
    const capFonts = new Set(lines[ci].frags.map((f) => f.it.fontName));
    // skip the caption's own continuation lines (below the first caption line)
    let capEnd = ci;
    while (capEnd + 1 < lines.length && capEnd + 1 <= ci + 5 && lines[capEnd].v - lines[capEnd + 1].v < 1.6 * fs &&
      (paragraphLike(lines[capEnd + 1]) || (!hasGaps(lines[capEnd + 1]) && lines[capEnd + 1].frags.every((f) => capFonts.has(f.it.fontName)) && paragraphLike(lines[capEnd])))) capEnd++;
    const stopLine = (l) => /^\s*(fig(ure)?\.?|table)\s*S?\d/i.test(l.frags[0].t) || /^\s*(https?:\/\/|doi:)/i.test(l.frags[0].t);
    const body = [];
    let i = dir > 0 ? capEnd + 1 : ci - 1;
    for (; i >= 0 && i < lines.length; i += dir) {
      const l = lines[i], prev = body.length ? body[body.length - 1] : lines[dir > 0 ? capEnd : ci];
      const gap = Math.abs(prev.v - l.v);
      // tables often leave extra space around a rule between groups: allow a
      // bigger gap when the next line still has column gaps (prose doesn't)
      if (gap > (body.length ? 2.3 : 3.2) * fs && !(body.length && gap <= 3.6 * fs && hasGaps(l))) break;
      if (stopLine(l)) break;
      body.push(l);
    }
    if (body.length < 2) return null;
    // table-likeness: share of lines with column gaps; a wall of prose scores ~0
    const gapped = body.filter(hasGaps).length / body.length;
    const prose = body.filter(paragraphLike).length / body.length;
    let score = gapped - 0.5 * prose + Math.min(body.length, 10) / 100;
    // full width on a two-column page: nearly every line breaks at the gutter
    // (that is two columns of prose, not a table)
    if (xr.full) {
      const midX = (xr[0] + xr[1]) / 2;
      const gutter = body.filter((l) => l.frags.slice(1).some((f, k) => l.frags[k].u1 < midX + 4 && f.u0 > midX - 4 && f.u0 - l.frags[k].u1 > 4)).length / body.length;
      const half = colW / 2;
      const proseHalf = (fr) => fr.length && (fr[fr.length - 1].u1 - fr[0].u0) > 0.6 * half && !fr.slice(1).some((f, k) => f.u0 - fr[k].u1 > bigGap);
      // a line with ordinary prose filling one half = a table in one column next to body text
      const proseSide = body.filter((l) => proseHalf(l.frags.filter((f) => f.u1 <= midX + 4)) || proseHalf(l.frags.filter((f) => f.u0 >= midX - 4))).length / body.length;
      if (proseSide > 0.4 || (gutter > 0.85 && proseSide > 0.2)) score -= 1;
    }
    const fr = body.flatMap((l) => l.frags);
    const rect = [Math.min(...fr.map((f) => f.u0)) - 2, Math.min(...fr.map((f) => f.v)) - fs * 0.35, Math.max(...fr.map((f) => f.u1)) + 2, Math.max(...body.map((l) => l.top)) + 1];
    const capText = lines.slice(ci, capEnd + 1).flatMap((l) => l.frags.map((f) => f.t)).join(" ").replace(/\s+/g, " ").trim();
    return { rect, caption: capText, score };
  }

  // ───────── page overlay ─────────
  function wrapFor(n) { return document.querySelector(`#pdfPages .pdf-page-wrap[data-page="${n}"]`); }
  function viewportFor(page) { return page.getViewport({ scale: g("scale") || 1.5 }); }

  function clearOverlay() { document.querySelectorAll(".tbl-ov").forEach((e) => e.remove()); }
  function drawOverlay() {
    clearOverlay();
    if (!T) return;
    const wrap = wrapFor(T.page);
    const canvas = wrap?.querySelector("canvas");
    if (!wrap || !canvas) return;
    const vp = viewportFor(T.pageObj);
    const P = (x, y) => vp.convertToViewportPoint(x, y);
    const [x0, y0, x1, y1] = T.rect;
    const box = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => P(x, y));
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "tbl-ov");
    svg.setAttribute("viewBox", `0 0 ${vp.width} ${vp.height}`);
    svg.style.width = canvas.offsetWidth + "px";
    svg.style.height = canvas.offsetHeight + "px";
    let html = `<polygon class="tbl-ov-box" points="${box.map((p) => p.join(",")).join(" ")}"/>`;
    if (T.F && !T.empty) {
      const line = (u0, v0, u1, v1) => { const a = P(...T.F.from(u0, v0)), b = P(...T.F.from(u1, v1)); return [a, b]; };
      // row separators
      const cuts = T.ruled ? T.rules.h : T.rows.slice(1).map((r, i) => (T.rows[i].bot + r.top) / 2);
      for (const v of cuts) {
        const [a, b] = line(T.ext.u0, v, T.ext.u1, v);
        html += `<line class="tbl-ov-row" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
      }
      T.bounds.forEach((u, k) => {
        const [a, b] = line(u, T.ext.v0, u, T.ext.v1);
        html += `<g class="tbl-ov-col" data-k="${k}"><line class="tbl-ov-hit" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/><line class="tbl-ov-line" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/></g>`;
      });
    }
    svg.innerHTML = html;
    wrap.appendChild(svg);
    if (T.empty || !T.F) return;
    const toFrameU = (ev) => {
      const r = svg.getBoundingClientRect();
      const vx = (ev.clientX - r.left) * vp.width / r.width, vy = (ev.clientY - r.top) * vp.height / r.height;
      const [px, py] = vp.convertToPdfPoint(vx, vy);
      return T.F.to(px, py)[0];
    };
    svg.querySelector(".tbl-ov-box").addEventListener("dblclick", (ev) => {
      ev.preventDefault();
      T.bounds.push(toFrameU(ev)); T.bounds.sort((a, b) => a - b);
      buildGrid(); render(); drawOverlay();
    });
    svg.querySelectorAll(".tbl-ov-col").forEach((gEl) => {
      const k = Number(gEl.dataset.k);
      gEl.addEventListener("dblclick", (ev) => { ev.preventDefault(); ev.stopPropagation(); T.bounds.splice(k, 1); buildGrid(); render(); drawOverlay(); });
      gEl.addEventListener("pointerdown", (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        gEl.setPointerCapture(ev.pointerId);
        const lines = gEl.querySelectorAll("line");
        const move = (e2) => {
          const u = toFrameU(e2);
          const [a, b] = [T.F.from(u, T.ext.v0), T.F.from(u, T.ext.v1)].map((p) => vp.convertToViewportPoint(...p));
          lines.forEach((l) => { l.setAttribute("x1", a[0]); l.setAttribute("y1", a[1]); l.setAttribute("x2", b[0]); l.setAttribute("y2", b[1]); });
          gEl._u = u;
        };
        const up = () => {
          gEl.removeEventListener("pointermove", move); gEl.removeEventListener("pointerup", up);
          if (gEl._u != null) { T.bounds[k] = gEl._u; T.bounds.sort((a, b) => a - b); buildGrid(); render(); drawOverlay(); }
        };
        gEl.addEventListener("pointermove", move); gEl.addEventListener("pointerup", up);
      });
    });
  }

  // ───────── drawing a box ─────────
  function setMode(on) {
    mode = on;
    document.body.classList.toggle("tbl-drawing", on);
    $("tblExtractBtn")?.classList.toggle("btn-primary", on);
    document.querySelectorAll(".tbl-capture").forEach((e) => e.remove());
    if (!on) return;
    document.querySelectorAll("#pdfPages .pdf-page-wrap").forEach(addCapture);
    flashHint("Drag a box around the table’s text. Esc to cancel.");
  }
  function addCapture(wrap) {
    if (wrap.querySelector(".tbl-capture")) return;
    const cap = document.createElement("div");
    cap.className = "tbl-capture";
    wrap.appendChild(cap);
    let start = null, rb = null;
    cap.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      cap.setPointerCapture(ev.pointerId);
      const r = cap.getBoundingClientRect();
      start = [ev.clientX - r.left, ev.clientY - r.top];
      rb = document.createElement("div"); rb.className = "tbl-rubber"; cap.appendChild(rb);
    });
    cap.addEventListener("pointermove", (ev) => {
      if (!start) return;
      const r = cap.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      Object.assign(rb.style, { left: Math.min(x, start[0]) + "px", top: Math.min(y, start[1]) + "px", width: Math.abs(x - start[0]) + "px", height: Math.abs(y - start[1]) + "px" });
    });
    cap.addEventListener("pointerup", async (ev) => {
      if (!start) return;
      const r = cap.getBoundingClientRect();
      const end = [ev.clientX - r.left, ev.clientY - r.top];
      const s = start; start = null; rb?.remove();
      if (Math.abs(end[0] - s[0]) < 8 || Math.abs(end[1] - s[1]) < 8) return;
      const n = Number(wrap.dataset.page);
      const { page } = await pageData(n);
      const vp = viewportFor(page);
      const canvas = wrap.querySelector("canvas");
      const k = vp.width / (canvas.offsetWidth || vp.width);
      const a = vp.convertToPdfPoint(s[0] * k, s[1] * k), b = vp.convertToPdfPoint(end[0] * k, end[1] * k);
      setMode(false);
      await extract(n, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
    });
  }

  function flashHint(msg) {
    let h = $("tblHint");
    if (!h) { h = document.createElement("div"); h.id = "tblHint"; h.className = "tbl-hint"; h.setAttribute("role", "status"); document.body.appendChild(h); }
    h.textContent = msg; h.hidden = false;
    // just inside the top of the page area, so it never covers the toolbar
    const area = document.querySelector(".pdf-main-body")?.getBoundingClientRect();
    if (area && area.width > 0) {
      h.style.top = Math.max(8, area.top + 12) + "px";
      h.style.left = (area.left + area.width / 2) + "px";
    }
    clearTimeout(flashHint._t); flashHint._t = setTimeout(() => { h.hidden = true; }, 4000);
  }

  // ───────── panel ─────────
  function panel() {
    let p = $("tblPanel");
    if (p) return p;
    p = document.createElement("section");
    p.id = "tblPanel"; p.className = "tbl-panel"; p.setAttribute("aria-label", "Extracted table");
    document.body.appendChild(p);
    p.addEventListener("click", onPanelClick);
    p.addEventListener("change", (e) => {
      if (e.target.id === "tblRuled") { T.ruled = e.target.checked; buildGrid(); render(); drawOverlay(); }
      if (e.target.id === "tblJoin") { T.opts.join = e.target.checked; buildGrid(); render(); }
      if (e.target.id === "tblClean") { T.opts.clean = e.target.checked; buildGrid(); render(); }
    });
    p.addEventListener("input", (e) => {
      const td = e.target.closest("td[data-r]");
      if (td) { T.grid[+td.dataset.r][+td.dataset.c] = td.textContent; T.edited = true; }
    });
    return p;
  }
  function render() {
    const p = panel();
    p.hidden = false;
    const collapsed = p.classList.contains("tbl-collapsed");
    const title = T.caption ? T.caption.slice(0, 90) + (T.caption.length > 90 ? "…" : "") : "Table";
    if (T.empty) {
      p.innerHTML = `<header class="tbl-head"><strong>${esc(title)}</strong><span class="muted"> \u00b7 page ${T.page}</span><button type="button" class="tbl-x" data-act="close" aria-label="Close">✕</button></header>
        <p class="tbl-msg">${esc(T.message)}</p>
        <div class="tbl-actions"><button type="button" class="btn btn-secondary btn-xs" data-act="redraw">Draw a box</button></div>`;
      return;
    }
    const nr = T.grid.length, nc = Math.max(0, ...T.grid.map((r) => r.length));
    const head = `<tr><th></th>${Array.from({ length: nc }, (_, c) => `<th><button type="button" class="tbl-mini" data-act="delcol" data-c="${c}" title="Delete column ${c + 1}">✕</button></th>`).join("")}</tr>`;
    const body = T.grid.map((r, i) => `<tr><th class="tbl-rowh"><button type="button" class="tbl-mini" data-act="joinup" data-r="${i}" title="Join with the row above"${i ? "" : " disabled"}>⤒</button><button type="button" class="tbl-mini" data-act="delrow" data-r="${i}" title="Delete row">✕</button></th>${Array.from({ length: nc }, (_, c) => `<td contenteditable="true" data-r="${i}" data-c="${c}">${esc(r[c] || "")}</td>`).join("")}</tr>`).join("");
    p.innerHTML = `
      <header class="tbl-head"><strong>${esc(title)}</strong><span class="muted"> \u00b7 page ${T.page} \u00b7 ${nr} rows × ${nc} columns${T.ruled ? " \u00b7 rows from ruled lines" : T.rules?.v.length ? " \u00b7 columns from ruled lines" : ""}</span><button type="button" class="tbl-min" data-act="min" aria-label="Shrink panel" title="Shrink / expand">${collapsed ? "▴" : "▾"}</button><button type="button" class="tbl-x" data-act="close" aria-label="Close">✕</button></header>
      <div class="tbl-opts">
        ${T.canRule ? `<label title="Use the table's printed horizontal lines: lines between two rules that only continue a cell are joined into one row"><input type="checkbox" id="tblRuled"${T.ruled ? " checked" : ""}> Rows follow ruled lines</label>` : ""}
        <label title="Rows with text in less than half the columns are joined to the row above"><input type="checkbox" id="tblJoin"${T.opts.join ? " checked" : ""}> Join wrapped lines</label>
        <label><input type="checkbox" id="tblClean"${T.opts.clean ? " checked" : ""}> Clean numbers (− → -)</label>
        <button type="button" class="btn btn-secondary btn-xs" data-act="autocols"${sameBounds() ? " disabled" : ""}>Auto columns</button>
        <button type="button" class="btn btn-secondary btn-xs" data-act="redraw">New box</button>
      </div>
      <p class="tbl-tip">Columns wrong? On the page: drag a blue line, double-click in the box to add one, double-click a line to remove it. Cells here can be edited.</p>
      <div class="tbl-scroll"><table class="tbl-grid"><thead>${head}</thead><tbody>${body}</tbody></table></div>
      ${T.notes ? `<p class="tbl-note muted" title="${esc(T.notes)}">Table note, not in the CSV: ${esc(T.notes.slice(0, 160))}${T.notes.length > 160 ? "…" : ""}</p>` : ""}
      <div class="tbl-actions">
        <button type="button" class="btn btn-primary btn-xs" data-act="copy">Copy for Excel / Sheets</button>
        <button type="button" class="btn btn-secondary btn-xs" data-act="csv">↓ CSV</button>
        <span class="tbl-status muted" role="status" aria-live="polite"></span>
      </div>`;
  }
  function sameBounds() { return T.autoBounds && T.bounds.length === T.autoBounds.length && T.bounds.every((b, i) => Math.abs(b - T.autoBounds[i]) < 0.01); }
  function status(msg) { const s = document.querySelector("#tblPanel .tbl-status"); if (s) { s.textContent = msg; setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, 3000); } }

  function onPanelClick(e) {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "close") return close();
    if (act === "min") { const pn = $("tblPanel"); pn.classList.toggle("tbl-collapsed"); b.textContent = pn.classList.contains("tbl-collapsed") ? "▴" : "▾"; return; }
    if (act === "redraw") { $("tblPanel").hidden = true; clearOverlay(); return setMode(true); }
    if (act === "autocols") { T.bounds = [...T.autoBounds]; buildGrid(); render(); drawOverlay(); return; }
    if (act === "delcol") { const c = +b.dataset.c; T.grid.forEach((r) => r.splice(c, 1)); T.edited = true; return render(); }
    if (act === "delrow") { T.grid.splice(+b.dataset.r, 1); T.edited = true; return render(); }
    if (act === "joinup") {
      const i = +b.dataset.r; if (!i) return;
      const a = T.grid[i - 1], r = T.grid[i];
      r.forEach((x, k) => { if ((x || "").trim()) a[k] = (a[k] ? a[k] + " " : "") + x; });
      T.grid.splice(i, 1); T.edited = true; return render();
    }
    if (act === "csv") return downloadCsv();
    if (act === "copy") return copyTable();
  }

  function csvText() {
    const cell = (v) => { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const nc = Math.max(0, ...T.grid.map((r) => r.length));
    return T.grid.map((r) => Array.from({ length: nc }, (_, c) => cell(r[c])).join(",")).join("\r\n");
  }
  function fileBase() {
    const t = (document.title || "paper").replace(/\s*[|\u00b7–-]\s*ScienceEcosystem.*$/i, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "paper";
    return `${t}-${T.number ? "table-" + T.number : "table"}-p${T.page}`;
  }
  function downloadCsv() {
    // BOM so Excel opens UTF-8 (±, µ, ‰) correctly
    const blob = new Blob(["﻿" + csvText()], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = fileBase() + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    status("Downloaded");
  }
  async function copyTable() {
    const nc = Math.max(0, ...T.grid.map((r) => r.length));
    const tsv = T.grid.map((r) => Array.from({ length: nc }, (_, c) => String(r[c] || "").replace(/[\t\n]/g, " ")).join("\t")).join("\n");
    const html = `<table>${T.grid.map((r) => `<tr>${Array.from({ length: nc }, (_, c) => `<td>${esc(r[c] || "")}</td>`).join("")}</tr>`).join("")}</table>`;
    try {
      if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([tsv], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      else await navigator.clipboard.writeText(tsv);
      status("Copied — paste into Excel, Sheets or Word");
    } catch (_) {
      try { await navigator.clipboard.writeText(tsv); status("Copied"); } catch (e2) { status("Copy blocked by the browser — use ↓ CSV"); }
    }
  }

  function close() {
    const p = $("tblPanel"); if (p) p.hidden = true;
    clearOverlay(); setMode(false); T = null;
  }

  // ───────── entry points ─────────
  async function fromCaption(pageNum, number) {
    if (!g("pdfDoc")) return;
    try { typeof jumpToPageWithFlash === "function" ? jumpToPageWithFlash(pageNum) : null; } catch (_) {}
    const guess = await guessFromCaption(pageNum, number).catch(() => null);
    if (!guess) { setMode(true); flashHint(`Couldn’t find the edges of Table ${number} — drag a box around it.`); return null; }
    if (guess.page !== pageNum) { try { jumpToPageWithFlash(guess.page); } catch (_) {} }
    const res = await extract(guess.page, guess.rect, { caption: guess.caption, number });
    setTimeout(() => wrapFor(guess.page)?.querySelector(".tbl-ov")?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 400);
    return res;
  }

  function init() {
    const btn = $("tblExtractBtn");
    btn?.addEventListener("click", () => { if (mode) setMode(false); else { window.SE_pdfPlot?.close?.(); $("tblPanel") && ($("tblPanel").hidden = true); clearOverlay(); T = null; setMode(true); } });
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".tbl-extract-btn");
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      window.SE_pdfPlot?.close?.();
      fromCaption(Number(b.dataset.page), b.dataset.num);
    }, true);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (mode) { setMode(false); e.stopPropagation(); }
      else if (T && !$("tblPanel")?.hidden && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.isContentEditable) { close(); }
    });
    // Zoom re-renders rebuild every page: put our layers back
    const host = $("pdfPages") || document.querySelector(".pdf-main-body") || document.body;
    if (host) new MutationObserver(() => {
      if (mode) document.querySelectorAll("#pdfPages .pdf-page-wrap").forEach(addCapture);
      if (T && !document.querySelector(".tbl-ov")) {
        const c = wrapFor(T.page)?.querySelector("canvas");
        if (c && c.offsetWidth) drawOverlay();
      }
    }).observe(host, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.SE_pdfTable = { start: () => setMode(true), close: () => { if (T || mode) close(); }, fromCaption, extract, get state() { return T; }, csv: () => (T ? csvText() : "") };
})();
