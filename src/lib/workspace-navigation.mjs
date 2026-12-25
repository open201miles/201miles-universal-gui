import {pair, workspaceCopy, workspaceEnglish} from './workspace-copy.mjs';
import {inboxTab, matchesExact, pathOf, resolveSidebarActive} from './area-nav.mjs';

export const shortcutLimit = 4;
const shortcutKey = (presetId, preset) => 'bach-ui-shortcuts-v1:' + presetId + (preset?.native ? ':mile201' : '');
const shortcutAliases = { 'skills-software': 'skill-keeper', 'governance-control': 'overview' };
const narrowKey = 'bach-ui-narrow-menu';

// Both presets share one static tree. Send only presentation data needed
// before the application bundle runs, derived from the canonical menu.
export function workspacePreview(config, full) {
  const reduced = workspacePreset(config, config.default_preset, 'mile201');
  const narrow = {};
  function visit(items, parent = null) {
    for (const {id, label, children} of items) {
      narrow[id] = {parent, label};
      visit(children, id);
    }
  }
  visit(reduced.nodes);
  const homes = {};
  const shortcuts = {};
  for (const [id, {home}] of Object.entries(config.presets)) {
    homes[id] = {id: home.id, label: home.label};
    shortcuts[id] = {shared: shortcutKey(id, full), narrow: shortcutKey(id, reduced)};
  }
  const options = (preset) => shortcutOptions(preset).map(({id}) => id);
  return {
    narrowKey, narrow, homes, shortcuts,
    options: options(full), narrowOptions: options(reduced),
    aliases: shortcutAliases, limit: shortcutLimit,
  };
}

function catalogueLinks(preset) {
  return preset.sections.flatMap((section) => section.items.flatMap((item) => item.children ?? [item]));
}

export function workspacePreset(config, presetId, host) {
  const native = host === 'mile201' || host === 'signed-out';
  const preset = config.presets[presetId];
  const catalogue = new Map([
    ...Object.entries(config.presets).filter(([id]) => id !== presetId).flatMap(([, alternate]) => catalogueLinks(alternate)),
    ...catalogueLinks(preset),
    ...Object.values(config.workspace_extra_entries),
  ].map((link) => [link.id, link]));
  const structure = native ? config.native_workspace_structure : config.workspace_structure;
  function build(entry) {
    const branch = typeof entry === 'string' ? {link: entry} : entry;
    const link = catalogue.get(branch.link);
    if (!link) throw new Error('Unbekannter Menüeintrag: ' + branch.link);
    return {
      ...link,
      ...(native ? config.native_links[link.id] : undefined),
      label: branch.label ?? (native ? config.native_links[link.id]?.label : null) ?? link.label,
      keywords: [link.keywords, link.label, link.compact_label].filter(Boolean).join(' '),
      group: branch.group ?? link.id,
      children: (branch.children ?? []).map(build),
    };
  }
  return {...preset, native, nodes: structure.map(build)};
}

function flatten(nodes, context = '') {
  return nodes.flatMap(({children, ...item}) => [
    {...item, context, hasChildren: children.length > 0},
    ...flatten(children, context ? context + ' / ' + item.label : item.label),
  ]);
}

export function workspaceLinks(preset) {
  return [preset.home, ...flatten(preset.nodes)];
}

export function shortcutOptions(preset) {
  return flatten(preset.nodes).filter((link) => link.context && !link.hasChildren && link.id !== 'appearance');
}

export function sanitizeShortcuts(preset, value) {
  const allowed = new Set(shortcutOptions(preset).map((link) => link.id));
  const selected = Array.isArray(value) ? value : [];
  return [...new Set(selected.map((id) => typeof id === 'string' ? shortcutAliases[id] ?? id : id)
    .filter((id) => allowed.has(id)))].slice(0, shortcutLimit);
}

export function readShortcuts(storage, presetId, preset) {
  let saved;
  try {
    const local = storage.getItem(shortcutKey(presetId, preset));
    saved = JSON.parse(local ?? (preset.native ? storage.getItem(shortcutKey(presetId)) : null));
  } catch {
    // Older, corrupt or inaccessible storage uses the standard tree.
  }
  return sanitizeShortcuts(preset, saved);
}

export function shortcutStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function writeShortcuts(storage, presetId, preset, ids) {
  const value = JSON.stringify(sanitizeShortcuts(preset, ids));
  try {
    const key = shortcutKey(presetId, preset);
    storage.setItem(key, value);
    return storage.getItem(key) === value;
  } catch {
    return false;
  }
}

