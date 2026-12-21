# Konsumentenvertrag

## Ein Build, mehrere Anzeigen

Der statische `dist`-Baum ist bei allen Konsumenten bytegleich. Jeder Backend-Konsument stellt `GET /api/gui/brand` bereit. Die Antwort enthält das Schema `ellmos-system-gui.brand.v1`, validierte Textfelder `label`, `product`, `logo_text`, optional `logo_path` unter demselben Ursprung `/static/branding/*.png|webp` und ein Theme aus `dark`, `light`, `ocean`, `warm`. Die GUI setzt Texte mit `textContent`; bei fehlender Antwort bleibt die neutrale Beschriftung „System GUI“ sichtbar. Die Quelle des Brandings gehört dem Konsumenten und enthält keine Zugangsdaten.

## Backendherkunft

`GET /api/gui/backend-origin` ist eine öffentliche, nichtgeheime Metadatenroute. `mode=server|local` erscheint nur, wenn der Backendadapter seine aktive Datenquelle, Verbindung, minimales Schema und Instanzbindung zur Laufzeit geprüft hat. `declared_mode` und `reason_code` trennen Konfiguration von Beobachtung. Ohne Beleg zeigt die GUI `Backend unbekannt`; bei unerreichbarer Route `Offline · Backend unbekannt`. Ein Offline-Cache darf erst gemeldet werden, wenn er tatsächlich als Datenquelle verwendet und geprüft wird. Browserhost und Bindadresse sind keine Belege. Die mile200-Referenz prüft nur SQLite-Verbindung und zwei Tabellen, nicht Integrität oder Cluster-Synchronität.

## Widget-Fähigkeiten

Die 22 Seiten rufen die REST-Routen des Referenzadapters auf. Der gemeinsame Metadatenvertrag `GET /api/gui/capabilities` verwendet das Schema `ellmos.gui.capabilities.v1`. Jeder Konsument implementiert ihn über seinen eigenen Adapter; diese statische GUI implementiert keine Backendroute.

- `system` enthält System-ID und Adapterversion; `observed_at` eine UTC-Zeit.
- `gui` enthält Status, Quellcommit und Archiv-SHA-256. `installed` ist erst nach vollständiger Prüfung des Dist-Manifests und aller Dateihashes zulässig.
- `modules` bleibt das bestehende Objekt je Modul-ID mit `adapter_registered`, `available`, `runtime_verified` und `reason_code`. Das additive Array `module_sources` enthält ID, Version, Quellcommit und `verified`. Eine Deklaration ohne geprüfte Provenienz setzt `verified` nicht auf wahr.
- `pages` enthält ID, Pfad, Status, Voraussetzungen, fehlende Bausteine und TODO. Bei bloßer Implementierung ist der Status `configured`, bei fehlendem Adapter `unavailable`; das ist keine Browser- oder Laufzeitabnahme.
- `endpoints` enthält Methode, Pfad, Art (`read`, `write`, `action`), `available`, Provider-ID/-Version, Authentifizierung und Grund. `available` bezeichnet eine implementierte und passend konfigurierte Adapterroute. Für diese Prüfung gelten `runtime_verified: false` und `verification_scope: adapter`; ein echter Lauf benötigt einen eigenen Laufzeitbeleg.
- Der Authentifizierungsvertrag unterscheidet `provider-session`, `device-token` und `none`. mile201 verwendet seine eigene Sessiongrenze; mile200 seinen Gerätevertrag. Schlüssel gehören nicht in die Metadatenantwort.

Eine Dist-Installation und eine verfügbare Route belegen keinen laufenden Agenten. Fehlende Widgets zeigen ihren Zweck, fehlende Bausteine und offene Schritte ohne Erfolgsbehauptung. Native Slots, Runs und Tasks bleiben in einem mile201-Adapter ohne angebundenen Laufzeitdienst nicht verfügbar.

Die Frontend-Voraussetzungen des aktuellen Imports sind in [BACH_FRONTEND_IMPORT_2026-10-08.md](BACH_FRONTEND_IMPORT_2026-10-08.md) beschrieben. Die Workeransicht erwartet zusätzlich das bestehende Referenzschema `bach.workers.status.v1`; Profilzustände und bestätigte Laufreceipts werden getrennt dargestellt.

Trithon, Muschelgrund und Salt haben eigene Architekturverträge. Die mile200-Teiladapter für Dispatch und Receipt-Projektion sind kein vollständiger Nachweis ihres Systemzustands. Die Systemkarten zeigen ohne Modulprobe `unbekannt`. Die Fackel bleibt bei Agenten als Compute-Vorrang; eine Prozess-ID allein belegt keine laufende Aufgabenarbeit.

## Seiten-Lesepfade (`ellmos.gui.page-reads.v1`)

