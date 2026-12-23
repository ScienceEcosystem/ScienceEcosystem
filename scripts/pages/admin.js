// Moved out of admin.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
let _stats = null;
let _tablePeriod = "today";
let _chartDays = 30;

async function load(days) {
  days = days || _chartDays;
  const status = document.getElementById("status");
  try {
    const r = await fetch(`/api/admin/stats?days=${days}`, { credentials: "include" });
    if (r.status === 401) { status.textContent = "Please sign in with ORCID first."; return; }
    if (r.status === 403) { status.textContent = "Access denied. This page is restricted."; return; }
    if (!r.ok) throw new Error(r.status);
    _stats = await r.json();
  } catch (e) {
    status.textContent = "Failed to load stats: " + e.message;
    return;
  }

  document.getElementById("status").hidden = true;
  document.getElementById("dashboard").hidden = false;
  const since = _stats.firstDay ? ` · data since ${_stats.firstDay}` : "";
  document.getElementById("lastUpdated").textContent = "Updated " + new Date().toLocaleTimeString() + since;

  renderUserKpis(_stats);
  renderContentKpis(_stats);
  renderGrantSummary(_stats);
  renderBarChart("userGrowthChart", _stats.users.growth, "users");
  renderBarChart("saveGrowthChart", _stats.content.saveGrowth, "saves");
  renderLibDistrib(_stats.users.libDistrib);
  renderKindChart("trafficChart", _stats.traffic, 800);
  renderCrawlers(_stats.traffic.crawlers);
  renderTrafficTable(_tablePeriod);
  renderTopPapers(_stats.content.topPapers);
}

function renderUserKpis(s) {
  const engagePct = s.users.total > 0 ? Math.round(s.users.engaged / s.users.total * 100) : 0;
  const kpis = [
    { label: "Total users",    value: s.users.total,        sub: "registered with ORCID",       cls: "hi" },
    { label: "New this week",  value: s.users.newThisWeek,  sub: "accounts last 7 days" },
    { label: "New this month", value: s.users.newThisMonth, sub: "accounts last 30 days" },
    { label: "Engaged users",  value: s.users.engaged,      sub: `${engagePct}% have saved ≥1 paper`, cls: "green" },
    { label: "Avg library",    value: s.users.avgLibSize,   sub: "papers per active user" },
    { label: "Active sessions",value: s.sessions.active,    sub: "sessions not yet expired" },
  ];
  document.getElementById("kpiUsers").innerHTML = kpis.map(k =>
    `<div class="kpi ${k.cls||''}">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value">${k.value}</div>
      <div class="kpi-sub">${k.sub}</div>
    </div>`).join("");
}

function renderContentKpis(s) {
  const kpis = [
    { label: "Papers saved",   value: s.content.libraryItems, sub: "library items total", cls: "hi" },
    { label: "PDFs stored",    value: s.content.pdfsStored,   sub: "PDF files uploaded" },
    { label: "Annotations",    value: s.content.annotations,  sub: "highlights & notes" },
    { label: "Follows",        value: s.content.follows,      sub: "researcher follows" },
    { label: "Page views",     value: Number(s.allTimeViews).toLocaleString(), sub: "all time", cls: "hi" },
  ];
  document.getElementById("kpiContent").innerHTML = kpis.map(k =>
    `<div class="kpi ${k.cls||''}">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value">${k.value}</div>
      <div class="kpi-sub">${k.sub}</div>
    </div>`).join("");
}

function renderGrantSummary(s) {
  const engagePct = s.users.total > 0 ? Math.round(s.users.engaged / s.users.total * 100) : 0;
  const el = document.getElementById("grantText");
  el.textContent =
    `ScienceEcosystem has ${s.users.total} registered users across ${s.users.newThisMonth} new sign-ups in the last 30 days. ` +
    `${s.users.engaged} users (${engagePct}%) have actively built a personal library, saving a combined ${s.content.libraryItems} papers ` +
    `with an average of ${s.users.avgLibSize} papers per active user. ` +
    `The platform has recorded ${Number(s.allTimeViews).toLocaleString()} page views since launch. ` +
    `Users have uploaded ${s.content.pdfsStored} PDFs, created ${s.content.annotations} annotations, ` +
    `and set ${s.content.follows} researcher follows.`;
}

