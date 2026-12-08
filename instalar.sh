#!/usr/bin/env bash
# TabiBite · instalación en un servidor Ubuntu nuevo (Clouding, OVH u otro proveedor).
#   sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/tabibite-app/tabibite/main/instalar.sh)"
# Se puede repetir sin miedo: si algo falló, al volver a ejecutarlo sigue y deja todo igual que la primera vez.
set -uo pipefail
REPO="${TABIBITE_REPO:-https://github.com/tabibite-app/tabibite.git}"
PRUEBA="${TABIBITE_PRUEBA:-0}"   # solo para probar el instalador fuera de un servidor real (sin systemd ni dominio)
CURL="curl"; [ "$PRUEBA" = 1 ] && CURL="curl -k"
LOG=/var/log/tabibite-instalacion.log
exec > >(tee -a "$LOG") 2>&1

VE='\033[32m'; RO='\033[31m'; AM='\033[33m'; NE='\033[1m'; NO='\033[0m'
ok()    { echo -e "${VE}✔${NO} $*"; }
mal()   { echo -e "${RO}✘${NO} $*"; }
ojo()   { echo -e "${AM}!${NO} $*"; }
paso()  { echo; echo -e "${NE}── $* ──${NO}"; }
parar() { mal "$*"; echo "Haz una captura de esta ventana y mándasela a Claude. No toques nada más. (Registro: $LOG)"; exit 1; }

echo -e "${NE}Instalación de TabiBite${NO} · $(date '+%d/%m/%Y %H:%M')"
[ "$(id -u)" = 0 ] || parar "Hay que ejecutarlo con sudo (la línea empieza por sudo)"
. /etc/os-release
[ "${ID:-}" = ubuntu ] || parar "Este instalador es para Ubuntu y aquí hay ${PRETTY_NAME:-otro sistema}"

# ── Las cuatro preguntas (o variables ya puestas, para repetir sin preguntar) ──
if [ -f /etc/tabibite/sitio.conf ]; then . /etc/tabibite/sitio.conf; fi
if [ -f /etc/tabibite/tabibite.env ]; then . /etc/tabibite/tabibite.env; fi
pregunta() {  # variable, texto, expresión regular, arreglo opcional
  local var=$1 texto=$2 patron=$3 val="${!1:-}"
  while ! [[ "$val" =~ $patron ]]; do
    [ -n "$val" ] && mal "«$val» no parece correcto. Prueba otra vez."
    if [ "$var" = HOJA_CLAVE ]; then   # la clave no se ve en pantalla (por si mandas una captura)
      read -r -s -p "$texto (no se verá al pegarla): " val </dev/tty || parar "No he podido leer la respuesta"; echo " ✔"
    else
      read -r -p "$texto: " val </dev/tty || parar "No he podido leer la respuesta"
    fi
    val=$(echo "$val" | tr -d '[:space:]')
    if [ "$var" = DOMINIO ]; then val=$(echo "$val" | tr 'A-Z' 'a-z' | sed -e 's#^https\?://##' -e 's#/.*$##' -e 's#^www\.##'); fi
  done
  printf -v "$var" '%s' "$val"
}
echo "Te voy a hacer cuatro preguntas. Pega cada respuesta y pulsa Intro."
PATRON_DOMINIO='^[a-z0-9-]+(\.[a-z0-9-]+)+$'; [ "$PRUEBA" = 1 ] && PATRON_DOMINIO='^[a-z0-9.-]+$'
pregunta DOMINIO    "1/4 · Tu dominio (por ejemplo tabibite.com)" "$PATRON_DOMINIO"
PATRON_HOJA='^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'; [ "$PRUEBA" = 1 ] && PATRON_HOJA='^https?://.+'
pregunta HOJA_URL   "2/4 · La dirección de tu hoja que termina en /exec" "$PATRON_HOJA"
pregunta HOJA_CLAVE "3/4 · La clave del portero (menú Guía de tu hoja)" '^[A-Za-z0-9]{20,80}$'
pregunta CORREO     "4/4 · Tu email (para el certificado HTTPS y los avisos)" '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'

