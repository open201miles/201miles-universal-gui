// A page says whether it is loading, has failed or is really empty, and a message about a failed action follows the language.
import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const speak = (page, code) => page.evaluate(value => window.bachI18n.setLocale(value), code);
const agent = {id: 'system-blueprint-3', blueprint_id: 3, name: 'Planung', description: '', next_task: {id: 9, version: 1, title: 'Neue Aufgabe'}, profile_version: 1,
  blueprint_version: 1, runtime_verified: true, runtime_reason_code: null, running: false, status: 'ready', auto_work: false, backend: 'ollama', model: 'm', last_run: null};
const role = {id: 3, instance: agent, version: 1, kind: 'role', name: 'planung', title: 'Planung', description: '', persona_role: 'task_worker', contractus: {}};
const schedule = {id: 't1', version: 1, revision: 1, enabled: true, deleted: false, executor: 'agent', agent_id: agent.id, authorities: [],
  payload: {title: 'Morgens', text: 'x', include_tasks: false}, schedule: {kind: 'daily', time: '07:00', timezone: 'Europe/Berlin'}};

async function host(t, answers = {}) {
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const replies = {
    '/api/system/core-agents': {schema: 'bach.core-system-agents.v1', configuration_version: 'c1', agents: [agent]},
    '/api/agent-studio/blueprints': {blueprints: [role]},
    '/api/agent-triggers**': {schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available', triggers: [schedule]},
    '/api/scheduler/status': {supported_executors: ['agent'], appointments: {t1: {next_due_at: '2026-12-25T06:00:00Z'}}},
    ...answers,
  };
  for (const [path, reply] of Object.entries(replies)) {
    await page.route(origin + path, route => typeof reply === 'function' ? reply(route) : route.fulfill({json: reply}));
  }
  return page;
}

for (const status of [500, 503]) test('the role page never calls an unanswered list empty (' + status + ')', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let answer;
  const page = await host(t, {'/api/agent-studio/blueprints': async route => {
    const reply = await new Promise(resolve => { answer = resolve; });
    return route.fulfill(reply);
  }});
  await page.goto(origin + '/agenten/blueprints?tab=roles');
  const box = page.locator('#studio-role-grid .studio-empty'), message = page.locator('#studio-status');
  const reply = async (value, expected) => {
    await page.waitForFunction(() => document.documentElement.dataset.workspaceHost === 'mile201');
    while (!answer) await page.waitForTimeout(20);
    const send = answer;
    answer = null;
    send(value);
    await expected.waitFor();
  };
  assert.equal(await box.innerText(), 'Wird geladen …');
  await reply({status, json: {detail: 'x'}}, page.getByText('Nicht geladen.'));
  assert.match(await message.innerText(), /^Die Rollen konnten nicht geladen werden/);
  await speak(page, 'en');
  assert.equal(await box.innerText(), 'Not loaded.');
  assert.match(await message.innerText(), /^Could not load the roles/);
  assert.equal(await page.locator('#studio-new').innerText(), 'New role');
  await page.locator('#studio-refresh').click();
  await reply({json: {blueprints: []}}, page.getByText('You do not have a role yet', {exact: false}));
  assert.equal(await message.innerText(), '');
  await page.locator('#studio-refresh').click();
  await reply({json: {blueprints: [role]}}, page.locator('[data-edit="3"]'));
  // A later failure keeps the roles that are already there.
  await page.locator('#studio-refresh').click();
  await reply({status, json: {detail: 'x'}}, page.getByText('Could not load the roles', {exact: false}));
  assert.equal(await page.locator('[data-edit="3"]').count(), 1);
});

test('a failing schedule status is shown on the schedule page', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await host(t, {'/api/scheduler/status': route => route.fulfill({status: 503, json: {}})});
  await page.goto(origin + '/routinen');
  await page.getByText('Die Zeitpläne konnten nicht geladen werden.', {exact: false}).waitFor();
  assert.equal(await page.locator('[data-routines]').isVisible(), false);
});

test('a message about a failed action outlives the change of language', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const refuse = detail => route => route.request().method() === 'GET' ? route.fallback() : route.fulfill({status: 409, json: {detail}});
  const page = await host(t);
  await page.route(origin + '/api/agent-studio/**', refuse('agent_run_already_active'));
  await page.route(origin + '/api/agent-triggers/**', refuse('trigger_version_conflict'));

  for (const [path, control, message, german, english] of [
    ['/agenten/running', '[data-key="mainsystem-blueprint-3"]', '[data-agents-error]', /^Planung \(Agent 3\) · Gerade arbeitet schon ein Agent/, /^Planung \(Agent 3\) · (?!Gerade)[A-Z].*agent/],
    ['/routinen', '[data-key="pauset1"]', '[data-schedules-error]', /^Definition geändert/, /^The schedule has changed/],
  ]) {
    await page.goto(origin + path);
    await page.locator(control).click();
    const shown = page.locator(message);
    await page.waitForFunction(name => document.querySelector(name).textContent, message);
    await page.locator(control).waitFor();
    assert.match(await shown.innerText(), german);
    await speak(page, 'en');
    assert.match(await shown.innerText(), english);
    await page.waitForTimeout(300);
    assert.match(await shown.innerText(), english);
    await speak(page, 'de');
    assert.match(await shown.innerText(), german);
  }
});
