# Gemeinsame Desktop-App

Task2337. Tauri2-Verpackung im vorhandenen Modul `ellmos-system-gui`.
Implementierungskandidat; Geräteabnahme, Installation und produktive Aktivierung
sind offen. Der statische GUI-Release und die Desktop-App haben getrennte Belege.

## Verwendung und Lebenszyklus

Die lokale Anschlussseite nimmt eine ausdrücklich eingegebene Backendadresse
entgegen. HTTPS verwendet normale Zertifikatsprüfung. HTTP ist ausschließlich
für ausdrücklich bestätigte Loopbackadressen erlaubt. URL-Zugangsdaten,
Suchparameter und Fragmente werden beim Anschluss abgewiesen.

Die App lädt die tatsächlich von mile200 oder mile201 ausgelieferte Oberfläche.
`desktop/` enthält nur die Anschlussseite. Es enthält keine zweite fachliche GUI
und keinen kopierten Astro-Stand. Der bestehende Server stellt die Anmeldung,
Adapter und Hintergrundausführung bereit. mile201-Sitzungscookies verbleiben im
Remote-Webview; mile200 verwendet seinen vorhandenen Geräteanmeldeweg. Die Shell
überträgt weder Tokens noch Cookies zwischen den beiden Fenstern.

`Verbindung → Verbindung wechseln …` schließt die bisherige Anzeige und öffnet
die Anschlussseite. Nach einer angezeigten Verbindung wird das gebündelte
Anschlussdokument neu geladen: Die bisherige Erfolgsmeldung verschwindet, die
gespeicherte Adresse bleibt erhalten und die HTTP-Bestätigung wird zurückgesetzt.
Auch ein über dieses Menü abgebrochener Verbindungsversuch verwirft seine
ausstehenden Antworten. Fehler beim eigentlichen Anzeigen bleiben sichtbar.
`Ansicht neu laden` lädt den gewählten Origin erneut.
Schließen oder Absturz der App startet oder beendet keine Backenddienste,
Agenten, Modelle oder Jobs. Es gibt keine Sidecars, Shell-Commands oder
Dienstinstallation. Eine zweite Appinstanz fokussiert das vorhandene Fenster.
Popupfenster werden abgewiesen; Navigation bleibt am exakten gewählten Origin.

### Windows-Paket mit eigener Laufzeit

Das Buildfeature `windows-integrated-runtime` erzeugt die Variante für das
Windows-App-Paket (MSIX). Sie startet beim Öffnen die Laufzeit aus dem eigenen
Paketordner `ocean-runtime` und beendet sie beim Schließen. Den Paketordner nennt
Windows selbst (`GetCurrentPackagePath`); ohne installiertes Paket startet nichts.
Die Anschlussseite bietet dort weder eine freie Adresse noch den Update-Weg der
Companion-App an, Aktualisierungen kommen über Windows.

Die Daten liegen im Datenordner des Pakets:
`%LOCALAPPDATA%\Packages\<Paketfamilie>\LocalState\mile201`. Windows leitet neue
Dateien an anderen Stellen unter `AppData\Local` in eine private Kopie um, deshalb
nutzt die App diesen Ordner direkt. **Beim Deinstallieren löscht Windows ihn
mit allen Daten.** `Verbindung → Daten sichern …` weist darauf hin und öffnet den
übergeordneten Ordner. Zum Sichern beendest du die App und kopierst den Ordner `mile201`.
Zum Wiederherstellen beendest du die App und ersetzt ihn durch die Kopie.

Nach `Verbindung → Lokale Laufzeit beenden` startet die Laufzeit nur auf
ausdrücklichen Klick neu. Die Laufzeit meldet genau eine lokale Adresse; jede
andere Antwort bricht den Start ab. Endet sie später von selbst, schließt die App
das leere Fenster, zeigt die Startseite und meldet das. Die normale Companion-App bleibt unverändert
und startet weiterhin keine Dienste.

