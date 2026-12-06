/* ============================================================
   ROBOT DE REVISIÓN · archivo aparte, en el mismo Apps Script de tu hoja
   (Extensiones → Apps Script → «+» junto a Archivos → Secuencia de comandos →
    llámalo Robot → pega todo esto → Guardar)

   Qué hace, solo y de golpe (sin que tengas que decirle «sigue»):
   1. Busca en Google cada sitio de tu lista: todas las filas, también Carretera, Portugal e Italia.
   2. Te dice cuáles están cerrados, cuáles no encuentra y cuáles tienen el punto o la provincia mal.
   3. Propone lo que falta: localidad, dirección, coordenadas, tipo de cocina, barrio, web y precio.
   4. Lo apunta en la pestaña «Privada · Revisión Google» (privada: nunca sale en la web).
   5. Tú decides: marcas ✔ y el menú pasa a tu lista SOLO lo que estaba vacío.
   Nunca borra ni cambia nada de tu lista por su cuenta.

   Coste: Google da gratis cada mes 5.000 búsquedas y 1.000 consultas de web y precio.
   El robot se para antes de esos topes y sigue solo el mes siguiente.
   Si quieres terminar antes pagando (unos 2 céntimos por sitio), sube los topes de abajo.
   ============================================================ */

var ROBOT_TOPE_BUSQUEDAS = 4900;   // búsquedas al mes (gratis hasta 5.000)
var ROBOT_TOPE_DETALLES = 990;     // consultas de web y precio al mes (gratis hasta 1.000)
var ROBOT_POR_MINUTO = 300;        // ritmo máximo de consultas
var ROBOT_DIAS_GOOGLE = 30;        // días que se guardan los datos de Google (lo piden sus condiciones)
var ROBOT_PESTANA = 'Privada · Revisión Google';

/* ---------- Instalación y menú ---------- */
// Ejecútala UNA vez desde el editor (desplegable de funciones → instalarRobot → Ejecutar)
function instalarRobot() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ya = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'menuRobot'; });
  if (!ya) ScriptApp.newTrigger('menuRobot').forSpreadsheet(ss).onOpen().create();
  Logger.log('Robot instalado. Vuelve a la hoja y recárgala: verás el menú «Robot».');
}

function menuRobot() {
  SpreadsheetApp.getUi().createMenu('Robot')
    .addItem('1. Poner la clave de Google', 'robotClave')
    .addItem('2. Revisar toda la lista', 'robotEmpezar')
    .addSeparator()
    .addItem('Ver cómo va', 'robotEstado')
    .addItem('Parar', 'robotParar')
    .addSeparator()
    .addItem('Marcar ✔ las seguras', 'robotMarcarSeguras')
    .addItem('Pasar lo marcado ✔ a la lista', 'robotPasarALista')
    .addSeparator()
    .addItem('Aplicar arreglos del chequeo', 'robotAplicarArreglos')
    .addToUi();
}

function robotClave() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Clave de Google', 'Pega la clave de la API de Google Places (empieza por AIza…). Se guarda escondida en el script, no en la hoja.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var k = String(r.getResponseText() || '').trim();
  if (!/^AIza[0-9A-Za-z_\-]{30,}$/.test(k)) { ui.alert('Eso no parece una clave de Google (empieza por AIza y es larga). No he guardado nada.'); return; }
  PropertiesService.getScriptProperties().setProperty('PLACES_CLAVE', k);
  ui.alert('Clave guardada. Ahora: Robot → 2. Revisar toda la lista.');
}

function robotEmpezar() {
  var ui = SpreadsheetApp.getUi(), P = PropertiesService.getScriptProperties();
  if (!P.getProperty('PLACES_CLAVE')) { ui.alert('Primero: Robot → 1. Poner la clave de Google.'); return; }
  var total = rbLeerLista_().length;
  P.setProperty('RB_FASE', 'buscar'); P.deleteProperty('RB_ERROR'); P.deleteProperty('RB_FALLOS');
  P.setProperty('RB_INICIO', String(Date.now()));
  rbTriggerTrabajo_('rapido');
  rbTrigger_('robotLimpiar', function (b) { return b.timeBased().everyDays(1).atHour(4); });
  rbPestana_();
  robotTrabajar(40 * 1000);   // un primer trozo ahora, para que veas filas enseguida
  ui.alert('Robot en marcha',
    'Va a revisar ' + total + ' sitios él solo, unos 300 por minuto, en tandas cada 5 minutos.\n\n' +
    'Puedes cerrar la hoja. Te mando un email al terminar.\n' +
    'Lo verás en la pestaña «' + ROBOT_PESTANA + '». Mientras trabaja, mejor no edites esa pestaña.', ui.ButtonSet.OK);
}

function robotParar() {
  rbBorrarTriggers_('robotTrabajar');
  PropertiesService.getScriptProperties().setProperty('RB_FASE', 'parado');
  SpreadsheetApp.getUi().alert('Robot parado. Lo hecho se queda en la pestaña. Para seguir: Robot → 2. Revisar toda la lista (no repite lo ya revisado).');
}

