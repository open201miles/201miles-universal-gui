import assert from 'node:assert/strict';
import test from 'node:test';
import {
  maintenanceBinding, maintenanceConfig, maintenanceOffer,
  createSchedules, describeSchedule, describeTrigger, formFromSchedule, loadScheduleStatus, morningBriefing, scheduleFromForm,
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

test('the briefing asks for an explicit disclosure when it lacks the list and never selects it', () => {
  assert.match(morningBriefing().text, /keinen Zugriff/);
  assert.equal(morningBriefing().include_tasks, false);
});

for (const en of [false, true]) test('task sharing follows the selected agent and the checkbox at 320px ' + (en ? 'EN' : 'DE'), async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 320, height: 640});
  if (en) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const writes = [];
  page.on('request', request => { if (request.method() !== 'GET') writes.push(request.method()); });
  await page.route(origin + '/api/agent-triggers**', route => route.fulfill({json: {
    schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available', triggers: []}}));
  await page.route(origin + '/api/scheduler/status', route => route.fulfill({json: status()}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v', memory_modes: ['none'], task_context_supported: true,
    agents: [true, false, undefined].map((allow_task_context, i) => ({
      id: 'system-blueprint-' + (i + 1), blueprint_id: i + 1, name: 'Team', next_task: null, last_run: null,
      profile_version: 1, blueprint_version: 1, memory_mode: 'none', allow_task_context,
    })),
  }}));
  await page.route(origin + '/api/agent-studio/**', route => route.fulfill({json: {blueprints: [], templates: [], tools: [], presets: []}}));
  await page.goto(origin + '/routinen');
  await page.locator('[data-schedules-briefing]').click();
  const form = page.locator('[data-schedules-form]'), input = form.locator('[name=text]');
  const share = form.locator('[name=include_tasks]'), agent = form.locator('[name=agent]');
  assert.equal(await share.isChecked(), false);
  assert.match(await input.inputValue(), en ? /no access/ : /keinen Zugriff/);
  assert.match(await form.locator('[type=submit]').innerText(), en ? /Save and activate/ : /Speichern und aktivieren/);
  const hint = form.locator('[data-schedules-sharing]');
  assert.equal(await hint.getAttribute('id'), await share.getAttribute('aria-describedby'));
  const off = en ? /list is off/ : /Liste ist abgewählt/;
  assert.match(await hint.innerText(), off);
  await input.fill('My own text');
  await share.check();
  assert.match(await hint.innerText(), en ? /can receive/ : /kann die Liste erhalten/);
  await agent.selectOption('system-blueprint-2');
  assert.match(await hint.innerText(), en ? /permission is missing/ : /Freigabe fehlt/);
  await agent.selectOption('system-blueprint-3');
  assert.match(await hint.innerText(), en ? /permission is unknown/ : /Freigabe ist unbekannt/);
  await share.uncheck();
  await agent.selectOption('system-blueprint-1');
  assert.match(await hint.innerText(), off);
  assert.equal(await input.inputValue(), 'My own text');
  assert.equal(await share.isChecked(), false);
  assert.ok(await page.locator('[data-schedules-dialog]').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(writes, []);
});

test('the schedule form saves an order for an agent and shows it', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  const saved = [], posted = [];
  let wrongState = false;
  const answer = (route, triggers, extra = {}) => route.fulfill({json: {
    schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available', triggers, ...extra}});
  await page.route(origin + '/api/agent-triggers**', route => {
    const request = route.request();
    if (request.method() !== 'GET') {
      posted.push(request.postDataJSON());
      const version = posted.length;
      saved[0] = request.method() === 'POST' ? {deleted: false, version, revision: version, ...posted[0]}
        : {...saved[0], ...posted.at(-1).changes, version, revision: version};
      if (wrongState) saved[0].enabled = true;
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
  await form.locator('[name=include_tasks]').check();
  assert.match(await form.innerText(), /Freigabe ist unbekannt/);
  await form.locator('[name=kind]').selectOption('weekly');
  for (const day of ['2', '3', '4', '5']) await form.locator(`[name=days][value="${day}"]`).uncheck();
  await form.getByRole('button', {name: 'Speichern'}).click();
  await view.getByText('Mo um 07:00 Uhr').waitFor();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].agent_id, 'system-blueprint-3');
  assert.match(await view.innerText(), /Protokollhilfe \(Agent 3\)/);
  assert.equal(posted[0].executor, 'agent');
  assert.equal(posted[0].enabled, true);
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
  assert.equal((await form.locator('[type=submit]').innerText()).trim(), 'Speichern');
  await form.locator('[name=title]').fill('Neuer Name');
  await form.getByRole('button', {name: 'Speichern'}).click();
  await view.getByRole('heading', {name: 'Neuer Name'}).waitFor();
  assert.equal(posted[1].changes.schedule.timezone, 'America/New_York');
  await page.setViewportSize({width: 320, height: 640});
  for (const executor of ['agent', 'noop']) {
    saved[0] = {...saved[0], enabled: false, executor};
    await view.getByRole('button', {name: 'Aktualisieren'}).click();
    await view.getByText(executor === 'agent' ? 'Pausiert' : 'Startet nichts', {exact: true}).first().waitFor();
    await view.getByRole('button', {name: 'Bearbeiten'}).click();
    assert.match(await form.locator('[type=submit]').innerText(), /bleibt pausiert/);
    assert.ok(await view.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (executor === 'agent') assert.equal(await form.locator('[name=include_tasks]').isChecked(), true);
    await form.locator('[name=title]').fill('Pause ' + executor);
    await form.locator('[name=text]').fill('Mein Text');
    await form.locator('[name=include_tasks]').uncheck();
    await form.locator('[type=submit]').click();
    await view.getByRole('heading', {name: 'Pause ' + executor}).waitFor();
    assert.equal(saved[0].enabled, false);
    assert.equal(saved[0].payload.include_tasks, false);
    assert.equal(saved[0].payload.text, 'Mein Text');
  }
  wrongState = true;
  await view.getByRole('button', {name: 'Bearbeiten'}).click();
  await form.locator('[name=text]').fill('Eigene Anweisung');
  await form.locator('[type=submit]').click();
  await page.waitForFunction(() => !document.querySelector('[data-schedules-form-error]').hidden ||
    !document.querySelector('[data-mile201-schedules] dialog').open);
  assert.ok(await form.isVisible());
  assert.match(await form.locator('[data-schedules-form-error]').innerText(), /Status/);
  assert.equal(await form.locator('[name=text]').inputValue(), 'Eigene Anweisung');
  assert.equal(posted.length, 5);
  assert.equal(posted.at(-1).changes.enabled, false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

function careStatus(extra = {}) {
  return {...status(), state: 'available', supported_executors: ['noop', 'agent', 'maintenance'],
    maintenance: [{id: 'backup-receipts', label: 'Check local backup receipts', class: 'job', trigger: 'recurring',
      interval_ref: 'routine:daily', module_id: 'mile201', source_version: '0.1.0', source_revision: 'a'.repeat(40),
      requires_model: false, difficulty: 'low', requirements: ['local-backup-receipts'], reason_code: null, ...extra}]};
}

test('maintenance is opt-in and accepts a unique, available, typed host offer only', () => {
  const available = careStatus();
  const offer = maintenanceOffer(available);
  assert.deepEqual(offer, available.maintenance[0]);
  assert.equal(maintenanceOffer(status()), null);
  for (const extra of [{state: 'unavailable'}, {execution_enabled: false}, {supported_executors: ['agent']},
    {maintenance: [offer, offer]}, {maintenance: 'wrong'}, {execution_reason_code: 'scheduler_round_failed'}]) {
    assert.equal(maintenanceOffer({...available, ...extra}), null);
  }
  for (const altered of [{id: 'other'}, {module_id: 'other'}, {requires_model: 0}, {class: 'agent-required'},
    {trigger: 'event'}, {interval_ref: 'unknown'}, {reason_code: undefined}, {reason_code: 'unknown'},
    {entrypoint: 'command'}, {source_revision: 'f'.repeat(39)}, {source_version: ''}, {requirements: []}]) {
    assert.equal(maintenanceOffer(careStatus(altered)), null);
  }
  const offline = {...offer, reason_code: 'backup_provider_not_configured'};
  assert.deepEqual(maintenanceOffer({...available, supported_executors: ['agent'], maintenance: [offline]}), offline);
  for (const bad of [false, 1, undefined]) assert.throws(() => maintenanceConfig(offer, {kind: 'daily'}, bad));
  assert.throws(() => maintenanceConfig(offline, {kind: 'daily'}, true));
  assert.throws(() => maintenanceConfig({...offer, requires_model: true}, {kind: 'daily'}, true));
});

test('the maintenance job is distinct from a task and success requires a positive receipt', () => {
  const offer = maintenanceOffer(careStatus());
  const draft = maintenanceConfig(offer, trigger().schedule, true);
  assert.deepEqual(draft, {executor: 'maintenance', agent_id: 'module:mile201', authorities: [], schedule: trigger().schedule,
    payload: {action: 'backup-receipts', module_id: 'mile201', source_version: '0.1.0', source_revision: 'a'.repeat(40), confirm: true}});
  assert.equal(maintenanceBinding(trigger(draft), offer), 'current');
  assert.equal(maintenanceBinding(trigger(draft), null), 'missing');
  assert.equal(maintenanceBinding(trigger(draft), {...offer, source_revision: 'b'.repeat(40)}), 'changed');
  assert.equal(maintenanceBinding(trigger(draft), {...offer, source_version: '0.1.1'}), 'changed');
  assert.equal(maintenanceBinding(trigger(draft), {...offer, reason_code: 'backup_configuration_invalid'}), 'unavailable');
  const next = '2026-12-30T06:00:00Z';
  for (const [result, expected] of [[{checked: true, reason_code: null}, /aktuell/],
    [{reason_code: 'backup_receipt_stale'}, /48 Stunden/], [{reason_code: 'backup_receipt_missing'}, /fehlt/],
    [{reason_code: 'backup_receipt_invalid'}, /ungültig/], [{}, /bestätigt/],
    [{reason_code: 'unknown', checked: true}, /bestätigt/], [{reason_code: null, checked: 1}, /bestätigt/]]) {
    const {rows, state, title} = describeTrigger(trigger(draft),
      {next_due_at: next, last: {due_at: next, task_id: null, ...result}}, ZONE, offer);
    assert.equal(state.id, 'ready');
    assert.match(title, /Sicherungsbelege/);
    assert.match(rows.at(-1).text, expected);
    assert.ok(!rows.at(-1).task);
  }
  assert.equal(describeTrigger(trigger({...draft, enabled: false}), {}, ZONE).state.id, 'paused');
});

for (const en of [false, true]) test('maintenance from offer to confirmed rebind, without agents ' + (en ? 'EN' : 'DE'), async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: en ? 390 : 320, height: 680});
  if (en) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const saved = [], writes = [];
  let available = careStatus(), last = null;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {configuration_version: 'v', agents: []}}));
  await page.route(origin + '/api/agent-studio/**', route => route.fulfill({json: {blueprints: [], templates: [], tools: [], presets: []}}));
  await page.route(origin + '/api/scheduler/status', route => route.fulfill({json: {...available,
    appointments: Object.fromEntries(saved.map(item => [item.id, {next_due_at: '2026-12-31T06:00:00Z', last}]))}}));
  await page.route(origin + '/api/agent-triggers**', route => {
    const request = route.request();
    const answer = fields => route.fulfill({json: {schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler',
      source: 'external_scheduler', state: 'available', ...fields}});
    if (request.method() === 'GET') return answer(new URL(request.url()).pathname === '/api/agent-triggers'
      ? {triggers: saved} : {trigger: saved[0]});
    const {expected_version, ...body} = request.postDataJSON();
    writes.push({expected_version, ...body});
    saved[0] = {...(saved[0] ?? {}), ...(body.changes ?? body), version: writes.length, revision: writes.length, deleted: false};
    return answer({trigger: saved[0], ack: {configuration_saved: true, readback_verified: true, worker_started: false}});
  });
  await page.goto(origin + '/routinen');
  const view = page.locator('[data-mile201-schedules]'), offer = view.locator('[data-schedules-care]');
  const list = view.locator('[data-schedules-list]'), form = view.locator('[data-schedules-form]');
  const refresh = () => view.locator('[data-schedules-refresh]').click();
  const confirm = form.locator('[name=confirm_check]'), save = form.locator('[type=submit]');
  const fits = async box => assert.ok(await box.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await offer.locator('button').waitFor({timeout: 6500});
  assert.match(await offer.innerText(), en ? /Check backup receipts/ : /Sicherungsbelege prüfen/);
  assert.match(await offer.innerText(), /mile201 · 0\.1\.0 · a{12}/);
  await fits(offer);
  await offer.locator('button').click();
  assert.ok(!await form.locator('[name=agent]').isVisible() && !await form.locator('[name=text]').isVisible());
  assert.equal(await form.locator('[name=kind]').inputValue(), 'daily');
  assert.equal(await confirm.isChecked(), false);
  await save.click();
  assert.equal(writes.length, 0);
  await view.locator('[data-schedules-close]').click();
  await offer.locator('button').click();
  await form.locator('[name=time]').fill('08:15');
  await confirm.check();
  await fits(form);
  await save.click();
  await list.locator('[data-key^=pause]').click();
  await list.locator('[data-key^=resume]').waitFor();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], {expected_version: 1, changes: {enabled: false}});
  assert.equal(writes[0].payload.source_revision, 'a'.repeat(40));
  assert.equal(writes[0].executor, 'maintenance');
  assert.equal(writes[0].schedule.time, '08:15');
  assert.equal(writes[0].payload.confirm, true);
  assert.equal(writes[0].payload.title, undefined);
  available = status();
  await refresh();
  await list.getByText(en ? /Source removed/ : /Herkunft entfernt/).waitFor();
  assert.equal(await list.locator('button').count(), 1);
  assert.equal(await offer.isVisible(), false);
  available = careStatus({source_revision: 'b'.repeat(40)});
  await refresh();
  await list.locator('[data-key^=rebind]').click();
  assert.equal(await confirm.isChecked(), false);
  assert.match(await form.innerText(), /a{12}/);
  assert.match(await form.innerText(), /b{12}/);
  assert.equal(await form.locator('[name=time]').inputValue(), '08:15');
  await confirm.check();
  last = {due_at: '2026-12-30T06:00:00Z', task_id: null, checked: true, reason_code: null};
  await save.click();
  await list.getByText(en ? /up to date/ : /sind aktuell/).waitFor();
  assert.equal(writes.length, 3);
  assert.equal(writes[2].expected_version, 2);
  assert.equal(writes[2].changes.enabled, true);
  assert.equal(writes[2].changes.payload.source_revision, 'b'.repeat(40));
  assert.equal(writes[2].changes.schedule.time, '08:15');
  await fits(list);
  available = careStatus({reason_code: 'backup_provider_not_configured'});
  await refresh();
  await offer.getByText(en ? /No backups/ : /keine Sicherung/).waitFor();
  assert.equal(await offer.locator('button').count(), 0);
  assert.equal(writes.length, 3);
  await list.getByText(en ? 'Blocked' : 'Blockiert', {exact: true}).waitFor();
  assert.equal(await list.getByText(en ? 'Active' : 'Aktiv', {exact: true}).count(), 0);
  assert.equal(await list.getByText(en ? 'Next' : 'Als Nächstes', {exact: true}).count(), 0);
  // A second device chose the later occurrence of 02:25 in Berlin, with sub-minute precision.
  const original = {kind: 'once', at: '2040-10-28T02:25:37.123+01:00'};
  saved[0] = {...saved[0], schedule: original, enabled: false};
  available = careStatus({source_revision: 'c'.repeat(40)});
  await refresh();
  await list.locator('[data-key^=rebind]').click();
  assert.equal(await confirm.isChecked(), false);
  await confirm.check();
  await save.click();
  await list.locator('[data-key^=pause]').waitFor();
  assert.equal(writes.length, 4);
  assert.deepEqual(writes.at(-1).changes.schedule, original);
});

test('maintenance cannot promise a run between source loss and the next pause', () => {
  const offer = maintenanceOffer(careStatus());
  const draft = maintenanceConfig(offer, trigger().schedule, true);
  const next = {next_due_at: '2026-12-30T06:00:00Z', last: null};
  for (const other of [null, {...offer, source_revision: 'c'.repeat(40)}, {...offer, reason_code: 'backup_configuration_invalid'}]) {
    const {rows, state} = describeTrigger(trigger(draft), next, ZONE, other);
    assert.deepEqual([state.id, state.label], ['unavailable', 'Blockiert']);
    assert.ok(!rows.some(row => row.label === 'Als Nächstes'));
  }
  assert.equal(describeTrigger(trigger(draft), next, ZONE, offer).state.id, 'ready');
});

test('a confirmed maintenance appointment keeps the original second and time offset unless edited', () => {
  for (const at of ['2040-10-28T02:25:37.123+01:00', '2040-10-28T02:25:37.123+02:00', '2040-11-18T15:40:09Z']) {
    const original = {kind: 'once', at};
    const shown = formFromSchedule(original);
    assert.deepEqual(scheduleFromForm(shown, ZONE, original), original);
    const edited = {...shown, at: '2040-11-20T08:30'};
    assert.deepEqual(scheduleFromForm(edited, ZONE, original), {kind: 'once', at: new Date(edited.at).toISOString()});
  }
  const elapsed = {kind: 'once', at: '2010-11-18T15:40:09Z'};
  assert.throws(() => scheduleFromForm(formFromSchedule(elapsed), ZONE, elapsed));
});
