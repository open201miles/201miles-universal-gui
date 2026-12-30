![Kommandobrücke mit digitaler Karte](assets/banner-201miles.png)

# Die gemeinsame Oberfläche von mile201

[English](README.md) · [Deutsch](README_de.md)

mile201 und mile200 verwenden denselben statischen Webaufbau. Der lokale Dienst stellt Konten, Modelle, Berechtigungen und Daten bereit. Das Webpaket enthält weder eine Datenbank noch Zugangsdaten. Die angezeigten Aktionen hängen vom verbundenen Dienst ab.

## Erste Schritte

1. Öffne die Oberfläche über den installierten Dienst und verbinde das vorgesehene Gerät.
2. Wähle eine Vorlage oder eine Rolle aus der Agentenbibliothek. Die Ansicht zeigt die Quelle und ihren Stand. Wenn mehrere Rollen infrage kommen, prüfe die Vorschau und wähle die zuständige Rolle.
3. Vergib einen Anzeigenamen. Gleichnamige Agenten behalten getrennte Kennungen. Wähle beim Erstellen einer Aufgabe den Agenten aus der Liste aus. Eine als Text eingetragene Person bleibt eine Person.
4. Prüfe Modell, Zugriff auf Aufgabendaten, Gedächtnis und automatische Bearbeitung vor der Aktivierung. Diese Einstellungen sind voneinander unabhängig. Eine Vorlage allein erteilt keine Werkzeugrechte.
5. Überprüfe vor dem Start die ausgewählte Aufgabe. Im Verlauf siehst Du die einzelnen Ausführungen. Ein vorliegendes Ergebnis kann noch auf Deine Abnahme warten.

Ein einmaliger Lesezugriff setzt ein passendes Angebot des Dienstes voraus. Die Anzeige vergleicht das bestätigte Angebot mit der Rückmeldung und dem späteren Beleg. Bleibt die Bestätigung aus, prüfe das Profil erneut, bevor Du den Vorgang wiederholst.

## So siehst Du, wie ein Agent gestartet ist

Öffne **Läufe auf diesem Host**. Wenn der Host die Startart übermittelt, trennt **Nach Startart gruppieren** manuelle Starts, bestätigte Übergaben aus dem Chat, selbstständige Bearbeitung, Routinen und einmalige Termine. Schalte die Gruppierung aus, um alle Läufe zeitlich zu sortieren. Der neueste steht dann oben. Die geplante Startzeit und die ursprüngliche Version des Zeitplans bleiben beim jeweiligen Versuch erhalten. Über den Titel öffnest Du die gemeinsame Aufgabe.

Nur das Gerät des Agenten sieht den Startbeleg und die zugewiesene Rolle. Läufe ohne eindeutige Startart bleiben sichtbar. Liefert der Host keine Startbelege, bleibt die Liste zeitlich sortiert. Wo die Auswahl die Liste eingrenzen kann, kannst Du nach belegter Fachrolle oder lokalem Modellzugang filtern. Lade ältere Läufe nach, um mehr vom Verlauf einzubeziehen.

## Einen Agenten aus dem privaten Chat beauftragen

Wenn der gekoppelte mile201-Dienst die Übergabe unterstützt, wähle unter einer gespeicherten Antwort **Agenten beauftragen**. Wähle Deinen Agenten anhand von Name und Nummer. Hat er mehrere Fachrollen, wähle eine davon aus. Die Rollenkennung erscheint im gemeinsamen Titel. Gib nur den Text ein, den Du teilen möchtest. Prüfe Deine Auswahl, setze das Häkchen und wähle **Teilen und starten**.

Der Chat bleibt privat. Gekoppelte Geräte können Titel, Details und ungeschützte Ergebnisse sehen. Über den Aufgabenlink öffnest Du den Laufverlauf. Das Ergebnis dieses Laufs erscheint bei der zugehörigen Chatantwort, auch nach erneutem Laden. Bleibt die Bestätigung aus, prüfe mit **Gespräch neu laden**, was angekommen ist. Ältere Ergebnisse kannst Du mit **Lauf prüfen** abrufen. Auch nach Abschluss des Laufs kannst Du die Aufgabe noch prüfen.

