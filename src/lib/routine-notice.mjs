import {bindConsumerDevice} from './consumer-api-auth.mjs';
import {getWorkspace} from './workspace-host.mjs';
import {pageEnglish, pair} from './workspace-copy.mjs';

const path = '/api/routines/notice';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const version = value => Number.isSafeInteger(value) && value > 0;
const date = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);
const chat = value => typeof value === 'string' && /^[1-9][0-9]{0,15}$/.test(value) && Number(value) < 2 ** 52;
const exact = (obj, keys) => obj && !Array.isArray(obj) && typeof obj === 'object' &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const fields = ['state', 'target', 'messages', 'trigger_id', 'agent_id', 'revision', 'profile_version',
  'blueprint_version', 'language', 'event', 'due_at'];
const states = {
  waiting: () => pair('Die Freigabe ist aktiv.', 'Permission is active.'),
  preparing: () => pair('Der Host bereitet die Meldung vor.', 'The host is preparing the notice.'),
  sending: () => pair('Der Versand hat begonnen. Ein Widerruf ist nicht mehr möglich.', 'Dispatch has started. It can no longer be cancelled.'),
  sent: () => pair('Telegram hat die Meldung angenommen. Ob sie gelesen wurde, ist unbekannt.', 'Telegram accepted the notice. Read status is unknown.'),
  skipped: () => pair('Für diesen Termin war keine Meldung nötig.', 'This appointment needed no notice.'),
  expired: () => pair('Die Freigabe ist abgelaufen.', 'Permission expired.'),
  changed: () => pair('Die Auswahl hat sich geändert. Die Freigabe ist beendet.', 'The selection changed. Permission ended.'),
  revoked: () => pair('Die Freigabe ist widerrufen.', 'Permission was revoked.'),
  unconfirmed: () => pair('Zustellung unklar. Prüfe deinen Chat. Der Host sendet nicht erneut.',
    'Delivery is uncertain. Check your chat. The host will not send it again.'),
};
const texts = {
  de: ['Ein geplanter Lauf ist abgeschlossen. Prüfe das Ergebnis in mile201.',
    'Ein geplanter Lauf ist fehlgeschlagen. Prüfe den Status in mile201.',
    'Ein geplanter Lauf ist fällig. Öffne mile201 für die Details.'],
  en: ['A scheduled run has finished. Check the result in mile201.',
    'A scheduled run failed. Check the status in mile201.', 'A scheduled run is due. Open mile201 for details.'],
};
const choices = {
  result: () => pair('Abschluss oder endgültiger Fehler', 'Completion or final failure'),
  error: () => pair('Nur endgültige Fehler', 'Only final failures'),
  due: () => pair('Erinnerung bei Fälligkeit', 'Reminder when due'),
};

function requireTrue(condition) {
  if (!condition) throw new Error('unconfirmed notice');
}

function available(snapshot) {
  const endpoints = snapshot.capabilities?.endpoints;
  return snapshot.host === 'mile201' && Array.isArray(endpoints) &&
    ['GET', 'POST'].every(method => {
      const match = endpoints.filter(row => row?.path === path && row.method === method);
      return match.length === 1 && match[0].auth === 'device-bearer' && match[0].available === true &&
        match[0].kind === (method === 'GET' ? 'read' : 'action');
    });
}

