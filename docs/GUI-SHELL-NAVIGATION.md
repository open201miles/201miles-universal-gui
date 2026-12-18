# Shell und Seitennavigation

`BachLayout.astro` übergibt den aktuellen Pfad und die Query an die gemeinsame Kopfzeile. `WorkspaceNavigation.astro` rendert die Seitenleiste aus `nav_config.json` für „Standard bewährt“ und „mile201-Klassik“. Die Kopfzeile enthält weiterhin die Schnellzugriffe und die Farbschemata. Die Hauptfläche bleibt das Ziel des Tastatur-Sprunglinks.

Die [Kurzanleitung zum Arbeitsbereich](WORKSPACE.md) zeigt den Weg über **Mehr → Menü anpassen** und beschreibt die ersten Schritte auf einem gekoppelten Gerät.

## Bereichsauswahl

- **Kompakt** zeigt Start, Chat, Aufgaben, Nachrichten und Deine Agenten. In der Klassik heißen die entsprechenden Ziele Dashboard, Persönlicher Assistent, Aufgaben, Nachrichten und Living & Running. Mit bestätigtem mile201-Backend bietet „Standard bewährt“ Start, Chat, Aufgaben, Deine Agenten und Module direkt an. In der Klassik folgen nach dem Dashboard zuerst Aufgaben und dann Chat, Deine Agenten und Module.
- **Alle** zeigt alle Bereiche des verbundenen Hosts mit geöffneten Gruppen.
- **Eigene Auswahl** zeigt Start beziehungsweise Dashboard und bis zu vier frei gewählte Direktziele. In **Einstellungen → Darstellung** lassen sich die Direktziele je Stil ändern und auf seine Voreinstellung zurücksetzen. Die Auswahl wird beim Anklicken im Browser gespeichert. Eine fehlende oder unlesbare Auswahl fällt auf die Direktziele des Stils zurück. Eine ausdrücklich leere Auswahl bleibt erhalten.

„Mehr“ enthält die übrigen Ziele in den gewohnten Gruppen. Wenn die aktuelle Seite darin liegt, zeigt „Mehr“ ihren Namen auch im geschlossenen Zustand an. Einstellungen bleiben beim Scrollen erreichbar. Angepinnte Domänen kommen über den gemeinsamen Pin-Dienst. Bei mile201 und ohne aktive Anmeldung blendet die Leiste die Pin-Funktion aus. Ein exakt passender Pin hat Vorrang vor dem allgemeinen Domänenlink.

Die Felder für Stil, Bereichsauswahl, Symbole und Dichte verwenden weiterhin `/api/settings/ui`, sofern der Consumer den Adapter bereitstellt. Die persönlichen Direktziele gehören zum lokalen Browserprofil. Die eigenständige Variante von mile201 übernimmt zunächst passende Direktziele aus der vorhandenen Auswahl und speichert Änderungen anschließend getrennt. Geöffnete Gruppen aus „Eigene Auswahl“ bleiben erhalten.

Die Liste `native_links` enthält die Ziele mit eigener Unterstützung im eigenständigen Host. Diese Auswahl gilt auch für die Seitensuche und die Bearbeitung der Direktziele. Der Kalender und die Kontakte erfordern zusätzliche Dienste und erscheinen dort nicht in der Kopfzeile. Gemeinsame und ältere Hosts behalten ihre vorhandenen Vorlagen und Links.

## Seitensuche

„Seite suchen“ öffnet eine Suche über beide Vorlagen, Bereichsseiten, Schnellzugriffe und angepinnte Domänen. Strg+K beziehungsweise ⌘+K öffnet die Suche auch außerhalb der Leiste. Beim Schreiben in einem Eingabefeld bleibt das Kürzel dort verfügbar. Pfeil hoch und Pfeil runter wählen einen Treffer, Enter öffnet ihn, Escape schließt die Suche und gibt den Fokus zurück.

Auf schmalen Ansichten öffnet der Navigationsschalter die Seitenleiste. Escape und der Hintergrund schließen sie und führen den Fokus zum Schalter zurück. Beim Öffnen der Seitensuche übernimmt der native modale Dialog den Fokus. Die Leiste bleibt erreichbar, wenn der Suchdialog geschlossen wird.

## Prüfung

`node --test tests/workspace-navigation.test.mjs tests/gui-shell-navigation.test.mjs` prüft die Routenauflösung und Speicherung. `node --test tests/workspace-navigation.browser.test.mjs` prüft den Produktionsbuild in Chromium, einschließlich der schmalen Ansicht. Mit `GUI_DIST` kann der Browser-Test einen bereits gebauten Stand verwenden.
