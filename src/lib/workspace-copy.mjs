import {pages, patterns} from './workspace-copy-pages.mjs';

// Only explicitly marked interface copy belongs here. Never pass a task title,
// an assignee, an agent response or a user's draft through this dictionary.
export const english = new Map([
  ...pages,
  ["Schließen", "Close"],
  ["Meldung", "Report"],
  ["Text kopieren", "Copy text"],
  ["Kopiert.", "Copied."],
  ["Der Text ist markiert. Kopiere ihn mit Strg+C.", "The text is selected. Press Ctrl+C to copy it."],
  ["Hat das Modell etwas Unpassendes geschrieben? Ergänze, was dich stört, kopiere den Text und schicke ihn per E-Mail an mile201@um-bruch.org.", "Did the model write something inappropriate? Describe the problem, copy the text and send it by email to mile201@um-bruch.org."],
  ["mile201 verschickt nichts von selbst. Lösche vorher alles, was andere nicht sehen sollen.", "mile201 does not send anything automatically. Remove any private information before you send the report."],
  ["Verbindung zum Chat wird geprüft …", "Checking the chat connection…"],
  ["Verbindung zum Aufgabenbereich wird geprüft …", "Checking the task connection…"],
  ["Melde dich an, um den Chat zu öffnen.", "Sign in to open chat."],
  ["Melde dich an, um Aufgaben zu öffnen.", "Sign in to open tasks."],
  ["Der Chat konnte nicht geöffnet werden.", "Could not open chat."],
  ["DB-Schema", "Database schema"],
  ["GUI-Dateiintegrität", "Interface file integrity"],
  ["Geprüfte GUI-Dateien", "Verified interface files"],
  ["GUI-Release-Pin bestätigt", "Interface release pin verified"],
  ["GUI-Quellcommit", "Interface source commit"],
  ["Ja", "Yes"],
  ["Nein", "No"],
  ["Dieser Bereich ist in dieser Sitzung nicht verfügbar. Du siehst stattdessen die Verbindungen.", "This section is unavailable in this session. Showing Connections instead."],
  ["Verbindung ansehen", "View connection"],
  ["Gespräche mit dem eingerichteten Chat-Modell", "Conversations with the configured chat model"],
  ["Aufgaben bearbeiten und ihren Status ändern", "Edit tasks and change their status"],
  ["Agentenplätze, Backend und Modell", "Agent slots, backend and model"],
  ["Verbindungen, Darstellung und Regeln", "Connections, appearance and rules"],
  ["Verfügbarkeit und Versionen der Module", "Module availability and versions"],
  ["Kurzanleitung", "Quick guide"],
  ["Rollen", "Roles"],
  ["Langzeitgedächtnis", "Long-term memory"],
  ["Meine Domänen", "My domains"],
  ["Artefakte & Exporte", "Artifacts and exports"],
  ["Dateieingang", "File inbox"],
  ["Skill-Zentrale", "Skills"],
  ["Backendquelle nicht verifiziert", "Backend source not verified"],
  ["Backendstatus nicht verfügbar", "Backend status unavailable"],
  ["Die Backend-Metadaten konnten nicht gelesen werden.", "Could not read backend metadata."],
  ["Anmeldung erforderlich", "Sign-in required"],
  ["Melde dich an, um die Optionen für dieses Gerät zu sehen.", "Sign in to see options for this device."],
  ["Start", "Home"],
  ["Aufgaben", "Tasks"],
  ["Einstellungen", "Settings"],
  ["Darstellung", "Appearance"],
  ["Menü anpassen", "Customize menu"],
  ["Agenten", "Agents"],
  ["Module", "Modules"],
  ["Hilfe", "Help"],
  ["Geräteanmeldung", "Device sign-in"],
  ["Seite suchen", "Find a page"],
  ["Strg K", "Ctrl K"],
  ["Arbeitsbereiche", "Workspaces"],
  ["Seitennavigation", "Page navigation"],
  ["Navigation schließen", "Close navigation"],
  ["Navigation öffnen", "Open navigation"],
  ["Seitensuche schließen", "Close page search"],
  ["Seitenname eingeben", "Enter a page name"],
  ["Passende Seiten", "Matching pages"],
  ["Hilfe & Dokumentation", "Help and documentation"],
  ["Farbschema", "Color scheme"],
  ["Dunkler Modus", "Dark mode"],
  ["Dunkler Modus (Dark)", "Dark mode"],
  ["Heller Modus", "Light mode"],
  ["Heller Modus (Light)", "Light mode"],
  ["Ozean Modus", "Sea blue theme"],
  ["Warmer Modus", "Warm mode"],
  ["Warmer Modus (Sepia/Warm)", "Warm mode (sepia)"],
  ["Sprache wählen", "Choose language"],
  ["Sprache wählen / Select language", "Select language"],
  ["Backendstatus", "Backend status"],
  ["Modell- und RAM-Status", "Model and RAM status"],
  ["Agentenplätze und Modelle ansehen", "View agent slots and models"],
  ["Backend lokal", "Local backend"],
  ["Backend unbekannt", "Unknown backend"],
  ["RAM-Status nicht verfügbar", "Memory status unavailable"],
  ["Dieser Host stellt keine Angaben zu geladenen Modellen oder zur RAM-Belegung bereit.", "This host does not report loaded models or memory use."],
  ["Was möchtest du erledigen?", "What would you like to do?"],
  ["Chat öffnen", "Open chat"],
  ["Neue Aufgabe", "New task"],
  ["Aktuelle Aufgaben", "Current tasks"],
  ["offen", "open"],
  ["Aktualisieren", "Refresh"],
  ["Alle Aufgaben", "All tasks"],
  ["Aufgaben werden geladen …", "Loading tasks…"],
  ["Aufgabe", "Task"],
  ["Zuständig", "Assignee"],
  ["Priorität", "Priority"],
  ["Erneut laden", "Reload"],
  ["Unbekannt", "Unknown"],
  ["Wichtig", "Important"],
  ["Zum Inhalt springen", "Skip to content"],
  ["mile201 Talk / Funkgerät-Sprechhandgerät öffnen", "Open mile201 Talk"],
  ["mile201 Talk / Funkgerät-Sprechhandgerät — Klicken für Konsole, Alt+Leertaste für Push-to-Talk", "Open mile201 Talk. Press Alt+Space for push-to-talk."],
  ["mile201 Talk Funkgerät-Sprechhandgerät", "mile201 Talk radio"],
  ["Funkkanal-Status", "Radio channel status"],
  ["Agentenplätze ansehen", "View agent slots"],
  ["Der aktuelle Laufstatus ist hier nicht verfügbar.", "Run status is unavailable here."],
  ["Unbenannte Aufgabe", "Untitled task"],
  ["Melde dieses Gerät an, um Aufgaben zu sehen.", "Sign in on this device to see tasks."],
  ["Die Liste enthält derzeit keine Aufgaben. Aktualisiere sie erneut.", "The list is empty. Refresh it again."],
  ["Keine offenen Aufgaben vorhanden.", "No open tasks."],
  ["Eine Aufgabe geladen.", "One task loaded."],
  ["Aufgaben konnten nicht geladen werden.", "Could not load tasks."],
  ["Offen", "Open"],
  ["In Arbeit", "In progress"],
  ["Blockiert", "Blocked"],
  ["In Prüfung", "In review"],
  ["Erledigt", "Done"],
  ["Abgebrochen", "Cancelled"],
  ["Niedrig", "Low"],
  ["Hoch", "High"],
  ["Kritisch", "Critical"],
  ["Unzugewiesen", "Unassigned"],
  ["Alle Status", "All statuses"],
  ["Diese Seite durchsuchen", "Search this page"],
  ["Titel, ID oder Zuständigkeit", "Title, ID or assignee"],
  ["Der Aufgabenlink enthält keine gültige ID.", "This task link does not contain a valid ID."],
  ["Aufgabenseiten", "Task pages"],
  ["Vorherige Seite", "Previous page"],
  ["Weiter", "Next"],
  ["Seite 1", "Page 1"],
  ["Dialog schließen", "Close dialog"],
  ["Titel", "Title"],
  ["Zuständigkeit", "Assignee"],
  ["Nicht zugewiesen", "Unassigned"],
  ["Beschreibung", "Description"],
  ["Antwort des Agenten melden", "Report agent response"],
  ["Aktuellen Stand laden", "Load latest version"],
  ["Abschließen", "Mark as done"],
  ["Wieder öffnen", "Reopen"],
  ["Aufgabe erstellen", "Create task"],
  ["Änderungen speichern", "Save changes"],
  ["Aufgabe wird geladen …", "Loading task…"],
  ["Aufgabe wird gespeichert …", "Saving task…"],
  ["Aufgabe erstellt.", "Task created."],
  ["Aufgabe gespeichert.", "Task saved."],
  ["Auf dieser Seite gibt es keine Aufgaben für den gewählten Status.", "No tasks on this page match the selected status."],
  ["1 Aufgabe auf dieser Seite", "1 task on this page"],
  ["Gib einen Titel ein.", "Enter a title."],
  ["Prüfe deine Geräteanmeldung und versuche es erneut.", "Check your device sign-in and try again."],
  ["Diese Aufgabe ist nicht mehr verfügbar.", "This task is no longer available."],
  ["Die Aufgabe wurde inzwischen geändert. Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.", "This task has changed. Load the latest version. This will discard your draft."],
  ["Prüfe den Titel und die übrigen Eingaben.", "Check the title and other fields."],
  ["Die Anlage konnte nicht bestätigt werden. Prüfe die Aufgabenliste vor einer erneuten Anlage.", "Creation could not be confirmed. Check the task list before creating another task."],
  ["Das Speichern konnte nicht bestätigt werden. Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.", "The save could not be confirmed. Load the latest version. This will discard your draft."],
  ["Die Aufgaben konnten nicht geladen werden.", "Could not load tasks."],
  ["Die Aufgabe konnte nicht gespeichert werden.", "Could not save the task."],
  ["Neuer Chat", "New chat"],
  ["Verläufe", "Chat history"],
  ["Geladene Verläufe filtern", "Filter loaded chats"],
  ["Weitere Verläufe laden", "Load more chats"],
  ["Worum geht es?", "What would you like to discuss?"],
  ["Lokales Modell bereit", "Local model ready"],
  ["Ältere Nachrichten laden", "Load older messages"],
  ["Nachricht", "Message"],
  ["Senden", "Send"],
  ["Enter sendet. Umschalt+Enter fügt einen Zeilenumbruch ein.", "Enter sends. Shift+Enter inserts a line break."],
  ["Lokales Modell wird geprüft …", "Checking local model…"],
  ["Erneut prüfen", "Check again"],
  ["Modell auswählen", "Choose model"],
  ["Hilfe zum lokalen Modell", "Local model help"],
  ["Wähle in den", "In"],
  ["ein Modell aus, das Ollama oder LM Studio auf diesem Rechner anbietet. Ob die Chat-Komponente verfügbar ist, siehst du unter", "choose a model offered by Ollama or LM Studio on this computer. Check chat availability under"],
  ["Für einen anderen Port legst du Adresse und Modell beim Start von mile201 mit", "To use another port, set the address and model with"],
  ["und", "and"],
  ["fest.", "at startup."],
  ["Antwort melden", "Report response"],
  ["Titel suchen", "Search titles"],
  ["Gespräche", "Conversations"],
  ["Aktuelles Gespräch", "Current conversation"],
  ["Nachrichten", "Messages"],
  ["Verläufe erneut laden", "Retry loading chats"],
  ["Kein Treffer in den geladenen Verläufen.", "No matches in the loaded chats."],
  ["Entwurf", "Draft"],
  ["1 Antwort", "1 reply"],
  ["Senden prüfen", "Check delivery"],
  ["Du", "You"],
  ["Lokales Modell", "Local model"],
  ["Entwurf prüfen", "Review draft"],
  ["Gespräche seit dem Öffnen dieser Seite", "Conversations since opening this page"],
  ["Verläufe werden geladen …", "Loading chat history…"],
  ["Keine gespeicherten Chats gefunden.", "No saved chats found."],
  ["Gespeicherte Verläufe konnten nicht geladen werden.", "Could not load saved chats."],
  ["Nachrichten werden geladen …", "Loading messages…"],
  ["Dieser Entwurf hat noch keine gespeicherte Antwort.", "This draft has no saved reply yet."],
  ["Dieser Verlauf ist nicht mehr verfügbar.", "This chat is no longer available."],
  ["Nachrichten konnten nicht geladen werden.", "Could not load messages."],
  ["Die letzte Antwort ist unbestätigt. Prüfe den Verlauf erneut.", "The last reply is unconfirmed. Check the chat history again."],
  ["Lade den Gesprächsverlauf vor dem Senden.", "Load chat history before sending."],
  ["Der Verlauf enthält bereits eine Antwort auf deinen Entwurf.", "There is already a reply to your draft in the chat history."],
  ["Prüfe den bisherigen Verlauf. Dein Entwurf ist erhalten.", "Check the chat history. Your draft has been kept."],
  ["Ohne gespeicherten Verlauf bleibt die Zustellung unklar. Dein Entwurf ist erhalten.", "Delivery cannot be confirmed without saved history. Your draft has been kept."],
  ["Die Nachricht darf höchstens 16.000 Zeichen enthalten.", "Messages are limited to 16,000 characters."],
  ["Warte auf die Antwort des lokalen Modells …", "Waiting for the local model to reply…"],
  ["Antwort empfangen.", "Reply received."],
  ["Das Senden konnte nicht bestätigt werden.", "Delivery could not be confirmed."],
  ["Die Rollenquelle wurde entfernt.", "The role source has been removed."],
  ["Die Rollenquelle wurde geändert. Prüfe die neue Version in der Bibliothek.", "The source of the role changed. Review the new version in the library."],
  ["Die Rollenquelle kann gerade nicht geprüft werden.", "The role source cannot be verified right now."],
  ["Wähle die Fachrolle mit @ und der angezeigten Kennung am Anfang deiner Nachricht.", "Start your message with @ and the displayed ID to select the role."],
  ["Die gewünschte Fachrolle gehört nicht zu diesem Agenten.", "The requested role is not assigned to this agent."],
  ["Teile den Auftrag auf und wähle je Nachricht eine Fachrolle.", "Split the request and choose one role per message."],
  ["Die Konfiguration dieses Gesprächs hat sich geändert. Öffne einen neuen Chat.", "The configuration for this conversation has changed. Open a new chat."],
  ["Der Verlauf wurde inzwischen geändert. Prüfe den aktuellen Chatverlauf vor einem erneuten Senden.", "The conversation has changed. Check the latest messages before sending again."],
  ["Gib eine Nachricht mit höchstens 16.000 Zeichen ein.", "Enter a message of up to 16,000 characters."],
  ["Die lokale Chat-Komponente ist nicht verfügbar.", "The local chat component is unavailable."],
  ["Die lokale Chat-Anmeldung ist nicht eingerichtet.", "Local chat sign-in is not configured."],
  ["Dieser Chat ist nur am lokalen Host verfügbar.", "This chat is only available on the local host."],
  ["Das lokale Modell konnte nicht antworten.", "The local model could not respond."],
  ["Das lokale Modell hat keinen verwendbaren Antworttext geliefert.", "The local model did not return usable text."],
  ["Das konfigurierte lokale Modell ist gerade nicht erreichbar.", "The configured local model is currently unreachable."],
  ["Für diesen Host ist kein lokales Chat-Modell eingerichtet.", "No local chat model is configured for this host."],
  ["Der lokale Gesprächsspeicher ist gerade nicht erreichbar.", "Local conversation storage is currently unreachable."],
  ["Prüfe deine Geräteanmeldung.", "Check your device sign-in."],
  ["Diese Geräteanmeldung hat keinen Zugriff auf den Chat.", "This device sign-in does not allow access to chat."],
  ["Der lokale Chat konnte nicht erreicht oder geprüft werden.", "Could not reach or verify local chat."],
  ["Vorherige Reiter anzeigen", "Show previous tabs"],
  ["Einstellungsbereiche", "Settings sections"],
  ["Verbindungen", "Connections"],
  ["& Gerät", "& device"],
  ["Weitere Reiter anzeigen", "Show more tabs"],
  ["Backend wird geprüft…", "Checking backend…"],
  ["Instanz noch nicht bestätigt", "Instance not yet confirmed"],
  ["Noch kein Prüfzeitpunkt", "Not checked yet"],
  ["Verbindung erneut prüfen", "Recheck connection"],
  ["Dieses Gerät", "This device"],
  ["Adresse der Oberfläche wird gelesen…", "Reading interface address…"],
  ["Bei einer Tunnelverbindung kann das Backend auf einem anderen Rechner laufen. Betriebssystemzugriffe sind hier nicht geprüft.", "With a tunnel, the backend may run on another computer. Operating system access is not checked here."],
  ["Geräteanmeldung verwalten", "Manage device sign-in"],
  ["Lokales Chatmodell", "Local chat model"],
  ["Nachweis dieser Oberfläche", "Interface provenance"],
  ["Module öffnen", "Open modules"],
  ["Prüfe Backend-Herkunft…", "Checking backend origin…"],
  ["Melde dich an, um die Backend-Herkunft zu prüfen.", "Sign in to check the backend origin."],
  ["Backend-Herkunft nicht verfügbar. Verbindung prüfen und erneut versuchen.", "Backend origin unavailable. Check your connection and try again."],
  ["Backend-Herkunft nicht bestätigt", "Backend origin not confirmed"],
  ["Backend bestätigt · Lokal", "Backend verified · Local"],
  ["Backend bestätigt · Server", "Backend verified · Server"],
  ["Modelle werden gesucht …", "Searching for models…"],
  ["Modell", "Model"],
  ["Dein Entwurf ist erhalten.", "Your draft has been kept."],
  ["Die Auswahl gilt für alle Geräte, die mit diesem mile201 verbunden sind. Gespräche, Rollen und Agenten arbeiten nach einem Wechsel mit dem neuen Modell weiter.", "This selection applies to all devices connected to this mile201 instance. Conversations, roles and agents will use the new model."],
  ["Modell übernehmen", "Use model"],
  ["Modelle erneut suchen", "Search again"],
  ["Auswahl entfernen", "Clear selection"],
  ["Auswahl wird gespeichert …", "Saving selection…"],
  ["Auswahl wird entfernt …", "Clearing selection…"],
  ["Das Modell ist im Startbefehl von mile201 festgelegt und lässt sich hier nicht ändern.", "The mile201 startup command sets the model. You cannot change it here."],
  ["Das Programm antwortet nicht mehr. Starte es und suche dann erneut.", "The application is not responding. Start it and search again."],
  ["Dieses Modell wird nicht mehr angeboten. Suche erneut und wähle ein anderes.", "This model is no longer offered. Search again and choose another model."],
  ["Die Auswahl konnte nicht gespeichert werden.", "Could not save your selection."],
  ["Die Modellauswahl konnte nicht geladen oder geändert werden.", "Could not load or change the model selection."],
]);

