// Installed templates are untrusted presentation data. Submit only the selected source coordinates.
import {consistentModule, installedSkills} from '../lib/installed-roles.mjs';
import {confirmedAgentReply} from '../lib/agent-permissions.mjs';
import {pair, plain} from '../lib/workspace-copy.mjs';

export const previewPath = '/api/agent-studio/route-preview';
const sha = /^[a-f0-9]{40}$/;
const styleNames = {
  neutral: () => pair('Neutral', 'Neutral'), brief: () => pair('Knapp', 'Concise'),
  steps: () => pair('Schritt für Schritt', 'Step by step'), detailed: () => pair('Ausführlich', 'Detailed'),
};

export function installedChoices(templates) {
  if (!Array.isArray(templates)) return [];
  const verified = installedSkills(templates);
  const count = new Map(), groups = new Map();
  for (const t of templates) if (t?.id) count.set(t.id, 1 + (count.get(t.id) || 0));
  for (const t of templates) {
    if (t?.draft_available !== true || count.get(t.id) !== 1 || typeof t.source_revision !== 'string' || !sha.test(t.source_revision)
        || typeof t.label !== 'string' || typeof t.role_id !== 'string' || !t.role_id
        || !['module_manifest_role', 'skill_frontmatter_role'].includes(t.source)
        || t.id !== t.module_id + ':' + t.role_id || typeof t.prompt_text !== 'string' || !t.prompt_text.trim()) continue;
    if (t.source === 'skill_frontmatter_role' ? !verified.has(t) : !consistentModule(t)) continue;
    if (!groups.has(t.role_id)) groups.set(t.role_id, []);
    groups.get(t.role_id).push(t);
  }
  return [...groups.values()];
}

export function sameChoices(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((r, i) =>
    r.id === b[i]?.id && r.source_revision === b[i]?.source_revision && r.style === b[i]?.style);
}

function node(tag, value, data) {
  const item = document.createElement(tag);
  if (value) item.textContent = value;
  if (data) item.dataset[data] = '';
  return item;
}

function control(tag, title, data) {
  const label = node('label');
  label.append(node('span', title), node(tag, '', data));
  return label;
}

function button(label, data, primary = false) {
  const action = node('button', label, data);
  action.type = 'button';
  action.className = 'btn' + (primary ? ' btn-primary' : '');
  return action;
}

function sourceName(t) {
  return t.skill_id ? 'Skill · ' + t.skill_id : pair('Modul', 'Module') + ' · ' + t.module_id;
}

function reviewView(part, skills) {
  const review = part.skill_review;
  if (review === undefined) return null;
  const direct = part.skill_id;
  const endpoint = part.status === 'resolved' && direct && skills.has(direct);
  if (!confirmedAgentReply(review) || review.authority !== 'none' || !Array.isArray(review.candidates)
      || review.candidates.length > skills.size || new Set(review.candidates).size !== review.candidates.length
      || review.candidates.some(name => name === direct || !skills.has(name))
      || (direct && !endpoint)) throw Error('unverified');
  const phrases = [];
  if (part.status === 'resolved' && !direct) phrases.push(pair('Kein direkter Skill.', 'No direct skill.'));
  switch (review.state) {
    case 'verified':
      if (!endpoint || part.skill_state !== 'installed') throw Error('unverified');
      phrases.push(pair('ControlCenter bestätigt', 'ControlCenter confirms') + ' $' + direct + '.');
      break;
    case 'no_endpoint':
      if (direct || part.status !== 'resolved' || part.skill_state !== 'no_endpoint') throw Error('unverified');
      break;
    case 'no_inventory':
      if (skills.size) throw Error('unverified');
      break;
    case 'selection_required':
      if (part.status === 'resolved') throw Error('unverified');
      break;
    case 'not_configured':
    case 'unavailable':
      phrases.push(review.state === 'not_configured'
        ? pair('ControlCenter ist nicht eingerichtet.', 'ControlCenter is not configured.')
        : pair('Abgleich mit ControlCenter derzeit nicht möglich.', 'ControlCenter check unavailable.'));
      break;
    default: throw Error('unverified');
  }
  if (review.candidates.length) phrases.push(pair('Unbestätigte Vorschläge', 'Unconfirmed suggestions')
    + ' · ' + review.candidates.map(name => '$' + name).join(', '));
  return phrases.length ? node('small', phrases.join(' '), 'skillReview') : null;
}

