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
