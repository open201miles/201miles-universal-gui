import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderRoleSocketPreview } from '../src/lib/role-socket-preview.mjs';
import { workspaceLinks, workspacePreset } from '../src/lib/workspace-navigation.mjs';
import { refreshMaintenanceStatus } from '../src/scripts/maintenance-page.mjs';

const nav = JSON.parse(readFileSync(new URL('../src/config/nav_config.json', import.meta.url), 'utf8'));
const domainStudio = readFileSync(new URL('../src/scripts/domain-studio.mjs', import.meta.url), 'utf8');
const memoryPage = readFileSync(new URL('../src/pages/memory.astro', import.meta.url), 'utf8');
const runningPage = readFileSync(new URL('../src/pages/agenten/running.astro', import.meta.url), 'utf8');
const helpPage = readFileSync(new URL('../src/pages/help.astro', import.meta.url), 'utf8');
const toolsPage = readFileSync(new URL('../src/pages/tools.astro', import.meta.url), 'utf8');
const headerPage = readFileSync(new URL('../src/components/Header.astro', import.meta.url), 'utf8');
const maintenancePage = readFileSync(new URL('../src/pages/maintenance.astro', import.meta.url), 'utf8');
const maintenanceScript = readFileSync(new URL('../src/scripts/maintenance-page.mjs', import.meta.url), 'utf8');

test('domain-studio imports createDomainIconElement from domain-pins', () => {
  assert.match(domainStudio, /import\s*\{[^}]*\bcreateDomainIconElement\b[^}]*\}\s*from\s*'\.\.\/lib\/domain-pins\.mjs'/);
  assert.match(domainStudio, /createDomainIconElement\(domain\.id/);
});

test('Agenten groups Skills and Software without duplicate /skills links or missing icons', () => {
  for (const id of Object.keys(nav.presets)) {
    const links = workspaceLinks(workspacePreset(nav, id));
    const hrefs = links.map((link) => link.href);
    assert.equal(new Set(hrefs).size, hrefs.length, id);
    assert.equal(links.find((item) => item.href === '/skills').context, 'Agenten');
    assert.equal(links.find((item) => item.href === '/tools').context, 'Agenten / Skills & Software');
  }
  assert.doesNotMatch(toolsPage, /href="\/anonymizer"/);

  // Sidebar icons come from nav_config.json (Tabler names, checked against icons.mjs in icon-system.test.mjs).
  const navIcons = new Map();
  const collect = (item) => { navIcons.set(item.id, item.icon); item.children?.forEach(collect); };
  for (const preset of Object.values(nav.presets)) { collect(preset.home); preset.sections.forEach((section) => section.items.forEach(collect)); }
  for (const id of ['notes', 'installation-updates', 'overview']) {
    assert.ok(navIcons.get(id), `missing line icon for ${id}`);
  }
  assert.doesNotMatch(headerPage, /LINE_ICON_SVGS|lineIconSvg/);
  assert.match(headerPage, /bach-ui-nav-open-groups/);
});

test('memory owns Long-Term Memory while operational Skill Keeper stays under Skills', () => {
  const skillKeeper = readFileSync(new URL('../src/components/SkillKeeper.astro', import.meta.url), 'utf8');
  const skillsPage = readFileSync(new URL('../src/pages/skills.astro', import.meta.url), 'utf8');
  assert.match(runningPage, /href="\/memory"/);
  assert.match(memoryPage, /href="\/help\?tab=architecture#kognitives-system-memory"/);
  assert.doesNotMatch(memoryPage, /href="\/agenten\/running"|href="\/governance\/hooks"/);
  assert.doesNotMatch(helpPage, /href="\/governance#hooks-guards"/);
  assert.doesNotMatch(memoryPage, /0\.71% Belegt|Messung: Nominal|0 Loops erkannt/);
  assert.doesNotMatch(memoryPage, /Agenten-Fabrik:|hermes-status-badge|api\/memory\/(?:working|sessions)/);
  assert.match(memoryPage, /chip-sys-status/);
  assert.match(skillKeeper, /hermes-status-badge/);
  assert.match(skillsPage, /<SkillKeeper \/>/);
});

