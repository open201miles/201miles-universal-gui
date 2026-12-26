// Browser wiring for the Ocean catalog views (#2018). DOM is built with createElement/textContent only:
// catalog values (names, descriptions, ids) are only ever set as text.
import {loadCatalog} from './catalog-projection.mjs';
import {bundleCards, stackCards, countsLine, catalogNotes} from './catalog-views.mjs';

const root = document.getElementById('catalog-views');
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
};
const clear = node => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
const part = id => root.querySelector('[data-part="' + id + '"]');

function badge(text, tone) { return el('span', 'cv-badge' + (tone ? ' cv-' + tone : ''), text); }

function compositionCard(card) {
  const article = el('article', 'cv-card');
  const head = el('div', 'cv-card-head');
  head.append(el('h4', null, card.name), badge(card.version ? 'v' + card.version : 'Version unbekannt', card.version ? '' : 'unknown'));
  article.append(head);
  if (card.id !== card.name) article.append(el('p', 'cv-id', card.id));
  article.append(el('p', 'cv-desc', card.description || 'Keine Beschreibung deklariert.'));
  if (card.problems.length) {
    const problems = el('ul', 'cv-problems');
    for (const problem of card.problems) problems.append(el('li', null, problem));
    article.append(problems);
  }
  const declared = el('section', 'cv-block');
  declared.append(el('h5', null, 'Deklariert (Katalogangabe, nicht geprüft)'));
  if (card.declared.empty) declared.append(el('p', 'cv-muted', 'Keine Bestandteile deklariert.'));
  for (const group of card.declared.groups) {
    const list = el('div', 'cv-group');
    list.append(el('h6', null, group.label + ' (' + group.entries.length + ')'));
    const ul = el('ul');
    for (const entry of group.entries) {
      const li = el('li');
      li.append(el('span', 'cv-type', entry.typeLabel), ' ', el('strong', null, entry.name));
      if (entry.version) li.append(' ', el('span', 'cv-muted', 'v' + entry.version));
      if (!entry.resolved) li.append(' ', badge('nicht im Katalog', 'unknown'));
      ul.append(li);
    }
    list.append(ul);
    declared.append(list);
  }
  const measured = el('section', 'cv-block');
  measured.append(el('h5', null, 'Gemessen (Installation/Laufzeit)'), el('p', card.measured.measured ? '' : 'cv-muted', card.measured.text));
  const git = el('section', 'cv-block');
  git.append(el('h5', null, 'Git-Snapshot (Host)'), el('p', card.git.known && card.git.dated ? '' : 'cv-muted', card.git.text));
  article.append(declared, measured, git);
  return article;
}

function renderCards(target, cards, emptyText) {
  clear(target);
  if (!cards.length) { target.append(el('p', 'cv-muted', emptyText)); return; }
  for (const card of cards) target.append(compositionCard(card));
}

function renderHead(catalog) {
  const counts = clear(part('counts'));
  for (const entry of countsLine(catalog).filter(item => item.type !== 'skill')) counts.append(badge(entry.label + ': ' + entry.count));
  const notes = clear(part('notes'));
  for (const note of catalogNotes(catalog)) notes.append(el('p', 'cv-muted', note));
}

function showFailure(error) {
  const status = part('status');
  status.textContent = 'Katalog nicht verfügbar: ' + (error.failure ? error.failure.label : error.message);
  status.className = 'cv-problem';
  for (const id of ['bundles', 'stacks', 'counts', 'notes'])
    clear(part(id)).append(el('p', 'cv-muted', 'Unbekannt – keine Katalogantwort.'));
}

async function refresh() {
  const status = part('status');
  status.className = 'cv-muted';
  status.textContent = 'Katalog wird geladen …';
  let catalog;
  try { catalog = await loadCatalog({}); }
  catch (error) { showFailure(error); return; }
  status.textContent = 'Stand ' + catalog.generatedAt + ' · Host ' + (catalog.host.id || 'unbekannt') + (catalog.host.source === 'declared' ? ' (deklariert)' : '');
  renderHead(catalog);
  renderCards(part('bundles'), bundleCards(catalog), 'Der Katalog enthält keine Bundles.');
  renderCards(part('stacks'), stackCards(catalog), 'Der Katalog enthält keine Stacks.');
}

if (root) {
  part('refresh').addEventListener('click', refresh);
  document.addEventListener('bach:page-connected', () => refresh(), {once: true});
}
