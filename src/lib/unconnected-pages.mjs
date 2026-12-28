// SPDX-License-Identifier: MIT
// Pages that need data 201miles does not provide yet. BachLayout shows a notice in place of their failing requests.
// A host that lists the page as configured in /api/gui/capabilities gets the page itself, without a change here.
const tasks = ['/tasks', 'Aufgaben öffnen'], chat = ['/chat', 'Chat öffnen'], notes = ['/notizen', 'Notizen öffnen'];
const modules = ['/modules', 'Module öffnen'], agents = ['/agenten/running', 'Agenten öffnen'];
const schedules = ['/routinen', 'Zeitpläne öffnen'], roles = ['/agenten/blueprints?tab=roles', 'Rollen öffnen'];

const personal = 'Auf diesem Gerät sind für diese Seite keine persönlichen Daten verfügbar.';
const rules = 'Regeln, Rechte, Sperren und Protokolle des ganzen Systems kann mile201 hier noch nicht anzeigen. Was ein Agent darf, stellst du beim Agenten ein.';
const skills = 'Dieser Host zeigt hier keine Plugins oder Werkzeuge an. Die installierten Module findest du unter „Module“.';
const services = 'Den Zustand der Dienste und die Wartung kann mile201 hier noch nicht anzeigen.';

const pages = {
  '/agenten/marblerun': ['Ketten aus mehreren Agenten kann mile201 noch nicht laden. Einzelne Agenten kannst du nach Zeitplan arbeiten lassen.', schedules],
  '/agenten/sessions': ['Verläufe und Nachrichten der Agenten kann mile201 hier noch nicht laden. Was die Agenten tun, siehst du unter „Agenten“.', agents],
  '/artefakte': ['Eine Übersicht aller erzeugten Dateien gibt es in mile201 noch nicht. Ergebnisse der Agenten stehen in den Aufgaben.', tasks],
  '/ati': ['Die Entwickler-Werkzeuge und den Projekt-Scanner gibt es in mile201 noch nicht.', tasks],
  '/daemon': [services, schedules],
  '/domains': ['Fachbereiche kann mile201 noch nicht laden. Welche Module installiert sind, siehst du unter „Module“.', modules],
  '/financial': [personal, notes],
  '/foerderplaner': ['Förderberichte kann mile201 noch nicht erstellen.', modules],
  '/gesundheit': [personal, notes],
  '/governance': [rules, agents],
  '/governance/hooks': [rules, agents],
  '/governance/logs': [rules, agents],
  '/governance/rechte': [rules, agents],
  '/governance/regeln': [rules, agents],
  '/governance/sperren': [rules, agents],
  '/governance/usecases': ['Gespeicherte Abläufe kann mile201 noch nicht laden. Aufträge für Agenten beschreibst du in einer Rolle.', roles],
  '/kontakte': [personal, notes],
  '/life': [personal, notes],
  '/maintenance': [services, modules],
  '/persoenlich': [personal, notes],
  '/prompt-library': ['Die Sammlung gespeicherter Prompts kann mile201 noch nicht laden.', chat],
  '/skills': ['Die Agentenbibliothek enthält die Suche nach Rollen und Skills.',
    ['/agenten/blueprints?tab=roles&source=discover#ocean-role-socket-panel', 'Rollen öffnen']],
  '/skills/mcp': ['Dieser Host zeigt keine Liste seiner MCP-Verbindungen an. Ein installiertes Modul bestätigt keine Verbindung.', modules],
  '/skills/ocean': [skills, modules],
  '/skills/plugins': [skills, modules],
  '/skills/software': [skills, modules],
  '/steuer': [personal, notes],
  '/system/ocean': [services, modules],
  '/talk': ['Sprechen und Zuhören kann mile201 hier noch nicht. Schreiben kannst du im Chat.', chat],
};

export const unconnectedPages = Object.freeze(Object.keys(pages));

/** What is missing on this page and where to go instead, or null for every other page. */
export function unconnectedPage(path) {
  if (!Object.hasOwn(pages, path)) return null;
  const [missing, [href, label]] = pages[path];
  return {missing, href, label};
}

/** Only mile201 itself can say that a page is not connected. Every other host keeps its page. */
export function pageIsUnconnected(path, host, capabilities) {
  if (host !== 'mile201' || !Object.hasOwn(pages, path)) return false;
  const declared = Array.isArray(capabilities?.pages) ? capabilities.pages : [];
  // The overview has no entry of its own: it is connected as soon as one of its two lists is.
  const paths = path === '/governance' ? ['/governance/regeln', '/governance/sperren'] : [path];
  return !declared.some(page => paths.includes(page?.path) && ['configured', 'available'].includes(page.status));
}
