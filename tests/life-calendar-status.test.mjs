import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {workspaceCopy} from '../src/lib/workspace-copy.mjs';

const root = new URL('../', import.meta.url);
const page = readFileSync(new URL('src/pages/life.astro', root), 'utf8');

function extractBlock(startMarker, endMarker) {
  const start = page.indexOf(startMarker);
  const end = page.indexOf(endMarker, start);
  assert.ok(start !== -1 && end > start, `Block nicht gefunden: ${startMarker} .. ${endMarker}`);
  return page.slice(start, end);
}

function makeEl(id = '', initialValue = '') {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    value: initialValue,
    disabled: false,
    className: '',
    textContent: '',
    dataset: {},
    innerHTML: '',
    classList: {
      hidden: false,
      add(cls) { if (cls === 'hidden') this.hidden = true; },
      remove(cls) { if (cls === 'hidden') this.hidden = false; },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    addEventListener(type, fn) { listeners.set(type, fn); },
    click() { return listeners.get('click')?.({currentTarget: this}); },
    querySelectorAll() { return []; },
  };
}

function createHarness({events = [], fetchImpl, confirmImpl = () => true, statusFilter = 'all'} = {}) {
  const elements = {
    'cal-status-filter': makeEl('cal-status-filter', statusFilter),
    'cal-source-user': Object.assign(makeEl('cal-source-user'), {checked: true}),
    'cal-source-system': Object.assign(makeEl('cal-source-system'), {checked: true}),
    'cal-source-unknown': Object.assign(makeEl('cal-source-unknown'), {checked: true}),
    'calendar-load-status': makeEl('calendar-load-status'),
    'silo-action-status-badge': makeEl('silo-action-status-badge'),
    'btn-toggle-event-status': makeEl('btn-toggle-event-status'),
    'silo-action-feedback': makeEl('silo-action-feedback'),
    'silo-action-event-summary': makeEl('silo-action-event-summary'),
    'silo-action-target': makeEl('silo-action-target', 'user'),
    'modal-event-silo-action': makeEl('modal-event-silo-action'),
    'day-timeline-slots': makeEl('day-timeline-slots'),
    'day-view-date-title': makeEl('day-view-date-title'),
    'day-event-count': makeEl('day-event-count'),
  };
  const refreshed = [];
  const doc = {
    getElementById: (id) => elements[id] ?? null,
    querySelectorAll: () => [],
  };
  const ctx = vm.createContext({
    document: doc,
    _eventStatusAvailable: true,
    fetch: fetchImpl,
    encodeURIComponent,
    confirm: confirmImpl,
    lifeText: (text) => text,
    eventCount: (n) => (n === 1 ? '1 Termin' : `${n} Termine`),
    lifeApiFetch: fetchImpl,
    MONTH_NAMES: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
    DEFAULT_CAL_PROFILE_MAP: {user: {name: 'Nutzer'}, gesundheit: {name: 'Gesundheit'}, routinen: {name: 'Routinen'}},
    _currentDate: new Date(2027, 2, 1),
    _loadedEvents: events,
    loadCalendarProfiles: async () => { refreshed.push('profiles'); },
    loadCalendarEvents: async () => { refreshed.push('events'); elements['calendar-load-status'].textContent = ''; },
  });

  // Load escapeHtml + status helpers + visibleCalendarEvents + eventHour + renderDayView + modal/status functions
  vm.runInContext(extractBlock('function escapeHtml(t)', '// ── CALENDAR STATE & 4-VIEW RENDERER ──'), ctx);
  vm.runInContext(extractBlock('function eventHour(event)', '// ── 2. WOCHENANSICHT ──'), ctx);
  vm.runInContext(extractBlock('let _siloActionEventId = null;', 'async function submitNewEvent()'), ctx);
  return {ctx, elements, refreshed};
}