Welche Backendaufrufe eine Seite macht, steht in genau einer Datei der GUI: `public/page-reads.v1.json`. Der Build legt sie als `dist/page-reads.v1.json` ab; sie steht damit im Dist-Manifest und im Release-Beleg. Konsumenten (mile200, mile201) leiten daraus die Seiten in `GET /api/gui/capabilities` ab, statt eine eigene Seiten-zu-Endpunkt-Tabelle von Hand zu pflegen.

- `layout`: Aufrufe, die jede Seite über das Layout macht (Marke, Backend-Herkunft, Domänen-Pins). Einmal deklariert, immer optional.
- `pages`: je Seitenpfad (`/`, `/skills/mcp`, ...) eine Liste von Einträgen. Eine Seite ohne Backendaufruf (Weiterleitung) hat die leere Liste.
- Eintrag: `method` (GET, POST, PUT, PATCH, DELETE), `path` (Muster mit Parametern in `{...}`, ohne Query), `required`, optional `query` (nur Dokumentation) und für Pfade, die der Code aus Teilen zusammensetzt, `dynamic: true` mit `found_in: "Datei#Funktion"`.
- `required: true` heißt: ohne diesen Lesezugriff erfüllt die Seite ihren Zweck nicht. `required: false` heißt: die Seite bleibt benutzbar (Rückfall, eingeschränkte Anzeige) oder der Aufruf ist Detail, Benutzeraktion oder Schreibzugriff. Eine Seite ist beim Konsumenten nur `configured`, wenn alle Pflicht-Lesezugriffe (GET, `required`) bedient werden.
- Parameternamen sind beim Abgleich egal (`{id}` entspricht `{snapshot_id}`). Query-Strings gehören nicht zum Routenabgleich.
- Die Methode steht fest: `fetch` ohne Optionen ist GET; sonst gilt `method` der Aufrufstelle (auch als Argument eines Helfers wie `changeRoutine(path, 'POST')`, auch als Ausdruck `a ? 'PUT' : 'POST'`). Eine falsche Methode im Manifest macht den Test rot.

Der Wächter (`scripts/page-reads-check.mjs`, Test `tests/page-reads.test.mjs`) wertet jede **Aufrufstelle** aus, nicht den Dateitext: jeder Aufruf von `fetch` (auch `window.fetch`, Aliase wie `fetchImpl = fetch`) und jedem registrierten Helfer (`scripts/page-reads-helpers.mjs`) in `src/` und in den Skripten unter `public/` wird mit eigener URL und eigener Methode ausgewertet.
- Literaler Pfad (auch mit angehängter Query): braucht einen statischen Eintrag mit gleicher Methode und gleichem Pfad.
- Zusammengesetzter Pfad (`'/api/x/' + id`, Template): braucht einen `dynamic`-Eintrag, dessen `found_in` `Datei#Funktion` der Aufrufstelle ist und dessen Pfad dem zusammengesetzten Muster gleicht. `/result` wird nicht durch `/result/accept` gestützt. Aufrufe außerhalb einer benannten Funktion heißen `(module)`.
- Nicht allein vom Code entschiedene Aufrufstelle (undurchsichtige URL wie `INVENTORIES[kind]`, offener Pfad `'/api/x' + suffix`, Methode in einer Variable): bekommt die ID `Datei#Funktion@n` und muss in `scripts/page-reads-bindings.mjs` an eine ausdrückliche Liste `METHODE Pfad` gebunden werden; jede Alternative braucht einen `dynamic`-Eintrag mit `found_in` `Datei#Funktion`. Eine neue solche Aufrufstelle, ein Eintrag außerhalb der Bindung oder eine veraltete Bindung ist rot.
- Ein Helfer, der einen Parameter an `fetch` weiterreicht, muss in `scripts/page-reads-helpers.mjs` stehen, sonst ist der Test rot; seine Aufrufer sind dann die Fundstellen. Das Options-Objekt wird der Reihe nach ausgewertet (letzter Schreibzugriff gewinnt): ein späteres Spread, ein berechneter Schlüssel oder `{method}` aus einer Variable macht die Methode unbekannt und die Stelle damit bindungspflichtig. Aliase von `fetch` werden transitiv verfolgt; jede andere Verwendung des Namens `fetch` (weitergereicht, `.call`, Ternary) ist rot. Der Importgraph folgt `import`, `import()` mit Literal, `export ... from` und lokalen `<script src>`; nicht auflösbare lokale Kanten, berechnete `import()` und externe Skripte sind rot.
- Jeder Eintrag braucht mindestens eine passende Aufrufstelle auf seiner Seite; ein toter Eintrag ist rot. Gleiche Lesezugriffe aus verschiedenen Funktionen stehen als getrennte Einträge (verschiedenes `found_in`).
Grenzen: Aufrufe in Astro-Template-Ausdrücken (`{...}` außerhalb von `<script>`), `EventSource`, `XMLHttpRequest`, Navigation auf `/api/`-Links und Pfadangaben, die nur zur Laufzeit entstehen und nirgends als Literal vorkommen, sieht der Test nicht; für letztere gilt zusätzlich die Literalprüfung (jedes `/api/`-Literal muss im Manifest stehen).

