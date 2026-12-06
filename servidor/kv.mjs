// Almacén sencillo en disco con la misma forma que el KV de Cloudflare (get / put / delete).
// Cada clave es un archivo. Se escribe en un temporal y se renombra: nunca queda un archivo a medias.
import fs from 'node:fs/promises';
import path from 'node:path';

export class KVDisco {
  constructor(dir) { this.dir = dir; }
  archivo(k) { return path.join(this.dir, encodeURIComponent(k) + '.dat'); }
  async get(k, tipo) {
    let txt;
    try { txt = await fs.readFile(this.archivo(k), 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    return tipo === 'json' ? JSON.parse(txt) : txt;
  }
  async put(k, v) {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = this.archivo(k) + '.' + process.pid + '.' + Date.now() + '.tmp';
    await fs.writeFile(tmp, String(v));
    await fs.rename(tmp, this.archivo(k));
  }
  async delete(k) {
    try { await fs.unlink(this.archivo(k)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}