function valid(receipt, preview = false) {
  if (!exact(receipt, fields.concat(preview ? ['offer', 'expires_in', 'window_seconds'] : ['id', 'expires_at'])) ||
      !exact(receipt.target, ['bot_id', 'chat_id']) || !chat(receipt.target.bot_id) || !chat(receipt.target.chat_id) ||
      typeof receipt.trigger_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,127}$/.test(receipt.trigger_id) ||
      typeof receipt.agent_id !== 'string' || !/^system-blueprint-[1-9][0-9]{0,17}$/.test(receipt.agent_id) ||
      ![receipt.revision, receipt.profile_version, receipt.blueprint_version].every(version) ||
      !date(receipt.due_at) || !['de', 'en'].includes(receipt.language) ||
      typeof receipt.event !== 'string' || !Object.hasOwn(choices, receipt.event)) return false;
  const lines = texts[receipt.language];
  const wanted = receipt.event === 'result' ? lines.slice(0, 2) : [lines[receipt.event === 'due' ? 2 : 1]];
  if (JSON.stringify(receipt.messages) !== JSON.stringify(wanted)) return false;
  const due = Date.parse(receipt.due_at);
  if (preview) return receipt.state === 'preview' && uuid(receipt.offer) && receipt.expires_in === 120 &&
    receipt.window_seconds === 604800 && due > Date.now() && due <= Date.now() + 604800000;
  if (typeof receipt.state !== 'string' || !Object.hasOwn(states, receipt.state) || !uuid(receipt.id) ||
      !date(receipt.expires_at)) return false;
  const until = Date.parse(receipt.expires_at);
  const now = Date.now();
  if (until <= due || until > now + 604920000) return false;
  if (receipt.state === 'expired') return until <= now;
  if (waiting(receipt.state) && until <= now) return false;
  // Revocation and changes to a schedule can precede the appointment. Delivery cannot.
  return due <= now || ['waiting', 'revoked', 'changed'].includes(receipt.state);
}

const matches = (a, b) => fields.every(key => key === 'state' || key === 'target' ||
  JSON.stringify(a[key]) === JSON.stringify(b[key])) &&
  a.target.chat_id === b.target.chat_id && a.target.bot_id === b.target.bot_id;
const waiting = state => state === 'waiting' || state === 'preparing';
const allowRevoke = data => waiting(data.state) && Date.parse(data.expires_at) > Date.now();

function node(parent, tag, label, name) {
  const part = document.createElement(tag);
  if (label) part.textContent = label;
  if (name) part.setAttribute('data-notice-' + name, '');
  parent.append(part);
  return part;
}

function button(parent, name, label, fn, primary = false) {
  const item = node(parent, 'button', label, name);
  item.type = 'button';
  item.className = 'btn' + (primary ? ' btn-primary' : '');
  item.addEventListener('click', fn);
  return item;
}

function select(parent, name, title, items) {
  const label = node(parent, 'label', title);
  const control = node(label, 'select', '', name);
  for (const [value, text] of items) node(control, 'option', text).value = value;
  return control;
}

function describe(parent, data) {
  const target = pair('Bot {0} · Privater Chat {1}', 'Bot {0} · Private chat {1}',
    undefined, data.target.bot_id, data.target.chat_id);
  const time = stamp => new Date(stamp).toLocaleString(undefined, {timeZoneName: 'short'});
  node(parent, 'p', target);
  node(parent, 'p', [data.trigger_id, data.agent_id, time(data.due_at)].join(' · '));
  node(parent, 'p', pair('Mögliche Meldungen auf {0}', 'Possible notices in {0}', undefined,
    data.language === 'de' ? pair('Deutsch', 'German') : pair('Englisch', 'English')));
  const messages = node(parent, 'ul');
  for (const text of data.messages) node(messages, 'li', text);
  if (data.expires_at && waiting(data.state)) {
    node(parent, 'p', pair('Gültig bis {0} oder bis zum Neustart des Hosts.',
      'Valid until {0} or until the host restarts.', undefined, time(data.expires_at)));
  }
}