export function activeWorkspaceLink(preset, config, pins, pathname, search) {
  const pin = pins.find((item) => matchesExact(item.href, pathname, search));
  if (pin) return pin;
  // mile201 has no inbox tab, the address opens the history.
  if (preset.native && pathOf(pathname) === inboxTab.path) search = '';
  const links = workspaceLinks(preset);
  const activeId = resolveSidebarActive(links, config.area_navs, pathname, search)
    ?? config.workspace_route_aliases[pathOf(pathname)];
  return links.find((link) => link.id === activeId) ?? null;
}

// These native deep links have a rendered page but no entry in the short menu.
// Do not expose them as permanent destinations or select an unrelated parent.
const directPages = new Map([
  ['/agenten/blueprints', 'Rollen'],
  ['/skills', 'Skill-Zentrale'],
  ['/skills/mcp', 'MCP-Connections'],
  ['/memory', 'Langzeitgedächtnis'],
  ['/domains', 'Meine Domänen'],
  ['/artefakte', 'Artefakte & Exporte'],
  ['/inbox', 'Dateieingang'],
]);

export function currentPageLabel(host, active, renderedPath, pathname) {
  if (host !== 'mile201' || active || renderedPath !== pathname) return null;
  return directPages.get(pathname) ?? null;
}

function searchText(value) {
  return (value ?? '').normalize('NFKD').toLocaleLowerCase('de')
    .replace(/\p{M}/gu, '').replace(/ß/g, 'ss').trim();
}

export function searchWorkspace(entries, query) {
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return entries;
  const needle = terms.join(' ');
  return entries
    .map((entry) => {
      const title = searchText(entry.label);
      const searchable = searchText(`${entry.label} ${entry.keywords ?? ''} ${entry.context ?? ''} ${entry.href}`);
      const rank = terms.every((term) => searchable.includes(term))
        ? (title === needle ? 0 : title.startsWith(needle) ? 1 : title.includes(needle) ? 2 : 3)
        : Infinity;
      return {entry, rank};
    })
    .filter(({rank}) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank)
    .map(({entry}) => entry);
}

export function workspaceSearchEntries(config, presetId, pins, host, anonymizerAvailable = host === 'shared') {
  const preset = workspacePreset(config, presetId, host);
  const main = workspaceLinks(preset);
  const directIds = new Set([preset.home.id, ...preset.nodes.map((item) => item.id)]);
  const areas = preset.native ? [] : config.area_navs.flatMap((area) =>
    area.entries.filter((entry) => entry.href !== '/settings?tab=connections').map((entry) => ({...entry, context: area.label})));
  const extra = preset.native
    ? config.workspace_search_links.filter((entry) => entry.href === '/token-dashboard')
    : config.workspace_search_links;
  const alternate = Object.keys(config.presets).filter((id) => id !== presetId)
    .flatMap((id) => workspaceLinks(workspacePreset(config, id, host)));
  const entries = new Map();
  const sharedPins = host === 'shared' ? pins : [];
  for (const link of [...main.filter((item) => directIds.has(item.id)), ...main, ...sharedPins, ...areas, ...extra, ...alternate]) {
    if (!anonymizerAvailable && pathOf(link.href) === '/anonymizer') continue;
    const existing = entries.get(link.href);
    const keywords = [link.keywords, link.description].filter(Boolean).join(' ');
    if (existing) {
      if (existing.label !== link.label) existing.keywords += ' ' + link.label;
    } else {
      entries.set(link.href, {...link, label: link.search_label ?? link.label, keywords});
    }
  }
  return [...entries.values()];
}