## Modulverwaltung auf mile201

`GET /api/modules/catalog` liefert `{ok, modules, blocked?}`. Ein Eintrag enthält die exakte `catalog_id`, `state`, `pin: {kind, value}`, `actions` und optional `name` und `reason`. Für `absent` kann der Adapter `install` freigeben, für `installed` kann er `remove` freigeben. `pending`, `blocked`, `modified` und `unmanaged` haben keine Aktionen. Bei `blocked: {reason: "workspace-locked", message}` zeigt die GUI die Meldung und sperrt alle Aktionen. Die GUI prüft den mile201-Hostnachweis und die verfügbaren Capabilities für Katalog, Vorschau und Ausführung anhand von Methode und Pfad.

`POST /api/modules/{install,remove}/preview` nimmt `{catalog_id}` entgegen. Der Bericht enthält `module.id`, `action`, `result`, `pin.value` und `target`. Bei `noop` endet der Vorgang ohne Bestätigung. Für die Ausführung sendet die GUI `{catalog_id, preview_token}` an `POST /api/modules/{install,remove}/apply` und liest anschließend Hostübersicht und Katalog neu. Der Token ist einmalig, 300 Sekunden gültig und an Gerät, Aktion, ID und Commit gebunden. Der Browser erzeugt bei relativen POSTs den erforderlichen einzelnen `Origin`-Header mit dem Ursprung des Hosts. `device-fetch.js` ergänzt den Geräte-Bearer für gleichursprüngliche API-Anfragen.

`401/403` erfordert eine Geräteanmeldung, `400/422` meldet eine abgelehnte Anfrage, `409` verlangt eine neue Vorschau, `423` meldet einen gesperrten Arbeitsbereich und `503` fehlende Verfügbarkeit. Bei `504` während Apply läuft der Vorgang weiter. Über „Module erneut prüfen“ sendet die GUI `POST /api/modules/refresh` und liest den Katalog erneut. Für das betroffene Modul bleiben Aktionen bis zu einer bestätigten Zustandsänderung gesperrt. Die GUI wiederholt keinen Apply-Aufruf mit demselben Token. Bei sonstigen Server- oder Transportfehlern während Apply meldet sie ein unklares Ergebnis.

## Aufgabenauswahl der Worker

Die optionale Projektion `workers[].queue_status` verwendet `bach.worker-queue.v1`.
Sie stammt aus dem tatsächlichen kanonischen Auswahlversuch: `source=canonical_task_api`,
`authority_mode=local|remote`, `observed_at`, Zustand, Grund, Zähler und erlaubte
Ablehnungsgründe. Die GUI zeigt sie als standardmäßig eingeklappten letzten Auswahlbeleg,
auch für Buddha aus derselben Workerquelle. Weder Kandidatenzahlen noch eine frühere
Übernahme beweisen aktuelle Inferenz oder Ergebnisqualität. Fehlende/ungültige Daten
bleiben unbestätigt, eine fehlgeschlagene Statusroute nicht verfügbar. Der Konsument
behält Aufgaben, Filter, Rechte und Leases; diese Anzeige löst keine Aktion aus.
Der vollständige Referenzvertrag steht in `docs/worker-queue.md` von mile200. mile201 muss
seine eigene kanonische Auswahl entsprechend projizieren, bevor die Ansicht Daten zeigt.

## Task-Zuweisung

Die beiden Task-Formulare verwenden `GET /api/task-assignees` mit Schema `bach.task-assignees.v1`, Quelle `native_control_and_blueprints`, `configuration_version` und `targets`. Ein auswählbares Ziel liefert die kanonische `binding` aus `assigned_slot`, `assigned_to` und `required_model`. Das Frontend sendet diese Felder zusammen mit `assignment_configuration_version`; das Backend prüft die neue Bindung und die Konfigurationsversion. Auch ein bewusstes Entfernen eines Slots benötigt die aktuelle Version. Der Versionswert ist ein Anfrageparameter und kein gespeichertes Task-Feld.

Unbekannte vorhandene Slots werden als nicht verfügbar angezeigt und beim Bearbeiten beibehalten. Ein Blueprint ohne Instanz ist nicht auswählbar. Die Auswahl startet keinen Worker. Die bestehende manuelle Zuweisung über `/api/assignees` bleibt möglich; bei fehlendem Katalog gibt es keine neue Slot-Bindung. Nach einem Versionskonflikt muss der Benutzer den Katalog neu laden und erneut auswählen.

