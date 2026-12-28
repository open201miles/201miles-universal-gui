/* This is a read-only catalog. Role drafts always use verified library templates. */
import {pair} from './workspace-copy.mjs';

const record = data => data !== null && typeof data === 'object' && !Array.isArray(data);
const token = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,79}$/.test(value);
const label = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit * 2
  && Array.from(value).length <= limit
  && !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(value);

export function offersPublicSkills(endpoints) {
  const reads = Array.isArray(endpoints)
    ? endpoints.filter(e => e?.method === 'GET' && e.path === '/api/modules/skill-catalog') : [];
  return reads.length === 1 && reads[0].available === true && reads[0].auth === 'device-bearer';
}

function rowValid(entry) {
  return record(entry) && [entry.type, entry.category, entry.name].every(token)
    && entry.id === [entry.type, entry.category, entry.name].join(':')
    && ['stable', 'active', 'beta', 'draft'].includes(entry.status)
    && typeof entry.version === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(entry.version)
    && label(entry.description, 1600) && record(entry.translations)
    && Object.keys(entry.translations).length <= 64
    && Object.entries(entry.translations).every(([lang, fields]) =>
      /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(lang) && record(fields)
        && label(fields.title, 180) && label(fields.description, 1600));
}

export async function readPublicSkills(signal) {
  const response = await fetch('/api/modules/skill-catalog', {method: 'GET', cache: 'no-store', redirect: 'error', signal});
  if (!response.ok) throw new Error('Catalog unavailable');
  const data = await response.json();
  if (!record(data) || data.schema !== 'mile201.public-skills.v1' || data.authority !== 'none'
      || ['ok', 'success'].some(key => Object.hasOwn(data, key) && data[key] !== true)
      || typeof data.revision !== 'string' || !/^[0-9a-f]{40}$/.test(data.revision)
      || !Array.isArray(data.entries) || data.entries.length !== data.count || data.count > 5000
      || !data.entries.every(rowValid) || new Set(data.entries.map(row => row.name)).size !== data.count) {
    throw new Error('Catalog not verified');
  }
  return data;
}

const normalize = text => text.normalize('NFKC').toLowerCase().trim();
const matches = (entry, query) => !query || [
  entry.name, entry.id, entry.version, entry.status, entry.description,
  ...Object.values(entry.translations).flatMap(locale => [locale.title, locale.description]),
].some(value => normalize(value).includes(query));

function localized(entry, language) {
  const locales = entry.translations;
  return locales[language] || locales[language.split('-')[0]] || locales.en || locales.de || Object.values(locales)[0];
}

export function publicSkillCards(document, list, report, templates, search, limit) {
  const language = document.documentElement.lang.toLowerCase();
  const query = normalize(search);
  const items = report.entries.filter(entry => matches(entry, query));
  const status = {
    draft: pair('Entwurf', 'Draft'), active: pair('Aktiv', 'Active'),
    stable: pair('Stabil', 'Stable'), beta: 'Beta',
  };
  const make = (name, value) => {
    const node = document.createElement(name);
    node.textContent = value;
    return node;
  };
  const cards = items.slice(0, limit).map(entry => {
    const text = localized(entry, language);
    const card = document.createElement('article');
    card.dataset.publicSkill = entry.name;
    card.dir = 'auto';
    const match = entry.status === 'active' && templates.some(t => t.component_id === entry.id && t.skill_id === entry.name
      && t.source_revision === report.revision);
    card.dataset.roleMatch = String(match);
    const badge = make('small', status[entry.status] + ' · ' + entry.version);
    const key = make('code', entry.id);
    key.dir = 'ltr';
    card.append(badge, make('strong', text?.title || entry.name), key, make('p', text?.description || entry.description));
    if (match) card.append(make('small', pair('Auch als installierte Skillrolle vorhanden', 'Also listed as an installed skill role')));
    return card;
  });
  list.replaceChildren(...cards);
  const message = pair('{0} von {1} Einträgen · Stand {2}', '{0} of {1} entries · Revision {2}',
    undefined, cards.length, items.length, report.revision.slice(0, 8));
  return {message, total: items.length};
}
