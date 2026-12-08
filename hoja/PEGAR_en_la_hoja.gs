/* ============================================================
   PORTERO · Parte 1 de 2: va dentro de tu hoja de Google
   (Extensiones → Apps Script → pega todo este archivo → Guardar)

   Qué hace:
   - Lee tus pestañas (una por provincia o una sola, como prefieras).
   - Se salta las pestañas privadas: Plus, Quiero ir, Notas, Cambios…
   - Prepara la lista con la misma limpieza que la web y la guarda lista para servir.
   - Solo se la entrega a tu portero de Cloudflare, que tiene la clave secreta.
   La hoja NO se publica: sigue siendo privada.
   ============================================================ */

// Listas que todavía no se enseñan (quítalas de aquí cuando quieras lanzarlas)
var OCULTAS = ['portugal', 'italia', 'carretera'];
// Sitios con estado «Pendiente…» (de tu lista Quiero ir): true = salen en la web con la etiqueta «Pendiente»; false = no salen
var PENDIENTES = true;
// Días que un sitio sale como "Nuevo"
var DIAS_NUEVO = 45;
// Minutos que se guarda la lista preparada (cualquier cambio en la hoja la renueva antes)
var MINUTOS_CACHE = 360;

function doGet(e) {
  var p = (e && e.parameter) || {};
  var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
  if (!clave || p.clave !== clave) return salida_('{"error":"clave"}');
  var gen = CacheService.getScriptCache().get('gen');
  if (gen && p.desde && p.desde === gen) return salida_('IGUAL');
  return salida_(leerCache_() || construir_().texto);
}

/* ---------- Avisos del formulario de la web ----------
   Llegan desde tu portero de Cloudflare (con la clave). Cada aviso:
   - se guarda en la pestaña "Avisos" de esta hoja (se crea sola y nunca sale en la web);
   - y te llega por email (al de tu cuenta de Google, o al que pongas en la propiedad EMAIL_AVISOS). */
var PESTANA_AVISOS = 'Avisos';

function doPost(e) {
  var datos;
  try { datos = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return salida_('{"error":"formato"}'); }
  var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
  if (!clave || datos.clave !== clave) return salida_('{"error":"clave"}');
  var a = TB.Datos.limpiarAviso(datos.aviso);
  if (!a) return salida_('{"error":"aviso"}');
  var hoja = guardarAviso_(a);
  try { emailAviso_(a, hoja); } catch (err) { /* si se acaba el cupo diario de emails, el aviso queda igualmente en la hoja */ }
  return salida_('{"ok":true}');
}

// Evita que un texto que empieza por = + - @ se convierta en fórmula en la hoja
function celda_(v) { v = String(v == null ? '' : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function guardarAviso_(a) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), h = ss.getSheetByName(PESTANA_AVISOS);
  if (!h) {
    h = ss.insertSheet(PESTANA_AVISOS);
    h.appendRow(['Fecha', 'Tipo', 'Sitio o valoración', 'Pueblo o ciudad', 'Provincia', 'Mensaje', 'Contacto', 'Enlace', 'Id', 'Idioma', 'Estado', 'Dispositivo']);
    h.setFrozenRows(1);
    h.getRange(1, 1, 1, 12).setFontWeight('bold');
  }
  h.appendRow([new Date(), a.etiqueta, celda_(a.nombre), celda_(a.localidad), celda_(a.provincia), celda_(a.mensaje),
    celda_(a.contacto), celda_(a.enlace), celda_(a.id), a.idioma, 'Pendiente', celda_(a.dispositivo)]);
  return h;
}

function emailAviso_(a, hoja) {
  var para = PropertiesService.getScriptProperties().getProperty('EMAIL_AVISOS') || Session.getEffectiveUser().getEmail();
  if (!para) return;
  var donde = [a.localidad, a.provincia].filter(String).join(', ');
  var cuerpo = [
    a.etiqueta + ': ' + a.nombre + (donde ? ' (' + donde + ')' : ''),
    '',
    a.mensaje ? 'Mensaje:\n' + a.mensaje + '\n' : 'Sin mensaje.\n',
    'Contacto: ' + (a.contacto || 'no lo ha dejado'),
    a.enlace ? 'Enlace: ' + a.enlace : '',
    a.id ? 'Ficha: ' + a.id : '',
    a.dispositivo ? 'Dispositivo: ' + a.dispositivo : '',
    '',
    'Todos los avisos: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl() + '#gid=' + hoja.getSheetId()
  ].filter(function (l, i) { return l !== '' || i === 1 || i === 7; }).join('\n');
  var o = { to: para, subject: '[TabiBite] ' + a.etiqueta + ' · ' + a.nombre, body: cuerpo, name: 'TabiBite · avisos' };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.contacto)) o.replyTo = a.contacto;   // así puedes contestarle directamente
  MailApp.sendEmail(o);
}

