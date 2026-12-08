(function(){
  if (document.body?.dataset.page !== "library") return;

  // Helpers
  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
  const esc=(s)=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");

  // Render title HTML safely — allows only inline formatting tags (<i>,<em>,<b>,<strong>,<sub>,<sup>)
  const titleHtml=(raw)=>{
    if(!raw) return '';
    const s=String(raw).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return s
      .replace(/&lt;\/(i|em|b|strong|sub|sup)&gt;/gi,'</$1>')
      .replace(/&lt;(i|em|b|strong|sub|sup)\s*&gt;/gi,'<$1>');
  };

  // Small SVG type icons for the item table
  const _T_DOC=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><rect x=".5" y=".5" width="10" height="12" rx="1" stroke="#7b8ea0"/><line x1="2" y1="4" x2="9" y2="4" stroke="#7b8ea0"/><line x1="2" y1="6.5" x2="9" y2="6.5" stroke="#7b8ea0"/><line x1="2" y1="9" x2="6.5" y2="9" stroke="#7b8ea0"/></svg>`;
  const _T_BOOK=`<svg width="12" height="13" viewBox="0 0 12 13" fill="none" style="display:block;margin:auto"><rect x=".5" y=".5" width="11" height="12" rx="1" stroke="#7b8ea0"/><line x1="3.5" y1=".5" x2="3.5" y2="12.5" stroke="#7b8ea0"/></svg>`;
  const _T_CONF=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><rect x=".5" y=".5" width="10" height="12" rx="1" stroke="#2e7f9f"/><line x1="2" y1="4" x2="9" y2="4" stroke="#2e7f9f"/><line x1="2" y1="6.5" x2="9" y2="6.5" stroke="#2e7f9f"/></svg>`;
  const _T_PRE=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><rect x=".5" y=".5" width="10" height="12" rx="1" stroke="#7c3aed"/><line x1="2" y1="4" x2="9" y2="4" stroke="#7c3aed"/><line x1="2" y1="6.5" x2="9" y2="6.5" stroke="#7c3aed"/><line x1="2" y1="9" x2="6.5" y2="9" stroke="#7c3aed"/></svg>`;
  const _T_DISS=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><rect x=".5" y=".5" width="10" height="12" rx="1" stroke="#b45309"/><circle cx="5.5" cy="7" r="2" stroke="#b45309"/></svg>`;
  const _T_DATA=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><ellipse cx="5.5" cy="3" rx="4.5" ry="2" stroke="#6b7280"/><path d="M1 3v7c0 1.1 2 2 4.5 2s4.5-.9 4.5-2V3" stroke="#6b7280"/><path d="M1 7c0 1.1 2 2 4.5 2s4.5-.9 4.5-2" stroke="#6b7280"/></svg>`;
  const _T_NOTE=`<svg width="11" height="13" viewBox="0 0 11 13" fill="none" style="display:block;margin:auto"><path d="M.5 1.5a1 1 0 0 1 1-1h6l3 3v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-10z" stroke="#c2861a"/><path d="M7.5.7V4h3.3" stroke="#c2861a"/></svg>`;
  // Paperclip — standalone file items' type icon, and the "has attached files" marker in the table
  const _T_FILE=`<svg width="12" height="13" viewBox="0 0 12 13" fill="none" style="display:block;margin:auto"><path d="M10 6.2 6.1 10.1a2.6 2.6 0 0 1-3.7-3.7l4.4-4.4a1.7 1.7 0 0 1 2.5 2.5L4.9 8.9a.8.8 0 0 1-1.2-1.2L7.6 3.8" stroke="#7b8ea0" stroke-linecap="round"/></svg>`;
  const TYPE_ICON_MAP={'journal-article':_T_DOC,'review':_T_DOC,'letter':_T_DOC,'editorial':_T_DOC,'other':_T_DOC,'book':_T_BOOK,'book-chapter':_T_BOOK,'conference-paper':_T_CONF,'preprint':_T_PRE,'dissertation':_T_DISS,'dataset':_T_DATA,'report':_T_DOC,'note':_T_NOTE,'webpage':_T_DOC,'file':_T_FILE};
  function typeIcon(t){ return TYPE_ICON_MAP[t]||_T_DOC; }

  // Small PDF badge SVG
  const CLIP_BADGE=(n)=>`<span title="${n} attached file${n===1?'':'s'}" style="display:inline-flex;align-items:center;gap:1px;font-size:.62rem;color:#64748b;">${_T_FILE.replace('display:block;margin:auto','display:inline-block')}${n>1?n:''}</span>`;
  const PDF_BADGE=`<svg width="13" height="15" viewBox="0 0 13 15" fill="none" style="display:block;margin:auto"><rect width="13" height="15" rx="2" fill="#dc2626"/><text x="6.5" y="10.5" text-anchor="middle" font-size="5.5" font-family="Inter,sans-serif" font-weight="700" fill="white">PDF</text></svg>`;

  // ---- Toast notifications (replaces alert()) ----
  function toast(msg, type="info", ms=3000){
    const c=$("#toastContainer"); if(!c) return;
    const t=document.createElement("div");
    const bg=type==="error"?"#b91c1c":type==="success"?"#15803d":"#1e3a5f";
    t.style.cssText=`background:${bg};color:#fff;padding:.65rem 1rem;border-radius:8px;font-size:.9rem;max-width:320px;box-shadow:0 4px 12px rgba(0,0,0,.2);pointer-events:auto;opacity:0;transition:opacity .2s;`;
    t.textContent=msg;
    c.appendChild(t);
    requestAnimationFrame(()=>{ t.style.opacity="1"; });
    setTimeout(()=>{ t.style.opacity="0"; setTimeout(()=>t.remove(), 200); }, ms);
  }

  // ---- Collection picker modal (replaces prompt()) ----
  function showCollectionPicker(onPick){
    const overlay=$("#colPickerOverlay"); if(!overlay) return;
    const list=$("#colPickerList");
    const search=$("#colPickerSearch");
    search.value="";
    overlay.style.display="flex";
    search.focus();

    const rowStyle='padding:.6rem 1rem;cursor:pointer;border-bottom:1px solid #f3f4f6;user-select:none;display:flex;align-items:center;gap:.3rem;';
    function renderList(filter=""){
      const f=filter.toLowerCase();
      const active=collections.filter(c=>!c.deleted_at);
      if (f){
        // Searching flattens the tree — depth/collapse state isn't useful
        // once you're typing a name to jump straight to it.
        const matches=active.filter(c=>c.name.toLowerCase().includes(f));
        list.innerHTML=matches.length
          ? matches.map(c=>`<li data-id="${c.id}" style="${rowStyle}" onmouseenter="this.style.background='#f8fafc'" onmouseleave="this.style.background=''">${esc(c.name)}</li>`).join("")
          : `<li style="padding:.6rem 1rem;color:#6b7280;">No collections</li>`;
        return;
      }
      if (!active.length){
        list.innerHTML=`<li style="padding:.6rem 1rem;color:#6b7280;">No collections</li>`;
        return;
      }
      // Default view: a real collapsible tree, every folder closed to
      // start — with many nested subfolders, showing everything expanded
      // at once is as hard to scan as a flat list.
      const byParent=new Map();
      active.forEach(c=>{
        const k=c.parent_id!=null?String(c.parent_id):"root";
        if(!byParent.has(k)) byParent.set(k,[]);
        byParent.get(k).push(c);
      });
      list.innerHTML="";
      (function addBranch(parentKey, depth, container){
        (byParent.get(parentKey)||[]).forEach(c=>{
          const hasChildren=byParent.has(String(c.id));
          const li=document.createElement("li");
          li.dataset.id=c.id;
          li.style.cssText=rowStyle;
          li.style.marginLeft=(depth*16)+"px";
          li.innerHTML=`<button type="button" data-toggle="${c.id}" style="width:18px;flex:0 0 18px;border:none;background:none;cursor:${hasChildren?"pointer":"default"};color:#64748b;font-size:.7rem;padding:0;text-align:center;" ${hasChildren?"":"disabled"}>${hasChildren?"▸":""}</button><span style="flex:1 1 auto;">${esc(c.name)}</span>`;
          container.appendChild(li);
          if (hasChildren){
            const childWrap=document.createElement("ul");
            childWrap.style.cssText="list-style:none;margin:0;padding:0;";
            childWrap.hidden=true;
            container.appendChild(childWrap);
            li.querySelector("[data-toggle]").addEventListener("click", (ev)=>{
              ev.stopPropagation();
              const open=childWrap.hidden;
              childWrap.hidden=!open;
              ev.currentTarget.textContent=open?"▾":"▸";
              if (open && !childWrap.childElementCount) addBranch(String(c.id), depth+1, childWrap);
            });
          }
        });
      })("root", 0, list);
    }
    renderList();
    search.oninput=()=>renderList(search.value);

    function close(){ overlay.style.display="none"; search.oninput=null; list.onclick=null; }
    $("#colPickerCancel").onclick=close;
    overlay.onclick=(e)=>{ if(e.target===overlay) close(); };

    list.onclick=(e)=>{
      const li=e.target.closest("li[data-id]"); if(!li) return;
      close();
      onPick(Number(li.getAttribute("data-id")));
    };

    $("#colPickerNew").onclick=async()=>{
      const nm=search.value.trim()||"New collection";
      close();
      const col=await api("/api/collections",{method:"POST",body:JSON.stringify({name:nm,parent_id:null})});
      await safeRefreshCollections(); renderTree();
      startInlineRename({id:col.id,name:col.name});
      onPick(col.id);
    };
  }

  // ---- Item type config ----
  const ITEM_TYPES = {
    "journal-article": { label: "Journal Article", bibtex: "article",   fields: ["volume","issue","pages","issn"] },
    "review":          { label: "Review",           bibtex: "article",   fields: ["volume","issue","pages","issn"] },
    "book":            { label: "Book",             bibtex: "book",      fields: ["publisher","isbn","edition"] },
    "book-chapter":    { label: "Book Chapter",     bibtex: "incollection", fields: ["publisher","isbn","pages"] },
    "conference-paper":{ label: "Conference Paper", bibtex: "inproceedings", fields: ["conference","pages"] },
    "preprint":        { label: "Preprint",         bibtex: "misc",      fields: ["repository","arxiv_id"] },
    "dataset":         { label: "Dataset",          bibtex: "misc",      fields: ["publisher","repository"] },
    "dissertation":    { label: "Dissertation",     bibtex: "phdthesis", fields: ["institution"] },
    "report":          { label: "Report",           bibtex: "techreport",fields: ["publisher"] },
    "letter":          { label: "Letter",           bibtex: "article",   fields: ["volume","issue","pages"] },
    "editorial":       { label: "Editorial",        bibtex: "article",   fields: ["volume","issue","pages"] },
    "other":           { label: "Other",            bibtex: "misc",      fields: [] },
    "note":            { label: "Note",              bibtex: "misc",      fields: [] },
    "webpage":         { label: "Web Page",          bibtex: "misc",      fields: ["url","accessed"] },
    "file":            { label: "File",              bibtex: "misc",      fields: [] },
  };
  // Standalone notes and files have nothing to cite — kept out of citation/bibliography exports
  const NON_CITABLE_TYPES = new Set(["note","file"]);
  const EXTRA_LABELS = {
    volume:"Volume", issue:"Issue", pages:"Pages", issn:"ISSN",
    publisher:"Publisher", isbn:"ISBN", edition:"Edition",
    conference:"Conference", repository:"Repository",
    arxiv_id:"arXiv ID", institution:"Institution",
    url:"URL", accessed:"Accessed",
  };

  // item.venue holds the journal for articles, but the containing book for a
  // chapter (same as OpenAlex imports, where a chapter's source is the book)
  function venueLabel(type) {
    return type === "book-chapter" ? "Book title" : "Journal";
  }

  function getItemType(item) {
    return item.item_type && ITEM_TYPES[item.item_type] ? item.item_type : "journal-article";
  }
  function getExtraFields(item) {
    if (!item.extra_fields) return {};
    if (typeof item.extra_fields === "string") {
      try { return JSON.parse(item.extra_fields); } catch { return {}; }
    }
    return item.extra_fields || {};
  }

  // ---- Citation formatters (lightweight, no deps) ----
  function splitName(full){
    const s=String(full||"").trim();
    if(s.includes(",")){ const [f,...r]=s.split(","); return {family:f.trim(),given:r.join(",").trim()}; }
    const parts=s.split(/\s+/); const family=parts.pop()||""; return {family,given:parts.join(" ")};
  }
  // item.authors is stored as a single string. Every automated import path
  // (Zotero sync, OpenAlex add, add-by-DOI) joins full names with ", " —
  // e.g. "Carsten F. Dormann, Stanislaus J. Schymanski, …" — and the manual
  // edit field asks for the same "First Last, First Last" order. Older manual
  // entries may still use "Last, First; Last, First". Splitting on comma
  // unconditionally (the old behavior here) swallowed an entire multi-author
  // string into one "name" and produced garbage initials for every paper
  // with 3+ authors. Semicolon presence disambiguates which convention is in use.
  function splitAuthors(str){
    const s=String(str||"").trim();
    if(!s) return [];
    if(s.includes(";")) return s.split(";").map(x=>x.trim()).filter(Boolean);
    return s.split(",").map(x=>x.trim()).filter(Boolean);
  }
  function fmtBibTeX(item){
    const ef = getExtraFields(item);
    const typ = ITEM_TYPES[getItemType(item)] || ITEM_TYPES["journal-article"];
    const authors=splitAuthors(item.authors).map(a=>{ const p=splitName(a.trim()); return p.family+(p.given?", "+p.given:""); });
    const key=((authors[0]||"").split(",")[0]||"key").replace(/\s+/g,"")+(item.year||"")+(item.title||"").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,10);
    const venueKey = typ.bibtex==="book"||typ.bibtex==="phdthesis" ? "  publisher" : (typ.bibtex==="inproceedings"||typ.bibtex==="incollection" ? "  booktitle" : "  journal");
    return [`@${typ.bibtex}{${key},`,
      `  title={${esc(item.title||"")}},`,
      authors.length?`  author={${authors.join(" and ")}},`:"",
      item.venue?`${venueKey}={${item.venue}},`:"",
      ef.conference?`  booktitle={${ef.conference}},`:"",
      item.year?`  year={${item.year}},`:"",
      ef.volume?`  volume={${ef.volume}},`:"",
      ef.issue?`  number={${ef.issue}},`:"",
      ef.pages?`  pages={${ef.pages}},`:"",
      ef.publisher?`  publisher={${ef.publisher}},`:"",
      ef.institution?`  school={${ef.institution}},`:"",
      ef.isbn?`  isbn={${ef.isbn}},`:"",
      ef.arxiv_id?`  eprint={${ef.arxiv_id}},archivePrefix={arXiv},`:"",
      item.doi?`  doi={${item.doi}},`:"",
      ef.url?`  url={${ef.url}},`:"",
      ef.accessed?`  note={Accessed: ${ef.accessed}},`:"",
      "}"].filter(Boolean).join("\n");
  }
  // Real, publisher-authoritative BibTeX when the item has a DOI (via
  // components.js's fetchRealBibTeX, which does DOI content negotiation
  // against Crossref) — correct entry type, complete venue/volume/pages,
  // proper name handling ("van Bijsterveldt" etc.), none of which our own
  // fmtBibTeX() above can guarantee since it's built from whatever fields
  // happen to be in our own DB. Falls back to fmtBibTeX() for DOI-less
  // items or if the fetch fails — every call site already handles a
  // synchronous fmtBibTeX() result, so this only changes what feeds it.
  async function realOrLocalBibTeX(item){
    if (item.doi && globalThis.SE?.components?.fetchRealBibTeX){
      const real = await globalThis.SE.components.fetchRealBibTeX(item.doi);
      if (real) return real;
    }
    return fmtBibTeX(item);
  }
  function authorInitials(given){
    return given.split(/\s+/).filter(Boolean).map(n=>n[0].toUpperCase()+".").join(" ");
  }
  function fmtAPA(item){
    const ef = getExtraFields(item);
    const authors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=authors.map(a=>{ const p=splitName(a); return p.given?`${p.family}, ${authorInitials(p.given)}`:p.family; });
    let authorStr="";
    if(names.length===1) authorStr=names[0];
    else if(names.length===2) authorStr=names.join(", & ");
    else if(names.length>2) authorStr=names.slice(0,-1).join(", ")+", & "+names[names.length-1];
    const year=item.year?`(${item.year}). `:"";
    const title=(item.title||"").trim();
    const venue=item.venue?` *${item.venue}*`:"";
    const volIss = ef.volume ? (ef.issue ? `, *${ef.volume}*(${ef.issue})` : `, *${ef.volume}*`) : "";
    const pages = ef.pages ? `, ${ef.pages}` : "";
    const doi=item.doi?` https://doi.org/${item.doi}`:"";
    const publisher=ef.publisher?` ${ef.publisher}.`:"";
    const institution=ef.institution?` ${ef.institution}.`:"";
    const repo=ef.repository?` ${ef.repository}.`:"";
    const arxiv=ef.arxiv_id?` arXiv:${ef.arxiv_id}`:"";
    const typeStr = getItemType(item);
    let source="";
    if(typeStr==="book"||typeStr==="report") source=publisher;
    else if(typeStr==="book-chapter") source=`${item.venue?` In *${item.venue}*`:""}${ef.pages?` (pp. ${ef.pages})`:""}.${publisher}`;
    else if(typeStr==="dissertation") source=institution;
    else if(typeStr==="preprint") source=repo+arxiv;
    else source=`${venue}${volIss}${pages}.`;
    return `${authorStr?authorStr+" ":""}${year}${title}.${source}${doi}`.trim();
  }
  function fmtMLA(item){
    const ef = getExtraFields(item);
    const authors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=authors.map(a=>{ const p=splitName(a); return p.given?`${p.family}, ${p.given}`:p.family; });
    let authorStr="";
    if(names.length===1) authorStr=names[0];
    else if(names.length===2) authorStr=`${names[0]}, and ${authors[1]}`;
    else if(names.length>2) authorStr=`${names[0]}, et al.`;
    const title=item.title?`"${item.title}."`: "";
    const venue=item.venue?` *${item.venue}*,`:"";
    const vol=ef.volume?(ef.issue?` vol. ${ef.volume}, no. ${ef.issue},`:` vol. ${ef.volume},`):"";
    const pages=ef.pages?` pp. ${ef.pages},`:"";
    const year=item.year?` ${item.year}.`:"";
    const doi=item.doi?` doi:${item.doi}.`:"";
    return `${authorStr?authorStr+". ":""}${title}${venue}${vol}${pages}${year}${doi}`.trim();
  }
  function fmtRIS(item){
    const authors=splitAuthors(item.authors);
    const ef=getExtraFields(item);
    const typ=getItemType(item);
    return [typ==="webpage"?"TY  - ELEC":(typ==="book-chapter"?"TY  - CHAP":"TY  - JOUR"),
      ...authors.map(a=>{ const p=splitName(a.trim()); return "AU  - "+p.family+(p.given?", "+p.given:""); }),
      "TI  - "+(item.title||""),
      item.venue?(typ==="webpage"||typ==="book-chapter"?"T2  - ":"JO  - ")+item.venue:"",
      ef.pages?"SP  - "+ef.pages:"",
      ef.publisher?"PB  - "+ef.publisher:"",
      item.year?"PY  - "+item.year:"",
      item.doi?"DO  - "+item.doi:"",
      ef.url?"UR  - "+ef.url:"",
      ef.accessed?"Y2  - "+ef.accessed:"",
      "ER  - "].filter(Boolean).join("\n");
  }
  function fmtChicago(item){
    const ef=getExtraFields(item);
    const rawAuthors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=rawAuthors.map((a,i)=>{ const p=splitName(a); return i===0?(p.given?`${p.family}, ${p.given}`:p.family):(p.given?`${p.given} ${p.family}`:p.family); });
    let authorStr="";
    if(names.length===1) authorStr=names[0];
    else if(names.length<=3) authorStr=names.slice(0,-1).join(", ")+" and "+names[names.length-1];
    else authorStr=names[0]+" et al.";
    const year=item.year?`${item.year}`:"n.d.";
    const title=item.title?`"${item.title}."`: "";
    const venue=item.venue?` *${item.venue}*`:"";
    const vol=ef.volume?(ef.issue?` ${ef.volume}, no. ${ef.issue}`:" "+ef.volume):"";
    const pages=ef.pages?`: ${ef.pages}`:"";
    const doi=item.doi?` https://doi.org/${item.doi}`:"";
    return `${authorStr?authorStr+". ":""}${year}. ${title}${venue}${vol}${pages}.${doi}`.trim();
  }
  function fmtVancouver(item){
    const ef=getExtraFields(item);
    const rawAuthors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=rawAuthors.map(a=>{ const p=splitName(a); const initials=(p.given||"").split(/\s+/).filter(Boolean).map(n=>n[0].toUpperCase()).join(""); return p.family+(initials?" "+initials:""); });
    const authorStr=names.length>6?names.slice(0,6).join(", ")+" et al.":names.join(", ");
    const vol=ef.volume?`${ef.volume}`:"";
    const iss=ef.issue?`(${ef.issue})`:"";
    const pages=ef.pages?`:${ef.pages}`:"";
    const year=item.year?` ${item.year}`:""
    const venue=item.venue?` ${item.venue}.`:"";
    const doi=item.doi?` doi:${item.doi}`:"";
    return `${authorStr?authorStr+". ":""}${item.title||""}. ${venue}${year}${vol?";"+vol:""}${iss}${pages}.${doi}`.replace(/\s{2,}/g," ").trim();
  }
  function fmtIEEE(item){
    const ef=getExtraFields(item);
    const rawAuthors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=rawAuthors.map(a=>{ const p=splitName(a); const initials=(p.given||"").split(/\s+/).filter(Boolean).map(n=>n[0].toUpperCase()+".").join(" "); return initials?`${initials} ${p.family}`:p.family; });
    let authorStr="";
    if(names.length===1) authorStr=names[0];
    else if(names.length===2) authorStr=`${names[0]} and ${names[1]}`;
    else authorStr=names.slice(0,-1).join(", ")+", and "+names[names.length-1];
    const title=item.title?`"${item.title},"`: "";
    const venue=item.venue?` *${item.venue}*,`:"";
    const vol=ef.volume?` vol. ${ef.volume},`:"";
    const iss=ef.issue?` no. ${ef.issue},`:"";
    const pages=ef.pages?` pp. ${ef.pages},`:"";
    const year=item.year?` ${item.year}.`:"";
    const doi=item.doi?` doi: ${item.doi}.`:"";
    return `${authorStr?authorStr+", ":""}${title}${venue}${vol}${iss}${pages}${year}${doi}`.trim();
  }
  function fmtHarvard(item){
    const ef=getExtraFields(item);
    const rawAuthors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=rawAuthors.map(a=>{ const p=splitName(a); return p.given?`${p.family}, ${p.given.split(/\s+/).filter(Boolean).map(n=>n[0].toUpperCase()+".").join(" ")}`:p.family; });
    let authorStr="";
    if(names.length===1) authorStr=names[0];
    else if(names.length===2) authorStr=`${names[0]} and ${names[1]}`;
    else authorStr=names.slice(0,-1).join(", ")+" and "+names[names.length-1];
    const year=item.year?`(${item.year}) `:"";
    const title=item.title?`'${item.title}',`:"";
    const venue=item.venue?` *${item.venue}*,`:"";
    const volIss=ef.volume?(ef.issue?` ${ef.volume}(${ef.issue}),`:` ${ef.volume},`):"";
    const pages=ef.pages?` pp. ${ef.pages}.`:" ";
    const doi=item.doi?` doi: ${item.doi}.`:"";
    return `${authorStr?authorStr+" ":""}${year}${title}${venue}${volIss}${pages}${doi}`.trim();
  }
  function fmtNature(item){
    const ef=getExtraFields(item);
    const rawAuthors=splitAuthors(item.authors).map(a=>a.trim()).filter(Boolean);
    const names=rawAuthors.map(a=>{ const p=splitName(a); const initials=(p.given||"").split(/\s+/).filter(Boolean).map(n=>n[0].toUpperCase()+".").join(""); return p.family+(initials?", "+initials:""); });
    const authorStr=names.length>5?names.slice(0,5).join(", ")+" et al.":names.join(", ");
    const title=item.title||"";
    const venue=item.venue?` *${item.venue}*`:"";
    const vol=ef.volume?` **${ef.volume}**,`:",";
    const pages=ef.pages?` ${ef.pages}`:"";
    const year=item.year?` (${item.year})`:""
    const doi=item.doi?` https://doi.org/${item.doi}`:"";
    return `${authorStr?authorStr+". ":""}${title}.${venue}${vol}${pages}${year}.${doi}`.trim();
  }
  const CITE_FMT_MAP={apa:fmtAPA,mla:fmtMLA,chicago:fmtChicago,harvard:fmtHarvard,vancouver:fmtVancouver,ieee:fmtIEEE,nature:fmtNature};
  function buildBibliography(list, fmt){
    const f=CITE_FMT_MAP[fmt]||fmtAPA;
    return list.map(it=>f(it)).join("\n\n");
  }
  function downloadText(filename, content, mime="text/plain"){
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([content],{type:mime}));
    a.download=filename; document.body.appendChild(a); a.click();
    setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(a.href); },500);
  }
  async function api(path, opts={}){
    const isFormData = opts.body instanceof FormData;
    const defaultHeaders = isFormData ? {} : { "Content-Type":"application/json" };
    const res = await fetch(path,{
      credentials:"include",
      headers:{ ...defaultHeaders, ...(opts.headers||{}) },
      ...opts
    });
    if(!res.ok) throw new Error(await res.text().catch(()=>res.statusText));
    const ct=res.headers.get("content-type")||"";
    return ct.includes("application/json")?res.json():res.text();
  }

  // State
  let collections=[];    // {id,name,parent_id,deleted_at?}
  let items=[];          // {id,title,authors,year,venue,cited_by,tags?,doi?,deleted_at?,collection_ids?}
  let currentCollectionId=null; // null = All Items; special: "__duplicates__", "__trash__"
  let currentSelection=null;
  let selectedIds=new Set();   // multi-select set
  let lastClickId=null;        // anchor for shift-click range
  let lastRenderedView=[];     // ordered view array for range selection
  let collapsedCollectionIds=new Set(
    JSON.parse(localStorage.getItem("se_lib_collapsed_cols")||"[]").map(String)
  ); // folders the user has collapsed, like Zotero's tree

  // ---- Configurable columns (Zotero-style: Title is fixed, everything
  // else is opt-in via the "Columns" picker, persisted per browser) ----
  const OPTIONAL_COLUMNS = [
    { key:"authors",    label:"Authors",    sortKey:"authors",    get:it=>esc(authorsSurnameDisplay(it.authors)) },
    { key:"year",       label:"Year",       sortKey:"year",       get:it=>esc(it.year??"-") },
    { key:"venue",      label:"Venue",      sortKey:"venue",      get:it=>esc(it.venue||"-") },
    { key:"doi",        label:"DOI",        sortKey:"doi",        get:it=>esc(it.doi||"-") },
    { key:"citedBy",    label:"Citations",  sortKey:"cited_by",   get:it=>esc(it.cited_by??"-") },
    { key:"readStatus", label:"Status",     sortKey:"read_status",get:it=>esc(it.read_status||"-") },
    { key:"tags",       label:"Tags",       sortKey:null,         get:it=>(Array.isArray(it.tags)?it.tags:[]).map(t=>`<span class="tag-chip-mini">${esc(t)}</span>`).join(" ")||"-" },
  ];
  const DEFAULT_VISIBLE_COLUMNS = ["authors","year"]; // matches the table's previous fixed shape
  function loadVisibleColumns(){
    try{
      const saved = JSON.parse(localStorage.getItem("se_lib_visible_cols")||"null");
      if(Array.isArray(saved)) return new Set(saved.filter(k=>OPTIONAL_COLUMNS.some(c=>c.key===k)));
    }catch{}
    return new Set(DEFAULT_VISIBLE_COLUMNS);
  }
  let visibleColsState = loadVisibleColumns();
  function setVisibleColumns(nextSet){
    visibleColsState = nextSet;
    localStorage.setItem("se_lib_visible_cols", JSON.stringify([...nextSet]));
    renderColumnsPanel();
    renderTableHead();
    renderTable();
  }
  let openMenu=null;
  let tagFilterTerms=[];
  // Full-text-inside-PDF search state. Kept separate from the instant,
  // in-memory title/author/venue/abstract filter in applyFilters() below —
  // PDF body text isn't loaded into `items` client-side (could be large
  // per file), so this is queried from a server endpoint on a debounce and
  // unioned in. pdfSearchQuery guards against a slow response for query N
  // still being applied after the user has already typed query N+1.
  let pdfSearchMatchIds=new Set();
  let pdfSearchQuery="";
  let pdfSearchDebounceTimer=null;
  let _renderTagPanel=null; // set after init, called by renderTable
  let zoteroStatus=null;
  let zoteroUserId=null;

  // Bootstrap
  window.addEventListener("DOMContentLoaded", async()=>{
    try{ if(globalThis.SE_SESSION?.syncHeader) await globalThis.SE_SESSION.syncHeader(); }catch{}
    await checkPendingInvite(); // must resolve before the first collections load so a freshly-joined collection shows up
    await refreshEverything();
    bindUI();
    initResizers();
    initCollapsibleSections();
  });

  // Tags/Zotero sidebar sections start closed (just a header + arrow) so they
  // don't crowd out Collections, which stays open. State persists per-browser.
  function initCollapsibleSections(){
    $$(".lib-collapse").forEach(section=>{
      const key=section.getAttribute("data-collapse-key");
      const storeKey=`se_lib_collapse_${key}`;
      const isOpen=localStorage.getItem(storeKey)==="1";
      section.classList.toggle("open", isOpen);
      const header=section.querySelector(".lib-collapse-header");
      header?.addEventListener("click",()=>{
        const nowOpen=!section.classList.contains("open");
        section.classList.toggle("open", nowOpen);
        localStorage.setItem(storeKey, nowOpen?"1":"0");
      });
    });
  }

  async function refreshEverything(){
    await Promise.all([safeRefreshCollections(), safeRefreshItems(), safeRefreshZoteroStatus()]);
    renderTree();
    renderTable();
  }

  // ---- Collections ----
  async function safeRefreshCollections(){
    try{
      const data = await api("/api/collections");
      collections = Array.isArray(data)?data:(Array.isArray(data?.collections)?data.collections:[]);
      collections.sort((a,b)=>(a?.name||"").localeCompare(b?.name||""));
    }catch(e){ collections=[]; console.error("collections load failed",e); }
  }
  function byParentMap(list){
    const m=new Map();
    for(const c of list){
      const k = c?.parent_id==null?"root":String(c.parent_id);
      if(!m.has(k)) m.set(k,[]);
      m.get(k).push(c);
    }
    return m;
  }

  function buildContextMenu(defs, anchorEl){
    closeAnyMenu();
    const m=document.createElement("div");
    m.className="context-menu";
    m.innerHTML=`<ul>${defs.map(d=>`<li data-act="${d.act}">${esc(d.label)}</li>`).join("")}</ul>`;
    document.body.appendChild(m);
    const rect=anchorEl.getBoundingClientRect();
    requestAnimationFrame(()=>{
      m.style.left=`${Math.min(rect.left, window.innerWidth - m.offsetWidth - 12)}px`;
      m.style.top =`${rect.bottom+6}px`;
    });
    m.addEventListener("click",ev=>{
      const act=ev.target?.dataset?.act; if(!act) return;
      defs.find(d=>d.act===act)?.onClick?.();
      closeAnyMenu();
    });
    setTimeout(()=>{
      const onDoc=(ev)=>{ if(!m.contains(ev.target)) closeAnyMenu(); };
      const onEsc =(ev)=>{ if(ev.key==="Escape") closeAnyMenu(); };
      document.addEventListener("click",onDoc,{once:true});
      document.addEventListener("keydown",onEsc,{once:true});
    },0);
    openMenu=m;
  }
  function buildContextMenuAt(defs, x, y){
    closeAnyMenu();
    const m=document.createElement("div");
    m.className="context-menu";
    m.innerHTML=`<ul>${defs.map(d=>`<li data-act="${d.act}">${esc(d.label)}</li>`).join("")}</ul>`;
    document.body.appendChild(m);
    requestAnimationFrame(()=>{
      const left = Math.min(x, window.innerWidth - m.offsetWidth - 12);
      const top  = Math.min(y, window.innerHeight - m.offsetHeight - 12);
      m.style.left = `${left}px`;
      m.style.top  = `${top}px`;
    });
    m.addEventListener("click",ev=>{
      const act=ev.target?.dataset?.act; if(!act) return;
      defs.find(d=>d.act===act)?.onClick?.();
      closeAnyMenu();
    });
    setTimeout(()=>{
      const onDoc=(ev)=>{ if(!m.contains(ev.target)) closeAnyMenu(); };
      const onEsc =(ev)=>{ if(ev.key==="Escape") closeAnyMenu(); };
      document.addEventListener("click",onDoc,{once:true});
      document.addEventListener("keydown",onEsc,{once:true});
    },0);
    openMenu=m;
  }
  function closeAnyMenu(){ if(openMenu){ openMenu.remove(); openMenu=null; } }

  async function addItemToCollection(id){
    showCollectionPicker(async(cid)=>{
      try{
        await api(`/api/collections/${cid}/items`,{method:"POST",body:JSON.stringify({id})});
        await safeRefreshItems(); renderTable();
        const col=collections.find(c=>c.id===cid);
        toast(`Added to "${col?.name||"collection"}"`, "success");
      }catch(e){ toast("Could not add to collection: "+e.message,"error"); }
    });
  }

  async function removeItemFromCollection(id, collectionId){
    if(!collectionId) return;
    await api(`/api/collections/${collectionId}/items/${encodeURIComponent(id)}`,{method:"DELETE"});
    await safeRefreshItems(); renderTable();
  }

  async function moveItemToTrash(id){
    try{ await api(`/api/trash/items`,{method:"POST",body:JSON.stringify({id})}); }
    catch{ try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({deleted_at:new Date().toISOString()})}); }catch{} }
    await safeRefreshItems(); renderTable(); await renderInspector(id);
  }

  async function restoreItem(id){
    try{ await api(`/api/trash/restore`,{method:"POST",body:JSON.stringify({type:"item",id})}); }
    catch{ try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({deleted_at:null})}); }catch{} }
    await safeRefreshItems(); renderTable(); await renderInspector(id);
  }

  async function deleteItemForever(id){
    try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"DELETE"}); }
    catch{ try{ await api(`/api/trash/items`,{method:"DELETE",body:JSON.stringify({id})}); }catch{} }
    items = items.filter(x=>String(x.id)!==String(id));
    renderTable(); $("#inspectorBody").innerHTML=`<p class="muted" style="padding:.75rem;">Select an item…</p>`;
  }

  function buildMenuForItem(item, ev){
    const openAlexId = item.openalex_id || item.id || "";
    const localPdf = item.local_pdf_path ? `/api/library/pdf?paper_id=${encodeURIComponent(item.id)}` : null;
    const pdfUrl = localPdf || item.pdf_url || null;
    const defs=[
      {act:"open-paper",label:"Open paper page",onClick: ()=>{ location.href=`paper.html?id=${encodeURIComponent(openAlexId)}`; }},
      ...(pdfUrl ? [{act:"open-pdf",label:"Open in PDF viewer",onClick: ()=>{
        const openAlexId = item.openalex_id || item.id || "";
        const viewerUrl = openAlexId
          ? `pdf-viewer.html?id=${encodeURIComponent(openAlexId)}&pdf=${encodeURIComponent(pdfUrl)}`
          : `pdf-viewer.html?pdf=${encodeURIComponent(pdfUrl)}`;
        window.open(viewerUrl,"_blank");
      }}] : []),
      {act:"add-col",label:"Add to collection…",onClick: async()=>{ await addItemToCollection(item.id); }},
      ...((currentCollectionId && typeof currentCollectionId==="number") ? [{act:"remove-col",label:"Remove from this collection",onClick: async()=>{ await removeItemFromCollection(item.id, currentCollectionId); }}] : []),
      ...(!item.deleted_at ? [{act:"trash",label:"Move to Trash",onClick: async()=>{ await moveItemToTrash(item.id); }}] : [{act:"restore",label:"Restore",onClick: async()=>{ await restoreItem(item.id); }}]),
      ...(item.deleted_at ? [{act:"delete",label:"Delete permanently",onClick: async()=>{ await deleteItemForever(item.id); }}] : [])
    ];
    buildContextMenuAt(defs, ev.clientX, ev.clientY);
  }

  function startInlineRename(c){
    // Find the .name span inside the row for this collection
    const row=$(`#collectionsTree .row[data-id="${CSS.escape(String(c.id))}"]`);
    if(!row) return;
    const nameSpan=row.querySelector(".name");
    if(!nameSpan) return;
    const prev=nameSpan.textContent;
    const inp=document.createElement("input");
    inp.value=prev;
    inp.className="input";
    inp.style.cssText="font-size:.83rem;padding:.1rem .3rem;width:100%;min-width:0;";
    nameSpan.replaceWith(inp);
    inp.focus(); inp.select();
    let committed=false;
    const commit=async()=>{
      if(committed) return; committed=true;
      const nm=inp.value.trim();
      if(!nm||nm===prev){ await safeRefreshCollections(); renderTree(); return; }
      try{
        await api(`/api/collections/${c.id}`,{method:"PATCH",body:JSON.stringify({name:nm})});
        await safeRefreshCollections(); renderTree();
        toast("Renamed","success");
      }catch(e){ committed=false; toast("Rename failed: "+e.message,"error"); await safeRefreshCollections(); renderTree(); }
    };
    inp.addEventListener("keydown",async(ev)=>{
      if(ev.key==="Enter"){ ev.preventDefault(); await commit(); }
      if(ev.key==="Escape"){ committed=true; await safeRefreshCollections(); renderTree(); }
    });
    inp.addEventListener("blur",commit);
  }

  function selectAllInCollection(collectionId){
    const list = collectionId==null
      ? items.filter(it=>!it.deleted_at)
      : (()=>{ const idSet=descendantCollectionIds(collectionId); return items.filter(it=>!it.deleted_at&&(it.collection_ids||[]).some(cid=>idSet.has(cid))); })();
    if(!list.length){ toast("No items in this collection","error"); return; }
    currentCollectionId=collectionId; selectedIds=new Set(list.map(it=>String(it.id)));
    renderTree(); renderTable();
    renderMultiSelectPanel();
  }

  function buildMenuForCollection(c, anchorEl){
    // Container-management actions (rename/move/trash/new-subcollection)
    // are owner-only — an editor can contribute items to a shared
    // collection but shouldn't restructure or delete it out from under
    // everyone else. The server enforces this too (PATCH/DELETE
    // /api/collections/:id stay owner-scoped); this just keeps the menu
    // from offering actions that would 403/404 anyway.
    const isOwner = !c.role || c.role === "owner";
    const defs=[
      {act:"select-all",label:"Select all (for bibliography)",onClick: ()=>{ selectAllInCollection(c.id); }},
      {act:"shared-items",label:"Browse shared items",onClick: ()=>{ showSharedItemsDialog(c); }},
    ];
    if (isOwner){
      defs.push(
        {act:"share",label:"Share…",onClick: ()=>{ showShareDialog(c); }},
        {act:"new",label:"New subcollection",onClick: async()=>{
          // Create a placeholder collection and immediately rename it inline
          const col=await api("/api/collections",{method:"POST",body:JSON.stringify({name:"New collection",parent_id:c.id})});
          await safeRefreshCollections(); renderTree();
          startInlineRename({id:col.id,name:col.name});
        }},
        {act:"ren",label:"Rename",onClick: ()=>{ startInlineRename(c); }},
        {act:"move",label:"Move to…",onClick: async()=>{
          showCollectionPicker(async(parent_id)=>{
            if(parent_id===c.id){ toast("Cannot move under itself","error"); return; }
            await api(`/api/collections/${c.id}`,{method:"PATCH",body:JSON.stringify({parent_id})});
            await safeRefreshCollections(); renderTree(); toast("Moved","success");
          });
        }},
        {act:"trash",label:"Move to Trash",onClick: async()=>{
          // Soft delete collection
          try{
            await api(`/api/trash/collections`,{method:"POST",body:JSON.stringify({id:c.id})});
          }catch{ // fallback: mark deleted via PATCH if your API supports; otherwise delete (last resort)
            try{ await api(`/api/collections/${c.id}`,{method:"PATCH",body:JSON.stringify({deleted_at:new Date().toISOString()})}); }catch{}
          }
          if(currentCollectionId===c.id) currentCollectionId=null;
          await safeRefreshCollections(); renderTree(); renderTable();
        }},
      );
    }
    buildContextMenu(defs, anchorEl);
  }

  // ---- Shared libraries ----
  // Real shared collections: collection_items now carries its own display
  // fields (see server/index.js migration comment) so every member sees the
  // full pool regardless of who added what — not just items that also
  // happen to be in the viewer's own personal library_items.
  async function showShareDialog(c){
    const overlay=$("#shareOverlay");
    $("#shareColName").textContent=c.name;
    $("#shareLinkResult").style.display="none";
    $("#shareLinkInput").value="";
    overlay.style.display="flex";

    async function loadMembers(){
      const list=$("#shareMembersList");
      list.innerHTML=`<li class="muted" style="padding:.5rem .75rem;">Loading…</li>`;
      try{
        const members=await api(`/api/collections/${c.id}/members`);
        list.innerHTML = members.length
          ? members.map(m=>`
            <li style="display:flex;justify-content:space-between;align-items:center;padding:.4rem .75rem;border-bottom:1px solid #f3f4f6;font-size:.85rem;">
              <span>${esc(m.name||m.orcid)} <span class="muted">(${esc(m.role)}${m.accepted_at?'':' · pending'})</span></span>
              <button class="btn btn-secondary" data-remove-orcid="${esc(m.orcid)}" style="font-size:.75rem;padding:.15rem .4rem;">Remove</button>
            </li>`).join("")
          : `<li class="muted" style="padding:.5rem .75rem;">No one else has access yet.</li>`;
        list.querySelectorAll("[data-remove-orcid]").forEach(btn=>{
          btn.addEventListener("click", async()=>{
            await api(`/api/collections/${c.id}/members/${encodeURIComponent(btn.getAttribute("data-remove-orcid"))}`,{method:"DELETE"});
            loadMembers();
          });
        });
      }catch(e){ list.innerHTML=`<li class="muted" style="padding:.5rem .75rem;">Could not load members.</li>`; }
    }
    loadMembers();

    $("#shareGenerateBtn").onclick=async()=>{
      const role=$("#shareRoleSelect").value;
      try{
        const res=await api(`/api/collections/${c.id}/invite`,{method:"POST",body:JSON.stringify({role})});
        const url=`${location.origin}/library.html?join=${encodeURIComponent(res.token)}`;
        $("#shareLinkInput").value=url;
        $("#shareLinkResult").style.display="block";
      }catch(e){ toast("Could not create invite link","error"); }
    };
    $("#shareCopyBtn").onclick=async()=>{
      try{ await navigator.clipboard.writeText($("#shareLinkInput").value); toast("Link copied","success"); }catch(e){}
    };
    $("#shareCloseBtn").onclick=()=>{ overlay.style.display="none"; };
    overlay.onclick=(e)=>{ if(e.target===overlay) overlay.style.display="none"; };
  }

  async function showSharedItemsDialog(c){
    const overlay=$("#sharedItemsOverlay");
    $("#sharedColName").textContent=c.name;
    const isOwner = !c.role || c.role === "owner";
    const canEdit = isOwner || c.role === "editor";
    $("#sharedAddRow").style.display = canEdit ? "flex" : "none";
    overlay.style.display="flex";

    async function load(){
      const list=$("#sharedItemsList");
      list.innerHTML=`<li class="muted" style="padding:.5rem .75rem;">Loading…</li>`;
      try{
        const sharedItems=await api(`/api/collections/${c.id}/items`);
        list.innerHTML = sharedItems.length
          ? sharedItems.map(it=>`
            <li style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding:.5rem .75rem;border-bottom:1px solid #f3f4f6;">
              <div style="min-width:0;">
                <a href="paper.html?id=${encodeURIComponent(it.openalex_id||it.id)}" style="font-size:.9rem;" target="_blank">${esc(it.title||"Untitled")}</a>
                <div class="muted" style="font-size:.78rem;">${esc([it.authors,it.year,it.venue].filter(Boolean).join(" · "))}</div>
              </div>
              ${canEdit?`<button class="btn btn-secondary" data-remove-id="${esc(it.id)}" style="font-size:.75rem;padding:.15rem .4rem;flex-shrink:0;">Remove</button>`:""}
            </li>`).join("")
          : `<li class="muted" style="padding:.5rem .75rem;">No items yet.</li>`;
        list.querySelectorAll("[data-remove-id]").forEach(btn=>{
          btn.addEventListener("click", async()=>{
            await api(`/api/collections/${c.id}/items/${encodeURIComponent(btn.getAttribute("data-remove-id"))}`,{method:"DELETE"});
            load();
          });
        });
      }catch(e){ list.innerHTML=`<li class="muted" style="padding:.5rem .75rem;">Could not load items.</li>`; }
    }
    load();

    $("#sharedAddBtn").onclick=async()=>{
      const raw=$("#sharedAddInput").value.trim();
      if(!raw) return;
      try{
        const meta=await api("/api/library/add-by-doi",{method:"POST",body:JSON.stringify({identifier:raw})}).catch(()=>null);
        const item = meta?.item;
        // add-by-doi returns {duplicate:true, existing_id} with NO item
        // object when this DOI is already in the caller's own library (a
        // real, common response shape — caught live: sending the raw DOI
        // string as a fallback title here produced a garbage row). Send
        // just the resolved id in that case and let the server's own
        // backfill-from-library_items fallback (POST /api/collections/:id/
        // items, server/index.js) fill in the real title/authors/etc.
        const idToAdd = item?.id || meta?.existing_id || raw;
        await api(`/api/collections/${c.id}/items`,{method:"POST",body:JSON.stringify(item
          ? { id:item.id, title:item.title, doi:item.doi, year:item.year, venue:item.venue, authors:item.authors, openalex_id:item.openalex_id }
          : { id: idToAdd })});
        $("#sharedAddInput").value="";
        load();
        toast("Added","success");
      }catch(e){ toast("Could not add item","error"); }
    };
    $("#sharedItemsCloseBtn").onclick=()=>{ overlay.style.display="none"; };
    overlay.onclick=(e)=>{ if(e.target===overlay) overlay.style.display="none"; };
  }

  // Detect ?join=<token> on page load and offer to accept the invite.
  async function checkPendingInvite(){
    const url=new URL(location.href);
    const token=url.searchParams.get("join");
    if(!token) return;
    url.searchParams.delete("join");
    history.replaceState({}, "", url.toString());
    try{
      const res=await api("/api/collections/accept-invite",{method:"POST",body:JSON.stringify({token})});
      toast(res.already_owner ? `You already own "${res.collection.name}"` : `Joined "${res.collection.name}"`, "success");
      await safeRefreshCollections(); renderTree();
    }catch(e){
      toast("That invite link is invalid or has expired","error");
    }
  }

  function setupRootKebab(){
    const root=$("#rootKebab"); if(!root) return;
    root.addEventListener("click",(ev)=>{
      ev.stopPropagation();
      buildContextMenu([
        {act:"new-root",label:"New collection",onClick: async()=>{
          const col=await api("/api/collections",{method:"POST",body:JSON.stringify({name:"New collection",parent_id:null})});
          await safeRefreshCollections(); renderTree();
          startInlineRename({id:col.id,name:col.name});
        }},
        {act:"empty-trash",label:"Empty Trash",onClick: async()=>{
          try{ await api("/api/trash/empty",{method:"POST"}); }catch{}
          await refreshEverything();
        }},
      ], root);
    });
  }

  function buildTreeDom(){
    const m = byParentMap(collections.filter(c=>!c.deleted_at)); // hide trashed from normal list
    const ul=document.createElement("ul"); ul.className="tree";

    // Virtual sections: Duplicates + Trash
    const virtDupLi=document.createElement("li");
    const virtDup=document.createElement("div");
    virtDup.className="virtual-h"; virtDup.textContent="Virtual";
    virtDupLi.appendChild(virtDup);
    ul.appendChild(virtDupLi);

    const dupLi=document.createElement("li");
    if(currentCollectionId==="__duplicates__") dupLi.classList.add("active");
    dupLi.innerHTML=`<div class="row" data-virt="dup">
      <svg class="tree-icon" viewBox="0 0 16 16" fill="none"><rect x="5" y="1" width="9" height="11" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="2" y="4" width="9" height="11" rx="1" stroke="currentColor" stroke-width="1.2" fill="white"/></svg>
      <span class="name">Duplicates</span>
      <button class="kebab" title="Options" aria-haspopup="menu">···</button>
    </div>`;
    dupLi.querySelector(".row").addEventListener("click",()=>{ currentCollectionId="__duplicates__"; selectedIds=new Set(); renderTree(); renderTable(); });
    ul.appendChild(dupLi);

    const trashLi=document.createElement("li");
    if(currentCollectionId==="__trash__") trashLi.classList.add("active");
    trashLi.innerHTML=`<div class="row" data-virt="trash">
      <svg class="tree-icon" viewBox="0 0 16 16" fill="none"><polyline points="3,5 3,14 13,14 13,5" stroke="currentColor" stroke-width="1.2"/><line x1="1" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1.2"/><line x1="6" y1="8" x2="6" y2="12" stroke="currentColor" stroke-width="1"/><line x1="10" y1="8" x2="10" y2="12" stroke="currentColor" stroke-width="1"/><path d="M6 5V3h4v2" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>
      <span class="name">Trash</span>
      <button class="kebab" title="Trash options" aria-haspopup="menu">···</button>
    </div>`;
    trashLi.querySelector(".row").addEventListener("click",()=>{ currentCollectionId="__trash__"; selectedIds=new Set(); renderTree(); renderTable(); });
    trashLi.querySelector(".kebab").addEventListener("click",(ev)=>{
      ev.stopPropagation();
      buildContextMenu([
        {act:"restore-all",label:"Restore all",onClick: async()=>{
          try{ await api("/api/trash/restore",{method:"POST",body:JSON.stringify({scope:"all"})}); }catch{}
          await refreshEverything();
        }},
        {act:"empty",label:"Empty Trash",onClick: async()=>{
          try{ await api("/api/trash/empty",{method:"POST"}); }catch{}
          await refreshEverything();
        }},
      ], ev.currentTarget);
    });
    ul.appendChild(trashLi);

    // Root: All Items
    const allLi=document.createElement("li");
    if(currentCollectionId==null) allLi.classList.add("active");
    const allCount=items.filter(it=>!it.deleted_at).length;
    allLi.innerHTML=`<div class="row" data-root="1">
      <svg class="tree-icon" viewBox="0 0 16 16" fill="none"><path d="M2 4h4l2 2h6v7H2z" stroke="currentColor" stroke-width="1.2"/></svg>
      <span class="name">My Library</span>
      <span class="tree-count">${allCount}</span>
      <button class="kebab" title="Options" aria-haspopup="menu">···</button>
    </div>`;
    allLi.querySelector(".row").addEventListener("click",()=>{ currentCollectionId=null; selectedIds=new Set(); renderTree(); renderTable(); });
    allLi.querySelector(".kebab").addEventListener("click",(ev)=>{
      ev.stopPropagation();
      buildContextMenu([
        {act:"select-all",label:"Select all (for bibliography)",onClick: ()=>{ selectAllInCollection(null); }},
        {act:"new-root",label:"New collection",onClick: async()=>{
          const col=await api("/api/collections",{method:"POST",body:JSON.stringify({name:"New collection",parent_id:null})});
          await safeRefreshCollections(); renderTree();
          startInlineRename({id:col.id,name:col.name});
        }},
      ], ev.currentTarget);
    });
    ul.appendChild(allLi);

    // Actual collections
    (function renderBranch(parentKey, depth){
      for(const c of (m.get(parentKey)||[])){
        const li=document.createElement("li");
        if(currentCollectionId===c.id) li.classList.add("active");
        const descIds=descendantCollectionIds(c.id);
        const cnt=items.filter(it=>!it.deleted_at&&(it.collection_ids||[]).some(cid=>descIds.has(cid))).length;
        const hasChildren=(m.get(String(c.id))||[]).length>0;
        const isCollapsed=collapsedCollectionIds.has(String(c.id));
        const arrow=hasChildren
          ?`<button type="button" class="tree-arrow" title="${isCollapsed?'Expand':'Collapse'}" style="background:none;border:none;cursor:pointer;padding:0;margin:0;width:16px;height:16px;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#6b7280;">
              <svg width="9" height="9" viewBox="0 0 9 9" fill="none" style="transform:rotate(${isCollapsed?'0':'90'}deg);transition:transform .12s;pointer-events:none;"><path d="M2 1l4.5 3.5L2 8" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>
            </button>`
          :`<span style="width:16px;flex-shrink:0;"></span>`;
        const isSharedWithMe = c.role && c.role !== "owner";
        const sharedBadge = isSharedWithMe
          ? `<span class="muted" title="Shared with you (${esc(c.role)})" style="font-size:.68rem;border:1px solid #d1d5db;border-radius:4px;padding:0 .25rem;flex-shrink:0;">shared</span>`
          : "";
        li.innerHTML=`<div class="row" data-id="${String(c.id)}" style="padding-left:${Math.max(0,depth)*14}px;">
          ${arrow}
          <svg class="tree-icon" viewBox="0 0 16 16" fill="none"><path d="M1 4h5l2 2h7v7H1z" stroke="currentColor" stroke-width="1.2"/></svg>
          <span class="name" title="${esc(c.name)}">${esc(c.name)}</span>
          ${sharedBadge}
          ${cnt?`<span class="tree-count">${cnt}</span>`:''}
          <button type="button" class="kebab" title="Collection options" aria-haspopup="menu">···</button>
        </div>`;
        const row=li.querySelector(".row");
        const keb=li.querySelector(".kebab");
        const arrowBtn=li.querySelector(".tree-arrow");
        arrowBtn?.addEventListener("click",(ev)=>{
          ev.preventDefault();
          ev.stopPropagation();
          const key=String(c.id);
          if(collapsedCollectionIds.has(key)) collapsedCollectionIds.delete(key);
          else collapsedCollectionIds.add(key);
          localStorage.setItem("se_lib_collapsed_cols", JSON.stringify([...collapsedCollectionIds]));
          renderTree();
        }, {capture:true});
        row.addEventListener("click",(ev)=>{
          if(ev.target.closest(".kebab")||ev.target.closest(".tree-arrow")) return;
          // A collection shared with me (not owned) has items scattered
          // across every member's own private library_items — the personal-
          // library table view (below) can only ever show items that also
          // happen to be in MY OWN library, so it'd look wrong/incomplete
          // for anything I don't own. Open the real shared-pool view instead.
          if(isSharedWithMe){ showSharedItemsDialog(c); return; }
          currentCollectionId=c.id; selectedIds=new Set(); renderTree(); renderTable();
        });
        row.addEventListener("dblclick",(ev)=>{ if(ev.target.closest(".kebab")||ev.target.closest(".tree-arrow")) return; ev.stopPropagation(); startInlineRename(c); });
        keb.addEventListener("click",(ev)=>{ ev.stopPropagation(); buildMenuForCollection(c,keb); });
        ul.appendChild(li);
        if(!isCollapsed) renderBranch(String(c.id), depth+1);
      }
    })("root",0);

    return ul;
  }

  function renderTree(){
    const host=$("#collectionsTree");
    host.innerHTML="";
    host.appendChild(buildTreeDom());
    setupRootKebab();
    wireCollectionDropTargets();
  }

  // new buttons (header + sidebar)
  function bindNewCollectionButtons(){
    const act=async()=>{
      const parent_id = currentCollectionId && currentCollectionId!=="__trash__" && currentCollectionId!=="__duplicates__" ? currentCollectionId : null;
      const col=await api("/api/collections",{method:"POST",body:JSON.stringify({name:"New collection",parent_id})});
      await safeRefreshCollections(); renderTree();
      startInlineRename({id:col.id,name:col.name});
    };
    $("#newCollectionBtn")?.addEventListener("click",act);
    $("#newCollectionBtnLeft")?.addEventListener("click",act);
  }

  // ---- Items & virtual views ----
  async function safeRefreshItems(){
    try{
      const data=await api("/api/library/full");
      items = Array.isArray(data)?data:(Array.isArray(data?.items)?data.items:[]);
    }catch(e){
      items=[]; console.error("items load failed",e);
      const tbody=$("#itemsTbody"); if(tbody) tbody.innerHTML = `<tr><td colspan="${2+visibleColumns().size+1}" class="muted">Could not load items.</td></tr>`;
    }
  }

  async function safeRefreshZoteroStatus(){
    try{
      const data = await api("/api/integrations/zotero/status");
      zoteroStatus = data || null;
      zoteroUserId = data?.zotero_user_id || null;
    }catch(e){
      zoteroStatus = null;
      zoteroUserId = null;
    }
    renderZoteroPanel();
  }

  function renderZoteroPanel(){
    const el = $("#zoteroPanel");
    if (!el) return;

    const heading = `<div class="z-heading">
      <svg class="z-logo" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="32" height="32" rx="4" fill="#CC2936"/><path d="M6 9h20v3L12 23h14v3H6v-3l14-11H6V9z" fill="#fff"/></svg>
      Zotero
    </div>`;

    if (!zoteroStatus?.connected) {
      el.innerHTML = `${heading}
        <div class="z-hint">Paste your <a href="https://www.zotero.org/settings/keys" target="_blank" rel="noopener">API key</a> to import your library.</div>
        <input id="zUserIdInput" class="input" placeholder="Zotero user ID (e.g. 12345678)" autocomplete="off"/>
        <input id="zApiKeyInput" class="input" placeholder="API key" type="password" autocomplete="off"/>
        <div class="z-row">
          <button id="zConnectBtn" class="z-sync-btn">Connect</button>
        </div>`;
      $("#zConnectBtn")?.addEventListener("click", async () => {
        const uid = $("#zUserIdInput")?.value.trim();
        const key = $("#zApiKeyInput")?.value.trim();
        if (!uid || !key) { toast("Enter both User ID and API key", "error"); return; }
        const btn = $("#zConnectBtn");
        btn.disabled = true; btn.textContent = "Connecting…";
        try {
          await api("/api/integrations/zotero/connect", {
            method: "POST",
            body: JSON.stringify({ zotero_user_id: uid, api_key: key })
          });
          toast("Zotero connected!", "success");
          await safeRefreshZoteroStatus();
        } catch(e) {
          toast("Connection failed: " + e.message, "error");
          btn.disabled = false; btn.textContent = "Connect";
        }
      });
      return;
    }

    // Connected state
    const s = zoteroStatus;
    const lastSync = s.last_synced_at
      ? new Date(s.last_synced_at).toLocaleString(undefined, { dateStyle:"short", timeStyle:"short" })
      : "Never";
    const itemCount = s.item_count ?? 0;

    el.innerHTML = `${heading}
      <div class="z-status">
        <strong>${itemCount} items</strong> synced from Zotero<br>
        Last sync: ${lastSync}
      </div>
      <div class="z-row">
        <button id="zSyncBtn" class="z-sync-btn">↻ Sync now</button>
        <button id="zDisconnectBtn" class="z-dis">Disconnect</button>
      </div>
      <div id="zSyncMsg" style="font-size:.72rem;color:#6b7280;margin-top:.3rem;"></div>
      <div style="font-size:.7rem;margin-top:.2rem;"><a href="#" id="zSyncLogLink" style="color:#6b7280;">View last sync log</a></div>`;

    $("#zSyncBtn")?.addEventListener("click", async () => {
      const btn = $("#zSyncBtn");
      const msg = $("#zSyncMsg");
      btn.disabled = true; btn.textContent = "Syncing…";
      if (msg) msg.textContent = "";
      try {
        const result = await api("/api/integrations/zotero/sync", { method: "POST" });
        const synced = result?.synced ?? 0;
        const errs = Array.isArray(result?.errors) ? result.errors : [];
        if (errs.length) {
          toast(`Sync done — ${synced} imported, ${errs.length} error(s)`, "error");
          if (msg) {
            msg.style.color = "#b91c1c";
            msg.textContent = `${synced} imported. Errors: ${errs.slice(0,3).join(" | ")}${errs.length > 3 ? ` (+${errs.length-3} more)` : ""}`;
          }
        } else {
          toast(`Sync complete — ${synced} items imported`, "success");
          if (msg) { msg.style.color = "#6b7280"; msg.textContent = `Done: ${synced} items imported`; }
        }
        await Promise.all([safeRefreshItems(), safeRefreshCollections()]);
        renderTable(); renderTree();
        await safeRefreshZoteroStatus();
      } catch(e) {
        toast("Sync failed: " + e.message, "error");
        if (msg) { msg.style.color = "#b91c1c"; msg.textContent = "Sync failed: " + e.message; }
        btn.disabled = false; btn.textContent = "↻ Sync now";
      }
    });

    $("#zDisconnectBtn")?.addEventListener("click", async () => {
      if (!confirm("Disconnect Zotero? Your synced items will stay in your library.")) return;
      try {
        await api("/api/integrations/zotero/disconnect", { method: "DELETE" });
        toast("Zotero disconnected", "success");
        await safeRefreshZoteroStatus();
      } catch(e) {
        toast("Failed to disconnect: " + e.message, "error");
      }
    });

    $("#zSyncLogLink")?.addEventListener("click", async (e) => {
      e.preventDefault();
      const msg = $("#zSyncMsg");
      if (!msg) return;
      try {
        const log = await api("/api/integrations/zotero/sync/status");
        if (!log) { msg.textContent = "No sync log found."; return; }
        const errs = Array.isArray(log.errors) ? log.errors : [];
        const when = log.finished_at ? new Date(log.finished_at).toLocaleString() : "?";
        msg.style.color = errs.length ? "#b91c1c" : "#6b7280";
        msg.textContent = `Last run ${when}: ${log.items_synced ?? 0} synced.${errs.length ? " Errors: " + errs.slice(0,5).join(" | ") : " No errors."}`;
      } catch(e) {
        if (msg) msg.textContent = "Could not load sync log.";
      }
    });
  }

  function visibleColumns(){
    return visibleColsState;
  }

  // Rebuilds the <thead>'s optional <th>s (between the fixed Title and PDF
  // columns) to match the current visible-columns selection. Reuses the
  // existing sort-header click binding in renderTable(), which queries
  // th[data-k] fresh on every render, so nothing else needs to know these
  // headers are dynamic.
  function renderTableHead(){
    const headRow=$("#itemsHeadRow"); if(!headRow) return;
    headRow.querySelectorAll("th[data-optcol]").forEach(th=>th.remove());
    const pdfTh=headRow.querySelector(".col-pdf");
    const cols=visibleColumns();
    for(const c of OPTIONAL_COLUMNS){
      if(!cols.has(c.key)) continue;
      const th=document.createElement("th");
      th.setAttribute("data-optcol","1");
      if(c.sortKey) th.setAttribute("data-k",c.sortKey);
      th.textContent=c.label;
      headRow.insertBefore(th, pdfTh);
    }
  }

  function renderColumnsPanel(){
    const panel=$("#columnsPanel"); if(!panel) return;
    const cols=visibleColumns();
    panel.innerHTML = OPTIONAL_COLUMNS.map(c=>`
      <label class="columns-panel-row">
        <input type="checkbox" data-col-key="${esc(c.key)}" ${cols.has(c.key)?"checked":""}/>
        ${esc(c.label)}
      </label>
    `).join("");
    panel.querySelectorAll("input[data-col-key]").forEach(cb=>{
      cb.addEventListener("change",()=>{
        const next=new Set(visibleColumns());
        if(cb.checked) next.add(cb.dataset.colKey); else next.delete(cb.dataset.colKey);
        setVisibleColumns(next);
      });
    });
  }

  function bindColumnsButton(){
    const btn=$("#columnsBtn"), panel=$("#columnsPanel");
    if(!btn || !panel) return;
    renderColumnsPanel();
    btn.addEventListener("click",(ev)=>{
      ev.stopPropagation();
      const open = panel.style.display==="none";
      panel.style.display = open?"":"none";
      btn.setAttribute("aria-expanded", open?"true":"false");
    });
    document.addEventListener("click",(ev)=>{
      if(panel.style.display==="none") return;
      if(ev.target===btn || panel.contains(ev.target)) return;
      panel.style.display="none";
      btn.setAttribute("aria-expanded","false");
    });
  }

  function normTitle(s){ return (s||"").toLowerCase().replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim(); }
  function tokenSet(str){ return new Set(normTitle(str).split(" ").filter(Boolean)); }
  function jaccard(a,b){
    const A=tokenSet(a), B=tokenSet(b);
    if(!A.size || !B.size) return 0;
    let inter=0; for(const t of A) if(B.has(t)) inter++;
    return inter / (A.size + B.size - inter);
  }

  function computeDuplicates(list){
    // Heuristics: same DOI OR (same year and title tokens Jaccard >= 0.9)
    const byDoi=new Map();
    const dupGroups=[];
    const visited=new Set();

    list.forEach(it=>{
      const doi=(it.doi||"").trim().toLowerCase();
      if(doi){ if(!byDoi.has(doi)) byDoi.set(doi,[]); byDoi.get(doi).push(it); }
    });
    for(const arr of byDoi.values()) if(arr.length>1) dupGroups.push(arr);

    // Title+Year heuristic
    const byYear=list.reduce((m,it)=>{ const y=it.year??"unknown"; (m[y]??=[]).push(it); return m; },{});
    for(const [y,arr] of Object.entries(byYear)){
      for(let i=0;i<arr.length;i++){
        for(let j=i+1;j<arr.length;j++){
          const A=arr[i], B=arr[j];
          if((A.doi&&B.doi)&&A.doi===B.doi) continue; // already grouped
          if(jaccard(A.title,B.title)>=0.9){
            const keyA=A.id, keyB=B.id;
            if(!visited.has(keyA)||!visited.has(keyB)){
              dupGroups.push([A,B]);
              visited.add(keyA); visited.add(keyB);
            }
          }
        }
      }
    }
    // Flatten set of duplicate ids
    const dupIds=new Set(); dupGroups.forEach(g=>g.forEach(x=>dupIds.add(x.id)));
    return { dupGroups, dupIds };
  }

  function getTrashViews(){
    const trashedItems = items.filter(it=>it.deleted_at);
    return { trashedItems };
  }

  // Zotero collapses a parent collection to show only items directly
  // assigned to it; subcollection items are hidden unless you opt in.
  // Here a parent folder includes everything filed under any of its
  // descendants too, so opening "PhD" or "Crayfish" isn't just an empty shell.
  function descendantCollectionIds(rootId){
    const ids=new Set([rootId]);
    let added=true;
    while(added){
      added=false;
      for(const c of collections){
        if(c.parent_id!=null && ids.has(c.parent_id) && !ids.has(c.id)){
          ids.add(c.id); added=true;
        }
      }
    }
    return ids;
  }

  function currentViewItems(){
    if(currentCollectionId==="__duplicates__"){
      const {dupIds}=computeDuplicates(items.filter(it=>!it.deleted_at));
      return items.filter(it=>dupIds.has(it.id));
    }
    if(currentCollectionId==="__trash__"){
      const {trashedItems}=getTrashViews();
      return trashedItems;
    }
    // normal: filter by collection (including its subcollections) + not deleted
    if(currentCollectionId==null) return items.filter(it=>!it.deleted_at);
    const idSet=descendantCollectionIds(currentCollectionId);
    return items.filter(it=>{
      if(it.deleted_at) return false;
      return (it.collection_ids||[]).some(cid=>idSet.has(cid));
    });
  }

  function applyFilters(list){
    const q=($("#libFilter")?.value||"").trim().toLowerCase();
    const tags=tagFilterTerms;
    // Only trust pdfSearchMatchIds when it was populated for THIS exact
    // query — stale matches from a previous, since-edited query would
    // otherwise linger and show wrong results until the next debounce fires.
    const pdfMatches = (q && pdfSearchQuery===q) ? pdfSearchMatchIds : null;
    return list.filter(it=>{
      const matchesQ = !q
        || `${it.title} ${it.authors||""} ${it.venue||""} ${it.abstract||""}`.toLowerCase().includes(q)
        || (pdfMatches && pdfMatches.has(String(it.id)));
      const hasTags = !tags.length || (Array.isArray(it.tags) && tags.every(t=>it.tags.map(s=>s.toLowerCase()).includes(t)));
      return matchesQ && hasTags;
    });
  }

  // Debounced — searches the caller's own saved PDF text via the server
  // (see /api/library/search-pdfs) and re-renders once results land.
  function triggerPdfSearch(rawQuery){
    const q=(rawQuery||"").trim().toLowerCase();
    clearTimeout(pdfSearchDebounceTimer);
    if(!q){ pdfSearchMatchIds=new Set(); pdfSearchQuery=""; return; }
    pdfSearchDebounceTimer=setTimeout(async ()=>{
      try{
        const res=await fetch("/api/library/search-pdfs?q="+encodeURIComponent(q), { credentials:"include" });
        if(!res.ok) return;
        const rows=await res.json();
        pdfSearchMatchIds=new Set((rows||[]).map(r=>String(r.paper_id)));
        pdfSearchQuery=q;
        renderTable();
      }catch(_e){ /* full-text search is additive — a failure here shouldn't disrupt the instant local filter */ }
    }, 400);
  }

  // Only show first author's last name in main table
  // it.authors is always stored "First Last, First Last, ..." (see
  // server/index.js's OpenAlex/Crossref authorship joins) — every author
  // separated by a plain comma, never "Last, First" for a single person.
  // The old version here treated the first comma as a Last/First split,
  // which for a real multi-author list just grabbed the first author's
  // full "First Last" name instead of their surname.
  function authorSurname(fullName){
    const parts = String(fullName||"").trim().split(/\s+/);
    return parts.length ? parts[parts.length-1] : "";
  }
  function splitAuthorNames(authStr){
    return String(authStr||"").split(/\s*(?:,|;| and | & )\s*/i).filter(Boolean);
  }
  // Sort key: bibliographic convention sorts by the first author's surname
  // regardless of how many co-authors there are.
  function firstAuthorLastName(authStr){
    const names = splitAuthorNames(authStr);
    return names.length ? (authorSurname(names[0]) || "-") : "-";
  }
  // Display: surnames only, never first names/initials. Two authors are
  // both named ("Smith & Jones"); three or more collapse to "Smith et al."
  function authorsSurnameDisplay(authStr){
    const names = splitAuthorNames(authStr);
    if (!names.length) return "-";
    const surnames = names.map(authorSurname).filter(Boolean);
    if (!surnames.length) return "-";
    if (surnames.length === 1) return surnames[0];
    if (surnames.length === 2) return surnames[0] + " & " + surnames[1];
    return surnames[0] + " et al.";
  }

  function countFilledFields(it){
    return ["title","authors","year","venue","doi","abstract","pdf_url"].filter(f => it[f] !== null && it[f] !== undefined && it[f] !== "").length;
  }

  async function mergeItems(keepId, trashId){
    try{
      await api("/api/library/merge", {method:"POST", body:JSON.stringify({keep_id:keepId, trash_id:trashId})});
      await safeRefreshItems();
      renderTable();
      toast("Merged — duplicate moved to trash","success");
    } catch(e){
      toast("Merge failed: "+(e.message||"error"), "error");
    }
  }

  function renderRecentlyAdded(){
    const panel = $("#recentlyAddedPanel");
    const list = $("#recentlyAddedList");
    if(!panel || !list) return;
    const visible = items.filter(it=>!it.deleted_at && it.created_at);
    if(!visible.length){ panel.style.display="none"; return; }
    const recent = visible.slice().sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,5);
    panel.style.display="";
    list.innerHTML = recent.map(it=>{
      const titleFull = it.title || "Untitled";
      const label = titleFull.length>40 ? titleFull.slice(0,40)+"…" : titleFull;
      return `<span class="recent-chip" data-id="${esc(String(it.id))}" title="${esc(titleFull)}" style="font-size:.78rem;padding:.25rem .6rem;border-radius:999px;cursor:pointer;border:1px solid #d1d5db;background:#f8fafc;color:#374151;">${esc(label)}${it.year?` <span style="color:#9ca3af;">${esc(String(it.year))}</span>`:""}</span>`;
    }).join("");
    list.querySelectorAll(".recent-chip").forEach(chip=>{
      chip.addEventListener("click", async()=>{
        const id = chip.getAttribute("data-id");
        selectedIds = new Set([id]);
        lastClickId = id;
        currentSelection = id;
        $$("#itemsTbody tr").forEach(r=>r.classList.toggle("selected", selectedIds.has(r.getAttribute("data-id"))));
        await renderInspector(id);
      });
    });
  }

  function renderTable(){
    const tbody=$("#itemsTbody"); if(!tbody) return;
    renderRecentlyAdded();

    // Duplicates merge panel
    let mergePanelEl = $("#dupMergePanel");
    if(currentCollectionId === "__duplicates__"){
      const {dupGroups} = computeDuplicates(items.filter(it=>!it.deleted_at));
      const panelHtml = dupGroups.length === 0
        ? `<div id="dupMergePanel" style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:.75rem 1rem;margin-bottom:1rem;font-size:.85rem;color:#166534;">No duplicates found.</div>`
        : `<div id="dupMergePanel" style="margin-bottom:1rem;">
            <p style="font-size:.85rem;font-weight:600;margin:0 0 .5rem 0;color:#374151;">${dupGroups.length} duplicate ${dupGroups.length===1?"group":"groups"} found</p>
            ${dupGroups.map((grp,gi)=>{
              const winner = grp.slice().sort((a,b)=>countFilledFields(b)-countFilledFields(a))[0];
              return `<div style="background:#fafafa;border:1px solid #e2e8f0;border-radius:6px;padding:.6rem .8rem;margin-bottom:.5rem;font-size:.83rem;">
                ${grp.map(it=>`
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding:.2rem 0;">
                    <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(it.title)}">${esc(it.title)}</span>
                    <span class="muted" style="flex-shrink:0;">${it.year||"?"} · ${countFilledFields(it)} fields</span>
                    ${it.id===winner.id?`<span style="font-size:.78rem;color:#16a34a;font-weight:600;flex-shrink:0;">↑ keep</span>`:`<span style="font-size:.78rem;color:#6b7280;flex-shrink:0;">discard</span>`}
                  </div>`).join(`<hr style="margin:.25rem 0;border:none;border-top:1px solid #e5e7eb;">`)}
                <button class="btn btn-secondary" data-merge-gi="${gi}" style="margin-top:.5rem;font-size:.8rem;">Merge (discard → trash)</button>
              </div>`;
            }).join("")}
          </div>`;
      if(mergePanelEl){ mergePanelEl.outerHTML = panelHtml; }
      else {
        tbody.closest("table")?.insertAdjacentHTML("beforebegin", panelHtml);
      }
      // Bind merge buttons
      $$("[data-merge-gi]").forEach(btn=>{
        btn.addEventListener("click", async ()=>{
          const gi = parseInt(btn.getAttribute("data-merge-gi"), 10);
          const {dupGroups:dg} = computeDuplicates(items.filter(it=>!it.deleted_at));
          const grp = dg[gi]; if(!grp) return;
          const winner = grp.slice().sort((a,b)=>countFilledFields(b)-countFilledFields(a))[0];
          const losers = grp.filter(it=>it.id!==winner.id);
          for(const loser of losers) await mergeItems(winner.id, loser.id);
        });
      });
    } else {
      // Remove panel if switching away from duplicates view
      $("#dupMergePanel")?.remove();
    }

    const cols=visibleColumns();
    const sortBy=$("#sortBy")?.value||"title";
    const sortDir=$("#sortDir")?.value||"asc";

    let view=applyFilters(currentViewItems());

    view.sort((a,b)=>{
      if(sortBy==="year"){
        const A=Number(a.year||0), B=Number(b.year||0);
        return sortDir==="asc" ? A-B : B-A;
      }
      // Author sort should go by last name, not the raw "First Last, ..." string
      const A=(sortBy==="authors" ? firstAuthorLastName(a?.authors) : (a?.[sortBy]??"")).toString().toLowerCase();
      const B=(sortBy==="authors" ? firstAuthorLastName(b?.authors) : (b?.[sortBy]??"")).toString().toLowerCase();
      if(A<B) return sortDir==="asc"?-1:1;
      if(A>B) return sortDir==="asc"? 1:-1;
      return 0;
    });

    const totalColCount = 2 + cols.size + 1; // icon + title (fixed) + optional + pdf (fixed)
    if(!view.length){ tbody.innerHTML=`<tr><td colspan="${totalColCount}" class="muted" style="padding:.5rem .75rem;">No items</td></tr>`; return; }

    const READ_DOT={'to-read':'<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#3b82f6;margin:auto;"></span>','reading':'<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#f59e0b;margin:auto;"></span>','read':'<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#10b981;margin:auto;"></span>'};
    const optionalCols = OPTIONAL_COLUMNS.filter(c=>cols.has(c.key));
    tbody.innerHTML=view.map(it=>{
      const optionalTds = optionalCols.map(c=>`<td class="col-${c.key}">${c.get(it)}</td>`).join("");
      const zoteroBadge = it.zotero_key ? `<span class="badge badge-zotero" title="Synced from Zotero" style="font-size:.65rem;padding:.05rem .3rem;margin-right:3px;">Z</span>` : "";
      // Only badge items that matched INSIDE the PDF and not already via
      // the visible title/author/venue/abstract fields — avoids a
      // redundant badge on every row when the query is something generic.
      const q=($("#libFilter")?.value||"").trim().toLowerCase();
      const matchedVisibleFields = q && `${it.title} ${it.authors||""} ${it.venue||""} ${it.abstract||""}`.toLowerCase().includes(q);
      const pdfMatchBadge = (q && pdfSearchQuery===q && !matchedVisibleFields && pdfSearchMatchIds.has(String(it.id)))
        ? `<span class="badge" title="Matched inside the PDF text, not the title/author/abstract" style="font-size:.65rem;padding:.05rem .3rem;margin-right:3px;">PDF match</span>` : "";
      const isSel = selectedIds.has(String(it.id));
      const readDot = it.read_status ? `<span title="${it.read_status}">${READ_DOT[it.read_status]||''}</span>` : "";
      return `<tr data-id="${esc(it.id)}" draggable="true"${isSel?' class="selected"':''}>
        <td class="col-icon" title="${esc(ITEM_TYPES[getItemType(it)]?.label||'Article')}" style="position:relative;">${typeIcon(getItemType(it))}${it.read_status?`<span style="position:absolute;top:1px;right:1px;">${READ_DOT[it.read_status]||''}</span>`:""}</td>
        <td class="col-title" title="${esc(it.title||"-")}">${zoteroBadge}${pdfMatchBadge}${titleHtml(it.title||"-")}</td>
        ${optionalTds}
        <td class="col-pdf" title="${it.local_pdf_path?'PDF stored in library':''}"><span style="display:inline-flex;align-items:center;gap:2px;">${it.local_pdf_path?PDF_BADGE:''}${it.attachment_count>0?CLIP_BADGE(it.attachment_count):''}</span></td>
      </tr>`;
    }).join("");

    lastRenderedView = view;

    // row click -> select (shift=range, ctrl/cmd=toggle, plain=single)
    $$("#itemsTbody tr").forEach(tr=>{
      tr.addEventListener("click", async(ev)=>{
        const id = tr.getAttribute("data-id");
        if(ev.shiftKey && lastClickId){
          const ids = lastRenderedView.map(x=>String(x.id));
          const a = ids.indexOf(String(lastClickId));
          const b = ids.indexOf(String(id));
          if(a!==-1 && b!==-1){
            const [lo,hi]=[Math.min(a,b),Math.max(a,b)];
            selectedIds = new Set(ids.slice(lo,hi+1));
          }
        } else if(ev.ctrlKey || ev.metaKey){
          if(selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
          lastClickId = id;
        } else {
          selectedIds = new Set([id]);
          lastClickId = id;
        }
        currentSelection = id;
        $$("#itemsTbody tr").forEach(r=>r.classList.toggle("selected", selectedIds.has(r.getAttribute("data-id"))));
        if(selectedIds.size===1){ await renderInspector(currentSelection); }
        else if(selectedIds.size>1){ renderMultiSelectPanel(); }
        else { const host=$("#inspectorBody"); if(host) host.innerHTML=`<p class="muted" style="padding:.75rem;">Select an item…</p>`; }
      });
      tr.addEventListener("contextmenu", async(ev)=>{
        ev.preventDefault();
        const id = tr.getAttribute("data-id");
        if(!selectedIds.has(id)){ selectedIds=new Set([id]); lastClickId=id; }
        currentSelection = id;
        $$("#itemsTbody tr").forEach(r=>r.classList.toggle("selected", selectedIds.has(r.getAttribute("data-id"))));
        if(selectedIds.size===1) await renderInspector(currentSelection);
        const item = items.find(x=>String(x.id)===String(currentSelection));
        if(item) buildMenuForItem(item, ev);
      });
      tr.addEventListener("dragstart",(ev)=>{
        const id = tr.getAttribute("data-id");
        if(ev.dataTransfer && id){
          // Dragging one of several selected rows moves the whole selection,
          // matching Zotero — previously this only ever moved the single row
          // that happened to receive the dragstart event, silently leaving
          // the rest of a multi-select behind.
          const ids = (selectedIds.has(id) && selectedIds.size>1) ? [...selectedIds] : [id];
          ev.dataTransfer.setData("text/plain", JSON.stringify(ids));
          ev.dataTransfer.effectAllowed = "copy";
        }
        // Mark every row being dragged, not just the one the event fired on.
        const id2 = tr.getAttribute("data-id");
        const draggingIds = (selectedIds.has(id2) && selectedIds.size>1) ? selectedIds : new Set([id2]);
        $$("#itemsTbody tr").forEach(r=>{
          if(draggingIds.has(r.getAttribute("data-id"))) r.classList.add("dragging");
        });
      });
      tr.addEventListener("dragend",()=>{
        $$("#itemsTbody tr.dragging").forEach(r=>r.classList.remove("dragging"));
      });
    });

    // Column header click-to-sort + sort indicator
    const sortByEl=$("#sortBy"), sortDirEl=$("#sortDir");
    $$("#itemsTable thead th[data-k]").forEach(th=>{
      th.style.cursor="pointer"; th.style.userSelect="none";
      const k=th.dataset.k;
      // Store the bare label once so repeated renders don't stack arrows
      if(!th.dataset.label) th.dataset.label=th.textContent.trim();
      const curSort=sortByEl?.value||"title";
      const curDir=sortDirEl?.value||"asc";
      th.textContent=th.dataset.label+(k===curSort?(curDir==="asc"?" ↑":" ↓"):"");
      // Use onclick so re-renders replace rather than accumulate the handler
      th.onclick=()=>{
        const wasSort=sortByEl?.value;
        if(sortByEl) sortByEl.value=k;
        if(sortDirEl) sortDirEl.value=(wasSort===k && sortDirEl.value==="asc") ? "desc" : "asc";
        renderTable();
      };
    });
    // Empty Trash button — only visible in trash view
    const emptyTrashBtn=$("#emptyTrashBtn");
    if(emptyTrashBtn){
      emptyTrashBtn.style.display=currentCollectionId==="__trash__"?"":"none";
      emptyTrashBtn.onclick=async()=>{
        emptyTrashBtn.disabled=true; emptyTrashBtn.textContent="Emptying…";
        try{ await api("/api/trash/empty",{method:"POST"}); }catch{}
        selectedIds=new Set(); await safeRefreshItems(); renderTable();
        toast("Trash emptied");
      };
    }

    _renderTagPanel?.();
  }

  function wireCollectionDropTargets(){
    $$("#collectionsTree .row[data-id]").forEach(row=>{
      row.addEventListener("dragover",(ev)=>{
        ev.preventDefault();
        row.classList.add("drag-over");
      });
      row.addEventListener("dragleave",()=>{
        row.classList.remove("drag-over");
      });
      row.addEventListener("drop",async(ev)=>{
        ev.preventDefault();
        row.classList.remove("drag-over");
        const raw = ev.dataTransfer?.getData("text/plain");
        const cid = row.getAttribute("data-id");
        if(!raw || !cid) return;
        // dragstart always sends a JSON array now; the plain-string fallback
        // just guards against a stray drag from something else on the page.
        let itemIds;
        try{ itemIds = JSON.parse(raw); if(!Array.isArray(itemIds)) itemIds=[raw]; }
        catch{ itemIds = [raw]; }

        await Promise.all(itemIds.map(id =>
          api(`/api/collections/${cid}/items`,{method:"POST",body:JSON.stringify({id})})
        ));

        // Patch in-memory instead of re-fetching the whole library (which
        // includes every item's full abstract/extra_fields) just to reflect
        // one collection assignment — this is what made drag-and-drop feel
        // slow next to Zotero's instant local moves.
        const cidNum = Number(cid);
        for(const id of itemIds){
          const item = items.find(x=>String(x.id)===String(id));
          if(item){
            const existing = Array.isArray(item.collection_ids) ? item.collection_ids : [];
            if(!existing.includes(cidNum)) item.collection_ids = [...existing, cidNum];
          }
        }
        renderTree(); renderTable();
      });
    });
  }

  // Filters + controls
  $("#libFilter")?.addEventListener("input", (e)=>{
    renderTable();
    triggerPdfSearch(e.target.value);
  });
  $("#sortBy")?.addEventListener("change", renderTable);
  $("#sortDir")?.addEventListener("change", renderTable);
  $("#tagFilter")?.addEventListener("input", ()=>{
    tagFilterTerms = ($("#tagFilter").value||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean);
    renderTable();
  });

  // ---- Inspector (& Related) ----
  function renderMultiSelectPanel(){
    const host=$("#inspectorBody");
    if(!host) return;
    const count=selectedIds.size;
    const inTrash=currentCollectionId==="__trash__";
    const ids=[...selectedIds];
    // For merge: pick the item with more filled fields as keeper
    const scoreItem=it=>["title","authors","year","venue","doi","abstract","openalex_id"].filter(f=>it[f]).length;
    const twoItems=count===2 ? ids.map(id=>items.find(x=>String(x.id)===String(id))).filter(Boolean) : [];
    const [keeper,discard]=twoItems.length===2
      ? (scoreItem(twoItems[0])>=scoreItem(twoItems[1]) ? twoItems : [twoItems[1],twoItems[0]])
      : [];

    host.innerHTML=`
      <div style="padding:1rem .75rem;">
        <p style="font-size:.9rem;font-weight:600;margin:0 0 .85rem;color:#374151;">${count} items selected</p>
        ${count===2&&!inTrash?`
          <button class="btn btn-secondary" id="bulkMergeBtn" style="width:100%;margin-bottom:.4rem;">
            Merge into 1 item
          </button>
          <p style="font-size:.74rem;color:#6b7280;margin:0 0 .75rem;">
            Keeps: <em>${esc(keeper?.title||keeper?.id||"")}</em><br>
            Transfers PDF + collections from the other entry.
          </p>`:``}
        ${!inTrash?`<button class="btn btn-secondary" id="bulkTrashBtn" style="width:100%;margin-bottom:.4rem;">Move to Trash</button>`:""}
        ${inTrash?`<button class="btn btn-secondary" id="bulkRestoreBtn" style="width:100%;margin-bottom:.4rem;">Restore</button>`:""}
        ${inTrash?`<button class="btn btn-secondary" id="bulkDeleteBtn" style="width:100%;margin-bottom:.4rem;color:#dc2626;border-color:#dc2626;">Delete permanently</button>`:""}

        <div style="margin-top:.85rem;padding-top:.75rem;border-top:1px solid #e5e7eb;">
          <p style="font-size:.74rem;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:.04em;margin:0 0 .4rem;">Bibliography (${count} items)</p>
          <div style="display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;">
            <select id="bulkCiteFormatSelect" class="input" style="padding:.15rem .3rem;font-size:.77rem;">
              <option value="apa">APA 7th</option>
              <option value="mla">MLA 9th</option>
              <option value="chicago">Chicago</option>
              <option value="harvard">Harvard</option>
              <option value="vancouver">Vancouver</option>
              <option value="ieee">IEEE</option>
              <option value="nature">Nature</option>
            </select>
            <button class="btn btn-secondary" id="bulkCopyCiteBtn" style="font-size:.77rem;padding:.2rem .45rem;">Copy citations</button>
            <button class="btn btn-secondary" id="bulkExportBibBtn" style="font-size:.77rem;padding:.2rem .45rem;">↓ BibTeX</button>
            <button class="btn btn-secondary" id="bulkExportRisBtn" style="font-size:.77rem;padding:.2rem .45rem;">↓ RIS</button>
          </div>
        </div>
      </div>`;
    $("#bulkTrashBtn")?.addEventListener("click", async()=>{
      const ids=[...selectedIds];
      for(const id of ids) await moveItemToTrash(id).catch(()=>{});
      selectedIds=new Set(); await safeRefreshItems(); renderTable();
      toast(`${ids.length} item${ids.length===1?"":"s"} moved to Trash`);
    });
    $("#bulkRestoreBtn")?.addEventListener("click", async()=>{
      const ids=[...selectedIds];
      for(const id of ids) await restoreItem(id).catch(()=>{});
      selectedIds=new Set(); await safeRefreshItems(); renderTable();
      toast(`${ids.length} item${ids.length===1?"":"s"} restored`,"success");
    });
    $("#bulkMergeBtn")?.addEventListener("click", async()=>{
      if(!keeper||!discard) return;
      const btn=$("#bulkMergeBtn"); if(btn){ btn.disabled=true; btn.textContent="Merging…"; }
      try{
        await api("/api/library/merge",{method:"POST",body:JSON.stringify({keep_id:keeper.id,trash_id:discard.id})});
        selectedIds=new Set(); await safeRefreshItems(); renderTable();
        currentSelection=String(keeper.id); await renderInspector(currentSelection);
        toast("Merged — PDF and collections transferred","success");
      }catch(e){
        if(btn){ btn.disabled=false; btn.textContent="Merge into 1 item"; }
        toast("Merge failed: "+(e.message||"unknown error"),"error");
      }
    });
    $("#bulkTrashBtn")?.addEventListener("click", async()=>{
      const ids=[...selectedIds];
      for(const id of ids) await moveItemToTrash(id).catch(()=>{});
      selectedIds=new Set(); await safeRefreshItems(); renderTable();
      toast(`${ids.length} item${ids.length===1?"":"s"} moved to Trash`);
    });
    $("#bulkRestoreBtn")?.addEventListener("click", async()=>{
      const ids=[...selectedIds];
      for(const id of ids) await restoreItem(id).catch(()=>{});
      selectedIds=new Set(); await safeRefreshItems(); renderTable();
      toast(`${ids.length} item${ids.length===1?"":"s"} restored`,"success");
    });
    $("#bulkDeleteBtn")?.addEventListener("click", async()=>{
      const ids=[...selectedIds];
      for(const id of ids){
        try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"DELETE"}); }
        catch{ try{ await api(`/api/trash/items`,{method:"DELETE",body:JSON.stringify({id})}); }catch{} }
      }
      items=items.filter(x=>!ids.includes(String(x.id)));
      selectedIds=new Set(); renderTable();
      host.innerHTML=`<p class="muted" style="padding:.75rem;">Select an item…</p>`;
      toast(`${ids.length} item${ids.length===1?"":"s"} deleted permanently`);
    });

    // Notes have no citation to export — excluded here since this helper's
    // only consumers are the citation-export buttons just below.
    const selectedItems=()=>ids.map(i=>items.find(x=>String(x.id)===String(i))).filter(it=>it && !NON_CITABLE_TYPES.has(getItemType(it)));
    $("#bulkCopyCiteBtn")?.addEventListener("click", async()=>{
      const fmt=$("#bulkCiteFormatSelect")?.value||"apa";
      const text=buildBibliography(selectedItems(), fmt);
      try{
        await navigator.clipboard.writeText(text);
        toast(`${fmt.toUpperCase()} bibliography copied (${ids.length} items)`,"success");
      }catch(_e){ toast("Could not copy citations","error"); }
    });
    $("#bulkExportBibBtn")?.addEventListener("click", async()=>{
      const entries = await Promise.all(selectedItems().map(it=>realOrLocalBibTeX(it)));
      downloadText("bibliography.bib", entries.join("\n\n"));
      toast("BibTeX downloaded","success");
    });
    $("#bulkExportRisBtn")?.addEventListener("click",()=>{
      const text=selectedItems().map(it=>fmtRIS(it)).join("\n");
      downloadText("bibliography.ris", text, "application/x-research-info-systems");
      toast("RIS downloaded","success");
    });
  }

  // Standalone notes get a dedicated, much simpler inspector — none of the
  // paper metadata fields, citation export, or OpenAlex refresh below make
  // sense for a plain note. Returns true if it handled rendering (caller
  // should stop), false for a normal paper item.
  function renderNoteInspector(host, item){
    if(getItemType(item) !== "note") return false;
    host.innerHTML = `
      <div class="insp-hdr">
        <span class="type-badge">Note</span>
        <h2 style="margin:.3rem 0;">${esc(item.title||"Untitled note")}</h2>
      </div>
      <textarea id="noteBodyText" class="input" style="width:100%;min-height:16rem;font-family:inherit;" placeholder="Write your note…">${esc(item.notes_raw||"")}</textarea>
      <div style="display:flex;justify-content:space-between;margin-top:.5rem;">
        <button id="deleteNoteBtn" class="btn btn-secondary" style="color:#dc2626;border-color:#dc2626;">Delete note</button>
        <button id="saveNoteBtn" class="btn btn-secondary">Save</button>
      </div>
      <p id="noteSaveStatus" class="muted" style="font-size:.8rem;margin-top:.3rem;"></p>
    `;
    $("#saveNoteBtn").addEventListener("click", async()=>{
      const text = $("#noteBodyText").value;
      const status = $("#noteSaveStatus");
      try{
        await fetch("/api/library/"+encodeURIComponent(item.id), {
          method:"PATCH", credentials:"include",
          headers:{"Content-Type":"application/json"},
          body: JSON.stringify({ notes_raw: text })
        });
        item.notes_raw = text;
        if(status) status.textContent = "Saved.";
      }catch(e){ if(status) status.textContent = "Could not save."; }
    });
    $("#deleteNoteBtn").addEventListener("click", async()=>{
      if(!confirm("Delete this note? This can't be undone.")) return;
      await fetch("/api/library/"+encodeURIComponent(item.id), { method:"DELETE", credentials:"include" });
      await safeRefreshItems(); renderTable();
      host.innerHTML = `<p class="muted">Note deleted.</p>`;
    });
    return true;
  }

  async function renderInspector(id){
    const host=$("#inspectorBody");
    const item=items.find(x=>String(x.id)===String(id));
    if(!item){ host.innerHTML=`<p class="muted">Not found.</p>`; return; }
    if(renderNoteInspector(host, item)) return;

    // refresh metadata (best-effort)
    if(!item.meta_fresh){
      try{ const ref=await api(`/api/items/${encodeURIComponent(id)}/refresh`,{method:"POST"}); Object.assign(item, ref.item); }catch{}
    }

    const chip=(href,label,cls="badge")=>href?`<a class="${cls}" href="${href}" target="_blank" rel="noopener">${label}</a>`:"";
    const doiUrl = item.doi ? (`https://doi.org/${item.doi.replace(/^doi:/i,"")}`) : null;
    const openAlexId = item.openalex_id || item.id || "";
    const itemType = getItemType(item);
    const typeInfo = ITEM_TYPES[itemType] || ITEM_TYPES["journal-article"];
    const extraFields = getExtraFields(item);
    const localPdf = item.local_pdf_path ? `/api/library/pdf?paper_id=${encodeURIComponent(item.id)}` : null;
    const pdfUrl = localPdf || item.pdf_url || null;
    // Always open PDFs through the viewer so annotations sync
    const pdfViewerUrl = pdfUrl && openAlexId
      ? `pdf-viewer.html?id=${encodeURIComponent(openAlexId)}&pdf=${encodeURIComponent(pdfUrl)}`
      : (pdfUrl ? `pdf-viewer.html?pdf=${encodeURIComponent(pdfUrl)}` : null);
    const zoteroLink = (item.zotero_key && zoteroUserId) ? `https://www.zotero.org/users/${encodeURIComponent(zoteroUserId)}/items/${encodeURIComponent(item.zotero_key)}` : null;

    const currentTags = Array.isArray(item.tags) ? [...item.tags] : [];

    // Build field-grid view rows (skips empty values)
    const fgRow=(label,value,html=false)=>value
      ? `<span class="fg-label">${label}</span><span class="fg-value">${html?value:esc(String(value))}</span>`
      : "";
    const doiDisplay = item.doi
      ? `<a href="${doiUrl}" target="_blank" rel="noopener">${esc(item.doi)}</a>` : "";

    host.innerHTML = `
      <!-- Inspector header: title + type badge + reading status -->
      <div class="insp-hdr">
        <div style="display:flex;align-items:center;gap:.35rem;margin-bottom:.2rem;flex-wrap:wrap;">
          <span class="type-badge">${esc(typeInfo.label)}</span>
          ${item.read_status?`<span id="readStatusBadge" class="read-status-badge read-status-${esc(item.read_status)}">${item.read_status==='to-read'?'To Read':item.read_status==='reading'?'Reading':'Read'}</span>`:`<span id="readStatusBadge" class="read-status-badge read-status-none" style="color:#9ca3af;">+ Status</span>`}
          <span style="flex:1"></span>
          <button class="btn btn-secondary" id="editMetaBtn" style="font-size:.75rem;padding:.15rem .45rem;">Edit</button>
        </div>
        <h4 class="insp-title">${titleHtml(item.title||"Untitled")}</h4>
      </div>

      <!-- Tab bar -->
      <div class="insp-tabs">
        <button class="insp-tab active" data-tab="info">Info</button>
        <button class="insp-tab" data-tab="notes">Notes</button>
        <button class="insp-tab" data-tab="abstract">Abstract</button>
        <button class="insp-tab" data-tab="tags">Tags</button>
      </div>

      <!-- ========== INFO TAB ========== -->
      <div id="inspTabInfo" class="insp-tab-content">

        <!-- View mode: field grid -->
        <div id="metaView">
          <div class="field-grid">
            ${fgRow("Item Type", typeInfo.label)}
            ${fgRow("Author", item.authors||"—")}
            ${fgRow("Year", item.year??"")}
            ${fgRow(venueLabel(itemType), item.venue||"")}
            ${fgRow("Volume", extraFields.volume||"")}
            ${fgRow("Issue", extraFields.issue||"")}
            ${fgRow("Pages", extraFields.pages||"")}
            ${fgRow("Publisher", extraFields.publisher||"")}
            ${fgRow("Conference", extraFields.conference||"")}
            ${fgRow("Institution", extraFields.institution||"")}
            ${fgRow("arXiv", extraFields.arxiv_id||"")}
            ${fgRow("DOI", doiDisplay, true)}
          </div>

          <!-- Links -->
          <div style="display:flex;flex-wrap:wrap;gap:.3rem;padding:.4rem 0;border-bottom:1px solid #f0f0f0;">
            ${chip(doiUrl,"Publisher")}
            ${(doiUrl && !localPdf && globalThis.SE_libraryLink?.(doiUrl)) ? `<a class="badge" href="${esc(globalThis.SE_libraryLink(doiUrl))}" target="_blank" rel="noopener" title="Open the publisher page through your library's login" style="background:#eff6ff;border-color:#bfdbfe;color:#1e40af;">${esc(globalThis.SE_libraryLabel())} ↗</a>` : ""}
            ${chip(/^https?:\/\//i.test(String(extraFields.url||"")) ? esc(extraFields.url) : null,"Open page ↗")}
            ${chip(item.openalex_url,"OpenAlex")}
            ${zoteroLink?`<a class="badge badge-zotero" href="${zoteroLink}" target="_blank" rel="noopener">Zotero</a>`:(item.zotero_key?`<span class="badge badge-zotero">Zotero</span>`:"")}
          </div>

          <!-- Actions -->
          <div style="display:flex;flex-wrap:wrap;gap:.3rem;padding:.4rem 0;border-bottom:1px solid #f0f0f0;">
            ${(itemType==="webpage"||itemType==="file")?"":`<a class="btn btn-secondary" href="paper.html?id=${encodeURIComponent(openAlexId)}" style="font-size:.79rem;padding:.22rem .5rem;">Details</a>`}
            ${pdfViewerUrl?`<a class="btn btn-secondary" href="${esc(pdfViewerUrl)}" style="font-size:.79rem;padding:.22rem .5rem;">Read PDF</a>`:""}
            <button class="btn btn-secondary" id="addToCollectionBtn" style="font-size:.79rem;padding:.22rem .5rem;">+ Collection</button>
            ${!item.deleted_at?`<button class="btn btn-secondary" id="trashItemBtn" style="font-size:.79rem;padding:.22rem .5rem;">Trash</button>`:`<button class="btn btn-secondary" id="restoreItemBtn" style="font-size:.79rem;padding:.22rem .5rem;">Restore</button>`}
            ${item.deleted_at?`<button class="btn btn-secondary" id="deleteForeverBtn" style="font-size:.79rem;padding:.22rem .5rem;">Delete forever</button>`:""}
          </div>

          <!-- PDF -->
          <div style="display:flex;flex-wrap:wrap;gap:.3rem;padding:.4rem 0;border-bottom:1px solid #f0f0f0;">
            ${localPdf
              ?`<button class="btn btn-secondary" id="deletePdfBtn" style="font-size:.79rem;padding:.22rem .5rem;">Remove PDF</button>${!item.openalex_id ? ` <button class="btn btn-secondary" id="retrieveMetaBtn" style="font-size:.79rem;padding:.22rem .5rem;" title="Read the PDF and fill in title, authors, journal and year — like Zotero's Retrieve Metadata">Retrieve metadata from PDF</button>` : ""}`
              :`<button class="btn btn-secondary" id="uploadPdfBtn" style="font-size:.79rem;padding:.22rem .5rem;">Attach PDF</button><input id="uploadPdfInput" type="file" accept="application/pdf" style="display:none;">`
            }
          </div>

          <!-- Attached files (any type) -->
          <div id="attachPanel" style="padding:.4rem 0;border-bottom:1px solid #f0f0f0;"></div>

          <!-- Annotations -->
          <div id="annotPanel" style="padding:.3rem 0;"></div>

          <!-- Citation export -->
          <div style="display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;padding:.4rem 0;border-top:1px solid #f0f0f0;">
            <button class="btn btn-secondary" id="exportBibBtn" style="font-size:.77rem;padding:.2rem .45rem;">↓ BibTeX</button>
            <button class="btn btn-secondary" id="copyBibBtn" title="Copy BibTeX to clipboard" style="font-size:.77rem;padding:.2rem .45rem;">⧉ BibTeX</button>
            <button class="btn btn-secondary" id="exportRisBtn" style="font-size:.77rem;padding:.2rem .45rem;">↓ RIS</button>
            <button class="btn btn-secondary" id="copyRisBtn" title="Copy RIS to clipboard" style="font-size:.77rem;padding:.2rem .45rem;">⧉ RIS</button>
            <select id="citeFormatSelect" class="input" style="padding:.15rem .3rem;font-size:.77rem;">
              <option value="apa">APA 7th</option>
              <option value="mla">MLA 9th</option>
              <option value="chicago">Chicago</option>
              <option value="harvard">Harvard</option>
              <option value="vancouver">Vancouver</option>
              <option value="ieee">IEEE</option>
              <option value="nature">Nature</option>
            </select>
            <button class="btn btn-secondary" id="copyCiteBtn" style="font-size:.77rem;padding:.2rem .45rem;">Copy citation</button>
          </div>
        </div>

        <!-- Edit mode: field grid form (hidden) -->
        <div id="metaEdit" style="display:none;">
          <div class="field-grid">
            <span class="fg-label">Item Type</span>
            <span class="fg-value">
              <select id="editItemType" class="input">
                ${Object.entries(ITEM_TYPES).map(([k,v])=>`<option value="${k}"${k===itemType?" selected":""}>${v.label}</option>`).join("")}
              </select>
            </span>
            <span class="fg-label">Title</span>
            <span class="fg-value"><input id="editTitle" class="input" value="${esc(item.title||"")}"></span>
            <span class="fg-label">Authors</span>
            <span class="fg-value"><input id="editAuthors" class="input" value="${esc(item.authors||"")}" placeholder="First Last, First Last"></span>
            <span class="fg-label">Year</span>
            <span class="fg-value"><input id="editYear" class="input" type="number" value="${esc(String(item.year||""))}" min="1000" max="2099" style="width:80px;"></span>
            <span class="fg-label" id="editVenueLabel">${venueLabel(itemType)}</span>
            <span class="fg-value"><input id="editVenue" class="input" value="${esc(item.venue||"")}"></span>
            <div id="extraFieldsWrap" style="display:contents;"></div>
            <span class="fg-label">DOI</span>
            <span class="fg-value"><input id="editDoi" class="input" value="${esc(item.doi||"")}" placeholder="10.xxxx/xxxxx"></span>
          </div>
          <div style="margin-top:.5rem;">
            <p style="font-size:.74rem;color:#6b7280;margin:0 0 .2rem 0;">Abstract</p>
            <textarea id="editAbstract" class="input" rows="3" style="width:100%;font-size:.8rem;resize:vertical;">${esc(item.abstract||"")}</textarea>
          </div>
          <div style="display:flex;gap:.4rem;margin-top:.45rem;">
            <button class="btn btn-primary" id="saveMetaBtn" style="font-size:.81rem;">Save</button>
            <button class="btn btn-secondary" id="cancelMetaBtn" style="font-size:.81rem;">Cancel</button>
          </div>
          <p id="metaSaveStatus" style="font-size:.78rem;margin:.3rem 0 0 0;"></p>
        </div>
      </div>

      <!-- ========== NOTES TAB ========== -->
      <div id="inspTabNotes" class="insp-tab-content" style="display:none;">
        <p class="insp-sub-hdr">In Same Collection</p>
        <ul id="relatedList"></ul>
        <p class="insp-sub-hdr" style="margin-top:.6rem;">Notes</p>
        <ul id="notesList" class="notes"></ul>
        <div class="note-editor" style="margin-top:.4rem;">
          <textarea id="noteText" class="input" placeholder="Add a note…" rows="3"></textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:.3rem;">
            <button id="addNoteBtn" class="btn btn-secondary" style="font-size:.81rem;">Add Note</button>
          </div>
        </div>
      </div>

      <!-- ========== ABSTRACT TAB ========== -->
      <div id="inspTabAbstract" class="insp-tab-content" style="display:none;">
        <p style="font-size:.84rem;line-height:1.6;color:#374151;">${esc(item.abstract||"No abstract available.")}</p>
      </div>

      <!-- ========== TAGS TAB ========== -->
      <div id="inspTabTags" class="insp-tab-content" style="display:none;">
        <div id="tagEditorWrap" style="display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;">
          ${currentTags.map(t=>`<span class="tag-chip" data-tag="${esc(t)}">${esc(t)} <button class="tag-del" data-tag="${esc(t)}" title="Remove tag" style="background:none;border:none;cursor:pointer;font-size:.8rem;padding:0 0 0 3px;color:inherit;">×</button></span>`).join("")}
          <input id="tagInput" class="input" placeholder="Add tag…" style="width:90px;padding:.2rem .35rem;font-size:.82rem;"/>
        </div>
      </div>
    `;

    // Tab switching
    $$(".insp-tab").forEach(tab=>{
      tab.addEventListener("click",()=>{
        const name=tab.dataset.tab;
        $$(".insp-tab").forEach(t=>t.classList.remove("active"));
        $$(".insp-tab-content").forEach(c=>{ c.style.display="none"; });
        tab.classList.add("active");
        const tId={info:"inspTabInfo",notes:"inspTabNotes",abstract:"inspTabAbstract",tags:"inspTabTags"}[name];
        if(tId) $("#"+tId).style.display="";
      });
    });

    // Load PDF annotations from server and render in the panel
    renderAnnotationPanel(id, pdfViewerUrl);

    // ---- Edit metadata ----
    function renderExtraFieldInputs(type) {
      const wrap = $("#extraFieldsWrap");
      if (!wrap) return;
      const fields = (ITEM_TYPES[type] || ITEM_TYPES["journal-article"]).fields;
      if (!fields.length) { wrap.innerHTML = ""; return; }
      // Output fg-label/fg-value pairs inside display:contents so they join the field-grid
      wrap.innerHTML = fields.map(f=>`
        <span class="fg-label">${EXTRA_LABELS[f]||f}</span>
        <span class="fg-value"><input id="ef_${f}" class="input" value="${esc(String(extraFields[f]||""))}" placeholder="${EXTRA_LABELS[f]||f}"></span>
      `).join("");
    }
    renderExtraFieldInputs(itemType);
    $("#editItemType")?.addEventListener("change", function() {
      renderExtraFieldInputs(this.value);
      $("#editVenueLabel").textContent = venueLabel(this.value);
    });

    function collectExtraFields(type) {
      const fields = (ITEM_TYPES[type] || ITEM_TYPES["journal-article"]).fields;
      const ef = {};
      for (const f of fields) {
        const el = $(`#ef_${f}`);
        const v = el ? el.value.trim() : (extraFields[f] || "");
        if (v) ef[f] = v;
      }
      return Object.keys(ef).length ? ef : null;
    }

    // Reading status quick-toggle
    const READ_STATUS_CYCLE=[null,"to-read","reading","read"];
    $("#readStatusBadge")?.addEventListener("click", async()=>{
      const cur=item.read_status||null;
      const next=READ_STATUS_CYCLE[(READ_STATUS_CYCLE.indexOf(cur)+1)%READ_STATUS_CYCLE.length];
      try{
        await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({read_status:next})});
        item.read_status=next;
        const it=items.find(x=>String(x.id)===String(id));
        if(it) it.read_status=next;
        renderTable();
        // Update badge in place without full re-render
        const badge=$("#readStatusBadge");
        if(badge){
          const labels={null:"+ Status","to-read":"To Read","reading":"Reading","read":"Read"};
          badge.textContent=labels[next]||"+ Status";
          badge.className=`read-status-badge read-status-${next||"none"}`;
          if(!next) badge.style.color="#9ca3af"; else badge.style.color="";
        }
      }catch(e){ toast("Could not update status","error"); }
    });

    $("#editMetaBtn")?.addEventListener("click", () => {
      $("#metaView").style.display = "none";
      $("#metaEdit").style.display = "";
      $("#editTitle").focus();
    });
    $("#cancelMetaBtn")?.addEventListener("click", () => {
      $("#metaView").style.display = "";
      $("#metaEdit").style.display = "none";
    });
    $("#saveMetaBtn")?.addEventListener("click", async () => {
      const statusEl = $("#metaSaveStatus");
      statusEl.textContent = "Saving…";
      statusEl.style.color = "";
      const newType = $("#editItemType")?.value || itemType;
      const patch = {
        item_type: newType,
        extra_fields: collectExtraFields(newType),
        title:    $("#editTitle").value.trim()    || item.title,
        authors:  $("#editAuthors").value.trim()  || null,
        year:     $("#editYear").value.trim()     || null,
        venue:    $("#editVenue").value.trim()    || null,
        doi:      $("#editDoi").value.trim()      || null,
        abstract: $("#editAbstract").value.trim() || null,
      };
      try {
        const updated = await api(`/api/library/${encodeURIComponent(id)}`, {
          method: "PATCH", body: JSON.stringify(patch)
        });
        Object.assign(item, updated);
        statusEl.textContent = "Saved.";
        setTimeout(() => renderInspector(id), 600);
      } catch (e) {
        statusEl.style.color = "red";
        statusEl.textContent = "Save failed: " + (e.message || "unknown error");
      }
    });

    // Add to collection
    $("#addToCollectionBtn").onclick=()=>addItemToCollection(id);

    // Citation export
    $("#exportBibBtn")?.addEventListener("click", async()=>{
      const safe=(item.title||"citation").replace(/[^a-z0-9]/gi,"_").slice(0,40);
      downloadText(safe+".bib", await realOrLocalBibTeX(item));
      toast("BibTeX downloaded","success");
    });
    $("#exportRisBtn")?.addEventListener("click",()=>{
      const safe=(item.title||"citation").replace(/[^a-z0-9]/gi,"_").slice(0,40);
      downloadText(safe+".ris", fmtRIS(item), "application/x-research-info-systems");
      toast("RIS downloaded","success");
    });
    $("#copyBibBtn")?.addEventListener("click", async ()=>{
      try{
        await navigator.clipboard.writeText(await realOrLocalBibTeX(item));
        toast("BibTeX copied","success");
      }catch(_e){
        toast("Could not copy BibTeX","error");
      }
    });
    $("#copyRisBtn")?.addEventListener("click", async ()=>{
      try{
        await navigator.clipboard.writeText(fmtRIS(item));
        toast("RIS copied","success");
      }catch(_e){
        toast("Could not copy RIS","error");
      }
    });
    $("#copyCiteBtn")?.addEventListener("click", async ()=>{
      const fmt = $("#citeFormatSelect")?.value || "apa";
      const text = buildBibliography([item], fmt);
      try{
        await navigator.clipboard.writeText(text);
        toast(`${fmt.toUpperCase()} citation copied`,"success");
      }catch(_e){
        toast("Could not copy citation","error");
      }
    });

    // Tag editing
    async function saveTags(tags){
      try{
        await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({tags})});
        const it=items.find(x=>String(x.id)===String(id)); if(it) it.tags=tags;
        renderTable();
      }catch(e){ toast("Could not save tags: "+e.message,"error"); }
    }
    $("#tagEditorWrap")?.addEventListener("click",async(e)=>{
      const btn=e.target.closest(".tag-del"); if(!btn) return;
      const tag=btn.getAttribute("data-tag");
      const newTags=currentTags.filter(t=>t!==tag);
      currentTags.length=0; newTags.forEach(t=>currentTags.push(t));
      await saveTags([...currentTags]);
      await renderInspector(id);
    });
    const tagInput=$("#tagInput");
    tagInput?.addEventListener("keydown",async(e)=>{
      if(e.key!=="Enter"&&e.key!==",") return;
      e.preventDefault();
      const val=tagInput.value.trim(); if(!val) return;
      if(!currentTags.includes(val)){ currentTags.push(val); await saveTags([...currentTags]); }
      tagInput.value="";
      await renderInspector(id);
    });

    // Trash / Restore / Delete forever
    $("#trashItemBtn")?.addEventListener("click", async()=>{
      try{ await api(`/api/trash/items`,{method:"POST",body:JSON.stringify({id})}); }
      catch{ try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({deleted_at:new Date().toISOString()})}); }catch{} }
      await safeRefreshItems(); renderTable(); await renderInspector(id);
      toast("Moved to Trash");
    });
    $("#restoreItemBtn")?.addEventListener("click", async()=>{
      try{ await api(`/api/trash/restore`,{method:"POST",body:JSON.stringify({type:"item",id})}); }
      catch{ try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({deleted_at:null})}); }catch{} }
      await safeRefreshItems(); renderTable(); await renderInspector(id);
      toast("Restored","success");
    });
    $("#deleteForeverBtn")?.addEventListener("click", async()=>{
      const btn=$("#deleteForeverBtn"); if(btn){ btn.disabled=true; btn.textContent="Deleting…"; }
      try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"DELETE"}); }
      catch{ try{ await api(`/api/trash/items`,{method:"DELETE",body:JSON.stringify({id})}); }catch{} }
      items=items.filter(x=>String(x.id)!==String(id));
      selectedIds.delete(String(id));
      renderTable(); $("#inspectorBody").innerHTML=`<p class="muted" style="padding:.75rem;">Select an item…</p>`;
      toast("Deleted permanently");
    });

    // PDF upload / delete
    $("#uploadPdfBtn")?.addEventListener("click",()=>$("#uploadPdfInput")?.click());
    $("#uploadPdfInput")?.addEventListener("change", async(ev)=>{
      const file = ev.target.files && ev.target.files[0];
      if(!file) return;
      const btn=$("#uploadPdfBtn"); if(btn){ btn.textContent="Uploading…"; btn.disabled=true; }
      const form = new FormData();
      form.append("paper_id", id);
      form.append("file", file);
      try{
        await api("/api/library/pdf",{ method:"POST", body:form });
        await safeRefreshItems(); renderTable(); await renderInspector(id);
        toast("PDF attached","success");
      }catch(e){ toast("Failed to upload PDF: "+e.message,"error"); }
      finally{ ev.target.value=""; }
    });
    $("#retrieveMetaBtn")?.addEventListener("click", async()=>{
      const btn=$("#retrieveMetaBtn"); if(!btn) return;
      btn.disabled=true; btn.textContent="Reading PDF…";
      try{
        const r = await api(`/api/library/${encodeURIComponent(id)}/retrieve-metadata`,{ method:"POST" });
        if(r.found){
          await safeRefreshItems(); renderTable(); await renderInspector(id);
          toast(`Identified: ${r.item?.title||"paper"}`,"success",4500);
        }else{
          btn.disabled=false; btn.textContent="Retrieve metadata from PDF";
          toast(r.no_text
            ? "This PDF has no text layer (scanned) — open it in the reader and use “Recognize text”, then try again."
            : "Couldn't identify this paper from the PDF — you can fill in the details with Edit.","error",6000);
        }
      }catch(e){
        btn.disabled=false; btn.textContent="Retrieve metadata from PDF";
        toast("Could not read the PDF: "+await errorMessage(e),"error");
      }
    });
    $("#deletePdfBtn")?.addEventListener("click", async()=>{
      const btn=$("#deletePdfBtn"); if(!btn) return;
      const prev=btn.textContent; btn.disabled=true; btn.textContent="Removing…";
      try{
        await api(`/api/library/pdf?paper_id=${encodeURIComponent(id)}`,{method:"DELETE"});
        // Reload items from DB so client state matches actual DB state
        await safeRefreshItems();
        const it=items.find(x=>String(x.id)===String(id));
        if(it) it.meta_fresh=true;
        renderTable(); await renderInspector(id);
        toast("PDF removed","success");
      }catch(e){
        btn.disabled=false; btn.textContent=prev;
        toast("Failed to remove PDF: "+(e.message||"unknown error"),"error");
      }
    });

    // Attached files
    renderAttachmentsPanel(id);
    // Related section
    await renderRelated(id);
    // Notes
    await renderNotes(id);
  }

  // ---- Attached files (any type), Zotero-style ----
  function fmtBytes(n){
    if(!n && n!==0) return "";
    if(n<1024) return `${n} B`;
    if(n<1024*1024) return `${(n/1024).toFixed(0)} KB`;
    return `${(n/1024/1024).toFixed(1)} MB`;
  }
  async function renderAttachmentsPanel(itemId){
    const panel = document.getElementById("attachPanel");
    if(!panel) return;
    let list = [];
    try{ list = (await api(`/api/library/attachments?paper_id=${encodeURIComponent(itemId)}`)).attachments || []; }
    catch{ panel.innerHTML = `<p class="muted" style="font-size:.78rem;margin:0;">Couldn't load attached files.</p>`; return; }
    if(!panel.isConnected) return; // inspector switched to another item meanwhile

    panel.innerHTML = `
      <div style="display:flex;align-items:center;gap:.4rem;margin-bottom:${list.length?'.3rem':'0'};">
        <span class="insp-sub-hdr" style="margin:0;">Files${list.length?` (${list.length})`:''}</span>
        <span style="flex:1"></span>
        <button class="btn btn-secondary" id="attachFileBtn" style="font-size:.77rem;padding:.18rem .45rem;" title="Attach any file to this item — data, slides, supplementary material, images…">+ Attach file</button>
        <input id="attachFileInput" type="file" multiple style="display:none;">
      </div>
      ${list.length?`<ul style="list-style:none;margin:0;padding:0;">
        ${list.map(a=>`<li style="display:flex;align-items:center;gap:.4rem;padding:.2rem 0;font-size:.8rem;">
          <span style="flex-shrink:0;">${_T_FILE.replace('display:block;margin:auto','display:inline-block')}</span>
          <a href="/api/library/attachments/${a.id}/download" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="Download ${esc(a.filename)}">${esc(a.filename)}</a>
          <span class="muted" style="font-size:.72rem;flex-shrink:0;">${esc(fmtBytes(Number(a.file_size)))}</span>
          <button class="att-remove" data-att-id="${a.id}" title="Remove this file" aria-label="Remove ${esc(a.filename)}" style="border:none;background:none;color:#b91c1c;cursor:pointer;font-size:.9rem;padding:0 .2rem;">×</button>
        </li>`).join("")}
      </ul>`:""}`;

    $("#attachFileBtn")?.addEventListener("click",()=>$("#attachFileInput")?.click());
    $("#attachFileInput")?.addEventListener("change", async(ev)=>{
      const files = Array.from(ev.target.files||[]);
      const btn = $("#attachFileBtn"); if(btn){ btn.disabled=true; btn.textContent="Uploading…"; }
      let added = 0;
      for(const f of files){
        const form = new FormData();
        form.append("paper_id", itemId);
        form.append("file", f);
        try{ await api("/api/library/attachments",{ method:"POST", body:form }); added++; }
        catch(e){ toast(`Could not attach ${f.name}: ${await errorMessage(e)}`,"error"); }
      }
      const it = items.find(x=>String(x.id)===String(itemId));
      if(it) it.attachment_count = (Number(it.attachment_count)||0) + added;
      renderTable();
      if(added) toast(`Attached ${added} file${added===1?'':'s'}`,"success");
      await renderAttachmentsPanel(itemId);
    });
    panel.querySelectorAll(".att-remove").forEach(btn=>btn.addEventListener("click", async()=>{
      const a = list.find(x=>String(x.id)===btn.dataset.attId);
      if(!a || !confirm(`Remove "${a.filename}" from this item? The file will be deleted.`)) return;
      try{
        await api(`/api/library/attachments/${a.id}`,{ method:"DELETE" });
        const it = items.find(x=>String(x.id)===String(itemId));
        if(it) it.attachment_count = Math.max(0,(Number(it.attachment_count)||0)-1);
        renderTable();
        await renderAttachmentsPanel(itemId);
      }catch(e){ toast("Could not remove file: "+await errorMessage(e),"error"); }
    }));
  }

  // ---- PDF annotation panel in inspector ----
  async function renderAnnotationPanel(paperId, pdfViewerUrl){
    const panel = document.getElementById("annotPanel");
    if (!panel) return;

    let annotData = { annotations: [], pdf_url: null };
    try {
      const res = await api(`/api/library/pdf-annotations?paper_id=${encodeURIComponent(paperId)}`);
      annotData = res || annotData;
    } catch(_) {}

    const annots = Array.isArray(annotData.annotations) ? annotData.annotations : [];
    const highlights = annots.filter(a => a.type === "highlight" || a.type === "underline");
    const notes     = annots.filter(a => a.type === "note");

    if (!annots.length) {
      panel.innerHTML = pdfViewerUrl
        ? `<div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:.6rem .75rem;font-size:.83rem;color:#6b7280;">
             No highlights or notes yet. <a href="${esc(pdfViewerUrl)}" style="color:#2e7f9f;">Open in PDF viewer</a> to start annotating.
           </div>`
        : "";
      return;
    }

    const summaryLine = [
      highlights.length ? `${highlights.length} highlight${highlights.length>1?"s":""}` : "",
      notes.length ? `${notes.length} note${notes.length>1?"s":""}` : ""
    ].filter(Boolean).join(", ");

    const annotHtml = annots.slice(0, 6).map(a => {
      const icon = a.type === "note" ? "📝" : (a.type === "underline" ? "U" : "🖊");
      const color = a.type === "note" ? "rgba(46,127,159,.18)" : (a.color || "rgba(255,235,59,.45)");
      const border = a.type === "note" ? "#0284c7" : (a.color || "#d4a017");
      return `<div data-annot-id="${esc(a.id||"")}" style="background:${color};border-left:3px solid ${border};border-radius:0 6px 6px 0;padding:.4rem .6rem;margin:.3rem 0;font-size:.82rem;">
        <span style="margin-right:.3rem;">${icon}</span>${esc(a.quote||"").slice(0,120)}${(a.quote||"").length>120?"…":""}
        ${a.note?`<div style="font-style:italic;color:#555;margin-top:.2rem;font-size:.8rem;">"${esc(a.note)}"</div>`:""}
        <div style="margin-top:.25rem;"><button class="btn btn-secondary annot-to-note" style="font-size:.75rem;padding:.15rem .45rem;">→ Send to note</button></div>
      </div>`;
    }).join("");

    const moreNote = annots.length > 6
      ? `<p style="font-size:.78rem;color:#6b7280;margin:.25rem 0;">${annots.length-6} more in PDF viewer…</p>`
      : "";

    panel.innerHTML = `
      <div style="margin:.25rem 0;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.35rem;">
          <strong style="font-size:.85rem;">${summaryLine}</strong>
          <span>
            <button class="btn btn-secondary" id="exportAnnotBtn" style="font-size:.75rem;padding:.2rem .5rem;">↓ Export</button>
            ${pdfViewerUrl?`<a href="${esc(pdfViewerUrl)}" style="font-size:.8rem;color:#2e7f9f;margin-left:.5rem;">Open PDF viewer →</a>`:""}
          </span>
        </div>
        ${annotHtml}${moreNote}
      </div>`;

    // Send an individual annotation to the Notes panel
    panel.querySelectorAll(".annot-to-note").forEach(btn=>{
      btn.addEventListener("click", async ()=>{
        const wrap = btn.closest("[data-annot-id]");
        const aid = wrap?.getAttribute("data-annot-id");
        const a = annots.find(x=>String(x.id)===String(aid));
        if(!a) return;
        const text = a.quote ? (a.note ? `"${a.quote}"\n\n${a.note}` : `"${a.quote}"`) : (a.note||"");
        if(!text) return;
        try{
          await api("/api/notes",{method:"POST",body:JSON.stringify({paper_id:paperId,text})});
          await renderNotes(paperId);
          toast("Added to notes","success");
        }catch(e){ toast("Could not add note: "+e.message,"error"); }
      });
    });

    // Export all highlights/notes as a markdown file
    $("#exportAnnotBtn")?.addEventListener("click", ()=>{
      const lines = annots.map(a=>{
        const label = a.type === "note" ? "Note" : (a.type === "underline" ? "Underline" : "Highlight");
        let s = `- **${label}** (p.${a.page}): ${a.quote||""}`;
        if(a.note) s += `\n  > ${a.note}`;
        return s;
      });
      const md = `# Annotations\n\n${lines.join("\n\n")}\n`;
      downloadText("annotations.md", md, "text/markdown");
      toast("Annotations exported","success");
    });
  }

  // ---- Related items: show collection siblings ----
  async function renderRelated(itemId){
    const ul=$("#relatedList");
    if(!ul) return;

    const item=items.find(x=>String(x.id)===String(itemId));
    const colIds=(item?.collection_ids||[]);

    // Papers in the same collection(s), excluding self
    const siblings=items.filter(x=>
      String(x.id)!==String(itemId) &&
      !x.deleted_at &&
      colIds.some(cid=>(x.collection_ids||[]).includes(cid))
    ).slice(0,8);

    ul.innerHTML = siblings.length
      ? siblings.map(r=>`<li style="padding:.3rem 0;border-bottom:1px solid #f3f4f6;"><a href="#" data-open="${esc(r.id)}" style="font-size:.85rem;">${esc(r.title||r.id)}</a> <span class="muted" style="font-size:.8rem;">${esc(r.year??"")}</span></li>`).join("")
      : `<li class="muted" style="font-size:.85rem;">No items in the same collection.</li>`;

    ul.onclick=(e)=>{
      const a=e.target.closest("a[data-open]"); if(!a) return;
      e.preventDefault(); renderInspector(a.getAttribute("data-open"));
    };
  }

  // ---- Notes ----
  async function renderNotes(paperId){
    const list=$("#notesList");
    if(!list) return;
    list.innerHTML=`<li class="muted" style="padding:.75rem;">Loading…</li>`;
    try{
      const notes=await api(`/api/notes?paper_id=${encodeURIComponent(paperId)}`);
      list.innerHTML = (Array.isArray(notes)&&notes.length)
        ? notes.map(n=>`
          <li data-note="${n.id}">
            <button class="del" title="Delete note">×</button>
            <div style="white-space:pre-wrap; margin-top:.25rem;">${esc(n.text)}</div>
            <div class="muted" style="font-size:.8rem; margin-top:.25rem;">${new Date(n.created_at).toLocaleString()}</div>
          </li>`).join("")
        : `<li class="muted" style="padding:.75rem;">No notes yet.</li>`;
    }catch{ list.innerHTML=`<li class="muted" style="padding:.75rem;">Could not load notes.</li>`; }

    list.onclick=async(e)=>{
      const b=e.target.closest(".del"); if(!b) return;
      const li=b.closest("li[data-note]"); const nid=li.getAttribute("data-note");
      await api(`/api/notes/${encodeURIComponent(nid)}`,{method:"DELETE"});
      await renderNotes(paperId);
    };
    const addBtn=$("#addNoteBtn");
    if(addBtn) addBtn.onclick=async()=>{
      const noteText=$("#noteText");
      const txt=noteText?.value.trim(); if(!txt) return;
      await api("/api/notes",{method:"POST",body:JSON.stringify({paper_id:paperId,text:txt})});
      if(noteText) noteText.value="";
      await renderNotes(paperId);
    };
  }

  // ---- PDF import (front-end hook; requires /api/library/import-pdf on server) ----
  function activeRealCollectionId(){
    return (typeof currentCollectionId==="number") ? currentCollectionId : null;
  }
  async function handlePdfUpload(file){
    if(!file) return;
    const form = new FormData();
    form.append("file", file);
    const cid = activeRealCollectionId();
    if(cid) form.append("collectionId", String(cid));

    try{
      const res = await api("/api/library/import-pdf",{ method:"POST", body:form });
      // Expect server to return { item } or { items: [...] }
      let createdItem = null;
      if(res && res.item){
        createdItem = cid ? { ...res.item, collection_ids: [cid] } : res.item;
        const idx = items.findIndex(x=>String(x.id)===String(createdItem.id));
        if(idx>=0) items[idx]=createdItem; else items.push(createdItem);
      }else if(res && Array.isArray(res.items) && res.items.length){
        createdItem = res.items[0];
        items = res.items;
      }else{
        await safeRefreshItems();
      }
      renderTable();
      if(createdItem){
        currentSelection = createdItem.id;
        await renderInspector(currentSelection);
      }
    }catch(e){
      console.error("PDF import failed", e);
      alert("Could not import PDF. Please try again.");
    }
  }

  // Any file: PDFs go through the PDF import (which can identify the paper
  // from its DOI/title); anything else becomes a standalone "File" item with
  // the file attached — same as dropping a file into Zotero.
  const isPdfFile = (f)=>f && (f.type==="application/pdf" || /\.pdf$/i.test(f.name||""));
  async function errorMessage(e){
    try{ return JSON.parse(e.message).error || e.message; }catch{ return e.message || "unknown error"; }
  }
  async function handleFileUpload(file){
    if(!file) return;
    if(isPdfFile(file)) return handlePdfUpload(file);
    const form = new FormData();
    form.append("file", file);
    const cid = activeRealCollectionId();
    if(cid) form.append("collectionId", String(cid));
    try{
      const res = await api("/api/library/import-file",{ method:"POST", body:form });
      const created = cid ? { ...res.item, collection_ids:[cid] } : res.item;
      items.push(created);
      renderTable();
      currentSelection = created.id;
      await renderInspector(currentSelection);
      toast(`Added "${created.title}"`,"success");
    }catch(e){
      toast("Could not add file: "+await errorMessage(e),"error");
    }
  }

  async function handleAddByDoi(input){
    const identifier = (input.value || "").trim();
    if(!identifier) return;
    // A plain web address that isn't a DOI/OpenAlex link is saved as a web
    // page (title/URL/accessed date), the way Zotero does for any site.
    const isWebUrl = /^https?:\/\//i.test(identifier) && !/doi\.org\/|openalex\.org\/W\d+/i.test(identifier);
    try{
      const cid = activeRealCollectionId();
      const res = isWebUrl
        ? await api("/api/library/add-web", { method:"POST", body: JSON.stringify({ url: identifier, collectionId: cid }) })
        : await api("/api/library/add-by-doi", { method:"POST", body: JSON.stringify({ identifier, collectionId: cid }) });
      if(res?.duplicate){
        toast(cid?"Already in your library — added to this folder":"Already in your library","info");
        currentSelection = res.existing_id;
        await safeRefreshItems();
      } else if(res?.item){
        const newItem = cid ? { ...res.item, collection_ids: [cid] } : res.item;
        const idx = items.findIndex(x=>String(x.id)===String(newItem.id));
        if(idx>=0) items[idx]=newItem; else items.push(newItem);
        currentSelection = newItem.id;
        const col = cid ? collections.find(c=>String(c.id)===String(cid)) : null;
        toast(isWebUrl?(col?`Web page saved to "${col.name}"`:"Web page saved to library"):(col?`Added to "${col.name}"`:"Added to library"),"success");
      } else {
        await safeRefreshItems();
      }
      renderTable();
      if(currentSelection) await renderInspector(currentSelection);
      input.value = "";
    }catch(e){
      console.error("Add by DOI failed", e);
      toast(String(e?.message || "Could not find that paper"), "error");
    }
  }

  // ---- Column resizers ----
  function initResizers(){
    const grid=$(".lib-grid");
    if(!grid) return;
    const resizers=$$(".lib-resizer");
    resizers.forEach((handle,idx)=>{
      handle.addEventListener("mousedown",(startEv)=>{
        startEv.preventDefault();
        handle.classList.add("dragging");
        const startX=startEv.clientX;
        const isLeft=(idx===0);
        const startVal=parseInt(
          getComputedStyle(grid).getPropertyValue(isLeft?"--lib-left":"--lib-right")||
          (isLeft?"240":"310"),10
        );
        const onMove=(ev)=>{
          const delta=isLeft?(ev.clientX-startX):(startX-ev.clientX);
          const next=Math.max(140,startVal+delta);
          grid.style.setProperty(isLeft?"--lib-left":"--lib-right",`${next}px`);
        };
        const onUp=()=>{
          handle.classList.remove("dragging");
          document.removeEventListener("mousemove",onMove);
          document.removeEventListener("mouseup",onUp);
        };
        document.addEventListener("mousemove",onMove);
        document.addEventListener("mouseup",onUp);
      });
    });
  }

  // ---- Bind UI & observers ----
  function bindUI(){

    bindNewCollectionButtons();
    bindColumnsButton();
    renderTableHead();

    // Add-by-DOI / identifier bindings
    const addDoiInput = $("#addByDoiInput");
    const addDoiBtn   = $("#addByDoiBtn");
    if(addDoiInput && addDoiBtn){
      addDoiBtn.addEventListener("click", ()=>handleAddByDoi(addDoiInput));
      addDoiInput.addEventListener("keydown", (ev)=>{
        if(ev.key === "Enter"){ ev.preventDefault(); handleAddByDoi(addDoiInput); }
      });
    }

    // Standalone notes — a note that's its own library item, not tied to a
    // paper (distinct from the existing per-paper Notes tab in the
    // inspector, backed by the `notes` table with paper_id NOT NULL).
    // Deliberately reuses library_items instead of a parallel note system:
    // item_type='note', body in the already-existing-but-unused-for-this
    // notes_raw column — search/tags/collections/export all already work
    // on library_items for free. No new server endpoints needed: POST
    // /api/library already accepts a bare {id,title} with no doi, and
    // PATCH /api/library/:id already accepts both item_type and notes_raw.
    $("#newNoteBtn")?.addEventListener("click", async()=>{
      const title = (prompt("Note title:") || "").trim();
      if(!title) return;
      const id = "note:" + Date.now();
      try{
        await fetch("/api/library", {
          method:"POST", credentials:"include",
          headers:{"Content-Type":"application/json"},
          body: JSON.stringify({ id, title })
        });
        await fetch("/api/library/"+encodeURIComponent(id), {
          method:"PATCH", credentials:"include",
          headers:{"Content-Type":"application/json"},
          body: JSON.stringify({ item_type:"note", notes_raw:"" })
        });
        await safeRefreshItems(); renderTable(); await renderInspector(id);
        toast("Note created","success");
      }catch(e){ toast("Could not create note","error"); }
    });

    // PDF import bindings
    const importBtn   = $("#importPdfBtn");
    const importInput = $("#importPdfInput");
    if(importBtn && importInput){
      importBtn.addEventListener("click",()=>importInput.click());
      importInput.addEventListener("change", async(ev)=>{
        for(const file of Array.from(ev.target.files||[])) await handleFileUpload(file);
        // Reset so selecting same file again still triggers change
        ev.target.value="";
      });
    }

    // Drag-and-drop: dropping files anywhere on the library page imports them
    // the same way "Add file" does — Zotero-style, no need to hunt for the
    // button. PDFs are identified as papers; other files become File items.
    // Multiple files are imported one at a time. Dragging text/links is
    // ignored, since only files carry `dataTransfer.files`.
    (function wireDropzone(){
      const grid = $("#libGrid");
      if(!grid) return;
      let overlay=null, dragDepth=0;
      function showOverlay(){
        if(overlay) return;
        overlay=document.createElement("div");
        overlay.textContent="Drop files to add to your library";
        Object.assign(overlay.style,{
          position:"fixed", inset:"0", zIndex:"9998", display:"flex",
          alignItems:"center", justifyContent:"center", fontSize:"1.1rem",
          fontWeight:"600", color:"#0369a1", background:"rgba(224,242,254,.85)",
          border:"3px dashed #0284c7", pointerEvents:"none"
        });
        document.body.appendChild(overlay);
      }
      function hideOverlay(){ if(overlay){ overlay.remove(); overlay=null; } dragDepth=0; }
      function hasFiles(ev){ return Array.from(ev.dataTransfer?.types||[]).includes("Files"); }
      document.addEventListener("dragenter",(ev)=>{
        if(!hasFiles(ev)) return;
        ev.preventDefault(); dragDepth++; showOverlay();
      });
      document.addEventListener("dragover",(ev)=>{ if(hasFiles(ev)) ev.preventDefault(); });
      document.addEventListener("dragleave",(ev)=>{
        if(!hasFiles(ev)) return;
        dragDepth=Math.max(0,dragDepth-1);
        if(dragDepth===0) hideOverlay();
      });
      document.addEventListener("drop", async(ev)=>{
        if(!hasFiles(ev)) return;
        ev.preventDefault();
        hideOverlay();
        // Folders show up as zero-byte, type-less entries — skip them.
        const files = Array.from(ev.dataTransfer?.files||[]).filter(f=>f.size>0 || f.type);
        if(!files.length){ toast("Nothing to add — drop files, not folders","error"); return; }
        for(const f of files){ await handleFileUpload(f); }
      });
    })();

    // Export the currently visible items (selected collection + filters) as one .bib file
    $("#exportLibBibBtn")?.addEventListener("click", async()=>{
      const list = applyFilters(currentViewItems()).filter(it=>!NON_CITABLE_TYPES.has(getItemType(it)));
      if(!list.length){ toast("Nothing to export","error"); return; }
      const usedKeys = new Set();
      const rawEntries = await Promise.all(list.map(item=>realOrLocalBibTeX(item)));
      const entries = rawEntries.map(entry=>{
        const m = entry.match(/^@\w+\{([^,]*),/);
        if(m){
          let key = m[1], n = 2, base = m[1];
          while(usedKeys.has(key)){ key = base + n; n++; }
          usedKeys.add(key);
          if(key !== base) entry = entry.replace(/^(@\w+\{)[^,]*,/, `$1${key},`);
        }
        return entry;
      });
      const col = collections.find(c=>String(c.id)===String(currentCollectionId));
      const name = col ? col.name.toLowerCase().replace(/[^a-z0-9]+/g,"-") : "library";
      downloadText(`scienceecosystem-${name}.bib`, entries.join("\n\n")+"\n");
      toast(`Exported ${list.length} item${list.length===1?"":"s"} as .bib`,"success");
    });

    // ---- Keyboard shortcuts ----
    document.addEventListener("keydown", async(ev)=>{
      // Don't fire when typing in inputs / textareas / contenteditable
      const tag=(ev.target?.tagName||"").toLowerCase();
      if(tag==="input"||tag==="textarea"||tag==="select"||ev.target?.isContentEditable) return;

      const rows=[...$$("#itemsTbody tr[data-id]")];
      const curIdx=rows.findIndex(r=>r.getAttribute("data-id")===currentSelection);

      if(ev.key==="ArrowDown"||ev.key==="ArrowUp"){
        ev.preventDefault();
        const next=ev.key==="ArrowDown"
          ? (curIdx<0 ? 0 : Math.min(curIdx+1,rows.length-1))
          : (curIdx<0 ? rows.length-1 : Math.max(curIdx-1,0));
        const tr=rows[next]; if(!tr) return;
        const id=tr.getAttribute("data-id");
        selectedIds=new Set([id]); lastClickId=id; currentSelection=id;
        $$("#itemsTbody tr").forEach(r=>r.classList.toggle("selected", selectedIds.has(r.getAttribute("data-id"))));
        tr.scrollIntoView({block:"nearest"});
        await renderInspector(currentSelection);
        return;
      }

      if(ev.key==="Delete"||ev.key==="Backspace"){
        ev.preventDefault();
        const toTrash=[...selectedIds].filter(id=>{ const it=items.find(x=>String(x.id)===String(id)); return it&&!it.deleted_at; });
        if(!toTrash.length) return;
        for(const id of toTrash){
          try{ await api("/api/trash/items",{method:"POST",body:JSON.stringify({id})}); }
          catch{ try{ await api(`/api/library/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({deleted_at:new Date().toISOString()})}); }catch{} }
        }
        selectedIds=new Set(); await safeRefreshItems(); renderTable();
        toast(`${toTrash.length} item${toTrash.length===1?"":"s"} moved to Trash`);
        return;
      }

      if(ev.key==="Enter"){
        if(!currentSelection) return;
        ev.preventDefault();
        const item=items.find(x=>String(x.id)===String(currentSelection));
        if(!item) return;
        const openAlexId=item.openalex_id||item.id||"";
        const localPdf=item.local_pdf_path?`/api/library/pdf?paper_id=${encodeURIComponent(item.id)}`:null;
        const pdfUrl=localPdf||item.pdf_url||null;
        if(pdfUrl&&openAlexId){
          window.location.href=`pdf-viewer.html?id=${encodeURIComponent(openAlexId)}&pdf=${encodeURIComponent(pdfUrl)}`;
        } else if(pdfUrl){
          window.location.href=`pdf-viewer.html?pdf=${encodeURIComponent(pdfUrl)}`;
        }
        return;
      }
    });

    // ---- Tag panel in sidebar ----
    function renderTagPanel(){
      const panel=$("#tagSidePanel");
      if(!panel) return;
      // Collect all tags from non-deleted items in current view
      const viewItems=applyFilters(currentViewItems());
      const tagCounts={};
      viewItems.forEach(it=>{ (it.tags||[]).forEach(t=>{ tagCounts[t]=(tagCounts[t]||0)+1; }); });
      const tags=Object.keys(tagCounts).sort();
      if(!tags.length){ panel.innerHTML="<p style=\"font-size:.75rem;color:#9ca3af;padding:.4rem .65rem;margin:0;\">No tags yet.</p>"; return; }

      panel.innerHTML=`
        <div style="padding:.35rem .5rem;display:flex;flex-wrap:wrap;gap:.25rem;">
          ${tags.map(t=>{
            const active=tagFilterTerms.includes(t.toLowerCase());
            return `<span class="tag-side-chip${active?" active":""}" data-tag="${esc(t)}" style="font-size:.72rem;padding:.1rem .4rem;border-radius:999px;cursor:pointer;border:1px solid ${active?"#3b82f6":"#d1d5db"};background:${active?"#dbeafe":"#f3f4f6"};color:${active?"#1e40af":"#374151"};">${esc(t)} <span style="color:#9ca3af;">${tagCounts[t]}</span></span>`;
          }).join("")}
        </div>`;

      panel.querySelectorAll(".tag-side-chip").forEach(chip=>{
        chip.addEventListener("click",()=>{
          const t=chip.getAttribute("data-tag").toLowerCase();
          if(tagFilterTerms.includes(t)){
            tagFilterTerms=tagFilterTerms.filter(x=>x!==t);
          } else {
            tagFilterTerms=[...tagFilterTerms,t];
          }
          renderTagPanel();
          renderTable();
        });
      });
    }
    _renderTagPanel=renderTagPanel;
    renderTagPanel();
  }
})();
