import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedDist} from './fixtures/shared-dist.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const legacyIds = ['bach-codecommander', 'bach-filecommander', 'bach-servercommander', 'bach-homebase'];
const replacements = {
  'bach-codecommander': 'ellmos-codecommander-mcp',
  'bach-filecommander': 'ellmos-filecommander-mcp',
  'bach-servercommander': 'ellmos-servercommander-mcp',
  'bach-homebase': 'ellmos-homebase-mcp',
};
const currentIds = [
  'ellmos-codecommander-mcp',
  'ellmos-filecommander-mcp',
  'ellmos-homebase-mcp',
  'ellmos-servercommander-mcp',
  'bach-codecommander-next',
];
const items = [
  ...legacyIds.map(id => ({id, name: id, description: 'Historischer Alias', path: `/legacy/${id}`, transport: 'stdio', enabled_in_client: true})),
  ...currentIds.map(id => ({id, name: id, description: 'Aktueller MCP-Eintrag', path: `/current/${id}`, transport: 'stdio', enabled_in_client: true})),
];
const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'};

let browser, browserFailure = 'Playwright-Browser nicht verfügbar', server, baseUrl;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    const executablePath = process.env.A12_BROWSER_EXECUTABLE;
    browser = await chromium.launch({headless: true, ...(executablePath ? {executablePath} : {})});
  } catch (error) {
    browserFailure = error.message;
    return;
  }

  const dist = await sharedDist(root);
  server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const directory = resolve(dist);
    const relative = pathname === '/' ? '/index.html' : pathname;
    const target = resolve(directory, '.' + relative);
    if (target !== directory && !target.startsWith(directory + sep)) {
      response.writeHead(400); return response.end('Ungültiger Pfad');
    }
    const candidates = [target, target + '.html', join(target, 'index.html')];
    const file = candidates.find(path => existsSync(path) && extname(path));
    if (!file) { response.writeHead(404); return response.end('Nicht gefunden'); }
    response.writeHead(200, {'content-type': types[extname(file)] || 'application/octet-stream'});
    response.end(readFileSync(file));
  }).listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

test.after(async () => {
  await browser?.close();
  if (server) await new Promise(done => server.close(done));
});

async function openMcp(path = '/skills/mcp', rows = items) {
  const context = await browser.newContext({locale: 'de-DE'});
  await silenceBrowser(context);
  await context.route('**/api/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    const data = pathname === '/api/capabilities/mcp/connections'
      ? {items: rows, sources: [], errors: []}
      : pathname === '/api/capabilities/mcp/cookbooks'
        ? {cookbooks: []}
        : {detail: 'Scratch-Fixture'};
    return route.fulfill({status: pathname.startsWith('/api/capabilities/mcp/') ? 200 : 404,
      contentType: 'application/json', body: JSON.stringify(data)});
  });
  const page = await context.newPage();
  await page.goto(baseUrl + path);
  await page.waitForFunction(() => document.querySelector('#board-count')?.textContent?.includes('Einträge'));
  return {context, page};
}

test('MCP board shows current entries only and keeps legacy aliases in the migration note', async t => {
  if (!browser) return t.skip(browserFailure);
  const {context, page} = await openMcp();
  try {
    const visibleIds = await page.locator('#board-items .capability-card').evaluateAll(cards => cards.map(card => card.dataset.id));
    assert.deepEqual(visibleIds.sort(), [...currentIds].sort());
    assert.equal((await page.locator('#board-count').innerText()).toLocaleLowerCase('de'), '5 / 5 einträge');

    await page.locator('#mcp-legacy-aliases summary').click();
    const migrationText = await page.locator('#mcp-legacy-aliases').innerText();
    for (const [id, name] of Object.entries(replacements)) {
      assert.ok(migrationText.includes(`${id} → ${name}`), id);
    }
  } finally { await context.close(); }
});

test('existing direct component links still focus each configured legacy alias', async t => {
  if (!browser) return t.skip(browserFailure);
  const {context, page} = await openMcp('/skills/mcp?component_id=bach-codecommander');
  try {
    for (const id of legacyIds) {
      if (id !== 'bach-codecommander') await page.goto(baseUrl + '/skills/mcp?component_id=' + encodeURIComponent(id));
      const card = page.locator(`#board-items [data-id="${id}"]`);
      await card.waitFor({state: 'visible'});
      assert.equal(await card.getAttribute('data-targeted'), 'true', `${id} receives the direct-link focus`);
      assert.equal(await card.getAttribute('aria-label'), 'Verknüpfte Komponente');
      const text = await card.innerText();
      assert.ok(text.includes('Veralteter mile200-Servername'));
      assert.ok(text.includes(`${id} → ${replacements[id]}`), id);
      assert.ok(!text.includes('*commander'));
      if (id === 'bach-codecommander') {
        await card.locator('details summary').click();
        assert.ok((await card.innerText()).includes('/legacy/bach-codecommander'));
      }
    }
  } finally { await context.close(); }
});

