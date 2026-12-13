# Design-Richtung — mile201 Universal GUI

Dieses Dokument legt die verbindliche Gestaltungsrichtung für die gemeinsame **mile201**-Oberfläche (BACH & Ocean) fest. Es dient als Grundlage für Stufe 1 (Icon-System, lokale Schriften) und als Vorlage für Stufe 2 (Seiten-Redesign).

## Leitbild

**Instrument / Evidence Console** für operative Arbeitsflächen (Aufgaben, Agenten, Betrieb, Governance), ergänzt durch **Editorial Evidence Dossier** für Dokumentation und Berichte (Hilfe, Audit, Protokolle). Die Oberfläche ist ein präzises Arbeitswerkzeug, kein Marketing-Landingpage-Baukasten und keine generische Chatbot-Hülle.

## 1. Wahrnehmungsprinzipien

1. **Hierarchie vor Dekoration (Graustufen-Gate):** Struktur muss ohne Farbe funktionieren. Größe, Gewicht, Position und Abstände tragen die Bedeutung; Farbe akzentuiert nur gezielt.
2. **Gestaltgesetze statt Kartenflut:** Zusammengehöriges wird durch Nähe, gemeinsame Ausrichtung, ruhige Trennlinien (`border-top` / `gap`) und klare Überschriften gruppiert. Erhöhte Karten nur dort einsetzen, wo sie echte Abgrenzung oder Interaktion kommunizieren.
3. **Kontrast und Barrierefreiheit (WCAG 2.2 AA & P-022):**
   - Fließtext, Labels und Status-Texte erreichen mindestens **4,5:1** auf jeder Fläche und jedem getönten Badge-Hintergrund (über dedizierte `--*-text`-Tokens).
   - Große Überschriften (`>= 18 px` fett / `>= 24 px`), Icons, Fokusrahmen und UI-Grenzen erreichen mindestens **3,0:1** (Zielwert für Icons in Textnähe: `>= 4,5:1` über `currentColor`).
   - **Doppelcodierung:** Status, Warnungen, Fehler und Berechtigungen werden **immer** durch Icon **und** klaren Text ausgedrückt — niemals über Farbe allein.
4. **Lesbarkeit & kognitive Ruhe (ADHS-Ergonomie):**
   - Begrenzte Fokus-Anker pro Ansicht, ruhige Flächen, maximal eine klar markierte Primäraktion je Bereich.
   - Lesetexte bleiben unter ~75 Zeichen pro Zeile (`max-width: 72ch`).
   - Keine dauerhaften Endlos-Animationen oder springenden Hover-Effekte; `prefers-reduced-motion` wird konsequent respektiert.
5. **Wahrhaftigkeit & klare Sprache:**
   - Fehlende Backend-Daten bleiben explizit als „unbekannt“ oder „nicht verfügbar“ gekennzeichnet; keine Scheinzustände.
   - Aktive, konkrete Beschriftungen statt Floskeln („Änderungen speichern“ statt „Absenden“).

## 2. Typografie (lokal, ohne CDN)

- **UI- und Leseschrift:** **IBM Plex Sans** (Schnitte `400`, `500`, `600`, `700`) — humanistisch-technische Grotesque mit offenen Punzen, sauberer Unterscheidung von `I / l / 1` und `0 / O` sowie ruhiger Darstellung deutscher Umlaute (`ä ö ü ß`). Bewusste Abkehr vom KI-/SaaS-Standard *Plus Jakarta Sans* / *Inter*.
- **Code-, ID- & Tabellenschrift:** **IBM Plex Mono** (Schnitte `400`, `500`, `600`) — aus derselben Familie mit abgestimmter x-Höhe für Pfade, Hashes, Endpunkte und technische Werte.
- **Zahlen:** Wo Kennzahlen oder Tabellen untereinander stehen, `font-variant-numeric: tabular-nums` nutzen.
- **Bereitstellung & Datenschutz:** Vollständig lokal über `@fontsource/ibm-plex-sans` und `@fontsource/ibm-plex-mono` (SIL OFL 1.1) in das statische Build gebündelt. **Kein** `fonts.googleapis.com` oder anderes externes CDN zur Laufzeit (DSGVO-konform, LG München I, 20.01.2022, 3 O 17493/20, und 100 % offline-fähig).

## 3. Farbe

- **Flächenhierarchie:** Neutrale, aufeinander abgestimmte Hintergrundstufen (`--bg-dark` → `--bg-panel` → `--bg-card` → `--bg-elevated`) mit feinen Rahmen (`--border`, `--border-hover`). Keine zufällige Mischung aus warmen und kalten Grautönen innerhalb eines Themes.
- **Ein Akzent pro Theme:** Jedes Theme (`dark`, `light`, `warm`, `ocean`, `colorful`) führt genau eine führende Akzentfarbe plus semantische Statusfarben (`success`, `warning`, `error`), jeweils mit geprüften `--*-text`-Kontrastvarianten (`tests/theme-contrast.test.mjs`).
- **Shell-Konstanz:** Die dunkle Navigations-Shell (`--shell-*`) bleibt als ruhiger Orientierungsrahmen stabil und wahrt mindestens 4,5:1 Kontrast für Titel, Beschreibungen und Icons.

