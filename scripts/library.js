// scripts/library.js
let SE_LIB_MAP = null; // { [paperId | openalex id | "doi:…" | doi]: library item id }

function normalizeDoi(raw){
  if (!raw) return "";
  return String(raw)
    .trim()
    .replace(/^doi:/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
}

async function seApi(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  const ct = res.headers.get("content-type") || "";
  return ct.includes("application/json") ? res.json() : res.text();
}

async function loadLibraryOnce() {
  if (SE_LIB_MAP) return SE_LIB_MAP;
  try {
    const res = await fetch("/api/library", { credentials: "include" });
    if (res.status === 401) {
      SE_LIB_MAP = Object.create(null);
      return SE_LIB_MAP;
    }
    if (!res.ok) throw new Error("Library check failed");
    const items = await res.json();
    SE_LIB_MAP = Object.create(null);
    for (const it of items) {
      if (!it) continue;
      if (!it.id) continue;
      const itemId = String(it.id);
      SE_LIB_MAP[itemId] = itemId;
      if (it.openalex_id) SE_LIB_MAP[String(it.openalex_id)] = itemId;
      const doi = normalizeDoi(it.doi).toLowerCase();
      if (doi) {
        SE_LIB_MAP["doi:" + doi] = itemId;
        SE_LIB_MAP[doi] = itemId;
      }
    }
  } catch (e) {
    console.warn("Library check error:", e);
    // Not signed in or server error → empty cache (don’t throw)
    SE_LIB_MAP = Object.create(null);
  }
  return SE_LIB_MAP;
}

function lookupKey(id) {
  const k = String(id || "");
  return /^doi:/i.test(k) ? "doi:" + normalizeDoi(k).toLowerCase() : k;
}

function isSaved(id) {
  return !!(SE_LIB_MAP && SE_LIB_MAP[lookupKey(id)]);
}

// The library item id a paper is saved under (search results use OpenAlex
// ids, the library may hold the same paper under a "doi:…" id), or null.
function itemIdFor(id, doi) {
  if (!SE_LIB_MAP) return null;
  const byId = id ? SE_LIB_MAP[lookupKey(id)] : null;
  if (byId) return String(byId);
  const d = normalizeDoi(doi).toLowerCase();
  return d ? (SE_LIB_MAP["doi:" + d] ? String(SE_LIB_MAP["doi:" + d]) : null) : null;
}

// Saved stays clickable: it opens the menu with "Open in library" and the
// folder checkboxes (scripts/components.js).
function markSavedButton(btn) {
  if (!btn) return;
  btn.textContent = "Saved ✓ ▾";
  btn.classList.add("btn-success");
  btn.disabled = false;
  btn.setAttribute("data-saved", "1");
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-label", "In your library: open it or choose folders");
  btn.title = "In your library: open it or choose folders";
}

let SE_COLLECTIONS_CACHE = null; // null = not fetched, [] = fetched but empty/not-signed-in
async function loadCollectionsOnce(force) {
  if (SE_COLLECTIONS_CACHE && !force) return SE_COLLECTIONS_CACHE;
  try {
    const res = await fetch("/api/collections", { credentials: "include" });
    if (!res.ok) { SE_COLLECTIONS_CACHE = []; return SE_COLLECTIONS_CACHE; }
    const data = await res.json();
    SE_COLLECTIONS_CACHE = (Array.isArray(data) ? data : []).filter(c => !c.deleted_at);
  } catch (_) {
    SE_COLLECTIONS_CACHE = [];
  }
  return SE_COLLECTIONS_CACHE;
}

async function createCollection(name, parentId) {
  const col = await seApi("/api/collections", {
    method: "POST",
    body: JSON.stringify({ name, parent_id: parentId || null }),
  });
  if (SE_COLLECTIONS_CACHE) SE_COLLECTIONS_CACHE.push(col);
  return col;
}

// Ensure we always attach the helpers onto SE_LIB (even if it existed already)
(globalThis.SE_LIB ??= {});
// Folders this library item is in (ids), and adding/removing it.
async function collectionsOfItem(itemId) {
  const r = await seApi("/api/library/item-collections?id=" + encodeURIComponent(itemId));
  return (r?.collection_ids || []).map(Number);
}
async function addToCollection(collectionId, itemId) {
  await seApi(`/api/collections/${encodeURIComponent(collectionId)}/items`, {
    method: "POST", body: JSON.stringify({ id: String(itemId) }),
  });
}
async function removeFromCollection(collectionId, itemId) {
  await seApi(`/api/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(itemId)}`, { method: "DELETE" });
}

Object.assign(globalThis.SE_LIB, {
  loadLibraryOnce, isSaved, itemIdFor, markSavedButton, loadCollectionsOnce, createCollection,
  collectionsOfItem, addToCollection, removeFromCollection,
});

// After saving, sync any PDF annotations that were made before the paper was in the library
async function syncLocalAnnotationsForPaper(paperId, pdfUrl) {
  if (!paperId) return;
  // Check both possible localStorage keys (full URL or just the pdfUrl)
  const keysToTry = pdfUrl
    ? [`se_annotations_${encodeURIComponent(pdfUrl)}`]
    : [];
  // Also scan all localStorage keys for this paperId pattern
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("se_annotations_")) keysToTry.push(k);
  }
  for (const key of keysToTry) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const annots = JSON.parse(raw);
      if (!Array.isArray(annots) || !annots.length) continue;
      const inferredPdfUrl = key.replace("se_annotations_", "");
      await fetch("/api/library/pdf-annotations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paper_id: paperId,
          pdf_url: decodeURIComponent(inferredPdfUrl),
          annotations: annots
        })
      });
    } catch (_) {}
  }
}