Das App-Fenster ist beim Start schon angemeldet. Die Laufzeit meldet es als eigenes
Gerät an und übergibt den Zugang mit der Bereitschaftsmeldung auf der privaten Pipe.
Die App trägt ihn einmal je Fenster ein, nur für die gemeldete Adresse und nur in der
obersten Seite. Wer sich in mile201 abmeldet, bleibt bis zum nächsten Start abgemeldet.

Der Einmalcode ist für weitere Browser oder falls die Anmeldung beim Start scheitert.
`Verbindung → Gerät mit Einmalcode verbinden …` öffnet ein eigenes Konsolenfenster.
Nach einer Rückfrage zeigt es den Einmalcode, der dann auf der Anmeldeseite von
mile201 eingegeben wird. Die App schickt der Laufzeit dafür nur ein Zeichen über
den privaten Steuerkanal. Der Code selbst erreicht weder das App-Fenster noch ein
Protokoll, und keine Webseite kann das Fenster öffnen. Beim Schließen der App
schließt sich auch die Konsole.

## Berechtigungsgrenze und Belege

Nur das gebündelte Fenster `connection` erhält `allow-attach` und
die beiden Anwendungsbefehle zum Prüfen und Installieren von App-Updates.
Die Rust-Handler prüfen zusätzlich Label und lokalen Dokument-Origin.
Das Remote-Fenster `backend` erhält keine Capabilities oder
Remote-IPC-Freigabe. Die allgemeinen Befehle des Updater-Plugins sind
für Webviews gesperrt.

Ein begrenzter GET auf `/api/gui/capabilities` folgt keinen Redirects. Das Schema
`ellmos.gui.capabilities.v1` belegt nur Vertragskompatibilität. HTTP401/403 oder
ein Redirect innerhalb desselben Origins lassen die vorhandene Anmeldung zu.
Transportprüfung, Vertragsbeobachtung und Identität der fachlichen Backendinstanz
bleiben getrennt. Der Anschlussbeleg `ellmos-system-gui.desktop-attach.v1`
behauptet weder `instance_verified` noch einen Backendstart. Die Herkunftsanzeige
der gemeinsamen GUI bleibt für den nativen Datenquellennachweis maßgeblich.

Die Windowsbinary verwendet auch im Debugbau das GUI-Subsystem. Der Rust-Kern
startet keine Git-, Konsolen-, Backend- oder Workerprozesse; die einzige Ausnahme
ist der optionale Menüpunkt `Werkzeuge → Lokales Werkzeug öffnen` (nächster
Abschnitt). Die Webview verwendet
die Rendererprozesse ihrer Plattformruntime; diese sind von den persistenten
Backendjobs getrennt. Der CI-Bau prüft das GUI-Subsystem zusätzlich direkt im
erzeugten PE-Header.

## Optionaler Menüpunkt „Lokales Werkzeug öffnen“

Wer neben der GUI ein eigenes lokales Programm verwendet, kann es aus der
Desktop-App starten. Die Shell kennt weder dessen Zweck noch dessen Inhalt; sie
startet nur die Datei, die der Nutzer selbst benannt hat.

Der Nutzer legt dazu die Datei `local-tool.json` im App-Konfigurationsordner an
(Tauri `app_config_dir`, also der Konfigurationsordner des Betriebssystems
unterhalb der App-ID `ai.ellmos.system-gui.desktop`). Der Inhalt hat genau diese Form:

```json
{"program": "/opt/example/tool"}
```

Unter Windows steht der Pfad mit doppelten Backslashes, etwa
`"C:\\Example\\tool.exe"`. Die Datei wird als UTF-8 gelesen (ein einzelnes
führendes UTF-8-BOM, etwa aus Windows PowerShell 5.1, wird toleriert; empfohlen
ist UTF-8 ohne BOM). Die Datei gilt nur dann als eingerichtet, wenn sie
höchstens 4 KiB groß ist, ein JSON-Objekt mit genau dem einen Schlüssel `program`
enthält und dessen Wert ein nicht leerer, absoluter Pfad ohne NUL-Zeichen ist, der
auf eine vorhandene reguläre Datei zeigt. Jede andere Datei gilt als „nicht
eingerichtet“. Weitere Schlüssel, Argumente oder Umgebungsvariablen aus der Datei
gibt es nicht.

