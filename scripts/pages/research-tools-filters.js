// Moved out of research-tools.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
(function() {
  var cats  = document.querySelectorAll('.tool-category');
  var cards = document.querySelectorAll('.tool-card');
  var hint  = document.getElementById('toolHint');
  var ce    = document.getElementById('categoryFilter');
  var fe    = document.getElementById('fieldFilter');
  var se    = document.getElementById('toolSearch');
  var ve    = document.getElementById('costFilter');
  var ge    = document.getElementById('geoFilter');
  var ue    = document.getElementById('userLevelFilter');
  var te    = document.getElementById('taxonFilter');
  var tw    = document.getElementById('taxonFilterWrap');
  var re_   = document.getElementById('resetFilters');

  // Taxon filter only makes sense once a taxon-aware category is picked
  var TAXON_AWARE_CATS = ['Biodiversity & ecology', 'Citizen science'];
  function updateTaxonVisibility() {
    if (!tw) return;
    var show = ce && TAXON_AWARE_CATS.indexOf(ce.value) !== -1;
    tw.style.display = show ? '' : 'none';
    if (!show && te) te.value = '';
  }

  console.log('[tools] cards:', cards.length, 'cats:', cats.length);
  var BUILT = 'Built into ScienceEcosystem';
  var nBuilt = document.querySelectorAll('.tool-card-builtin').length;
  if (hint) hint.textContent = 'Showing ' + (cards.length - nBuilt) + ' tools, plus ' + nBuilt + ' built into ScienceEcosystem. Use filters to narrow results.';
  function hasIn(card, attr, v) { return (card.dataset[attr] || '').split('|').indexOf(v) !== -1; }

  // Category list follows the chosen field, so it stays short.
  function fillCategories() {
    if (!ce) return;
    var f = fe ? fe.value : '';
    var keep = ce.value, seen = {};
    cards.forEach(function(c){ if (!f || c.dataset.field === f || hasIn(c, 'alsoFields', f)) seen[c.dataset.cat]=1; });
    while (ce.options.length > 1) ce.remove(1);
    Object.keys(seen).sort(function(a,b){ return (b===BUILT) - (a===BUILT) || a.localeCompare(b); }).forEach(function(c){
      var o=document.createElement('option'); o.value=c; o.textContent=c; ce.appendChild(o);
    });
    ce.value = seen[keep] ? keep : '';
  }
  if (fe) {
    var fc = {};
    cards.forEach(function(c){ var v = c.dataset.field; if (v && !c.dataset.builtin) fc[v] = (fc[v]||0) + 1; });
    var GEN = 'General (any field)';
    Object.keys(fc).sort(function(a,b){ return (a===GEN) - (b===GEN) || a.localeCompare(b); }).forEach(function(v){
      var o=document.createElement('option'); o.value=v; o.textContent=v + ' (' + fc[v] + ')'; fe.appendChild(o);
    });
  }
  fillCategories();

  function populateFromAttr(select, attr) {
    if (!select) return;
    var seen = {};
    cards.forEach(function(c){ var v = c.dataset[attr]; if (v) seen[v]=1; });
    Object.keys(seen).sort().forEach(function(v){
      var o=document.createElement('option'); o.value=v; o.textContent=v; select.appendChild(o);
    });
  }
  populateFromAttr(ge, 'geo');
  populateFromAttr(ue, 'userlevel');
  populateFromAttr(te, 'taxon');

  function doFilter() {
    var q = (se ? se.value : '').toLowerCase().trim();
    var c = ce ? ce.value : '';
    var f = fe ? fe.value : '';
    var v = ve ? ve.value : '';
    var g = ge ? ge.value : '';
    var u = ue ? ue.value : '';
    var t = te ? te.value : '';
    var n = 0, nb = 0;
    cards.forEach(function(card) {
      var ok = (!q || card.dataset.search.includes(q))
            && (!c || card.dataset.cat === c || hasIn(card, 'alsoCats', c))
            && (!f || card.dataset.field === f || hasIn(card, 'alsoFields', f))
            && (!v || card.dataset.cost === v)
            && (!g || card.dataset.geo === g)
            && (!u || card.dataset.userlevel === u)
            && (!t || card.dataset.taxon === t);
      card.style.display = ok ? '' : 'none';
      if (ok) { n++; if (card.dataset.builtin) nb++; }
    });
    cats.forEach(function(sec) {
      var vis = Array.from(sec.querySelectorAll('.tool-card')).some(function(c){ return c.style.display !== 'none'; });
      sec.style.display = vis ? '' : 'none';
    });
    if (hint) hint.textContent = (n - nb) + ' tools shown' + (nb ? ', plus ' + nb + ' built into ScienceEcosystem.' : '.');
  }

  if (se) se.addEventListener('input', doFilter);
  if (ce) ce.addEventListener('change', function(){ updateTaxonVisibility(); doFilter(); });
  if (fe) fe.addEventListener('change', function(){ fillCategories(); updateTaxonVisibility(); doFilter(); });
  if (ve) ve.addEventListener('change', doFilter);
  if (ge) ge.addEventListener('change', doFilter);
  if (ue) ue.addEventListener('change', doFilter);
  if (te) te.addEventListener('change', doFilter);
  if (re_) re_.addEventListener('click', function(){
    if (se) se.value = '';
    if (fe) fe.value = '';
    fillCategories();
    if (ce) ce.value = '';
    if (ve) ve.value = '';
    if (ge) ge.value = '';
    if (ue) ue.value = '';
    if (te) te.value = '';
    updateTaxonVisibility();
    doFilter();
  });

  updateTaxonVisibility();
})();
