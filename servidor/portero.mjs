/* ============================================================
   PORTERO · Parte 2 de 2: va en Cloudflare (Workers → tu portero → Editar código → pega todo → Desplegar)

   Variables que tienes que poner en Cloudflare (Ajustes → Variables y secretos):
   - HOJA_URL    (texto)   la dirección de tu hoja publicada como aplicación web (termina en /exec)
   - HOJA_CLAVE  (secreto) la clave que te da el menú "Guía → Crear clave del portero"
   - ORIGENES    (texto)   las direcciones de tu web separadas por comas, p. ej.
                           https://mi-guia.pages.dev,https://www.miguia.es
   Opcionales: LIM_PROVINCIAS (por defecto 30 por hora), LIM_BUSCAR (300), LIM_FICHAS (300), LIM_AVISOS (8)

   COPIA EN CLOUDFLARE (recomendado, 5 minutos):
   - Crea un almacén KV (Almacenamiento y bases de datos → KV → Crear) y vincúlalo a este portero
     con el nombre LISTA (Ajustes → Vinculaciones → Añadir → Espacio de nombres KV).
   - Añade una tarea programada cada 10 minutos (Ajustes → Desencadenadores → Cron: cada 10 minutos).
   Con eso, el portero copia tu hoja cada 10 minutos y los visitantes leen esa copia: Google no
   recibe visitas de nadie más, y si la hoja falla o se vacía por error, la web sigue con la última copia buena
   (una copia con menos de la mitad de sitios que la anterior no se publica).
   Sin el almacén LISTA, el portero funciona como antes: pide la lista a la hoja cada 10 minutos.
   Para ver cómo va: abre la dirección del portero seguida de /estado.

   Qué hace: guarda la clave, pide la lista a la hoja de vez en cuando y la reparte en trozos pequeños
   (una provincia, 60 resultados o una ficha) solo a tu web, con un límite por visitante.
   Nunca entrega la lista entera.
   También recoge los avisos del formulario de la web (ha cerrado, sigue abierto, sugerencia…) y se los pasa a tu hoja,
   que los guarda en la pestaña "Avisos" y te manda un email.
   ============================================================ */

var window = globalThis;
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

/* TabiBite — datos por partes.
   Lo usan tres sitios con el mismo código:
   - la hoja de Google (Apps Script): prepara la lista y la guarda en un formato propio;
   - el portero (Cloudflare): reparte trozos pequeños (una provincia, 60 resultados, una ficha), nunca la lista entera;
   - la web en modo local (vista previa sin portero): hace lo mismo dentro del navegador.
   Formato: secciones separadas por \x1e; nombre y contenido separados por \x1d. El JSON va sin escapar dentro,
   así el portero no tiene que leer la lista entera para servir una provincia (cabe en el plan gratuito). */