function robotEstado() {
  var P = PropertiesService.getScriptProperties(), h = rbPestana_(), filas = rbFilasRevision_(h);
  var total = rbLeerLista_().length, prio = [0, 0, 0, 0, 0], det = 0;
  filas.forEach(function (f) { prio[+f.v[RC.prio] || 0]++; if (String(f.v[RC.det]).indexOf('hecho') === 0) det++; });
  rbMes_();
  var fase = { buscar: 'buscando en Google', detalles: 'consultando web y precio', esperando: 'esperando al mes que viene (tope gratis alcanzado)', fin: 'terminado', parado: 'parado', error: 'parado por un error' }[P.getProperty('RB_FASE')] || 'sin empezar';
  SpreadsheetApp.getUi().alert('Cómo va el robot',
    'Estado: ' + fase + (P.getProperty('RB_ERROR') ? '\nError: ' + P.getProperty('RB_ERROR') : '') + '\n\n' +
    'Revisados: ' + filas.length + ' de ' + total + '\nWeb y precio consultados: ' + det + '\n\n' +
    'Cerrados según Google: ' + prio[1] + '\nPara mirar con calma: ' + prio[2] + '\nProbables: ' + prio[3] + '\nSeguros: ' + prio[4] + '\n\n' +
    'Este mes: ' + (+P.getProperty('RB_N_BUSQ') || 0) + ' búsquedas (tope ' + ROBOT_TOPE_BUSQUEDAS + ') y ' + (+P.getProperty('RB_N_DET') || 0) + ' consultas de web y precio (tope ' + ROBOT_TOPE_DETALLES + ').',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

/* ---------- Columnas de la pestaña de revisión ---------- */
var RB_CABECERA = ['Prioridad', 'Avisos', 'Confianza', 'Nombre en tu lista', 'Localidad', 'Provincia o país',
  'Nombre en Google', 'Dirección en Google', 'Distancia (m)', 'Estado en Google',
  'Propuesta: localidad', 'Propuesta: dirección', 'Propuesta: coordenadas', 'Propuesta: tipo de cocina', 'Propuesta: barrio',
  'Propuesta: web', 'Propuesta: precio', 'Propuesta: estado',
  'Ver en Google Maps', '✔ Pasar a la lista', 'Pasado el', 'Clave', 'place_id', 'Consultado el', 'Web y precio', 'Dónde está en tu hoja'];
var RC = { prio: 0, avisos: 1, conf: 2, nombre: 3, loc: 4, prov: 5, gNombre: 6, gDir: 7, dist: 8, gEstado: 9,
  pLoc: 10, pDir: 11, pCoord: 12, pTipo: 13, pZona: 14, pWeb: 15, pPrecio: 16, pEstado: 17,
  link: 18, ok: 19, hecho: 20, clave: 21, pid: 22, fecha: 23, det: 24, donde: 25 };
var RB_PROPUESTAS = [[RC.pLoc, 'localidad'], [RC.pDir, 'direccion'], [RC.pCoord, 'coordenadas'], [RC.pTipo, 'tipo_cocina'],
  [RC.pZona, 'zona'], [RC.pWeb, 'web'], [RC.pPrecio, 'precio'], [RC.pEstado, 'estado']];
var RB_COLOR = ['#ffffff', '#f4c7c3', '#fce8b2', '#fff2cc', '#d9ead3'];

function rbPestana_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), h = ss.getSheetByName(ROBOT_PESTANA);
  if (h) return h;
  h = ss.insertSheet(ROBOT_PESTANA);
  h.getRange(1, 1, 1, RB_CABECERA.length).setValues([RB_CABECERA]).setFontWeight('bold').setBackground('#eeeeee');
  h.setFrozenRows(1);
  h.setColumnWidths(1, 1, 70); h.setColumnWidth(2, 320); h.setColumnWidths(4, 15, 150);
  h.hideColumns(RC.clave + 1, 2);
  return h;
}

function rbFilasRevision_(h) {
  var n = h.getLastRow() - 1;
  if (n < 1) return [];
  return h.getRange(2, 1, n, RB_CABECERA.length).getValues().map(function (v, i) { return { fila: i + 2, v: v }; });
}

/* ---------- Leer tu lista (igual que el portero: se salta las pestañas privadas) ---------- */
var RB_CAMPOS = ['nombre', 'coleccion', 'provincia', 'localidad', 'zona', 'coordenadas', 'tipo_cocina', 'precio', 'direccion', 'web', 'url_maps', 'estado'];

function rbLeerLista_() {
  var out = [], vistas = {};
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (h) {
    var nombre = h.getName();
    if (TB.Datos.esPrivada(nombre)) return;
    var vals = h.getDataRange().getDisplayValues();
    if (vals.length < 2) return;
    var m = TB.headerMap(vals[0]);
    if (m.nombre == null) return;
    for (var i = 1; i < vals.length; i++) {
      var r = vals[i];
      if (!String(r[m.nombre] || '').trim()) continue;
      var o = { hoja: nombre, fila: i + 1, m: m };
      RB_CAMPOS.forEach(function (k) { o[k] = m[k] == null ? '' : String(r[m[k]] == null ? '' : r[m[k]]).trim(); });
      if (m.provincia == null) o.provincia = nombre;
      var cid = /cid=(\d+)/.exec(o.url_maps);
      var clave = cid ? 'cid:' + cid[1] : 'n:' + TB.norm(o.nombre) + '|' + TB.norm(o.localidad || o.provincia);
      vistas[clave] = (vistas[clave] || 0) + 1;
      o.clave = vistas[clave] > 1 ? clave + '#' + vistas[clave] : clave;
      out.push(o);
    }
  });
  return out;
}

function rbPais_(o) {
  var c = TB.norm(o.coleccion);
  return c.indexOf('portugal') >= 0 ? ['Portugal', 'pt'] : c.indexOf('italia') >= 0 ? ['Italia', 'it'] : ['España', 'es'];
}

