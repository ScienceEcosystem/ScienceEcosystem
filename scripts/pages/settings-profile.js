// Moved out of settings-profile.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
async function api(path, opts) {
  const r = await fetch(path, { credentials: "include", ...(opts || {}) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

function val(id) { return (document.getElementById(id) || {}).value || ""; }
function setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v || ""; }

// ── Chip helpers ────────────────────────────────────────────────
function renderChips(containerId, items, onRemove) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.textContent = "";
  items.forEach((item, i) => {
    const chip = document.createElement("span");
    chip.style.cssText = "display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:20px;background:#f1f5f9;border:1px solid #e2e8f0;font-size:.82rem;";
    chip.append(String(item));
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "×";
    x.setAttribute("aria-label", "Remove " + String(item));
    x.style.cssText = "background:none;border:none;cursor:pointer;color:#94a3b8;font-size:1rem;line-height:1;padding:0;";
    x.addEventListener("click", () => onRemove(i));
    chip.appendChild(x);
    box.appendChild(chip);
  });
}

// ── Affiliations state ────────────────────────────────────────
let _affiliations = [];
function renderAffiliations() {
  renderChips("affiliationsList", _affiliations, (i) => {
    _affiliations.splice(i, 1);
    renderAffiliations();
    // Sync primary affiliation hidden field
    document.getElementById("affiliation").value = _affiliations[0] || "";
  });
}

// ── Claimed IDs state ─────────────────────────────────────────
let _claimedIds = []; // from /api/claims (additional IDs only — primary is separate)
function renderClaimedIds() {
  renderChips("claimedIdsList", _claimedIds.map(c => c.author_id), (i) => {
    removeClaim(_claimedIds[i].author_id);
  });
}
async function addClaim(id) {
  const msg = document.getElementById("claimMsg");
  const clean = id.trim().toUpperCase().replace(/^HTTPS?:\/\/OPENALEX\.ORG\//i, "");
  if (!clean.match(/^A\d+$/)) { msg.textContent = "Invalid ID format — should be like A5023888391"; return; }
  try {
    await api("/api/claims", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ author_id: clean }) });
    _claimedIds.push({ author_id: clean });
    renderClaimedIds();
    document.getElementById("newClaimId").value = "";
    msg.textContent = "";
  } catch(e) { msg.textContent = "Could not add ID: " + e.message; }
}
async function removeClaim(id) {
  try {
    await api("/api/claims/" + encodeURIComponent(id), { method: "DELETE" });
    _claimedIds = _claimedIds.filter(c => c.author_id !== id);
    renderClaimedIds();
  } catch(e) { console.error(e); }
}

// ── Load ──────────────────────────────────────────────────────
async function load() {
  const msg = document.getElementById("msg");
  let me;
  try { me = await api("/api/me"); }
  catch { msg.textContent = "Please sign in with ORCID to edit your profile."; return; }

  // Avatar preview
  const initials = (me.name || "?").split(" ").map(w=>w[0]).slice(0,2).join("").toUpperCase();
  document.getElementById("avatarInitials").textContent = initials;
  if (me.avatar_url) {
    const img = document.getElementById("avatarPreview");
    const orcidEnc = encodeURIComponent(me.orcid);
    img.src = "/api/avatar/" + orcidEnc + "?t=" + Date.now();
    img.style.display = "block";
    document.getElementById("avatarInitials").style.display = "none";
    img.onerror = function(){ img.style.display="none"; document.getElementById("avatarInitials").style.display=""; };
  }

  setVal("name", me.name);
  setVal("bio", me.bio);
  setVal("keywords", (me.keywords || []).join(", "));
  setVal("languages", (me.languages || []).join(", "));
  setVal("visibility", me.visibility || "public");
  setVal("openalex_author_id", me.openalex_author_id);
  setVal("google_scholar_url", me.google_scholar_url);
  setVal("researchgate_url", me.researchgate_url);
  setVal("semantic_scholar_url", me.semantic_scholar_url);
  setVal("github_url", me.github_url);
  setVal("linkedin_url", me.linkedin_url);
  setVal("twitter_url", me.twitter_url);
  setVal("wos_url", me.wos_url);
  setVal("website_url", me.website_url);

  // Affiliations: use new affiliations[] array, fall back to legacy affiliation field
  _affiliations = (me.affiliations && me.affiliations.length)
    ? [...me.affiliations]
    : (me.affiliation ? [me.affiliation] : []);
  renderAffiliations();

  // Load additional claimed IDs (primary is separate above)
  try {
    const claims = await api("/api/claims");
    const primaryId = (me.openalex_author_id || "").trim().toUpperCase();
    _claimedIds = (claims.claims || []).filter(c => c.author_id.toUpperCase() !== primaryId);
    renderClaimedIds();
  } catch(_) {}

  // Public profile URL
  const profileUrl = "profile.html?orcid=" + encodeURIComponent(me.orcid);
  const display = document.getElementById("profileUrlDisplay");
  if (display) display.textContent = window.location.origin + "/" + profileUrl;
  const viewBtn = document.getElementById("viewPublicProfile");
  if (viewBtn) viewBtn.href = profileUrl;
}

