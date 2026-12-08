#!/usr/bin/env bash
# TabiBite · descarga el mapa de España, Portugal e Italia (calles, nombres, mar…) a este servidor.
# Usa los mapas diarios de Protomaps (datos de OpenStreetMap). Tarda unos minutos y ocupa unos pocos GB.
#   mapa.sh            descarga el mapa más reciente
#   mapa.sh --si-falta solo si no hay un mapa válido (lo usa la tarea mensual por si la instalación falló)
set -euo pipefail
DIR=/var/lib/tabibite/mapa
ARCH="$DIR/zona.pmtiles"
ZONA=/opt/tabibite/mapa/zona.geojson
PMTILES_RESERVA=1.31.2
mkdir -p "$DIR"

valido() { [ -f "$1" ] && [ "$(head -c 7 "$1")" = "PMTiles" ] && [ "$(stat -c %s "$1")" -gt 50000000 ]; }
# Huella de la zona: si la zona cambia (por ejemplo, se añade mar), el mapa se vuelve a descargar
HUELLA="$DIR/zona.huella"
huella() { sha256sum "$ZONA" | cut -c1-16; }

if [ "${1:-}" = "--si-falta" ] && valido "$ARCH" && [ "$(cat "$HUELLA" 2>/dev/null)" = "$(huella)" ]; then exit 0; fi

# Solo para probar el instalador sin internet: usa un mapa local en vez de descargarlo
if [ -n "${TABIBITE_MAPA_LOCAL:-}" ]; then
  install -m 644 "$TABIBITE_MAPA_LOCAL" "$ARCH"; chown tabibite:tabibite "$ARCH" 2>/dev/null || true
  echo "prueba" > "$DIR/version"; huella > "$HUELLA"; echo "Mapa de prueba copiado"; exit 0
fi

# 1) Programa pmtiles (de GitHub, versión más reciente; si no se puede saber, una conocida)
if ! command -v pmtiles >/dev/null; then
  case "$(uname -m)" in x86_64) ARQ=Linux_x86_64 ;; aarch64|arm64) ARQ=Linux_arm64 ;; *) echo "Arquitectura no soportada: $(uname -m)"; exit 1 ;; esac
  URL=$(curl -fsSL https://api.github.com/repos/protomaps/go-pmtiles/releases/latest 2>/dev/null |
        python3 -c "import json,sys; d=json.load(sys.stdin); print(next(a['browser_download_url'] for a in d['assets'] if '$ARQ' in a['name'] and a['name'].endswith('.tar.gz')))" 2>/dev/null || true)
  [ -n "$URL" ] || URL="https://github.com/protomaps/go-pmtiles/releases/download/v$PMTILES_RESERVA/go-pmtiles_${PMTILES_RESERVA}_${ARQ}.tar.gz"
  T=$(mktemp -d); curl -fsSL "$URL" | tar -xz -C "$T"; install -m 755 "$T/pmtiles" /usr/local/bin/pmtiles; rm -rf "$T"
fi

# 2) El mapa diario más reciente que exista
BUILD=""
for i in $(seq 0 30); do
  D=$(date -u -d "-$i day" +%Y%m%d)
  if curl -fsI "https://build.protomaps.com/$D.pmtiles" >/dev/null 2>&1; then BUILD=$D; break; fi
done
[ -n "$BUILD" ] || { echo "No encuentro ningún mapa de Protomaps de los últimos 30 días"; exit 1; }

# 3) Espacio en disco
LIBRE=$(df --output=avail -B1G "$DIR" | tail -1 | tr -d ' ')
[ "$LIBRE" -ge 20 ] || { echo "Hace falta más espacio en disco (hay ${LIBRE} GB libres, necesito 20)"; exit 1; }

# 4) Recortar la zona (si la zona falla, se usa el rectángulo que la contiene)
echo "Descargando el mapa del $BUILD (España, Portugal e Italia)…"
NUEVO="$DIR/zona.nueva.pmtiles"; rm -f "$NUEVO"
if ! pmtiles extract "https://build.protomaps.com/$BUILD.pmtiles" "$NUEVO" --region="$ZONA"; then
  echo "Reintento con un rectángulo…"; rm -f "$NUEVO"
  pmtiles extract "https://build.protomaps.com/$BUILD.pmtiles" "$NUEVO" --bbox=-31.5,27.5,18.8,47.4
fi
valido "$NUEVO" || { echo "El mapa descargado no es válido"; rm -f "$NUEVO"; exit 1; }
pmtiles show "$NUEVO" >/dev/null

# 5) Cambiar al nuevo de golpe (la web nunca ve un archivo a medias)
chown tabibite:tabibite "$NUEVO" 2>/dev/null || true
chmod 644 "$NUEVO"
mv -f "$NUEVO" "$ARCH"
echo "$BUILD" > "$DIR/version"
huella > "$HUELLA"
echo "Mapa listo: $(du -h "$ARCH" | cut -f1), datos del $BUILD"
