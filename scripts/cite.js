// scripts/cite.js — the one Cite panel and the one set of exporters.
//
// Every "Cite" entry point on the site (paper cards, the paper page header,
// the library inspector, library multi-select and view export, profile
// publications) opens this same panel. Formatted citations are rendered
// server-side by citeproc (server/cite.js, POST /api/cite); BibTeX and RIS
// are written here from the same CSL-JSON, so every format agrees.
//
// Load before components.js — paper cards embed a citation spec at render time.
(function () {
  if (globalThis.SE?.cite) return;

  var STYLES = [
    ["apa", "APA 7th"],
    ["mla", "MLA 9th"],
    ["chicago", "Chicago (author-date)"],
    ["harvard", "Harvard"],
    ["vancouver", "Vancouver"],
    ["ieee", "IEEE"],
    ["nature", "Nature"],
  ];
  // Export formats sit in the same dropdown; they're written here, not by citeproc.
  var FORMATS = [
    ["bibtex", "BibTeX"],
    ["ris", "RIS"],
  ];
  var CUSTOM = "__custom__";
  var STYLE_KEY = "se_cite_style";
  var CUSTOM_KEY = "se_cite_custom_style";
  var CUSTOM_LABEL_KEY = "se_cite_custom_label";
  // "The style of the paper's own journal" — offered only when that journal
  // has a named style in Zotero's repository (same lookup as the journal
  // page's .csl download). Remembered as a preference: once chosen, every
  // paper opens in its own journal's style where one exists, else APA.
  var JOURNAL = "__journal__";
  var journalStyleCache = new Map(); // journal name -> Promise<{styleUrl}|null>

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>'"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c];
    });
  }
  function get(obj, path, fb) {
    var cur = obj, p = path.split(".");
    for (var i = 0; i < p.length; i++) { if (cur == null) return fb; cur = cur[p[i]]; }
    return cur == null ? fb : cur;
  }
  function store(key, val) {
    try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (_) {}
  }
  function load(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  // ---------- data → CSL-JSON ----------
  function bareDoi(raw) {
    return String(raw || "").trim()
      .replace(/^doi:\s*/i, "")
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
      .trim();
  }

  // "Celine E. J. van Bijsterveldt" → family "van Bijsterveldt"; also takes
  // "Last, First". Lowercase particles start the family name.
  var PARTICLE = /^(van|von|der|den|de|del|della|des|di|da|du|la|le|ter|ten|zu|dos|das|do|y|bin|al|el)$/;
  var SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i;
  function parseName(full) {
    var s = String(full || "").replace(/\s+/g, " ").trim();
    if (!s) return null;
    if (s.indexOf(",") > 0) {
      var c = s.indexOf(",");
      var fam = s.slice(0, c).trim(), giv = s.slice(c + 1).trim();
      return giv ? { family: fam, given: giv } : { family: fam };
    }
    var parts = s.split(" ");
    var suffix = parts.length > 2 && SUFFIX.test(parts[parts.length - 1]) ? parts.pop() : "";
    if (parts.length === 1) return { literal: s };
    var start = parts.length - 1;
    for (var i = 1; i < parts.length - 1; i++) { if (PARTICLE.test(parts[i])) { start = i; break; } }
    var name = { family: parts.slice(start).join(" "), given: parts.slice(0, start).join(" ") };
    if (suffix) name.suffix = suffix;
    return name;
  }
  // Library author strings: "First Last, First Last" (what imports store and
  // the edit field asks for), or older "Last, First; Last, First".
  function parseAuthorList(str) {
    var s = String(str || "").trim();
    if (!s) return [];
    var parts = s.indexOf(";") >= 0 ? s.split(";") : s.split(/\s*,\s*|\s+(?:and|&)\s+/i);
    return parts.map(function (x) { return x.trim(); }).filter(Boolean).map(parseName).filter(Boolean);
  }
  function issued(year) {
    var y = parseInt(year, 10);
    return Number.isFinite(y) ? { "date-parts": [[y]] } : undefined;
  }
  function dateParts(str) {
    var m = String(str || "").match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
    if (!m) return undefined;
    return { "date-parts": [[m[1], m[2], m[3]].filter(Boolean).map(Number)] };
  }
  function clean(obj) {
    Object.keys(obj).forEach(function (k) {
      if (obj[k] === undefined || obj[k] === null || obj[k] === "" || (Array.isArray(obj[k]) && !obj[k].length)) delete obj[k];
    });
    return obj;
  }

  var OPENALEX_TYPES = {
    "article": "article-journal", "review": "article-journal", "letter": "article-journal",
    "editorial": "article-journal", "erratum": "article-journal", "retraction": "article-journal",
    "book-chapter": "chapter", "book": "book", "monograph": "book", "reference-entry": "entry-encyclopedia",
    "dataset": "dataset", "software": "software", "preprint": "article", "dissertation": "thesis",
    "report": "report", "standard": "standard", "peer-review": "review", "paratext": "document",
    "proceedings-article": "paper-conference", "conference-paper": "paper-conference",
  };
  // OpenAlex work → citation spec. With a DOI the server swaps in Crossref's
  // record (structured names, deposited volume/pages) unless prefer:"given".
  function fromOpenAlex(work, opts) {
    var src = get(work, "primary_location.source", null) || get(work, "host_venue", null) || {};
    var type = OPENALEX_TYPES[work.type] || "article-journal";
    if (type === "article-journal" && src.type === "conference") type = "paper-conference";
    if (type === "article-journal" && src.type === "repository") type = "article";
    var first = get(work, "biblio.first_page", ""), last = get(work, "biblio.last_page", "");
    var doi = bareDoi(work.doi || get(work, "ids.doi", ""));
    var isRepo = src.type === "repository";
    var csl = clean({
      type: type,
      title: work.display_name || work.title || "Untitled",
      author: (work.authorships || []).map(function (a) { return parseName(get(a, "author.display_name", "")); }).filter(Boolean),
      issued: issued(work.publication_year),
      "container-title": isRepo ? undefined : src.display_name,
      publisher: isRepo ? src.display_name : (type === "book" || type === "report" || type === "dataset" ? (src.host_organization_name || src.publisher) : undefined),
      volume: get(work, "biblio.volume", ""),
      issue: get(work, "biblio.issue", ""),
      page: first && last && last !== first ? first + "-" + last : first,
      ISSN: src.issn_l,
      DOI: doi,
      URL: doi ? undefined : (get(work, "primary_location.landing_page_url", "") || work.id),
    });
    return { csl: csl, doi: doi || undefined, prefer: (opts && opts.prefer) || "crossref" };
  }

  var LIBRARY_TYPES = {
    "journal-article": "article-journal", "review": "article-journal", "letter": "article-journal",
    "editorial": "article-journal", "book": "book", "book-chapter": "chapter",
    "conference-paper": "paper-conference", "preprint": "article", "dataset": "dataset",
    "dissertation": "thesis", "report": "report", "webpage": "webpage", "other": "document",
  };
  // Library item → spec. The user's own (possibly edited) metadata is what
  // gets cited — what the Info tab shows is what the citation says.
  // Library item → CSL from the Zotero-style schema (scripts/item-schema.js):
  // every stored field with a CSL variable, the type's own fields first (so
  // a report's Institution wins over an older Publisher value), then any
  // field kept from another type. Creator roles → editor/translator/…
  function fromLibrary(item) {
    var S = globalThis.SE_ITEM_SCHEMA;
    if (!S) return fromLibraryBasic(item);
    var ef = item.extra_fields;
    if (typeof ef === "string") { try { ef = JSON.parse(ef); } catch (_) { ef = null; } }
    ef = ef || {};
    var tkey = S.TYPES[item.item_type] ? item.item_type : "journal-article";
    var t = S.TYPES[tkey];
    var venue = String(item.venue || "").trim();
    var csl = {
      type: t.csl || "document",
      title: item.title || "Untitled",
      author: parseAuthorList(item.authors),
      issued: issued(item.year),
      DOI: bareDoi(item.doi),
    };
    var order = S.fieldsOf(tkey).map(function (f) { return f.key; });
    Object.keys(ef).forEach(function (k) { if (order.indexOf(k) < 0) order.push(k); });
    var filled = {};
    order.forEach(function (k) {
      var f = S.FIELDS[k], v = ef[k];
      if (!f || !f[2] || v == null || String(v).trim() === "") return;
      var cv = f[2];
      if (cv === "issued" || cv === "accessed" || cv === "submitted") {
        var d = dateParts(v);
        if (d && !filled[cv]) { csl[cv] = d; filled[cv] = 1; }
        return;
      }
      if (filled[cv]) return;
      csl[cv] = String(v).trim(); filled[cv] = 1;
    });
    Object.keys(S.ROLES).forEach(function (r) {
      var cv = S.ROLES[r][2];
      if (cv && ef[r]) { var names = parseAuthorList(ef[r]); if (names.length) csl[cv] = names; }
    });
    if (t.venue) csl["container-title"] = venue || undefined;
    if (tkey === "conference-paper" && !csl["container-title"] && ef.conference) csl["container-title"] = ef.conference;
    if (tkey === "other" && venue) csl["container-title"] = venue;
    if (ef.arxiv_id) {
      csl.number = "arXiv:" + String(ef.arxiv_id).replace(/^arxiv:/i, "");
      if (!csl.publisher) csl.publisher = "arXiv";
    }
    // Types without a container: an imported venue is the repository / school
    if (!t.venue && !csl.publisher && venue && /^(preprint|dataset|dissertation|report)$/.test(tkey)) csl.publisher = venue;
    // "fill": the user's own metadata is what gets cited, but details it's
    // missing (volume, issue, pages, ISSN, journal, place…) come from Crossref.
    return csl.DOI ? { csl: clean(csl), doi: csl.DOI, prefer: "fill" } : { csl: clean(csl), prefer: "given" };
  }

  function fromLibraryBasic(item) {
    var ef = item.extra_fields;
    if (typeof ef === "string") { try { ef = JSON.parse(ef); } catch (_) { ef = null; } }
    ef = ef || {};
    var type = LIBRARY_TYPES[item.item_type] || "article-journal";
    var venue = item.venue || "";
    var csl = {
      type: type,
      title: item.title || "Untitled",
      author: parseAuthorList(item.authors),
      issued: issued(item.year),
      volume: ef.volume, issue: ef.issue, page: ef.pages,
      ISSN: ef.issn, ISBN: ef.isbn, edition: ef.edition,
      publisher: ef.publisher,
      DOI: bareDoi(item.doi),
      URL: ef.url,
      accessed: dateParts(ef.accessed),
    };
    if (type === "paper-conference") {
      csl["event-title"] = ef.conference;
      csl["container-title"] = venue || ef.conference;
    } else if (type === "thesis") {
      csl.publisher = ef.institution || ef.publisher;
    } else if (type === "article") {
      csl["container-title"] = venue || undefined;
      csl.publisher = ef.repository || (ef.arxiv_id ? "arXiv" : ef.publisher);
      csl.number = ef.arxiv_id ? "arXiv:" + String(ef.arxiv_id).replace(/^arxiv:/i, "") : undefined;
    } else if (type === "dataset") {
      csl.publisher = ef.publisher || ef.repository || venue || undefined;
    } else if (type !== "book" && type !== "report") {
      csl["container-title"] = venue || undefined;
    }
    // "fill": the user's own metadata is what gets cited, but details it's
    // missing (volume, issue, pages, ISSN, journal) come from Crossref.
    return csl.DOI ? { csl: clean(csl), doi: csl.DOI, prefer: "fill" } : { csl: clean(csl), prefer: "given" };
  }

  // ---------- BibTeX / RIS (from the same CSL-JSON the styles use) ----------
  var BIB_TYPES = {
    "article-journal": "article", "article-magazine": "article", "article-newspaper": "article",
    "chapter": "incollection", "entry-encyclopedia": "incollection", "entry-dictionary": "incollection",
    "paper-conference": "inproceedings", "book": "book", "thesis": "phdthesis", "report": "techreport",
    "manuscript": "unpublished", "patent": "patent",
  };
  var RIS_TYPES = {
    "article-journal": "JOUR", "chapter": "CHAP", "paper-conference": "CPAPER", "book": "BOOK",
    "thesis": "THES", "report": "RPRT", "dataset": "DATA", "webpage": "ELEC", "software": "COMP",
    "article": "GEN", "entry-encyclopedia": "ENCYC", "entry-dictionary": "DICT",
    "article-magazine": "MGZN", "article-newspaper": "NEWS", "post-weblog": "BLOG", "post": "ELEC",
    "speech": "SLIDE", "patent": "PAT", "map": "MAP", "manuscript": "MANSCPT", "graphic": "ART",
    "song": "SOUND", "motion_picture": "MPCT", "broadcast": "MPCT", "personal_communication": "PCOMM",
    "interview": "GEN", "legal_case": "CASE", "legislation": "STAT", "bill": "BILL", "hearing": "HEAR",
    "standard": "STAND", "document": "GEN",
  };
  var STOPWORDS = /^(a|an|the|on|of|in|for|and|to|at|by|with|from)$/i;

  function plainTitle(s) { return String(s || "").replace(/<[^>]+>/g, ""); }
  function ascii(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]/g, "");
  }
  function yearOf(it) { return get(it, "issued.date-parts.0.0", "") || ""; }
  function nameFamily(n) { return n.literal || n.family || ""; }
  function bibKeyBase(it) {
    var a = (it.author && it.author[0]) || (it.editor && it.editor[0]);
    var fam = a ? nameFamily(a).split(" ").filter(function (w) { return !PARTICLE.test(w); }).join("") : "";
    var word = plainTitle(it.title).split(/\s+/).map(ascii).filter(function (w) { return w && !STOPWORDS.test(w); })[0] || "";
    return (ascii(fam) || "anon") + (yearOf(it) || "nd") + word.toLowerCase();
  }
  // Same scheme everywhere; collisions in one export become Hill2017global,
  // Hill2017globalb, Hill2017globalc …
  function bibKeys(items) {
    var seen = {};
    return items.map(function (it) {
      var base = bibKeyBase(it), n = seen[base] || 0;
      seen[base] = n + 1;
      return n ? base + String.fromCharCode(97 + Math.min(n, 25)) : base;
    });
  }
  function bibEscape(s) {
    return String(s)
      .replace(/\\/g, "\\textbackslash{}")
      .replace(/([&%$#_])/g, "\\$1")
      .replace(/<i>([\s\S]*?)<\/i>/gi, "\\textit{$1}")
      .replace(/<b>([\s\S]*?)<\/b>/gi, "\\textbf{$1}")
      .replace(/<[^>]+>/g, "");
  }
  function bibNames(list) {
    return list.map(function (n) {
      if (n.literal) return "{" + bibEscape(n.literal) + "}";
      var fam = [n["non-dropping-particle"], n.family].filter(Boolean).join(" ");
      return bibEscape(fam) + (n.suffix ? ", " + n.suffix : "") + (n.given ? ", " + bibEscape(n.given) : "");
    }).join(" and ");
  }
  function toBibTeX(items) {
    var keys = bibKeys(items);
    return items.map(function (it, i) {
      var type = BIB_TYPES[it.type] || "misc";
      if (type === "phdthesis" && /master|m\.?\s?sc|msc|\bma\b/i.test(it.genre || "")) type = "mastersthesis";
      var fields = [];
      function add(k, v) { if (v) fields.push("  " + k + " = {" + v + "}"); }
      add("title", bibEscape(it.title || ""));
      if (it.author) add("author", bibNames(it.author));
      if (it.editor) add("editor", bibNames(it.editor));
      var container = it["container-title"] ? bibEscape(it["container-title"]) : "";
      if (type === "article") add("journal", container);
      else if (type === "incollection" || type === "inproceedings") add("booktitle", container);
      else if (container) add("howpublished", container);
      add("year", yearOf(it));
      var mon = get(it, "issued.date-parts.0.1", null);
      if (mon) add("month", ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"][mon - 1]);
      add("volume", it.volume && bibEscape(it.volume));
      var num = it.issue || it.number || (type === "book" || type === "incollection" ? it["collection-number"] : "");
      add("number", num && bibEscape(num));
      add("pages", it.page && String(it.page).replace(/\s*[-–—]+\s*/g, "--"));
      add("series", it["collection-title"] && bibEscape(it["collection-title"]));
      add("edition", it.edition && bibEscape(it.edition));
      add("type", (type === "phdthesis" || type === "mastersthesis" || type === "techreport") && it.genre && bibEscape(it.genre));
      if (type === "phdthesis") add("school", it.publisher && bibEscape(it.publisher));
      else if (type === "techreport") add("institution", it.publisher && bibEscape(it.publisher));
      else add("publisher", it.publisher && bibEscape(it.publisher));
      add("address", it["publisher-place"] && bibEscape(it["publisher-place"]));
      add("isbn", it.ISBN);
      add("issn", it.ISSN);
      add("doi", it.DOI);
      add("url", it.URL);
      var acc = get(it, "accessed.date-parts.0", null);
      if (acc) add("urldate", acc.map(function (p) { return String(p).padStart(2, "0"); }).join("-"));
      add("language", it.language && bibEscape(it.language));
      add("note", it.note && bibEscape(it.note));
      return "@" + type + "{" + keys[i] + ",\n" + fields.join(",\n") + "\n}";
    }).join("\n\n") + "\n";
  }
  function toRIS(items) {
    return items.map(function (it) {
      var L = ["TY  - " + (RIS_TYPES[it.type] || "GEN")];
      function add(tag, v) { if (v) L.push(tag + "  - " + v); }
      (it.author || []).forEach(function (n) {
        add("AU", n.literal || ([n["non-dropping-particle"], n.family].filter(Boolean).join(" ") + (n.given ? ", " + n.given : "")));
      });
      function risName(n) { return n.literal || (n.family + (n.given ? ", " + n.given : "")); }
      (it.editor || []).forEach(function (n) { add("A2", risName(n)); });
      (it["collection-editor"] || []).forEach(function (n) { add("A3", risName(n)); });
      (it.translator || []).forEach(function (n) { add("A4", risName(n)); });
      add("TI", plainTitle(it.title));
      add("T2", it["container-title"] && plainTitle(it["container-title"]));
      add("T3", it["collection-title"] && plainTitle(it["collection-title"]));
      add("J2", it["container-title-short"]);
      add("ST", it["title-short"]);
      add("PY", yearOf(it));
      var dp = get(it, "issued.date-parts.0", null);
      if (dp && dp.length > 1) add("DA", [dp[0], dp[1], dp[2]].map(function (p) { return p ? String(p).padStart(2, "0") : ""; }).join("/") + "/");
      add("VL", it.volume);
      add("IS", it.issue);
      if (it.page) {
        var pp = String(it.page).split(/\s*[-–—]+\s*/);
        add("SP", pp[0]); add("EP", pp[1]);
      }
      if (!it.page && it["number-of-pages"]) add("SP", it["number-of-pages"]);
      add("NV", it["number-of-volumes"]);
      add("M1", it.number);
      add("M3", it.genre);
      add("ET", it.edition);
      add("PB", it.publisher);
      add("CY", it["publisher-place"]);
      add("SN", it.ISBN || it.ISSN);
      add("DO", it.DOI);
      add("UR", it.URL || (it.DOI ? "https://doi.org/" + it.DOI : ""));
      var acc = get(it, "accessed.date-parts.0", null);
      if (acc) add("Y2", acc.join("/"));
      add("LA", it.language);
      add("CN", it["call-number"]);
      add("N1", it.note);
      L.push("ER  - ");
      return L.join("\n");
    }).join("\n\n") + "\n";
  }

  // ---------- server rendering ----------
  async function request(specs, style) {
    var res = await fetch("/api/cite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(style ? { items: specs, style: style } : { items: specs }),
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    return data;
  }
  // Public helpers for code that needs text without the panel.
  async function render(specs, style) { return request(specs, style || "apa"); }
  async function resolve(specs) { return (await request(specs)).items; }

  // citeproc emits only <div>, <i>, <b>, <span>, <sup>, <sub>; anything else
  // (a custom style can't inject markup, but be strict anyway) is unwrapped.
  var ALLOWED = { DIV: 1, I: 1, B: 1, SPAN: 1, SUP: 1, SUB: 1, EM: 1, STRONG: 1 };
  function safeFragment(html) {
    var doc = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
        if (ch.nodeType === 1) {
          walk(ch);
          if (!ALLOWED[ch.tagName]) { ch.replaceWith.apply(ch, Array.prototype.slice.call(ch.childNodes)); return; }
          Array.prototype.slice.call(ch.attributes).forEach(function (a) {
            if (a.name !== "class" && !(a.name === "style" && /^font-variant:\s*small-caps;?$/i.test(a.value))) ch.removeAttribute(a.name);
          });
        } else if (ch.nodeType !== 3) ch.remove();
      });
    })(doc.body);
    return doc.body.innerHTML;
  }

  // Word/Docs get italics from the HTML flavour; plain-text editors get text.
  async function copyRich(html, text) {
    try {
      if (html && navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        })]);
        return true;
      }
    } catch (_) { /* fall through to plain text */ }
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
  }
  function download(filename, content, mime) {
    var url = URL.createObjectURL(new Blob([content], { type: mime }));
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 500);
  }

  // ---------- the Cite panel ----------
  var panel = null, backdrop = null, state = null;

  function build() {
    backdrop = document.createElement("div");
    backdrop.className = "se-cite-backdrop";
    backdrop.hidden = true;
    panel = document.createElement("div");
    panel.className = "se-cite-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "seCiteTitle");
    panel.hidden = true;
    panel.innerHTML =
      '<div class="se-cite-head">' +
        '<h2 id="seCiteTitle" class="se-cite-title">Cite</h2>' +
        '<button type="button" class="se-cite-close" data-cite="close" aria-label="Close">×</button>' +
      '</div>' +
      '<label class="se-cite-style">Style ' +
        '<select class="input" data-cite="style">' +
          '<optgroup label="Citation styles">' +
          STYLES.map(function (s) { return '<option value="' + s[0] + '">' + escapeHtml(s[1]) + '</option>'; }).join("") +
          '<option value="' + CUSTOM + '">Other style (Zotero style URL)…</option>' +
          '</optgroup>' +
          '<optgroup label="Reference manager formats">' +
          FORMATS.map(function (s) { return '<option value="' + s[0] + '">' + escapeHtml(s[1]) + '</option>'; }).join("") +
          '</optgroup>' +
        '</select>' +
      '</label>' +
      '<form class="se-cite-custom" data-cite="custom" hidden>' +
        '<input type="url" class="input" data-cite="custom-url" placeholder="https://www.zotero.org/styles/…" aria-label="Zotero style URL">' +
        '<button type="submit" class="btn btn-secondary">Use style</button>' +
      '</form>' +
      '<div class="se-cite-preview" data-cite="preview" aria-live="polite"></div>' +
      '<div class="se-cite-actions">' +
        '<button type="button" class="btn btn-primary" data-cite="copy" disabled>Copy citation</button>' +
        '<button type="button" class="btn btn-secondary" data-cite="dl-bib" disabled>↓ BibTeX</button>' +
        '<button type="button" class="btn btn-secondary" data-cite="dl-ris" disabled>↓ RIS</button>' +
      '</div>' +
      '<p class="se-cite-status" data-cite="status" role="status"></p>';
    document.body.appendChild(backdrop);
    document.body.appendChild(panel);

    backdrop.addEventListener("click", close);
    panel.addEventListener("click", onClick);
    panel.querySelector('[data-cite="style"]').addEventListener("change", onStyleChange);
    panel.querySelector('[data-cite="custom"]').addEventListener("submit", function (e) {
      e.preventDefault();
      var url = panel.querySelector('[data-cite="custom-url"]').value.trim();
      if (!url) return;
      if (url !== load(CUSTOM_KEY)) { store(CUSTOM_LABEL_KEY, null); setCustomLabel(null); }
      store(CUSTOM_KEY, url);
      renderStyle(url);
    });
    document.addEventListener("keydown", function (e) {
      if (!state) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Tab") trapFocus(e);
    });
  }

  function $p(sel) { return panel.querySelector('[data-cite="' + sel + '"]'); }
  function setStatus(msg) { $p("status").textContent = msg || ""; }
  function setBusy(busy) {
    $p("copy").disabled = busy || !state.rendered;
    ["dl-bib", "dl-ris"].forEach(function (k) { $p(k).disabled = busy && !state.items; });
  }

  function trapFocus(e) {
    var f = Array.prototype.filter.call(
      panel.querySelectorAll("button, select, input, [tabindex]:not([tabindex='-1'])"),
      function (el) { return !el.disabled && el.offsetParent !== null; }
    );
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }

  // specs: array of {csl, doi?, prefer?} (see fromOpenAlex / fromLibrary)
  function open(specs, opts) {
    opts = opts || {};
    specs = (specs || []).filter(function (s) { return s && s.csl; });
    if (!specs.length) return;
    if (!panel) build();
    var journalName = sharedJournal(specs);
    state = {
      specs: specs,
      items: null,        // resolved CSL-JSON, once the server has answered
      rendered: null,     // { html, text } for the current style
      seq: 0,
      journalName: journalName,
      journalStyleUrl: null,
      opener: opts.opener || document.activeElement,
      filename: opts.filename || (specs.length === 1 ? (plainTitle(specs[0].csl.title) || "citation").replace(/[^a-z0-9]+/gi, "_").slice(0, 40) : "bibliography"),
    };
    panel.querySelector("#seCiteTitle").textContent = opts.title || (specs.length === 1 ? "Cite this paper" : "Cite " + specs.length + " items");
    var style = load(STYLE_KEY) || "apa";
    var custom = load(CUSTOM_KEY);
    var sel = $p("style");
    setJournalOption(null);
    setCustomLabel(load(CUSTOM_LABEL_KEY));
    var known = STYLES.concat(FORMATS).some(function (s) { return s[0] === style; });
    var waitForJournal = style === JOURNAL && !!journalName;
    sel.value = style === CUSTOM && custom ? CUSTOM : (known ? style : "apa");
    $p("custom").hidden = sel.value !== CUSTOM;
    $p("custom-url").value = custom || "";
    backdrop.hidden = false;
    panel.hidden = false;
    if (opts.opener) opts.opener.setAttribute("aria-expanded", "true");
    if (journalName) {
      var mine = state;
      if (waitForJournal) $p("preview").textContent = "Looking up " + journalName + "'s style…";
      lookupJournalStyle(journalName).then(function (info) {
        if (state !== mine) return;
        if (info) {
          state.journalStyleUrl = info.styleUrl;
          setJournalOption(journalName);
        }
        if (!waitForJournal) return;
        sel.value = info ? JOURNAL : "apa";
        renderStyle(info ? info.styleUrl : "apa");
      });
    }
    if (!waitForJournal) renderStyle(sel.value === CUSTOM ? custom : sel.value);
    sel.focus();
  }

  // The journal all the items share (one paper, or a list from one journal).
  function sharedJournal(specs) {
    var name = null;
    for (var i = 0; i < specs.length; i++) {
      var t = plainTitle(specs[i].csl && specs[i].csl["container-title"]).trim();
      if (!t || (name && t.toLowerCase() !== name.toLowerCase())) return null;
      name = name || t;
    }
    return name;
  }

  function lookupJournalStyle(name) {
    var key = name.toLowerCase();
    if (!journalStyleCache.has(key)) {
      journalStyleCache.set(key, fetch("/api/journal/csl?name=" + encodeURIComponent(name))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return d && d.found && d.styleUrl ? { styleUrl: d.styleUrl } : null; })
        .catch(function () { journalStyleCache.delete(key); return null; }));
    }
    return journalStyleCache.get(key);
  }

  // First entry of "Citation styles" while a journal style is available.
  function setJournalOption(name) {
    var group = $p("style").querySelector("optgroup");
    var opt = group.querySelector('option[value="' + JOURNAL + '"]');
    if (!name) { if (opt) opt.remove(); return; }
    if (!opt) {
      opt = document.createElement("option");
      opt.value = JOURNAL;
      group.insertBefore(opt, group.firstChild);
    }
    opt.textContent = name + " (journal's own style)";
  }

  function setCustomLabel(label) {
    var opt = $p("style").querySelector('option[value="' + CUSTOM + '"]');
    if (opt) opt.textContent = label ? "Other style: " + label : "Other style (Zotero style URL)…";
  }

  // Used by the journal page's "Use in Cite": make a Zotero style the one
  // every Cite panel opens with.
  function useStyle(url, label) {
    if (!url) return;
    store(CUSTOM_KEY, url);
    store(CUSTOM_LABEL_KEY, label || null);
    store(STYLE_KEY, CUSTOM);
  }

  function close() {
    if (!state) return;
    var opener = state.opener;
    state = null;
    panel.hidden = true;
    backdrop.hidden = true;
    if (opener && opener.setAttribute) opener.setAttribute("aria-expanded", "false");
    if (opener && opener.focus) opener.focus();
  }

  function onStyleChange(e) {
    var v = e.target.value;
    $p("custom").hidden = v !== CUSTOM;
    store(STYLE_KEY, v);
    if (v === JOURNAL) { renderStyle(state && state.journalStyleUrl); return; }
    if (v === CUSTOM) {
      var url = $p("custom-url").value.trim();
      if (url) renderStyle(url); else { $p("custom-url").focus(); }
      return;
    }
    renderStyle(v);
  }

  function exportText(format, items) {
    return format === "ris" ? toRIS(items) : toBibTeX(items);
  }

  async function renderStyle(style) {
    if (!state || !style) return;
    var seq = ++state.seq;
    state.rendered = null;
    var preview = $p("preview");
    preview.classList.remove("is-error");
    var format = FORMATS.some(function (f) { return f[0] === style; }) ? style : null;
    $p("copy").textContent = format
      ? "Copy " + (format === "ris" ? "RIS" : "BibTeX")
      : (state.specs.length === 1 ? "Copy citation" : "Copy bibliography");
    if (format) {
      // BibTeX/RIS are plain text built from the resolved CSL-JSON. Resolve
      // once (same Crossref lookup the styles use), then render locally.
      if (!state.items) {
        preview.textContent = "Loading…";
        setBusy(true);
        try { var resolved = await request(state.specs); if (state && seq === state.seq && !state.items) state.items = resolved.items; }
        catch (_) { if (state && !state.items) state.items = state.specs.map(function (s) { return s.csl; }); }
        if (!state || seq !== state.seq) return;
      }
      var text = exportText(format, state.items);
      state.rendered = { html: null, text: text };
      preview.innerHTML = '<pre class="se-cite-code">' + escapeHtml(text) + "</pre>";
      setStatus("");
      setBusy(false);
      return;
    }
    preview.textContent = state.specs.length > 1 ? "Formatting " + state.specs.length + " citations…" : "Formatting…";
    setStatus("");
    setBusy(true);
    // After the first answer, send the resolved items as-is so switching
    // styles doesn't look anything up again.
    var specs = state.items ? state.items.map(function (it) { return { csl: it }; }) : state.specs;
    try {
      var data = await request(specs, style);
      if (!state || seq !== state.seq) return;
      if (!state.items) state.items = data.items;
      state.rendered = { html: data.html, text: data.text };
      preview.innerHTML = safeFragment(data.html);
    } catch (err) {
      if (!state || seq !== state.seq) return;
      if (!state.items) state.items = state.specs.map(function (s) { return s.csl; });
      preview.classList.add("is-error");
      preview.textContent = /style/i.test(err.message)
        ? "Couldn't load that style. Check the URL (it should look like https://www.zotero.org/styles/…)."
        : "Couldn't format the citation right now. BibTeX and RIS still work — try the style again in a moment.";
    }
    setBusy(false);
  }

  async function onClick(e) {
    var btn = e.target.closest("[data-cite]");
    if (!btn || !state || btn.disabled) return;
    var kind = btn.getAttribute("data-cite");
    if (kind === "close") return close();
    if (kind === "copy" && state.rendered) {
      var ok = await copyRich(state.rendered.html, state.rendered.text);
      setStatus(ok ? "Copied." : "Couldn't access the clipboard.");
    } else if (kind === "dl-bib" && state.items) {
      download(state.filename + ".bib", toBibTeX(state.items), "application/x-bibtex");
    } else if (kind === "dl-ris" && state.items) {
      download(state.filename + ".ris", toRIS(state.items), "application/x-research-info-systems");
    }
  }

  // Cite buttons rendered by components.js / paper.js carry their spec as
  // JSON in data-cite-spec on the enclosing card.
  document.addEventListener("click", function (e) {
    var btn = e.target.closest('[data-action="open-cite"]');
    if (!btn) return;
    var holder = btn.closest("[data-cite-spec]");
    if (!holder) return;
    var spec = null;
    try { spec = JSON.parse(holder.getAttribute("data-cite-spec")); } catch (_) {}
    if (spec) open([spec], { opener: btn });
  });

  (globalThis.SE ??= {}).cite = {
    STYLES: STYLES,
    fromOpenAlex: fromOpenAlex,
    fromLibrary: fromLibrary,
    parseName: parseName,
    bareDoi: bareDoi,
    toBibTeX: toBibTeX,
    toRIS: toRIS,
    render: render,
    resolve: resolve,
    open: open,
    close: close,
    useStyle: useStyle,
  };
})();
