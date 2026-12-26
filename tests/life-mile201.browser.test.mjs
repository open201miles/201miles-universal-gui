// /life on mile201: appointments with text ids, routines for the whole day, and nothing that mile201 cannot do.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };

for (const [lang, all, day, routine, quarterly] of [['de', 'Ganztägig', 'Tagesansicht', 'Deine Routinen', 'Vierteljährlich'], ['en', 'All day', 'Day', 'Your routines', 'Quarterly']])
test('calendar and routines on mile201: ' + lang, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: lang === 'en' ? 1280 : 360});
  const calls = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  await page.addInitScript(lang => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', lang);
  }, lang);
  let events = [
    {id: '0a1b2c3d', title: 'Dentist', start_datetime: today() + ' 09:30:00', calendar_id: 'gesundheit', origin: 'user', status: 'open', is_routine: false},
    {id: 'routine_7', title: 'Water the plants', start_datetime: today(), calendar_id: 'routinen', origin: 'user', is_routine: true},
  ];
  const plants = {id: 7, name: 'Water the plants', category: 'Home', interval_type: 'quartal', interval_value: 1, priority: 2,
    next_due_at: today(), is_active: true, is_due_today: true, is_overdue: false};
  await page.route(origin + '/api/**', async request => {
    const {pathname} = new URL(request.request().url()), method = request.request().method();
    calls.push(method + ' ' + pathname);
    if (pathname === '/api/gui/capabilities') return request.fulfill({json: {
      schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11,
      endpoints: ['complete', 'reopen'].map(action => ({
        method: 'POST', path: '/api/calendar/events/{id}/' + action, available: true, kind: 'write',
      })),
      gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46}, pages: [{path: '/life', status: 'configured'}]}});
    if (pathname === '/api/calendar/profiles') return request.fulfill({json: {profiles: [{id: 'user', name: 'Nutzerkalender', color: '#38bdf8', count: 0}]}});
    if (pathname.endsWith('/complete') && method === 'POST') {
      events = events.map(e => pathname.endsWith('/' + e.id + '/complete') ? {...e, status: 'done'} : e);
      return request.fulfill({json: {ok: true, id: '0a1b2c3d', status: 'done'}});
    }
    if (pathname.endsWith('/reopen') && method === 'POST') {
      events = events.map(e => pathname.endsWith('/' + e.id + '/reopen') ? {...e, status: 'open'} : e);
      return request.fulfill({json: {ok: true, id: '0a1b2c3d', status: 'open'}});
    }
    if (pathname.endsWith('/clone')) return request.fulfill({status: 422, json: {detail: 'invalid_entry'}});
    if (method === 'DELETE') { events = events.filter(e => !pathname.endsWith(e.id)); return request.fulfill({json: {ok: true}}); }
    if (pathname === '/api/calendar/events') return request.fulfill({json: {events, count: events.length}});
    if (pathname === '/api/routines') return request.fulfill({json: {success: true, routines: [plants], stats: {total: 1, active: 1, due_today: 1, overdue: 0}}});
    return request.fallback();
  });
  await page.goto(origin + '/life');
  await page.getByRole('button', {name: day, exact: true}).click();
  const slots = page.locator('#day-timeline-slots');
  await slots.getByText('Water the plants').waitFor();
  assert.equal(await slots.locator('.day-slot-time').first().innerText(), all);
  // A routine is ticked off in its own list, so only the appointment can be edited here.
  assert.equal(await slots.locator('[data-open-silo-action]').count(), 1);
  assert.equal(await slots.locator('[data-toggle-event-status]').count(), 1);
  assert.equal(await slots.locator('[data-event-status-badge]').textContent(), lang === 'en' ? 'Open' : 'Offen');
  // Completing an event uses /complete and never deletes it.
  await slots.locator('[data-toggle-event-status]').click();
  await slots.locator('[data-event-id="0a1b2c3d"][data-event-status="done"]').waitFor();
  assert.equal(await slots.locator('[data-event-status-badge]').textContent(), lang === 'en' ? 'Done' : 'Erledigt');
  assert.ok(calls.includes('POST /api/calendar/events/0a1b2c3d/complete'));
  assert.equal(calls.filter(c => c.startsWith('DELETE ')).length, 0);
  // Reopening uses /reopen and keeps the appointment visible.
  await slots.locator('[data-toggle-event-status]').click();
  await slots.locator('[data-event-id="0a1b2c3d"][data-event-status="open"]').waitFor();
  assert.ok(calls.includes('POST /api/calendar/events/0a1b2c3d/reopen'));
  assert.equal(calls.filter(c => c.startsWith('DELETE ')).length, 0);
  // Status filter hides open appointment when Done is selected, keeping routines visible.
  await page.locator('#cal-status-filter').selectOption('done');
  assert.equal(await slots.locator('[data-event-id="0a1b2c3d"]').count(), 0);
  assert.equal(await slots.getByText('Water the plants').count(), 1);
  await page.locator('#cal-status-filter').selectOption('all');
  await slots.locator('[data-open-silo-action]').click();
  await page.getByRole('button', {name: lang === 'en' ? 'Copy' : 'Klonen', exact: true}).click();
  const feedback = page.locator('#silo-action-feedback');
  await feedback.filter({hasText: 'HTTP 422'}).waitFor();
  assert.doesNotMatch(await feedback.innerText(), /invalid_entry/);
  // The pointer rests on the lower edge, where a control that moves on hover would flicker.
  const box = await page.locator('#btn-delete-event').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 0.5);
  await page.locator('#btn-delete-event').click();
  await slots.getByText('Dentist').waitFor({state: 'detached'});
  assert.ok(calls.includes('DELETE /api/calendar/events/0a1b2c3d'));

  await page.getByRole('button', {name: routine, exact: true}).click();
  assert.match(await page.locator('.routine-meta').innerText(), new RegExp(quarterly));
  for (const tab of ['aufgaben', 'finanzen', 'balance', 'gesundheit']) assert.equal(await page.locator(`[data-tab="${tab}"]`).isVisible(), false, tab);
  assert.equal(await page.locator('#life-agenda-panel').isVisible(), false);
  assert.deepEqual(calls.filter(call => /agenda|life\/providers|financial|health/.test(call)), []);
  if (lang === 'en') {
    assert.doesNotMatch(await page.locator('.life-container').innerText(), /[äöüß]|Termin(?!Pilot)|Kalender|fällig/i);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  assert.deepEqual(errors, []);
});

