// Moved out of user-profile.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
(function(){
  var OA = "https://api.openalex.org";

  function api(path, opts) {
    return fetch(path, Object.assign({ credentials:"include" }, opts||{})).then(function(r){
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }

  function esc(s) {
    return String(s||"").replace(/[&<>'"]/g,function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c];
    });
  }

  function initials(name) {
    return (name||"?").split(" ").map(function(w){return w[0]||"";}).slice(0,2).join("").toUpperCase()||"?";
  }

  function renderHero(me) {
    var avatarEl = document.getElementById("dashAvatar");
    avatarEl.textContent = initials(me.name);
    if (me.orcid && me.avatar_url) {
      var img = document.createElement("img");
      img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;";
      img.alt = me.name || "Profile photo";
      img.onload = function() { avatarEl.textContent = ""; avatarEl.appendChild(img); };
      img.src = "/api/avatar/" + encodeURIComponent(me.orcid);
    }
    document.getElementById("dashName").textContent   = me.name || "Your profile";
    var parts = [];
    if (me.affiliations && me.affiliations.length) parts.push(me.affiliations[0]);
    else if (me.affiliation) parts.push(me.affiliation);
    if (me.orcid) parts.push("ORCID: " + me.orcid);
    document.getElementById("dashSub").textContent = parts.join("  ·  ");
    var pp = document.getElementById("linkPublicProfile");
    if (me.orcid) pp.href = "profile.html?orcid=" + encodeURIComponent(me.orcid);
    else pp.style.display = "none";

    renderCompleteProfileNudge(me);
  }

  function renderCompleteProfileNudge(me) {
    var nudge = document.getElementById("completeProfileNudge");
    if (!nudge) return;
    var missing = [];
    if (!me.bio) missing.push("a bio");
    if (!me.affiliation && !(me.affiliations && me.affiliations.length)) missing.push("an affiliation");
    var hasExternalLink = ["website_url","google_scholar_url","researchgate_url","semantic_scholar_url",
      "github_url","linkedin_url","twitter_url","wos_url"].some(function(k){ return !!me[k]; });
    if (!hasExternalLink) missing.push("an external profile link");

    if (!missing.length) { nudge.style.display = "none"; return; }
    nudge.style.display = "";
    document.getElementById("missingFieldsList").textContent = missing.join(", ");
  }

  function renderRecentPapers(items) {
    var box = document.getElementById("recentPapers");
    if (!items || !items.length) {
      box.innerHTML = '<p class="empty">No papers saved yet. <a href="search.html">Search →</a></p>';
      return;
    }
    box.innerHTML = items.slice(0,8).map(function(p){
      var href = p.openalex_id ? "paper.html?id="+encodeURIComponent(p.openalex_id)
               : p.doi         ? "search.html?q="+encodeURIComponent(p.doi) : "#";
      return '<div class="paper-row">'
        + '<div class="paper-row-title"><a href="'+esc(href)+'">'+esc(p.title||"Untitled")+'</a></div>'
        + (p.year||p.venue ? '<div class="paper-row-meta">'+esc([p.year,p.venue].filter(Boolean).join(" · "))+'</div>' : "")
      + '</div>';
    }).join("");
  }

  function renderFollowing(follows) {
    var box = document.getElementById("followingList");
    if (!follows || !follows.length) {
      box.innerHTML = '<p class="empty">Not following anyone yet. <a href="search.html">Find researchers →</a></p>';
      return;
    }
    box.innerHTML = follows.slice(0,10).map(function(f){
      var id   = f.author_id || f.id;
      var name = f.name || id;
      return '<div class="follow-row">'
        + '<div class="follow-av">'+esc(initials(name))+'</div>'
        + '<div class="follow-name"><a href="profile.html?id='+esc(id)+'">'+esc(name)+'</a></div>'
        + '<button class="unfollow-btn" data-id="'+esc(id)+'">Unfollow</button>'
      + '</div>';
    }).join("");
    box.querySelectorAll(".unfollow-btn").forEach(function(btn){
      btn.addEventListener("click", function(){
        var id = btn.getAttribute("data-id");
        fetch("/api/follows/"+encodeURIComponent(id),{method:"DELETE",credentials:"include"})
          .then(function(){ btn.closest(".follow-row").remove(); })
          .catch(function(){});
      });
    });
  }

  function renderFollowFeed(follows) {
    if (!follows || !follows.length) return;
    var section = document.getElementById("feedSection");
    var box     = document.getElementById("followFeed");
    section.hidden = false;

    var ids = follows.slice(0,5).map(function(f){
      var id = f.author_id || f.id;
      return id.indexOf("http")===0 ? id : "https://openalex.org/"+id;
    }).join("|");

    fetch(OA+"/works?filter=author.id:"+encodeURIComponent(ids)+"&sort=publication_date:desc&per_page=10")
      .then(function(r){ return r.json(); })
      .then(function(data){
        var works = (data && data.results) || [];
        if (!works.length){ box.innerHTML='<p class="empty">No recent papers found.</p>'; return; }
        box.innerHTML = works.map(function(w){
          var tail = String(w.id||"").replace(/^https?:\/\/openalex\.org\//i,"");
          var authors = (w.authorships||[]).slice(0,3).map(function(a){
            return a.author && a.author.display_name || "";
          }).filter(Boolean).join(", ");
          return '<div class="paper-row">'
            + '<div class="paper-row-title"><a href="paper.html?id='+esc(tail)+'">'+esc(w.display_name||"Untitled")+'</a></div>'
            + '<div class="paper-row-meta">'+esc([authors,w.publication_year].filter(Boolean).join(" · "))+'</div>'
          + '</div>';
        }).join("");
      })
      .catch(function(){ box.innerHTML='<p class="empty">Could not load feed.</p>'; });
  }

  function renderJournalFollowFeed(sources) {
    if (!sources || !sources.length) return;
    var section = document.getElementById("journalFeedSection");
    var box     = document.getElementById("journalFollowFeed");
    section.hidden = false;

    var ids = sources.slice(0,5).map(function(f){
      var id = f.source_id || f.id;
      return id.indexOf("http")===0 ? id : "https://openalex.org/"+id;
    }).join("|");

    // Routed through our own /api/openalex proxy (not api.openalex.org
    // directly) so this new code benefits from the server-side cache and
    // OPENALEX_API_KEY the way this week's other new call sites do —
    // the older renderFollowFeed() above predates that and is left as is.
    // locations.source.id, not host_venue.id — OpenAlex rejects host_venue
    // as deprecated, which left this panel permanently empty.
    fetch("/api/openalex/works?filter=locations.source.id:"+encodeURIComponent(ids)+"&sort=publication_date:desc&per_page=10&mailto=info@scienceecosystem.org")
      .then(function(r){ return r.json(); })
      .then(function(data){
        var works = (data && data.results) || [];
        if (!works.length){ box.innerHTML='<p class="empty">No recent papers found.</p>'; return; }
        box.innerHTML = works.map(function(w){
          var tail = String(w.id||"").replace(/^https?:\/\/openalex\.org\//i,"");
          var authors = (w.authorships||[]).slice(0,3).map(function(a){
            return a.author && a.author.display_name || "";
          }).filter(Boolean).join(", ");
          var venue = (w.host_venue && w.host_venue.display_name) || (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || "";
          return '<div class="paper-row">'
            + '<div class="paper-row-title"><a href="paper.html?id='+esc(tail)+'">'+esc(w.display_name||"Untitled")+'</a></div>'
            + '<div class="paper-row-meta">'+esc([authors, venue, w.publication_year].filter(Boolean).join(" · "))+'</div>'
          + '</div>';
        }).join("");
      })
      .catch(function(){ box.innerHTML='<p class="empty">Could not load feed.</p>'; });
  }

  function workTail(id) {
    return String(id||"").replace(/^https?:\/\/openalex\.org\//i,"");
  }

  // Saved-search alerts — one block per saved search, newest matches first.
  function renderSavedSearches(searches) {
    var section = document.getElementById("savedSearchesSection");
    var box = document.getElementById("savedSearchesList");
    if (!section || !box) return;
    if (!searches || !searches.length) { section.hidden = true; return; }
    section.hidden = false;
    box.innerHTML = searches.map(function(s){
      var items = Array.isArray(s.new_items) ? s.new_items : [];
      var head = '<div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.35rem;">'
        + '<a href="search.html?q='+encodeURIComponent(s.query)+'" style="font-weight:600;" title="Run this search">'+esc(s.query)+'</a>'
        + (s.new_count ? '<span class="badge badge-ok" style="font-size:.72rem;">'+s.new_count+' new</span>' : '<span class="muted" style="font-size:.75rem;">nothing new</span>')
        + '<span style="flex:1"></span>'
        + (s.new_count ? '<button class="btn btn-secondary btn-xs ss-seen" data-id="'+s.id+'">Mark as seen</button>' : '')
        + '<button class="btn btn-secondary btn-xs ss-remove" data-id="'+s.id+'" title="Stop alerts for this search">Remove</button>'
        + '</div>';
      var err = s.last_error ? '<p class="muted" style="font-size:.75rem;margin:0 0 .3rem;">Last check failed — will retry. ('+esc(s.last_error.slice(0,120))+')</p>' : '';
      var list = items.slice(0, 10).map(function(w){
        return '<div class="paper-row">'
          + '<div class="paper-row-title"><a href="paper.html?id='+encodeURIComponent(w.id)+'">'+esc(w.title)+'</a></div>'
          + '<div class="paper-row-meta">'+esc([w.authors, w.venue, w.date || w.year].filter(Boolean).join(" · "))+'</div>'
        + '</div>';
      }).join("");
      var more = items.length > 10 ? '<p class="muted" style="font-size:.78rem;margin:.2rem 0 0;">+ '+(items.length-10)+' more — <a href="search.html?q='+encodeURIComponent(s.query)+'&sort=year">see all</a></p>' : '';
      return '<div class="ss-block" style="padding:.6rem 0;border-top:1px solid #eef1f6;">'+head+err+list+more+'</div>';
    }).join("");

    box.querySelectorAll(".ss-seen").forEach(function(b){
      b.addEventListener("click", function(){
        b.disabled = true;
        api("/api/saved-searches/"+b.dataset.id+"/seen", { method:"POST" })
          .then(loadSavedSearches)
          .catch(function(){ b.disabled = false; });
      });
    });
    box.querySelectorAll(".ss-remove").forEach(function(b){
      b.addEventListener("click", function(){
        if (!confirm("Stop alerts for this search?")) return;
        api("/api/saved-searches/"+b.dataset.id, { method:"DELETE" }).then(loadSavedSearches).catch(function(){});
      });
    });
  }

  function loadSavedSearches() {
    return api("/api/saved-searches")
      .then(function(d){ renderSavedSearches(d && d.searches); })
      .catch(function(){
        var box = document.getElementById("savedSearchesList");
        if (box) box.innerHTML = '<p class="empty">Could not load saved searches.</p>';
      });
  }

  async function loadCitedFeed(me) {
    var section = document.getElementById("citedSection");
    var linkSection = document.getElementById("linkOpenAlexSection");
    var box = document.getElementById("citedFeed");

    var primaryId = me.openalex_author_id ? me.openalex_author_id.trim() : null;
    if (!primaryId) { linkSection.hidden = false; return; }

    var allIds = [primaryId];
    try {
      var claims = await api("/api/claims");
      (claims.claims || []).forEach(function(c){
        var id = (c.author_id||"").trim();
        if (id && allIds.indexOf(id) === -1) allIds.push(id);
      });
    } catch(_) {}

    section.hidden = false;

    try {
      var authorFilter = allIds.map(function(id){
        return id.indexOf("http")===0 ? id : "https://openalex.org/"+id;
      }).join("|");

      // Top cited works by this author — most likely to attract new citations
      var mine = await fetch(OA+"/works?filter=authorships.author.id:"+encodeURIComponent(authorFilter)
        +"&sort=cited_by_count:desc&per_page=25&select=id,display_name").then(function(r){ return r.json(); });
      var myWorks = (mine && mine.results) || [];
      if (!myWorks.length) { box.innerHTML = '<p class="empty">No publications found for your linked OpenAlex profile.</p>'; return; }

      var myIdsFull = myWorks.map(function(w){ return w.id; });
      var myTitleById = {};
      myWorks.forEach(function(w){ myTitleById[w.id] = w.display_name || "Untitled"; });

      var citesFilter = myIdsFull.join("|");
      var citing = await fetch(OA+"/works?filter=cites:"+encodeURIComponent(citesFilter)
        +"&sort=publication_date:desc&per_page=10&select=id,display_name,authorships,publication_date,referenced_works")
        .then(function(r){ return r.json(); });
      var works = (citing && citing.results) || [];
      if (!works.length) { box.innerHTML = '<p class="empty">No recent citations found yet.</p>'; return; }

      box.innerHTML = works.map(function(w){
        var tail = workTail(w.id);
        var authors = (w.authorships||[]).slice(0,3).map(function(a){
          return a.author && a.author.display_name || "";
        }).filter(Boolean).join(", ");
        var citedTitles = (w.referenced_works||[])
          .filter(function(rid){ return myTitleById[rid]; })
          .map(function(rid){ return myTitleById[rid]; });
        var citedNote = citedTitles.length
          ? 'cited your paper "'+esc(citedTitles[0])+'"'
          : "cites your work";
        return '<div class="paper-row">'
          + '<div class="paper-row-title"><a href="paper.html?id='+esc(tail)+'">'+esc(w.display_name||"Untitled")+'</a></div>'
          + '<div class="paper-row-meta">'+esc([authors, w.publication_date].filter(Boolean).join(" · "))+' — '+citedNote+'</div>'
        + '</div>';
      }).join("");
    } catch(_) {
      box.innerHTML = '<p class="empty">Could not load citation feed.</p>';
    }
  }

  async function boot(){
    var me;
    try { me = await api("/api/me"); }
    catch(_){
      document.getElementById("notSignedIn").style.display = "";
      return;
    }
    document.getElementById("dashboard").style.display = "";
    renderHero(me);
    loadCitedFeed(me);

    // Library
    api("/api/library")
      .then(function(items){
        document.getElementById("kpiPapers").textContent = (items.length||0).toLocaleString();
        renderRecentPapers(items.slice().reverse());
      })
      .catch(function(){
        document.getElementById("kpiPapers").textContent = "—";
        document.getElementById("recentPapers").innerHTML = '<p class="empty">Could not load library.</p>';
      });

    // Annotations
    api("/api/library/pdf-annotations")
      .then(function(a){ document.getElementById("kpiAnnotations").textContent = Array.isArray(a)?a.length:"—"; })
      .catch(function(){ document.getElementById("kpiAnnotations").textContent = "—"; });

    // Follows
    api("/api/follows")
      .then(function(follows){
        document.getElementById("kpiFollowing").textContent = (follows.length||0).toLocaleString();
        renderFollowing(follows);
        renderFollowFeed(follows);
      })
      .catch(function(){
        document.getElementById("kpiFollowing").textContent = "—";
        document.getElementById("followingList").innerHTML = '<p class="empty">Could not load following list.</p>';
      });

    // Saved-search alerts
    loadSavedSearches();

    // Followed journals
    api("/api/followed-sources")
      .then(function(sources){ renderJournalFollowFeed(sources); })
      .catch(function(){});
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
