/* TabiBite — de dónde salen los datos.
   - Con portero (CONFIG.apiUrl): se piden trozos pequeños (resumen, una provincia, 60 resultados, una ficha).
   - Sin portero (vista previa o pruebas): se lee el archivo local y se hace lo mismo dentro del navegador.
   La web siempre pide lo mismo, venga de donde venga. */
(function () {
  'use strict';
  var TB = window.TB, C = TB.CONFIG;

  // Lanzamiento: desde la hora de CONFIG.lanzamiento, o antes con tabibite.com/#vista-25 (vista previa; #vista-beta la quita).
  // En esa vista el servidor manda la web del lanzamiento (?v=25): sin pendientes ni listas «Muy pronto».
  (function () {
    var h = location.hash, k = 'tb_vista';
    try { if (h === '#vista-25') localStorage.setItem(k, '25'); if (h === '#vista-beta') localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ }
    if ((h === '#vista-25' || h === '#vista-beta') && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    var t = Date.parse(C.lanzamiento || ''), previa = false;
    try { previa = localStorage.getItem(k) === '25'; } catch (e) { /* sin almacenamiento */ }
    TB.lanzado = !isNaN(t) && Date.now() >= t;
    TB.vista25 = TB.lanzado || previa;
    // Que Google no la guarde hasta el lanzamiento (Google lee esta etiqueta aunque la ponga el JavaScript)
    if (!TB.lanzado) { var mr = document.createElement('meta'); mr.name = 'robots'; mr.content = 'noindex'; document.head.appendChild(mr); }
  })();

  var remoto = !!C.apiUrl, base = String(C.apiUrl || '').replace(/\/$/, '');
  var local = null, provs = {}, LS = TB.vista25 ? 'tb_d_l_' : 'tb_d_', MAXPROV = 12;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } }

  function pedir(path) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    if (TB.vista25) path += (path.indexOf('?') >= 0 ? '&' : '?') + 'v=25';
    return fetch(base + path, ctl ? { signal: ctl.signal, credentials: 'omit' } : { credentials: 'omit' }).then(function (r) {
      clearTimeout(tm);
      if (r.status === 429) { var e = new Error('limite'); e.limite = true; e.espera = +r.headers.get('Retry-After') || 600; throw e; }
      if (r.status === 404) { var e404 = new Error('no existe'); e404.noExiste = true; throw e404; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(tm); throw e; });
  }

  function motorLocal() {
    if (!local) {
      local = fetch(C.sheetCsvUrl || C.localCsvUrl, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status); return r.text();
      }).then(function (txt) {
        var res = TB.parseRestaurants(txt, { hidden: C.hiddenCollections || [], sinPendientes: C.pendientes === false && !TB.vista25 });
        if (res.errors.length && window.console) console.warn('[datos]', res.errors.join('\n'));
        var m = new TB.Datos.Motor(TB.Datos.preparar(res.records, { newDays: C.newDays }));
        return TB.vista25 ? TB.Datos.lanzamiento(m, { ocultas: C.pronto || [], newDays: C.newDays }) : m;
      });
      local.catch(function () { local = null; });
    }
    return local;
  }

  // Copia en el móvil de las últimas provincias abiertas (para abrir sin conexión)
  function guardarProv(code, recs) {
    var lista = (lsGet(LS + 'pl') || []).filter(function (c) { return c !== code; });
    lista.unshift(code);
    while (lista.length > MAXPROV) lsDel(LS + 'p' + lista.pop());
    if (!lsSet(LS + 'p' + code, recs)) { lista.slice(1).forEach(function (c) { lsDel(LS + 'p' + c); }); lista = [code]; lsSet(LS + 'p' + code, recs); }
    lsSet(LS + 'pl', lista);
  }

  var cercas = {};
  function convCerca(r) {
    var o = { lugar: r.lugar || null, cerca: null };
    if (r.cerca) o.cerca = { total: r.cerca.total, radio: r.cerca.radio, items: r.cerca.items.map(function (x) { return { r: TB.Datos.hidratar(x, true), d: x.dl }; }) };
    return o;
  }
  function qs(p) {
    var o = [];
    var add = function (k, v) { if (v !== '' && v != null && v !== false && !(Array.isArray(v) && !v.length)) o.push(k + '=' + encodeURIComponent(Array.isArray(v) ? v.join('|') : v === true ? '1' : v)); };
    add('q', p.q); add('cats', p.cats); add('precios', p.precios); add('probados', p.probados); add('imp', p.imp); add('nuevos', p.nuevos);
    add('dias', p.dias); add('coll', p.coll); add('prov', p.prov); add('orden', p.orden); add('n', p.n); add('cerca', p.cerca);
    // La ubicación viaja redondeada (unos 100 m) y el portero no la guarda
    if (p.lat != null && p.lng != null) { add('lat', (+p.lat).toFixed(3)); add('lng', (+p.lng).toFixed(3)); }
    return o.join('&');
  }

  var Store = {
    remoto: remoto,
    offline: false,
    // Aviso (ha cerrado, sigue abierto, sugerencia, sitio nuevo): el portero lo deja en tu hoja y te manda un email
    aviso: function (a) {
      if (!remoto) return Promise.reject(new Error('sinPortero'));
      return fetch(base + '/v1/aviso', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(a) })
        .then(function (r) {
          if (r.status === 429) { var e = new Error('limite'); e.limite = true; throw e; }
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        });
    },
    // Lista de espera de TabiBite Plus: email, consentimiento y una pregunta. Se guarda en el servidor (no en la hoja directamente)
    plus: function (a) {
      if (!remoto) return Promise.reject(new Error('sinPortero'));
      return fetch(base + '/v1/plus', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(a) })
        .then(function (r) {
          if (r.status === 429) { var e = new Error('limite'); e.limite = true; throw e; }
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        });
    },
    resumen: function () {
      if (!remoto) return motorLocal().then(function (m) { return m.resumen; });
      return pedir('/v1/resumen').then(function (r) { Store.offline = false; lsSet(LS + 'resumen', r); return r; }, function (e) {
        var c = lsGet(LS + 'resumen'); if (c) { Store.offline = true; return c; } throw e;
      });
    },
    provincia: function (code) {
      if (provs[code]) return Promise.resolve(provs[code]);
      var p = !remoto
        ? motorLocal().then(function (m) { return m.provincia(code); })
        : pedir('/v1/provincia/' + code).then(function (r) { guardarProv(code, r.recs); return r.recs; }, function (e) {
            var c = lsGet(LS + 'p' + code); if (c) { Store.offline = !e.limite; return c; } throw e;
          });
      return p.then(function (recs) { var out = recs.map(function (o) { return TB.Datos.hidratar(o); }); provs[code] = out; return out; });
    },
    // Lista especial entera (carretera, Portugal, Italia)
    coleccion: function (k) {
      var key = 'c-' + k;
      if (provs[key]) return Promise.resolve(provs[key]);
      var p = !remoto
        ? motorLocal().then(function (m) { return m.coleccion(k); })
        : pedir('/v1/lista/' + encodeURIComponent(k)).then(function (r) { guardarProv(key, r.recs); return r.recs; }, function (e) {
            var c = lsGet(LS + 'p' + key); if (c) { Store.offline = !e.limite; return c; } throw e;
          });
      return p.then(function (recs) { var out = recs.map(function (o) { return TB.Datos.hidratar(o); }); provs[key] = out; return out; });
    },
    cargada: function (code) { return !!provs[code]; },
    buscar: function (params) {
      var conv = function (r) { var o = convCerca(r); o.total = r.total; o.items = r.items.map(function (x) { return TB.Datos.hidratar(x, true); }); return o; };
      if (!remoto) return motorLocal().then(function (m) { return conv(m.buscar(params)); });
      return pedir('/v1/buscar?' + qs(params)).then(conv);
    },
    // Si lo buscado es un pueblo o una ciudad: { lugar, cerca: { total, radio, items: [{ r, d }] } } (d: km desde el lugar)
    cerca: function (params) {
      var k = qs(params);
      if (cercas[k]) return cercas[k];
      var p = !remoto ? motorLocal().then(function (m) { return convCerca(m.cercaDe(params)); }) : pedir('/v1/cerca?' + k).then(convCerca);
      cercas[k] = p; p.catch(function () { delete cercas[k]; });
      return p;
    },
    sitio: function (id) {
      for (var code in provs) for (var i = 0; i < provs[code].length; i++) if (provs[code][i].id === id) return Promise.resolve(provs[code][i]);
      if (!remoto) return motorLocal().then(function (m) { var o = m.sitio(id); return o ? TB.Datos.hidratar(o) : null; });
      return pedir('/v1/sitio/' + encodeURIComponent(id)).then(function (r) { return TB.Datos.hidratar(r.rec); }, function (e) {
        if (e.noExiste) return null; throw e;
      });
    }
  };
  TB.Store = Store;
})();