function resultView(result, choices, templates, selected) {
  const skills = new Set(templates.filter(t => t.source === 'skill_frontmatter_role'
    && typeof t.skill_id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t.skill_id)
    && choices.some(c => c.id === t.id && c.source_revision === t.source_revision)).map(t => t.skill_id));
  if (!confirmedAgentReply(result) || result.schema !== 'mile201.route-preview.v1' || result.authority !== 'none'
      || !Array.isArray(result.parts) || !result.parts.length || result.parts.length > 9
      || result.status !== (result.parts.length > 1 ? 'split' : result.parts[0]?.status)
      || (selected && (result.parts.length !== 1 || result.parts[0]?.source_ref !== selected
        || result.parts[0].reason !== 'explicit' || result.status !== 'resolved'))) throw Error('unverified');
  // A repeated clause may use the same chat. A different source must never inherit its history.
  const chats = new Map(), bindings = new Map();
  const list = node('ol');
  for (const part of result.parts) {
    if (!confirmedAgentReply(part) || part.authority !== 'none') throw Error('unverified');
    if (part.status !== 'resolved' && (part.source_ref != null || part.source_revision != null
        || part.chat_slot_id != null || part.skill_id != null
        || (part.skill_state != null && part.skill_state !== 'unverified'))) throw Error('unverified');
    const line = node('li');
    if (part.status === 'resolved') {
      const match = choices.find(c => c.id === part.source_ref && c.source_revision === part.source_revision && c.style === part.style);
      const role = templates.find(r => r.id === match?.id);
      if (!role || (part.skill_id ?? null) !== (role.skill_id ?? null)
          || part.skill_state !== (role.skill_id ? 'installed' : 'no_endpoint')
          || typeof part.chat_slot_id !== 'string' || !/^library-[0-9a-f]{64}$/.test(part.chat_slot_id)
          || (chats.has(match) && chats.get(match) !== part.chat_slot_id)
          || (bindings.has(part.chat_slot_id) && bindings.get(part.chat_slot_id) !== match)) throw Error('unverified');
      chats.set(match, part.chat_slot_id);
      bindings.set(part.chat_slot_id, match);
      line.append(node('strong', role.label), node('span', sourceName(role) + ' · ' + (
        part.reason === 'explicit' ? pair('Direkt ausgewählt', 'Selected directly')
        : part.reason === 'fixed_role' ? pair('Einzige zugewiesene Rolle', 'Only assigned role')
        : pair('Fachlich passend', 'Matches your request'))));
      line.append(node('small', pair('Für Aufgaben am Anfang ergänzen', 'Prefix a task with') + '  @' + role.id));
      const link = node('a', pair('Mit dieser Rolle chatten', 'Chat with this role'), 'roleChat');
      link.href = '/chat?role=' + encodeURIComponent(part.chat_slot_id);
      line.append(link);
    } else if (part.status === 'clarify') {
      line.append(node('strong', pair('Bitte die Fachrolle auswählen oder den Auftrag präzisieren.',
        'Choose a role or describe the request in more detail.')));
    } else if (part.status === 'missing') {
      line.append(node('strong', pair('Keine passende Quelle in der Auswahl.', 'No matching source selected.')));
    } else throw Error('unverified');
    const review = reviewView(part, skills);
    if (review) line.append(review);
    list.append(line);
  }
  return list;
}