function renderBarChart(svgId, data, unit) {
  const svg = document.getElementById(svgId);
  if (!data || !data.length) {
    svg.innerHTML = '<text x="250" y="70" text-anchor="middle" fill="#94a3b8" font-size="12">No data yet</text>';
    return;
  }
  const W = 500, H = 140, pad = { t: 10, r: 10, b: 28, l: 30 };
  const iW = W - pad.l - pad.r, iH = H - pad.t - pad.b;
  const maxV = Math.max(...data.map(d => d.count), 1);
  const n = data.length;
  const bw = Math.max(4, (iW / n) - 3);
  let bars = "", labels = "";
  data.forEach((d, i) => {
    const x = pad.l + (i / n) * iW + 1;
    const bh = Math.max(2, (d.count / maxV) * iH);
    const y = pad.t + iH - bh;
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="#0284c7" rx="2" opacity=".85">
      <title>${d.week}: ${d.count} ${unit}</title></rect>`;
    if (i === 0 || i === n - 1 || i === Math.floor(n / 2)) {
      labels += `<text x="${(x + bw/2).toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="#94a3b8" font-size="9">${d.week.slice(5)}</text>`;
    }
  });
  // Y axis labels
  let yLabels = "";
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + (iH / 3) * i;
    const val = Math.round(maxV * (1 - i / 3));
    yLabels += `<text x="${pad.l - 3}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="9">${val}</text>`;
    yLabels += `<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="#f1f5f9" stroke-width="1"/>`;
  }
  svg.innerHTML = yLabels + bars + labels;
}

const KINDS = [
  { key: "people",      label: "People",            color: "#0284c7" },
  { key: "google",      label: "Google",            color: "#16a34a" },
  { key: "bing",        label: "Bing",              color: "#f59e0b" },
  { key: "ai-search",   label: "AI search & answers", color: "#db2777" },
  { key: "ai-training", label: "AI training crawlers", color: "#7c3aed" },
  { key: "other-bot",   label: "Other bots",        color: "#64748b" },
  { key: "unsplit",     label: "Not split (before counting started)", color: "#e2e8f0" },
];
const KIND_LABEL = Object.fromEntries(KINDS.map(k => [k.key, k.label]));

