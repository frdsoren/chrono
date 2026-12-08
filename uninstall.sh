#!/usr/bin/env bash
# Chrono : désinstallation. Arrête le conteneur, supprime l'image et le dossier.
#   bash /opt/chrono/uninstall.sh
# Docker lui-même n'est pas désinstallé.
set -euo pipefail

DIR="${CHRONO_DIR:-/opt/chrono}"
case "$DIR" in /|""|/home|/opt|/usr|/etc) echo "Dossier refusé : $DIR" >&2; exit 1;; esac
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi
if docker info >/dev/null 2>&1; then DOCKER="docker"; else DOCKER="$SUDO docker"; fi

if [ -f "$DIR/docker-compose.yml" ]; then
  PORT="$(grep -E '^CHRONO_PORT=' "$DIR/.env" 2>/dev/null | cut -d= -f2 | tr -d '[:space:]')"
  echo "==> Arrêt du conteneur"
  (cd "$DIR" && $DOCKER compose down --rmi local --remove-orphans) || true
  if [ -n "${PORT:-}" ] && command -v ufw >/dev/null 2>&1 && $SUDO ufw status 2>/dev/null | grep -q "Status: active"; then
    $SUDO ufw delete allow "$PORT/tcp" >/dev/null 2>&1 || true
  fi
fi

# On quitte le dossier avant de le supprimer (le script peut s'y trouver).
cd /
echo "==> Suppression de $DIR"
$SUDO rm -rf -- "$DIR"
printf '\033[1;32m%s\033[0m\n' "Chrono est désinstallé."
