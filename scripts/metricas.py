#!/usr/bin/env python3
"""TabiBite · métricas (cada hora).

Lee el registro de visitas de Caddy y guarda SOLO totales por día en /var/lib/tabibite/metricas.json.
No guarda IPs, ni identificadores, ni nada que permita saber quién es quién:
  - para contar personas distintas en un día se usa en memoria una huella (día + IP + navegador) que se tira al terminar;
  - no hay cookies ni nada guardado en el móvil de nadie.
"""
import glob
import gzip
import hashlib
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime
from urllib.parse import parse_qs, unquote_plus, urlsplit
from zoneinfo import ZoneInfo

ZONA = ZoneInfo('Europe/Madrid')
REGISTROS = os.environ.get('METRICAS_REGISTROS', '/var/log/caddy/tabibite*.log*')
SALIDA = os.environ.get('METRICAS_SALIDA', '/var/lib/tabibite/metricas.json')
DIAS_GUARDADOS = 400

# Robots, vistas previas de enlaces y programas: no son personas
ROBOT = re.compile(
    r'bot\b|bot/|crawl|spider|slurp|curl|wget|python|go-http|java/|node-fetch|undici|okhttp|axios|headless|lighthouse|'
    r'pingdom|uptime|monitor|preview|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|skype|slack|'
    r'google-apps-script|googleother|apis-google|feedfetcher|bingpreview|embedly|vkshare|mastodon|bluesky|iframely',
    re.I)
INTERESA = ('"uri":"/v1/', '"uri":"/"', '"uri":"/?', '"uri":"/index.html')


def origen_de(texto):
    """De dónde viene la persona: X, Linktree, Google…, a partir de la web anterior o de ?ref=."""
    t = (texto or '').lower().strip()
    if not t:
        return None
    alias = {'x': 'x', 'tw': 'x', 'twitter': 'x', 'lt': 'linktree', 'ig': 'instagram', 'wa': 'whatsapp', 'fb': 'facebook', 'tg': 'telegram'}
    if t in alias:
        return alias[t]
    reglas = [
        ('x', ('t.co', 'twitter', 'x.com', 'tweetdeck')),
        ('linktree', ('linktr', 'linktree')),
        ('google', ('google',)),
        ('whatsapp', ('whatsapp', 'wa.me')),
        ('instagram', ('instagram',)),
        ('facebook', ('facebook', 'fb.')),
        ('telegram', ('telegram', 't.me')),
        ('buscadores', ('bing', 'duckduckgo', 'ecosia', 'yahoo', 'qwant', 'brave')),
        ('chatgpt', ('chatgpt', 'openai', 'perplexity', 'claude')),
    ]
    for nombre, pistas in reglas:
        if any(p in t for p in pistas):
            return nombre
    return 'otros'


def dispositivo(ua):
    u = ua.lower()
    if 'iphone' in u or 'ipad' in u or ('macintosh' in u and 'mobile' in u):
        return 'movil', 'iphone'
    if 'android' in u:
        return ('movil' if 'mobile' in u else 'tableta'), 'android'
    return 'ordenador', 'otro'


def lineas():
    for ruta in sorted(glob.glob(REGISTROS)):
        try:
            abrir = gzip.open if ruta.endswith('.gz') else open
            with abrir(ruta, 'rt', encoding='utf-8', errors='replace') as f:
                for linea in f:
                    if any(p in linea for p in INTERESA):
                        yield linea
        except OSError as e:
            print('No puedo leer', ruta, e, file=sys.stderr)


def nuevo_dia():
    return {
        'personas': set(), 'aperturas': 0, 'disp': defaultdict(set), 'sist': defaultdict(set), 'app': set(),
        'origen': {}, 'provincias': defaultdict(set), 'listas': defaultdict(set), 'busquedas': defaultdict(list),
        'eventos': Counter(), 'fichas': Counter(), 'maps': Counter(), 'avisos': 0,
    }