# ── Comprobaciones antes de tocar nada ──
paso "Comprobaciones previas"
RESP=$(curl -fsSL --max-time 60 "$HOJA_URL?clave=$HOJA_CLAVE" 2>/dev/null | head -c 400 | tr -d '\0' || true)
if echo "$RESP" | grep -q '"error":"clave"'; then parar "La hoja dice que la clave no es correcta. Copia otra vez la clave del menú Guía."
elif [ -z "$RESP" ] || echo "$RESP" | grep -qi '<html'; then parar "No consigo leer tu hoja. Revisa la dirección /exec (paso 1, punto 7 de la guía)."
else ok "Tu hoja responde con la clave"; fi
id tabibite >/dev/null 2>&1 || useradd --system --home-dir /var/lib/tabibite --shell /usr/sbin/nologin tabibite
install -d -m 750 -o root -g tabibite /etc/tabibite
umask 027
cat > /etc/tabibite/tabibite.env <<FIN
HOJA_URL="$HOJA_URL"
HOJA_CLAVE="$HOJA_CLAVE"
ORIGENES="https://$DOMINIO,https://www.$DOMINIO"
TABIBITE_DATOS="/var/lib/tabibite"
METRICAS_CLAVE="${METRICAS_CLAVE:-$(head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')}"
FIN
cat > /etc/tabibite/sitio.conf <<FIN
DOMINIO="$DOMINIO"
CORREO="$CORREO"
FIN
chown root:tabibite /etc/tabibite/tabibite.env /etc/tabibite/sitio.conf; chmod 640 /etc/tabibite/tabibite.env /etc/tabibite/sitio.conf
umask 022
ok "Respuestas guardadas (si vuelves a ejecutar el instalador, no te las vuelve a pedir)"
MI_IP=$(ip -4 -j addr 2>/dev/null | python3 -c "import json,sys,ipaddress; print(next((a['local'] for i in json.load(sys.stdin) for a in i.get('addr_info',[]) if a.get('scope')=='global' and ipaddress.ip_address(a['local']).is_global),''))" 2>/dev/null)
[ -n "$MI_IP" ] || MI_IP=$(curl -4 -fsS --max-time 10 https://api.ipify.org 2>/dev/null || true)
if [ -n "$MI_IP" ]; then  # la vigilancia de bloqueos la necesita si el proveedor usa NAT
  sed -i '/^IP_PUBLICA=/d' /etc/tabibite/tabibite.env; echo "IP_PUBLICA=\"$MI_IP\"" >> /etc/tabibite/tabibite.env
  chown root:tabibite /etc/tabibite/tabibite.env; chmod 640 /etc/tabibite/tabibite.env
fi
ip_v4() { getent ahostsv4 "$1" 2>/dev/null | awk '{print $1; exit}'; }
ipv6_ajenas() {  # direcciones IPv6 (AAAA) de un nombre que NO son de este servidor
  python3 - "$1" <<'PY6'
import json, socket, subprocess, sys
try: dns = {a[4][0] for a in socket.getaddrinfo(sys.argv[1], None, socket.AF_INET6)}
except Exception: dns = set()
try: mias = {x['local'] for i in json.loads(subprocess.run(['ip', '-6', '-j', 'addr'], capture_output=True, text=True).stdout) for x in i.get('addr_info', [])}
except Exception: mias = set()
print(' '.join(sorted(dns - mias)))
PY6
}
dns_mal() {  # nombre, qué pasa
  mal "$1: $2"
  echo "   Sin eso no se puede poner el candado HTTPS. En la Zona DNS donde compraste el dominio:"
  echo "   registro A = $MI_IP para «@» y para «www», y ningún registro AAAA."
  echo "   Después espera una hora y vuelve a pegar la misma línea: el instalador seguirá donde lo dejó."
  exit 1
}
if [ "$PRUEBA" = 1 ]; then ojo "Modo prueba: no se comprueba el DNS"
else
  for H in "$DOMINIO" "www.$DOMINIO"; do
    A=$(ip_v4 "$H"); V6=$(ipv6_ajenas "$H")
    [ -n "$MI_IP" ] && [ "$A" = "$MI_IP" ] || dns_mal "$H" "todavía no apunta a este servidor (apunta a: ${A:-nada}; este servidor es: ${MI_IP:-?})"
    [ -z "$V6" ] || dns_mal "$H" "tiene un registro AAAA que lleva a otro sitio ($V6). Hay que borrarlo"
  done
  ok "$DOMINIO y www.$DOMINIO apuntan a este servidor ($MI_IP)"
  # El mismo nombre con la otra terminación (.com o .es) lleva al dominio principal, si ya apunta aquí
  REDIRIGIR=""; BASE="${DOMINIO%.*}"
  for EXT in com es; do
    OTRO="$BASE.$EXT"; [ "$OTRO" = "$DOMINIO" ] && continue
    for H in "$OTRO" "www.$OTRO"; do
      if [ "$(ip_v4 "$H")" = "$MI_IP" ] && [ -z "$(ipv6_ajenas "$H")" ]; then REDIRIGIR="$REDIRIGIR $H"
      elif [ -n "$(ip_v4 "$H")" ]; then ojo "$H existe pero no apunta (solo) a este servidor: si es tuyo, pon el registro A = $MI_IP, borra los AAAA y vuelve a pegar la línea"; fi
    done
  done
  REDIRIGIR="${REDIRIGIR# }"
fi
sed -i '/^REDIRIGIR=/d' /etc/tabibite/sitio.conf; echo "REDIRIGIR=\"${REDIRIGIR:-}\"" >> /etc/tabibite/sitio.conf
chown root:tabibite /etc/tabibite/sitio.conf; chmod 640 /etc/tabibite/sitio.conf
[ -n "${REDIRIGIR:-}" ] && ok "También llevarán a $DOMINIO: $REDIRIGIR"


# ── 1. Programas ──
paso "1/8 · Programas (unos 3 minutos)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq || parar "No se pudo actualizar la lista de programas"
if ! apt-cache policy caddy | grep -q "Candidate: [0-9]"; then add-apt-repository -y universe >/dev/null 2>&1; apt-get update -qq; fi
apt-get install -y -qq caddy nodejs git curl python3 ufw fail2ban unattended-upgrades ca-certificates >/dev/null || parar "No se pudieron instalar los programas"
NODE_MAYOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
[ "$NODE_MAYOR" -ge 18 ] || parar "Node es demasiado antiguo ($(node -v 2>/dev/null)). Hace falta la 18 o más."
ok "Caddy $(caddy version | awk '{print $1}') y Node $(node -v)"
timedatectl set-timezone Europe/Madrid 2>/dev/null || true

# ── 2. Código ──
paso "2/8 · Código de TabiBite"
if [ -d /opt/tabibite/.git ]; then
  git -C /opt/tabibite remote set-url origin "$REPO"   # por si el repositorio cambia de sitio
  git -C /opt/tabibite fetch -q origin main && git -C /opt/tabibite reset -q --hard origin/main || parar "No se pudo actualizar el código desde GitHub"
else
  rm -rf /opt/tabibite; git clone -q "$REPO" /opt/tabibite || parar "No se pudo descargar el código de $REPO"
fi
chmod 755 /opt/tabibite; chmod +x /opt/tabibite/scripts/*.sh /opt/tabibite/scripts/*.py
ok "Código en /opt/tabibite ($(git -C /opt/tabibite log -1 --format=%h))"

# ── 3. Datos y claves ──
paso "3/8 · Carpetas de datos"
install -d -m 755 -o tabibite -g tabibite /var/lib/tabibite /var/lib/tabibite/mapa
install -d -m 700 -o tabibite -g tabibite /var/lib/tabibite/lista
ok "La copia de la lista vive en /var/lib/tabibite/lista (solo la lee el portero)"

# ── 4. Primera copia de la lista ──
paso "4/8 · Primera copia de tu lista"
COPIA=$(runuser -u tabibite -- env HOJA_URL="$HOJA_URL" HOJA_CLAVE="$HOJA_CLAVE" ORIGENES="https://$DOMINIO" TABIBITE_DATOS=/var/lib/tabibite \
  node /opt/tabibite/servidor/servidor.mjs --copiar-una-vez 2>&1 | tail -1)
case "$COPIA" in sitios\ *) ok "Lista copiada: ${COPIA#sitios } sitios" ;; *) parar "No se pudo copiar la lista: $COPIA" ;; esac

# ── 5. Servicios que arrancan solos ──
paso "5/8 · Servicios automáticos"
install -m 644 /opt/tabibite/config/tabibite.service /etc/systemd/system/tabibite.service
tarea() {  # nombre, cuándo, orden
  cat > "/etc/systemd/system/tabibite-$1.service" <<EOF
[Unit]
Description=TabiBite · $1
[Service]
Type=oneshot
TimeoutStartSec=${4:-30min}
EnvironmentFile=/etc/tabibite/tabibite.env
ExecStart=$3
EOF
  cat > "/etc/systemd/system/tabibite-$1.timer" <<EOF
[Unit]
Description=TabiBite · $1 ($2)
[Timer]
OnCalendar=$2
RandomizedDelaySec=60
Persistent=true
[Install]
WantedBy=timers.target
EOF
}
tarea actualizar '*:0/10' '/bin/bash /opt/tabibite/scripts/actualizar.sh' 10min
tarea vigilar    '*:0/15' '/usr/bin/python3 /opt/tabibite/scripts/vigilar.py' 5min
tarea mapa       '*-*-* 04:30' '/bin/bash /opt/tabibite/scripts/mapa.sh --si-falta' 6h
tarea metricas   '*:05' '/usr/bin/python3 /opt/tabibite/scripts/metricas.py' 10min
if [ "$PRUEBA" = 1 ]; then
  pkill -f 'servidor/servidor.mjs' 2>/dev/null; sleep 1
  ( set -a; . /etc/tabibite/tabibite.env; set +a
    runuser -u tabibite -- env HOJA_URL="$HOJA_URL" HOJA_CLAVE="$HOJA_CLAVE" ORIGENES="$ORIGENES" TABIBITE_DATOS=/var/lib/tabibite METRICAS_CLAVE="${METRICAS_CLAVE:-}" \
      nohup node /opt/tabibite/servidor/servidor.mjs >> /var/log/tabibite-prueba.log 2>&1 & )
  sleep 2; pgrep -f 'servidor/servidor.mjs' >/dev/null && ok "Portero en marcha (modo prueba)" || parar "El portero no arranca"
else
  systemctl daemon-reload
  systemctl enable -q --now tabibite tabibite-actualizar.timer tabibite-vigilar.timer tabibite-mapa.timer tabibite-metricas.timer
  systemctl restart tabibite
  sleep 2
  systemctl is-active -q tabibite && ok "Portero en marcha (se reinicia solo si se para)" || parar "El portero no arranca: $(journalctl -u tabibite -n 5 --no-pager)"
fi

# ── 6. HTTPS y web ──
paso "6/8 · Web con HTTPS (Caddy)"
sed -e "s|__DOMINIO__|$DOMINIO|g" -e "s|__CORREO__|$CORREO|g" -e "s|__OTROS__|${REDIRIGIR:-}|g" /opt/tabibite/config/Caddyfile.plantilla > /etc/caddy/Caddyfile.nuevo
[ "$PRUEBA" = 1 ] && sed -i "s|^\temail .*|&\n\tlocal_certs|" /etc/caddy/Caddyfile.nuevo
caddy validate --config /etc/caddy/Caddyfile.nuevo --adapter caddyfile >/dev/null 2>&1 || parar "La configuración de Caddy no es válida: $(caddy validate --config /etc/caddy/Caddyfile.nuevo --adapter caddyfile 2>&1 | tail -2)"
[ -f /etc/caddy/Caddyfile ] && [ ! -f /etc/caddy/Caddyfile.original ] && cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.original
mv /etc/caddy/Caddyfile.nuevo /etc/caddy/Caddyfile
install -d -m 755 -o caddy -g caddy /var/log/caddy
if [ "$PRUEBA" = 1 ]; then
  caddy stop >/dev/null 2>&1; caddy start --config /etc/caddy/Caddyfile --adapter caddyfile >/var/log/caddy-prueba.log 2>&1 && ok "Caddy en marcha (modo prueba)" || parar "Caddy no arranca: $(tail -3 /var/log/caddy-prueba.log)"
else
  systemctl enable -q caddy; systemctl restart caddy
  systemctl is-active -q caddy && ok "Caddy en marcha" || parar "Caddy no arranca: $(journalctl -u caddy -n 5 --no-pager)"
fi

# ── 7. Seguridad ──
paso "7/8 · Seguridad"
if [ "$PRUEBA" = 1 ]; then ojo "Modo prueba: sin cortafuegos ni fail2ban"; else
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null && ok "Cortafuegos: solo se abren SSH y la web (80 y 443)"
systemctl enable -q --now fail2ban && ok "Fail2ban: bloquea a quien intente adivinar la contraseña"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
cat > /etc/apt/apt.conf.d/52tabibite-reinicio <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "05:00";
EOF
ok "Parches de seguridad automáticos (si alguno pide reiniciar, se reinicia a las 5:00 y todo vuelve solo)"
fi

# ── 8. Mapa ──
paso "8/8 · Mapa de España, Portugal e Italia (de 5 a 20 minutos)"
if /opt/tabibite/scripts/mapa.sh --si-falta; then ok "Mapa listo"
else ojo "El mapa no se ha podido descargar ahora. La web funciona con el mapa de provincias y el servidor lo reintentará solo cada noche."; fi

# ── Comprobaciones finales ──
paso "Comprobaciones finales"
FALLOS=0
comprueba() { if eval "$2" >/dev/null 2>&1; then ok "$1"; else mal "$1"; FALLOS=$((FALLOS+1)); fi; }
echo "Esperando al certificado HTTPS…"
for i in $(seq 1 36); do $CURL -fsS -o /dev/null --max-time 10 "https://$DOMINIO/" && break; sleep 5; done
comprueba "La web abre con HTTPS: https://$DOMINIO" "$CURL -fsS --max-time 15 https://$DOMINIO/ | grep -q TabiBite"
comprueba "www.$DOMINIO lleva a $DOMINIO" "$CURL -sS -o /dev/null -w '%{http_code}' --max-time 15 https://www.$DOMINIO/ | grep -q 30"
for H in ${REDIRIGIR:-}; do comprueba "$H lleva a $DOMINIO" "$CURL -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 https://$H/ | grep -q '^30[18] https://$DOMINIO/'"; done
comprueba "El portero entrega la lista por partes" "$CURL -fsS --max-time 15 -H 'Origin: https://$DOMINIO' https://$DOMINIO/v1/resumen | python3 -c 'import json,sys; assert json.load(sys.stdin)[\"total\"] >= 100'"
comprueba "Desde otra web no se puede leer la lista" "[ \"\$($CURL -s -o /dev/null -w '%{http_code}' -H 'Origin: https://copion.com' https://$DOMINIO/v1/resumen)\" = 403 ]"
comprueba "La copia de la lista está guardada" "$CURL -fsS --max-time 15 https://$DOMINIO/estado | python3 -c 'import json,sys; assert json.load(sys.stdin)[\"copia\"]'"
comprueba "El mapa se sirve desde este servidor" "[ \"\$($CURL -fsS -r 0-6 https://$DOMINIO/mapa/zona.pmtiles)\" = PMTiles ]"
[ "$PRUEBA" = 1 ] || comprueba "Fail2ban vigila los intentos de entrar por SSH" "fail2ban-client status sshd"
runuser -u tabibite -- python3 /opt/tabibite/scripts/vigilar.py >/dev/null 2>&1 || python3 /opt/tabibite/scripts/vigilar.py >/dev/null 2>&1
LISTADA=$(python3 -c 'import json; print(json.load(open("/var/lib/tabibite/bloqueo.json")).get("listada"))' 2>/dev/null)
case "$LISTADA" in
  False) ok "La IP no está en las listas de bloqueo de LaLiga" ;;
  True)  mal "La IP de este servidor está en las listas de bloqueo de LaLiga"; FALLOS=$((FALLOS+1)) ;;
  *)     ojo "No he podido consultar ahora las listas de bloqueo; el servidor lo mira solo cada 15 minutos" ;;
esac
echo
if [ "$FALLOS" = 0 ]; then
  echo -e "${VE}${NE}✔ TabiBite funcionando en https://$DOMINIO${NO}"
  echo "Ya puedes escribir exit y cerrar esta ventana. No tienes que volver a entrar."
else
  echo -e "${RO}${NE}$FALLOS comprobación(es) en rojo.${NO} Haz una captura de esta ventana y mándasela a Claude."
fi
