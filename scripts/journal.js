// scripts/journal.js
(function () {
  if (!document.body || document.body.dataset.page !== "journal") return;

  // Routed through our own server, not api.openalex.org directly, so a
  // burst of calls (this page + journal-finder's curated-card batch) shares
  // OPENALEX_API_KEY's higher rate ceiling server-side instead of each
  // browser tab burning through the anonymous per-IP limit on its own —
  // same reasoning as search.js/paper.js/topic.js's existing proxy use.
  var API = location.origin + "/api/openalex";
  var MAILTO = "info@scienceecosystem.org";
  var PAGE_SIZE = 50;

  // ---- State ----
  var worksApiBaseUrl = null;
  var currentPage = 1;
  var accumulated = [];
  var totalWorksCount = 0;
  var currentSort = "date";
  var currentOrder = "desc";
  var currentQuery = "";
  var currentYearMin = "";
  var currentYearMax = "";
  var abortCtrl = null;
  var isAuthed = false;
  var serverFollowedSources = [];

  // ---- Utils ----
  function $(id){ return document.getElementById(id); }
  function getParam(name){ return new URLSearchParams(location.search).get(name); }
  function esc(s){ s = (s==null ? "" : String(s)); return s.replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
  function get(o,p,fb){ try{ var a=p.split("."),cur=o; for(var i=0;i<a.length;i++){ if(cur==null) return fb; cur=cur[a[i]]; } return (cur==null?fb:cur);}catch(e){return fb;} }
  function addMailto(u){ var url = new URL(u, API); if(!url.searchParams.get("mailto")) url.searchParams.set("mailto", MAILTO); return url.toString(); }
  async function getJSON(url){
    var withMt = addMailto(url);
    for (var attempt=1; attempt<=2; attempt++){
      try{
        var res = await fetch(withMt, { headers:{ "Accept":"application/json" }, signal: abortCtrl ? abortCtrl.signal : undefined });
        if (res.status===429){
          var ra=parseInt(res.headers.get("Retry-After")||"1",10);
          await new Promise(r=>setTimeout(r, Math.min(ra,5)*1000));
          continue;
        }
        if (!res.ok) throw new Error(res.status+" "+res.statusText);
        return await res.json();
      }catch(e){
        if (e.name==="AbortError") throw e;
        if (attempt===2) throw e;
      }
    }
    throw new Error("Unreachable");
  }

  async function findSourceByName(name){
    var q = (name||"").trim();
    if (!q) return null;
    var url = new URL(API + "/sources");
    url.searchParams.set("search", q);
    url.searchParams.set("per_page", "1");
    url.searchParams.set("sort", "relevance_score:desc");
    var data = await getJSON(url.toString());
    if (Array.isArray(data.results) && data.results.length) return data.results[0];
    return null;
  }

  // ---- Charts (reuse simple SVG bars like profile.js) ----
  function niceTicks(maxValue, count){
    count = count || 4;
    if (maxValue <= 0) return [0, 1];
    var exp = Math.floor(Math.log10(maxValue));
    var base = Math.pow(10, exp);
    var niceMax = Math.ceil(maxValue / base) * base;
    var steps = [1,2,5,10];
    var step = base;
    for (var i=0;i<steps.length;i++){
      var s = steps[i]*base;
      if (niceMax / s <= count) { step = s; break; }
    }
    var ticks = [];
    for (var v=0; v<=niceMax+1e-9; v+=step){ ticks.push(Math.round(v)); }
    if (ticks[ticks.length-1] !== niceMax) ticks.push(niceMax);
    return ticks;
  }

  function renderBarChartSVG(opts){
    var title = opts.title || "", id = opts.id || ("c"+Math.random().toString(36).slice(2));
    var series = Array.isArray(opts.series) ? opts.series : [];
    var H=220,W=600,padL=56,padR=10,padT=14,padB=40,innerW=W-padL-padR,innerH=H-padT-padB;
    if (!series.length) return '<div class="chart-block"><h4>'+esc(title)+'</h4><p class="muted">No data.</p></div>';

    var n=series.length, maxVal = Math.max(1, ...series.map(s=>s.value||0));
    var ticks = niceTicks(maxVal,4), maxTick = ticks[ticks.length-1];
    var step = innerW / n, barW = Math.max(5, Math.min(24, step*0.6));
    var y0 = padT + innerH;
    function y(v){ return padT + innerH - (v/maxTick)*innerH; }

    var bars = series.map(function(s,i){
      var bx = padL + i*step + (step-barW)/2;
      var by = y(s.value||0);
      var h = Math.max(0, y0 - by);
      return '<rect x="'+bx.toFixed(1)+'" y="'+by.toFixed(1)+'" width="'+barW.toFixed(1)+'" height="'+h.toFixed(1)+'" rx="3" ry="3"><title>'+esc(String(s.year))+': '+esc(String(s.value||0))+'</title></rect>';
    });

    var years = series.map(s=>s.year);
    var xLabels = [
      '<text x="'+padL+'" y="'+(H-10)+'" class="xlabel">'+esc(String(years[0]))+'</text>',
      '<text x="'+(padL + innerW/2)+'" y="'+(H-10)+'" class="xlabel" text-anchor="middle">'+esc(String(years[Math.floor(n/2)]))+'</text>',
      '<text x="'+(W-padR)+'" y="'+(H-10)+'" class="xlabel" text-anchor="end">'+esc(String(years[n-1]))+'</text>'
    ];
    var grid=[], yLabels=[];
    for (var t=0;t<ticks.length;t++){
      var val=ticks[t], gy=y(val);
      grid.push('<line x1="'+padL+'" x2="'+(W-padR)+'" y1="'+gy.toFixed(1)+'" y2="'+gy.toFixed(1)+'" class="grid"/>');
      yLabels.push('<text x="'+(padL-8)+'" y="'+(gy+4).toFixed(1)+'" class="ylabel" text-anchor="end">'+esc(val.toLocaleString())+'</text>');
    }

    return ''+
      '<div class="chart-block">' +
        '<h4>'+esc(title)+'</h4>' +
        '<svg class="chart-svg" viewBox="0 0 '+W+' '+H+'" width="100%" height="220" role="img" aria-labelledby="'+id+'-title">' +
          '<title id="'+id+'-title">'+esc(title)+'</title>' +
          '<g fill="none" stroke="currentColor" stroke-opacity=".08" stroke-width="1">'+grid.join("")+'</g>' +
          '<g class="axis" fill="currentColor" fill-opacity=".85" font-size="12">'+yLabels.join("")+'</g>' +
          '<g class="bars" fill="currentColor" fill-opacity=".78">'+bars.join("")+'</g>' +
          '<g class="axis" fill="currentColor" fill-opacity=".85" font-size="12">'+xLabels.join("")+'</g>' +
        '</svg>' +
      '</div>';
  }

  function buildYearSeries(entity){
    var rows = Array.isArray(entity.counts_by_year) ? entity.counts_by_year.slice() : [];
    if (!rows.length) return [];
    rows.sort((a,b)=>a.year-b.year);
    var map = {};
    rows.forEach(r => { map[r.year] = { year:r.year, works:Number(r.works_count||0), cites:Number(r.cited_by_count||0) }; });
    var minY = rows[0].year, maxY = rows[rows.length-1].year, out=[];
    for (var y=minY; y<=maxY; y++){
      out.push(map[y] || { year:y, works:0, cites:0 });
    }
    return out;
  }

  // ---- Rendering ----
  function idTailFrom(url){
    if (!url) return "";
    var s = String(url);
    var parts = s.split("/").filter(Boolean);
    return parts[parts.length-1] || "";
  }

  async function populatePublisher(src){
    var el = $("journalPublisher");
    if (!el) return;

    var pubString = get(src,"publisher",null);
    var hostId = get(src,"host_organization",null);
    var hostName = get(src,"host_organization_name",null);

    // If we have no id but a string, just show the string.
    if (!hostId && pubString){
      el.textContent = pubString;
      return;
    }

    var tail = idTailFrom(hostId);
    // If we have id + name, link to publisher page.
    if (tail && (pubString || hostName)){
      el.innerHTML = '<a href="publisher.html?id='+encodeURIComponent(tail)+'">'+esc(pubString || hostName)+'</a>';
      return;
    }

    // Try to fetch the publisher entity for a display name if missing.
    if (tail){
      try{
        var pub = await getJSON(API + "/publishers/" + encodeURIComponent(tail));
        var name = pub.display_name || pubString || hostName || "Publisher";
        el.innerHTML = '<a href="publisher.html?id='+encodeURIComponent(tail)+'">'+esc(name)+'</a>';
        return;
      }catch(_){}
    }

    // Last resort
    el.textContent = pubString || "Unknown publisher";
  }

  // ---- Follow ---- (mirrors scripts/profile.js's author-follow pattern,
  // same /api/follow* shape, just source_id instead of author_id)
  function isFollowingSource(id){
    return serverFollowedSources.some(function(f){ return f.id === id || f.source_id === id; });
  }
  function wireFollowJournalButton(src, tail){
    var btn = $("followJournalBtn");
    var status = $("followJournalStatus");
    if (!btn || !tail) return;
    function refresh(){
      var following = isFollowingSource(tail);
      btn.textContent = following ? "Following" : "Follow";
      btn.classList.toggle("btn-secondary", !following);
      btn.classList.toggle("btn-success", following);
      if (status) status.textContent = following ? "New papers will show on your Home page." : (isAuthed ? "" : "Sign in to follow.");
    }
    refresh();
    btn.onclick = async function(){
      if (!isAuthed){
        if (status) status.textContent = "Sign in with ORCID to follow.";
        location.href = "/auth/orcid/login";
        return;
      }
      var following = isFollowingSource(tail);
      try{
        if (following){
          await fetch("/api/followed-sources/"+encodeURIComponent(tail), { method:"DELETE", credentials:"include" });
          serverFollowedSources = serverFollowedSources.filter(function(f){ return (f.id||f.source_id) !== tail; });
        } else {
          await fetch("/api/followed-sources", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type":"application/json" },
            body: JSON.stringify({ source_id: tail, name: src.display_name || tail })
          });
          serverFollowedSources.push({ id: tail, name: src.display_name || tail });
        }
        refresh();
      } catch(e){
        if (status) status.textContent = "Could not update follow. Try again.";
        console.error(e);
      }
    };
  }

  async function checkJournalCslDownload(journalName){
    var link = $("journalCslLink");
    var use = $("journalCslUse");
    if (!link || !journalName) return;
    try {
      var res = await fetch("/api/journal/csl?name=" + encodeURIComponent(journalName));
      if (!res.ok) return;
      var data = await res.json();
      if (!data || !data.found) return; // no named style for this exact journal — link stays hidden
      link.href = "/api/journal/csl/download?name=" + encodeURIComponent(journalName);
      $("journalCslBits").hidden = false;
      // Same style in the site's own Cite panel: one click makes it the
      // style every "Cite" button opens with (Other style: <journal>).
      if (use && data.styleUrl && globalThis.SE?.cite?.useStyle) {
        $("journalCslUseWrap").hidden = false;
        use.onclick = function(){
          SE.cite.useStyle(data.styleUrl, journalName);
          use.textContent = "✓ Cite now uses this style";
          use.disabled = true;
        };
      }
    } catch (_) { /* silent — link just stays hidden */ }
  }

  // Author fee (APC) — OpenAlex returns this for virtually every source in
  // its database, not just a curated subset, so this works for any journal
  // this page can load. apc_usd is the convenience single-number field;
  // apc_prices (per-currency list) backs it. A journal can have no APC and
  // is_oa:true (genuinely free to publish+read — "diamond" OA, e.g.
  // SciPost) or an APC with is_oa:false (a subscription/hybrid journal that
  // still charges per-article to open just that one piece — worth
  // surfacing distinctly, since "open access" badges alone don't show this).
  function apcInfo(src){
    var usd = get(src,"apc_usd",null);
    var oa = !!get(src,"is_oa",false);
    if (usd == null) {
      return oa
        ? { label: "No fee to publish or read", cls: "apc-free", title: "No author-facing charge found in OpenAlex for this journal." }
        : { label: "Not listed", cls: "apc-unknown", title: "OpenAlex has no publication-fee data for this journal." };
    }
    var fmt = "$" + usd.toLocaleString() + " to publish open access";
    return oa
      ? { label: fmt, cls: "apc-paid", title: "Author-facing open-access publication fee, from OpenAlex." }
      : { label: fmt + " (hybrid)", cls: "apc-hybrid", title: "This journal isn't fully open access — this is the per-article fee to open just your own article (\"hybrid\" OA)." };
  }

  function renderHeader(src){
    if ($("journalName")) $("journalName").textContent = src.display_name || "Unknown journal";

    if ($("journalPublisher")) $("journalPublisher").textContent = "Loading publisher…";

    var type = get(src,"type","-");
    var issn_l = get(src,"issn_l",null);
    var issns = Array.isArray(get(src,"issn",[])) ? get(src,"issn",[]) : [];
    if ($("journalTypeIssn")){
      var parts = [];
      parts.push("<strong>Type:</strong> "+esc(type));
      if (issn_l) parts.push("<strong>ISSN-L:</strong> "+esc(issn_l));
      if (issns.length) parts.push("<strong>ISSN:</strong> "+esc(issns.join(", ")));
      $("journalTypeIssn").innerHTML = parts.join(" · ");
    }

    var homepage = get(src,"homepage_url",null);
    var oa = !!get(src,"is_oa",false);
    var doaj = !!get(src,"is_in_doaj",false);
    if ($("journalLinks")){
      var bits = [];
      bits.push('<a href="'+esc(get(src,"id","#"))+'" target="_blank" rel="noopener">OpenAlex</a>');
      if (homepage) bits.push('<a href="'+esc(homepage)+'" target="_blank" rel="noopener">Homepage</a>');
      // Populated async by checkJournalCslDownload() once we've confirmed a
      // real, named CSL style exists for this exact journal — hidden until then.
      $("journalLinks").innerHTML = bits.join(" · ") +
        '<span id="journalCslBits" hidden> · Citation style: ' +
          '<a id="journalCslLink" href="#" title="Download this journal\'s citation style as a .csl file, for Zotero, Mendeley, Quarto/Pandoc and other CSL tools">Download .csl</a>' +
          '<span id="journalCslUseWrap" hidden> · <button type="button" id="journalCslUse" class="se-linkbtn" title="Format citations on ScienceEcosystem (every Cite button) in this journal\'s style">Use in Cite</button></span>' +
        '</span>';
      checkJournalCslDownload(src.display_name);
    }

    if ($("totalWorks")) $("totalWorks").textContent = (get(src,"works_count",0)||0).toLocaleString();
    if ($("totalCitations")) $("totalCitations").textContent = (get(src,"cited_by_count",0)||0).toLocaleString();
    if ($("oaStatus")) $("oaStatus").textContent = oa ? "Yes" : "No";
    if ($("doajStatus")) $("doajStatus").textContent = doaj ? "Yes" : "No";

    // SE Journal Score
    if ($("seScoreValue") && globalThis.SE?.components?.computeJournalTrustIndex) {
      var seScore = SE.components.computeJournalTrustIndex(src);
      $("seScoreValue").textContent = seScore.total + "/100";
      var gradeEl = $("seScoreGrade");
      if (gradeEl) gradeEl.textContent = seScore.grade;
      // Hover/focus card explaining the four parts (components.js, [data-jti]).
      var statEl = $("seScoreStat");
      if (statEl && SE.components.jtiJson) statEl.setAttribute("data-jti", SE.components.jtiJson(seScore));
    }

    // Topics (x_concepts if present on source; may be absent)
    var xconcepts = Array.isArray(src.x_concepts) ? src.x_concepts.slice() : [];
    xconcepts.sort((a,b)=>(b.score||0)-(a.score||0));
    if ($("tagsContainer")){
      $("tagsContainer").innerHTML = xconcepts.slice(0,12).map(function(c){
        var tid = c.id ? String(c.id).split("/").pop() : "";
        return '<a class="topic-card" href="topic.html?id='+encodeURIComponent(tid)+'"><span class="topic-name">'+esc(c.display_name||"Topic")+'</span></a>';
      }).join("") || '<p class="muted">No topics listed.</p>';
    }

    if ($("journalSummary")){
      var parts = [];
      parts.push((src.display_name||"This journal")+" has "+(get(src,"works_count",0)||0).toLocaleString()+" works");
      var cit = get(src,"cited_by_count",0)||0;
      if (cit) parts.push(" and "+cit.toLocaleString()+" total citations");
      parts.push(". Type: "+(type||"-")+".");
      if (oa) parts.push(" Open Access journal.");
      if (doaj) parts.push(" Indexed in DOAJ.");
      var apc0 = apcInfo(src);
      if (apc0.cls === "apc-free") parts.push(" No fee to publish or read.");
      else if (apc0.cls === "apc-paid" || apc0.cls === "apc-hybrid") parts.push(" Author fee: "+apc0.label+".");
      var pubName = get(src,"publisher",null) || get(src,"host_organization_name",null);
      if (pubName) parts.push(" Publisher: "+pubName+".");
      $("journalSummary").textContent = parts.join("");
    }

    // Metadata list
    if ($("journalMeta")){
      var apc = apcInfo(src);
      var items = [];
      items.push('<li><span>Open Access</span><strong>'+(oa?"Yes":"No")+'</strong></li>');
      items.push('<li><span>Author fee (APC)</span><strong class="apc-badge '+apc.cls+'" title="'+esc(apc.title)+'">'+esc(apc.label)+'</strong></li>');
      items.push('<li><span>DOAJ</span><strong>'+(doaj?"Yes":"No")+'</strong></li>');
      items.push('<li><span>Type</span><strong>'+esc(type||"-")+'</strong></li>');
      if (issn_l) items.push('<li><span>ISSN-L</span><strong>'+esc(issn_l)+'</strong></li>');
      if (issns.length) items.push('<li><span>ISSN</span><strong>'+esc(issns.join(", "))+'</strong></li>');
      if (homepage) items.push('<li><span>Homepage</span><strong><a href="'+esc(homepage)+'" target="_blank" rel="noopener">Visit</a></strong></li>');
      items.push('<li><span>OpenAlex</span><strong><a href="'+esc(get(src,"id","#"))+'" target="_blank" rel="noopener">View</a></strong></li>');
      $("journalMeta").innerHTML = items.join("");
    }
  }

  function renderTrends(src){
    var wrap = $("trendCharts");
    if (!wrap) return;
    var s = buildYearSeries(src);
    if (!s.length){ wrap.innerHTML = '<p class="muted">No trend data available.</p>'; return; }
    var cites = s.map(r=>({year:r.year, value:r.cites}));
    var works = s.map(r=>({year:r.year, value:r.works}));
    wrap.innerHTML = renderBarChartSVG({ title:"Citations per year", series:cites, id:"cites"}) +
                     renderBarChartSVG({ title:"Works per year",     series:works, id:"works"});
  }

  // ---- Works list ----
  var currentOrder = "desc";

  function clearWorks(){
    var list = $("publicationsList"); if (list) list.innerHTML = "";
    var pag = $("pubsPagination"); if (pag) pag.innerHTML = "";
  }
  function sortParam(){ var dir = currentOrder === "asc" ? "asc" : "desc"; return currentSort==="citations" ? "cited_by_count:"+dir : "publication_year:"+dir; }

  // Adds the text-search and year-range filters on top of whatever entity
  // filter (host_venue.id:X etc.) is already baked into the base URL — must
  // read the existing filter= value out and rejoin rather than overwrite it,
  // or this would silently show ALL works on OpenAlex instead of just this
  // journal's.
  function applyWorksFilters(u){
    var baseFilter = u.searchParams.get("filter") || "";
    var filterParts = baseFilter ? [baseFilter] : [];
    if (currentYearMin) filterParts.push("from_publication_date:" + currentYearMin + "-01-01");
    if (currentYearMax) filterParts.push("to_publication_date:" + currentYearMax + "-12-31");
    if (filterParts.length) u.searchParams.set("filter", filterParts.join(","));
    if (currentQuery) u.searchParams.set("search", currentQuery);
    else u.searchParams.delete("search");
  }

  async function fetchWorksPage(page, replace){
    if (!worksApiBaseUrl) return;
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = new AbortController();

    var u = new URL(worksApiBaseUrl);
    applyWorksFilters(u);
    u.searchParams.set("page", String(page));
    u.searchParams.set("per_page", String(PAGE_SIZE));
    u.searchParams.set("sort", sortParam());

    try{
      var data = await getJSON(u.toString());
      var results = Array.isArray(data.results) ? data.results : [];
      totalWorksCount = get(data,"meta.count", totalWorksCount || results.length || 0);

      if (replace) { accumulated = results.slice(); clearWorks(); }
      else { accumulated = accumulated.concat(results); }

      var list = $("publicationsList");
      if (list && /Loading articles/i.test(list.textContent)) list.innerHTML = "";
      if (replace && results.length === 0) {
        if (list) list.innerHTML = '<p class="muted">No works match this filter.</p>';
      } else {
        for (var i=0;i<results.length;i++){
          list.insertAdjacentHTML("beforeend", SE.components.renderPaperCard(results[i], { compact: true }));
        }
        SE.components.enhancePaperCards(list);
      }

      var pag = $("pubsPagination");
      var shown = accumulated.length;
      if (pag){
        if (shown < totalWorksCount){
          pag.innerHTML = '<button id="loadMoreBtn" class="btn btn-secondary">Load more</button>';
          var btn = $("loadMoreBtn");
          btn.onclick = async function(){
            btn.disabled = true; btn.textContent="Loading…";
            currentPage += 1;
            await fetchWorksPage(currentPage, false);
            btn.disabled = false; btn.textContent="Load more";
          };
        } else {
          pag.innerHTML = '<p class="muted">All results loaded.</p>';
        }
      }
    }catch(e){
      if (e.name==="AbortError") return;
      var list = $("publicationsList");
      if (list) list.innerHTML = '<div class="notice error"><strong>Error:</strong> '+esc(e.message||String(e))+'</div>';
      console.error(e);
    }
  }

  async function checkPredatoryAndUpdate(src) {
    var issns = Array.isArray(src.issn) ? src.issn : [];
    var params = new URLSearchParams();
    params.set("issn",  issns[0] || "");
    params.set("issnl", src.issn_l || "");
    params.set("name",  src.display_name || "");
    params.set("id",    idTailFrom(src.id || ""));
    params.set("url",   src.homepage_url || "");

    try {
      var res = await fetch("/api/journal/integrity?" + params.toString(), { headers: { "Accept": "application/json" } });
      if (!res.ok) return;
      var data = await res.json();
      if (!data.onPredatoryList) return;

      // Override JTI stat
      var valEl  = $("seScoreValue");
      var gradeEl = $("seScoreGrade");
      var statEl  = $("seScoreStat");
      if (valEl)  valEl.textContent = "0/100";
      if (gradeEl) gradeEl.textContent = "Predatory";
      if (statEl) {
        statEl.removeAttribute("data-jti");
        statEl.setAttribute("data-jti-override", "This journal is on a list of predatory publishers, so its Journal Trust Index is set to 0 regardless of the other signals.");
      }

      // Warning banner in identity column
      var identity = document.querySelector(".identity");
      if (identity) {
        var banner = document.createElement("div");
        banner.style.cssText = "background:#fef2f2;border:2px solid #b91c1c;border-radius:10px;padding:.75rem 1rem;margin-top:.75rem;";
        banner.innerHTML =
          '<strong style="color:#b91c1c;">Predatory journal</strong> '
          + '<span style="font-size:.85rem;color:#7f1d1d;">— This journal appears on predatory publisher lists. '
          + 'Peer review claims cannot be verified. Treat content with caution. '
          + '<a href="https://beallslist.net/" target="_blank" rel="noopener" style="color:#b91c1c;">Beall\'s List</a></span>';
        identity.appendChild(banner);
      }
    } catch(_) {}
  }

  async function boot(){
    try{
      try{
        // fetch() only rejects on network-level failure, not on a 401 HTTP
        // response — must check .ok explicitly or an unauthenticated visitor
        // gets treated as signed in (caught live: the Follow button's status
        // text and click behavior were both wrong for a signed-out visitor).
        var meRes = await fetch("/api/me", { credentials: "include" });
        if (!meRes.ok) throw new Error("not signed in");
        isAuthed = true;
        try{
          var fs = await fetch("/api/followed-sources", { credentials: "include" });
          if (fs.ok){
            var flist = await fs.json();
            serverFollowedSources = Array.isArray(flist) ? flist.map(function(f){ return ({ id: f.source_id || f.id, name: f.name || f.source_id }); }) : [];
          }
        }catch(_){}
      }catch(_){ isAuthed = false; serverFollowedSources = []; }

      var raw = getParam("id");
      var nameParam = getParam("name");
      var tail = (raw||"").trim();
      try{ tail = decodeURIComponent(tail); }catch(_){}
      if (tail.indexOf("/")!==-1){ var seg=tail.split("/").filter(Boolean); tail=seg[seg.length-1]; }

      var src = null;

      if (!tail && nameParam){
        src = await findSourceByName(nameParam);
        if (!src){
          if ($("journalName")) $("journalName").textContent = "Journal not found.";
          if ($("publicationsList")) $("publicationsList").innerHTML = '<p class="muted">No journal matched "'+esc(nameParam)+'".</p>';
          return;
        }
        tail = idTailFrom(get(src,"id",""));
      }

      if (!tail){
        if ($("journalName")) $("journalName").textContent = nameParam ? "Journal not found." : "No journal specified.";
        if ($("publicationsList")) $("publicationsList").innerHTML = '<p class="muted">Please open this page with a journal id or name.</p>';
        return;
      }

      if (!src){
        src = await getJSON(API + "/sources/" + encodeURIComponent(tail));
      }

      if (!src){
        if ($("journalName")) $("journalName").textContent = "Journal not found.";
        return;
      }
      // SEO: static HTML ships the same generic title/description on every
      // journal page — replace with this journal's own now that we have
      // real data, so individual journal pages are distinguishable to Google.
      try {
        var seoName = get(src,"display_name",null) || "Journal";
        var seoPublisher = get(src,"host_organization_name",null);
        var seoWorks = get(src,"works_count",null);
        var seoDescParts = [];
        if (seoPublisher) seoDescParts.push("Published by " + seoPublisher);
        if (seoWorks != null) seoDescParts.push(seoWorks.toLocaleString() + " works indexed");
        var seoDesc = seoDescParts.length
          ? (seoName + " — " + seoDescParts.join(" · ") + ". Journal Trust Index, metrics, and publications on ScienceEcosystem.")
          : "Journal page with publications, metrics, trends, topics, and metadata from OpenAlex.";
        var seoCanonical = "https://scienceecosystem.org/journal.html?id=" + encodeURIComponent(tail);
        var seoIssn = get(src,"issn_l",null) || (Array.isArray(get(src,"issn",null)) ? src.issn[0] : null);
        var seoJsonLd = {
          "@context": "https://schema.org",
          "@type": "Periodical",
          "name": seoName,
          "url": seoCanonical
        };
        if (seoIssn) seoJsonLd.issn = seoIssn;
        if (seoPublisher) seoJsonLd.publisher = { "@type":"Organization", "name": seoPublisher };
        if (window.SE && SE.components && typeof SE.components.setPageMeta === "function") {
          SE.components.setPageMeta({ title: seoName + " | ScienceEcosystem", description: seoDesc, canonical: seoCanonical, jsonLd: seoJsonLd });
        }
      } catch(e) { /* SEO metadata is additive — never let it block the real page render */ }

      renderHeader(src);
      wireFollowJournalButton(src, tail);
      populatePublisher(src);
      renderTrends(src);
      checkPredatoryAndUpdate(src);

      // Works API (OpenAlex usually provides this on the entity)
      worksApiBaseUrl = get(src, "works_api_url", null);
      if (!worksApiBaseUrl){
        // Fallback: build from id tail
        worksApiBaseUrl = API + "/works?filter=host_venue.id:" + encodeURIComponent(tail);
      }

      var list = $("publicationsList");
      if (list) list.innerHTML = '<p class="muted">Loading articles…</p>';
      currentPage = 1; accumulated = []; totalWorksCount = 0;
      await fetchWorksPage(currentPage, true);

      var sortSel = $("pubSort");
      var orderSel = $("orderSort");
      if (sortSel){
        sortSel.value = "date";
        sortSel.addEventListener("change", async function(){
          currentSort = this.value === "citations" ? "citations" : "date";
          currentPage = 1; accumulated = []; await fetchWorksPage(currentPage, true);
        });
      }
      if (orderSel){
        orderSel.value = currentOrder;
        orderSel.addEventListener("change", async function(){
          currentOrder = (this.value === "asc" ? "asc" : "desc");
          currentPage = 1; accumulated = []; await fetchWorksPage(currentPage, true);
        });
      }

      var queryInput = $("worksFilterQuery");
      var yearMinInput = $("worksFilterYearMin");
      var yearMaxInput = $("worksFilterYearMax");
      var queryDebounce = null;
      if (queryInput){
        queryInput.addEventListener("input", function(){
          clearTimeout(queryDebounce);
          var val = this.value;
          queryDebounce = setTimeout(async function(){
            currentQuery = val.trim();
            currentPage = 1; accumulated = []; await fetchWorksPage(currentPage, true);
          }, 400);
        });
      }
      if (yearMinInput){
        yearMinInput.addEventListener("change", async function(){
          currentYearMin = this.value.trim();
          currentPage = 1; accumulated = []; await fetchWorksPage(currentPage, true);
        });
      }
      if (yearMaxInput){
        yearMaxInput.addEventListener("change", async function(){
          currentYearMax = this.value.trim();
          currentPage = 1; accumulated = []; await fetchWorksPage(currentPage, true);
        });
      }

      try { await getJSON(API + "/works?per_page=1"); } catch(_){}
    }catch(e){
      console.error(e);
      var list = $("publicationsList");
      if (list) list.innerHTML = '<div class="notice error"><strong>Error:</strong> '+esc(e.message||String(e))+'</div>';
      var wrap = $("trendCharts");
      if (wrap) wrap.innerHTML = '<p class="muted">Could not load trends.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