/** Page texts exist in German and English. Every language but German gets the English ones, or its own from a pack. */
export function workspaceEnglish() {
  const page = globalThis.document?.documentElement;
  return Boolean(page?.lang) && page.lang !== 'de' && ['mile201', 'signed-out'].includes(page.dataset?.workspaceHost);
}

/** For texts that shared hosts show in English as well. */
export const pageEnglish = () => globalThis.document?.documentElement?.lang === 'en' || workspaceEnglish();

// A further language is one data file, src/i18n/pages/<code>.json: {"texts": {German: own}, "patterns": {source: own}}.
// Whatever it lacks appears in English. scripts/page-copy.mjs lists the missing entries.
let pack = null;
export function usePageCopy(code, data) { pack = {code, texts: data.texts ?? {}, patterns: data.patterns ?? {}}; }
const own = () => pack?.code === globalThis.document?.documentElement?.lang ? pack : null;
/** Changes whenever the page texts do. For lists that are drawn again only when something is new. */
export const pageLanguage = () => [globalThis.document?.documentElement?.lang, Boolean(own()), pageEnglish()].join();

// English inside a right-to-left page keeps its own direction, or a number at its start moves to the wrong end.
function isolate(text) {
  return globalThis.document?.documentElement?.dir === 'rtl' && /[A-Za-z]/.test(text) && !/[\u0590-\u08FF]/.test(text)
    && !/^\s*\u2066[^\u2066]*\u2069\s*$/.test(text) ? '\u2066' + text + '\u2069' : text;
}

