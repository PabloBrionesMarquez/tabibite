// Funciones del adaptador, aparte para poder probarlas
// IPv6: se cuenta por conexión (/64), no por dispositivo. IPv4: tal cual.
export function claveIP(ip) {
  ip = String(ip || '').trim();
  if (!ip) return 'local';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (!ip.includes(':')) return ip;
  const partes = ip.split('::'), izq = partes[0] ? partes[0].split(':') : [], der = partes[1] ? partes[1].split(':') : [];
  const todo = partes.length > 1 ? izq.concat(Array(8 - izq.length - der.length).fill('0'), der) : izq;
  return todo.slice(0, 4).map(x => (x || '0').toLowerCase()).join(':') + '::/64';
}

// La web y el portero están en el mismo dominio: el navegador no manda «Origin» en las lecturas del propio sitio.
// Se reconoce por Sec-Fetch-Site o por la página de origen, y se le pone el Origin que espera el portero.
export function origenDe(h, permitidos) {
  const o = String(h.origin || '').replace(/\/$/, '');
  if (o) return o;
  const ref = String(h.referer || '');
  const porRef = permitidos.find(p => ref === p || ref.startsWith(p + '/'));
  if (porRef) return porRef;
  if (h['sec-fetch-site'] === 'same-origin') {
    const host = String(h['x-forwarded-host'] || h.host || '').toLowerCase();
    return permitidos.find(p => p.toLowerCase() === 'https://' + host) || '';
  }
  return '';
}