def calcular():
    dias = defaultdict(nuevo_dia)
    primero = None
    for linea in lineas():
        try:
            d = json.loads(linea)
        except ValueError:
            continue
        ts = float(d.get('ts') or 0)
        if not ts:
            continue
        primero = ts if primero is None else min(primero, ts)
        r = d.get('request') or {}
        cab = r.get('headers') or {}
        ua = (cab.get('User-Agent') or [''])[0]
        if not ua or ROBOT.search(ua):
            continue
        metodo, uri, estado = r.get('method', ''), r.get('uri', ''), int(d.get('status') or 0)
        if metodo == 'OPTIONS' or estado >= 400:
            continue
        ref = (cab.get('Referer') or [''])[0]
        if '/metricas' in ref or uri.startswith('/v1/metricas'):
            continue  # Pablo mirando sus métricas no cuenta
        dia = datetime.fromtimestamp(ts, ZONA).date().isoformat()
        ip = r.get('client_ip') or r.get('remote_ip') or ''
        quien = hashlib.sha256((dia + '|' + ip + '|' + ua).encode()).hexdigest()[:16]
        D = dias[dia]
        partes = urlsplit(uri)
        ruta, q = partes.path, parse_qs(partes.query)

        def contar_persona():
            D['personas'].add(quien)
            tipo, sistema = dispositivo(ua)
            D['disp'][tipo].add(quien)
            D['sist'][sistema].add(quien)

        if ruta in ('/', '/index.html') and metodo == 'GET':
            # Primera visita (luego la web sale de la copia del móvil): de dónde viene
            o = origen_de((q.get('ref') or q.get('utm_source') or [''])[0]) or (origen_de(urlsplit(ref).netloc) if ref else None)
            if o and quien not in D['origen']:
                D['origen'][quien] = o
            continue
        if ruta == '/v1/resumen':
            contar_persona()
            D['aperturas'] += 1
            D['origen'].setdefault(quien, None)
        elif ruta == '/v1/e':
            contar_persona()
            k = (q.get('k') or [''])[0][:20]
            s = (q.get('s') or [''])[0][:90]
            if k == 'abrir':
                if (q.get('m') or [''])[0] == 'app':
                    D['app'].add(quien)
                o = origen_de((q.get('r') or [''])[0]) or origen_de((q.get('o') or [''])[0])
                if o and not D['origen'].get(quien):
                    D['origen'][quien] = o
                else:
                    D['origen'].setdefault(quien, None)
            elif k:
                D['eventos'][k] += 1
                if k == 'ficha' and s:
                    D['fichas'][s] += 1
                if k == 'maps' and s:
                    D['maps'][s] += 1
        elif ruta.startswith('/v1/provincia/'):
            contar_persona()
            D['provincias'][ruta.rsplit('/', 1)[-1][:3]].add(quien)
        elif ruta.startswith('/v1/lista/'):
            contar_persona()
            D['listas'][ruta.rsplit('/', 1)[-1][:20]].add(quien)
        elif ruta == '/v1/buscar':
            contar_persona()
            texto = re.sub(r'\s+', ' ', unquote_plus((q.get('q') or [''])[0])).strip().lower()[:40]
            if len(texto) >= 3:
                D['busquedas'][quien].append((ts, texto))
        elif ruta == '/v1/aviso' and metodo == 'POST':
            contar_persona()
            D['avisos'] += 1
    return dias, primero


def busquedas_finales(por_persona):
    """Mientras se escribe se buscan trozos («coc», «coci», «cocido»): solo cuenta lo que la persona dejó escrito."""
    c = Counter()
    for lista in por_persona.values():
        lista.sort()
        finales = set()
        for i, (ts, txt) in enumerate(lista):
            sig = lista[i + 1] if i + 1 < len(lista) else None
            if sig and sig[0] - ts < 20 and (sig[1].startswith(txt) or txt.startswith(sig[1])):
                continue
            finales.add(txt)
        for txt in finales:
            c[txt] += 1  # personas que lo buscaron
    return c


def resumir(D):
    origen = Counter(o or 'directo' for o in D['origen'].values())
    for quien in D['personas']:
        if quien not in D['origen']:
            origen['directo'] += 1
    return {
        'personas': len(D['personas']),
        'aperturas': D['aperturas'],
        'dispositivos': {k: len(v) for k, v in D['disp'].items()},
        'sistemas': {k: len(v) for k, v in D['sist'].items()},
        'conApp': len(D['app']),
        'origen': dict(origen),
        'provincias': {k: len(v) for k, v in D['provincias'].items()},
        'listas': {k: len(v) for k, v in D['listas'].items()},
        'busquedas': dict(busquedas_finales(D['busquedas']).most_common(100)),
        'eventos': dict(D['eventos']),
        'fichas': dict(D['fichas'].most_common(40)),
        'maps': dict(D['maps'].most_common(40)),
        'avisos': D['avisos'],
    }


def main():
    try:
        with open(SALIDA, encoding='utf-8') as f:
            guardado = json.load(f)
    except (OSError, ValueError):
        guardado = {'dias': {}}
    dias, primero = calcular()
    dia_primero = datetime.fromtimestamp(primero, ZONA).date().isoformat() if primero else None
    for dia, D in dias.items():
        nuevo = resumir(D)
        # El día más antiguo del registro puede estar a medias (lo anterior ya se borró): nunca baja lo que había
        viejo = guardado['dias'].get(dia)
        if dia == dia_primero and viejo and viejo.get('aperturas', 0) > nuevo['aperturas']:
            continue
        guardado['dias'][dia] = nuevo
    guardado['dias'] = dict(sorted(guardado['dias'].items())[-DIAS_GUARDADOS:])
    guardado['actualizado'] = datetime.now(ZONA).isoformat(timespec='seconds')
    tmp = SALIDA + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(guardado, f, ensure_ascii=False, separators=(',', ':'))
    os.chmod(tmp, 0o644)
    os.replace(tmp, SALIDA)
    hoy = guardado['dias'].get(datetime.now(ZONA).date().isoformat(), {})
    print('Métricas al día. Hoy: %s personas, %s aperturas' % (hoy.get('personas', 0), hoy.get('aperturas', 0)))


if __name__ == '__main__':
    t0 = time.time()
    main()
    print('(%.1f s)' % (time.time() - t0))