test('life.astro markup separates status toggle from delete and exposes status filter', () => {
  assert.match(page, /id="cal-status-filter"/);
  for (const val of ['all', 'open', 'done', 'cancelled']) {
    assert.match(page, new RegExp(`<option value="${val}"`));
  }
  const modalStart = page.indexOf('id="modal-event-silo-action"');
  const modalEnd = page.indexOf('<style>', modalStart);
  const modal = page.slice(modalStart, modalEnd);

  const statusRowStart = modal.indexOf('id="silo-action-status-row"');
  const statusRowEnd = modal.indexOf('id="silo-action-controls"', statusRowStart);
  assert.ok(statusRowStart > 0 && statusRowEnd > statusRowStart);
  const statusRow = modal.slice(statusRowStart, statusRowEnd);
  assert.match(statusRow, /id="silo-action-status-badge"/);
  assert.match(statusRow, /id="btn-toggle-event-status"/);
  assert.doesNotMatch(statusRow, /btn-delete-event/);

  const controlsStart = modal.indexOf('id="silo-action-controls"');
  const feedbackStart = modal.indexOf('id="silo-action-feedback"', controlsStart);
  const controls = modal.slice(controlsStart, feedbackStart);
  assert.doesNotMatch(controls, /btn-delete-event/, 'Delete button must stay outside silo move controls');

  const afterFeedback = modal.slice(feedbackStart);
  assert.match(afterFeedback, /id="btn-delete-event"/);
  assert.match(afterFeedback, /border-top:\s*1px solid var\(--border\)/);
});

test('getEventStatusMeta and eventMatchesStatusFilter handle all statuses and keep routines visible', () => {
  const {ctx, elements} = createHarness();
  assert.deepEqual(
    ['open', 'planned', 'tentative', 'done', 'completed', 'cancelled', 'canceled', undefined, 'custom'].map((s) => {
      const m = ctx.getEventStatusMeta({status: s});
      return [m.key, m.label, m.isDone];
    }),
    [
      ['open', 'Offen', false],
      ['planned', 'Geplant', false],
      ['tentative', 'Vorläufig', false],
      ['done', 'Erledigt', true],
      ['done', 'Erledigt', true],
      ['cancelled', 'Abgebrochen', false],
      ['cancelled', 'Abgebrochen', false],
      ['open', 'Offen', false],
      ['custom', 'custom', false],
    ],
  );

  const openEv = {id: '1', status: 'open', is_routine: false};
  const plannedEv = {id: '2', status: 'planned', is_routine: false};
  const doneEv = {id: '3', status: 'done', is_routine: false};
  const cancelEv = {id: '4', status: 'cancelled', is_routine: false};
  const routineEv = {id: 'routine_1', status: 'done', is_routine: true};

  elements['cal-status-filter'].value = 'open';
  assert.equal(ctx.eventMatchesStatusFilter(openEv), true);
  assert.equal(ctx.eventMatchesStatusFilter(plannedEv), true);
  assert.equal(ctx.eventMatchesStatusFilter(doneEv), false);
  assert.equal(ctx.eventMatchesStatusFilter(cancelEv), false);
  assert.equal(ctx.eventMatchesStatusFilter(routineEv), true);

  elements['cal-status-filter'].value = 'done';
  assert.equal(ctx.eventMatchesStatusFilter(openEv), false);
  assert.equal(ctx.eventMatchesStatusFilter(doneEv), true);
  assert.equal(ctx.eventMatchesStatusFilter(cancelEv), false);
  assert.equal(ctx.eventMatchesStatusFilter(routineEv), true);

  elements['cal-status-filter'].value = 'cancelled';
  assert.equal(ctx.eventMatchesStatusFilter(cancelEv), true);
  assert.equal(ctx.eventMatchesStatusFilter(doneEv), false);
  assert.equal(ctx.eventMatchesStatusFilter(routineEv), true);
});

