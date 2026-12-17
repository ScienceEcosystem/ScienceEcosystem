// scripts/profile.js
(function () {
  if (!document.body || document.body.dataset.page !== "profile") return;

  // Routed through our own server, not api.openalex.org directly — the
  // same anonymous-rate-limit failure already hit and fixed on journal.js/
  // journals.js/journal-finder.html this session (a wall of 429s on load,
  // confirmed live on this exact page: "Failed to load... status 429" for
  // every concepts/works lookup, Publications left stuck on "Unreachable").
  var API = location.origin + "/api/openalex";
  var MAILTO = "info@scienceecosystem.org";
  var PAGE_SIZE = 50;
  var FOLLOW_KEY = "se_followed_authors";

  // ── ORCID profile data loaded from our server ──────────────────────────────
  var _seUser = null; // the SE user record (null if viewing unregistered researcher)

  // ── External platform definitions ────────────────────────────────────────────
  var PLATFORMS = [
    { key: "website_url",           label: "Website" },
    { key: "google_scholar_url",    label: "Google Scholar" },
    { key: "researchgate_url",      label: "ResearchGate" },
    { key: "semantic_scholar_url",  label: "Semantic Scholar" },
    { key: "github_url",            label: "GitHub" },
    { key: "linkedin_url",          label: "LinkedIn" },
    { key: "twitter_url",           label: "Twitter / X" },
    { key: "wos_url",               label: "Web of Science" },
  ];

  // ── Render external profile badges ───────────────────────────────────────────
  function renderExternalLinks(user) {
    var box = $("externalLinks");
    if (!box || !user) return;
    var html = PLATFORMS.map(function(p) {
      var url = user[p.key];
      // Guard: skip missing, null, or accidentally-saved "undefined"/"null" strings
      if (!url || url === "undefined" || url === "null") return "";
      return '<a href="'+escapeHtml(url)+'" target="_blank" rel="noopener noreferrer" '
        + 'style="display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:20px;'
        + 'background:#f1f5f9;border:1px solid #e2e8f0;font-size:.75rem;text-decoration:none;color:#374151;" '
        + 'title="'+escapeHtml(p.label)+'">'
        + escapeHtml(p.label)+'</a>';
    }).join("");

    // ORCID badge always shown
    var orcidEl = $("profileOrcid");
    var orcidUrl = orcidEl && orcidEl.href && orcidEl.href !== "#" ? orcidEl.href : null;
    if (orcidUrl) {
      html = '<a href="'+escapeHtml(orcidUrl)+'" target="_blank" rel="noopener" '
        + 'style="display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:20px;'
        + 'background:#a6ce39;color:#fff;font-size:.75rem;text-decoration:none;font-weight:600;" '
        + 'title="ORCID">ORCID</a> ' + html;
    }
    box.innerHTML = html || "";
  }

  // ── Render keywords as topic-page links where possible ───────────────────────
  function kwChip(label, conceptTail) {
    if (conceptTail) {
      return '<a class="topic-card" href="topic.html?id='+encodeURIComponent(conceptTail)+'">'
        + '<span class="topic-name">'+escapeHtml(label)+'</span></a>';
    }
    return '<span class="topic-card"><span class="topic-name">'+escapeHtml(label)+'</span></span>';
  }

  async function renderKeywordsWithLinks(keywords, container) {
    // First pass: render immediately using the concept map we already have
    container.innerHTML = keywords.map(function(kw) {
      var tail = _conceptNameMap[kw.toLowerCase()] || null;
      return kwChip(kw, tail);
    }).join("");

    // Second pass: for any keyword not yet matched, try the OpenAlex concepts API
    var unmatched = keywords.filter(function(kw){ return !_conceptNameMap[kw.toLowerCase()]; });
    if (!unmatched.length) return;

    await Promise.all(unmatched.map(async function(kw) {
      try {
        var res = await fetch(API + "/concepts?search=" + encodeURIComponent(kw) + "&per_page=1");
        if (!res.ok) return;
        var data = await res.json();
        var match = Array.isArray(data.results) && data.results[0];
        if (!match) return;
        // Only accept if display name matches closely (avoid false positives)
        if (match.display_name.toLowerCase() !== kw.toLowerCase()) return;
        var tail = String(match.id).replace(/^https?:\/\/openalex\.org\//i, "");
        _conceptNameMap[kw.toLowerCase()] = tail;
      } catch(_) {}
    }));

    // Re-render with any newly resolved IDs
    container.innerHTML = keywords.map(function(kw) {
      var tail = _conceptNameMap[kw.toLowerCase()] || null;
      return kwChip(kw, tail);
    }).join("");
  }

  // ── Render Open Science Portfolio ─────────────────────────────────────────────
  function renderOpenSciencePortfolio(works) {
    if (!works || !works.length) return;
    var panel = $("openSciencePanel");
    var box = $("openSciencePortfolio");
    if (!panel || !box) return;

    var total = works.length;
    var oaCount = 0, topCited = 0, withDoi = 0;
    var yearMin = 9999, yearMax = 0;

    for (var i = 0; i < works.length; i++) {
      var w = works[i];
      if (w.open_access && w.open_access.is_oa) oaCount++;
      if (w.doi) withDoi++;
      var pct = w.cited_by_percentile_year && w.cited_by_percentile_year.max;
      if (pct >= 75) topCited++;
      var yr = w.publication_year;
      if (yr && yr < yearMin) yearMin = yr;
      if (yr && yr > yearMax) yearMax = yr;
    }

    var oaPct  = total ? Math.round(oaCount / total * 100) : 0;
    var topPct = total ? Math.round(topCited / total * 100) : 0;
    var span   = (yearMax && yearMin && yearMax >= yearMin) ? (yearMax - yearMin + 1) : null;

    function bar(pct, color) {
      return '<div style="background:#e5e7eb;border-radius:4px;height:8px;margin:.25rem 0 .5rem;">'
        + '<div style="background:'+color+';width:'+pct+'%;height:100%;border-radius:4px;"></div></div>';
    }
    function row(label, value, pct, color, note) {
      return '<div style="margin-bottom:.75rem;">'
        + '<div style="display:flex;justify-content:space-between;font-size:.82rem;">'
          + '<span style="color:#374151;font-weight:600;">'+escapeHtml(label)+'</span>'
          + '<span style="color:'+color+';font-weight:700;">'+escapeHtml(String(value))+'</span>'
        + '</div>'
        + (pct !== null ? bar(pct, color) : "")
        + (note ? '<p style="font-size:.72rem;color:#64748b;margin:0;">'+escapeHtml(note)+'</p>' : "")
      + '</div>';
    }

    box.innerHTML =
      row("Open access", oaPct + "%", oaPct, oaPct >= 60 ? "#15803d" : oaPct >= 30 ? "#b45309" : "#dc2626",
          oaCount + " of " + total + " papers freely available")
      + row("Top 25% cited papers", topPct + "%", topPct, topPct >= 40 ? "#15803d" : "#0284c7",
            topCited + " papers in top quartile for their year (OpenAlex)")
      + '<div style="font-size:.82rem;color:#374151;display:flex;gap:1rem;flex-wrap:wrap;margin-top:.25rem;">'
        + (span ? '<span> '+span+' year career span ('+yearMin+'–'+yearMax+')</span>' : "")
        + '<span> '+withDoi+' papers with DOI</span>'
      + '</div>';

    panel.style.display = "";

    // Also update the OA % stat box
    var oaEl = $("oaPercent");
    if (oaEl) oaEl.textContent = oaPct + "%";
  }

  // ── CV Export (browser print) ─────────────────────────────────────────────────
  function setupCvExport(authorName) {
    var btn = $("exportCvBtn");
    if (!btn) return;
    btn.style.display = "inline-flex";
    btn.onclick = function(e) {
      e.preventDefault();
      var prev = document.title;
      document.title = "CV — " + (authorName || "Researcher") + " — ScienceEcosystem";
      window.print();
      document.title = prev;
    };
  }

  // ── Cite / export all publications ────────────────────────────────────────────
  // Same shared Cite panel as everywhere else (scripts/cite.js): any style,
  // BibTeX, RIS. Crossref records are used when the list is small enough for
  // the server to look them all up (it caps lookups at 50 per request), so a
  // single export never mixes Crossref- and OpenAlex-sourced entries.
  function setupBibtexExport(authorName) {
    var btn = $("bibtexBtn");
    if (!btn) return;
    btn.style.display = "inline-flex";
    btn.onclick = function() {
      var works = accumulatedWorks;
      if (!works || !works.length) { alert("No publications loaded yet."); return; }
      if (!globalThis.SE?.cite) { alert("Citation tools failed to load — reload the page."); return; }
      var prefer = works.length <= 50 ? "crossref" : "given";
      globalThis.SE.cite.open(works.map(function(w){ return globalThis.SE.cite.fromOpenAlex(w, { prefer: prefer }); }), {
        opener: btn,
        title: "Cite " + works.length + " publications" + (authorName ? " by " + authorName : ""),
        filename: (authorName || "publications").replace(/[^a-z0-9]+/gi, "_"),
      });
    };
  }

  // ── initProfilePage: entry point ─────────────────────────────────────────────
  async function initProfilePage() {
    var orcidParam = getParam("orcid");
    var idParam    = getParam("id");

    // Load current user (for follow state + owner detection)
    var currentUser = await fetch("/api/me", { credentials: "include" })
      .then(function(r) { return r.ok ? r.json() : null; })
      .catch(function() { return null; });

    if (orcidParam) {
      // Load profile by ORCID — look up our DB first, then OpenAlex
      await loadProfileByOrcid(orcidParam, currentUser);
    } else if (!idParam && currentUser) {
      // No params + logged in → show own profile
      var ownOrcid = currentUser.orcid;
      if (currentUser.openalex_author_id) {
        await loadProfileByOrcid(ownOrcid, currentUser);
      } else {
        showPersonalDashboard(currentUser);
      }
    } else if (idParam) {
      // Check if this OpenAlex ID belongs to a known SE user → redirect to canonical ORCID profile
      try {
        var resolved = await fetch("/api/profile/openalex/" + encodeURIComponent(idParam))
          .then(function(r) { return r.ok ? r.json() : null; })
          .catch(function() { return null; });
        if (resolved && resolved.orcid) {
          window.location.replace("profile.html?orcid=" + encodeURIComponent(resolved.orcid));
          return;
        }
      } catch(_) {}
      showPublicProfile(idParam);
    }
  }

  async function loadProfileByOrcid(orcid, currentUser) {
    try {
      var seProfile = await fetch("/api/profile/orcid/" + encodeURIComponent(orcid))
        .then(function(r) { return r.ok ? r.json() : null; })
        .catch(function() { return null; });

      _seUser = seProfile;

      var primaryId = seProfile && seProfile.openalex_author_id
        ? seProfile.openalex_author_id.trim()
        : null;

      // Additional claimed author IDs are public on /api/profile/orcid/:orcid
      // (claimed_author_ids) — every visitor sees the merged publication
      // list, not just the profile owner.
      var allIds = primaryId ? [primaryId] : [];
      var isOwner = !!(currentUser && currentUser.orcid === orcid);
      var extras = (seProfile && seProfile.claimed_author_ids || [])
        .map(function(id){ return String(id).trim(); })
        .filter(function(id){ return id && id !== primaryId; });
      allIds = allIds.concat(extras);

      var opts = { enhanced: isOwner, user: currentUser, seUser: seProfile, allAuthorIds: allIds };

      if (primaryId) {
        showPublicProfile(primaryId, opts);
      } else {
        showSEOnlyProfile(seProfile || {}, isOwner);
      }
    } catch (e) {
      hardError("Could not load profile.");
    }
  }

  function showPersonalDashboard(user) {
    if ($("profileName")) $("profileName").textContent = user?.name || "Your Profile";
    if ($("profileAffiliation")) $("profileAffiliation").textContent = user?.affiliation || "Signed in with ORCID";
    if ($("otherNames")) $("otherNames").textContent = "";

    if ($("profileOrcid") && user?.orcid) {
      $("profileOrcid").href = "https://orcid.org/" + user.orcid;
      $("profileOrcid").textContent = "ORCID: " + user.orcid;
      $("profileOrcid").style.display = "inline-block";
    }

    if ($("followAuthorBtn")) $("followAuthorBtn").style.display = "none";
    var editBtn = $("editProfileBtn");
    if (editBtn) { editBtn.style.display = "inline-flex"; editBtn.onclick = function(){ location.href = "settings-profile.html"; }; }
    if ($("followStatus")) $("followStatus").textContent = "";

    renderExternalLinks(user);
    if (user && user.bio) {
      var bioSec = $("profileBio");
      var bioTxt = $("profileBioText");
      if (bioSec && bioTxt) { bioTxt.textContent = user.bio; bioSec.style.display = ""; }
    }

    var main = $("profileMain");
    var sidebar = $("profileSidebar");
    if (main) {
      main.innerHTML =
        '<div class="panel">'
          + '<h2>Your Public Profile</h2>'
          + '<p class="muted">Claim your OpenAlex author ID to show your publications and metrics here.</p>'
          + '<div style="margin-top:1rem;display:flex;gap:.5rem;flex-wrap:wrap;">'
            + '<a class="btn btn-primary" href="settings-profile.html">Set up profile</a>'
            + '<a class="btn btn-secondary" href="library.html">My library</a>'
          + '</div>'
          + '<div id="claimPrompt" style="margin-top:1rem;"></div>'
        + '</div>';
    }
    if (sidebar) {
      sidebar.innerHTML =
        '<section class="panel"><h3>Library</h3>'
          + '<div id="libraryQuickStats" class="muted">Loading…</div>'
          + '<div style="margin-top:.75rem;"><a class="btn btn-secondary" href="library.html">Open library</a></div>'
        + '</section>';
      fetch("/api/library", { credentials: "include" })
        .then(function(r) { return r.ok ? r.json() : []; })
        .then(function(items) {
          var el = $("libraryQuickStats");
          if (el) el.textContent = (Array.isArray(items) ? items.length : 0) + " papers saved.";
        }).catch(function(){});
    }

    // Claim prompt
    var claim = document.getElementById("claimPrompt");
    if (claim) {
      var needsClaim = !user?.name || (!user?.affiliation && !(user?.affiliations && user.affiliations.length));
      claim.innerHTML = needsClaim
        ? `Claim your ORCID profile to complete your public info. <a href="settings-profile.html">Add details</a>.`
        : "";
    }

    // Library stats
    fetch("/api/library", { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then(items => {
        const count = Array.isArray(items) ? items.length : 0;
        const stats = document.getElementById("personalStats");
        if (stats) {
          stats.innerHTML = `
            <div class="stat">
              <div class="stat-label">Saved papers</div>
              <div class="stat-value">${count}</div>
            </div>
            <div class="stat">
              <div class="stat-label">Last saved</div>
              <div class="stat-value">${count ? "Recently" : "-"}</div>
            </div>
          `;
        }
        const lib = document.getElementById("libraryQuickStats");
        if (lib) {
          lib.textContent = count ? `${count} papers saved` : "No papers saved yet.";
        }
      })
      .catch(() => {
        const lib = document.getElementById("libraryQuickStats");
        if (lib) lib.textContent = "Library unavailable.";
      });
  }

  function showEnhancedProfile(authorId, user) {
    showPublicProfile(authorId, { enhanced: true, user });
  }

  function showPublicProfile(authorId, opts) {
    boot(authorId, opts || {});
  }

  // Registered user with no claimed OpenAlex ID yet
  function showSEOnlyProfile(seUser, isOwner) {
    if ($("profileName")) $("profileName").textContent = seUser.name || "Researcher";
    var _affs = (seUser.affiliations && seUser.affiliations.length) ? seUser.affiliations : (seUser.affiliation ? [seUser.affiliation] : []);
    if ($("profileAffiliation")) $("profileAffiliation").textContent = _affs.join(' · ');
    // Show uploaded avatar if available
    var photoEl = $("profilePhoto");
    if (photoEl && seUser.orcid && seUser.avatar_url) {
      var orcidClean = String(seUser.orcid).replace(/^https?:\/\/orcid\.org\//i, "");
      photoEl.src = "/api/avatar/" + encodeURIComponent(orcidClean);
      photoEl.onerror = function() { photoEl.style.display = "none"; };
      photoEl.style.display = "";
    }
    if ($("otherNames")) $("otherNames").textContent = "";
    if ($("followAuthorBtn")) $("followAuthorBtn").style.display = "none";
    if (isOwner) {
      var eb = $("editProfileBtn");
      if (eb) { eb.style.display = "inline-flex"; eb.onclick = function(){ location.href = "settings-profile.html"; }; }
    }
    renderExternalLinks(seUser);
    if (seUser.bio) {
      var s = $("profileBio"), t = $("profileBioText");
      if (s && t) { t.textContent = seUser.bio; s.style.display = ""; }
    }
    var box = $("publicationsList");
    if (box) box.innerHTML = isOwner
      ? '<div class="notice"><p>Add your OpenAlex author ID in <a href="settings-profile.html">profile settings</a> to display your publications automatically.</p></div>'
      : '<p class="muted">No publications linked yet.</p>';
    var trend = $("trendCharts");
    if (trend) trend.innerHTML = '<p class="muted">—</p>';
    var co = $("coauthorsList");
    if (co) co.innerHTML = '<li class="muted">—</li>';
    var tl = $("careerTimeline");
    if (tl) tl.innerHTML = '<li class="muted">—</li>';
  }

  // ---- State (publications) ----
  var currentPage = 1;
  var totalWorksCount = 0;
  var accumulatedWorks = [];
  var currentSort = "date"; // "date" | "citations"
  var currentOrder = "desc"; // "asc" | "desc"
  var currentQuery = "";
  var currentYearMin = "";
  var currentYearMax = "";
  var worksApiBaseUrl = null;
  var abortCtrl = null;
  var isAuthed = false;
  var serverFollows = [];

  // ---- Sidebar derived state ----
  var authorTail  = null;                // "A12345" — primary ID
  var authorTails = Object.create(null); // set of all claimed author tails
  // Approved "not by this author" corrections (author_profile_overrides)
  var excludedWorkTails = Object.create(null);
  var hiddenWorksCount = 0;
  var _conceptNameMap = Object.create(null); // lowercase concept name → OpenAlex concept tail (C12345)
  var coauthors = Object.create(null);   // idTail -> { name, tail, count }
  var affYears  = Object.create(null);   // instTail -> { name, tail, min, max }

  // ---- Small utils ----
  function $(id){ return document.getElementById(id); }
  function getParam(name){ return new URLSearchParams(location.search).get(name); }
  function escapeHtml(str){ str = (str==null?"":String(str));
    return str.replace(/[&<>'"]/g, function(c){ return ({ "&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[c]; });
  }
  function get(obj, path, fb){ try{ var p=path.split("."), cur=obj; for(var i=0;i<p.length;i++){ if(cur==null) return fb; cur=cur[p[i]]; } return cur==null?fb:cur; } catch(e){ return fb; } }
  // OpenAlex's x_concepts[].id is sometimes a full URL ("https://openalex.org/C123"),
  // sometimes just "C123" — and, live-tested against /authors/{id}, is now sometimes
  // a bare numeric string with no "C" at all ("86803240"). That last form broke every
  // topic-page link built from it (topic.html?id=86803240 with no "C" 404s against
  // OpenAlex's concepts API, which requires the prefix), so researcher-profile topic
  // chips silently went nowhere. Normalize all three shapes to "C<digits>".
  function normalizeConceptTail(id){
    if (!id) return "";
    var tail = String(id).replace(/^https?:\/\/openalex\.org\/(concepts\/)?/i, "");
    if (/^\d+$/.test(tail)) tail = "C" + tail;
    return tail;
  }
  function normalizeAuthorId(raw){
    if(!raw) return "";
    var s=raw; try{ s=decodeURIComponent(s);}catch(e){}
    s=s.trim();
    if(s.indexOf("/")!==-1){ var seg=s.split("/").filter(Boolean); s=seg[seg.length-1]; }
    var orcidLike=/^\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/i.test(s);
    if(orcidLike && s.toUpperCase().indexOf("ORCID:")!==0) s="ORCID:"+s;
    return s;
  }
  function addMailto(u){
    var url=new URL(u, API);
    if(!url.searchParams.get("mailto")) url.searchParams.set("mailto", MAILTO);
    return url.toString();
  }
  function isFollowing(id){
    return serverFollows.some(function(f){ return f.id === id || f.author_id === id; });
  }
  async function getJSON(url){
    var withMt = addMailto(url);
    // simple retry on 429
    for (var attempt=1; attempt<=2; attempt++){
      try{
        var res = await fetch(withMt, { headers: { "Accept":"application/json" }, signal: abortCtrl ? abortCtrl.signal : undefined });
        if (res.status===429){
          var ra=parseInt(res.headers.get("Retry-After")||"1",10);
          await new Promise(function(r){ setTimeout(r, Math.min(ra,5)*1000); });
          continue;
        }
        if (!res.ok) throw new Error(res.status+" "+res.statusText);
        return await res.json();
      }catch(e){
        if (e.name === "AbortError") throw e;
        if (attempt===2) throw e;
      }
    }
    throw new Error("Unreachable");
  }
  function hardError(msg){
    var box=$("publicationsList");
    if(box) box.innerHTML='<div class="notice error"><strong>Error:</strong> '+escapeHtml(msg)+'</div>';
  }

  // ---- Header / metrics ----
  function setAffiliationNode(label, tail){
    var affNode = $("profileAffiliation");
    if (!affNode) return;
    if (label && tail){
      affNode.innerHTML = '<a href="institute.html?id='+encodeURIComponent(tail)+'">'+escapeHtml(label)+'</a>';
    } else if (label){
      affNode.textContent = label;
    } else {
      affNode.textContent = "Unknown affiliation";
    }
  }

  // OpenAlex sometimes splits one person into several author records (e.g.
  // "Pete Bachant" with 3 works next to "Peter Bachant" with his ORCID and
  // 58). Suggest — never merge — other records with the same surname, a
  // compatible first name AND a shared institution (or the same ORCID).
  // The profile's owner can merge them in Settings (claimed author IDs).
  function foldName(s){ return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z\s,.-]/g, "").trim(); }
  function splitName(n){
    var f = foldName(n);
    if (f.indexOf(",") > 0) { var p = f.split(","); return { last: p[0].trim(), first: (p[1]||"").trim() }; }
    var parts = f.split(/\s+/).filter(Boolean);
    return { last: parts.pop() || "", first: parts.join(" ") };
  }
  function firstNamesCompatible(a, b){
    var x = a.replace(/[.\-]/g, " ").split(/\s+/).filter(Boolean)[0] || "";
    var y = b.replace(/[.\-]/g, " ").split(/\s+/).filter(Boolean)[0] || "";
    if (!x || !y || x[0] !== y[0]) return false;
    if (x.length === 1 || y.length === 1) return true;      // initial
    return x.indexOf(y) === 0 || y.indexOf(x) === 0;        // Pete / Peter
  }
  async function suggestSplitProfiles(a, mergedIds){
    try {
      var merged = Object.create(null);
      (mergedIds || []).forEach(function(id){ merged[String(id).split("/").pop().toUpperCase()] = true; });
      var me = splitName(a.display_name);
      if (!me.last || me.last.length < 2) return;
      var myInst = Object.create(null);
      (a.last_known_institutions || []).concat(a.last_known_institution ? [a.last_known_institution] : []).forEach(function(i){ if (i && i.id) myInst[String(i.id).split("/").pop()] = true; });
      var myOrcid = a.orcid ? String(a.orcid).split("/").pop() : "";
      var url = API + "/authors?search=" + encodeURIComponent(me.last) + "&per_page=50&select=id,display_name,works_count,orcid,last_known_institutions";
      var r = await fetch(url);
      if (!r.ok) return;
      var data = await r.json();
      var myTail = String(a.id||"").split("/").pop();
      var hits = (data.results || []).filter(function(c){
        var tail = String(c.id||"").split("/").pop();
        if (!tail || tail === myTail || authorTails[tail] || merged[tail.toUpperCase()]) return false;
        var orc = c.orcid ? String(c.orcid).split("/").pop() : "";
        if (myOrcid && orc && myOrcid === orc) return true;
        if (myOrcid && orc && myOrcid !== orc) return false;    // two different ORCIDs = two people
        var nm = splitName(c.display_name);
        if (nm.last !== me.last || !firstNamesCompatible(nm.first, me.first)) return false;
        return (c.last_known_institutions || []).some(function(i){ return i && i.id && myInst[String(i.id).split("/").pop()]; });
      }).sort(function(x, y){ return (y.orcid ? 1 : 0) - (x.orcid ? 1 : 0) || (y.works_count||0) - (x.works_count||0); }).slice(0, 4);
      if (!hits.length || String(a.id||"").split("/").pop() !== authorTail) return;
      var box = document.createElement("div");
      box.id = "splitProfiles";
      box.className = "split-profiles";
      box.innerHTML = '<strong>This researcher may have more than one OpenAlex profile.</strong> ' +
        '<span class="muted">Same name and institution:</span><ul>' +
        hits.map(function(c){
          var tail = String(c.id).split("/").pop();
          var inst = (c.last_known_institutions || [])[0];
          // no works count: OpenAlex's per-record total is the stale number this hint is about
          return '<li><a href="profile.html?id='+encodeURIComponent(tail)+'">'+escapeHtml(c.display_name)+'</a>'+
            (c.orcid ? ' · <span class="split-orcid">ORCID</span>' : '')+
            (inst && inst.display_name ? ' · '+escapeHtml(inst.display_name) : '')+'</li>';
        }).join("") + '</ul>' +
        '<span class="muted" style="font-size:.8rem;">OpenAlex sometimes splits one person\'s papers over several profiles. Is this you? Sign in with ORCID and add the other IDs under Settings → Profile. Anyone else can use “Report a problem” → duplicate profile; reports are checked before profiles are merged.</span>';
      var anchor = $("otherNames");
      if (anchor && !$("splitProfiles")) anchor.insertAdjacentElement("afterend", box);
    } catch(_) {}
  }

  function renderAuthorHeader(a, seUser){
    if ($("profileName")) $("profileName").textContent = a.display_name || "Unknown researcher";

    // Main affiliation - link to institute page when possible
    var lki = get(a,"last_known_institution", null);
    var lkis = Array.isArray(a.last_known_institutions) ? a.last_known_institutions : [];
    var mainAff = lki || lkis[0] || null;
    if (mainAff && mainAff.display_name){
      var tailMain = (mainAff.id ? String(mainAff.id).replace(/^https?:\/\/openalex\.org\//i,"") : null);
      setAffiliationNode(mainAff.display_name, tailMain);
    } else {
      setAffiliationNode("Affiliation unavailable (deriving from publications…)", null);
    }

    var mainName = (a.display_name || "").toLowerCase().trim();
    var alt = (Array.isArray(a.display_name_alternatives)&&a.display_name_alternatives.length)?a.display_name_alternatives:(Array.isArray(a.alternate_names)?a.alternate_names:[]);
    // Filter out alternatives that are identical to the main display name
    alt = alt.filter(function(n){ return n && n.toLowerCase().trim() !== mainName; });
    if ($("otherNames")) $("otherNames").innerHTML = alt.length ? '<span class="muted" style="font-size:.85rem;">Also published as: '+alt.map(escapeHtml).join(", ")+'</span>' : "";

    // Prefer the OpenAlex author record's ORCID, but fall back to the SE
    // account's own ORCID (same fallback pattern used below for the avatar) —
    // many OpenAlex author records simply don't have an ORCID on file even
    // when the underlying person does, which was silently hiding this link.
    var orcidRaw = a.orcid || (seUser && seUser.orcid) || null;
    if (orcidRaw && $("profileOrcid")){
      var orcidHref = (String(orcidRaw).indexOf("http")===0 ? orcidRaw : ("https://orcid.org/"+String(orcidRaw).replace(/^ORCID:/i,"")));
      $("profileOrcid").href = orcidHref;
      $("profileOrcid").textContent = "ORCID: "+orcidHref.split("/").pop();
      $("profileOrcid").style.display = "inline-block";
    }
    // Avatar: SE-uploaded photo takes priority over OpenAlex display_picture
    var photoEl = $("profilePhoto");
    if (photoEl) {
      var orcidForAvatar = a.orcid ? String(a.orcid).replace(/^https?:\/\/orcid\.org\//i,"") : null;
      // Fallback to SE user's ORCID if the OpenAlex author record has no ORCID
      if (!orcidForAvatar && seUser && seUser.orcid) {
        orcidForAvatar = String(seUser.orcid).replace(/^https?:\/\/orcid\.org\//i,"");
      }
      if (orcidForAvatar) {
        photoEl.src = "/api/avatar/" + encodeURIComponent(orcidForAvatar);
        photoEl.onerror = function() {
          if (a.display_picture) { photoEl.src = a.display_picture; photoEl.onerror = function(){ photoEl.style.display="none"; }; }
          else photoEl.style.display = "none";
        };
        photoEl.style.display = "";
      } else if (a.display_picture) {
        photoEl.src = a.display_picture;
        photoEl.onerror = function(){ photoEl.style.display="none"; };
        photoEl.style.display = "";
      }
    }

    var h = get(a,"summary_stats.h_index",0) || 0;
    var i10 = get(a,"summary_stats.i10_index",0) || 0;
    var totalCitations = a.cited_by_count || 0;
    var yearsArr = Array.isArray(a.counts_by_year) ? a.counts_by_year.map(function(c){return c.year;}) : [];
    var now = (new Date()).getFullYear();
    var minY = yearsArr.length ? Math.min.apply(null, yearsArr) : now;
    var maxY = yearsArr.length ? Math.max.apply(null, yearsArr) : now;
    var yearsActive = Math.max(1, maxY - minY + 1);
    var ris = (totalCitations * h) / (yearsActive + 1);

    if ($("hIndex")) $("hIndex").textContent = h.toLocaleString();
    if ($("i10Index")) $("i10Index").textContent = i10.toLocaleString();
    if ($("totalCitations")) $("totalCitations").textContent = totalCitations.toLocaleString();
    if ($("risValue")) $("risValue").textContent = ris.toFixed(1);

    var concepts = Array.isArray(a.x_concepts) ? a.x_concepts.slice() : [];
    concepts.sort(function(x,y){ return (y.score||0)-(x.score||0); });
    concepts.forEach(function(c){
      if (c.display_name && c.id) {
        _conceptNameMap[c.display_name.toLowerCase()] = normalizeConceptTail(c.id);
      }
    });
    if ($("tagsContainer")){
      $("tagsContainer").innerHTML = concepts.slice(0,12).map(function(c){
        var tid = normalizeConceptTail(c.id);
        return '<a class="topic-card" href="topic.html?id='+encodeURIComponent(tid)+'" title="Open topic"><span class="topic-name">'+escapeHtml(c.display_name||"Topic")+'</span></a>';
      }).join("");
    }

    if ($("aiBio")){
      // Prefer SE-set keywords over OpenAlex auto-assigned concepts
      var topTopics = (_seUser && _seUser.keywords && _seUser.keywords.length)
        ? _seUser.keywords.slice(0, 5)
        : concepts.slice(0,5).map(function(c){return c.display_name;}).filter(Boolean);
      // Prefer SE-saved affiliations over OpenAlex guesses for the auto-bio
      var affLabel = (_seUser && _seUser.affiliations && _seUser.affiliations[0])
        ? _seUser.affiliations[0]
        : (_seUser && _seUser.affiliation)
          ? _seUser.affiliation
          : (lki && lki.display_name ? lki.display_name : null);
      var wc0 = a.works_count || 0;
      $("aiBio").textContent =
        (a.display_name||"This researcher")+" studies "+(topTopics.join(", ")||"various topics")+". "+
        "They have "+(wc0.toLocaleString())+" "+(wc0 === 1 ? "work" : "works")+" and "+(totalCitations.toLocaleString())+" citations. "+
        "Current h-index is "+h+"."+(affLabel ? " Current affiliation: "+affLabel+"." : "");
    }

    // Past affiliations timeline: initial fallback to last_known_institutions
    var items = [];
    if (!lkis.length && lki) lkis = [lki];
    if ($("careerTimeline")){
      if (lkis.length){
        for (var i=0;i<lkis.length;i++){
          var nm = get(lkis[i], "display_name", null);
          if (!nm) continue;
          var tail = get(lkis[i], "id", null);
          tail = tail ? String(tail).replace(/^https?:\/\/openalex\.org\//i,"") : null;
          var label = tail ? '<a href="institute.html?id='+encodeURIComponent(tail)+'">'+escapeHtml(nm)+'</a>' : escapeHtml(nm);
          items.push('<li><span class="dot"></span><div><div class="title">'+label+'</div><div class="muted">Affiliation</div></div></li>');
        }
        $("careerTimeline").innerHTML = items.join("");
      } else {
        $("careerTimeline").innerHTML = "<li>No affiliations listed.</li>";
      }
    }
  }

  // ---- Trend charts (bigger text + Y ticks + full span) ----
  function niceTicks(maxValue, count){
    // produce "nice" ticks from 0..max, roughly count+1 lines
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
    // opts: { title, series:[{year, value}], id, yLabel }
    var title = opts.title || "";
    var series = Array.isArray(opts.series) ? opts.series : [];
    var yLabel = opts.yLabel || "";
    var id = opts.id || ("c" + Math.random().toString(36).slice(2));

    var H = 300, W = 640, padL = 76, padR = 16, padT = 20, padB = 54;
    var innerW = W - padL - padR;
    var innerH = H - padT - padB;

    if (!series.length){
      return '<div class="chart-block"><h4>'+escapeHtml(title)+'</h4><p class="muted">No data.</p></div>';
    }

    var n = series.length;
    var maxVal = 0;
    for (var i=0;i<n;i++){ if (series[i].value > maxVal) maxVal = series[i].value; }
    if (maxVal <= 0) maxVal = 1;

    var ticks = niceTicks(maxVal, 5);
    var maxTick = ticks[ticks.length-1];

    var step = innerW / n;
    var barW = Math.max(6, Math.min(28, step * 0.6));

    function x(i){ return padL + i*step + (step - barW)/2; }
    function y(v){ return padT + innerH - (v/maxTick)*innerH; }

    var y0 = padT + innerH;
    var first = series[0].year;
    var mid = series[Math.floor(n/2)].year;
    var last = series[n-1].year;

    var bars = [];
    for (var i=0;i<n;i++){
      var s = series[i];
      var bx = x(i), by = y(s.value), h = Math.max(0, y0 - by);
      bars.push('<rect x="'+bx.toFixed(1)+'" y="'+by.toFixed(1)+'" width="'+barW.toFixed(1)+'" height="'+h.toFixed(1)+'" rx="3" ry="3" stroke="none"><title>'+escapeHtml(String(s.year))+": "+escapeHtml(String(s.value))+'</title></rect>');
    }

    var grid = [];
    var yLabels = [];
    for (var t=0; t<ticks.length; t++){
      var val = ticks[t];
      var gy = y(val);
      grid.push('<line x1="'+padL+'" x2="'+(W-padR)+'" y1="'+gy.toFixed(1)+'" y2="'+gy.toFixed(1)+'" class="grid" stroke="currentColor" stroke-opacity=".12" stroke-width="1"/>' );
      yLabels.push('<text x="'+(padL-10)+'" y="'+(gy+4).toFixed(1)+'" class="ylabel" text-anchor="end">'+escapeHtml(val.toLocaleString())+'</text>');
    }

    var xLabels = [
      '<text x="'+padL+'" y="'+(H-16)+'" class="xlabel">'+escapeHtml(String(first))+'</text>',
      '<text x="'+(padL + innerW/2)+'" y="'+(H-16)+'" class="xlabel" text-anchor="middle">'+escapeHtml(String(mid))+'</text>',
      '<text x="'+(W-padR)+'" y="'+(H-16)+'" class="xlabel" text-anchor="end">'+escapeHtml(String(last))+'</text>'
    ];

    var yAxisLabel = yLabel ? '<text x="16" y="'+(padT+8)+'" class="ylabel-unit" font-size="12" fill="currentColor" fill-opacity=".7">'+escapeHtml(yLabel)+'</text>' : '';

    return ''+
      '<div class="chart-block">'+
        '<h4>'+escapeHtml(title)+'</h4>'+
        '<svg class="chart-svg" viewBox="0 0 '+W+' '+H+'" width="100%" height="'+H+'" role="img" aria-label="'+escapeHtml(title)+'">'+
          yAxisLabel +
          '<g class="grid-lines">'+grid.join("")+'</g>'+
          '<g class="axis" fill="currentColor" fill-opacity=".85" font-size="13">'+yLabels.join("")+'</g>'+
          '<g class="bars" fill="currentColor" fill-opacity=".8">'+bars.join("")+'</g>'+
          '<g class="axis" fill="currentColor" fill-opacity=".85" font-size="13">'+xLabels.join("")+'</g>'+
        '</svg>'+
      '</div>';
  }


  function buildYearSeries(author){
    // Use counts_by_year, but ensure a continuous  min..max range (fill with zeros)
    var rows = Array.isArray(author.counts_by_year) ? author.counts_by_year.slice() : [];
    if (!rows.length) return [];
    rows.sort(function(a,b){ return a.year - b.year; });
    var minY = rows[0].year, maxY = rows[rows.length - 1].year;

    // Fill zeros
    var map = {};
    rows.forEach(function(r){
      map[r.year] = {
        year: r.year,
        works: Number(r.works_count || r.works || 0),
        cites: Number(r.cited_by_count || r.citations || 0)
      };
    });
    var out = [];
    for (var y=minY; y<=maxY; y++){
      out.push(map[y] || { year:y, works:0, cites:0 });
    }
    return out;
  }

  function renderTrendCharts(author){
    var wrap = $("trendCharts");
    if (!wrap) return;

    var seriesFull = buildYearSeries(author);
    if (!seriesFull.length){
      wrap.innerHTML = '<p class="muted">No trend data available.</p>';
      return;
    }

    var citesSeries = seriesFull.map(function(r){ return { year: r.year, value: r.cites }; });
    var worksSeries = seriesFull.map(function(r){ return { year: r.year, value: r.works }; });

    wrap.innerHTML =
      renderBarChartSVG({ title: "Citations per year", series: citesSeries, id: "cites" }) +
      renderBarChartSVG({ title: "Works per year",     series: worksSeries, id: "works" });
  }

  // ---- Publications rendering (uses components.js) ----
  function clearPublications(){
    var list = $("publicationsList");
    if (list) list.innerHTML = "";
    var pag = $("pubsPagination");
    if (pag) pag.innerHTML = "";
  }

  // A paper's own code/data archive (auto-published via GitHub->Zenodo)
  // gets its own OpenAlex work — type "software"/"dataset" — authored by
  // the same person. Left alone, that shows up as if it were a second,
  // independent publication (same "Published in: X" / "Cited by" layout
  // as a real article, sometimes with outright wrong venue metadata from
  // OpenAlex's own crawl of Zenodo/DataCite). Nest it under the real
  // article instead, using the Zenodo record's own related-identifier
  // back-link — the same "Is supplement to <article DOI>" relation the
  // living-paper feature already depends on — rather than hide or
  // duplicate it.
  var AUXILIARY_TYPES = { software: true, dataset: true };
  var _zenodoParentCache = Object.create(null); // bare DOI -> parent bare DOI | null

  function bareDoi(work){
    var d = work && work.doi;
    if (!d) return null;
    return String(d).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, "").toLowerCase();
  }

  async function findZenodoParentDoi(doi){
    if (!doi) return null;
    if (doi in _zenodoParentCache) return _zenodoParentCache[doi];
    var m = doi.match(/^10\.5281\/zenodo\.(\d+)$/i);
    if (!m) { _zenodoParentCache[doi] = null; return null; }
    try{
      var res = await fetch("https://zenodo.org/api/records/" + m[1]);
      if (!res.ok) { _zenodoParentCache[doi] = null; return null; }
      var data = await res.json();
      var rels = get(data, "metadata.related_identifiers", []) || [];
      var hit = rels.find(function(r){
        return r && String(r.scheme || "").toLowerCase() === "doi" &&
          !/zenodo\.\d+$/i.test(r.identifier || "");
      });
      var parent = hit ? String(hit.identifier).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase() : null;
      _zenodoParentCache[doi] = parent;
      return parent;
    }catch(_){ _zenodoParentCache[doi] = null; return null; }
  }

  // Resolves in the background — pagination means the parent article card
  // may not exist in the DOM yet (or ever, if it's on a later page the
  // reader never loads), so falling back to a normal top-level card when
  // no match is found is a safe default: nothing is ever silently hidden.
  async function attachAuxiliaryWork(work, list){
    var doi = bareDoi(work);
    var parentDoi = await findZenodoParentDoi(doi);
    // data-doi on rendered cards is whatever doiFrom(work) returned with only
    // a "doi:" prefix stripped — in practice always the full
    // "https://doi.org/10.xxxx/..." form OpenAlex uses, not a bare DOI — so
    // this can't be an exact attribute-selector match against parentDoi.
    // Normalize every rendered card's own data-doi the same way and look up
    // in that map instead.
    var parentCard = null;
    if (parentDoi){
      var cards = list.querySelectorAll("[data-doi]");
      for (var k=0;k<cards.length;k++){
        var cardDoi = String(cards[k].getAttribute("data-doi") || "")
          .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, "").toLowerCase();
        if (cardDoi === parentDoi){ parentCard = cards[k]; break; }
      }
    }

    if (!parentCard){
      list.insertAdjacentHTML("beforeend", SE.components.renderPaperCard(work, { compact: true }));
      SE.components.enhancePaperCards(list);
      return;
    }

    var doiHref = doi ? ("https://doi.org/" + doi) : null;
    var title = escapeHtml(work.display_name || work.title || "Code & data archive");
    var typeLabel = work.type === "dataset" ? "Dataset" : "Software";
    var line = document.createElement("p");
    line.className = "muted";
    line.style.cssText = "font-size:.82rem;margin:.5rem 0 0;padding-top:.5rem;border-top:1px dashed #e2e8f0;";
    line.innerHTML = "↳ " + typeLabel + " archive: " +
      (doiHref
        ? '<a href="' + doiHref + '" target="_blank" rel="noopener">' + title + "</a>"
        : title);
    parentCard.appendChild(line);
  }

  function renderWorksChunk(works){
    var list = $("publicationsList");
    if (!list) return;
    if (/Loading publications/i.test(list.textContent)) list.innerHTML = "";

    var normalWorks = [];
    var auxiliaryWorks = [];
    for (var i=0;i<works.length;i++){
      (AUXILIARY_TYPES[works[i].type] ? auxiliaryWorks : normalWorks).push(works[i]);
    }

    for (var j=0;j<normalWorks.length;j++){
      list.insertAdjacentHTML("beforeend", SE.components.renderPaperCard(normalWorks[j], { compact: true }));
    }
    SE.components.enhancePaperCards(list);

    // Non-blocking — normal works are already visible; auxiliary ones nest
    // in (or fall back to a top-level card) as their Zenodo lookups resolve.
    auxiliaryWorks.forEach(function(w){ attachAuxiliaryWork(w, list); });

    // After rendering, update sidebar derivations (co-authors + aff years) from these works
    processWorksForSidebar(works);
    renderCoauthors();
    renderAffTimelineFromWorks();
    applyAffiliationFromWorksFallback();

    // Pagination UI
    var pag = $("pubsPagination");
    if (!pag) return;
    var shown = accumulatedWorks.length;
    if (shown < totalWorksCount) {
      pag.innerHTML = '<button id="loadMoreBtn" class="btn btn-secondary">Load more</button>';
      var btn = $("loadMoreBtn");
      if (btn) {
        btn.onclick = async function(){
          btn.disabled = true; btn.textContent = "Loading…";
          currentPage += 1;
          await fetchWorksPage(currentPage, false);
          btn.disabled = false; btn.textContent = "Load more";
        };
      }
    } else {
      pag.innerHTML = '<p class="muted">All results loaded.</p>';
    }
  }

  function sortParam(){
    var dir = currentOrder === "asc" ? "asc" : "desc";
    if (currentSort === "citations") return "cited_by_count:"+dir;
    return "publication_year:"+dir;
  }

  // Adds the text-search and year-range filters on top of whatever entity
  // filter (author.id:X, single or merged) is already baked into the base
  // URL — must read the existing filter= value out and rejoin rather than
  // overwrite it, or this would show ALL works on OpenAlex instead of just
  // this researcher's (and would break merged-ID profiles entirely).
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
      totalWorksCount = get(data, "meta.count", totalWorksCount || results.length || 0);
      // If this is the last API page, we know we have everything
      var isLastPage = results.length < PAGE_SIZE;

      if (replace) {
        accumulatedWorks = [];
        coauthors = Object.create(null);
        affYears  = Object.create(null);
        clearPublications();
      }

      // Deduplicate before appending — dedup by OpenAlex ID AND DOI so
      // the same dataset appearing under multiple name variants is collapsed
      var seenIds = Object.create(null);
      accumulatedWorks.forEach(function(w) {
        if (w.id) seenIds[w.id] = true;
        var d = w.doi ? String(w.doi).toLowerCase().replace(/^https?:\/\/doi\.org\//i,'') : null;
        if (d) seenIds['doi:'+d] = true;
      });
      var uniqueNew = results.filter(function(w) {
        if (!w.id) return false;
        if (seenIds[w.id]) return false;
        if (excludedWorkTails[String(w.id).replace(/^https?:\/\/openalex\.org\//i,'')]) { hiddenWorksCount++; seenIds[w.id] = true; return false; }
        var d = w.doi ? String(w.doi).toLowerCase().replace(/^https?:\/\/doi\.org\//i,'') : null;
        if (d && seenIds['doi:'+d]) return false;
        // Title dedup — collapses Zenodo multi-version datasets with same title
        var tk = 'title:' + String(w.title || w.display_name || '').toLowerCase().replace(/\s+/g,' ').trim();
        if (tk !== 'title:' && seenIds[tk]) return false;
        seenIds[w.id] = true;
        if (d) seenIds['doi:'+d] = true;
        if (tk !== 'title:') seenIds[tk] = true;
        return true;
      });
      accumulatedWorks = accumulatedWorks.concat(uniqueNew);
      updateHiddenWorksNote();

      // If last API page OR dedup reduced count to match what we expect, mark done
      if (isLastPage) totalWorksCount = accumulatedWorks.length;

      if (replace && accumulatedWorks.length === 0) {
        var list = $("publicationsList");
        if (list) list.innerHTML = '<p class="muted">No works match this filter.</p>';
      } else {
        renderWorksChunk(uniqueNew);
      }
    }catch(e){
      if (e.name === "AbortError") return;
      hardError(e.message || String(e));
      console.error(e);
    }
  }

  async function loadWorks(author){
    var worksApi = author && author.works_api_url;
    var list = $("publicationsList");
    if (!worksApi){
      if (list) list.innerHTML = '<p class="muted">No publications endpoint provided.</p>';
      return;
    }
    // OpenAlex hands back its own absolute api.openalex.org URL here —
    // rewrite it to go through our proxy too, or this bypasses the fix
    // above entirely for exactly the highest-volume fetch on this page
    // (Publications, the thing that was stuck on "Error: Unreachable").
    worksApiBaseUrl = worksApi.replace(/^https:\/\/api\.openalex\.org/, API);
    currentPage = 1;
    accumulatedWorks = [];

    if (list) list.innerHTML = '<p class="muted">Loading publications…</p>';
    await fetchWorksPage(currentPage, true);

    // The author record's works_count is an aggregate OpenAlex doesn't always
    // refresh — a split-off record can say 33 while 3 works are attached
    // (A5121167576). Show what this page can actually list.
    var total = totalWorksCount || (author.works_count != null ? author.works_count : 0);
    if ($("totalWorks")) $("totalWorks").textContent = (total || 0).toLocaleString();
    var bio = $("aiBio");
    if (bio && author.works_count != null && total !== author.works_count) {
      bio.textContent = bio.textContent.replace(/They have [\d,.\s]+ works?/, "They have " + total.toLocaleString() + " " + (total === 1 ? "work" : "works"));
    }
  }

  // ---- Who cited me ----
  async function loadWhoCitedMe(works) {
    var section = $("whoCitedMeSection");
    var list = $("whoCitedMeList");
    if (!section || !list) return;

    // Collect DOIs from the loaded works, skip works without DOIs
    var dois = [];
    for (var i = 0; i < works.length; i++) {
      var doi = works[i].doi ? String(works[i].doi).replace(/^https?:\/\/doi\.org\//i, "") : null;
      if (doi && dois.indexOf(doi) === -1) dois.push(doi);
      if (dois.length >= 20) break; // cap at 20 papers to avoid hammering S2
    }
    if (!dois.length) return;

    section.style.display = "";
    list.innerHTML = '<p class="muted">Loading citation contexts…</p>';

    var allGroups = [];
    // Fetch one at a time to respect 1 req/sec — stagger with a small delay
    for (var d = 0; d < dois.length; d++) {
      if (d > 0) await new Promise(function(r){ setTimeout(r, 1100); });
      try {
        var resp = await fetch("/api/paper/citation-contexts?doi=" + encodeURIComponent(dois[d]), { credentials: "include" });
        if (!resp.ok) continue;
        var data = await resp.json();
        // The endpoint returns a flat citationContexts[] (one entry per context
        // sentence, not grouped by citing paper) — see routes/paper.js.
        // Only genuine Semantic Scholar extracts are informative about HOW
        // a paper is cited — filter out the OpenAlex-abstract fallback
        // (source === "openalex_abstract"), which is just the citing
        // paper's abstract opening, unrelated to the actual citing sentence.
        var items = (data.citationContexts || []).filter(function(c){ return c.source !== "openalex_abstract"; });
        if (items.length > 0) allGroups.push({ doi: dois[d], items: items });
      } catch(_) {}
    }

    if (!allGroups.length) {
      list.innerHTML = '<p class="muted">No citation contexts available yet for your papers.</p>';
      return;
    }

    var anyStance = false;
    var PAGE_SIZE = 5;

    // Each citing paper rendered as a standard paper card (same design used
    // everywhere else), with the citation snippet shown where the abstract
    // would normally go — instead of the bespoke "cited-me-item" markup
    // this used to have.
    function renderCitationCard(c) {
      var extraChips = [];
      if (c.intent) {
        var intentLabel = c.intent === "background" ? "Background"
                  : c.intent === "methodology" ? "Methodology"
                  : c.intent === "result" ? "Result"
                  : c.intent;
        extraChips.push('<span class="stance-badge stance-' + escapeHtml(c.intent) + '">' + escapeHtml(intentLabel) + '</span>');
      }
      if (c.stance) {
        anyStance = true;
        extraChips.push('<span class="stance-badge stance-' + escapeHtml(c.stance.toLowerCase().replace(/\s+/g, "-")) + '">' + escapeHtml(c.stance) + '</span>');
      }
      var fakeWork = {
        id: null,
        display_name: c.title || "Untitled",
        publication_year: c.year || null,
        authorships: (c.authors || "").split(",").map(function(n){
          n = n.trim();
          return n ? { author: { display_name: n } } : null;
        }).filter(Boolean),
      };
      return SE.components.renderPaperCard(fakeWork, {
        compact: true,
        abstract: c.snippet || "",
        hideActions: true,
        minimalMeta: true,
        titleHref: c.url || "#",
        extraChips: extraChips,
      });
    }

    var html = "";
    for (var g = 0; g < allGroups.length; g++) {
      var group = allGroups[g];
      // Find the matching work title
      var workTitle = "";
      for (var w2 = 0; w2 < works.length; w2++) {
        var wd = works[w2].doi ? String(works[w2].doi).replace(/^https?:\/\/doi\.org\//i, "") : null;
        if (wd === group.doi) { workTitle = works[w2].title || group.doi; break; }
      }
      var paperHref = "paper.html?id=" + encodeURIComponent("https://doi.org/" + group.doi);
      html += '<div class="cited-me-group" style="margin-bottom:2rem;">';
      html += '<h3 style="font-size:1rem; margin-bottom:.5rem;">'
            + '<a href="' + paperHref + '">' + escapeHtml(workTitle) + '</a>'
            + ' <span class="muted" style="font-size:.85rem; font-weight:normal;">'
            + group.items.length.toLocaleString() + ' citation context' + (group.items.length !== 1 ? 's' : '')
            + '</span></h3>';

      html += '<div class="cited-me-items" id="citedMeItems-' + g + '">';
      for (var r = 0; r < group.items.length && r < PAGE_SIZE; r++) {
        html += renderCitationCard(group.items[r]);
      }
      html += '</div>';

      if (group.items.length > PAGE_SIZE) {
        html += '<button type="button" class="btn btn-secondary btn-xs load-more-citations-btn" '
              + 'data-group="' + g + '" data-shown="' + PAGE_SIZE + '" style="margin-top:.5rem;">Show '
              + (group.items.length - PAGE_SIZE) + ' more citing paper' + (group.items.length - PAGE_SIZE !== 1 ? 's' : '') + '</button>';
      }
      html += '</div>';
    }
    if (anyStance) {
      html += '<p class="muted" style="font-size:.78rem;">Stance labels (Supports/Challenges/etc.) are AI-classified from citation context — may be inaccurate.</p>';
    }
    list.innerHTML = html;
    SE.components.enhancePaperCards(list);

    list.querySelectorAll(".load-more-citations-btn").forEach(function(btn){
      btn.addEventListener("click", function(){
        var g = parseInt(this.getAttribute("data-group"), 10);
        var shown = parseInt(this.getAttribute("data-shown"), 10);
        var group = allGroups[g];
        var itemsEl = $("citedMeItems-" + g);
        if (!itemsEl) return;

        var nextShown = Math.min(shown + PAGE_SIZE, group.items.length);
        var batchHtml = "";
        for (var r = shown; r < nextShown; r++) batchHtml += renderCitationCard(group.items[r]);
        var frag = document.createElement("div");
        frag.innerHTML = batchHtml;
        while (frag.firstChild) itemsEl.appendChild(frag.firstChild);
        SE.components.enhancePaperCards(itemsEl);

        var remaining = group.items.length - nextShown;
        if (remaining > 0) {
          this.setAttribute("data-shown", nextShown);
          this.textContent = "Show " + remaining + " more citing paper" + (remaining !== 1 ? "s" : "");
        } else {
          this.remove();
        }
      });
    });
  }

  // ---- Bulk "Add all to library" (opt-in — library stays curated, never auto-synced on claim) ----
  function setupBulkAddToLibrary(works) {
    var btn = $("bulkAddToLibraryBtn");
    if (!btn || !works || !works.length) return;
    if (typeof globalThis.savePaper !== "function") return;

    btn.style.display = "";
    var defaultLabel = "Add all to library";
    btn.textContent = defaultLabel;

    btn.addEventListener("click", async function(){
      if (btn.disabled) return;
      if (!confirm("Add " + works.length + " publication" + (works.length !== 1 ? "s" : "") + " to your library?")) return;

      btn.disabled = true;
      for (var i = 0; i < works.length; i++) {
        if (i > 0) await new Promise(function(r){ setTimeout(r, 150); }); // stay well under the /api/library rate limiter
        var w = works[i];
        var tail = idTail(w.id);
        if (!tail) continue;
        btn.textContent = "Adding " + (i + 1) + " / " + works.length + "…";
        try {
          await globalThis.savePaper({
            id: tail,
            title: w.display_name || w.title || "Untitled",
            doi: w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//i, "") : null,
          });
        } catch(_) {}
      }
      btn.textContent = "Done";
      setTimeout(function(){ btn.textContent = defaultLabel; btn.disabled = false; }, 2000);
    });
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  // ---- Derivations from works: co-authors + affiliation years ----
  function idTail(any){ return any ? String(any).replace(/^https?:\/\/openalex\.org\//i,"") : null; }

  function processWorksForSidebar(works){
    var latestYearSeen = 0;
    for (var i=0;i<works.length;i++){
      var w = works[i];
      var yr = get(w, "publication_year", null);
      if (yr && yr > latestYearSeen) latestYearSeen = yr;

      var authorships = Array.isArray(w.authorships) ? w.authorships : [];

      // co-authors
      for (var a=0;a<authorships.length;a++){
        var aid = idTail(get(authorships[a], "author.id", null));
        var name = get(authorships[a], "author.display_name", null);
        // Exclude the profile owner's own merged/claimed name variants —
        // otherwise "Olivier Raven" and "O.V. Raven" show up as if they
        // were each other's co-author.
        if (!aid || aid === authorTail || authorTails[aid]) continue;
        if (!coauthors[aid]) coauthors[aid] = { name: name || "Unknown", tail: aid, count: 0 };
        coauthors[aid].count += 1;
      }

      // affiliations for THIS author in this paper — check all claimed IDs
      var my = null;
      for (var a2=0;a2<authorships.length;a2++){
        var aid2 = idTail(get(authorships[a2], "author.id", null));
        if (aid2 && (aid2 === authorTail || authorTails[aid2])){ my = authorships[a2]; break; }
      }
      if (my){
        var insts = Array.isArray(my.institutions) ? my.institutions : [];
        for (var k=0;k<insts.length;k++){
          var itail = idTail(get(insts[k], "id", null));
          var nm = get(insts[k], "display_name", null) || "Institution";
          if (!itail) continue;
          if (!affYears[itail]) affYears[itail] = { name: nm, tail: itail, min: yr||null, max: yr||null };
          if (yr != null){
            if (affYears[itail].min==null || yr < affYears[itail].min) affYears[itail].min = yr;
            if (affYears[itail].max==null || yr > affYears[itail].max) affYears[itail].max = yr;
          }
        }
      }
    }
  }

  function applyAffiliationFromWorksFallback(){
    var affNode = $("profileAffiliation");
    if (!affNode) return;
    if (affNode.textContent && !/Unknown affiliation|Affiliation unavailable/i.test(affNode.textContent)) return;
    var best = null;
    Object.keys(affYears).forEach(function(t){
      var entry = affYears[t];
      if (!entry) return;
      if (!best) { best = entry; return; }
      var bestYear = best.max != null ? best.max : best.min || 0;
      var curYear = entry.max != null ? entry.max : entry.min || 0;
      if (curYear > bestYear) best = entry;
    });
    if (best){
      setAffiliationNode(best.name, best.tail);
    }
  }

  function renderCoauthors(){
    var box = $("coauthorsList");
    if (!box) return;
    var arr = Object.keys(coauthors).map(function(k){ return coauthors[k]; });
    if (!arr.length){
      box.innerHTML = '<li class="muted">No co-authors found (yet).</li>';
      return;
    }
    arr.sort(function(a,b){ return b.count - a.count; });
    var top = arr.slice(0, 12);
    box.innerHTML = top.map(function(c){
      return '<li class="list-item list-card" style="display:flex; justify-content:space-between; align-items:center;">' +
               '<a href="profile.html?id='+encodeURIComponent(c.tail)+'">'+escapeHtml(c.name)+'</a>' +
               '<span class="badge" title="Co-authored papers together">'+escapeHtml(String(c.count))+'</span>' +
             '</li>';
    }).join("");
  }

  function renderAffTimelineFromWorks(){
    var dom = $("careerTimeline");
    if (!dom) return;
    var arr = Object.keys(affYears).map(function(k){ return affYears[k]; });
    if (!arr.length) return; // keep initial fallback (already rendered)

    arr.sort(function(a,b){
      // Recent first by max year
      return (b.max||0) - (a.max||0);
    });

    var lastActive = 0;
    for (var i=0;i<arr.length;i++){ if (arr[i].max!=null && arr[i].max > lastActive) lastActive = arr[i].max; }

    dom.innerHTML = arr.map(function(x){
      var range = "-";
      if (x.min!=null && x.max!=null){
        range = (x.min === x.max) ? String(x.min) : (x.min + "–" + (x.max === lastActive ? "present" : x.max));
      } else if (x.min!=null){ range = String(x.min); } else if (x.max!=null){ range = String(x.max); }
      var label = '<a href="institute.html?id='+encodeURIComponent(x.tail)+'">'+escapeHtml(x.name)+'</a>';
      return '<li><span class="dot"></span><div><div class="title">'+label+'</div><div class="muted">'+escapeHtml(range)+'</div></div></li>';
    }).join("");
  }

  function wireFollowButton(author){
    var btn = $("followAuthorBtn");
    var status = $("followStatus");
    if (!btn || !authorTail) return;
    function refresh(){
      var following = isFollowing(authorTail);
      btn.textContent = following ? "Following" : "Follow";
      btn.classList.toggle("btn-secondary", !following);
      btn.classList.toggle("btn-success", following);
      if (status) status.textContent = following ? "Updates will show on your Home page." : (isAuthed ? "" : "Sign in to follow.");
    }
    refresh();
    btn.onclick = async function(){
      if (!isAuthed){
        if (status) status.textContent = "Sign in with ORCID to follow.";
        location.href = "/auth/orcid/login";
        return;
      }
      var following = isFollowing(authorTail);
      try{
        if (following){
          await fetch("/api/follows/"+encodeURIComponent(authorTail), { method:"DELETE", credentials:"include" });
          serverFollows = serverFollows.filter(function(f){ return (f.id||f.author_id) !== authorTail; });
        } else {
          await fetch("/api/follows", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type":"application/json" },
            body: JSON.stringify({ author_id: authorTail, name: author.display_name || authorTail })
          });
          serverFollows.push({ id: authorTail, name: author.display_name || authorTail });
        }
        refresh();
      } catch(e){
        if (status) status.textContent = "Could not update follow. Try again.";
        console.error(e);
      }
    };
  }

  // ---- Boot ----
  // ── "Report a problem with this profile" ──────────────────────────────────
  function updateHiddenWorksNote(){
    var list = $("publicationsList");
    if (!list) return;
    var note = $("hiddenWorksNote");
    if (!hiddenWorksCount) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement("p");
      note.id = "hiddenWorksNote";
      note.className = "muted";
      note.style.cssText = "font-size:.8rem;margin:.2rem 0 .6rem;";
      list.parentNode.insertBefore(note, list);
    }
    note.textContent = hiddenWorksCount + " work" + (hiddenWorksCount === 1 ? " is" : "s are")
      + " hidden here because " + (hiddenWorksCount === 1 ? "it was" : "they were")
      + " reported as not by this author (corrected on ScienceEcosystem).";
  }

  function wireReportProblem(author){
    var btn = $("reportProblemBtn");
    if (!btn) return;
    btn.style.display = "";
    btn.onclick = function(){ openReportDialog(author); };
  }

  function openReportDialog(author){
    var existing = $("reportDialog");
    if (existing) existing.remove();
    var name = author.display_name || "this author";
    var wrap = document.createElement("div");
    wrap.id = "reportDialog";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "Report a problem with this profile");
    wrap.style.cssText = "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:1rem;";

    if (!isAuthed) {
      wrap.innerHTML = '<div style="background:#fff;border-radius:10px;padding:1.2rem 1.4rem;max-width:420px;">'
        + '<h2 style="margin:0 0 .5rem;font-size:1.05rem;">Report a problem</h2>'
        + '<p style="margin:0 0 1rem;font-size:.9rem;">Sign in to report wrongly attributed papers or duplicate profiles — this keeps reports accountable and spam-free.</p>'
        + '<div style="display:flex;gap:.5rem;"><a class="btn btn-primary" href="/auth/orcid/login">Sign in with ORCID</a><button type="button" class="btn btn-secondary" data-close>Cancel</button></div></div>';
    } else {
      var works = accumulatedWorks.slice(0, 300);
      var worksHtml = works.length ? works.map(function(w){
        var tail = String(w.id || "").replace(/^https?:\/\/openalex\.org\//i, "");
        return '<label style="display:flex;gap:.45rem;align-items:flex-start;padding:.25rem 0;font-size:.82rem;border-bottom:1px solid #f1f5f9;">'
          + '<input type="checkbox" name="rpWork" value="' + escapeHtml(tail) + '" style="margin-top:.2rem;">'
          + '<span>' + escapeHtml(w.display_name || w.title || "Untitled") + ' <span class="muted">(' + escapeHtml(String(w.publication_year || "")) + ')</span></span></label>';
      }).join("") : '<p class="muted" style="font-size:.85rem;">No works loaded yet.</p>';
      wrap.innerHTML = '<div style="background:#fff;border-radius:10px;padding:1.2rem 1.4rem;width:min(640px,100%);max-height:90vh;overflow:auto;">'
        + '<h2 style="margin:0 0 .3rem;font-size:1.05rem;">Report a problem with ' + escapeHtml(name) + '\'s profile</h2>'
        + '<p class="muted" style="margin:0 0 .8rem;font-size:.8rem;">Profiles come from OpenAlex, whose automatic author matching sometimes gets it wrong. If this is your own profile, the fix applies right away; otherwise it\'s reviewed first.</p>'
        + '<fieldset style="border:none;padding:0;margin:0 0 .8rem;display:grid;gap:.35rem;font-size:.88rem;">'
        +   '<label><input type="radio" name="rpType" value="wrong_works" checked> Some papers aren\'t by this person</label>'
        +   '<label><input type="radio" name="rpType" value="duplicate"> This person has another (duplicate) profile</label>'
        +   '<label><input type="radio" name="rpType" value="other"> Something else (name, affiliation, …)</label>'
        + '</fieldset>'
        + '<div data-pane="wrong_works"><input class="input" id="rpFilter" placeholder="Filter papers…" style="width:100%;margin-bottom:.4rem;"><div id="rpWorks" style="max-height:38vh;overflow:auto;border:1px solid #e2e8f0;border-radius:6px;padding:.2rem .5rem;">' + worksHtml + '</div></div>'
        + '<div data-pane="duplicate" hidden><label style="font-size:.85rem;">The other profile — OpenAlex link or author ID'
        +   '<input class="input" id="rpOther" placeholder="https://openalex.org/A5000000000 or A5000000000" style="width:100%;margin-top:.25rem;"></label>'
        +   '<p class="muted" style="font-size:.78rem;margin:.3rem 0 0;">Tip: search the person\'s name, open the other profile, and copy its address.</p></div>'
        + '<label style="display:block;margin-top:.8rem;font-size:.85rem;">Details <span class="muted" id="rpNoteHint">(optional)</span>'
        +   '<textarea class="input" id="rpNote" rows="3" maxlength="2000" style="width:100%;margin-top:.25rem;"></textarea></label>'
        + '<div style="display:flex;gap:.5rem;align-items:center;margin-top:.9rem;flex-wrap:wrap;">'
        +   '<button type="button" class="btn btn-primary" id="rpSubmit">Send report</button>'
        +   '<button type="button" class="btn btn-secondary" data-close>Cancel</button>'
        +   '<span id="rpMsg" style="font-size:.85rem;"></span></div></div>';
    }
    document.body.appendChild(wrap);

    function close(){ wrap.remove(); document.removeEventListener("keydown", onKey); btnFocus(); }
    function btnFocus(){ var b = $("reportProblemBtn"); if (b) b.focus(); }
    function onKey(e){ if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    wrap.addEventListener("click", function(e){ if (e.target === wrap || e.target.hasAttribute("data-close")) close(); });
    var firstInput = wrap.querySelector("input, a, button");
    if (firstInput) firstInput.focus();
    if (!isAuthed) return;

    function currentType(){ var r = wrap.querySelector('input[name="rpType"]:checked'); return r ? r.value : "wrong_works"; }
    wrap.querySelectorAll('input[name="rpType"]').forEach(function(r){
      r.addEventListener("change", function(){
        var t = currentType();
        wrap.querySelectorAll("[data-pane]").forEach(function(p){ p.hidden = p.getAttribute("data-pane") !== t; });
        $("rpNoteHint").textContent = t === "other" ? "(required)" : "(optional)";
      });
    });
    var filter = $("rpFilter");
    if (filter) filter.addEventListener("input", function(){
      var q = filter.value.trim().toLowerCase();
      wrap.querySelectorAll("#rpWorks label").forEach(function(l){ l.style.display = !q || l.textContent.toLowerCase().indexOf(q) !== -1 ? "" : "none"; });
    });

    $("rpSubmit").addEventListener("click", async function(){
      var msg = $("rpMsg"), submit = $("rpSubmit");
      var type = currentType();
      var body = { author_id: authorTail, report_type: type, note: $("rpNote").value.trim() };
      if (type === "wrong_works") body.work_ids = Array.prototype.map.call(wrap.querySelectorAll('input[name="rpWork"]:checked'), function(c){ return c.value; });
      if (type === "duplicate") body.other_author_id = $("rpOther").value.trim();
      submit.disabled = true; msg.style.color = ""; msg.textContent = "Sending…";
      try {
        var r = await fetch("/api/author-reports", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        var d = await r.json().catch(function(){ return {}; });
        if (!r.ok) throw new Error(d.error || ("Error " + r.status));
        msg.style.color = "#15803d";
        if (d.applied) {
          msg.textContent = "Fixed on your profile — reloading…";
          setTimeout(function(){ location.reload(); }, 900);
        } else {
          msg.textContent = "Thanks — sent for review.";
          setTimeout(close, 1800);
        }
      } catch (e) {
        submit.disabled = false; msg.style.color = "#b91c1c"; msg.textContent = e.message;
      }
    });
  }

  async function boot(authorIdParam, opts){
    opts = opts || {};
    try{
      // Auth + follows
      try{
        // fetch() only rejects on network-level failure, not on a 401 HTTP
        // response — must check .ok explicitly or a signed-out visitor gets
        // treated as signed in (caught live while building the analogous
        // journal-follow feature in scripts/journal.js, which copied this
        // exact pattern — same bug existed here too).
        var meRes = await fetch("/api/me", { credentials: "include" });
        if (!meRes.ok) throw new Error("not signed in");
        isAuthed = true;
        try{
          var fl = await fetch("/api/follows", { credentials: "include" });
          if (fl.ok){
            var list = await fl.json();
            serverFollows = Array.isArray(list) ? list.map(function(f){ return ({ id: f.author_id || f.id, name: f.name || f.author_id }); }) : [];
          }
        }catch(_){}
      }catch(_){ isAuthed = false; serverFollows = []; }

      var id = normalizeAuthorId(authorIdParam || getParam("id"));
      var authorId = id || "A1969205033";
      authorTail = authorId.replace(/^https?:\/\/openalex\.org\//i,"");

      var author = await getJSON(API + "/authors/" + encodeURIComponent(authorTail));

      // ── Overlay SE user data (bio, affiliations, external links, ownership controls) ──
      var seUser = opts.seUser || _seUser || null;
      var isOwner = !!(opts.enhanced);

      // SEO: static HTML ships the same generic title/description on every
      // profile page — replace with this researcher's own now that we have
      // real data, so individual profiles are distinguishable to Google.
      try {
        var seoName = author.display_name || "Researcher";
        var seoAff = get(author,"last_known_institution.display_name",null) || get(author,"last_known_institutions.0.display_name",null);
        var seoWorks = get(author,"works_count",null);
        var seoCites = get(author,"cited_by_count",null);
        var seoDescParts = [];
        if (seoAff) seoDescParts.push(seoAff);
        if (seoWorks != null) seoDescParts.push(seoWorks.toLocaleString() + " publications");
        if (seoCites != null) seoDescParts.push(seoCites.toLocaleString() + " citations");
        var seoDesc = seoDescParts.length
          ? (seoName + " — " + seoDescParts.join(" · ") + " on ScienceEcosystem.")
          : "Researcher profile on ScienceEcosystem with publications, topics, metrics, trends, and affiliations.";
        var seoCanonical = "https://scienceecosystem.org/profile.html?id=" + encodeURIComponent(authorTail);
        var seoOrcid = get(author,"ids.orcid",null);
        var seoJsonLd = {
          "@context": "https://schema.org",
          "@type": "Person",
          "name": seoName,
          "url": seoCanonical
        };
        if (seoAff) seoJsonLd.affiliation = { "@type":"Organization", "name": seoAff };
        if (seoOrcid) seoJsonLd.sameAs = seoOrcid;
        if (window.SE && SE.components && typeof SE.components.setPageMeta === "function") {
          SE.components.setPageMeta({ title: seoName + " | ScienceEcosystem", description: seoDesc, canonical: seoCanonical, jsonLd: seoJsonLd });
        }
      } catch(e) { /* SEO metadata is additive — never let it block the real page render */ }

      renderAuthorHeader(author, seUser);

      // Bio: prefer user-written bio, fall back to auto-summary
      if (seUser && seUser.bio) {
        var bioSec = $("profileBio"), bioTxt = $("profileBioText");
        if (bioSec && bioTxt) { bioTxt.textContent = seUser.bio; bioSec.style.display = ""; }
        var aiBox = $("aiBio"); if (aiBox) aiBox.style.display = "none";
      } else {
        var aiBox2 = $("aiBio"); if (aiBox2) aiBox2.style.display = "";
      }

      // Affiliations: SE-saved affiliations always override OpenAlex guesses
      if (seUser && seUser.affiliations && seUser.affiliations.length > 0) {
        var affNode = $("profileAffiliation");
        if (affNode) affNode.innerHTML = seUser.affiliations.map(function(a){ return escapeHtml(a); }).join(' &nbsp;·&nbsp; ');
      } else if (seUser && seUser.affiliation) {
        var affNode2 = $("profileAffiliation");
        if (affNode2) affNode2.textContent = seUser.affiliation;
      }

      // Keywords from SE always take priority over OpenAlex auto-assigned concepts
      if (seUser && seUser.keywords && seUser.keywords.length) {
        var tc = $("tagsContainer");
        if (tc) {
          renderKeywordsWithLinks(seUser.keywords, tc);
        }
      }

      // External profile links
      renderExternalLinks(seUser);

      // Owner controls
      var followBtn = $("followAuthorBtn");
      var editBtn   = $("editProfileBtn");
      if (isOwner) {
        if (followBtn) followBtn.style.display = "none";
        if (editBtn) { editBtn.style.display = "inline-flex"; editBtn.onclick = function(){ location.href = "settings-profile.html"; }; }
        setupCvExport(author.display_name);
        setupBibtexExport(author.display_name);
      } else {
        if (editBtn) editBtn.style.display = "none";
        wireFollowButton(author);
      }

      // Page title
      if (author.display_name) document.title = author.display_name + " | ScienceEcosystem";

      wireReportProblem(author);

      // ── Approved corrections from "Report a problem" (author_profile_overrides):
      // works reported as not by this person are hidden, and reported
      // duplicate profiles are merged in through the same path as claimed IDs.
      var overrides = { excluded_work_ids: [], merged_author_ids: [] };
      try {
        var ovRes = await fetch("/api/author-overrides/" + encodeURIComponent(authorTail));
        if (ovRes.ok) overrides = await ovRes.json();
      } catch(_) {}
      excludedWorkTails = Object.create(null);
      hiddenWorksCount = 0;
      (overrides.excluded_work_ids || []).forEach(function(w){ excludedWorkTails[w] = true; });
      var baseIds = (opts.allAuthorIds && opts.allAuthorIds.length) ? opts.allAuthorIds.slice() : [authorTail];
      (overrides.merged_author_ids || []).forEach(function(a){
        var have = baseIds.some(function(b){ return String(b).replace(/^https?:\/\/openalex\.org\//i,'').toUpperCase() === a; });
        if (!have) baseIds.push(a);
      });

      // ── Merged works: if multiple OpenAlex IDs, override the works URL ─────────
      var allIds = baseIds.length > 1 ? baseIds : null;
      suggestSplitProfiles(author, baseIds);
      if (allIds) {
        // Store all tails so processWorksForSidebar can match any claimed ID
        allIds.forEach(function(id) {
          var t = String(id).replace(/^https?:\/\/openalex\.org\//i,'');
          authorTails[t] = true;
        });

        var idFilter = allIds.map(function(id){
          return id.indexOf("http") === 0 ? id : ("https://openalex.org/" + id);
        }).join("|");
        var mergedWorksUrl = API + "/works?filter=author.id:" + encodeURIComponent(idFilter)
          + "&sort=cited_by_count:desc&per_page=50";
        worksApiBaseUrl = mergedWorksUrl;
        currentPage = 1;
        accumulatedWorks = [];
        if ($("publicationsList")) $("publicationsList").innerHTML = '<p class="muted">Loading publications…</p>';
        await fetchWorksPage(currentPage, true);
        if ($("totalWorks")) $("totalWorks").textContent = (totalWorksCount || accumulatedWorks.length).toLocaleString();

        // Fetch citations-per-year from all author records and sum
        var citeCounts = Object.create(null);
        await Promise.all(allIds.map(async function(id) {
          var t = String(id).replace(/^https?:\/\/openalex\.org\//i,'');
          try {
            var a2 = await getJSON(API + "/authors/" + encodeURIComponent(t));
            (a2.counts_by_year || []).forEach(function(row) {
              if (!citeCounts[row.year]) citeCounts[row.year] = { year: row.year, works_count: 0, cited_by_count: 0 };
              citeCounts[row.year].cited_by_count += (row.cited_by_count || 0);
            });
          } catch(_) {}
        }));

        // Override works_count using deduplicated accumulatedWorks (correct count)
        accumulatedWorks.forEach(function(w) {
          var yr = w.publication_year;
          if (!yr) return;
          if (!citeCounts[yr]) citeCounts[yr] = { year: yr, works_count: 0, cited_by_count: 0 };
          citeCounts[yr].works_count += 1;
        });

        var fakeAuthor = { counts_by_year: Object.values(citeCounts).sort(function(a,b){ return a.year-b.year; }) };
        renderTrendCharts(fakeAuthor);

        // Update stats and auto-bio with merged totals
        var mergedCites = Object.values(citeCounts).reduce(function(s, r){ return s + (r.cited_by_count || 0); }, 0);
        var mergedWorks = accumulatedWorks.length;
        if ($("totalCitations")) $("totalCitations").textContent = mergedCites.toLocaleString();
        if ($("aiBio") && $("aiBio").textContent) {
          var bioEl = $("aiBio");
          bioEl.textContent = bioEl.textContent
            .replace(/They have \d[\d,]* works?/, "They have " + mergedWorks.toLocaleString() + " " + (mergedWorks === 1 ? "work" : "works"))
            .replace(/\d[\d,]* citations/, mergedCites.toLocaleString() + " citations");
        }
      } else {
        renderTrendCharts(author);
        await loadWorks(author);
      }

      // Semantic Scholar citation augmentation (non-blocking)
      var s2Url = opts.seUser && opts.seUser.semantic_scholar_url;
      if (s2Url) {
        var s2IdMatch = String(s2Url).match(/\/(\d+)\s*$/);
        if (s2IdMatch) {
          (async function(s2Id) {
            try {
              var r = await fetch("https://api.semanticscholar.org/graph/v1/author/" + encodeURIComponent(s2Id) + "?fields=citationCount");
              if (!r.ok) return;
              var d = await r.json();
              var s2Cites = d.citationCount || 0;
              if (!s2Cites) return;
              var curEl = $("totalCitations");
              var curVal = curEl ? parseInt((curEl.textContent || "").replace(/,/g, ""), 10) : 0;
              if (s2Cites > curVal) {
                if (curEl) curEl.textContent = s2Cites.toLocaleString();
                var bioEl = $("aiBio");
                if (bioEl) bioEl.textContent = bioEl.textContent.replace(/\d[\d,]* citations/, s2Cites.toLocaleString() + " citations");
              }
            } catch(_) {}
          })(s2IdMatch[1]);
        }
      }

      // Open Science Portfolio (computed after works load)
      renderOpenSciencePortfolio(accumulatedWorks);

      // Who cited me — only show on own profile, fire-and-forget
      if (opts && opts.enhanced) {
        loadWhoCitedMe(accumulatedWorks);
        setupBulkAddToLibrary(accumulatedWorks);
      }

      var sortSel = $("pubSort");
      var orderSel = $("orderSort");
      if (sortSel) {
        sortSel.value = currentSort;
        sortSel.addEventListener("change", async function(){
          currentSort = this.value === "citations" ? "citations" : "date";
          currentPage = 1; accumulatedWorks = [];
          await fetchWorksPage(currentPage, true);
          renderOpenSciencePortfolio(accumulatedWorks);
        });
      }
      if (orderSel){
        orderSel.value = currentOrder;
        orderSel.addEventListener("change", async function(){
          currentOrder = (this.value === "asc" ? "asc" : "desc");
          currentPage = 1; accumulatedWorks = [];
          await fetchWorksPage(currentPage, true);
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
            currentPage = 1; accumulatedWorks = [];
            await fetchWorksPage(currentPage, true);
            renderOpenSciencePortfolio(accumulatedWorks);
          }, 400);
        });
      }
      if (yearMinInput){
        yearMinInput.addEventListener("change", async function(){
          currentYearMin = this.value.trim();
          currentPage = 1; accumulatedWorks = [];
          await fetchWorksPage(currentPage, true);
          renderOpenSciencePortfolio(accumulatedWorks);
        });
      }
      if (yearMaxInput){
        yearMaxInput.addEventListener("change", async function(){
          currentYearMax = this.value.trim();
          currentPage = 1; accumulatedWorks = [];
          await fetchWorksPage(currentPage, true);
          renderOpenSciencePortfolio(accumulatedWorks);
        });
      }

    }catch(e){
      hardError(e.message || String(e));
      console.error(e);
      var wrap = $("trendCharts");
      if (wrap) wrap.innerHTML = '<p class="muted">Could not load trends.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", initProfilePage);
})();
