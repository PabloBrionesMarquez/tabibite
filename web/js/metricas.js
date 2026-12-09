/* TabiBite · panel privado de métricas. Pide los totales al servidor con la clave (en una cabecera, nunca en la dirección). */
(function () {
  'use strict';
  var CLAVE_LS = 'tb_metricas';
  var $ = function (s) { return document.querySelector(s); };
  var panel = $('#panel');
  var fmt = new Intl.NumberFormat('es-ES');
  var n = function (v) { return fmt.format(Math.round(v || 0)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ls = { get: function () { try { return localStorage.getItem(CLAVE_LS) || ''; } catch (e) { return ''; } },
    set: function (v) { try { localStorage.setItem(CLAVE_LS, v); } catch (e) { /* sin almacenamiento */ } },
    del: function () { try { localStorage.removeItem(CLAVE_LS); } catch (e) { /* */ } } };

  // La clave llega una vez en el enlace (#k=…); se guarda en este dispositivo y se quita de la barra
  var m = /(?:^#|&)k=([A-Za-z0-9_-]{16,})/.exec(location.hash);
  if (m) { ls.set(m[1]); try { history.replaceState(null, '', location.pathname); } catch (e) { /* */ } }
  var clave = ls.get();

  var ORIGEN = { x: 'X (Twitter)', linktree: 'Linktree', google: 'Google', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook',
    telegram: 'Telegram', buscadores: 'Otros buscadores', chatgpt: 'Asistentes (ChatGPT…)', otros: 'Otras webs', directo: 'Directo, WhatsApp o app' };
  var LISTAS = { carretera: 'Paradas de carretera', portugal: 'Portugal', italia: 'Italia' };
  var EVENTOS = [['compartir', 'Fichas compartidas'], ['favorito', 'Favoritos añadidos'], ['cerca', '«Cerca de mí»'], ['web', 'Clics a la web del sitio'],
    ['instalar', 'Instalaciones'], ['guia', 'Guía de instalar abierta'], ['aviso', 'Avisos enviados'], ['plus_ver', 'Lista de espera vista'], ['plus_alta', 'Altas en la lista de espera']];
  var INTERES = { anual: 'Plan anual', pase: 'Pase para un viaje', nose: 'Aún no lo sabe', '': 'No ha contestado' };
  var DESDE = { enlace: 'Enlace tabibite.com/#plus', acerca: 'Botón en «Sobre la guía»', provincia: 'Aviso en una provincia', '': 'Otro' };
  var PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['28', '28 días'], ['todo', 'Todo']];
  var provNombre = {};
  (window.TB && TB.PROVINCES || []).forEach(function (p) { provNombre[p.code] = p.name; });

  var datos = null, periodo = 'hoy', nombres = {}, espera = null;

  function mensaje(titulo, texto) {
    panel.innerHTML = '<div class="aviso"><h1>' + esc(titulo) + '</h1><p>' + esc(texto) + '</p></div>';
  }
  if (!clave) {
    mensaje('Falta tu enlace privado', 'Abre el enlace que te llegó por email («Tu enlace privado de métricas»). Después esta página se abre sola en este dispositivo.');
    return;
  }
  $('#salir').hidden = false;
  $('#salir').addEventListener('click', function () { ls.del(); location.reload(); });

  fetch('/v1/metricas', { headers: { 'X-Clave': clave }, cache: 'no-store' }).then(function (r) {
    if (r.status === 401) { ls.del(); throw new Error('clave'); }
    if (!r.ok) throw new Error('servidor');
    return r.json();
  }).then(function (d) {
    datos = d; pintar();
    // Lista de espera del Plus (aparte: si falla, el resto del panel sigue)
    fetch('/v1/plus/lista', { headers: { 'X-Clave': clave }, cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (e) { if (e) { espera = e; pintar(); } }, function () { /* sin lista */ });
  }).catch(function (e) {
    if (e.message === 'clave') mensaje('Enlace no válido', 'Ese enlace ya no vale. Ábrelo de nuevo desde el email.');
    else mensaje('No se han podido cargar las métricas', 'Prueba de nuevo en un momento.');
  });

  /* ---------- Fechas y sumas ---------- */
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function hoyMadrid() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return p; // AAAA-MM-DD
  }
  function menos(diaIso, k) { var d = new Date(diaIso + 'T12:00:00'); d.setDate(d.getDate() - k); return iso(d); }
  function diasDel(p) {
    var hoy = hoyMadrid(), todos = Object.keys(datos.dias || {}).sort();
    if (p === 'hoy') return [hoy];
    if (p === 'ayer') return [menos(hoy, 1)];
    if (p === 'todo') return todos;
    var k = +p, out = [];
    for (var i = k - 1; i >= 0; i--) out.push(menos(hoy, i));
    return out;
  }
  function sumar(dias) {
    var t = { personas: 0, aperturas: 0, dispositivos: {}, sistemas: {}, conApp: 0, origen: {}, provincias: {}, listas: {}, busquedas: {}, eventos: {}, fichas: {}, maps: {}, avisos: 0, conDatos: 0 };
    dias.forEach(function (k) {
      var d = datos.dias[k]; if (!d) return;
      t.conDatos++;
      ['personas', 'aperturas', 'conApp', 'avisos'].forEach(function (c) { t[c] += d[c] || 0; });
      ['dispositivos', 'sistemas', 'origen', 'provincias', 'listas', 'busquedas', 'eventos', 'fichas', 'maps'].forEach(function (c) {
        Object.keys(d[c] || {}).forEach(function (x) { t[c][x] = (t[c][x] || 0) + d[c][x]; });
      });
    });
    return t;
  }
  function orden(obj, max, minimo) {
    return Object.keys(obj).map(function (k) { return [k, obj[k]]; }).filter(function (p) { return p[1] >= (minimo || 1); })
      .sort(function (a, b) { return b[1] - a[1]; }).slice(0, max);
  }

  /* ---------- Piezas ---------- */
  function barras(filas, total, conPct) {
    if (!filas.length) return '<p class="vacio">Sin datos en este periodo.</p>';
    var max = Math.max.apply(null, filas.map(function (f) { return f[1]; }));
    return '<ul class="barras">' + filas.map(function (f) {
      var pct = total ? Math.round(f[1] * 100 / total) : 0;
      return '<li title="' + esc(f[2] || f[0]) + ': ' + n(f[1]) + '"><span class="nom">' + (f[3] || esc(f[2] || f[0])) + '</span>' +
        '<span class="val">' + n(f[1]) + (conPct && total ? '<small>' + pct + ' %</small>' : '') + '</span>' +
        '<span class="pista"><i style="width:' + Math.max(1.5, f[1] * 100 / max).toFixed(1) + '%"></i></span></li>';
    }).join('') + '</ul>';
  }
  function tarjeta(titulo, sub, cuerpo, ancha) {
    return '<section class="tarjeta' + (ancha ? ' ancha' : '') + '"><h2>' + esc(titulo) + '</h2>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + cuerpo + '</section>';
  }
  var colsVals = [];
  function columnas(dias) {
    var vals = colsVals = dias.map(function (k) { var d = datos.dias[k] || {}; return { k: k, p: d.personas || 0, a: d.aperturas || 0 }; });
    var max = Math.max(1, Math.max.apply(null, vals.map(function (v) { return v.p; })));
    var paso = max <= 5 ? 1 : max <= 10 ? 2 : max <= 50 ? 10 : max <= 100 ? 20 : max <= 500 ? 100 : max <= 1000 ? 200 : Math.pow(10, Math.floor(Math.log10(max)));
    var tope = Math.ceil(max / paso) * paso, rejilla = '', eje = '';
    for (var y = 0; y <= tope; y += paso) {
      var pos = (100 - y / tope * 100).toFixed(2);
      rejilla += '<i class="linea" style="top:' + pos + '%"></i>';
      eje += '<span style="top:' + pos + '%">' + n(y) + '</span>';
    }
    var cols = vals.map(function (v, i) {
      var h = v.p / tope * 100;
      return '<div class="c" data-i="' + i + '"><div class="b" style="height:' + h.toFixed(2) + '%' + (v.p ? ';min-height:3px' : '') + '"></div></div>';
    }).join('');
    var primero = vals[0] ? corta(vals[0].k) : '', ultimo = vals.length ? corta(vals[vals.length - 1].k) : '';
    var filas = vals.slice().reverse().map(function (v) { return '<tr><td>' + esc(larga(v.k)) + '</td><td>' + n(v.p) + '</td><td>' + n(v.a) + '</td></tr>'; }).join('');
    return '<div class="columnas" id="cols" role="img" aria-label="Personas por día (la tabla de abajo tiene los números)"><div class="eje">' + eje + '</div>' +
      '<div class="area">' + rejilla + '<div class="cols">' + cols + '</div></div><div class="globo" id="globo"></div></div>' +
      '<div class="fechas"><span>' + esc(primero) + '</span><span>' + esc(ultimo) + '</span></div>' +
      '<details><summary>Ver tabla</summary><table><thead><tr><th>Día</th><th>Personas</th><th>Aperturas</th></tr></thead><tbody>' + filas + '</tbody></table></details>';
  }
  function corta(k) { var d = new Date(k + 'T12:00:00'); return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); }
  function larga(k) { var d = new Date(k + 'T12:00:00'); return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function globoColumnas() {
    var cont = $('#cols'); if (!cont) return;
    var vals = colsVals, globo = $('#globo');
    function mostrar(i, x) {
      var v = vals[i]; if (!v) return;
      globo.innerHTML = '<b>' + esc(larga(v.k)) + '</b><br>' + n(v.p) + ' personas · ' + n(v.a) + ' aperturas';
      var r = cont.getBoundingClientRect(), px = Math.min(r.width - 70, Math.max(70, x - r.left));
      globo.style.left = px + 'px'; globo.style.top = '0px'; globo.classList.add('ver');
    }
    cont.addEventListener('pointermove', function (e) {
      var t = e.target.closest('.c[data-i]');
      cont.querySelectorAll('.c.on').forEach(function (c) { if (c !== t) c.classList.remove('on'); });
      if (t) { t.classList.add('on'); mostrar(+t.getAttribute('data-i'), e.clientX); } else globo.classList.remove('ver');
    });
    cont.addEventListener('pointerleave', function () { globo.classList.remove('ver'); cont.querySelectorAll('.c.on').forEach(function (c) { c.classList.remove('on'); }); });
  }

  /* ---------- Nombres de los sitios (se piden al portero, como hace la web) ---------- */
  function pedirNombres(ids) {
    var faltan = ids.filter(function (id) { return !(id in nombres); }).slice(0, 25);
    if (!faltan.length) return Promise.resolve();
    return Promise.all(faltan.map(function (id) {
      nombres[id] = null;
      return fetch('/v1/sitio/' + encodeURIComponent(id)).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (j && j.rec) nombres[id] = { nombre: j.rec.nombre, sitio: j.rec.localidad || j.rec.provincia || '' };
      }).catch(function () { /* se queda el código */ });
    }));
  }
  function nombreSitio(id) {
    var x = nombres[id];
    if (x) return esc(x.nombre) + (x.sitio ? ' <small>· ' + esc(x.sitio) + '</small>' : '');
    return esc(String(id).replace(/-/g, ' '));
  }

  /* ---------- Panel ---------- */
  function pintar() {
    var dias = diasDel(periodo), t = sumar(dias), unDia = dias.length === 1;
    var hayDatos = Object.keys(datos.dias || {}).length > 0;
    var html = '<div class="periodos" role="group" aria-label="Periodo">' + PERIODOS.map(function (p) {
      return '<button type="button" data-p="' + p[0] + '" aria-pressed="' + (p[0] === periodo) + '">' + esc(p[1]) + '</button>';
    }).join('') + '</div>';
    var act = datos.actualizado ? new Date(datos.actualizado) : null;
    html += '<p class="nota">' + (act ? 'Actualizado ' + act.toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. Se recalcula cada hora.' : 'Se recalcula cada hora.') +
      (unDia ? '' : ' En varios días, una persona que vuelve otro día cuenta otra vez.') + '</p>';
    if (!hayDatos) { panel.innerHTML = html + tarjetaEspera() + '<div class="aviso"><h1>Aún no hay datos</h1><p>El primer recuento sale en menos de una hora.</p></div>'; enlazar(); return; }

    var fichas = (t.eventos.ficha || 0), maps = (t.eventos.maps || 0);
    var media = t.conDatos ? t.personas / t.conDatos : 0;
    html += '<div class="kpis">' +
      '<div class="kpi"><span>' + (unDia ? 'Personas' : 'Personas (suma de cada día)') + '</span><b>' + n(t.personas) + '</b>' + (unDia ? '' : '<small>' + n(media) + ' al día de media</small>') + '</div>' +
      '<div class="kpi"><span>Veces que se abre</span><b>' + n(t.aperturas) + '</b>' + (t.personas ? '<small>' + (t.aperturas / t.personas).toFixed(1).replace('.', ',') + ' por persona</small>' : '') + '</div>' +
      '<div class="kpi"><span>Fichas abiertas</span><b>' + n(fichas) + '</b></div>' +
      '<div class="kpi"><span>Clics a Google Maps</span><b>' + n(maps) + '</b></div></div>';

    var rejilla = '';
    var diasGraf = periodo === 'todo' ? Object.keys(datos.dias).sort().slice(-60) : (dias.length >= 7 ? dias : diasDel('28').slice(-14));
    rejilla += tarjeta('Personas por día', unDia ? 'Los últimos 14 días, para comparar' : '', columnas(diasGraf), true);

    var origen = orden(t.origen, 11).map(function (p) { return [p[0], p[1], ORIGEN[p[0]] || p[0]]; });
    var totO = Object.keys(t.origen).reduce(function (s, k) { return s + t.origen[k]; }, 0);
    rejilla += tarjeta('De dónde vienen', 'Personas según la web desde la que llegan', barras(origen, totO, true));

    var disp = [['movil', 'Móvil'], ['ordenador', 'Ordenador'], ['tableta', 'Tableta']].filter(function (d) { return t.dispositivos[d[0]]; })
      .map(function (d) { return [d[0], t.dispositivos[d[0]], d[1]]; });
    var totD = disp.reduce(function (s, d) { return s + d[1]; }, 0);
    var sist = [['iphone', 'iPhone o iPad'], ['android', 'Android']].filter(function (d) { return t.sistemas[d[0]]; }).map(function (d) { return [d[0], t.sistemas[d[0]], d[1]]; });
    var app = t.conApp ? [['app', t.conApp, 'Con TabiBite instalada']] : [];
    rejilla += tarjeta('Cómo entran', '', barras(disp, totD, true) + '<div style="height:12px"></div>' + barras(sist.concat(app), totD, true));

    var provs = orden(t.provincias, 12).map(function (p) { return [p[0], p[1], provNombre[p[0]] || (p[0] === '_' ? 'Sin provincia' : p[0])]; });
    rejilla += tarjeta('Provincias más miradas', 'Personas que abrieron cada provincia', barras(provs));

    var listas = orden(t.listas, 5).map(function (p) { return [p[0], p[1], LISTAS[p[0]] || p[0]]; });
    rejilla += tarjeta('Listas especiales', 'Personas que abrieron cada lista', barras(listas));

    var busq = orden(t.busquedas, 15, unDia ? 1 : 2).map(function (p) { return [p[0], p[1], '«' + p[0] + '»']; });
    rejilla += tarjeta('Lo más buscado', unDia ? 'Personas que lo buscaron' : 'Personas que lo buscaron (solo lo que buscaron 2 o más)', barras(busq));

    var topF = orden(t.fichas, 10), topM = orden(t.maps, 10);
    rejilla += tarjeta('Sitios más abiertos', 'Fichas abiertas', barras(topF.map(function (p) { return [p[0], p[1], p[0], nombreSitio(p[0])]; })));
    rejilla += tarjeta('Más clics a Google Maps', 'Gente que fue a ver cómo llegar', barras(topM.map(function (p) { return [p[0], p[1], p[0], nombreSitio(p[0])]; })));

    rejilla += tarjeta('Otras acciones', '', '<div class="acciones">' + EVENTOS.map(function (e) {
      var v = e[0] === 'aviso' ? Math.max(t.avisos || 0, t.eventos.aviso || 0) : (t.eventos[e[0]] || 0);
      return '<div class="accion"><span>' + esc(e[1]) + '</span><b>' + n(v) + '</b></div>';
    }).join('') + '</div>', true);

    panel.innerHTML = html + tarjetaEspera() + '<div class="rejilla">' + rejilla + '</div>';
    enlazar(); globoColumnas();
    var ids = topF.concat(topM).map(function (p) { return p[0]; });
    if (ids.some(function (id) { return !(id in nombres); })) pedirNombres(ids).then(pintar);
  }
  /* ---------- Lista de espera de TabiBite Plus ---------- */
  function tarjetaEspera() {
    if (!espera) return '';
    var f = espera.filas || [], total = f.length, semana = menos(hoyMadrid(), 6);
    var nuevos = f.filter(function (a) { return a.t.slice(0, 10) >= semana; }).length;
    var porI = {}, porD = {};
    f.forEach(function (a) { porI[a.interes || ''] = (porI[a.interes || ''] || 0) + 1; var d = DESDE[a.desde] ? a.desde : ''; porD[d] = (porD[d] || 0) + 1; });
    var filasI = ['anual', 'pase', 'nose', ''].filter(function (k) { return porI[k]; }).map(function (k) { return [k, porI[k], INTERES[k]]; });
    var filasD = orden(porD, 6).map(function (p) { return [p[0], p[1], DESDE[p[0]]]; });
    var sinCopiar = Math.max(0, (espera.altas || 0) - (espera.copiadasHoja || 0));
    var cuerpo = '<div class="kpis" style="margin-bottom:6px"><div class="kpi"><span>Apuntados</span><b>' + n(total) + '</b><small>' + n(nuevos) + ' en los últimos 7 días</small></div></div>' +
      (sinCopiar ? '<p class="sub">' + (sinCopiar === 1 ? '1 alta aún no está' : n(sinCopiar) + ' altas aún no están') + ' en tu hoja (pestaña «Privada · Lista de espera»): se copian solas cuando la hoja tenga el script nuevo. Aquí no se pierde ninguna.</p>' : '') +
      (total ? '<div class="rejilla"><div>' + '<p class="sub">Qué les encajaría</p>' + barras(filasI, total, true) + '</div><div><p class="sub">Por dónde se apuntaron</p>' + barras(filasD, total, true) + '</div></div>' +
        '<p style="margin:14px 0 0"><button type="button" class="salir" id="bajarEspera" style="padding:10px 14px;border:1px solid var(--line);border-radius:12px;color:var(--blue);background:#fff">Descargar los emails (CSV)</button></p>' : '<p class="vacio">Todavía no se ha apuntado nadie.</p>');
    return '<div style="margin-bottom:12px">' + tarjeta('Lista de espera de TabiBite Plus', 'Desde el principio, sin repetidos. Los emails solo los ves tú.', cuerpo, true) + '</div>';
  }
  function bajarEspera() {
    var csv = '\ufeffFecha;Email;Le encajaría;Idioma;Desde\r\n' + (espera.filas || []).map(function (a) {
      var fecha = new Date(a.t).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      return [fecha, a.email, INTERES[a.interes || ''], a.idioma === 'en' ? 'Inglés' : 'Español', DESDE[a.desde] || a.desde || '']
        .map(function (v) { v = String(v).replace(/"/g, '""'); return /[;"\r\n]/.test(v) || /^[=+\-@]/.test(v) ? '"' + (/^[=+\-@]/.test(v) ? "'" : '') + v + '"' : v; }).join(';');
    }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'TabiBite_lista_de_espera_' + hoyMadrid() + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function enlazar() {
    var b = document.getElementById('bajarEspera'); if (b) b.addEventListener('click', bajarEspera);
    panel.querySelectorAll('.periodos button').forEach(function (b) {
      b.addEventListener('click', function () { periodo = b.getAttribute('data-p'); pintar(); });
    });
  }
})();