## Worker-Regeln und Task-Leases

Die Worker-Einstellungen erwarten optional `GET` und `PUT /api/system/worker-policy` mit Schema `bach.worker-review-policy-settings.v1`, `configuration_version`, `policy_source` (`system_default|user_override`), `policy` und einem getrennten `selection`-Objekt. `policy` bildet den versionierten Task-Master-Vertrag `worker-review-policy.v1alpha1` ab: `policy_version`, `default_mode`, `reviewers` (je `reviewer_id` plus `standard|top`), `review_expiry_seconds` (positive Ganzzahl oder `null`), `github_external_review` und `allow_review_task_pickup`. `selection` enthält die mile200/mile201-Auswahlregeln `resume_bound_task_first`, `decompose_when_idle` und `normal_task_order`; diese Auswahlregeln sind kein Feld der Task-Master-Abschluss-/Review-Policy. Ein Schreibaufruf trägt die gelesene Konfigurationsversion sowie `policy` und `selection`; der Adapter antwortet mit `updated=true` und `worker_started=false`. Die GUI liest die Einstellung danach erneut und vergleicht beide Objekte fachlich mit der gesendeten Konfiguration; ein erfolgreicher HTTP-Status allein genügt nicht. Zurücksetzen sendet `{configuration_version, reset_to_default: true}` an denselben `PUT`-Endpunkt und muss durch `policy_source=system_default` im Readback bestätigt werden.

Die Task-Detailansicht erwartet optional `GET` und `PUT /api/tasks/{id}/worker-policy` mit Schema `bach.task-worker-policy-override.v1`. Der Readback muss `task_id`, `task_version`, `configuration_version`, den Task-Override und eine effektive Entscheidung mit `policy_version`, `policy_source` (`system_default` oder `task_override`), `effective_mode`, `state`, `reason` und den wirksamen Review-Optionen enthalten. Das entspricht dem Task-Master-Worker-Policy-Vertrag; mile200/mile201-Adapter müssen dessen Readback bereitstellen. Das `PUT` sendet beide gelesenen Versionen als Compare-and-Swap-Schutz und startet keinen Worker. Der Override verwendet die Task-Master-Felder `mode` (Modus oder `null` für Vererbung), `require_user_review` (boolesch, nur additiv wirksam), `github_external_review` und `allow_review_task_pickup` (je boolesch oder `null` für Vererbung). Die effektive Projektion liefert `user_review_required` und `allow_review_task_pickup` als boolesche Werte. Eine bestehende Nutzerreview-Pflicht kann durch einen Task-Override nicht entfernt werden. Die GUI vergleicht den Readback mit dem gesendeten Override; bei Konflikt, abweichendem Readback oder fehlendem Adapter muss neu gelesen werden. Geschützte Worker-Policy-Aufrufe senden den vorhandenen Gerätezugriffstoken nur im `Authorization: Bearer`-Header, niemals in einer URL.

Die Running-Ansicht kann optionale aktive Leases aus `GET /api/system/workers` (`workers[]`) und `GET /api/system/core-agents` (`agents[]`) anzeigen. Nur `active_task_lease` mit Schema `bach.task-lease.v1`, Zustand `active`, Task-ID, Lease-ID, Fence, `observed_at` und `expires_at` wird als Countdown verwendet. Der Readback muss höchstens zwei Minuten alt sein und die Lease noch laufen. Fehlende oder veraltete Angaben werden als nicht bestätigt dargestellt. Countdown und Ablauf-Sortierung sind lokale Anzeigepräferenzen, standardmäßig ausgeschaltet; sie lösen keine Task- oder Worker-Aktion aus.

Die Antworten von GET /api/system/workers und GET /api/system/core-agents können zusätzlich selection_diagnostics nach Schema bach.task-selection-diagnostics.v1 liefern: observed_at (ISO-8601), outcome (resumed|normal_task|review_task|decomposed|idle), task_id (positive ID oder null), reason, excluded_count und exclusions (höchstens 20 Einträge mit task_id, reason_code und reason). Die GUI zeigt den Beleg nur, wenn der Zeitstempel höchstens zwei Minuten alt, das Schema vollständig und die Task-IDs gültig sind. Gründe werden als Text, niemals als HTML gerendert. Fehlender oder veralteter Readback wird als nicht bestätigt angezeigt; die GUI erfindet keine Ausschlussgründe. Der Backendvertrag für Auswahl, Skip, Review-Fallback und Zerlegung ist in #2211 zu vervollständigen; diese Anzeige ändert keine Auswahl- oder Leaseentscheidung.

## Release und Konsum

