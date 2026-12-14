// scripts/randomizer.js — randomizer.html: seeded group assignment and random numbers.
// PRNG: sfc32 seeded from the seed text via cyrb128 — the same seed and
// settings always reproduce the same list. Runs entirely in the browser.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function cyrb128(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0, k; i < str.length; i++) {
      k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= (h2 ^ h3 ^ h4); h2 ^= h1; h3 ^= h1; h4 ^= h1;
    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
  }
  function sfc32(a, b, c, d) {
    return function () {
      a |= 0; b |= 0; c |= 0; d |= 0;
      const t = (a + b | 0) + d | 0;
      d = d + 1 | 0;
      a = b ^ b >>> 9;
      b = c + (c << 3) | 0;
      c = (c << 21 | c >>> 11);
      c = c + t | 0;
      return (t >>> 0) / 4294967296;
    };
  }
  function rngFrom(seed) {
    const r = sfc32(...cyrb128(String(seed)));
    for (let i = 0; i < 15; i++) r(); // warm-up
    return r;
  }
  const randInt = (r, n) => Math.floor(r() * n); // 0..n-1
  function shuffle(arr, r) {
    for (let i = arr.length - 1; i > 0; i--) { const j = randInt(r, i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  function newSeed() {
    const a = new Uint32Array(2);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return (a[0].toString(36) + a[1].toString(36)).slice(0, 10);
  }
  function download(name, text) {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

  // ── Group assignment ──
  const METHOD_HINT = {
    blocks: "Units are assigned in small shuffled blocks, each containing every group equally often.",
    balanced: "Exactly equal groups (or as close as possible), in random order.",
    simple: "Each unit is assigned independently at random — group sizes can end up unequal, especially in small studies.",
  };

  function assign() {
    const out = $("rzAssignOut");
    const groups = $("rzGroups").value.split(",").map((s) => s.trim()).filter(Boolean);
    const labels = $("rzLabels").value.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    let n = parseInt($("rzN").value, 10);
    if (labels.length) n = labels.length;
    const method = $("rzMethod").value;
    if (groups.length < 2) return (out.innerHTML = '<p class="ss-error">Enter at least two group names, separated by commas.</p>');
    if (new Set(groups).size !== groups.length) return (out.innerHTML = '<p class="ss-error">Group names must be different.</p>');
    if (!(n >= 2 && n <= 100000)) return (out.innerHTML = '<p class="ss-error">Number of units must be between 2 and 100 000.</p>');
    if (!$("rzSeed").value.trim()) $("rzSeed").value = newSeed();
    const seed = $("rzSeed").value.trim();
    const r = rngFrom(seed);
    const k = groups.length;
    let seq = [];
    let blockInfo = "";
    if (method === "simple") {
      for (let i = 0; i < n; i++) seq.push(groups[randInt(r, k)]);
    } else if (method === "balanced") {
      for (let i = 0; i < n; i++) seq.push(groups[i % k]);
      shuffle(seq, r);
    } else {
      const sizes = $("rzBlocks").value.split(",").map((s) => parseInt(s.trim(), 10)).filter((x) => x > 0);
      if (!sizes.length || sizes.some((x) => x % k !== 0)) {
        return (out.innerHTML = `<p class="ss-error">Block sizes must be multiples of the number of groups (${k}), e.g. ${k * 2}, ${k * 3}.</p>`);
      }
      const used = [];
      while (seq.length < n) {
        const bs = sizes[randInt(r, sizes.length)];
        used.push(bs);
        const block = [];
        for (let i = 0; i < bs; i++) block.push(groups[i % k]);
        seq.push(...shuffle(block, r));
      }
      seq = seq.slice(0, n);
      blockInfo = ` of size ${[...new Set(sizes)].join(" or ")}`;
    }
    const counts = groups.map((g) => seq.filter((x) => x === g).length);
    const rowLabel = (i) => (labels[i] || String(i + 1));
    const methodName = method === "blocks" ? `permuted blocks${blockInfo}` : method === "balanced" ? "equal-size shuffled allocation" : "simple randomization";
    const sentence = `${n} units were randomly allocated to ${k} groups (${groups.join(", ")}) using ${methodName}, generated with the ScienceEcosystem Randomizer (seed "${seed}", https://scienceecosystem.org/randomizer.html).`;
    const rows = seq.map((g, i) => `<tr><td>${esc(rowLabel(i))}</td><td><span class="rz-g rz-g${groups.indexOf(g) % 6}">${esc(g)}</span></td></tr>`).join("");
    out.innerHTML = `
      <div class="rz-summary">${groups.map((g, i) => `<span class="rz-g rz-g${i % 6}">${esc(g)}: ${counts[i]}</span>`).join(" ")}</div>
      <div class="rz-actions">
        <button type="button" class="btn btn-secondary" id="rzCsv">↓ Download CSV</button>
        <button type="button" class="btn btn-secondary" id="rzCopy">Copy list</button>
      </div>
      <p class="ss-methods-label">For your methods section</p>
      <p class="ss-methods">${esc(sentence)}</p>
      <div class="rz-table-wrap"><table class="rz-table"><thead><tr><th>${labels.length ? "Unit" : "#"}</th><th>Group</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    const csv = `${labels.length ? "unit" : "number"},group\n` + seq.map((g, i) => `${csvCell(rowLabel(i))},${csvCell(g)}`).join("\n")
      + `\n\n# ${sentence.replace(/\n/g, " ")}\n`;
    $("rzCsv").onclick = () => download(`randomization-${seed}.csv`, csv);
    $("rzCopy").onclick = async () => {
      const text = seq.map((g, i) => `${rowLabel(i)}\t${g}`).join("\n");
      try { await navigator.clipboard.writeText(text); $("rzCopy").textContent = "✓ Copied"; } catch (_) { $("rzCopy").textContent = "Copy failed"; }
      setTimeout(() => ($("rzCopy").textContent = "Copy list"), 2000);
    };
  }

  // ── Random numbers ──
  function numbers() {
    const out = $("rnOut");
    const sets = parseInt($("rnSets").value, 10), count = parseInt($("rnCount").value, 10);
    const from = parseInt($("rnFrom").value, 10), to = parseInt($("rnTo").value, 10);
    const unique = $("rnUnique").checked, sort = $("rnSort").checked;
    if (!(sets >= 1 && sets <= 100) || !(count >= 1 && count <= 10000)) return (out.innerHTML = '<p class="ss-error">Use 1–100 sets of 1–10 000 numbers.</p>');
    if (!(Number.isFinite(from) && Number.isFinite(to) && to >= from)) return (out.innerHTML = '<p class="ss-error">"To" must be at least "From".</p>');
    const range = to - from + 1;
    if (unique && count > range) return (out.innerHTML = `<p class="ss-error">Only ${range} different numbers exist between ${from} and ${to}.</p>`);
    if (!$("rnSeed").value.trim()) $("rnSeed").value = newSeed();
    const seed = $("rnSeed").value.trim();
    const r = rngFrom(seed);
    const all = [];
    for (let s = 0; s < sets; s++) {
      let arr;
      if (unique) {
        if (range <= 200000) {
          const pool = Array.from({ length: range }, (_, i) => from + i);
          // partial Fisher–Yates
          for (let i = 0; i < count; i++) { const j = i + randInt(r, range - i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
          arr = pool.slice(0, count);
        } else {
          const seen = new Set(); arr = [];
          while (arr.length < count) { const v = from + randInt(r, range); if (!seen.has(v)) { seen.add(v); arr.push(v); } }
        }
      } else {
        arr = Array.from({ length: count }, () => from + randInt(r, range));
      }
      if (sort) arr.sort((a, b) => a - b);
      all.push(arr);
    }
    out.innerHTML = `
      <div class="rz-actions">
        <button type="button" class="btn btn-secondary" id="rnCsv">↓ Download CSV</button>
        <button type="button" class="btn btn-secondary" id="rnCopy">Copy</button>
        <span class="muted" style="font-size:.85rem;">Seed "${esc(seed)}"</span>
      </div>
      ${all.map((a, i) => `<p class="rn-set">${sets > 1 ? `<strong>Set ${i + 1}:</strong> ` : ""}${a.join(", ")}</p>`).join("")}`;
    const csv = all.map((a, i) => [`set ${i + 1}`, ...a].join(",")).join("\n") + `\n\n# ${sets} set(s) of ${count} from ${from} to ${to}${unique ? ", no repeats" : ""}; seed "${seed}"; ScienceEcosystem Randomizer\n`;
    $("rnCsv").onclick = () => download(`random-numbers-${seed}.csv`, csv);
    $("rnCopy").onclick = async () => {
      try { await navigator.clipboard.writeText(all.map((a) => a.join(", ")).join("\n")); $("rnCopy").textContent = "✓ Copied"; } catch (_) { $("rnCopy").textContent = "Copy failed"; }
      setTimeout(() => ($("rnCopy").textContent = "Copy"), 2000);
    };
  }

  function init() {
    $("rzSeed").value = newSeed();
    $("rnSeed").value = newSeed();
    const hint = () => { $("rzMethodHint").textContent = METHOD_HINT[$("rzMethod").value]; $("rzBlockRow").hidden = $("rzMethod").value !== "blocks"; };
    $("rzMethod").addEventListener("change", hint); hint();
    $("rzRun").addEventListener("click", assign);
    $("rnRun").addEventListener("click", numbers);
    $("rzNewSeed").addEventListener("click", () => { $("rzSeed").value = newSeed(); });
    $("rnNewSeed").addEventListener("click", () => { $("rnSeed").value = newSeed(); });
    // tabs
    const tabs = [["rzTabAssign", "rzAssign"], ["rzTabNumbers", "rzNumbers"]];
    tabs.forEach(([t, p]) => $(t).addEventListener("click", () => {
      tabs.forEach(([t2, p2]) => { const on = t2 === t; $(t2).classList.toggle("active", on); $(t2).setAttribute("aria-selected", on); $(p2).hidden = !on; });
    }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