Was die Shell zusagt:

- Das Untermenü `Werkzeuge` mit dem Eintrag `Lokales Werkzeug öffnen` entsteht nur,
  wenn die Datei beim Start der App gültig ist. Ohne gültige Datei bleibt das Menü
  unverändert.
- Beim Klick wird die Datei neu gelesen und neu geprüft. Das Programm startet dann
  ohne Argumente und ohne Shelltext, mit Standardein- und -ausgabe auf null und dem
  Ordner des Programms als Arbeitsordner. Die App wartet nicht auf sein Ende.
- Schlägt Lesen, Prüfen oder Start fehl, schreibt die Shell eine Zeile auf die
  Fehlerausgabe. Unter Windows zeigt sie zusätzlich einen nativen Fehlerdialog
  (`MessageBoxW`, ohne Fensterbindung `hwnd = null`, im eigenen Hintergrund-Thread),
  der von keiner Webview erreichbar ist. Solange er offen ist, erzeugen weitere
  Fehler keinen zweiten Dialog. Ein gültiges Werkzeug kannst du trotzdem starten.
  Nach dem Schließen öffnet der nächste Fehler wieder einen Dialog. Auf macOS und
  Linux gibt es weiterhin keinen Dialog.
- Der Start ist nur über das native Menü möglich. Es gibt dafür kein
  `#[tauri::command]`, keine Capability und kein Ereignis an ein Fenster; weder der
  Pfad noch der Erfolg des Starts erreichen eine Webview. Weder die gebündelte
  Anschlussseite noch ein angeschlossenes Backend kann den Start auslösen oder das
  Programm bestimmen. `tests/pb19-tauri-parity.test.mjs` prüft diese Zusage
  statisch, die Dateiprüfung hat eigene Rust-Unit-Tests (`local_tool::tests`).

Im normalen Windows-Installertest auf einem frischen, von GitHub gehosteten
Runner prüft das Skript die installierte EXE vor dem WebView-Test. Es legt nur
in einem leeren App-Ordner eine eigene Konfiguration an. Über die Menü-ID aus
dem Fenster dieses Prozesses löst es den nativen Befehl aus. Ein zusätzlicher
Schlüssel und ein nicht existierendes Ziel müssen jeweils den passenden
sichtbaren Fehlerdialog erzeugen. Danach muss ein eigens kompiliertes
Testprogramm ohne Argumente im eigenen Ordner ein sichtbares Fenster öffnen.
Der Test prüft Elternprozess, Programmdatei und Fenster, schließt das Fenster
und entfernt nur die eigene, unveränderte Konfigurationsdatei.

Der Beleg steht unter `native_local_tool` in `windows-installer-check.json`.
Eine manuelle Altversionsmigration verwendet bereits Testprofildaten. Dort
bleibt das Feld leer. Der Test belegt weder einen physischen Mausklick noch
den Start eines persönlichen Programms. Die Ablehnung betrifft die ungültige
Datei. Die Anwendung hat keinen Bestätigungsdialog zur Auswahl des Programms.

Unter Windows startet die Shell das Programm mit `CREATE_NO_WINDOW`, damit bei
einer `.bat`- oder `.cmd`-Datei kein Konsolenfenster aufblitzt. Rusts
`std::process::Command` führt solche Dateien derzeit über `cmd.exe` aus; ein
Dateipfad mit `%NAME%` kann dabei von `cmd.exe` als Umgebungsvariable expandiert
werden, und die Rust-Dokumentation weist darauf hin, dass dieses Verhalten
künftig entfallen kann. Eine `.exe` ohne `%NAME%` im Pfad ist daher die
robustere Wahl.

