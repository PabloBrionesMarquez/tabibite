#!/usr/bin/env bash
# TabiBite · trae las mejoras de GitHub (cada 10 minutos). Antes de aplicarlas comprueba que el código nuevo es válido.
set -euo pipefail
cd /opt/tabibite
# Ninguna actualización puede quedarse colgada: si una se queda esperando a GitHub, las siguientes no llegan
LIMITE=/etc/systemd/system/tabibite-actualizar.service.d/limite.conf
if [ ! -f "$LIMITE" ]; then
  mkdir -p "$(dirname "$LIMITE")" && printf '[Service]\nTimeoutStartSec=10min\n' > "$LIMITE"
  systemctl daemon-reload 2>/dev/null || true
fi
# Las tareas antiguas llamaban al script directamente y fallaban (203/EXEC) cuando git le quitaba el permiso
# de ejecución. Ahora llaman a bash, así el permiso da igual.
RECARGAR=""
for U in actualizar mapa; do
  F=/etc/systemd/system/tabibite-$U.service
  if [ -f "$F" ] && grep -q '^ExecStart=/opt/tabibite/scripts/' "$F"; then
    sed -i 's|^ExecStart=/opt/tabibite/scripts/|ExecStart=/bin/bash /opt/tabibite/scripts/|' "$F"; RECARGAR=1
  fi
done
[ -n "$RECARGAR" ] && { systemctl daemon-reload 2>/dev/null || true; echo "Tareas del servidor arregladas"; }
# Métricas (servidores instalados antes de que existieran): clave del panel privado y tarea de cada hora
ENVF=/etc/tabibite/tabibite.env
if [ -f scripts/metricas.py ] && [ -f "$ENVF" ] && ! grep -q '^METRICAS_CLAVE=' "$ENVF"; then
  echo "METRICAS_CLAVE=\"$(head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')\"" >> "$ENVF"
  chown root:tabibite "$ENVF" 2>/dev/null || true; chmod 640 "$ENVF"
  systemctl restart tabibite 2>/dev/null && echo "Clave de métricas creada: el portero manda el enlace privado a tu hoja"
fi
if [ -f scripts/metricas.py ] && [ ! -f /etc/systemd/system/tabibite-metricas.timer ] && [ -d /etc/systemd/system ]; then
  printf '[Unit]\nDescription=TabiBite · metricas\n[Service]\nType=oneshot\nTimeoutStartSec=10min\nExecStart=/usr/bin/python3 /opt/tabibite/scripts/metricas.py\n' > /etc/systemd/system/tabibite-metricas.service
  printf '[Unit]\nDescription=TabiBite · metricas (cada hora)\n[Timer]\nOnCalendar=*:05\nRandomizedDelaySec=60\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/tabibite-metricas.timer
  if systemctl daemon-reload 2>/dev/null && systemctl enable -q --now tabibite-metricas.timer 2>/dev/null; then
    systemctl start --no-block tabibite-metricas.service 2>/dev/null || true; echo "Tarea de métricas creada (cada hora)"
  fi
fi
timeout 120 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q origin main
ANTES=$(git rev-parse HEAD)
DESPUES=$(git rev-parse origin/main)
[ "$ANTES" = "$DESPUES" ] && exit 0

# 1) El código nuevo del servidor tiene que estar bien escrito; si no, no se aplica nada
PRUEBA=$(mktemp -d)
trap 'rm -rf "$PRUEBA"' EXIT
for f in $(git ls-tree -r --name-only origin/main servidor | grep '\.mjs$'); do
  git show "origin/main:$f" > "$PRUEBA/$(basename "$f")"
done
for f in "$PRUEBA"/*.mjs; do
  if ! node --check "$f" 2>/dev/null; then echo "Actualización $DESPUES rechazada: $(basename "$f") no es válido"; exit 1; fi
done

# 2) Aplicar y reiniciar solo lo que haya cambiado
CAMBIOS=$(git diff --name-only "$ANTES" "$DESPUES")
git reset -q --hard origin/main
chmod +x scripts/*.sh 2>/dev/null || true
echo "Actualizado de ${ANTES:0:7} a ${DESPUES:0:7}"
if echo "$CAMBIOS" | grep -q '^config/tabibite.service'; then
  install -m 644 config/tabibite.service /etc/systemd/system/tabibite.service
  systemctl daemon-reload
fi
if echo "$CAMBIOS" | grep -qE '^(servidor/|config/tabibite.service)'; then
  systemctl restart tabibite
  echo "Portero reiniciado"
fi
if echo "$CAMBIOS" | grep -q '^mapa/zona.geojson'; then
  systemctl start --no-block tabibite-mapa.service && echo "Zona del mapa nueva: el mapa se vuelve a descargar"
fi
if echo "$CAMBIOS" | grep -q '^config/Caddyfile.plantilla'; then
  . /etc/tabibite/sitio.conf
  sed -e "s|__DOMINIO__|$DOMINIO|g" -e "s|__CORREO__|$CORREO|g" -e "s|__OTROS__|${REDIRIGIR:-}|g" config/Caddyfile.plantilla > /etc/caddy/Caddyfile.nuevo
  if caddy validate --config /etc/caddy/Caddyfile.nuevo --adapter caddyfile >/dev/null 2>&1; then
    mv /etc/caddy/Caddyfile.nuevo /etc/caddy/Caddyfile && systemctl reload caddy && echo "Caddy recargado"
  else
    rm -f /etc/caddy/Caddyfile.nuevo; echo "Caddyfile nuevo no válido: se mantiene el anterior"
  fi
fi