Ein Release enthält `dist/` mit `dist-manifest.json` sowie `LICENSE` und ein Archiv, dessen SHA-256 öffentlich dokumentiert wird. Release-Vorprüfung, Manifestgenerator und Packager verweigern veränderte oder ungetrackte Quellstände. Ein Vorprüfungsbeleg bindet den Build an denselben sauberen Git-Commit; der Packager verweigert einen Build aus einem anderen Commit. mile200 und mile201 pinnen **Repo-Commit plus Archiv-SHA-256** und prüfen beide vor Installation. Sie halten keine unabhängig bearbeiteten Kopien von `src/`. Veränderte Konsumenten-Checkouts sind nur mit erhaltenem Vorabbild und einzeln geprüften Installationshashes zu aktualisieren. mile201 aktiviert Panels erst nach eigenem Adapter-/Capability-Readback.


## Software und mile201

Die Software-Seite /skills/software liest ausschließlich den Anwendungskatalog
über GET /api/capabilities/software. Das bestehende Inventarschema
bach.capability-inventory.v1 enthält kind=software, catalog=software-applications
und items[].evidence=software_release_catalog. Die Quelle ist das vorhandene
.SOFTWARE/releases.json beziehungsweise die ausdrücklich konfigurierte
Anwendungswurzel BACH_APPLICATION_ROOTS (JSON-Liste absoluter Pfade).
publications[].declared_status ist der Registerstand; live_verified=false und
installed=null bleiben ohne zusätzliche Abnahme bestehen. Private Notizen,
Launchbefehle und Anwendungsdaten werden nicht übertragen.

Die bisherigen Repository-Quellen sind unter /skills/ocean und
GET /api/capabilities/ocean erreichbar: kind=ocean, catalog=ocean-host-sources.
BACH_OCEAN_ROOTS konfiguriert diese Quellen; das bisherige BACH_SOFTWARE_ROOTS
bleibt nur als kompatibler Rückfall für diese Repository-Ansicht erhalten.
mile201-Konsumenten müssen beide Adapter getrennt implementieren. Fehlt die
Katalogkennung, zeigt die GUI die fehlende Anbindung statt Repository-Einträge
als Anwendungen auszugeben.


## Zusätzliche Agentenbilder (GUI 0.2.16)

Die 45 neuen Comic-, Gemini-, Roboter-, Monster- und Slime-Bilder verwenden
beim Auswählen den bestehenden Bildvertrag:
PNG als data:image/png;base64, höchstens 180000 Bytes und 240000 Zeichen.
Die interne Auswahlkennung wird nicht als neue Presetkennung an den Konsumenten
gesendet. Bestehende Atlas- und Gemini-Presetkennungen bleiben unverändert.
Der Konsument speichert das Bild in avatar beziehungsweise contractus.execution.avatar
und gibt es unverändert zurück. Die gemeinsame Darstellung erkennt diese Bildwerte
beim erneuten Laden und zeigt die gewählte Vorlage und Vorschau. Eine zusätzliche
Backend-Freigabeliste für diese Bilder ist nicht erforderlich. Ein mile201-Adapter
braucht denselben begrenzten Bildvertrag. Quellbilder bleiben erhalten; die GUI
verwendet ausschließlich die in der Provenienz festgehaltenen Vorschaubilder.

## Inbox und Agenten-Konfiguration

Die Inbox liest GET /api/user-inbox mit Schema bach.user-inbox.v1 und recipient=user.
Der Konsument filtert Empfänger vor Zählung und Pagination. Statusänderungen verwenden
PATCH /api/user-inbox/{id} mit status und expected_status; fremde Empfänger sind nicht
änderbar. Ohne Adapter bleibt die Inbox nicht verfügbar. Chats und Laufprotokolle gehören
in den Agenten-Verlauf; die Inbox bietet keinen allgemeinen Chatversand.

Pausenauslöser 'Keine Pause' wird als pause_after=0 gespeichert; pause_basis bleibt der
kanonische Wert runs oder tasks. Die Zahl der Tool-Runden akzeptiert 0..1000; 0 bedeutet
für Agenten unbegrenzt. Werkzeugfreigaben und explizites Stoppen bleiben eigene Einstellungen.

Die Vorlagenauswahl bei Living und Running ruft den nativen Materialize-Endpunkt auf.
Blueprint- und Konfigurationsversion werden geprüft; Anbieter und konkretes Modell müssen
ausgewählt werden. Die Übernahme erzeugt oder aktualisiert ein Profil und startet keinen
Provider. Pro Blueprint ist derzeit ein natives Agentenprofil vorgesehen; laufende oder
unbestätigte Instanzen können im Dialog nicht ersetzt werden.