function probarAvisos() {
  var a = TB.Datos.limpiarAviso({ tipo: 'sugerencia', nombre: 'Prueba de avisos', localidad: 'Tu hoja', mensaje: 'Si te llega este email, los avisos de la web funcionan.' });
  var ss = SpreadsheetApp.getActiveSpreadsheet(), h = ss.getSheetByName(PESTANA_AVISOS) || guardarAviso_(a);
  emailAviso_(a, h);
  SpreadsheetApp.getUi().alert('Te he mandado un email de prueba. Si no lo ves en unos minutos, mira en spam.');
}

function salida_(txt) { return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.TEXT); }

function leerPestanas_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets().map(function (h) {
    return { nombre: h.getName(), valores: h.getDataRange().getDisplayValues() };
  });
}

function construir_() {
  var t0 = Date.now();
  var unidas = TB.Datos.unirPestanas(leerPestanas_());
  var res = TB.parseRestaurants(unidas.filas, { hidden: OCULTAS, sinPendientes: !PENDIENTES });
  var texto = TB.Datos.preparar(res.records, { newDays: DIAS_NUEVO });
  guardarCache_(texto);
  return { texto: texto, res: res, omitidas: unidas.omitidas, ms: Date.now() - t0 };
}

// La caché de Google admite trozos de 100 KB: se guarda comprimida y en trozos
function guardarCache_(texto) {
  var cache = CacheService.getScriptCache();
  var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(texto, 'text/plain')).getBytes());
  var TROZO = 90000, n = Math.ceil(b64.length / TROZO), o = {};
  for (var i = 0; i < n; i++) o['d' + i] = b64.substr(i * TROZO, TROZO);
  o.n = String(n);
  o.gen = JSON.parse(texto.slice(texto.indexOf('\x1d') + 1, texto.indexOf('\x1e'))).gen;
  cache.putAll(o, MINUTOS_CACHE * 60);
}

function leerCache_() {
  var cache = CacheService.getScriptCache(), n = cache.get('n');
  if (!n) return null;
  var claves = [];
  for (var i = 0; i < +n; i++) claves.push('d' + i);
  var m = cache.getAll(claves), partes = [];
  for (var j = 0; j < claves.length; j++) { if (m[claves[j]] == null) return null; partes.push(m[claves[j]]); }
  var blob = Utilities.newBlob(Utilities.base64Decode(partes.join('')), 'application/x-gzip');
  return Utilities.ungzip(blob).getDataAsString('UTF-8');
}

// Cualquier cambio en la hoja: la próxima visita prepara la lista de nuevo
function onEdit() { CacheService.getScriptCache().removeAll(['n', 'gen']); }
function onChange() { onEdit(); }