function showSavedToast(msg = "Saved to library") {
  const el = document.createElement("div");
  el.textContent = msg;
  Object.assign(el.style, { position:"fixed", bottom:"1.25rem", right:"1.25rem", background:"#15803d", color:"#fff", padding:".6rem 1rem", borderRadius:"8px", fontSize:".9rem", zIndex:"9000", boxShadow:"0 4px 12px rgba(0,0,0,.2)", opacity:"0", transition:"opacity .2s" });
  document.body.appendChild(el);
  requestAnimationFrame(()=>{ el.style.opacity="1"; });
  setTimeout(()=>{ el.style.opacity="0"; setTimeout(()=>el.remove(),200); }, 2500);
}

// Global save helper that can flip the clicked button
globalThis.savePaper = async function savePaper(paper, btnEl, collectionId) {
  if (!paper || !paper.id || !paper.title) {
    alert("Missing paper id/title");
    return;
  }
  try {
    const result = await seApi("/api/library", {
      method: "POST",
      body: JSON.stringify({ id: String(paper.id), title: String(paper.title), doi: paper.doi || null }),
    });
    const savedId = result?.existing_id ? String(result.existing_id) : String(paper.id);
    // Update local cache + UI
    (SE_LIB_MAP ??= Object.create(null));
    SE_LIB_MAP[savedId] = savedId;
    SE_LIB_MAP[lookupKey(paper.id)] = savedId;
    const savedDoi = normalizeDoi(paper.doi).toLowerCase();
    if (savedDoi) { SE_LIB_MAP["doi:" + savedDoi] = savedId; SE_LIB_MAP[savedDoi] = savedId; }
    if (btnEl) markSavedButton(btnEl);

    let folderName = null;
    if (collectionId) {
      try {
        await addToCollection(collectionId, savedId);
        folderName = (SE_COLLECTIONS_CACHE || []).find(c => String(c.id) === String(collectionId))?.name || null;
      } catch (_) {}
    }
    showSavedToast(
      result?.duplicate ? "Already in library"
      : folderName ? `Saved to "${folderName}"`
      : "Saved to library"
    );

    // Hydrate full metadata (authors, year, venue, abstract) right away so the
    // item doesn't sit as "Untitled" until the library inspector is opened
    if (!result?.duplicate) {
      seApi(`/api/items/${encodeURIComponent(savedId)}/refresh`, { method: "POST" }).catch(() => {});
    }

    // Sync any PDF annotations that were made before this paper was saved
    const pdfUrl = paper.pdfUrl || null;
    syncLocalAnnotationsForPaper(savedId, pdfUrl).catch(() => {});
    return savedId;
  } catch (e) {
    const msg = String(e?.message || "");
    if (msg.includes("Not signed in")) {
      if (confirm("Please sign in with ORCID to save. Go to login?")) {
        location.href = "/auth/orcid/login";
      }
    } else {
      alert(`Could not save: ${msg}`);
    }
  }
};