function lookup(german) {
  const texts = own()?.texts;
  if (texts && Object.hasOwn(texts, german)) return texts[german];
  return english.has(german) ? isolate(english.get(german)) : undefined;
}

/** A text that stands next to its English version in the code. Packs know it by the German one.
 *  {0}, {1} … are names and numbers. Both texts must be plain strings, see scripts/page-copy.mjs. */
export function pair(german, englishText, en = pageEnglish(), ...values) {
  const texts = own()?.texts;
  const text = !en ? german : texts && Object.hasOwn(texts, german) ? texts[german] : isolate(englishText);
  return text.replace(/\{(\d)\}/g, (all, at) => String(values[at] ?? all));
}

/** For text that is saved or sent, not shown. */
export const plain = text => text.replace(/[\u2066\u2069]/g, '');

export const pageDate = (date, timeZone) =>
  date.toLocaleString(own()?.code ?? 'en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone});

// Named groups of a pattern are written the way the language writes them.
const formats = {
  days: value => value.split(', ').map(day => lookup(day) ?? day).join(', '),
  amount: value => Number(value.replaceAll('.', '').replace(',', '.')).toLocaleString(own()?.code ?? 'en-GB'),
  date: value => {
    const [day, month, year, hour, minute] = value.match(/\d+/g).map(Number);
    return pageDate(new Date(Date.UTC(year, month - 1, day, hour, minute)), 'UTC');
  },
};

export function workspaceCopy(text, en = workspaceEnglish()) {
  if (!en || typeof text !== 'string' || !text) return text;
  const known = lookup(text);
  if (known !== undefined) return known;
  const kept = 'Dein Entwurf ist erhalten.';
  if (text.endsWith(' ' + kept)) {
    const status = lookup(text.slice(0, -kept.length - 1));
    return status === undefined ? text : status + ' ' + lookup(kept);
  }
  for (const [pattern, englishText] of patterns) {
    const found = pattern.exec(text);
    if (!found) continue;
    const template = own()?.patterns[pattern.source];
    const filled = (template ?? englishText).replace(/\$(?:(\d)|<(\w+)>)/g,
      (all, number, name) => name ? formats[name](found.groups[name]) : found[number] ?? '');
    return template ? filled : isolate(filled);
  }
  return text;
}

// Bind the exact text node. Replacing it with user content automatically
// drops the binding, even when the new text happens to equal a UI label.
const bindings = new WeakMap();
const attributes = new WeakMap();
const titles = new WeakMap();
const say = (value, en) => typeof value !== 'function' ? workspaceCopy(value, en) : en ? isolate(value(en)) : value(en);

function render(node, en) {
  const text = say(bindings.get(node), en);
  if (node.data !== text) node.data = text;
}

function bind(element, node, value) {
  if (node?.nodeType !== 3) return;
  if (!attributes.has(element)) attributes.set(element, []);
  bindings.set(node, value);
  element.setAttribute('data-workspace-copy', '');
}

/** `value` is a text of the dictionary, or a function of the language that may put a name into the sentence. */
export function writeCopy(element, value) {
  element.textContent = say(value, workspaceEnglish());
  bind(element, element.firstChild, value);
}

/** The same behind an icon or another control. */
export function appendCopy(element, value, before = '') {
  element.append(before + say(value, workspaceEnglish()));
  bind(element, element.lastChild, en => before + say(value, en));
}

// BachLayout lists the texts a page ships before any other script runs. Whatever a script
// writes later sits in a new text node, so user data is never mistaken for interface copy.
function refreshShipped(entries, en) {
  for (const entry of entries) {
    const [node, original, key, shown = original] = entry;
    const text = original.trim(), label = () => workspaceCopy(text.replace(/\s+/g, ' '), true);
    if (key) {
      if (attributes.get(node)?.some(([known]) => known === key) || node.getAttribute(key) !== shown) continue;
      entry[3] = en ? label() : original;
      if (entry[3] !== shown) node.setAttribute(key, entry[3]);
    } else {
      if (!bindings.has(node) && node.data === original && label() !== text) {
        bindings.set(node, active => active ? original.replace(text, label) : original);
      }
      if (bindings.has(node)) render(node, en);
    }
  }
}

export function refreshWorkspaceCopy(doc = document) {
  const en = workspaceEnglish();
  // The header may still replace the product name behind the bar.
  const [prefix, ...brand] = (doc.title ?? '').split(' | ');
  if (!titles.has(doc)) titles.set(doc, {heading: prefix, shown: prefix});
  const known = titles.get(doc);
  if (brand.length && [known.heading, known.shown].includes(prefix)) {
    known.shown = workspaceCopy(known.heading, en);
    const title = [known.shown, ...brand].join(' | ');
    if (title !== doc.title) doc.title = title;
  }
  for (const element of doc.querySelectorAll('[data-workspace-copy]')) {
    if (!attributes.has(element)) {
      const entries = ['aria-label', 'title', 'placeholder', 'alt'].filter(key => english.has(element.getAttribute(key)));
      attributes.set(element, entries.map(key => [key, element.getAttribute(key)]));
      for (const node of element.childNodes) {
        if (node.nodeType !== 3 || bindings.has(node) || !english.has(node.data.trim())) continue;
        const original = node.data;
        bindings.set(node, active => original.replace(original.trim(), workspaceCopy(original.trim(), active)));
      }
    }
    for (const [key, original] of attributes.get(element)) {
      const label = element.id === 'nav-toggle' && key === 'aria-label'
        ? (element.getAttribute('aria-expanded') === 'true' ? 'Navigation schließen' : 'Navigation öffnen')
        : original;
      const text = workspaceCopy(label, en);
      if (element.getAttribute(key) !== text) element.setAttribute(key, text);
    }
    for (const node of element.childNodes) {
      if (bindings.has(node)) render(node, en);
    }
  }
  refreshShipped(globalThis.pageCopy ?? [], en);
}

export function taskPriorityLabel(priority) {
  return en => workspaceCopy('Priorität', en) + ' ' + workspaceCopy(priority, en).toLowerCase();
}
