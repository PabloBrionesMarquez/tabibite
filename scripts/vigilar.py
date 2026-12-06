#!/usr/bin/env python3
"""TabiBite · vigilancia de bloqueos (cada 15 minutos).
Mira si la IP de este servidor aparece en las listas de IPs bloqueadas en España (hayahora.futbol)
y lo deja en /var/lib/tabibite/bloqueo.json (se ve en /estado). Si aparece, avisa por email a través de la hoja."""
import ipaddress, json, os, subprocess, sys, time, urllib.request, datetime

DATOS = os.environ.get('TABIBITE_DATOS', '/var/lib/tabibite')
LISTA_URL = os.environ.get('LISTA_BLOQUEOS', 'https://hayahora.futbol/estado/blocked-any.txt')
SALIDA = os.path.join(DATOS, 'bloqueo.json')


def mis_ips():
    try:
        datos = json.loads(subprocess.run(['ip', '-j', 'addr'], capture_output=True, text=True, check=True).stdout)
    except Exception:
        return []
    ips = []
    for iface in datos:
        for a in iface.get('addr_info', []):
            if a.get('scope') != 'global':
                continue
            ip = ipaddress.ip_address(a['local'])
            if ip.is_global:
                ips.append(ip)
    return ips


def ip_publica():
    """Algunos proveedores ponen al servidor una IP privada y la pública delante (NAT).
    El instalador guarda la pública en IP_PUBLICA; si no está, se pregunta fuera."""
    texto = os.environ.get('IP_PUBLICA', '').strip()
    if not texto:
        try:
            req = urllib.request.Request('https://api.ipify.org', headers={'User-Agent': 'TabiBite-vigilancia/1.0'})
            with urllib.request.urlopen(req, timeout=10) as r:
                texto = r.read().decode().strip()
        except Exception:
            return None
    try:
        ip = ipaddress.ip_address(texto)
        return ip if ip.is_global else None
    except ValueError:
        return None


def todas_mis_ips():
    ips = mis_ips()
    if not any(ip.version == 4 for ip in ips):
        extra = ip_publica()
        if extra and extra not in ips:
            ips.append(extra)
    return ips


def lista_bloqueos(texto):
    redes = []
    for linea in texto.splitlines():
        linea = linea.split('#')[0].strip().split(',')[0].strip()
        if not linea:
            continue
        try:
            redes.append(ipaddress.ip_network(linea, strict=False))
        except ValueError:
            continue
    return redes


def bloqueadas(ips, redes):
    return sorted({str(ip) for ip in ips for red in redes if ip.version == red.version and ip in red})


def avisar(texto):
    url, clave = os.environ.get('HOJA_URL'), os.environ.get('HOJA_CLAVE', '')
    if not url:
        return False
    aviso = {'tipo': 'sugerencia', 'nombre': 'Alerta del servidor TabiBite', 'mensaje': texto, 'dispositivo': 'servidor'}
    cuerpo = json.dumps({'clave': clave, 'aviso': aviso}).encode()
    req = urllib.request.Request(url, data=cuerpo, headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return b'"ok":true' in r.read()
    except Exception:
        return False


def main():
    ahora = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
    ips = todas_mis_ips()
    estado = {'comprobado': ahora, 'ips': [str(i) for i in ips], 'fuente': LISTA_URL}
    try:
        req = urllib.request.Request(LISTA_URL, headers={'User-Agent': 'TabiBite-vigilancia/1.0'})
        with urllib.request.urlopen(req, timeout=30) as r:
            texto = r.read().decode('utf-8', 'replace')
        redes = lista_bloqueos(texto)
        malas = bloqueadas(ips, redes)
        estado.update({'listada': bool(malas), 'ipsListadas': malas, 'entradasEnLista': len(redes)})
    except Exception as e:
        estado.update({'listada': None, 'error': 'no se pudo leer la lista: ' + str(e)[:120]})
    anterior = {}
    try:
        anterior = json.load(open(SALIDA))
    except Exception:
        pass
    estado['ultimoAviso'] = anterior.get('ultimoAviso')
    if estado.get('listada'):
        ultimo = anterior.get('ultimoAviso')
        hace = time.time() - datetime.datetime.fromisoformat(ultimo).timestamp() if ultimo else 1e9
        if hace > 12 * 3600 and avisar('La IP del servidor (' + ', '.join(estado['ipsListadas']) + ') aparece en la lista de IPs bloqueadas '
                                       'por los operadores durante el fútbol. Parte de la gente puede no ver la web ahora. '
                                       'Solución: servidor nuevo con otra IP (ver la guía, «Qué puede fallar»).'):
            estado['ultimoAviso'] = ahora
    os.makedirs(DATOS, exist_ok=True)
    tmp = SALIDA + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(estado, f)
    os.chmod(tmp, 0o644)
    os.replace(tmp, SALIDA)
    print(json.dumps(estado, ensure_ascii=False))


if __name__ == '__main__':
    main()
