# typ0

Web-App zum Erlernen des 10-Finger-Schreibens auf der deutschen QWERTZ-Tastatur, gedacht für
absolute Anfänger. Online unter https://typ0.codebaserehab.de.

- Tastatur mit Fingerzonen: Jede Taste ist in der Farbe des Fingers eingefärbt, der sie drückt.
  Die Legende unter der Tastatur ordnet die Farben den Fingern zu.
- Beim Tastendruck (echte Tastatur oder Klick) leuchtet die Taste auf, ein Kreis in der
  Fingerfarbe zieht sich auf ihr zusammen, und ein Text nennt den zuständigen Finger.
- Geführter Lernpfad in neun Lektionen, von der Grundstellung bis zur Zahlenreihe. Jede Übung
  beginnt mit Silben, danach folgen echte Wörter, beides nur aus bereits gelernten Tasten.
- Ein Tippfehler hält die Übung an, bis die richtige Taste kommt. Ab 95 % Genauigkeit wird die
  nächste Lektion freigeschaltet. Der Fortschritt bleibt im Browser gespeichert.
- Optional mit Konto (Name und Passwort, keine E-Mail): Der Fortschritt wandert dann auf andere
  Geräte mit, und bestandene Übungen erscheinen in der Rangliste der Lektion.
- Bei `prefers-reduced-motion: reduce` entfällt die Kreis-Animation.

Stack: Vite, React, TypeScript, Tailwind CSS v4, `motion/react`; Tests mit Vitest und Playwright.
Die Seite selbst ist statisch. Konten und Rangliste liefert eine kleine API unter `server/`
(Node.js ohne Framework, SQLite über `node:sqlite`). Ohne die API läuft die Seite wie zuvor,
nur ohne Anmeldung und Rangliste.

## Starten

Voraussetzung: Node.js 24 und npm.

```bash
npm install
npm run dev          # Entwicklungsserver, Adresse steht in der Ausgabe (meist http://localhost:5173)
```

Weitere Befehle:

```bash
npm run server       # API bauen und auf http://localhost:8090 starten (Datenbank: ./typ0.sqlite)
npm run build        # Typprüfung und Produktions-Build nach dist/
npm run build:server # API nach dist-server/server.js bündeln
npm run preview      # dist/ lokal ausliefern
npm test             # Unit-Tests (Vitest), auch die der API
npm run test:e2e     # Browser-Tests (Playwright); baut selbst, startet API und vite preview
npx vitest run src/lib/textgen.test.ts -t "erlaubte Zeichen"   # einzelner Test
```

Vor dem ersten `npm run test:e2e` den Browser installieren: `npx playwright install chromium`.

Für Anmeldung und Rangliste in der Entwicklung `npm run server` in einem zweiten Terminal starten.
Dev-Server und Vorschau reichen `/api` an `http://localhost:8090` weiter (anderes Ziel: Umgebungsvariable
`TYP0_API`). Läuft die API nicht, blendet die Seite Anmeldung und Rangliste aus.

## Neue Lektion hinzufügen

Lektionen stehen in [`src/data/lessons.json`](src/data/lessons.json). Freigeschaltet wird in der
Reihenfolge des Arrays: Eine Lektion ist offen, sobald die vorige bestanden ist.

```json
{
  "id": "sonderzeichen",
  "title": "Plus, Raute und Kleiner-als",
  "description": "Der rechte kleine Finger greift nach + und #, der linke nach <.",
  "newKeys": ["+", "#", "<"],
  "minAccuracy": 95
}
```

| Feld | Bedeutung |
|---|---|
| `id` | Eindeutiger Schlüssel. Unter ihm wird der Fortschritt gespeichert; nachträglich nicht ändern. |
| `title`, `description` | Anzeige im Lernpfad und über der Übung. |
| `newKeys` | Zeichen, die in dieser Lektion dazukommen. `" "` ist die Leertaste, Großbuchstaben und Shift-Zeichen (`:`, `?`) werden mit Shift getippt. |
| `minAccuracy` | Genauigkeit in Prozent, ab der die nächste Lektion freigeschaltet wird. |

