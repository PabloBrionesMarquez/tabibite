/* TabiBite — service worker: la app abre sin conexión y guarda la última lista descargada.
   Sube VERSION cada vez que publiques cambios en el código para que los móviles se actualicen. */
var VERSION = 'tb-v47';
var SHELL = [
  './', 'index.html', 'css/app.css', 'js/config.js', 'js/provinces.js', 'js/core.js', 'js/datos.js', 'js/i18n.js', 'js/store.js', 'js/map.js', 'js/app.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/pmtiles.js', 'data/basemap.json',
  'fonts/pjs-400.woff2', 'fonts/pjs-600.woff2', 'fonts/pjs-700.woff2', 'fonts/pjs-800.woff2', 'fonts/fraunces-800.woff2',
  'icons/icon.svg', 'icons/favicon.svg', 'icons/icon-192.png', 'manifest.webmanifest'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== 'tb-tiles' && k !== 'tb-datos'; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function networkFirst(req, cacheName) {
  return fetch(req).then(function (res) {
    if (res && (res.ok || res.type === 'opaque')) { var copy = res.clone(); caches.open(cacheName).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req); });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // Portero: el resumen y las provincias abiertas se guardan para usar la web sin conexión
  if (/^\/v1\/(resumen|provincia\/|lista\/)/.test(url.pathname)) {
    e.respondWith(networkFirst(req, 'tb-datos'));
    return;
  }
  // El resto del portero (búsquedas, fichas) va siempre en vivo: nunca se sirve de la copia
  if (url.origin === self.location.origin && url.pathname.indexOf('/v1/') === 0) return;
  // Datos (modo sin portero): siempre lo más nuevo, con copia para usar sin conexión
  if (url.pathname.endsWith('.csv') || url.hostname === 'docs.google.com' || url.hostname.endsWith('googleusercontent.com')) {
    e.respondWith(networkFirst(req, VERSION));
    return;
  }
  // Mapa propio: el archivo de teselas se pide por trozos y lo gestiona el navegador (no se guarda aquí)
  if (url.origin === self.location.origin && /\.pmtiles$/.test(url.pathname)) return;
  // Ficha compartida (/r/…): la contesta el servidor (lleva a la ficha); nunca de la copia
  if (url.origin === self.location.origin && url.pathname.indexOf('/r/') === 0) return;
  // Estado del servidor: siempre en vivo
  if (url.origin === self.location.origin && url.pathname === '/estado') return;
  // Estilo, letras e iconos del mapa: red primero, copia de respaldo
  if (url.origin === self.location.origin && url.pathname.indexOf('/mapa/') === 0) {
    e.respondWith(networkFirst(req, 'tb-tiles'));
    return;
  }
  // Archivos de la app: caché primero
  if (url.origin === self.location.origin) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || networkFirst(req, VERSION); }));
  }
});