Die Nachrichtenansicht liegt unter /user-inbox; die bestehende Datei-Inbox bleibt unter /inbox. Während einer Vorlagenübernahme ist ein Entwurfswechsel gesperrt. Unbestätigte Profile ergeben ausdrücklich einen unvollständigen Laufstatus. Historische API-/Taskfelder wie slot_id und assigned_slot behalten ihre bestehenden Profilkennungen; sie bezeichnen keine Modellsteckplätze.

## Lokale Modellsteckplätze und Agentenslots (GUI 0.2.18)

Ein Steckplatz ist ein angebotenes lokales Modell, ein Agentenslot dessen Bindung
an ein bestehendes Agentenprofil. Die GUI speichert keine eigene Registry.
Vollständig externe Anbieter und Ollama-Modelle mit :cloud gehören nicht in
diese lokale Modellansicht. Ein lokaler Fallback benötigt ebenfalls eine Bindung;
die Bindung ändert weder das Hauptmodell noch die Fallbackkette des Profils.

| Route | Vertrag |
|---|---|
| GET /api/system/model-sockets | bach.model-sockets.v1, host_id, configuration_version, source, migration_required, sockets, unbound_agent_ids und host_inference_limit |
| GET /api/system/model-sockets/catalog | bach.local-model-catalog.v1, derselbe native host_id, source=configured_native_provider_metadata, observed_at, models, excluded und providers |
| PUT /api/system/model-sockets | configuration_version und changes mit backend, model, enabled, max_active_slots und residency_policy |
| PUT /api/system/model-sockets/bindings/{agent_id}/{socket_id} | configuration_version und changes mit enabled, priority und context_tokens |
| DELETE /api/system/model-sockets/bindings/{binding_id} | configuration_version im JSON-Body; entfernt nur die Bindung, das Agentenprofil bleibt erhalten |

Die mile200-Referenz liegt im geprüften Quellstand 9984a14c5364caae873e57f137ae57393d2056a3
von PR #297. Der Konsument muss diesen Adapter installieren und native Konfiguration
und Caller gesondert prüfen. Die GUI zeigt fehlende Adapter als nicht verfügbar.
mile201 benötigt einen eigenen kompatiblen Adapter und seine eigene Hostidentität.

GET schreibt keine Konfiguration. source=legacy_projection und
migration_required=true kennzeichnen die Vorschau vorhandener Profile. Die GUI
bietet dann keine Schreibaktion und löst keine Migration aus. Die native Route
POST /api/system/model-sockets/migrate gehört zur ausdrücklich gesteuerten
Konsumentenmigration mit CAS und Vorabbild; sie ist kein GUI-Automatismus.

Steckplatz-IDs haben die Form model-<24 Hexzeichen>, Bindungs-IDs
binding-<24 Hexzeichen>. max_active_slots ist die geplante Parallelität von 1..1000,
residency_policy ist exclusive oder shared. effective_max_active_slots und
capacity_verified bleiben getrennt; der aktuelle Referenzcontroller begrenzt
die tatsächliche Hostinferenz auf eins. priority ist foreground oder background,
context_tokens ist null oder ein geplantes Limit von 1..1048576. Kontextbudgets,
gemeinsame Residenz und Ressourcenanteile sind damit nicht als umgesetzt bestätigt.
Verwaiste Bindungen bleiben sichtbar und entfernbar; sie sind keine aktiven Agenten.

Das Formular hält seine geladene configuration_version (SHA-256) bis zum Speichern.
HTTP 409 führt zu keiner automatischen Wiederholung mit einer neuen Version;
der Entwurf bleibt sichtbar. Alle Schreibaktionen benötigen die bestehende
Konsumentenauthentifizierung. Same-Origin-Anfragen verweigern Redirects und
besitzen eine begrenzte Wartezeit. Ein erfolgreicher Speicherbeleg bestätigt
ack.configuration_saved=true, ack.worker_started=false und ack.runtime_verified=false.
Ein anschließendes unabhängiges GET muss denselben Host, dieselbe Version und
dieselben Konfigurationsfelder liefern und die gewünschte Änderung bestätigen.
Eine erfolgreiche HTTP-Antwort allein ergibt keinen Speichererfolg.

Die Katalogfelder local_metadata_verified, capabilities, chat_eligible und
native_tools_capable stammen aus den nativen Anbieter-Metadaten. Nur bestätigte
Chatmodelle aus einem höchstens fünf Minuten alten Katalog sind neu auswählbar;
Embeddingmodelle sind keine Chatoption. Die mile200-Referenz liest Ollama-Metadaten,
führt keine Inferenz und keinen Modell-Pull aus. LM Studio bleibt bis zu einem
Fähigkeitenadapter unbekannt. Gewichtedateigröße, Residenz und RAM-Verbrauch sind
verschiedene Größen; die GUI erfindet daraus keine Kapazität oder Fackelanteile.
Running-Klassifikation, aktive Fallbackziele und die hierarchische Fackelanzeige
bleiben eigene Laufzeitverträge und sind durch diesen Konfigurationseditor nicht abgenommen.