Für einen bestätigten Batch-Start muss die vom Windows-Test angelegte Datei
ohne zusätzliche Argumente eine eindeutige Markierung in ihrem Arbeitsordner
schreiben. Der Test verwendet außerdem eine vorhandene, leere EXE. Windows
weist ihren Start mit Fehler 193 ab und die App muss den Fehler in einem
sichtbaren nativen Dialog anzeigen. Prüfe für den jeweiligen Stand die Felder
`native_local_tool.batch_marker_verified`, `native_local_tool.spawn_failure_dialog`
und `native_local_tool.single_failure_dialog`. Das letzte Feld bestätigt, dass nach
zwei weiteren Fehlklicks nur der ursprüngliche Dialog sichtbar bleibt, ein gültiges
Testprogramm bei offenem Dialog startet und der nächste Startfehler nach dem
Schließen wieder sichtbar wird. Alle drei Felder müssen im regulären
Windows-Installationsbeleg auf `true` stehen.
Ältere Belege oder eine Altversionsmigration decken diese Fälle nicht ab.

Wer die Datei `local-tool.json` schreiben kann, kann als dieser Nutzer ohnehin
beliebige Programme starten. Der Menüpunkt erweitert dessen Rechte nicht; er
verhindert nur, dass eine Webview oder ein Backend das Programm bestimmt.

## Bauen und native Pakete

Voraussetzungen: Rusttoolchain und die plattformspezifischen
[Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/).

```text
cargo build --manifest-path src-tauri/Cargo.toml --release --locked
```

Dies baut ausschließlich die Desktopbinary, startet sie aber nicht. Ein bereits
geöffnetes Terminal kann den Build ausführen; automatisierte Windowslauncher
müssen wie die übrigen Projektwerkzeuge konsolenfrei starten und ihre eigenen
Buildprozesse beaufsichtigen. Der reine Cargo-Bau installiert keine Toolchain.

Für installierbare Kandidaten verwendet die CI zusätzlich den exakt auf2.12.4
gebundenen Tauri-CLI aus `.github/desktop-toolchain`. Sein eigener npm-Lock enthält
die Registry-Integritätswerte aller Plattformpakete. Die Web-GUI-Abhängigkeiten
bleiben unverändert. Lokaler ausdrücklicher Paketbau, beispielsweise für Windows:

```text
npm ci --prefix .github/desktop-toolchain --ignore-scripts --no-audit --no-fund
node .github/desktop-toolchain/node_modules/@tauri-apps/cli/tauri.js build --ci --no-sign --bundles nsis -- --locked
```

Der Paketbau verwendet zusätzlich Node22 und die Bauvoraussetzungen des jeweiligen
Zielsystems. Er startet weder die erzeugte App noch den Installer. Der Tauri-CLI
ist ein gesondertes Bauwerkzeug unter MIT/Apache-2.0, kein Backend oder Sidecar.

Die CI baut den exakten PR-Head beziehungsweise auslösenden Main-Commit. Sie erzeugt
unter Windows einen NSIS-Installer für das aktuelle Benutzerkonto, unter macOS eine
`.app` samt `.dmg` und unter Linux `.deb` und `.AppImage`. Architektur und tatsächliche
Dateien stehen im Plattformreceipt; damit ist keine zusätzliche Architektur belegt.
Der Windows-Installer enthält den WebView2-Bootstrapper. Fehlt die WebView2-Runtime,
benötigt deren Einrichtung eine Internetverbindung. Die App erhält dadurch keine
Berechtigung, Backenddienste oder Modelle zu installieren oder zu starten.

Vor dem Paketbau werden ausschließlich frühere Bundleausgaben des Buildcaches
entfernt. Ein frischer Kandidat muss alle für die Plattform angeforderten Formate
liefern. Die `.app` wird zusätzlich als Tararchiv verpackt, damit Ausführungsrechte
und interne Symlinks beim Artefakttransport erhalten bleiben. Externe App-Symlinks,
falsche App-ID/-Version und ein fehlender ausführbarer Einstieg brechen die Sammlung
ab. Appbundle und reine Binary erhalten eigene Hashes, da die native Paketierung
die Appbinary verändern kann.

