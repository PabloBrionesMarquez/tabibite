/* TabiBite — interfaz (castellano / inglés). */
(function () {
  'use strict';
  var TB = window.TB, C = TB.CONFIG, esc = TB.esc, t = TB.t;
  var $ = function (s) { return document.querySelector(s); };
  var desktopMQ = window.matchMedia('(min-width: 900px)');

  /* ---------- Estado ---------- */
  var S = {
    summary: null, byId: {}, results: [], total: 0, scope: 'inicio', q: '', prov: '', isla: '', islaN: {}, coll: '', cats: [], prices: [],
    onlyFavs: false, onlyNew: false, onlyTried: false, onlyImp: false, bbox: null, sort: 'rel', user: null, nearOpen: false, geoState: '',
    selected: null, view: 'map', shown: 0, favs: new Set(), mapReady: false, movedByUser: false, source: '', mapMode: '',
    lugar: null, cercaN: 0, cercaTotal: 0, cercaRadio: 50   // «Cerca de…»: el pueblo buscado y cuántos sitios de alrededor se enseñan
  };
  var PAGE = 40;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
  S.favs = new Set(lsGet('tb_favs') || []);
  function saveFavs() { lsSet('tb_favs', Array.from(S.favs)); }

  /* ---------- Utilidades ---------- */
  // Métricas anónimas: sin cookies ni identificadores. Solo «qué pasa» (abrir, ficha, Maps…) para el panel privado de Pablo.
  function medir(k, d) {
    if (!TB.Store.remoto || !C.apiUrl) return;
    try {
      var q = 'k=' + encodeURIComponent(k);
      Object.keys(d || {}).forEach(function (x) { if (d[x] != null && d[x] !== '') q += '&' + x + '=' + encodeURIComponent(String(d[x]).slice(0, 90)); });
      var u = String(C.apiUrl).replace(/\/$/, '') + '/v1/e?' + q;
      if (navigator.sendBeacon) navigator.sendBeacon(u); else fetch(u, { method: 'POST', keepalive: true }).catch(function () {});
    } catch (e) { /* nunca molesta */ }
  }
  function medirApertura() {
    var p = new URLSearchParams(location.search), ref = '';
    try { if (document.referrer) { var h = new URL(document.referrer).hostname; if (h !== location.hostname) ref = h; } } catch (e) { /* sin origen */ }
    var app = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    medir('abrir', { m: app ? 'app' : 'web', r: p.get('ref') || p.get('utm_source') || '', o: ref });
  }
  var toastT;
  function toast(msg) {
    var el = $('#toast'); el.textContent = msg; el.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove('on'); }, 2400);
  }
  function isDesktop() { return desktopMQ.matches; }
  function provByCode(code) { return TB.PROVINCES.filter(function (p) { return p.code === code; })[0]; }
  function provBySlug(sl) { return TB.PROVINCES.filter(function (p) { return TB.slug(p.name) === sl; })[0]; }
  var FLAG = { portugal: 'f-pt', italia: 'f-it', carretera: 'i-car' };
  var SPECIAL = ['carretera', 'portugal', 'italia'];
  // Carrusel de filtros: difuminado y flechas solo hacia donde hay más
  function chipsEdges() {
    var c = $('#chips'), w = $('#chipsWrap'); if (!c || !w) return;
    var max = c.scrollWidth - c.clientWidth;
    w.classList.toggle('can-l', c.scrollLeft > 4);
    w.classList.toggle('can-r', c.scrollLeft < max - 4);
  }
  function setupChipsScroll() {
    var c = $('#chips'), drag = null, moved = false;
    c.addEventListener('scroll', chipsEdges, { passive: true });
    window.addEventListener('resize', chipsEdges);
    $('#chipsPrev').addEventListener('click', function () { c.scrollBy({ left: -c.clientWidth * 0.7, behavior: 'smooth' }); });
    $('#chipsNext').addEventListener('click', function () { c.scrollBy({ left: c.clientWidth * 0.7, behavior: 'smooth' }); });
    // Con ratón: arrastrar para desplazar (en el móvil ya se desliza con el dedo)
    c.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0 || c.scrollWidth <= c.clientWidth) return;
      drag = { x: e.clientX, sl: c.scrollLeft, id: e.pointerId }; moved = false;
    });
    c.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!moved && Math.abs(dx) > 5) { moved = true; c.classList.add('dragging'); try { c.setPointerCapture(drag.id); } catch (er) {} }
      if (moved) c.scrollLeft = drag.sl - dx;
    });
    function fin() { if (!drag) return; drag = null; c.classList.remove('dragging'); setTimeout(function () { moved = false; }, 0); }
    c.addEventListener('pointerup', fin); c.addEventListener('pointercancel', fin);
    // Si se ha arrastrado, soltar no cuenta como pulsar un filtro
    c.addEventListener('click', function (e) { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
    chipsEdges();
  }
  function collLabel(k, short) { return t('coll.' + k + (short && k === 'carretera' ? '.short' : '')); }
  function fill(tpl, r) {
    return tpl.replace(/\{(nombre|provincia|id|localidad)\}/g, function (_, k) { return encodeURIComponent(r ? (r[k] || '') : ''); });
  }
  function whereText(r) {
    var parts = [];
    if (r.zona) parts.push(r.zona);
    if (r.localidad) parts.push(r.localidad);
    var tail = r.coleccion === 'portugal' || r.coleccion === 'italia' ? collLabel(r.coleccion) : r.provincia;
    // En Canarias y Baleares se dice la isla, que es como se orienta la gente («El Cotillo, Fuerteventura»)
    var isla = r.provCode ? islasDe(r.provCode).filter(function (i) { return enIsla(r, i); })[0] : null;
    if (isla) tail = isla.name;
    if (tail) parts.push(tail);
    // Quita repeticiones: "Gijón (Centro), Gijón, Asturias" -> "Gijón (Centro), Asturias"
    var out = [];
    parts.forEach(function (p) { var n = TB.norm(p); if (n && !out.some(function (q) { return TB.norm(q).indexOf(n) >= 0; })) out.push(p); });
    return out.join(', ');
  }
  function distOf(r) { return S.user && r.lat != null ? TB.distanceKm(S.user.lat, S.user.lng, r.lat, r.lng) : null; }
  function priceTxt(n) { return n ? new Array(n + 1).join('€') : ''; }
  function nSites(n) { return t(n === 1 ? 'place' : 'places', { n: TB.fmtInt(n) }); }
  // Islas: en Las Palmas, Santa Cruz de Tenerife y Baleares se puede ver una sola isla (se filtra por su recuadro)
  function islaDe(k) { return (TB.ISLAS || []).filter(function (i) { return i.k === k; })[0] || null; }
  function islasDe(code) { return (TB.ISLAS || []).filter(function (i) { return i.prov === code; }); }
  function islaActiva() { var i = S.isla ? islaDe(S.isla) : null; return i && i.prov === S.prov ? i : null; }
  function enIsla(r, i) { return r.lat != null && r.lng >= i.bbox[0] && r.lng <= i.bbox[2] && r.lat >= i.bbox[1] && r.lat <= i.bbox[3]; }
  function setHash(h) { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch (e) { /* marco sin historial */ } }
  function currentScopeHash() {
    if (islaActiva()) return 'i-' + S.isla;
    if (S.prov) { var p = provByCode(S.prov); return p ? 'p-' + TB.slug(p.name) : ''; }
    if (S.coll) return 'c-' + S.coll;
    return '';
  }
  function noteOf(r) { return TB.lang === 'en' && r.notaEn ? r.notaEn : r.nota; }
  function orderOf(r) { return TB.lang === 'en' && r.quePedirEn ? r.quePedirEn : r.quePedir; }

  /* ---------- Datos (por partes: ver js/store.js) ---------- */
  // Guarda lo que va llegando; una ficha completa no se pisa con una tarjeta de búsqueda
  function indexar(recs) {
    recs.forEach(function (r) { var old = S.byId[r.id]; if (!old || old._parcial || !r._parcial) S.byId[r.id] = r; });
  }
  function favSnapshots() { return lsGet('tb_fav_recs') || {}; }
  function favRecords() {
    var snap = favSnapshots();
    return Array.from(S.favs).map(function (id) {
      if (S.byId[id]) return S.byId[id];
      if (snap[id]) { var r = TB.Datos.hidratar(snap[id], true); S.byId[id] = r; return r; }
      return null;
    }).filter(Boolean);
  }
  // Favoritos guardados antes de esta versión: se recuperan una vez
  function completarFavs() {
    var falta = Array.from(S.favs).filter(function (id) { return !S.byId[id] && !favSnapshots()[id]; }).slice(0, 20);
    return Promise.all(falta.map(function (id) {
      return TB.Store.sitio(id).then(function (r) {
        if (!r) return;
        indexar([r]);
        if (r.id !== id) cambiarId(id, r); else guardarFav(r);   // enlace de antes: se pasa al fijo
      }, function () { /* se intentará otra vez */ });
    }));
  }
  function cambiarId(viejo, r) {
    if (!S.favs.has(viejo)) return;
    S.favs.delete(viejo); S.favs.add(r.id); saveFavs(); quitarFav(viejo); guardarFav(r);
  }
  // Favoritos guardados con los enlaces de antes del lanzamiento: se pasan a los fijos (una vez, poco a poco)
  function migrarFavs() {
    Array.from(S.favs).filter(function (id) { return id.indexOf('--') < 0; }).slice(0, 40).forEach(function (id) {
      TB.Store.sitio(id).then(function (r) { if (r && r.id !== id) { indexar([r]); cambiarId(id, r); } }, function () { /* otra vez será */ });
    });
  }
  function guardarFav(r) { var snap = favSnapshots(); snap[r.id] = TB.Datos.tarjeta(r); lsSet('tb_fav_recs', snap); }
  function quitarFav(id) { var snap = favSnapshots(); delete snap[id]; lsSet('tb_fav_recs', snap); }

  // Provincias que tocan una zona del mapa (como mucho 6; si son más, hay que acercarse)
  function cargarZona(b) {
    var cods = TB.PROVINCES.filter(function (p) { return !(p.bbox[2] < b[0] || p.bbox[0] > b[2] || p.bbox[3] < b[1] || p.bbox[1] > b[3]); })
      .map(function (p) { return p.code; }).filter(function (c) { return S.summary && S.summary.provs[c]; });
    if (cods.length > 6) { var e = new Error('zoom'); e.zoom = true; return Promise.reject(e); }
    return Promise.all(cods.map(function (c) { return TB.Store.provincia(c); })).then(function (ls) {
      var recs = [].concat.apply([], ls); indexar(recs); return { recs: recs };
    });
  }
  function bubbles() {
    var provs = S.summary ? S.summary.provs : {}, out = [];
    TB.PROVINCES.forEach(function (p) {
      var s = provs[p.code];
      if (s && s.n) out.push({ code: p.code, name: p.name, n: s.n, lng: p.center[0], lat: p.center[1], label: t('bubble', { n: TB.fmtInt(s.n), p: p.name }) });
    });
    return out;
  }

  /* ---------- Filtros y orden ---------- */
  // Ámbito de lo que se está viendo: decide qué se pide al portero
  function scopeOf() {
    if (S.onlyFavs) return 'favs';
    if (S.prov) return 'prov';
    if (S.coll) return 'coll';
    if (S.bbox) return 'bbox';
    if (S.coll || S.q || S.cats.length || S.prices.length || S.onlyNew || S.onlyTried || S.onlyImp) return 'buscar';
    if (S.user) return 'cerca';
    return 'inicio';
  }
  function fetchBase(sc) {
    if (sc === 'prov') return TB.Store.provincia(S.prov).then(function (recs) { indexar(recs); return { recs: recs }; });
    if (sc === 'coll') return TB.Store.coleccion(S.coll).then(function (recs) { indexar(recs); return { recs: recs }; });
    if (sc === 'bbox') return cargarZona(S.bbox);
    if (sc === 'favs') return completarFavs().then(function () { return { recs: favRecords() }; });
    var near = sc === 'cerca' || (S.sort === 'near' && S.user);
    var p = { q: S.q, cats: S.cats, precios: S.prices, probados: S.onlyTried, imp: S.onlyImp, nuevos: S.onlyNew, dias: C.newDays, coll: S.coll, n: TB.Datos.MAX,
      orden: near ? 'near' : (S.sort === 'near' ? 'rel' : S.sort), cerca: !!S.q };
    if (S.user) { p.lat = S.user.lat; p.lng = S.user.lng; }
    return TB.Store.buscar(p).then(function (r) {
      indexar(r.items);
      return { recs: r.items, total: sc === 'inicio' && S.summary ? S.summary.total : r.total, lugar: r.lugar, cerca: r.cerca };
    });
  }
  // En una provincia, una lista o una zona la web filtra sola; si lo escrito es un pueblo, se pide al portero qué hay alrededor
  function conCerca(sc, d) {
    if (!S.q || d.lugar !== undefined || ['prov', 'coll', 'bbox'].indexOf(sc) < 0) return d;
    return TB.Store.cerca({ q: S.q, cats: S.cats, precios: S.prices, probados: S.onlyTried, imp: S.onlyImp, nuevos: S.onlyNew, dias: C.newDays, coll: S.coll })
      .then(function (c) { d.lugar = c.lugar; d.cerca = c.cerca; return d; }, function () { return d; });
  }
  var reqId = 0;
  function setLoading(on) {
    $('#listPane').classList.toggle('loading', on);
    if (on) $('#count').textContent = t('loading');
  }
  function applyFilters(opts) {
    opts = opts || {};
    var my = ++reqId, sc = scopeOf();
    var slow = setTimeout(function () { if (my === reqId) setLoading(true); }, 180);
    return fetchBase(sc).then(function (d) { return conCerca(sc, d); }).then(function (d) {
      clearTimeout(slow);
      if (my !== reqId) return;
      // Un pueblo escrito mientras se miraba una zona del mapa: se busca ese pueblo y lo de alrededor (sin la zona)
      if (sc === 'bbox' && d.lugar && d.lugar.lat != null) { S.bbox = null; return applyFilters(opts); }
      setLoading(false);
      S.scope = sc;
      var isla = islaActiva();
      S.islaN = {};
      if (sc === 'prov') islasDe(S.prov).forEach(function (i) { S.islaN[i.k] = d.recs.filter(function (r) { return enIsla(r, i); }).length; });
      var res = TB.filterRecords(d.recs, {
        q: S.q, prov: S.prov, coll: S.coll, cats: S.cats, prices: S.prices,
        onlyNew: S.onlyNew, onlyTried: S.onlyTried, onlyImp: S.onlyImp, bbox: S.bbox || (isla ? isla.bbox : null), newDays: C.newDays
      });
      var sort = S.sort === 'near' && !S.user ? 'rel' : S.sort;
      res.forEach(function (x) { x.d = distOf(x.r); x.k = richness(x.r); if (x.r._day == null) x.r._day = dayHash(x.r.id); });
      var byName = function (a, b) { return a.r.nombre.localeCompare(b.r.nombre, 'es'); };
      var cmp = {
        rel: function (a, b) {
          return (b.s - a.s) || (a.d != null && b.d != null ? a.d - b.d : 0) || (b.k - a.k) || (a.r._day - b.r._day);
        },
        near: function (a, b) { return (a.d == null) - (b.d == null) || a.d - b.d; },
        new: function (a, b) { return ((b.r.fechaAlta || 0) - (a.r.fechaAlta || 0)) || byName(a, b); },
        az: byName
      }[sort];
      res.sort(cmp);
      // El sitio elegido en el buscador va el primero de la lista de su provincia
      if (opts.primero) { var ip = res.findIndex(function (x) { return x.r.id === opts.primero; }); if (ip > 0) res.unshift(res.splice(ip, 1)[0]); }
      S.total = d.total != null ? Math.max(d.total, res.length) : res.length;
      // «Cerca de…»: si lo buscado es un pueblo y caben en una página, después van los de alrededor (con la distancia al pueblo)
      S.lugar = S.q && d.lugar ? d.lugar : null;
      var ids = {}; res.forEach(function (x) { ids[x.r.id] = 1; });
      var cerca = S.lugar && d.cerca && res.length < TB.Datos.MAX ? d.cerca.items.filter(function (x) { return !ids[x.r.id]; }) : [];
      indexar(cerca.map(function (x) { return x.r; }));
      cerca = cerca.map(function (x) { return { r: S.byId[x.r.id] || x.r, d: x.d, cerca: true, s: 0, k: 0 }; });
      S.cercaN = cerca.length; S.cercaTotal = cerca.length ? d.cerca.total : 0; S.cercaRadio = (d.cerca && d.cerca.radio) || 50;
      S.results = res.concat(cerca);
      var keep = opts.keepMap && (sc === 'prov' || sc === 'coll' || sc === 'bbox' || sc === 'favs');
      if (S.mapReady && !keep) pintarMapa();
      if (S.mapReady) TB.Map.showPlace(S.cercaN ? S.lugar : null);
      renderChips(); renderList(); updatePills(); renderNear();
      return res;
    }).catch(function (e) {
      clearTimeout(slow);
      if (my !== reqId) return;
      setLoading(false);
      renderList();
      if (e && e.zoom) { S.bbox = null; toast(t('toast.zoomIn')); }
      else if (e && e.limite) toast(t('toast.limit'));
      else { if (window.console) console.warn('[datos]', e); toast(t('toast.loadErr')); }
    });
  }
  // Qué pinta el mapa: las burbujas de las provincias (inicio, o «cerca de ti» viendo España entera) o los sitios.
  // Con la ubicación solo llegan los 60 más cercanos: al alejar, sin burbujas, España se quedaba vacía con un «60».
  var Z_PAIS = 6.8, capa = '';
  function quiereBurbujas() { return S.scope === 'inicio' || (S.scope === 'cerca' && TB.Map.getZoom() < Z_PAIS); }
  function pintarMapa() {
    if (!S.mapReady) return;
    if (quiereBurbujas()) { TB.Map.setBubbles(bubbles()); capa = 'burbujas'; }
    else { TB.Map.setData(S.results.map(function (x) { return x.r; })); capa = 'sitios'; }
  }
  function cambiaCapa() {
    if (!S.mapReady || S.scope !== 'cerca') return;
    if ((quiereBurbujas() ? 'burbujas' : 'sitios') !== capa) pintarMapa();
  }
  // Sin búsqueda ni ubicación, primero los imprescindibles y luego los mejor documentados: probados, nuevos, con "qué pedir", con tipo de cocina.
  // Dentro de cada grupo, un orden que cambia cada día: así no salen siempre los mismos (ni por orden alfabético).
  var DAYN = TB.Datos.diaNum();
  function dayHash(id) { return TB.Datos.rotar(TB.Datos.huella(id), DAYN); }
  function richness(r) { return (r.pendiente ? 0 : 64) + (r.imprescindible ? 32 : 0) + (r.probado ? 8 : 0) + (TB.isNew(r, C.newDays) ? 4 : 0) + (r.quePedir ? 2 : 0) + (r.tipoCocina || r.categorias.length ? 1 : 0); }

  /* ---------- Chips ---------- */
  var topCats = [], hasPrices = [], hasNew = false, hasRoad = false, hasColls = [], hasTried = false, hasImp = false;
  // Las 10 cocinas más frecuentes donde estás mirando (provincia o lista), más las que tengas marcadas.
  var scopeCache = {};
  function scopeCats() {
    var key = S.prov || '';
    if (!scopeCache[key]) {
      var sum = S.summary || { cats: {}, provs: {} };
      var counts = S.prov ? ((sum.provs[S.prov] || {}).cats || {}) : sum.cats;
      scopeCache[key] = Object.keys(counts).filter(function (c) { return counts[c] >= 2; }).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 10);
    }
    var list = scopeCache[key].slice();
    S.cats.forEach(function (c) { if (list.indexOf(c) < 0) list.unshift(c); });
    return list;
  }
  function computeFacets() {
    scopeCache = {};
    var s = S.summary || { cats: {}, precios: {}, colls: {} };
    topCats = Object.keys(s.cats).sort(function (a, b) { return s.cats[b] - s.cats[a]; }).slice(0, 10);
    hasPrices = [1, 2, 3, 4].filter(function (n) { return s.precios[n]; });
    hasNew = !!s.nuevos;
    hasRoad = !!(s.colls && s.colls.carretera);
    hasColls = SPECIAL.filter(function (k) { return s.colls && s.colls[k]; });
    hasTried = !!s.probados;
    hasImp = !!s.imprescindibles;
  }
  function chip(label, attrs, on, cls, icon, title) {
    return '<button class="chip' + (on ? ' on' : '') + (cls ? ' ' + cls : '') + '" ' + attrs + ' aria-pressed="' + !!on + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' +
      (icon ? '<svg><use href="#' + icon + '"/></svg>' : '') + esc(label) + '</button>';
  }
  function renderChips() {
    var h = [];
    var anyFilter = S.q || S.prov || S.coll || S.cats.length || S.prices.length || S.onlyNew || S.onlyTried || S.onlyImp || S.bbox || (S.onlyFavs && isDesktop());
    h.push(chip(t('chip.all'), 'data-chip="all"', !anyFilter));
    if (S.prov) h.push(chip(provByCode(S.prov).name, 'data-chip="prov"', true, 'prov', 'i-x'));
    else h.push(chip(t('chip.spain'), 'data-chip="prov"', false, 'prov', 'i-down'));
    var islas = S.prov && S.islaN ? islasDe(S.prov).filter(function (i) { return S.islaN[i.k]; }) : [];
    if (islas.length > 1) {
      islas.forEach(function (i) { var on = S.isla === i.k; h.push(chip(i.name, 'data-chip="isla" data-v="' + i.k + '"', on, 'isla', on ? 'i-x' : '', t('chip.islaTitle', { n: TB.fmtInt(S.islaN[i.k]) }))); });
      h.push('<span class="chip-sep" aria-hidden="true"></span>');
    }
    // Imprescindibles justo después de la provincia: es lo primero que se ve del carrusel, también en el móvil
    if (hasImp) h.push(chip(t('chip.imp'), 'data-chip="imp"', S.onlyImp, 'imp', 'i-logo', t('chip.impTitle')));
    if (S.coll) h.push(chip(collLabel(S.coll, true), 'data-chip="lists"', true, 'prem', 'i-x'));
    else if (hasColls.length) h.push(chip(t('chip.lists'), 'data-chip="lists"', false, 'prem', 'i-star'));
    if (isDesktop()) h.push(chip(t('chip.favs'), 'data-chip="favs"', S.onlyFavs, '', S.onlyFavs ? 'i-heart-f' : 'i-heart'));
    if (hasTried) h.push(chip(t('chip.tried'), 'data-chip="tried"', S.onlyTried, '', 'i-check', t('chip.triedTitle')));
    if (hasNew) h.push(chip(t('chip.new'), 'data-chip="new"', S.onlyNew));
    if (S.bbox) h.push(chip(t('chip.bbox'), 'data-chip="bbox"', true, '', 'i-x'));
    if (topCats.length) {
      h.push('<span class="chip-sep" aria-hidden="true"></span>');
      scopeCats().forEach(function (c) { h.push(chip(TB.tCat(c), 'data-chip="cat" data-v="' + esc(c) + '"', S.cats.indexOf(c) >= 0)); });
    }
    if (hasPrices.length) {
      h.push('<span class="chip-sep" aria-hidden="true"></span>');
      hasPrices.forEach(function (n) {
        var on = S.prices.indexOf(n) >= 0;
        h.push('<button class="chip' + (on ? ' on' : '') + '" data-chip="price" data-v="' + n + '" title="' + esc(t('priceTitle')) + '" aria-pressed="' + on + '">' +
          priceTxt(n) + (n === 1 ? ' <span class="chip-soft">' + esc(t('noDrinks')) + '</span>' : '') + '</button>');
      });
    }
    $('#chips').innerHTML = h.join('');
    var onIsla = $('#chips .chip.isla.on');
    if (onIsla) { var cc = $('#chips'), r1 = onIsla.getBoundingClientRect(), r0 = cc.getBoundingClientRect(); cc.scrollLeft += (r1.left + r1.width / 2) - (r0.left + r0.width / 2); }
    chipsEdges();
  }
  function onChip(e) {
    var b = e.target.closest('[data-chip]'); if (!b) return;
    var k = b.dataset.chip, v = b.dataset.v;
    if (k === 'all') { resetFilters(); fitAll(); }
    else if (k === 'prov') { if (S.prov) { S.prov = ''; S.isla = ''; setHash(''); fitAll(); } else return openProvModal(); }
    else if (k === 'isla') {
      S.isla = S.isla === v ? '' : v; setHash(currentScopeHash()); hideWelcome();
      return applyFilters().then(function () {
        var i = islaActiva(), p = provByCode(S.prov);
        TB.Map.fitBbox(boundsOfResults(0, i ? i.bbox : null) || (i ? i.bbox : p.bbox));
      });
    }
    else if (k === 'lists') { if (S.coll) { S.coll = ''; setHash(''); fitAll(); } else return openListsModal(); }
    else if (k === 'favs') S.onlyFavs = !S.onlyFavs;
    else if (k === 'tried') S.onlyTried = !S.onlyTried;
    else if (k === 'imp') S.onlyImp = !S.onlyImp;
    else if (k === 'new') { S.onlyNew = !S.onlyNew; if (S.onlyNew) S.sort = 'new'; }
    else if (k === 'bbox') S.bbox = null;
    else if (k === 'cat') toggleIn(S.cats, v);
    else if (k === 'price') toggleIn(S.prices, +v);
    hideWelcome();
    $('#sort').value = S.sort;
    applyFilters();
  }
  function toggleIn(arr, v) { var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }
  function resetFilters() {
    S.q = ''; S.prov = ''; S.isla = ''; S.coll = ''; S.cats = []; S.prices = []; S.onlyNew = false; S.onlyTried = false; S.onlyImp = false; S.bbox = null;
    if (S.view !== 'favs') S.onlyFavs = false;
    $('#q').value = ''; $('#btnClear').hidden = true; setHash('');
  }

  /* ---------- Etiquetas ---------- */
  function tagsHtml(r, d, full) {
    var tags = [], k = r.coleccion || 'espana';
    if (r.imprescindible) tags.push('<span class="tag imp" title="' + esc(t('chip.impTitle')) + '"><svg><use href="#i-logo"/></svg>' + esc(t('imp')) + '</span>');
    if (k !== 'espana' && TB.COLLECTIONS[k]) {
      var lab = collLabel(k), icono = FLAG[k] ? '<svg><use href="#' + FLAG[k] + '"/></svg>' : '';
      if (full) tags.push('<button class="tag lista" data-coll="' + esc(k) + '" title="' + esc(t('lista.ver', { x: lab })) + '">' + icono + esc(lab) + '</button>');
      else if (S.coll !== k && TB.norm(whereText(r)).indexOf(TB.norm(lab)) < 0) tags.push('<span class="tag lista">' + icono + esc(lab) + '</span>');
    }
    if (TB.isNew(r, C.newDays)) tags.push('<span class="tag new">' + esc(t('isNew')) + '</span>');
    if (r.probado && !full) tags.push('<span class="tag tried"><svg><use href="#i-check"/></svg>' + esc(t('chip.tried')) + '</span>');
    if (r.pendiente && !full) tags.push('<span class="tag pend">' + esc(t('pend')) + '</span>');
    var kinds = TB.lang === 'es' && r.tipoCocina ? [r.tipoCocina] : r.categorias.map(TB.tCat);
    (full ? kinds : kinds.slice(0, 3)).forEach(function (c) { tags.push('<span class="tag">' + esc(c) + '</span>'); });
    if (r.precio) tags.push('<span class="tag price">' + priceTxt(r.precio) + ' <span class="tag-soft">' + esc(t('noDrinks')) + '</span></span>');
    if (full && r.reserva) tags.push('<span class="tag' + (r.reserva === 'imprescindible' ? ' warn' : '') + '">' + esc(t('book.' + r.reserva)) + '</span>');
    if (full && d != null) tags.push('<span class="tag">' + esc(t('away', { d: TB.fmtDistance(d) })) + '</span>');
    if (r.lat == null) tags.push('<span class="tag nopin">' + esc(t('noPin')) + '</span>');
    return tags.join('');
  }

  /* ---------- Lista ---------- */
  function cardHtml(x) {
    var r = x.r, fav = S.favs.has(r.id), tags = tagsHtml(r, x.d, false);
    return '<article class="card' + (S.selected === r.id ? ' sel' : '') + '" data-id="' + esc(r.id) + '" tabindex="0">' +
      '<div class="card-top"><div><h3>' + esc(r.nombre) + '</h3><p class="where">' + esc(whereText(r)) + '</p></div>' +
      (x.d != null ? '<span class="dist"' + (x.cerca && S.lugar ? ' title="' + esc(t('cerca.desde', { d: TB.fmtDistance(x.d), lugar: S.lugar.nombre })) + '"' : '') +
        '><svg><use href="#i-pin"/></svg>' + TB.fmtDistance(x.d) + '</span>' : '') + '</div>' +
      (tags ? '<div class="tags">' + tags + '</div>' : '') +
      '<div class="card-actions">' + (r.lat != null ? '<button data-act="map">' + esc(t('seeOnMap')) + '</button>' : '') +
      '<a href="' + esc(r.urlMaps) + '" target="_blank" rel="noopener" data-act="gmaps">' + esc(t('openMapsShort')) + '<svg><use href="#i-ext"/></svg></a></div>' +
      '<button class="icon-btn card-fav' + (fav ? ' on' : '') + '" data-act="fav" aria-label="' + esc(t(fav ? 'favRemove' : 'favAdd')) + '" aria-pressed="' + fav + '"><svg><use href="#' + (fav ? 'i-heart-f' : 'i-heart') + '"/></svg></button>' +
      '</article>';
  }
  // Cabecera de los sitios de alrededor: «Cerca de Lebrija» o, si no hay nada en el pueblo, «Nada en Trebujena todavía»
  function cercaHead(textN) {
    var L = S.lugar.nombre, km = S.cercaRadio, tot = S.cercaTotal;
    if (!textN) {
      var sub = tot === 1 ? t('cerca.nadaUno', { km: km }) : t(tot > S.cercaN ? 'cerca.nadaSub' : 'cerca.nadaPocos', { total: TB.fmtInt(tot), km: km });
      return '<div class="cerca-head nada"><h4>' + esc(t('cerca.nada', { lugar: L })) + '</h4><p>' + esc(sub) + '</p>' +
        '<button class="chip" data-act="sugerirLugar">' + esc(t('cerca.sugerir', { lugar: L })) + '</button></div>';
    }
    return '<div class="cerca-head"><h4>' + esc(t('cerca.titulo', { lugar: L })) + '</h4><p>' +
      esc(tot > S.cercaN ? t('cerca.sub', { n: S.cercaN, lugar: L }) : t('cerca.subTodo', { km: km, lugar: L })) + '</p></div>';
  }
  // Desde el lanzamiento, en cada provincia: cuántos sitios más hay en TabiBite Plus (solo el número, nunca cuáles)
  function avisoPlus() {
    var pl = S.summary && S.summary.plus, n = pl && pl.provs && S.prov ? pl.provs[S.prov] || 0 : 0;
    if (S.scope !== 'prov' || n < 3) return '';
    return '<button class="plus-aviso" type="button" data-act="plus"><span class="plus-ic"><svg aria-hidden="true"><use href="#i-sparkle"/></svg></span>' +
      '<span class="plus-aviso-txt">' + esc(t('plus.aviso', { n: TB.fmtInt(n), prov: provByCode(S.prov).name })) + '</span><b>' + esc(t('plus.avisoBtn')) + '</b></button>';
  }
  function renderList(more) {
    var list = $('#list'), n = S.results.length, textN = n - S.cercaN;
    if (!more) { S.shown = 0; list.innerHTML = ''; if (!isDesktop()) $('#listPane').scrollTop = 0; }
    var scope = islaActiva() ? t('inScope', { x: islaActiva().name }) : S.prov ? t('inScope', { x: provByCode(S.prov).name }) : S.coll ? ' · ' + collLabel(S.coll) : '';
    var shownN = S.scope === 'inicio' || S.scope === 'buscar' ? S.total : textN;
    $('#count').innerHTML = S.scope === 'cerca'
      ? '<b>' + TB.fmtInt(n) + '</b> ' + esc(t('nearCount'))
      : !textN && S.cercaN ? '<b>' + TB.fmtInt(S.cercaN) + '</b> ' + esc(t('cerca.countSolo', { lugar: S.lugar.nombre }))
      : '<b>' + TB.fmtInt(shownN) + '</b> ' + esc(nSites(shownN).replace(/^[\d.,]+\s*/, '')) + esc(scope) +
        (S.cercaN ? ' · ' + esc(t('cerca.count', { n: TB.fmtInt(S.cercaN) })) : '');
    var note = $('#listNote');
    note.textContent = S.scope === 'inicio' ? t('list.featured')
      : S.scope === 'buscar' && S.total > textN ? t('list.more', { n: TB.fmtInt(textN), total: TB.fmtInt(S.total) })
      : S.scope === 'cerca' && n >= TB.Datos.MAX ? t('list.near', { n: n }) : '';
    note.hidden = !note.textContent;
    renderNearCta();
    if (!n && !more) {
      list.innerHTML = S.onlyFavs
        ? '<div class="empty"><h3>' + esc(t('empty.favsT')) + '</h3><p>' + esc(t('empty.favsD')) + '</p><div class="acciones"><button class="chip" data-act="pegarGuard">' +
          '<svg aria-hidden="true"><use href="#i-addsq"/></svg>' + esc(t('guard.pegar')) + '</button></div></div>'
        : '<div class="empty"><h3>' + esc(S.q ? t('empty.qT', { q: S.q }) : t('empty.T')) + '</h3><p>' + esc(S.q ? t('empty.qD') : t('empty.D')) + '</p><div class="acciones">' +
          (S.q ? '<button class="chip on" data-act="sugerir">' + esc(t('empty.sugerir')) + '</button><button class="chip" data-act="reset">' : '<button class="chip on" data-act="reset">') +
          esc(t('empty.btn')) + '</button></div></div>';
      return;
    }
    var slice = S.results.slice(S.shown, S.shown + PAGE), desde = S.shown;
    if (!more) list.insertAdjacentHTML('beforeend', avisoPlus() + cabeceraGuardados());
    list.insertAdjacentHTML('beforeend', slice.map(function (x, j) { return (S.cercaN && desde + j === textN ? cercaHead(textN) : '') + cardHtml(x); }).join(''));
    S.shown += slice.length;
  }
  function onListClick(e) {
    var act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'reset') { resetFilters(); applyFilters(); fitAll(); return; }
    if (act && act.dataset.act === 'sugerir') { abrirAviso('nuevo', null, { nombre: S.q }); return; }
    if (act && act.dataset.act === 'plus') { abrirPlus('provincia'); return; }
    if (act && act.dataset.act === 'pasarGuard') { pasarGuardados(); return; }
    if (act && act.dataset.act === 'pegarGuard') { abrirPegar(); return; }
    if (act && act.dataset.act === 'sugerirLugar') { abrirAviso('nuevo', null, { localidad: S.lugar ? S.lugar.nombre : S.q }); return; }
    var card = e.target.closest('.card'); if (!card) return;
    var id = card.dataset.id;
    if (act) {
      if (act.dataset.act === 'gmaps') { medir('maps', { s: id }); return; }
      if (act.dataset.act === 'fav') { toggleFav(id); return; }
      if (act.dataset.act === 'map') { if (!isDesktop()) setView('map'); openDetail(id, { fly: true }); return; }
    }
    openDetail(id, { fly: true });
  }

  /* ---------- Favoritos ---------- */
  function toggleFav(id) {
    var on = !S.favs.has(id);
    if (on) { S.favs.add(id); if (S.byId[id]) guardarFav(S.byId[id]); medir('favorito', { s: id }); } else { S.favs.delete(id); quitarFav(id); }
    saveFavs();
    toast(t(on ? 'toast.saved' : 'toast.removed'));
    document.querySelectorAll('.card[data-id="' + CSS.escape(id) + '"] .card-fav').forEach(function (b) {
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', t(on ? 'favRemove' : 'favAdd'));
      b.innerHTML = '<svg><use href="#' + (on ? 'i-heart-f' : 'i-heart') + '"/></svg>';
    });
    if (S.selected === id) paintFavBtn(id);
    TB.Map.refreshFavs();
    if (S.onlyFavs) applyFilters();
  }
  function paintFavBtn(id) {
    var on = S.favs.has(id), b = $('#dFav');
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', t(on ? 'favRemove' : 'favAdd'));
    b.innerHTML = '<svg><use href="#' + (on ? 'i-heart-f' : 'i-heart') + '"/></svg>';
    var b2 = $('#dBarraFav'); b2.classList.toggle('on', on); b2.innerHTML = b.innerHTML; b2.setAttribute('aria-label', b.getAttribute('aria-label'));
  }

  /* ---------- Ficha ---------- */
  function setBlock(el, label, text) {
    if (!text) { el.hidden = true; return; }
    el.innerHTML = '<b>' + esc(label) + '</b>' + esc(text); el.hidden = false;
  }
  // Tu reseña en X: el texto del tuit, la fecha y el enlace (el tuit no se incrusta: sin rastreo ni cookies de X)
  function paintResena(r) {
    var box = $('#dResena'), x = r.resena;
    if (!x || !x.t || !/^https:\/\/(x|twitter)\.com\//.test(x.u || '')) { box.hidden = true; return; }
    $('#dResenaTit').textContent = t('resena.tit');
    var f = x.f ? TB.parseDate(x.f) : null;
    $('#dResenaFecha').textContent = f ? ' · ' + f.toLocaleDateString(TB.lang === 'en' ? 'en-GB' : 'es-ES', { month: 'short', year: 'numeric' }) : '';
    $('#dResenaTxt').textContent = x.t;
    $('#dResenaTxt').lang = 'es';
    $('#dResenaX').href = x.u;
    box.classList.remove('abierta'); box.hidden = false;
    // «Leer entera» solo si el texto no cabe en las 6 líneas
    var txt = $('#dResenaTxt'), mas = $('#dResenaMas');
    mas.hidden = true;
    requestAnimationFrame(function () { mas.hidden = !(txt.scrollHeight > txt.clientHeight + 2); });
  }
  // Barra de arriba de la ficha: aparece en cuanto los botones de arriba (Guardar y cerrar) se van de la vista
  function mirarBarra() {
    var el = $('#detail'), h = el.querySelector('.d-head-btns');
    el.classList.toggle('pegada', !el.classList.contains('mini') && el.scrollTop > h.offsetTop + h.offsetHeight - 10);
  }
  function setupBarra() {
    $('#detail').addEventListener('scroll', mirarBarra, { passive: true });
    $('#dBarraX').addEventListener('click', function () { $('#dClose').click(); });
    $('#dBarraFav').addEventListener('click', function () { $('#dFav').click(); });
    $('#dResenaMas').addEventListener('click', function () { $('#dResena').classList.add('abierta'); this.hidden = true; });
  }
  function openDetail(id, o) {
    o = o || {};
    var r = S.byId[id];
    if (!r) {
      TB.Store.sitio(id).then(function (rec) {
        if (!rec) { toast(t('toast.notFound')); return; }
        indexar([rec]);
        if (rec.id !== id) cambiarId(id, rec);   // enlace de antes o con el nombre cambiado: se usa el de ahora
        openDetail(rec.id, o);
      }, function (e) { toast(t(e && e.limite ? 'toast.limit' : 'toast.loadErr')); });
      return;
    }
    if (r._parcial && !o.refresh) {
      TB.Store.sitio(id).then(function (rec) {
        if (!rec) return; indexar([rec]);
        if (S.favs.has(id)) guardarFav(rec);
        if (S.selected === id && !$('#detail').hidden) openDetail(id, { keepScroll: true, refresh: true });
      }, function () { /* se queda la tarjeta */ });
    }
    if (!o.refresh && !o.keepScroll && S.selected !== id) medir('ficha', { s: id });
    S.selected = id;
    hideWelcome(); $('#nearSheet').hidden = true;
    var photo = $('#dPhoto');
    if (r.foto) { photo.hidden = false; photo.onerror = function () { photo.hidden = true; }; photo.src = r.foto; photo.alt = r.nombre; } else { photo.hidden = true; photo.removeAttribute('src'); }
    $('#dName').textContent = r.nombre;
    $('#dBarraNom').textContent = r.nombre;
    $('#dWhere').textContent = whereText(r);
    var addr = $('#dAddr');
    if (r.direccion) { addr.innerHTML = '<svg><use href="#i-pin"/></svg>' + esc(r.direccion); addr.hidden = false; } else addr.hidden = true;
    var tried = $('#dTried');
    if (r.probado) { tried.innerHTML = '<svg><use href="#i-check"/></svg>' + esc(t('tried')); tried.hidden = false; tried.classList.remove('pend'); }
    else if (r.pendiente) { tried.textContent = t('pendFicha'); tried.hidden = false; tried.classList.add('pend'); }
    else tried.hidden = true;
    var tags = tagsHtml(r, distOf(r), true);
    $('#dTags').innerHTML = tags; $('#dTags').hidden = !tags;
    setBlock($('#dOrder'), t('whatToOrder'), orderOf(r));
    setBlock($('#dNote'), t('whyGo'), noteOf(r));
    paintResena(r);
    // «Ver más» solo si la ficha completa enseña algo más que la mini: foto, por qué ir, probado, tu reseña, quién lo recomendó o un «qué pedir» largo
    $('#dMas').hidden = !(r.foto || noteOf(r) || r.probado || r.resena || r.recomendadoPor || (orderOf(r) || '').length > 40);
    var by = $('#dBy');
    if (r.recomendadoPor) {
      // Cada @cuenta enlaza a su perfil de X («@a, @b»); un nombre sin @ va tal cual
      var who = esc(r.recomendadoPor).replace(/@([A-Za-z0-9_]{1,15})\b/g, function (m, h) { return '<a href="https://x.com/' + h + '" target="_blank" rel="noopener">@' + h + '</a>'; });
      by.innerHTML = esc(t('recBy', { who: '\u0000' })).replace('\u0000', who); by.hidden = false;
    } else by.hidden = true;
    var chk = $('#dChecked');
    if (r.verificado) {
      chk.textContent = t('checked', { date: r.verificado.toLocaleDateString(TB.lang === 'en' ? 'en-GB' : 'es-ES', { month: 'short', year: 'numeric' }) });
      chk.hidden = false;
    } else chk.hidden = true;
    $('#dMaps').href = r.urlMaps;
    paintWebBtn(r);
    paintFavBtn(id);
    paintCerca(r);
    var el = $('#detail'), abierta = !el.hidden;
    // En el móvil, viendo el mapa, primero la mini ficha; desde la lista, Guardados o un enlace, la completa
    ponerModo(o.modo || (abierta && (o.keepScroll || o.refresh) ? (el.classList.contains('mini') ? 'mini' : 'full') : S.view === 'map' ? 'mini' : 'full'));
    el.hidden = false; if (!o.keepScroll) el.scrollTop = 0;
    mirarBarra();
    document.querySelectorAll('.card.sel').forEach(function (c) { c.classList.remove('sel'); });
    document.querySelectorAll('.card[data-id="' + CSS.escape(id) + '"]').forEach(function (c) { c.classList.add('sel'); });
    TB.Map.select(id, r);
    setHash('r-' + id);
    updatePills();
    if (o.refresh) return;
    if (o.fly && r.lat != null && S.mapReady && (isDesktop() || S.view === 'map')) {
      requestAnimationFrame(function () {
        var p = isDesktop() ? { top: 60, bottom: 60, left: 420, right: 60 } : paddingFicha();
        TB.Map.flyTo(r.lng, r.lat, Math.max(TB.Map.getZoom(), 14.5), p);
      });
    } else if (!isDesktop() && S.view === 'map') verPin(r);
  }
  /* ---------- Mini ficha y ficha completa (móvil) ---------- */
  // Zona del mapa que queda a la vista entre el buscador y la ficha (el pin se dibuja por encima de su punto)
  function paddingFicha() {
    var m = $('#map').getBoundingClientRect(), d = $('#detail').getBoundingClientRect(), arriba = Math.max(0, cb() - m.top);
    var abajo = $('#detail').hidden ? 0 : Math.max(0, m.bottom - d.top);
    return { top: arriba + 56, bottom: abajo + 18, left: 30, right: 30 };
  }
  // Al tocar un pin, que no se quede debajo de la ficha
  function verPin(r) {
    if (r.lat == null || !S.mapReady) return;
    requestAnimationFrame(function () { TB.Map.asegurar(r.lng, r.lat, paddingFicha()); });
  }
  function ponerModo(m) {
    var el = $('#detail'), mini = m === 'mini' && !isDesktop();
    el.classList.toggle('mini', mini);
    var g = $('#dGrab'); g.setAttribute('aria-expanded', String(!mini)); g.setAttribute('aria-label', t(mini ? 'ficha.ampliar' : 'ficha.reducir'));
    $('#dMas').setAttribute('aria-expanded', String(!mini));
    mirarBarra();
  }
  function ampliarFicha() {
    var el = $('#detail'); if (el.hidden || !el.classList.contains('mini')) return;
    ponerModo('full'); el.scrollTop = 0;
  }
  function reducirFicha() {
    var el = $('#detail'); if (el.hidden || isDesktop() || el.classList.contains('mini')) return;
    ponerModo('mini'); el.scrollTop = 0;
    var r = S.byId[S.selected]; if (r && S.view === 'map') verPin(r);
  }
  // Arrastrar: en la mini ficha, hacia arriba la amplía y hacia abajo la cierra; en la completa, desde el asa o la cabecera, hacia abajo la reduce
  function setupFichaArrastre() {
    var el = $('#detail'), y0 = null, dy = 0, pid = null, movido = false, sinClick = false;
    var soltar = function () { y0 = null; pid = null; el.classList.remove('arrastre'); el.style.transform = ''; };
    el.addEventListener('pointerdown', function (e) {
      if (isDesktop() || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target.closest('a, button:not(.d-grab), input, textarea, select')) return;
      var mini = el.classList.contains('mini');
      if (!mini && !(e.target.closest('.d-grab, .d-head') && el.scrollTop <= 0)) return;
      y0 = e.clientY; dy = 0; pid = e.pointerId; movido = false;
      if (e.pointerType === 'mouse') e.preventDefault();   // que el ratón no empiece a seleccionar o arrastrar el texto
    });
    el.addEventListener('pointermove', function (e) {
      if (y0 == null || e.pointerId !== pid) return;
      dy = e.clientY - y0;
      if (!movido && Math.abs(dy) > 8) { movido = true; el.classList.add('arrastre'); try { el.setPointerCapture(pid); } catch (x) { /* sin captura */ } }
      if (movido) el.style.transform = 'translateY(' + Math.max(dy, -28) + 'px)';
    });
    el.addEventListener('pointerup', function (e) {
      if (y0 == null || e.pointerId !== pid) return;
      var d = dy, mov = movido, mini = el.classList.contains('mini');
      soltar();
      if (!mov) return;
      sinClick = true; setTimeout(function () { sinClick = false; }, 400);
      if (mini) { if (d < -30) ampliarFicha(); else if (d > 60) closeDetail(); }
      else if (d > 60) reducirFicha();
    });
    el.addEventListener('pointercancel', soltar);
    // Tocar la mini ficha (fuera de los botones) abre la completa; después de arrastrar no cuenta como toque
    el.addEventListener('click', function (e) {
      if (sinClick) { e.preventDefault(); e.stopPropagation(); return; }
      if (!isDesktop() && el.classList.contains('mini') && !e.target.closest('a, button')) ampliarFicha();
    }, true);
  }
  // «Más sitios en Labajos y alrededores»: busca el pueblo del sitio, con lo que hay cerca
  function paintCerca(r) {
    var b = $('#dCerca'), L = r.localidad && r.coleccion !== 'portugal' && r.coleccion !== 'italia' ? r.localidad : '';
    b.hidden = !L;
    if (L) $('#dCercaLabel').textContent = t('ficha.cerca', { lugar: L });
  }
  function verAlrededor() {
    var r = S.byId[S.selected]; if (!r || !r.localidad) return;
    var L = r.localidad;
    closeDetail();
    if (S.view === 'favs') setView('list');
    S.prov = ''; S.coll = ''; S.bbox = null; S.nearOpen = false;
    $('#q').value = L; $('#btnClear').hidden = false;
    submitSearch();
  }
  function closeDetail() {
    if ($('#detail').hidden) return;
    $('#detail').hidden = true; S.selected = null;
    TB.Map.select(null);
    document.querySelectorAll('.card.sel').forEach(function (c) { c.classList.remove('sel'); });
    setHash(currentScopeHash());
    renderNear(); updatePills();
  }
  /* Botón Web de la ficha: activo solo si el sitio tiene web; Instagram y Facebook se nombran como tales. */
  function paintWebBtn(r) {
    var a = $('#dWeb'), lab = $('#dWebLabel'), w = r.web || '';
    if (w) {
      a.href = w; a.classList.remove('off'); a.removeAttribute('aria-disabled'); a.removeAttribute('tabindex');
      lab.textContent = /instagram\.com/i.test(w) ? 'Instagram' : /facebook\.com|fb\.com/i.test(w) ? 'Facebook' : t('web');
    } else {
      a.removeAttribute('href'); a.classList.add('off'); a.setAttribute('aria-disabled', 'true'); a.setAttribute('tabindex', '-1');
      lab.textContent = t('noWeb');
    }
  }

  /* ---------- Avisos: ha cerrado, sigue abierto, dato mal, sugerencia o sitio nuevo ---------- */
  var AV = { modo: 'ficha', sitio: null };
  function abrirAviso(modo, r, relleno) {
    if (modo === 'ficha' && C.reportUrl && r) { window.open(fill(C.reportUrl, r), '_blank', 'noopener'); return; }
    if (modo === 'nuevo' && C.suggestUrl) { window.open(C.suggestUrl, '_blank', 'noopener'); return; }
    AV.modo = modo; AV.sitio = modo === 'ficha' ? r : null;
    if (modo === 'opinion') yaOpinado();
    var f = $('#avisoForm');
    f.reset(); f.hidden = false; $('#avisoOk').hidden = true; $('#avisoError').hidden = true;
    $('#avisoSitio').textContent = AV.sitio ? AV.sitio.nombre + ' · ' + whereText(AV.sitio) : '';
    $('#avisoSitio').hidden = !AV.sitio;
    $('#avisoTipos').hidden = modo !== 'ficha';
    $('#avisoValora').hidden = modo !== 'opinion';
    $('#avisoNuevo').hidden = modo !== 'nuevo';
    $('#avisoOtro').hidden = modo !== 'ficha';
    if (relleno && relleno.nombre) f.elements.nombre.value = relleno.nombre;
    if (relleno && relleno.localidad) f.elements.localidad.value = relleno.localidad;
    pintarAviso();
    enviandoAviso(false);
    openModal('#avisoModal');
    var primero = modo === 'ficha' ? f.querySelector('input[name=tipo]') : f.elements.nombre;
    if (primero && isDesktop()) primero.focus();
  }
  function pintarAviso() {
    var tipo = (document.querySelector('#avisoForm input[name=tipo]:checked') || {}).value || '';
    $('#avisoTitle').textContent = t(AV.modo === 'ficha' ? 'aviso.tituloFicha' : AV.modo === 'opinion' ? 'opinion.titulo' : 'aviso.tituloNuevo');
    $('#avisoMsgLabel').textContent = t(AV.modo === 'opinion' ? 'opinion.mensaje' : AV.modo === 'nuevo' ? 'aviso.mensajeNuevo' : (tipo === 'dato' || tipo === 'sugerencia') ? 'aviso.mensaje' : 'aviso.mensajeOpc');
    $('#avisoMsg').placeholder = t(AV.modo === 'opinion' ? 'opinion.ph' : AV.modo === 'nuevo' ? 'aviso.phNuevo' : 'aviso.phFicha');
  }
  function datosAviso() {
    var f = $('#avisoForm'), v = function (n) { return String((f.elements[n] && f.elements[n].value) || '').trim(); }, r = AV.sitio;
    var tipo = AV.modo === 'nuevo' ? 'nuevo' : AV.modo === 'opinion' ? 'opinion' : ((f.querySelector('input[name=tipo]:checked') || {}).value || '');
    if (tipo === 'opinion') return { tipo: tipo, nombre: (f.querySelector('input[name=valoracion]:checked') || {}).value || '', mensaje: v('mensaje'), contacto: v('contacto'),
      idioma: S.lang, dispositivo: dispositivo(), enlace: location.href.split('#')[0].slice(0, 300), web2: v('web2') };
    return {
      tipo: tipo, id: r ? r.id : '', nombre: r ? r.nombre : v('nombre'), localidad: r ? (r.localidad || '') : v('localidad'),
      provincia: r ? (r.provincia || '') : '', enlace: r ? (r.urlMaps || '') : v('enlace'),
      mensaje: v('mensaje'), contacto: v('contacto'), idioma: S.lang, web2: v('web2')
    };
  }
  function dispositivo() {
    var u = navigator.userAgent || '', so = /iPhone|iPod/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Otro';
    return (isDesktop() ? 'Ordenador' : 'Móvil') + ' · ' + so + ' · ' + innerWidth + '×' + innerHeight;
  }
  function yaOpinado() { try { localStorage.setItem('tb_beta_card', '1'); } catch (e) {} $('#betaCard').hidden = true; }
  function faltaEnAviso(a) {
    if (a.tipo === 'opinion') return a.nombre || a.mensaje.length >= 4 ? '' : t('opinion.falta');
    if (a.tipo === 'nuevo') return a.nombre && a.localidad ? '' : t('aviso.faltaNuevo');
    if (!a.tipo) return t('aviso.faltaTipo');
    if ((a.tipo === 'dato' || a.tipo === 'sugerencia') && a.mensaje.length < 4) return t('aviso.faltaMensaje');
    return '';
  }
  function mailtoAviso(a) {
    var cuerpo = [a.tipo === 'nuevo' ? t('aviso.tituloNuevo') : a.tipo === 'opinion' ? t('opinion.titulo') : t('aviso.' + a.tipo), a.nombre + (a.localidad ? ' (' + a.localidad + ')' : ''), a.enlace, '', a.mensaje].filter(function (x, i) { return x || i === 3; }).join('\n');
    return 'mailto:' + encodeURIComponent(C.avisoEmail) + '?subject=' + encodeURIComponent('[' + C.appName + '] ' + a.nombre) + '&body=' + encodeURIComponent(cuerpo);
  }
  function abrirEnlace(href) { var a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  function errorAviso(msg, mailto) {
    var box = $('#avisoError'); box.textContent = msg + ' ';
    if (mailto) { var l = document.createElement('a'); l.href = mailto; l.target = '_blank'; l.rel = 'noopener'; l.textContent = t('aviso.porEmail'); box.appendChild(l); }
    box.hidden = false;
  }
  function enviandoAviso(si) { var b = $('#avisoEnviar'); b.disabled = si; b.firstElementChild.textContent = t(si ? 'aviso.enviando' : 'aviso.enviar'); }
  function avisoHecho(txt) { $('#avisoForm').hidden = true; $('#avisoOkTxt').textContent = txt || t('aviso.gracias'); $('#avisoOk').hidden = false; }
  function enviarAviso(e) {
    e.preventDefault();
    var a = datosAviso(), falta = faltaEnAviso(a);
    $('#avisoError').hidden = true;
    if (falta) { errorAviso(falta); return; }
    if (a.web2) { avisoHecho(); return; }   // casilla trampa: solo la rellenan los robots
    delete a.web2;
    if (!TB.Store.remoto) {
      if (C.avisoEmail) { abrirEnlace(mailtoAviso(a)); avisoHecho(t('aviso.correoAbierto')); }
      else errorAviso(t('aviso.sinPortero'));
      return;
    }
    enviandoAviso(true);
    TB.Store.aviso(a).then(function () { avisoHecho(); medir('aviso', { t: a.tipo }); }, function (err) {
      enviandoAviso(false);
      errorAviso(err && err.limite ? t('aviso.limite') : t('aviso.fallo'), C.avisoEmail ? mailtoAviso(a) : '');
    });
  }

  /* ---------- Compartir ---------- */
  function enMarco() { try { return window.self !== window.top; } catch (e) { return true; } }
  // Enlace que se comparte: la ficha en la web publicada; si no se sabe (vista previa dentro de otra página), el de Google Maps.
  // Los sitios públicos van como tabibite.com/r/<id>: así WhatsApp, X… enseñan la tarjeta de ese sitio (la pone el servidor).
  // Los pendientes y los de listas Plus siguen con #r- (su tarjeta es la general: el enlace no destapa nada).
  function shareInfo(r) {
    var base = C.publicUrl || (/^https?:/.test(location.protocol) && !enMarco() ? location.origin + location.pathname : '');
    var conTarjeta = base && !r.pendiente && (!r.coleccion || r.coleccion === 'espana') && C.apiUrl === '/';   // solo con el portero en esta misma web
    var url = !base ? r.urlMaps : conTarjeta ? base.replace(/\/[^\/]*$/, '') + '/r/' + encodeURIComponent(r.id) : base + '#r-' + r.id;
    return { url: url, text: t('shareText', { name: r.nombre, where: whereText(r) }), title: r.nombre };
  }
  function copyText(s) {
    var fallback = function () {
      var ta = document.createElement('textarea'); ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta); toast(ok ? t('toast.copied') : s);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(s).then(function () { toast(t('toast.copied')); }, fallback);
    else fallback();
  }
  function nativeShare(d) { return navigator.share({ title: d.title, text: d.text, url: d.url }); }
  function openShareSheet(d, conNativo) {
    var enc = encodeURIComponent, full = d.text + ' ' + d.url;
    $('#shareWhat').textContent = d.title;
    $('#shWa').href = 'https://wa.me/?text=' + enc(full);
    $('#shTg').href = 'https://t.me/share/url?url=' + enc(d.url) + '&text=' + enc(d.text);
    $('#shX').href = 'https://x.com/intent/tweet?text=' + enc(d.text) + '&url=' + enc(d.url);
    $('#shMail').href = 'mailto:?subject=' + enc(d.title + ' · ' + C.appName) + '&body=' + enc(d.text + '\n\n' + d.url);
    $('#shMore').hidden = !conNativo;
    S.shareData = d;
    openModal('#shareModal');
  }
  // En el móvil abre directamente el menú de compartir del sistema (WhatsApp, Mail, Telegram…).
  // En ordenador, o si el sistema no lo permite, enseña nuestra hoja con las opciones.
  function shareSelected() {
    var r = S.byId[S.selected]; if (!r) return;
    medir('compartir', { s: S.selected });
    var d = shareInfo(r);
    var nativo = !!navigator.share && !enMarco();
    var tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (nativo && tactil) nativeShare(d).catch(function (e) { if (!e || e.name !== 'AbortError') openShareSheet(d, false); });
    else openShareSheet(d, nativo);
  }

  /* ---------- Guardados: pasarlos a otro dispositivo o compartirlos con un enlace ----------
     tabibite.com/#g-<sitio>.<sitio>… Cada sitio va por su código fijo («~código») o, si se guardó antes, por su enlace entero.
     No se guarda nada en el servidor: el enlace lleva la lista. */
  function enlaceGuardados() {
    var base = C.publicUrl || (/^https?:/.test(location.protocol) && !enMarco() ? location.origin + location.pathname : 'https://tabibite.com/');
    return base + '#g-' + Array.from(S.favs).slice(0, 300).map(function (id) {
      var j = id.lastIndexOf('--'); return encodeURIComponent(j > 0 ? '~' + id.slice(j + 2, j + 10) : id);
    }).join('.');
  }
  function leerGuardados(txt) {
    var m = String(txt || '').match(/#g-([^\s#]+)/);
    if (!m) return null;
    var vistos = {}, ids = m[1].split('.').map(function (x) {
      try { x = decodeURIComponent(x); } catch (e) { /* tal cual */ }
      return x.charAt(0) === '~' ? 'g--' + x.slice(1) : x;
    }).filter(function (id) { if (vistos[id] || !/^[a-z0-9ñ-]{1,90}$/.test(id)) return false; vistos[id] = 1; return true; });
    return ids.length ? ids.slice(0, 300) : null;
  }
  function pasarGuardados() {
    if (!S.favs.size) return;
    medir('guard_pasar', { d: S.favs.size });
    var d = { url: enlaceGuardados(), text: t('guard.compartirTxt', { n: S.favs.size }), title: t('guard.compartirTit') };
    var nativo = !!navigator.share && !enMarco(), tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (nativo && tactil) nativeShare(d).catch(function (e) { if (!e || e.name !== 'AbortError') openShareSheet(d, false); });
    else openShareSheet(d, nativo);
  }
  var guardRecs = [];
  function abrirPegar() {
    var f = $('#guardPegar'); f.reset(); f.hidden = false; $('#guardLista').hidden = true; $('#guardError').hidden = true;
    openModal('#guardModal');
    if (isDesktop()) f.elements.enlace.focus();
  }
  function abrirGuardados(ids) {
    $('#guardPegar').hidden = true; $('#guardLista').hidden = false; $('#guardAnadir').hidden = true; $('#guardNota').hidden = true;
    $('#guardN').textContent = t('guard.cargando'); $('#guardNombres').innerHTML = '';
    if ($('#guardModal').hidden) openModal('#guardModal');
    medir('guard_ver', { d: ids.length });
    var recs = new Array(ids.length), i = 0;
    function uno() {
      var k = i++;
      if (k >= ids.length) return Promise.resolve();
      return TB.Store.sitio(ids[k]).then(function (r) { recs[k] = r; }, function () { recs[k] = null; }).then(uno);
    }
    var hilos = []; for (var h = 0; h < 6; h++) hilos.push(uno());
    Promise.all(hilos).then(function () {
      var vistos = {}, ok = recs.filter(function (r) { if (!r || vistos[r.id]) return false; vistos[r.id] = 1; return true; });
      var faltan = recs.filter(function (r) { return !r; }).length;
      indexar(ok);
      guardRecs = ok.filter(function (r) { return !S.favs.has(r.id); });
      $('#guardN').textContent = ok.length ? t('guard.n', { n: nSites(ok.length) }) : t('guard.ninguno');
      $('#guardNombres').innerHTML = ok.slice(0, 8).map(function (r) { return '<li><b>' + esc(r.nombre) + '</b><span>' + esc(whereText(r)) + '</span></li>'; }).join('') +
        (ok.length > 8 ? '<li class="mas">' + esc(t('guard.mas', { n: TB.fmtInt(ok.length - 8) })) + '</li>' : '');
      var notas = [];
      if (ok.length && !guardRecs.length) notas.push(t('guard.yaTodos'));
      if (faltan) notas.push(t('guard.faltan', { n: TB.fmtInt(faltan) }));
      $('#guardNota').textContent = notas.join(' '); $('#guardNota').hidden = !notas.length;
      $('#guardAnadir').hidden = !guardRecs.length;
      $('#guardAnadir').lastElementChild.textContent = t('guard.anadir', { n: TB.fmtInt(guardRecs.length) });
    });
  }
  function anadirGuardados() {
    var n = guardRecs.length;
    guardRecs.forEach(function (r) { S.favs.add(r.id); guardarFav(r); });
    saveFavs(); medir('guard_anadir', { d: n });
    guardRecs = []; closeModals();
    toast(t('guard.hecho', { n: TB.fmtInt(n) }));
    TB.Map.refreshFavs();
    if (S.onlyFavs) applyFilters();
  }
  function cabeceraGuardados() {
    if (!S.onlyFavs) return '';
    return '<div class="guard-head"><p>' + esc(t('guard.nota')) + '</p><div class="guard-acc">' +
      '<button class="chip" type="button" data-act="pasarGuard"><svg aria-hidden="true"><use href="#i-share"/></svg>' + esc(t('guard.pasar')) + '</button>' +
      '<button class="chip" type="button" data-act="pegarGuard"><svg aria-hidden="true"><use href="#i-addsq"/></svg>' + esc(t('guard.pegar')) + '</button></div>' +
      '<small>' + esc(t('guard.ayuda')) + '</small></div>';
  }

  /* ---------- Provincias ---------- */
  function counts() {
    var byProv = {}, sum = S.summary || { provs: {}, colls: {} };
    Object.keys(sum.provs).forEach(function (k) { if (k !== '_') byProv[k] = sum.provs[k].n; });
    return { prov: byProv, coll: sum.colls || {} };
  }
  function openListsModal() {
    var c = counts();
    var pronto = (S.summary && S.summary.pronto) || [];
    $('#listsGrid').innerHTML = SPECIAL.filter(function (k) { return c.coll[k] || pronto.indexOf(k) >= 0; }).map(function (k) {
      if (!c.coll[k]) return '<div class="coll-btn prem pronto" aria-disabled="true"><span class="coll-name"><svg><use href="#' + FLAG[k] + '"/></svg>' + esc(collLabel(k)) + '</span><small>' + esc(t('pronto')) + '</small></div>';
      return '<button class="coll-btn prem" data-coll="' + k + '"><span class="coll-name"><svg><use href="#' + FLAG[k] + '"/></svg>' + esc(collLabel(k)) + '</span><small>' + esc(nSites(c.coll[k] || 0)) + '</small></button>';
    }).join('');
    openModal('#listsModal');
  }
  function openProvModal() {
    var c = counts();
    $('#provColls').hidden = true;
    renderProvGrid('');
    $('#provFilter').value = '';
    openModal('#provModal');
    if (isDesktop()) $('#provFilter').focus();
  }
  function renderProvGrid(filter) {
    var c = counts(), f = TB.norm(filter);
    $('#provGrid').innerHTML = TB.PROVINCES.filter(function (p) {
      return !f || TB.norm(p.name + ' ' + p.official + ' ' + p.alt.join(' ') + ' ' + p.cities.join(' ')).indexOf(f) >= 0;
    }).map(function (p) {
      var n = c.prov[p.code] || 0;
      return '<button class="prov-btn' + (n ? '' : ' zero') + '" data-prov="' + p.code + '">' + esc(p.name) + '<small>' + n + '</small></button>';
    }).join('') || '<p class="empty">' + esc(t('noMatches')) + '</p>';
  }
  // Si lo buscado era un pueblo o una ciudad (p. ej., «Coimbra»), elegir una provincia o una lista lo quita:
  // si no, la web seguía enseñando lo de alrededor de ese pueblo con el botón de la provincia puesto.
  // Un texto que no es un sitio («arroz») se queda y filtra dentro de la provincia.
  function olvidarLugar() {
    if (!S.q || !S.lugar) return;
    S.q = ''; S.lugar = null; $('#q').value = ''; $('#btnClear').hidden = true;
  }
  function selectProv(code, o) {
    o = o || {};
    var p = provByCode(code); if (!p) return;
    olvidarLugar();
    S.prov = code; S.isla = o.isla || ''; S.coll = ''; S.bbox = null; S.nearOpen = false;
    closeModals(); hideWelcome();
    setHash(currentScopeHash());
    var cargada = TB.Store.cargada(code), isla = islaActiva(), caja = isla ? isla.bbox : p.bbox;
    if (!o.noFit && !cargada) TB.Map.fitBbox(caja, { instant: o.instant });
    return applyFilters(o.primero ? { primero: o.primero } : undefined).then(function () { if (!o.noFit && S.prov === code) TB.Map.fitBbox(boundsOfResults(0, isla ? isla.bbox : null) || caja, { instant: o.instant || !cargada }); });
  }
  function selectColl(k, o) {
    o = o || {};
    olvidarLugar();
    S.coll = k; S.prov = ''; S.bbox = null; S.nearOpen = false;
    closeModals(); hideWelcome();
    setHash('c-' + k);
    return applyFilters(o.primero ? { primero: o.primero } : undefined).then(function () { if (!o.noFit && S.coll === k) TB.Map.fitBbox(boundsOfResults(0, TB.COLLECTIONS[k].bbox) || TB.COLLECTIONS[k].bbox, { instant: o.instant }); });
  }
  function boundsOfResults(maxN, dentro) {
    var pts = S.results.filter(function (x) { return x.r.lat != null && (!dentro || (x.r.lng >= dentro[0] && x.r.lat >= dentro[1] && x.r.lng <= dentro[2] && x.r.lat <= dentro[3])); });
    if (!pts.length || (maxN && pts.length > maxN)) return null;
    var b = [180, 90, -180, -90];
    pts.forEach(function (x) { b[0] = Math.min(b[0], x.r.lng); b[1] = Math.min(b[1], x.r.lat); b[2] = Math.max(b[2], x.r.lng); b[3] = Math.max(b[3], x.r.lat); });
    if (b[2] - b[0] < 0.02) { b[0] -= 0.01; b[2] += 0.01; }
    if (b[3] - b[1] < 0.02) { b[1] -= 0.01; b[3] += 0.01; }
    return b;
  }
  function fitAll() { if (S.mapReady) TB.Map.fitBbox(TB.Map.SPAIN); }

  /* ---------- Modales ---------- */
  function openModal(sel) { closeModals(); $(sel).hidden = false; }
  function closeModals() { document.querySelectorAll('.modal').forEach(function (m) { m.hidden = true; }); }

  /* ---------- Sobre la guía ---------- */
  function renderAbout() {
    $('#aboutWhat').textContent = t('about.what');
    $('#aboutOwner').textContent = C.owner; $('#aboutOwner').href = C.ownerUrl;
    var av = $('#aboutAvatar');
    if (C.ownerAvatar) { av.src = C.ownerAvatar; av.alt = C.owner; av.hidden = false; av.onerror = function () { av.hidden = true; }; }
    if (C.tipUrl) { $('#aboutTip').href = C.tipUrl; $('#aboutTip').hidden = false; }
    var sum = S.summary || { personas: 0, nprovs: 0, total: 0, colls: {} };
    var people = sum.personas;
    $('#aboutThanks').hidden = people < 2;
    $('#aboutThanks').textContent = t('about.thanks', { n: TB.fmtInt(people) });
    var extra = (sum.colls.portugal ? t('about.andPT') : '') + (sum.colls.italia ? t('about.andIT') : '');
    $('#aboutStats').textContent = t('about.stats', { n: TB.fmtInt(sum.total), p: sum.nprovs, extra: extra });
    $('#aboutBeta').hidden = !C.showBeta || TB.vista25;
  }

  /* ---------- Búsqueda con sugerencias ---------- */
  var sgItems = [], sgIdx = -1, sgTimer = null;
  function paintSuggest(items) {
    sgItems = items; sgIdx = -1;
    var box = $('#suggest');
    box.innerHTML = items.map(function (it, i) {
      var ic = it.t === 'rest' ? 'i-fork' : it.t === 'all' ? 'i-search' : 'i-pin';
      return '<button class="sg" role="option" data-i="' + i + '"><svg><use href="#' + ic + '"/></svg><span>' +
        (it.t === 'all' ? esc(it.label) : '<b>' + esc(it.label) + '</b>' + (it.hint ? ' · ' + esc(it.hint) : '')) +
        '</span><small>' + esc(it.sub) + '</small></button>';
    }).join('');
    box.hidden = false;
  }
  function renderSuggest() {
    var q = $('#q').value.trim(), box = $('#suggest');
    clearTimeout(sgTimer);
    // Si ya se ha lanzado la búsqueda (el cuadro no tiene el foco), no se vuelven a abrir las sugerencias
    if (!q || document.activeElement !== $('#q')) { box.hidden = true; sgItems = []; return; }
    var n = TB.norm(q), c = counts(), items = [];
    var empieza = function (h) { h = TB.norm(h); return h.indexOf(n) === 0 || h.indexOf(' ' + n) >= 0; };
    var islasHit = n.length < 3 ? [] : (TB.ISLAS || []).filter(function (i) { return c.prov[i.prov] && [i.name].concat(i.alt).some(empieza); });
    islasHit.forEach(function (i) { items.push({ t: 'isla', v: i.k, label: i.name, hint: provByCode(i.prov).name, sub: t('isla') }); });
    TB.PROVINCES.forEach(function (p) {
      var hay = [p.name, p.official].concat(p.alt, p.cities).map(TB.norm);
      var hit = hay.some(function (h) { return h.indexOf(n) === 0 || h.indexOf(' ' + n) >= 0; });
      if (hit && islasHit.some(function (i) { return i.prov === p.code; }) && ![p.name, p.official].some(empieza)) hit = false;
      if (hit) items.push({ t: 'prov', v: p.code, label: p.name, sub: nSites(c.prov[p.code] || 0), hint: p.cities.filter(function (x) { return TB.norm(x).indexOf(n) === 0; })[0] });
    });
    ['carretera', 'portugal', 'italia'].forEach(function (k) {
      var lab = TB.norm(TB.COLLECTIONS[k].label + ' ' + TB.COLLECTIONS[k].en);
      if (c.coll[k] && lab.indexOf(n) >= 0) items.push({ t: 'coll', v: k, label: collLabel(k), sub: nSites(c.coll[k] || 0) });
    });
    items = items.slice(0, 4);
    var all = { t: 'all', label: t('searchFor', { q: q }), sub: '' };
    // Restaurantes: los 6 mejores, pedidos al portero cuando dejas de escribir
    var keep = sgItems.filter(function (it) { return it.t === 'rest' && TB.norm(it.label).indexOf(n) >= 0; });
    paintSuggest(items.concat(keep, [all]));
    if (n.length < 2) return;
    sgTimer = setTimeout(function () {
      TB.Store.buscar({ q: q, n: 6 }).then(function (r) {
        if ($('#q').value.trim() !== q || $('#suggest').hidden || document.activeElement !== $('#q')) return;
        indexar(r.items);
        paintSuggest(items.concat(r.items.map(function (x) { return { t: 'rest', v: x.id, label: x.nombre, sub: x.localidad || x.provincia }; }), [all]));
      }, function () { /* sin sugerencias de sitios */ });
    }, TB.Store.remoto ? 220 : 0);
  }
  function pickSuggest(i) {
    var it = sgItems[i]; if (!it) return;
    $('#suggest').hidden = true;
    if (it.t === 'prov' || it.t === 'coll') {
      $('#q').value = ''; S.q = ''; $('#btnClear').hidden = true;
      if (it.t === 'prov') selectProv(it.v); else selectColl(it.v);
    } else if (it.t === 'isla') {
      $('#q').value = ''; S.q = ''; $('#btnClear').hidden = true;
      var is = islaDe(it.v); if (is) selectProv(is.prov, { isla: is.k });
    } else if (it.t === 'rest') { $('#q').blur(); abrirDesdeBuscador(it.v); }
    else submitSearch();
  }
  // Un sitio elegido en el buscador. Si no está en la lista que se ve (p. ej. «cerca de ti» en Madrid y se elige
  // uno de Valladolid), la lista pasa a su provincia, con él el primero: así lista, mapa y ficha cuentan lo mismo.
  // Para volver a «cerca de ti», la × de la provincia. Con España entera (el inicio) no se toca nada.
  function abrirDesdeBuscador(id) {
    var enLista = S.scope === 'inicio' || S.results.some(function (x) { return x.r.id === id; });
    if (enLista) return openDetail(id, { fly: true });
    var seguir = function (r) {
      var lista = r && r.coleccion && r.coleccion !== 'espana' && TB.COLLECTIONS[r.coleccion] ? r.coleccion : '';
      if (!r || (!lista && (!r.provCode || !provByCode(r.provCode)))) return openDetail(id, { fly: true });
      // Fuera lo que podría dejarlo fuera de la lista (búsqueda escrita, filtros, guardados)
      S.q = ''; $('#q').value = ''; $('#btnClear').hidden = true; S.lugar = null;
      S.cats = []; S.prices = []; S.onlyNew = false; S.onlyTried = false; S.onlyImp = false; S.onlyFavs = false;
      // Los de una lista Plus (Portugal, carretera…) van a su lista; los demás, a su provincia
      var p = lista ? selectColl(lista, { noFit: true, primero: r.id }) : selectProv(r.provCode, { noFit: true, primero: r.id });
      openDetail(r.id, { fly: true });
      if (p && p.then) p.then(function () { if (S.selected === r.id) TB.Map.select(r.id, r); });
    };
    if (S.byId[id]) return seguir(S.byId[id]);
    TB.Store.sitio(id).then(function (rec) {
      if (rec) { indexar([rec]); if (rec.id !== id) cambiarId(id, rec); }
      seguir(rec && S.byId[rec.id]);
    }, function () { openDetail(id, { fly: true }); });
  }
  function submitSearch() {
    $('#suggest').hidden = true;
    S.q = $('#q').value.trim();
    $('#q').blur();
    hideWelcome();
    return applyFilters().then(function () {
      if (!S.q) return;
      var b = boundsOfResults(400), L = S.cercaN && S.lugar;
      if (b && L) b = [Math.min(b[0], L.lng), Math.min(b[1], L.lat), Math.max(b[2], L.lng), Math.max(b[3], L.lat)];
      if (b) TB.Map.fitBbox(b);
    });
  }

  /* ---------- Ubicación ---------- */
  // o.keep: mantiene la provincia, búsqueda y filtros, y solo ordena por cercanía.
  // o.auto: ubicación automática al abrir (permiso ya concedido); sin avisos.
  function locate(o) {
    o = o || {};
    if (!navigator.geolocation) { if (!o.auto) toast(t('toast.noGeo')); return; }
    if (!o.auto) { $('#btnLocate').classList.add('on'); toast(t('toast.locating')); }
    navigator.geolocation.getCurrentPosition(function (pos) {
      S.user = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      S.geoState = 'granted'; lsSet('tb_geo', 1);
      if (!o.auto) medir('cerca');
      $('#btnLocate').classList.add('on');
      TB.Map.showUser(S.user.lat, S.user.lng);
      // Si mientras tanto la persona ya ha elegido algo, no se lo cambiamos
      var busy = o.auto && (S.prov || S.coll || S.q || S.selected || S.movedByUser || S.cats.length || S.prices.length || S.onlyNew || S.onlyTried || S.onlyImp);
      if (!o.auto || S.sort === 'rel') { S.sort = 'near'; $('#sort').value = 'near'; }
      if (o.keep || busy) { applyFilters({ keepMap: true }); return; }
      S.prov = ''; S.coll = ''; S.bbox = null; S.sort = 'near'; $('#sort').value = 'near';
      S.nearOpen = true;
      hideWelcome(); setHash('');
      applyFilters().then(function () { fitNear(o); });
    }, function (err) {
      $('#btnLocate').classList.remove('on');
      if (err && err.code === 1) { S.geoState = 'denied'; lsSet('tb_geo', 0); }
      renderNearCta();
      if (!o.auto) toast(t(err && err.code === 1 ? 'toast.geoDenied' : 'toast.noLoc'));
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  }
  function fitNear(o) {
      if (!S.user) return;
      var near = S.results.filter(function (x) { return x.d != null && !x.cerca; }).slice(0, 6);
      var b = [S.user.lng, S.user.lat, S.user.lng, S.user.lat];
      near.filter(function (x, i) { return i < 3 || x.d < 3; }).forEach(function (x) {
        if (x.d > 60) return;
        b = [Math.min(b[0], x.r.lng), Math.min(b[1], x.r.lat), Math.max(b[2], x.r.lng), Math.max(b[3], x.r.lat)];
      });
      if (b[2] - b[0] < 0.01) { b[0] -= 0.02; b[1] -= 0.015; b[2] += 0.02; b[3] += 0.015; }
      TB.Map.fitBbox(b, { maxZoom: 15 });
      if (isDesktop() && !o.auto) toast(near.length ? t('toast.nearest', { d: TB.fmtDistance(near[0].d) }) : t('toast.located'));
  }
  // Al abrir: si la persona ya nos dio permiso (o lo dio en otra visita), la ubicamos sin que tenga que pulsar nada.
  function autoLocate(routed) {
    if (!navigator.geolocation) return;
    var remembered = !!lsGet('tb_geo');
    function go(state) {
      S.geoState = state || ''; renderNearCta();
      if (state === 'granted' || (remembered && state !== 'denied')) locate({ auto: true, keep: routed });
    }
    try {
      navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
        p.onchange = function () { S.geoState = p.state; renderNearCta(); };
        go(p.state);
      }, function () { go(''); });
    } catch (e) { go(''); }
  }
  function renderNearCta() {
    $('#nearCta').hidden = !!S.user || !navigator.geolocation || S.geoState === 'denied' || S.onlyFavs || S.results.length < 2;
  }
  // Tarjeta "Cerca de ti" sobre el mapa (móvil): los 3 más cercanos de lo que estás viendo.
  function renderNear() {
    var sh = $('#nearSheet');
    var items = S.nearOpen && S.user && !isDesktop() && S.view === 'map' && $('#detail').hidden
      ? S.results.filter(function (x) { return x.d != null && !x.cerca; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3) : [];
    if (!items.length) { if (!sh.hidden) { sh.hidden = true; updatePills(); } return; }
    $('#nearList').innerHTML = items.map(function (x) {
      var r = x.r, kind = TB.lang === 'es' && r.tipoCocina ? r.tipoCocina : (r.categorias[0] ? TB.tCat(r.categorias[0]) : '');
      var sub = [kind, priceTxt(r.precio)].filter(Boolean).join(' · ') || whereText(r);
      return '<li><button data-id="' + esc(r.id) + '"><span class="nr-main"><b>' + esc(r.nombre) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="dist"><svg><use href="#i-pin"/></svg>' + TB.fmtDistance(x.d) + '</span></button></li>';
    }).join('');
    sh.hidden = false;
  }

  /* ---------- Medida de la cabecera (móvil) ---------- */
  function cb() { var c = $('.controls'); return c ? Math.round(c.getBoundingClientRect().bottom) : 0; }
  function syncLayout() { document.documentElement.style.setProperty('--controls-bottom', cb() + 'px'); }

  /* ---------- Vistas (móvil) ---------- */
  function setView(v) {
    S.view = v;
    $('#app').dataset.view = v === 'favs' ? 'list' : v;
    syncLayout();
    document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === v); });
    var wasFav = S.onlyFavs;
    S.onlyFavs = v === 'favs';
    if (v !== 'map') { closeDetail(); hideWelcome(); }
    if (wasFav !== S.onlyFavs) applyFilters(); else updatePills();
    renderNear();
    if (v === 'map') TB.Map.resize();
  }

  /* ---------- Bienvenida y botones flotantes ---------- */
  function hideWelcome() { var w = $('#welcome'); if (!w.hidden) { w.hidden = true; updatePills(); } }
  function renderWelcome() {
    var c = counts(), n = S.summary ? S.summary.total : 0;
    // «más de 4.700» se lee mejor que «+4.792» y sigue siendo verdad aunque se quite algún sitio
    $('#welcomeTitle').textContent = t('welcome.title', { n: n > 1000 ? t('welcome.more', { n: TB.fmtInt(Math.floor((n - 1) / 100) * 100) }) : TB.fmtInt(n) });
    var top = TB.PROVINCES.slice().sort(function (a, b) { return (c.prov[b.code] || 0) - (c.prov[a.code] || 0); }).slice(0, 4);
    $('#welcomeProvs').innerHTML = top.map(function (p) { return '<button class="chip" data-prov="' + p.code + '">' + esc(p.name) + '</button>'; }).join('') +
      '<button class="chip prov" data-allprov>' + esc(t('all')) + '<svg><use href="#i-chev"/></svg></button>';
  }
  function updatePills() {
    var area = $('#btnArea'), can = $('#btnCanarias');
    if (!S.mapReady) return;
    var z = TB.Map.getZoom(), mapVisible = isDesktop() || S.view === 'map';
    if (mapVisible && S.movedByUser && z >= 8.5) { area.textContent = t('pill.area'); area.dataset.act = 'area'; area.hidden = false; }
    else if (!isDesktop() && S.view === 'map' && (S.q || S.cats.length || S.prices.length || S.prov || S.coll || S.bbox || S.onlyNew || S.onlyTried || S.onlyImp) && $('#detail').hidden) {
      area.textContent = t('pill.list', { n: TB.fmtInt(S.scope === 'buscar' ? S.total + S.cercaN : S.results.length) }); area.dataset.act = 'list'; area.hidden = false;
    } else area.hidden = true;
    var b = TB.Map.getBounds();
    // Botón «Canarias» cuando las islas no se ven (en pantallas anchas pueden quedar al sur, no solo al oeste)
    var K = TB.Map.CANARIAS, canVisible = b && b[0] < K[2] && b[2] > K[0] && b[1] < K[3] && b[3] > K[1];
    can.hidden = !(mapVisible && b && z < 6.8 && !canVisible && (isDesktop() || ($('#welcome').hidden && $('#nearSheet').hidden)) && !S.prov && !S.coll);
  }

  /* ---------- Idioma ---------- */
  function renderTexts() {
    TB.applyStatic();
    var bn = $('#brandName'), nm = C.appName || '', m = nm.match(/^(.+?)([A-Z][a-z]+)$/);
    bn.textContent = m ? m[2] : nm;
    if (m) { var a = document.createElement('span'); a.className = 'brand-a'; a.textContent = m[1]; bn.insertBefore(a, bn.firstChild); }
    document.querySelectorAll('#langSwitch button').forEach(function (b) { var on = b.dataset.lang === TB.lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('#betaBadge').hidden = !C.showBeta || TB.vista25;
    var note = (C.demoData ? t('demo') : '') + (C.previewNote && S.mapMode && S.mapMode !== 'tiles' ? t('demoPreview') : '');
    $('#demoNote').textContent = note.trim();
    $('#demoNote').hidden = !note.trim();
    if (C.tipUrl) $('#btnTip').setAttribute('aria-label', t('tip'));
    var upd = S.source === 'sheet' ? t('updatedToday') : S.source === 'cache' ? t('offline') : '';
    $('#updated').textContent = upd;
  }
  function switchLang() {
    TB.setLang(TB.lang === 'es' ? 'en' : 'es');
    renderTexts();
    if (!S.summary) return;
    renderWelcome(); renderAbout(); renderChips(); renderList(); updatePills();
    if (S.selected) openDetail(S.selected, { keepScroll: true });
    syncLayout();
  }

  /* ---------- Instalación (PWA) ---------- */
  var deferredPrompt = null;
  function enApp() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  function plataforma() {
    var u = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(u)) return 'android';
    return 'pc';
  }
  // Botones dibujados dentro de los pasos: {more}, {share}… (el texto va escapado; solo se añaden estos trozos)
  function tecla(ic, txt, cls) {
    return '<span class="tecla' + (cls ? ' ' + cls : '') + '">' + (ic ? '<svg aria-hidden="true"><use href="#' + ic + '"/></svg>' : '') + (txt ? '<span>' + esc(txt) + '</span>' : '') + '</span>';
  }
  function conTeclas(k) {
    var T = {
      web: '<b class="inst-web">tabibite.com</b>',
      more: tecla('i-more', '', 'redonda'), kebab: tecla('i-kebab', '', 'redonda'), menu: tecla('i-menu', '', 'redonda'),
      share: tecla('i-share-ios', t('inst.k.share')), shareIc: tecla('i-share-ios', '', 'redonda'),
      add: tecla('i-addsq', t('inst.k.add')), webapp: tecla('i-toggle', t('inst.k.webapp'), 'interruptor'), anadir: tecla('', t('inst.k.anadir'), 'azul'),
      instalarApp: tecla('i-install', t('inst.k.instalarApp')), instalar: tecla('', t('inst.k.instalar'), 'azul'), instIc: tecla('i-install', '', 'redonda')
    };
    return esc(t(k)).replace(/\{(\w+)\}/g, function (m, x) { return T[x] || m; });
  }
  var PASOS = {
    ios: [['inst.ios1', 'inst.ios1n'], ['inst.ios2', 'inst.ios2n'], ['inst.ios3'], ['inst.ios4', 'inst.fin']],
    android: [['inst.and1', 'inst.and1n'], ['inst.and2'], ['inst.and3', 'inst.and3n'], ['inst.and4', 'inst.fin']],
    pc: [['inst.pc1', 'inst.pc1n'], ['inst.pc2']]
  };
  var NOTA = { ios: 'inst.iosNota', android: 'inst.andNota', pc: 'inst.pcNota' };
  var instP = '';
  function pintarInstalar(p) {
    instP = p;
    document.querySelectorAll('#instSeg button').forEach(function (b) { var on = b.dataset.p === p; b.setAttribute('aria-selected', on); b.classList.toggle('on', on); });
    $('#instPasos').innerHTML = PASOS[p].map(function (x) {
      return '<li><p>' + conTeclas(x[0]) + '</p>' + (x[1] ? '<small>' + conTeclas(x[1]) + '</small>' : '') + '</li>';
    }).join('');
    // En el iPhone la app instalada no ve lo guardado en Safari: se avisa antes de instalar
    var avisoG = p === 'ios' && plataforma() === 'ios' && S.favs.size ? '<b>' + esc(t('guard.instalar', { n: TB.fmtInt(S.favs.size) })) + '</b><br>' : '';
    $('#instNota').innerHTML = avisoG + conTeclas(NOTA[p]); $('#instNota').hidden = false;
    // El botón de una sola vez (Chrome y Edge lo permiten) solo en Android y ordenador
    $('#instAhora').hidden = !(deferredPrompt && p !== 'ios' && p === plataforma());
  }
  function abrirInstalar(desde) {
    var ya = enApp();
    $('#instYa').hidden = !ya;
    ['#instSeg', '#instPasos', '#instNota'].forEach(function (s) { $(s).hidden = ya; });
    if (ya) $('#instAhora').hidden = true; else pintarInstalar(plataforma());
    openModal('#instalarModal');
    medir('guia', { d: desde || '' });
  }
  function instalarYa() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.finally(function () { deferredPrompt = null; $('#btnInstall').hidden = plataforma() !== 'ios'; if (!$('#instalarModal').hidden) pintarInstalar(instP); });
  }
  function setupInstall() {
    if (enApp()) { ['#footInstalar', '#aboutInstalar'].forEach(function (s) { $(s).hidden = true; }); }
    else {
      if (plataforma() === 'ios') $('#btnInstall').hidden = false;
      window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; $('#btnInstall').hidden = false; if (!$('#instalarModal').hidden) pintarInstalar(instP); });
      // Con el botón de una sola vez, directo; si no, la guía paso a paso
      $('#btnInstall').addEventListener('click', function () { if (deferredPrompt) instalarYa(); else abrirInstalar('cabecera'); });
      $('#instAhoraBtn').addEventListener('click', instalarYa);
      $('#instSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b) pintarInstalar(b.dataset.p); });
      $('#footInstalar').addEventListener('click', function () { abrirInstalar('pie'); });
      $('#aboutInstalar').addEventListener('click', function () { abrirInstalar('acerca'); });
    }
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      try { navigator.serviceWorker.register('sw.js').catch(function () { /* sin SW */ }); } catch (e) { /* entorno sin SW */ }
      // Versión nueva publicada: se recarga una vez (salvo si hay una ventana abierta, para no perder lo escrito)
      var habiaSW = !!navigator.serviceWorker.controller, recargando = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!habiaSW || recargando || document.querySelector('.modal:not([hidden])')) return;
        recargando = true; location.reload();
      });
    }
  }

  /* ---------- Lista de espera de TabiBite Plus ---------- */
  var plusDesde = '';
  function pintarLegalPlus() {
    var P = C.privacidad || {}, cont = P.contacto || C.owner || '';
    var enlace = P.contactoUrl ? '<a href="' + esc(P.contactoUrl) + '" target="_blank" rel="noopener">' + esc(cont) + '</a>' : esc(cont);
    $('#plusLegal').innerHTML = esc(t('plus.legal')).replace('{resp}', esc(P.responsable || C.owner || '')).replace('{contacto}', enlace);
  }
  function plusApuntado() { try { return localStorage.getItem('tb_plus') === '1'; } catch (e) { return false; } }
  function plusHecho(txt) { $('#plusForm').hidden = true; $('#plusOkTxt').textContent = txt; $('#plusOk').hidden = false; }
  function plusEnviando(si) { var b = $('#plusEnviar'); b.disabled = si; b.firstElementChild.textContent = t(si ? 'plus.enviando' : 'plus.enviar'); }
  function plusForm() {
    var f = $('#plusForm'); f.reset(); f.hidden = false; $('#plusOk').hidden = true; $('#plusError').hidden = true; plusEnviando(false);
    if (isDesktop()) f.elements.email.focus();
  }
  function abrirPlus(desde) {
    plusDesde = desde || '';
    pintarLegalPlus();
    if (plusApuntado()) plusHecho(t('plus.ya')); else plusForm();
    openModal('#plusModal');
    medir('plus_ver', { d: plusDesde });
  }
  function errorPlus(msg) { var b = $('#plusError'); b.textContent = msg; b.hidden = false; }
  function enviarPlus(e) {
    e.preventDefault();
    var f = $('#plusForm'), email = String(f.elements.email.value || '').trim();
    $('#plusError').hidden = true;
    if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(email) || email.length > 120) { errorPlus(t('plus.faltaEmail')); f.elements.email.focus(); return; }
    if (!f.elements.consiento.checked) { errorPlus(t('plus.faltaOk')); return; }
    if (f.elements.web2.value) { plusHecho(t('plus.ok')); return; }   // casilla trampa: solo la rellenan los robots
    var datos = { email: email, consiento: true, interes: (f.querySelector('input[name=interes]:checked') || {}).value || '',
      idioma: TB.lang, desde: plusDesde, v: 'espera-1' };
    plusEnviando(true);
    TB.Store.plus(datos).then(function () {
      try { localStorage.setItem('tb_plus', '1'); } catch (x) { /* sin almacenamiento */ }
      plusHecho(t('plus.ok')); medir('plus_alta', { d: plusDesde });
    }, function (err) {
      plusEnviando(false);
      errorPlus(err && err.limite ? t('plus.limite') : t('plus.fallo'));
    });
  }

  /* ---------- Rutas por #hash ---------- */
  function handleHash(first) {
    var h = decodeURIComponent((location.hash || '').slice(1));
    if (!h) return false;
    if (h === 'en' || h === 'es') { if (TB.lang !== h) switchLang(); setHash(''); return false; }
    if (h === 'instalar' || h === 'install') { setHash(''); abrirInstalar('enlace'); return false; }
    if (h === 'plus') { setHash(''); abrirPlus('enlace'); return false; }
    if (h.indexOf('g-') === 0) { var gs = leerGuardados('#' + h); setHash(''); if (gs) abrirGuardados(gs); else toast(t('guard.malEnlace')); return false; }
    if (h === 'vista-25' || h === 'vista-beta') { location.reload(); return false; }   // lo aplica store.js al cargar
    if (h.indexOf('r-') === 0 && h.length > 2) {
      if (!isDesktop()) setView('map');
      openDetail(h.slice(2), { fly: true, modo: 'full' });   // quien abre un enlace viene a por ese sitio: ficha completa
      return true;
    }
    if (h.indexOf('p-') === 0) { var p = provBySlug(h.slice(2)); if (p) { selectProv(p.code, { instant: first }); return true; } }
    if (h.indexOf('i-') === 0) { var is = islaDe(h.slice(2)); if (is) { selectProv(is.prov, { instant: first, isla: is.k }); return true; } }
    if (h.indexOf('c-') === 0 && TB.COLLECTIONS[h.slice(2)] && counts().coll[h.slice(2)]) { selectColl(h.slice(2), { instant: first }); return true; }
    return false;
  }

  /* ---------- Eventos ---------- */
  function bind() {
    $('#chips').addEventListener('click', onChip);
    $('#list').addEventListener('click', onListClick);
    $('#list').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('card')) openDetail(e.target.dataset.id, { fly: true }); });
    var q = $('#q'), tm;
    q.addEventListener('input', function () {
      $('#btnClear').hidden = !q.value; clearTimeout(tm); tm = setTimeout(renderSuggest, 90);
      if (!q.value && S.q) { S.q = ''; applyFilters(); }
    });
    q.addEventListener('keydown', function (e) {
      var box = $('#suggest');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (box.hidden) return; e.preventDefault();
        sgIdx = (sgIdx + (e.key === 'ArrowDown' ? 1 : -1) + sgItems.length) % sgItems.length;
        box.querySelectorAll('.sg').forEach(function (el, i) { el.classList.toggle('act', i === sgIdx); });
      } else if (e.key === 'Enter') { e.preventDefault(); if (sgIdx >= 0) pickSuggest(sgIdx); else submitSearch(); }
      else if (e.key === 'Escape') { box.hidden = true; }
    });
    q.addEventListener('focus', function () { if (q.value) renderSuggest(); });
    $('#suggest').addEventListener('mousedown', function (e) { e.preventDefault(); });
    $('#suggest').addEventListener('click', function (e) { var b = e.target.closest('.sg'); if (b) pickSuggest(+b.dataset.i); });
    document.addEventListener('click', function (e) { if (!e.target.closest('.search')) $('#suggest').hidden = true; });
    $('#btnClear').addEventListener('click', function () { q.value = ''; $('#btnClear').hidden = true; $('#suggest').hidden = true; if (S.q) { S.q = ''; applyFilters(); } q.focus(); });
    $('#btnLocate').addEventListener('click', function () { locate(); });
    $('#btnWelcomeLocate').addEventListener('click', function () { locate(); });
    $('#nearCta').addEventListener('click', function () { locate({ keep: true }); });
    $('#nearClose').addEventListener('click', function () { S.nearOpen = false; renderNear(); });
    $('#nearAll').addEventListener('click', function () { setView('list'); });
    $('#nearList').addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) openDetail(b.dataset.id, { fly: true }); });
    $('#langSwitch').addEventListener('click', function (e) { var b = e.target.closest('[data-lang]'); if (b && b.dataset.lang !== TB.lang) switchLang(); });
    $('#welcomeProvs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-prov]'); if (b) return selectProv(b.dataset.prov);
      if (e.target.closest('[data-allprov]')) openProvModal();
    });
    $('#provGrid').addEventListener('click', function (e) { var b = e.target.closest('[data-prov]'); if (b) selectProv(b.dataset.prov); });
    $('#provColls').addEventListener('click', function (e) { var b = e.target.closest('[data-coll]'); if (b) selectColl(b.dataset.coll); });
    $('#listsGrid').addEventListener('click', function (e) { var b = e.target.closest('[data-coll]'); if (b) selectColl(b.dataset.coll); });
    $('#provFilter').addEventListener('input', function (e) { renderProvGrid(e.target.value); });
    document.querySelectorAll('.modal').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) m.hidden = true; });
    });
    $('#dClose').addEventListener('click', closeDetail);
    $('#dGrab').addEventListener('click', function () { if ($('#detail').classList.contains('mini')) ampliarFicha(); else reducirFicha(); });
    $('#dMas').addEventListener('click', ampliarFicha);
    $('#dCerca').addEventListener('click', verAlrededor);
    setupFichaArrastre();
    setupBarra();
    $('#dTags').addEventListener('click', function (e) {
      var b = e.target.closest('[data-coll]'); if (!b) return;
      // La lista entera: sin lo que estuviera escrito en el buscador
      var k = b.dataset.coll; closeDetail(); if (!isDesktop()) setView('map');
      $('#q').value = ''; S.q = ''; S.lugar = null; $('#btnClear').hidden = true;
      selectColl(k);
    });
    $('#dFav').addEventListener('click', function () { if (S.selected) toggleFav(S.selected); });
    $('#dShare').addEventListener('click', shareSelected);
    $('#dMaps').addEventListener('click', function () { medir('maps', { s: S.selected }); });
    $('#dWeb').addEventListener('click', function () { medir('web', { s: S.selected }); });
    window.addEventListener('appinstalled', function () { medir('instalar'); });
    $('#dReport').addEventListener('click', function () { var r = S.byId[S.selected]; if (r) abrirAviso('ficha', r); });
    $('#btnSuggest').addEventListener('click', function () { abrirAviso('nuevo'); });
    $('#btnSugerirTop').addEventListener('click', function () { abrirAviso('nuevo'); });
    $('#avisoIrNuevo').addEventListener('click', function () { abrirAviso('nuevo'); });
    ['#footOpinar', '#aboutOpinar', '#betaCardOpinar'].forEach(function (s) { $(s).addEventListener('click', function () { abrirAviso('opinion'); }); });
    $('#betaCardX').addEventListener('click', yaOpinado);
    if (C.opiniones && !TB.vista25) {
      $('#footOpinar').hidden = false; $('#aboutOpinar').hidden = false;
      var visto = false; try { visto = localStorage.getItem('tb_beta_card') === '1'; } catch (e) {}
      var mostrarTarjeta = function () {   // cuando no haya nada abierto encima
        if (document.querySelector('.modal:not([hidden])') || !$('#welcome').hidden || !$('#detail').hidden) { setTimeout(mostrarTarjeta, 20000); return; }
        $('#betaCard').hidden = false;
      };
      if (!visto) setTimeout(mostrarTarjeta, 40000);
    }
    $('#aboutSuggest').addEventListener('click', function () { abrirAviso('nuevo'); });
    $('#plusForm').addEventListener('submit', enviarPlus);
    $('#guardPegar').addEventListener('submit', function (e) {
      e.preventDefault();
      var ids = leerGuardados(this.elements.enlace.value);
      if (!ids) { var er = $('#guardError'); er.textContent = t('guard.malEnlace'); er.hidden = false; return; }
      abrirGuardados(ids);
    });
    $('#guardAnadir').addEventListener('click', anadirGuardados);
    $('#plusOtro').addEventListener('click', plusForm);
    $('#aboutPlus').hidden = !(C.esperaVisible || TB.vista25);
    var bv = $('#aboutVista');
    bv.hidden = TB.lanzado; bv.firstElementChild.setAttribute('data-i18n', TB.vista25 ? 'vista.beta' : 'vista.25');
    bv.addEventListener('click', function () { location.hash = TB.vista25 ? 'vista-beta' : 'vista-25'; });
    $('#aboutPlus').addEventListener('click', function () { abrirPlus('acerca'); });
    $('#avisoForm').addEventListener('submit', enviarAviso);
    $('#avisoTipos').addEventListener('change', function () { pintarAviso(); $('#avisoError').hidden = true; });
    $('#avisoValora').addEventListener('change', function () { $('#avisoError').hidden = true; });
    $('#shCopy').addEventListener('click', function () { var d = S.shareData; if (d) { copyText(d.text + ' ' + d.url); closeModals(); } });
    $('#shMore').addEventListener('click', function () { var d = S.shareData; if (d) nativeShare(d).then(closeModals, function () {}); });
    ['#shWa', '#shTg', '#shX', '#shMail'].forEach(function (s) { $(s).addEventListener('click', function () { setTimeout(closeModals, 300); }); });
    $('#sort').addEventListener('change', function (e) {
      S.sort = e.target.value;
      if (S.sort === 'near' && !S.user) { locate({ keep: true }); return; }
      applyFilters({ keepMap: true });
    });
    document.querySelectorAll('.tabbar button').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.tab); }); });
    $('#btnArea').addEventListener('click', function () {
      if (this.dataset.act === 'list') { setView('list'); return; }
      if (S.lugar) { S.q = ''; $('#q').value = ''; $('#btnClear').hidden = true; S.lugar = null; }
      S.bbox = TB.Map.getBounds(); S.prov = ''; S.coll = ''; S.movedByUser = false; setHash('');
      applyFilters();
      if (!isDesktop()) setView('list');
    });
    $('#btnCanarias').addEventListener('click', function () { TB.Map.fitBbox(TB.Map.CANARIAS); });
    // El logo lleva al inicio: todo España en el mapa, sin filtros
    $('#btnAbout').addEventListener('click', function () {
      closeModals(); closeDetail(); resetFilters(); S.onlyFavs = false; S.sort = S.user ? 'near' : 'rel'; $('#sort').value = S.sort;
      if (!isDesktop()) setView('map');
      $('#listPane').scrollTop = 0;
      applyFilters().then(fitAll);
    });
    $('#btnInfo').addEventListener('click', function () { renderAbout(); openModal('#aboutModal'); });
    $('#footAbout').addEventListener('click', function () { renderAbout(); openModal('#aboutModal'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var abierto = document.querySelector('.modal:not([hidden])'); if (abierto) closeModals(); else closeDetail(); } });
    window.addEventListener('hashchange', function () { handleHash(false); });
    desktopMQ.addEventListener('change', function () { renderChips(); TB.Map.resize(); updatePills(); syncLayout(); });
    window.addEventListener('resize', syncLayout);
    setupChipsScroll();
    $('#chips').addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && this.scrollWidth > this.clientWidth) { this.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting && S.shown < S.results.length) renderList(true); }, { rootMargin: '600px' });
      io.observe($('#listMore'));
    }
    $('#listPane').addEventListener('scroll', function () {
      var p = this; if (p.scrollTop + p.clientHeight > p.scrollHeight - 800 && S.shown < S.results.length) renderList(true);
    }, { passive: true });
  }

  /* ---------- Arranque ---------- */
  function mapPadding() {
    if (isDesktop()) return { top: 50, bottom: 50, left: 50, right: 50 };
    var w = !$('#welcome').hidden ? $('#welcome') : !$('#nearSheet').hidden ? $('#nearSheet') : null, bottom = w ? w.offsetHeight + 16 : 40;
    return { top: (cb() || 166) + 20, bottom: Math.max(bottom, 60), left: 44, right: 44 };
  }
  function start() {
    // Safari (iPhone) agranda la página entera si el gesto de dos dedos empieza fuera del mapa: se impide.
    // El mapa sigue haciendo zoom con sus propios eventos táctiles.
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
    });
    var tip = $('#btnTip');
    if (C.tipUrl) {
      tip.href = C.tipUrl; tip.hidden = false;
      ['#dTip', '#footTip'].forEach(function (s) { $(s).href = C.tipUrl; $(s).hidden = false; });
    }
    renderTexts();
    syncLayout();
    // La cabecera cambia de alto al cargar la fuente, al pintar los filtros o al girar el móvil:
    // se vuelve a medir para que «Ver en lista» no quede debajo de los filtros.
    if (window.ResizeObserver && $('.controls')) new ResizeObserver(syncLayout).observe($('.controls'));
    window.addEventListener('resize', syncLayout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncLayout);
    bind();
    setupInstall();
    // La guía de instalación y la lista de espera no necesitan la lista: se abren en cuanto carga la página
    if (/^#(instalar|install|plus)$/.test(location.hash)) handleHash(true);
    var mapP = TB.Map.init({
      container: 'map', desktop: isDesktop(), getPadding: mapPadding,
      isFav: function (id) { return S.favs.has(id); },
      onSelect: function (id) { openDetail(id, { fly: false }); },
      onBubble: function (code) { selectProv(code); },
      onMapClick: function () { if (!isDesktop()) closeDetail(); $('#suggest').hidden = true; },
      onUserMove: function () { S.movedByUser = true; hideWelcome(); },
      onMoveEnd: function () { updatePills(); cambiaCapa(); }
    }).then(function (mode) {
      S.mapReady = true; S.mapMode = mode;
      renderTexts();
    }, function (e) {
      if (window.console) console.warn('[mapa]', e); $('#mapFallback').hidden = false;
    });
    var dataP = TB.Store.resumen().then(function (sum) {
      S.summary = sum;
      S.source = TB.Store.offline ? 'cache' : TB.Store.remoto ? 'sheet' : 'local';
      if (!TB.Store.offline) medirApertura();
      computeFacets(); renderWelcome(); renderAbout(); renderTexts();
    }).catch(function (e) {
      if (window.console) console.error(e);
      $('#list').innerHTML = '<div class="empty"><h3>' + esc(t('load.T')) + '</h3><p>' + esc(t('load.D')) + '</p></div>';
    });
    Promise.all([mapP, dataP]).then(function () {
      if (!S.summary) return;
      if (S.summary.lanzado) setTimeout(migrarFavs, 4000);
      var routed = handleHash(true);
      if (!routed || /^#?r-/.test(location.hash)) applyFilters();
      if (!routed) updatePills();
      autoLocate(routed);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