// ── Save ──────────────────────────────────────────────────────
async function save() {
  const msg = document.getElementById("msg");
  msg.textContent = "Saving…";
  const primaryAffiliation = _affiliations[0] || "";
  const body = {
    name:                 val("name"),
    affiliation:          primaryAffiliation,
    affiliations:         _affiliations,
    bio:                  val("bio"),
    keywords:             val("keywords").split(",").map(s => s.trim()).filter(Boolean),
    languages:            val("languages").split(",").map(s => s.trim()).filter(Boolean),
    links:                [],
    visibility:           val("visibility"),
    openalex_author_id:   val("openalex_author_id").trim() || null,
    google_scholar_url:   val("google_scholar_url") || null,
    researchgate_url:     val("researchgate_url") || null,
    semantic_scholar_url: val("semantic_scholar_url") || null,
    github_url:           val("github_url") || null,
    linkedin_url:         val("linkedin_url") || null,
    twitter_url:          val("twitter_url") || null,
    wos_url:              val("wos_url") || null,
    website_url:          val("website_url") || null,
  };
  try {
    await api("/api/settings/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    msg.style.color = "#16a34a";
    msg.textContent = "✓ Saved successfully.";
    setTimeout(() => { msg.textContent = ""; }, 3000);
  } catch (e) {
    msg.style.color = "#dc2626";
    msg.textContent = "Failed to save. Please ensure you are signed in.";
  }
}

async function deleteAccount() {
  const msg = document.getElementById("deleteMsg");
  if (!confirm("Are you absolutely sure? This will permanently delete your account, library, and all annotations. This cannot be undone.")) return;
  msg.style.color = "#475569";
  msg.textContent = "Deleting…";
  try {
    await api("/api/account", { method: "DELETE" });
    msg.style.color = "#16a34a";
    msg.textContent = "Account deleted. Redirecting…";
    setTimeout(() => { window.location.href = "index.html"; }, 1500);
  } catch (e) {
    msg.style.color = "#dc2626";
    msg.textContent = "Failed to delete account. Please contact info@scienceecosystem.org.";
  }
}

// ── API tokens ──────────────────────────────────────────────────
function fmtDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
async function loadTokens() {
  let tokens = [];
  try { tokens = await api("/api/tokens"); } catch (_) { tokens = []; }
  const body = document.getElementById("tokensTableBody");
  const empty = document.getElementById("tokensEmptyMsg");
  if (!body) return;
  if (!tokens.length) {
    body.innerHTML = "";
    if (empty) empty.style.display = "";
    return;
  }
  if (empty) empty.style.display = "none";
  body.innerHTML = tokens.map(t => `
    <tr style="border-bottom:1px solid #f1f5f9;">
      <td style="padding:.4rem .5rem;">${(t.label || "Untitled").replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</td>
      <td style="padding:.4rem .5rem; color:#475569;">${t.scope}</td>
      <td style="padding:.4rem .5rem; color:#475569;">${fmtDate(t.created_at)}</td>
      <td style="padding:.4rem .5rem; color:#475569;">${fmtDate(t.last_used_at)}</td>
      <td style="padding:.4rem .5rem;"><button type="button" class="revoke-token-btn" data-id="${t.id}" style="border:none; background:none; color:#b91c1c; cursor:pointer; font-size:.8rem;">Revoke</button></td>
    </tr>`).join("");
  body.querySelectorAll(".revoke-token-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!confirm("Revoke this token? Anything connected using it will stop working immediately.")) return;
      try { await api("/api/tokens/" + btn.dataset.id, { method: "DELETE" }); await loadTokens(); }
      catch (_) { alert("Could not revoke token."); }
    });
  });
}
async function createToken() {
  const btn = document.getElementById("createTokenBtn");
  const label = document.getElementById("newTokenLabel").value.trim();
  const scope = document.getElementById("newTokenWrite").checked ? "read_write" : "read";
  btn.disabled = true;
  try {
    const created = await api("/api/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label, scope }) });
    document.getElementById("newTokenValue").textContent = created.token;
    document.getElementById("mcpAddCommand").textContent =
      'claude mcp add --transport http scienceecosystem https://scienceecosystem.org/mcp \\\n' +
      '  --header "Authorization: Bearer ' + created.token + '" --scope user';
    document.getElementById("newTokenBox").hidden = false;
    document.getElementById("newTokenLabel").value = "";
    document.getElementById("newTokenWrite").checked = false;
    await loadTokens();
  } catch (_) {
    alert("Could not create token.");
  } finally {
    btn.disabled = false;
  }
}

// ── Library access ──
async function loadLibraryAccess() {
  try {
    const r = await fetch("/api/settings/library-access", { credentials: "include" });
    if (!r.ok) return;
    const d = await r.json();
    // Don't overwrite anything the user already started typing.
    const nameEl = document.getElementById("libName"), proxyEl = document.getElementById("libProxy");
    if (!nameEl.value) nameEl.value = d.name || "";
    if (!proxyEl.value) proxyEl.value = d.prefix || "";
  } catch (_) {}
}
async function saveLibraryAccess(clear) {
  const msg = document.getElementById("libMsg");
  const body = clear ? { proxy: "", name: "" } : {
    proxy: document.getElementById("libProxy").value.trim(),
    name: document.getElementById("libName").value.trim(),
  };
  msg.style.color = ""; msg.textContent = "Saving…";
  try {
    const r = await fetch("/api/settings/library-access", {
      method: "PUT", credentials: "include",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Could not save");
    document.getElementById("libProxy").value = d.prefix || "";
    document.getElementById("libName").value = d.name || "";
    // keep the in-page session copy in sync so "Test" uses the new link
    if (globalThis.SE_SESSION) globalThis.SE_SESSION.library_access = d.prefix ? { prefix: d.prefix, name: d.name } : null;
    msg.style.color = "#15803d";
    msg.textContent = d.prefix ? "Saved — paywalled papers now show an access button." : "Removed.";
  } catch (e) {
    msg.style.color = "#b91c1c"; msg.textContent = e.message;
  }
}
function testLibraryAccess() {
  const link = globalThis.SE_libraryLink && globalThis.SE_libraryLink("https://doi.org/10.1038/nature14539");
  const msg = document.getElementById("libMsg");
  if (!link) { msg.style.color = "#b91c1c"; msg.textContent = "Save a library link first."; return; }
  window.open(link, "_blank", "noopener");
  msg.style.color = ""; msg.textContent = "Opened in a new tab — after your university login it should show the full article.";
}

window.addEventListener("DOMContentLoaded", () => {
  load();
  loadTokens();
  loadLibraryAccess();
  document.getElementById("libSaveBtn").addEventListener("click", () => saveLibraryAccess(false));
  document.getElementById("libClearBtn").addEventListener("click", () => saveLibraryAccess(true));
  document.getElementById("libTestBtn").addEventListener("click", testLibraryAccess);
  document.getElementById("createTokenBtn").addEventListener("click", createToken);
  document.getElementById("copyTokenBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById("newTokenValue").textContent);
      const b = document.getElementById("copyTokenBtn");
      const orig = b.textContent; b.textContent = "Copied!"; setTimeout(() => { b.textContent = orig; }, 1500);
    } catch (_) {}
  });
  document.getElementById("copyCommandBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById("mcpAddCommand").textContent);
      const b = document.getElementById("copyCommandBtn");
      const orig = b.textContent; b.textContent = "Copied!"; setTimeout(() => { b.textContent = orig; }, 1500);
    } catch (_) {}
  });
  document.getElementById("saveBtn").addEventListener("click", save);
  document.getElementById("deleteAccountBtn").addEventListener("click", deleteAccount);

  // Affiliation add
  document.getElementById("addAffiliationBtn").addEventListener("click", () => {
    const inp = document.getElementById("newAffiliation");
    const v = inp.value.trim();
    if (v && !_affiliations.includes(v)) { _affiliations.push(v); renderAffiliations(); }
    inp.value = "";
  });
  document.getElementById("newAffiliation").addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); document.getElementById("addAffiliationBtn").click(); }
  });

  // Claimed ID add
  document.getElementById("addClaimBtn").addEventListener("click", () => {
    addClaim(document.getElementById("newClaimId").value);
  });
  document.getElementById("newClaimId").addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); document.getElementById("addClaimBtn").click(); }
  });

  // Import from ORCID — fills blanks only, never overwrites existing values
  document.getElementById("importOrcidBtn").addEventListener("click", async function() {
    const btn = this;
    const msg = document.getElementById("msg");
    btn.disabled = true;
    btn.textContent = "Importing…";
    try {
      await api("/api/settings/import-orcid", { method: "POST" });
      await load();
      if (msg) { msg.style.color = "#16a34a"; msg.textContent = "Imported from ORCID — review and save below."; }
    } catch (e) {
      if (msg) { msg.style.color = "#dc2626"; msg.textContent = "Could not import from ORCID. Please try again."; }
    } finally {
      btn.disabled = false;
      btn.textContent = "Import from ORCID";
    }
  });

  // Avatar upload
  document.getElementById("avatarInput").addEventListener("change", async function() {
    const file = this.files[0];
    if (!file) return;
    const msg = document.getElementById("avatarMsg");
    msg.style.color = "#16a34a";
    msg.textContent = "Uploading…";
    msg.style.display = "block";
    try {
      // Resize client-side to max 400×400 before uploading
      const blob = await new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const MAX = 400;
          const ratio = Math.min(MAX / img.naturalWidth, MAX / img.naturalHeight, 1);
          const w = Math.round(img.naturalWidth * ratio);
          const h = Math.round(img.naturalHeight * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          canvas.toBlob(resolve, "image/jpeg", 0.88);
        };
        img.onerror = reject;
        img.src = url;
      });
      const form = new FormData();
      form.append("avatar", blob, "avatar.jpg");
      const res = await fetch("/api/profile/avatar", {
        method: "POST", credentials: "include", body: form
      });
      if (!res.ok) throw new Error(await res.text());
      // Show preview
      const preview = document.getElementById("avatarPreview");
      preview.src = URL.createObjectURL(blob);
      preview.style.display = "block";
      document.getElementById("avatarInitials").style.display = "none";
      msg.textContent = "Photo saved!";
      setTimeout(() => { msg.style.display = "none"; }, 3000);
    } catch(e) {
      msg.style.color = "#dc2626";
      msg.textContent = "Upload failed. " + (e.message || "");
    }
  });
});

// The form is saved by its own buttons; Enter must not submit the page.
document.getElementById("profileForm")?.addEventListener("submit", (e) => e.preventDefault());
