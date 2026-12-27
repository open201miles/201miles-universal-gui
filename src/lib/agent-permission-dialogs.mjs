// SPDX-License-Identifier: MIT
import {agentDisplayLabel} from './mile201-agents.mjs';
import {permissionFields, readRunResult, savePermissions} from './agent-permissions.mjs';
import {pair as local, writeCopy} from './workspace-copy.mjs';

export const permissionTitle = () => local('Berechtigungen', 'Permissions');
export const resultTitle = () => local('Ergebnis ansehen', 'View result');
const modeLabel = mode => ({
  none: local('Aus', 'Off'), private: local('Nur eigene Merksätze', "Only this agent's own notes"),
  shared: local('Nur gemeinsame Merksätze', 'Only shared agent notes'), both: local('Eigene und gemeinsame Merksätze', 'Own and shared agent notes'),
})[mode];
export const sharingNotice = () => local(
  'Nur ausdrücklich geteilte Merksätze sind für andere berechtigte Agenten auf diesem Gerät sichtbar. Keine persönlichen Daten eintragen.',
  'Only agent notes you explicitly share are visible to other authorized agents on this device. Do not enter personal data.');
const make = (tag, text = '') => Object.assign(document.createElement(tag), {textContent: text});
const action = text => Object.assign(make('button', text), {type: 'button', className: 'btn'});

export {panel as agentPanel};

function panel(title) {
  const box = make('dialog');
  box.setAttribute('aria-label', title);
  box.className = 'mile-task-dialog agent-panel';
  const header = make('header');
  header.className = 'mile-task-dialog-head';
  header.append(make('h2', title));
  const content = make('div');
  content.className = 'agent-panel-content';
  const actions = make('footer');
  actions.className = 'mile-task-dialog-actions';
  const close = action(local('Schließen', 'Close'));
  close.onclick = () => box.close();
  actions.append(close);
  box.append(header, content, actions);
  document.body.append(box);
  const controller = new AbortController();
  const dispose = () => {
    controller.abort();
    if (box.open) box.close();
    box.replaceChildren();
    box.remove();
  };
  box.addEventListener('close', dispose, {once: true});
  const active = () => box.open && box.isConnected && !controller.signal.aborted;
  async function bounded(operation) {
    let timer;
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('request timeout'));
          controller.abort();
        }, 8000);
      });
      return await Promise.race([operation(controller.signal), deadline]);
    } finally { clearTimeout(timer); }
  }
  return {box, content, actions, dispose, bounded, active};
}

