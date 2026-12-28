import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const source = readFileSync(new URL('../src/pages/memory.astro', import.meta.url), 'utf8');
const help = readFileSync(new URL('../src/pages/help.astro', import.meta.url), 'utf8');

test('Memory zeigt nur Langzeitgedächtnis und führt seine Dokumentation zu Help', () => {
  assert.match(source, /<h1 id="memory-title">Langzeitgedächtnis<\/h1>/);
  assert.match(source, /href="\/help\?tab=architecture#kognitives-system-memory"/);
  assert.match(source, /id="dbtab-facts"/);
  assert.match(source, /id="dbtab-lessons"/);
  assert.doesNotMatch(source, /id="panel-(?:ctx|ze|sensors|guards|auth|start|learn)"/);
  assert.doesNotMatch(source, /\/api\/memory\/(?:working|sessions)/);
  assert.doesNotMatch(source, /\/api\/learning\/hermes/);
  assert.match(source, /tab === 'learn'[\s\S]*?\/skills#skill-gardener/);
  assert.match(help, /id="kognitives-system-memory"/);
  assert.match(help, /Prozessdetails aus der früheren Memory-Ansicht/);
  assert.match(help, /href="\/skills#skill-gardener"/);
  assert.match(help, /MemoryModelDiagram/);
  assert.doesNotMatch(source, /<main\b/);
});

test('Skill Keeper bleibt unter Skills bedienbar und nutzt seine bisherigen Live-Endpunkte', () => {
  const skills = readFileSync(new URL('../src/pages/skills.astro', import.meta.url), 'utf8');
  const component = readFileSync(new URL('../src/components/SkillKeeper.astro', import.meta.url), 'utf8');
  assert.match(skills, /import SkillKeeper from '..\/components\/SkillKeeper.astro'/);
  assert.match(skills, /<SkillKeeper \/>/);
  assert.match(component, /id="skill-keeper"/);
  assert.match(component, /\/api\/learning\/hermes\/candidates/);
  assert.match(component, /function approveCandidate/);
  assert.match(component, /function rejectCandidate/);
  assert.match(component, /id="hermes-input-text"/);
});

test('local memory bookmarks and the documentation link reveal the same diagram without shared requests', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/memory', {host: 'mile201', calls, width: 390});
  const destination = origin + '/help?tab=architecture#kognitives-system-memory';
  await page.locator('#memory-local').waitFor();
  await page.locator('a[href*="kognitives-system-memory"]').click();
  for (const bookmark of [null, '/memory?tab=model']) {
    if (bookmark) await page.goto(origin + bookmark);
    await page.waitForURL(destination);
    await page.locator('#workspace-help #kognitives-system-memory #memory-process-map').waitFor();
    assert.equal(await page.locator('#kognitives-system-memory').count(), 1);
  }
  assert.deepEqual(calls.filter(path => path.startsWith('/api/') && !path.startsWith('/api/gui/')), []);
});

test('shared memory still reads lessons and keeps the original architecture tab', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'shared'});
  await Promise.all([page.waitForRequest(origin + '/api/memory/lessons?limit=50'), page.goto(origin + '/memory?tab=lessons')]);
  await page.locator('a[href*="kognitives-system-memory"]').click();
  await page.locator('#shared-help #kognitives-system-memory').waitFor();
  await page.locator('#help-panel-architecture #memory-process-map').waitFor();
});

test('unknown memory hosts require an explicit legacy read and a fresh host check', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/memory?tab=lessons', {host: 'unknown', calls});
  const legacy = page.locator('#memory-legacy');
  await legacy.waitFor();
  assert.equal(await page.locator('#memory-shared').isVisible(), false);
  assert.deepEqual(calls.filter(path => path.startsWith('/api/memory/')), []);
  await Promise.all([page.waitForRequest(origin + '/api/memory/lessons?limit=50'), legacy.click()]);
  assert.ok(calls.filter(path => path === '/api/gui/capabilities').length >= 2);

  await page.goto(origin + '/memory');
  await legacy.waitFor();
  const before = calls.length;
  await page.route(origin + '/api/gui/capabilities', r => r.fulfill({status: 401, json: {}}));
  await legacy.click();
  await page.locator('#memory-local').waitFor();
  assert.deepEqual(calls.slice(before).filter(path => path.startsWith('/api/memory/')), []);
  assert.equal(await page.locator('#memory-shared').isVisible(), false);
});

