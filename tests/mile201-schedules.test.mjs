import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSchedules, describeSchedule, describeTrigger, formFromSchedule, loadScheduleStatus, scheduleFromForm,
} from '../src/lib/mile201-schedules.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const ZONE = 'Europe/Berlin';
const order = {title: 'Morgenbriefing', text: 'Fasse zusammen.', include_tasks: true};
const trigger = (changes = {}) => ({
  id: 'plan-1', version: 1, revision: 1, agent_id: 'system-blueprint-3', executor: 'agent', enabled: true, deleted: false, authorities: [], payload: order,
  schedule: {kind: 'daily', time: '07:00', timezone: ZONE}, ...changes,
});
const status = (appointments = {}) => ({execution_enabled: true, execution_reason_code: null, supported_executors: ['noop', 'agent'], appointments});

test('a schedule survives the way through the form', () => {
  for (const [schedule, text] of [
    [{kind: 'daily', time: '07:00', timezone: ZONE}, 'Täglich um 07:00 Uhr'],
    [{kind: 'cron', expression: '5 9 * * 1,3,0', timezone: ZONE}, 'Mo, Mi, So um 09:05 Uhr'],
    [{kind: 'cron', expression: '0 7 1 * *', timezone: ZONE}, 'Cron 0 7 1 * *'],
    [{kind: 'interval', seconds: 7200}, 'Alle 2 Stunden'],
    [{kind: 'interval', seconds: 3600}, 'Jede Stunde'],
    [{kind: 'interval', seconds: 5400}, 'Alle 90 Minuten'],
    [{kind: 'interval', seconds: 450}, 'Alle 7,5 Minuten'],
    [{kind: 'interval', seconds: 1000}, 'Alle 16,667 Minuten'],
  ]) {
    assert.deepEqual(scheduleFromForm(formFromSchedule(schedule), ZONE), schedule);
    assert.equal(describeSchedule(schedule, ZONE), text);
  }
  assert.equal(describeSchedule({kind: 'daily', time: '07:00', timezone: 'UTC'}, ZONE), 'Täglich um 07:00 Uhr (UTC)');
  const at = new Date(Date.now() + 86_400_000);
  at.setSeconds(0, 0);
  assert.deepEqual(scheduleFromForm(formFromSchedule({kind: 'once', at: at.toISOString()}), ZONE), {kind: 'once', at: at.toISOString()});
});

test('a missing choice is named before anything is sent', () => {
  for (const [form, message] of [
    [{kind: 'weekly', time: '07:00', days: []}, /Wochentag/],
    [{kind: 'interval', amount: '4', unit: 'minutes'}, /fünf Minuten/],
    [{kind: 'interval', amount: '', unit: 'hours'}, /fünf Minuten/],
    [{kind: 'once', at: ''}, /Zukunft/],
    [{kind: 'once', at: '2020-01-01T07:00'}, /Zukunft/],
  ]) assert.throws(() => scheduleFromForm(form, ZONE), message);
});

test('each schedule says what comes next and what came of the last appointment', () => {
  const view = (changes, appointment) => describeTrigger(trigger(changes), appointment, ZONE);
  const next_due_at = '2026-12-21T06:00:00+00:00', due_at = '2026-12-20T06:00:00+00:00';
  const last = changes => view({}, {next_due_at, last: {due_at, task_id: null, task_status: null, reason_code: null, ...changes}}).rows.at(-1);
  assert.equal(view({}, {next_due_at}).state.id, 'ready');
  assert.equal(view({}, {next_due_at: null}).state.id, 'ended');
  assert.equal(view({enabled: false}, {next_due_at}).state.id, 'paused');
  assert.equal(view({executor: 'noop', payload: {}}).state.label, 'Startet nichts');
  assert.deepEqual(view({enabled: false}, {next_due_at}).rows.map(row => row.label), ['Wann']);
  assert.deepEqual(last({task_id: 8, task_status: 'blocked'}).task, {id: 8, title: 'Aufgabe 8'});
  assert.equal(last({task_id: 8, task_status: 'blocked'}).text, 'Gescheitert:');
  assert.match(last({reason_code: 'agent_missing'}).text, /Agenten gibt es nicht mehr/);
  assert.match(last({reason_code: 'constructor'}).text, /konnte nicht ausgeführt werden/);
});