Je Plattform stellt die CI ein Artefakt `desktop-consumer-<OS>-<Commit>` mit Binary,
nativen Paketen, Projektlizenz und `desktop-artifact.json` bereit. Der Beleg hält
Quellcommit, Repository, CI-Lauf/-Versuch, Plattform, Architektur, Rust-/CLI-Version,
beide Dependencylock-Hashes, Tauri-Konfigurationshash sowie Dateigröße und SHA-256
aller enthaltenen Lieferdateien fest. Änderungen der beiden Locks während des Baus
werden abgewiesen. Die Windows-CI prüft weiterhin direkt den PE-Header der App auf
GUI-Subsystem2.

Unter Windows prüft ein zusätzlicher Schritt den NSIS-Installer in einem
frischen GitHub-Runner. Er gleicht die installierte EXE mit dem Installer-Inhalt
und den Registry-Eintrag mit der Konfiguration ab, startet die EXE bis zur
Windows-Nachrichtenschleife und prüft die Entfernung des Installationsordners
und des Deinstallationseintrags. Der Abschnitt `installed_webview` in
`windows-installer-check.json` belegt den zur gestarteten EXE gehörenden
WebView2-Prozess und sein temporäres Profil. Playwright prüft im installierten
Verbindungsdialog die HTTP-Loopback-Bestätigung und das Öffnen einer isolierten
Testseite mit erforderlicher Anmeldung. Dafür öffnet die CI vorübergehend einen
Loopback-Debug-Port für diese EXE. Beim Schließen der Testseite muss das
Verbindungsfenster wieder erscheinen. WebView2 muss das zurückgesetzte
Formular mit aktivem Adressfeld und aktiver Schaltfläche anzeigen. Dann
schließt der Test dieses Fenster und prüft das Prozessende mit Exitcode 0.
`installed_webview.window_close` dokumentiert beide Schritte je Testlauf
(`fixture` und bei eingebundenem mile200 auch `bach`). Der Test entfernt den
Richtlinienwert vor der Deinstallation. Die Anmeldung an einem echten Backend,
die Geräteabnahme, automatische Updates und die Signierung benötigen eigene
Nachweise.

Der heruntergeladene Beleg und die Binary müssen zum selben vollständig
erfolgreichen CI-Lauf und exakten Quellcommit gehören; der Dateihash muss passen.
Ein Hash aus demselben Paket ist ein Integritätsbeleg, keine unabhängige Signatur.

### Windows-Wechsel von BACH Ocean zu OpenOcean

Die App-ID bleibt `ai.ellmos.system-gui.desktop`. Windows führt **BACH Ocean**
und **OpenOcean** unter getrennten Deinstallationseinträgen.

1. BACH Ocean schließen. OpenOcean in einen separaten Installationsordner
   installieren und öffnen. Die Verbindung mit dem gewohnten Backend prüfen.
2. Erst danach unter **Installierte Apps** den alten Eintrag **BACH Ocean**
   deinstallieren. Die Option zum Löschen der App-Daten dabei abgewählt lassen.
   Beide Versionen verwenden dieselben App-Datenverzeichnisse.
3. Für den Rückweg OpenOcean schließen und ohne Löschen der App-Daten
   deinstallieren. Anschließend den vorherigen Installer von BACH Ocean verwenden.

Der manuell gestartete Workflow **Desktop compile** prüft diese Abfolge mit
einem älteren Windows-Artefakt von `main`. Als Eingaben dienen CI-Lauf,
Quellcommit und Installer-SHA-256. Der Windows-Beleg
`windows-installer-check.json` enthält hierfür `legacy_migration`.
Der Test verwendet eigens angelegte Dateien in beiden App-Datenverzeichnissen.
Anmeldungen und bestehende WebView-Sitzungen werden am Gerät geprüft.
Die Programme und Installer werden beim Erstellen des Artefakts nicht gestartet.
Die Buildoption `--no-sign` erzeugt ausdrücklich Kandidaten ohne Publishersignatur
oder Notarisierung. Der Receiptwert `acceptance.installer=false` kennzeichnet die
noch fehlende Installerabnahme; vorhandene Formate stehen getrennt unter `bundles`.
Diese CI-Artefakte bleiben 14Tage verfügbar. `src-tauri/Cargo.lock` bindet den
gemeinsamen Rust-Dependencygraphen im Quellstand. Codesignierung/Notarisierung,
wirkliche Installation, Update/Rückweg, Datenerhalt bei Deinstallation und
Store-Veröffentlichung sind noch offen. Es gibt keinen automatischen Release,
Store-Upload oder Start der Kandidaten.