test('denied or unavailable capabilities do not authorize a legacy read on retry or on a memory bookmark', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', calls, width: 390});
  let status;
  await page.route(origin + '/api/gui/capabilities', route => route.fulfill({status, json: {}}));
  for (const [failure, lang] of [[403, 'en'], [401, 'de'], [503, 'en'], [200, 'de'], [404, 'de']]) {
    await page.evaluate(code => localStorage.setItem('bach-lang', code), lang);
    const before = calls.length;
    if (failure !== 404) {
      status = 404;
      await page.goto(origin + '/memory');
      await page.locator('#memory-legacy').waitFor();
      status = failure;
      await page.locator('#memory-legacy').click();
      await page.locator('#memory-local').waitFor();
      assert.equal(await page.locator('#memory-shared').isVisible(), false);
      await page.goto(origin + '/memory?tab=lessons');
      await page.locator('#memory-local:visible, #memory-unknown:visible').waitFor();
      assert.equal(await page.locator('#memory-legacy').isVisible(), false);
    }
    status = failure;
    await page.goto(origin + '/memory?tab=model');
    await page.waitForURL(origin + '/help?tab=architecture#kognitives-system-memory');
    await page.locator('#workspace-help #kognitives-system-memory:focus #memory-process-map').waitFor();
    const title = lang === 'en' ? 'How long-term memory is designed' : 'Wie das Langzeitgedächtnis gedacht ist';
    await page.getByRole('heading', {name: title, exact: true}).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.deepEqual(calls.slice(before).filter(path => /^\/api\/(memory\/|domains\/modules|help\/)/.test(path)), []);
  }
});

test('device expiry owns the page and focus during memory and help reads', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [], errors = [], authorized = [];
  const page = await open(t, '/help', {host: 'mile201', calls, width: 390});
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(() => localStorage.setItem('bach_device_token', 'fictional-device'));
  const expired = {status: 401, headers: {'X-GUI-Auth-Mode': 'device'}, json: {}};
  let reply = expired;
  const capabilities = origin + '/api/gui/capabilities';
  await page.route(capabilities, async route => {
    authorized.push(route.request().headers().authorization === 'Bearer fictional-device');
    await route.fulfill(await reply);
  });
  const login = page.locator('#bach-device-login-needed a[href="/token-dashboard"]:focus');
  const check = async () => {
    await login.waitFor();
    assert.equal(await page.locator('body > *').count(), 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(calls.filter(path => /^\/api\/(memory\/|domains\/modules|help\/)/.test(path)), []);
  };
  await page.goto(origin + '/memory');
  await check();
  await page.reload();
  await check();
  reply = {status: 404, json: {}};
  await page.goto(origin + '/memory?tab=lessons');
  await page.locator('#memory-legacy').waitFor();
  reply = expired;
  await page.locator('#memory-legacy').click();
  await check();
  await page.goto(origin + '/help?tab=architecture#kognitives-system-memory');
  await check();

  await page.route(origin + '/api/expiry-probe', route => route.fulfill(expired));
  for (const path of ['/memory', '/help?tab=architecture#kognitives-system-memory']) {
    let release;
    reply = new Promise(resolve => { release = resolve; });
    const requested = page.waitForRequest(capabilities);
    await page.goto(origin + path, {waitUntil: 'domcontentloaded'});
    await requested;
    await page.evaluate(async () => { await fetch('/api/expiry-probe'); });
    await check();
    const before = await page.locator('body').innerHTML();
    const received = page.waitForResponse(capabilities);
    release({status: 404, json: {}});
    await (await received).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await check();
    assert.equal(await page.locator('body').innerHTML(), before);
  }
  assert.ok(authorized.length >= 7 && authorized.every(Boolean));
});

