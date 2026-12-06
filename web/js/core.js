/* TabiBite — núcleo sin interfaz: CSV, normalización de datos, búsqueda y distancias.
   Se usa en la app y en el importador. Sin dependencias. */
(function (root) {
  'use strict';
  var TB = root.TB = root.TB || {};

  /* ---------- Texto ---------- */
  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9ñ@]+/g, ' ').trim();
  }
  function slug(s) { return norm(s).replace(/@/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'x'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- CSV (RFC 4180, admite BOM, ; como separador y saltos de línea en comillas) ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    var firstLine = text.split(/\r?\n/, 1)[0] || '';
    var sep = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
    var rows = [], row = [], field = '', i = 0, q = false, c;
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
      i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  function toCSV(rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        v = v == null ? '' : String(v);
        return /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }

  /* ---------- Coordenadas: acepta "40.42, -3.70", "40,42 -3,70", enlaces de Google Maps ---------- */
  function parseCoords(s) {
    s = String(s || '').trim();
    if (!s) return null;
    var pats = [
      /@(-?\d+\.\d+),(-?\d+\.\d+)/,
      /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
      /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*\+?(-?\d+\.\d+)/i,
      /\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/,
      /^\s*(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*$/,
      /^\s*(-?\d{1,3},\d+)\s*[;\s]\s*(-?\d{1,3},\d+)\s*$/
    ];
    for (var k = 0; k < pats.length; k++) {
      var m = s.match(pats[k]);
      if (m) {
        var lat = parseFloat(m[1].replace(',', '.')), lng = parseFloat(m[2].replace(',', '.'));
        if (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) return [lat, lng];
      }
    }
    return null;
  }
  function num(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return NaN;
    if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    return parseFloat(s);
  }

  /* ---------- Provincias y colecciones ---------- */
  var COLLECTIONS = {
    espana: { key: 'espana', label: 'España', en: 'Spain', bbox: [-9.6, 35.8, 4.6, 43.9] },
    carretera: { key: 'carretera', label: 'Paradas de carretera', en: 'Road stops', short: 'Carretera', bbox: [-9.6, 35.8, 4.6, 43.9] },
    portugal: { key: 'portugal', label: 'Portugal', en: 'Portugal', bbox: [-9.6, 36.9, -6.1, 42.2] },
    italia: { key: 'italia', label: 'Italia', en: 'Italy', bbox: [6.6, 36.6, 18.6, 47.1] }
  };
  TB.COLLECTIONS = COLLECTIONS;
  function collectionKey(s) {
    var n = norm(s);
    if (!n || n === 'espana' || n === 'spain' || n === 'es') return 'espana';
    if (n.indexOf('carretera') >= 0 || n.indexOf('parada') >= 0 || n === 'ruta') return 'carretera';
    if (n.indexOf('portugal') >= 0) return 'portugal';
    if (n.indexOf('italia') >= 0 || n.indexOf('italy') >= 0) return 'italia';
    return 'espana';
  }
  var provIndex = null;
  function buildProvIndex() {
    provIndex = {};
    (TB.PROVINCES || []).forEach(function (p) {
      [p.name, p.official].concat(p.official.split('/'), p.alt || []).forEach(function (a) { provIndex[norm(a)] = p; });
    });
  }
  function findProvince(s) {
    if (!provIndex) buildProvIndex();
    var n = norm(s).replace(/^(provincia de|prov|de)\s+/, '');
    if (!n) return null;
    if (provIndex[n]) return provIndex[n];
    // "La Coruña" vs "Coruña", "Islas Baleares" vs "Baleares", nombres con prefijo numérico de lista ("4. Madrid")
    n = n.replace(/^\d+\s*/, '').replace(/^(la|el|las|los|islas|illes)\s+/, '');
    if (provIndex[n]) return provIndex[n];
    for (var k in provIndex) { if (k.replace(/^(la|el|las|los|islas|illes|a)\s+/, '') === n) return provIndex[k]; }
    return null;
  }
  TB.findProvince = findProvince;

  /* ---------- Datos ---------- */
  var ALIASES = {
    nombre: ['nombre', 'name', 'title', 'titulo', 'restaurante', 'nombre del restaurante'],
    coleccion: ['coleccion', 'lista', 'collection', 'hoja'],
    provincia: ['provincia', 'province', 'region'],
    localidad: ['localidad', 'ciudad', 'municipio', 'pueblo', 'city', 'town'],
    zona: ['zona', 'barrio', 'distrito', 'zona barrio'],
    coordenadas: ['coordenadas', 'coords', 'ubicacion', 'gps'],
    lat: ['lat', 'latitud', 'latitude'],
    lng: ['lng', 'lon', 'long', 'longitud', 'longitude'],
    tipo_cocina: ['tipo cocina', 'tipo de cocina', 'tipo_cocina'],
    categorias: ['categorias', 'categoria', 'tipo', 'tags', 'etiquetas', 'cocina'],
    direccion: ['direccion', 'direccion exacta', 'address', 'domicilio'],
    precio: ['precio', 'price', 'precio medio'],
    nota: ['nota', 'note', 'comentario', 'resena', 'por que ir', 'nota lista maps'],
    nota_en: ['nota en', 'nota_en', 'note en', 'nota ingles', 'why go'],
    que_pedir: ['que pedir', 'que_pedir', 'plato estrella', 'plato', 'pedir', 'especialidad'],
    que_pedir_en: ['que pedir en', 'que_pedir_en', 'what to order'],
    probado: ['probado', 'probado por mi', 'visitado', 'lo he probado', 'probado autor'],
    verificado: ['verificado', 'comprobado', 'ultima visita', 'revisado', 'ultima comprobacion'],
    reserva: ['reserva', 'reservas', 'reservar'],
    foto: ['foto', 'imagen', 'photo', 'url foto'],
    recomendado_por: ['recomendado por', 'recomendado_por', 'recomienda', 'via'],
    url_maps: ['url maps', 'url_maps', 'url', 'google maps', 'enlace', 'maps', 'enlace google maps'],
    web: ['web', 'website', 'reservas', 'pagina web'],
    estado: ['estado', 'status'],
    plus: ['plus', 'premium', 'de pago', 'nivel', 'acceso'],
    fecha_alta: ['fecha alta', 'fecha_alta', 'alta', 'anadido', 'fecha']
  };
  function headerMap(header) {
    var map = {};
    header.forEach(function (h, i) {
      var n = norm(h).replace(/_/g, ' ');
      for (var key in ALIASES) {
        if (map[key] == null && ALIASES[key].some(function (a) { return norm(a).replace(/_/g, ' ') === n; })) { map[key] = i; break; }
      }
    });
    return map;
  }
  function parseDate(s) {
    s = String(s || '').trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
    if (m) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
    return null;
  }
  function priceLevel(s) {
    s = String(s || '').trim();
    if (!s) return 0;
    var e = (s.match(/€/g) || []).length;
    if (e) return Math.min(e, 4);
    var n = parseInt(s, 10);
    return n >= 1 && n <= 4 ? n : 0;
  }
  function splitList(s) {
    return String(s || '').split(/[,;|\/]+/).map(function (x) { return x.trim(); }).filter(Boolean)
      .map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1); });
  }
  /* Categorías para los filtros a partir del "tipo de cocina" escrito a mano (o del nombre si no hay tipo). */
  var CAT_RULES = [
    ['Alta cocina', /alta cocina|gastronomic|estrella|degustacion|bib gourmand/],
    ['Creativa', /autor|creativ|contemporane|moderna|vanguard|actualizad|bistronom|\bactual\b|fusion|eclectic/],
    ['Tapas', /\btapa|taberna|bar de |cervecer|gastrobar|raciones|tasca|bodegon|\bpub\b|bar musical/],
    ['Pintxos', /pintxo|pincho/],
    ['Pescado y marisco', /maris[cq]|pescad|pescaito|freidur|gamba|bacalao|pulpo|mariner|\batun\b|ostra/],
    ['Arroces', /arroc|arroz|paella|fideu/],
    ['Carnes y brasa', /parrill|asador|bras[ae]|barbacoa|carne|chulet|cordero|lechazo|cochinillo|\bpollo|\blena\b|sarmiento|grill/],
    ['Tradicional', /tradicional|casera|casa de comidas|espanola|castellan|andaluz|gallega|asturian|vasca|catalan|valencian|cantabr|extremen|navarr|madrilen|mallorqu|mancheg|riojan|leones|canari|murcian|almerien|alicantin|aragon|regional|de la tierra|montana|rural|meson|venta|castiz|cocido|menu del dia|menorquin|iberic/],
    ['Mediterránea', /mediterr/],
    ['Cocina de mercado', /mercado|producto|temporada|huerta|slow food|organica/],
    ['Sidrería', /sidrer|llagar/],
    ['Vinos', /\bvino|bodega|vinoteca|enoteca|vermut/],
    ['Desayunos y cafés', /cafeter|cafe bar|\bcafe\b|churrer|desayun/],
    ['Dulces', /pasteler|helader|reposter|panader|dulce|confiter|obrador|pastelaria/],
    ['Italiana', /italian|pizz|trattor|\bosteri|napolit|roman[ao]|sicilian|veneci|toscan|lombard|ligur|piamont|sard[oa]/],
    ['Portuguesa', /portugu|tasquinha|cervejaria|petisc/],
    ['Asiática', /japon|china|chino|corean|tailand|india|asiat|sushi|ramen|vietnam/],
    ['Latinoamericana', /peruan|mexican|argentin|venezol|latin/],
    ['Francesa', /frances/],
    ['Burgers y bocadillos', /hamburgu|burger|bocadill|bocata|sandwich|bifana|francesinha|comida rapida|frankfurt/],
    ['Chiringuito', /chiringuito|playa/],
    ['Tienda', /tienda|queser|queso|conserva|jamoneria|jamon serrano|ultramarinos|alimentacion|colmado|delicatess|encurtid|comercio/],
    ['Internacional', /internacional|europea|arabe|marroqu|libanes|persa|irani|bavar|american/],
    ['Vegetariana', /vegetarian|vegan/],
    ['Coctelería', /coctel|cocktail/]
  ];
  function deriveCategories(tipo, nombre, extra) {
    var text = norm(tipo) || norm(nombre), out = [];
    if (!tipo && extra) text += ' ' + norm(extra);
    if (!text) return out;
    for (var i = 0; i < CAT_RULES.length && out.length < 3; i++) if (CAT_RULES[i][1].test(text)) out.push(CAT_RULES[i][0]);
    if (!tipo && !out.length && /^bar\b/.test(norm(nombre))) out.push('Tapas');
    return out;
  }
  TB.deriveCategories = deriveCategories;
  function bookingKey(s) {
    var n = norm(s);
    if (!n) return '';
    if (/impres|oblig|esencial|necesari|essential|must/.test(n)) return 'imprescindible';
    if (/^(no|sin|no aceptan|no reservan|no bookings?)\b/.test(n)) return 'no';
    return 'recomendada';
  }
  function mapsSearchUrl(r) {
    var q = [r.nombre, r.localidad || r.provincia || ''].filter(Boolean).join(', ');
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
  }

  /* Devuelve { records, errors, total } */
  // opts.hidden: colecciones que no se muestran (p. ej. ['portugal', 'italia', 'carretera']).
  // Una fila puede estar en varias: "España, Carretera" se sigue viendo en su provincia aunque Carretera esté oculta.
  // Nombres antiguos o equivalentes de categoría que se escriban a mano en la hoja
  var CAT_ALIAS = { 'fusion': 'Creativa', 'cocina de autor': 'Creativa', 'de autor': 'Creativa', 'autor': 'Creativa', 'creativa': 'Creativa' };
  function catAlias(c) { return CAT_ALIAS[norm(c)] || c; }
  // Texto en el que se busca (nombre aparte). Lo usan la lectura del CSV y los datos que llegan del portero.
  var provByCodeMap = null;
  function textoBusqueda(rec) {
    if (!provByCodeMap) { provByCodeMap = {}; (TB.PROVINCES || []).forEach(function (p) { provByCodeMap[p.code] = p; }); }
    var prov = rec.provCode ? provByCodeMap[rec.provCode] : null, coll = COLLECTIONS[rec.coleccion] || COLLECTIONS.espana;
    return norm([rec.localidad, rec.zona, rec.provincia, prov ? prov.official + ' ' + (prov.alt || []).join(' ') : '', coll.label, coll.en,
      (rec.categorias || []).join(' '), rec.recomendadoPor, rec.quePedir, rec.quePedirEn, rec.tipoCocina].join(' '));
  }

  // text: CSV o filas ya leídas (p. ej. de una hoja de Google): [[cabecera...], [fila...], ...]
  function parseRestaurants(text, opts) {
    var hidden = (opts && opts.hidden) || [], nHidden = 0;
    var rows = (Array.isArray(text) ? text : parseCSV(text)).filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
    if (!rows.length) return { records: [], errors: ['El CSV está vacío'], total: 0 };
    var h = headerMap(rows[0]);
    if (h.nombre == null) return { records: [], errors: ['Falta la columna "nombre" en la primera fila'], total: 0 };
    var get = function (r, k) { return h[k] == null ? '' : String(r[h[k]] == null ? '' : r[h[k]]).trim(); };
    var seen = {}, out = [], errors = [];
    rows.slice(1).forEach(function (r, i) {
      var nombre = get(r, 'nombre');
      if (!nombre) return;
      var estado = norm(get(r, 'estado'));
      if (estado === 'cerrado' || estado === 'oculto' || estado === 'borrado') return;
      var pendiente = /^pendiente/.test(estado);   // «Pendiente (Quiero ir)»: de tu lista de pendientes
      if (pendiente && opts && opts.sinPendientes) { nHidden++; return; }
      // Lista Plus: nunca se enseña en la versión gratuita (y esas filas no deberían estar en la hoja publicada)
      if (/^(si|x|1|true|plus|premium|pago|de pago)$/.test(norm(get(r, 'plus')))) { nHidden++; return; }
      if (/quiero ir|want to go|pendientes/.test(norm(get(r, 'coleccion')))) return;
      var colls = String(get(r, 'coleccion')).split(/[,;|+\/]+/).map(collectionKey)
        .filter(function (k, j, arr) { return arr.indexOf(k) === j && hidden.indexOf(k) < 0; });
      if (!colls.length) { nHidden++; return; }
      var coleccion = colls.indexOf('carretera') >= 0 ? 'carretera' : colls[0];
      var provRaw = get(r, 'provincia'), prov = coleccion === 'espana' || coleccion === 'carretera' ? findProvince(provRaw) : null;
      var c = parseCoords(get(r, 'coordenadas'));
      if (!c) { var la = num(get(r, 'lat')), ln = num(get(r, 'lng')); if (isFinite(la) && isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180) c = [la, ln]; }
      if (!c) c = parseCoords(get(r, 'url_maps'));
      if (coleccion === 'espana' && !prov && provRaw) errors.push('Fila ' + (i + 2) + ': provincia "' + provRaw + '" no reconocida (' + nombre + ')');
      var rec = {
        nombre: nombre,
        coleccion: coleccion,
        provincia: prov ? prov.name : provRaw,
        provCode: prov ? prov.code : '',
        localidad: get(r, 'localidad'),
        zona: get(r, 'zona'),
        lat: c ? c[0] : null,
        lng: c ? c[1] : null,
        tipoCocina: get(r, 'tipo_cocina'),
        direccion: get(r, 'direccion'),
        categorias: splitList(get(r, 'categorias')).map(catAlias).filter(function (c, j, a) { return a.indexOf(c) === j; }),
        precio: priceLevel(get(r, 'precio')),
        nota: get(r, 'nota'),
        recomendadoPor: (function (rp) { return !rp ? '' : (/^@|\s/.test(rp) ? rp : '@' + rp); })(get(r, 'recomendado_por')),
        urlMaps: get(r, 'url_maps'),
        web: get(r, 'web'),
        fechaAlta: parseDate(get(r, 'fecha_alta')),
        notaEn: get(r, 'nota_en'),
        quePedir: get(r, 'que_pedir'),
        quePedirEn: get(r, 'que_pedir_en'),
        probado: /^(si|s|x|yes|y|1|true|ok)$/.test(norm(get(r, 'probado'))),
        verificado: parseDate(get(r, 'verificado')),
        reserva: bookingKey(get(r, 'reserva')),
        foto: /^https?:\/\/|^fotos\//i.test(get(r, 'foto')) ? get(r, 'foto') : '',
        pendiente: pendiente
      };
      if (rec.urlMaps && !/^https?:\/\//i.test(rec.urlMaps)) rec.urlMaps = '';
      if (rec.web && !/^https?:\/\//i.test(rec.web)) rec.web = /^[\w.-]+\.[a-z]{2,}/i.test(rec.web) ? 'https://' + rec.web : '';
      if (!rec.urlMaps) rec.urlMaps = mapsSearchUrl(rec);
      if (!rec.categorias.length) rec.categorias = deriveCategories(rec.tipoCocina, rec.nombre, rec.quePedir);
      var base = slug(nombre + ' ' + (rec.localidad || rec.provincia || coleccion)), id = base, n = 2;
      while (seen[id]) id = base + '-' + (n++);
      seen[id] = 1;
      rec.id = id;
      rec._name = norm(nombre);
      rec._text = textoBusqueda(rec);
      out.push(rec);
    });
    return { records: out, errors: errors, total: rows.length - 1, hidden: nHidden };
  }

  /* ---------- Búsqueda y filtros ---------- */
  // filters: { q, prov, coll, cats:[], prices:[], favs:Set|null, bbox:[w,s,e,n]|null, onlyNew:bool, newDays }
  function filterRecords(records, f) {
    f = f || {};
    var tokens = norm(f.q).split(' ').filter(Boolean);
    var now = Date.now(), newMs = (f.newDays || 45) * 864e5;
    var res = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i], score = 0;
      if (f.coll && r.coleccion !== f.coll) continue;
      if (f.prov && r.provCode !== f.prov) continue;
      if (f.cats && f.cats.length && !f.cats.some(function (c) { return r.categorias.indexOf(c) >= 0; })) continue;
      if (f.prices && f.prices.length && f.prices.indexOf(r.precio) < 0) continue;
      if (f.favs && !f.favs.has(r.id)) continue;
      if (f.onlyTried && !r.probado) continue;
      if (f.onlyNew && !(r.fechaAlta && now - r.fechaAlta.getTime() <= newMs)) continue;
      if (f.bbox && (r.lat == null || r.lng < f.bbox[0] || r.lng > f.bbox[2] || r.lat < f.bbox[1] || r.lat > f.bbox[3])) continue;
      if (tokens.length) {
        var ok = true;
        for (var t = 0; t < tokens.length; t++) {
          var tk = tokens[t], inName = r._name.indexOf(tk);
          if (inName === 0 || r._name.indexOf(' ' + tk) > 0) score += 10;
          else if (inName > 0) score += 6;
          else if (r._text.indexOf(tk) >= 0) score += 2;
          else { ok = false; break; }
        }
        if (!ok) continue;
        if (r._name === norm(f.q)) score += 20;
      }
      res.push({ r: r, s: score });
    }
    return res;
  }
  function isNew(r, days) { return !!(r.fechaAlta && Date.now() - r.fechaAlta.getTime() <= (days || 45) * 864e5); }

  function distanceKm(lat1, lng1, lat2, lng2) {
    var R = 6371, toR = Math.PI / 180;
    var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function fmtDistance(km) {
    if (km == null || !isFinite(km)) return '';
    if (km < 1) return Math.max(50, Math.round(km * 1000 / 50) * 50) + ' m';
    if (km < 10) return km.toFixed(1).replace('.', TB.lang === 'en' ? '.' : ',') + ' km';
    return Math.round(km) + ' km';
  }
  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, TB.lang === 'en' ? ',' : '.'); }

  TB.norm = norm; TB.slug = slug; TB.esc = esc;
  TB.parseCSV = parseCSV; TB.toCSV = toCSV; TB.parseCoords = parseCoords;
  TB.parseRestaurants = parseRestaurants; TB.filterRecords = filterRecords; TB.isNew = isNew;
  TB.distanceKm = distanceKm; TB.fmtDistance = fmtDistance; TB.fmtInt = fmtInt; TB.collectionKey = collectionKey;
  TB.mapsSearchUrl = mapsSearchUrl; TB.headerMap = headerMap; TB.parseDate = parseDate; TB.textoBusqueda = textoBusqueda; TB.findProvince = findProvince;
})(typeof window !== 'undefined' ? window : globalThis);