(function (root) {
  'use strict';
  var TB = root.TB = root.TB || {};
  var SEC = '\x1e', NOM = '\x1d', CAMPO = '\x1f';
  var MAX = 60;

  /* ---------- Varias pestañas → una tabla ---------- */
  // Pestañas que nunca se publican: Plus, pendientes, notas internas…
  var PRIVADAS = /^(plus|premium|de pago|quiero ir|pendientes|cambios|instrucciones|config|borrador|plantilla|leeme|notas|privad|avisos)/;
  function esPrivada(nombre) { return PRIVADAS.test(TB.norm(nombre)); }

  // tabs: [{ nombre: 'Madrid', valores: [[cabecera...], [fila...]] }]
  // Si la pestaña se llama como una provincia (o Portugal, Italia, Paradas de carretera) y la fila no dice
  // provincia o lista, se toma del nombre de la pestaña. Así vale tanto una pestaña por provincia como una sola.
  function unirPestanas(tabs) {
    var claves = ['nombre', 'coleccion', 'provincia'], filas = [], omitidas = [], resenas = [], recomendados = [];
    tabs.forEach(function (tab) {
      // La pestaña «Cambios · quién lo recomendó»: solo las filas con la casilla marcada
      if (ES_RECOMENDADOS.test(TB.norm(tab.nombre))) { recomendados = recomendados.concat(leerRecomendados(tab.valores)); omitidas.push(tab.nombre); return; }
      // La pestaña de reseñas no es una lista: de ella solo salen las reseñas con la casilla marcada
      if (ES_RESENAS.test(TB.norm(tab.nombre))) { resenas = resenas.concat(leerResenas(tab.valores)); omitidas.push(tab.nombre); return; }
      if (esPrivada(tab.nombre)) { omitidas.push(tab.nombre); return; }
      var vals = (tab.valores || []).filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
      if (vals.length < 2) return;
      var h = TB.headerMap(vals[0]);
      if (h.nombre == null) { omitidas.push(tab.nombre); return; }
      Object.keys(h).forEach(function (k) { if (claves.indexOf(k) < 0) claves.push(k); });
      var n = TB.norm(tab.nombre), prov = TB.findProvince(tab.nombre);
      var coll = /carretera|parada|portugal|italia|italy/.test(n) ? tab.nombre : '';
      vals.slice(1).forEach(function (r) {
        var o = {};
        Object.keys(h).forEach(function (k) { o[k] = r[h[k]]; });
        if (!String(o.provincia || '').trim() && prov && !coll) o.provincia = prov.name;
        if (!String(o.coleccion || '').trim() && coll) o.coleccion = coll;
        filas.push(o);
      });
    });
    var out = [claves.map(function (k) { return k.replace(/_/g, ' '); })];
    filas.forEach(function (o) { out.push(claves.map(function (k) { return o[k] == null ? '' : String(o[k]); })); });
    return { filas: out, omitidas: omitidas, resenas: resenas, recomendados: recomendados };
  }

  /* ---------- Reseñas de Pablo en X ---------- */
  // Pestaña «Cambios · reseñas»: casilla ¿Publicar?, Sitio, Provincia, Lista, Tuit (enlace), Fecha y Texto en la web.
  var ES_RESENAS = /rese[nñ]as?\b/;
  var URL_TUIT = /^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d{5,25}$/;
  function textoResena(t) {
    t = String(t == null ? '' : t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return t.length > 700 ? t.slice(0, 699).replace(/\s+\S*$/, '') + '…' : t;
  }
  function leerResenas(valores) {
    var vals = valores || [], out = [];
    if (vals.length < 2) return out;
    var col = {}, quien = {
      publicar: /publicar/, sitio: /^(sitio|nombre)$/, provincia: /^provincia$/, lista: /^lista$/,
      pueblo: /^(pueblo|localidad)$/, tuit: /^(tuit|tweet|enlace)/, fecha: /^fecha$/, web: /texto en la web/, texto: /^texto/ };
    vals[0].forEach(function (h, i) {
      var n = TB.norm(h);
      Object.keys(quien).forEach(function (k) { if (col[k] == null && quien[k].test(n)) col[k] = i; });
    });
    if (col.publicar == null || col.sitio == null || col.tuit == null) return out;
    var c = function (r, k) { return col[k] == null ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim(); };
    vals.slice(1).forEach(function (r) {
      if (!/^(true|verdadero|si|x|1|yes|ok)$/.test(TB.norm(c(r, 'publicar')))) return;
      var u = c(r, 'tuit').replace(/\?.*$/, ''), t = textoResena(c(r, 'web') || c(r, 'texto'));
      if (!c(r, 'sitio') || !URL_TUIT.test(u) || !t) return;
      var f = TB.parseDate(c(r, 'fecha').replace(/^'/, ''));
      out.push({ nombre: c(r, 'sitio'), provincia: c(r, 'provincia'), pueblo: c(r, 'pueblo'), lista: c(r, 'lista'), u: u, t: t, f: f ? iso(f) : '' });
    });
    return out;
  }
  // Une las reseñas marcadas a sus sitios (mismo nombre y provincia). Si hay dos sitios con el mismo nombre en la provincia,
  // gana el que no está pendiente y luego el del mismo pueblo. Un sitio con reseña cuenta como probado.
  function ponerResenas(records, resenas) {
    var clave = function (nombre, code) { return TB.norm(nombre) + '|' + (code || ''); };
    var porClave = {}, puestas = 0, sinSitio = [];
    (records || []).forEach(function (r) { var k = clave(r.nombre, r.provCode); (porClave[k] = porClave[k] || []).push(r); });
    (resenas || []).forEach(function (x) {
      var p = x.provincia ? TB.findProvince(x.provincia) : null, cands = porClave[clave(x.nombre, p ? p.code : '')];
      if (!cands) { sinSitio.push(x.nombre); return; }
      var pueblo = TB.norm(x.pueblo), mejor = null, nota = -1;
      cands.forEach(function (r) {
        var n = (r.pendiente ? 0 : 2) + (pueblo && TB.norm(r.localidad) === pueblo ? 1 : 0) - (r.resena ? 4 : 0);
        if (n > nota) { nota = n; mejor = r; }
      });
      if (mejor.resena) return;   // ese sitio ya tiene su reseña (la primera marcada)
      mejor.resena = { t: x.t, u: x.u, f: x.f };
      mejor.probado = true; puestas++;
    });
    return { puestas: puestas, sinSitio: sinSitio };
  }
  /* ---------- Quién recomendó cada sitio ---------- */
  // Pestaña «Cambios · quién lo recomendó»: casilla, Sitio, Provincia y «Recomendado por» (@cuentas separadas por comas)
  var ES_RECOMENDADOS = /recomend/;
  function leerRecomendados(valores) {
    var vals = valores || [], out = [];
    if (vals.length < 2) return out;
    var col = {}, quien = { publicar: /publicar|poner en la web/, sitio: /^(sitio|nombre)$/, provincia: /^provincia$/, quien: /^recomendado por$/ };
    vals[0].forEach(function (h, i) { var n = TB.norm(h); Object.keys(quien).forEach(function (k) { if (col[k] == null && quien[k].test(n)) col[k] = i; }); });
    if (col.publicar == null || col.sitio == null || col.quien == null) return out;
    var c = function (r, k) { return col[k] == null ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim(); };
    vals.slice(1).forEach(function (r) {
      if (!/^(true|verdadero|si|x|1|yes|ok)$/.test(TB.norm(c(r, 'publicar')))) return;
      var cuentas = (c(r, 'quien').match(/@?[A-Za-z0-9_]{1,15}/g) || []).map(function (h) { return '@' + h.replace(/^@/, ''); });
      if (!c(r, 'sitio') || !cuentas.length) return;
      out.push({ nombre: c(r, 'sitio'), provincia: c(r, 'provincia'), quien: cuentas.slice(0, 3).join(', ') });
    });
    return out;
  }
  // Pone «Recomendado por» a los sitios marcados (si la columna recomendado_por de Lista ya dice algo, manda Lista)
  function ponerRecomendados(records, recs) {
    var clave = function (nombre, code) { return TB.norm(nombre) + '|' + (code || ''); };
    var porClave = {}, puestos = 0, sinSitio = [];
    (records || []).forEach(function (r) { var k = clave(r.nombre, r.provCode); (porClave[k] = porClave[k] || []).push(r); });
    (recs || []).forEach(function (x) {
      var p = x.provincia ? TB.findProvince(x.provincia) : null, cands = porClave[clave(x.nombre, p ? p.code : '')];
      if (!cands) { sinSitio.push(x.nombre); return; }
      var r = cands.filter(function (y) { return !y.pendiente; })[0] || cands[0];
      if (r.recomendadoPor) return;
      r.recomendadoPor = x.quien; puestos++;
    });
    return { puestos: puestos, sinSitio: sinSitio };
  }
  // Lo que llega a la web: solo si tiene texto y un enlace a un tuit
  function resenaValida(o) {
    if (!o || typeof o !== 'object' || !URL_TUIT.test(String(o.u || '')) || !o.t) return null;
    return { t: textoResena(o.t), u: String(o.u), f: /^\d{4}-\d{2}-\d{2}$/.test(o.f || '') ? o.f : '' };
  }

  /* ---------- Preparar ---------- */
  function iso(d) { return d instanceof Date && !isNaN(d) ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : (d || ''); }
  function dias(d) { return d instanceof Date && !isNaN(d) ? Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) : 0; }
  var FICHA = ['id', 'nombre', 'coleccion', 'provincia', 'provCode', 'localidad', 'zona', 'lat', 'lng', 'tipoCocina', 'direccion', 'categorias',
    'precio', 'nota', 'recomendadoPor', 'urlMaps', 'web', 'fechaAlta', 'notaEn', 'quePedir', 'quePedirEn', 'probado', 'verificado', 'reserva', 'foto', 'pendiente', 'imprescindible', 'resena'];
  var TARJETA = ['id', 'nombre', 'coleccion', 'provincia', 'provCode', 'localidad', 'zona', 'lat', 'lng', 'tipoCocina', 'categorias',
    'precio', 'probado', 'fechaAlta', 'urlMaps', 'quePedir', 'pendiente', 'imprescindible'];
  function pick(r, keys) {
    var o = {};
    keys.forEach(function (k) {
      var v = r[k];
      if (k === 'fechaAlta' || k === 'verificado') v = iso(v);
      if (v === '' || v == null || v === false || v === 0 || (Array.isArray(v) && !v.length)) return;
      o[k] = v;
    });
    return o;
  }
  // Orden del día: cada sitio tiene una huella fija; se mezcla con el número de día para que la lista rote cada día.
  function huella(id) { var h = 2166136261; for (var i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function diaNum(dia) { return Math.floor((dia ? Date.parse(dia + 'T00:00:00Z') : Date.now()) / 864e5); }
  function rotar(h, dn) { var x = (h ^ Math.imul(dn + 1, 2654435761)) >>> 0; x = Math.imul(x ^ (x >>> 15), 2246822507) >>> 0; return (x ^ (x >>> 13)) >>> 0; }
  function limpio(s) { return String(s).replace(/[\x1d\x1e\x1f\n\r]/g, ' '); }
  // Los confirmados van antes que los pendientes (+64 supera a todo lo demás junto); después, los imprescindibles (+32)
  function riqueza(r, nuevo) { return (r.pendiente ? 0 : 64) + (r.imprescindible ? 32 : 0) + (r.probado ? 8 : 0) + (nuevo ? 4 : 0) + (r.quePedir ? 2 : 0) + (r.tipoCocina || r.categorias.length ? 1 : 0); }

  // records: salida de TB.parseRestaurants. Devuelve el texto que guarda la hoja y lee el portero.
  function preparar(records, opts) {
    opts = opts || {};
    var now = opts.now || Date.now(), newMs = (opts.newDays || 45) * 864e5;
    var res = { v: 1, gen: new Date(now).toISOString(), total: records.length, personas: 0, nprovs: 0,
      colls: {}, provs: {}, cats: {}, precios: {}, probados: 0, nuevos: 0, imprescindibles: 0 };
    var personas = {}, porProv = {}, cortos = [], largos = [];
    records.forEach(function (r) {
      var k = r.provCode || '_';
      var nuevo = !!(r.fechaAlta && now - r.fechaAlta.getTime() <= newMs);
      (porProv[k] = porProv[k] || []).push(pick(r, FICHA));
      var p = res.provs[k] = res.provs[k] || { n: 0, cats: {}, precios: {}, probados: 0, nuevos: 0, imprescindibles: 0 };
      p.n++;
      res.colls[r.coleccion] = (res.colls[r.coleccion] || 0) + 1;
      r.categorias.forEach(function (c) { p.cats[c] = (p.cats[c] || 0) + 1; res.cats[c] = (res.cats[c] || 0) + 1; });
      if (r.precio) { p.precios[r.precio] = (p.precios[r.precio] || 0) + 1; res.precios[r.precio] = (res.precios[r.precio] || 0) + 1; }
      if (r.probado) { p.probados++; res.probados++; }
      if (r.imprescindible) { p.imprescindibles++; res.imprescindibles++; }
      if (nuevo) { p.nuevos++; res.nuevos++; }
      if (r.recomendadoPor) personas[TB.norm(r.recomendadoPor)] = 1;
      // Cortos: 0 id · 1 prov · 2 lat · 3 lng · 4 precio · 5 probado · 6 días alta · 7 riqueza · 8 huella · 9 lista · 10 cocinas · 11 imprescindible
      cortos.push([r.id, k, r.lat == null ? '' : r.lat, r.lng == null ? '' : r.lng, r.precio || 0, r.probado ? 1 : 0, dias(r.fechaAlta),
        riqueza(r, nuevo), huella(r.id), r.coleccion, limpio(r.categorias.join('|')), r.imprescindible ? 1 : ''].join(CAMPO));
      // Largos (misma posición): 0 nombre · 1 texto · 2 tarjeta
      largos.push([limpio(r._name), limpio(r._text), JSON.stringify(pick(r, TARJETA))].join(CAMPO));
    });
    if (opts.extra) Object.keys(opts.extra).forEach(function (k) { res[k] = opts.extra[k]; });
    res.personas = Object.keys(personas).length;
    res.nprovs = Object.keys(res.provs).filter(function (k) { return k !== '_'; }).length;
    var secs = ['TB1' + NOM + JSON.stringify(res)];
    Object.keys(porProv).forEach(function (k) { secs.push('p' + k + NOM + JSON.stringify(porProv[k])); });
    secs.push('c' + NOM + cortos.join('\n'));
    secs.push('i' + NOM + largos.join('\n'));
    return secs.join(SEC);
  }

  /* ---------- Motor: lo que responde el portero ---------- */

  function km(lat1, lng1, lat2, lng2) {
    var R = 6371, toR = Math.PI / 180, dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function Motor(texto) {
    var secs = {};
    String(texto || '').split(SEC).forEach(function (s) { var i = s.indexOf(NOM); if (i > 0) secs[s.slice(0, i)] = s.slice(i + 1); });
    if (!secs.TB1) throw new Error('Formato de datos no reconocido');
    this.secs = secs;
    this.resumen = JSON.parse(secs.TB1);
    this.cortos = null; this.largos = null; this.porId = null; this.fichas = {};
  }
  // Los campos cortos (filtros, distancias, orden) se leen de una sección pequeña; los textos largos solo cuando hacen falta.
  Motor.prototype._c = function () {
    if (!this.cortos) { var t = this.secs.c || ''; this.cortos = t ? t.split('\n').map(function (l) { return l.split(CAMPO); }) : []; }
    return this.cortos;
  };
  Motor.prototype._l = function () {
    if (!this.largos) {
      var t = this.secs.i || '';
      this.largos = t ? t.split('\n') : [];
      this._otrosNombres();
    }
    return this.largos;
  };
  // Otros nombres de los sitios de fuera de España (Nápoles, Toscana, Algarve…). Se añaden aquí porque la hoja
  // puede tener un script anterior que no los pone; si ya vienen, no se repiten.
  Motor.prototype._otrosNombres = function () {
    if (!TB.aliasBusqueda) return;
    var C = this._c(), L = this.largos;
    for (var i = 0; i < L.length; i++) {
      var c = C[i];
      if (!c || ((c[9] === 'espana' || c[9] === 'carretera') && c[1] !== '_')) continue;
      var f = L[i].split(CAMPO), extra;
      try { extra = TB.aliasBusqueda(JSON.parse(f[2])); } catch (e) { continue; }
      if (extra && (' ' + f[1] + ' ').indexOf(' ' + extra + ' ') < 0) { f[1] = (f[1] ? f[1] + ' ' : '') + extra; L[i] = f.join(CAMPO); }
    }
  };
  Motor.prototype._f = function (i) { return this._l()[i].split(CAMPO); };
  // Texto JSON de una provincia, tal cual (sin leerlo): '[{...},{...}]'
  Motor.prototype.provinciaTxt = function (code) { return this.secs['p' + code] || null; };
  Motor.prototype.provincia = function (code) {
    if (!this.fichas[code]) { var t = this.provinciaTxt(code); this.fichas[code] = t ? JSON.parse(t) : []; }
    return this.fichas[code];
  };
  // Lista especial entera (carretera, Portugal, Italia): como una provincia, con todos sus sitios
  Motor.prototype.coleccionTxt = function (k) {
    this.colTxt = this.colTxt || {};
    if (this.colTxt[k] != null) return this.colTxt[k];
    var C = this._c(), ids = {}, self = this, out = [];
    for (var i = 0; i < C.length; i++) if (C[i][9] === k) (ids[C[i][1]] = ids[C[i][1]] || {})[C[i][0]] = 1;
    Object.keys(ids).forEach(function (code) {
      self.provincia(code).forEach(function (f) { if (ids[code][f.id] && (f.coleccion || 'espana') === k) out.push(f); });
    });
    return (this.colTxt[k] = out.length ? JSON.stringify(out) : '');
  };
  Motor.prototype.coleccion = function (k) { var t = this.coleccionTxt(k); return t ? JSON.parse(t) : []; };
  // Un sitio por su enlace. Si el nombre cambió, vale el código del final («…--código»); los enlaces de antes
  // (sin código: «nombre-y-pueblo») también se encuentran. Devuelve la ficha con su enlace de ahora.
  Motor.prototype.sitio = function (id) {
    var C = this._c();
    if (!this.porId) {
      var m = this.porId = {}, cod = this.porCodigo = {}, bas = this.porBase = {};
      for (var k = 0; k < C.length; k++) {
        var x = C[k][0], j = x.lastIndexOf('--'); m[x] = k;
        if (j > 0) { var c = x.slice(j + 2, j + 10), b = x.slice(0, j); if (cod[c] == null) cod[c] = k; if (bas[b] == null) bas[b] = k; }
      }
    }
    var i = this.porId[id];
    if (i == null && id.lastIndexOf('--') > 0) i = this.porCodigo[id.slice(id.lastIndexOf('--') + 2, id.lastIndexOf('--') + 10)];
    if (i == null && id.indexOf('--') < 0) i = this.porBase[id] != null ? this.porBase[id] : this.porBase[id.replace(/-\d+$/, '')];
    if (i == null) return null;
    var real = C[i][0], lista = this.provincia(C[i][1]);
    for (var q = 0; q < lista.length; q++) if (lista[q].id === real) return lista[q];
    return null;
  };
  // Filtros de la búsqueda (lista, provincia, precio, probados, nuevos, cocinas) sobre los campos cortos
  function filtro(p) {
    var cats = p.cats || [], precios = (p.precios || []).map(Number);
    var hoy = Math.floor(Date.now() / 864e5), diasNuevo = p.diasNuevo || 45;
    return function (r) {
      if (p.coll && r[9] !== p.coll) return false;
      if (p.prov && r[1] !== p.prov) return false;
      if (precios.length && precios.indexOf(+r[4]) < 0) return false;
      if (p.probados && r[5] !== '1') return false;
      if (p.imp && r[11] !== '1') return false;
      if (p.nuevos && !(+r[6] && hoy - +r[6] <= diasNuevo)) return false;
      if (cats.length) { var rc = r[10].split('|'); for (var c = 0; c < cats.length; c++) if (rc.indexOf(cats[c]) >= 0) return true; return false; }
      return true;
    };
  }
  // p: { q, cats:[], precios:[], probados, nuevos, diasNuevo, coll, prov, lat, lng, orden: rel|near|az|new, n, dia, cerca }
  // Con p.cerca, si lo buscado es un pueblo o una ciudad, añade { lugar, cerca } (ver cercaDe).
  Motor.prototype.buscar = function (p) {
    p = p || {};
    var C = this._c(), self = this, tokens = TB.norm(p.q).split(' ').filter(Boolean), qn = TB.norm(p.q);
    var L = tokens.length ? this._l() : null, pasa = filtro(p);
    var conPos = p.lat !== '' && p.lng !== '' && p.lat != null && p.lng != null && isFinite(p.lat) && isFinite(p.lng);
    var dn = diaNum(p.dia);
    var orden = p.orden === 'near' && !conPos ? 'rel' : (p.orden || 'rel');
    var la = +p.lat, ln = +p.lng, cosLat = Math.cos(la * Math.PI / 180);
    var hits = [];
    for (var i = 0; i < C.length; i++) {
      var r = C[i], s = 0, nm = null;
      if (!pasa(r)) continue;
      if (tokens.length) {
        var line = L[i], bien = true;
        for (var t0 = 0; t0 < tokens.length; t0++) if (line.indexOf(tokens[t0]) < 0) { bien = false; break; }
        if (!bien) continue;
        var cut1 = line.indexOf(CAMPO), cut2 = line.indexOf(CAMPO, cut1 + 1), name = line.slice(0, cut1), text = line.slice(cut1 + 1, cut2);
        for (var t = 0; t < tokens.length; t++) {
          var tk = tokens[t], en = name.indexOf(tk);
          if (en === 0 || name.indexOf(' ' + tk) > 0) s += 10;
          else if (en > 0) s += 6;
          else if (text.indexOf(tk) >= 0) s += 2;
          else { bien = false; break; }
        }
        if (!bien) continue;
        if (name === qn) s += 20;
        nm = name;
      }
      // Para ordenar basta una distancia aproximada; la exacta se calcula solo para los que se devuelven
      var d2 = null;
      if (conPos && r[2] !== '') { var dy = +r[2] - la, dx = (+r[3] - ln) * cosLat; d2 = dy * dy + dx * dx; }
      hits.push({ i: i, s: s, d2: d2, k: +r[7], dd: +r[6], o: orden === 'rel' ? rotar(+r[8], dn) : 0, nm: nm });
    }
    var nombre = function (h) { if (h.nm == null) h.nm = self._f(h.i)[0]; return h.nm; };
    var byName = function (a, b) { var x = nombre(a), y = nombre(b); return x < y ? -1 : x > y ? 1 : 0; };
    var cmp = {
      near: function (a, b) { return (a.d2 == null) - (b.d2 == null) || a.d2 - b.d2; },
      az: byName,
      new: function (a, b) { return (b.dd - a.dd) || byName(a, b); },
      rel: function (a, b) { return (b.s - a.s) || (a.d2 != null && b.d2 != null ? a.d2 - b.d2 : 0) || (b.k - a.k) || (a.o - b.o); }
    }[orden];
    hits.sort(cmp);
    var n = Math.min(Math.max(1, (p.n | 0) || MAX), MAX);
    var res = {
      total: hits.length,
      items: hits.slice(0, n).map(function (h) {
        var o = JSON.parse(self._f(h.i)[2]);
        if (h.d2 != null) o.d = Math.round(km(la, ln, +C[h.i][2], +C[h.i][3]) * 1000) / 1000;
        return o;
      })
    };
    // Si ya hay una página entera de resultados, no hacen falta los de alrededor (pero sí saber si era un lugar)
    if (p.cerca && tokens.length) { var c = this.cercaDe(p, hits.length >= MAX); if (c.lugar) { res.lugar = c.lugar; if (c.cerca) res.cerca = c.cerca; } }
    return res;
  };

  /* ---------- «Cerca de…»: si lo buscado es un pueblo o una ciudad, los sitios de alrededor ---------- */
  // Listado de lugares (GeoNames, CC BY 4.0) que carga el servidor. Una línea por lugar:
  // nombre|otros nombres <tab> lat <tab> lng <tab> habitantes <tab> país <tab> «b» si es un barrio.
  var LUGARES = null, RADIO = 50, CERCA_N = 20, APOYO = 15;
  function cargarLugares(texto) {
    var E = [], porPalabra = {};
    String(texto || '').split('\n').forEach(function (l) {
      var p = l.split('\t'); if (p.length < 5 || !isFinite(+p[1]) || !isFinite(+p[2])) return;
      var nombres = p[0].split('|'), claves = nombres.map(TB.norm), i = E.length, vistas = {};
      E.push({ n: nombres, k: claves, lat: +p[1], lng: +p[2], pop: +p[3] || 0, cc: p[4], b: p[5] === 'b' });
      claves.forEach(function (k) { var w = k.split(' ')[0]; if (w && !vistas[w]) { vistas[w] = 1; (porPalabra[w] = porPalabra[w] || []).push(i); } });
    });
    LUGARES = E.length ? { E: E, w: porPalabra } : null;
    return E.length;
  }
  function mediana(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }
  var MENORES = { de: 1, del: 1, la: 1, las: 1, el: 1, los: 1, y: 1, i: 1, di: 1, da: 1, do: 1, dos: 1, das: 1, e: 1, en: 1, al: 1, sul: 1 };
  function titulo(q) {
    return String(q).trim().replace(/\s+/g, ' ').split(' ').map(function (w, i) {
      return i && MENORES[w.toLowerCase()] ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }
  // Sitios en los que aparecen todas las palabras (sin otros filtros)
  Motor.prototype._textoHits = function (tokens) {
    var L = this._l(), out = [];
    for (var i = 0; i < L.length; i++) {
      var line = L[i], ok = true;
      for (var t = 0; t < tokens.length; t++) if (line.indexOf(tokens[t]) < 0) { ok = false; break; }
      if (ok) out.push(i);
    }
    return out;
  };
  // Dónde está un sitio en palabras: [pueblo, zona, provincia y otros nombres (Nápoles, Toscana…), dirección].
  // La dirección cuenta menos: «Calle Ibiza» está en Madrid, pero «Ctra. de Trebujena» ayuda si no hay nada más.
  Motor.prototype._lugarTxt = function (i) {
    var lt = this._lt = this._lt || [];
    if (lt[i] == null) {
      var o = {}; try { o = JSON.parse(this._f(i)[2]); } catch (e) { /* tarjeta rota */ }
      var f = o.id ? this.sitio(o.id) : null;
      lt[i] = [' ' + TB.norm([o.localidad, o.zona, o.provincia, TB.aliasBusqueda ? TB.aliasBusqueda(o) : ''].join(' ')) + ' ', ' ' + TB.norm(f && f.direccion) + ' '];
    }
    return lt[i];
  };
  // Localidades de la lista con su centro (mediana de sus sitios), por primera palabra
  Motor.prototype._grupos = function () {
    if (this.grupos) return this.grupos;
    var C = this._c(), g = {}, out = {};
    for (var i = 0; i < C.length; i++) {
      if (C[i][2] === '') continue;
      var o; try { o = JSON.parse(this._f(i)[2]); } catch (e) { continue; }
      var k = TB.norm(o.localidad); if (k.length < 3 || /\d/.test(k)) continue;
      var key = k + '|' + C[i][1] + '|' + C[i][9], x = g[key] = g[key] || { k: k, lat: [], lng: [], nombres: {} };
      x.lat.push(+C[i][2]); x.lng.push(+C[i][3]); x.nombres[o.localidad] = (x.nombres[o.localidad] || 0) + 1;
    }
    Object.keys(g).forEach(function (key) {
      var x = g[key], w = x.k.split(' ')[0];
      var nombre = Object.keys(x.nombres).sort(function (a, b) { return x.nombres[b] - x.nombres[a]; })[0];
      (out[w] = out[w] || []).push({ k: x.k, nombre: nombre, n: x.lat.length, lat: mediana(x.lat), lng: mediana(x.lng) });
    });
    return (this.grupos = out);
  };
  // ¿Es «q» un pueblo, una ciudad o una zona? Devuelve { nombre, lat, lng }, { nombre } si es una zona amplia
  // (Toscana, Asturias) o null si no es un lugar (un plato, un tipo de sitio, un nombre…).
  //  - Si la palabra aparece en la lista como pueblo, zona, provincia o dirección, gana el candidato con más de esos
  //    sitios a menos de 15 km (así «Comillas» es la de Cantabria y no el barrio de Madrid).
  //  - Si aparece pero nunca como lugar («estrella», «callos»), no es un lugar.
  //  - Si no aparece, se busca en el listado de pueblos (exacto antes que «empieza por»), con algún sitio a menos de 50 km.
  Motor.prototype.lugar = function (q, texto) {
    var n = TB.norm(q);
    if (n.length < 3 || /\d/.test(n)) return null;
    var C = this._c(), self = this, w = n.split(' ')[0], apoyo = [], porDir = [], cands = [], nn = ' ' + n + ' ';
    // Solo cuentan los sitios con la palabra entera («la linea» no es «Alinea» ni «Ciudad Lineal»)
    texto = (texto || this._textoHits(n.split(' '))).filter(function (i) {
      var l = self._l()[i], c2 = l.indexOf(CAMPO, l.indexOf(CAMPO) + 1);
      return (' ' + l.slice(0, c2).replace(CAMPO, ' ') + ' ').indexOf(nn) >= 0;
    });
    texto.forEach(function (i) {
      if (C[i][2] === '') return;
      var lt = self._lugarTxt(i);
      if (lt[0].indexOf(nn) >= 0) apoyo.push(i); else if (lt[1].indexOf(nn) >= 0) porDir.push(i);
    });
    if (!apoyo.length) apoyo = porDir;
    var cmp = function (k) { return k === n ? 2 : k.indexOf(n + ' ') === 0 ? 1 : 0; };
    (this._grupos()[w] || []).forEach(function (g) {
      var m = cmp(g.k); if (m) cands.push({ nombre: g.nombre, lat: g.lat, lng: g.lng, m: m, peso: g.n * 1e6, lista: 1 });
    });
    var tildes = function (s) { return (s.match(/[^\x00-\x7f]/g) || []).length; };
    if (LUGARES) (LUGARES.w[w] || []).forEach(function (ix) {
      var e = LUGARES.E[ix], m = 0, nom = '';
      e.k.forEach(function (k, j) {
        var x = cmp(k);
        // Entre los nombres iguales, el que lleva tildes («Nápoles» mejor que «Napoles»)
        if (x > m || (x === 2 && m === 2 && tildes(e.n[j]) > tildes(nom))) { m = x; nom = x === 2 ? e.n[j] : e.n[0]; }
      });
      // Un nombre corto del pueblo («La Linea», «Jerez»): mejor el nombre entero («La Línea de la Concepción»)
      if (m === 2 && e.k[0] !== n && e.k[0].indexOf(n + ' ') === 0) nom = e.n[0];
      if (m) cands.push({ nombre: nom, lat: e.lat, lng: e.lng, m: m, peso: e.pop * (e.b ? 0.1 : 1) * (e.cc === 'ES' ? 1 : 0.5) });
    });
    var sale = function (c, nombre) {
      nombre = nombre || c.nombre;
      // «Donostia / San Sebastián» → lo que se ha escrito; y si se ha escrito con tildes que el listado no tiene, con tildes
      if (nombre.indexOf(' / ') > 0 || (TB.norm(nombre) === n && tildes(q) > tildes(nombre))) nombre = titulo(q);
      return { nombre: nombre, lat: Math.round(c.lat * 1e4) / 1e4, lng: Math.round(c.lng * 1e4) / 1e4 };
    };
    if (apoyo.length) {
      cands.forEach(function (c) { c.s = 0; apoyo.forEach(function (i) { if (km(c.lat, c.lng, +C[i][2], +C[i][3]) <= APOYO) c.s++; }); });
      var maxS = cands.reduce(function (a, c) { return Math.max(a, c.s); }, 0);
      if (maxS && maxS >= apoyo.length * 0.2) {
        // Entre los que tienen casi el mismo apoyo, el nombre exacto y, después, el más grande (la localidad de la lista gana)
        var best = cands.filter(function (c) { return c.s >= maxS * 0.85; }).sort(function (a, b) { return b.m - a.m || b.peso - a.peso || b.s - a.s; })[0];
        // Si en la lista hay una localidad que se llama así a menos de 5 km, su nombre («Jerez» → Jerez de la Frontera)
        var lg = cands.filter(function (c) { return c.lista && km(c.lat, c.lng, best.lat, best.lng) <= 5; }).sort(function (a, b) { return b.peso - a.peso; })[0];
        // Si buena parte de los sitios quedan lejos, es una zona amplia (Asturias): sin centro ni «cerca de»
        return best.s >= apoyo.length * 0.6 ? sale(best, lg && lg.nombre) : { nombre: titulo(q) };
      }
      // Un lugar de la lista que no es un pueblo del listado (Toscana, Costa Amalfitana): solo si es lo normal al buscarlo
      var conPos = texto.filter(function (i) { return C[i][2] !== ''; }).length;
      if (apoyo.length < conPos * 0.5) return null;
      var mla = mediana(apoyo.map(function (i) { return +C[i][2]; })), mln = mediana(apoyo.map(function (i) { return +C[i][3]; }));
      var juntos = apoyo.filter(function (i) { return km(mla, mln, +C[i][2], +C[i][3]) <= 25; }).length;
      return juntos >= apoyo.length * 0.8 ? sale({ nombre: titulo(q), lat: mla, lng: mln }) : { nombre: titulo(q) };
    }
    if (texto.length) return null;
    cands = cands.filter(function (c) { return !c.lista && (c.m === 2 || c.peso >= 1000); });
    cands.sort(function (a, b) { return b.m - a.m || b.peso - a.peso; });
    for (var j = 0; j < cands.length && j < 6; j++) {
      for (var i = 0; i < C.length; i++) if (C[i][2] !== '' && km(cands[j].lat, cands[j].lng, +C[i][2], +C[i][3]) <= RADIO) return sale(cands[j]);
    }
    return null;
  };
  // Los sitios más cercanos a un lugar (hasta 50 km), con los mismos filtros salvo la provincia, sin los de «excluir»
  Motor.prototype.cerca = function (p, lugar, excluir) {
    var C = this._c(), self = this, pasa = filtro(Object.assign({}, p, { prov: '' })), hits = [];
    for (var i = 0; i < C.length; i++) {
      var r = C[i];
      if (r[2] === '' || (excluir && excluir[i]) || !pasa(r)) continue;
      var d = km(lugar.lat, lugar.lng, +r[2], +r[3]);
      if (d <= RADIO) hits.push({ i: i, d: d });
    }
    hits.sort(function (a, b) { return a.d - b.d; });
    return { total: hits.length, radio: RADIO, items: hits.slice(0, CERCA_N).map(function (h) {
      var o = JSON.parse(self._f(h.i)[2]); o.dl = Math.round(h.d * 100) / 100; return o;
    }) };
  };
  // Lugar y sitios de alrededor de lo buscado (sin los que ya salen al buscar el texto). sinCerca: solo el lugar.
  Motor.prototype.cercaDe = function (p, sinCerca) {
    var tokens = TB.norm(p.q).split(' ').filter(Boolean);
    if (!tokens.length) return {};
    var texto = this._textoHits(tokens), lugar = this.lugar(p.q, texto), out = {};
    if (!lugar) return out;
    out.lugar = lugar;
    if (lugar.lat != null && !sinCerca) { var ex = {}; texto.forEach(function (i) { ex[i] = 1; }); out.cerca = this.cerca(p, lugar, ex); }
    return out;
  };

  /* ---------- La web del lanzamiento (desde el 25/12, o antes con tabibite.com/#vista-25) ----------
     Sale de la de la beta, en el propio servidor: sin pendientes (de ellos solo se dice cuántos hay en cada provincia,
     para el aviso de TabiBite Plus), sin las listas que aún no salen («Muy pronto») y con enlaces fijos para cada sitio.
     Se prepara una vez por versión de la hoja y se guarda junto a la de la beta. */
  function lanzamiento(m, opts) {
    if (m._lanz) return m._lanz;
    opts = opts || {};
    var ocultas = opts.ocultas || [], plus = {}, nPlus = 0, recs = [], vistos = {}, porProv = {}, C = m._c();
    for (var i = 0; i < C.length; i++) {
      var code = C[i][1], id = C[i][0];
      if (!porProv[code]) { porProv[code] = {}; m.provincia(code).forEach(function (o) { porProv[code][o.id] = o; }); }
      var o = porProv[code][id];
      if (!o) continue;
      if (o.pendiente) {
        if (o.provCode && (o.coleccion === 'espana' || o.coleccion === 'carretera' || !o.coleccion)) { plus[o.provCode] = (plus[o.provCode] || 0) + 1; nPlus++; }
        continue;
      }
      if (ocultas.indexOf(o.coleccion || 'espana') >= 0) continue;
      var r = hidratar(o);
      r.id = TB.idEstable(r, vistos);
      recs.push(r);
    }
    var gen = Date.parse(m.resumen.gen);
    var txt = preparar(recs, { now: isNaN(gen) ? Date.now() : gen, newDays: opts.newDays || 45,
      extra: { lanzado: true, pronto: ocultas, plus: { total: nPlus, provs: plus } } });
    m._lanz = new Motor(txt);
    m.fichas = {};   // las fichas de la beta ya no hacen falta en memoria
    return m._lanz;
  }

  /* ---------- En la web: de lo que llega a registros completos ---------- */
  function hidratar(o, parcial) {
    var r = {
      id: o.id, nombre: o.nombre || '', coleccion: o.coleccion || 'espana', provincia: o.provincia || '', provCode: o.provCode || '',
      localidad: o.localidad || '', zona: o.zona || '', lat: o.lat == null ? null : +o.lat, lng: o.lng == null ? null : +o.lng,
      tipoCocina: o.tipoCocina || '', direccion: o.direccion || '', categorias: o.categorias || [], precio: o.precio || 0,
      nota: o.nota || '', recomendadoPor: o.recomendadoPor || '', urlMaps: o.urlMaps || '', web: o.web || '',
      fechaAlta: o.fechaAlta ? TB.parseDate(o.fechaAlta) : null, notaEn: o.notaEn || '', quePedir: o.quePedir || '', quePedirEn: o.quePedirEn || '',
      probado: !!o.probado, verificado: o.verificado ? TB.parseDate(o.verificado) : null, reserva: o.reserva || '', foto: o.foto || '',
      pendiente: !!o.pendiente, imprescindible: !!o.imprescindible, resena: resenaValida(o.resena)
    };
    if (!r.urlMaps) r.urlMaps = TB.mapsSearchUrl(r);
    r._name = TB.norm(r.nombre);
    r._text = TB.textoBusqueda(r);
    if (parcial) r._parcial = true;
    return r;
  }

  /* ---------- Avisos que manda la gente desde la web ---------- */
  var TIPOS_AVISO = { cerrado: 'Ha cerrado', abierto: 'Sigue abierto', dato: 'Dato incorrecto', sugerencia: 'Sugerencia', nuevo: 'Sitio nuevo', opinion: 'Opinión sobre la beta' };
  var VALORACIONES = { encanta: 'Me encanta', gusta: 'Me gusta', regular: 'Regular', noconvence: 'No me convence' };
  // Deja el aviso limpio y con tamaños máximos; null si no vale
  function limpiarAviso(a) {
    if (!a || typeof a !== 'object') return null;
    var s = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n); };
    var o = { tipo: s(a.tipo, 12), id: s(a.id, 90), nombre: s(a.nombre, 120), localidad: s(a.localidad, 80), provincia: s(a.provincia, 60),
      enlace: s(a.enlace, 300), mensaje: s(a.mensaje, 1500), contacto: s(a.contacto, 120), idioma: s(a.idioma, 5), dispositivo: s(a.dispositivo, 80) };
    if (o.tipo === 'opinion') {   // opinión sobre la web: valoración y/o comentario (acepta la clave o el texto ya traducido)
      var yaTraducida = o.nombre === 'Sin valoración' || Object.keys(VALORACIONES).some(function (k) { return VALORACIONES[k] === o.nombre; });
      o.nombre = VALORACIONES[o.nombre] || (yaTraducida ? o.nombre : (o.nombre ? '' : 'Sin valoración'));
      if (!o.nombre || (o.nombre === 'Sin valoración' && o.mensaje.length < 4)) return null;
    }
    if (!Object.prototype.hasOwnProperty.call(TIPOS_AVISO, o.tipo) || !o.nombre) return null;
    if (o.tipo === 'nuevo' && !o.localidad) return null;
    if ((o.tipo === 'dato' || o.tipo === 'sugerencia') && o.mensaje.length < 4) return null;
    if (o.enlace && !/^https?:\/\//i.test(o.enlace)) o.enlace = '';
    o.etiqueta = TIPOS_AVISO[o.tipo];
    return o;
  }

  TB.Datos = { limpiarAviso: limpiarAviso, unirPestanas: unirPestanas, ponerResenas: ponerResenas, resenaValida: resenaValida, ponerRecomendados: ponerRecomendados, esPrivada: esPrivada, preparar: preparar, Motor: Motor, hidratar: hidratar, MAX: MAX,
    lanzamiento: lanzamiento,
    cargarLugares: cargarLugares, RADIO: RADIO,
    huella: huella, rotar: rotar, diaNum: diaNum, tarjeta: function (r) { return pick(r, TARJETA); } };
})(typeof window !== 'undefined' ? window : globalThis);


const TTL = 10 * 60 * 1000;          // sin copia: cada cuánto se pregunta a la hoja si hay cambios
const TTL_COPIA = 2 * 60 * 1000;     // con copia: cada cuánto se mira si hay una versión nueva (lectura pequeña)
const ESTADO = { motor: null, t: 0, cargando: null };
const CUBOS = new Map();

// Pide la lista a la hoja (con la clave). Con "desde", la hoja contesta IGUAL si no ha cambiado.
async function pedirHoja(env, desde) {
  const url = env.HOJA_URL + (env.HOJA_URL.includes('?') ? '&' : '?') + 'clave=' + encodeURIComponent(env.HOJA_CLAVE || '') +
    (desde ? '&desde=' + encodeURIComponent(desde) : '');
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error('La hoja respondió ' + r.status);
  const txt = await r.text();
  if (txt.startsWith('{"error"')) throw new Error('La hoja rechazó la clave');
  return txt;
}

// El resumen va al principio de la lista: se lee sin preparar todo (fecha de la versión y número de sitios)
function resumenDe(txt) {
  try { return JSON.parse(txt.slice(txt.indexOf('\x1d') + 1, txt.indexOf('\x1e'))); } catch (e) { return null; }
}

// Sin copia: la hoja directamente (como siempre)
async function cargarHoja(env) {
  const txt = await pedirHoja(env, ESTADO.motor && ESTADO.motor.resumen.gen);
  if (txt === 'IGUAL' && ESTADO.motor) { ESTADO.t = Date.now(); return ESTADO.motor; }
  ESTADO.motor = new TB.Datos.Motor(txt);
  ESTADO.t = Date.now();
  return ESTADO.motor;
}

// Copia en Cloudflare: guarda la lista si es buena. Devuelve qué ha pasado.
async function copiar(env) {
  const meta = await env.LISTA.get('meta', 'json');
  const txt = await pedirHoja(env, meta && meta.gen);
  if (txt === 'IGUAL') { await env.LISTA.put('comprobada', new Date().toISOString()); return { estado: 'igual' }; }
  const res = resumenDe(txt);
  if (!res || !res.gen || !(res.total >= 0)) throw new Error('La lista de la hoja no tiene resumen');
  const minimo = Math.max(+env.MINIMO || 100, meta && meta.total ? Math.ceil(meta.total / 2) : 0);
  if (res.total < minimo) {
    await env.LISTA.put('alerta', JSON.stringify({ t: new Date().toISOString(), sitios: res.total, antes: meta ? meta.total : 0 }));
    return { estado: 'rechazada', sitios: res.total, txt };
  }
  await env.LISTA.put('lista', txt);
  await env.LISTA.put('meta', JSON.stringify({ gen: res.gen, total: res.total, t: new Date().toISOString() }));
  await env.LISTA.put('comprobada', new Date().toISOString());
  if (await env.LISTA.get('alerta')) await env.LISTA.delete('alerta');
  return { estado: 'copiada', sitios: res.total, txt };
}

async function cargarCopia(env) {
  const meta = await env.LISTA.get('meta', 'json');
  if (meta && ESTADO.motor && meta.gen === ESTADO.motor.resumen.gen) { ESTADO.t = Date.now(); return ESTADO.motor; }
  let txt = meta ? await env.LISTA.get('lista') : null;
  if (!txt) {                         // aún no hay copia: se hace ahora (o, si no se puede, se usa la hoja)
    const c = await copiar(env);
    txt = c.txt || (await pedirHoja(env));
  }
  ESTADO.motor = new TB.Datos.Motor(txt);
  ESTADO.t = Date.now();
  return ESTADO.motor;
}

async function cargar(env) {
  if (!env.LISTA) return cargarHoja(env);
  try { return await cargarCopia(env); }
  catch (e) { return cargarHoja(env); }   // si el almacén fallara, la hoja directamente
}

function motor(env, ctx) {
  const ttl = env.LISTA ? TTL_COPIA : TTL;
  if (ESTADO.motor && Date.now() - ESTADO.t < ttl) return Promise.resolve(ESTADO.motor);
  if (!ESTADO.cargando) ESTADO.cargando = cargar(env).finally(() => { ESTADO.cargando = null; });
  if (ESTADO.motor) {   // hay una copia: se sirve y se renueva por detrás
    ctx.waitUntil(ESTADO.cargando.catch(() => {}));
    return Promise.resolve(ESTADO.motor);
  }
  return ESTADO.cargando;
}

// Lanzamiento: a partir de esta hora la web es la pública (ver TB.Datos.lanzamiento). La web tiene la misma fecha en js/config.js.
const LANZAMIENTO = '2026-12-25T09:00:00+01:00';
const PRONTO = 'portugal,italia';   // listas que el día del lanzamiento salen como «Muy pronto»
function lanzado(env) { const t = Date.parse(env.LANZAMIENTO || LANZAMIENTO); return !isNaN(t) && Date.now() >= t; }
function listasPronto(env) { return String(env.PRONTO != null ? env.PRONTO : PRONTO).split(',').map(s => s.trim()).filter(Boolean); }

// Para comprobar el portero: /estado dice si hay copia, de cuándo y cuántos sitios (nada más)
async function estado(env) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  const o = { copia: !!env.LISTA };
  try {
    if (env.LISTA) {
      const meta = await env.LISTA.get('meta', 'json');
      const comprobada = await env.LISTA.get('comprobada');
      // «ultimaCopia» es la última vez que el servidor habló bien con la hoja (aunque no hubiera cambios): es lo que vigila la hoja
      o.ultimaCopia = comprobada || (meta ? meta.t : null); o.ultimoCambio = meta ? meta.t : null; o.sitios = meta ? meta.total : null;
      const fc = await env.LISTA.get('fallo_copia', 'json'); if (fc && (!comprobada || fc.t > comprobada)) o.falloCopia = fc;
      const ao = await env.LISTA.get('aviso_ok', 'json'), af = await env.LISTA.get('aviso_fallo', 'json');
      if (ao || af) o.avisos = { ultimoBueno: ao ? ao.t : null, ultimoFallo: af ? af.t : null, motivo: af && (!ao || af.t > ao.t) ? af.motivo : undefined };
      const alerta = await env.LISTA.get('alerta', 'json');
      if (alerta) o.alerta = 'La última versión de la hoja tenía ' + alerta.sitios + ' sitios (antes ' + alerta.antes + ') y no se ha publicado. Revisa la hoja.';
    } else {
      o.aviso = 'Sin copia en Cloudflare: el portero lee la hoja directamente.';
    }
  } catch (e) { o.error = 'No se pudo leer el almacén LISTA'; }
  return new Response(JSON.stringify(o), { status: 200, headers: h });
}

// Límite por visitante (por dirección IP), en memoria de cada servidor de Cloudflare
function dentroDelLimite(ip, cubo, max) {
  const ahora = Date.now(), k = ip + '|' + cubo;
  let c = CUBOS.get(k);
  if (!c || c.hasta < ahora) { c = { n: 0, hasta: ahora + 3600 * 1000 }; CUBOS.set(k, c); }
  c.n++;
  if (CUBOS.size > 20000) { for (const [kk, v] of CUBOS) if (v.hasta < ahora) CUBOS.delete(kk); }
  return c.n <= max ? 0 : Math.ceil((c.hasta - ahora) / 1000);
}

function origenes(env) { return String(env.ORIGENES || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean); }

function respuesta(cuerpo, estado, origen, extra) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': estado === 200 ? 'private, max-age=300' : 'no-store',
    'X-Robots-Tag': 'noindex',
    'Vary': 'Origin'
  };
  if (origen) h['Access-Control-Allow-Origin'] = origen;
  return new Response(cuerpo, { status: estado, headers: Object.assign(h, extra || {}) });
}
const error = (msg, estado, origen, extra) => respuesta(JSON.stringify({ error: msg }), estado, origen, extra);

function lista(v) { return String(v || '').split('|').map(s => s.trim()).filter(Boolean); }
// Parámetros de /v1/buscar y /v1/cerca
function params(q) {
  return {
    q: (q.get('q') || '').slice(0, 80), cats: lista(q.get('cats')), precios: lista(q.get('precios')),
    probados: q.get('probados') === '1', imp: q.get('imp') === '1', nuevos: q.get('nuevos') === '1', diasNuevo: +q.get('dias') || 45,
    coll: q.get('coll') || '', prov: q.get('prov') || '', lat: q.get('lat'), lng: q.get('lng'),
    orden: q.get('orden') || 'rel', n: +q.get('n') || 60, cerca: q.get('cerca') === '1'
  };
}

// Motivo corto de un fallo, para /estado: sin la clave, sin emails y sin HTML
function motivoError(e) {
  const causa = e && e.cause && (e.cause.code || e.cause.message);
  return String((e && e.message) || e).concat(causa ? ' (' + causa + ')' : '')
    .replace(/clave=[^&\s]*/g, 'clave=…').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)').slice(0, 160);
}
function textoDeHoja(txt) {
  const t = String(txt || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(/[A-Za-z]*(Error|Exception|Excepción)[^.]{0,120}/);
  return (m ? m[0] : t).slice(0, 120);
}
async function apuntarAviso(env, ok, motivo) {
  if (!env.LISTA) return;
  try { await env.LISTA.put(ok ? 'aviso_ok' : 'aviso_fallo', JSON.stringify(ok ? { t: new Date().toISOString() } : { t: new Date().toISOString(), motivo: String(motivo).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)').slice(0, 160) })); } catch (e) {}
}

// Aviso desde el formulario de la web: se comprueba, se limita por visitante y se pasa a la hoja
async function recibirAviso(request, env, origen, valido) {
  if (!valido) { await apuntarAviso(env, false, 'origen no permitido: ' + (origen || '(vacío)').slice(0, 60)); return error('origen', 403, ''); }
  const sinCache = { 'Cache-Control': 'no-store' };
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const espera = dentroDelLimite(ip, 'aviso', +env.LIM_AVISOS || 8);
  if (espera) return error('limite', 429, origen, Object.assign({ 'Retry-After': String(espera) }, sinCache));
  let datos;
  try {
    const txt = await request.text();
    if (txt.length > 8000) throw new Error('grande');
    datos = JSON.parse(txt);
  } catch (e) { await apuntarAviso(env, false, 'formato'); return error('aviso', 400, origen, sinCache); }
  // Casilla trampa: solo la rellenan los robots. Se les dice que sí y no se guarda nada.
  if (datos && datos.web2) return respuesta('{"ok":true}', 200, origen, sinCache);
  const aviso = TB.Datos.limpiarAviso(datos);
  if (!aviso) { await apuntarAviso(env, false, 'aviso no válido (tipo ' + String(datos && datos.tipo).slice(0, 12) + ')'); return error('aviso', 400, origen, sinCache); }
  try {
    const r = await fetch(env.HOJA_URL, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clave: env.HOJA_CLAVE || '', aviso: aviso.tipo === 'opinion' ? Object.assign({}, aviso, { nombre: String(datos.nombre || '').trim().slice(0, 40) }) : aviso }) });
    const txt = await r.text();
    if (!r.ok || txt.indexOf('"ok":true') < 0) throw new Error('la hoja respondió ' + r.status + ': ' + textoDeHoja(txt));
  } catch (e) { console.error('aviso:', motivoError(e)); await apuntarAviso(env, false, motivoError(e)); return error('hoja', 503, origen, sinCache); }
  await apuntarAviso(env, true);
  return respuesta('{"ok":true}', 200, origen, sinCache);
}

// ---------- Tarjeta de un sitio compartido: tabibite.com/r/<id> ----------
// WhatsApp, X, Telegram… no leen lo que va detrás de «#», así que una ficha compartida como tabibite.com/#r-… salía
// siempre con la tarjeta general. Ahora se comparte tabibite.com/r/<id>:
//  - a los lectores de enlaces (los «robots» de WhatsApp, X…) se les da una página con la tarjeta de ESE sitio
//    (nombre, pueblo, provincia; imprescindible / probado / recomendado por) y la imagen de TabiBite;
//  - a las personas se las manda a la web con la ficha abierta (tabibite.com/#r-<id>).
// Solo de los sitios públicos de la lista de España: un enlace nunca destapa un pendiente ni un sitio de una lista Plus.
// Solo lectores de enlaces conocidos: los navegadores de dentro de las apps (Instagram, Facebook…) llevan otro nombre.
// Si alguno se colara, la página que recibe tiene un enlace «Ver en TabiBite».
const ROBOT = /facebookexternalhit|facebookcatalog|meta-externalagent|facebot|whatsapp|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|pinterestbot|redditbot|applebot|googlebot|bingbot|skypeuripreview|vkshare|embedly|iframely|mastodon|bluesky|bsky|signal-|unfurl/i;
const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function textosTarjeta(r) {
  const sitio = [r.zona, r.localidad].filter(Boolean).join(', ');
  const prov = r.provincia && r.provincia !== r.localidad ? r.provincia : '';
  const donde = sitio && prov ? sitio + ' (' + prov + ')' : (sitio || prov);
  const titulo = r.nombre + (donde ? ' · ' + donde : '');
  const d = [];
  if (r.imprescindible) d.push('Imprescindible de TabiBite');
  if (r.probado) d.push('Probado por @pbrionesmqz');
  if (r.recomendadoPor) d.push('Recomendado por ' + String(r.recomendadoPor).slice(0, 80));
  if (r.tipoCocina) d.push(String(r.tipoCocina).slice(0, 40));
  const desc = (d.length ? d.join(' · ') + '. ' : '') + 'Dónde comer cuando viajas: la lista de @pbrionesmqz.';
  return { titulo: titulo.slice(0, 120), desc: desc.slice(0, 280) };
}
async function tarjetaSitio(request, env, ctx, id) {
  const base = origenes(env)[0] || 'https://tabibite.com';
  const ir = destino => new Response(null, { status: 302, headers: { 'Location': destino, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!/^[a-z0-9ñ-]{1,90}$/.test(id)) return ir('/');
  const robot = ROBOT.test(request.headers.get('User-Agent') || '');
  // Las personas van directas a la ficha (la web la busca sola, también si el sitio ha cambiado de nombre)
  if (!robot) return ir('/?ref=enlace#r-' + id);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (dentroDelLimite(ip, 'tarjeta', 600)) return ir('/');
  let m;
  try { m = await motor(env, ctx); if (lanzado(env)) m = TB.Datos.lanzamiento(m, { ocultas: listasPronto(env), newDays: +env.DIAS_NUEVO || 45 }); }
  catch (e) { return ir('/'); }
  const r = m.sitio(id);
  if (!r || r.pendiente || (r.coleccion && r.coleccion !== 'espana')) return ir('/');
  const t = textosTarjeta(r), url = base + '/r/' + r.id, img = base + '/icons/og.png';
  const html = '<!doctype html><html lang="es"><head><meta charset="utf-8">' +
    '<title>' + escHtml(t.titulo) + ' · TabiBite</title>' +
    '<meta name="description" content="' + escHtml(t.desc) + '">' +
    '<meta property="og:type" content="website"><meta property="og:site_name" content="TabiBite"><meta property="og:locale" content="es_ES">' +
    '<meta property="og:url" content="' + escHtml(url) + '">' +
    '<meta property="og:title" content="' + escHtml(t.titulo) + '">' +
    '<meta property="og:description" content="' + escHtml(t.desc) + '">' +
    '<meta property="og:image" content="' + escHtml(img) + '"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' +
    '<meta property="og:image:alt" content="TabiBite · Dónde comer cuando viajas">' +
    '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + escHtml(t.titulo) + '">' +
    '<meta name="twitter:description" content="' + escHtml(t.desc) + '"><meta name="twitter:image" content="' + escHtml(img) + '">' +
    '<link rel="canonical" href="' + escHtml(url) + '">' +
    '</head><body><h1>' + escHtml(r.nombre) + '</h1><p>' + escHtml(t.desc) + '</p>' +
    '<p><a href="' + escHtml(base + '/#r-' + r.id) + '">Ver en TabiBite</a></p></body></html>';
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' } });
}

export default {
  // Pueblos y ciudades para «Cerca de…» (en el servidor propio lo carga servidor.mjs al arrancar; sin él, solo localidades de la lista)
  cargarLugares(texto) { return TB.Datos.cargarLugares(texto); },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origen = (request.headers.get('Origin') || '').replace(/\/$/, '');
    const permitidos = origenes(env);
    const valido = origen && permitidos.includes(origen);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: valido ? 204 : 403, headers: valido ? { 'Access-Control-Allow-Origin': origen, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' } : {} });
    }
    if (request.method === 'POST' && url.pathname === '/v1/aviso') return recibirAviso(request, env, origen, valido);
    if (request.method === 'GET' && url.pathname === '/estado') return estado(env);
    if (request.method !== 'GET') return error('metodo', 405, valido ? origen : '');
    if (url.pathname.startsWith('/r/')) {
      let id = ''; try { id = decodeURIComponent(url.pathname.slice(3).replace(/\/+$/, '')); } catch (e) { /* enlace roto */ }
      return tarjetaSitio(request, env, ctx, id);
    }
    if (!url.pathname.startsWith('/v1/')) return new Response('Portero de la guía', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
    // Solo responde a tu web: quien llame desde otro sitio o con un programa recibe un "no"
    if (!valido) return error('origen', 403, '');

    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const lim = (cubo, max) => dentroDelLimite(ip, 'todo', 1500) || dentroDelLimite(ip, cubo, max);
    let m;
    try { m = await motor(env, ctx); }
    catch (e) { return error('hoja', 503, origen); }
    // Desde la hora del lanzamiento (o antes, con ?v=25: la vista previa) se sirve la web del lanzamiento:
    // sin pendientes (solo cuántos hay por provincia) y sin las listas «Muy pronto». Después ya no hay otra.
    if (lanzado(env) || url.searchParams.get('v') === '25') {
      try { m = TB.Datos.lanzamiento(m, { ocultas: listasPronto(env), newDays: +env.DIAS_NUEVO || 45 }); }
      catch (e) { console.error('lanzamiento:', motivoError(e)); return error('hoja', 503, origen); }
    }

    const partes = url.pathname.slice(4).split('/');
    const ruta = partes[0], arg = decodeURIComponent(partes[1] || '');

    if (ruta === 'resumen') {
      return respuesta(m.secs.TB1, 200, origen);
    }
    if (ruta === 'lista') {
      if (!/^[a-z]{2,20}$/.test(arg) || arg === 'espana' || !(m.resumen.colls || {})[arg]) return error('lista', 404, origen);
      const espera = lim('prov', +env.LIM_PROVINCIAS || 30);
      if (espera) return error('limite', 429, origen, { 'Retry-After': String(espera) });
      const txt = m.coleccionTxt(arg);
      if (!txt) return error('lista', 404, origen);
      return respuesta('{"gen":' + JSON.stringify(m.resumen.gen) + ',"code":"c-' + arg + '","recs":' + txt + '}', 200, origen);
    }
    if (ruta === 'provincia') {
      if (!/^(\d{2}|_)$/.test(arg)) return error('provincia', 404, origen);
      const espera = lim('prov', +env.LIM_PROVINCIAS || 30);
      if (espera) return error('limite', 429, origen, { 'Retry-After': String(espera) });
      const txt = m.provinciaTxt(arg);
      if (!txt) return error('provincia', 404, origen);
      return respuesta('{"gen":' + JSON.stringify(m.resumen.gen) + ',"code":"' + arg + '","recs":' + txt + '}', 200, origen);
    }
    if (ruta === 'buscar') {
      const espera = lim('buscar', +env.LIM_BUSCAR || 300);
      if (espera) return error('limite', 429, origen, { 'Retry-After': String(espera) });
      const r = m.buscar(params(url.searchParams));
      const o = { gen: m.resumen.gen, total: r.total, items: r.items };
      if (r.lugar) o.lugar = r.lugar;
      if (r.cerca) o.cerca = r.cerca;
      return respuesta(JSON.stringify(o), 200, origen);
    }
    // Si lo buscado es un pueblo o una ciudad: dónde está y los sitios de alrededor (para la web cuando filtra ella sola)
    if (ruta === 'cerca') {
      const espera = lim('buscar', +env.LIM_BUSCAR || 300);
      if (espera) return error('limite', 429, origen, { 'Retry-After': String(espera) });
      const r = m.cercaDe(params(url.searchParams));
      return respuesta(JSON.stringify(Object.assign({ gen: m.resumen.gen }, r)), 200, origen);
    }
    if (ruta === 'sitio') {
      if (!/^[a-z0-9ñ-]{1,90}$/.test(arg)) return error('sitio', 404, origen);
      const espera = lim('ficha', +env.LIM_FICHAS || 300);
      if (espera) return error('limite', 429, origen, { 'Retry-After': String(espera) });
      const rec = m.sitio(arg);
      if (!rec) return error('sitio', 404, origen);
      return respuesta(JSON.stringify({ gen: m.resumen.gen, rec: rec }), 200, origen);
    }
    return error('ruta', 404, origen);
  },

  // Tarea programada (cada 10 minutos): copia la hoja en el almacén LISTA
  async scheduled(event, env, ctx) {
    if (!env.LISTA) return;
    ctx.waitUntil(copiar(env).then(r => console.log('copia:', r.estado, r.sitios || ''), e => {
      console.log('copia: error', motivoError(e));
      return env.LISTA.put('fallo_copia', JSON.stringify({ t: new Date().toISOString(), motivo: motivoError(e) })).catch(() => {});
    }));
  }
};
