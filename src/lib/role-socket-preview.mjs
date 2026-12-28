/* Catalogue metadata is untrusted: create only static elements and literal text. */
import {pair, workspaceCopy, workspaceEnglish, writeCopy} from './workspace-copy.mjs';

import {consistentModule, installedSkills} from './installed-roles.mjs';
import {getWorkspace} from './workspace-host.mjs';
import {offersPublicSkills, publicSkillCards, readPublicSkills} from './public-skills.mjs';

const PAGE_SIZE = 12;
const isSkillRole = t => t?.source === 'skill_frontmatter_role';
const isModuleRole = (template) => template?.source === 'module_manifest_role' || isSkillRole(template);
const text = (value, fallback = '') => typeof value === 'string' && value ? value : fallback;

function own(object, key) {
  return object && typeof object === 'object' && !Array.isArray(object)
    && Object.hasOwn(object, key) ? object[key] : undefined;
}

function element(document, tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}

function detail(document, sharedOnly = false) {
  const node = element(document, 'div');
  if (sharedOnly) node.setAttribute('data-shared-only', '');
  Object.assign(node.style, {marginTop: '0.25rem', color: 'var(--text-muted)'});
  return node;
}

// Module roles = catalogue entries that come from a module manifest. No list, no number.
export function countModuleRoles(catalogue) {
  const templates = catalogue?.templates;
  if (!Array.isArray(templates)) return null;
  return templates.filter(template => template?.source === 'module_manifest_role').length;
}

function identityKey(template) {
  if (typeof template?.module_id !== 'string' || !template.module_id.trim()
      || typeof template?.role_id !== 'string' || !template.role_id.trim()) return null;
  return JSON.stringify([template.module_id, template.role_id]);
}