test('only a host that starts agents gets the schedule page, and deleted schedules stay away', async () => {
  const says = body => loadScheduleStatus(async () => Response.json(body));
  assert.ok(await says(status()));
  assert.equal(await says({execution_enabled: false}), null);
  assert.equal(await says({...status(), supported_executors: ['noop']}), null);
  // A failing host is not an older one: the page shows the error instead of the shared board.
  assert.equal(await loadScheduleStatus(async () => Response.json({}, {status: 404})), null);
  await assert.rejects(loadScheduleStatus(async () => Response.json({}, {status: 503})));
  await assert.rejects(loadScheduleStatus(async () => { throw new Error('offline'); }));
  const body = {schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available',
    triggers: [trigger(), trigger({id: 'plan-2', deleted: true})]};
  assert.deepEqual((await createSchedules(async () => Response.json(body)).list()).map(item => item.id), ['plan-1']);
});

test('the schedule form saves an order for an agent and shows it', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  const saved = [], posted = [];
  const answer = (route, triggers, extra = {}) => route.fulfill({json: {
    schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available', triggers, ...extra}});
  await page.route(origin + '/api/agent-triggers**', route => {
    const request = route.request();
    if (request.method() !== 'GET') {
      posted.push(request.postDataJSON());
      const version = posted.length;
      saved[0] = request.method() === 'POST' ? {deleted: false, version, revision: version, ...posted[0]}
        : {...saved[0], ...posted.at(-1).changes, version, revision: version};
      return answer(route, [], {trigger: saved[0], ack: {configuration_saved: true, readback_verified: true, worker_started: false}});
    }
    const id = decodeURIComponent(new URL(request.url()).pathname.split('/')[3] ?? '');
    return id ? answer(route, [], {trigger: saved.find(item => item.id === id)}) : answer(route, saved);
  });
  await page.route(origin + '/api/scheduler/status', route => route.fulfill({json: status(
    Object.fromEntries(saved.map(item => [item.id, {next_due_at: '2026-12-21T06:00:00+00:00', last: null}])))}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {configuration_version: 'v', agents: [{
    id: 'system-blueprint-3', blueprint_id: 3, name: 'Protokollhilfe', runtime_reason_code: null, last_run: null, next_task: null},
    {id: 'system-blueprint-9', blueprint_id: 9, name: 'Protokollhilfe', runtime_reason_code: null, last_run: null, next_task: null}]}}));
  await page.route(origin + '/api/agent-studio/**', route => route.fulfill({json: {blueprints: [], templates: [], tools: [], presets: []}}));
  await page.goto(origin + '/routinen');
  const view = page.locator('[data-mile201-schedules]');
  await view.getByRole('button', {name: 'Vorlage: Morgenbriefing'}).click();
  assert.equal(await page.locator('[data-routines]').isVisible(), false);
  assert.equal(await page.locator('[data-agent-triggers]').isVisible(), false);
  assert.equal(await page.locator('h1:visible').count(), 1);
  const form = view.locator('[data-schedules-form]');
  assert.deepEqual(await form.locator('[name=agent] option').allTextContents(),
    ['Protokollhilfe (Agent 3)', 'Protokollhilfe (Agent 9)']);
  await form.locator('[name=agent]').selectOption('system-blueprint-3');
  await form.locator('[name=kind]').selectOption('weekly');
  for (const day of ['2', '3', '4', '5']) await form.locator(`[name=days][value="${day}"]`).uncheck();
  await form.getByRole('button', {name: 'Speichern'}).click();
  await view.getByText('Mo um 07:00 Uhr').waitFor();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].agent_id, 'system-blueprint-3');
  assert.match(await view.innerText(), /Protokollhilfe \(Agent 3\)/);
  assert.equal(posted[0].executor, 'agent');
  assert.equal(posted[0].payload.include_tasks, true);
  assert.equal(posted[0].schedule.expression, '0 7 * * 1');
  // The close event waits for the next frame and can arrive after everything else. It must not replace the message.
  await view.locator('dialog').evaluate(dialog => dialog.dispatchEvent(new Event('close')));
  await page.waitForTimeout(300);
  assert.equal(await view.locator('[data-schedules-status]').textContent(), 'Der Zeitplan ist gespeichert.');

  saved[0].schedule = {kind: 'daily', time: '07:00', timezone: 'America/New_York'};
  await view.getByRole('button', {name: 'Aktualisieren'}).click();
  await view.getByText('Täglich um 07:00 Uhr (America/New_York)').waitFor();
  await view.getByRole('button', {name: 'Bearbeiten'}).click();
  await form.getByText('Zeitzone: America/New_York').waitFor();
  await form.locator('[name=title]').fill('Neuer Name');
  await form.getByRole('button', {name: 'Speichern'}).click();
  await view.getByRole('heading', {name: 'Neuer Name'}).waitFor();
  assert.equal(posted[1].changes.schedule.timezone, 'America/New_York');
  await page.setViewportSize({width: 320, height: 640});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