export function editPermissions({name, policy, agent, previous, afterSave, onUnconfirmed, ...request}) {
  const {box, content, actions, dispose, bounded, active} = panel(permissionTitle() + ' · ' + name);
  const label = make('label', local('Gedächtnis', 'Memory'));
  const select = make('select');
  select.dataset.memoryMode = '';
  select.autofocus = true;
  for (const mode of policy.modes) select.add(new Option(modeLabel(mode), mode));
  if (agent && !policy.modes.includes(agent.memory_mode)) {
    const stored = new Option(modeLabel(agent.memory_mode), agent.memory_mode);
    stored.disabled = true;
    select.add(stored);
  }
  select.value = agent?.memory_mode ?? 'none';
  label.append(select);
  content.append(label);
  if (request.execution) {
    if (previous?.auto_work === true && previous.blueprint_version !== request.blueprintVersion) {
      content.append(make('p', local('Beim Rollenwechsel wird die Automatik ausgeschaltet.',
        'Changing the role turns off automatic work.')));
    }
    content.append(make('p', local('Prüfe bestehende Zeitpläne separat. Sie bleiben unverändert.',
      'Review existing schedules separately. They remain unchanged.')));
  }
  if (policy.reason) content.append(make('p', local('Das Gedächtnismodul unterstützt derzeit nur die angebotenen Optionen.',
    'Only the listed memory options are available on this host.')));
  const description = make('p');
  description.id = 'agent-memory-description';
  description.setAttribute('aria-live', 'polite');
  select.setAttribute('aria-describedby', description.id);
  const notice = make('p', sharingNotice());
  const explain = () => {
    if (!policy.modes.includes(select.value)) {
      description.textContent = local('Diese gespeicherte Freigabe wird derzeit nicht unterstützt. Wähle „Aus“, um sie zu entziehen.',
        'This saved permission is currently unsupported. Choose Off to revoke it.');
      notice.hidden = true;
      return;
    }
    description.textContent = select.value === 'none'
      ? local('Der Agent erhält seine Rolle und die aktuelle Aufgabe. Gespeicherte Merksätze bleiben außen vor.',
        'The agent receives its role and current task without stored agent notes.')
      : local('Der Agent erhält die ausgewählten Merksätze zusätzlich zu seiner Rolle und der aktuellen Aufgabe.',
        'The agent receives the selected agent notes along with its role and current task.');
    notice.hidden = !['shared', 'both'].includes(select.value);
  };
  select.onchange = explain;
  explain();
  content.append(description, notice);
  const tasks = Object.assign(make('input'), {type: 'checkbox', checked: policy.tasks && agent?.allow_task_context === true});
  tasks.dataset.allowTaskContext = '';
  if (policy.tasks) {
    const taskLabel = make('label');
    taskLabel.className = 'agent-context';
    taskLabel.append(tasks, local('Offene Aufgaben bei Zeitplänen einbeziehen', 'Include open tasks in scheduled runs'));
    const hint = make('p', local('Nur wenn der Zeitplan die Übersicht anfordert, erhält der Agent Titel, Priorität, Status und Alter anderer offener Aufgaben.',
      'Only when the schedule requests an overview does the agent receive the title, priority, status and age of other open tasks.'));
    hint.id = 'agent-context-description';
    tasks.setAttribute('aria-describedby', hint.id);
    content.append(taskLabel, hint);
  }
  const status = make('p');
  status.setAttribute('role', 'status');
  const save = action(local('Speichern', 'Save'));
  save.dataset.memorySave = '';
  save.classList.add('btn-primary');
  content.append(status);
  actions.append(save);
  if (agent) {
    const updateSave = () => {
      save.disabled = select.value === agent.memory_mode && (!policy.tasks || tasks.checked === agent.allow_task_context);
    };
    select.addEventListener('change', updateSave);
    tasks.addEventListener('change', updateSave);
    updateSave();
  }
  let pending = false;
  const uncertain = () => local('Speicherung nicht bestätigt. Bitte aktualisieren und die Berechtigungen prüfen.', 'Save not confirmed. Refresh and check permissions.');
  const report = message => {
    if (onUnconfirmed) onUnconfirmed(message);
    else {
      const studio = document.getElementById('studio-status');
      if (studio) writeCopy(studio, message);
    }
  };
  box.addEventListener('close', () => { if (pending) report(uncertain); }, {once: true});
  save.onclick = async () => {
    if (!active() || pending || save.disabled) return;
    pending = true;
    save.disabled = select.disabled = tasks.disabled = true;
    writeCopy(status, uncertain);
    try {
      const version = await bounded(signal => savePermissions({...request, policy, profile: agent ?? previous,
        permissions: permissionFields(policy, select.value, tasks.checked, agent)}, undefined, signal));
      if (!active()) return;
      pending = false;
      dispose();
      await afterSave(version);
    } catch (error) {
      if (!box.open || !box.isConnected) return;
      pending = false;
      const message = () => error.code === 'agent_schedule_active'
        ? local('Pausiere aktive Zeitpläne vor dem Rollenwechsel. Setze sie danach bewusst fort.', 'Pause active schedules before changing the role. Resume them explicitly afterwards.')
        : error.code === 'agent_schedule_check_unavailable'
          ? local('Zeitpläne konnten nicht geprüft werden. Prüfe sie vor dem Rollenwechsel.', 'Schedules could not be checked. Review them before changing the role.')
          : error.status === 409
            ? local('Ein Lauf ist aktiv oder die Einstellungen wurden geändert. Bitte aktualisieren.', 'A run is active or settings changed. Refresh and try again.')
            : uncertain();
      content.replaceChildren(status);
      writeCopy(status, message);
      save.remove();
      report(message);
    }
  };
  box.showModal();
  return dispose;
}

export function showRunResult(agent, version) {
  return showResult(agentDisplayLabel(agent.id, agent.name), signal => readRunResult(agent, version, undefined, signal));
}

export function showResult(name, resolveResult) {
  const {box, content, dispose, bounded, active} = panel(resultTitle() + ' · ' + name);
  const output = make('p', local('Ergebnis wird geprüft …', 'Checking result …'));
  output.style.whiteSpace = 'pre-wrap';
  output.setAttribute('role', 'status');
  output.tabIndex = -1;
  output.autofocus = true;
  content.append(output);
  box.showModal();
  void bounded(resolveResult).then(value => {
    if (!active()) return;
    output.dataset.resultText = '';
    output.textContent = value;
  }).catch(() => {
    if (box.open && box.isConnected) output.textContent = local('Ergebnis nicht verfügbar. Bitte aktualisieren.', 'Result unavailable. Please refresh.');
  });
  return dispose;
}