export function initializeWorkspaceNavigation(config) {
  const sidebar = document.querySelector('#app-sidebar');
  const dialog = document.querySelector('#page-search');
  if (!sidebar || !dialog) return;
  const trigger = sidebar.querySelector('[data-page-search-open]');
  const input = dialog.querySelector('input');
  const resultList = dialog.querySelector('[role="listbox"]');
  const searchStatus = dialog.querySelector('[data-search-status]');
  const pinMenu = sidebar.querySelector('#domain-pins-menu');
  const pinSection = pinMenu.closest('.sidebar-domain-pins');
  const panel = sidebar.querySelector('.nav-preset');
  const home = panel.querySelector('[data-workspace-home]');
  const currentPage = panel.querySelector('[data-current-page]');
  const direct = panel.querySelector('[data-workspace-direct]');
  const root = panel.querySelector('[data-workspace-root]');
  const settings = panel.querySelector('[data-workspace-settings-tree]');
  const branches = new Map([...panel.querySelectorAll('[data-workspace-branch]')].map((element) => [
    element.dataset.workspaceBranch, {
      element,
      row: element.querySelector(':scope > .workspace-nav-row'),
      link: element.querySelector(':scope > .workspace-nav-row a'),
      toggle: element.querySelector(':scope > .workspace-nav-row button'),
      children: element.querySelector(':scope > [data-workspace-children]'),
    },
  ]));
  const currentPreset = () => document.documentElement.dataset.uiPreset === 'classic' ? 'classic' : 'standard';
  const currentHost = () => document.documentElement.dataset.workspaceHost;

  const groupKey = sidebar.dataset.openGroupsKey;
  function savedGroups() {
    try {
      const ids = JSON.parse(shortcutStorage()?.getItem(groupKey) ?? '[]');
      return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').map((id) => id === 'library' ? 'skills' : id) : []);
    } catch {
      return new Set();
    }
  }

  function setOpen(branch, open) {
    if (!branch?.toggle || branch.toggle.hidden) return;
    branch.toggle.setAttribute('aria-expanded', String(open));
    branch.children.hidden = !open;
  }

  for (const branch of branches.values()) {
    branch.toggle?.addEventListener('click', () => {
      const opening = branch.toggle.getAttribute('aria-expanded') === 'false';
      setOpen(branch, opening);
      if (document.documentElement.dataset.uiNavScope !== 'custom') return;
      const id = branch.toggle.dataset.workspaceToggle;
      const ids = savedGroups();
      if (opening) ids.add(id);
      else {
        ids.delete(id);
        branch.children.querySelectorAll('[data-workspace-toggle]').forEach((toggle) => ids.delete(toggle.dataset.workspaceToggle));
      }
      try {
        shortcutStorage()?.setItem(groupKey, JSON.stringify([...ids]));
      } catch {
        // The click still expands the branch for the current page.
      }
    });
  }

  function pinEntries(preset = workspacePreset(config, currentPreset(), currentHost())) {
    if (currentHost() !== 'shared' || preset.native || pinSection.hidden) return [];
    const links = workspaceLinks(preset);
    const seen = new Set();
    return [...pinMenu.querySelectorAll('a[href]')].flatMap((link) => {
      const href = link.getAttribute('href');
      const target = new URL(href, location.origin);
      const duplicate = seen.has(target.href) || links.some((item) => matchesExact(item.href, target.pathname, target.search));
      link.hidden = duplicate;
      seen.add(target.href);
      return duplicate ? [] : [{
        link, href, label: link.querySelector('.dropdown-item-title')?.textContent.trim() || link.textContent.trim(),
        context: 'Angepinnte Domänen',
      }];
    });
  }

  function mark(link, active) {
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  let previousActive;
  function refreshActiveNavigation(forceOpen = false) {
    const presetId = currentPreset();
    const preset = workspacePreset(config, presetId, currentHost());
    const pins = pinEntries(preset);
    const active = activeWorkspaceLink(preset, config, pins, location.pathname, location.search);
    const activeKey = [presetId, location.pathname, active?.id, active?.href].join('|');
    const openPath = forceOpen === true || previousActive !== activeKey;
    previousActive = activeKey;
    pinMenu.querySelectorAll('a[href]').forEach((link) => mark(link, active?.link === link));
    mark(home, active?.id === preset.home.id);
    const label = currentPageLabel(currentHost(), active, currentPage.dataset.currentPage, location.pathname);
    currentPage.hidden = !label;
    currentPage.querySelector('.nav-label').textContent = workspaceCopy(label ?? '');
    mark(currentPage, Boolean(label));
    for (const [linkId, branch] of branches) mark(branch.link, active?.id === linkId);
    for (const branch of branches.values()) {
      const containsCurrent = Boolean(branch.children?.querySelector('[aria-current="page"]'));
      branch.row.classList.toggle('workspace-current-within', containsCurrent);
      if (containsCurrent && openPath) setOpen(branch, true);
    }
  }

  // named: this host gives the entry its own name, so the general nav.* text does not fit.
  function setMenuLabel(link, text, named = false) {
    const label = link.querySelector('.nav-label');
    label.dataset.originalLabel = text;
    const locale = document.documentElement.lang;
    const value = named || locale === 'de' || locale === 'en' && workspaceEnglish() ? workspaceCopy(text)
      : window.bachI18n?.t('nav.' + link.dataset.navId, locale, workspaceCopy(text));
    if (value && label.textContent !== value) label.textContent = value;
  }

  let previousLayout;
  function refreshWorkspaceLayout() {
    const scope = document.documentElement.dataset.uiNavScope || 'compact';
    const host = currentHost();
    // Leave the short preview intact until the actual response arrives.
    if (!host && sidebar.hasAttribute('data-narrow-preview')) return;
    if (host) {
      sidebar.removeAttribute('data-narrow-preview');
      try {
        if (host === 'mile201' || host === 'signed-out') sessionStorage.setItem(narrowKey, '1');
        else sessionStorage.removeItem(narrowKey);
      } catch {
        // With storage blocked, use the static defaults on the next page.
      }
    }
    const selectedPreset = currentPreset();
    const preset = workspacePreset(config, selectedPreset, host);
    // A late shared-host response must not close a branch the user just opened.
    const layoutKey = [scope, preset.native, selectedPreset].join('|');
    const reset = previousLayout !== layoutKey;
    previousLayout = layoutKey;
    const expanded = scope === 'custom' ? savedGroups() : new Set();
    const hasExpanded = (item) => expanded.has(item.group) || item.children.some(hasExpanded);

    panel.dataset.uiPreset = selectedPreset;
    home.dataset.navId = preset.home.id;
    setMenuLabel(home, preset.home.label);
    const chosen = scope === 'custom' ? readShortcuts(shortcutStorage(), selectedPreset, preset) : [];
    const shortcuts = new Map(shortcutOptions(preset).map((item) => [item.id, item]));
    const visible = new Set(workspaceLinks(preset).map((item) => item.id));
    for (const [linkId, branch] of branches) branch.element.hidden = !visible.has(linkId);

    function place(source, target) {
      source.forEach((item, index) => {
        const branch = branches.get(item.id);
        if (target.children[index] !== branch.element) target.insertBefore(branch.element, target.children[index] ?? null);
        setMenuLabel(branch.link, item.label, Boolean(preset.native && config.native_links[item.id]?.label));
        // The static tree holds the target of the shared host.
        if (config.native_links[item.id]?.href) branch.link.setAttribute('href', item.href);
        if (item.description) branch.link.title = workspaceCopy(item.description);
        else branch.link.removeAttribute('title');
        if (!branch.children) return;
        branch.toggle.setAttribute('aria-label', pair('Unterseiten von {0}', 'Subpages of {0}', workspaceEnglish(), workspaceCopy(item.label)));
        const children = (item.children ?? []).filter((child) => !chosen.includes(child.id));
        const hasChildren = children.length > 0 || item.group === 'domains';
        const wasOpen = branch.toggle.getAttribute('aria-expanded') === 'true';
        branch.toggle.hidden = !hasChildren;
        branch.toggle.disabled = false;
        branch.children.hidden = !hasChildren;
        if (hasChildren) {
          place(children, branch.children);
          setOpen(branch, reset ? scope === 'all' || hasExpanded(item) : wasOpen);
        }
      });
    }

    place(preset.nodes.filter((item) => item.id !== 'settings'), root);
    place(preset.nodes.filter((item) => item.id === 'settings'), settings);
    place(chosen.map((id) => shortcuts.get(id)), direct);
    direct.hidden = !chosen.length;
    panel.dataset.workspaceScope = scope;

    const domainChildren = branches.get('other-domains')?.children;
    if (domainChildren && pinSection.parentElement !== domainChildren) domainChildren.append(pinSection);
    refreshActiveNavigation(reset);
  }

  let returnFocus;
  let activeIndex = -1;
  let results = [];
  function selectResult(index, scroll = false) {
    if (results[activeIndex]) results[activeIndex].setAttribute('aria-selected', 'false');
    activeIndex = index;
    const active = results[index];
    if (active) {
      active.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', active.id);
      if (scroll) active.scrollIntoView({block: 'nearest'});
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function renderSearch(preserveSelection = false) {
    // Background updates may reorder results between an arrow key and Enter.
    const selectedHref = preserveSelection ? results[activeIndex]?.getAttribute('href') : null;
    const previousScroll = resultList.scrollTop;
    const available = document.documentElement.dataset.anonymizer === 'available';
    const entries = workspaceSearchEntries(config, currentPreset(), pinEntries(), currentHost(), available);
    const matches = searchWorkspace(workspaceEnglish() ? entries.map(entry => ({
      ...entry, label: workspaceCopy(entry.label), context: workspaceCopy(entry.context),
      keywords: [entry.keywords, entry.label, workspaceCopy(entry.description)].filter(Boolean).join(' '),
    })) : entries, input.value);
    const list = document.createDocumentFragment();
    results = matches.map((entry, index) => {
      const link = document.createElement('a');
      link.id = 'workspace-search-result-' + index;
      link.setAttribute('role', 'option');
      link.setAttribute('aria-selected', 'false');
      link.setAttribute('href', entry.href);
      link.tabIndex = -1;
      if (entry.target === '_blank') {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      const label = document.createElement('span');
      label.textContent = entry.label;
      link.append(label);
      if (entry.context) {
        const context = document.createElement('small');
        context.textContent = entry.context;
        link.append(context);
      }
      list.append(link);
      return link;
    });
    resultList.replaceChildren(list);
    resultList.hidden = results.length === 0;
    input.setAttribute('aria-expanded', String(results.length > 0));
    const en = workspaceEnglish();
    searchStatus.textContent = results.length === 0 ? pair('Keine passenden Seiten.', 'No matching pages.', en)
      : results.length === 1 ? pair('1 Seite gefunden.', '1 page found.', en)
      : pair('{0} Seiten gefunden.', '{0} pages found.', en, results.length);
    searchStatus.classList.toggle('workspace-visually-hidden', results.length > 0);
    activeIndex = -1;
    const retained = selectedHref ? results.findIndex((link) => link.getAttribute('href') === selectedHref) : -1;
    resultList.scrollTop = retained >= 0 ? previousScroll : 0;
    selectResult(retained >= 0 ? retained : (results.length ? 0 : -1), retained >= 0);
  }

  function openSearch() {
    if (dialog.open) return;
    returnFocus = document.activeElement;
    input.value = '';
    renderSearch();
    dialog.showModal();
    input.focus();
  }

  trigger.disabled = false;
  trigger.addEventListener('click', () => {
    // WebKit can leave focus on the document when a button is clicked.
    // Give the native dialog a concrete element to restore on close.
    trigger.focus({preventScroll: true});
    openSearch();
  });
  dialog.addEventListener('close', () => {
    // close is queued. A new keyboard target may already own focus by then.
    if (!dialog.open && document.activeElement === document.body && returnFocus instanceof HTMLElement && returnFocus.isConnected) {
      returnFocus.focus({preventScroll: true});
    }
  });
  dialog.addEventListener('keydown', (event) => {
    // A closing dialog can still be the target of the next key in WebKit.
    if (!dialog.open || event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  resultList.addEventListener('click', (event) => {
    if (event.target.closest('a[href]')) dialog.close();
  });
  input.addEventListener('input', () => renderSearch());
  input.addEventListener('keydown', (event) => {
    if (!dialog.open || event.isComposing || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      selectResult((activeIndex + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length, true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = results[activeIndex];
      if (selected?.getClientRects().length) selected.click();
    }
  });

  document.addEventListener('keydown', (event) => {
    const editable = event.target instanceof Element &&
      event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
    if (event.defaultPrevented || event.isComposing || editable || document.querySelector('dialog[open]') || event.altKey || event.shiftKey) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    }
  });
  document.addEventListener('bach:workspace-host-ready', () => {
    refreshWorkspaceLayout();
    if (dialog.open) renderSearch(true);
  });
  window.addEventListener('bach-locale-change', () => {
    refreshWorkspaceLayout();
    if (dialog.open) renderSearch(true);
  });
  window.addEventListener('bach-ui-nav-scope-change', refreshWorkspaceLayout);
  window.addEventListener('bach-ui-preset-change', () => {
    refreshWorkspaceLayout();
    if (dialog.open) renderSearch(true);
  });
  window.addEventListener('bach-ui-shortcuts-change', refreshWorkspaceLayout);
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.startsWith('bach-ui-shortcuts-v1:')) refreshWorkspaceLayout();
  });
  window.addEventListener('popstate', refreshActiveNavigation);
  window.addEventListener('pageshow', refreshActiveNavigation);
  window.navigation?.addEventListener('currententrychange', refreshActiveNavigation);
  document.addEventListener('bach:nav-refresh', refreshActiveNavigation);
  new MutationObserver(() => {
    refreshActiveNavigation();
    if (dialog.open) renderSearch(true);
  }).observe(pinMenu, {childList: true, subtree: true});
  refreshWorkspaceLayout();
}