## 4. Abstände, Raster & Proportionen

- **8-px-Basisraster:** Abstände folgen klaren Stufen (`4 / 8 / 12 / 16 / 24 / 32 px`, bzw. `0.25rem` bis `2rem`), steuerbar über die Dichtestufen (`compact`, `standard`, `spacious`).
- **Konsistente Radien:** Einheitliche Skala (`--radius-sm: 8px` für Controls/Inputs, `--radius-md: 14px` für Panels/Karten, `--radius-lg: 18px` für Dialoge).
- **Bedienbarkeit:** Interaktive Elemente erhalten ausreichende Trefferflächen (`>= 36–44 px`), sichtbare `:focus-visible`-Ringe und explizite Mobile-Umbrüche ohne horizontalen Überlauf.

## 5. Icon-Sprache

- **Eine Bibliothek:** **Tabler Icons** (`@tabler/icons`, MIT-Lizenz) — konsistente `24×24`-ViewBox, ruhige geometrische Konturen (`fill="none"`, `stroke="currentColor"`, `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`). Gewählt wegen sehr hoher fachlicher Abdeckung (>5.800 Symbole für System, Governance, Agenten, Zeit, Finanzen, Gesundheit), klarer MIT-Lizenz, direkter Passung zu den 24×24-Shell-Strichsymbolen und bewusster Abgrenzung vom überstrapazierten Standard-Look.
- **Komponente:** Zentrale Komponente `src/components/Icon.astro` (plus `src/lib/icons.mjs` für dynamisch erzeugte DOM-Elemente). Es werden ausschließlich tatsächlich genutzte Icons eingebunden — kein vollständiges Icon-Pack im Bundle, kein CDN-Abruf.
- **Größen:** `14 px` (kompakte Badges/Inline), `16 px` (Navigation, Buttons, Tabs — Standard), `20 px` (Abschnitts- und Kartenüberschriften), `24 px` (Seitenköpfe, Leerzustände).
- **Barrierefreiheit:** Dekorative Icons neben sichtbarem Text tragen `aria-hidden="true"` und `focusable="false"`. Alleinstehende Icon-Bedienelemente tragen `role="img"` und ein aussagekräftiges `aria-label` (bzw. das umschließende `<button>`/`<a>` trägt `aria-label`).
- **Kuratierte Bild-Assets bleiben unberührt:** Comic-Avatare (`src/assets/agent-avatar-thumbnails-v1/`), Banner (`assets/`), Favicons, App-Icons (`src-tauri/icons`) und das Bojen-Emblem sind Marken- bzw. Inhaltsgrafiken, keine UI-Icons.

## 6. Explizite Vermeidungsliste (Anti-AI-Look)

Folgende Muster sind in bestehenden und neuen Ansichten zu vermeiden bzw. in Stufe 2 gezielt abzubauen:

- **Emoji als UI-Icons** in Navigation, Überschriften, Buttons, Tabs und Statusmeldungen (Emojis in nutzergeschriebenen Texten bleiben unberührt).
- **Sparkles (`✨`), Zauberstäbe und KI-Klischee-Symbole** als Dekoration für normale Aktionen wie „Speichern“ oder „Erstellen“.
- **Lila-/Neon-Verläufe und Glow-Schatten** als Standard-Akzent oder künstlicher „KI-Glanz“.
- **Zwecklose Glassmorphismus-Effekte** (`backdrop-filter: blur(...)`) auf regulären Daten- und Arbeitsflächen.
- **Gleichförmige Schatten-Kartenraster**, die Wichtiges und Unwichtiges visuell gleichmachen.
- **Generische Hero-Floskeln und Werbesprache** („Willkommen in der…“, „Revolutioniere…“, aufgeblähte Begrüßungsbanner vor der eigentlichen Arbeit).
- **All-Caps-Eyebrow-Flut** über jeder Sektion und unnötige Deko-Trenner.
- **Reine Farbcodierung ohne Text/Icon** bei Status, Warnungen oder Fehlern.
- **Externe Netzwerk-Abrufe für Fonts oder Icons** zur Laufzeit.

## 7. Leitplanken für Stufe 2 (Seiten-Redesign)

1. Seiten nach Nutzungshäufigkeit überarbeiten (Startseite, Agenten/Running, Aufgaben, Einstellungen, Hilfe).
2. Inline-Styles mit fest verdrahteten Dunkelfarben (z. B. `rgba(15, 23, 42, ...)` in `help.astro`) vollständig auf semantische Theme-Tokens umstellen.
3. Begrüßungs- und Info-Flächen verschlanken: primäres Arbeitsobjekt (offene Aufgaben, aktive Läufe, Systemzustand) direkt in den ersten Viewport rücken.
4. Jede geänderte Ansicht im Headless-Browser (Desktop + Mobil, Hell + Dunkel) gegen Kontrast, Fokusführung und Überlauf abnehmen.