/* ---------- Menú "Guía" en la hoja ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Guía')
    .addItem('Comprobar la lista', 'comprobarLista')
    .addItem('Crear clave del portero', 'crearClave')
    .addItem('Publicar cambios ya', 'publicarYa')
    .addItem('Probar el email de avisos', 'probarAvisos')
    .addToUi();
}

function crearClave() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties();
  if (props.getProperty('CLAVE')) {
    var r = ui.alert('Ya hay una clave', '¿Crear una nueva? La antigua dejará de valer y tendrás que cambiarla también en Cloudflare.', ui.ButtonSet.YES_NO);
    if (r !== ui.Button.YES) { ui.alert('Clave actual (cópiala en Cloudflare como HOJA_CLAVE):\n\n' + props.getProperty('CLAVE')); return; }
  }
  var k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  props.setProperty('CLAVE', k);
  ui.alert('Clave del portero', 'Cópiala en Cloudflare como HOJA_CLAVE:\n\n' + k + '\n\nNo la compartas con nadie.', ui.ButtonSet.OK);
}

function publicarYa() {
  onEdit();
  var r = construir_();
  SpreadsheetApp.getUi().alert('Listo: la web tendrá los cambios en unos minutos (' + r.res.records.length + ' sitios).');
}

function comprobarLista() {
  var r = construir_(), m = new TB.Datos.Motor(r.texto), s = m.resumen;
  var avisos = r.res.errors.slice(0, 15);
  var txt = 'Todo bien: ' + s.total + ' sitios en ' + s.nprovs + ' provincias.\n' +
    'Sin enseñar (listas ocultas o Plus): ' + (r.res.hidden || 0) + '.\n' +
    (r.omitidas.length ? 'Pestañas privadas que no salen: ' + r.omitidas.join(', ') + '.\n' : '') +
    'Preparada en ' + r.ms + ' ms.\n' +
    (avisos.length ? '\nRevisa:\n- ' + avisos.join('\n- ') + (r.res.errors.length > 15 ? '\n… y ' + (r.res.errors.length - 15) + ' más' : '') : '');
  SpreadsheetApp.getUi().alert('Comprobar la lista', txt, SpreadsheetApp.getUi().ButtonSet.OK);
}


/* ---------- Piezas compartidas con la web (no tocar) ---------- */
// Generado automáticamente: no hace falta tocar nada de aquí hacia abajo salvo las 3 líneas de configuración.
var window = typeof globalThis !== 'undefined' ? globalThis : this;