### Debian-Paket und Wechsel von BACH Ocean zu OpenOcean

`open-ocean` ersetzt auf Debian-basierten Systemen das frühere Paket
`bach-ocean` in Versionen vor 0.2.40. Beide Pakete verwenden denselben
Programmpfad. APT entfernt beim Wechsel die alte Paketregistrierung und
überträgt die Programmdatei an das neue Paket. Die Desktop-Anwendung
verwendet weiterhin dieselbe App-ID.

Der Linux-Runner prüft das gebaute `.deb` mit APT und dpkg. Er verifiziert
die installierte Datei anhand des Hashes ihres Gegenstücks im Paket, startet das native
Verbindungsfenster auf einem virtuellen Display und prüft die Entfernung
von Programmdatei und Startmenüeintrag. Der Nachweis steht im
Artefakt `linux-installer-check.json`.

Beim manuellen Workflow-Start aktiviert die zusätzliche Eingabe
`legacy_deb_sha256` den Paketwechsel und Rückweg mit dem Linux-Artefakt aus
dem angegebenen Main-Lauf. Zwei Testdateien in isolierten
XDG-Anwendungsordnern belegen den Datenerhalt. Produktive Anmeldungen,
AppImage-Installation, automatische Updates und Geräteabnahme
benötigen eigene Nachweise.

### macOS-Paket und Wechsel von BACH Ocean zu OpenOcean

Der macOS-Runner hängt die zum Commit gehörende `.dmg` schreibgeschützt
ein und kopiert die Anwendung in einen frischen, temporären
Anwendungsordner. Er prüft App-ID, Version, ausführbaren Einstieg und
Dateihash, startet die installierte App und liest ihr sichtbares Fenster
über die WindowServer-Metadaten zurück. Anschließend entfernt er das
Testbundle. Der Nachweis steht in `macos-installer-check.json`.

Beim manuellen Workflow-Start aktiviert `legacy_dmg_sha256` zusätzlich
den Wechsel von BACH Ocean 0.2.38 zu OpenOcean und den Rückweg. Der Test
startet zuerst die neue App und entfernt danach das alte Bundle. Zwei
synthetische Dateien im temporären Anwendungsprofil bleiben erhalten.
Der Test erteilt keine Bildschirmaufnahmeberechtigung. Signierung,
Notarisierung, Anmeldung und Geräteabnahme bleiben separate Schritte.

### Signierte In-App-Updates

Über **Desktop-App aktualisieren** im Anschlussfenster prüft die App den
festen HTTPS-Kanal in GitHub Releases. Bei einem Angebot zeigt sie die
Version an. Erst der separate Klick auf **Update installieren** löst den
Download aus. Der Tauri-Updater prüft die Dateisignatur und die Bindung
an die angezeigte Version vor der Installation. macOS und Linux zeigen
nach bestätigter Installation einen Hinweis auf den Neustart.

