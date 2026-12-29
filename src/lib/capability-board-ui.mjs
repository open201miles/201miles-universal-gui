import {INVENTORIES, SKILL_ID, loadSkill, saveSkill, requestJson, parseSkillInventory, confirmSkillReplacement, describeSourceError} from './capability-board-client.mjs';
import {createSymbol,mountSymbolPicker,withSkillSymbol} from './ticket-symbol.mjs';
import {SKILLS_TAB_CHANGE, skillsTabForHash} from './skills-tabs.mjs';
import {isSkillLibraryAccessDenied, SKILL_ACCESS_REVOKED} from './catalog-skill-reader.mjs';

import {catalogMatches, publicationLabel, safePublicationUrl} from './software-catalog.mjs';
import {plugCableElement} from './plugin-plug-ui.mjs';
import {plugSummaryText} from './plugin-plug-state.mjs';
import {prependIcon} from './icons.mjs';
import {mcpMigration} from './mcp-aliases.mjs';

export function isLegacyBachMcp(item) {
  return mcpMigration(item) !== null;
}

export function filterMcpStandardItems(items, requestedComponentId = '') {
  return items.filter(item => !isLegacyBachMcp(item) || item?.id === requestedComponentId);
}

const SKILL_SOURCE_LABELS = new Map([
  ['factory', 'Skill-Katalog'],
  ['local_override', 'Lokale Skill-Fassung'],
  ['ocean_workspace', 'mile201-Arbeitsbereich'],
]);

const LEGACY_SKILL_SOURCE_LABELS = new Map([
  ['bach', 'mile200'],
  ['bach-core', 'mile200'],
  ['ocean', 'mile201 .SKILLS'],
]);
const LEGACY_CATALOG_SOURCE = /^(?:studio|mac[ -]studio(?:\/skills)?)$/;
const SHARED_SKILLS_PATH = /(?:^|\/)onedrive\/\.topics\/\.ai\/\.skills(?:\/|$)/i;

export function formatSkillOrigin(item) {
  const reported = SKILL_SOURCE_LABELS.get(item?.source_kind);
  if (reported) return reported;

  for (const value of [item?.origin, item?.source_system, item?.system, item?.source]) {
    if (typeof value !== 'string') continue;
    const source = value.trim().toLowerCase();
    const label = LEGACY_SKILL_SOURCE_LABELS.get(source);
    if (label) return label;
    if (LEGACY_CATALOG_SOURCE.test(source)) return 'Skill-Katalog';
  }

  const path = typeof item?.path === 'string' ? item.path.replaceAll('\\', '/').trim() : '';
  if (!path.split('/').includes('..') && SHARED_SKILLS_PATH.test(path)) return 'mile201 .SKILLS';
  return 'Herkunft unbekannt';
}