test('role-socket-preview filters roles by query without HTML injection', () => {
  const nodes = [];
  const doc = {
    createElement(tag) {
      const node = {
        tag,
        textContent: '',
        className: '',
        style: {},
        children: [],
        append(...items) { this.children.push(...items); },
        setAttribute() {},
        replaceChildren(...items) { this.children = [...items]; },
      };
      nodes.push(node);
      return node;
    },
  };
  const container = doc.createElement('div');
  const catalogue = {
    role_socket_catalog: { provider_sockets: { domain_specialist: { providers: { ollama: 'local-x' } } } },
    templates: [
      { role_id: 'dev', label: 'Entwickler', tier: 'core', socket_id: 'domain_specialist', semantic_route: 'coding-debugging-umbrella' },
      { role_id: 'fin', label: 'Finanzprüfer', source: 'module_manifest_role', module_id: 'fin-mod', socket_id: 'domain_specialist' },
    ],
  };
  assert.equal(renderRoleSocketPreview(doc, container, catalogue, 'ollama', { query: 'finanz' }), 1);
  assert.equal(container.children.length, 1);
  assert.equal(renderRoleSocketPreview(doc, container, catalogue, 'ollama', { query: 'nicht-vorhanden' }), 0);
  assert.equal(container.children.length, 1);
  assert.match(container.children[0].textContent, /Keine passenden mile201-Rollen/);
});

test('maintenance page wires live backend readers safely without unsafe HTML sinks', async () => {
  assert.match(maintenancePage, /import '\.\.\/scripts\/maintenance-page\.mjs'/);
  assert.doesNotMatch(maintenanceScript, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\balert\(/);

  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, { id, textContent: '', dataset: {} });
    return elements.get(id);
  };
  const doc = { getElementById: (id) => get(id) };
  const fetcher = async (url) => {
    const map = {
      '/api/wartung/status': { backup: { backup_count: 2, last_backup: '2026-11-26T20:14:23' } },
      '/api/daemon/status': { running: true, pid: 79528, identity: 'verified', stats: { active_jobs: 4, runs_today: 2 }, last_runs: [{ name: 'DB Backup', result: 'success' }] },
      '/api/governance/locks': { availability: 'available', count: 0, source: 'lock_scan_cache', scanned_at: '2026-11-26T19:15:35+00:00' },
      '/api/memory/cognitive-state': { langzeit_gedaechtnis: { facts: { count: 42 }, lessons: { count: 131 }, working: { count: 5 }, sessions: { count: 9 } } },
    };
    return { ok: true, status: 200, async json() { return map[url]; } };
  };

  const result = await refreshMaintenanceStatus(doc, fetcher);
  assert.equal(result.okCount, 4);
  assert.match(get('maint-kpi-daemon').textContent, /79528/);
  assert.equal(get('maint-kpi-backup').textContent, '2 Backups');
  assert.equal(get('maint-kpi-locks').textContent, '0 aktiv');
  assert.match(get('maint-db-detail').textContent, /42 Fakten/);
  assert.equal(get('maint-db-badge').textContent, 'Gedächtnisquelle erreichbar');
  assert.equal(get('maint-kpi-sources').textContent, '4 / 4 erreichbar');
});