Bei einem automatischen Folgeversuch zeigt der Chat den Grund für den ersten Abbruch und das jüngste bestätigte Ergebnis. Startest Du die Aufgabe von Hand, weist sie neu zu oder änderst Aufgabe oder Profil, bleiben spätere Versuche im Laufverlauf der Aufgabe.

## Eine Aufgabe reservieren

Wenn der gekoppelte lokale mile201-Dienst alle drei Aktionen von `mile201.task-lease.v1` anbietet, öffne unter **Aufgaben** eine freie Aufgabe. Wähle **30 Minuten reservieren**. Du kannst im selben Tab verlängern, ohne Deinen Entwurf zu verlieren. Speichere Änderungen vor dem **Freigeben**. Wenn Du die Aufgabe abschließt oder einem Agenten zuweist, endet die Reservierung.

Lass diesen Tab geöffnet. Der Nachweis gehört zu diesem Tab, auch wenn ein weiterer Tab dasselbe Gerät nutzt. Kopiere nach Fristablauf, bei Konflikten oder nach einer unbestätigten Antwort zuerst Deinen ungespeicherten Text. Beim Laden des aktuellen Stands wird der Entwurf verworfen.

Unter **Aufgaben → Reservierte Tickets** siehst Du die aktiven Reservierungen des Ticket-Masters am selben lokalen Dienst. Mit **Aktualisieren** liest Du die neuesten Fristen. Die Liste enthält keine Ticketinhalte und bleibt in der persönlichen Ansicht verborgen. Getrennte lokale Installationen können einander keine Arbeit reservieren.

## Ein Kalenderblatt mit allen Zeichen drucken

Öffne unter `/life` den Kalender und wähle **PDF-Kalenderblatt**.
Falls die PDF-Schrift Zeichen aus den Terminen nicht darstellen kann,
zeigt der Kalender sie unter den Exportknöpfen an. Wähle dann **Blatt**,
um die HTML-Fassung zu öffnen, und drucke sie im Browser als PDF.
Prüfe die Druckvorschau. Ältere Server liefern keine Hinweise zu fehlenden Zeichen.

## Dateien vor dem Kopieren prüfen

Öffne im Förderplaner das Profil und trage alle bekannten Namen und Schreibweisen ein. Achte auch auf Geschwister, Lehrkräfte und behandelnde Personen. Prüfe den Prompt selbst, bevor du ihn kopierst.

Wenn der verbundene Dienst den Berichtsweg unterstützt, zeigt die Seite vor dem Kopieren die ausgelassenen Dateien mit Grund und die Hinweise zu verarbeiteten Dateien getrennt an. Nur eine ausdrücklich leere Hinweisliste bestätigt, dass alle Dateien gelesen wurden. Beim Kopieren gelangt allein der Prompt in die Zwischenablage. Hinweise zum fertigen Bericht stehen beim letzten Schritt. Fehlt die Freigabe des Dienstes, bleiben die Schritte gesperrt.

## Bei fehlenden Angaben

- **Rollenquelle fehlt**. Prüfe Installation und Version der Rolle. Lies den vorhandenen Verlauf, bevor Du eine neue Quelle übernimmst.
- **Modul nicht verfügbar**. Prüfe, ob der installierte Dienst diese Aktion für das Gerät bereitstellt. Eine sichtbare Seite allein belegt keine Verbindung zum Modul.
- **Wartung**. Ein ungenutzter Gedächtnisspeicher darf leer sein. Sicherungsbelege nennen die Zahl der Quellen und den ältesten bestätigten Stand. Eine Wiederherstellung muss gesondert geprüft werden.

## Entwickeln und prüfen

Verwende eine von der festgeschriebenen Astro-Version unterstützte Node.js-Version, npm und Python. Die Versionsgrenzen und die Hinweise zur Desktop-Anwendung stehen in der [englischen Anleitung](README.md). Für den Webaufbau genügt ein sauberer Checkout. Die Tests laufen in bis zu vier Prozessen parallel. So bleibt beim Start mehrerer Browser genug Zeit für die Erkennung des Dienstes. Alle Testdateien und Zeitgrenzen bleiben erhalten.

