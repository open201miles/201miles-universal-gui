// SPDX-License-Identifier: MIT
import {pair, workspaceCopy, writeCopy} from '../lib/workspace-copy.mjs';
import {agentDisplayLabel, agentNumber, chatTaskRecipients, runReason} from '../lib/mile201-agents.mjs';
import {handoffReceipt, handoffsAvailable, postHandoff, readHandoff} from '../lib/chat-handoffs.mjs';

const ask = en => pair('Agenten beauftragen', 'Assign to an agent', en);
const unavailable = en => pair('Die Übergabe ist ungeklärt. Lade das Gespräch erneut.', 'The handoff is unclear. Reload this conversation.', en);

function item(parent, tag, label) {
  const element = document.createElement(tag);
  if (label) writeCopy(element, label);
  parent.append(element);
  return element;
}

function action(parent, label, onClick) {
  const button = item(parent, 'button', label);
  button.className = 'btn';
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function orderDialog(root, chat, turn, finish) {
  const dialog = root.querySelector('[data-order-template]').content.firstElementChild.cloneNode(true);
  root.append(dialog);
  const el = key => dialog.querySelector('[data-' + key + ']');
  const form = dialog.querySelector('form');
  const status = dialog.querySelector('[role=status]');
  const check = form.querySelector('input[type=checkbox]');
  const pick = el('recipient'), role = el('order-role'), title = el('order-title'), details = el('order-details');
  const send = el('confirm-order'), cancel = el('cancel-order');
  writeCopy(dialog.querySelector('h2'), ask);
  writeCopy(dialog.querySelector('#order-sharing'), en => pair(
    'Titel, Details und ungeschützte Ergebnisse sind auf gekoppelten Geräten sichtbar. Der Chat bleibt privat.',
    'The title, details and unprotected results are visible on paired devices. Your chat stays private.', en));
  writeCopy(el('recipient-label'), en => pair('Eigener Agent', 'Your agent', en));
  writeCopy(el('role-label'), en => pair('Fachrolle im Auftragstitel', 'Role in the task title', en));
  writeCopy(el('title-label'), en => pair('Titel der Aufgabe', 'Task title', en));
  writeCopy(el('details-label'), en => pair('Details für den Agenten (optional)', 'Details for the agent (optional)', en));
  writeCopy(el('consent'), en => pair('Ich möchte diese Aufgabe teilen und starten.', 'I want to share and start this task.', en));
  writeCopy(cancel, en => pair('Abbrechen', 'Cancel', en));
  writeCopy(send, en => pair('Teilen und starten', 'Share and start', en));
  item(pick, 'option', en => pair('Agenten auswählen', 'Select an agent', en)).value = '';
  let config, submitting = false;
  const selected = () => config?.agents.find(a => a.id === pick.value);
  const sharedTitle = () => (role.value ? '@' + role.value + ' ' : '') + title.value.trim();
  function update() {
    const ready = selected() && title.value.trim() && (!role.required || role.value);
    const long = sharedTitle().length > title.maxLength;
    send.disabled = Boolean(submitting || long || !ready || !check.checked);
    if (!submitting && config?.agents.length) {
      if (long) writeCopy(status, en => pair('Kürze den Titel einschließlich der Rolle auf 500 Zeichen.',
        'Shorten the title including the role to 500 characters.', en));
      else status.textContent = role.value ? sharedTitle() : '';
    }
  }
  pick.addEventListener('change', () => {
    const roles = selected()?.role_bindings ?? [];
    role.replaceChildren();
    role.required = roles.length > 1;
    role.parentElement.hidden = !role.required;
    if (role.required) {
      item(role, 'option', en => pair('Fachrolle auswählen', 'Choose a role', en)).value = '';
      for (const binding of roles) role.add(new Option('@' + binding.id, binding.id));
    }
    check.checked = false;
    update();
  });
  form.addEventListener('input', event => {
    if (event.target !== check) check.checked = false;
    update();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
  dialog.addEventListener('close', () => dialog.remove(), {once: true});
  form.addEventListener('submit', async event => {
    event.preventDefault();
    update();
    if (send.disabled || !dialog.open) return;
    const agent = selected();
    submitting = true;
    for (const control of form.elements) control.disabled = true;
    writeCopy(status, en => pair('Auftrag wird übergeben …', 'Handing over the task…', en));
    try {
      const receipt = await postHandoff({
        chat_id: chat.id, sequence: turn.sequence, blueprint_id: agent.blueprint_id,
        blueprint_version: agent.blueprint_version, configuration_version: config.configurationVersion,
        title: sharedTitle(), description: details.value, confirm_shared_task: true,
      });
      if (dialog.open) finish(receipt);
    } catch (error) {
      if (!dialog.open) return;
      if (error.outcomeUnknown || error.status >= 500 || error.code === 'gui_chat_turn_already_handed_off') {
        finish(null);
      } else {
        writeCopy(status, en => pair('Kein Auftrag bestätigt. Schließe den Dialog und prüfe die Auswahl erneut.',
          'No task confirmed. Close this dialog and check the selection again.', en));
        submitting = false;
        cancel.disabled = false;
        cancel.focus();
        return;
      }
    }
    dialog.close();
  });
  writeCopy(status, en => pair('Freie Agenten werden geladen …', 'Loading available agents…', en));
  dialog.showModal();
  chatTaskRecipients().then(snapshot => {
    if (!dialog.open) return;
    config = snapshot;
    for (const agent of snapshot.agents) pick.add(new Option(agentDisplayLabel(agent.id, agent.name), agent.id));
    writeCopy(status, snapshot.agents.length ? '' : en => pair('Kein eigener Agent ist startbereit.', 'None of your agents are ready.', en));
  }).catch(() => {
    if (dialog.open) writeCopy(status, en => pair('Zurzeit ist keine bestätigte Auswahl möglich.', 'No selection can be confirmed right now.', en));
  });
  return dialog;
}

/** A turn's receipt survives reloads. Worker output is only read from its owner-checked run. */
export function mountChatHandoffs(root, capabilities, reload) {
  if (!handoffsAvailable(capabilities)) return null;
  let dialog;
  const timers = new Set();
  function reset() {
    dialog?.close();
    dialog = null;
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function attach(row, chat, turn) {
    if (!Number.isSafeInteger(turn.sequence) || turn.sequence < 1 || turn.sequence > 2147483647) return;
    const container = item(row, 'div');
    container.className = 'chat-order';
    if (!Object.hasOwn(turn, 'handoff')) {
      action(container, ask, () => {
        dialog = orderDialog(root, chat, turn, receipt => {
          turn.handoff = receipt;
          container.replaceChildren();
          display(true);
        });
      });
    } else display(turn === chat.turns.at(-1) || turn.handoff?.state === 'running'
      || turn.handoff?.follow_up?.state === 'running' || turn.handoff?.retry_pending);

    function display(loadNow) {
      const record = handoffReceipt(turn.handoff);
      container.dataset.handoffResult = '';
      container.setAttribute('role', 'status');
      if (!record) {
        item(container, 'p', unavailable);
        const retry = action(container, en => pair('Gespräch neu laden', 'Reload conversation', en), async () => {
          retry.disabled = true;
          if (!await reload(chat)) retry.disabled = false;
        });
        return;
      }
      const link = item(container, 'a', en => pair('Aufgabe {0} · {1}', 'Task {0} · {1}', en,
        record.task_id, agentNumber(record.agent_id)));
      link.href = '/agenten/running?task=' + record.task_id;
      const first = item(container, 'small');
      first.hidden = true;
      const follow = item(container, 'strong', en => pair('Folgeversuch', 'Retry', en));
      follow.hidden = true;
      const status = item(container, 'p');
      status.dir = 'auto';
      const refresh = action(container, en => pair('Lauf prüfen', 'Check run', en), inspect);
      async function inspect() {
        if (refresh.disabled || !root.contains(container)) return;
        refresh.disabled = true;
        try {
          const {receipt, result} = await readHandoff(turn.handoff);
          if (!root.isConnected || !root.contains(container)) return;
          turn.handoff = receipt;
          const current = receipt.follow_up ?? receipt;
          follow.hidden = !receipt.follow_up;
          first.hidden = !receipt.follow_up && !receipt.retry_pending;
          if (!first.hidden) {
            first.dataset.firstAttempt = '';
            writeCopy(first, en => pair('Erster Versuch · {0}', 'First attempt · {0}', en,
              workspaceCopy(runReason(receipt.reason_code), en)));
          }
          if (receipt.retry_pending || current.state === 'running') {
            writeCopy(status, receipt.retry_pending ?
              en => pair('Ein automatischer Folgeversuch ist vorgesehen.', 'An automatic retry is planned.', en) :
              en => pair('Der Agent arbeitet an der Aufgabe.', 'The agent is working on the task.', en));
            const timer = setTimeout(() => {
              timers.delete(timer);
              refresh.disabled = false;
              void inspect();
            }, receipt.retry_pending ? 15000 : 4000);
            timers.add(timer);
            refresh.hidden = true;
            return;
          }
          if (result !== null) status.textContent = result;
          else writeCopy(status, runReason(current.reason_code));
          refresh.remove();
        } catch {
          if (!root.contains(container)) return;
          writeCopy(status, en => pair('Das Ergebnis konnte nicht bestätigt werden.', 'The result could not be verified.', en));
          refresh.hidden = false;
          refresh.disabled = false;
        }
      }
      if (loadNow) queueMicrotask(inspect);
    }
  }
  return {reset, attach};
}