test('toggleCalendarEventStatus calls /complete and /reopen without touching DELETE or confirm', async () => {
  const calls = [];
  let confirmCalls = 0;
  const ev = {id: 'evt/1 a', title: 'Arzt', calendar_id: 'gesundheit', start_datetime: '2027-03-01 09:00:00', origin: 'user', status: 'open', is_routine: false};
  const {ctx, elements, refreshed} = createHarness({
    events: [ev],
    confirmImpl: () => { confirmCalls++; return false; },
    fetchImpl: async (url, opts) => {
      calls.push({url, method: opts?.method});
      const next = url.endsWith('/complete') ? 'done' : 'open';
      ev.status = next;
      return {ok: true, json: async () => ({ok: true, id: ev.id, status: next})};
    },
  });

  ctx.openEventSiloModal(ev.id);
  assert.equal(elements['silo-action-status-badge'].textContent, 'Offen');
  assert.equal(elements['btn-toggle-event-status'].dataset.eventStatusAction, 'complete');

  const btn = makeEl('inline-btn');
  const okComplete = await ctx.toggleCalendarEventStatus(ev.id, 'complete', null, btn);
  assert.equal(okComplete, true);
  assert.deepEqual(calls, [{url: '/api/calendar/events/evt%2F1%20a/complete', method: 'POST'}]);
  assert.equal(confirmCalls, 0);
  assert.equal(btn.disabled, false);
  assert.equal(elements['calendar-load-status'].textContent, 'Als erledigt markiert.');
  assert.equal(elements['silo-action-status-badge'].textContent, 'Erledigt');
  assert.equal(elements['btn-toggle-event-status'].dataset.eventStatusAction, 'reopen');
  assert.equal(elements['btn-toggle-event-status'].textContent, 'Wieder öffnen');
  assert.equal(elements['btn-toggle-event-status'].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(refreshed, ['events']);

  const okReopen = await ctx.toggleCalendarEventStatus(ev.id, 'reopen', elements['silo-action-feedback'], btn);
  assert.equal(okReopen, true);
  assert.deepEqual(calls[1], {url: '/api/calendar/events/evt%2F1%20a/reopen', method: 'POST'});
  assert.equal(confirmCalls, 0);
  assert.equal(elements['silo-action-feedback'].textContent, 'Wieder geöffnet.');
  assert.equal(elements['silo-action-status-badge'].textContent, 'Offen');
  assert.equal(elements['btn-toggle-event-status'].dataset.eventStatusAction, 'complete');
  assert.equal(elements['btn-toggle-event-status'].getAttribute('aria-pressed'), 'false');
});

test('toggleCalendarEventStatus guards routines/read-only events and reports errors honestly', async () => {
  const calls = [];
  const events = [
    {id: 'routine_7', title: 'Gießen', is_routine: true, status: 'open'},
    {id: 'ro-1', title: 'System', read_only: true, status: 'open'},
    {id: 'evt-404', title: 'Fehlt', is_routine: false, status: 'open'},
    {id: 'evt-401', title: 'Auth', is_routine: false, status: 'open'},
    {id: 'evt-500', title: 'Boom', is_routine: false, status: 'open'},
    {id: 'evt-net', title: 'Offline', is_routine: false, status: 'open'},
  ];
  const {ctx, elements} = createHarness({
    events,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('evt-404')) return {ok: false, status: 404, json: async () => ({})};
      if (url.includes('evt-401')) return {ok: false, status: 401, json: async () => ({})};
      if (url.includes('evt-500')) return {ok: false, status: 500, json: async () => ({})};
      throw new Error('offline');
    },
  });

  assert.equal(await ctx.toggleCalendarEventStatus('routine_7', 'complete'), false);
  assert.equal(await ctx.toggleCalendarEventStatus('ro-1', 'complete'), false);
  assert.equal(calls.length, 0);

  const btn = makeEl();
  assert.equal(await ctx.toggleCalendarEventStatus('evt-404', 'complete', null, btn), false);
  assert.equal(elements['calendar-load-status'].textContent, 'Dieser Eintrag wurde nicht gefunden.');
  assert.equal(btn.disabled, false);

  assert.equal(await ctx.toggleCalendarEventStatus('evt-401', 'complete', null, btn), false);
  assert.equal(elements['calendar-load-status'].textContent, 'Bitte über die Geräteanmeldung anmelden.');

  assert.equal(await ctx.toggleCalendarEventStatus('evt-500', 'complete', null, btn), false);
  assert.equal(elements['calendar-load-status'].textContent, 'Status konnte nicht geändert werden (HTTP 500).');

  assert.equal(await ctx.toggleCalendarEventStatus('evt-net', 'complete', null, btn), false);
  assert.equal(elements['calendar-load-status'].textContent, 'Status konnte wegen eines Netzwerkfehlers nicht geändert werden.');
});