test('maintenance page does not count unavailable DB or lock payloads as confirmed (T-20261201-580385549)', async () => {
  const makeDoc = () => {
    const elements = new Map();
    const get = (id) => {
      if (!elements.has(id)) elements.set(id, { id, textContent: '', dataset: {} });
      return elements.get(id);
    };
    return { doc: { getElementById: (id) => get(id) }, get };
  };

  // Case 1: DB unavailable HTTP 200 + locks unavailable HTTP 200
  {
    const { doc, get } = makeDoc();
    const fetcher = async (url) => {
      const map = {
        '/api/wartung/status': { backup: { backup_count: 0, last_backup: null } },
        '/api/daemon/status': { running: true, pid: 100, stats: { active_jobs: 0, runs_today: 0 } },
        '/api/governance/locks': { availability: 'unavailable', count: null, error: 'lock_cache_missing' },
        '/api/memory/cognitive-state': {
          availability: 'unavailable',
          error: 'bach_memory_unavailable',
          langzeit_gedaechtnis: { facts: { count: null }, lessons: { count: null } },
        },
      };
      return { ok: true, status: 200, async json() { return map[url]; } };
    };
    const res = await refreshMaintenanceStatus(doc, fetcher);
    assert.equal(res.okCount, 2);
    assert.equal(get('maint-db-badge').dataset.tone, 'err');
    assert.equal(get('maint-db-badge').textContent, 'Nicht verfügbar');
    assert.equal(get('maint-locks-badge').dataset.tone, 'warn');
    assert.equal(get('maint-kpi-locks').textContent, 'Unbekannt');
    assert.equal(get('maint-kpi-sources').textContent, '2 / 4 erreichbar');
  }

  // Case 2: Valid measured zeros count as confirmed 4/4
  {
    const { doc, get } = makeDoc();
    const fetcher = async (url) => {
      const map = {
        '/api/wartung/status': { backup: { backup_count: 0 } },
        '/api/daemon/status': { running: false, stats: { active_jobs: 0, runs_today: 0 } },
        '/api/governance/locks': { availability: 'available', count: 0, source: 'lock_scan_cache', scanned_at: '2026-12-01T00:00:00Z' },
        '/api/memory/cognitive-state': {
          availability: 'available',
          langzeit_gedaechtnis: { facts: { count: 0 }, lessons: { count: 0 }, working: { count: 0 }, sessions: { count: 0 } },
        },
      };
      return { ok: true, status: 200, async json() { return map[url]; } };
    };
    const res = await refreshMaintenanceStatus(doc, fetcher);
    assert.equal(res.okCount, 4);
    assert.equal(get('maint-db-badge').dataset.tone, 'ok');
    assert.equal(get('maint-locks-badge').textContent, '0 Sperren');
    assert.equal(get('maint-kpi-sources').textContent, '4 / 4 erreichbar');
  }

  // Case 3: Inconsistent available status with null count or device 401
  {
    const { doc, get } = makeDoc();
    const fetcher = async (url) => {
      if (url === '/api/memory/cognitive-state') return { ok: false, status: 401, async json() { return {}; } };
      const map = {
        '/api/wartung/status': { backup: { backup_count: 1 } },
        '/api/daemon/status': { running: true, pid: 1 },
        '/api/governance/locks': { availability: 'available', count: null },
      };
      return { ok: true, status: 200, async json() { return map[url]; } };
    };
    const res = await refreshMaintenanceStatus(doc, fetcher);
    assert.equal(res.okCount, 2);
    assert.equal(get('maint-kpi-locks').textContent, 'Unbekannt');
  }
});

test('domain-studio clears installed/running KPIs and hides orphan pins when catalog source is unavailable (T-20261201-650140523)', () => {
  const src = readFileSync(new URL('../src/scripts/domain-studio.mjs', import.meta.url), 'utf8');
  assert.match(src, /sourceAvailable=data\?\.source_available===true/);
  assert.match(src, /if\(snapshot&&sourceAvailable\)/);
  assert.match(src, /stat-count-installed'\)\.textContent=sourceAvailable&&data\.installed_count!=null/);
  assert.match(src, /stat-count-running'\)\.textContent=sourceAvailable&&data\.running_count!=null/);
  assert.match(src, /catch\(error\)\{inventory=\[\];sourceAvailable=false;[^}]*stat-count-installed'\)\.textContent='\?'[^}]*stat-count-running'\)\.textContent='\?'/);
});
