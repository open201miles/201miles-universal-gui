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

async function openMcp(path = '/skills/mcp') {
  const context = await browser.newContext({locale: 'de-DE'});
  await silenceBrowser(context);
  await context.route('**/api/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    const data = pathname === '/api/capabilities/mcp/connections'
      ? {items, sources: [], errors: []}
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
    for (const id of legacyIds) assert.ok(migrationText.includes(id), `${id} remains discoverable`);
    assert.ok(migrationText.includes('ellmos-codecommander-mcp'));
    assert.ok(migrationText.includes('ellmos-filecommander-mcp'));
    assert.ok(migrationText.includes('ellmos-homebase-mcp'));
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
      assert.ok((await card.innerText()).includes('Veralteter mile200-Servername'));
      if (id === 'bach-codecommander') {
        await card.locator('details summary').click();
        assert.ok((await card.innerText()).includes('/legacy/bach-codecommander'));
      }
    }
  } finally { await context.close(); }
});
