import {pair, workspaceEnglish} from './workspace-copy.mjs';

const integer = n => Number.isSafeInteger(n) && n >= 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const successful = data => record(data) && ['ok', 'success'].every(key => !Object.hasOwn(data, key) || data[key] === true);
const shape = (value, fields) => record(value) && Object.keys(value).length === fields.length
  && fields.every(field => Object.hasOwn(value, field));
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value.slice(0, 4) !== '0000'
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
function requireMatch(ok) {
  if (!ok) throw new Error('incomplete Life summary');
}

export function acceptsAgenda(data, horizon) {
  const keys = ['id', 'title', 'weight', 'priority', 'horizon', 'status', 'progress', 'category', 'deadline'];
  const percent = n => integer(n) && n <= 100;
  return successful(data) && data.available === true && data.source === 'agenda_json'
    && Array.isArray(data.items) && data.count === data.items.length && data.count <= 100
    && data.items.every(item => shape(item, keys) && typeof item.title === 'string' && item.title.trim().length > 0
      && ['id', 'category', 'priority', 'status'].every(field => typeof item[field] === 'string')
      && (item.deadline === null || typeof item.deadline === 'string')
      && ['short', 'mid', 'long'].includes(item.horizon) && (horizon === 'all' || item.horizon === horizon)
      && percent(item.weight) && percent(item.progress))
    && new Set(data.items.map(item => item.id)).size === data.count;
}

function statusText(state) {
  if (state === 'not_granted') return pair('Nicht freigegeben', 'Not enabled for this device');
  if (state === 'missing') return pair('Quelle fehlt', 'Source missing');
  return pair('Derzeit nicht verfügbar', 'Currently unavailable');
}

function cards(place, values) {
  const list = document.createElement('dl');
  list.className = 'life-count-grid';
  for (const [section, title, text, state = 'measured'] of values) {
    const card = document.createElement('div');
    card.dataset.section = section;
    card.dataset.state = state;
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = title;
    value.textContent = text;
    card.append(label, value);
    list.append(card);
  }
  place.replaceChildren(list);
}

const fields = {
  accounts: ['total', 'with_balance'],
  credits: ['total', 'active', 'unknown'],
  subscriptions: ['total', 'active', 'confirmed', 'unconfirmed', 'unverified', 'unknown'],
  mail: ['total', 'ignored'],
  household: ['income', 'expenses'],
  wishlist: ['total', 'review_due'],
};

function readableCounts(data) {
  requireMatch(shape(data, Object.keys(fields)));
  for (const [name, keys] of Object.entries(fields)) {
    const row = data[name];
    if (row?.state !== 'measured') {
      requireMatch(shape(row, ['state']) && ['not_granted', 'missing', 'unavailable'].includes(row.state));
      continue;
    }
    requireMatch(shape(row, ['state', ...keys]) && keys.every(key => integer(row[key])));
    if (name === 'accounts') requireMatch(row.with_balance <= row.total);
    if (name === 'credits' || name === 'subscriptions') requireMatch(row.active + row.unknown <= row.total);
    if (name === 'subscriptions') requireMatch(row.confirmed + row.unconfirmed + row.unverified === row.active);
    if (name === 'mail') requireMatch(row.ignored <= row.total);
    if (name === 'wishlist') requireMatch(row.review_due <= row.total);
  }
}

function showFinance(place, data) {
  readableCounts(data);
  const en = workspaceEnglish();
  const labels = {
    accounts: pair('Konten', 'Accounts'),
    credits: pair('Kredite', 'Credit agreements'),
    subscriptions: pair('Abos', 'Subscriptions'),
    mail: pair('Finanzmails', 'Finance emails'),
    household: pair('Haushaltsbuch', 'Household records'),
    wishlist: pair('Wunschliste', 'Wishlist'),
  };
  const measure = {
    accounts: r => pair('{0} gesamt · {1} mit Saldo', '{0} total · {1} with balances', en, r.total, r.with_balance),
    credits: r => pair('{0} gesamt · {1} aktiv · {2} ungeklärt',
      '{0} total · {1} active · {2} unknown', en, r.total, r.active, r.unknown),
    subscriptions: r => pair('{0} gesamt · {1} aktiv · davon {2} bestätigt · {3} ohne Aktivstatus',
      '{0} total · {1} active · {2} of these confirmed · {3} without activity status',
      en, r.total, r.active, r.confirmed, r.unknown),
    mail: r => pair('{0} erfasst · {1} davon ignoriert', '{0} recorded · {1} ignored', en, r.total, r.ignored),
    household: r => pair('{0} Einnahmen · {1} Ausgaben', '{0} income entries · {1} expense entries', en,
      r.income, r.expenses),
    wishlist: r => pair('{0} Wünsche · {1} zur Prüfung', '{0} wishes · {1} due for review', en,
      r.total, r.review_due),
  };
  const rows = Object.entries(labels).map(([name, label]) => {
    const row = data[name];
    return [name, label, row.state === 'measured' ? measure[name](row) : statusText(row.state), row.state];
  });
  cards(place, rows);
  const measured = rows.some(row => row[3] === 'measured');
  place.dataset.source = measured ? 'measured' : 'unavailable';
  return measured ? pair('Anzahlen aus der freigegebenen Kopie. Währung und Budgetziel sind nicht hinterlegt.',
    'Counts from the approved copy. Currency and budget target are unspecified.')
    : pair('Keine der Quellen liefert derzeit Messwerte.', 'No source currently supplies measured counts.');
}

