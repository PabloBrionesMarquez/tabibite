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

  /* Enlace fijo de cada sitio: «nombre-y-pueblo--código». El código sale del identificador de Google Maps del enlace
     (cid, el 0x…:0x… de las fichas o el place_id), así que NO cambia aunque se corrija el nombre o el pueblo.
     El nombre va delante solo para que el enlace se lea; la web encuentra el sitio por el código.
     Sin enlace de Maps reconocible, el código sale del nombre y el pueblo (como antes). */
  function hexADec(h) {
    var d = [0];
    for (var i = 0; i < h.length; i++) {
      var c = parseInt(h.charAt(i), 16);
      for (var j = 0; j < d.length; j++) { var v = d[j] * 16 + c; d[j] = v % 10; c = Math.floor(v / 10); }
      while (c) { d.push(c % 10); c = Math.floor(c / 10); }
    }
    return d.reverse().join('').replace(/^0+(?=\d)/, '');
  }
  function claveMaps(u) {
    u = String(u || '');
    var m = u.match(/[?&]cid=(\d{1,25})/);
    if (m) return 'cid' + m[1].replace(/^0+(?=\d)/, '');
    m = u.match(/0x[0-9a-f]{1,16}:0x([0-9a-f]{1,16})/i);
    if (m) return 'cid' + hexADec(m[1].toLowerCase());
    m = u.match(/(?:place_id[=:]|query_place_id=|!1s)(ChI[A-Za-z0-9_-]{10,})/);
    if (m) return 'pid' + m[1];
    m = u.match(/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/([A-Za-z0-9_-]{4,})/);
    if (m) return 'url' + m[1];
    return '';
  }
  function fnv(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function codigoSitio(clave) { return ('00000' + fnv(clave).toString(36)).slice(-6) + ('0' + (fnv('tb' + clave) % 1296).toString(36)).slice(-2); }
  // rec: nombre, localidad, provincia, coleccion, urlMaps. vistos: ids ya dados en esta lista (para los repetidos)
  function idEstable(rec, vistos) {
    var base = slug(rec.nombre + ' ' + (rec.localidad || rec.provincia || rec.coleccion || ''));
    var clave = claveMaps(rec.urlMaps) || ('n' + norm(rec.nombre) + '|' + norm(rec.localidad || rec.provincia || rec.coleccion || ''));
    var cod = codigoSitio(clave), id = base + '--' + cod, n = 2;
    if (vistos) { while (vistos[id]) id = base + '--' + cod + (n++); vistos[id] = 1; }
    return id;
  }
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
    imprescindible: ['imprescindible', 'imprescindibles'],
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
  /* ---------- Nombres de fuera de España para la búsqueda ---------- */
  // Así «Nápoles», «Naples», «Toscana», «Cerdeña» o «Algarve» encuentran los sitios aunque la hoja diga «Napoli».
  // La región sale de las coordenadas: rejilla de celdas de 0,05° hecha con los pueblos de GeoNames (cities1000, CC BY 4.0).
  // Cada letra es una región y «-» es mar o fuera. Cada fila es una latitud y va comprimida: «12a» son doce celdas «a».
  var REJILLA = {
    it: { x0: 6.6, y0: 35.45, p: 0.05, c: 240, f: ["115-10h115-","115-10h115-","116-9h115-","117-7h116-","119-3h118-","","","","","","","","","","","","","","","","","168-5h67-","159-16h65-","107-3h47-18h65-","104-8h43-20h65-","103-10h42-20h65-","102-11h40-22h65-","102-11h39-23h65-","102-11h39-24h64-","103-9h38-27h63-","104-6h34-34h62-","141-37h62-","140-38h62-","136-42h62-","134-44h62-","133-44h63-","131-46h63-","131-46h63-","126-50h64-","120-55h65-","118-57h65-","117-59h64-","115-61h64-","114-62h64-","113-64h63-","113-64h63-","112-66h2-10f50-","111-68h14f47-","110-69h15f46-","110-69h16f45-","110-69h16f45-","111-69h15f45-","112-67h17f44-","115-65h17f43-","116-27h2-35h19f41-","118-24h16-22h21f39-","119-21h19-22h21f38-","120-5h3-8h27-18h22f37-","163-18h23f36-","161-11h3-6h23f36-","160-12h9-23f36-","160-12h9-23f36-","129-6h25-11h10-23f36-","128-8h24-11h9-24f36-","127-10h24-8h11-24f36-","127-10h25-5h14-24f4-2f29-","44-3j80-9h46-31f27-","40-9j79-8h47-31f26-","38-13j79-4h52-29f25-","34-18j134-29f25-","32-21j4-3j126-29f25-","30-23j2-7j123-30f25-","29-34j122-30f25-","29-34j122-30f25-","29-34j122-30f25-","30-33j122-30f25-","31-32j121-31f25-","32-32j120-31f25-","31-33j119-32f25-","31-33j118-33f25-","32-32j117-33f26-","33-31j117-32f27-","35-28j117-32f28-","36-28j116-30f24-2n4-","36-28j116-28f24-7n-","35-30j115-27f21-12n","35-30j114-26f22-13n","35-31j109-d3-25f22-14n","34-33j105-7d26f20-15n","34-33j103-9d2r7f6r11f20-15n","34-33j102-11d3r5f7r10f19-16n","34-32j101-14d15r9f18-17n","35-31j99-17d14r7f3r17-17n","35-30j99-18d15rfrf7r16-17n","34-30j99-20d24r8-n-23n","34-31j97-22d23r5-28n","33-33j96-21d23r2n2-30n","33-33j96-20d23r35n","33-34j84-3d9-19d22r35n-","31-35j83-7d7-18d23r34n2-","30-36j82-32d24r32n4-","30-37j78-2d-31d24r31n6-","30-38j74-36d24r31n7-","30-38j67-3g3-37d24r30n8-","31-36j66-7g-37d24r30n8-","31-36j59-2g4-9g35d19r2n5r30n8-","31-35j58-7g-9g34d20r36n9-","29-37j57-8g-9g35d18r31n-3n11-","28-37j57-19g-34d15r32n17-","28-37j57-10g-7g3-36d10r31n20-","28-37j58-9g10-38d8r31n21-","28-9j-27j58-8g11-37d10r29n22-","29-7j4-25j60-7g4-6g35d3n8r29n23-","31-3j9-21j62-16g31d9n5r29n24-","46-17j62-18g29d41n27-","47-16j61-20g29d39n28-","47-15j60-23g28d34n33-","48-12j58-28g24d34n36-","49-9j58-30g23d32n39-","115-31g3ds7d6s6d30n41-","115-32g3s4d14s28n44-","113-35g19s27n46-","111-37g19s25n48-","110-38g19s26n47-","108-39g22s25n46-","108-38g3l21s24n46-","108-29g3l3g8l6sl12s25n45-","106-30g16l5s2l11s26n44-","104-32g16l3s5l10s26n44-","102-33g27l9s25n44-","100-33g29l10s24n44-","100-29gl2g32l9s21n46-","99-30g36l7s-19n48-","99-31g36l5s2-10n5-n51-","99-36g32l7-9n57-","83-6i2-2i4-38g31l8-8n58-","82-13i37g33l11-5n59-","81-14i37g30l78-","81-15i35g30l79-","82-15i20g3q11g30l79-","82-16i19g5q9g28l81-","84-16i13g9q10g26l82-","71-6i8-16i12g13q6glg22l84-","69-10i4-20i10g16q7g19l85-","68-12i-22i4gqg2qg18q6g18l86-","67-36i4g24q3g3m16l87-","67-36i3g26q5m15l88-","67-39i26q10m10l88-","64-2i-40i23q15m6l89-","61-46i21q19m4l89-","61-8i-38i18q23ml90-","60-10i4-34i17q25m90-","60-10i4-32i19q25m90-","61-8i5-32i19q25m90-","61-7i7-31iq2i16q24m91-","64-2i8-35i16q23m92-","73-36i16q23m92-","72-38i15q23m92-","71-38i15q23m93-","71-38i10qm3q23m94-","70-41i8q27m94-","70-40i4q31m95-","69-43i2q31m95-","18-6o45-43i32m96-","16-12o41-44i30m97-","16-15o38-46i27m98-","14-19o36-37i8e26m100-","14-20o34-37i9e22m104-","14-21o29-2o-37i13e2m3e13m105-","14-22o25-6o35i21e10m107-","14-23o22-8o35i21e9m108-","15-23o19-11o19ie14i21e6m111-","14-10b16o16-13o17i2e14i21e4m113-","12-12b2o2b13o10-17o17i8e8i23em115-","7-22b12o8-17o12i4ei12e2i26e117-","5-24b14o4-19o12i44e118-","3-26b36o9i47e119-","3-28b31o10i47e121-","3-28b31o7i50e121-","3-29b29o3e3i52e121-","3-30b25o61e121-","3-34b22o59e122-","4-36b3o3b13o59e122-","4-42b3o4bo64e122-","4-48b66e122-","5-47b3a62e2c121-","-51b3a62e4c119-","49b7a60e5c119-","49b5a46ec15e6c118-","48b6a24e3a4e2a9e6c8ec3e8c118-","47b8a19e7a2e13a11cece11c119-","41b3a2b10a17e8ae11a27c120-","41b15a5e4a3e23a27c122-","40b27ae21a29c122-","39b49a30c122-","39b48a32c121-","3-35b46a35c121-","4-35ba3b39a40c118-","6-37b39a42c116-","8-37b37a45c16-3p94-","6-4t33b38a50c9-9p91-","5-8t2bt26b39a51cp-16p90-","4-13t3b4t18b39a50c19p90-","3-24t14b40a49c20p90-","2-24t15b41a47c21p90-","2-25t13b43a2c6k38c20p91-","3-23t13b45a2c6k36c21p91-","3-23t14b39a2k4a7k29cp5c21p92-","3-22t15b38a15k26c28p93-","4-21t15b37a15k2c2k21c28p95-","7-t-14t18b37a23k15c29p95-","13-10t19b36a24k15c28p95-","23-19b37a23k15c27p96-","25-16b38a27k12c27p95-","27-14b39a28k10c27p95-","27-14b5a-33a26k9cpc28p95-","28-14b2a6-30a24k11c29p96-","28-13b9-30a23k13c27p97-","30-11b9-29a24k14c26p97-","32-9b9-12a-16a26k13c26p96-","32-9b10-10a5-14a25k14c25p96-","34-5b13-7a7-12a29k16c21p96-","54-3a9-9a33k15c21p96-","67-7a35k3c3k7c21p97-","68-5a44k5c19p99-","73-46k3c5p113-","74-45k121-","74-45k121-","74-9k-33k123-","75-8k4-29k124-","77-4k7-27k125-","92-23k125-","94-7k2-12k125-"] },
    pt: { x0: -9.55, y0: 36.9, p: 0.05, c: 68, f: ["5-39A24-","5-42A21-","5-43A20-","5-44A19-","6-43A19-","6-44A18-","7-43A18-","8-41A19-","8-41A19-","8-20A6B14A20-","8-7A4B7A10B12A20-","9-3A9B3A13B12A19-","10-29B9A20-","9-31B8A20-","9-33B5A21-","8-35B3A22-","8-36B24-","8-36B24-","7-38B23-","7-39B3-5B14-","7-39B-9B12-","7-50B11-","7-51B10-","7-51B10-","8-50B10-","8-50B10-","5-53B10-","4-53B11-","3-53B12-","2-53B13-","2-24z25B17-","25z26B17-","21z29B18-","18z31B19-","17z33B18-","17z35B16-","18z35B15-","19z35B14-","22z33B13-","24z32B12-","24z32B12-","24z33B11-","23z34B11-","23z34B11-","23z33B12-","24z31B13-","24z30B14-","26z26B16-","28z24B16-","30z22B16-","30z21B17-","30z21B17-","32z18B18-","35z14B19-","3-32z12B21-","3-33z3B10z19-","3-48z17-","4-48z16-","5-48z15-","5-48z15-","6-47z15-","6-47z15-","7-47z14-","7-47z14-","7-48z13-","6-49z13-","7-48z13-","7-49z12-","8-48z12-","9-47z12-","9-47z12-","9-46z13-","10-45z13-","9-45z14-","9-47z12-","10-46z12-","10-47z11-","11-47z10-","12-46z10-","12-47z9-","12-48z8-","11-50z7-","11-51z6-","11-51z6-","10-52z6-","10-52z6-","10-53z5-","9-59z","9-59z","8-60z","8-60z","8-60z","8-60z","8-60z","7-61z","7-61z","7-61z","7-58z3-","7-57z4-","7-56z5-","8-54z6-","8-53z7-","10-30z6-14z8-","10-28z10-6z-2z11-","11-23z34-","12-22z34-"] }
  };
  var REGION_IT = { a: 'lombardia lombardy', b: 'piemonte piamonte piedmont', c: 'veneto', d: 'campania', e: 'emilia romagna emilia romana',
    f: 'calabria', g: 'lazio lacio latium', h: 'sicilia sicily', i: 'toscana tuscany', j: 'cerdena sardegna sardinia',
    k: 'trentino alto adige sudtirol', l: 'abruzzo abruzos', m: 'marche marcas', n: 'puglia apulia pulla', o: 'liguria',
    p: 'friuli venezia giulia venecia julia', q: 'umbria', r: 'basilicata', s: 'molise', t: 'valle d aosta valle de aosta aosta valley' };
  var REGION_PT = { A: 'algarve', B: 'alentejo' };
  var ISLAS_PT = [[-17.4, 32.3, -16.2, 33.2, 'madeira madera'], [-31.6, 36.8, -24.6, 40.0, 'azores acores']];
  // Nombres de una misma ciudad (en su idioma, en español y en inglés): cualquiera encuentra a los demás
  var CIUDADES = [["napoli", "napoles", "naples"], ["firenze", "florencia", "florence"], ["venezia", "venecia", "venice"], ["milano", "milan"], ["torino", "turin"], ["genova", "genoa"], ["roma", "rome"], ["padova", "padua"], ["mantova", "mantua"], ["bologna", "bolonia"], ["siracusa", "syracuse"], ["pompei", "pompeya", "pompeii"], ["taranto", "tarento"], ["porto", "oporto"], ["lisboa", "lisbon"], ["braganca", "braganza"], ["londres", "london"], ["nueva york", "new york", "nyc"], ["tokio", "tokyo"], ["salzburgo", "salzburg"], ["burdeos", "bordeaux"], ["san juan de luz", "saint jean de luz"], ["la valeta", "valletta"], ["nueva orleans", "new orleans"], ["munich", "munchen"], ["viena", "wien", "vienna"], ["praga", "praha", "prague"], ["bruselas", "brussels", "bruxelles"], ["atenas", "athens"], ["estambul", "istanbul"], ["copenhague", "copenhagen", "kobenhavn"], ["estocolmo", "stockholm"], ["ginebra", "geneve", "geneva"], ["marsella", "marseille"]];
  // Zonas conocidas: pueblos que la gente busca por el nombre de la zona
  var ZONAS = [[["amalfi", "positano", "ravello", "praiano", "maiori", "minori", "atrani", "cetara", "furore", "conca dei marini", "vietri sul mare"], "costa amalfitana amalfi coast"], [["monterosso al mare", "monterosso", "vernazza", "corniglia", "manarola", "riomaggiore"], "cinque terre"], [["como", "bellagio", "varenna", "menaggio", "cernobbio", "tremezzo", "lenno"], "lago de como lago di como lake como"], [["murano", "burano", "torcello", "mazzorbo", "lido di venezia"], "venecia venezia venice"], [["capri", "anacapri"], "capri"]];
  var ALIAS_LOC = null;
  function aliasLoc() {
    if (ALIAS_LOC) return ALIAS_LOC;
    var a = {}, poner = function (k, v) { a[k] = a[k] ? a[k] + ' ' + v : v; };
    CIUDADES.forEach(function (g) { g.forEach(function (n) { poner(n, g.join(' ')); }); });
    ZONAS.forEach(function (z) { z[0].forEach(function (p) { poner(p, z[1]); }); });
    return (ALIAS_LOC = a);
  }
  var FILAS_REJILLA = {};
  function celdaRejilla(k, lat, lng) {
    var g = REJILLA[k];
    if (!g || lat == null || lng == null || !isFinite(lat) || !isFinite(lng)) return '';
    var i = Math.floor((lat - g.y0) / g.p), j = Math.floor((lng - g.x0) / g.p);
    if (i < 0 || i >= g.f.length || j < 0 || j >= g.c) return '';
    var fila = FILAS_REJILLA[k + i];
    if (fila == null) {
      var enc = g.f[i] || '', n = '', partes = [];
      for (var c = 0; c < enc.length; c++) {
        var ch = enc.charAt(c);
        if (ch >= '0' && ch <= '9') n += ch; else { partes.push(new Array((n ? +n : 1) + 1).join(ch)); n = ''; }
      }
      fila = FILAS_REJILLA[k + i] = partes.join('');
    }
    var x = fila.charAt(j);
    return x === '-' ? '' : x;
  }
  // Palabras de más para buscar: otros nombres de la ciudad, de su zona y de su región. Solo para sitios de fuera de España.
  function aliasBusqueda(rec) {
    var k = rec.coleccion || 'espana';
    if ((k === 'espana' || k === 'carretera') && rec.provCode) return '';
    var out = [], loc = norm(rec.localidad), a = aliasLoc();
    var lat = rec.lat === '' || rec.lat == null ? null : +rec.lat, lng = rec.lng === '' || rec.lng == null ? null : +rec.lng;
    if (loc && a[loc]) out.push(a[loc]);
    if (k === 'italia') { var r = celdaRejilla('it', lat, lng); if (r && REGION_IT[r]) out.push(REGION_IT[r]); }
    if (k === 'portugal' && lat != null && lng != null) {
      var isla = ISLAS_PT.filter(function (b) { return lng >= b[0] && lat >= b[1] && lng <= b[2] && lat <= b[3]; })[0];
      if (isla) out.push(isla[4]);
      else { var p = celdaRejilla('pt', lat, lng); if (p && REGION_PT[p]) out.push(REGION_PT[p]); }
    }
    return out.join(' ');
  }

  // Texto en el que se busca (nombre aparte). Lo usan la lectura del CSV y los datos que llegan del portero.
  var provByCodeMap = null;
  function textoBusqueda(rec) {
    if (!provByCodeMap) { provByCodeMap = {}; (TB.PROVINCES || []).forEach(function (p) { provByCodeMap[p.code] = p; }); }
    var prov = rec.provCode ? provByCodeMap[rec.provCode] : null, coll = COLLECTIONS[rec.coleccion] || COLLECTIONS.espana;
    return norm([rec.localidad, rec.zona, rec.provincia, prov ? prov.official + ' ' + (prov.alt || []).join(' ') : '', coll.label, coll.en,
      (rec.categorias || []).join(' '), rec.recomendadoPor, rec.quePedir, rec.quePedirEn, rec.tipoCocina, aliasBusqueda(rec)].join(' '));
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
        // Imprescindible: cualquier marca («sí», «x», «1»…) menos «no»
        imprescindible: (function (v) { return !!v && !/^(no|n|0|false)$/.test(v); })(norm(get(r, 'imprescindible'))),
        verificado: parseDate(get(r, 'verificado')),
        reserva: bookingKey(get(r, 'reserva')),
        foto: /^https?:\/\/|^fotos\//i.test(get(r, 'foto')) ? get(r, 'foto') : '',
        pendiente: pendiente
      };
      if (rec.urlMaps && !/^https?:\/\//i.test(rec.urlMaps)) rec.urlMaps = '';
      if (rec.web && !/^https?:\/\//i.test(rec.web)) rec.web = /^[\w.-]+\.[a-z]{2,}/i.test(rec.web) ? 'https://' + rec.web : '';
      if (!rec.urlMaps) rec.urlMaps = mapsSearchUrl(rec);
      if (!rec.categorias.length) rec.categorias = deriveCategories(rec.tipoCocina, rec.nombre, rec.quePedir);
      rec.id = idEstable(rec, seen);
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
      if (f.onlyImp && !r.imprescindible) continue;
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

  TB.norm = norm; TB.slug = slug; TB.esc = esc; TB.idEstable = idEstable; TB.claveMaps = claveMaps;
  TB.parseCSV = parseCSV; TB.toCSV = toCSV; TB.parseCoords = parseCoords;
  TB.parseRestaurants = parseRestaurants; TB.filterRecords = filterRecords; TB.isNew = isNew;
  TB.distanceKm = distanceKm; TB.fmtDistance = fmtDistance; TB.fmtInt = fmtInt; TB.collectionKey = collectionKey;
  TB.mapsSearchUrl = mapsSearchUrl; TB.headerMap = headerMap; TB.parseDate = parseDate; TB.textoBusqueda = textoBusqueda; TB.aliasBusqueda = aliasBusqueda; TB.findProvince = findProvince;
})(typeof window !== 'undefined' ? window : globalThis);