Übungstexte werden automatisch erzeugt (`src/lib/textgen.ts`). Sie enthalten nur Zeichen aus
`newKeys` dieser und aller vorigen Lektionen, und jede neue Taste kommt mindestens einmal vor.
Für die echten Wörter liest der Generator die Liste in [`src/data/words.ts`](src/data/words.ts):
Ein Wort wird verwendet, sobald alle seine Buchstaben gelernt sind; vor der Shift-Lektion
erscheint es klein geschrieben. Wer mehr Abwechslung möchte, ergänzt dort einfach Wörter.

Die Tests prüfen jede Lektion automatisch: eindeutige IDs, kein Zeichen doppelt eingeführt, nur
Zeichen der Tastatur, Übungstexte nur aus erlaubten Zeichen. Nach einer Änderung `npm test`
ausführen.

Zeichen, die nur mit Alt Gr erreichbar sind (`@`, `€`, `{`), unterstützt das Tastaturmodell
noch nicht.

## Konten und Rangliste

- **Konto:** Name (3 bis 20 Zeichen, öffentlich in der Rangliste) und Passwort (mindestens 8 Zeichen).
  Es gibt keine E-Mail-Adresse und deshalb kein Zurücksetzen des Passworts. Das Konto lässt sich in der
  App samt allen Daten löschen.
- **Fortschritt:** Mit Konto führt der Server den Stand, der Browser hält eine Kopie und gleicht sie
  bei jedem Laden und Speichern ab (`SyncedStore`). Beim Erstellen eines Kontos wird der bisherige
  Fortschritt des Browsers übernommen.
- **Rangliste:** Je Lektion und Person zählt die schnellste bestandene Übung (Anschläge pro Minute,
  bei Gleichstand die Genauigkeit, danach das frühere Datum).
- **Schutz vor erfundenen Ergebnissen:** Der Browser meldet keine Zahlen, sondern die Anschläge mit
  ihren Zeiten. Der Server spielt sie mit demselben Reducer nach (`src/lib/trainer.ts`) und rechnet
  selbst. Den Übungstext gibt mit Konto der Server vor, wenn die Lektion startet; die behauptete Dauer
  darf nicht länger sein als die seitdem auf dem Server vergangene Zeit, und mehr als 1200 Anschläge
  pro Minute zählen nicht. Ein Programm, das die Tasten in Echtzeit sendet, wird nicht erkannt; es kann
  Ergebnisse bis zu dieser Grenze erzeugen.
- **Gespeichert wird** in einer SQLite-Datei: Name, Passwort-Hash (scrypt), Sitzungen (nur als Hash),
  Fortschritt und Bestleistung je Lektion. Ein Cookie (`typ0_session`, HttpOnly, SameSite=Strict)
  hält 30 Tage angemeldet.

Die Schnittstelle (`/api/...`) steht in `server/app.ts`, die ausgetauschten Formate in `src/lib/apiTypes.ts`.

## Deployment

`npm run build` erzeugt in `dist/` eine statische Seite: `index.html` plus Dateien unter
`dist/assets/`, deren Namen einen Inhalts-Hash tragen. Jeder Webserver kann sie ausliefern. Ohne
Konten speichert jeder Browser seinen Fortschritt selbst (`localStorage`); für Anmeldung und
Rangliste muss zusätzlich die API laufen (siehe unten).

```bash
npm ci
npm run build
rsync -av --delete dist/ user@server:/var/www/typ0/
```

Für den eigenen Server liegen eine fertige nginx-Konfiguration ([`deploy/typ0.codebaserehab.de.nginx`](deploy/typ0.codebaserehab.de.nginx))
und ein Skript bereit, das testet, baut, die API aktualisiert und `dist/` per rsync hochlädt:

```bash
deploy/deploy.sh                                  # Standard: towelies-server:/var/www/typ0
DEPLOY_HOST=anderer-server deploy/deploy.sh       # anderer SSH-Host
```

### API

`npm run build:server` bündelt die API zu einer einzigen Datei `dist-server/server.js` ohne weitere
Abhängigkeiten. Sie braucht Node.js 24 (wegen `node:sqlite`) und läuft auf dem Server in einem
Container ([`deploy/docker-compose.yml`](deploy/docker-compose.yml), Image `node:24-slim`), der nur
auf `127.0.0.1:8090` lauscht. nginx reicht `/api/` dorthin durch (Abschnitt `location /api/` in der
nginx-Konfiguration). `deploy/deploy.sh` legt alles unter `/home/admin/projects/typ0-api/` ab:

