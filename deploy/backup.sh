#!/usr/bin/env bash
# Sichert die SQLite-Datei der typ0-API. Läuft auf dem Server neben docker-compose.yml
# (/home/admin/projects/typ0-api/backup.sh), täglich per crontab von `admin`:
#   15 3 * * * /home/admin/projects/typ0-api/backup.sh >> /home/admin/projects/typ0-api/backups/backup.log 2>&1
# Ergebnis: backups/typ0-JJJJ-MM-TT.sqlite.gz, die letzten $KEEP Tage bleiben liegen.
# Zurückspielen: Container stoppen, Sicherung nach data/typ0.sqlite entpacken, data/typ0.sqlite-wal
# und -shm löschen, Container starten.
set -euo pipefail

KEEP="${TYP0_BACKUP_KEEP:-30}"
DIR="$(cd "$(dirname "$0")" && pwd)"
NAME="typ0-$(date +%F).sqlite"

mkdir -p "$DIR/backups"

# Die Kopie entsteht im Container über die Backup-Schnittstelle von SQLite: Sie ist auch dann in sich
# stimmig, wenn die API währenddessen schreibt. Einfaches Kopieren der Datei wäre das nicht (WAL).
docker exec -i typ0-api node --disable-warning=ExperimentalWarning - <<'JS'
const { DatabaseSync, backup } = require('node:sqlite')
const fs = require('node:fs')
const target = '/data/backup.tmp'
fs.rmSync(target, { force: true })
const db = new DatabaseSync('/data/typ0.sqlite', { readOnly: true })
backup(db, target).then(() => {
  db.close()
  const copy = new DatabaseSync(target, { readOnly: true })
  const check = copy.prepare('pragma integrity_check').get().integrity_check
  const users = copy.prepare('select count(*) as n from users').get().n
  copy.close()
  // Das Öffnen der Kopie legt Begleitdateien an (WAL-Modus).
  for (const suffix of ['-wal', '-shm']) fs.rmSync(target + suffix, { force: true })
  if (check !== 'ok') throw new Error(`Sicherung beschädigt: ${check}`)
  console.log(`${new Date().toISOString()} gesichert, ${users} Konten`)
}).catch((error) => {
  console.error(`${new Date().toISOString()} Sicherung fehlgeschlagen: ${error.message}`)
  fs.rmSync(target, { force: true })
  process.exit(1)
})
JS

gzip -c "$DIR/data/backup.tmp" > "$DIR/backups/$NAME.gz.tmp"
mv "$DIR/backups/$NAME.gz.tmp" "$DIR/backups/$NAME.gz"
rm -f "$DIR/data/backup.tmp"

# Alte Sicherungen entfernen, die neuesten $KEEP behalten.
ls -1 "$DIR"/backups/typ0-*.sqlite.gz | sort -r | tail -n "+$((KEEP + 1))" | xargs -r rm -f