export function mountAgentLibrary(root, {loadLibrary, plan, saveDraft, current, refresh, setUp}) {
  const summary = node('summary', pair('Agenten zusammenstellen', 'Build an agent'));
  const box = node('fieldset'), notice = node('div', '', 'roleNotice');
  notice.setAttribute('role', 'status');
  root.replaceChildren(summary, box, notice);
  root.hidden = false;
  let generation = 0, pending = false, disposed = false;

  function clear() {
    disposed = true;
    generation++;
    box.replaceChildren();
    notice.textContent = pair('Geräteanmeldung geändert. Bitte neu laden.', 'Device sign-in changed. Reload this page.');
  }

  function live(token) {
    if (!current() && !disposed) clear();
    return !disposed && token === generation;
  }
  window.addEventListener('storage', () => { if (!current()) clear(); });
  window.addEventListener('pagehide', () => { generation++; box.replaceChildren(); notice.replaceChildren(); });
  window.addEventListener('pageshow', event => { if (event.persisted && root.open && !box.children.length) void open(); });

  function failure(error) {
    if (error?.status === 401 || !current()) return clear();
    if (error?.code === 'agent_permissions_unconfirmed') {
      notice.textContent = pair('Der Host hat die Berechtigungen nicht bestätigt. Lade die Seite neu und richte den Agenten über die Rollenkarte ein.',
        'The host did not confirm the permission choices. Reload the page and set up the agent from its role card.');
      return;
    }
    notice.textContent = error?.status === 409
      ? pair('Die Rolle oder ihre Quelle wurde geändert. Lade die Bibliothek neu und prüfe die Versionen.',
        'The role or its source changed. Reload the library and check the versions.')
      : pair('Die Auswahl konnte nicht bestätigt werden. Prüfe vor einem neuen Versuch die gespeicherten Rollen.',
        'The selection could not be verified. Check your saved roles before retrying.');
  }

  async function open(saved = null) {
    if (pending || disposed) return;
    const token = ++generation;
    if (!live(token)) return;
    root.open = true;
    box.replaceChildren();
    notice.textContent = pair('Prüfe installierte Quellen …', 'Checking installed sources…');
    pending = true;
    try {
      const data = await loadLibrary();
      if (!live(token)) return;
      const groups = confirmedAgentReply(data) ? installedChoices(data.templates) : [];
      notice.textContent = '';
      if (!groups.length) {
        notice.textContent = pair('Keine geprüften Rollen verfügbar.', 'No verified roles available.');
        return;
      }
      showChoices(groups, saved, token);
    } catch (error) {
      if (live(token)) failure(error);
    } finally { pending = false; }
  }

  function showChoices(groups, saved, token) {
    const all = groups.flat(), inputs = new Map();
    const previous = saved?.role_bindings || [];
    const title = control('input', pair('Name deines Agenten', 'Agent name'), 'roleTitle');
    const name = title.lastChild;
    name.maxLength = 100;
    name.value = saved?.title || '';
    const grid = node('div', '', 'roleSources');
    const note = node('p', pair(
      'Wähle bis zu 16 Fachrollen. Name und Stil ändern weder die fachliche Auswahl noch die Werkzeugrechte.',
      'Choose up to 16 roles. Names and styles do not affect routing or tool permissions.'));
    box.append(title, note, grid);
    for (const group of groups) {
      const card = node('section');
      card.append(node('h3', group[0].label));
      if (group.length > 1) card.append(node('small', pair('Mehrere Quellen', 'Multiple sources')));
      for (const t of group) {
        const row = node('div');
        const label = node('label'), check = node('input', '', 'roleChoice');
        check.type = 'checkbox';
        check.value = t.id;
        const old = previous.find(c => c.id === t.id);
        check.checked = old?.source_revision === t.source_revision;
        const description = node('span', sourceName(t));
        description.append(node('small', t.role_id + ' · ' + t.source_revision.slice(0, 10)));
        label.append(check, description);
        const style = node('select', '', 'roleStyle');
        style.setAttribute('aria-label', pair('Stil', 'Style') + ' · ' + t.label + ' · ' + sourceName(t));
        for (const [value, labelText] of Object.entries(styleNames)) style.add(new Option(labelText(), value));
        style.value = Object.hasOwn(styleNames, old?.style) ? old.style : 'neutral';
        style.disabled = !check.checked;
        check.addEventListener('change', () => { style.disabled = !check.checked; });
        const detail = node('details');
        detail.append(node('summary', pair('Quelle prüfen', 'Inspect source')), node('code', t.source_revision));
        for (const items of [t.modes, t.providers]) if (Array.isArray(items) && items.length) detail.append(node('small', items.join(' · ')));
        detail.append(node('pre', t.prompt_text));
        row.append(label, style, detail);
        inputs.set(t.id, {check, style});
        card.append(row);
      }
      grid.append(card);
    }
    const stale = previous.filter(item => !all.some(t => t.id === item.id && t.source_revision === item.source_revision));
    for (const item of stale) box.append(node('p', pair('Frühere Quelle fehlt oder hat sich geändert. ',
      'Previous source removed or changed. ') + item.id + ' · ' + item.source_revision.slice(0, 10)));
    const task = control('textarea', pair('Testauftrag', 'Try a request'), 'roleTask');
    task.lastChild.maxLength = 16000;
    const selectLabel = control('select', pair('Fachrolle im Test', 'Test with'), 'roleSelection');
    const select = selectLabel.lastChild;
    const inspect = button(pair('Auswahl prüfen', 'Preview routing'), 'rolePreview');
    const preview = node('div', '', 'roleResult');
    preview.setAttribute('aria-live', 'polite');
    const confirm = node('label');
    const consent = node('input', '', 'confirmRoleChange');
    consent.type = 'checkbox';
    confirm.append(consent, node('span', pair('Die neue Auswahl für diese Version bestätigen.',
      'Confirm the new selection for this revision.')));
    const save = button(pair('Entwurf speichern', 'Save draft'), 'roleSave', true);
    const reset = button(pair('Neu beginnen', 'Start over'), 'roleReset');
    const actions = node('div', '', 'roleActions');
    actions.append(inspect, save, reset);
    box.append(task, selectLabel, preview, confirm, actions);
    const choices = () => all.filter(t => inputs.get(t.id).check.checked).map(t => ({
      id: t.id, source_revision: t.source_revision, style: inputs.get(t.id).style.value,
    }));
    function sync(event) {
      preview.replaceChildren();
      notice.replaceChildren();
      const selected = choices();
      const changed = !!saved && !sameChoices(previous, selected);
      if (event?.target?.matches('[data-role-choice],[data-role-style]')) consent.checked = false;
      confirm.hidden = !changed;
      if (!event || event.target.matches('[data-role-choice]')) {
        const keep = select.value;
        select.replaceChildren(new Option(pair('Automatisch', 'Automatic'), ''));
        for (const item of selected) {
          const t = all.find(role => role.id === item.id);
          select.add(new Option(t.label + ' · ' + sourceName(t), t.id));
        }
        if (selected.some(item => item.id === keep)) select.value = keep;
      }
      const invalid = !selected.length || selected.length > 16;
      inspect.disabled = invalid || !task.lastChild.value.trim();
      save.disabled = invalid || !name.value.trim() || (changed && !consent.checked);
      if (selected.length > 16) notice.textContent = pair('Höchstens 16 Rollen auswählen.', 'Choose at most 16 roles.');
    }
    box.oninput = sync;
    box.onchange = sync;
    sync();
    const run = async action => {
      if (pending || !live(token)) return;
      pending = box.disabled = true;
      // A new check or save invalidates the last source decision, including its chat link.
      preview.replaceChildren();
      notice.replaceChildren();
      try { await action(); }
      catch (error) { if (live(token)) failure(error); }
      finally { pending = box.disabled = false; }
    };
    reset.onclick = () => void open();
    inspect.onclick = () => run(async () => {
      const list = choices(), selected = select.value;
      const result = await plan({text: task.lastChild.value, role_bindings: list,
        ...(selected ? {selected} : {})});
      if (live(token)) preview.replaceChildren(resultView(result, list, all, selected));
    });
    save.onclick = () => run(async () => {
      const list = choices();
      const key = saved?.name || 'agent-' + [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
      const payload = {
        kind: 'role', is_template: 0, title: name.value.trim(), name: key, expected_version: saved?.version || 0,
        description: saved?.description || '', persona_role: saved?.persona_role || 'expert_role',
        persona_prompt: saved?.persona_prompt || plain(pair('Nutze die ausgewählte Fachrolle.', 'Use the selected role.')),
        module_role_origin: null, role_bindings: list, skills: saved?.skills || [], contractus: saved?.contractus || {},
        governance: saved?.governance || {}, modus: saved?.modus || '', animus_type: saved?.animus_type || '',
        ...(saved && !sameChoices(previous, list) ? {confirm_role_change: saved.content_sha256} : {}),
      };
      const receipt = await saveDraft(payload);
      if (!live(token)) return;
      if (receipt?.success !== true || !Number.isSafeInteger(receipt.id) || receipt.id < 1
          || receipt.version !== payload.expected_version + 1 || (saved && receipt.id !== saved.id)
          || !/^[0-9a-f]{64}$/.test(receipt.snapshot_sha256)) throw Error('unverified');
      const actual = await refresh(receipt.id);
      if (!live(token)) return;
      if (!actual || actual.id !== receipt.id || actual.name !== key || actual.title !== payload.title
          || actual.version !== receipt.version || actual.content_sha256 !== receipt.snapshot_sha256
          || !sameChoices(actual.role_bindings, list)) throw Error('unverified');
      box.replaceChildren();
      const activate = button(pair('Als Agent einrichten', 'Set up as agent'), 'roleActivate', true);
      activate.onclick = () => run(async () => { await setUp(actual); });
      const more = button(pair('Weiteren Entwurf anlegen', 'Create another draft'), 'roleMore');
      more.onclick = () => void open();
      notice.append(node('p', pair('Entwurf gespeichert. Die Einrichtung erfolgt im nächsten Schritt.',
        'Draft saved. Set up the agent in the next step.')), activate, more);
    });
  }
  root.addEventListener('toggle', () => {
    if (root.open && !box.children.length && !notice.childElementCount && !pending) void open();
  });
  return open;
}