function showHealth(place, data) {
  const h = data?.health_energy;
  requireMatch(h?.zero_pii === true && h.local_only === true);
  if (h.data_source === 'empty_configured') {
    requireMatch(shape(h, ['zero_pii', 'local_only', 'data_source', 'reason_code'])
      && h.reason_code === 'health_store_not_created_yet');
    place.dataset.source = 'empty_configured';
    return pair('Die freigegebene lokale Kopie liegt noch nicht vor.', 'The approved local copy is not present yet.');
  }
  requireMatch(h.data_source === 'measured'
    && shape(h, ['zero_pii', 'local_only', 'data_source', 'spoon_budget', 'active_entries_count',
      'upcoming_exams_30d', 'last_recorded_at'])
    && [h.active_entries_count, h.upcoming_exams_30d].every(v => v === null || integer(v))
    && (h.spoon_budget === null || (integer(h.spoon_budget) && h.spoon_budget >= 1 && h.spoon_budget <= 10))
    && (h.last_recorded_at === null || day(h.last_recorded_at)));
  cards(place, [
    ['energy', pair('Energie', 'Energy'), h.spoon_budget === null ? '–' : h.spoon_budget + ' / 10'],
    ['exams', pair('Untersuchungen in 30 Tagen', 'Exams within 30 days'), h.upcoming_exams_30d ?? '–'],
    ['entries', pair('Aktive Einträge', 'Active entries'), h.active_entries_count ?? '–'],
    ['recorded', pair('Letzter Eintrag', 'Last record'), h.last_recorded_at ?? '–'],
  ]);
  place.dataset.source = 'measured';
  return pair('Nur lokale Kennzahlen. Ein Strich steht für einen fehlenden Messwert.',
    'Local summary only. A dash indicates a missing measurement.');
}

async function loadCounts(place, status, getCounts, show) {
  if (place.getAttribute('aria-busy') === 'true') return;
  place.setAttribute('aria-busy', 'true');
  place.replaceChildren();
  place.dataset.source = 'loading';
  status.textContent = pair('Kennzahlen werden geladen …', 'Loading counts…');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await getCounts(controller.signal);
    requireMatch(response.ok);
    const data = await response.json();
    requireMatch(!controller.signal.aborted && successful(data));
    status.textContent = show(place, data);
  } catch {
    place.dataset.source = 'unavailable';
    place.replaceChildren();
    status.textContent = pair('Die Quelle lässt sich derzeit nicht prüfen. Öffne den Bereich erneut.',
      'This source could not be verified. Reopen this section to retry.');
  } finally {
    clearTimeout(timeout);
    place.removeAttribute('aria-busy');
  }
}

export function loadFinance() {
  return loadCounts(document.getElementById('life-finance-counts'), document.getElementById('life-finance-status'),
    signal => fetch('/api/life/finance', {method: 'GET', cache: 'no-store', redirect: 'error', signal}), showFinance);
}

export function loadHealth() {
  const panel = document.getElementById('inline-health-module-panel');
  panel.querySelector('h3').textContent = pair('Gesundheit und Energie', 'Health and energy');
  panel.querySelector('.card-desc').textContent = pair('Zusammenfassung ohne Diagnosetexte',
    'Summary without diagnostic text');
  document.getElementById('health-provider-badge').textContent = pair('Nur lokal', 'Local only');
  return loadCounts(document.getElementById('health-energy-summary'), document.getElementById('health-provider-status'),
    signal => fetch('/api/life/overview', {method: 'GET', cache: 'no-store', redirect: 'error', signal}), showHealth);
}
