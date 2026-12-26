import {loadCatalog} from './catalog-projection.mjs';
import {createSkillReader, isSkillLibraryAccessDenied, SKILL_ACCESS_REVOKED} from './catalog-skill-reader.mjs';
import {catalogNotes, filterRows, skillRows, sourceRows} from './catalog-views.mjs';
import {SKILLS_TAB_CHANGE, skillsTabForHash} from './skills-tabs.mjs';

export const SKILL_LIBRARY_PAGE_SIZE = 12;

export function formatCatalogTime(value) {
  const date = typeof value === 'string' && value.trim() ? new Date(value) : null;
  if (!date || Number.isNaN(date.valueOf())) return 'Zeitpunkt unbekannt';
  return new Intl.DateTimeFormat('de-DE', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
}

export function skillLibraryPage(rows, query, requestedPage = 1) {
  const matches = filterRows(rows, query);
  const pages = Math.ceil(matches.length / SKILL_LIBRARY_PAGE_SIZE);
  const page = Math.max(1, Math.min(Number.isSafeInteger(requestedPage) ? requestedPage : 1, pages));
  const offset = (page - 1) * SKILL_LIBRARY_PAGE_SIZE;
  const items = matches.slice(offset, offset + SKILL_LIBRARY_PAGE_SIZE);
  return {items, page, pages, total: matches.length, first: items.length ? offset + 1 : 0, last: offset + items.length};
}

function mountSkillLibrary(root) {
  const document = root.ownerDocument;
  const part = name => root.querySelector('[data-library-part="' + name + '"]');
  const search = document.getElementById('skill-library-search');
  const list = part('rows');
  const result = part('result');
  const status = part('status');
  const pageNav = part('pagination');
  const refreshButton = part('refresh');
  const inLibrary = () => skillsTabForHash(location.hash) === 'anleitungen';
  const create = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  let rows = [];
  let page = 1;
  let catalog = null;
  let catalogRequest = null;
  let activeReads;
  let reader;

  function resetReader() {
    activeReads?.abort();
    const reads = new AbortController();
    activeReads = reads;
    reader = createSkillReader({
      signal: reads.signal,
      onAccessDenied: () => { if (activeReads === reads) document.dispatchEvent(new Event(SKILL_ACCESS_REVOKED)); },
    });
    reader.setRows(rows);
  }

  function clearLibraryForAccessLoss() {
    activeReads?.abort();
    activeReads = null;
    reader = null;
    catalogRequest?.abort();
    catalogRequest = null;
    catalog = null;
    rows = [];
    page = 1;
    search.value = '';
    search.disabled = true;
    result.textContent = '';
    list.replaceChildren();
    pageNav.hidden = true;
    part('page').textContent = '';
    part('previous').disabled = part('next').disabled = true;
    part('sources').textContent = 'Katalogquellen sind ohne Anmeldung und Freigabe nicht verfügbar.';
    refreshButton.disabled = false;
    status.dataset.error = 'true';
    status.textContent = 'Kein Zugriff auf die Skill-Bibliothek. Prüfe deine Geräteanmeldung und lade den Katalog erneut.';
  }

  function skillEntry(row) {
    const item = create('li');
    const details = create('details');
    details.name = 'skill-library-entries';
    const summary = create('summary');
    summary.append(create('strong', row.name));
    if (row.category) summary.append(create('span', row.category, 'skill-library-tag'));
    if (row.version) summary.append(create('span', 'v' + row.version, 'skill-library-tag'));
    details.append(summary);
    const description = create('div', null, 'skill-library-description');
    description.append(
      create('p', row.description || 'Keine Beschreibung deklariert.'),
      create('p', [row.id, row.pathLabel, row.languages?.length ? 'Sprachen ' + row.languages.join(', ') : ''].filter(Boolean).join(' · '), 'skill-library-note'),
    );
    for (const problem of row.problems) description.append(create('p', problem, 'skill-library-error'));
    const feedback = create('p', null, 'skill-library-note');
    feedback.setAttribute('role', 'status');
    const fulltext = create('pre', null, 'skill-library-fulltext');
    fulltext.hidden = true;
    const actions = create('div', null, 'skill-library-actions');
    const makeCopyButton = (label, action) => {
      const button = create('button', label, 'btn');
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (!inLibrary() || !details.open || !reader) return;
        const signal = activeReads.signal;
        const outcome = await action();
        if (!signal.aborted && inLibrary() && details.isConnected) {
          feedback.textContent = outcome.message;
          feedback.dataset.error = String(!outcome.ok);
        }
      });
      return button;
    };
    const catalogCopy = makeCopyButton('Katalog-ID kopieren', () => reader.copyCatalogId(row));
    const libraryCopy = makeCopyButton('Bibliotheks-ID kopieren', () => reader.copyLibraryId(row));
    const fulltextCopy = makeCopyButton('Volltext kopieren', () => reader.copyFullText(row));
    actions.append(catalogCopy, libraryCopy, fulltextCopy);
    description.append(actions, feedback, fulltext);
    details.append(description);
    item.append(details);

    let loading = false;
    let shown = false;
    details.addEventListener('toggle', async () => {
      if (!inLibrary() || !details.open || !reader || loading || shown) return;
      const signal = activeReads.signal;
      loading = true;
      fulltextCopy.disabled = libraryCopy.disabled = true;
      feedback.dataset.error = 'false';
      feedback.textContent = 'Volltext wird geladen …';
      try {
        const response = await reader.open(row);
        if (signal.aborted || !details.isConnected) return;
        if (response.state === 'loaded') {
          fulltext.textContent = response.source.content;
          fulltext.hidden = false;
          shown = true;
          feedback.textContent = 'Bibliotheks-ID ' + response.id + ' · Quellenversion ' + response.source.source_version.slice(0, 12);
        } else {
          feedback.dataset.error = 'true';
          feedback.textContent = 'Volltext nicht verfügbar. ' + (response.reason ?? response.message);
          if (response.state === 'disabled') shown = true;
        }
      } finally {
        loading = false;
        fulltextCopy.disabled = libraryCopy.disabled = shown && fulltext.hidden;
      }
    });
    return item;
  }

  function renderRows() {
    const data = skillLibraryPage(rows, search.value, page);
    page = data.page;
    result.textContent = data.total
      ? data.first + '–' + data.last + ' von ' + data.total + (search.value.trim() ? ' Treffern' : ' Skills')
      : rows.length ? 'Kein Skill passt zur Suche.' : 'Der Katalog enthält keine Skills.';
    list.replaceChildren(...data.items.map(skillEntry));
    pageNav.hidden = data.pages < 2;
    part('page').textContent = 'Seite ' + page + ' von ' + data.pages;
    part('previous').disabled = page <= 1;
    part('next').disabled = page >= data.pages;
  }

  function renderSources(data) {
    const container = part('sources');
    container.replaceChildren();
    for (const note of catalogNotes(data)) container.append(create('p', note, 'skill-library-note'));
    const sources = create('ul');
    for (const source of sourceRows(data)) {
      const row = create('li');
      row.append(
        create('strong', source.id),
        ' · ' + [source.status, source.pathLabel, formatCatalogTime(source.generatedAt)].filter(Boolean).join(' · '),
      );
      if (source.error) row.append(create('p', source.error, 'skill-library-error'));
      sources.append(row);
    }
    container.append(sources.children.length ? sources : create('p', 'Keine Katalogquellen gemeldet.'));
    if (data.errors.length) {
      const errors = create('ul');
      for (const error of data.errors) {
        errors.append(create('li', error.source + ' · ' + error.reason + (error.item ? ' (' + error.item + ')' : '')));
      }
      container.append(create('h3', 'Auslassungen und Fehler'), errors);
    }
  }

  async function loadLibrary() {
    if (!inLibrary() || catalogRequest) return;
    const request = new AbortController();
    catalogRequest = request;
    refreshButton.disabled = true;
    status.dataset.error = 'false';
    status.textContent = 'Katalog wird geladen …';
    try {
      const data = await loadCatalog({}, undefined, request.signal);
      if (request.signal.aborted) return;
      catalog = data;
      rows = skillRows(data);
      resetReader();
      search.disabled = false;
      status.textContent = 'Katalogstand · ' + formatCatalogTime(data.generatedAt) + (data.truncated ? ' · Umfang gekürzt' : '');
      renderSources(data);
      renderRows();
    } catch (error) {
      if (request.signal.aborted) return;
      if (isSkillLibraryAccessDenied(error)) {
        document.dispatchEvent(new Event(SKILL_ACCESS_REVOKED));
        return;
      }
      status.dataset.error = 'true';
      status.textContent = 'Katalog nicht verfügbar. ' + (error.failure?.label ?? error.message)
        + (catalog ? ' Der letzte geladene Stand bleibt sichtbar.' : '');
      if (!catalog) part('sources').textContent = 'Quellen sind ohne Katalogantwort unbekannt.';
    } finally {
      if (catalogRequest === request) {
        catalogRequest = null;
        refreshButton.disabled = false;
      }
    }
  }

  function movePage(offset) {
    if (!catalog) return;
    page += offset;
    renderRows();
    result.focus();
  }

  search.addEventListener('input', () => { if (catalog) { page = 1; renderRows(); } });
  part('previous').addEventListener('click', () => movePage(-1));
  part('next').addEventListener('click', () => movePage(1));
  refreshButton.addEventListener('click', loadLibrary);
  document.addEventListener(SKILL_ACCESS_REVOKED, clearLibraryForAccessLoss);
  document.addEventListener(SKILLS_TAB_CHANGE, event => {
    if (event.detail === 'anleitungen') {
      if (catalog && activeReads?.signal.aborted) resetReader();
      if (!catalog) void loadLibrary();
      return;
    }
    catalogRequest?.abort();
    catalogRequest = null;
    refreshButton.disabled = false;
    activeReads?.abort();
    for (const details of list.querySelectorAll('details[open]')) details.open = false;
  });
  if (inLibrary()) void loadLibrary();
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('skill-library');
  if (root) document.addEventListener('bach:page-connected', () => mountSkillLibrary(root), {once: true});
}
