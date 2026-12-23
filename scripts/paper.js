// scripts/paper.js
(function () {
  if (!document.body || document.body.dataset.page !== "paper") return;

  // ---------- Constants ----------
  // Routed through our own server (not api.openalex.org directly) so the
  // OpenAlex API key stays server-side instead of shipping to the browser.
  // Absolute via location.origin — new URL(u, API) below needs API itself
  // to be a valid absolute base, a bare relative path won't parse.
  var API = location.origin + "/api/openalex";
  var MAILTO = "info@scienceecosystem.org";

  var OPEN_PEER_REVIEW_JOURNALS = [
    "eLife","F1000Research","PeerJ","Royal Society Open Science","BMJ","BMC","Nature Communications","PLOS ONE","PLOS Biology"
  ];
  var PREPRINT_VENUES = [
    "arXiv","bioRxiv","medRxiv","ChemRxiv","SSRN","OSF Preprints","PsyArXiv","EarthArXiv","Research Square"
  ];

  // ---------- Globals ----------
  var __CURRENT_PAPER__ = null;
  var __HEADER_HTML_SNAPSHOT__ = null;
  var __SUPP_LINKS__ = [];
  window.__GRAPH_CTX__ = { main: null, cited: [], citing: [] };
  var __HEADER_OBSERVER__ = null;

  // ---------- Helpers ----------
  function $(id){ return document.getElementById(id); }
  function getParam(name){ return new URLSearchParams(location.search).get(name); }
  // href from outside data: http(s) only, escaped.
  function safeHref(u){ u = String(u || ""); return /^https?:\/\//i.test(u) ? escapeHtml(u) : "#"; }
  function escapeHtml(str){
    str = (str==null?"":String(str));
    return str.replace(/[&<>'"]/g, function(c){
      return ({ "&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;","\"":"&quot;"})[c];
    });
  }
  function get(obj, path, fb){
    try{ var p=path.split("."), cur=obj; for(var i=0;i<p.length;i++){ if(cur==null) return fb; cur=cur[p[i]]; } return cur==null?fb:cur; }
    catch(e){ return fb; }
  }
  function idTailFrom(anyId){ return anyId ? String(anyId).replace(/^https?:\/\/openalex\.org\//i,"") : ""; }

  function addMailto(u){
    var url = new URL(u, API);
    if (!url.searchParams.get("mailto")) url.searchParams.set("mailto", MAILTO);
    return url.toString();
  }

  async function getJSON(url){
    var withMt = url.indexOf(API) === 0 ? addMailto(url) : url;
    for (var attempt = 1; attempt <= 4; attempt++){
      try {
        var res = await fetch(withMt, { headers: { "Accept": "application/json" } });
        if (res.status === 429){
          // One short retry: a burst limit clears in a second; a used-up
          // daily budget doesn't, and waiting held up the whole page.
          if (attempt >= 2) throw new Error("429 Too Many Requests");
          await new Promise(r=>setTimeout(r, 1200));
          continue;
        }
        if (res.status === 401 && attempt < 4){
          await new Promise(r=>setTimeout(r, 600*attempt));
          continue;
        }
        if (!res.ok) throw new Error(res.status + " " + res.statusText);
        return await res.json();
      } catch (e) {
        if (attempt === 4) throw e;
        await new Promise(r=>setTimeout(r, 350*attempt));
      }
    }
    throw new Error("Unreachable");
  }

  function normalizePaperId(raw){
    if (!raw) return "";
    var s = raw;
    try { s = decodeURIComponent(s); } catch(e){}
    s = s.trim();
    if (s.indexOf("/") !== -1 && s.indexOf("openalex.org/") !== -1) s = s.split("/").filter(Boolean).pop();
    var doiMatch = s.match(/10\.\d{4,9}\/\S+/i);
    if (doiMatch) {
      var doi = doiMatch[0].replace(/[">)\]]+$/g, "");
      return "doi:" + doi;
    }
    if (/^doi:/i.test(s)) return s;
    if (/^10\.\d{4,9}\/\S+/i.test(s)) return "doi:" + s;
    return s;
  }
  function normalizeDOI(input){
    if (!input) return "";
    var x = String(input).trim();
    x = x.replace(/^https?:\/\/(dx\.)?doi\.org\//i,"");
    x = x.replace(/^doi:/i,"");
    x = x.replace(/_\d+(\.[a-z0-9]+)$/i, "$1");
    return x;
  }
  function doiFromWork(p){
    var doiRaw = p.doi || get(p,"ids.doi",null);
    if (!doiRaw) return null;
    return String(doiRaw).replace(/^doi:/i,"");
  }
  function pmcidFromWork(p){
    var raw = get(p,"ids.pmcid",null) || "";
    if (!raw) return null;
    var m = String(raw).match(/PMC\d+/i);
    return m ? m[0].toUpperCase() : null;
  }
  function getOpenAccessPdf(p){
    var direct = get(p,"best_oa_location.pdf_url",null)
      || get(p,"best_oa_location.url_for_pdf",null)
      || get(p,"primary_location.pdf_url",null)
      || get(p,"primary_location.url_for_pdf",null);
    if (direct) return direct;
    // Search all locations for a pdf_url
    var locs = Array.isArray(p.locations) ? p.locations : [];
    for (var i = 0; i < locs.length; i++) {
      var u = locs[i].pdf_url || locs[i].url_for_pdf || null;
      if (u) return u;
    }
    // oa_url might be a direct PDF link for some publishers
    var oaUrl = get(p,"open_access.oa_url",null);
    if (oaUrl && /\.pdf(\?|$)/i.test(oaUrl)) return oaUrl;
    return null;
  }
  function setSupplementaryLinks(list){
    __SUPP_LINKS__ = Array.isArray(list) ? list : [];
  }

  async function fetchOaResolver(doi, openalexId){
    if (!doi && !openalexId) return null;
    var qs = [];
    if (doi) qs.push("doi=" + encodeURIComponent(doi));
    if (openalexId) qs.push("openalex_id=" + encodeURIComponent(openalexId));
    var controller = new AbortController();
    var t = setTimeout(function(){ controller.abort(); }, 5000);
    try{
      var res = await fetch("/api/paper/oa?" + qs.join("&"), { signal: controller.signal });
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      return await res.json();
    }catch(e){
      return null;
    }finally{
      clearTimeout(t);
    }
  }

  function addOaResolverToHeader(p, oa){
    if (!oa) return;
    var header = $("paperHeaderMain");
    if (!header) return;
    var chipsWrap = header.querySelector(".chips");
    if (!chipsWrap) return;

    if (oa.best_pdf_url && !chipsWrap.querySelector('[data-src="oa-resolver"]')){
      var idTail = idTailFrom(p.id);
      var pdfHref = idTail
        ? ("/pdf-viewer.html?id=" + encodeURIComponent(idTail) + "&pdf=" + encodeURIComponent(oa.best_pdf_url))
        : oa.best_pdf_url;
      var a = document.createElement("a");
      a.className = "badge badge-oa";
      a.href = pdfHref;
      a.target = "_blank";
      a.rel = "noopener";
      a.setAttribute("data-src","oa-resolver");
      a.textContent = "PDF (Open Access)";
      chipsWrap.prepend(a);
    }

    if (Array.isArray(oa.sources) && oa.sources.length && !chipsWrap.querySelector(".oa-sources")){
      var details = document.createElement("details");
      details.className = "oa-sources";
      details.style.display = "inline-block";
      details.style.marginLeft = ".35rem";
      var summary = document.createElement("summary");
      summary.className = "badge badge-neutral";
      summary.textContent = "Sources";
      var menu = document.createElement("div");
      menu.style.marginTop = ".35rem";
      menu.style.padding = ".35rem .5rem";
      menu.style.border = "1px solid #e5e7eb";
      menu.style.borderRadius = "8px";
      menu.style.background = "#fff";
      menu.style.boxShadow = "0 8px 18px rgba(0,0,0,.12)";
      var links = oa.sources.map(function(s){
        var href = s.pdf_url || s.landing_url || "";
        if (!href) return "";
        return '<a href="'+escapeHtml(href)+'" target="_blank" rel="noopener">'+escapeHtml(s.source || "Source")+'</a>';
      }).filter(Boolean).join(" · ");
      menu.innerHTML = links || '<span class="muted">No sources found.</span>';
      details.appendChild(summary);
      details.appendChild(menu);
      chipsWrap.appendChild(details);
    }
  }

  // ---------- Fetchers ----------
  async function fetchPaperData(paperId){
    var id = normalizePaperId(paperId);
    if (!id) throw new Error("Missing paper id");
    try {
      return await getJSON(API + "/works/" + encodeURIComponent(id));
    } catch (e) {
      console.warn("OpenAlex work fetch failed:", e);
      throw e;
    }
  }
  async function fetchSourceFromPaper(p){
    var srcId = get(p, "host_venue.id", null) || get(p, "primary_location.source.id", null);
    if (!srcId) return null;
    var tail = srcId.split("/").pop();
    try { return await getJSON(API + "/sources/" + encodeURIComponent(tail)); } catch(e){ return null; }
  }
  async function fetchCitedPapers(refs){
    if (!Array.isArray(refs) || !refs.length) return [];
    var ids = refs.slice(0, 200).map(function(id){
      var tail = id.split("/").pop();
      return "https://openalex.org/" + tail;
    }).join("|");
    var url = API + "/works?filter=ids.openalex:" + encodeURIComponent(ids) + "&per_page=200";
    try {
      var data = await getJSON(url);
      return Array.isArray(data.results) ? data.results : [];
    } catch (e) {
      console.warn("OpenAlex cited works fetch failed:", e);
      return [];
    }
  }
  async function fetchCitingPapers(paperOpenAlexIdOrUrl){
    var s = String(paperOpenAlexIdOrUrl || "");
    var idTail = s.replace(/^https?:\/\/openalex\.org\//i, "");
    if (!idTail || !/^W\d+$/i.test(idTail)) return [];
    var url = API + "/works?filter=cites:" + encodeURIComponent(idTail) + "&per_page=200&sort=cited_by_count:desc";
    try {
      var data = await getJSON(url);
      return Array.isArray(data.results) ? data.results : [];
    } catch (e) {
      console.warn("OpenAlex citing works fetch failed:", e);
      return [];
    }
  }

  // ---------- Research Objects ----------
  async function fetchCrossrefRelations(doi){
    if (!doi) return [];
    try{
      var data = await getJSON("https://api.crossref.org/works/" + encodeURIComponent(doi));
      var rel = get(data, "message.relation", {}) || {};
      var out = [];
      Object.keys(rel).forEach(function(k){
        var arr = Array.isArray(rel[k]) ? rel[k] : [];
        arr.forEach(function(r){
          var rid = r.DOI || r.id || "";
          var url = r.url || (rid ? ("https://doi.org/"+rid) : "");
          out.push({
            provenance: "Crossref",
            typeHint: k || "",
            title: rid || k || "Related item",
            doi: rid || "",
            url: url
          });
        });
      });
      return out;
    }catch(e){ return []; }
  }
  async function fetchDataCiteBacklinks(doi){
    doi = normalizeDOI(doi);
    if (!doi) return [];
    var q = 'relatedIdentifiers.identifier:"' + doi.replace(/"/g,'\\"') + '"';
    try{
      var data = await getJSON("https://api.datacite.org/works?query="+encodeURIComponent(q)+"&page[size]=200");
      var hits = Array.isArray(get(data,"data",[])) ? data.data : [];
      return hits.map(function(rec){
        var a = rec.attributes || {};
        var t = (Array.isArray(a.titles) && a.titles[0] && a.titles[0].title) ? a.titles[0].title : (a.title || "");
        var typeGen = (get(a,"types.resourceTypeGeneral","") || "").toLowerCase();
        var kind = typeGen.includes("software") ? "Software" : (typeGen.includes("dataset") ? "Dataset" : "Other");
        return {
          provenance: "DataCite",
          type: kind,
          title: t,
          doi: a.doi || "",
          url: a.url || (a.doi ? "https://doi.org/"+a.doi : ""),
          repository: (a.publisher || "")
        };
      });
    }catch(e){ return []; }
  }
  async function fetchZenodoBacklinks(doi){
    doi = normalizeDOI(doi);
    if (!doi) return [];
    try{
      var q1 = 'related.identifiers.identifier:"' + doi.replace(/"/g,'\\"') + '"';
      var a = await getJSON("https://zenodo.org/api/records/?q="+encodeURIComponent(q1)+"&size=200");
      var hits = Array.isArray(a.hits && a.hits.hits) ? a.hits.hits : [];
      if (!hits.length){
        var q2 = 'metadata.related_identifiers.identifier:"' + doi.replace(/"/g,'\\"') + '"';
        var b = await getJSON("https://zenodo.org/api/records/?q="+encodeURIComponent(q2)+"&size=200");
        hits = Array.isArray(b.hits && b.hits.hits) ? b.hits.hits : [];
      }
      return hits.map(function(h){
        var md = h.metadata || {};
        var typeGen = (get(md,"resource_type.type","") || "").toLowerCase();
        var kind = typeGen.includes("software") ? "Software" : (typeGen.includes("dataset") ? "Dataset" : "Other");
        var title = md.title || "";
        var doiZ = md.doi || (h.doi) || "";
        var urlZ = h.links && h.links.html ? h.links.html : (doiZ ? "https://doi.org/"+doiZ : "");
        return {
          provenance: "Zenodo",
          type: kind,
          title: title,
          doi: doiZ || "",
          url: urlZ,
          repository: "Zenodo",
          version: md.version || "",
          licence: (md.license && (md.license.id || md.license)) || ""
        };
      });
    }catch(e){ return []; }
  }
  var _pdfExtractCache = Object.create(null);
  async function fetchPdfData(pdfUrl){
    if (!pdfUrl) return { references: [], repoDois: [] };
    if (_pdfExtractCache[pdfUrl]) return _pdfExtractCache[pdfUrl];
    try{
      var resp = await fetch("/api/pdf/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pdfUrl: pdfUrl })
      });
      if (!resp.ok) return { references: [], repoDois: [] };
      var data = await resp.json();
      if (Array.isArray(data.supplementaryLinks)) setSupplementaryLinks(data.supplementaryLinks);
      var result = {
        references: (Array.isArray(data.references) ? data.references : []).filter(function(r){ return r && r.doi; }),
        repoDois: Array.isArray(data.repoDois) ? data.repoDois : []
      };
      _pdfExtractCache[pdfUrl] = result;
      return result;
    }catch(e){ return { references: [], repoDois: [] }; }
  }
  async function fetchPdfReferenceDois(pdfUrl){
    return (await fetchPdfData(pdfUrl)).references;
  }
  function isLikelyDataCodeRef(ref){
    var doi = String(ref?.doi || "").toLowerCase();
    var title = String(ref?.title || "").toLowerCase();
    var hostHints = ["zenodo","figshare","osf","dataverse","dryad"];
    if (hostHints.some(function(h){ return doi.includes(h) || title.includes(h); })) return true;
    if (title.includes("dataset") || title.includes("data set") || title.includes("data") || title.includes("source data")) return true;
    if (title.includes("code") || title.includes("software")) return true;
    return false;
  }
  function classifyRefType(ref){
    var title = String(ref?.title || "").toLowerCase();
    if (title.includes("code") || title.includes("software")) return "Software";
    if (title.includes("dataset") || title.includes("data set") || title.includes("data") || title.includes("source data")) return "Dataset";
    var doi = String(ref?.doi || "").toLowerCase();
    if (doi.includes("zenodo") || doi.includes("figshare") || doi.includes("dryad") || doi.includes("dataverse") || doi.includes("osf")) return "Dataset";
    return "Other";
  }
  function tokenize(s){
    return String(s||"").toLowerCase().replace(/[^a-z0-9\s]/g," ").split(/\s+/).filter(Boolean);
  }
  function jaccardTokens(a, b){
    var A = new Set(tokenize(a));
    var B = new Set(tokenize(b));
    var inter = 0; A.forEach(function(x){ if (B.has(x)) inter++; });
    var uni = A.size + B.size - inter;
    return uni ? inter/uni : 0;
  }
  var _DATA_REPO_DOMAINS = ["zenodo.org","figshare.com","osf.io","dryad","dataverse","pangaea.de","mendeley.com","codeocean.com"];
  var _CODE_REPO_DOMAINS = ["github.com","gitlab.com","bitbucket.org","sourceforge.net","codeocean.com"];

  // checkLivingPaperChip() matches on repository === "GitHub" specifically —
  // items harvested from /api/paper/artifacts already carry that field
  // (DataCite/Zenodo backlinks above), but items found by scraping the
  // publisher landing page or a PDF's body text never did, so a repo found
  // only that way could never surface the Living Version chip even when the
  // repo genuinely has one. Fills that gap for any of the recognized hosts.
  function repoNameFromUrl(url){
    var s = String(url||"").toLowerCase();
    if (s.includes("github.com")) return "GitHub";
    if (s.includes("gitlab.com")) return "GitLab";
    if (s.includes("bitbucket.org")) return "Bitbucket";
    if (s.includes("zenodo.org")) return "Zenodo";
    if (s.includes("figshare.com")) return "Figshare";
    if (s.includes("osf.io")) return "OSF";
    return "";
  }
  // owner/name of a GitHub link, also for deep links (…/tree/main/examples)
  var _GH_RESERVED = /^(orgs|sponsors|topics|marketplace|settings|features|about|collections|search|apps|login|users)$/i;
  function ghRepoFromUrl(url){
    var m = String(url||"").match(/^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[\/#?].*)?$/i);
    if (!m || _GH_RESERVED.test(m[1])) return "";
    return m[1] + "/" + m[2];
  }
  // One request per repo per page view, shared by the code chips and the
  // reproducibility score (/api/integrations/code: archive, Binder, files).
  var _codeInfo = Object.create(null);
  function codeInfo(repo){
    var k = String(repo).toLowerCase();
    if (!_codeInfo[k]) _codeInfo[k] = fetch("/api/integrations/code?repo=" + encodeURIComponent(repo))
      .then(function(r){ return r.ok ? r.json() : (r.status === 404 ? { missing: true } : null); })
      .catch(function(){ return null; });
    return _codeInfo[k];
  }

  // Calkit project summary (server reads calkit.yaml + the Calkit hub).
  var _calkitInfo = Object.create(null);
  function calkitInfo(repo){
    var k = String(repo).toLowerCase();
    if (!_calkitInfo[k]) _calkitInfo[k] = fetch("/api/integrations/calkit?repo=" + encodeURIComponent(repo))
      .then(function(r){ return r.ok ? r.json() : null; })
      .catch(function(){ return null; });
    return _calkitInfo[k];
  }
  function hasCalkit(files){ return !!(files && Array.isArray(files.env) && files.env.indexOf("calkit.yaml") >= 0); }
  function calkitSummaryLine(c){
    var bits = [];
    if (c.stages && c.stages.length) bits.push(c.stages.length + " pipeline step" + (c.stages.length === 1 ? "" : "s"));
    if (c.environments && c.environments.length) bits.push(c.environments.length + " environment" + (c.environments.length === 1 ? "" : "s"));
    var r = c.releases && c.releases[0];
    if (r) bits.push("released " + r.name + (r.publisher ? " on " + calkitPublisher(r.publisher) : ""));
    return bits.join(" · ");
  }
  function calkitPublisher(p){
    var m = { caltechdata:"CaltechDATA", zenodo:"Zenodo", figshare:"Figshare", osf:"OSF" };
    return m[String(p).toLowerCase()] || p;
  }
  var CALKIT_KIND = {
    "python-script":"Python script", "r-script":"R script", "julia-script":"Julia script", "matlab-script":"MATLAB script",
    "shell-script":"shell script", "shell-command":"shell command", "jupyter-notebook":"Jupyter notebook",
    "latex":"LaTeX document", "quarto":"Quarto document", "docker-command":"Docker command", "command":"command",
    "word-to-pdf":"Word → PDF", "map-paths":"copy files", "sbatch":"Slurm job"
  };
  function renderCalkitCard(c){
    var id = "calkitCard-" + c.repo.replace(/[^A-Za-z0-9_-]/g, "-");
    if (document.getElementById(id)) return;
    var block = $("objectsBlock");
    if (!block) return;
    var hub = c.hub;
    var statusLabel = hub && hub.status ? hub.status.replace(/-/g, " ") : "";
    var rel = c.releases || [];
    var latest = rel[0];
    var stagesHtml = (c.stages || []).map(function(st){
      return '<li><code>'+escapeHtml(st.name)+'</code> <span class="muted">'+escapeHtml(CALKIT_KIND[st.kind] || st.kind || "step") +
        (st.environment && st.environment !== "_system" ? ' in <em>'+escapeHtml(st.environment)+'</em>' : '') +
        (st.runs > 1 ? ' · runs '+st.runs+'×' : '')+'</span></li>';
    }).join("");
    var envHtml = (c.environments || []).map(function(e){
      return '<span class="badge badge-neutral" title="'+escapeHtml(e.image || e.kind || "")+'">'+escapeHtml(e.name)+' · '+escapeHtml(e.label)+'</span>';
    }).join(" ");
    var qHtml = (c.questions || []).map(function(q){
      return '<p class="calkit-q"><strong>Question:</strong> '+escapeHtml(q.question)+(q.answer ? '<br><strong>Answer:</strong> '+escapeHtml(q.answer) : '')+'</p>';
    }).join("");
    var counts = [];
    if (c.datasets) counts.push(c.datasets + " dataset" + (c.datasets === 1 ? "" : "s"));
    if (c.figures) counts.push(c.figures + " figure" + (c.figures === 1 ? "" : "s"));
    if (c.notebooks) counts.push(c.notebooks + " notebook" + (c.notebooks === 1 ? "" : "s"));
    if (c.overleaf) counts.push("synced with Overleaf");
    var html = '' +
      '<section class="calkit-card" id="'+id+'" aria-label="Calkit project">' +
        '<div class="calkit-head">' +
          '<span class="calkit-badge">Calkit project</span> ' +
          '<a href="'+escapeHtml(c.url)+'" target="_blank" rel="noopener"><code>'+escapeHtml(c.repo)+'</code></a>' +
          (hub ? ' · <a href="'+escapeHtml(hub.url)+'" target="_blank" rel="noopener">View on Calkit ↗</a>' : '') +
        '</div>' +
        (c.description ? '<p class="calkit-desc">'+escapeHtml(c.description)+'</p>' : '') +
        (statusLabel ? '<p class="calkit-status"><strong>Project status:</strong> '+escapeHtml(statusLabel.charAt(0).toUpperCase()+statusLabel.slice(1))+(hub.statusMessage ? ' — '+escapeHtml(hub.statusMessage) : '')+'</p>' : '') +
        (stagesHtml ? '<details class="calkit-pipeline"><summary><strong>Pipeline:</strong> '+c.stages.length+' step'+(c.stages.length === 1 ? '' : 's')+', from data to paper</summary><ol>'+stagesHtml+'</ol></details>' : '') +
        (envHtml ? '<p class="calkit-envs"><strong>Environments:</strong> '+envHtml+'</p>' : '') +
        (latest ? '<p class="calkit-release"><strong>Latest release:</strong> '+escapeHtml(latest.name) +
          (latest.date ? ' ('+escapeHtml(latest.date)+')' : '') +
          (latest.publisher ? ' on '+escapeHtml(calkitPublisher(latest.publisher)) : '') +
          (latest.doi ? ' · <a href="https://doi.org/'+escapeHtml(latest.doi)+'" target="_blank" rel="noopener">DOI '+escapeHtml(latest.doi)+'</a>' : '') +
          (c.releaseCount > 1 ? ' <span class="muted">· '+c.releaseCount+' releases in total</span>' : '') + '</p>' : '') +
        qHtml +
        (counts.length ? '<p class="muted calkit-counts">'+escapeHtml(counts.join(" · "))+'</p>' : '') +
        '<p class="calkit-run"><strong>To reproduce:</strong> <code>calkit clone '+escapeHtml(c.hub ? c.repo : c.url)+'</code>, then in its folder <code>calkit run</code> ' +
          '<a href="https://docs.calkit.org" target="_blank" rel="noopener">(Calkit docs ↗)</a></p>' +
        '<p class="muted calkit-note">From the project\'s <code>calkit.yaml</code>'+(hub ? ' and the Calkit hub' : '')+'. This is what the authors declare; ScienceEcosystem has not re-run it.</p>' +
      '</section>';
    var ul = block.querySelector("ul");
    if (ul) ul.insertAdjacentHTML("afterend", html); else block.insertAdjacentHTML("beforeend", html);
  }

  function classifyROKind(str){
    var s = String(str||"").toLowerCase();
    if (s.includes("software") || s.includes("code")) return "Software";
    if (s.includes("dataset") || s.includes("data")) return "Dataset";
    // Known data/code repositories → Dataset by default (covers Zenodo, Figshare, OSF, etc.)
    if (_DATA_REPO_DOMAINS.some(function(d){ return s.includes(d); })) return "Dataset";
    return "Other";
  }
  function uniqueByKey(arr, keyFn){
    var seen = Object.create(null), out = [];
    for (var i=0;i<arr.length;i++){
      var k = keyFn(arr[i]);
      if (!k || seen[k]) continue;
      seen[k] = true;
      out.push(arr[i]);
    }
    return out;
  }
  function uniqueNodes(nodes){
    var seen = new Set();
    var out = [];
    for (var i=0;i<nodes.length;i++){
      var id = String(nodes[i].id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(nodes[i]);
    }
    return out;
  }
  async function harvestAndFilterResearchObjects(paper){
    setSupplementaryLinks([]);
    var doi = normalizeDOI(paper.doi || get(paper,"ids.doi",""));
    var title = paper.display_name || paper.title || "";
    var openAlexId = paper.id || "";
    var authors = (get(paper, "authorships", []) || [])
      .slice(0, 3)
      .map(function(a){ return get(a, "author.display_name", ""); })
      .filter(Boolean)
      .join(", ");

    var all = [];
    if (doi || title) {
      try {
        var qs = [];
        if (doi) qs.push("doi="+encodeURIComponent(doi));
        if (title) qs.push("title="+encodeURIComponent(title));
        if (authors) qs.push("authors="+encodeURIComponent(authors));
        if (openAlexId) qs.push("id="+encodeURIComponent(openAlexId));
        // rv = resolver version: browsers may keep this answer an hour, so a
        // change in how research objects are found must change the URL too.
        qs.push("rv=4");
        var back = await fetch("/api/paper/artifacts?" + qs.join("&"));
        if (back.ok) {
          var arr = await back.json();
          if (Array.isArray(arr)) arr.forEach(function(x){ all.push(x); });
        }
      } catch(_) {}
    }

    // Publisher page scrape for code/data hosts (catches inline links)
    try {
      var landing = paper.primary_location?.landing_page_url || paper.open_access?.oa_url || null;
      var scrapeUrl = landing || (doi ? ("https://doi.org/" + encodeURIComponent(doi)) : null);
      if (scrapeUrl){
        var resp = await fetch(`/api/paper/links?${doi ? ("doi="+encodeURIComponent(doi)) : ("url="+encodeURIComponent(scrapeUrl))}`);
        if (resp.ok){
          var links = await resp.json();
          links.forEach(function(h){
            if (!h.url) return;
            var exists = all.some(function(x){ return x.url && String(x.url).toLowerCase() === String(h.url).toLowerCase(); });
            if (exists) return;
            all.push({
              provenance: h.provenance || "Publisher page",
              type: classifyROKind(h.url || ""),
              title: h.url,
              url: h.url,
              doi: "",
              repository: repoNameFromUrl(h.url),
              confidence: 50
            });
          });
        }
      }
    } catch(_) {}

    // If still empty or low confidence, scan PDF references for repository DOIs
    try {
      var pdfUrl = getOpenAccessPdf(paper) || get(paper, "best_oa_location.url_for_pdf", null) || get(paper, "primary_location.pdf_url", null);
      if (pdfUrl) {
        var pdfData = await fetchPdfData(pdfUrl);
        var repoPrefixes = ["10.5281","10.6084","10.17605","10.7910","10.26008"];

        // From reference list
        pdfData.references.forEach(function(ref){
          if (!ref || !ref.doi) return;
          if (!isLikelyDataCodeRef(ref)) return;
          var doiRef = String(ref.doi || "").replace(/^doi:/i, "");
          var prefix = doiRef.split("/")[0];
          if (!repoPrefixes.includes(prefix)) return;
          var exists = all.some(function(x){ return x.doi && String(x.doi).toLowerCase() === String(doiRef).toLowerCase(); });
          if (exists) return;
          all.push({
            provenance: "PDF References",
            type: classifyRefType(ref),
            title: ref.title || doiRef,
            doi: doiRef,
            url: "https://doi.org/" + doiRef,
            confidence: 75
          });
        });

        // From body text (data availability statements)
        pdfData.repoDois.forEach(function(item){
          if (!item || !item.doi) return;
          var doiRef = String(item.doi).replace(/^doi:/i, "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
          var exists = all.some(function(x){ return x.doi && String(x.doi).toLowerCase() === doiRef.toLowerCase(); });
          if (exists) return;
          var typeStr = doiRef.includes("zenodo") ? "Dataset"
                      : doiRef.includes("figshare") ? "Dataset"
                      : doiRef.split("/")[0] === "10.26008" ? "Dataset"
                      : "Dataset";
          all.push({
            provenance: "PDF Data Availability",
            type: typeStr,
            title: doiRef,
            doi: doiRef,
            url: "https://doi.org/" + doiRef,
            repository: repoNameFromUrl(doiRef.includes("zenodo") ? "zenodo.org" : ""),
            confidence: item.fromDataAvailability ? 85 : 70
          });
        });
      }
    } catch(_) {}

    var typeOrder = { Software: 0, Dataset: 1, Workflow: 2, Other: 3, Preprint: 4 };
    all.sort(function(a, b){
      var c = (b.confidence||0) - (a.confidence||0);
      if (c !== 0) return c;
      return (typeOrder[a.type] ?? 5) - (typeOrder[b.type] ?? 5);
    });

    return all;
  }

  // ---------- Header & Funding ----------
  function badge(href, text, className){
    if (!href) return "";
    return '<a class="badge ' + (className||"") + '" href="'+escapeHtml(href)+'" target="_blank" rel="noopener">'+escapeHtml(text)+'</a>';
  }
  function authorLinksList(authorships){
    if (!Array.isArray(authorships) || !authorships.length) return { allHtml:"Unknown authors", shortHtml:"Unknown authors", moreCount:0 };
    var out = [];
    for (var i=0;i<authorships.length;i++){
      var authorId = get(authorships[i],"author.id",null);
      var authorName = escapeHtml(get(authorships[i],"author.display_name","Unknown"));
      var authorIdTail = authorId ? authorId.split("/").pop() : null;
      var authorHtml = authorIdTail
        ? '<a href="profile.html?id='+encodeURIComponent(authorIdTail)+'" data-preview-type="author" data-preview-id="'+escapeHtml(authorIdTail)+'">'+authorName+'</a>'
        : authorName;

        
      var insts = Array.isArray(authorships[i].institutions) ? authorships[i].institutions : [];
      var instParts = [];
      for (var j=0;j<insts.length;j++){
        var instName = get(insts[j], "display_name", null);
        if (!instName) continue;
        var instId = get(insts[j], "id", null);
        var instTail = instId ? String(instId).replace(/^https?:\/\/openalex\.org\//i, "") : null;
        if (instTail) instParts.push('<a href="institute.html?id='+encodeURIComponent(instTail)+'" data-preview-type="institution" data-preview-id="'+escapeHtml(instTail)+'">'+escapeHtml(instName)+'</a>');
        else instParts.push(escapeHtml(instName));
      }

      var instHtml = instParts.length ? ' <span class="author-inst" style="color:#475569; font-size:.9em;">('+instParts.join(", ")+')</span>' : "";
      out.push('<span class="author-affiliation">'+authorHtml+instHtml+'</span>');
    }
    var short = out.slice(0,8);
    return { allHtml: out.join(" · "), shortHtml: short.join(" · "), moreCount: Math.max(0, out.length - short.length) };
  }
  function collectInstitutions(authorships){
    var map = Object.create(null), out = [];
    if (!Array.isArray(authorships)) return out;
    for (var i=0;i<authorships.length;i++){
      var insts = Array.isArray(authorships[i].institutions) ? authorships[i].institutions : [];
      for (var j=0;j<insts.length;j++){
        var nm = get(insts[j], "display_name", null);
        if (!nm) continue;
        var id = get(insts[j], "id", null);
        var tail = id ? String(id).replace(/^https?:\/\/openalex\.org\//i, "") : null;
        var key = tail || ("name:" + nm.toLowerCase());
        if (!map[key]){
          map[key] = true;
          out.push({ name: nm, idTail: tail });
        }
      }
    }
    return out;
  }
  function institutionsLinksHTML(authorships){
    var list = collectInstitutions(authorships);
    if (!list.length) return { shortHtml: "-", allHtml: "-", moreCount: 0 };
    function render(item){
      if (item.idTail) return '<a href="institute.html?id='+encodeURIComponent(item.idTail)+'" data-preview-type="institution" data-preview-id="'+escapeHtml(item.idTail)+'">'+escapeHtml(item.name)+'</a>';
      return escapeHtml(item.name);
    }
    var short = list.slice(0,8).map(render).join(", ");
    var full  = list.map(render).join(", ");
    return { shortHtml: short, allHtml: full, moreCount: Math.max(0, list.length - 8) };
  }
  function sourceTailFromPaper(p){
    var srcId = get(p, "host_venue.id", null) || get(p, "primary_location.source.id", null);
    return srcId ? idTailFrom(srcId) : "";
  }
  function isPreprintVenue(name, type){
    name = String(name || "").toLowerCase();
    type = String(type || "").toLowerCase();
    var alwaysPeerReviewed = [
      "nature communications",
      "nature",
      "science",
      "cell"
    ];
    for (var k=0;k<alwaysPeerReviewed.length;k++){
      if (name.includes(alwaysPeerReviewed[k])) return false;
    }
    if (type.includes("journal") || type.includes("conference") || type.includes("book")) return false;
    for (var i=0;i<PREPRINT_VENUES.length;i++){
      if (name.includes(PREPRINT_VENUES[i].toLowerCase())) return true;
    }
    if (type.includes("preprint")) return true;
    if (type.includes("repository")) {
      if (!name) return true;
      if (name.includes("preprint") || name.includes("repository") || name.includes("arxiv") || name.includes("rxiv")) return true;
    }
    return false;
  }
  function hasOpenPeerReview(journalName){
    var nm = String(journalName || "").toLowerCase();
    for (var i=0;i<OPEN_PEER_REVIEW_JOURNALS.length;i++){
      if (nm.includes(OPEN_PEER_REVIEW_JOURNALS[i].toLowerCase())) return true;
    }
    return false;
  }
  function buildFundingRow(p){
    var grants = Array.isArray(p.grants) ? p.grants : [];
    var funderNames = Array.isArray(p.funder_display_names) ? p.funder_display_names : [];
    var items = [];

    if (grants.length){
      for (var i=0;i<grants.length;i++){
        var g = grants[i];
        var fIdTail = g.funder ? idTailFrom(g.funder) : "";
        var name = g.funder_display_name || (fIdTail ? fIdTail : "Funder");
        var label = escapeHtml(name) + (g.award_id ? (" - " + escapeHtml(g.award_id)) : "");
        if (fIdTail) items.push('<a href="funders.html?id='+encodeURIComponent(fIdTail)+'">'+label+'</a>');
        else items.push(label);
      }
    } else if (funderNames.length){
      for (var j=0;j<funderNames.length;j++){
        items.push(escapeHtml(funderNames[j]));
      }
    }

    if (!items.length) return "";
    return '<p class="meta-row"><strong>Funding:</strong> <span class="wrap-text">'+ items.join(" · ") +'</span></p>';
  }

  // "Access via <your library>" — only for signed-in users with a library
  // proxy set (Settings → Library access), and only when there's no
  // open-access PDF anyway: the publisher link, routed through their
  // university login so their institution's subscription applies.
  function libraryAccessChipHtml(p){
    // Not needed when the publisher's own page is free (gold/hybrid/bronze/
    // diamond). "green" means the only free copy is in a repository and the
    // publisher page is still paywalled — the library link helps there.
    var oaStatus = String(get(p, "open_access.oa_status", "") || "").toLowerCase();
    if (!globalThis.SE_libraryLink || getOpenAccessPdf(p) || ["gold","hybrid","bronze","diamond"].indexOf(oaStatus) !== -1) return null;
    var doiRaw = p.doi || get(p,"ids.doi",null);
    if (!doiRaw) return null;
    var doiUrl = String(doiRaw).indexOf("http")===0 ? doiRaw : ("https://doi.org/" + String(doiRaw).replace(/^doi:/i,""));
    var link = globalThis.SE_libraryLink(doiUrl);
    if (!link) return null;
    return '<a id="libraryAccessChip" class="badge" href="'+escapeHtml(link)+'" target="_blank" rel="noopener" '
      + 'title="Opens the publisher page through your library\'s login, so your institution\'s subscription gives you the full text" '
      + 'style="background:#eff6ff;border-color:#bfdbfe;color:#1e40af;font-weight:600;">'+escapeHtml(globalThis.SE_libraryLabel())+' ↗</a>';
  }

  function buildHeaderMain(p){
    var title = p.display_name || "Untitled";
    var year  = (p.publication_year != null ? p.publication_year : "n.d.");
    var venue = get(p, "host_venue.display_name", null) || get(p, "primary_location.source.display_name", null) || "Unknown venue";
    var sourceTail = sourceTailFromPaper(p);
    var venueHtml = sourceTail
      ? '<a href="journal.html?id='+encodeURIComponent(sourceTail)+'" data-preview-type="journal" data-preview-id="'+escapeHtml(sourceTail)+'">'+escapeHtml(venue)+'</a>'
      : escapeHtml(venue);

    var doiRaw = p.doi || get(p,"ids.doi",null);
    var doiUrl = doiRaw ? (String(doiRaw).indexOf("http")===0 ? doiRaw : ("https://doi.org/" + String(doiRaw).replace(/^doi:/i,""))) : null;

    var oaPdf = getOpenAccessPdf(p);
    var idTail = idTailFrom(p.id);
    // Open in the SE PDF viewer (only if an open-access PDF URL exists)
    var pdfViewer = oaPdf ? ("/pdf-viewer.html?id=" + encodeURIComponent(idTail) + "&pdf=" + encodeURIComponent(oaPdf)) : null;

    // Three chips maximum, each with a distinct and clear destination:
    // 1. Publisher page  — doi.org → the journal/publisher website
    // 2. Read PDF        — SE viewer (only if an OA PDF is available)
    // 3. OpenAlex        — the raw data record (kept small/secondary)
    var chips = [
      badge(doiUrl,    "Publisher page"),
      badge(pdfViewer, "Read PDF", "badge-oa"),
      libraryAccessChipHtml(p),
      badge(p.id,      "OpenAlex"),
      // Populated async by checkLivingPaperChip() once a linked repo is
      // confirmed to actually publish an evidence.json — hidden until then.
      '<a id="livingPaperChip" class="badge" href="#" style="display:none;background:#fffbeb;border-color:#fde68a;color:#92400e;font-weight:600;" title="Full text with claims linked to the code and data that produced them">◆ Living version</a>',
      // Filled by checkVersionChip(): preprint ↔ published version
      '<a id="versionChip" class="badge version-chip" href="#" style="display:none;"></a>'
    ];

    var aList = authorLinksList(p.authorships);
    var affList = institutionsLinksHTML(p.authorships);
    var fundingRow = buildFundingRow(p);

    return ''
      + '<h1 class="paper-title">'+escapeHtml(title)+'</h1>'
      + '<p class="meta"><span class="muted">'+escapeHtml(String(year))+'</span> · <strong>Published in:</strong> '+venueHtml+'</p>'
      + '<p class="meta-row"><strong>Authors:</strong> '
        + '<span class="wrap-text" id="authorsShort">'+aList.shortHtml+(aList.moreCount?(' <button class="link-btn" id="authorsShowMore">Show more</button>'):'')+'</span>'
        + '<span class="wrap-text" id="authorsFull" style="display:none;">'+aList.allHtml+' <button class="link-btn" id="authorsShowLess">Show less</button></span>'
      + '</p>'
      + (fundingRow || "")
      + '<p class="chips">'+chips.filter(Boolean).join(" ")+'</p>';
  }

  // Reuses the research objects this page already fetched for the sidebar
  // (harvestAndFilterResearchObjects) instead of re-querying — just checks
  // whether the GitHub repo already found there also publishes an
  // evidence.json, i.e. is actually a living paper and not just "has code".
  async function checkLivingPaperChip(ros, bareDoi){
    var chip = $("livingPaperChip");
    if (!chip) return;
    var repoHit = (ros || []).find(function(r){ return r && r.repository === "GitHub" && r.url; });
    if (!repoHit) return;
    var m = String(repoHit.url).match(/github\.com\/([^\/]+)\/([^\/#?]+)/i);
    if (!m) return;
    var repo = m[1] + "/" + m[2];
    try{
      // /api/paper/living-evidence covers both a repo's own committed
      // evidence.json (author-published or CI-verified) and one
      // ScienceEcosystem generated itself by parsing the repo — see
      // server/living-paper-cache.js. A plain raw.githubusercontent.com
      // probe (the previous approach here) only ever caught the first case.
      var evRes = await fetch("/api/paper/living-evidence?repo=" + encodeURIComponent(repo));
      if (!evRes.ok) return;
      var data = await evRes.json();
      if (!data || !data.tier || data.tier === "none") return; // has a repo, but not a living paper — chip stays hidden
      chip.href = "living-paper.html?repo=" + encodeURIComponent(repo) + "&doi=" + encodeURIComponent(bareDoi || "");
      chip.style.display = "";
    } catch(_) { /* silent — chip just stays hidden */ }
  }

  function wireHeaderToggles(){
    var asMore = $("authorsShowMore"), asLess = $("authorsShowLess");
    if (asMore) asMore.onclick = function(){ $("authorsShort").style.display="none"; $("authorsFull").style.display="inline"; };
    if (asLess) asLess.onclick = function(){ $("authorsFull").style.display="none"; $("authorsShort").style.display="inline"; };
  }

  // ---------- Retraction check (CrossRef) ----------

  async function checkRetractionCrossRef(doi){
    if (!doi) return null;
    try {
      var clean = String(doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i,"").replace(/^doi:/i,"");
      var res = await fetch("https://api.crossref.org/works/" + encodeURIComponent(clean), {
        headers: { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" }
      });
      if (!res.ok) return null;
      var data = await res.json();
      var updates = (data && data.message && data.message["update-to"]) || [];
      var retraction = null;
      for (var i = 0; i < updates.length; i++) {
        if (updates[i].type === "retraction") { retraction = updates[i]; break; }
      }
      return retraction
        ? { retracted: true, date: (retraction.updated && retraction.updated["date-time"]) || null, doi: retraction.DOI || null }
        : { retracted: false };
    } catch (_) { return null; }
  }

  function renderRetractionBanner(info){
    var el = $("retractionBanner");
    if (!el || !info || !info.retracted) return;
    var dateStr = "";
    if (info.date) {
      try { dateStr = new Date(info.date).toLocaleDateString("en-US", { year:"numeric", month:"long" }); } catch(_){}
    }
    var noticeHtml = info.doi
      ? ' · <a href="https://doi.org/' + escapeHtml(info.doi) + '" target="_blank" rel="noopener" style="color:#fca5a5;">View retraction notice</a>'
      : "";
    el.innerHTML =
      '<div style="background:#7f1d1d;color:#fff;padding:.85rem 1.1rem;border-radius:8px;margin-bottom:1.25rem;display:flex;align-items:flex-start;gap:.85rem;">' +
        '<span style="font-size:1.75rem;flex-shrink:0;line-height:1;">⚠️</span>' +
        '<div>' +
          '<strong style="font-size:1.05rem;">RETRACTED</strong>' +
          (dateStr ? '<span style="margin-left:.6rem;opacity:.8;font-size:.9rem;">' + escapeHtml(dateStr) + '</span>' : '') +
          '<p style="margin:.3rem 0 0;font-size:.875rem;opacity:.9;line-height:1.5;">The authors or publisher have officially retracted this paper. Do not cite as valid research.' + noticeHtml + '</p>' +
        '</div>' +
      '</div>';
    el.hidden = false;
  }

  function buildActionsBar(p){
    var idTail = String(p.id||"").replace(/^https?:\/\/openalex\.org\//i,"");
    var doi = p.doi || get(p,"ids.doi",null) || "";
    var citeSpec = globalThis.SE?.cite ? globalThis.SE.cite.fromOpenAlex(p) : null;
    function attr(v){ return v ? escapeHtml(String(v)) : ""; }
    return ''
      + '<article class="paper-card header-card" data-paper-id="'+attr(idTail)+'" '+(doi ? 'data-doi="'+attr(String(doi).replace(/^doi:/i,""))+'"' : '')
      + ' data-cite-title="'+attr(p.display_name || "Untitled")+'"'
      + (citeSpec ? ' data-cite-spec="'+attr(JSON.stringify(citeSpec))+'"' : '') + '>'
        + '<div class="header-actions-inner">'
          + '<button class="btn btn-secondary btn-save" data-action="save-paper" aria-label="Add to Library">Add to Library</button>'
          + '<button class="btn btn-secondary btn-cite" data-action="open-cite" aria-haspopup="dialog" aria-expanded="false">Cite</button>'
        + '</div>'
      + '</article>';
  }
  async function fetchSemanticScholarCount(doi){
    if (!doi) return null;
    try {
      var clean = String(doi).replace(/^doi:/i,"").replace(/^https?:\/\/(dx\.)?doi\.org\//i,"");
      var res = await fetch(
        "https://api.semanticscholar.org/graph/v1/paper/DOI:" + clean + "?fields=citationCount",
        { headers: { "Accept": "application/json" } }
      );
      if (!res.ok) return null;
      var data = await res.json();
      return (typeof data.citationCount === "number") ? data.citationCount : null;
    } catch (_) { return null; }
  }

  function updateCitationStat(oaCount, ssCount){
    var best = Math.max(oaCount, ssCount != null ? ssCount : 0);
    var source = (ssCount != null && ssCount > oaCount) ? "Semantic Scholar" : "OpenAlex";
    var tooltip = "OpenAlex: " + oaCount
      + (ssCount != null ? " · Semantic Scholar: " + ssCount : "")
      + "\n(showing highest available count)";
    var el = $("statCitations");
    if (!el) return;
    el.title = tooltip;
    var valEl = $("statCitationsValue");
    if (valEl) valEl.textContent = String(best);
    var lblEl = $("statCitationsLabel");
    if (lblEl) lblEl.textContent = "Citations (" + source + ")";
  }

  function buildStatsHeader(p){
    var citedBy = get(p,'cited_by_count',0) || 0;
    var refCount = Array.isArray(p.referenced_works) ? p.referenced_works.length : 0;
    var pctMax = get(p,'cited_by_percentile_year.max', null);
    var pctDisplay = '-';
    if (pctMax != null) {
      if      (pctMax >= 99) pctDisplay = 'Top 1%';
      else if (pctMax >= 95) pctDisplay = 'Top 5%';
      else if (pctMax >= 90) pctDisplay = 'Top 10%';
      else if (pctMax >= 75) pctDisplay = 'Top 25%';
      else if (pctMax >= 50) pctDisplay = 'Top 50%';
      else                   pctDisplay = 'Bottom 50%';
    }
    function stat(label, value, title){
      var titleAttr = title ? (' title="'+escapeHtml(title)+'"') : '';
      return '<div class="stat"'+titleAttr+'><div class="stat-value">'+escapeHtml(String(value))+'</div><div class="stat-label">'+escapeHtml(label)+'</div></div>';
    }
    var doiForAltmetric = doiFromWork(p);
    var cleanDoiA = doiForAltmetric
      ? String(doiForAltmetric).replace(/^doi:/i,"").replace(/^https?:\/\/(dx\.)?doi\.org\//i,"")
      : null;
    var altmetricHtml = cleanDoiA
      ? '<div class="stat altmetric-stat" style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:.25rem;">'
          + '<div class="altmetric-embed" data-badge-type="donut" data-doi="'+escapeHtml(cleanDoiA)+'"></div>'
          + '<div class="stat-label">Altmetric</div>'
        + '</div>'
      : '';
    return '<div class="stat" id="statCitations" title="OpenAlex citation count (updating…)">'
         +   '<div class="stat-value" id="statCitationsValue">'+escapeHtml(String(citedBy))+'</div>'
         +   '<div class="stat-label" id="statCitationsLabel">Citations</div>'
         + '</div>'
         + stat('References used', refCount)
         + stat('Citation impact', pctDisplay, pctMax != null ? ('Top '+Math.max(1,100-pctMax)+'% most cited in its publication year (OpenAlex)') : 'No percentile data')
         + altmetricHtml;
  }

  // ---------- Journal & Quality (simplified + PubPeer/RW) ----------
  function renderJournalBlockSimple(p, source){
    var journalName = get(source, 'display_name', null) || get(p, 'host_venue.display_name', null) || get(p, 'primary_location.source.display_name', '-');
    var venueType  = get(source, 'type', get(p, 'primary_location.source.type', '-'));
    var sourceTail = source ? idTailFrom(source.id) : sourceTailFromPaper(p);
    var journalLinkHtml = sourceTail
      ? '<a href="journal.html?id='+encodeURIComponent(sourceTail)+'" data-preview-type="journal" data-preview-id="'+escapeHtml(sourceTail)+'">'+escapeHtml(journalName)+'</a>'
      : escapeHtml(journalName);

    var isPreprint = isPreprintVenue(journalName, venueType);
    var peerText = isPreprint ? "Preprint / repository (not peer reviewed)" :
      (hasOpenPeerReview(journalName) ? "Peer reviewed (open/transparent)" : "Peer reviewed");

    // Weighted quality score (0-100)
    var peerReviewScore = 0;
    if (peerText === "Peer reviewed" || peerText === "Peer reviewed (open/transparent)") peerReviewScore = 40;
    else if (peerText === "Editorial review only") peerReviewScore = 20;
    var seScore = globalThis.SE?.components?.computeJournalTrustIndex
      ? SE.components.computeJournalTrustIndex(source || {})
      : { total: 0, grade: "Unknown", color: "#94a3b8", openness: 0, recognition: 0, scale: 0, integrity: 0 };
    var journalRankScore = Math.round(seScore.total / 100 * 40);
    var openAccessScore = get(p, "open_access.is_oa", false) ? 20 : 0;
    var percent = peerReviewScore + journalRankScore + openAccessScore;

    var grade = "Poor", color = "#c0392b";
    if (percent >= 90) { grade = "Excellent"; color = "#15803d"; }
    else if (percent >= 70) { grade = "Good"; color = "#0284c7"; }
    else if (percent >= 50) { grade = "Fair"; color = "#a16207"; }
    else if (percent >= 30) { grade = "Limited"; color = "#b35a09"; }

    var doi = doiFromWork(p);
    var pubpeerHref = doi ? ("https://pubpeer.com/search?q=" + encodeURIComponent(doi)) : "";
    var rwHrefTitle = "https://retractionwatch.com/?s=" + encodeURIComponent(p.display_name || "");

    var checks = '';
    var ppsHref = "https://www.irit.fr/~Guillaume.Cabanac/problematic-paper-screener";
    checks += '<div class="panel light" style="margin-top:.5rem;">';
    checks += '<strong>Quality checks:</strong> ';
    if (pubpeerHref) checks += '<a href="'+escapeHtml(pubpeerHref)+'" target="_blank" rel="noopener">PubPeer</a>';
    else checks += '<span class="muted">PubPeer (no DOI)</span>';
    checks += ' · <a href="'+escapeHtml(rwHrefTitle)+'" target="_blank" rel="noopener">Retraction Watch</a>';
    checks += ' · <a href="'+escapeHtml(ppsHref)+'" target="_blank" rel="noopener" title="Check for tortured phrases and paper mill indicators">Paper Mill Screener</a>';
    checks += '</div>';

    // Build indicators
    var indicators = [];
    if (peerText === "Peer reviewed" || peerText === "Peer reviewed (open/transparent)") indicators.push({ icon: "✅ ", label: peerText, status: "yes" });
    else if (peerText === "Editorial review only") indicators.push({ icon: "~", label: "Editorial review only", status: "partial" });
    else indicators.push({ icon: "X", label: "Not peer reviewed", status: "no" });

    if (seScore.total >= 70) indicators.push({ icon: "✅ ", label: "Journal: " + seScore.grade + " (JTI " + seScore.total + "/100)", status: "yes" });
    else if (seScore.total >= 30) indicators.push({ icon: "~", label: "Journal: " + seScore.grade + " (JTI " + seScore.total + "/100)", status: "partial" });
    else indicators.push({ icon: "~", label: "Journal: " + seScore.grade + " (JTI " + seScore.total + "/100)", status: "partial" });

    if (get(p, "open_access.is_oa", false)) indicators.push({ icon: "✅ ", label: "Open access", status: "yes" });
    else indicators.push({ icon: "~", label: "Behind paywall", status: "partial" });

    var indicatorsHtml = indicators.map(function(ind, i){
      // indicators[0] is always the peer-review row (built above) — tagged so
      // loadCitationContexts() can turn it into a link to the real Crossref
      // review reports once/if that data comes back, without recomputing any
      // of the scoring logic above.
      var idAttr = i === 0 ? ' id="peerReviewIndicatorLabel"' : '';
      return '' +
        '<div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">' +
          statusMark(ind.status) +
          '<span'+idAttr+' style="flex:1; color:'+(ind.status === "yes" ? "#333" : "#6b7280")+';">'+escapeHtml(ind.label)+'</span>' +
        '</div>';
    }).join('');

    var seScoreBadge = globalThis.SE?.components?.journalTrustIndexBadgeHtml
      ? SE.components.journalTrustIndexBadgeHtml(seScore)
      : '';

    $("journalBlock").innerHTML =
      '<div class="repro-score" style="text-align:center; margin-bottom:1rem;">' +
        '<div style="font-size:3rem; font-weight:700; color:'+color+';">'+percent+'%</div>' +
        '<div style="font-size:1rem; font-weight:600; color:'+color+';">'+grade+'</div>' +
        '<div class="progress-bar" style="background:#eee; height:8px; border-radius:4px; margin-top:0.5rem; overflow:hidden;">' +
          '<div style="background:'+color+'; width:'+percent+'%; height:100%;"></div>' +
        '</div>' +
      '</div>' +
      '<div class="repro-checklist">' + indicatorsHtml + '</div>' +
      '<p style="margin-top:1rem; font-size:0.9rem; color:#666;"><strong>Journal:</strong> '+journalLinkHtml+' '+seScoreBadge+'</p>' +
      '<details style="margin-top:1rem;">' +
        '<summary style="cursor:pointer; color:#2e7f9f; font-size:0.9rem;">How is this calculated?</summary>' +
        '<p style="font-size:0.85rem; color:#666; margin-top:0.5rem; line-height:1.5;">' +
          'Publication quality combines three signals:<br>' +
          '• Peer review (40%) — whether the work is peer reviewed<br>' +
          '• Journal Trust Index (40%) — point at the JTI badge above to see its four parts<br>' +
          '• Open access (20%) — whether this paper is freely available' +
        '</p>' +
      '</details>' +
      checks;
  }

  // ISSNs (digits only) confirmed predatory — mirrors server/journal-integrity.js
  var CLIENT_PREDATORY_ISSNS = ["28361555"];

  function normalizeIssn(v) {
    return String(v || "").toUpperCase().replace(/[^0-9X]/g, "");
  }

  function renderPredatoryBlock(journalBlock, journalName, journalLinkHtml, doi, paperTitle) {
    var pubpeerHref = doi ? ("https://pubpeer.com/search?q=" + encodeURIComponent(doi)) : "";
    var rwHref = "https://retractionwatch.com/?s=" + encodeURIComponent(paperTitle || "");
    journalBlock.innerHTML =
      '<div style="background:#fef2f2;border:2px solid #b91c1c;border-radius:10px;padding:.75rem 1rem;margin-bottom:.75rem;">' +
        '<div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem;">' +
          '<span style="font-size:1.4rem;">☠️</span>' +
          '<strong style="color:#b91c1c;font-size:1rem;">Predatory journal</strong>' +
        '</div>' +
        '<p style="margin:0;font-size:.85rem;color:#7f1d1d;">This journal appears on predatory publisher lists. Peer review claims cannot be verified. Treat any content with caution.</p>' +
      '</div>' +
      '<div class="repro-score" style="text-align:center;margin-bottom:.75rem;">' +
        '<div style="font-size:2.5rem;font-weight:700;color:#b91c1c;">0%</div>' +
        '<div style="font-size:1rem;font-weight:600;color:#b91c1c;">Predatory</div>' +
        '<div class="progress-bar" style="background:#fecaca;height:8px;border-radius:4px;margin-top:.4rem;overflow:hidden;">' +
          '<div style="background:#b91c1c;width:0%;height:100%;"></div>' +
        '</div>' +
      '</div>' +
      '<div style="margin-bottom:.5rem;">' +
        '<div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem;">' +
          '<span style="color:#b91c1c;font-size:1.1rem;">✗</span>' +
          '<span style="color:#b91c1c;">On predatory publisher list</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem;">' +
          '<span style="color:#b91c1c;font-size:1.1rem;">✗</span>' +
          '<span style="color:#b91c1c;">Peer review unverifiable</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem;">' +
          '<span style="color:#b91c1c;font-size:1.1rem;">✗</span>' +
          '<span style="color:#b91c1c;">Not indexed in DOAJ</span>' +
        '</div>' +
      '</div>' +
      '<p style="margin:.5rem 0;font-size:.9rem;color:#666;"><strong>Journal:</strong> ' + (journalLinkHtml || escapeHtml(journalName)) + '</p>' +
      '<div class="panel light" style="margin-top:.5rem;">' +
        '<strong>Verify:</strong> ' +
        (pubpeerHref ? '<a href="'+escapeHtml(pubpeerHref)+'" target="_blank" rel="noopener">PubPeer</a> · ' : '') +
        '<a href="'+escapeHtml(rwHref)+'" target="_blank" rel="noopener">Retraction Watch</a> · ' +
        '<a href="https://beallslist.net/" target="_blank" rel="noopener">Beall\'s List</a> · ' +
        '<a href="https://www.irit.fr/~Guillaume.Cabanac/problematic-paper-screener" target="_blank" rel="noopener" title="Check for tortured phrases and paper mill indicators">Paper Mill Screener</a>' +
      '</div>';
  }

  async function renderJournalIntegrityBlock(p, source){
    var journalBlock = $("journalBlock");
    if (!journalBlock) return;

    var issnL = source && source.issn_l ? source.issn_l : null;
    var issn = source && Array.isArray(source.issn) && source.issn[0] ? source.issn[0] : null;
    var journalName = (source && source.display_name) || get(p, "host_venue.display_name", "") || get(p, "primary_location.source.display_name", "");
    var sourceId = source && source.id
      ? String(source.id).replace(/^https?:\/\/openalex\.org\//i, "")
      : (get(p, "primary_location.source.id", "") || "").split("/").pop();
    var homepageUrl = (source && source.homepage_url) || get(p, "primary_location.landing_page_url", "") || "";
    var doi = doiFromWork(p);

    var sourceTail = source ? idTailFrom(source.id) : sourceTailFromPaper(p);
    var journalLinkHtml = sourceTail
      ? '<a href="journal.html?id='+encodeURIComponent(sourceTail)+'" data-preview-type="journal" data-preview-id="'+escapeHtml(sourceTail)+'">'+escapeHtml(journalName)+'</a>'
      : escapeHtml(journalName);

    // Fast client-side ISSN check — fires immediately, no network needed
    var normIssn  = normalizeIssn(issn);
    var normIssnL = normalizeIssn(issnL);
    var clientHit = CLIENT_PREDATORY_ISSNS.some(function(i){
      return (normIssn && normIssn === i) || (normIssnL && normIssnL === i);
    });
    if (clientHit) {
      renderPredatoryBlock(journalBlock, journalName, journalLinkHtml, doi, p.display_name);
      return;
    }

    // Add a small "Checking…" note while waiting for API — don't overwrite the quality block yet
    var statusNote = document.createElement("div");
    statusNote.id = "integrityNote";
    statusNote.style.marginTop = ".5rem";
    statusNote.innerHTML = '<div class="muted small">Checking predatory list…</div>';
    journalBlock.appendChild(statusNote);

    var params = new URLSearchParams();
    params.set("issn", issn || "");
    params.set("issnl", issnL || "");
    params.set("name", journalName || "");
    params.set("id", sourceId || "");
    params.set("url", homepageUrl || "");

    var controller = new AbortController();
    var timer = setTimeout(function(){ controller.abort(); }, 10000);

    try {
      var res = await fetch("/api/journal/integrity?" + params.toString(), {
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      var data = await res.json();

      if (data.onPredatoryList) {
        // Replace the entire quality block with the predatory warning
        renderPredatoryBlock(journalBlock, journalName, journalLinkHtml, doi, p.display_name);
      } else {
        statusNote.innerHTML =
          '<div class="muted small"><strong>Predatory list:</strong> <span style="color:var(--ink-dim);">No</span></div>';
      }
    } catch (_err) {
      statusNote.innerHTML = '<div class="muted small"><strong>Predatory list:</strong> Unavailable</div>';
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- Paper type detection ----------
  function detectPaperType(paper){
    var type = String(paper?.type || "").toLowerCase();
    var title = String(paper?.title || "").toLowerCase();
    var abstract = "";
    if (paper && paper.abstract_inverted_index && typeof paper.abstract_inverted_index === "object") {
      try { abstract = Object.keys(paper.abstract_inverted_index).join(" ").toLowerCase(); } catch(_e){}
    }

    if (type === "review" || type === "literature-review") {
      return { category: "review", label: "Literature Review" };
    }
    if (type === "editorial" || type === "letter") {
      return { category: "opinion", label: "Editorial/Opinion" };
    }

    var reviewKeywords = ["systematic review", "literature review", "scoping review", "meta-analysis", "review of"];
    var opinionKeywords = ["commentary", "perspective", "opinion", "editorial", "viewpoint"];
    var theoreticalKeywords = ["theoretical framework", "conceptual model", "mathematical proof"];
    var computationalKeywords = ["simulation", "computational model", "algorithm", "software"];

    var text = title + " " + abstract;

    if (reviewKeywords.some(function(kw){ return text.includes(kw); })) {
      return { category: "review", label: "Review Article" };
    }
    if (opinionKeywords.some(function(kw){ return text.includes(kw); })) {
      return { category: "opinion", label: "Opinion/Commentary" };
    }
    if (theoreticalKeywords.some(function(kw){ return text.includes(kw); })) {
      return { category: "theoretical", label: "Theoretical Work" };
    }
    if (computationalKeywords.some(function(kw){ return text.includes(kw); })) {
      return { category: "computational", label: "Computational Study" };
    }
    return { category: "empirical", label: "Research Article" };
  }

  function gradeFromPercent(percent){
    var grade = "Poor", color = "#c0392b";
    if (percent >= 90) { grade = "Excellent"; color = "#15803d"; }
    else if (percent >= 70) { grade = "Good"; color = "#0284c7"; }
    else if (percent >= 50) { grade = "Fair"; color = "#a16207"; }
    else if (percent >= 30) { grade = "Limited"; color = "#b35a09"; }
    return { grade: grade, color: color };
  }

  function getReproducibilityExplanation(paperType){
    var explanations = {
      "Review Article": "For review articles, we assess transparency and accessibility rather than data/code:<br>• Open access (50%)<br>• Citations available (50%)",
      "Literature Review": "For review articles, we assess transparency and accessibility rather than data/code:<br>• Open access (50%)<br>• Citations available (50%)",
      "Opinion/Commentary": "For opinion pieces, we assess accessibility:<br>• Open access (50%)<br>• Citations available (50%)",
      "Editorial/Opinion": "For opinion pieces, we assess accessibility:<br>• Open access (50%)<br>• Citations available (50%)",
      "Theoretical Work": "For theoretical work, we assess proof availability:<br>• Open access PDF (40%)<br>• Supplementary materials (60%)",
      "Computational Study": "For computational studies, code is critical:<br>• Open access PDF (15%)<br>• Code available (50%)<br>• Documentation (20%)<br>• Environment specs (15%)<br><br>Documentation and environment specs are read from the files in the main folder of each linked GitHub repository (README, docs/, Dockerfile, conda/pip/uv/renv/Cargo files, lock files, dev containers, Nix, Calkit, DVC…).<br><br>When a linked repository is a <a href=\"https://docs.calkit.org\" target=\"_blank\" rel=\"noopener\">Calkit</a> project, its declared pipeline is shown as well (for information; it doesn't change the score).",
      "Research Article": "For empirical research:<br>• Open access PDF (20%)<br>• Public data (30%)<br>• Public code (30%)<br>• Documentation (10%)<br>• Environment specs (10%)<br><br>Documentation and environment specs are read from the files in the main folder of each linked GitHub repository. A declared <a href=\"https://docs.calkit.org\" target=\"_blank\" rel=\"noopener\">Calkit</a> pipeline is shown for information."
    };
    return explanations[paperType] || explanations["Research Article"];
  }

  // Documentation / environment specs come from the code repositories'
  // actual files (GitHub issue #1) — not from words in the link text, which
  // almost never contain "readme" or "docker". repoInfo: null while the
  // GitHub check runs, then { byRepo: {repo: files|null} }.
  function repoFilesCheck(ghRepos, repoInfo, key, heuristic){
    if (heuristic) return { status:"yes", detail:"" };
    if (!ghRepos.length) return { status:"partial", detail:"not checked: the code isn't on GitHub" };
    if (!repoInfo) return { status:"partial", detail:"checking the repository…" };
    var ck = repoInfo.calkit;
    if (key === "env" && ck && ck.environments && ck.environments.length && !ghRepos.some(function(r){ var f = repoInfo.byRepo[r]; return f && f.env && f.env.length; }))
      return { status:"yes", detail: ck.environments.length + " environment" + (ck.environments.length === 1 ? "" : "s") + " declared in calkit.yaml" };
    var parts = [], unchecked = 0;
    ghRepos.forEach(function(repo){
      var f = repoInfo.byRepo[repo];
      if (!f) { unchecked++; return; }
      var names = (f[key] || []).slice();
      if (key === "env") names.sort(function(a, b){ return (/lock/i.test(b) ? 1 : 0) - (/lock/i.test(a) ? 1 : 0); });
      if (names.length) parts.push((ghRepos.length > 1 ? repo.split("/")[1] + ": " : "") + names.slice(0, 3).join(", ") + (names.length > 3 ? " …" : ""));
    });
    if (parts.length) return { status:"yes", detail: parts.slice(0, 2).join(" · ") + (parts.length > 2 ? " · +" + (parts.length - 2) + " more" : "") };
    if (unchecked === ghRepos.length) return { status:"partial", detail:"couldn't reach GitHub just now" };
    return { status:"no", detail: key === "env" ? "no environment or lock file in the repository's main folder" : "no README or docs in the repository's main folder" };
  }

  function calculateReproducibilityScore(paperData, researchObjects, repoInfo){
    var score = 0;
    var checks = [];
    var paperType = detectPaperType(paperData);
    var hasOpenAccess = !!(get(paperData,"open_access.is_oa",false) || getOpenAccessPdf(paperData));
    var ros = Array.isArray(researchObjects) ? researchObjects : [];

    // Build a word-set from the abstract for code/data availability detection
    var _absWords = (function(){
      var inv = paperData && paperData.abstract_inverted_index;
      if (!inv) return [];
      return Object.keys(inv).map(function(w){ return w.toLowerCase(); });
    })();
    function _absHas(kws){
      return kws.some(function(kw){ return _absWords.some(function(w){ return w.includes(kw); }); });
    }
    var _abstractMentionsCode = _absHas(["code","script","github","gitlab","software","analysis script"]);
    var _abstractMentionsData = _absHas(["data deposited","dataset","supplementary data","raw data","source data"]);

    // Datasets: explicitly typed Dataset, OR "Other"/"Dataset" items on known data repositories.
    // Excludes journal-hosted "Additional file"/"Supplementary" bundles (e.g. figshare records
    // auto-created for a paper's Table S1/Figure S1) — those are supplementary materials, not
    // an actual deposited research dataset, even though they live on a data-repo domain.
    var _SUPPLEMENTARY_TITLE_RE = /^(additional file|supplementary)/i;
    var datasets = ros.filter(function(r){
      var t = String(r?.type || "").toLowerCase();
      var u = String(r?.url || "").toLowerCase();
      var d = String(r?.doi || "").toLowerCase();
      var title = String(r?.title || "");
      if (_SUPPLEMENTARY_TITLE_RE.test(title)) return false;
      if (t === "dataset") return true;
      if (t === "preprint") return false;  // preprints are not data deposits
      return _DATA_REPO_DOMAINS.some(function(x){ return u.includes(x) || d.includes(x); });
    });

    // Code: explicitly typed Software/Code, OR code-hosting domain,
    // OR any repository item when abstract also mentions code (handles "data + code in one Zenodo link")
    var codeRepos = ros.filter(function(r){
      var t = String(r?.type || "").toLowerCase();
      var u = String(r?.url || "").toLowerCase();
      if (t === "software" || t === "code") return true;
      if (_CODE_REPO_DOMAINS.some(function(x){ return u.includes(x); })) return true;
      // A repository deposit (Zenodo etc.) whose abstract says code is available
      if (_abstractMentionsCode && _DATA_REPO_DOMAINS.some(function(x){ return u.includes(x); })) return true;
      return false;
    });

    var ghRepos = [];
    codeRepos.forEach(function(r){ var g = ghRepoFromUrl(r && r.url); if (g && ghRepos.indexOf(g) < 0) ghRepos.push(g); });
    ghRepos = ghRepos.slice(0, 4);
    function textHint(words){
      return codeRepos.some(function(r){
        var t = String(r?.title || "").toLowerCase() + " " + String(r?.url || "").toLowerCase();
        return words.some(function(w){ return t.includes(w); });
      });
    }

    if (paperType.category === "review" || paperType.category === "opinion") {
      if (hasOpenAccess) { score += 50; checks.push({ label:"Open access", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Open access", status:"no", icon:"X" }); }
      var citedByCount = paperData?.cited_by_count || 0;
      if (citedByCount > 0) { score += 50; checks.push({ label:"Citations available", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Citations available", status:"no", icon:"X" }); }
      var g1 = gradeFromPercent(score);
      return { score: score, grade: g1.grade, color: g1.color, checks: checks, paperType: paperType.label, note: "This is a " + paperType.label.toLowerCase() + ". Data and code requirements do not apply." };
    }

    if (paperType.category === "theoretical") {
      if (hasOpenAccess) { score += 40; checks.push({ label:"Open access PDF", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Open access PDF", status:"no", icon:"X" }); }
      var hasSupplementary = ros.length > 0;
      if (hasSupplementary) { score += 60; checks.push({ label:"Supplementary materials", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Supplementary materials", status:"no", icon:"X" }); }
      var g2 = gradeFromPercent(score);
      return { score: score, grade: g2.grade, color: g2.color, checks: checks, paperType: paperType.label, note: "This is theoretical work. Evaluated on proof and material availability." };
    }

    if (paperType.category === "computational") {
      if (hasOpenAccess) { score += 15; checks.push({ label:"Open access PDF", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Open access PDF", status:"no", icon:"X" }); }
      var hasCode = codeRepos.length > 0;
      if (hasCode) { score += 50; checks.push({ label:"Code available", status:"yes", icon:"✅ " }); }
      else { checks.push({ label:"Code available", status:"no", icon:"X" }); }
      if (hasCode) {
        var doc3 = repoFilesCheck(ghRepos, repoInfo, "docs", textHint(["readme","documentation"]));
        if (doc3.status === "yes") score += 20;
        checks.push({ label:"Documentation", status: doc3.status, detail: doc3.detail });
        var env3 = repoFilesCheck(ghRepos, repoInfo, "env", textHint(["docker","conda","requirements"]));
        if (env3.status === "yes") score += 15;
        checks.push({ label:"Environment specs", status: env3.status, detail: env3.detail });
      }
      if (repoInfo && repoInfo.calkit) checks.push({ label:"Reproducible pipeline (Calkit)", status:"yes", detail: calkitSummaryLine(repoInfo.calkit) + " — declared by the authors, not re-run by us", info:true });
      var g3 = gradeFromPercent(score);
      return { score: score, grade: g3.grade, color: g3.color, checks: checks, paperType: paperType.label, ghRepos: ghRepos, note: "Computational study: code availability is critical." };
    }

    if (hasOpenAccess) { score += 20; checks.push({ label:"Open access PDF", status:"yes", icon:"✅ " }); }
    else { checks.push({ label:"Open access PDF", status:"no", icon:"X" }); }

    var hasData = datasets.length > 0;
    var suppData = datasets.filter(function(r){ return /supplementary material/i.test(String(r?.repository || "")); });
    var dataDetail = !hasData ? undefined
      : suppData.length === datasets.length
        ? (suppData.length === 1 ? "1 data file" : suppData.length + " data files") + " in the journal's supplementary material"
        : (datasets.length - suppData.length) + " deposited dataset" + (datasets.length - suppData.length === 1 ? "" : "s")
          + (suppData.length ? " + " + suppData.length + " supplementary data file" + (suppData.length === 1 ? "" : "s") : "");
    if (hasData) { score += 30; checks.push({ label:"Data available", status:"yes", icon:"✅ ", detail: dataDetail }); }
    else { checks.push({ label:"Data available", status:"no", icon:"X" }); }

    var hasCode2 = codeRepos.length > 0;
    if (hasCode2) { score += 30; checks.push({ label:"Code available", status:"yes", icon:"✅ " }); }
    else { checks.push({ label:"Code available", status:"no", icon:"X" }); }

    if (hasCode2) {
      var doc4 = repoFilesCheck(ghRepos, repoInfo, "docs", textHint(["readme","documentation"]));
      if (doc4.status === "yes") score += 10;
      checks.push({ label:"Documentation", status: doc4.status, detail: doc4.detail });
      var env4 = repoFilesCheck(ghRepos, repoInfo, "env", textHint(["docker","conda","requirements"]));
      if (env4.status === "yes") score += 10;
      checks.push({ label:"Environment specs", status: env4.status, detail: env4.detail });
    }

    if (repoInfo && repoInfo.calkit) checks.push({ label:"Reproducible pipeline (Calkit)", status:"yes", detail: calkitSummaryLine(repoInfo.calkit) + " — declared by the authors, not re-run by us", info:true });
    var g4 = gradeFromPercent(score);
    return { score: score, grade: g4.grade, color: g4.color, checks: checks, paperType: paperType.label, ghRepos: ghRepos, note: null };
  }

  function renderReproducibilityScore(paperData, researchObjects, repoInfo){
    var block = $("reproducibilityBlock");
    if (!block) return;
    var result = calculateReproducibilityScore(paperData, researchObjects, repoInfo);
    // First draw shows "checking the repository…"; redraw once GitHub answered.
    if (!repoInfo && result.ghRepos && result.ghRepos.length) {
      Promise.all(result.ghRepos.map(function(repo){ return codeInfo(repo); })).then(function(list){
        var byRepo = {};
        result.ghRepos.forEach(function(repo, i){ byRepo[repo] = (list[i] && list[i].files) || null; });
        var ck = result.ghRepos.filter(function(repo){ return !byRepo[repo] || hasCalkit(byRepo[repo]); });
        return Promise.all(ck.map(function(repo){ return calkitInfo(repo); })).then(function(cs){
          var calkit = cs.filter(function(c){ return c && c.repo; })[0] || null;
          if (__CURRENT_PAPER__ === paperData) renderReproducibilityScore(paperData, researchObjects, { byRepo: byRepo, calkit: calkit });
        });
      });
    }

    block.innerHTML = '' +
      (result.paperType ? '<p style="font-size:0.85rem; color:#666; margin-bottom:0.5rem; text-align:center;"><strong>Paper type:</strong> '+escapeHtml(result.paperType)+'</p>' : '') +
      '<div class="repro-score" style="text-align:center; margin-bottom:1rem;">' +
        '<div style="font-size:3rem; font-weight:700; color:'+result.color+';">'+result.score+'%</div>' +
        '<div style="font-size:1rem; font-weight:600; color:'+result.color+';">'+escapeHtml(result.grade)+'</div>' +
        '<div class="progress-bar" style="background:#eee; height:8px; border-radius:4px; margin-top:0.5rem; overflow:hidden;">' +
          '<div style="background:'+result.color+'; width:'+result.score+'%; height:100%;"></div>' +
        '</div>' +
      '</div>' +
      (result.note ? '<p style="font-size:0.85rem; color:#0369a1; background:#f0f8ff; padding:0.75rem; border-radius:4px; margin-bottom:1rem;">'+escapeHtml(result.note)+'</p>' : '') +
      '<div class="repro-checklist">' +
        result.checks.map(function(check){ return '' +
          '<div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">' +
            statusMark(check.status) +
            '<span style="flex:1; color:'+(check.status==="yes" ? "#333" : "#6b7280")+';">'+escapeHtml(check.label) +
              (check.detail ? '<span style="display:block; font-size:.8rem; color:#6b7280; word-break:break-word;">'+escapeHtml(check.detail)+'</span>' : '') +
            '</span>' +
          '</div>'; }).join('') +
      '</div>' +
      '<details style="margin-top:1rem;">' +
        '<summary style="cursor:pointer; color:#2e7f9f; font-size:0.9rem;">How is this calculated?</summary>' +
        '<p style="font-size:0.85rem; color:#666; margin-top:0.5rem;">' +
          getReproducibilityExplanation(result.paperType) +
        '</p>' +
      '</details>';
  }

  // ---------- Abstract ----------
  function formatAbstract(idx){
    if (!idx || typeof idx !== "object") return "";
    var words = [];
    var keys = Object.keys(idx);
    for (var i=0;i<keys.length;i++){
      var word = keys[i], positions = idx[word] || [];
      for (var j=0;j<positions.length;j++) words[positions[j]] = word;
    }
    return escapeHtml(words.join(" ") || "");
  }
  // Same reconstruction as formatAbstract but unescaped — for meta tag
  // attribute values / JSON-LD, which want the raw string (setAttribute and
  // JSON.stringify each handle their own escaping; feeding them
  // pre-HTML-escaped text like "&amp;" double-escapes it).
  function plainAbstractText(idx){
    if (!idx || typeof idx !== "object") return "";
    var words = [];
    var keys = Object.keys(idx);
    for (var i=0;i<keys.length;i++){
      var word = keys[i], positions = idx[word] || [];
      for (var j=0;j<positions.length;j++) words[positions[j]] = word;
    }
    return words.join(" ") || "";
  }

  async function loadAbstractFallback(doi){
    if (!doi) return;
    // Normalise to bare DOI (strip https://doi.org/ prefix)
    var bare = String(doi).replace(/^doi:/i,"").replace(/^https?:\/\/(dx\.)?doi\.org\//i,"").trim();
    if (!bare) return;

    function setAbstract(text) {
      var box = $("abstractBlock");
      if (box) box.innerHTML = '<h2>Abstract</h2><p>' + escapeHtml(text) + '</p>';
    }

    // 1. Semantic Scholar — CORS-friendly, fast
    try {
      var s2 = await fetch("https://api.semanticscholar.org/graph/v1/paper/DOI:"
        + bare + "?fields=abstract",
        { headers: { "Accept": "application/json" } });
      if (s2.ok) {
        var s2d = await s2.json();
        if (s2d && s2d.abstract) { setAbstract(s2d.abstract); return; }
      }
    } catch(_) {}

    // 2. Europe PMC — CORS-friendly; bare DOI (no slash encoding) in query
    try {
      var epmc = await fetch("https://www.ebi.ac.uk/europepmc/webservices/rest/search"
        + "?query=DOI:" + bare + "&format=json&resultType=core",
        { headers: { "Accept": "application/json" } });
      if (epmc.ok) {
        var ed = await epmc.json();
        var result = ed && ed.resultList && ed.resultList.result && ed.resultList.result[0];
        if (result && result.abstractText) { setAbstract(result.abstractText); return; }
      }
    } catch(_) {}

    // 3. Server proxy (CrossRef JATS-stripped) — last resort
    try {
      var srv = await fetch("/api/paper/abstract?doi=" + encodeURIComponent(bare));
      if (srv.ok) {
        var sd = await srv.json();
        if (sd && sd.abstract) { setAbstract(sd.abstract); return; }
      }
    } catch(_) {}
    // No abstract found — keep "Looking for an abstract…" placeholder
  }

  // ---------- Graph ----------
  function shortCitation(p){
    var first = get(p,"authorships.0.author.display_name","Unknown");
    var last = first.split(" ").slice(-1)[0] || first || "Unknown";
    var yr = (p.publication_year != null ? p.publication_year : "n.d.");
    return last + " et al., " + yr;
  }
  function hsvToHex(h, s, v){
    var c = v * s, x = c * (1 - Math.abs(((h/60)%2) - 1)), m = v - c, r=0,g=0,b=0;
    if (0<=h && h<60){ r=c; g=x; b=0; }
    else if (60<=h && h<120){ r=x; g=c; b=0; }
    else if (120<=h && h<180){ r=0; g=c; b=x; }
    else if (180<=h && h<240){ r=0; g=x; b=c; }
    else if (240<=h && h<300){ r=x; g=0; b=c; }
    else { r=c; g=0; b=x; }
    var R = Math.round((r+m)*255).toString(16).padStart(2,"0");
    var G = Math.round((g+m)*255).toString(16).padStart(2,"0");
    var B = Math.round((b+m)*255).toString(16).padStart(2,"0");
    return "#" + R + G + B;
  }
  function yearColor(year, minY, maxY){
    if (!year || !minY || !maxY || minY===maxY) return "#6b7280";
    var t = (year - minY) / (maxY - minY);
    var h = (1 - t) * 220;
    return hsvToHex(h, 0.55, 0.95);
  }

  function refSetFromIds(idList){
    var s = new Set();
    for (var i=0;i<idList.length;i++){
      var tail = String(idList[i]).split("/").pop();
      if (tail) s.add(tail);
    }
    return s;
  }
  var CACHE_PREFIX = "se_refmap_v1:", CACHE_TTL_MS = 1000*60*60*24*7;
  function cacheKey(idTail){ return CACHE_PREFIX + idTail; }
  function cacheSet(idTail, setArr){
    try{ localStorage.setItem(cacheKey(idTail), JSON.stringify({ t: Date.now(), refs:Array.from(setArr||[]) })); }catch(e){}
  }
  function cacheGet(idTail){
    try{
      var raw = localStorage.getItem(cacheKey(idTail));
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.t || !Array.isArray(parsed.refs)) return null;
      if (Date.now() - parsed.t > CACHE_TTL_MS) return null;
      return new Set(parsed.refs);
    }catch(e){ return null; }
  }
  // Purge expired refmap entries so localStorage doesn't grow unboundedly
  (function purgeStaleRefmaps(){
    try{
      var now = Date.now(), toDelete = [];
      for (var i = 0; i < localStorage.length; i++){
        var k = localStorage.key(i);
        if (!k || !k.startsWith(CACHE_PREFIX)) continue;
        try{
          var p = JSON.parse(localStorage.getItem(k));
          if (!p || !p.t || now - p.t > CACHE_TTL_MS) toDelete.push(k);
        }catch(e){ toDelete.push(k); }
      }
      toDelete.forEach(function(k){ localStorage.removeItem(k); });
    }catch(e){}
  })();
  async function fetchRefsFor(workIdTails){
    var out = Object.create(null);
    var idsToFetch = [];
    for (var i=0;i<workIdTails.length;i++){
      var tail = workIdTails[i];
      var cached = cacheGet(tail);
      if (cached){ out[tail] = cached; }
      else { idsToFetch.push(tail); }
    }
    if (!idsToFetch.length) return out;
    var BATCH = 25;
    for (var j=0;j<idsToFetch.length;j+=BATCH){
      var slice = idsToFetch.slice(j, j+BATCH).filter(function(t){ return /^W\d+$/i.test(t); });
      if (!slice.length) continue;
      var ids = slice.map(function(t){ return "https://openalex.org/" + t; }).join("|");
      var data = await getJSON(API + "/works?filter=ids.openalex:" + encodeURIComponent(ids) + "&per_page=" + slice.length);
      var results = data && Array.isArray(data.results) ? data.results : [];
      for (var k=0;k<results.length;k++){
        var w = results[k];
        var tailW = String(w.id).split("/").pop();
        var refs = Array.isArray(w.referenced_works) ? w.referenced_works.map(function(r){ return String(r).split("/").pop(); }) : [];
        var set = new Set(refs);
        out[tailW] = set;
        cacheSet(tailW, set);
      }
    }
    return out;
  }
  function jaccardSets(aSet, bSet){
    var inter = 0; aSet.forEach(function(x){ if (bSet.has(x)) inter++; });
    var uni = aSet.size + bSet.size - inter;
    return uni ? inter/uni : 0;
  }
  async function buildConnectedLikeGraph(seed, cited, citing, opts){
    opts = opts || {};
    var MAX_REF = opts.maxReferences || 180;
    var MAX_CIT = opts.maxCiters || 180;
    var THRESH = opts.jaccardThreshold || 0.08;

    var refs = Array.isArray(seed.referenced_works) ? seed.referenced_works.slice(0, MAX_REF) : [];
    var candTails = refs.map(function(x){ return String(x).split("/").pop(); }).filter(function(t){ return /^W\d+$/i.test(t); });

    var citingTrim = (citing||[]).slice(0, MAX_CIT);
    for (var i=0;i<citingTrim.length;i++){
      var tail = String(citingTrim[i].id||"").split("/").pop();
      if (tail && candTails.indexOf(tail) === -1) candTails.push(tail);
    }

    var refMap = await fetchRefsFor(candTails);
    var edges = [];
    for (var a=0;a<candTails.length;a++){
      for (var b=a+1;b<candTails.length;b++){
        var A = candTails[a], B = candTails[b];
        var sA = refMap[A], sB = refMap[B];
        if (!sA || !sB) continue;
        var sim = jaccardSets(sA, sB);
        if (sim >= THRESH) edges.push({ a:A, b:B, w:sim });
      }
    }
    var seedRefSet = refSetFromIds(refs);
    for (var c=0;c<candTails.length;c++){
      var t = candTails[c];
      var sCand = refMap[t];
      if (!sCand || seedRefSet.size === 0) continue;
      var simSeed = jaccardSets(seedRefSet, sCand);
      if (simSeed >= Math.max(0.04, THRESH * 0.6)){ edges.push({ a: idTailFrom(seed.id), b: t, w: simSeed }); }
    }
    return { candidateIds: candTails, edges: edges };
  }
  function filterToSeedComponent(edgesWeighted, allNodeIds, seedIdFull){
    var adj = Object.create(null);
    for (var i=0;i<allNodeIds.length;i++){ adj[allNodeIds[i]] = []; }
    for (var j=0;j<edgesWeighted.length;j++){
      var e = edgesWeighted[j];
      var a = "https://openalex.org/" + e.a;
      var b = "https://openalex.org/" + e.b;
      (adj[a] = adj[a] || []).push(b);
      (adj[b] = adj[b] || []).push(a);
    }
    var visited = new Set([seedIdFull]);
    var queue = [seedIdFull];
    while (queue.length){
      var u = queue.shift();
      var nbrs = adj[u] || [];
      for (var k=0;k<nbrs.length;k++){
        var v = nbrs[k];
        if (!visited.has(v)){ visited.add(v); queue.push(v); }
      }
    }
    return visited;
  }

  // One consistent mark for the trust/reproducibility checklists (they mixed
  // a ✅ emoji with plain-text "X" and "~").
  function statusMark(status){
    var m = status === "yes" ? ["✓", "yes", "Yes"] : status === "partial" ? ["–", "partial", "Partly"] : ["✕", "no", "No"];
    return '<span class="status-mark status-mark-'+m[1]+'" role="img" aria-label="'+m[2]+'">'+m[0]+'</span>';
  }

  // ── Graph node tooltip (DOM element — vis-network renders it as HTML) ────────
  function buildNodeTooltipEl(w){
    var div = document.createElement("div");
    // vis-network puts this inside its own .vis-tooltip box (beige, grey
    // border, white-space:nowrap) — style.css strips that box, and the
    // card itself wraps, so long titles/journals stay inside it.
    div.className = "graph-tip";
    var authors = (w.authorships||[]).slice(0,3).map(function(a){ return get(a,"author.display_name",""); }).filter(Boolean);
    var venue = get(w,"primary_location.source.display_name","") || get(w,"host_venue.display_name","") || "";
    var cites = get(w,"cited_by_count",0)||0;
    var isOa = get(w,"open_access.is_oa",false);
    div.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px;color:#0f172a;line-height:1.3;">'+escapeHtml(w.display_name||"Untitled")+'</div>'
      +(authors.length?'<div style="color:#475569;margin-bottom:2px;font-size:11px;">'+escapeHtml(authors.join(", "))+((w.authorships||[]).length>3?" et al.":"")+'</div>':"")
      +'<div style="color:#94a3b8;margin-bottom:6px;font-size:11px;">'+(w.publication_year||"n.d.")+(venue?" · "+escapeHtml(venue):"")+'</div>'
      +'<div style="display:flex;gap:4px;flex-wrap:wrap;">'
        +'<span style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-size:10px;">📚 '+cites+'</span>'
        +(isOa?'<span style="background:#dcfce7;color:#166534;padding:2px 6px;border-radius:4px;font-size:10px;">OA</span>':"")
      +'</div>'
      +'<div style="margin-top:6px;font-size:10px;color:#94a3b8;">Click for details · Double-click to open</div>';
    return div;
  }

  // ── Year legend bar ───────────────────────────────────────────────────────────
  function renderYearLegend(block, minY, maxY){
    var old = $("graphYearLegend"); if (old) old.remove();
    var el = document.createElement("div");
    el.id = "graphYearLegend";
    el.style.cssText = "display:flex;align-items:center;gap:8px;padding:5px 2px;font-size:11px;color:#475569;flex-wrap:wrap;";
    el.innerHTML =
      '<span>'+minY+'</span>'
      +'<div style="width:110px;height:10px;border-radius:5px;background:linear-gradient(to right,#3b82f6,#f59e0b,#ef4444);flex-shrink:0;"></div>'
      +'<span>'+maxY+'</span>'
      +'<span style="margin-left:10px;">Node size = citations&nbsp;&nbsp;|&nbsp;&nbsp;<span style="color:#111827;font-weight:600;">⬤</span> = this paper</span>';
    block.appendChild(el);
  }

  // ── Info panel shown when a node is clicked ───────────────────────────────────
  function showGraphInfoPanel(block, w, isCurrentSeed, onExplore){
    var old = $("graphInfoPanel"); if (old) old.remove();
    var idTail = idTailFrom(w.id||"");
    var authors = (w.authorships||[]).slice(0,5).map(function(a){ return get(a,"author.display_name",""); }).filter(Boolean);
    var authStr = authors.slice(0,3).join(", ")+(authors.length>3?" et al.":"");
    var venue = get(w,"primary_location.source.display_name","") || get(w,"host_venue.display_name","") || "";
    var cites = get(w,"cited_by_count",0)||0;
    var isOa = get(w,"open_access.is_oa",false);
    var doiRaw = w.doi || get(w,"ids.doi",null);
    var doiClean = doiRaw ? String(doiRaw).replace(/^doi:/i,"").replace(/^https?:\/\/(dx\.)?doi\.org\//i,"") : null;
    var panel = document.createElement("div");
    panel.id = "graphInfoPanel";
    panel.style.cssText = "background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;margin-top:8px;display:flex;gap:10px;align-items:flex-start;width:100%;box-sizing:border-box;overflow:hidden;";
    panel.innerHTML =
      '<div style="flex:1;min-width:0;width:0;overflow:hidden;">'
        +'<div style="font-size:.85rem;font-weight:700;color:#0f172a;margin-bottom:4px;line-height:1.3;overflow-wrap:anywhere;word-break:break-word;white-space:normal;">'+escapeHtml(w.display_name||"Untitled")+'</div>'
        +(authStr?'<div style="font-size:.78rem;color:#475569;margin-bottom:2px;overflow-wrap:anywhere;">'+escapeHtml(authStr)+'</div>':"")
        +'<div style="font-size:.78rem;color:#94a3b8;margin-bottom:6px;overflow-wrap:anywhere;">'+(w.publication_year||"")+(venue?" · "+escapeHtml(venue):"")+'</div>'
        +'<div style="display:flex;gap:5px;flex-wrap:wrap;">'
          +'<span style="background:#f1f5f9;padding:2px 8px;border-radius:10px;font-size:.72rem;">📚 '+cites+' citations</span>'
          +(isOa?'<span style="background:#dcfce7;color:#166534;padding:2px 8px;border-radius:10px;font-size:.72rem;">Open access</span>':"")
          +(doiClean?'<a href="https://doi.org/'+escapeHtml(doiClean)+'" target="_blank" style="background:#eff6ff;color:#1d4ed8;padding:2px 8px;border-radius:10px;font-size:.72rem;text-decoration:none;">Publisher page</a>':"")
        +'</div>'
      +'</div>'
      +'<div style="display:flex;flex-direction:column;gap:5px;flex-shrink:0;">'
        +'<a href="paper.html?id='+encodeURIComponent(idTail)+'" class="btn btn-secondary" style="font-size:.78rem;padding:4px 10px;white-space:nowrap;text-decoration:none;">View paper →</a>'
        +(isCurrentSeed?"":('<button id="btnGraphExplore" class="btn btn-secondary" style="font-size:.78rem;padding:4px 10px;white-space:nowrap;">Explore from here</button>'))
      +'</div>';
    block.appendChild(panel);
    var btn = $("btnGraphExplore");
    if (btn && onExplore) btn.onclick = onExplore;
  }

  // ── Re-seed the graph from a clicked node ────────────────────────────────────
  async function exploreFromNode(shortId){
    var block = $("graphBlock");
    if (!block) return;
    var graphDiv = $("paperGraph");
    if (graphDiv) { graphDiv.style.opacity = "0.4"; graphDiv.style.pointerEvents = "none"; }
    try {
      var newMain = await fetchPaperData(shortId);
      var newCited = [], newCiting = [];
      try { newCited = await fetchCitedPapers(newMain.referenced_works||[]); } catch(e){}
      try { newCiting = await fetchCitingPapers(newMain.id); } catch(e){}
      window.__GRAPH_CTX__ = { main:newMain, cited:newCited, citing:newCiting };
      await renderConnectedGraph(newMain, newCited, newCiting);
    } catch(e){
      console.error("Explore failed:", e);
      if (graphDiv){ graphDiv.style.opacity = "1"; graphDiv.style.pointerEvents = ""; }
    }
  }

  // ── Connected Map (the only graph mode) ──────────────────────────────────────
  async function renderConnectedGraph(main, cited, citing){
    window.__GRAPH_CTX__ = { main: main, cited: cited, citing: citing };
    // References / Cited by don't need the map: draw them first (the map
    // reads every reference's own references and can take a while).
    if (window.__LISTS_FOR__ !== main.id) { window.__LISTS_FOR__ = main.id; renderBelowGraphLists(cited, citing); }
    var block = $("graphBlock");
    block.innerHTML = '<h2>Similar Papers Map</h2>';

    // Controls — no mode selector, just the two useful filters
    var ctrlEl = document.createElement("div");
    ctrlEl.className = "panel light";
    ctrlEl.style.cssText = "margin-bottom:8px;padding:8px 12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:12px;";
    ctrlEl.innerHTML =
      '<label style="display:flex;align-items:center;gap:4px;">Min similarity'
        +'<input id="minSim" type="number" step="0.05" min="0.04" max="0.5" value="0.08" style="width:65px;margin-left:4px;"></label>'
      +'<label style="display:flex;align-items:center;gap:4px;">Min citations'
        +'<input id="minCites" type="number" min="0" value="0" style="width:65px;margin-left:4px;"></label>'
      +'<button id="applyGraphFilters" class="btn btn-secondary" style="padding:4px 12px;">Apply</button>'
      +'<span class="muted" style="margin-left:auto;font-size:11px;">Click node for details · Double-click to open paper</span>';
    block.appendChild(ctrlEl);

    var graphDiv = document.createElement("div");
    graphDiv.id = "paperGraph";
    graphDiv.style.cssText = "height:580px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;";
    block.appendChild(graphDiv);

    if (!window.vis || !vis.Network){
      block.insertAdjacentHTML("beforeend", "<p class='muted'>Graph library not loaded.</p>");
      return;
    }

    var MIN_SIM   = parseFloat($("minSim")   ? $("minSim").value   : "0.08") || 0.08;
    var MIN_CITES = parseInt($("minCites") ? $("minCites").value : "0", 10) || 0;

    var base = await buildConnectedLikeGraph(main, cited, citing, { maxReferences:220, maxCiters:220, jaccardThreshold:Math.max(0.04, MIN_SIM) });

    var candIdsFull = base.candidateIds.filter(function(t){ return /^W\d+$/i.test(t); }).map(function(t){ return "https://openalex.org/"+t; });
    var meta = [];
    for (var i=0;i<candIdsFull.length;i+=50){
      var chunk = candIdsFull.slice(i,i+50).join("|");
      if (!chunk) continue;
      var data = await getJSON(API + "/works?filter=ids.openalex:" + encodeURIComponent(chunk) + "&per_page=50");
      if (data && Array.isArray(data.results)) meta = meta.concat(data.results);
    }

    // Build id → full paper object lookup for info panel
    var _nodeMetaMap = Object.create(null);
    _nodeMetaMap[String(main.id)] = main;
    for (var mb=0;mb<meta.length;mb++){ _nodeMetaMap[String(meta[mb].id)] = meta[mb]; }

    var all = [main].concat(meta);
    var years = [];
    for (var y=0;y<all.length;y++){ var py = +get(all[y],"publication_year",0)||0; if(py) years.push(py); }
    var minY = years.length ? Math.min.apply(null,years) : 2000;
    var maxY = years.length ? Math.max.apply(null,years) : new Date().getFullYear();

    // Build nodes
    var nodes = [];
    var keepSet = new Set();

    nodes.push({
      id: main.id, label: shortCitation(main), fullLabel: shortCitation(main), title: buildNodeTooltipEl(main),
      group:"main", paperId: main.id,
      value: Math.max(3, +get(main,"cited_by_count",0)),
      color:{ background:"#111827", border:"#6b7280", highlight:{ background:"#374151", border:"#9ca3af" } },
      // The label sits under the dot, on the white canvas — it was white
      // text (#fff) and so invisible. Dark and bold instead.
      font:{ color:"#0f172a", size:19, bold:true, face:"Inter, system-ui, sans-serif" }
    });
    keepSet.add(String(main.id));

    var metaByTail = Object.create(null);
    for (var mb2=0;mb2<meta.length;mb2++){ metaByTail[String(meta[mb2].id).split("/").pop()] = meta[mb2]; }

    var tails = Object.keys(metaByTail);
    for (var t=0;t<tails.length;t++){
      var tail = tails[t], w = metaByTail[tail];
      var cites = +get(w,"cited_by_count",0)||0;
      var yr    = +get(w,"publication_year",0)||0;
      if (MIN_CITES && cites < MIN_CITES) continue;
      var col = yearColor(yr||minY, minY, maxY);
      nodes.push({
        id: w.id, label: shortCitation(w), fullLabel: shortCitation(w), title: buildNodeTooltipEl(w),
        group:"candidate", paperId: w.id, value: Math.max(1, cites), year: yr,
        color:{ background:col, border:col, highlight:{ background:col, border:"#0f172a" } }
      });
      keepSet.add(String(w.id));
    }

    // Build edges
    var edges = [];
    for (var e=0;e<base.edges.length;e++){
      var E = base.edges[e];
      var aFull = E.a.indexOf("http")===0 ? E.a : ("https://openalex.org/"+E.a);
      var bFull = E.b.indexOf("http")===0 ? E.b : ("https://openalex.org/"+E.b);
      if (!keepSet.has(aFull) || !keepSet.has(bFull)) continue;
      if (E.w < MIN_SIM) continue;
      edges.push({ from:aFull, to:bFull, value:E.w, width:Math.max(1,6*E.w), color:{color:"#cbd5e1",highlight:"#94a3b8"} });
    }
    if (edges.length < 20 && base.edges.length){
      var top30 = base.edges.slice().sort(function(a,b){ return b.w-a.w; }).slice(0,30);
      edges = [];
      for (var q=0;q<top30.length;q++){
        var EE = top30[q];
        var aF = EE.a.indexOf("http")===0 ? EE.a : ("https://openalex.org/"+EE.a);
        var bF = EE.b.indexOf("http")===0 ? EE.b : ("https://openalex.org/"+EE.b);
        edges.push({ from:aF, to:bF, value:EE.w, width:Math.max(1,6*EE.w), color:{color:"#cbd5e1",highlight:"#94a3b8"} });
      }
    }

    nodes = uniqueNodes(nodes);
    var allIds = nodes.map(function(n){ return String(n.id); });
    var reachable = filterToSeedComponent(
      base.edges.map(function(eX){
        return { a:idTailFrom(eX.a.indexOf("http")===0?eX.a:("https://openalex.org/"+eX.a)),
                 b:idTailFrom(eX.b.indexOf("http")===0?eX.b:("https://openalex.org/"+eX.b)), w:eX.w }; }),
      allIds, String(main.id));
    var nodesFiltered = nodes.filter(function(n){ return reachable.has(String(n.id)); });
    var nodeIdsKept   = new Set(nodesFiltered.map(function(n){ return String(n.id); }));
    var edgesFiltered = edges.filter(function(ed){ return nodeIdsKept.has(String(ed.from)) && nodeIdsKept.has(String(ed.to)); });

    // ~50 labels can't all fit in the box (they overprinted each other):
    // label the paper itself + the 15 most-cited, the rest on zoom-in.
    // Every node keeps its hover card.
    var LABELLED = 15;
    var labelledIds = new Set(nodesFiltered
      .filter(function(n){ return n.group !== "main"; })
      .sort(function(a, b){ return (b.value||0) - (a.value||0); })
      .slice(0, LABELLED).map(function(n){ return String(n.id); }));
    nodesFiltered.forEach(function(n){
      if (n.group !== "main" && !labelledIds.has(String(n.id))) n.label = undefined;
    });
    var nodeSet = new vis.DataSet(nodesFiltered);

    var network = new vis.Network(graphDiv,
      { nodes: nodeSet, edges: new vis.DataSet(edgesFiltered) },
      { nodes:{ shape:"dot", scaling:{min:8,max:36}, borderWidth:2,
                font:{ size:16, color:"#1e293b", face:"Inter, system-ui, sans-serif",
                       strokeWidth:4, strokeColor:"#ffffff" } },
        edges:{ smooth:{type:"continuous"}, selectionWidth:2 },
        physics:{
          stabilization:{ enabled:true, iterations:200, updateInterval:30, fit:true },
          barnesHut:{ gravitationalConstant:-4000, springConstant:0.04,
                      springLength:150, avoidOverlap:1, damping:0.25 }
        },
        interaction:{ hover:true, tooltipDelay:250, hideEdgesOnDrag:true } });

    graphDiv.__network = network;   // for debugging/tests (node positions)

    // Freeze the graph once it has settled — stops endless jumping
    network.on("stabilizationIterationsDone", function(){
      network.setOptions({ physics:{ enabled:false } });
    });

    renderYearLegend(block, minY, maxY);

    // Zoomed in far enough → room for every label; zoomed back out → top only.
    var allLabelsShown = false;
    network.on("zoom", function(){
      var want = network.getScale() >= 1.4;
      if (want === allLabelsShown) return;
      allLabelsShown = want;
      nodeSet.update(nodesFiltered
        .filter(function(n){ return n.group !== "main" && !labelledIds.has(String(n.id)); })
        .map(function(n){ return { id: n.id, label: want ? n.fullLabel : "" }; }));
    });

    // Single click → show info panel (or hide it when clicking canvas)
    network.on("click", function(params){
      if (!params.nodes || !params.nodes.length){
        var old = $("graphInfoPanel"); if (old) old.hidden = true;
        return;
      }
      var nodeId = String(params.nodes[0]);
      var wData = _nodeMetaMap[nodeId];
      if (!wData) return;
      showGraphInfoPanel(block, wData, nodeId === String(main.id), function(){
        exploreFromNode(idTailFrom(nodeId));
      });
    });

    // Double-click → navigate to paper page
    network.on("doubleClick", function(params){
      if (!params.nodes || !params.nodes.length) return;
      var shortId = idTailFrom(String(params.nodes[0]));
      window.location.href = "paper.html?id=" + encodeURIComponent(shortId);
    });

    // Apply button
    $("applyGraphFilters").onclick = function(){ renderConnectedGraph(main, cited, citing); };

    repopulateHeaderIfEmpty(); restoreHeaderIfNeeded();
  }

  // ---------- Below-graph lists ----------
  // Fallback compact card (used only if SE.components is unavailable)
  function paperCardCompact(w, badgeText){
    var title = escapeHtml(w.display_name || "Untitled");
    var idTail = String(w.id || "").replace(/^https?:\/\/openalex\.org\//i, "");
    var yr = (w.publication_year != null ? " ("+w.publication_year+")" : "");
    var venue = get(w,"host_venue.display_name", get(w,"primary_location.source.display_name","")) || "";
    var authors = ((w.authorships||[]).map(function(a){ return get(a,"author.display_name",""); }).filter(Boolean).slice(0,6).join(", "));
    var badge = badgeText ? ('<span class="badge">'+escapeHtml(badgeText)+'</span>') : '';
    return ''
      + '<article class="result-card">'
        + '<h3 class="result-title"><a href="paper.html?id='+encodeURIComponent(idTail)+'">'+title+'</a>'+yr+'</h3>'
        + '<p class="muted">'+escapeHtml(authors)+(authors && venue ? " - " : "")+escapeHtml(venue)+'</p>'
        + '<p class="chips">'+badge+'</p>'
      + '</article>';
  }

  var LIST_TYPE_LABELS = { dataset:"Dataset", preprint:"Preprint", "book-chapter":"Book chapter",
    book:"Book", dissertation:"Dissertation", report:"Report", "peer-review":"Peer review",
    retraction:"Retraction", erratum:"Erratum", article:"Article" };

  // Generic filter/sort/search for a list of works rendered as paper cards —
  // used for both References and Cited-by, each with independent state.
  // Type tabs are built from whatever types actually appear in that
  // particular list (e.g. no point showing a "Dataset" tab if there are none).
  function renderFilterableList(allPapers, opts){
    var wrap = $(opts.wrapId);
    var tabsEl = $(opts.tabsId);
    var searchEl = $(opts.searchId);
    var sortEl = $(opts.sortId);
    if (!wrap) return;

    var state = { type: "all" };

    function typeCounts(){
      var counts = {};
      (allPapers || []).forEach(function(w){
        var t = w.type || "article";
        counts[t] = (counts[t] || 0) + 1;
      });
      return counts;
    }

    function renderTabs(){
      if (!tabsEl) return;
      var counts = typeCounts();
      var types = Object.keys(counts).sort(function(a,b){ return counts[b] - counts[a]; });
      if (types.length <= 1) { tabsEl.innerHTML = ""; return; } // nothing to filter by
      var html = '<button class="tab-btn' + (state.type === "all" ? " active" : "") + '" data-type="all">All (' + (allPapers || []).length + ')</button>';
      types.forEach(function(t){
        var label = LIST_TYPE_LABELS[t] || t;
        html += '<button class="tab-btn' + (state.type === t ? " active" : "") + '" data-type="' + escapeHtml(t) + '">' + escapeHtml(label) + ' (' + counts[t] + ')</button>';
      });
      tabsEl.innerHTML = html;
      tabsEl.querySelectorAll(".tab-btn").forEach(function(btn){
        btn.addEventListener("click", function(){
          state.type = btn.getAttribute("data-type");
          renderTabs();
          apply();
        });
      });
    }

    function apply(){
      var q = (searchEl ? searchEl.value : "").trim().toLowerCase();
      var sortVal = sortEl ? sortEl.value : opts.defaultSort;

      var filtered = (allPapers || []).filter(function(w){
        if (state.type !== "all" && (w.type || "article") !== state.type) return false;
        if (!q) return true;
        var title = (w.display_name || w.title || "").toLowerCase();
        var authors = (w.authorships || []).map(function(a){ return (a.author && a.author.display_name || "").toLowerCase(); }).join(" ");
        return title.indexOf(q) !== -1 || authors.indexOf(q) !== -1;
      }).slice();

      if (sortVal === "year-desc") filtered.sort(function(a,b){ return (b.publication_year||0) - (a.publication_year||0); });
      else if (sortVal === "year-asc") filtered.sort(function(a,b){ return (a.publication_year||0) - (b.publication_year||0); });
      else if (sortVal === "cited-desc") filtered.sort(function(a,b){ return (b.cited_by_count||0) - (a.cited_by_count||0); });
      else if (sortVal === "author") filtered.sort(function(a,b){
        var nameA = ((a.authorships||[])[0]||{}).author;
        var nameB = ((b.authorships||[])[0]||{}).author;
        nameA = nameA ? (nameA.display_name||"").split(" ").pop().toLowerCase() : "";
        nameB = nameB ? (nameB.display_name||"").split(" ").pop().toLowerCase() : "";
        return nameA.localeCompare(nameB);
      });

      if (!filtered.length) {
        wrap.innerHTML = '<p class="muted">' + (opts.emptyMessage || "No results.") + '</p>';
        return;
      }
      var hasComponent = !!(window.SE && SE.components && typeof SE.components.renderPaperCard === "function");
      wrap.innerHTML = filtered.map(function(w){
        return hasComponent ? SE.components.renderPaperCard(w, { compact: true }) : paperCardCompact(w, opts.legacyLabel || "");
      }).join("");
      if (hasComponent && typeof SE.components.enhancePaperCards === "function") SE.components.enhancePaperCards(wrap);
    }

    if (searchEl) searchEl.addEventListener("input", apply);
    if (sortEl) sortEl.addEventListener("change", apply);
    renderTabs();
    apply();
  }

  function renderBelowGraphLists(citedPapers, citingPapers){
    var block = $("relatedBlock");
    if (!block) return;

    function filterBarHtml(prefix){
      return ''
        + '<div style="display:flex; gap:.5rem; flex-wrap:wrap; align-items:center; margin-bottom:.5rem;">'
        +   '<input type="text" id="' + prefix + 'Search" class="input input-pill" placeholder="Filter by title or author…" style="flex:1; min-width:10rem; max-width:18rem;">'
        +   '<select id="' + prefix + 'Sort" class="input input-pill">'
        +     (prefix === "refs"
                ? '<option value="author">Author A–Z</option><option value="year-desc">Newest first</option><option value="year-asc">Oldest first</option><option value="cited-desc">Most cited</option>'
                : '<option value="cited-desc">Most cited</option><option value="year-desc">Newest first</option><option value="year-asc">Oldest first</option><option value="author">Author A–Z</option>')
        +   '</select>'
        + '</div>'
        + '<div id="' + prefix + 'TypeTabs" style="display:flex; gap:.5rem; flex-wrap:wrap; margin-bottom:1rem;"></div>';
    }

    // No outer "References & Citations" umbrella heading — "References" and
    // "Cited by" are each their own top-level section, not subsections of
    // something else.
    // Folded by default (long lists made the page endless); the count and
    // hint in each heading show what's inside before anyone opens it.
    var html = [];
    html.push('<details class="fold-section" id="refsFold">');
    html.push('<summary><h2>References ' + foldCount(citedPapers.length) + '</h2><span class="fold-hint">Papers this work cites — filter, sort, open</span></summary>');
    html.push(filterBarHtml("refs"));
    html.push('<div id="refsList" class="cards-wrap"></div>');
    html.push('</details>');

    html.push('<details class="fold-section" id="citedByFold">');
    html.push('<summary><h2>Cited by ' + foldCount(citingPapers.length) + '</h2><span class="fold-hint">Later papers that cite this work</span></summary>');
    html.push(filterBarHtml("citedBy"));
    html.push('<div id="citedByList" class="cards-wrap"></div>');
    html.push('</details>');

    block.innerHTML = html.join("");

    renderFilterableList(citedPapers, {
      wrapId: "refsList", tabsId: "refsTypeTabs", searchId: "refsSearch", sortId: "refsSort",
      defaultSort: "author", emptyMessage: "No referenced papers found.", legacyLabel: "Referenced",
    });
    renderFilterableList(citingPapers, {
      wrapId: "citedByList", tabsId: "citedByTypeTabs", searchId: "citedBySearch", sortId: "citedBySort",
      defaultSort: "cited-desc", emptyMessage: "No citing papers found.", legacyLabel: "Cited-by",
    });
  }

  function foldCount(n){ return '<span class="fold-count">' + (n ? '(' + Number(n).toLocaleString() + ')' : '') + '</span>'; }

  // ---------- Header guards ----------
  function repopulateHeaderIfEmpty(){
    try{
      var hdr = $("paperHeaderMain");
      if (!hdr) return;
      var empty = (!hdr.firstElementChild && (hdr.textContent || "").trim() === "");
      if (empty){
        if (__CURRENT_PAPER__){
          hdr.innerHTML = buildHeaderMain(__CURRENT_PAPER__);
          $("paperActions").innerHTML = buildActionsBar(__CURRENT_PAPER__);
          $("paperStats").innerHTML   = buildStatsHeader(__CURRENT_PAPER__);
          wireHeaderToggles();
          if (window.SE && SE.components && typeof SE.components.enhancePaperCards === "function") {
            SE.components.enhancePaperCards($("paperActions"));
          }
        } else if (__HEADER_HTML_SNAPSHOT__) {
          hdr.innerHTML = __HEADER_HTML_SNAPSHOT__;
          wireHeaderToggles();
        }
      }
    }catch(e){}
  }
  function restoreHeaderIfNeeded() {
    var hdr = document.getElementById("paperHeaderMain");
    if (!hdr) {
      var grid = document.querySelector(".paper-header-grid");
      if (!grid) return;
      var newDiv = document.createElement("div");
      newDiv.id = "paperHeaderMain";
      grid.prepend(newDiv);
      hdr = newDiv;
    }
    var isEmpty = !hdr.firstElementChild && (!hdr.textContent || hdr.textContent.trim()==="");
    if (isEmpty && __HEADER_HTML_SNAPSHOT__) {
      hdr.innerHTML = __HEADER_HTML_SNAPSHOT__;
      wireHeaderToggles();
    }
  }
  function startHeaderObserver(){
    if (__HEADER_OBSERVER__) return;
    var hdr = document.getElementById("paperHeaderMain");
    if (!hdr) return;
    __HEADER_OBSERVER__ = new MutationObserver(function(){
      restoreHeaderIfNeeded();
      repopulateHeaderIfEmpty();
    });
    __HEADER_OBSERVER__.observe(hdr, { childList:true, subtree:true });
  }

  // ---------- Research Objects UI ----------
  function renderResearchObjectsUI(items){
    if (!Array.isArray(items) || !items.length){
      var suppHtmlEmpty = "";
      if (Array.isArray(__SUPP_LINKS__) && __SUPP_LINKS__.length){
        var suppRows = __SUPP_LINKS__.map(function(s){
          return '<li class="ro-item"><span class="badge badge-neutral">'+escapeHtml(s.label || "Supplementary")+'</span> <a href="'+escapeHtml(s.url)+'" target="_blank" rel="noopener">'+escapeHtml(s.url)+'</a> <span class="muted">('+"PDF text"+')</span></li>';
        }).join("");
        suppHtmlEmpty = '<h3 style="margin-top:1rem;">Supplementary / Publisher Links</h3><ul>'+suppRows+'</ul>';
      }
      $("objectsBlock").innerHTML = '<h2>Research Objects</h2><p class="muted">No code/data records matched this paper.</p>' + suppHtmlEmpty;
      return;
    }
    var rows = [];
    for (var i=0;i<items.length;i++){
      var x = items[i];
      var prov = x.provenance ? ('<span class="badge badge-neutral" title="Source">'+escapeHtml(x.provenance)+'</span>') : '';
      var typeCls = x.type === "Software" ? "badge-oa" : (x.type === "Dataset" ? "badge" : "badge-neutral");
      var typ  = x.type ? ('<span class="badge '+typeCls+'">'+escapeHtml(x.type)+'</span>') : '';
      var repo = x.repository ? ('<span class="muted" style="margin-left:.25rem;">'+escapeHtml(x.repository)+'</span>') : '';
      var doi  = x.doi ? (' · <a href="https://doi.org/'+escapeHtml(x.doi)+'" target="_blank" rel="noopener">DOI</a>') : '';
      var ver  = x.version ? (' <span class="muted">v'+escapeHtml(x.version)+'</span>') : '';
      var lic  = x.licence ? (' <span class="muted">('+escapeHtml(x.licence)+')</span>') : '';
      var conf = (typeof x.confidence === "number" && x.confidence < 80)
        ? ('<span class="muted" style="font-size:.8rem;" title="Match confidence">'+x.confidence+'% match</span> ')
        : '';
      var url  = x.url || (x.doi ? ("https://doi.org/"+x.doi) : "");
      var gh = (x.provenance === "GitHub" && x.stars !== undefined)
        ? (' <span class="muted">★ ' + x.stars + (x.language ? (" · " + escapeHtml(x.language)) : "") + '</span>')
        : '';
      var ghRepo = ghRepoFromUrl(url);
      rows.push('<li class="ro-item"'+(ghRepo ? ' data-gh-repo="'+escapeHtml(ghRepo)+'"' : '')+'>'+conf+typ+' <a href="'+escapeHtml(url)+'" target="_blank" rel="noopener">'+escapeHtml(x.title || x.doi || "Item")+'</a>'+ver+lic+doi+gh+' '+prov+repo+'</li>');
    }
    var suppHtml = "";
    if (Array.isArray(__SUPP_LINKS__) && __SUPP_LINKS__.length){
      var suppRows2 = __SUPP_LINKS__.map(function(s){
        return '<li class="ro-item"><span class="badge badge-neutral">'+escapeHtml(s.label || "Supplementary")+'</span> <a href="'+escapeHtml(s.url)+'" target="_blank" rel="noopener">'+escapeHtml(s.url)+'</a> <span class="muted">('+"PDF text"+')</span></li>';
      }).join("");
      suppHtml = '<h3 style="margin-top:1rem;">Supplementary / Publisher Links</h3><ul>'+suppRows2+'</ul>';
    }
    $("objectsBlock").innerHTML = '<h2>Research Objects</h2><ul>'+rows.join("")+'</ul>' + suppHtml;
  }

  // ---------- Outside tools built in (server/integrations.js) ----------
  // Preprint ↔ published version. Server first (bioRxiv/medRxiv + Crossref
  // relations); otherwise an earlier version OpenAlex lists on a preprint server.
  async function checkVersionChip(p){
    var chip = $("versionChip");
    if (!chip) return;
    function show(text, href, title, external){
      chip.textContent = text;
      chip.href = href;
      chip.title = title;
      if (external) { chip.target = "_blank"; chip.rel = "noopener"; }
      chip.style.display = "";
      __HEADER_HTML_SNAPSHOT__ = $("paperHeaderMain").innerHTML;
    }
    var doi = normalizeDOI(doiFromWork(p));
    if (doi) {
      try {
        var r = await fetch("/api/integrations/preprint?doi=" + encodeURIComponent(doi));
        if (r.ok) {
          var d = await r.json();
          if (d.role === "preprint" && d.published && d.published.doi) {
            var yr = d.published.date ? " " + String(d.published.date).slice(0,4) : "";
            return show("Published version" + (d.published.journal ? ": " + d.published.journal : "") + yr + " →",
              "paper.html?id=" + encodeURIComponent("doi:" + d.published.doi),
              "This preprint was later published (source: " + d.source + ")");
          }
          if (d.role === "published" && d.preprint && d.preprint.doi) {
            var py = d.preprint.date ? ", " + String(d.preprint.date).slice(0,4) : "";
            // External: OpenAlex usually merges a preprint into its published
            // work, so paper.html?id=<preprint DOI> would open this same page.
            return show("Preprint" + (d.preprint.platform ? " (" + d.preprint.platform + py + ")" : "") + " ↗",
              "https://doi.org/" + d.preprint.doi,
              "An earlier preprint version of this paper (source: " + d.source + ")", true);
          }
        }
      } catch(_) {}
    }
    // OpenAlex: an earlier (submitted) version on a preprint server
    var venue = get(p,"primary_location.source.display_name","");
    var vtype = get(p,"primary_location.source.type","");
    if (isPreprintVenue(venue, vtype)) return;
    var locs = Array.isArray(p.locations) ? p.locations : [];
    var pre = locs.find(function(l){
      if (!l || l.version !== "submittedVersion" || !l.landing_page_url) return false;
      var name = get(l,"source.display_name","");
      return /arxiv|biorxiv|medrxiv|ssrn|research square|preprints\.org|chemrxiv|psyarxiv|osf preprints|eartharxiv|socarxiv|authorea/i.test(name);
    });
    if (pre) show("Preprint (" + get(pre,"source.display_name","preprint") + ") ↗", pre.landing_page_url, "An earlier preprint version of this paper", true);
  }

  // arXiv id from OpenAlex (an arXiv location, or the arXiv DOI 10.48550/arXiv.X)
  function arxivIdFromWork(p){
    var locs = Array.isArray(p.locations) ? p.locations : [];
    for (var i=0;i<locs.length;i++){
      var u = String((locs[i] && (locs[i].landing_page_url || locs[i].pdf_url)) || "");
      var m = u.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/[0-9]{7})/i);
      if (m) return m[1].replace(/v\d+$/i, "");
    }
    var doi = String(doiFromWork(p) || "");
    var dm = doi.match(/10\.48550\/arxiv\.([0-9]{4}\.[0-9]{4,5})/i);
    return dm ? dm[1] : "";
  }

  function fmtCount(n){
    if (n == null) return "";
    if (n >= 1e6) return (n/1e6).toFixed(n >= 1e7 ? 0 : 1) + "M";
    if (n >= 1e3) return (n/1e3).toFixed(n >= 1e4 ? 0 : 1) + "k";
    return String(n);
  }

  // Hugging Face models / datasets / Spaces that cite this paper
  async function loadHuggingFace(p){
    var block = $("hfBlock");
    if (!block) return;
    var arxiv = arxivIdFromWork(p);
    var field = get(p,"primary_topic.field.display_name","") || "";
    var title = p.display_name || p.title || "";
    // Without an arXiv id, only look up computing / maths papers by title
    if (!arxiv && !/computer|mathemat|engineering|decision|neuro|linguist/i.test(field)) return;
    if (!arxiv && title.length < 12) return;
    var url = "/api/integrations/huggingface?" + (arxiv ? "arxiv=" + encodeURIComponent(arxiv) : "title=" + encodeURIComponent(title));
    try {
      var r = await fetch(url);
      if (!r.ok) return;
      var d = await r.json();
      function group(label, g, icon){
        if (!g || !g.total) return "";
        var items = g.items.map(function(x){
          var meta = [];
          if (x.task) meta.push(escapeHtml(x.task.replace(/-/g," ")));
          if (x.downloads) meta.push("↓ " + fmtCount(x.downloads));
          if (x.likes) meta.push("♥ " + fmtCount(x.likes));
          return '<li><a href="'+escapeHtml(x.url)+'" target="_blank" rel="noopener">'+escapeHtml(x.id)+'</a>'
            + (meta.length ? ' <span class="muted">'+meta.join(" · ")+'</span>' : '') + '</li>';
        }).join("");
        var more = g.total > g.items.length ? ' <span class="muted">(showing '+g.items.length+' of '+(g.more ? g.total+'+' : g.total)+')</span>' : '';
        return '<h3 class="hf-h">'+icon+' '+label+' ('+(g.more ? g.total+'+' : g.total)+')'+more+'</h3><ul class="hf-list">'+items+'</ul>';
      }
      block.innerHTML = '<h2>Models &amp; data on Hugging Face</h2>'
        + '<p class="muted" style="font-size:.85rem;margin-top:-.25rem;">Machine-learning models, datasets and demo apps on Hugging Face that cite this paper'
        + (arxiv ? ' (arXiv ' + escapeHtml(d.arxiv) + ')' : '') + '. Most-downloaded first.</p>'
        + group("Models", d.models, "🧠")
        + group("Datasets", d.datasets, "🗂")
        + group("Spaces (demo apps)", d.spaces, "🚀")
        + '<p class="muted" style="font-size:.8rem;margin:.5rem 0 0;">Data: <a href="https://huggingface.co" target="_blank" rel="noopener">Hugging Face</a>'
        + (d.paperUrl ? ' · <a href="'+escapeHtml(d.paperUrl)+'" target="_blank" rel="noopener">Paper page on Hugging Face ↗</a>' : '')
        + ' · <a href="'+escapeHtml(d.searchUrl)+'" target="_blank" rel="noopener">All models ↗</a></p>';
      block.hidden = false;
    } catch(_) {}
  }

  // Software Heritage archive status + "Run in Binder" on linked GitHub repos
  async function enhanceCodeLinks(){
    var items = Array.prototype.slice.call(document.querySelectorAll("#objectsBlock li[data-gh-repo]")).slice(0, 4);
    items.forEach(async function(li){
      var repo = li.getAttribute("data-gh-repo");
      try {
        var d = await codeInfo(repo);
        if (d && d.missing) return;
        if (!d || !d.files || hasCalkit(d.files)) {
          calkitInfo(repo).then(function(c){
            if (!c || !c.repo) return;
            renderCalkitCard(c);
            li.insertAdjacentHTML("beforeend", ' <a class="badge code-chip calkit-chip" href="#calkitCard-'+escapeHtml(c.repo.replace(/[^A-Za-z0-9_-]/g, "-"))+'" title="This repository is a Calkit project: its environments, pipeline and releases are declared in calkit.yaml">Calkit project ↓</a>');
          });
        }
        if (!d) return;
        var bits = [];
        if (d.swh && d.swh.archived === true) {
          var when = d.swh.lastVisit ? String(d.swh.lastVisit).slice(0,10) : "";
          bits.push('<a class="badge badge-oa code-chip" href="'+escapeHtml(d.swh.browseUrl)+'" target="_blank" rel="noopener" title="Preserved by Software Heritage — permanent ID '+escapeHtml(d.swh.swhid)+(when ? ', last archived '+when : '')+'">✓ Archived</a>');
        } else if (d.swh && d.swh.archived === false) {
          bits.push('<a class="badge badge-neutral code-chip" href="'+escapeHtml(d.swh.saveUrl)+'" target="_blank" rel="noopener" title="Not yet preserved by Software Heritage — anyone can request an archive copy, free">Not archived · save it ↗</a>');
        }
        if (d.binder) {
          bits.push('<a class="badge code-chip code-binder" href="'+escapeHtml(d.binder.url)+'" target="_blank" rel="noopener" title="'
            + (d.binder.ready ? 'Opens this code in a free online environment (mybinder.org), built from '+escapeHtml(d.binder.config.join(", ")) : 'Opens in a free online environment (mybinder.org). The repo has no environment file, so its packages may be missing')
            + '. The first start can take a few minutes.">▶ Run in Binder</a>');
        }
        if (bits.length) li.insertAdjacentHTML("beforeend", ' <span class="code-extras">'+bits.join(" ")+'</span>');
      } catch(_) {}
    });
  }

  // ---------- Render pipeline ----------
  async function renderPaper(p, source){
    __CURRENT_PAPER__ = p;

    // SEO: the static HTML ships the same generic title/description on
    // every paper page ("Research Paper | ScienceEcosystem") since real
    // data only exists after this fetch resolves — Google can't rank
    // thousands of pages it can't tell apart. Replace with this paper's
    // own title/description/canonical/structured-data now that we have it.
    try {
      var seoAuthorships = get(p,"authorships",[]) || [];
      var seoAuthorNames = seoAuthorships.map(function(a){ return get(a,"author.display_name",""); }).filter(Boolean);
      var seoVenue = get(p,"host_venue.display_name",null) || get(p,"primary_location.source.display_name",null) || "";
      var seoYear = (p.publication_year != null) ? p.publication_year : "";
      var seoTitleText = p.display_name || p.title || "Research Paper";
      var seoAbstractRaw = plainAbstractText(p.abstract_inverted_index);

      var seoDescParts = [];
      if (seoAuthorNames.length) seoDescParts.push(seoAuthorNames.slice(0,3).join(", ") + (seoAuthorships.length > 3 ? " et al." : ""));
      if (seoVenue) seoDescParts.push(seoVenue);
      if (seoYear) seoDescParts.push(String(seoYear));
      var seoDescPrefix = seoDescParts.join(" · ");
      var seoDesc = seoAbstractRaw
        ? (seoDescPrefix ? seoDescPrefix + " — " : "") + seoAbstractRaw
        : (seoDescPrefix || "Paper details on ScienceEcosystem with abstract, authors, topics, journal quality signals, and related works.");
      if (seoDesc.length > 300) seoDesc = seoDesc.slice(0, 297) + "…";

      var seoId = idTailFrom(p.id);
      var seoCanonical = "https://scienceecosystem.org/paper.html" + (seoId ? ("?id=" + encodeURIComponent(seoId)) : "");
      var seoDoi = doiFromWork(p);
      var seoDoiUrl = seoDoi ? ("https://doi.org/" + String(seoDoi).replace(/^doi:/i,"").replace(/^https?:\/\/(dx\.)?doi\.org\//i,"")) : null;

      var seoJsonLd = {
        "@context": "https://schema.org",
        "@type": "ScholarlyArticle",
        "name": seoTitleText,
        "headline": seoTitleText,
        "url": seoCanonical
      };
      if (p.publication_date) seoJsonLd.datePublished = p.publication_date;
      else if (seoYear) seoJsonLd.datePublished = String(seoYear);
      if (seoAuthorNames.length) seoJsonLd.author = seoAuthorNames.map(function(n){ return { "@type":"Person", "name": n }; });
      if (seoVenue) { seoJsonLd.publisher = { "@type":"Organization", "name": seoVenue }; seoJsonLd.isPartOf = { "@type":"Periodical", "name": seoVenue }; }
      if (seoDoi) seoJsonLd.identifier = seoDoi;
      if (seoDoiUrl) seoJsonLd.sameAs = seoDoiUrl;
      if (seoAbstractRaw) seoJsonLd.abstract = seoAbstractRaw;

      if (window.SE && SE.components && typeof SE.components.setPageMeta === "function") {
        SE.components.setPageMeta({ title: seoTitleText + " | ScienceEcosystem", description: seoDesc, canonical: seoCanonical, jsonLd: seoJsonLd });
      }
    } catch(e) { /* SEO metadata is additive — never let it block the real page render */ }

    $("paperHeaderMain").innerHTML = buildHeaderMain(p);
    $("paperActions").innerHTML   = buildActionsBar(p);
    $("paperStats").innerHTML     = buildStatsHeader(p);
    // Load Altmetric lazily — only when there's actually a badge div to populate
    setTimeout(function(){
      if (document.querySelector(".altmetric-embed")) {
        if (window._altmetric_embed) {
          window._altmetric_embed.init();
        } else if (!document.querySelector("script[src*='d1bxh8']")) {
          var s = document.createElement("script");
          s.src = "https://d1bxh8uas1mnw7.cloudfront.net/assets/embed.js";
          s.async = true;
          document.body.appendChild(s);
        }
      }
    }, 800);
    __HEADER_HTML_SNAPSHOT__ = $("paperHeaderMain").innerHTML;
    wireHeaderToggles();
    // The header usually renders before the session (which carries the
    // library-access setting) has loaded — add the chip once it has.
    if (globalThis.SE_SESSION_PROMISE && !document.getElementById("libraryAccessChip")) {
      globalThis.SE_SESSION_PROMISE.then(function(){
        var chipsEl = document.querySelector("#paperHeaderMain p.chips");
        var html = libraryAccessChipHtml(p);
        if (!chipsEl || !html || document.getElementById("libraryAccessChip")) return;
        var firstChip = chipsEl.firstElementChild;
        if (firstChip) firstChip.insertAdjacentHTML("afterend", " " + html);
        else chipsEl.insertAdjacentHTML("beforeend", html);
        __HEADER_HTML_SNAPSHOT__ = $("paperHeaderMain").innerHTML;
      });
    }
    startHeaderObserver();

    // Retraction check + citation count enrichment — both async, non-blocking
    var _doiAsync = doiFromWork(p);
    var _oaCount = get(p,'cited_by_count',0) || 0;
    if (_doiAsync) {
      checkRetractionCrossRef(_doiAsync).then(function(info){
        renderRetractionBanner(info);
      }).catch(function(){});

      fetchSemanticScholarCount(_doiAsync).then(function(ssCount){
        updateCitationStat(_oaCount, ssCount);
      }).catch(function(){
        updateCitationStat(_oaCount, null);
      });
    } else {
      updateCitationStat(_oaCount, null);
    }

    // Aggressive OA resolver (additive)
    try{
      var doiResolver = doiFromWork(p);
      var oaId = idTailFrom(p.id);
      fetchOaResolver(doiResolver, oaId).then(function(oa){
        if (!oa) return;
        addOaResolverToHeader(p, oa);
        __HEADER_HTML_SNAPSHOT__ = $("paperHeaderMain").innerHTML;
      }).catch(function(){});
    }catch(e){}

    var guardUntil = Date.now() + 15000;
    (function loopGuard(){
      restoreHeaderIfNeeded();
      if (Date.now() < guardUntil) requestAnimationFrame(loopGuard);
    })();

    if (window.SE && SE.components && typeof SE.components.enhancePaperCards === "function") {
      SE.components.enhancePaperCards($("paperActions"));
    }

    var abstractHtml = formatAbstract(p.abstract_inverted_index);
    if (abstractHtml) {
      $("abstractBlock").innerHTML = '<h2>Abstract</h2><p>' + abstractHtml + '</p>';
    } else {
      $("abstractBlock").innerHTML = '<h2>Abstract</h2><p class="muted">Looking for an abstract…</p>';
    }

    checkVersionChip(p);
    loadHuggingFace(p);
    $("objectsBlock").innerHTML = '<h2>Research Objects</h2><p class="muted">Looking for code & data…</p>';
    var ros = [];
    try{
      ros = await harvestAndFilterResearchObjects(p);
      renderResearchObjectsUI(ros);
    }catch(e){
      $("objectsBlock").innerHTML = '<h2>Research Objects</h2><p class="muted">Could not retrieve links.</p>';
    }

    enhanceCodeLinks();
    renderJournalBlockSimple(p, source);
    renderReproducibilityScore(p, ros);
    checkLivingPaperChip(ros, normalizeDOI(doiFromWork(p)));

    var pmcid = pmcidFromWork(p);
    if (pmcid) loadFigures(pmcid);

    var doi = doiFromWork(p);
    if (doi) {
      if (!abstractHtml) loadAbstractFallback(doi);
      loadLinkedResources(doi);
      var oaPdf = getOpenAccessPdf(p);
      var hasOpenAccess = !!(get(p,"open_access.is_oa",false) || get(p,"best_oa_location.is_oa",false) || oaPdf);
      loadCitationContexts(doi);
    }
    loadAuthorNote(p);

    await renderJournalIntegrityBlock(p, source);
  }

  // ── Figures from Europe PMC (PMC papers only) ────────────────────────────
  async function loadFigures(pmcid) {
    var block = $("figuresBlock");
    if (!block) return;
    try {
      var res = await fetch(
        "https://www.ebi.ac.uk/europepmc/webservices/rest/" + encodeURIComponent(pmcid) + "/figures/json"
      );
      if (!res.ok) return;
      var data = await res.json();
      var figs = Array.isArray(data.figures) ? data.figures : [];
      var withImg = figs.filter(function(f){ return f.href; });
      if (!withImg.length) return;

      var graphical = withImg.filter(function(f){
        return /graphical/i.test(f.fig_type || "") || /graphical/i.test(f.label || "");
      });
      var regular = withImg.filter(function(f){
        return !/graphical/i.test(f.fig_type || "") && !/graphical/i.test(f.label || "");
      });

      var html = "<h2>Figures</h2>";

      if (graphical.length) {
        html += '<div class="figure-graphical-abstract">';
        graphical.forEach(function(f){
          html += '<figure class="paper-figure">'
            + '<img src="' + escapeHtml(f.href) + '" alt="' + escapeHtml(f.label || "Graphical abstract") + '" loading="lazy">'
            + (f.caption ? '<figcaption>' + escapeHtml(f.caption.slice(0,400)) + (f.caption.length > 400 ? "…" : "") + "</figcaption>" : "")
            + "</figure>";
        });
        html += "</div>";
      }

      if (regular.length) {
        html += '<div class="figures-grid">';
        regular.slice(0, 12).forEach(function(f){
          html += '<figure class="paper-figure" data-src="' + escapeHtml(f.href) + '">'
            + '<img src="' + escapeHtml(f.href) + '" alt="' + escapeHtml(f.label || "Figure") + '" loading="lazy">'
            + '<figcaption>'
            + (f.label ? "<strong>" + escapeHtml(f.label) + ".</strong> " : "")
            + (f.caption ? escapeHtml(f.caption.slice(0,200)) + (f.caption.length > 200 ? "…" : "") : "")
            + "</figcaption></figure>";
        });
        html += "</div>";
      }

      block.innerHTML = html;
      block.style.display = "";

      // Lightbox on click for grid figures
      block.querySelectorAll(".figures-grid .paper-figure img").forEach(function(img){
        img.addEventListener("click", function(){
          var ov = document.createElement("div");
          ov.className = "figure-lightbox-overlay";
          var big = document.createElement("img");
          big.src = img.src;
          big.alt = img.alt;
          ov.appendChild(big);
          ov.addEventListener("click", function(){ ov.remove(); });
          document.body.appendChild(ov);
        });
      });
    } catch(_) {}
  }

  // Load linked resources for a paper
  async function loadLinkedResources(doi) {
    const linkedSection = document.getElementById('linked-resources');
    if (!linkedSection) {
      // Create section if it doesn't exist
      const sidebar = document.querySelector('.paper-sidebar');
      if (sidebar) {
        const section = document.createElement('div');
        section.id = 'linked-resources';
        section.className = 'paper-section';
        sidebar.appendChild(section);
      }
    }
    
    try {
      const response = await fetch(`/api/paper/${encodeURIComponent(doi)}`);
      if (!response.ok) throw new Error('Failed to fetch resources');
      
      const data = await response.json();
      displayLinkedResources(data.linkedResources, data.reproducibilityScore);
    } catch (error) {
      console.error('Error loading linked resources:', error);
      const el = document.getElementById('linked-resources');
      if (el) {
        el.innerHTML = `
          <div class="error-message">
            <p>Could not load linked resources</p>
          </div>
        `;
      }
    }
  }
  
  function displayLinkedResources(resources, score) {
    const container = document.getElementById('linked-resources');
    if (!container) return;
    
    let html = '<h3>Linked Resources</h3>';
    
    // Reproducibility Score
    if (score) {
      const scoreColor = score.percentage >= 70 ? 'high' : score.percentage >= 40 ? 'medium' : 'low';
      html += `
        <div class="reproducibility-score ${scoreColor}">
          <div class="score-circle">
            <span class="score-number">${score.percentage}%</span>
            <span class="score-label">Reproducibility</span>
          </div>
          <div class="score-breakdown">
            <div class="score-item ${score.breakdown.hasOSF ? 'yes' : 'no'}">
              <span class="icon">${score.breakdown.hasOSF ? '✓' : '○'}</span>
              <span>OSF Project</span>
            </div>
            <div class="score-item ${score.breakdown.hasData ? 'yes' : 'no'}">
              <span class="icon">${score.breakdown.hasData ? '✓' : '○'}</span>
              <span>Data Available</span>
            </div>
            <div class="score-item ${score.breakdown.hasCode ? 'yes' : 'no'}">
              <span class="icon">${score.breakdown.hasCode ? '✓' : '○'}</span>
              <span>Code Available</span>
            </div>
          </div>
        </div>
      `;
    }
    
    // OSF Project
    if (resources.osf) {
      html += `
        <div class="resource-card osf-project">
          <div class="resource-header">
            <img src="https://osf.io/static/img/cos-white2.png" alt="OSF" class="resource-logo">
            <span class="resource-type">OSF Project</span>
          </div>
          <h4>${escapeHtml(resources.osf.title)}</h4>
          ${resources.osf.description ? `<p class="resource-description">${escapeHtml(resources.osf.description)}</p>` : ''}
          <a href="${safeHref(resources.osf.url)}" target="_blank" class="btn-resource">
            View Project Materials →
          </a>
        </div>
      `;
    }
    
    // Datasets
    if (resources.datasets.length > 0) {
      html += '<div class="resource-list">';
      html += `<h4>Datasets (${resources.datasets.length})</h4>`;
      resources.datasets.forEach(dataset => {
        html += `
          <div class="resource-item">
            <div class="resource-meta">
              <span class="resource-badge">${escapeHtml(dataset.source || "")}</span>
              ${dataset.publisher ? `<span class="resource-publisher">${escapeHtml(dataset.publisher)}</span>` : ''}
            </div>
            <a href="${safeHref(dataset.url)}" target="_blank" class="resource-link">
              ${escapeHtml(dataset.title || dataset.doi || "")}
            </a>
          </div>
        `;
      });
      html += '</div>';
    }
    
    // Code
    if (resources.code.length > 0) {
      html += '<div class="resource-list">';
      html += `<h4>Code (${resources.code.length})</h4>`;
      resources.code.forEach(code => {
        html += `
          <div class="resource-item">
            <span class="resource-badge">GitHub</span>
            <a href="${safeHref(code.url)}" target="_blank" class="resource-link">
              ${escapeHtml(code.name || code.url || "")}
            </a>
          </div>
        `;
      });
      html += '</div>';
    }
    
    // No resources
    if (!resources.osf && resources.datasets.length === 0 && resources.code.length === 0) {
      html += `
        <div class="no-resources">
          <p>No linked materials found</p>
          <p class="help-text">
            Are you the author? 
            <a href="mailto:contact@scienceecosystem.org">Add your materials</a>
          </p>
        </div>
      `;
    }
    
    container.innerHTML = html;
  }

  // ---------- Citation contexts ----------
  async function loadCitationContexts(doi) {
    const section = document.getElementById("citationContextsSection");
    if (!section || !doi) return;

    const list = document.getElementById("citationContextsList");
    if (list) list.innerHTML = "<p class='muted'>Loading citation contexts…</p>";

    try {
      const res = await fetch(`/api/paper/citation-contexts?doi=${encodeURIComponent(doi)}`);
      if (!res.ok) throw new Error("Failed to load citations");
      const data = await res.json();

      // Only genuine Semantic Scholar extracts are informative about HOW a
      // paper is cited — the OpenAlex-abstract fallback (source ===
      // "openalex_abstract") is just that paper's abstract opening, unrelated
      // to the actual citing sentence, so it doesn't belong in this section
      // at all. Filter it out rather than show it with a caveat.
      const contexts = (data.citationContexts || []).filter(c => c.source !== "openalex_abstract");
      const hasPeerReviews = data.peerReviews && data.peerReviews.length > 0;
      const hasCrossrefReviews = data.crossrefPeerReviews && data.crossrefPeerReviews.length > 0;
      const hasImpact = data.impact && (data.impact.patentCitations > 0 || (data.impact.clinicalTrials && data.impact.clinicalTrials.length > 0));

      if (!contexts.length && !hasPeerReviews && !hasCrossrefReviews && !hasImpact) {
        section.style.display = "none";
        return;
      }

      section.style.display = "block";
      const introEl = document.getElementById("citationContextsIntro");
      if (introEl) introEl.innerHTML = `The exact sentences where other papers cite this work — <strong id="citationCount">${contexts.length}</strong> citation contexts found via Semantic Scholar:`;

      document.getElementById("countAll").textContent = contexts.length;
      var foldN = document.getElementById("citationContextsFoldCount");
      if (foldN) foldN.textContent = contexts.length ? "(" + contexts.length + ")" : "";
      document.getElementById("countInfluential").textContent = contexts.filter(c => c.isInfluential).length;
      document.getElementById("countMethodology").textContent = contexts.filter(c => c.intent === "methodology").length;
      document.getElementById("countResult").textContent = contexts.filter(c => c.intent === "result").length;

      if (contexts.length > 0) {
        renderCitationContexts(contexts, "all");
        renderStanceSummary(contexts);
      } else if (list) {
        list.innerHTML = "<p class='muted'>No open-access citation snippets available yet.</p>";
      }

      document.querySelectorAll(".tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          const filter = btn.getAttribute("data-filter");
          renderCitationContexts(contexts, filter);
        });
      });

      if (hasCrossrefReviews) {
        renderCrossrefPeerReviews(data.crossrefPeerReviews);
        // Upgrade the sidebar's plain peer-review text into a link down to
        // the real reports, now that we know they exist. Doesn't touch
        // renderJournalBlockSimple()'s scoring logic — this fires after that
        // already ran, since Crossref data isn't known until this fetch
        // resolves.
        var peerLabel = document.getElementById("peerReviewIndicatorLabel");
        if (peerLabel) {
          peerLabel.innerHTML = '<a href="#crossrefPeerReviewsSection" style="color:inherit;">' + escapeHtml(peerLabel.textContent) + '</a>';
        }
      }

      if (hasPeerReviews) {
        renderPeerReviews(data.peerReviews);
      }

      if (hasImpact) {
        renderImpactData(data.impact);
      }
    } catch (e) {
      console.error("Citation contexts error:", e);
      section.style.display = "none";
    }
  }

  function renderCitationContexts(contexts, filter) {
    const list = document.getElementById("citationContextsList");
    if (!list) return;

    let filtered = contexts;
    if (filter === "influential") filtered = contexts.filter(c => c.isInfluential);
    else if (filter !== "all") filtered = contexts.filter(c => c.intent === filter);

    filtered.sort((a, b) => {
      if (a.isInfluential && !b.isInfluential) return -1;
      if (!a.isInfluential && b.isInfluential) return 1;
      return (b.year || 0) - (a.year || 0);
    });

    if (filtered.length === 0) {
      list.innerHTML = '<p class="muted">No citations found for this filter.</p>';
      return;
    }

    // Same paper-card design used everywhere else on the site — the
    // citation snippet ("background") takes the abstract's place, with the
    // same expand/collapse behavior, instead of the old bespoke markup.
    const hasComponent = !!(window.SE && SE.components && typeof SE.components.renderPaperCard === "function");
    list.innerHTML = filtered.map(c => {
      if (!hasComponent) {
        return `
        <article class="citation-context">
          <p class="citation-snippet">"${escapeHtml(c.snippet)}"</p>
          <cite class="citation-meta">
            <strong>From:</strong> <a href="${c.url || "#"}" target="_blank" rel="noopener">${escapeHtml(c.title)}</a>
            ${c.authors ? ` by ${escapeHtml(c.authors)}` : ""}
            ${c.year ? ` (${escapeHtml(c.year)})` : ""}
          </cite>
        </article>`;
      }
      const extraChips = [];
      if (c.intent) extraChips.push(`<span class="badge">${escapeHtml(c.intent)}</span>`);
      if (c.stance) extraChips.push(`<span class="stance-badge stance-${escapeHtml(c.stance.toLowerCase().replace(/\s+/g, "-"))}">${escapeHtml(c.stance)}</span>`);
      if (c.isInfluential) extraChips.push('<span class="badge badge-warn">Influential</span>');
      if (c.openAccessPdf) extraChips.push(`<a href="/pdf-viewer.html?pdf=${encodeURIComponent(c.openAccessPdf)}" target="_blank" class="badge badge-ok">Read PDF</a>`);

      const fakeWork = {
        id: null,
        display_name: c.title || "Untitled",
        publication_year: c.year || null,
        authorships: (c.authors || "").split(",").map(n => {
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
        extraChips,
      });
    }).join("");

    if (hasComponent && typeof SE.components.enhancePaperCards === "function") {
      SE.components.enhancePaperCards(list);
    }
  }

  function renderStanceSummary(contexts) {
    const el = document.getElementById("stanceSummary");
    if (!el) return;
    const withStance = contexts.filter(c => c.stance);
    if (!withStance.length) { el.style.display = "none"; return; }
    const counts = {};
    withStance.forEach(c => { counts[c.stance] = (counts[c.stance] || 0) + 1; });
    const order = ["Supports", "Challenges", "Corrects", "Extends", "Uses method", "Background"];
    const parts = order.filter(label => counts[label]).map(label => `${counts[label]} ${label.toLowerCase()}`);
    el.style.display = "";
    el.textContent = `${withStance.length} citation${withStance.length !== 1 ? "s" : ""} with AI-classified stance: ${parts.join(", ")}. Stance classified by AI from citation context — may be inaccurate.`;
  }

  // ---- Author response (Stage 2D) ----
  async function loadAuthorNote(work) {
    var section = document.getElementById("authorNoteSection");
    if (!section) return;
    var workId = idTailFrom(work.id);
    if (!workId) return;

    var note = null;
    try {
      var resp = await fetch("/api/paper/" + encodeURIComponent(workId) + "/author-note");
      if (resp.ok) {
        var data = await resp.json();
        note = data.note || null;
      }
    } catch(_) {}

    var sess = null;
    try { sess = await globalThis.SE_SESSION_PROMISE; } catch(_) {}

    // Client-side hint only — not authoritative. The server re-verifies
    // ownership on POST/DELETE via OpenAlex authorships, so a false positive
    // here just shows an edit UI that the server would reject anyway.
    var isLikelyAuthor = false;
    if (sess) {
      var myIds = [];
      if (sess.openalex_author_id) myIds.push(String(sess.openalex_author_id).trim());
      try {
        var claims = await fetch("/api/claims", { credentials: "include" }).then(function(r){ return r.ok ? r.json() : {}; });
        (claims.claims || []).forEach(function(c){ if (c.author_id) myIds.push(String(c.author_id).trim()); });
        (claims.merges || []).forEach(function(m){ if (m.merged_author_id) myIds.push(String(m.merged_author_id).trim()); });
      } catch(_) {}
      var paperAuthorTails = (work.authorships || [])
        .map(function(a){ return a.author && a.author.id ? idTailFrom(a.author.id) : null; })
        .filter(Boolean);
      isLikelyAuthor = myIds.some(function(id){ return paperAuthorTails.indexOf(idTailFrom(id)) !== -1; });
    }

    if (!note && !isLikelyAuthor) { section.style.display = "none"; return; }
    section.style.display = "";
    renderAuthorNoteView(workId, note, isLikelyAuthor);
  }

  function renderAuthorNoteView(workId, note, canEdit) {
    var section = document.getElementById("authorNoteSection");
    var html = '<h3 style="font-size:1rem; margin-bottom:.5rem;">Author’s note</h3>';
    if (note) {
      html += '<blockquote class="author-note-text" style="border-left:3px solid var(--primary,#0284c7); padding:.5rem .75rem; margin:0 0 .5rem; font-size:.9rem;">'
            + escapeHtml(note) + '</blockquote>';
    } else if (!canEdit) {
      return;
    } else {
      html += '<p class="muted" style="font-size:.85rem;">Add a note about how this paper has been cited — visible to all readers.</p>';
    }
    if (canEdit) {
      html += '<button type="button" id="authorNoteEditBtn" class="btn btn-secondary" style="font-size:.85rem;">'
            + (note ? "Edit note" : "Add note") + '</button>';
    }
    section.innerHTML = html;
    var editBtn = document.getElementById("authorNoteEditBtn");
    if (editBtn) editBtn.addEventListener("click", function(){ renderAuthorNoteEditor(workId, note); });
  }

  function renderAuthorNoteEditor(workId, existingNote) {
    var section = document.getElementById("authorNoteSection");
    section.innerHTML =
      '<h3 style="font-size:1rem; margin-bottom:.5rem;">Author’s note</h3>'
      + '<textarea id="authorNoteInput" maxlength="1000" rows="4" style="width:100%; font-size:.9rem; padding:.5rem;">' + escapeHtml(existingNote || "") + '</textarea>'
      + '<div style="display:flex; gap:.5rem; align-items:center; margin-top:.5rem;">'
      + '<button type="button" id="authorNoteSaveBtn" class="btn btn-primary" style="font-size:.85rem;">Save</button>'
      + '<button type="button" id="authorNoteCancelBtn" class="btn" style="font-size:.85rem;">Cancel</button>'
      + (existingNote ? '<button type="button" id="authorNoteDeleteBtn" class="btn" style="font-size:.85rem; color:#b91c1c;">Delete</button>' : '')
      + '<span class="muted" id="authorNoteCount" style="font-size:.78rem; margin-left:auto;"></span>'
      + '</div>';

    var input = document.getElementById("authorNoteInput");
    var countEl = document.getElementById("authorNoteCount");
    function updateCount(){ countEl.textContent = input.value.length + " / 1000"; }
    input.addEventListener("input", updateCount);
    updateCount();

    document.getElementById("authorNoteCancelBtn").addEventListener("click", function(){
      renderAuthorNoteView(workId, existingNote, true);
    });
    document.getElementById("authorNoteSaveBtn").addEventListener("click", async function(){
      var text = input.value.trim();
      if (!text) return;
      try {
        var resp = await fetch("/api/paper/" + encodeURIComponent(workId) + "/author-note", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ note: text }),
        });
        if (!resp.ok) { var err = await resp.json().catch(function(){ return {}; }); alert(err.error || "Failed to save note"); return; }
        renderAuthorNoteView(workId, text, true);
      } catch(_) { alert("Failed to save note"); }
    });
    var deleteBtn = document.getElementById("authorNoteDeleteBtn");
    if (deleteBtn) deleteBtn.addEventListener("click", async function(){
      if (!confirm("Remove this note?")) return;
      try {
        var resp = await fetch("/api/paper/" + encodeURIComponent(workId) + "/author-note", { method: "DELETE", credentials: "include" });
        if (!resp.ok) { alert("Failed to delete note"); return; }
        renderAuthorNoteView(workId, null, true);
      } catch(_) { alert("Failed to delete note"); }
    });
  }

  // Formal review reports (Crossref relation.has-review) — distinct from
  // renderPeerReviews() below, which is ScienceOpen's informal community
  // reviews. Reuses the same .peer-review* classes for a consistent look.
  function renderCrossrefPeerReviews(reviews) {
    const section = document.getElementById("crossrefPeerReviewsSection");
    const list = document.getElementById("crossrefPeerReviewsList");
    if (!section || !list) return;

    section.style.display = "block";
    list.innerHTML = reviews.map(r => {
      const meta = [];
      if (r.date) meta.push(new Date(r.date).toLocaleDateString());
      if (r.stage) meta.push(r.stage === "pre-publication" ? "pre-publication review" : "post-publication review");
      return `
      <article class="peer-review">
        <div class="peer-review-head">
          <strong>${escapeHtml(r.reviewer || "Reviewer")}</strong>
          ${r.articleStatus ? `<span class="badge">${escapeHtml(r.articleStatus)}</span>` : ""}
        </div>
        ${r.affiliation ? `<div class="muted" style="font-size:.85rem;">${escapeHtml(r.affiliation)}</div>` : ""}
        <p class="peer-review-text">${escapeHtml(r.competingInterests || "No competing-interest statement provided.")}</p>
        <small class="muted">${escapeHtml(meta.join(" · "))}</small>
        ${r.reportUrl ? ` · <a href="${escapeHtml(r.reportUrl)}" target="_blank" rel="noopener">Read full report →</a>` : ""}
      </article>
    `;
    }).join("");
  }

  function renderPeerReviews(reviews) {
    const section = document.getElementById("peerReviewsSection");
    const list = document.getElementById("peerReviewsList");
    if (!section || !list) return;

    section.style.display = "block";
    list.innerHTML = reviews.map(r => `
      <article class="peer-review">
        <div class="peer-review-head">
          <strong>${escapeHtml(r.reviewer)}</strong>
          <span>${r.rating ? `Rating: ${r.rating}/5` : ""}</span>
        </div>
        <p class="peer-review-text">${escapeHtml(r.comment || "No comment")}</p>
        <small class="muted">${r.date ? new Date(r.date).toLocaleDateString() : ""}</small>
      </article>
    `).join("");
  }

  function renderImpactData(impact) {
    const section = document.getElementById("impactSection");
    const data = document.getElementById("impactData");
    if (!section || !data) return;

    section.style.display = "block";

    const parts = [];
    if (impact.patentCitations > 0) {
      parts.push(`<p><strong>Cited in ${impact.patentCitations} patents</strong></p>`);
      if (impact.patents && impact.patents.length > 0) {
        parts.push('<ul>' + impact.patents.map(p =>
          `<li><a href="${p.url || "#"}" target="_blank">${escapeHtml(p.title || p.lens_id)}</a></li>`
        ).join("") + '</ul>');
      }
    }

    if (impact.clinicalTrials && impact.clinicalTrials.length > 0) {
      parts.push(`<p><strong>Referenced in ${impact.clinicalTrials.length} clinical trials</strong></p>`);
      parts.push('<ul>' + impact.clinicalTrials.map(t =>
        `<li><a href="${t.url || "#"}" target="_blank">${escapeHtml(t.title || t.trial_id)}</a></li>`
      ).join("") + '</ul>');
    }

    data.innerHTML = parts.join("");
  }
  

  async function renderGraphs(main, cited, citing){
    await renderConnectedGraph(main, cited, citing);
    repopulateHeaderIfEmpty();
    restoreHeaderIfNeeded();
  }

  // ---------- Related papers ----------
  async function fetchRelatedPapers(p){
    var ids = Array.isArray(p.related_works) ? p.related_works.slice(0, 10) : [];
    if (!ids.length) return [];
    var idList = ids.map(function(id){ return "https://openalex.org/" + String(id).split("/").pop(); }).join("|");
    try {
      var data = await getJSON(API + "/works?filter=ids.openalex:" + encodeURIComponent(idList) + "&per_page=10");
      return Array.isArray(data.results) ? data.results : [];
    } catch(e) { return []; }
  }

  function renderRelatedPapersSection(papers){
    var block = $("relatedBlock");
    if (!block) return;
    if (!papers.length) return;

    var hasComponent = !!(window.SE && SE.components && typeof SE.components.renderPaperCard === "function");
    var items = papers.slice(0, 8).map(function(w){
      var idTail = idTailFrom(w.id || "");
      var title  = escapeHtml(w.display_name || "Untitled");
      var year   = w.publication_year || "";
      var venue  = escapeHtml(get(w, "primary_location.source.display_name", "") || get(w, "host_venue.display_name", "") || "");
      if (hasComponent) return SE.components.renderPaperCard(w, { compact: true });
      return '<article class="result-card">'
        + '<h3 class="result-title"><a href="paper.html?id='+encodeURIComponent(idTail)+'">'+title+'</a>'
        + (year ? ' <span class="muted">('+year+')</span>' : '') + '</h3>'
        + (venue ? '<p class="muted">'+venue+'</p>' : '')
        + '</article>';
    });

    var section = document.createElement("details");
    section.className = "fold-section";
    section.innerHTML = '<summary><h2>Papers like this ' + foldCount(items.length) + '</h2><span class="fold-hint">Similar papers on the same topics</span></summary><div class="cards-wrap" id="relatedPapersList">' + items.join("") + '</div>';
    block.prepend(section);

    if (hasComponent && typeof SE.components.enhancePaperCards === "function") {
      SE.components.enhancePaperCards(section.querySelector("#relatedPapersList"));
    }
  }

  // ---------- Boot ----------
  async function boot(){
    var rawId = getParam("id");
    if (!rawId) {
      $("paperHeaderMain").innerHTML = "<p class='muted'>No paper specified.</p>";
      return;
    }

    // The static "Loading paper…" text never updates on its own, so under
    // real OpenAlex retry/backoff (rate-limited, slow network) the page can
    // sit there for 10-20+ seconds looking identical to a fresh page load.
    // One delayed, self-guarding hint — only fires if still on the plain
    // loading text 5s in, and the next line naturally stops it mattering
    // once real content (or an error) replaces this element's innerHTML.
    var headerEl = $("paperHeaderMain");
    var slowHintTimer = setTimeout(function () {
      if (headerEl && headerEl.textContent.trim() === "Loading paper…") {
        headerEl.innerHTML = "Loading paper…<p class=\"muted\" style=\"margin-top:.5rem;font-size:.85rem;\">Taking longer than usual — retrying…</p>";
      }
    }, 5000);

    try {
      var paper = await fetchPaperData(rawId);
      clearTimeout(slowHintTimer);
      var source = await fetchSourceFromPaper(paper);
      await renderPaper(paper, source);

      var lists = await Promise.all([
        fetchCitedPapers(paper.referenced_works || []).catch(function(){ return []; }),
        fetchCitingPapers(paper.id).catch(function(){ return []; })
      ]);
      var cited = lists[0], citing = lists[1];

      window.__GRAPH_CTX__ = { main: paper, cited: cited, citing: citing };
      await renderGraphs(paper, cited, citing);

      fetchRelatedPapers(paper).then(function(related){ renderRelatedPapersSection(related); }).catch(function(){});

    } catch (e) {
      clearTimeout(slowHintTimer);
      console.error(e);
      $("paperHeaderMain").innerHTML = "<p class='muted'>Error loading paper details.</p>";
      restoreHeaderIfNeeded();
    }

  }

  document.addEventListener("DOMContentLoaded", boot);

  // ── Hover preview cards ───────────────────────────────────────────────────────
  (function(){
    var card = null;
    var hideTimer = null;
    var fetchCache = Object.create(null);

    function getCard(){
      if (!card){
        card = document.createElement("div");
        card.id = "hoverPreviewCard";
        card.setAttribute("role","tooltip");
        document.body.appendChild(card);
        card.addEventListener("mouseenter", function(){ clearTimeout(hideTimer); });
        card.addEventListener("mouseleave", hideCard);
      }
      return card;
    }

    function hideCard(){
      hideTimer = setTimeout(function(){
        if (card) { card.style.display = "none"; card.innerHTML = ""; }
      }, 150);
    }

    function positionCard(anchorEl){
      var c = getCard();
      var rect = anchorEl.getBoundingClientRect();
      var scrollY = window.scrollY || document.documentElement.scrollTop;
      var scrollX = window.scrollX || document.documentElement.scrollLeft;
      c.style.display = "block";
      c.style.visibility = "hidden"; // measure first, then show
      var cardW = 280;
      var cardH = c.offsetHeight || 140;
      // Prefer below anchor; flip above if not enough space below
      var spaceBelow = window.innerHeight - rect.bottom;
      var top, left;
      if (spaceBelow >= cardH + 16 || spaceBelow >= rect.top) {
        top = rect.bottom + scrollY + 8;
      } else {
        top = rect.top + scrollY - cardH - 8;
      }
      left = rect.left + scrollX;
      if (left + cardW > window.innerWidth - 16) left = window.innerWidth - cardW - 16;
      if (left < 8) left = 8;
      if (top < scrollY + 8) top = scrollY + 8;
      c.style.top = top + "px";
      c.style.left = left + "px";
      c.style.visibility = "";
    }

    function fmt(n){ return n != null ? Number(n).toLocaleString() : null; }

    function renderAuthor(data){
      var name = data.display_name || "Unknown";
      // OpenAlex: last_known_institutions (a list); the old singular field is gone.
      var lkis = Array.isArray(data.last_known_institutions) ? data.last_known_institutions : [];
      var aff  = lkis.map(function(i){ return i && i.display_name; }).filter(Boolean).slice(0, 2).join(" · ") || null;
      var works = fmt(data.works_count);
      var cites = fmt(data.cited_by_count);
      var orcid = data.orcid ? data.orcid.replace("https://orcid.org/","") : null;
      return '<div class="hp-name">'+escapeHtml(name)+'</div>'
           + (aff  ? '<div class="hp-sub">'+escapeHtml(aff)+'</div>' : '')
           + '<div class="hp-stats">'
           + (works ? '<span>'+works+' works</span>' : '')
           + (cites ? '<span>'+cites+' citations</span>' : '')
           + '</div>'
           + (orcid ? '<div class="hp-meta">ORCID '+escapeHtml(orcid)+'</div>' : '');
    }

    function renderInstitution(data){
      var name    = data.display_name || "Unknown";
      var country = data.country_code || null;
      var type    = data.type || null;
      var works   = fmt(data.works_count);
      var cites   = fmt(data.cited_by_count);
      var homepage = data.homepage_url || null;
      return '<div class="hp-name">'+escapeHtml(name)+'</div>'
           + '<div class="hp-sub">'+(type ? escapeHtml(type) : '')+(country ? ' · '+escapeHtml(country) : '')+'</div>'
           + '<div class="hp-stats">'
           + (works ? '<span>'+works+' works</span>' : '')
           + (cites ? '<span>'+cites+' citations</span>' : '')
           + '</div>'
           + (homepage ? '<div class="hp-meta">'+escapeHtml(homepage)+'</div>' : '');
    }

    function renderJournal(data){
      var name      = data.display_name || "Unknown";
      var publisher = data.host_organization_name || null;
      var issn      = (data.issn_l) || (data.issn && data.issn[0]) || null;
      var works     = fmt(data.works_count);
      var cites     = fmt(data.cited_by_count);
      var isOA      = data.is_oa;
      return '<div class="hp-name">'+escapeHtml(name)+'</div>'
           + (publisher ? '<div class="hp-sub">'+escapeHtml(publisher)+'</div>' : '')
           + '<div class="hp-stats">'
           + (works ? '<span>'+works+' papers</span>' : '')
           + (cites ? '<span>'+cites+' citations</span>' : '')
           + (isOA  ? '<span class="hp-oa">Open Access</span>' : '')
           + '</div>'
           + (issn  ? '<div class="hp-meta">ISSN '+escapeHtml(issn)+'</div>' : '');
    }

    async function fetchPreview(type, id){
      var key = type+":"+id;
      if (fetchCache[key]) return fetchCache[key];
      var url;
      var mailto = "mailto=scienceecosystem@icloud.com";
      if (type === "author")      url = API + "/authors/" + encodeURIComponent(id)
        + "?"+mailto+"&select=display_name,last_known_institutions,works_count,cited_by_count,orcid";
      else if (type === "institution") url = API + "/institutions/" + encodeURIComponent(id)
        + "?"+mailto+"&select=display_name,country_code,type,works_count,cited_by_count,homepage_url";
      else if (type === "journal") url = API + "/sources/" + encodeURIComponent(id)
        + "?"+mailto+"&select=display_name,host_organization_name,issn_l,issn,works_count,cited_by_count,is_oa";
      else return null;
      var r = await fetch(url);
      if (!r.ok) return null;
      var data = await r.json();
      fetchCache[key] = data;
      return data;
    }

    function showLoading(anchorEl){
      var c = getCard();
      c.innerHTML = '<div class="hp-loading">Loading…</div>';
      positionCard(anchorEl);
    }

    function showData(type, data, anchorEl){
      var c = getCard();
      var inner = type === "author"      ? renderAuthor(data)
                : type === "institution" ? renderInstitution(data)
                : renderJournal(data);
      c.innerHTML = inner;
      positionCard(anchorEl);
    }

    document.addEventListener("mouseover", function(e){
      var el = e.target.closest("a[data-preview-type]");
      if (!el) return;
      clearTimeout(hideTimer);
      var type = el.getAttribute("data-preview-type");
      var id   = el.getAttribute("data-preview-id");
      if (!type || !id) return;
      var key = type+":"+id;
      if (fetchCache[key]){
        showData(type, fetchCache[key], el);
      } else {
        showLoading(el);
        fetchPreview(type, id).then(function(data){
          if (!data){ hideCard(); return; }
          showData(type, data, el);
        }).catch(function(){ hideCard(); });
      }
    });

    document.addEventListener("mouseout", function(e){
      var el = e.target.closest("a[data-preview-type]");
      if (!el) return;
      var relTarget = e.relatedTarget;
      if (relTarget && (relTarget === card || (card && card.contains(relTarget)))) return;
      hideCard();
    });
  })();

})();
