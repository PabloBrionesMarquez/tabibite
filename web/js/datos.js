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