test('encoded memory bookmarks focus local help while capabilities are down', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [], errors = [];
  const page = await open(t, '/help', {host: 'mile201', calls});
  page.on('pageerror', error => errors.push(error.message));
  await page.route(origin + '/api/gui/capabilities', route => route.fulfill({status: 503, json: {}}));
  for (const hash of ['kognitives%2Dsystem-memory', '%6Bognitives-system-memory', '%']) {
    await page.goto(origin + '/memory');
    await page.goto(origin + '/help?tab=architecture#' + hash);
    const target = page.locator('#workspace-help #kognitives-system-memory');
    await target.locator('#memory-process-map').waitFor();
    assert.equal(await target.evaluate(node => document.activeElement === node), hash !== '%');
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(calls.filter(path => /^\/api\/(memory\/|domains\/modules|help\/)/.test(path)), []);
});

test('the local guide separates general memory and optional sharing in both languages', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390});
  for (const lang of ['de', 'en']) {
    await page.evaluate(locale => localStorage.setItem('bach-lang', locale), lang);
    await page.goto(origin + '/memory');
    await page.locator('#memory-local').waitFor();
    assert.match(await page.locator('#memory-local').innerText(), lang === 'de' ? /sofern der Host/ : /If the host/);
    await page.locator('a[href*="kognitives-system-memory"]').click();
    const explanation = page.locator('#workspace-help [data-i18n="memory.distinction"]');
    await explanation.waitFor();
    assert.match(await explanation.innerText(), lang === 'de' ? /ausdrücklich geteilte Merksätze/ : /explicitly shared notes/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

for (const host of ['mile201', 'shared']) {
  test('the memory diagram renders its translated Mermaid source on ' + host, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const page = await open(t, '/help', {host, width: 390});
    const languages = ['de', 'en', 'ar', 'es', 'fr', 'hi', 'ja', 'pt', 'ru', 'zh'];
    for (const language of languages) {
      await page.evaluate(code => localStorage.setItem('bach-lang', code), language);
      if (language === 'de') await page.goto(origin + '/help?tab=architecture#kognitives-system-memory');
      else await page.reload();
      const map = page.locator('#memory-process-map');
      await map.waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      if (!await map.evaluate(item => item.open)) await map.locator(':scope > summary').click();
      const diagram = page.locator('#memory-model-mermaid');
      await page.waitForFunction(() => {
        const node = document.querySelector('#memory-model-mermaid');
        return ['rendered', 'failed'].includes(node?.dataset.renderState);
      });
      assert.equal(await diagram.getAttribute('data-render-state'), 'rendered', language);
      assert.equal(await diagram.locator('svg g.node').count(), 8, language);
      const code = await page.locator('#memory-model-mermaid-code').textContent();
      assert.equal(code.trim().split(/\r?\n/).length, 9, language);
    }
  });
}

for (const host of ['mile201', 'shared']) {
  test('the open memory diagram keeps the last language after repeated changes on ' + host, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const page = await open(t, '/help?tab=architecture#kognitives-system-memory', {host, width: 1440});
    const map = page.locator('#memory-process-map');
    await map.waitFor();
    if (!await map.evaluate(item => item.open)) await map.locator(':scope > summary').click();
    const diagram = page.locator('#memory-model-mermaid');
    const select = page.locator('#lang-switcher');
    await select.waitFor();
    const check = async language => {
      await page.waitForFunction(lang => document.documentElement.lang === lang &&
        document.querySelector('#memory-model-mermaid')?.dataset.renderState === 'rendered', language);
      // The first completed render can still be followed by a queued locale event.
      await page.waitForTimeout(300);
      assert.equal(await diagram.locator('svg').count(), 1, language);
      assert.equal(await diagram.locator('svg g.node').count(), 8, language);
      const code = await page.locator('#memory-model-mermaid-code').textContent();
      assert.equal(code.trim().split(/\r?\n/).length, 9);
      const label = code.match(/A\[([^\]]+)\]/)[1].replace(/\s/g, '');
      assert.ok((await diagram.textContent()).replace(/\s/g, '').includes(label), language);
    };
    await check('de');
    for (const language of ['zh', 'fr', 'de', 'ru', 'ar', 'de', 'zh']) {
      await select.selectOption(language);
      await check(language);
    }
    await page.evaluate(() => {
      for (const lang of ['fr','de','ar','zh','ru']) window.bachI18n.setLocale(lang);
    });
    await check('ru');
  });
}
