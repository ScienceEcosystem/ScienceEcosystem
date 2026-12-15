/* Library item types and their fields, modelled on Zotero's schema
   (https://api.zotero.org/schema): the same item types, the same fields per
   type in Zotero's order, the same creator roles. One source of truth for
   - the library's Info view/edit form   (scripts/library-page.js)
   - citations / BibTeX / RIS             (scripts/cite.js fromLibrary)
   - Zotero sync import                   (server/index.js, loaded with vm)
   Plain ES5, no DOM: sets globalThis.SE_ITEM_SCHEMA.

   Our keys are stored in library_items.extra_fields. Core columns that are
   NOT extra fields: title, authors, year, venue, doi, abstract.
   venue is the type's container (Publication, Book Title, Proceedings
   Title, Website Title …); types without one have venue: null.

   FIELDS[key] = [label, zoteroNames[], cslVariable]
     zoteroNames: every Zotero field stored under this key (Zotero gives a
     type only its own field, so the first one present is the value).
   A type's field entry "key:Label" overrides the label for that type
   (Zotero's base-field mapping: company/label/studio/network → publisher …). */
(function () {
  var FIELDS = {
    volume:            ["Volume", ["volume", "reporterVolume", "codeVolume", "codeNumber"], "volume"],
    issue:             ["Issue", ["issue"], "issue"],
    pages:             ["Pages", ["pages", "firstPage", "codePages"], "page"],
    num_pages:         ["# of Pages", ["numPages"], "number-of-pages"],
    series:            ["Series", ["series"], "collection-title"],
    series_title:      ["Series Title", ["seriesTitle"], "collection-title"],
    series_number:     ["Series Number", ["seriesNumber"], "collection-number"],
    journal_abbr:      ["Journal Abbr", ["journalAbbreviation"], "container-title-short"],
    number_of_volumes: ["# of Volumes", ["numberOfVolumes"], "number-of-volumes"],
    edition:           ["Edition", ["edition"], "edition"],
    place:             ["Place", ["place", "repositoryLocation"], "publisher-place"],
    publisher:         ["Publisher", ["publisher", "company", "label", "studio", "distributor", "network"], "publisher"],
    institution:       ["Institution", ["university", "institution"], "publisher"],
    repository:        ["Repository", ["repository"], "publisher"],
    authority:         ["Authority", ["court", "issuingAuthority", "legislativeBody", "organization"], "authority"],
    conference:        ["Conference Name", ["conferenceName", "meetingName"], "event-title"],
    genre:             ["Type", ["genre", "thesisType", "reportType", "websiteType", "presentationType", "letterType",
                                 "manuscriptType", "mapType", "postType", "type"], "genre"],
    number:            ["Number", ["number", "reportNumber", "patentNumber", "billNumber", "docketNumber",
                                   "publicLawNumber", "documentNumber", "episodeNumber", "identifier"], "number"],
    arxiv_id:          ["Archive ID", ["archiveID"], "number"],
    version:           ["Version", ["versionNumber"], "version"],
    format:            ["Format", ["format", "artworkMedium", "audioRecordingFormat", "videoRecordingFormat",
                                   "interviewMedium", "audioFileType"], "medium"],
    dimensions:        ["Size", ["size", "artworkSize", "runningTime"], "dimensions"],
    scale:             ["Scale", ["scale"], "scale"],
    section:           ["Section", ["section", "committee"], "section"],
    session:           ["Session", ["session"], "chapter-number"],
    history:           ["History", ["history"], "references"],
    status:            ["Status", ["status", "legalStatus"], "status"],
    assignee:          ["Assignee", ["assignee"], null],
    application_number:["Application Number", ["applicationNumber"], null],
    priority_numbers:  ["Priority Numbers", ["priorityNumbers"], null],
    filing_date:       ["Filing Date", ["filingDate"], "submitted"],
    system:            ["System", ["system"], null],
    programming_language: ["Prog. Language", ["programmingLanguage"], null],
    date:              ["Date", ["date", "dateDecided", "dateEnacted", "issueDate"], "issued"],
    issn:              ["ISSN", ["ISSN"], "ISSN"],
    isbn:              ["ISBN", ["ISBN"], "ISBN"],
    // Fields every Zotero item type has (shown after DOI, like Zotero)
    short_title:       ["Short Title", ["shortTitle"], "title-short"],
    language:          ["Language", ["language"], "language"],
    url:               ["URL", ["url"], "URL"],
    accessed:          ["Accessed", ["accessDate"], "accessed"],
    archive:           ["Archive", ["archive"], "archive"],
    archive_location:  ["Loc. in Archive", ["archiveLocation"], "archive_location"],
    library_catalog:   ["Library Catalog", ["libraryCatalog"], "source"],
    call_number:       ["Call Number", ["callNumber"], "call-number"],
    rights:            ["Rights", ["rights"], null],
    extra:             ["Extra", ["extra"], "note"],
  };
  var TAIL = ["short_title", "language", "url", "accessed", "archive", "archive_location",
              "library_catalog", "call_number", "rights", "extra"];

  // Creator roles besides the main one (which is the item's `authors`).
  // ROLES[key] = [label, zoteroCreatorType, cslNameVariable]
  var ROLES = {
    editors:        ["Editors", "editor", "editor"],
    book_authors:   ["Book Authors", "bookAuthor", "container-author"],
    series_editors: ["Series Editors", "seriesEditor", "collection-editor"],
    translators:    ["Translators", "translator", "translator"],
    recipients:     ["Recipients", "recipient", "recipient"],
    interviewers:   ["Interviewers", "interviewer", "interviewer"],
    contributors:   ["Contributors", "contributor", null],
  };

  var JOURNAL = ["volume", "issue", "pages", "series", "series_title", "journal_abbr", "issn"];
  var ENTRY = ["series", "series_number", "volume", "number_of_volumes", "edition", "place", "publisher", "pages", "isbn"];
  // creator: label of the main creator role (Zotero's primary creator type)
  // venue: [label, zotero field] of the container, or null
  // common: listed first in the type menu (Zotero's most used types)
  function T(label, zotero, csl, creator, venue, roles, fields, common) {
    return { label: label, zotero: zotero, csl: csl, creator: creator, venue: venue, roles: roles || [], fields: fields || [], common: !!common };
  }
  var TYPES = {
    "journal-article":   T("Journal Article", "journalArticle", "article-journal", ["Author", "author"], ["Publication", "publicationTitle"], ["editors", "translators"], JOURNAL, true),
    "review":            T("Review", "journalArticle", "article-journal", ["Author", "author"], ["Publication", "publicationTitle"], ["editors", "translators"], JOURNAL, true),
    "letter":            T("Letter (journal)", "journalArticle", "article-journal", ["Author", "author"], ["Publication", "publicationTitle"], [], JOURNAL),
    "editorial":         T("Editorial", "journalArticle", "article-journal", ["Author", "author"], ["Publication", "publicationTitle"], [], JOURNAL),
    "book":              T("Book", "book", "book", ["Author", "author"], null, ["editors", "series_editors", "translators"],
                           ["series", "series_number", "volume", "number_of_volumes", "edition", "place", "publisher", "num_pages", "isbn"], true),
    "book-chapter":      T("Book Section", "bookSection", "chapter", ["Author", "author"], ["Book Title", "bookTitle"], ["editors", "book_authors", "series_editors", "translators"], ENTRY, true),
    "conference-paper":  T("Conference Paper", "conferencePaper", "paper-conference", ["Author", "author"], ["Proceedings Title", "proceedingsTitle"], ["editors", "series_editors", "translators"],
                           ["conference", "place", "publisher", "volume", "pages", "series", "isbn"], true),
    "preprint":          T("Preprint", "preprint", "article", ["Author", "author"], null, ["editors", "translators"],
                           ["genre:Genre", "repository", "arxiv_id", "place", "series", "series_number"], true),
    "dissertation":      T("Thesis", "thesis", "thesis", ["Author", "author"], null, [],
                           ["genre:Type", "institution:University", "place", "num_pages"], true),
    "report":            T("Report", "report", "report", ["Author", "author"], null, ["series_editors", "translators"],
                           ["number:Report Number", "genre:Report Type", "series_title", "place", "institution", "pages"], true),
    "dataset":           T("Dataset", "dataset", "dataset", ["Author", "author"], null, [],
                           ["number:Identifier", "genre:Type", "version", "repository", "place:Repository Location", "format", "dimensions:Size"], true),
    "webpage":           T("Web Page", "webpage", "webpage", ["Author", "author"], ["Website Title", "websiteTitle"], ["translators"], ["genre:Website Type", "date"], true),
    "magazine-article":  T("Magazine Article", "magazineArticle", "article-magazine", ["Author", "author"], ["Publication", "publicationTitle"], ["translators"], ["volume", "issue", "date", "pages", "issn"]),
    "newspaper-article": T("Newspaper Article", "newspaperArticle", "article-newspaper", ["Author", "author"], ["Publication", "publicationTitle"], ["translators"], ["place", "edition", "date", "section", "pages", "issn"]),
    "encyclopedia-article": T("Encyclopedia Article", "encyclopediaArticle", "entry-encyclopedia", ["Author", "author"], ["Encyclopedia Title", "encyclopediaTitle"], ["editors", "series_editors", "translators"], ENTRY),
    "dictionary-entry":  T("Dictionary Entry", "dictionaryEntry", "entry-dictionary", ["Author", "author"], ["Dictionary Title", "dictionaryTitle"], ["editors", "series_editors", "translators"], ENTRY),
    "blog-post":         T("Blog Post", "blogPost", "post-weblog", ["Author", "author"], ["Blog Title", "blogTitle"], [], ["genre:Website Type", "date"]),
    "forum-post":        T("Forum Post", "forumPost", "post", ["Author", "author"], ["Forum/Listserv Title", "forumTitle"], [], ["genre:Post Type", "date"]),
    "presentation":      T("Presentation", "presentation", "speech", ["Presenter", "presenter"], null, [], ["genre:Type", "date", "place", "conference:Meeting Name"]),
    "software":          T("Software", "computerProgram", "software", ["Programmer", "programmer"], null, [],
                           ["series_title", "version", "date", "system", "place", "publisher:Company", "programming_language", "isbn"]),
    "standard":          T("Standard", "standard", "standard", ["Author", "author"], null, [],
                           ["authority:Organization", "section:Committee", "genre:Type", "number", "version", "status", "date", "publisher", "place", "num_pages"]),
    "patent":            T("Patent", "patent", "patent", ["Inventor", "inventor"], null, [],
                           ["place:Country", "assignee", "authority:Issuing Authority", "number:Patent Number", "filing_date", "pages",
                            "application_number", "priority_numbers", "date:Issue Date", "status:Legal Status"]),
    "map":               T("Map", "map", "map", ["Cartographer", "cartographer"], null, ["series_editors"],
                           ["genre:Type", "scale", "series_title", "edition", "place", "publisher", "isbn"]),
    "manuscript":        T("Manuscript", "manuscript", "manuscript", ["Author", "author"], null, ["translators"], ["genre:Type", "place", "num_pages"]),
    "correspondence":    T("Letter (correspondence)", "letter", "personal_communication", ["Author", "author"], null, ["recipients"], ["genre:Type", "date"]),
    "email":             T("E-mail", "email", "personal_communication", ["Author", "author"], null, ["recipients"], ["date"]),
    "instant-message":   T("Instant Message", "instantMessage", "personal_communication", ["Author", "author"], null, ["recipients"], ["date"]),
    "interview":         T("Interview", "interview", "interview", ["Interviewee", "interviewee"], null, ["interviewers", "translators"], ["date", "format:Medium"]),
    "artwork":           T("Artwork", "artwork", "graphic", ["Artist", "artist"], null, [], ["format:Medium", "dimensions:Artwork Size", "date"]),
    "audio-recording":   T("Audio Recording", "audioRecording", "song", ["Performer", "performer"], null, [],
                           ["format", "series_title", "volume", "number_of_volumes", "place", "publisher:Label", "date", "dimensions:Running Time", "isbn"]),
    "video-recording":   T("Video Recording", "videoRecording", "motion_picture", ["Director", "director"], null, [],
                           ["format", "series_title", "volume", "number_of_volumes", "place", "publisher:Studio", "date", "dimensions:Running Time", "isbn"]),
    "film":              T("Film", "film", "motion_picture", ["Director", "director"], null, [],
                           ["publisher:Distributor", "date", "genre:Genre", "format:Video Format", "dimensions:Running Time"]),
    "podcast":           T("Podcast", "podcast", "song", ["Podcaster", "podcaster"], ["Series Title", "seriesTitle"], [],
                           ["number:Episode Number", "format:File Type", "dimensions:Running Time"]),
    "radio-broadcast":   T("Radio Broadcast", "radioBroadcast", "broadcast", ["Director", "director"], ["Program Title", "programTitle"], [],
                           ["number:Episode Number", "format:Audio Format", "place", "publisher:Network", "date", "dimensions:Running Time"]),
    "tv-broadcast":      T("TV Broadcast", "tvBroadcast", "broadcast", ["Director", "director"], ["Program Title", "programTitle"], [],
                           ["number:Episode Number", "format:Video Format", "place", "publisher:Network", "date", "dimensions:Running Time"]),
    "case":              T("Case", "case", "legal_case", ["Author", "author"], ["Reporter", "reporter"], [],
                           ["authority:Court", "date:Date Decided", "number:Docket Number", "volume:Reporter Volume", "pages:First Page", "history"]),
    "statute":           T("Statute", "statute", "legislation", ["Author", "author"], ["Code", "code"], [],
                           ["volume:Code Number", "number:Public Law Number", "date:Date Enacted", "pages", "section", "session", "history"]),
    "bill":              T("Bill", "bill", "bill", ["Sponsor", "sponsor"], ["Code", "code"], [],
                           ["number:Bill Number", "volume:Code Volume", "section", "pages:Code Pages", "authority:Legislative Body", "session", "history"]),
    "hearing":           T("Hearing", "hearing", "hearing", ["Contributor", "contributor"], null, [],
                           ["section:Committee", "place", "publisher", "number_of_volumes", "number:Document Number", "pages",
                            "authority:Legislative Body", "session", "history", "date"]),
    "other":             T("Document", "document", "document", ["Author", "author"], null, ["editors", "translators"], ["publisher"], true),
    "note":              T("Note", null, null, ["Author", "author"], null, [], []),
    "file":              T("File", null, null, ["Author", "author"], null, [], []),
  };
  var NO_TAIL = { note: 1, file: 1 };

  // [{key, label}] of a type's own fields, then (unless note/file) the fields
  // every type has.
  function fieldsOf(type, withTail) {
    var t = TYPES[type] || TYPES["journal-article"];
    var list = t.fields.map(function (f) {
      var i = f.indexOf(":");
      var key = i > 0 ? f.slice(0, i) : f;
      return { key: key, label: i > 0 ? f.slice(i + 1) : FIELDS[key][0] };
    });
    if (withTail !== false && !NO_TAIL[type]) {
      TAIL.forEach(function (k) { list.push({ key: k, label: FIELDS[k][0], tail: true }); });
    }
    return list;
  }
  // Zotero itemType → our type (journalArticle → journal-article, not review)
  var FROM_ZOTERO = {};
  Object.keys(TYPES).forEach(function (k) {
    var z = TYPES[k].zotero;
    if (z && !FROM_ZOTERO[z]) FROM_ZOTERO[z] = k;
  });

  globalThis.SE_ITEM_SCHEMA = {
    FIELDS: FIELDS, ROLES: ROLES, TYPES: TYPES, TAIL: TAIL,
    fieldsOf: fieldsOf, FROM_ZOTERO: FROM_ZOTERO,
  };
})();