const board = typeof document !== 'undefined' ? document.getElementById('capability-board') : null;
if (board) document.addEventListener('bach:page-connected', () => {
  const kind = board.dataset.board;
  const symbolUrls=JSON.parse(board.dataset.ticketSymbols);
  const byId = id => document.getElementById(id);
  const requestedComponentId = new URLSearchParams(window.location.search).get('component_id');
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = String(text);
    if (className) element.className = className;
    return element;
  };
  const button = (title, action, className = 'btn') => {
    const element = node('button', title, className);
    element.type = 'button'; element.addEventListener('click', action);
    return element;
  };
  const badge = text => node('span', text, 'badge');
  const mcpLabel = (key, fallback) => {
    const label = node('span', window.bachI18n?.t(key, document.documentElement.lang, fallback) ?? fallback);
    label.dataset.i18n = key;
    return label;
  };
  const flag = value => value === true ? mcpLabel('mcp.enabled', 'Aktivierung eingestellt')
    : value === false ? mcpLabel('mcp.disabled', 'Deaktivierung eingestellt')
    : mcpLabel('mcp.unspecified', 'Aktivierung nicht erfasst');
  let items = [], inventoryGeneration = 0, fetchedAt = new Date();
  let skillsLoaded = false;
  let inventoryRequest = null;
  const skillsPanel = kind === 'skills' ? byId('skills-panel') : null;
  const inventory = kind === 'skills' ? byId('skill-inventory') : null;
  const inSkillsPanel = () => !skillsPanel || skillsTabForHash(window.location.hash) === 'anleitungen';

  function renderItems() {
    if (kind === 'skills' && !skillsLoaded) {
      byId('board-items').replaceChildren();
      byId('board-count').textContent = 'Bestand unbekannt';
      return;
    }
    const query = byId('board-search').value.trim().toLocaleLowerCase('de');
    const category = byId('board-category')?.value || '';
    const langFilter = byId('board-lang-filter')?.value || 'grouped';
    const listItems = kind === 'mcp' ? filterMcpStandardItems(items, requestedComponentId) : items;
    let visible = listItems.filter(item => (!category || item.category === category)
      && [item.name, item.id, item.description, item.consumer].some(value => typeof value === 'string' && value.toLocaleLowerCase('de').includes(query)));
    if (kind === 'skills' && langFilter === 'grouped') {
      const langVariantsByBase = new Map();
      for (const it of visible) {
        const match = String(it.id || '').match(/^(.*?)[._-](en|es|ja|ru|zh)$/i);
        if (match) {
          const base = match[1];
          const list = langVariantsByBase.get(base) || ['de'];
          list.push(match[2].toLowerCase());
          langVariantsByBase.set(base, [...new Set(list)]);
        }
      }
      visible = visible.filter(it => {
        const match = String(it.id || '').match(/^(.*?)[._-](en|es|ja|ru|zh)$/i);
        return !match || !items.some(baseIt => baseIt.id === match[1]);
      }).map(it => ({...it, _groupedLangs: langVariantsByBase.get(it.id) || (Array.isArray(it.languages) && it.languages.length ? it.languages : ['de', 'en'])}));
    } else if (kind === 'skills' && (langFilter === 'de' || langFilter === 'en')) {
      visible = visible.filter(it => {
        const isTranslated = /[._-](en|es|ja|ru|zh)$/i.test(String(it.id || ''));
        return langFilter === 'en' ? isTranslated || String(it.language || '').toLowerCase() === 'en' : !isTranslated;
      });
    }
    if (kind === 'mcp') {
      visible = [...visible].sort((a, b) => {
        const aIsCc = /controlcenter/i.test(`${a.id || ''} ${a.name || ''}`) ? -1 : 0;
        const bIsCc = /controlcenter/i.test(`${b.id || ''} ${b.name || ''}`) ? -1 : 0;
        return aIsCc - bIsCc;
      });
    }
    byId('board-items').replaceChildren();
    byId('board-count').textContent = visible.length + ' / ' + listItems.length + ' Einträge';
    for (const item of visible) {
      const isControlCenterMcp = kind === 'mcp' && /controlcenter/i.test(`${item.id || ''} ${item.name || ''}`);
      const migration = kind === 'mcp' ? mcpMigration(item) : null;
      const card = node('article', null, 'capability-card' + (isControlCenterMcp ? ' mcp-primary-card' : ''));
      card.dataset.id = item.id;
      const headRow = node('div', null, 'card-head-row');
      const title=node('h3',item.name||item.id);title.prepend(createSymbol(document,item.symbol,symbolUrls,
        {skills:'wissen',plugins:'topics_ai',mcp:'scripts',software:'topics_software',ocean:'topics_ai'}[kind]));
      headRow.append(title);
      card.append(headRow, node('p', item.description || 'Keine Beschreibung in der Quelle.'));
      const meta = node('div', null, 'card-meta');
      if (kind !== 'mcp') meta.append(badge(item.version || 'Ohne Versionsnummer'));
      if (kind === 'skills') {
        meta.append(badge(item.category || 'Allgemein'));
        meta.append(node('span', formatSkillOrigin(item), 'badge badge-origin'));
        if (item._groupedLangs?.length) meta.append(prependIcon(badge(item._groupedLangs.join(', ')), 'world', {size: 12}));
        card.append(meta, node('p', item.id, 'card-caption'), button('Anleitung bearbeiten', () => openSkill(item.id), 'btn card-action'));
      } else {
        if (item.consumer) meta.append(badge(item.consumer));
        if (isControlCenterMcp) meta.append(prependIcon(badge('Bündelt alle MCP-Werkzeuge'), 'star', {size: 12}));
        if (migration) {
          const warning = badge(null);
          warning.classList.add('mcp-legacy-badge');
          warning.append(mcpLabel('mcp.legacy', 'Veralteter mile200-Servername'));
          meta.append(prependIcon(warning, 'alert-triangle', {size: 12}));
        }
        card.append(meta);
        let plug = null; // appended after the source details, so the plug always sits at the bottom of the tile
        if (kind === 'plugins') {
          card.append(node('p', item.code_present ? 'Plugin-Dateien vorhanden' : 'Installationsverweis ohne erreichbare Dateien'));
          plug = plugCableElement(item, fetchedAt);
        } else if (kind === 'mcp') {
          const configuration = node('p');
          configuration.append(mcpLabel('mcp.configured', 'Im Client konfiguriert'), ' · ' + item.transport);
          card.append(configuration);
          // A conflicting ID and name cannot select a single package.
          if (migration) {
            const hint = node('p', null, 'card-caption');
            if (migration.packageName) {
              hint.dir = 'ltr';
              hint.textContent = migration.alias + ' → ' + migration.packageName;
            } else {
              hint.append(mcpLabel('mcp.conflict', 'Name und Kennung passen nicht zusammen. Prüfe den Server im Client.'));
            }
            card.append(hint);
          }
          if (item.command_name || item.hostname) card.append(node('p', item.command_name || item.hostname, 'card-caption'));
          const setting = node('p', null, 'card-caption');
          setting.append(flag(item.enabled_in_client));
          card.append(setting);
        } else if (kind === 'software') {
          if (item.category) meta.append(badge(item.category));
          card.append(node('p', 'Im Anwendungskatalog erfasst'));
          card.append(node('p', item.installed === true ? 'Installation bestätigt' : 'Installation nicht erfasst', 'card-caption'));
          for (const publication of item.publications || []) {
            const url = safePublicationUrl(publication.url);
            const label = publicationLabel(publication);
            if (url) {
              const link = node('a', label, 'card-caption');
              link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
              card.append(link);
            } else card.append(node('p', label, 'card-caption'));
          }
        } else card.append(node('p', 'Modul- oder Repository-Quellen vorhanden'));
        const detail = node('details'), summary = node('summary', 'Quelle');
        detail.append(summary, node('p', item.path || item.source || 'Quelle nicht angegeben'));
        card.append(detail);
        if (plug) card.append(plug);
      }
      byId('board-items').append(card);
    }
    if (!visible.length) {
      const emptyMsg = kind === 'skills'
        ? (listItems.length ? 'Keine passenden Einträge.' : 'Die Skill-Bibliothek enthält keine Einträge.')
        : (query || category ? 'Keine passenden Einträge.' : 'In den erreichbaren Quellen sind keine Einträge vorhanden.');
      byId('board-items').append(node('p', emptyMsg));
    }
  }

  function focusRequestedComponent() {
    if (!inSkillsPanel() || !requestedComponentId || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(requestedComponentId)) return;
    const cards = [...byId('board-items').querySelectorAll('.capability-card')];
    const card = cards.find(element => element.dataset.id === requestedComponentId);
    if (!card) {
      byId('board-status').textContent = 'Der verknüpfte Eintrag wurde in diesem Bestand nicht gefunden.';
      return;
    }
    card.dataset.targeted = 'true';
    card.tabIndex = -1;
    card.setAttribute('aria-label', 'Verknüpfte Komponente');
    requestAnimationFrame(() => {
      // A late response must not interrupt typing or keyboard navigation.
      const active = document.activeElement;
      if (!card.isConnected || !inSkillsPanel() ||
          (active && active !== document.body && active !== document.documentElement)) return;
      card.scrollIntoView({block: 'center', behavior: 'smooth'});
      card.focus({preventScroll: true});
    });
  }

  async function refresh() {
    if (!inSkillsPanel()) return;
    inventoryRequest?.abort();
    const request = new AbortController();
    inventoryRequest = request;
    const generation = ++inventoryGeneration;
    byId('board-status').textContent = 'Host-Quellen werden gelesen …';
    byId('board-refresh').disabled = true;
    try {
      const data = await requestJson(INVENTORIES[kind], {signal: request.signal, cache: 'no-store'});
      if (generation !== inventoryGeneration) return;
      if (!catalogMatches(kind, data)) throw new Error(kind === 'plugins'
        ? 'Die Antwort ist kein Plugin-Inventar (erwartet: Schema bach.capability-inventory.v1, Art plugins).'
        : 'Der Anwendungskatalog und die mile201-Quellen sind noch nicht getrennt angebunden.');
      const rows = kind === 'skills' ? parseSkillInventory(data) : data.items;
      if (!Array.isArray(rows)) throw new Error('Die Quelle liefert keinen Eintragskatalog.');
      items = rows;
      fetchedAt = new Date();
      if (kind === 'skills') {
        skillsLoaded = true;
        const select = byId('board-category'), previous = select.value;
        select.replaceChildren(new Option('Alle Kategorien', ''));
        for (const category of [...new Set(items.map(item => item.category).filter(Boolean))].sort()) select.add(new Option(category, category));
        if ([...select.options].some(option => option.value === previous)) select.value = previous;
      }
      const notes = [];
      if (kind === 'plugins') notes.push(plugSummaryText(items) + '. Die Anzeige zeigt die Einstellungen von Claude und Codex. Ob das Plugin gerade läuft, ist unbekannt. Änderungen nimmst du im jeweiligen Client vor.');
      if (kind === 'mcp') notes.push('Die Verbindungen werden von den jeweiligen Clients verwaltet. Eine laufende MCP-Sitzung ist hier nicht nachgewiesen.');
      if (kind === 'software') notes.push('Anwendungen aus dem Software-Register. Veröffentlichungsangaben sind der Registerstand; Installationen und Store-Verfügbarkeit sind nicht geprüft.');
      if (kind === 'ocean') notes.push('Die Liste zeigt Modul- und Repository-Quellen auf diesem Host. Eine Installation oder ein laufender Dienst ist damit nicht nachgewiesen.');
      if (data.truncated) notes.push('Die Lesegrenze wurde erreicht; die Liste ist unvollständig.');
      if (data.errors?.length) notes.push(data.errors.length + ' Quelle(n) konnten nicht gelesen werden.');
      if (data.sources?.length && data.sources.every(source => !source.available)) notes.push('Keine konfigurierte Quelle ist erreichbar.');
      byId('board-status').textContent = notes.join(' ') || 'Aktuelle SKILL.md-Dateien geladen.';
      const sources = byId('board-sources');
      if (sources) {
        sources.replaceChildren();
        for (const source of data.sources || []) sources.append(node('p', (source.available ? 'Erreichbar: ' : 'Nicht erreichbar: ') + source.path));
        for (const error of data.errors || []) sources.append(node('p', 'Nicht lesbar: ' + error.source + ' (' + error.reason + ')'));
      }
      renderItems();
      focusRequestedComponent();
    } catch (error) {
      if (generation !== inventoryGeneration || (kind === 'skills' && revokeSkillAccess(error))) return;
      if (kind === 'skills') skillsLoaded = false;
      items = []; renderItems();
      const statusPrefix = kind === 'skills'
        ? 'Skill-Bibliothek konnte nicht geladen werden. '
        : 'Quelle nicht geladen: ';
      byId('board-status').textContent = statusPrefix + describeSourceError(error);
    } finally {
      if (generation === inventoryGeneration) {
        inventoryRequest = null;
        byId('board-refresh').disabled = false;
      }
    }
  }

  const editor = byId('skill-editor');
  let currentSource = null, editorBusy = false, editorGeneration = 0, originalContent = '', selectedHistory = '';
  function revokeSkillAccess(error) {
    if (!inventory || !isSkillLibraryAccessDenied(error)) return false;
    document.dispatchEvent(new Event(SKILL_ACCESS_REVOKED));
    return true;
  }
  function ignoreEditorError(error, generation) {
    return generation !== editorGeneration || revokeSkillAccess(error);
  }
  function clearSkillEditorAccess() {
    ++inventoryGeneration;
    inventoryRequest?.abort();
    inventoryRequest = null;
    items = [];
    skillsLoaded = false;
    byId('board-search').value = '';
    byId('board-category').replaceChildren(new Option('Alle Kategorien', ''));
    byId('board-refresh').disabled = false;
    renderItems();
    byId('board-status').textContent = 'Kein Zugriff auf die Anleitungen. Prüfe deine Geräteanmeldung und aktualisiere den Bestand.';
    ++editorGeneration;
    currentSource = null;
    originalContent = selectedHistory = '';
    if (editor.open) editor.close();
    byId('skill-resume').hidden = true;
    byId('skill-editor-title').textContent = 'Skill bearbeiten';
    byId('skill-id').value = '';
    byId('skill-content').value = '';
    byId('skill-source-info').replaceChildren();
    byId('skill-history').replaceChildren(new Option('Aktuelle Fassung', ''));
    byId('skill-symbols').replaceChildren();
    byId('skill-editor-status').textContent = '';
    busy(false);
  }
  function hasEditorChanges() {
    return byId('skill-content').value !== originalContent
      || currentSource?.source_version === '0' && byId('skill-id').value !== currentSource.id;
  }
  function replaceSuspendedEditor() {
    if (!inSkillsPanel() || editorBusy) return false;
    const resume = byId('skill-resume');
    if (!resume.hidden && hasEditorChanges() && !window.confirm('Bisherigen Entwurf verwerfen?')) return false;
    resume.hidden = true;
    return true;
  }
  function busy(value) {
    editorBusy = value;
    for (const id of ['skill-content', 'skill-id', 'skill-history', 'skill-reload', 'skill-close']) byId(id).disabled = value;
    byId('skill-id').readOnly = currentSource?.source_version !== '0';
    byId('skill-history').disabled = value || !currentSource || currentSource.source_version === '0';
    byId('skill-reload').disabled = value || !currentSource || currentSource.source_version === '0';
    byId('skill-save').disabled = value || !currentSource;
    for(const button of byId('skill-symbols').querySelectorAll('button'))button.disabled=value||!currentSource;
  }
  function drawSkillSymbols(source=currentSource) {
    mountSymbolPicker(byId('skill-symbols'),source?.symbol,symbolUrls,value=>{
      if(editorBusy||!currentSource)return;
      try {
        byId('skill-content').value=withSkillSymbol(byId('skill-content').value,value);
        drawSkillSymbols({symbol:value});
      } catch(error) {byId('skill-editor-status').textContent=error.message;}
    },'wissen');
  }
  function describeSource() {
    const info = byId('skill-source-info');
    info.replaceChildren();
    if (currentSource?.source_version === '0') {
      info.textContent = 'Neue lokale Anleitung. Eine bestehende Kennung wird nicht überschrieben.';
      return;
    }
    if (!currentSource) {
      info.textContent = 'Aktuelle Quelle wird geladen …';
      return;
    }
    info.append(node('span', currentSource.version || 'Ohne Versionsnummer'));
    if (currentSource.source_version) {
      const hashDetails = node('details', null, 'skill-hash-details');
      hashDetails.append(node('summary', 'Technische Details'), node('p', 'Quelle (SHA-256): ' + currentSource.source_version, 'skill-hash-value'));
      info.append(hashDetails);
    }
  }
  async function loadHistory(generation) {
    const select = byId('skill-history');
    selectedHistory = '';
    select.replaceChildren(new Option('Aktuelle Fassung', ''));
    if (!currentSource || currentSource.source_version === '0') return;
    const history = await requestJson('/api/capabilities/skills/' + encodeURIComponent(currentSource.id) + '/history');
    if (generation !== editorGeneration) return;
    if (!Array.isArray(history.versions)) throw new Error('Die Historie liefert keine Fassungen.');
    for (const entry of history.versions) select.add(new Option((entry.version || 'Ohne Versionsnummer') + ' · ' + entry.source_version.slice(0, 12), entry.source_version));
    if (history.truncated) byId('skill-editor-status').textContent = 'Die Historie ist wegen der Lesegrenze unvollständig.';
  }
  async function openSkill(id) {
    if (!replaceSuspendedEditor()) return;
    const generation = ++editorGeneration;
    currentSource = null; originalContent = '';
    byId('skill-editor-title').textContent = 'Skill bearbeiten'; byId('skill-id').value = id;
    byId('skill-content').value = ''; byId('skill-history').replaceChildren(new Option('Aktuelle Fassung', ''));
    byId('skill-editor-status').textContent = ''; describeSource(); busy(true); editor.showModal();
    try {
      const source = await loadSkill(id);
      if (generation !== editorGeneration) return;
      currentSource = source; originalContent = source.content; byId('skill-content').value = source.content; describeSource();drawSkillSymbols();
      try { await loadHistory(generation); }
      catch (error) {
        if (!ignoreEditorError(error, generation)) byId('skill-editor-status').textContent = 'Aktuelle Fassung geladen. Historie nicht lesbar: ' + error.message;
      }
    } catch (error) {
      if (!ignoreEditorError(error, generation)) byId('skill-editor-status').textContent = 'Bearbeitung nicht freigegeben: ' + error.message;
    }
    finally { if (generation === editorGeneration) busy(false); }
  }
  function closeEditor() {
    if (editorBusy) return;
    if (hasEditorChanges() && !window.confirm('Ungespeicherte Änderungen verwerfen?')) return;
    ++editorGeneration; editor.close();
  }
  byId('skill-close').addEventListener('click', closeEditor);
  editor.addEventListener('cancel', event => { event.preventDefault(); closeEditor(); });
  byId('skill-create')?.addEventListener('click', () => {
    if (!replaceSuspendedEditor()) return;
    ++editorGeneration; currentSource = {id:'',source_version:'0'};
    selectedHistory = '';
    originalContent = '---\nname: neuer-skill\ndescription: Aufgabe und Einsatz der Anleitung\nversion: 1.0.0\n---\n\n# Neuer Skill\n\n## Vorgehen\n\n1. Beschreibe die Arbeitsschritte.\n';
    byId('skill-editor-title').textContent = 'Neuer Skill'; byId('skill-id').value = '';
    byId('skill-content').value = originalContent; byId('skill-editor-status').textContent = '';
    byId('skill-history').replaceChildren(new Option('Aktuelle Fassung', ''));
    describeSource();drawSkillSymbols(); busy(false); editor.showModal(); byId('skill-id').focus();
  });
  byId('skill-reload').addEventListener('click', async () => {
    if (!currentSource || editorBusy) return;
    if (hasEditorChanges() && !window.confirm('Aktuelle Fassung laden und ungespeicherte Änderungen verwerfen?')) return;
    const generation = ++editorGeneration;
    busy(true);
    try {
      const source = await loadSkill(currentSource.id);
      if (generation !== editorGeneration) return;
      currentSource = source;
      originalContent = source.content;
      byId('skill-content').value = originalContent; describeSource();drawSkillSymbols(); await loadHistory(generation);
      if (generation === editorGeneration) byId('skill-editor-status').textContent = 'Aktuelle Fassung geladen.';
    } catch (error) {
      if (!ignoreEditorError(error, generation)) byId('skill-editor-status').textContent = error.message;
    } finally { if (generation === editorGeneration) busy(false); }
  });
  byId('skill-history').addEventListener('change', async () => {
    if (!currentSource || editorBusy) return;
    const revision = byId('skill-history').value;
    if (!confirmSkillReplacement(byId('skill-content').value, originalContent, message => window.confirm(message))) {
      byId('skill-history').value = selectedHistory;
      return;
    }
    const generation = ++editorGeneration;
    busy(true);
    try {
      const source = revision ? await requestJson('/api/capabilities/skills/' + encodeURIComponent(currentSource.id) + '/history/' + encodeURIComponent(revision)) : currentSource;
      if (generation !== editorGeneration) return;
      if (typeof source.content !== 'string' || (revision && source.source_version !== revision)) throw new Error('Historische Quelle konnte nicht bestätigt werden.');
      byId('skill-content').value = source.content;
      drawSkillSymbols(source);
      selectedHistory = revision;
      byId('skill-editor-status').textContent = revision ? 'Frühere Fassung als Vorlage geladen. Speichern erzeugt die neue aktuelle Fassung.' : 'Geladene aktuelle Fassung wieder eingesetzt.';
    } catch (error) {
      if (!ignoreEditorError(error, generation)) {
        byId('skill-history').value = selectedHistory;
        byId('skill-editor-status').textContent = error.message;
      }
    } finally { if (generation === editorGeneration) busy(false); }
  });
  byId('skill-save').addEventListener('click', async () => {
    if (!currentSource || editorBusy || !inSkillsPanel()) return;
    const id = byId('skill-id').value.trim();
    if (!SKILL_ID.test(id)) { byId('skill-editor-status').textContent = 'Eine gültige Kennung ist erforderlich.'; return; }
    const generation = ++editorGeneration;
    busy(true); byId('skill-editor-status').textContent = 'Quelle wird gespeichert und erneut gelesen …';
    try {
      const source = await saveSkill({...currentSource,id}, byId('skill-content').value);
      if (generation !== editorGeneration) return;
      currentSource = source;
      originalContent = currentSource.content; describeSource();drawSkillSymbols();
      byId('skill-editor-title').textContent = 'Skill bearbeiten';
      byId('skill-editor-status').textContent = 'Gespeicherte aktuelle Fassung bestätigt.';
      try { await loadHistory(generation); }
      catch (error) {
        if (ignoreEditorError(error, generation)) return;
        byId('skill-editor-status').textContent += ' Historie nicht geladen: ' + error.message;
      }
      if (generation === editorGeneration) await refresh();
    } catch (error) {
      if (!ignoreEditorError(error, generation)) byId('skill-editor-status').textContent = error.message;
    } finally { if (generation === editorGeneration) busy(false); }
  });

  const recipeDialog = byId('recipe-editor');
  byId('recipe-close').addEventListener('click', () => recipeDialog.close());
  function showRecipe(book) {
    byId('recipe-title').textContent = book.title || book.id;
    byId('recipe-description').textContent = 'Anleitungsvorlage · ' + (book.description || '') + ' Der Laufzeitstatus ist nicht geprüft.';
    const content = byId('recipe-content'); content.replaceChildren();
    const tools = book.pages?.page_2_tools?.tools || [];
    const toolSection = node('section'); toolSection.append(node('h3', 'Werkzeuge'));
    for (const tool of tools) toolSection.append(node('p', tool.name + (tool.description ? ': ' + tool.description : '')));
    content.append(toolSection, node('h3', 'Rezepte'));
    for (const recipe of book.recipes || book.pages?.page_3_recipes?.recipes || []) {
      const article = node('article'), status = node('p', '', 'copy-status');
      article.append(node('h4', recipe.title), node('pre', recipe.prompt || ''));
      article.append(button('Rezept kopieren', async () => {
        try { await navigator.clipboard.writeText(recipe.prompt || ''); status.textContent = 'Kopiert.'; }
        catch { status.textContent = 'Zwischenablage nicht erreichbar. Text bitte auswählen und kopieren.'; }
      }), status); content.append(article);
    }
    const governance = book.pages?.page_4_governance || {};
    content.append(node('h3', 'Einsatzhinweise'));
    content.append(node('p', governance.mode_note || governance.mode_restrictions || governance.safety_note || 'Die tatsächlichen Werkzeuge und Rechte werden vom jeweiligen Client bestimmt.'));
    recipeDialog.showModal();
  }
  async function loadRecipes() {
    try {
      const data = await requestJson('/api/capabilities/mcp/cookbooks');
      if (!Array.isArray(data.cookbooks)) throw new Error('Keine Rezeptbibliothek in der Antwort.');
      byId('recipe-books').replaceChildren();
      for (const book of data.cookbooks) {
        const entry = button('', () => showRecipe(book), 'recipe-book');
        entry.append(node('small', 'MCP · Anleitungsvorlage'), node('strong', book.title || book.id), node('small', book.description || ''), node('span', 'Rezepte ansehen →'));
        byId('recipe-books').append(entry);
      }
      byId('recipe-status').textContent = data.cookbooks.length + ' Rezeptbücher. Die Anleitungen führen keine Werkzeuge aus.';
    } catch (error) { byId('recipe-status').textContent = 'Rezeptbibliothek nicht geladen: ' + error.message; }
  }
  byId('board-search').addEventListener('input', renderItems);
  byId('board-category')?.addEventListener('change', renderItems);
  byId('board-lang-filter')?.addEventListener('change', renderItems);
  byId('board-refresh').addEventListener('click', refresh);
  if (inventory) {
    const resume = byId('skill-resume');
    resume.addEventListener('click', () => {
      if (!inSkillsPanel()) return;
      editor.showModal();
      resume.hidden = true;
      byId('skill-content').focus();
    });
    function syncInventory() {
      if (!inSkillsPanel()) {
        if (inventoryRequest) {
          ++inventoryGeneration;
          inventoryRequest.abort();
          inventoryRequest = null;
          byId('board-refresh').disabled = false;
        }
        if (editor.open) {
          editor.close();
          resume.hidden = false;
        }
        return;
      }
      if (requestedComponentId || ['#skill-inventory', '#board-items'].includes(location.hash)) inventory.open = true;
      if (inventory.open && !skillsLoaded && !inventoryRequest) void refresh();
    }
    document.addEventListener(SKILL_ACCESS_REVOKED, clearSkillEditorAccess);
    inventory.addEventListener('toggle', syncInventory);
    document.addEventListener(SKILLS_TAB_CHANGE, syncInventory);
    window.addEventListener('hashchange', syncInventory);
    syncInventory();
  } else {
    refresh();
    if (kind === 'mcp') loadRecipes();
  }
}, {once: true});
