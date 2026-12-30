import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/routines/notice';
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const policy = ['GET', 'POST'].map(method => ({
  path, method, kind: method === 'POST' ? 'action' : 'read', auth: 'device-bearer', available: true,
}));
const identity = {trigger_id: 'briefing', revision: 3, agent_id: 'system-blueprint-3'};
const messages = {
  de: ['Ein geplanter Lauf ist abgeschlossen. Prüfe das Ergebnis in mile201.',
    'Ein geplanter Lauf ist fehlgeschlagen. Prüfe den Status in mile201.',
    'Ein geplanter Lauf ist fällig. Öffne mile201 für die Details.'],
  en: ['A scheduled run has finished. Check the result in mile201.',
    'A scheduled run failed. Check the status in mile201.', 'A scheduled run is due. Open mile201 for details.'],
};
const now = Date.now();
const next = new Date(now + 3_600_000).toISOString();
const until = new Date(now + 7 * 86400_000).toISOString();
const offer = 'a'.repeat(32), id = 'b'.repeat(32);
const base = {
  ...identity, profile_version: 2, blueprint_version: 1, event: 'result', language: 'de', due_at: next,
  target: {bot_id: '41', chat_id: '42'}, messages: messages.de.slice(0, 2),
};
const pending = {...base, id, state: 'waiting', expires_at: until};

async function fixture(t, options = {}) {
  const page = await open(t, '/help', {host: 'mile201', endpoints: options.policy || policy,
    width: options.width || 320, height: 680});
  page.setDefaultTimeout(3200);
  const errors = [], calls = [], writes = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url() !== origin + path) writes.push(request.method());
  });
  t.after(() => { assert.deepEqual(errors, []); assert.deepEqual(writes, []); });
  await page.addInitScript(lang => {
    localStorage.setItem('bach-lang', lang);
    localStorage.setItem('bach_device_token', 'fictional-a');
  }, options.lang || 'de');
  const trigger = {
    id: 'briefing', version: 3, revision: 3, agent_id: identity.agent_id, executor: 'agent', enabled: true,
    deleted: false, authorities: [], payload: {title: 'Morgenbriefing', text: 'PRIVATE', include_tasks: false},
    schedule: {kind: 'daily', time: '07:00', timezone: 'Europe/Berlin'},
  };
  await page.route(origin + '/api/agent-triggers**', r => r.fulfill({json: {
    schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available',
    triggers: [{...trigger}, {...trigger, id: 'paused', enabled: false}, {...trigger, id: 'other', agent_id: 'system-blueprint-1'}],
  }}));
  await page.route(origin + '/api/scheduler/status', r => r.fulfill({json: {
    execution_enabled: true, execution_reason_code: null, supported_executors: ['agent'], appointments: {},
  }}));
  await page.route(origin + '/api/system/core-agents', r => r.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v', memory_modes: ['none'], task_context_supported: true,
    agents: [{id: identity.agent_id, blueprint_id: 3, name: 'Team', next_task: null, last_run: null,
      profile_version: 2, blueprint_version: 1, memory_mode: 'none', allow_task_context: false}],
  }}));
  await page.route(origin + '/api/agent-studio/**', r => r.fulfill({json: {blueprints: [], templates: [], tools: [], presets: []}}));
  let state = options.initial || {state: 'idle'};
  await page.route(origin + path, async route => {
    const req = route.request();
    const body = req.method() === 'GET' ? null : req.postDataJSON();
    calls.push(body || 'GET');
    const data = body && {...base, language: body.language, event: body.event};
    if (data && body.action !== 'revoke') {
      const lines = messages[body.language];
      data.messages = body.event === 'result' ? lines.slice(0, 2) : [lines[body.event === 'error' ? 1 : 2]];
    }
    const report = json => route.fulfill({headers, json});
    if (body?.action === 'preview') {
      if (options.pause) await options.pause;
      if (options.badHeaders) return route.fulfill({json: {...data, state: 'preview'}});
      return report({...data, state: 'preview', offer, expires_in: 120, window_seconds: 604800, ...options.preview});
    }
    if (body?.action === 'allow') {
      state = {...pending, ...data, ...options.accept};
      return report(state);
    }
    if (body?.action === 'revoke') {
      if (!options.ignore) state = {...state, state: 'revoked'};
      return report({state: 'revoked', id});
    }
    if (state.state === 'waiting' && options.delayRead) await options.delayRead(page);
    if (state.state === 'waiting' && options.again) return report({...state, ...options.again});
    return report(state);
  });
  if (options.fromConnections) {
    await page.route(origin + '/api/connections/check*', route => route.fulfill({headers, json: {
      scope: 'local_capabilities', service: 'telegram', reason: 'delivery_setup_blocked', account_verified: false,
    }}));
    await page.goto(origin + '/connectors', {waitUntil: 'networkidle'});
    const check = page.locator('#connection-check');
    await check.locator('select').selectOption('telegram');
    await check.locator('button').first().click();
    const link = check.getByRole('link');
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), '/routinen');
    assert.ok(await check.evaluate(node => node.scrollWidth <= node.clientWidth));
    assert.deepEqual(calls, []);
    await link.click();
    await page.waitForURL(origin + '/routinen');
  } else await page.goto(origin + '/routinen');
  await page.locator('[data-schedules-list] li').first().waitFor();
  const panel = page.locator('[data-routine-notice]');
  const part = name => panel.locator('[data-notice-' + name + ']');
  return {page, calls, panel, part, async expand() {
    await panel.locator('summary').click();
    await part('refresh').waitFor();
  }};
}

