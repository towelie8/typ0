# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Projektstand

typ0 ist eine Web-App zum Erlernen des 10-Finger-Schreibens auf deutscher QWERTZ-Tastatur
(Zielgruppe: absolute Anfänger). Stand: M1–M5 fertig (Tastatur mit Fingerzonen, Kreis-Animation, Lernpfad mit Trainer, README). Live unter
https://typ0.codebaserehab.de (nginx auf `towelies-server`, Zertifikat per certbot, Aktualisierung mit
`deploy/deploy.sh`). Konten, Server-Fortschritt und Rangliste (#7, #9) liefert die API unter `server/`
(Container `typ0-api` auf dem Server). Start, neue Lektionen, Konten und Deployment beschreibt `README.md`.

## Befehle

```bash
npm run dev                          # Dev-Server (reicht /api an :8090 weiter)
npm run server                       # API bauen und auf :8090 starten (für Anmeldung/Rangliste im Dev-Server)
npm run build                        # Typecheck (tsc) + Produktions-Build nach dist/
npm run build:server                 # API nach dist-server/server.js bündeln
npm test                             # Vitest (src/**/*.test.ts und server/**/*.test.ts)
npx vitest run src/data/layout.test.ts -t "Grundstellung"   # einzelner Test
npm run test:e2e                     # Playwright; baut und startet selbst die API (:8791) und `vite preview` (:4173)
```

Node.js 24 ist Pflicht (`.nvmrc`; `node:sqlite`, aktuelle Vite/Vitest). Playwright-Browser fehlen nach
einem Update → `npx playwright install chromium`. Playwright verwendet laufende Server auf :4173/:8791
wieder: Hängt dort noch ein alter Prozess, testet man gegen einen alten Build.

## Architektur

- `src/data/layout.ts` ist die **einzige Quelle** für das ISO-QWERTZ-Layout: Reihen als Tabellen
  (`KeyboardEvent.code`, Zeichen, Shift-Zeichen, Finger, Breite), x-Positionen werden daraus berechnet.
  `code` ist die physische US-Position, daher liefert `KeyY` ein „z“. ISO-Enter reicht über zwei Reihen
  (`keysInRow` liefert beide Ausschnitte). Abfragen über `keyByCode`/`keyByChar`, Grundstellung in `HOME_KEYS`.
- `src/data/fingers.ts`: Name und Farben je Finger. `src/components/Keyboard.tsx` zeichnet das SVG nur
  aus diesen Daten; die Tasten tragen `data-code`/`data-finger`/`data-home`/`data-guide`, Anschlag-Kreise
  `data-press-circle` (von E2E-Tests genutzt).
- Eingabe: `src/hooks/useKeyState.ts` hört window-weit auf keydown/keyup (über `code`, nicht `key`) und
  verwaltet den Zustand über den reinen Reducer `src/lib/keyState.ts` (`pressed` = gehalten,
  `active` = zuletzt gedrückt, bleibt für die Fingeranzeige stehen). Klicks auf die SVG-Tasten gehen
  über dieselben `press`/`release`-Funktionen. Strg/Meta-Kürzel werden nicht abgefangen, Tab bleibt frei.
- Anschlag-Rückmeldung (Wunsch User, ersetzt die Hände): Jeder neue Anschlag (`presses` im Reducer) lässt auf der
  Taste einen Kreis in der Zonenfarbe erscheinen, der sich zusammenzieht und verblasst (`PressCircle` in
  `Keyboard.tsx`, `data-press-circle`). Bei `useReducedMotion()` kein Kreis. Welche Farbe zu welchem Finger
  gehört, zeigt die Legende. `src/lib/digits.ts` teilt den Layout-`thumb` in `l-thumb`/`r-thumb`
  (Leertaste = rechter Daumen) für Hinweistexte und Shift-Regel.
- Shift-Regel: `strokesForChar` in `src/lib/strokes.ts` (Shift mit der Gegenhand); `shiftAdvice` im
  Reducer meldet Shift auf der falschen Seite.
- Lernpfad: `src/data/lessons.json` (Reihenfolge = Freischaltreihenfolge, `newKeys` als Zeichen, Großbuchstaben
  = mit Shift), Wortliste `src/data/words.ts`. `src/lib/textgen.ts` erzeugt Übungstexte nur aus gelernten
  Zeichen (`allowedChars`), Wörter vor der Shift-Lektion klein (`fitWord`). Tests prüfen jede Lektion.
- Trainer: reiner Reducer `src/lib/trainer.ts`, prüft `code` + Shift statt `key` (OS-Layout egal). Eingaben
  kommen über den `onKey`-Callback von `useKeyState`. Ohne laufende Lektion ist die Seite die freie Tastatur
  (M2/M3-Tests verlassen sich darauf).
- Tastaturbedienung (#8): Der Lernpfad fokussiert die vorgeschlagene bzw. zuletzt verlassene Lektion
  (`suggestedLesson`, Pfeiltasten über `lessonFocusTarget` in `src/lib/lessonNav.ts`), Enter startet, Esc
  verlässt die Lektion (Listener in `App.tsx`), im Ergebnis hat die naheliegende Aktion `autoFocus`.
  Leertaste bleibt Tipp-Taste und löst keine Buttons aus; Pfeiltasten/Esc sind keine Layout-Tasten.
- Fortschritt nur über `ProgressStore` (`src/lib/progress/`), nie direkt `localStorage`; Schlüssel
  `typ0.progress.v1` (ohne Konto) bzw. `typ0.progress.v1.user.<name>`. Mit Konto gleicht `SyncedStore`
  die lokale Kopie über `PUT /api/progress` ab; der Server führt zusammen (`mergeProgress`, je Lektion
  der bessere Wert). Genauigkeit wird abgerundet (`stats.ts`).
- API (`server/`): `createApp` in `app.ts` ist eine reine Funktion `(Request, ip) → Response` und wird in
  den Tests ohne Netzwerk aufgerufen; `main.ts` hängt sie an `node:http`. SQLite über `node:sqlite`
  (`db.ts`), Passwörter mit scrypt, Sitzungs-Cookie `typ0_session`. Der Server importiert die Logik aus
  `src/lib/` (Trainer, Statistik, Textregeln) und wird mit `vite build --ssr` zu einer Datei gebündelt.
  Formate stehen in `src/lib/apiTypes.ts`, die Browser-Seite in `src/lib/api.ts`.
- Rangliste: Mit Konto erzeugt der Server den Übungstext beim Start der Lektion (`POST /api/runs`, der
  Start in `App.tsx` wartet darauf; ohne Antwort eigener Text und keine Wertung). Der Browser meldet nur
  Anschläge mit Zeiten (`Session.keys`). Der Server spielt sie mit `trainerReducer` nach
  (`server/runs.ts`) und lehnt ab, was länger gedauert haben will, als auf dem Server Zeit vergangen
  ist, oder schneller ist als `MAX_CPM`. Nur bestandene Durchläufe kommen in `records` (eine Bestleistung je Person und Lektion).
- Ohne erreichbare API (`useAccount` → `unavailable`) blendet die App Navigation, Konto und Rangliste aus.
  Ansichten wechselt `view` in `App.tsx` (`learn`/`ranking`/`account`), kein Router.
- `useKeyState` fängt Tasten in Eingabefeldern (`input`, `select`, `textarea`) nicht ab.
- E2E: `typeExercise`/`codeForChar` in `e2e/helpers.ts` tippen den Übungstext aus `data-text` ab. Ohne
  Verzögerung ist das für die Rangliste zu schnell (wird abgelehnt); `typeExercise(page, 70)` tippt in
  menschlichem Tempo. Die E2E-Tests teilen sich eine Datenbank im Speicher: je Test eigene Kontonamen.
- Texte über Finger: `FINGERS[f].name` (Nominativ) bzw. `.dative` („mit dem rechten Zeigefinger“).
- Stolperstein: `'ß'.toUpperCase()` ist „SS“. Buchstabentasten erkennt man daran, dass `shiftChar`
  der Großbuchstabe von `char` ist (`isLetterKey` in `src/lib/keyName.ts`).
- E2E: Die keydown-Listener hängen erst nach dem ersten Effekt; vor Tastendrücken direkt nach
  `goto()` `waitForKeyListener(page)` aus `e2e/helpers.ts` aufrufen.

## Session-Ablauf (`mabe/`)

- Vor jeder Session `mabe/prompt/session_prompt.md` lesen: verbindliche Entscheidungen
  (Vite + React + TS + Tailwind v4 + `motion/react`, eigene SVGs statt `vkeyboardhand`,
  Vitest + Playwright, Fortschritt über `ProgressStore`), Architektur, Meilensteine M1–M5.
  Er geht `mabe/prompt/project_prompt.md` (Rohanforderungen) vor.
- Offene Todos stehen in `mabe/starter.md`.
- Nach jeder Session ein Session-Log unter `mabe/session/` anlegen.

## Vorgaben aus dem Project Prompt (Kurzfassung)

- Umsetzungsreihenfolge: statische Tastatur + Fingerzonen → Interaktion (Taste/Klick) →
  Hand-Animation (später durch Kreis-Animation ersetzt) → Lernpfad mit Lektionslogik.
- Lernpfad: Grundreihe+Leertaste → obere Reihe → untere Reihe → Shift/Satzzeichen →
  (optional) Zahlen/Sonderzeichen. Übungstexte nur aus bereits gelernten Tasten;
  Freischaltung der nächsten Lektion ab 95 % Genauigkeit.
- Fingerzuordnung muss QWERTZ-korrekt sein: Grundstellung A/S/D/F und J/K/L/Ö, Daumen auf
  Leertaste; Ä, Ö, Ü und ß gehören zum rechten kleinen Finger.
- `prefers-reduced-motion` muss Animationen reduzieren/abschalten.
- App-Sprache Deutsch. Lektionsdaten so modular halten, dass neue Lektionen leicht ergänzt
  werden können; README muss Start und Hinzufügen neuer Lektionen dokumentieren.

## Definition of Done

`npm run build` fehlerfrei; im Browser geprüft: Tastatur + Fingerfarben korrekt,
Highlight und Kreis-Animation bei Tastendruck/Klick, Lektion 1 spielbar und schaltet bei
≥ 95 % die nächste frei, Fortschritt übersteht Reload, reduzierte Animationen bei
`prefers-reduced-motion: reduce`.

## Git

Privates Repo: als `towelie8 <57617678+towelie8@users.noreply.github.com>` committen
(repo-lokal gesetzt), keine KI-Attribution in Commits, PR-Titeln und PR-Beschreibungen
(kein `Co-Authored-By`, kein „Generated with …“).

Nie direkt auf `main` arbeiten: Jede Änderung bekommt einen eigenen Branch `typ0-<thema>`
(von aktuellem `origin/main`), wird dort committet, gepusht und per Pull Request nach `main` gebracht.
