// SPDX-License-Identifier: MIT
// Draws the locks and rules of mile201 as simple lists. What cannot be read is unknown, never "nothing is locked".
import {parseLocks, parseRegistry} from '../lib/governance-readers.mjs';
import {createGovernanceRequest} from '../lib/governance-request.mjs';
import {pair} from '../lib/workspace-copy.mjs';

const KINDS = {
  policy: () => pair('Regel', 'Rule'),
  rule: () => pair('Regel', 'Rule'),
  decision: () => pair('Entscheidung', 'Decision'),
  evidence: () => pair('Nachweis', 'Evidence'),
  'decision-candidate': () => pair('Vorschlag', 'Suggestion'),
};
const LISTS = {
  locks: {
    load: request => request.load('/api/governance/locks', parseLocks,
      (_url, {signal}) => fetch('/api/governance/locks', {method: 'GET', cache: 'no-store', signal})),
    title: () => pair('Sperren', 'Locks'),
    about: () => pair('Eine Sperre sagt den Agenten, dass an einer Stelle gerade gearbeitet wird. Dort sollen sie nichts ändern.',
      'A lock tells the agents that someone is working in a place. They should not change anything there.'),
    empty: () => pair('Zurzeit ist nichts gesperrt.', 'Nothing is locked right now.'),
    unknown: () => pair('Die Sperren konnten nicht geladen werden. Es kann trotzdem etwas gesperrt sein.',
      'Could not load the locks. Something may still be locked.'),
    row: lock => [lock.scope ?? lock.name, lock.scope ? lock.name : ''],
  },
  rules: {
    load: request => request.load('/api/governance/policy-registry', parseRegistry,
      (_url, {signal}) => fetch('/api/governance/policy-registry', {method: 'GET', cache: 'no-store', signal})),
    title: () => pair('Regeln', 'Rules'),
    about: () => pair('Hier stehen deine eingetragenen Regeln und Entscheidungen. Die Liste zeigt nicht, ob ein Agent sich daran hält.',
      'Here are the rules and decisions you have entered. The list does not show whether an agent follows them.'),
    empty: () => pair('Es sind noch keine Regeln eingetragen.', 'No rules have been entered yet.'),
    unknown: () => pair('Die Regeln konnten nicht geladen werden.', 'Could not load the rules.'),
    row: rule => [rule.title ?? rule.id, KINDS[rule.kind]?.() ?? ''],
  },
};

function node(tag, content = '') {
  const element = document.createElement(tag);
  element.textContent = content;
  return element;
}

export function mountPlainGovernance(connected) {
  const box = document.querySelector('[data-plain-governance]'), technical = document.querySelector('[data-plain-technical]');
  const names = box.dataset.plainGovernance.split(' ').filter(connected);
  const heading = node('h1'), reload = node('button');
  reload.type = 'button';
  reload.className = 'btn btn-sm';
  const parts = names.map(name => {
    const part = {...LISTS[name], result: {state: 'loading'}, heading: names.length > 1 ? node('h2') : heading,
      lead: node('p'), status: node('p'), list: node('ul')};
    part.status.setAttribute('role', 'status');
    part.list.dataset.list = name;
    const request = createGovernanceRequest(result => { part.result = result; draw(); });
    part.reload = () => part.load(request);
    return part;
  });

  function draw() {
    heading.textContent = pair('Regeln und Sperren', 'Rules and locks');
    reload.textContent = pair('Aktualisieren', 'Refresh');
    technical.querySelector('summary').textContent = pair('Technische Angaben', 'Technical details');
    for (const part of parts) {
      const {state, model} = part.result;
      part.heading.textContent = part.title();
      part.lead.textContent = part.about();
      const status = {loading: () => pair('Wird geladen …', 'Loading…'), ok: () => '', empty: part.empty}[state] ?? part.unknown;
      if (part.status.textContent !== status()) part.status.textContent = status();
      // With a missing folder (partial) the locks found elsewhere still count.
      const rows = state === 'ok' || model?.availability === 'partial' ? model.rows : [];
      part.list.hidden = !rows.length;
      part.list.replaceChildren(...rows.map(row => {
        const [title, note] = part.row(row), item = node('li'), name = node('span', title);
        name.dir = 'auto';
        item.append(name);
        if (note) item.append(node('small', note));
        return item;
      }));
    }
  }

  box.append(heading, ...parts.flatMap(part => [part.heading, part.lead, part.status, part.list]), reload);
  technical.append(document.querySelector('#main-content [data-source]'));
  technical.open = new URLSearchParams(location.search).has('tab');
  box.hidden = technical.hidden = false;
  reload.addEventListener('click', () => parts.forEach(part => part.reload()));
  window.addEventListener('bach-locale-change', draw);
  draw();
  parts.forEach(part => part.reload());
}