## Native Staffeln
Der Designer erwartet GET /api/marblerun/catalog mit schema=bach.native-sequences.v1, service_instance, configuration_version (SHA-256), runtime_available, chains, agents, skills und runs.
Eine Definition enthält name, title, description, mode=agents|skills, agent_slot und steps mit label, agent_slot, skill_ids und instructions. Anlage: POST /api/marblerun/chains; Änderung: PUT /api/marblerun/chains/{id} mit version und definition. Antworten müssen ok=true und chain mit bestätigter ID, Kennung und neuer Version enthalten. DELETE /api/marblerun/chains/{id}?version=... bestätigt deleted=true und chain_id.
POST /api/marblerun/chains/{id}/run benötigt request_id, version, configuration_version, expected_service_instance und input. Der Start wird ausschließlich nach ausdrücklicher Nutzeraktion gesendet. accepted=true und der korrelierte run bestätigen Zulassung; eine Laufphase allein bestätigt kein fachliches Ergebnis. Bei unbestätigter Antwort bleibt dieselbe Startkennung gebunden. GET /api/marblerun/runs/{id} und POST /api/marblerun/runs/{id}/stop gehören dem Controller. mile201 muss diese Fähigkeit explizit anbinden oder nicht verfügbar melden.

## Domänen-Pins (GUI 0.2.8)
GET /api/domains/pins liefert schema bach.domain-pins.v1, eine 64-stellige SHA256-Version, persisted, total und pins mit stabiler id, name, icon, workbench_url.
POST /api/domains/{id}/pin verlangt {pinned: boolean, version: string}. ACK enthält dieselbe ID/Zustand, success: true und den dauerhaft gespeicherten vollständigen Pinstand. Geräteauth ist erforderlich.
POST /api/domains/pins verlangt {pinned_ids: string[], version: string}; ohne Version wird der frühere unbedingte Listenersatz mit HTTP 428 verweigert.
HTTP 409 meldet eine konkurrierende Version, 423 einen gesperrten/ungeprüften Speicher, 503 einen unlesbaren Speicher. Das Frontend wiederholt keine Mutation automatisch.
Ein GET ohne gespeicherte Datei liefert Voreinstellungen mit persisted: false und erstellt keine Dateien. Bestehende gültige Legacylisten werden bei einem ausdrücklichen Speichervorgang übernommen; unbekannte Metadaten bleiben erhalten.

## Native Dialoge und Taskereignisse (GUI 0.2.9)
GET /api/agent-history/sessions liefert schema bach.chat-sessions.v1, source=session_snapshots, snapshot_type=chat-transcript.v1 sowie sessions, total, offset, limit, has_more und save_limits. Filter: agent_id, archive=all|current|archived; limit 1..100, offset 0..100000. Ohne agent_id werden Profiltranskripte vor der Pagination ausgeschlossen.
GET /api/agent-history/sessions/{id} liefert schema bach.chat-session.v1, source=session_snapshots und sichtbare Nachrichten des gewählten gespeicherten Ausschnitts. Ein Profiltranskript benötigt agent_id und eine weiterhin verifizierte native Profilbindung. Nicht verifizierte Bindungen ergeben HTTP 409. Geräteauth ist erforderlich.
available_excerpt=true beschreibt den vorhandenen Speicherstand: regulär höchstens 40 Nachrichten und 24000 Zeichen pro Nachricht. Frühere abgeschnittene Nachrichten sind nicht wiederherstellbar. Das ist kein vollständiges Nachrichtenjournal. Systemnachrichten und private Reasoning-Felder werden nicht angezeigt.
GET /api/agent-history/tasks liefert schema bach.task-history.v1, source=task_history, events, total, offset, limit und has_more. task_id und status sind kombinierbar; status bezeichnet den aktuellen Aufgabenstatus. Übertragen werden Metadaten und Statusänderungen, keine Akteure oder Inhalte geänderter Beschreibungen.
HTTP 503 bedeutet eine nicht verfügbare Speicherquelle, nicht einen leeren Verlauf. Alle History-Anfragen sind GET; Lesen startet weder Provider noch Worker. Gedächtnisnotizen aus /api/memory/sessions bleiben als eigener Tab erkennbar. Ein mile201-Konsument benötigt entsprechende verifizierte Adapter.

## Dynamische Worker als Aufgabenziele (GUI 0.2.15)