/* ---------- El trabajo (lo lanza el reloj cada 5 minutos) ---------- */
function robotTrabajar(limiteMs) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  var P = PropertiesService.getScriptProperties();
  try {
    var hasta = Date.now() + (typeof limiteMs === 'number' ? limiteMs : 4 * 60 * 1000);
    rbMes_();
    var fase = P.getProperty('RB_FASE');
    if (fase === 'esperando') {
      var antes = P.getProperty('RB_FASE_ANTES') || 'buscar';
      var lleno = antes === 'buscar' ? (+P.getProperty('RB_N_BUSQ') || 0) >= ROBOT_TOPE_BUSQUEDAS : (+P.getProperty('RB_N_DET') || 0) >= ROBOT_TOPE_DETALLES;
      if (lleno) return;   // sigue el tope de este mes: espera al día 1
      fase = antes; P.setProperty('RB_FASE', fase); rbTriggerTrabajo_('rapido');
    }
    if (fase === 'buscar') {
      var r = rbBuscar_(hasta);
      if (r === 'hecho') { P.setProperty('RB_FASE', 'detalles'); rbOrdenar_(); fase = 'detalles'; }
      else if (r === 'tope') return rbEsperar_('buscar');
    }
    if (fase === 'detalles' && Date.now() < hasta) {
      var d = rbDetalles_(hasta);
      if (d === 'hecho') return rbTerminar_();
      if (d === 'tope') return rbEsperar_('detalles');
    }
  } catch (e) {
    if (e && e.rbFatal) {
      P.setProperty('RB_FASE', 'error'); P.setProperty('RB_ERROR', e.message);
      rbBorrarTriggers_('robotTrabajar');
      rbEmail_('El robot se ha parado: hace falta revisar la clave de Google',
        'Google ha contestado: ' + e.message + '\n\nLo normal es que la clave esté mal copiada, que falte activar «Places API (New)» o la facturación en Google Cloud.\n' +
        'Cuando lo arregles: Robot → 2. Revisar toda la lista (sigue donde lo dejó).');
    } else throw e;
  } finally { lock.releaseLock(); }
}

var RB_MASCARA = 'places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus,' +
  'places.primaryType,places.primaryTypeDisplayName,places.googleMapsUri,places.addressComponents';   // todo del tramo «Pro» (5.000 gratis al mes)

function rbBuscar_(hasta) {
  var P = PropertiesService.getScriptProperties(), clave = P.getProperty('PLACES_CLAVE');
  var h = rbPestana_(), hechas = {};
  rbFilasRevision_(h).forEach(function (f) { hechas[f.v[RC.clave]] = 1; });
  var fallos = JSON.parse(P.getProperty('RB_FALLOS') || '{}');
  var pendientes = rbLeerLista_().filter(function (o) { return !hechas[o.clave]; });
  // primero lo que ya se ve en la web, luego los pendientes del Plus
  pendientes.sort(function (a, b) { return (/pendiente/i.test(a.estado) ? 1 : 0) - (/pendiente/i.test(b.estado) ? 1 : 0); });
  var nuevas = [], t0 = Date.now(), hechasAhora = 0, TANDA = 10;
  for (var i = 0; i < pendientes.length; i += TANDA) {
    if (Date.now() > hasta) break;
    var usadas = +P.getProperty('RB_N_BUSQ') || 0;
    if (usadas >= ROBOT_TOPE_BUSQUEDAS) { rbEscribir_(h, nuevas); return 'tope'; }
    var tanda = pendientes.slice(i, i + Math.min(TANDA, ROBOT_TOPE_BUSQUEDAS - usadas));
    var resp = UrlFetchApp.fetchAll(tanda.map(function (o) { return rbPeticionBuscar_(o, clave); }));
    var cobradas = 0, frenar = false, fatal = null;
    resp.forEach(function (res, j) {
      var o = tanda[j], code = res.getResponseCode(), txt = res.getContentText();
      if (code === 200) { cobradas++; nuevas.push(rbFila_(o, JSON.parse(txt || '{}').places || [])); return; }
      if (fatal || code === 429) { frenar = true; return; }
      try { rbSiFatal_(code, txt); } catch (e) { fatal = e; return; }
      fallos[o.clave] = (fallos[o.clave] || 0) + 1;
      if (fallos[o.clave] >= 3) { nuevas.push(rbFilaError_(o, 'Google dio error ' + code + ' tres veces')); delete fallos[o.clave]; }
    });
    P.setProperty('RB_N_BUSQ', String(usadas + cobradas));
    if (fatal) { rbEscribir_(h, nuevas); P.setProperty('RB_FALLOS', JSON.stringify(fallos)); throw fatal; }
    hechasAhora += tanda.length;
    if (nuevas.length >= 100) { rbEscribir_(h, nuevas); nuevas = []; }
    if (frenar) break;
    var espera = hechasAhora * 60000 / ROBOT_POR_MINUTO - (Date.now() - t0);   // no pasar del ritmo
    if (espera > 0) Utilities.sleep(Math.min(espera, Math.max(0, hasta - Date.now())));
  }
  rbEscribir_(h, nuevas);
  P.setProperty('RB_FALLOS', JSON.stringify(fallos));
  var ya = {}; rbFilasRevision_(h).forEach(function (f) { ya[f.v[RC.clave]] = 1; });
  return pendientes.some(function (o) { return !ya[o.clave]; }) ? 'sigue' : 'hecho';
}

function rbSiFatal_(code, txt) {
  if (code === 403 || code === 401 || (code === 400 && /API.?key|API_KEY|billing|facturaci/i.test(txt))) {
    var msg = ''; try { msg = JSON.parse(txt).error.message; } catch (e) { msg = String(txt).slice(0, 200); }
    var err = new Error('(' + code + ') ' + msg); err.rbFatal = true; throw err;
  }
}

function rbPeticionBuscar_(o, clave) {
  var pais = rbPais_(o), c = TB.parseCoords(o.coordenadas), donde = o.localidad || (pais[1] === 'es' ? o.provincia : '');
  var q = o.nombre + (donde ? ', ' + donde : '');
  var cuerpo = { textQuery: q, languageCode: 'es', regionCode: pais[1], pageSize: 5 };
  if (c) cuerpo.locationBias = { circle: { center: { latitude: c[0], longitude: c[1] }, radius: 3000 } };
  else cuerpo.textQuery = o.nombre + ', ' + (o.direccion || [o.localidad, o.provincia].filter(String).join(', ')) + ', ' + pais[0];
  return { url: 'https://places.googleapis.com/v1/places:searchText', method: 'post', contentType: 'application/json',
    payload: JSON.stringify(cuerpo), headers: { 'X-Goog-Api-Key': clave, 'X-Goog-FieldMask': RB_MASCARA }, muteHttpExceptions: true };
}