export function routineNotice(panel) {
  const device = bindConsumerDevice();
  const summary = panel.querySelector('summary');
  const box = panel.querySelector('[data-notice-body]');
  let offered = false, running = false, version = 0, entries = [], timer;
  const current = () => device?.current() && window.bachDeviceFetchInstalled &&
    panel.isConnected && !document.getElementById('bach-device-login-needed');
  const live = seq => seq === version && offered && panel.open && !panel.hidden && current();
  const clear = () => {
    version++;
    running = false;
    clearTimeout(timer);
    box.replaceChildren();
    box.removeAttribute('aria-busy');
  };
  function deny() {
    clear();
    offered = false;
    panel.hidden = true;
    panel.open = false;
  }
  function refresh() {
    button(box, 'refresh', pair('Status prüfen', 'Check status'), loadNotice);
  }
  function fail() {
    clear();
    node(box, 'p', pair('Der Host hat den Status nicht bestätigt. Prüfe ihn vor einer weiteren Freigabe.',
      'The host did not confirm the status. Check it before granting permission again.'), 'error')
      .setAttribute('role', 'alert');
    refresh();
  }
  async function request(seq, body) {
    requireTrue(live(seq));
    const args = {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)};
    const reply = body
      ? await fetch('/api/routines/notice', {...args, method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
      : await fetch('/api/routines/notice', {...args, method: 'GET'});
    if (!current() || reply.status === 401 || reply.status === 403) deny();
    requireTrue(live(seq) && reply.status === 200 && reply.headers.get('X-GUI-Auth-Mode') === 'device' &&
      reply.headers.get('Cache-Control') === 'no-store');
    const data = await reply.json();
    requireTrue(live(seq));
    return data;
  }
  async function run(work) {
    if (!current()) return deny();
    if (running || !live(version)) return;
    clear();
    let seq = version;
    running = true;
    box.setAttribute('aria-busy', 'true');
    node(box, 'p', pair('Status wird geprüft …', 'Checking status…'));
    try {
      const result = await work(seq);
      if (!current()) return deny();
      if (!live(seq)) return;
      clear();
      seq = version;
      result();
    } catch {
      if (!current()) deny();
      else if (live(seq)) fail();
    }
  }
  const loadNotice = () => run(async seq => {
    const data = await request(seq);
    requireTrue((exact(data, ['state']) && data.state === 'idle') || valid(data));
    return () => display(data);
  });

  function display(data) {
    if (data.state !== 'idle') {
      requireTrue(valid(data));
      node(box, 'p', states[data.state](), 'status');
      describe(box, data);
    }
    refresh();
    if (waiting(data.state)) {
      const shown = version;
      const revoke = () => run(async seq => {
        requireTrue(allowRevoke(data));
        const reply = await request(seq, {action: 'revoke', id: data.id});
        requireTrue(exact(reply, ['id', 'state']) && reply.id === data.id && reply.state === 'revoked');
        const latest = await request(seq);
        requireTrue(valid(latest) && latest.id === data.id && latest.state === 'revoked' &&
          latest.expires_at === data.expires_at && matches(data, latest));
        return () => display(latest);
      });
      button(box, 'revoke', pair('Freigabe widerrufen', 'Revoke permission'), () => {
        if (shown === version) void revoke();
      });
      timer = setTimeout(() => {
        if (!current()) deny();
        else if (live(shown)) fail();
      }, Math.max(0, Date.parse(data.expires_at) - Date.now()));
      return;
    }
    if (data.state === 'sending') return;
    if (!entries.length) {
      node(box, 'p', pair('Wähle zuerst einen aktiven Zeitplan für einen deiner Agenten.',
        'You need an active schedule for one of your agents.'));
      return;
    }
    const group = node(box, 'div', '', 'choices');
    const schedule = select(group, 'schedule', pair('Zeitplan', 'Schedule'),
      entries.map(entry => [entry.trigger_id, entry.label]));
    const event = select(group, 'event', pair('Meldung', 'Notice'),
      Object.entries(choices).map(([key, label]) => [key, label()]));
    button(group, 'preview', pair('Vorschau öffnen', 'Preview notice'), () => {
      const item = entries.find(entry => entry.trigger_id === schedule.value);
      if (!item || !Object.hasOwn(choices, event.value)) return fail();
      const requestFields = {trigger_id: item.trigger_id, agent_id: item.agent_id, revision: item.revision,
        event: event.value, language: pageEnglish() ? 'en' : 'de'};
      const started = Date.now();
      void run(async seq => {
        const data = await request(seq, {action: 'preview', ...requestFields});
        requireTrue(valid(data, true) && Object.entries(requestFields).every(([key, value]) => data[key] === value)
          && data.profile_version === item.profile_version && data.blueprint_version === item.blueprint_version);
        return () => preview(data, item, requestFields, started);
      });
    });
  }

  function preview(data, item, requestFields, started) {
    node(box, 'strong', item.label);
    describe(box, data);
    node(box, 'p', pair('Nur für diesen Termin. Die Freigabe endet nach sieben Tagen oder beim Neustart des Hosts. ' +
      'Telegram erfährt das Ereignis und seinen Zeitpunkt. Aufgaben und Antworten bleiben lokal.',
      'This appointment only. Permission expires in seven days or when the host restarts. ' +
      'Telegram learns about the event and its timing. Tasks and replies stay local.'));
    const check = node(box, 'label');
    const consent = node(check, 'input', '', 'confirm');
    consent.type = 'checkbox';
    consent.checked = false;
    check.append(document.createTextNode(pair(' Ich erlaube eine Meldung an diesen privaten Chat.',
      ' I allow one notice to this private chat.')));
    const deadline = Math.min(started + data.expires_in * 1000, Date.parse(data.due_at));
    const send = button(box, 'allow', pair('Einmal freigeben', 'Allow once'), () => {
      if (!current()) return deny();
      if (!consent.checked || send.disabled || !box.contains(send)) return;
      if (Date.now() >= deadline) return fail();
      void run(async seq => {
        const ack = await request(seq, {action: 'allow', ...requestFields, offer: data.offer, confirm: true});
        requireTrue(valid(ack) && ack.state === 'waiting' && matches(data, ack));
        const latest = await request(seq);
        requireTrue(valid(latest) && latest.id === ack.id && matches(ack, latest) &&
          latest.expires_at === ack.expires_at);
        return () => display(latest);
      });
    }, true);
    send.disabled = true;
    consent.addEventListener('change', () => { send.disabled = !consent.checked; });
    button(box, 'back', pair('Zurück', 'Back'), loadNotice);
    timer = setTimeout(fail, Math.max(0, deadline - Date.now()));
    consent.focus({preventScroll: true});
  }

  function update(triggers, agents) {
    if (!current()) return deny();
    const next = [];
    for (const trigger of triggers || []) {
      const agent = agents.find(a => a.id === trigger.agent_id);
      if (trigger.executor !== 'agent' || trigger.enabled !== true || trigger.deleted !== false ||
          agent?.deviceProfile !== true || !Number.isSafeInteger(agent.blueprint_version) || agent.blueprint_version < 1) continue;
      const title = typeof trigger.payload?.title === 'string' ? trigger.payload.title : '';
      next.push({trigger_id: trigger.id, agent_id: agent.id, revision: trigger.revision,
        profile_version: agent.profile_version, blueprint_version: agent.blueprint_version,
        label: [title, agent.name, trigger.id, agent.id].filter(Boolean).join(' · ')});
    }
    const changed = JSON.stringify(next) !== JSON.stringify(entries);
    entries = next;
    if (changed && panel.open) {
      clear();
      void loadNotice();
    }
  }

  function label() {
    summary.textContent = pair('Einmalige Telegram-Meldung', 'One-time Telegram notice');
  }
  panel.addEventListener('toggle', () => {
    clear();
    if (panel.open) void loadNotice();
  });
  window.addEventListener('pagehide', () => { clear(); panel.open = false; });
  window.addEventListener('storage', event => { if (device?.affectedBy(event)) deny(); });
  for (const event of ['focus', 'pageshow']) window.addEventListener(event, () => { if (!current()) deny(); });
  window.addEventListener('bach-locale-change', () => {
    if (!current()) return deny();
    label();
    clear();
    panel.open = false;
  });
  getWorkspace().then(snapshot => {
    if (!current() || !available(snapshot)) return deny();
    offered = true;
    label();
    panel.hidden = false;
  }).catch(deny);
  return update;
}
