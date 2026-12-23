// scripts/components.js
(function () {
  // Avoid redefining if included twice
  if (globalThis.SE?.components) return;

  var UNPAYWALL_EMAIL = "info@scienceecosystem.org"; // for Unpaywall compliance

  // ---------- helpers ----------
  // href from outside data: http(s) only, escaped.
  function safeHref(u){ u = String(u == null ? "" : u); return /^https?:\/\//i.test(u) ? escapeHtml(u) : "#"; }
  function escapeHtml(str){
    str = (str==null?"":String(str));
    return str.replace(/[&<>'"]/g, function(c){
      return ({ "&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[c];
    });
  }
  function get(obj, path, fb){
    try{ var p=path.split("."), cur=obj;
      for(var i=0;i<p.length;i++){ if(cur==null) return fb; cur=cur[p[i]]; }
      return cur==null?fb:cur;
    } catch(e){ return fb; }
  }
  function idTailFrom(anyId){
    if (!anyId) return "";
    return String(anyId).replace(/^https?:\/\/openalex\.org\//i,"");
  }
  function doiFrom(work){ return work.doi || get(work,"ids.doi",null); }
  function doiUrl(doi){
    if (!doi) return null;
    var d = String(doi).replace(/^doi:/i,"");
    return (d.indexOf("http")===0) ? d : ("https://doi.org/" + d);
  }
  function journalFrom(work){
    // Software/dataset works (GitHub->Zenodo archives, etc.) resolve to
    // OpenAlex "repository"-type sources, whose display_name is often the
    // repository platform's own confusingly journal-sounding name (e.g. a
    // repository literally named "Open MIND") rather than an actual venue.
    // Label those by kind instead of repeating misleading upstream metadata.
    var srcType = get(work,"host_venue.type",null) || get(work,"primary_location.source.type",null);
    if ((work.type === "software" || work.type === "dataset") && srcType === "repository"){
      return work.type === "software" ? "Code archive" : "Data archive";
    }
    return get(work,"host_venue.display_name",null)
        || get(work,"primary_location.source.display_name","Unknown venue");
  }
  // NEW: resolve source tail and build a journal link HTML for cards (keeps old text helpers untouched)
  function sourceTailFrom(work){
    var srcId = get(work,"host_venue.id",null) || get(work,"primary_location.source.id",null);
    return srcId ? idTailFrom(srcId) : "";
  }
  function journalLinkHTML(work){
    var name = journalFrom(work) || "Unknown venue";
    var tail = sourceTailFrom(work);
    return tail
      ? '<a href="journal.html?id='+encodeURIComponent(tail)+'">'+escapeHtml(name)+'</a>'
      : escapeHtml(name);
  }

  function abstractTextFrom(work){
    var idx = work.abstract_inverted_index;
    if (!idx || typeof idx !== "object") return "";
    var words = [];
    Object.keys(idx).forEach(function(word){
      var pos = idx[word] || [];
      for (var i=0;i<pos.length;i++){ words[pos[i]] = word; }
    });
    return (words.join(" ") || "");
  }
  function firstSentence(s){
    if (!s) return "";
    var m = s.match(/[^.!?]*[.!?]/);
    return m ? m[0].trim() : s.trim();
  }
  function maybeHighlight(text, q){
    try{
      if (globalThis.SE?.search?.highlight) return globalThis.SE.search.highlight(text, q);
    } catch(_){}
    return escapeHtml(text || "");
  }

  // Citation formatting lives in scripts/cite.js (SE.cite) + server/cite.js.

  // ---------- Unpaywall (adds "downloadable" PDF info) ----------
  var oaCache = Object.create(null);
  async function fetchUnpaywall(doi){
    if (!doi) return null;
    var key = String(doi).toLowerCase().replace(/^doi:/,"");
    if (oaCache[key]) return oaCache[key];
    var url = "https://api.unpaywall.org/v2/" + encodeURIComponent(key) + "?email=" + encodeURIComponent(UNPAYWALL_EMAIL);
    try{
      var res = await fetch(url);
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      var data = await res.json();
      var best = data.best_oa_location || null;
      var pdfUrl = best && (best.url_for_pdf || best.url);
      var isOa = !!pdfUrl;
      var out = { isOa: isOa, pdfUrl: pdfUrl || null, license: best ? best.license : null, source: "unpaywall" };
      oaCache[key] = out;
      return out;
    }catch(e){
      oaCache[key] = { isOa:false, pdfUrl:null, source:"unpaywall" };
      return oaCache[key];
    }
  }

  // ---------- OA Resolver (server-side aggregation) ----------
  // Returns the resolver payload, null when nothing was found, or the
  // string "retry" when the server said 429 (not cached, so it can be
  // asked again later).
  var oaResolverCache = Object.create(null);
  async function fetchOaResolver(doi){
    if (!doi) return null;
    var key = String(doi).toLowerCase().replace(/^doi:/,"");
    if (key in oaResolverCache) return oaResolverCache[key];
    var controller = new AbortController();
    var t = setTimeout(function(){ controller.abort(); }, 8000);
    try{
      var res = await fetch("/api/paper/oa?doi=" + encodeURIComponent(key), { signal: controller.signal });
      if (res.status === 429) return "retry";
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      var data = await res.json();
      oaResolverCache[key] = data;
      return data;
    }catch(e){
      oaResolverCache[key] = null;
      return null;
    }finally{
      clearTimeout(t);
    }
  }

  // ---------- PDF-chip lookups for paper cards ----------
  // A paper page can show 200+ cards (references + cited-by). Firing two
  // lookups per card at once blew through the /api/paper/ rate limit, so
  // most cards silently got no PDF chip. Now: cards are looked up only
  // when they scroll near the viewport, at most 3 at a time, Unpaywall
  // first and the server resolver only if Unpaywall had no PDF, and a 429
  // pauses the queue instead of being remembered as "no PDF".
  var OA_CONCURRENCY = 3;
  var oaQueue = [];
  var oaActive = 0;
  var oaPausedUntil = 0;
  var oaPumpTimer = null;

  function addPdfChip(card, href, src, label){
    var chips = card.querySelector("[data-chips]") || card.querySelector(".chip-row");
    if (!chips || chips.querySelector(".badge-oa")) return;
    var a = document.createElement("a");
    a.className = "badge badge-oa";
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("data-src", src);
    a.textContent = label;
    chips.prepend(a);
  }

  async function lookupCardPdf(card){
    var doi = card.getAttribute("data-doi");
    if (!doi || !card.isConnected) return;
    var chips = card.querySelector("[data-chips]") || card.querySelector(".chip-row");
    if (!chips || chips.querySelector(".badge-oa")) return;
    var up = await fetchUnpaywall(doi);
    if (up && up.isOa && up.pdfUrl){
      addPdfChip(card, up.pdfUrl, "unpaywall", "PDF (Unpaywall)");
      return;
    }
    var info = await fetchOaResolver(doi);
    if (info === "retry"){
      oaPausedUntil = Date.now() + 15000;
      oaQueue.push(card);
      return;
    }
    if (info && info.best_pdf_url) addPdfChip(card, info.best_pdf_url, "oa-resolver", "PDF");
  }

  function pumpOaQueue(){
    var wait = oaPausedUntil - Date.now();
    if (wait > 0){
      if (!oaPumpTimer) oaPumpTimer = setTimeout(function(){ oaPumpTimer = null; pumpOaQueue(); }, wait);
      return;
    }
    while (oaActive < OA_CONCURRENCY && oaQueue.length){
      var card = oaQueue.shift();
      oaActive++;
      lookupCardPdf(card).catch(function(){}).then(function(){
        oaActive--;
        pumpOaQueue();
      });
    }
  }

  function enqueueCardPdf(card){
    if (card.__sePdfQueued) return;
    card.__sePdfQueued = true;
    oaQueue.push(card);
    pumpOaQueue();
  }

  var oaObserver = ("IntersectionObserver" in window)
    ? new IntersectionObserver(function(entries){
        entries.forEach(function(en){
          if (!en.isIntersecting) return;
          oaObserver.unobserve(en.target);
          enqueueCardPdf(en.target);
        });
      }, { rootMargin: "600px 0px" })
    : null;

  // ---------- Authors ----------
  function authorLinks(authorships, limit){
    if (!Array.isArray(authorships) || !authorships.length) return "Unknown authors";
    var out = [];
    for (var i=0;i<authorships.length;i++){
      if (limit && i >= limit) break;
      var id = get(authorships[i],"author.id",null);
      var name = escapeHtml(get(authorships[i],"author.display_name","Unknown"));
      if (!id) { out.push(name); continue; }
      var aid = id.split("/").pop();
      out.push('<a href="profile.html?id='+aid+'">'+name+'</a>');
    }
    var more = (limit && authorships.length > limit) ? ' <span class="muted">+'+(authorships.length - limit)+' more</span>' : '';
    return out.join(", ") + more;
  }

  // ---------- Card HTML ----------
  function renderPaperCard(work, opts){
    opts = opts || {};
    var idTail = idTailFrom(work.id || "");
    var doi = doiFrom(work);
    var year = (work.publication_year != null ? work.publication_year : "n.d.");
    var venue = journalFrom(work);
    var titleRaw = work.display_name || work.title || "Untitled";
    var authors = authorLinks(work.authorships, 10);
    var cited = get(work,"cited_by_count",0) || 0;

    var title = opts.highlightQuery ? maybeHighlight(titleRaw, opts.highlightQuery) : escapeHtml(titleRaw);
    var titleHref = opts.titleHref || ("paper.html?id="+encodeURIComponent(idTail));

    var abs = opts.abstract != null ? opts.abstract : abstractTextFrom(work);
    var shortRaw = firstSentence(abs);
    var short = opts.highlightQuery ? maybeHighlight(shortRaw, opts.highlightQuery) : escapeHtml(shortRaw);
    var full = escapeHtml(abs);
    var hasMore = !!abs && abs.length > shortRaw.length + 1;

    var chips = [];
    // Only badge non-article types — "article" is the overwhelming default,
    // so tagging it on every card would be noise, not signal.
    var typeLabel = ({ dataset:"Dataset", preprint:"Preprint", "book-chapter":"Book chapter",
      book:"Book", dissertation:"Dissertation", report:"Report", "peer-review":"Peer review",
      retraction:"Retraction", erratum:"Erratum" })[work.type];
    if (typeLabel) chips.push('<span class="badge badge-type">'+escapeHtml(typeLabel)+'</span>');
    var doiHref = doiUrl(doi);
    var oaPDF = get(work,"best_oa_location.url_for_pdf",null) || get(work,"primary_location.pdf_url",null) || get(work,"open_access.oa_url",null);
    if (oaPDF) chips.push('<a class="badge badge-oa" href="'+safeHref(oaPDF)+'" target="_blank" rel="noopener">PDF</a>');
    if (doiHref) chips.push('<a class="badge" href="'+safeHref(doiHref)+'" target="_blank" rel="noopener">DOI</a>');
    if (work.id) chips.push('<a class="badge" href="'+safeHref(work.id)+'" target="_blank" rel="noopener">OpenAlex</a>');
    if (Array.isArray(opts.extraChips)) chips = chips.concat(opts.extraChips);

    var citeSpec = globalThis.SE?.cite ? globalThis.SE.cite.fromOpenAlex(work) : null;
    var metaLinks = [];
    if (doiHref) metaLinks.push('<a href="'+safeHref(doiHref)+'" target="_blank" rel="noopener">DOI</a>');
    if (work.id) metaLinks.push('<a href="'+escapeHtml(work.id)+'" target="_blank" rel="noopener">OpenAlex</a>');
    var metaLinksHtml = metaLinks.join(" · ");

    return ''+
    '<article class="result-card paper-card" ' +
      'data-paper-id="'+escapeHtml(idTail)+'" '+
      (doi?'data-doi="'+escapeHtml(String(doi).replace(/^doi:/i,""))+'"':'')+
      ' data-cite-title="'+escapeHtml(titleRaw)+'"'+
      (citeSpec ? ' data-cite-spec="'+escapeHtml(JSON.stringify(citeSpec))+'"' : '')+'>'+
      '<h3 class="card-title"><a href="'+escapeHtml(titleHref)+'"'+(opts.titleHref?' target="_blank" rel="noopener"':'')+'>'+title+'</a></h3>'+
      (opts.minimalMeta
        ? '<p class="meta"><span class="muted">'+escapeHtml(String(year))+'</span></p>'
        : '<p class="meta"><span class="muted">'+escapeHtml(String(year))+'</span> · <strong>Published in:</strong> '+journalLinkHTML(work)+
          ' · <span title="Times this work has been cited">Cited by '+escapeHtml(String(cited))+'</span></p>')+
      '<p class="authors"><strong>Authors:</strong> '+authors+'</p>'+
      '<div class="paper-actions-row">'+
        '<div class="chip-row">'+chips.join(" ")+'</div>'+
        (opts.hideActions ? '' :
        '<div class="card-actions">'+
          '<button class="btn btn-secondary btn-save" title="Add to Library" data-action="save-paper" aria-label="Add to Library">Add to Library</button>'+
          '<button class="btn btn-secondary btn-cite" title="Cite this paper" data-action="open-cite" aria-haspopup="dialog" aria-expanded="false">Cite</button>'+
        '</div>')+
      '</div>'+
      // No abstract → no line at all. Publishers like Elsevier/Springer/
      // Nature don't share abstracts with OpenAlex, so a results page used
      // to repeat "No summary available." on about every other card.
      (short
        ? '<p class="abstract"><span class="abs-short">'+short+'</span>'+
          (hasMore ? ' <button class="link-btn" data-role="toggle-abs">Show more</button>' : '')+
          (hasMore ? '<span class="abs-full">'+full+'</span>' : '')+
          '</p>'
        : '')+
    '</article>';
  }

  // ---------- Save-to-folder popover ----------
  // One reusable element appended to <body> (the Save button also shows up
  // on paper.js's header, which has no per-card placeholder).
  //  - Not saved yet: "Save to Library (no folder)", or pick a folder.
  //  - Saved: "Open in library →" (library.html?item=…, opens that exact
  //    entry) and every folder with a checkbox, so a paper can be in several
  //    folders without going to the library page.
  var _saveFolderPopover = null;
  var _saveFolderOpener = null;

  function closeSaveFolderPopover(){
    if (_saveFolderPopover) { _saveFolderPopover.remove(); _saveFolderPopover = null; }
    if (_saveFolderOpener) { _saveFolderOpener.setAttribute("aria-expanded","false"); _saveFolderOpener = null; }
  }

  function popoverShell(label){
    var pop = document.createElement("div");
    pop.className = "save-folder-popover";
    pop.setAttribute("role","dialog");
    pop.setAttribute("aria-label", label);
    pop.tabIndex = -1;
    Object.assign(pop.style, {
      position:"fixed", zIndex:"9999", background:"#fff", border:"1px solid #e5e7eb",
      borderRadius:"10px", boxShadow:"0 8px 24px rgba(0,0,0,.18)", padding:"6px",
      minWidth:"220px", maxWidth:"300px", maxHeight:"360px", overflowY:"auto", fontSize:".85rem"
    });
    return pop;
  }
  function popDivider(){
    var d = document.createElement("div");
    Object.assign(d.style, { borderTop:"1px solid #f1f5f9", margin:"4px 2px" });
    return d;
  }
  function popOptionRow(label, onClick){
    var row = document.createElement("button");
    row.type = "button";
    row.textContent = label;
    Object.assign(row.style, {
      display:"block", width:"100%", textAlign:"left", padding:"7px 10px",
      border:"none", background:"none", borderRadius:"6px", cursor:"pointer",
      font:"inherit", color:"#1f2937"
    });
    row.addEventListener("mouseenter", function(){ row.style.background = "#f1f5f9"; });
    row.addEventListener("mouseleave", function(){ row.style.background = "none"; });
    row.addEventListener("click", onClick);
    return row;
  }

  // Collapsible folder tree: every folder starts closed; a chevron opens
  // just that branch. makeEntry(c, depth) returns the folder's own control.
  // `openIds` = folders to open from the start (parents of ticked folders).
  function addFolderTree(collections, container, makeEntry, openIds){
    var byParent = new Map();
    collections.slice().sort(function(a, b){
      return String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });
    }).forEach(function(c){
      var k = c && c.parent_id != null ? String(c.parent_id) : "root";
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(c);
    });
    (function addBranch(parentKey, depth, box){
      (byParent.get(parentKey) || []).forEach(function(c){
        var hasChildren = byParent.has(String(c.id));
        var row = document.createElement("div");
        Object.assign(row.style, { display:"flex", alignItems:"stretch" });

        var toggle = document.createElement("button");
        toggle.type = "button";
        toggle.textContent = hasChildren ? "▸" : "";
        toggle.setAttribute("aria-label", hasChildren ? "Expand "+c.name : "");
        toggle.disabled = !hasChildren;
        Object.assign(toggle.style, {
          width:"20px", flex:"0 0 20px", border:"none", background:"none",
          cursor: hasChildren ? "pointer" : "default", color:"#64748b",
          fontSize:".7rem", padding:"0", textAlign:"center"
        });

        var entry = makeEntry(c, depth);
        entry.style.flex = "1 1 auto";
        row.appendChild(toggle);
        row.appendChild(entry);
        if (depth > 0) row.style.marginLeft = (depth * 16) + "px";
        box.appendChild(row);

        if (hasChildren){
          var childWrap = document.createElement("div");
          childWrap.hidden = true;
          box.appendChild(childWrap);
          var setOpen = function(open){
            childWrap.hidden = !open;
            toggle.textContent = open ? "▾" : "▸";
            toggle.setAttribute("aria-label", (open ? "Collapse " : "Expand ") + c.name);
            if (open && !childWrap.childElementCount) addBranch(String(c.id), depth + 1, childWrap);
          };
          toggle.addEventListener("click", function(){ setOpen(childWrap.hidden); });
          if (openIds && openIds.has(String(c.id))) setOpen(true);
        }
      });
    })("root", 0, container);
  }

  function newFolderInput(onName){
    var wrap = document.createElement("div");
    wrap.style.padding = "6px 8px";
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "New folder…";
    input.setAttribute("aria-label","New folder name");
    Object.assign(input.style, {
      width:"100%", boxSizing:"border-box", padding:"5px 7px", border:"1px solid #d1d5db",
      borderRadius:"6px", font:"inherit"
    });
    input.addEventListener("keydown", async function(e){
      if (e.key !== "Enter") return;
      var name = input.value.trim();
      if (!name) return;
      input.disabled = true;
      try {
        var col = await globalThis.SE_LIB.createCollection(name);
        await onName(col);
      } catch(err){
        input.disabled = false;
        alert("Could not create folder: " + (err && err.message || ""));
      }
    });
    wrap.appendChild(input);
    return { wrap: wrap, input: input };
  }

  function showPopover(pop, btn, focusEl){
    document.body.appendChild(pop);
    _saveFolderPopover = pop;
    _saveFolderOpener = btn;
    btn.setAttribute("aria-expanded","true");
    var r = btn.getBoundingClientRect();
    requestAnimationFrame(function(){
      var pw = pop.offsetWidth, ph = pop.offsetHeight;
      var left = Math.min(r.left, window.innerWidth - pw - 8);
      var top = r.bottom + 6;
      if (top + ph > window.innerHeight - 8) top = r.top - ph - 6;
      pop.style.left = Math.max(8, left) + "px";
      pop.style.top = Math.max(8, top) + "px";
      if (focusEl) focusEl.focus(); else pop.focus();
    });
  }

  async function sessionAndFolders(){
    var signedIn = false;
    try { signedIn = !!(await globalThis.SE_SESSION_PROMISE); } catch(_){}
    if (!signedIn || !globalThis.SE_LIB?.loadCollectionsOnce) return null;
    return await globalThis.SE_LIB.loadCollectionsOnce();
  }

  async function openSaveFolderPopover(btn, paper){
    closeSaveFolderPopover();

    // Only worth the extra click if we can positively confirm the user is
    // signed in — otherwise fall straight back to the original one-click
    // save (which already handles prompting for sign-in on its own).
    var collections = await sessionAndFolders();
    if (!collections) {
      globalThis.savePaper(paper, btn);
      return;
    }

    var pop = popoverShell("Save to folder");
    pop.appendChild(popOptionRow("Save to Library (no folder)", function(){
      closeSaveFolderPopover();
      globalThis.savePaper(paper, btn);
    }));

    // Picking a folder saves into it, then shows the "Saved" menu with that
    // folder ticked, so more folders can be ticked right away.
    async function saveInto(col){
      closeSaveFolderPopover();
      var savedId = await globalThis.savePaper(paper, btn, col.id);
      if (savedId) openSavedPopover(btn, paper, savedId);
    }

    var writable = collections.filter(function(c){ return c.role !== "viewer"; });
    if (writable.length){
      pop.appendChild(popDivider());
      addFolderTree(writable, pop, function(c, depth){
        var b = popOptionRow(c.name, function(){ saveInto(c); });
        b.style.paddingLeft = (depth > 0 ? 4 : 10) + "px";
        return b;
      });
    }

    pop.appendChild(popDivider());
    var nf = newFolderInput(saveInto);
    pop.appendChild(nf.wrap);
    showPopover(pop, btn, nf.input);
  }

  async function openSavedPopover(btn, paper, knownItemId){
    closeSaveFolderPopover();
    var lib = globalThis.SE_LIB || {};
    var itemId = knownItemId || (lib.itemIdFor ? lib.itemIdFor(paper.id, paper.doi) : null) || String(paper.id);
    var collections = await sessionAndFolders();

    var pop = popoverShell("In your library");
    var open = document.createElement("a");
    open.href = "library.html?item=" + encodeURIComponent(itemId);
    open.textContent = "Open in library →";
    Object.assign(open.style, {
      display:"block", padding:"7px 10px", borderRadius:"6px", fontWeight:"600",
      color:"#1d4ed8", textDecoration:"none"
    });
    open.addEventListener("mouseenter", function(){ open.style.background = "#f1f5f9"; });
    open.addEventListener("mouseleave", function(){ open.style.background = "none"; });
    pop.appendChild(open);

    if (!collections) { showPopover(pop, btn, open); return; }

    var inFolders = new Set();
    try { (await lib.collectionsOfItem(itemId)).forEach(function(id){ inFolders.add(String(id)); }); } catch(_){}

    pop.appendChild(popDivider());
    var head = document.createElement("div");
    head.textContent = "Folders";
    Object.assign(head.style, { padding:"4px 10px 2px", color:"#64748b", fontSize:".75rem", fontWeight:"600", textTransform:"uppercase", letterSpacing:".03em" });
    pop.appendChild(head);

    var list = document.createElement("div");
    pop.appendChild(list);

    function folderName(id){
      var c = collections.find(function(x){ return String(x.id) === String(id); });
      return c ? c.name : "folder";
    }
    function toast(msg){
      var el = document.createElement("div");
      el.textContent = msg;
      el.setAttribute("role","status");
      Object.assign(el.style, { position:"fixed", bottom:"1.25rem", right:"1.25rem", background:"#15803d", color:"#fff", padding:".6rem 1rem", borderRadius:"8px", fontSize:".9rem", zIndex:"10000", boxShadow:"0 4px 12px rgba(0,0,0,.2)" });
      document.body.appendChild(el);
      setTimeout(function(){ el.remove(); }, 2200);
    }

    // Parents of ticked folders start open, so you can see where it is.
    var openIds = new Set();
    var parentOf = new Map(collections.map(function(c){ return [String(c.id), c.parent_id != null ? String(c.parent_id) : null]; }));
    inFolders.forEach(function(id){
      var p = parentOf.get(id);
      while (p) { openIds.add(p); p = parentOf.get(p); }
    });

    function render(){
      list.innerHTML = "";
      if (!collections.length){
        var none = document.createElement("div");
        none.className = "muted";
        none.textContent = "No folders yet.";
        none.style.padding = "4px 10px";
        list.appendChild(none);
        return;
      }
      addFolderTree(collections, list, function(c){
        var label = document.createElement("label");
        Object.assign(label.style, {
          display:"flex", alignItems:"center", gap:"8px", padding:"6px 8px 6px 4px",
          borderRadius:"6px", cursor:"pointer", color:"#1f2937"
        });
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = inFolders.has(String(c.id));
        var viewer = c.role === "viewer";
        cb.disabled = viewer;
        if (viewer) { label.title = "Shared with you as viewer: you can't add items here"; label.style.cursor = "default"; label.style.color = "#94a3b8"; }
        var span = document.createElement("span");
        span.textContent = c.name;
        label.appendChild(cb);
        label.appendChild(span);
        label.addEventListener("mouseenter", function(){ if (!viewer) label.style.background = "#f1f5f9"; });
        label.addEventListener("mouseleave", function(){ label.style.background = "none"; });
        cb.addEventListener("change", async function(){
          var want = cb.checked;
          cb.disabled = true;
          try {
            if (want) { await lib.addToCollection(c.id, itemId); inFolders.add(String(c.id)); toast('Added to "' + c.name + '"'); }
            else { await lib.removeFromCollection(c.id, itemId); inFolders.delete(String(c.id)); toast('Removed from "' + c.name + '"'); }
          } catch(err){
            cb.checked = !want;
            alert("Could not update the folder: " + (err && err.message || ""));
          }
          cb.disabled = false;
        });
        return label;
      }, openIds);
    }
    render();

    pop.appendChild(popDivider());
    var nf = newFolderInput(async function(col){
      await lib.addToCollection(col.id, itemId);
      inFolders.add(String(col.id));
      collections = await lib.loadCollectionsOnce();
      nf.input.value = "";
      nf.input.disabled = false;
      render();
      toast('Added to "' + folderName(col.id) + '"');
    });
    pop.appendChild(nf.wrap);
    showPopover(pop, btn, open);
  }

  // ---------- Add-to-Library helpers ----------
  function markSavedButton(btn){
    if (!btn) return;
    if (globalThis.SE_LIB?.markSavedButton) { globalThis.SE_LIB.markSavedButton(btn); return; }
    btn.textContent = "Saved ✓";
    btn.classList.add("btn-success");
  }

  // ---------- Enhance after insertion ----------
  async function enhancePaperCards(container){
    var root = container || document;

    // Try to build saved cache only when signed in (avoid 401s)
    try {
      if (!globalThis.SE_SESSION_READY && !globalThis.SE_SESSION_PROMISE) {
        for (var i = 0; i < 20; i++) {
          await new Promise(function(r){ setTimeout(r, 25); });
          if (globalThis.SE_SESSION_READY || globalThis.SE_SESSION_PROMISE) break;
        }
      }
      if (globalThis.SE_SESSION_PROMISE) {
        await globalThis.SE_SESSION_PROMISE;
      }
      // Only the library-cache preload below needs a session — everything
      // else in this function (PDF chips, abstract toggle, save button,
      // cite popover) works for anonymous visitors too. This used to
      // `return` here on no session, which silently skipped ALL of that —
      // including wiring up "Cite" — for every signed-out visitor on every
      // paper card sitewide. Caught live while verifying the new real-
      // BibTeX feature: the Cite popover never opened at all in a fresh
      // (signed-out) browser session, traced back to this early exit.
      if (globalThis.SE_SESSION) {
        await globalThis.SE_LIB?.loadLibraryOnce?.();
      }
    } catch(e){ console.warn("SE_LIB preload:", e); }

    // 1) PDF chips (Unpaywall, then the server resolver), lazily + queued
    var cards = Array.prototype.slice.call(root.querySelectorAll(".paper-card[data-doi]"));
    cards.forEach(function(card){
      if (oaObserver) oaObserver.observe(card);
      else enqueueCardPdf(card);
    });

    // 2) If we have a cache, mark already-saved buttons
    try {
      if (globalThis.SE_LIB?.isSaved) {
        root.querySelectorAll('[data-action="save-paper"]').forEach(function(btn){
          var card = btn.closest(".paper-card, .header-card, .result-card, article");
          var id = card?.getAttribute("data-paper-id");
          var doi = card?.getAttribute("data-doi");
          if (id && globalThis.SE_LIB.isSaved(id)) markSavedButton(btn);
          else if (doi && globalThis.SE_LIB.isSaved("doi:" + doi)) markSavedButton(btn);
        });
      }
    } catch(e){ console.warn("Mark saved failed:", e); }

    // The listeners below are delegated on root; lists that re-render
    // (sort/filter on the paper page) call this again on the same root,
    // and a second "Show more" listener toggled the abstract back shut.
    if (root.__seCardsWired) return;
    root.__seCardsWired = true;

    // 3) Abstract expand/collapse
    root.addEventListener("click", function(e){
      var t = e.target.closest('[data-role="toggle-abs"]');
      if (!t) return;
      var abs = t.closest(".abstract");
      if (!abs) return;
      abs.classList.toggle("expanded");
      t.textContent = abs.classList.contains("expanded") ? "Show less" : "Show more";
    });

    // 4) Save button behavior
    root.addEventListener("click", function(e){
      var btn = e.target.closest('[data-action="save-paper"]');
      if (!btn) return;

      var card = btn.closest(".paper-card, .header-card, .result-card, article");
      var id = card?.getAttribute("data-paper-id");
      var title = card?.getAttribute("data-cite-title")
              || card?.querySelector(".paper-title")?.textContent?.trim()
              || card?.querySelector(".card-title")?.textContent?.trim()
              || "Untitled";

      if (!id){ alert("Cannot determine paper id."); return; }

      // Already saved? reflect and bail
      var doi = card?.getAttribute("data-doi");
      if (globalThis.SE_LIB?.isSaved?.(id) || (doi && globalThis.SE_LIB?.isSaved?.("doi:" + doi))) {
        markSavedButton(btn);
        if (_saveFolderOpener === btn) { closeSaveFolderPopover(); return; }
        openSavedPopover(btn, { id, title, doi });
        return;
      }

      if (typeof globalThis.savePaper === "function") {
        if (_saveFolderOpener === btn) { closeSaveFolderPopover(); return; }
        openSaveFolderPopover(btn, { id, title, doi });
      } else {
        console.warn("savePaper() missing. Include scripts/library.js first.");
        alert("Please sign in to save papers.");
      }
    }, { passive: true });

    // 5) Close the save-to-folder popover on Escape / outside click. The
    // Cite button is handled by scripts/cite.js (one shared panel).
    document.addEventListener("keydown", function(e){
      if (e.key === "Escape") closeSaveFolderPopover();
    });
    document.addEventListener("click", function(e){
      var pop = e.target.closest(".save-folder-popover");
      var btn = e.target.closest('[data-action="save-paper"]');
      if (pop || btn) return;
      closeSaveFolderPopover();
    }, true);
  }

  // ---------- nav dropdowns ----------
  function setupNavDropdowns(){
    var dropdowns = Array.from(document.querySelectorAll(".nav-dropdown"));
    if (!dropdowns.length) return;

    function close(dd){
      dd.classList.remove("open");
      var btn = dd.querySelector(".nav-dropdown-toggle");
      if (btn) btn.setAttribute("aria-expanded", "false");
    }

    dropdowns.forEach(function(dd){
      var btn = dd.querySelector(".nav-dropdown-toggle");
      if (!btn) return;
      btn.addEventListener("click", function(e){
        e.preventDefault();
        var isOpen = dd.classList.toggle("open");
        btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
      dd.addEventListener("keydown", function(e){
        if (e.key === "Escape"){
          close(dd);
          btn.focus();
        }
      });
    });

    document.addEventListener("click", function(e){
      dropdowns.forEach(function(dd){
        if (!dd.classList.contains("open")) return;
        if (dd.contains(e.target)) return;
        close(dd);
      });
    });
  }
  setupNavDropdowns();

  // ---------- Journal Trust Index (JTI) ----------
  function computeJournalTrustIndex(src) {
    if (!src) return { total: 0, grade: "Unknown", color: "#94a3b8", openness: 0, recognition: 0, scale: 0, integrity: 0 };
    var isDoaj    = !!src.is_in_doaj;
    var isOa      = !!src.is_oa;
    var stats     = src.summary_stats || {};
    var citedness = +stats["2yr_mean_citedness"] || 0;
    var works     = +(src.works_count || 0);
    var type      = String(src.type || "").toLowerCase();

    // Openness (0–30): DOAJ verified gold OA=30, OA=20, Closed=0
    var openness = isDoaj ? 30 : isOa ? 20 : 0;

    // Recognition (0–40): log10-scaled 2yr mean citedness (open-source IF proxy)
    // 0→0  1→13  5→26  50→40  (cap reference: citedness=100 → top journals)
    var recognition = citedness > 0
      ? Math.min(40, Math.round(40 * Math.log10(1 + citedness) / Math.log10(101)))
      : 0;

    // Scale (0–15): log10-scaled works count
    // 100→5  1k→10  50k→~14  (cap reference: 100k works)
    var scale = works > 0
      ? Math.min(15, Math.round(15 * Math.log10(1 + works) / Math.log10(100001)))
      : 0;

    // Integrity (0–15): not preprint/repo=10, + OA transparency bonus=5
    var isPreprintOrRepo = type.includes("repository") || type.includes("preprint");
    var integrity = isPreprintOrRepo ? 0 : (isDoaj || isOa ? 15 : 10);

    var total = openness + recognition + scale + integrity;
    var grade = "Poor", color = "#c0392b";
    if (total >= 85) { grade = "Excellent"; color = "#15803d"; }
    else if (total >= 70) { grade = "Good";      color = "#0284c7"; }
    else if (total >= 50) { grade = "Fair";      color = "#a16207"; }
    else if (total >= 30) { grade = "Limited";   color = "#b35a09"; }

    return { total: total, grade: grade, color: color, openness: openness, recognition: recognition, scale: scale, integrity: integrity,
             citedness: citedness, works: works, isDoaj: isDoaj, isOa: isOa, isRepo: isPreprintOrRepo };
  }

  // The score's parts travel on the element (data-jti) so one shared hover
  // card can explain any JTI badge or stat on any page — see jtiTip below.
  function jtiJson(score) {
    return JSON.stringify({
      t: score.total, g: score.grade, o: score.openness, r: score.recognition, s: score.scale, i: score.integrity,
      c: Math.round((score.citedness || 0) * 10) / 10, w: score.works || 0,
      d: !!score.isDoaj, a: !!score.isOa, p: !!score.isRepo,
    });
  }
  function jtiDataAttr(score) { return ' data-jti="' + escapeHtml(jtiJson(score)) + '"'; }

  function journalTrustIndexBadgeHtml(score) {
    return '<span class="jti-badge" tabindex="0" aria-label="Journal Trust Index ' + score.total + ' out of 100, ' + escapeHtml(score.grade) + '. Hover or focus for details."'
      + jtiDataAttr(score) + '>'
      + 'JTI ' + score.total + '/100'
      + '</span>';
  }

  // One hover/focus card for every [data-jti] element. Positioned fixed and
  // kept inside the viewport, so it works inside cards with overflow:hidden.
  // Tap toggles it on touch screens (no hover there).
  var jtiTip = null, jtiFor = null, jtiHideTimer = 0, jtiShownAt = 0;
  function jtiRow(label, pts, max, note) {
    var pct = max ? Math.round(pts / max * 100) : 0;
    return '<div class="jti-row"><div class="jti-row-head"><span>' + label + '</span><strong>' + pts + '/' + max + '</strong></div>'
      + '<div class="jti-bar"><span style="width:' + pct + '%"></span></div>'
      + '<div class="jti-note">' + note + '</div></div>';
  }
  function jtiCardHtml(d, override) {
    if (override) {
      return '<div class="jti-head"><strong>Journal Trust Index</strong><span class="jti-total">0/100</span></div>'
        + '<p class="jti-note">' + escapeHtml(override) + '</p>'
        + '<a class="jti-more" href="about.html#jti">How the JTI is calculated →</a>';
    }
    var openNote = d.d ? "Listed in DOAJ (verified open access)" : d.a ? "Open access, but not listed in DOAJ" : "Subscription journal: readers pay";
    var recNote = "Its papers are cited " + d.c + "× on average in their first 2 years (an open stand-in for the Impact Factor)";
    var scaleNote = (d.w || 0).toLocaleString() + " works published";
    var intNote = d.p ? "Repository or preprint server, not a peer-reviewed journal"
      : (d.o > 0 ? "Peer-reviewed journal, with a bonus for being open" : "Peer-reviewed journal");
    return '<div class="jti-head"><strong>Journal Trust Index</strong><span class="jti-total">' + d.t + '/100 · ' + escapeHtml(d.g) + '</span></div>'
      + jtiRow("Openness", d.o, 30, openNote)
      + jtiRow("Recognition", d.r, 40, escapeHtml(recNote))
      + jtiRow("Scale", d.s, 15, escapeHtml(scaleNote))
      + jtiRow("Integrity", d.i, 15, intNote)
      + '<p class="jti-foot">An open score computed from OpenAlex data. Grades: Excellent 85+, Good 70+, Fair 50+, Limited 30+, Poor below 30.</p>'
      + '<a class="jti-more" href="about.html#jti">How the JTI is calculated →</a>';
  }
  function showJtiTip(el) {
    var d = null;
    try { d = JSON.parse(el.getAttribute("data-jti") || "null"); } catch (_) {}
    var override = el.getAttribute("data-jti-override");
    if (!d && !override) return;
    clearTimeout(jtiHideTimer);
    if (!jtiTip) {
      jtiTip = document.createElement("div");
      jtiTip.className = "jti-tip";
      jtiTip.id = "seJtiTip";
      jtiTip.setAttribute("role", "tooltip");
      jtiTip.addEventListener("mouseenter", function () { clearTimeout(jtiHideTimer); });
      jtiTip.addEventListener("mouseleave", function () { hideJtiTip(150); });
      document.body.appendChild(jtiTip);
    }
    if (jtiFor && jtiFor !== el) jtiFor.removeAttribute("aria-describedby");
    if (jtiFor !== el || jtiTip.hidden) jtiShownAt = Date.now();
    jtiFor = el;
    el.setAttribute("aria-describedby", "seJtiTip");
    jtiTip.innerHTML = jtiCardHtml(d || {}, override);
    jtiTip.hidden = false;
    var r = el.getBoundingClientRect(), w = jtiTip.offsetWidth, h = jtiTip.offsetHeight, m = 8;
    var left = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), window.innerWidth - w - m);
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - m && r.top - h - 6 > m) top = r.top - h - 6;
    jtiTip.style.left = left + "px";
    jtiTip.style.top = Math.max(m, top) + "px";
  }
  function hideJtiTip(delay) {
    clearTimeout(jtiHideTimer);
    jtiHideTimer = setTimeout(function () {
      if (jtiTip) jtiTip.hidden = true;
      if (jtiFor) jtiFor.removeAttribute("aria-describedby");
      jtiFor = null;
    }, delay || 0);
  }
  document.addEventListener("mouseover", function (e) {
    var el = e.target.closest && e.target.closest("[data-jti],[data-jti-override]");
    if (el) showJtiTip(el);
  });
  document.addEventListener("mouseout", function (e) {
    var el = e.target.closest && e.target.closest("[data-jti],[data-jti-override]");
    if (el && !el.contains(e.relatedTarget)) hideJtiTip(150);
  });
  document.addEventListener("focusin", function (e) {
    var el = e.target.closest && e.target.closest("[data-jti],[data-jti-override]");
    if (el) showJtiTip(el); else if (jtiTip && !jtiTip.contains(e.target)) hideJtiTip(0);
  });
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[data-jti],[data-jti-override]");
    // A tap fires mouseover (opens it) and then click in one gesture, so only
    // a later click on the same badge closes it.
    if (el) { if (jtiFor === el && jtiTip && !jtiTip.hidden && Date.now() - jtiShownAt > 500) hideJtiTip(0); else showJtiTip(el); return; }
    if (jtiTip && !jtiTip.hidden && !jtiTip.contains(e.target)) hideJtiTip(0);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && jtiTip && !jtiTip.hidden) hideJtiTip(0); });
  window.addEventListener("scroll", function () { if (jtiTip && !jtiTip.hidden) hideJtiTip(0); }, { passive: true });

  // ---------- per-entity SEO metadata ----------
  // Every paper/profile/journal/topic/institute/publisher page ships with the
  // same generic <title>/<meta description> in its static HTML (e.g. every
  // single paper page says "Research Paper | ScienceEcosystem", regardless
  // of which paper) since the real entity data only exists after an OpenAlex
  // fetch resolves client-side. Google can't rank thousands of distinct
  // pages that all report the same title. Call this once the entity's real
  // data has loaded so the tab title, meta description, canonical link, and
  // structured data actually describe the specific thing being shown.
  function setPageMeta(opts){
    opts = opts || {};
    if (opts.title) document.title = opts.title;
    if (opts.description){
      var m = document.querySelector('meta[name="description"]');
      if (!m){ m = document.createElement('meta'); m.setAttribute('name','description'); document.head.appendChild(m); }
      m.setAttribute('content', opts.description);
    }
    if (opts.canonical){
      var link = document.querySelector('link[rel="canonical"]');
      if (!link){ link = document.createElement('link'); link.setAttribute('rel','canonical'); document.head.appendChild(link); }
      link.setAttribute('href', opts.canonical);
    }
    if (opts.jsonLd){
      var existing = document.getElementById('se-jsonld');
      if (existing) existing.remove();
      var script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = 'se-jsonld';
      script.textContent = JSON.stringify(opts.jsonLd);
      document.head.appendChild(script);
    }
  }

  // ---------- keyboard activation for role="button" elements ----------
  // Native buttons/links fire "click" on Enter/Space automatically; elements
  // like <li role="button" tabindex="0"> with an onclick handler do not.
  document.addEventListener("keydown", function(e){
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
    var el = e.target.closest('[role="button"][tabindex]');
    if (!el) return;
    if (e.key !== "Enter") e.preventDefault(); // stop page scroll on Space
    el.click();
  });

  // ---------- export ----------
  (globalThis.SE ??= {}).components = {
    renderPaperCard: renderPaperCard,
    enhancePaperCards: enhancePaperCards,
    computeJournalTrustIndex: computeJournalTrustIndex,
    journalTrustIndexBadgeHtml: journalTrustIndexBadgeHtml,
    jtiJson: jtiJson,
    setPageMeta: setPageMeta
  };
})();