Die Standardbuilds tragen keinen Produktionsschlüssel. Eine freigegebene
Release-Konfiguration muss den öffentlichen Tauri-Schlüssel einbetten,
die Update-Artefakte erzeugen und das passende `latest.json` bereitstellen.
Der private Schlüssel gehört ausschließlich in die kontrollierte
Signierumgebung. Die Signatur muss die jeweilige App-Version binden.
Die CI verifiziert geänderte Bytes und eine abweichende Versionsangabe
in einem Signaturtest. Ein manuell gestarteter CI-Lauf mit fest vorgegebenem
BACH-Ocean-0.2.38-DMG prüft auf einem GitHub-gehosteten Mac zusätzlich die
Installation des Updates auf 0.2.40. Der Tauri-Updater lädt das mit einem
kurzlebigen Testschlüssel signierte App-Archiv über lokales HTTPS. Der
Lauf prüft beide Fehlerfälle, den sichtbaren App-Start nach dem Update
und den Erhalt einer Testdatei im Benutzerprofil. Mit dem exakt vorgegebenen
AppImage aus demselben Altbuild prüft CI unter Linux dieselben Fälle, den
Start beider AppImages unter Xvfb und die erhaltenen Ausführungsrechte.
Das Debian-Paket hat einen eigenen APT-Installations- und Migrationstest.
Unter Windows prüft der manuell gestartete Lauf zusätzlich den signierten
NSIS-Updatepfad. Er baut aus denselben Quellen einen OpenOcean-Installer
mit der Testversion 0.2.39, damit der Paketname beim Update unverändert
bleibt. Er kontrolliert den Installationspfad, die registrierte Version,
den automatischen Neustart der aktualisierten App durch NSIS und den
Erhalt beider Profildateien. Nach der Bestätigung installiert NSIS das
Windows-Update ohne weiteren Dialog. Der Test beobachtet das Fenster des
neu gestarteten Prozesses am ursprünglichen Installationspfad.
[Tauri-Updater](https://v2.tauri.app/plugin/updater/)

### Drei Kernseiten im nativen Fenster

Der Windows-CI-Installer startet die installierte Anwendung. Der Test
öffnet Dashboard, Aufgaben und Running in deren WebView2 mit dem
Web-Build desselben Commits. Er vergleicht alle gebauten HTML-Seiten
mit dem Seitenvertrag und prüft die SHA-256-Werte der ausgelieferten
Dateien. Eine lokale, schreibgeschützte Test-API liefert synthetische
Aufgaben und einen einsatzbereiten Worker. Der Test prüft den Aufgabenfilter,
die Agentensuche in Running, sichtbare Überschriften sowie das saubere Beenden
der App. Das CI-Artefakt enthält Bilder der drei Ansichten.

Unter Linux läuft derselbe Seitendurchgang in der aus dem Debian-Paket
installierten App. WebKitWebDriver steuert deren eingebettetes WebKitGTK
auf Xvfb. Der Fenstermanager schließt erst das Backend-Fenster und dann
das wieder sichtbare Anschlussfenster. Das Artefakt dokumentiert die
drei Ansichten und das anschließende Prozessende.

Für macOS baut CI zusätzlich ein eigenes App-Bundle mit dem Cargo-Feature
`macos-native-smoke`. Dieser Build öffnet dieselben drei Seiten aus dem
gleichen Web-Build in WKWebView, prüft Aufgabenfilter und Agentensuche
und beendet die App über ihre Fenster. CI zeichnet das Ergebnis und
die getrennten Binärprüfsummen auf. Der reguläre DMG- und Updatertest
läuft mit dem normalen Kandidaten vor diesem Zusatzbuild.

## Offene vollständige Abnahme

Die Task2337-Anforderungen bleiben erhalten: tatsächlicher Start und Reconnect,
Login für beide Consumer, GUI-Ende und Renderercrash, Sleep/Wake,
Backend-/Workerbesitz, vorhandener Lease-/Fence-/Ausführungsreceiptvertrag,
Netzwerkfehler und Recovery, sichere Installation, Update und Rückweg sowie
Windows-/Mac-/Linux-Geräteabnahme. Ein erfolgreicher Compilerlauf ersetzt diese
Abnahmen nicht. Die Sourceänderung enthält keine neu ausgeführten manuellen Tests
und startet keinen Worker oder Backenddienst.

Quellen: [Tauri-Capabilities](https://v2.tauri.app/security/capabilities/),
[asynchrone Webview-Erzeugung](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewWindowBuilder.html),
[Frontend-Vertrag](https://v2.tauri.app/start/frontend/).
[Paketbau und Signierung](https://v2.tauri.app/distribute/),
[CLI-Optionen](https://v2.tauri.app/reference/cli/),
[Windows-Installer](https://v2.tauri.app/distribute/windows-installer/).