for (const [lang, width, event] of [['de', 320, 'result'], ['en', 1440, 'due'], ['ar', 390, 'error']]) {
  test('one preview, one confirmation and verified cancellation for a schedule in ' + lang, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {page, panel, part, calls, expand} = await fixture(t, {lang, width});
    assert.deepEqual(calls, []);
    await expand();
    await part('schedule').waitFor();
    assert.equal(await part('schedule').locator('option').count(), 1);
    assert.match(await part('schedule').innerText(), /briefing/);
    await part('event').selectOption(event);
    await part('preview').click();
    await part('confirm').waitFor();
    const language = lang === 'de' ? 'de' : 'en';
    const request = {...identity, language, event};
    assert.deepEqual(calls, ['GET', {action: 'preview', ...request}]);
    assert.ok(await part('allow').isDisabled());
    assert.match(await panel.innerText(), /42/);
    assert.match(await panel.innerText(), /41/);
    assert.doesNotMatch(await panel.innerText(), /PRIVATE/);
    assert.ok((await panel.innerText()).includes(messages[language][event === 'result' ? 0 : event === 'due' ? 2 : 1]));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await part('confirm').check();
    await part('allow').evaluate(node => { node.click(); node.click(); });
    await part('revoke').waitFor();
    assert.equal(await part('allow').count(), 0);
    assert.deepEqual(calls.slice(2), [{action: 'allow', ...request, confirm: true, offer}, 'GET']);
    await part('revoke').click();
    await part('schedule').waitFor();
    assert.deepEqual(calls.slice(4), [{action: 'revoke', id}, 'GET']);
  });
}

for (const [label, policyCase] of [
  ['old host', []], ['only GET', [policy[0]]], ['twice', [...policy, policy[0]]],
  ['unchecked', [policy[0], {...policy[1], auth: 'none'}]], ['disabled', [policy[0], {...policy[1], available: false}]],
]) test('no Telegram control without evidence: ' + label, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {panel, calls} = await fixture(t, {policy: policyCase});
  assert.equal(await panel.isVisible(), false);
  assert.deepEqual(calls, []);
});

for (const [label, preview] of [
  ['revision', {revision: 2}], ['another device role', {agent_id: 'system-blueprint-2'}],
  ['profile', {profile_version: 3}], ['template', {blueprint_version: 2}], ['other event', {event: 'due'}],
  ['failed', {ok: false}], ['unbounded', {window_seconds: 9000000}], ['later', {expires_in: 400}],
  ['group', {target: {bot_id: '41', chat_id: '-42'}}], ['wrong ID', {target: {bot_id: '99', chat_id: '42 '} }],
  ['empty message', {messages: ['']}], ['extra content', {messages: ['PRIVATE']}], ['bad time', {due_at: 'today'}],
]) test('unverified schedule notice cannot be approved: ' + label, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {panel, part, calls, expand} = await fixture(t, {preview});
  await expand();
  await part('preview').click();
  await part('error').waitFor();
  assert.equal(await part('allow').count(), 0);
  assert.doesNotMatch(await panel.innerText(), /PRIVATE/);
  assert.equal(calls.length, 2);
});

for (const [label, overrides] of [
  ['chat', {accept: {target: {chat_id: '81', bot_id: '41'}}}], ['receipt', {again: {id: 'c'.repeat(32)}}],
  ['revision', {again: {revision: 4}}], ['unconfirmed', {again: {success: false}}],
]) test('no positive readback of an unconfirmed notification: ' + label, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {part, calls, expand} = await fixture(t, overrides);
  await expand();
  await part('preview').click();
  await part('confirm').check();
  await part('allow').click();
  await part('error').waitFor();
  assert.equal(await part('revoke').count(), 0);
  assert.equal(await part('allow').count(), 0);
  assert.equal(calls.filter(v => v?.action === 'allow').length, 1);
});

test('a stale device cannot act on a displayed offer', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, panel, part, calls, expand} = await fixture(t);
  await expand();
  await part('preview').click();
  await part('confirm').check();
  await page.evaluate(() => {
    localStorage.setItem('bach_device_token', 'fictional-b');
    document.querySelector('[data-notice-allow]').click();
  });
  assert.equal(await panel.isVisible(), false);
  assert.equal(calls.length, 2);
});