/* Provincias de España (límites: IGN vía es-atlas). Nombres tal y como aparecen en tu Linktree; "alt" sirve para la búsqueda (incluye nombres en inglés). */
window.TB = window.TB || {};
TB.PROVINCES = [{"code": "01", "name": "Álava", "official": "Araba/Álava", "alt": ["araba", "alava"], "cities": ["Vitoria-Gasteiz"], "bbox": [-3.283, 42.48, -2.235, 43.203], "center": [-2.7175, 42.8254]}, {"code": "02", "name": "Albacete", "official": "Albacete", "alt": [], "cities": [], "bbox": [-2.878, 38.023, -0.915, 39.424], "center": [-1.9806, 38.8255]}, {"code": "03", "name": "Alicante", "official": "Alacant/Alicante", "alt": ["alacant"], "cities": ["Elche", "Benidorm"], "bbox": [-1.088, 37.847, 0.232, 38.887], "center": [-0.568, 38.4786]}, {"code": "04", "name": "Almería", "official": "Almería", "alt": [], "cities": [], "bbox": [-3.139, 36.68, -1.63, 37.916], "center": [-2.3447, 37.1957]}, {"code": "33", "name": "Asturias", "official": "Asturias", "alt": [], "cities": ["Oviedo", "Gijón"], "bbox": [-7.176, 42.883, -4.511, 43.657], "center": [-5.9935, 43.2923]}, {"code": "05", "name": "Ávila", "official": "Ávila", "alt": [], "cities": [], "bbox": [-5.737, 40.081, -4.16, 41.164], "center": [-4.9449, 40.5714]}, {"code": "06", "name": "Badajoz", "official": "Badajoz", "alt": [], "cities": [], "bbox": [-7.318, 37.941, -4.648, 39.45], "center": [-6.1416, 38.7098]}, {"code": "08", "name": "Barcelona", "official": "Barcelona", "alt": [], "cities": ["Sitges"], "bbox": [1.361, 41.194, 2.778, 42.322], "center": [1.9839, 41.7308]}, {"code": "09", "name": "Burgos", "official": "Burgos", "alt": [], "cities": [], "bbox": [-4.336, 41.458, -2.516, 43.199], "center": [-3.6036, 42.362]}, {"code": "10", "name": "Cáceres", "official": "Cáceres", "alt": [], "cities": [], "bbox": [-7.534, 39.031, -4.952, 40.485], "center": [-6.1607, 39.7119]}, {"code": "11", "name": "Cádiz", "official": "Cádiz", "alt": [], "cities": ["Jerez", "Sanlúcar"], "bbox": [-6.443, 36.01, -5.087, 37.052], "center": [-5.7599, 36.5538]}, {"code": "39", "name": "Cantabria", "official": "Cantabria", "alt": [], "cities": ["Santander"], "bbox": [-4.851, 42.758, -3.151, 43.513], "center": [-4.0321, 43.1974]}, {"code": "12", "name": "Castellón", "official": "Castelló/Castellón", "alt": ["castello", "castellon de la plana"], "cities": [], "bbox": [-0.845, 39.716, 0.516, 40.786], "center": [-0.147, 40.2412]}, {"code": "51", "name": "Ceuta", "official": "Ceuta", "alt": [], "cities": [], "bbox": [-5.382, 35.871, -5.28, 35.918], "center": [-5.3467, 35.8934]}, {"code": "13", "name": "Ciudad Real", "official": "Ciudad Real", "alt": [], "cities": [], "bbox": [-5.047, 38.343, -2.638, 39.577], "center": [-3.8163, 38.9195]}, {"code": "14", "name": "Córdoba", "official": "Córdoba", "alt": ["cordova"], "cities": [], "bbox": [-5.584, 37.184, -4.001, 38.729], "center": [-4.8089, 37.9927]}, {"code": "16", "name": "Cuenca", "official": "Cuenca", "alt": [], "cities": [], "bbox": [-3.171, 39.227, -1.142, 40.658], "center": [-2.1956, 39.8959]}, {"code": "17", "name": "Gerona", "official": "Girona", "alt": ["girona"], "cities": [], "bbox": [1.726, 41.65, 3.311, 42.495], "center": [2.6757, 42.127]}, {"code": "18", "name": "Granada", "official": "Granada", "alt": [], "cities": [], "bbox": [-4.329, 36.695, -2.208, 38.084], "center": [-3.2672, 37.3124]}, {"code": "19", "name": "Guadalajara", "official": "Guadalajara", "alt": [], "cities": [], "bbox": [-3.542, 40.156, -1.536, 41.327], "center": [-2.6231, 40.8133]}, {"code": "20", "name": "Guipúzcoa", "official": "Gipuzkoa", "alt": ["gipuzkoa", "guipuzkoa"], "cities": ["San Sebastián", "Donostia"], "bbox": [-2.602, 42.896, -1.729, 43.393], "center": [-2.1936, 43.1443]}, {"code": "21", "name": "Huelva", "official": "Huelva", "alt": [], "cities": [], "bbox": [-7.523, 36.79, -6.124, 38.209], "center": [-6.829, 37.5771]}, {"code": "22", "name": "Huesca", "official": "Huesca", "alt": [], "cities": [], "bbox": [-0.935, 41.348, 0.772, 42.925], "center": [-0.073, 42.2033]}, {"code": "07", "name": "Islas Baleares", "official": "Illes Balears", "alt": ["baleares", "illes balears", "balears", "balearic islands", "majorca", "mallorca", "minorca", "ibiza"], "cities": ["Palma", "Mallorca", "Menorca", "Ibiza", "Formentera"], "bbox": [1.213, 38.642, 4.31, 40.068], "center": [2.9567, 39.6137]}, {"code": "23", "name": "Jaén", "official": "Jaén", "alt": [], "cities": [], "bbox": [-4.286, 37.378, -2.435, 38.532], "center": [-3.4417, 38.0161]}, {"code": "15", "name": "La Coruña", "official": "A Coruña", "alt": ["a coruna", "coruna", "la coruna", "corunna"], "cities": ["A Coruña", "Santiago"], "bbox": [-9.297, 42.464, -7.662, 43.789], "center": [-8.464, 43.1263]}, {"code": "26", "name": "La Rioja", "official": "La Rioja", "alt": [], "cities": ["Logroño"], "bbox": [-3.135, 41.918, -1.68, 42.644], "center": [-2.517, 42.2749]}, {"code": "35", "name": "Las Palmas", "official": "Las Palmas", "alt": ["canary islands", "gran canaria"], "cities": ["Gran Canaria", "Lanzarote", "Fuerteventura"], "bbox": [-15.833, 27.735, -13.42, 29.417], "center": [-14.0373, 28.4052]}, {"code": "24", "name": "León", "official": "León", "alt": [], "cities": [], "bbox": [-7.078, 42.031, -4.734, 43.238], "center": [-5.8396, 42.6195]}, {"code": "25", "name": "Lérida", "official": "Lleida", "alt": ["lleida"], "cities": [], "bbox": [0.32, 41.277, 1.852, 42.862], "center": [1.0475, 42.0438]}, {"code": "27", "name": "Lugo", "official": "Lugo", "alt": [], "cities": [], "bbox": [-8, 42.325, -6.821, 43.754], "center": [-7.4458, 43.0122]}, {"code": "28", "name": "Madrid", "official": "Madrid", "alt": [], "cities": [], "bbox": [-4.579, 39.887, -3.054, 41.165], "center": [-3.7157, 40.4947]}, {"code": "29", "name": "Málaga", "official": "Málaga", "alt": ["malaga"], "cities": ["Marbella", "Ronda"], "bbox": [-5.611, 36.31, -3.767, 37.278], "center": [-4.7262, 36.8136]}, {"code": "52", "name": "Melilla", "official": "Melilla", "alt": [], "cities": [], "bbox": [-2.971, 35.265, -2.928, 35.32], "center": [-2.9488, 35.2897]}, {"code": "30", "name": "Murcia", "official": "Murcia", "alt": [], "cities": ["Cartagena"], "bbox": [-2.341, 37.375, -0.699, 38.755], "center": [-1.4849, 38.0019]}, {"code": "31", "name": "Navarra", "official": "Navarra", "alt": ["navarre"], "cities": ["Pamplona"], "bbox": [-2.501, 41.91, -0.728, 43.314], "center": [-1.6471, 42.6679]}, {"code": "32", "name": "Orense", "official": "Ourense", "alt": ["ourense"], "cities": [], "bbox": [-8.353, 41.807, -6.733, 42.579], "center": [-7.5923, 42.1962]}, {"code": "34", "name": "Palencia", "official": "Palencia", "alt": [], "cities": [], "bbox": [-5.031, 41.758, -3.891, 43.061], "center": [-4.5379, 42.3701]}, {"code": "36", "name": "Pontevedra", "official": "Pontevedra", "alt": [], "cities": ["Vigo"], "bbox": [-8.944, 41.87, -7.862, 42.86], "center": [-8.4592, 42.4355]}, {"code": "37", "name": "Salamanca", "official": "Salamanca", "alt": [], "cities": [], "bbox": [-6.931, 40.243, -5.089, 41.295], "center": [-6.0655, 40.8047]}, {"code": "38", "name": "Santa Cruz de Tenerife", "official": "Santa Cruz de Tenerife", "alt": ["tenerife", "sc tenerife", "canary islands"], "cities": ["Tenerife", "La Palma", "La Gomera"], "bbox": [-18.161, 27.638, -16.121, 28.858], "center": [-16.5567, 28.2904]}, {"code": "40", "name": "Segovia", "official": "Segovia", "alt": [], "cities": [], "bbox": [-4.725, 40.634, -3.207, 41.585], "center": [-4.054, 41.171]}, {"code": "41", "name": "Sevilla", "official": "Sevilla", "alt": ["seville"], "cities": ["Triana"], "bbox": [-6.538, 36.842, -4.653, 38.197], "center": [-5.6826, 37.436]}, {"code": "42", "name": "Soria", "official": "Soria", "alt": [], "cities": [], "bbox": [-3.551, 41.057, -1.776, 42.144], "center": [-2.5885, 41.6205]}, {"code": "43", "name": "Tarragona", "official": "Tarragona", "alt": [], "cities": ["Reus"], "bbox": [0.171, 40.522, 1.654, 41.582], "center": [0.8184, 41.0876]}, {"code": "44", "name": "Teruel", "official": "Teruel", "alt": [], "cities": [], "bbox": [-1.806, 39.847, 0.284, 41.354], "center": [-0.8155, 40.6612]}, {"code": "45", "name": "Toledo", "official": "Toledo", "alt": [], "cities": [], "bbox": [-5.406, 39.259, -2.908, 40.316], "center": [-4.1486, 39.7938]}, {"code": "46", "name": "Valencia", "official": "València/Valencia", "alt": ["valencia"], "cities": [], "bbox": [-1.524, 38.687, -0.024, 40.204], "center": [-0.7835, 39.3448]}, {"code": "47", "name": "Valladolid", "official": "Valladolid", "alt": [], "cities": [], "bbox": [-5.521, 41.094, -3.98, 42.309], "center": [-4.8434, 41.6314]}, {"code": "48", "name": "Vizcaya", "official": "Bizkaia", "alt": ["bizkaia", "biscay"], "cities": ["Bilbao"], "bbox": [-3.45, 42.983, -2.413, 43.456], "center": [-2.8525, 43.2411]}, {"code": "49", "name": "Zamora", "official": "Zamora", "alt": [], "cities": [], "bbox": [-7.033, 41.117, -5.229, 42.254], "center": [-5.9804, 41.7268]}, {"code": "50", "name": "Zaragoza", "official": "Zaragoza", "alt": ["saragossa"], "cities": [], "bbox": [-2.174, 40.936, 0.385, 42.744], "center": [-1.0645, 41.6214]}];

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
    var claves = ['nombre', 'coleccion', 'provincia'], filas = [], omitidas = [];
    tabs.forEach(function (tab) {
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
    return { filas: out, omitidas: omitidas };
  }

  /* ---------- Preparar ---------- */
  function iso(d) { return d instanceof Date && !isNaN(d) ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : (d || ''); }
  function dias(d) { return d instanceof Date && !isNaN(d) ? Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) : 0; }
  var FICHA = ['id', 'nombre', 'coleccion', 'provincia', 'provCode', 'localidad', 'zona', 'lat', 'lng', 'tipoCocina', 'direccion', 'categorias',
    'precio', 'nota', 'recomendadoPor', 'urlMaps', 'web', 'fechaAlta', 'notaEn', 'quePedir', 'quePedirEn', 'probado', 'verificado', 'reserva', 'foto', 'pendiente'];
  var TARJETA = ['id', 'nombre', 'coleccion', 'provincia', 'provCode', 'localidad', 'zona', 'lat', 'lng', 'tipoCocina', 'categorias',
    'precio', 'probado', 'fechaAlta', 'urlMaps', 'quePedir', 'pendiente'];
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
  // Los confirmados van antes que los pendientes (+16 supera a todo lo demás junto)
  function riqueza(r, nuevo) { return (r.pendiente ? 0 : 16) + (r.probado ? 8 : 0) + (nuevo ? 4 : 0) + (r.quePedir ? 2 : 0) + (r.tipoCocina || r.categorias.length ? 1 : 0); }

  // records: salida de TB.parseRestaurants. Devuelve el texto que guarda la hoja y lee el portero.
  function preparar(records, opts) {
    opts = opts || {};
    var now = opts.now || Date.now(), newMs = (opts.newDays || 45) * 864e5;
    var res = { v: 1, gen: new Date(now).toISOString(), total: records.length, personas: 0, nprovs: 0,
      colls: {}, provs: {}, cats: {}, precios: {}, probados: 0, nuevos: 0 };
    var personas = {}, porProv = {}, cortos = [], largos = [];
    records.forEach(function (r) {
      var k = r.provCode || '_';
      var nuevo = !!(r.fechaAlta && now - r.fechaAlta.getTime() <= newMs);
      (porProv[k] = porProv[k] || []).push(pick(r, FICHA));
      var p = res.provs[k] = res.provs[k] || { n: 0, cats: {}, precios: {}, probados: 0, nuevos: 0 };
      p.n++;
      res.colls[r.coleccion] = (res.colls[r.coleccion] || 0) + 1;
      r.categorias.forEach(function (c) { p.cats[c] = (p.cats[c] || 0) + 1; res.cats[c] = (res.cats[c] || 0) + 1; });
      if (r.precio) { p.precios[r.precio] = (p.precios[r.precio] || 0) + 1; res.precios[r.precio] = (res.precios[r.precio] || 0) + 1; }
      if (r.probado) { p.probados++; res.probados++; }
      if (nuevo) { p.nuevos++; res.nuevos++; }
      if (r.recomendadoPor) personas[TB.norm(r.recomendadoPor)] = 1;
      // Cortos: 0 id · 1 prov · 2 lat · 3 lng · 4 precio · 5 probado · 6 días alta · 7 riqueza · 8 huella · 9 lista · 10 cocinas
      cortos.push([r.id, k, r.lat == null ? '' : r.lat, r.lng == null ? '' : r.lng, r.precio || 0, r.probado ? 1 : 0, dias(r.fechaAlta),
        riqueza(r, nuevo), huella(r.id), r.coleccion, limpio(r.categorias.join('|'))].join(CAMPO));
      // Largos (misma posición): 0 nombre · 1 texto · 2 tarjeta
      largos.push([limpio(r._name), limpio(r._text), JSON.stringify(pick(r, TARJETA))].join(CAMPO));
    });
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
    if (!this.largos) { var t = this.secs.i || ''; this.largos = t ? t.split('\n') : []; }
    return this.largos;
  };
  Motor.prototype._f = function (i) { return this._l()[i].split(CAMPO); };
  // Texto JSON de una provincia, tal cual (sin leerlo): '[{...},{...}]'
  Motor.prototype.provinciaTxt = function (code) { return this.secs['p' + code] || null; };
  Motor.prototype.provincia = function (code) {
    if (!this.fichas[code]) { var t = this.provinciaTxt(code); this.fichas[code] = t ? JSON.parse(t) : []; }
    return this.fichas[code];
  };
  Motor.prototype.sitio = function (id) {
    var C = this._c();
    if (!this.porId) { var m = this.porId = {}; for (var k = 0; k < C.length; k++) m[C[k][0]] = k; }
    var i = this.porId[id];
    if (i == null) return null;
    var lista = this.provincia(C[i][1]);
    for (var j = 0; j < lista.length; j++) if (lista[j].id === id) return lista[j];
    return null;
  };
  // p: { q, cats:[], precios:[], probados, nuevos, diasNuevo, coll, prov, lat, lng, orden: rel|near|az|new, n, dia }
  Motor.prototype.buscar = function (p) {
    p = p || {};
    var C = this._c(), self = this, tokens = TB.norm(p.q).split(' ').filter(Boolean), qn = TB.norm(p.q);
    var L = tokens.length ? this._l() : null;
    var cats = p.cats || [], precios = (p.precios || []).map(Number);
    var conPos = p.lat !== '' && p.lng !== '' && p.lat != null && p.lng != null && isFinite(p.lat) && isFinite(p.lng);
    var hoy = Math.floor(Date.now() / 864e5), diasNuevo = p.diasNuevo || 45, dn = diaNum(p.dia);
    var orden = p.orden === 'near' && !conPos ? 'rel' : (p.orden || 'rel');
    var la = +p.lat, ln = +p.lng, cosLat = Math.cos(la * Math.PI / 180);
    var hits = [];
    for (var i = 0; i < C.length; i++) {
      var r = C[i], s = 0, nm = null;
      if (p.coll && r[9] !== p.coll) continue;
      if (p.prov && r[1] !== p.prov) continue;
      if (precios.length && precios.indexOf(+r[4]) < 0) continue;
      if (p.probados && r[5] !== '1') continue;
      if (p.nuevos && !(+r[6] && hoy - +r[6] <= diasNuevo)) continue;
      if (cats.length) { var rc = r[10].split('|'), ok = false; for (var c = 0; c < cats.length; c++) if (rc.indexOf(cats[c]) >= 0) { ok = true; break; } if (!ok) continue; }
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
    return {
      total: hits.length,
      items: hits.slice(0, n).map(function (h) {
        var o = JSON.parse(self._f(h.i)[2]);
        if (h.d2 != null) o.d = Math.round(km(la, ln, +C[h.i][2], +C[h.i][3]) * 1000) / 1000;
        return o;
      })
    };
  };

  /* ---------- En la web: de lo que llega a registros completos ---------- */
  function hidratar(o, parcial) {
    var r = {
      id: o.id, nombre: o.nombre || '', coleccion: o.coleccion || 'espana', provincia: o.provincia || '', provCode: o.provCode || '',
      localidad: o.localidad || '', zona: o.zona || '', lat: o.lat == null ? null : +o.lat, lng: o.lng == null ? null : +o.lng,
      tipoCocina: o.tipoCocina || '', direccion: o.direccion || '', categorias: o.categorias || [], precio: o.precio || 0,
      nota: o.nota || '', recomendadoPor: o.recomendadoPor || '', urlMaps: o.urlMaps || '', web: o.web || '',
      fechaAlta: o.fechaAlta ? TB.parseDate(o.fechaAlta) : null, notaEn: o.notaEn || '', quePedir: o.quePedir || '', quePedirEn: o.quePedirEn || '',
      probado: !!o.probado, verificado: o.verificado ? TB.parseDate(o.verificado) : null, reserva: o.reserva || '', foto: o.foto || '',
      pendiente: !!o.pendiente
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

  TB.Datos = { limpiarAviso: limpiarAviso, unirPestanas: unirPestanas, esPrivada: esPrivada, preparar: preparar, Motor: Motor, hidratar: hidratar, MAX: MAX,
    huella: huella, rotar: rotar, diaNum: diaNum, tarjeta: function (r) { return pick(r, TARJETA); } };
})(typeof window !== 'undefined' ? window : globalThis);
