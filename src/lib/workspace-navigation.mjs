import { matchesExact, resolveSidebarActive } from './area-nav.mjs';

export const shortcutLimit = 4;
const shortcutKey = (presetId, preset) => 'bach-ui-shortcuts-v1:' + presetId + (preset?.nativeLinks ? ':mile201' : '');

export function sectionLinks(preset) {
  const links = preset.sections.flatMap((section) => section.items.flatMap((item) =>
    (item.children ?? [item]).map((link) => ({
      ...link,
      context: item.children ? `${section.label} / ${item.label}` : section.label,
    })),
  ));
  if (!preset.nativeLinks) return links;
  return links.filter((link) => Object.hasOwn(preset.nativeLinks, link.id))
    .map((link) => ({...link, ...preset.nativeLinks[link.id]}));
}

export function workspaceSettings(config) {
  return sectionLinks(config.presets.standard).find((link) => link.id === 'settings');
}

export function workspaceLinks(preset, settings) {
  return [preset.home, ...sectionLinks(preset).filter((link) => link.id !== settings.id), settings];
}

export function workspacePreset(config, presetId, host) {
  const preset = config.presets[presetId];
  return host === 'mile201' && preset.native_compact_order
    ? {...preset, nativeLinks: config.native_links, compact_order: preset.native_compact_order}
    : preset;
}

export function shortcutOptions(preset, settings) {
  return sectionLinks(preset).filter((link) => link.id !== settings.id);
}

export function sanitizeShortcuts(preset, settings, value) {
  const allowed = new Set(shortcutOptions(preset, settings).map((link) => link.id));
  const selected = Array.isArray(value) ? value : preset.compact_order;
  return [...new Set(selected.filter((id) => allowed.has(id)))].slice(0, shortcutLimit);
}

export function readShortcuts(storage, presetId, preset, settings) {
  let saved;
  try {
    // Inherit compatible legacy choices, but keep both profiles on a host change.
    const local = storage.getItem(shortcutKey(presetId, preset));
    saved = JSON.parse(local ?? (preset.nativeLinks ? storage.getItem(shortcutKey(presetId)) : null));
  } catch {
    // Older, corrupt or inaccessible storage uses the preset defaults.
  }
  return sanitizeShortcuts(preset, settings, saved);
}

export function shortcutStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    // The accessor itself can throw when storage is disabled.
    return null;
  }
}