/* ---------- Comparar tu sitio con lo que dice Google ---------- */
var RB_VACIAS = ['restaurante', 'restaurant', 'ristorante', 'bar', 'cafeteria', 'cafe', 'taberna', 'meson', 'casa', 'asador', 'el', 'la', 'los', 'las',
  'de', 'del', 'y', 'the', 'trattoria', 'osteria', 'pizzeria', 'tasca', 'cerveceria', 'marisqueria', 'hotel', 'hostal', 'sidreria', 'bodega', 'bodegas', 'o', 'a', 'da', 'do', 'di'];
function rbPalabras_(s) {
  var w = TB.norm(s).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter(String);
  var u = w.filter(function (x) { return RB_VACIAS.indexOf(x) < 0; });
  return u.length ? u : w;
}
function rbParecido_(a, b) {
  var A = rbPalabras_(a), B = rbPalabras_(b);
  if (!A.length || !B.length) return 0;
  var comun = A.filter(function (w) {
    return B.some(function (v) { return v === w || (w.length > 3 && v.length > 3 && (v.indexOf(w) === 0 || w.indexOf(v) === 0)); });
  }).length;
  var lo = Math.min(A.length, B.length), hi = Math.max(A.length, B.length);
  return Math.min(1, comun / lo) * (0.75 + 0.25 * lo / hi);
}
function rbMetros_(a, b) {
  var R = 6371000, p = Math.PI / 180, x = Math.sin((b[0] - a[0]) * p / 2), y = Math.sin((b[1] - a[1]) * p / 2);
  return Math.round(2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a[0] * p) * Math.cos(b[0] * p) * y * y)));
}
function rbComponente_(lugar, tipos) {
  var cs = lugar.addressComponents || [];
  for (var t = 0; t < tipos.length; t++)
    for (var i = 0; i < cs.length; i++) if ((cs[i].types || []).indexOf(tipos[t]) >= 0) return cs[i].longText || '';
  return '';
}