function analyzeModuleRoles(templates, allowShared) {
  const roles = (Array.isArray(templates) ? templates : []).filter(isModuleRole);
  const counts = new Map();
  const verified = installedSkills(templates);
  for (const role of roles) {
    const key = identityKey(role);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  let ambiguous = 0, incomplete = 0;
  const issues = new Map();
  for (const role of roles) {
    const key = identityKey(role);
    const issue = key && counts.get(key) > 1 ? 'ambiguous'
      : (!key || typeof role.prompt !== 'string' || !role.prompt.trim()) ? 'incomplete'
      : !(isSkillRole(role) ? verified.has(role) : consistentModule(role, allowShared)) ? 'unverified'
        : (typeof role.prompt_text !== 'string' || !role.prompt_text.trim()) ? 'prompt_unavailable' : null;
    if (issue) {
      issues.set(role, issue);
      if (issue === 'ambiguous') ambiguous++;
      else incomplete++;
    }
  }
  return {issues, ambiguous, incomplete};
}

export function renderRoleSocketPreview(document, container, catalogue, provider, {modulesOnly = false, skillsOnly = false, query = '', limit = PAGE_SIZE, allowShared = true} = {}) {
  const sockets = catalogue?.role_socket_catalog?.provider_sockets;
  const moduleRoles = analyzeModuleRoles(catalogue?.templates, allowShared);
  const displayId = template => {
    if (template.id) return text(template.id);
    // Previous single-role templates still have the exact versioned source coordinates.
    if (!template.source_revision || moduleRoles.issues.has(template) || template.source !== 'module_manifest_role') return '';
    return template.module_id + ':' + template.role_id;
  };
  const normalizedQuery = typeof query === 'string' ? query.trim().toLocaleLowerCase('de') : '';
  const templates = (Array.isArray(catalogue?.templates) ? catalogue.templates : [])
    .filter(template => template && typeof template === 'object' && !Array.isArray(template))
    .filter(template => !modulesOnly || template.source === 'module_manifest_role')
    .filter(template => !skillsOnly || isSkillRole(template))
    .filter(template => !normalizedQuery || [template.label, template.role_id, template.module_id, displayId(template),
      template.skill_id, template.component_id, template.semantic_route, template.prompt, template.tier, template.socket_id]
      .filter(Boolean).join(' ').toLocaleLowerCase('de').includes(normalizedQuery));
  const cards = [];
  for (const template of templates.slice(0, limit)) {
    const socketId = text(template.socket_id, 'domain_specialist');
    const supported = !Array.isArray(template.providers) || template.providers.includes(provider);
    const model = supported ? own(own(own(sockets, socketId), 'providers'), provider) : undefined;
    const card = element(document, 'div');
    Object.assign(card.style, {padding: '0.65rem', border: '1px solid var(--border)',
      borderRadius: '8px', background: 'var(--bg-dark)'});
    const heading = element(document, 'div');
    Object.assign(heading.style, {display: 'flex', justifyContent: 'space-between', gap: '0.4rem'});
    const title = element(document, 'strong', text(template.label, text(template.role_id, 'Rolle')));
    const moduleId = text(template.module_id);
    const source = isSkillRole(template) ? 'Skill · ' + text(template.skill_id, '?')
      : isModuleRole(template)
      ? workspaceCopy('Modulrolle') + (moduleId ? ': ' + moduleId : '')
      : template.source === 'ocean_role_socket_catalog'
        ? workspaceCopy('mile201-Rollenkatalog')
        : text(template.tier, workspaceCopy('Rolle'));
    const badge = element(document, 'span', source);
    badge.className = 'studio-state';
    heading.append(title, badge);

    const route = detail(document, true);
    const promptReference = text(template.prompt);
    if (isModuleRole(template)) {
      route.append('Prompt-Datei: ', element(document, 'code', promptReference));
      if (text(template.semantic_route)) {
        route.append(' · Umbrella: ', element(document, 'code', template.semantic_route));
      }
    } else {
      route.append(text(template.semantic_route) ? 'Umbrella: ' : 'Prompt: ',
        element(document, 'code', text(template.semantic_route, promptReference || 'SKILL.md')));
    }
    const binding = detail(document, true);
    binding.append(workspaceCopy('Modell-Profil') + ' ', element(document, 'code', socketId), ' → ',
      element(document, 'strong', text(model, workspaceCopy('Keine Modellbindung'))));
    const identity = isModuleRole(template) ? displayId(template) : '';
    card.append(heading);
    if (identity) {
      const identifier = element(document, 'code', identity);
      identifier.dir = 'ltr';
      identifier.style.overflowWrap = 'anywhere';
      card.append(identifier);
    }
    card.append(route, binding);
    const roleIssue = moduleRoles.issues.get(template);
    if (roleIssue) {
      const notice = detail(document);
      notice.textContent = roleIssue === 'unverified'
        ? pair('Nicht auswählbar. Die Rollenquelle ist nicht bestätigt.', 'Unavailable. The role source is unconfirmed.')
        : workspaceCopy(roleIssue === 'ambiguous'
        ? 'Nicht auswählbar: Diese Modulrolle ist im Katalog doppelt vorhanden.'
        : roleIssue === 'prompt_unavailable'
          ? 'Nicht auswählbar: Der Inhalt der referenzierten Prompt-Datei fehlt oder ist leer.'
          : 'Nicht auswählbar: Für diese Modulrolle fehlen Modulkennung, Rollenkennung oder Prompt-Referenz.');
      card.append(notice);
    } else if (isModuleRole(template)) {
      const choose = element(document, 'button', workspaceCopy('Als Entwurf verwenden'));
      choose.type = 'button';
      choose.className = 'btn';
      if (identity) choose.setAttribute('aria-label', choose.textContent + ' · ' + identity);
      choose.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('ocean-module-role-select', {detail: {
          module_id: template.module_id, role_id: template.role_id,
          ...(isSkillRole(template) ? {source: template.source} : {}),
          ...(template.source_revision != null ? {source_revision: template.source_revision} : {}),
          label: text(template.label, template.role_id), prompt_text: template.prompt_text,
        }}));
      });
      card.append(choose);
    }
    cards.push(card);
  }
  if (!cards.length && normalizedQuery) {
    const empty = element(document, 'p', workspaceCopy('Keine passenden mile201-Rollen für diesen Suchbegriff.'));
    Object.assign(empty.style, {color: 'var(--text-muted)', fontSize: '0.8rem', margin: '0.25rem 0'});
    cards.push(empty);
  }
  container.replaceChildren(...cards);
  return templates.length;
}