test('a configured name with a client-specific ID has one stable migration hint across locales', async t => {
  if (!browser) return t.skip(browserFailure);
  const id = 'Claude:bach-homebase:a11223344556';
  const rows = [
    {id, name: 'bach-homebase', transport: 'stdio', enabled_in_client: false},
    {id: 'Gemini:bach-homebase:ab12', name: 'bach-homebase', transport: 'stdio'},
    {id: 'Codex:other:ef34', name: 'Other', transport: 'http'},
  ];
  const {context, page} = await openMcp('/skills/mcp?component_id=' + encodeURIComponent(id), rows);
  try {
    const card = page.locator('#board-items [data-targeted="true"]');
    assert.equal(await card.getAttribute('data-id'), id);
    assert.equal(await page.locator('#board-items .capability-card').count(), 2);
    await page.setViewportSize({width: 320, height: 750});
    await page.locator('#mcp-legacy-aliases summary').click();
    for (const lang of ['en', 'ar', 'de']) {
      await page.evaluate(code => window.bachI18n.setLocale(code, false), lang);
      assert.equal(await card.locator('[data-i18n="mcp.legacy"]').innerText(),
        await page.evaluate(code => window.bachI18n.t('mcp.legacy', code), lang));
      assert.ok((await card.innerText()).includes('bach-homebase → ellmos-homebase-mcp'));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, lang);
    }
    assert.ok((await card.innerText()).includes('Deaktivierung eingestellt'));
    assert.equal(await card.locator('button').count(), 0);
  } finally { await context.close(); }
});

test('conflicting historical ID and name do not recommend a package', async t => {
  if (!browser) return t.skip(browserFailure);
  const {context, page} = await openMcp('/skills/mcp?component_id=bach-homebase',
    [{id: 'bach-homebase', name: 'bach-servercommander', transport: 'stdio'}]);
  try {
    const card = page.locator('#board-items [data-targeted="true"]');
    const text = await card.innerText();
    assert.ok(text.includes('Veralteter mile200-Servername'));
    assert.doesNotMatch(text, /ellmos-|→/);
  } finally { await context.close(); }
});

test('a conflicting server name or package keeps the warning and suppresses the migration hint', async t => {
  if (!browser) return t.skip(browserFailure);
  for (const [server, name] of [
    ['bach-codecommander', 'bach-filecommander'],
    ['bach-servercommander', 'ellmos-homebase-mcp'],
    ['ellmos-filecommander-mcp', 'bach-codecommander'],
    ['bach-homebase', 'unrelated'],
    ['custom', 'bach-servercommander'],
  ]) {
    const id = 'Codex:' + server + ':1a2b3c4d5e6f';
    const rows = [{id, name, transport: 'stdio'}];
    const {context, page} = await openMcp('/skills/mcp?component_id=' + encodeURIComponent(id), rows);
    try {
      await page.setViewportSize({width: 320, height: 750});
      const card = page.locator('#board-items [data-targeted="true"]');
      assert.equal(await card.getAttribute('data-id'), id);
      assert.doesNotMatch(await card.innerText(), /→/);
      assert.equal(await card.locator('.mcp-legacy-badge').count(), 1);
      await page.evaluate(() => window.bachI18n.setLocale('ar', false));
      assert.equal(await card.locator('[data-i18n="mcp.conflict"]').innerText(),
        await page.evaluate(() => window.bachI18n.t('mcp.conflict', 'ar')));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.goto(baseUrl + '/skills/mcp');
      await page.waitForFunction(() => document.querySelector('#board-count')?.textContent?.includes('Einträge'));
      assert.equal(await page.locator('#board-items .capability-card').count(), 0);
    } finally { await context.close(); }
  }
});

for (const stage of ['navigation', 'refresh']) {
  test('a direct link keeps the active search focused during ' + stage, async t => {
    if (!browser) return t.skip(browserFailure);
    const path = '/skills/mcp?component_id=bach-homebase';
    const {context, page} = await openMcp(path);
    try {
      // An untouched direct link still takes the user to the linked card.
      await page.locator('#board-items [data-targeted="true"]:focus').waitFor();
      let release;
      const responseAllowed = new Promise(resolve => { release = resolve; });
      await page.route('**/api/capabilities/mcp/connections', async route => {
        await responseAllowed;
        await route.fulfill({json: {items, sources: [], errors: []}});
      });
      const request = page.waitForRequest('**/api/capabilities/mcp/connections');
      if (stage === 'refresh') await page.locator('#board-refresh').click();
      else await page.goto(baseUrl + path, {waitUntil: 'domcontentloaded'});
      await request;
      const search = page.locator('#board-search');
      await search.focus();
      await page.keyboard.type('b');
      release();
      await page.locator('#board-refresh:enabled').waitFor();
      await page.locator('#board-items [data-targeted="true"]').waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.keyboard.type('ach');
      assert.equal(await search.inputValue(), 'bach');
      assert.ok(await search.evaluate(el => document.activeElement === el));
    } finally { await context.close(); }
  });
}