var RB_TIPOS = {
  seafood_restaurant: 'Marisco', spanish_restaurant: 'Tradicional', tapas_restaurant: 'Tapas', italian_restaurant: 'Italiana', pizza_restaurant: 'Pizzería',
  japanese_restaurant: 'Japonesa', sushi_restaurant: 'Japonesa (sushi)', ramen_restaurant: 'Japonesa (ramen)', chinese_restaurant: 'China',
  indian_restaurant: 'India', mexican_restaurant: 'Mexicana', thai_restaurant: 'Tailandesa', vietnamese_restaurant: 'Vietnamita', korean_restaurant: 'Coreana',
  peruvian_restaurant: 'Peruana', argentinian_restaurant: 'Argentina', steak_house: 'Carnes a la brasa', barbecue_restaurant: 'Carnes a la brasa',
  bar_and_grill: 'Carnes a la brasa', hamburger_restaurant: 'Hamburguesas', mediterranean_restaurant: 'Mediterránea', vegetarian_restaurant: 'Vegetariana',
  vegan_restaurant: 'Vegana', wine_bar: 'Vinoteca', cafe: 'Cafetería', coffee_shop: 'Cafetería', bakery: 'Panadería', ice_cream_shop: 'Heladería',
  dessert_shop: 'Pastelería y postres', confectionery: 'Pastelería', brunch_restaurant: 'Desayunos y brunch', breakfast_restaurant: 'Desayunos', fine_dining_restaurant: 'Alta cocina',
  french_restaurant: 'Francesa', greek_restaurant: 'Griega mediterránea', turkish_restaurant: 'Turca (internacional)', lebanese_restaurant: 'Libanesa', middle_eastern_restaurant: 'Oriente Medio (internacional)',
  american_restaurant: 'Americana', brazilian_restaurant: 'Brasileña (latinoamericana)', african_restaurant: 'Africana (internacional)', sandwich_shop: 'Bocadillos', gastropub: 'Gastrobar',
  portuguese_restaurant: 'Portuguesa', basque_restaurant: 'Vasca', galician_restaurant: 'Gallega', asturian_restaurant: 'Asturiana', catalan_restaurant: 'Catalana'
};
var RB_GENERICOS = ['restaurant', 'food', 'point_of_interest', 'establishment', 'bar', 'pub', 'meal_takeaway', 'store', 'lodging', 'hotel'];
function rbTipo_(lugar) {
  if (RB_TIPOS[lugar.primaryType]) return RB_TIPOS[lugar.primaryType];
  if (!lugar.primaryType || RB_GENERICOS.indexOf(lugar.primaryType) >= 0) return '';   // «restaurante» o «bar» a secas no dicen nada
  var t = String((lugar.primaryTypeDisplayName || {}).text || '').replace(/^Restaurante\s+(de\s+)?/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

function rbEnlace_(id) { return id ? '=HYPERLINK("https://www.google.com/maps/place/?q=place_id:' + id + '","Abrir")' : ''; }
function rbTexto_(v) { v = String(v == null ? '' : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function rbElegir_(o, lugares) {
  var mio = TB.parseCoords(o.coordenadas), cid = /[?&]cid=(\d+)/.exec(o.url_maps), mejor = null;
  lugares.forEach(function (l) {
    var s = rbParecido_(o.nombre, (l.displayName || {}).text || '');
    var d = mio && l.location ? rbMetros_(mio, [l.location.latitude, l.location.longitude]) : null;
    var su = /[?&]cid=(\d+)/.exec(l.googleMapsUri || ''), misma = !!(cid && su && su[1] === cid[1]);
    var punt = misma ? 1000 : s * 60 + (d == null ? 20 : Math.max(0, 40 - d / 50));
    if (!mejor || punt > mejor.punt) mejor = { l: l, s: s, d: d, misma: misma, punt: punt };
  });
  if (mejor) mejor.conf = mejor.misma ? 'Alta (misma ficha)' :
    (mejor.s >= 0.8 && mejor.d != null && mejor.d <= 300) ? 'Alta' :
    (mejor.s >= 0.5 && (mejor.d == null || mejor.d <= 1500)) ? 'Media' : 'Baja';
  return mejor;
}

function rbFila_(o, lugares) {
  var v = rbFilaVacia_(o), m = rbElegir_(o, lugares), avisos = [], prio = 4;
  if (!m) { v[RC.conf] = 'Sin resultado'; v[RC.avisos] = 'Google no lo encuentra: ¿cerrado, cambio de nombre o nombre mal escrito?'; v[RC.prio] = 2; return v; }
  var l = m.l, fiable = m.conf !== 'Baja';
  v[RC.conf] = m.conf; v[RC.gNombre] = rbTexto_((l.displayName || {}).text); v[RC.gDir] = rbTexto_(l.formattedAddress);
  v[RC.dist] = m.d == null ? '' : m.d; v[RC.gEstado] = { OPERATIONAL: 'Abierto', CLOSED_TEMPORARILY: 'Cerrado temporalmente', CLOSED_PERMANENTLY: 'CERRADO' }[l.businessStatus] || '';
  v[RC.pid] = l.id || ''; v[RC.link] = rbEnlace_(l.id);
  if (!fiable) { avisos.push('Lo más parecido en Google es «' + ((l.displayName || {}).text || '') + '»: ¿es el mismo sitio?'); prio = 2; }
  if (fiable && l.businessStatus === 'CLOSED_PERMANENTLY') { avisos.push('CERRADO DEFINITIVAMENTE según Google'); prio = 1; v[RC.pEstado] = /cerrad/i.test(o.estado) ? '' : 'cerrado'; }
  if (fiable && l.businessStatus === 'CLOSED_TEMPORARILY') { avisos.push('Cerrado temporalmente según Google'); prio = Math.min(prio, 2); }
  if (fiable && m.d != null && m.d > 500) { avisos.push('Tu punto está a ' + (m.d >= 1000 ? (m.d / 1000).toFixed(1).replace('.', ',') + ' km' : m.d + ' m') + ' del de Google'); prio = Math.min(prio, 2); }
  if (m.misma && m.s < 0.5) { avisos.push('En Google ahora se llama «' + ((l.displayName || {}).text || '') + '»'); prio = Math.min(prio, 2); }
  var esEsp = rbPais_(o)[1] === 'es';
  if (fiable && esEsp) {
    var pg = TB.findProvince(rbComponente_(l, ['administrative_area_level_2'])), pm = TB.findProvince(o.provincia);
    if (pg && pm && pg.code !== pm.code) { avisos.push('Google lo pone en ' + pg.name + ', no en ' + pm.name); prio = Math.min(prio, 2); }
  }
  if (prio === 4 && m.conf === 'Media') prio = 3;
  if (fiable) {
    var loc = rbComponente_(l, ['locality', 'postal_town', 'administrative_area_level_3']);
    if (!o.localidad && loc) v[RC.pLoc] = rbTexto_(loc);
    if (!o.direccion && l.formattedAddress) v[RC.pDir] = rbTexto_(String(l.formattedAddress).replace(/,\s*(España|Spain|Portugal|Italia|Italy)$/, ''));
    if (!TB.parseCoords(o.coordenadas) && l.location) v[RC.pCoord] = l.location.latitude.toFixed(6) + ', ' + l.location.longitude.toFixed(6);
    if (!o.tipo_cocina) v[RC.pTipo] = rbTexto_(rbTipo_(l));
    var barrio = rbComponente_(l, ['neighborhood', 'sublocality_level_1', 'sublocality']);
    if (!o.zona && barrio && TB.norm(barrio) !== TB.norm(loc)) v[RC.pZona] = rbTexto_(barrio);
  }
  v[RC.det] = !fiable || l.businessStatus === 'CLOSED_PERMANENTLY' ? 'no hace falta' : (o.web && o.precio ? 'no hace falta' : '');
  v[RC.avisos] = avisos.join(' · ');
  v[RC.prio] = prio;
  return v;
}

function rbFilaVacia_(o) {
  var v = RB_CABECERA.map(function () { return ''; });
  v[RC.nombre] = rbTexto_(o.nombre); v[RC.loc] = rbTexto_(o.localidad); v[RC.prov] = rbTexto_(o.provincia || o.coleccion);
  v[RC.clave] = o.clave; v[RC.fecha] = new Date(); v[RC.ok] = false; v[RC.donde] = o.hoja + ' · fila ' + o.fila;
  v[RC.det] = 'no hace falta';
  return v;
}
function rbFilaError_(o, txt) { var v = rbFilaVacia_(o); v[RC.prio] = 2; v[RC.conf] = 'Error'; v[RC.avisos] = txt; return v; }

function rbEscribir_(h, filas) {
  if (!filas.length) return;
  var desde = h.getLastRow() + 1;
  h.getRange(desde, 1, filas.length, RB_CABECERA.length).setValues(filas);
  h.getRange(desde, RC.ok + 1, filas.length, 1).insertCheckboxes();
  h.getRange(desde, RC.prio + 1, filas.length, 1).setBackgrounds(filas.map(function (f) { return [RB_COLOR[+f[RC.prio] || 0]]; }));
}

/* ---------- Segunda vuelta: web y precio (tramo «Enterprise», 1.000 gratis al mes) ---------- */
function rbDetalles_(hasta) {
  var P = PropertiesService.getScriptProperties(), clave = P.getProperty('PLACES_CLAVE'), h = rbPestana_();
  var lista = {}; rbLeerLista_().forEach(function (o) { lista[o.clave] = o; });
  var filas = rbFilasRevision_(h), pend = filas.filter(function (f) { return f.v[RC.det] === '' && f.v[RC.pid]; });
  // primero lo que ya se ve en la web y lo más seguro
  pend.sort(function (a, b) {
    var pa = /pendiente/i.test((lista[a.v[RC.clave]] || {}).estado) ? 1 : 0, pb = /pendiente/i.test((lista[b.v[RC.clave]] || {}).estado) ? 1 : 0;
    return pa - pb || (+b.v[RC.prio] || 0) - (+a.v[RC.prio] || 0);
  });
  var cambios = false, t0 = Date.now(), hechas = 0;
  for (var i = 0; i < pend.length; i += 10) {
    if (Date.now() > hasta) break;
    var usadas = +P.getProperty('RB_N_DET') || 0;
    if (usadas >= ROBOT_TOPE_DETALLES) { rbGuardarDetalles_(h, filas, cambios); return 'tope'; }
    var tanda = pend.slice(i, i + Math.min(10, ROBOT_TOPE_DETALLES - usadas));
    var resp = UrlFetchApp.fetchAll(tanda.map(function (f) {
      return { url: 'https://places.googleapis.com/v1/places/' + encodeURIComponent(f.v[RC.pid]) + '?languageCode=es', method: 'get',
        headers: { 'X-Goog-Api-Key': clave, 'X-Goog-FieldMask': 'websiteUri,priceLevel,priceRange' }, muteHttpExceptions: true };
    }));
    var cobradas = 0, frenar = false;
    resp.forEach(function (res, j) {
      var f = tanda[j], code = res.getResponseCode(), txt = res.getContentText(), o = lista[f.v[RC.clave]] || {};
      if (code === 429 || frenar) { frenar = true; return; }
      rbSiFatal_(code, txt);
      cambios = true;
      if (code !== 200) { f.v[RC.det] = 'error ' + code; return; }
      cobradas++;
      var d = JSON.parse(txt || '{}'), notas = [];
      if (!o.web && d.websiteUri) f.v[RC.pWeb] = rbTexto_(rbLimpiarWeb_(d.websiteUri));
      var pr = rbPrecio_(d);
      if (pr) { notas.push(pr.nota); if (!o.precio) f.v[RC.pPrecio] = pr.v; }
      f.v[RC.det] = 'hecho' + (notas.length ? ' · ' + notas.join(' · ') : (d.websiteUri ? '' : ' · Google no tiene web ni precio'));
    });
    P.setProperty('RB_N_DET', String(usadas + cobradas));
    hechas += tanda.length;
    if (frenar) break;
    var espera = hechas * 60000 / ROBOT_POR_MINUTO - (Date.now() - t0);
    if (espera > 0) Utilities.sleep(Math.min(espera, Math.max(0, hasta - Date.now())));
  }
  rbGuardarDetalles_(h, filas, cambios);
  return filas.some(function (f) { return f.v[RC.det] === '' && f.v[RC.pid]; }) ? 'sigue' : 'hecho';
}
function rbGuardarDetalles_(h, filas, cambios) {
  if (!cambios || !filas.length) return;
  h.getRange(2, RC.pWeb + 1, filas.length, 2).setValues(filas.map(function (f) { return [f.v[RC.pWeb], f.v[RC.pPrecio]]; }));
  h.getRange(2, RC.det + 1, filas.length, 1).setValues(filas.map(function (f) { return [f.v[RC.det]]; }));
}
function rbLimpiarWeb_(u) {
  return String(u).replace(/([?&])(utm_[a-z]+|fbclid|gclid|y_source|igshid)=[^&#]*/gi, '$1').replace(/[?&]+$/, '').replace(/\?&/, '?');
}
function rbPrecio_(d) {
  var r = d.priceRange || {}, a = r.startPrice && r.startPrice.units != null ? +r.startPrice.units : null, b = r.endPrice && r.endPrice.units != null ? +r.endPrice.units : null;
  if (a != null || b != null) {
    var medio = a != null && b != null ? (a + b) / 2 : (a != null ? a * 1.25 : b * 0.8);
    return { v: medio < 15 ? '€' : medio < 30 ? '€€' : medio < 60 ? '€€€' : '€€€€', nota: 'Google: ' + (a != null ? a : '') + (b != null ? '–' + b : '+') + ' € por persona' };
  }
  var n = { PRICE_LEVEL_INEXPENSIVE: '€', PRICE_LEVEL_MODERATE: '€€', PRICE_LEVEL_EXPENSIVE: '€€€', PRICE_LEVEL_VERY_EXPENSIVE: '€€€€' }[d.priceLevel];
  return n ? { v: n, nota: 'Google: nivel ' + n } : null;
}

/* ---------- Final, topes y reloj ---------- */
function rbOrdenar_() {
  var h = rbPestana_(), n = h.getLastRow() - 1;
  if (n > 1) h.getRange(2, 1, n, RB_CABECERA.length).sort([{ column: RC.prio + 1, ascending: true }, { column: RC.prov + 1, ascending: true }, { column: RC.loc + 1, ascending: true }]);
}

function rbTerminar_() {
  var P = PropertiesService.getScriptProperties();
  P.setProperty('RB_FASE', 'fin');
  rbBorrarTriggers_('robotTrabajar');
  rbOrdenar_();
  var filas = rbFilasRevision_(rbPestana_()), prio = [0, 0, 0, 0, 0], props = 0;
  filas.forEach(function (f) { prio[+f.v[RC.prio] || 0]++; if (RB_PROPUESTAS.some(function (p) { return f.v[p[0]] !== ''; })) props++; });
  var url = SpreadsheetApp.getActiveSpreadsheet().getUrl() + '#gid=' + rbPestana_().getSheetId();
  rbEmail_('Revisión terminada: ' + prio[1] + ' cerrados y ' + prio[2] + ' para mirar',
    'He revisado ' + filas.length + ' sitios con Google.\n\n' +
    '🔴 Cerrados según Google: ' + prio[1] + '\n🟠 Para mirar con calma: ' + prio[2] + '\n🟡 Probables (confianza media): ' + prio[3] + '\n🟢 Seguros: ' + prio[4] + '\n' +
    'Con algo que completar: ' + props + '\n\n' +
    'Cómo seguir:\n1. Mira los rojos y naranjas (están arriba).\n2. Robot → Marcar ✔ las seguras.\n3. Marca ✔ a mano los demás que te convenzan (puedes corregir antes las propuestas).\n4. Robot → Pasar lo marcado ✔ a la lista.\n\n' +
    'Los datos de Google se borran solos a los ' + ROBOT_DIAS_GOOGLE + ' días (lo piden sus condiciones): revisa antes.\n\n' + url);
}

function rbEsperar_(fase) {
  var P = PropertiesService.getScriptProperties();
  P.setProperty('RB_FASE', 'esperando'); P.setProperty('RB_FASE_ANTES', fase);
  rbTriggerTrabajo_('diario');
  if (P.getProperty('RB_AVISO_TOPE') !== P.getProperty('RB_MES')) {
    P.setProperty('RB_AVISO_TOPE', P.getProperty('RB_MES'));
    rbEmail_('Robot en pausa hasta el mes que viene (tope gratis)',
      'He llegado al tope gratis de Google de este mes (' + (fase === 'buscar' ? 'búsquedas' : 'consultas de web y precio') + ').\n' +
      'Sigo solo el día 1. Lo hecho ya está en la pestaña y puedes ir revisándolo.\n\n' +
      'Si prefieres terminar ya pagando, sube ROBOT_TOPE_' + (fase === 'buscar' ? 'BUSQUEDAS' : 'DETALLES') + ' en el archivo Robot y vuelve a darle a «Revisar toda la lista».');
  }
}

function rbMes_() {
  var P = PropertiesService.getScriptProperties(), mes = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  if (P.getProperty('RB_MES') !== mes) { P.setProperty('RB_MES', mes); P.setProperty('RB_N_BUSQ', '0'); P.setProperty('RB_N_DET', '0'); }
}

function rbTriggerTrabajo_(ritmo) {
  rbBorrarTriggers_('robotTrabajar');
  rbTrigger_('robotTrabajar', function (b) { return ritmo === 'diario' ? b.timeBased().everyDays(1).atHour(6) : b.timeBased().everyMinutes(5); });
}
function rbTrigger_(fn, hacer) {
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === fn; })) return;
  hacer(ScriptApp.newTrigger(fn)).create();
}
function rbBorrarTriggers_(fn) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t); });
}
function rbEmail_(asunto, cuerpo) {
  var para = PropertiesService.getScriptProperties().getProperty('EMAIL_AVISOS') || Session.getEffectiveUser().getEmail();
  if (para) try { MailApp.sendEmail({ to: para, subject: '[TabiBite] ' + asunto, body: cuerpo, name: 'TabiBite · robot' }); } catch (e) { }
}