// Daily page views as stacked bars, one colour per kind of visitor.
function renderKindChart(svgId, traffic, W) {
  const svg = document.getElementById(svgId);
  const legend = document.getElementById("kindLegend");
  const daily = traffic.daily || [];
  if (!daily.length) {
    svg.innerHTML = `<text x="${W/2}" y="70" text-anchor="middle" fill="#94a3b8" font-size="13">No traffic data yet.</text>`;
    legend.innerHTML = "";
    return;
  }
  const split = {};
  (traffic.kindDaily || []).forEach(r => { (split[r.day] = split[r.day] || {})[r.kind] = r.hits; });
  const days = daily.map(d => {
    const parts = Object.assign({}, split[d.day] || {});
    const counted = Object.values(parts).reduce((a, b) => a + b, 0);
    if (d.hits > counted) parts.unsplit = d.hits - counted;
    return { day: d.day, total: Math.max(d.hits, counted), parts };
  });
  const totals = {};
  days.forEach(d => KINDS.forEach(k => { totals[k.key] = (totals[k.key] || 0) + (d.parts[k.key] || 0); }));
  // Shares of the views that have a split (grey "not split" days left out).
  const grand = KINDS.reduce((a, k) => a + (k.key === "unsplit" ? 0 : totals[k.key] || 0), 0) || 1;
  legend.innerHTML = KINDS.filter(k => totals[k.key] || k.key === "people").map(k =>
    `<span><i style="background:${k.color}"></i>${k.label} <b>${totals[k.key].toLocaleString()}</b>${k.key === "unsplit" ? "" : ` (${Math.round(totals[k.key] / grand * 100)}%)`}</span>`).join("");

  const H = 160, pad = { t: 10, r: 10, b: 28, l: 44 };
  const iW = W - pad.l - pad.r, iH = H - pad.t - pad.b;
  const max = Math.max(...days.map(d => d.total), 1);
  const n = days.length, slot = iW / n, bw = Math.max(1, slot * 0.75);
  let grid = "", bars = "", xLabels = "";
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (iH / 4) * i;
    grid += `<line x1="${pad.l}" y1="${y}" x2="${W-pad.r}" y2="${y}" stroke="#f1f5f9" stroke-width="1"/>`
         +  `<text x="${pad.l-4}" y="${y+4}" text-anchor="end" fill="#94a3b8" font-size="10">${Math.round(max * (1 - i / 4)).toLocaleString()}</text>`;
  }
  const labelEvery = n <= 31 ? 4 : n <= 90 ? 14 : n <= 180 ? 28 : 60;
  days.forEach((d, i) => {
    const x = pad.l + i * slot + (slot - bw) / 2;
    let y = pad.t + iH;
    const tip = [`${d.day}: ${d.total.toLocaleString()} views`]
      .concat(KINDS.filter(k => d.parts[k.key]).map(k => `${k.label}: ${d.parts[k.key].toLocaleString()}`)).join("\n");
    let seg = "";
    KINDS.forEach(k => {
      const v = d.parts[k.key] || 0;
      if (!v) return;
      const h = (v / max) * iH;
      y -= h;
      seg += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="${k.color}"/>`;
    });
    // One full-height invisible rect per day carries the hover text.
    bars += `<g>${seg}<rect x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${iH}" fill="transparent"><title>${tip}</title></rect></g>`;
    if (i === 0 || i === n - 1 || i % labelEvery === 0)
      xLabels += `<text x="${x + bw / 2}" y="${H-4}" text-anchor="middle" fill="#94a3b8" font-size="9">${n > 365 ? d.day.slice(0, 7) : d.day.slice(5)}</text>`;
  });
  svg.innerHTML = grid + bars + xLabels;
}

function renderCrawlers(rows) {
  const tbody = document.getElementById("crawlerBody");
  if (!rows || !rows.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="color:#94a3b8;padding:.75rem;">No crawler visits counted yet (counting started 17 Dec 2026).</td></tr>';
    return;
  }
  const maxH = Math.max(...rows.map(r => r.hits), 1);
  const color = Object.fromEntries(KINDS.map(k => [k.key, k.color]));
  tbody.innerHTML = rows.map(r => `<tr>
      <td>${escapeHtmlAdmin(r.name || "(unnamed)")}</td>
      <td><span style="color:${color[r.kind] || "#64748b"};font-weight:600;">${KIND_LABEL[r.kind] || r.kind}</span></td>
      <td style="font-weight:600;">${Number(r.hits).toLocaleString()}</td>
      <td><div class="bar-wrap"><div class="bar" style="width:${Math.round(r.hits / maxH * 100)}%; max-width:160px; background:${color[r.kind] || "#64748b"};"></div></div></td>
    </tr>`).join("");
}

function escapeHtmlAdmin(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderLibDistrib(d) {
  if (!d) return;
  const el = document.getElementById("libDistrib");
  el.innerHTML = [
    { val: d.zero,           lbl: "No papers yet" },
    { val: d.one_to_four,    lbl: "1–4 papers" },
    { val: d.five_to_nineteen, lbl: "5–19 papers" },
    { val: d.twenty_plus,   lbl: "20+ papers" },
  ].map(item => `<div class="distrib-item">
    <div class="distrib-val">${item.val}</div>
    <div class="distrib-lbl">${item.lbl}</div>
  </div>`).join("");
}

function renderTrafficTable(period) {
  const key = period === "today" ? "today" : period === "week" ? "thisWeek" : "thisPeriod";
  const rows = _stats.traffic[key] || [];
  const maxH = Math.max(...rows.map(r => r.hits), 1);
  const tbody = document.getElementById("trafficBody");
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="color:#94a3b8;padding:.75rem;">No data for this period.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(r => {
    const pct = Math.round((r.hits / maxH) * 100);
    const label = r.page === "/" ? "Home" : r.page.replace(/^\//, "");
    return `<tr>
      <td><a href="${r.page}" target="_blank" style="color:#2e7f9f;">${label}</a></td>
      <td style="font-weight:600;">${Number(r.hits).toLocaleString()}</td>
      <td><div class="bar-wrap"><div class="bar" style="width:${pct}%; max-width:180px;"></div></div></td>
    </tr>`;
  }).join("");
}

function renderTopPapers(papers) {
  const tbody = document.getElementById("topPapersBody");
  if (!papers || !papers.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="color:#94a3b8;padding:.75rem;">No data yet.</td></tr>';
    return;
  }
  tbody.innerHTML = papers.map((p, i) => {
    const url = p.id ? `paper.html?id=${encodeURIComponent(p.id)}` : "#";
    return `<tr>
      <td style="color:#94a3b8;font-weight:600;">${i + 1}</td>
      <td><a href="${url}" target="_blank" style="color:#2e7f9f;">${p.title || "Untitled"}</a></td>
      <td style="font-weight:600;">${p.saves}</td>
    </tr>`;
  }).join("");
}

// Wire controls
document.getElementById("chartPeriodSel").addEventListener("change", function() {
  _chartDays = Number(this.value);
  load(_chartDays);
});
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    _tablePeriod = btn.dataset.period;
    renderTrafficTable(_tablePeriod);
  });
});