test('a shared host loads agenda and agents even when the page script is late', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'shared', calls});
  let late = 0;
  await page.route(origin + '/_astro/life*.js', async request => {
    late++;
    await new Promise(resolve => setTimeout(resolve, 1500));
    return request.fallback();
  });
  calls.length = 0;
  await page.goto(origin + '/life');
  await page.waitForLoadState('networkidle');
  assert.ok(late, 'the page has its own script');
  assert.equal(calls.filter(path => path === '/api/agenda').length, 1, calls.filter(path => path.startsWith('/api/')).join(' '));
});

test('an older calendar keeps the appointment menu without offering incomplete status actions', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  const writes = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', 'de');
  });
  await page.route(origin + '/api/**', async request => {
    const {pathname} = new URL(request.request().url());
    if (request.request().method() !== 'GET' && pathname.startsWith('/api/calendar/')) writes.push(pathname);
    if (pathname === '/api/gui/capabilities') return request.fulfill({json: {
      schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 9,
      endpoints: [
        {method: 'POST', path: '/api/calendar/events/{id}/complete', available: true},
        {method: 'POST', path: '/api/calendar/events/{id}/reopen', available: false},
      ],
      gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
      pages: [{path: '/life', status: 'configured'}]}});
    if (pathname === '/api/calendar/profiles') return request.fulfill({json: {profiles: []}});
    if (pathname === '/api/calendar/events') return request.fulfill({json: {events: [
      {id: 'event-1', title: 'Geburtstag', start_datetime: today() + ' 09:30:00',
        calendar_id: 'user', origin: 'user', status: 'open', is_routine: false},
    ]}});
    return request.fallback();
  });
  await page.goto(origin + '/life');
  await page.getByRole('button', {name: 'Tagesansicht', exact: true}).click();
  const slots = page.locator('#day-timeline-slots');
  await slots.getByText('Geburtstag').waitFor();
  assert.equal(await slots.locator('[data-toggle-event-status]').count(), 0);
  await slots.locator('[data-open-silo-action]').click();
  await page.locator('#modal-event-silo-action').waitFor();
  assert.equal(await page.locator('#btn-toggle-event-status').isVisible(), false);
  assert.equal(await page.evaluate(() => window.toggleCalendarEventStatus('event-1', 'complete')), false);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});
