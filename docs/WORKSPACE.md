# Den Arbeitsbereich verwenden

Auf **Start** findest du deine offenen Aufgaben. Öffne eine Zeile, um die Aufgabe zu bearbeiten. Mit **Neue Aufgabe** beginnt die Eingabe direkt. **Chat öffnen** führt zum Gespräch mit dem lokalen Modell.

## Die Seitenleiste einrichten

1. Öffne **Einstellungen → Darstellung**. Über den Pfeil neben **Einstellungen** erreichst du auch **Menü anpassen**.
2. Wähle unter **Bereichsauswahl** den Eintrag **Eigene Auswahl** und öffne **Direktziele bearbeiten**.
3. Wähle bis zu vier Seiten. Sind schon vier ausgewählt, entferne zuerst ein Häkchen. Die Änderung gilt sofort für den aktuellen Stil in diesem Browser.
4. **Auswahl zurücksetzen** entfernt deine Direktziele. Mit **Kompakt** verwendest du das reguläre Menü und behältst deine Auswahl.

Der Name öffnet die Seite. Der Pfeil daneben zeigt die Unterseiten. In der gemeinsamen Oberfläche findest du Folgendes.

| Du suchst | Weg im Menü |
| --- | --- |
| Notizen | Persönlicher Assistent → Notizen |
| Skill-Bibliothek | Agenten → Skills & Software → Anleitungen |
| Skill-Entwürfe aus Gesprächen | Agenten → Skills & Software → Skill-Gärtner |
| Exporte | Agenten → Artefakte & Exporte |
| Angeheftete Domänen | Domänen |
| Regeln und Berechtigungen | Einstellungen → Governance & Control |
| Installation und Updates | Einstellungen → System → Installation & Updates |

**Zurück** folgt dem Verlauf deines Tabs. So kommst du auch nach einem Wechsel zwischen Bereichen zum gerade besuchten Ziel. Bei einem Direkteinstieg steht dort ein Link mit dem konkreten Ziel, etwa **Chat öffnen**.

Mit **Strg+K** oder **⌘+K** gelangst du zur Seitensuche. Über die Pfeiltasten wählst du einen Treffer aus. Enter öffnet die Seite. Escape bringt dich zur vorherigen Position zurück. Im Textfeld bleibt das Kürzel für die Eingabe reserviert.

## Erste Schritte auf mile201

- **Anmeldung.** Wähle „Gerät anmelden“ und gib den Kopplungscode des Hosts ein. Die Gerätekennung bleibt in deinem Browser. Ein anderes Gerät hat eigene Chatverläufe.
- **Aufgaben.** Du kannst Aufgaben anlegen, bearbeiten, abschließen und wieder öffnen. Wenn zwischenzeitlich jemand dieselbe Aufgabe geändert hat, bleibt dein Entwurf erhalten. Prüfe den neueren Stand vor dem nächsten Speichern.
- **Chat.** Die Laufzeit benötigt das Chat-Modul und ein ausdrücklich eingerichtetes lokales Modell. Mit **Erneut prüfen** fragst du die Verfügbarkeit ab. Nach einem erfolgreichen Austausch kannst du das Gespräch über **Verläufe** wieder öffnen, wenn der Host die Verlaufsfunktion anbietet. Ein Wechsel des Modells, der Anbieteradresse oder der Gerätekennung begrenzt den Zugriff.
- **Agenten.** Die angezeigten Plätze, Modelle und Einstellungen stammen vom Host. „Aktiviert“ beschreibt die Konfiguration. Aktuelle Läufe erfordern einen eigenen Laufzeitdienst.
- **Module.** Suche in den gemeldeten Modulen. Die Aktualisierung erfolgt auf ausdrücklichen Wunsch. Ein registriertes Modul allein belegt keine laufende Verbindung.
- **Nachrichten.** Ohne eigenen Posteingang nennt die Seite die verfügbaren Wege zu Chat, Aufgaben und Modulen.

## Gemeinsame Oberfläche

Der Host stellt seine Fähigkeiten über `GET /api/gui/capabilities` bereit. Der eigenständige mile201-Host und die Ansicht vor der Anmeldung zeigen einen reduzierten Menübaum. In der gemeinsamen Oberfläche von mile200 (BACH) stehen zusätzliche Dienste und die zugehörigen Seiten bereit.

Speichere deine Änderungen vor einem Gerätewechsel. Wenn du das Gerät in einem anderen Tab abmeldest oder neu koppelst, schließt die Oberfläche die bisherige Ansicht. Ungespeicherte Eingaben werden verworfen. Über **Zur Startseite** öffnest du den Arbeitsbereich mit der aktuellen Anmeldung.

Die Symbole neben der Boje zeigen die Verbindung und den Modellstatus. Zeige mit der Maus darauf oder wechsle mit der Tabulatortaste dorthin. Ein Klick oder Antippen hält die Details offen. Escape schließt sie. Auf dem gemeinsamen Host führt der Link zu **Einstellungen → Modelle & RAM**. Meldet der eigenständige Host keine RAM-Belegung, führt sein Link zu den Agentenplätzen.

| Bereich | Eigenständige Schnittstelle von mile201 |
| --- | --- |
| Gerätezugang | `/api/device-auth/me`, `/api/device-auth/enroll`, `/api/device-auth/logout` |
| Start und Aufgaben | `GET /api/tasks`, `POST /api/tasks`, `GET` und `PATCH /api/tasks/{id}` |
| Chat | `GET /api/chat-control/readiness`, `POST /api/chat-control/chat`, optional `GET /api/chat-control/history` |
| Agentenplätze | `GET /api/slots` |
| Module | `GET /api/modules`, `POST /api/modules/refresh` |
| Verbindung | `GET /api/gui/backend-origin`, `GET /api/gui/brand` |

Weitere Einzelheiten stehen in der [Beschreibung der Navigation](GUI-SHELL-NAVIGATION.md) und in der [Anleitung zum Start des lokalen Hosts](https://github.com/open201miles/mile201/blob/916d4992d3da0b0e8ca2175862fcc6d42a443a9a/README_de.md).

## Prüfen

```sh
npm ci
npx playwright-core install chromium
npm test
npm run build:release
npm run test:dist
python scripts/package_release.py
```

Der Release-Build benötigt einen sauberen Git-Arbeitsbaum. Die Browsertests verwenden lokale Testantworten. Für eine Prüfung mit der echten Runtime muss die Laufzeit die Prüfsummen des neuen Builds akzeptieren. Prüfe in einem separaten Arbeitsverzeichnis die Anmeldung, einen Aufgabenkonflikt, die Wiederaufnahme eines Chats und die Trennung zweier Geräte. Für die Prüfung mit dem installierten BACH-Paket gilt dessen eigener festgelegter GUI-Stand.