// ── Profile problem reports (from "Report a problem with this profile") ──
let _reportStatus = "pending";
const escA = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const csrfHeader = () => {
  const m = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
  return m ? { "X-CSRF-Token": decodeURIComponent(m[1]) } : {};
};
const REPORT_LABEL = { wrong_works: "Papers not by this person", duplicate: "Duplicate profile", other: "Other" };

async function loadReports() {
  const box = document.getElementById("reportsList");
  try {
    const r = await fetch(`/api/admin/author-reports?status=${_reportStatus}`, { credentials: "include" });
    if (!r.ok) throw new Error(r.status);
    const { reports } = await r.json();
    if (_reportStatus === "pending") document.getElementById("reportsCount").textContent = reports.length ? `(${reports.length} pending)` : "";
    if (!reports.length) { box.innerHTML = `<p style="color:#64748b;">No ${_reportStatus} reports.</p>`; return; }
    box.innerHTML = reports.map(rp => `
      <div style="border-top:1px solid #e2e8f0;padding:.6rem 0;">
        <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;">
          <strong>${escA(REPORT_LABEL[rp.report_type] || rp.report_type)}</strong>
          <a href="profile.html?id=${encodeURIComponent(rp.author_id)}" target="_blank" rel="noopener">${escA(rp.author_id)}</a>
          ${rp.other_author_id ? `↔ <a href="profile.html?id=${encodeURIComponent(rp.other_author_id)}" target="_blank" rel="noopener">${escA(rp.other_author_id)}</a>` : ""}
          <span style="color:#64748b;">by ${escA(rp.reporter_name || rp.orcid)} · ${new Date(rp.created_at).toLocaleDateString()}${rp.auto_applied ? " · applied automatically (profile owner)" : ""}</span>
        </div>
        ${rp.work_ids && rp.work_ids.length ? `<div style="margin:.3rem 0;">Works: ${rp.work_ids.map(w => `<a href="paper.html?id=${encodeURIComponent(w)}" target="_blank" rel="noopener">${escA(w)}</a>`).join(", ")}</div>` : ""}
        ${rp.note ? `<div style="margin:.3rem 0;white-space:pre-wrap;">${escA(rp.note)}</div>` : ""}
        <details style="margin:.3rem 0;"><summary style="cursor:pointer;color:#475569;">Text to send to OpenAlex support (fixes it at the source)</summary>
          <textarea readonly rows="5" style="width:100%;font-size:.78rem;margin-top:.3rem;">${escA(rp.openalex_text)}</textarea></details>
        ${rp.status === "pending" ? `<div style="display:flex;gap:.4rem;margin-top:.3rem;">
          <button class="tab-btn" data-review="approve" data-id="${rp.id}" style="background:#15803d;color:#fff;">Approve &amp; apply</button>
          <button class="tab-btn" data-review="reject" data-id="${rp.id}">Reject</button></div>` : ""}
      </div>`).join("");
    box.querySelectorAll("[data-review]").forEach(b => b.addEventListener("click", async () => {
      b.disabled = true;
      const res = await fetch(`/api/admin/author-reports/${b.dataset.id}`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...csrfHeader() },
        body: JSON.stringify({ action: b.dataset.review }),
      });
      if (!res.ok) { b.disabled = false; alert("Could not update the report (" + res.status + ")"); return; }
      loadReports();
    }));
  } catch (e) {
    box.textContent = "Could not load reports: " + e.message;
  }
}
document.querySelectorAll("#reportTabs [data-rstatus]").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll("#reportTabs [data-rstatus]").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  _reportStatus = btn.dataset.rstatus;
  loadReports();
}));

load(_chartDays).then(() => { if (!document.getElementById("dashboard").hidden) loadReports(); });
setInterval(() => load(_chartDays), 5 * 60 * 1000);
