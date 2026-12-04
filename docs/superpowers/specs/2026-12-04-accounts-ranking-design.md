# Anmeldung und Rangliste (#9, mit dem Backend aus #7)

Stand: 2026-12-04. Hält fest, welche offenen Punkte aus #9 wie entschieden wurden und warum.

## Ausgangslage

typ0 war eine rein statische Seite; der Session-Prompt nannte „kein Backend“ als feste Entscheidung.
Anmeldung und Rangliste brauchen einen Server. Die Entscheidung ist damit auf Wunsch des Auftraggebers
aufgehoben, aber eng gefasst: Die Seite bleibt statisch, dazu kommt eine kleine API.

## Entscheidungen

| Frage aus #9 | Entscheidung | Grund |
|---|---|---|
| Anmeldeverfahren | Name und Passwort, Sitzung per Cookie | Zielgruppe sind Anfänger, auch Kinder: kein Fremdanbieter-Login, keine E-Mail nötig. |
| Datenschutz, Anzeigename | Keine E-Mail-Adresse; der Name ist frei gewählt und öffentlich; Konto in der App löschbar | So wenig personenbezogene Daten wie möglich. Preis: kein Zurücksetzen des Passworts. |
| Manipulierte Ergebnisse | Server rechnet aus den Anschlägen nach und prüft die Dauer gegen seine eigene Uhr | Siehe unten. |
| Was die Rangliste zählt | Je Lektion und Person die schnellste bestandene Übung | Tempo ohne Genauigkeit wäre das falsche Lernziel; „bestanden“ heißt mindestens 95 %. |
| Technik | Node.js ohne Framework, SQLite über `node:sqlite`, ein Container | Keine neuen Abhängigkeiten, eine Datei als Datenbank, passt auf den vorhandenen Server. |

## Schutz vor erfundenen Ergebnissen

Trainer und Statistik sind reine Funktionen. Der Server importiert sie und spielt jeden Durchlauf nach:

1. Beim Start einer Lektion fordert der Browser einen Durchlauf an (`POST /api/runs`). Der Server
   erzeugt den Übungstext mit demselben Generator wie der Browser und merkt sich den Zeitpunkt.
2. Am Ende schickt der Browser alle Anschläge mit Zeiten. Der Server berechnet daraus Fehler, Dauer,
   Genauigkeit und Tempo selbst.
3. Die Dauer darf nicht länger sein als die seit Schritt 1 auf dem Server vergangene Zeit.
   Mehr als 1200 Anschläge pro Minute zählen nicht.

Damit lässt sich kein Ergebnis mehr per Anfrage erfinden: Wer 600 Anschläge pro Minute behauptet, muss
die Übung in der dafür nötigen Zeit tatsächlich „abwarten“, und zwar mit dem Text des Servers. Nicht
erkannt wird ein Programm, das die Tasten in Echtzeit sendet; es kann Ergebnisse bis zur Grenze von
1200 Anschlägen pro Minute erzeugen. Das wäre nur mit Verhaltensanalyse einzudämmen und ist für eine
Lern-App ohne Preise nicht angemessen.

Anmeldeversuche sind je Absender und Name eng begrenzt (10 in 10 Minuten). Je Name allein gilt nur eine
hohe Obergrenze (100 pro Stunde) gegen verteiltes Durchprobieren: Eine niedrige Grenze je Name wäre selbst
ein Mittel, ein fremdes Konto auszusperren. Die Absender-Adresse stammt aus `X-Real-IP`; das ist nur
verlässlich, weil die API ausschließlich lokal lauscht und nginx den Header setzt. Bei unbekanntem Namen rechnet der Server trotzdem einen Passwort-Hash, damit die
Antwortzeit nichts verrät.

## Fortschritt (#7)

`SyncedStore` implementiert `ProgressStore`: lokale Kopie plus Abgleich über `PUT /api/progress`. Der
Server führt zusammen, je Lektion gilt der bessere Wert. Dieser Stand ist bewusst ungeprüft: Er steuert
nur, welche Lektionen offen sind, und wer sich Lektionen freischaltet, schadet niemandem. Die Rangliste
speist sich ausschließlich aus geprüften Durchläufen.

Ohne Konto bleibt alles wie bisher. Beim Erstellen eines Kontos wird der Fortschritt des Browsers
übernommen; beim Anmelden an einem bestehenden Konto nicht, damit auf einem geteilten Rechner nicht der
Stand einer anderen Person ins Konto wandert.

## Bewusst nicht enthalten

- Passwort ändern oder zurücksetzen, E-Mail-Adressen.
- Moderation von Namen (kein Wortfilter, kein Melden).
- Gesamtrangliste über alle Lektionen.
- Datensicherung der SQLite-Datei auf dem Server.
- Impressum und Datenschutzerklärung der Seite. Mit Konten werden personenbezogene Daten verarbeitet;
  ob und welche Texte nötig sind, muss der Betreiber klären.
