# Shell und Seitennavigation

`BachLayout.astro` übergibt den aktuellen Pfad und die Query an die gemeinsame Kopfzeile. `WorkspaceNavigation.astro` rendert die Seitenleiste aus `nav_config.json` für „Standard bewährt“ und „mile201-Klassik“. Die Kopfzeile enthält weiterhin die Schnellzugriffe und die Farbschemata. Die Hauptfläche bleibt das Ziel des Tastatur-Sprunglinks.

Die [Kurzanleitung zum Arbeitsbereich](WORKSPACE.md) erklärt die Wege zu Notizen, Skills, Exporten und System sowie die ersten Schritte auf einem gekoppelten Gerät.

## Bereichsauswahl

- **Kompakt** zeigt Start bzw. Dashboard, Chat, Aufgaben, Nachrichten, Persönlicher Assistent, Agenten, Domänen und Einstellungen. Der aktuelle Pfad öffnet die übergeordneten Gruppen. Das Profil für den eigenständigen Host bietet Start bzw. Dashboard, Chat, Aufgaben, Agenten und Einstellungen.
- **Alle** zeigt alle Bereiche des verbundenen Hosts mit geöffneten Gruppen.
- **Eigene Auswahl** verschiebt bis zu vier Unterseiten unter den Startlink. Jede gewählte Seite hat im Menü genau einen Eintrag. **Einstellungen → Darstellung** verwaltet die Auswahl pro Stil und Browser. Die festen Hauptbereiche bleiben an ihrem Platz.

Die Reihenfolge und Gruppierung stehen in `workspace_structure` und `native_workspace_structure`. In beiden Stilen öffnet der Text das Ziel und der separate Pfeil die Unterseiten. Einstellungen bleiben beim Scrollen erreichbar. Ein exakt passender Pin hat Vorrang vor dem allgemeinen Domänenlink. Bei mile201 und ohne aktive Anmeldung bleibt die Pin-Funktion ausgeblendet.

Die Felder für Stil, Bereichsauswahl, Symbole und Dichte verwenden weiterhin `/api/settings/ui`, sofern der Consumer den Adapter bereitstellt. Die persönlichen Direktziele gehören zum lokalen Browserprofil. Die eigenständige Variante von mile201 übernimmt zunächst passende Direktziele aus der vorhandenen Auswahl und speichert Änderungen anschließend getrennt. Geöffnete Gruppen aus „Eigene Auswahl“ bleiben erhalten.

Die Seitensuche und die Bearbeitung der Direktziele verwenden denselben Menübaum. Die Suche kennt zusätzlich die Ziele der Schnellzugriffe. Der Kalender und die Kontakte erfordern zusätzliche Dienste und erscheinen beim eigenständigen Host nicht in der Kopfzeile.

## Seitensuche

„Seite suchen“ öffnet eine Suche über beide Vorlagen, Bereichsseiten, Schnellzugriffe und angepinnte Domänen. Strg+K beziehungsweise ⌘+K öffnet die Suche auch außerhalb der Leiste. Beim Schreiben in einem Eingabefeld bleibt das Kürzel dort verfügbar. Pfeil hoch und Pfeil runter wählen einen Treffer, Enter öffnet ihn, Escape schließt die Suche und gibt den Fokus zurück.

Auf schmalen Ansichten öffnet der Navigationsschalter die Seitenleiste. Escape und der Hintergrund schließen sie und führen den Fokus zum Schalter zurück. Beim Öffnen der Seitensuche übernimmt der native modale Dialog den Fokus. Die Leiste bleibt erreichbar, wenn der Suchdialog geschlossen wird.

## Prüfung

Mit `npm test` prüfst du Routen, Speicherung, Menübaum und Tastaturbedienung. Die Browserfälle in `tests/workspace-navigation.browser.test.mjs`, `tests/settings-navigation.browser.test.mjs`, `tests/header-controls.browser.test.mjs`, `tests/back-button.browser.test.mjs` und `tests/skills-tabs.browser.test.mjs` verwenden Playwright mit Chromium. Über `GUI_DIST` kannst du ein vorhandenes Buildverzeichnis auswählen.