```
app/server.js         die gebündelte API (bei jedem Deployment ersetzt)
data/typ0.sqlite      die Datenbank (bleibt beim Deployment unberührt)
docker-compose.yml
backup.sh             Datensicherung (siehe unten)
backups/              die Sicherungen
```

**Datensicherung.** [`deploy/backup.sh`](deploy/backup.sh) zieht über die Backup-Schnittstelle von
SQLite eine in sich stimmige Kopie der Datenbank, prüft sie und legt sie als
`backups/typ0-JJJJ-MM-TT.sqlite.gz` ab; die letzten 30 Tage bleiben liegen. Auf dem Server läuft das
Skript täglich um 3:15 Uhr über die crontab von `admin`:

```
15 3 * * * /home/admin/projects/typ0-api/backup.sh >> /home/admin/projects/typ0-api/backups/backup.log 2>&1
```

Die Sicherungen liegen auf demselben Server wie die Datenbank: Sie helfen bei einer beschädigten
Datei oder einem Bedienfehler, nicht beim Verlust des Servers. Zurückspielen: Container stoppen
(`docker compose stop`), Sicherung nach `data/typ0.sqlite` entpacken, `data/typ0.sqlite-wal` und
`-shm` löschen, Container starten.

Umgebungsvariablen der API: `PORT` (8090), `HOST` (127.0.0.1), `TYP0_DB` (Pfad der SQLite-Datei).
Hinter einem Proxy müssen `X-Forwarded-Host`, `X-Forwarded-Proto` und `X-Real-IP` gesetzt sein:
Die API vergleicht den Host mit dem `Origin` der Anfrage, setzt das Cookie nur bei `https` als
`Secure` und begrenzt Anmeldeversuche je IP.

### Caddy

Caddy holt das TLS-Zertifikat für die Domain selbst.

```caddy
typ0.example.de {
	root * /var/www/typ0
	encode zstd gzip
	file_server

	@assets path /assets/*
	header @assets Cache-Control "public, max-age=31536000, immutable"
	header /index.html Cache-Control "no-cache"
}
```

### nginx

```nginx
server {
    listen 80;
    server_name typ0.example.de;
    root /var/www/typ0;
    index index.html;

    gzip on;
    gzip_types text/css application/javascript image/svg+xml;

    # Dateinamen enthalten einen Hash und ändern sich bei jedem Build.
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # index.html immer neu laden, damit ein neuer Build sofort ankommt.
    location = /index.html {
        add_header Cache-Control "no-cache";
    }
}
```

Für HTTPS mit nginx z. B. `certbot --nginx -d typ0.example.de` ausführen.

Die App braucht kein Routing auf dem Server, weil sie nur aus einer Seite besteht. Soll sie in
einem Unterverzeichnis laufen (`https://example.de/typ0/`), beim Build den Pfad angeben:
`npx vite build --base=/typ0/`.

## Projektstruktur

```
src/data/layout.ts      ISO-QWERTZ-Layout, einzige Quelle für Tasten, Positionen und Finger
src/data/fingers.ts     Namen und Farben der Finger
src/data/lessons.json   Lektionen
src/data/words.ts       Wortliste für Übungstexte
src/lib/                Reine Logik mit Tests: Textgenerator, Trainer, Statistik, Shift-Regel, Fortschritt
src/lib/api.ts          Aufrufe der API aus dem Browser
src/components/         Tastatur, Lernpfad, Trainer, Hinweise, Konto, Rangliste
server/                 API: Konten, Fortschritt, Durchläufe prüfen, Rangliste (nutzt die Logik aus src/lib/)
deploy/                 nginx-Konfiguration, Container-Definition der API, Deploy-Skript
e2e/                    Playwright-Tests
```

Der Fortschritt läuft über die Schnittstelle `ProgressStore` (`src/lib/progress/`). Ohne Konto steht
`LocalStorageStore` dahinter, mit Konto `SyncedStore`, das eine lokale Kopie mit dem Server abgleicht.
Die Komponenten kennen nur die Schnittstelle.