test('deleteCalendarEvent stays separate and aborts when confirmation is cancelled', async () => {
  const calls = [];
  let allow = false;
  const ev = {id: 'evt-del', title: 'Löschbar', calendar_id: 'user', start_datetime: '2027-03-01 10:00:00', origin: 'user', status: 'open', is_routine: false};
  const {ctx} = createHarness({
    events: [ev],
    confirmImpl: () => allow,
    fetchImpl: async (url, opts) => {
      calls.push({url, method: opts?.method});
      return {ok: true, json: async () => ({ok: true})};
    },
  });

  ctx.openEventSiloModal('evt-del');
  await ctx.deleteCalendarEvent();
  assert.equal(calls.length, 0);

  allow = true;
  await ctx.deleteCalendarEvent();
  assert.deepEqual(calls, [{url: '/api/calendar/events/evt-del', method: 'DELETE'}]);
});

test('renderDayView renders escaped status badges and separate toggle/edit actions', () => {
  const events = [
    {id: 'e1', title: 'Zahnarzt <img src=x>', start_datetime: '2027-03-01 09:00:00', calendar_id: 'gesundheit', origin: 'user', status: 'done', is_routine: false},
    {id: 'e2', title: 'Meeting', start_datetime: '2027-03-01 11:00:00', calendar_id: 'user', origin: 'user', status: 'planned', is_routine: false},
    {id: 'routine_1', title: 'Gießen', start_datetime: '2027-03-01', calendar_id: 'routinen', origin: 'user', status: 'open', is_routine: true},
  ];
  const {ctx, elements} = createHarness({events});
  ctx.renderDayView();
  const html = elements['day-timeline-slots'].innerHTML;

  assert.match(html, /data-event-id="e1" data-event-status="done"/);
  assert.match(html, /event-status-done/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img src=x>/);
  assert.match(html, /data-toggle-event-status="e1" data-event-status-action="reopen" aria-pressed="true"/);
  assert.match(html, /Wieder öffnen/);

  assert.match(html, /data-event-id="e2" data-event-status="planned"/);
  assert.match(html, /Geplant/);
  assert.match(html, /data-toggle-event-status="e2" data-event-status-action="complete" aria-pressed="false"/);
  assert.match(html, /Als erledigt markieren/);

  assert.doesNotMatch(html, /data-toggle-event-status="routine_1"/);
  assert.doesNotMatch(html, /data-open-silo-action="routine_1"/);
});

test('workspaceCopy translates all new calendar status labels without German leftovers', () => {
  for (const [de, en] of [
    ['Geplant', 'Planned'],
    ['Vorläufig', 'Tentative'],
    ['Als erledigt markieren', 'Mark as done'],
    ['Als erledigt markiert.', 'Marked as done.'],
    ['Wieder geöffnet.', 'Reopened.'],
    ['Dieser Eintrag wurde nicht gefunden.', 'This entry was not found.'],
    ['Status konnte wegen eines Netzwerkfehlers nicht geändert werden.', 'Could not update the status because of a network error.'],
    ['Status konnte nicht geändert werden (HTTP 404).', 'Could not update the status (HTTP 404).'],
  ]) {
    const out = workspaceCopy(de, true);
    assert.equal(out, en);
    assert.doesNotMatch(out, /[äöüß]|Termin|Kalender/i);
  }
});

test('absent status capability prevents a write even if a stale button is clicked', async () => {
  const calls = [];
  const {ctx} = createHarness({events: [{id: 'open-1', status: 'open'}], fetchImpl: (...args) => calls.push(args)});
  ctx._eventStatusAvailable = false;
  assert.equal(await ctx.toggleCalendarEventStatus('open-1', 'complete'), false);
  assert.equal(await ctx.toggleCalendarEventStatus('open-1', 'reopen'), false);
  assert.deepEqual(calls, []);
});
