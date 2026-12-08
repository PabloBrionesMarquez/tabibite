// TabiBite · servidor propio.
// Ejecuta el MISMO portero que funcionaba en Cloudflare (portero.mjs), con un adaptador:
//  - recibe las peticiones de Caddy (que pone el HTTPS y sirve la web y el mapa),
//  - guarda la copia de la lista en el disco (misma regla: una copia con menos de la mitad de sitios no se publica),
//  - copia la hoja cada 10 minutos,
//  - añade a /estado si la IP del servidor aparece en las listas de bloqueo (lo escribe vigilar.sh).
// Escucha solo en 127.0.0.1: desde fuera únicamente se llega a través de Caddy.
import http from 'node:http';
import cluster from 'node:cluster';
import os from 'node:os';
import fs from 'node:fs/promises';
import portero from './portero.mjs';
import { KVDisco } from './kv.mjs';
import { claveIP, origenDe } from './util.mjs';

const E = process.env;
const DATOS = E.TABIBITE_DATOS || '/var/lib/tabibite';
const PUERTO = +E.PUERTO || 8787;
// Un proceso por núcleo (máximo 4). Cada proceso cuenta los límites por su cuenta: las peticiones de una persona
// suelen ir al mismo proceso (Caddy reutiliza la conexión), así que el límite no se reparte, para no quedarse corto.
const PROCESOS = Math.max(1, Math.min(+E.PROCESOS || os.availableParallelism?.() || os.cpus().length || 1, 4));
const parte = (v, def) => String(+v || def);
const env = {
  HOJA_URL: E.HOJA_URL, HOJA_CLAVE: E.HOJA_CLAVE, ORIGENES: E.ORIGENES, MINIMO: E.MINIMO,
  // Más holgados que en Cloudflare: en el móvil muchas personas comparten IP. Por hora y por persona (IP o conexión IPv6).
  LIM_PROVINCIAS: parte(E.LIM_PROVINCIAS, 90), LIM_BUSCAR: parte(E.LIM_BUSCAR, 900), LIM_FICHAS: parte(E.LIM_FICHAS, 900), LIM_AVISOS: parte(E.LIM_AVISOS, 8),
  LISTA: new KVDisco(DATOS + '/lista')
};
if (!env.HOJA_URL || !env.ORIGENES) { console.error('Faltan HOJA_URL u ORIGENES en /etc/tabibite/tabibite.env'); process.exit(1); }
const permitidos = String(env.ORIGENES).split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
const ARRANQUE = new Date().toISOString();
const ctx = { waitUntil(p) { Promise.resolve(p).catch(e => console.error('tarea:', e && e.message)); } };

async function leerCuerpo(req, max) {
  const trozos = []; let n = 0;
  for await (const t of req) { n += t.length; if (n > max) throw new Error('grande'); trozos.push(t); }
  return Buffer.concat(trozos);
}

// Métricas: el panel privado (tabibite.com/metricas.html) pide los totales con la clave METRICAS_CLAVE en una cabecera.
// La clave nunca va en la dirección, para que no quede en ningún registro.
function mismaClave(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function metricas(req, res) {
  const cab = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (!E.METRICAS_CLAVE) { res.writeHead(503, cab); return res.end('{"error":"sin-clave"}'); }
  if (!mismaClave(req.headers['x-clave'], E.METRICAS_CLAVE)) {
    await new Promise(r => setTimeout(r, 800)); res.writeHead(401, cab); return res.end('{"error":"clave"}');
  }
  let txt = '{"dias":{}}';
  try { txt = await fs.readFile(DATOS + '/metricas.json', 'utf8'); } catch (e) { /* aún no hay */ }
  res.writeHead(200, cab); res.end(txt);
}
// Una sola vez: manda a la pestaña Avisos de la hoja (y al email de Pablo) el enlace privado del panel de métricas
async function enviarEnlaceMetricas() {
  if (!E.METRICAS_CLAVE || !env.HOJA_URL) return;
  const marca = 'metricas_enlace_' + E.METRICAS_CLAVE.slice(0, 6);
  if (await env.LISTA.get(marca)) return;
  const web = permitidos[0] || '';
  const aviso = { tipo: 'sugerencia', nombre: 'Tu enlace privado de métricas', localidad: 'TabiBite', mensaje:
    'Tu panel de métricas de TabiBite (quién entra, de dónde viene, qué mira). Ábrelo desde aquí la primera vez en cada móvil u ordenador; ' +
    'después basta con ' + web + '/metricas.html . No lo compartas: ' + web + '/metricas.html#k=' + E.METRICAS_CLAVE, enlace: web + '/metricas.html' };
  try {
    const r = await fetch(env.HOJA_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, redirect: 'follow',
      body: JSON.stringify({ clave: env.HOJA_CLAVE || '', aviso: aviso }) });
    if ((await r.text()).indexOf('"ok":true') >= 0) { await env.LISTA.put(marca, new Date().toISOString()); console.log('métricas: enlace enviado a la hoja'); }
    else console.error('métricas: la hoja no aceptó el enlace');
  } catch (e) { console.error('métricas: no pude enviar el enlace', e.message); }
}