/* ---------- Tus decisiones ---------- */
function robotMarcarSeguras() {
  var h = rbPestana_(), filas = rbFilasRevision_(h), n = 0;
  if (!filas.length) return;
  var ok = filas.map(function (f) {
    var seguro = +f.v[RC.prio] === 4 && !f.v[RC.hecho] && RB_PROPUESTAS.some(function (p) { return f.v[p[0]] !== ''; });
    if (seguro && f.v[RC.ok] !== true) n++;
    return [f.v[RC.ok] === true || seguro];
  });
  h.getRange(2, RC.ok + 1, filas.length, 1).setValues(ok);
  SpreadsheetApp.getUi().alert('He marcado ✔ ' + n + ' filas seguras (confianza alta, sin avisos y con algo que completar). Échales un vistazo y luego: Robot → Pasar lo marcado ✔ a la lista.');
}

function robotPasarALista() {
  var ui = SpreadsheetApp.getUi(), ss = SpreadsheetApp.getActiveSpreadsheet(), h = rbPestana_(), filas = rbFilasRevision_(h);
  var marcadas = filas.filter(function (f) { return f.v[RC.ok] === true && !f.v[RC.hecho]; });
  if (!marcadas.length) { ui.alert('No hay filas marcadas con ✔ pendientes de pasar.'); return; }
  var lista = {}; rbLeerLista_().forEach(function (o) { lista[o.clave] = o; });
  var hojas = {}, datos = 0, sitios = 0, perdidas = 0, hoy = new Date();
  marcadas.forEach(function (f) {
    var o = lista[f.v[RC.clave]];
    if (!o) { perdidas++; return; }
    var H = hojas[o.hoja] = hojas[o.hoja] || { h: ss.getSheetByName(o.hoja), cols: {} };
    var alguno = false;
    RB_PROPUESTAS.forEach(function (p) {
      var val = String(f.v[p[0]] == null ? '' : f.v[p[0]]).trim(), col = o.m[p[1]];
      if (!val || col == null) return;
      var actual = o[p[1]];
      if (actual && !(p[1] === 'estado' && val === 'cerrado')) return;   // nunca se pisa lo que ya tienes (salvo marcar cerrado)
      var C = H.cols[col] = H.cols[col] || H.h.getRange(2, col + 1, H.h.getLastRow() - 1, 1).getValues();
      C[o.fila - 2][0] = rbTexto_(val); datos++; alguno = true;
    });
    if (alguno) sitios++;
    f.v[RC.hecho] = hoy;
  });
  Object.keys(hojas).forEach(function (n) {
    var H = hojas[n];
    Object.keys(H.cols).forEach(function (col) { H.h.getRange(2, +col + 1, H.cols[col].length, 1).setValues(H.cols[col]); });
  });
  h.getRange(2, RC.hecho + 1, filas.length, 1).setValues(filas.map(function (f) { return [f.v[RC.hecho]]; }));
  if (typeof onEdit === 'function') onEdit();   // la web recoge los cambios en unos minutos
  ui.alert('Hecho: ' + datos + ' datos nuevos en ' + sitios + ' sitios de tu lista.' +
    (perdidas ? '\n' + perdidas + ' filas marcadas ya no están en la lista (¿las borraste o cambiaste de nombre?).' : '') +
    '\nNo se ha pisado nada que ya tuvieras escrito.');
}

