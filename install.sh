#!/usr/bin/env bash
# Chrono : installation et mise à jour en une commande (Debian / Ubuntu).
#   curl -fsSL https://raw.githubusercontent.com/__OWNER__/chrono/main/install.sh | bash
# Port personnalisé :
#   curl -fsSL https://raw.githubusercontent.com/__OWNER__/chrono/main/install.sh | CHRONO_PORT=9000 bash
set -euo pipefail

REPO="${CHRONO_REPO:-https://github.com/__OWNER__/chrono.git}"
BRANCH="${CHRONO_BRANCH:-main}"
DIR="${CHRONO_DIR:-/opt/chrono}"
PORT_OVERRIDE="${CHRONO_PORT:-}"

green() { printf '\033[1;32m%s\033[0m\n' "$*"; }
blue() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31mErreur :\033[0m %s\n' "$*" >&2; exit 1; }

# 1. sudo si on n'est pas root
if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  command -v sudo >/dev/null 2>&1 || fail "sudo est nécessaire (ou lance le script en root)."
  SUDO="sudo"
  # sudo lit le mot de passe sur le terminal, même avec « curl | bash ».
  $SUDO true || fail "impossible d'obtenir les droits sudo."
fi

# 2. git et curl
need=()
command -v git >/dev/null 2>&1 || need+=(git)
command -v curl >/dev/null 2>&1 || need+=(curl)
if [ ${#need[@]} -gt 0 ]; then
  blue "Installation de ${need[*]}"
  $SUDO apt-get update -qq </dev/null
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}" ca-certificates </dev/null
fi

# 3. Docker et le plugin compose
if ! command -v docker >/dev/null 2>&1; then
  blue "Installation de Docker (script officiel get.docker.com)"
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  $SUDO sh /tmp/get-docker.sh </dev/null
  rm -f /tmp/get-docker.sh
fi
if ! $SUDO docker compose version >/dev/null 2>&1; then
  blue "Installation du plugin docker compose"
  $SUDO apt-get update -qq </dev/null
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-compose-plugin </dev/null \
    || fail "le plugin docker compose est introuvable. Installe-le puis relance la commande."
fi
$SUDO systemctl enable --now docker >/dev/null 2>&1 || true

# Docker sans sudo si l'utilisateur est déjà dans le groupe docker
if docker info >/dev/null 2>&1; then DOCKER="docker"; else DOCKER="$SUDO docker"; fi

# 4. Clonage ou mise à jour
if [ -d "$DIR/.git" ]; then
  blue "Mise à jour de $DIR"
  $SUDO git -C "$DIR" remote set-url origin "$REPO"
  $SUDO git -C "$DIR" fetch --quiet origin "$BRANCH"
  $SUDO git -C "$DIR" reset --quiet --hard "origin/$BRANCH"
else
  blue "Téléchargement de Chrono dans $DIR"
  $SUDO mkdir -p "$(dirname "$DIR")"
  $SUDO git clone --quiet --branch "$BRANCH" "$REPO" "$DIR"
fi

# 5. Fichier .env
if [ ! -f "$DIR/.env" ]; then
  $SUDO cp "$DIR/.env.example" "$DIR/.env"
fi
if [ -n "$PORT_OVERRIDE" ]; then
  [[ "$PORT_OVERRIDE" =~ ^[0-9]+$ ]] || fail "CHRONO_PORT doit être un nombre."
  $SUDO sed -i "s/^CHRONO_PORT=.*/CHRONO_PORT=$PORT_OVERRIDE/" "$DIR/.env"
fi
PORT="$(grep -E '^CHRONO_PORT=' "$DIR/.env" | cut -d= -f2 | tr -d '[:space:]')"
PORT="${PORT:-8080}"

# Le conteneur tourne avec l'utilisateur « node » (uid 1000) : il doit pouvoir écrire son cache.
$SUDO mkdir -p "$DIR/data"
$SUDO chown -R 1000:1000 "$DIR/data"

# 6. Lancement
blue "Construction et lancement du conteneur (port $PORT)"
(cd "$DIR" && $DOCKER compose up -d --build --remove-orphans)

blue "Attente du démarrage"
ok=""
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ -n "$ok" ] || fail "Chrono ne répond pas sur le port $PORT. Logs : cd $DIR && $DOCKER compose logs"

if command -v ufw >/dev/null 2>&1 && $SUDO ufw status 2>/dev/null | grep -q "Status: active"; then
  blue "Ouverture du port $PORT dans ufw"
  $SUDO ufw allow "$PORT/tcp" >/dev/null
fi

# 7. Adresse finale
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
IP="${IP:-localhost}"
echo
green "Chrono est prêt : http://$IP:$PORT"
echo "Mettre à jour : relance la même commande. Désinstaller : bash $DIR/uninstall.sh"