async function bloqueo() {
  try { return JSON.parse(await fs.readFile(DATOS + '/bloqueo.json', 'utf8')); } catch (e) { return null; }
}

const servidor = http.createServer(async (req, res) => {
  try {
    const camino = String(req.url || '').split('?')[0];
    // Contador anónimo de la web (abrir, ficha, Maps…): Caddy ya lo apunta en su registro; aquí no se guarda nada
    if (camino === '/v1/e') {
      if (req.method === 'POST') { try { await leerCuerpo(req, 2000); } catch (e) { /* da igual */ } }
      res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end();
    }
    if (camino === '/v1/metricas' && req.method === 'GET') return await metricas(req, res);
    const h = req.headers;
    const cab = new Headers();
    for (const [k, v] of Object.entries(h)) {
      if (['host', 'connection', 'cf-connecting-ip', 'origin', 'content-length', 'transfer-encoding'].includes(k)) continue;
      cab.set(k, Array.isArray(v) ? v.join(', ') : String(v));
    }
    const origen = origenDe(h, permitidos);
    if (origen) cab.set('Origin', origen);
    cab.set('CF-Connecting-IP', claveIP(h['x-real-ip'] || req.socket.remoteAddress));
    let body;
    if (req.method === 'POST') {
      try { body = await leerCuerpo(req, 10000); }
      catch (e) { res.writeHead(413, { 'Content-Type': 'application/json' }); return res.end('{"error":"grande"}'); }
    }
    const url = 'https://' + (h['x-forwarded-host'] || h.host || 'localhost') + req.url;
    const r = await portero.fetch(new Request(url, { method: req.method, headers: cab, body }), env, ctx);
    let salida = Buffer.from(await r.arrayBuffer());
    if (req.method === 'GET' && new URL(url).pathname === '/estado') {
      try {
        const e = JSON.parse(salida.toString('utf8'));
        e.servidor = { arrancado: ARRANQUE, memoriaMB: Math.round(process.memoryUsage().rss / 1e6), bloqueo: await bloqueo() };
        salida = Buffer.from(JSON.stringify(e));
      } catch (e) { /* se deja como estaba */ }
    }
    const cabeceras = {};
    r.headers.forEach((v, k) => { cabeceras[k] = v; });
    cabeceras['content-length'] = String(salida.length);
    res.writeHead(r.status, cabeceras);
    res.end(salida);
  } catch (e) {
    console.error('petición:', e && e.stack || e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"error":"servidor"}');
  }
});
servidor.keepAliveTimeout = 65000;
servidor.headersTimeout = 70000;

async function copiar() {
  try { await portero.scheduled({}, env, ctx); } catch (e) { console.error('copia:', e.message); }
}

if (process.argv.includes('--copiar-una-vez')) {
  // Para el instalador: copia la hoja ahora y dice cuántos sitios hay
  const tareas = [];
  portero.scheduled({}, env, { waitUntil: p => tareas.push(p) }).then(() => Promise.all(tareas)).then(async () => {
    const meta = await env.LISTA.get('meta', 'json');
    console.log(meta ? 'sitios ' + meta.total : 'sin copia'); process.exit(meta ? 0 : 1);
  }, e => { console.error(e.message); process.exit(1); });
} else if (cluster.isPrimary && PROCESOS > 1) {
  // El proceso principal copia la hoja y vigila a los demás; los demás atienden a la gente
  for (let i = 0; i < PROCESOS; i++) cluster.fork();
  cluster.on('exit', (w, code, signal) => { if (!parando) { console.error('proceso caído (' + (signal || code) + '), arranco otro'); cluster.fork(); } });
  console.log('TabiBite: ' + PROCESOS + ' procesos en 127.0.0.1:' + PUERTO);
  copiar();
  setInterval(copiar, 10 * 60 * 1000);
  setTimeout(enviarEnlaceMetricas, 20000);
  let parando = false;
  const parar = () => { parando = true; for (const w of Object.values(cluster.workers)) w.kill('SIGTERM'); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGTERM', parar); process.on('SIGINT', parar);
} else {
  // Pueblos y ciudades (GeoNames, CC BY 4.0) para «Cerca de…»: si faltara el archivo, la web sigue igual sin esa parte
  fs.readFile(new URL('./lugares.tsv', import.meta.url), 'utf8').then(t => portero.cargarLugares(t), e => console.error('lugares:', e.message));
  servidor.listen(PUERTO, '127.0.0.1', () => { if (PROCESOS === 1) console.log('TabiBite escuchando en 127.0.0.1:' + PUERTO); });
  if (PROCESOS === 1) { copiar(); setInterval(copiar, 10 * 60 * 1000); setTimeout(enviarEnlaceMetricas, 20000); }
  const parar = () => servidor.close(() => process.exit(0));
  process.on('SIGTERM', parar); process.on('SIGINT', parar);
}