/* ---------- Borrado a los 30 días (condiciones de Google) ---------- */
function robotLimpiar() {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ROBOT_PESTANA);
  if (!h) return rbBorrarTriggers_('robotLimpiar');
  var filas = rbFilasRevision_(h), limite = Date.now() - ROBOT_DIAS_GOOGLE * 864e5, cambio = false, quedan = 0;
  var GOOGLE = [RC.gNombre, RC.gDir, RC.dist, RC.gEstado, RC.pLoc, RC.pDir, RC.pCoord, RC.pTipo, RC.pZona, RC.pWeb, RC.pPrecio, RC.link];
  filas.forEach(function (f) {
    var fecha = f.v[RC.fecha] instanceof Date ? f.v[RC.fecha].getTime() : 0;
    var conDatos = GOOGLE.some(function (c) { return f.v[c] !== ''; });
    if (!conDatos) return;
    if (fecha && fecha < limite) {
      GOOGLE.forEach(function (c) { f.v[c] = ''; });
      f.v[RC.avisos] = String(f.v[RC.avisos] || '') + (String(f.v[RC.avisos] || '').indexOf('borrados') >= 0 ? '' : ' (datos de Google borrados a los ' + ROBOT_DIAS_GOOGLE + ' días)');
      cambio = true;
    } else quedan++;
  });
  if (cambio) {
    filas.forEach(function (f) { f.v[RC.link] = rbEnlace_(f.v[RC.pid]); });   // los enlaces se rehacen con el place_id (ese sí se puede guardar)
    h.getRange(2, 1, filas.length, RB_CABECERA.length).setValues(filas.map(function (f) { return f.v; }));
  }
  if (!quedan && PropertiesService.getScriptProperties().getProperty('RB_FASE') === 'fin') rbBorrarTriggers_('robotLimpiar');
}