```sh
npm ci
npm test
npm run build
npm run test:dist
```

Der lokale Entwicklungsserver startet mit `npm run dev`. Für Browsertests muss ein passendes Chromium verfügbar sein. Prüfe im Ergebnis auch die übersprungenen Tests.

## Ein Webpaket vorbereiten

In **0.2.52** siehst du unter **Aufgaben** auf einem gekoppelten Gerät, ob eine Aufgabe reserviert ist. Reserviere sie vor der Bearbeitung. Brauchst du mehr Zeit, kannst du die Reservierung verlängern. Gib die Aufgabe wieder frei, wenn du aufhörst. Andere Sitzungen am selben lokalen Dienst sehen die Reservierung und können die Aufgabe nach der Freigabe oder dem Ablauf übernehmen. Getrennte Installationen teilen sich diese Reservierungen nicht. Den optionalen Ticket-Master-Adapter richtest du separat ein.

Wenn dein Host ein MCP-Verzeichnis bereitstellt, zeigt ein Direktlink zu einem früheren Servernamen das zugehörige Paket. Widersprechen sich Name und Kennung, prüfe die Einstellungen im Client. Die Übersicht startet dabei keinen Server und zeigt die Konfiguration unabhängig vom Verbindungsstatus an.

Ab **0.2.51** kannst du in der Agentenbibliothek nach Modul oder installiertem Skill filtern. Die Vorschau zeigt, warum eine Rolle zu deiner Anfrage passt. Ist ein Katalog angebunden, kannst du dort weitere Skills entdecken. Für einen Entwurf aus dem Katalog muss die Rolle installiert sein. Die PingPong-Statusprüfung ist standardmäßig aus. Jede einzelne Abfrage erfordert deine Bestätigung.

Im Bereich **Life** von mile201 siehst du deine Aufgaben getrennt von den Aufgaben deiner Agenten. Auf einem dafür freigegebenen Gerät kannst du eingerichtete lokale Übersichten ansehen und die Agenda exportieren. Wenn der Dienst dafür eingerichtet ist, kannst du einmal den Zugriff auf Postfach oder Kalender prüfen oder eine private Meldung zum nächsten Termin erlauben. Vor der Bestätigung siehst du Empfänger, Text und Gültigkeitsdauer. Die gemeinsame Pluginseite zeigt die zuletzt gelesenen Einstellungen. Das Gedächtnisdiagramm öffnet sich in allen zehn Sprachen. Notizen passen jetzt auch auf schmale Bildschirme. Wenn du eine Aufgabenansicht schließt, bleibt sie beim Neuladen der Seite geschlossen.

Ab **0.2.50** siehst du auf der Startseite, woran die Agenten deines Geräts arbeiten. Ein belegter Laufplatz kann auch zu einem anderen Gerät gehören. Unter **Agenten** kannst du den Verlauf ansehen und einen Lauf steuern. Die feste Agentennummer steht neben dem frei gewählten Namen. So kannst du gleichnamige Agenten in der Übersicht, in Zeitplänen und im Verlauf unterscheiden. Bei gleicher Modellbezeichnung siehst du, ob das Modell über Ollama oder LM Studio läuft.

Prüfe den Quellstand mit einem sauberen Git-Arbeitsbaum. Jeder Schritt muss zum selben Commit gehören.

```sh
npm ci
npm run build:release
npm run test:dist
python scripts/package_release.py
```

Das ZIP enthält die statischen Dateien, das Verzeichnis der Prüfsummen und die Lizenzhinweise. Die Versionsnummern von Paket, Build-Beleg und Dateiverzeichnis müssen übereinstimmen. Zum Freigeben gehören die [Abnahmeschritte](RELEASE_GATE.md), ein Test im verwendenden Dienst und die erneute Prüfung der heruntergeladenen Datei. Die Desktop- und Store-Pakete werden separat getestet.