test('a disputed revocation cannot be displayed as successful', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {part, calls, expand} = await fixture(t, {initial: pending, ignore: true});
  await expand();
  await part('revoke').click();
  await part('error').waitFor();
  assert.deepEqual(calls, ['GET', {action: 'revoke', id}, 'GET']);
});
const previous = new Date(now - 3600_000).toISOString();
const elapsed = new Date(now - 1000).toISOString();

for (const state of ['waiting', 'preparing']) {
  test('an expired ' + state + ' response offers a fresh read without a write', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {part, calls, expand} = await fixture(t, {initial: {...pending, state, due_at: previous, expires_at: elapsed}});
    await expand();
    await part('error').waitFor();
    assert.equal(await part('revoke').count(), 0);
    await part('refresh').click();
    await part('error').waitFor();
    assert.deepEqual(calls, ['GET', 'GET']);
  });

  test('an open ' + state + ' panel removes revoke at the deadline', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {page, part, calls, expand} = await fixture(t, {
      initial: {...pending, state, due_at: previous, expires_at: next},
    });
    await page.clock.install({time: new Date(now)});
    await expand();
    await part('revoke').waitFor();
    await page.clock.fastForward(3600_010);
    assert.equal(await part('revoke').count(), 0);
    await part('error').waitFor();
    await part('refresh').waitFor();
    assert.deepEqual(calls, ['GET']);
  });

  test('late ' + state + ' click before the timer callback cannot send revoke', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {part, calls, expand} = await fixture(t, {
      initial: {...pending, state, due_at: previous, expires_at: next},
    });
    await expand();
    await part('revoke').evaluate((button, time) => {
      Date.now = () => time;
      button.click();
    }, Date.parse(next));
    await part('error').waitFor();
    assert.equal(await part('revoke').count(), 0);
    assert.deepEqual(calls, ['GET']);
  });
}

for (const state of ['preparing', 'sending', 'sent', 'skipped', 'unconfirmed', 'expired']) {
  test('readback before the appointment rejects ' + state, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {part, calls, expand} = await fixture(t, {again: {state}});
    await expand();
    await part('preview').click();
    await part('confirm').check();
    await part('allow').click();
    await part('error').waitFor();
    await part('refresh').waitFor();
    assert.equal(await part('status').count(), 0);
    assert.deepEqual(calls.map(c => c.action || c), ['GET', 'preview', 'allow', 'GET']);
  });
}

for (const state of ['waiting', 'changed', 'revoked', 'sending', 'sent', 'skipped', 'unconfirmed', 'expired']) {
  test('display a consistent ' + state + ' receipt', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const before = ['waiting', 'changed', 'revoked'].includes(state);
    const {part, calls, expand} = await fixture(t, {initial: {
      ...pending, state, due_at: before ? next : previous, expires_at: state === 'expired' ? elapsed : until,
    }});
    await expand();
    await part('status').waitFor();
    assert.equal(await part('revoke').count(), Number(state === 'waiting'));
    assert.equal(await part('error').count(), 0);
    assert.deepEqual(calls, ['GET']);
  });
}
test('a late read after approval cannot leave the panel empty', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {part, calls, expand} = await fixture(t, {
    delayRead: page => page.evaluate(time => { Date.now = () => time; }, Date.parse(until)),
  });
  await expand();
  await part('preview').click();
  await part('confirm').check();
  await part('allow').click();
  await part('error').waitFor();
  await part('refresh').waitFor();
  assert.equal(await part('revoke').count(), 0);
  assert.deepEqual(calls.map(c => c.action || c), ['GET', 'preview', 'allow', 'GET']);
});

test('an expired receipt requires an elapsed deadline even after the appointment', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {part, expand} = await fixture(t, {initial: {...pending, due_at: previous, state: 'expired'}});
  await expand();
  await part('error').waitFor();
  assert.equal(await part('status').count(), 0);
});
for (const [lang, width] of [['de', 320], ['en', 1440], ['ar', 390]]) {
  test('connection check opens the one-time schedule notice without granting it: ' + lang, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const endpoints = [...policy, ...['/api/connections/check', '/api/scheduler/status']
      .map(path => ({...policy[0], path}))];
    const {calls, part, expand} = await fixture(t, {lang, width, policy: endpoints, fromConnections: true});
    assert.deepEqual(calls, []);
    await expand();
    await part('schedule').waitFor();
    assert.deepEqual(calls, ['GET']);
    assert.equal(await part('schedule').locator('option').count(), 1);
    assert.match(await part('schedule').innerText(), /briefing/);
    assert.ok(await part('preview').isVisible());
    assert.equal(await part('allow').isVisible(), false);
  });
}
