# Navigation (PB-5a, BACH #3989)

Die Konfiguration in `src/config/nav_config.json` ordnet die Seiten der Agenten-Bibliothek, des Betriebs und der Governance über `area_navs` ihren Bereichen zu. `areaForPath` und `resolveActiveItem` werten Pfade und Query-Parameter aus.

Die Seitenleiste führt zu allen Bereichen. Bis 860 Pixel Breite öffnet der Menüknopf sie als Schublade. Nur wenn JavaScript abgeschaltet ist und die Schublade geschlossen bleibt, erscheinen auf schmalen Bereichsseiten zusätzliche Links. Auf `/settings` und `/skills` gibt es in jeder Breite nur die eigenen Reiter.

- Die Einstellungen verwenden `?tab=`. Bei knappen Platzverhältnissen blätterst du mit den seitlichen Pfeilen durch die Reiter. Pfeiltasten, Pos1 und Ende wechseln zum gewählten Reiter.
- Die Skill-Bibliothek liegt unter `/skills`. Die weiteren Reiter verwenden `#persona-routing` und `#skill-gardener`. Alte Links wie `#zuordnung`, `#skill-keeper` und `/memory?tab=learn` bleiben erreichbar.
- Eine bekannte Bereichskennung in `?from=` blendet einen Rückweg ein. `BackButton.astro` verwendet bei einem verlässlichen internen Vorgänger `history.back()`. Beim Direkteinstieg zeigt die Seite ein benanntes internes Ziel. Der Wert von `from` wird nie als Zieladresse verwendet.
- Die Weiterleitungen von `/agenten/fabrika` und `/agenten/bibliothek` nach `/agenten/blueprints` erhalten die Parameter `?load=`, `?blueprint=` und `?tab=teams` über `src/lib/library-redirect.mjs`.
- Jede Governance-Seite hat eigenen Inhalt und eine eigene Datenquelle. Die alten Adressen mit `/governance?tab=…` leiten zu den jeweiligen Unterseiten weiter.

`npm test` prüft die Routen und die Browserbedienung. `npm run test:dist` prüft den erzeugten HTML-Stand in `dist/` oder dem über `GUI_DIST` gesetzten Verzeichnis.

Die [Shell-Dokumentation](GUI-SHELL-NAVIGATION.md) beschreibt Direktziele, Bereichsauswahl und die Seitensuche.