/* ---------- Arreglos del chequeo (pestaña «Privada · Arreglos» importada del Excel) ----------
   Cada arreglo dice: sitio, columna, cómo estaba y cómo debe quedar.
   Solo se aplica si la celda sigue EXACTAMENTE como estaba: si ya la cambiaste tú, se respeta lo tuyo. */
function robotAplicarArreglos() {
  var ui = SpreadsheetApp.getUi(), ss = SpreadsheetApp.getActiveSpreadsheet(), h = ss.getSheetByName('Privada · Arreglos');
  if (!h || h.getLastRow() < 2) { ui.alert('No encuentro la pestaña «Privada · Arreglos». Impórtala primero: Archivo → Importar → Subir → Arreglos_chequeo_para_importar.xlsx → «Insertar hojas nuevas».'); return; }
  var vals = h.getDataRange().getDisplayValues(), cab = vals[0].map(function (x) { return TB.norm(x); });
  var iC = cab.indexOf('clave'), iCampo = cab.indexOf('campo'), iA = cab.indexOf('antes'), iN = cab.indexOf('ahora'), iE = cab.indexOf('resultado');
  if (iC < 0 || iCampo < 0 || iA < 0 || iN < 0) { ui.alert('La pestaña «Privada · Arreglos» no tiene las columnas clave, campo, antes y ahora.'); return; }
  var lista = {}; rbLeerLista_().forEach(function (o) { lista[o.clave] = o; });
  var hojas = {}, n = { ok: 0, tuyo: 0, falta: 0, ya: 0 }, resultado = [];
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], o = lista[r[iC]], campo = r[iCampo], res;
    if (iE >= 0 && /^aplicado/i.test(r[iE])) { n.ya++; resultado.push([r[iE]]); continue; }
    if (!o || o.m[campo] == null) { n.falta++; res = 'No encontrado (¿borrado o renombrado?)'; }
    else if (o[campo] === r[iN]) { n.ya++; res = 'Aplicado (ya estaba así)'; }
    else if (o[campo] !== r[iA]) { n.tuyo++; res = 'No aplicado: ya lo habías cambiado tú'; }
    else {
      var H = hojas[o.hoja] = hojas[o.hoja] || { h: ss.getSheetByName(o.hoja), cols: {} }, col = o.m[campo];
      var C = H.cols[col] = H.cols[col] || H.h.getRange(2, col + 1, H.h.getLastRow() - 1, 1).getValues();
      C[o.fila - 2][0] = rbTexto_(r[iN]); o[campo] = r[iN]; n.ok++; res = 'Aplicado';
    }
    resultado.push([res]);
  }
  Object.keys(hojas).forEach(function (k) { var H = hojas[k]; Object.keys(H.cols).forEach(function (col) { H.h.getRange(2, +col + 1, H.cols[col].length, 1).setValues(H.cols[col]); }); });
  var colRes = iE >= 0 ? iE : vals[0].length;
  if (iE < 0) h.getRange(1, colRes + 1).setValue('Resultado');
  h.getRange(2, colRes + 1, resultado.length, 1).setValues(resultado);
  if (n.ok && typeof onEdit === 'function') onEdit();
  ui.alert('Arreglos del chequeo', 'Aplicados: ' + n.ok + '\nYa estaban bien: ' + n.ya + '\nNo tocados porque ya los habías cambiado tú: ' + n.tuyo + '\nNo encontrados: ' + n.falta +
    '\n\nEl detalle está en la columna «Resultado» de la pestaña. Cuando quieras, puedes borrar esa pestaña.', ui.ButtonSet.OK);
}