export function writeShortcuts(storage, presetId, preset, settings, ids) {
  const value = JSON.stringify(sanitizeShortcuts(preset, settings, ids));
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
  const links = workspaceLinks(preset, workspaceSettings(config));
  const activeId = resolveSidebarActive(links, config.area_navs, pathname, search);
  return links.find((link) => link.id === activeId) ?? null;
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

export function workspaceSearchEntries(config, presetId, pins, host) {
  const settings = workspaceSettings(config);
  const preset = workspacePreset(config, presetId, host);
  const directIds = new Set([preset.home.id, ...preset.compact_order]);
  const homeAndSections = (source) => workspaceLinks(source, settings).map((link) => ({
    ...link, label: link.compact_label ?? link.label, keywords: [link.label, link.description].filter(Boolean).join(' '),
  }));
  const main = homeAndSections(preset);
  const preferred = [...main.filter((link) => directIds.has(link.id)), settings, ...main, ...pins];
  const alternate = Object.entries(config.presets)
    .filter(([id]) => id !== presetId)
    .flatMap(([id]) => homeAndSections(workspacePreset(config, id, host)));
  const areas = config.area_navs.flatMap((area) => area.entries.map((entry) => ({...entry, context: area.label})));
  const entries = new Map();
  const extra = preset.nativeLinks
    ? config.workspace_search_links.filter((link) => link.href === '/settings?tab=appearance')
    : [...areas, ...config.workspace_search_links];
  for (const link of [...preferred, ...alternate, ...extra]) {
    const existing = entries.get(link.href);
    if (existing) {
      if (existing.label !== link.label) existing.keywords = [existing.keywords, link.label].filter(Boolean).join(' ');
    } else {
      entries.set(link.href, {...link});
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
  const settingsLink = sidebar.querySelector('[data-workspace-settings]');
  const pinMenu = sidebar.querySelector('#domain-pins-menu');
  const settings = workspaceSettings(config);
  const panels = [...sidebar.querySelectorAll('.nav-preset')].map((panel) => {
    const id = panel.dataset.uiPreset;
    const entries = [...panel.querySelectorAll('[data-nav-section] [data-nav-id]')].map((link) => {
      const origin = document.createComment(link.dataset.navId);
      link.before(origin);
      return {link, origin};
    });
    return {
      id, panel, entries,
      direct: panel.querySelector('[data-workspace-direct]'),
      more: panel.querySelector('[data-workspace-more]'),
    };
  });

  // Only deliberate changes in Custom should affect saved groups. The group of
  // the current page can also be opened automatically by refreshActiveNavigation.
  const groupKey = sidebar.dataset.openGroupsKey;
  function savedGroups() {
    try {
      const ids = JSON.parse(localStorage.getItem(groupKey) || '[]');
      return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  }
  for (const group of sidebar.querySelectorAll('[data-nav-group]')) {
    group.querySelector('summary').addEventListener('click', (event) => {
      // The summary's default action takes place after the click.
      setTimeout(() => {
        if (event.defaultPrevented || renderedScope !== 'custom' || group.closest('.nav-preset').hidden) return;
        const ids = savedGroups();
        if (group.open) ids.add(group.dataset.navGroup);
        else ids.delete(group.dataset.navGroup);
        try {
          localStorage.setItem(groupKey, JSON.stringify([...ids]));
        } catch {
          // Storage may be disabled. The open group still works on this page.
        }
      }, 0);
    });
  }

  function currentPreset() {
    return document.documentElement.dataset.uiPreset === 'classic' ? 'classic' : 'standard';
  }

  function pinEntries() {
    return [...pinMenu.querySelectorAll('a[href]')].map((link) => ({
      link,
      href: link.getAttribute('href'),
      label: link.querySelector('.dropdown-item-title')?.textContent.trim() || link.textContent.trim(),
      context: 'Angepinnte Domänen',
    }));
  }

  function mark(link, active) {
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  function refreshActiveNavigation() {
    const pins = pinEntries();
    const presetId = currentPreset();
    const preset = workspacePreset(config, presetId, document.documentElement.dataset.workspaceHost);
    const active = activeWorkspaceLink(preset, config, pins, location.pathname, location.search);
    mark(settingsLink, active?.id === settings.id);
    pins.forEach((pin) => mark(pin.link, active === pin));
    for (const {id, panel, more} of panels) {
      for (const link of panel.querySelectorAll('[data-nav-id]')) {
        mark(link, id === presetId && link.dataset.navId === active?.id);
      }
      for (const group of panel.querySelectorAll('[data-nav-group]')) {
        const selected = Boolean(group.querySelector('[aria-current="page"]'));
        group.classList.toggle('active', selected);
        if (selected) group.open = true;
      }
      const current = more.querySelector('[aria-current="page"] .nav-label');
      more.classList.toggle('active', Boolean(current));
      more.querySelector('[data-workspace-current]').textContent = current?.textContent || '';
    }
  }

  function setGermanLabel(link, text) {
    const label = link.querySelector('.nav-label');
    label.dataset.originalLabel = text;
    if (document.documentElement.lang === 'de') label.textContent = text;
  }

  let renderedScope;
  function refreshWorkspaceLayout() {
    const scope = document.documentElement.dataset.uiNavScope || 'compact';
    const modeChanged = renderedScope !== scope;
    const expanded = modeChanged && scope === 'custom' ? savedGroups() : null;
    for (const {id, panel, entries, direct, more} of panels) {
      const preset = workspacePreset(config, id, document.documentElement.dataset.workspaceHost);
      const selected = scope === 'all' ? [] : scope === 'custom'
        ? readShortcuts(shortcutStorage(), id, preset, settings) : preset.compact_order;
      const titleById = new Map(shortcutOptions(preset, settings).map((link) => [link.id, link]));
      for (const {link, origin} of entries) {
        const item = titleById.get(link.dataset.navId);
        link.hidden = !item;
        if (item) {
          link.setAttribute('href', item.href);
          if (item.description) link.title = item.description;
        }
        if (selected.includes(link.dataset.navId)) continue;
        if (link.previousSibling !== origin) origin.after(link);
        if (item) setGermanLabel(link, item.label);
      }
      selected.forEach((linkId, index) => {
        const entry = entries.find(({link}) => link.dataset.navId === linkId);
        if (!entry) return;
        const {link} = entry;
        if (direct.children[index] !== link) direct.insertBefore(link, direct.children[index] ?? null);
        const title = titleById.get(linkId);
        setGermanLabel(link, title.compact_label ?? title.label);
      });
      more.classList.toggle('workspace-more-all', scope === 'all');
      more.open = scope === 'all' || (!modeChanged && more.open);
      for (const group of more.querySelectorAll('[data-nav-group]')) {
        group.hidden = !group.querySelector('[data-nav-id]:not([hidden])');
        if (modeChanged) group.open = scope === 'all' || Boolean(expanded?.has(group.dataset.navGroup));
      }
      for (const section of more.querySelectorAll('[data-nav-section]')) {
        section.hidden = !section.querySelector('[data-nav-id]:not([hidden])');
      }
      panel.dataset.workspaceScope = scope;
    }
    renderedScope = scope;
    refreshActiveNavigation();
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
    const matches = searchWorkspace(workspaceSearchEntries(config, currentPreset(), pinEntries(), document.documentElement.dataset.workspaceHost), input.value);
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
    searchStatus.textContent = results.length === 0 ? 'Keine passenden Seiten.' :
      results.length === 1 ? '1 Seite gefunden.' : `${results.length} Seiten gefunden.`;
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

  trigger.hidden = false;
  if (/Mac|iPhone|iPad/.test(navigator.platform)) trigger.querySelector('kbd').textContent = '⌘ K';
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
      results[activeIndex].click();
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
  window.addEventListener('bach-locale-change', refreshActiveNavigation);
  window.addEventListener('bach-ui-nav-scope-change', refreshWorkspaceLayout);
  window.addEventListener('bach-ui-preset-change', refreshActiveNavigation);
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
