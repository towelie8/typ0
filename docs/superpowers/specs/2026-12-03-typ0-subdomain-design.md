# typ0 unter typ0.codebaserehab.de

Stand: 2026-12-03, freigegeben im Gespräch.

## Warum

typ0.dev ist seit dem Kauf (Oktober) bei der .dev-Registry nicht angekommen. Die eigene Seite
https://codebaserehab.de (Hugo, Repo `towelie8/codebaserehab`) soll Portfolio werden: Arbeit
dokumentieren für Interessierte und potenzielle Kunden, eigene Projekte je unter einer Subdomain.
typ0 ist das erste dieser Projekte.

## Entscheidungen

- typ0 läuft unter **typ0.codebaserehab.de**. Hauptdomain ist `codebaserehab.de`, weil
  `codebase-rehab.de` dorthin weiterleitet.
- typ0.dev fällt ganz weg (keine Umleitung, Konfiguration auf dem Server abschalten).
- DNS: Wildcard `*` (A + AAAA) auf towelies-server, damit künftige Projekte keinen DNS-Eintrag brauchen.
- Zertifikat je Subdomain per `certbot --nginx` (HTTP-Challenge), kein Wildcard-Zertifikat:
  das bräuchte die DNS-Challenge über die Registrar-API.
- Server-Schritte mit sudo führt der Nutzer aus.

## Ansätze

- Subdomain je Projekt (gewählt): Projekte bleiben eigenständig, eigener Build und eigenes Deploy.
- Unterpfad `codebaserehab.de/typ0/`: braucht `base` in Vite und eine Ausnahme im Hugo-nginx-Block,
  verknüpft zwei unabhängige Deploys. Verworfen.

## Danach (eigenes Vorhaben)

Menüpunkt „Projekte“ im Hugo-Repo mit einer Seite je Projekt, typ0 als erstes.
