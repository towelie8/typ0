#!/usr/bin/env bash
# Baut typ0 lokal und bringt es auf den Server: zuerst die API (Container `typ0-api`), dann die
# statische Seite. Aufruf aus dem Repo-Wurzelverzeichnis:
#   deploy/deploy.sh
set -euo pipefail

HOST="${DEPLOY_HOST:-towelies-server}"
TARGET="${DEPLOY_TARGET:-/var/www/typ0}"
API_TARGET="${DEPLOY_API_TARGET:-/home/admin/projects/typ0-api}"

cd "$(dirname "$0")/.."

# Alle Schritte teilen sich eine SSH-Verbindung. Einzelne Verbindungen kurz hintereinander
# sperrt der Server zeitweise aus ("Connection refused" mitten im Deployment).
SSH_DIR="$(mktemp -d)"
SSH=(ssh -o ControlMaster=auto -o "ControlPath=$SSH_DIR/%C" -o ControlPersist=60)
trap '"${SSH[@]}" -O exit "$HOST" 2>/dev/null || true; rm -rf "$SSH_DIR"' EXIT
export RSYNC_RSH="${SSH[*]}"

npm ci
npm test
npm run build
npm run build:server

# Die API zuerst: Die neue Seite erwartet sie, die alte stört sich nicht an ihr.
# data/ (die SQLite-Datei) bleibt unberührt.
"${SSH[@]}" "$HOST" "mkdir -p '$API_TARGET/app' '$API_TARGET/data'"
rsync -az dist-server/server.js "$HOST:$API_TARGET/app/server.js"
rsync -az deploy/docker-compose.yml "$HOST:$API_TARGET/docker-compose.yml"
rsync -az deploy/backup.sh "$HOST:$API_TARGET/backup.sh"
"${SSH[@]}" "$HOST" "cd '$API_TARGET' && docker compose up -d --force-recreate \
  && for i in 1 2 3 4 5 6 7 8 9 10; do curl -fsS http://127.0.0.1:8090/api/health >/dev/null 2>&1 && exit 0; sleep 1; done; \
  echo 'typ0-api antwortet nicht:' >&2; docker compose logs --tail 20 api >&2; exit 1"

"${SSH[@]}" "$HOST" "mkdir -p '$TARGET'"
# Erst die neuen Assets, dann index.html: Wer die Seite währenddessen lädt, bekommt nie
# eine index.html, deren Assets noch fehlen.
rsync -az dist/assets/ "$HOST:$TARGET/assets/"
rsync -az --delete dist/ "$HOST:$TARGET/"

echo "Deployt nach $HOST:$TARGET, API in $HOST:$API_TARGET"