export async function mountRoleSocketPreview(document, fetcher = globalThis.fetch) {
  const container = document.getElementById('ocean-role-socket-list');
  const select = document.getElementById('ocean-socket-provider-select');
  if (!container || !select) return;
  const source = document.getElementById('ocean-role-source-select');
  const search = document.getElementById('ocean-role-search');
  const status = document.getElementById('ocean-role-socket-status');
  const more = document.getElementById('ocean-role-show-more');
  let catalogue = null;
  let limit = PAGE_SIZE;
  // Public entries never enter the installed template list or its draft handler.
  const label = document.getElementById('ocean-role-filter');
  const help = document.getElementById('ocean-public-info');
  let activeRequest = null;
  let publicData = null;
  let offered = false;
  let native = false;
  const hasHostFilters = Boolean(label && source && search && more && help && status);
  let allowShared = !hasHostFilters;
  let libraryError = '';
  function labelFilters() {
    if (!native) return;
    const heading = document.getElementById('ocean-role-native-title');
    if (heading) heading.textContent = pair('Rollen und Skills', 'Roles and skills');
    label.querySelector('span').textContent = pair('Quelle', 'Source');
    source.options[0].textContent = pair('Alle Rollen', 'All roles');
    source.options[1].textContent = pair('Modulrollen', 'Module roles');
    source.options[2].textContent = pair('Installierte Skillrollen', 'Installed skill roles');
    source.options[3].textContent = pair('Öffentlicher Skill-Katalog', 'Public skill catalog');
    search.placeholder = pair('Name, Kennung oder Suchbegriff', 'Name, ID or keyword');
    help.textContent = pair('Der Katalog zeigt öffentliche Einträge. Die Suche installiert nichts und erteilt keine Rechte.',
      'This catalog lists public entries. Searching does not install skills or grant permissions.');
  }
  async function changeSource() {
    limit = PAGE_SIZE;
    activeRequest?.abort();
    activeRequest = null;
    publicData = null;
    if (!native || source.value !== 'catalog' || !offered) {
      render();
      return;
    }
    const request = new AbortController();
    activeRequest = request;
    render();
    const timeout = setTimeout(() => request.abort(), 12000);
    try {
      const data = await readPublicSkills(request.signal);
      if (activeRequest === request && !request.signal.aborted) publicData = data;
    } catch { /* The failure state keeps existing roles available separately. */ }
    finally {
      clearTimeout(timeout);
      if (activeRequest === request) {
        activeRequest = null;
        render();
      }
    }
  }
  function showPublic() {
    container.replaceChildren();
    more.hidden = true;
    if (!publicData) {
      status.dataset.catalogStatus = activeRequest ? 'loading' : 'unavailable';
      status.textContent = activeRequest
        ? pair('Katalog wird geprüft …', 'Checking catalog…')
        : pair('Katalog derzeit nicht verfügbar. Wähle eine andere Quelle oder versuche es erneut.',
          'Catalog unavailable. Select another source or try again.');
      return;
    }
    const templates = [...installedSkills(catalogue?.templates)];
    const {total, message} = publicSkillCards(document, container, publicData, templates, search.value, limit);
    status.dataset.catalogStatus = 'ready';
    status.textContent = message;
    more.hidden = total <= limit;
  }
  const render = () => {
    if (native) {
      help.hidden = source.value !== 'catalog';
      if (!help.hidden) return showPublic();
      delete status.dataset.catalogStatus;
      if (!catalogue) {
        more.hidden = true;
        container.replaceChildren();
        if (libraryError) writeCopy(status, libraryError);
        else status.textContent = pair('Rollen werden geladen …', 'Loading roles…');
      }
    }
    if (!catalogue) return;
    const moduleRoles = analyzeModuleRoles(catalogue.templates, allowShared);
    const total = renderRoleSocketPreview(document, container, catalogue, select.value, {
      allowShared,
      modulesOnly: source?.value === 'module',
      skillsOnly: native && source?.value === 'skill',
      query: search?.value || '',
      limit,
    });
    if (status) {
      const shown = Math.min(total, limit);
      const shownText = total === 0
        ? '0 passende Rollen im Katalog.'
        : `${shown} von ${total} Rollen angezeigt`;
      const issueText = moduleRoles.ambiguous || moduleRoles.incomplete
        ? ' ' + pair('Nicht auswählbar im Gesamtkatalog: {0} doppelte und {1} unvollständige Modulrollen.',
          'Not available in the whole catalog: {0} duplicate and {1} incomplete module roles.',
          workspaceEnglish(), moduleRoles.ambiguous, moduleRoles.incomplete)
        : '';
      status.textContent = workspaceCopy(shownText) + issueText;
    }
    if (more) more.hidden = total <= limit;
  };
  const count = document.getElementById('ocean-module-role-count');
  if (count) count.textContent = '';
  container.replaceChildren();
  if (more) more.hidden = true;
  select.addEventListener('change', render);
  globalThis.window?.addEventListener?.('bach-locale-change', render);
  document.addEventListener?.('bach:workspace-host-ready', render);
  source?.addEventListener('change', () => {
    if (native) {
      const current = new URL(location.href);
      if (current.searchParams.get('tab') === 'roles') {
        if (source.value) current.searchParams.set('source', source.value);
        else current.searchParams.delete('source');
        history.replaceState(history.state, '', current.pathname + current.search + current.hash);
      }
    }
    void changeSource();
  });
  search?.addEventListener('input', () => {
    limit = PAGE_SIZE;
    render();
  });
  more?.addEventListener('click', () => {
    const firstNewIndex = limit;
    limit += PAGE_SIZE;
    render();
    const firstNewRole = container.children[firstNewIndex];
    if (firstNewRole) {
      firstNewRole.tabIndex = -1;
      firstNewRole.focus();
    }
  });
  if (hasHostFilters) {
    getWorkspace().then(({host, capabilities}) => {
      if (host !== 'mile201') {
        allowShared = host === 'shared' || host === 'unknown';
        render();
        return;
      }
      native = true;
      offered = offersPublicSkills(capabilities?.endpoints);
      source.append(new Option('', 'skill'), new Option('', 'catalog'));
      labelFilters();
      const params = new URLSearchParams(location.search);
      const requested = params.getAll('source');
      if (params.get('tab') === 'roles' && requested.length === 1) {
        const mode = requested[0] === 'discover' ? (offered ? 'catalog' : 'skill') : requested[0];
        if (['catalog', 'skill', 'module'].includes(mode)) source.value = mode;
      }
      window.addEventListener('bach-locale-change', labelFilters);
      void changeSource();
    });
  }
  const failed = message => {
    libraryError = message;
    if (status && !(native && source.value === 'catalog')) writeCopy(status, message);
  };
  try {
    const response = await fetcher('/api/agenten/library');
    if (response.ok) {
      const payload = await response.json();
      const roles = countModuleRoles(payload);
      if (roles === null || ['ok', 'success'].some(key => Object.hasOwn(payload, key) && payload[key] !== true)) {
        failed('Rollenkatalog nicht bestätigt: Rollenliste fehlt oder ist ungültig.');
        return;
      }
      catalogue = payload;
      if (count) count.textContent = roles + ' ';
      render();
    } else if (status) {
      failed(`Rollenkatalog nicht bestätigt (HTTP ${response.status}).`);
    }
  } catch {
    failed('Rollenkatalog derzeit nicht erreichbar.');
  }
}
