// The interface text a built page ships, read without a browser: text nodes and readable attributes, whitespace collapsed.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const LITERAL = new Set(['textarea', 'code', 'pre', 'kbd']);
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
const decode = text => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name] ?? all);
const clean = text => decode(text).replace(/\s+/g, ' ').trim();

/** `skip` leaves out an element with everything in it. */
export function pageTexts(html, skip = () => false) {
  const found = new Set();
  let open = [];
  const body = html.slice(html.search(/<body\b/)).replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/g, '');
  for (const [, closing, tag, raw, text] of body.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>([^<]*)/gi)) {
    const name = tag.toLowerCase();
    if (closing) {
      const at = open.findLastIndex(entry => entry.name === name);
      if (at >= 0) open = open.slice(0, at);
    } else {
      const attributes = Object.fromEntries([...raw.matchAll(/([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)]
        .map(([, key, a, b, c]) => [key, decode(a ?? b ?? c ?? '')]));
      const skipped = open.some(entry => entry.skipped) || skip(name, attributes);
      if (!skipped) {
        for (const key of ['aria-label', 'title', 'placeholder', 'alt']) if (attributes[key]) found.add(clean(attributes[key]));
      }
      if (!VOID.has(name) && !raw.endsWith('/')) open = [...open, {name, skipped: skipped || LITERAL.has(name)}];
    }
    if (clean(text) && !open.some(entry => entry.skipped)) found.add(clean(text));
  }
  return [...found];
}

const WORDS = ['der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'einem', 'einer', 'und', 'oder', 'nicht', 'kein', 'keine', 'ist',
  'sind', 'wird', 'werden', 'mit', 'ohne', 'auf', 'aus', 'bei', 'von', 'vom', 'zum', 'zur', 'zu', 'im', 'als', 'dein', 'deine', 'deinen',
  'du', 'wie', 'alle', 'noch', 'nur', 'neu', 'neue', 'neuer', 'neues', 'aufgabe', 'aufgaben', 'agenten', 'rolle', 'rollen', 'module', 'hilfe',
  'notiz', 'notizen', 'zeitplan', 'laden', 'speichern', 'suchen', 'bearbeiten', 'abbrechen', 'anzeigen', 'aktiv', 'jetzt', 'zuletzt', 'uhr',
  'bild', 'anbieter', 'modell', 'modus', 'wann', 'stunden', 'minuten', 'einmalig', 'abstand', 'titel', 'inhalt', 'bereich', 'nachrichten',
  'versionen', 'beschreibung', 'bezeichnung', 'aktualisieren', 'verbindungen', 'einstellungen', 'startseite', 'gesperrt', 'unbekannt',
  'archiviert', 'gespeichert', 'fertig', 'bereit', 'erledigt', 'pausiert', 'beendet', 'entfernen', 'installieren', 'starten', 'anhalten',
  'fortsetzen', 'wiederherstellen', 'archivieren', 'duplizieren', 'vergleichen', 'anzahl', 'einheit', 'arbeitet', 'rollenprompt'];
const GERMAN = new RegExp('[äöüßÄÖÜ]|(?<![\\w/-])(?:' + WORDS.join('|') + ')(?![\\w-])', 'i');

/** A text counts as German with an umlaut or one of the common German words above. */
export const german = text => GERMAN.test(text);