GET /api/task-assignees ergänzt im bestehenden Schema bach.task-assignees.v1
den Zieltyp worker-profile mit id=worker:<Profilkennung>. slot_id und
binding.assigned_slot enthalten die native Profilkennung ohne Präfix.
binding.assigned_to ist der konfigurierte Anbieter in Großbuchstaben;
binding.required_model bleibt das konfigurierte Modell, auch openrouter/free.
Die GUI übernimmt diese Bindung und assignment_configuration_version beim
Anlegen oder Ändern einer Aufgabe. Sie startet dadurch keinen Worker.

assignable verlangt einen verifizierten nativen Laufzeitstand, ein nicht
pausiertes oder abgelaufenes Profil und task_manage in seinen Werkzeugrechten.
Unbestätigte, fehlerhafte und private Staffelprofile sind nicht auswählbar.
Der Konsument prüft den globalen Konfigurationsstand nach der Statusabfrage
und unter seinem Konfigurationslock bis zum Task-Commit. HTTP 409 verlangt
eine neue Auswahl; HTTP 422 meldet ein inzwischen ungeeignetes Profil.
Task-Leases bleiben für die tatsächliche Übernahme erforderlich. mile201 muss
diesen Zieltyp aus seinem eigenen Controller anbinden oder nicht anbieten.

## Hintergrundworker: Dienst und tatsächliche Arbeit

GET /api/system/workers liefert weiter bach.workers.status.v1. Jeder Worker
meldet runtime_verified, worker_active und running als boolesche native
Laufzeitwerte. worker_active bestätigt einen lebenden Hintergrundthread;
running bestätigt eine aktive Taskbindung dieses Threads. active_task_id
ist nur für die aktuell gebundene Task gesetzt. Gespeicherte status- oder
task_id-Werte sind allein kein Arbeitsnachweis. Ein wartender kontinuierlicher
Worker bleibt Living und besitzt Pause/Stop; ein weiterer Start ist gesperrt.

has_task_prompt meldet ausschließlich das Vorhandensein eines gespeicherten
Zusatzauftrags. Promptinhalte gehören nicht in die allgemeine Statusprojektion.
current_activity zeigt auch Fehler und Wartegründe. Fehlende Laufzeitfelder
werden als unbestätigt dargestellt; mile201 muss die Werte aus seinem eigenen
Controller liefern.

## Subscription Agents: Promptvorschau ohne Start

Die optionale Seite `/agenten/subscription-agents` liest aktuelle Blueprints,
Skillquellen und `GET /api/gui/capabilities`. Sie sendet die Vorschau nur, wenn
der verbundene Adapter `POST /api/agent-studio/subscription-agents/compose`
ausdrücklich als verfügbar deklariert. Eine fehlende oder unklare Deklaration
bleibt unbekannt beziehungsweise nicht verfügbar; die Seite behauptet daraus
keine mile201-Fähigkeit.

Der Vorschauvertrag `bach.subscription-agent-onboarding.request.v1` bindet die
positive ganzzahlige Blueprint-ID und Revision aus dem Backend sowie
ausgewählte IDs aus der aktuellen Skillbibliothek. SemVer-Fallbacks bleiben
gesperrt und werden nicht in Ganzzahlen umgedeutet. Client-Kennung und Host
sind auf die Backendgrenzen von 64 beziehungsweise 128 Zeichen begrenzt.
Angaben zu Client, Host und Anzeigename sind manuelle, unbestätigte
Promptmetadaten. Der Konsument prüft die Quellbelege gegen die
ausgewählte Blueprint-Fassung, ihre Rolle, die Blueprint- und manuell
ausgewählten Skills sowie Task-Referenzen. Fehlende Einträge müssen dem
Composer-Schema entsprechen; `ready_for_review` ist nur bei leerer
`missing`-Liste gültig. Task-IDs und textliche Auswahlregeln sind nur
Kontext: der Composer durchsucht keine Queue, claimt keine Aufgabe und startet
keinen Worker. `ready_for_review` bezeichnet ausschließlich den Quellenstatus;
es bestätigt weder Clientbereitschaft noch Launcher, Governance-Durchsetzung
oder Laufzeit. Promptkopie erfolgt nach ausdrücklichem Klick im Browser; ein
Backend-Clipboard- oder Startbeleg wird nicht erzeugt.

Der optionale Arbeitskontext ist einzeiliger Text mit höchstens 1024 Zeichen.
Steuerzeichen und mögliche Zugangsdaten oder Schlüsselangaben werden
abgewiesen; leere Eingaben bleiben aus dem Request heraus. Das Backend spiegelt den Text in der
Vorschau mit „Zugriff nicht geprüft“. Er verleiht weder Lesezugriff noch ein
geprüftes Arbeitsverzeichnis.

mile201 muss seine eigene Geräte-/Sessiongrenze, Capability-Deklaration und
Composerroute bereitstellen. Ohne diese Anbindung bleibt die Seite für mile201
nicht verfügbar.
