// SPDX-License-Identifier: MIT
import {pair} from './workspace-copy.mjs';

const fields = ['id', 'source_ref', 'source_revision', 'reason', 'backend', 'model', 'controller', 'selector'];

// Only the host chooses a source and an approved model. Unknown or partial
// receipts must never imply that optional coordination components ran.
export function roleAssignment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length
      || !fields.every(k => Object.hasOwn(value, k) && typeof value[k] === 'string')) return null;
  const {id, source_ref: source, source_revision: revision, reason, backend, model, controller, selector} = value;
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)
      || !/^[a-zA-Z0-9._:-]{1,255}$/.test(source) || !/^[a-f0-9]{40}$/.test(revision)
      || !['intent', 'explicit', 'fixed_role'].includes(reason) || !['ollama', 'lmstudio'].includes(backend)
      || !model.trim() || Array.from(model).length > 200 || /[\p{C}\p{Zl}\p{Zp}]/u.test(model)) return null;
  const coordinated = controller === 'agents-heart' && selector === 'clutch';
  if (!coordinated && (controller !== 'host' || selector !== 'host')) return null;
  return {source, revision, reason, backend, model, coordinated};
}

export function assignmentFacts(view) {
  const why = view.reason === 'explicit' ? pair('Ausdrücklich gewählt', 'Explicit selection')
    : view.reason === 'intent' ? pair('Passend zum Auftrag', 'Matched to the request')
      : pair('Fest zugewiesen', 'Fixed role');
  return [
    {label: pair('Fachrolle', 'Role'), name: view.source, note: why},
    {label: pair('Rollenstand', 'Role revision'), name: view.revision.slice(0, 12)},
    {label: pair('Verwendetes Modell', 'Model used'), name: (view.backend === 'ollama' ? 'Ollama' : 'LM Studio') + ' · ' + view.model},
    {label: pair('Steuerung', 'Controller'), name: view.coordinated ? 'agents-heart · clutch' : pair('Lokaler Host', 'Local host')},
  ];
}

export function dispatchProblem(code) {
  if (code === 'agent_role_dispatch_unavailable') return pair(
    'Die Rollensteuerung ist nicht verfügbar. Prüfe die installierten Komponenten.',
    'The role controller is unavailable. Check the installed components.');
  if (code === 'agent_route_ambiguous') return pair(
    'Mehrere Fachrollen passen. Gib die gewünschte Rolle am Anfang der Aufgabe mit @ und ihrer Kennung an.',
    'More than one role matches. Start the task with @ followed by the role ID.');
  if (code === 'agent_route_missing') return pair(
    'Keine passende Fachrolle gefunden. Prüfe die Rollen dieses Agenten.',
    'No matching role was found. Check the roles of this agent.');
  if (code === 'agent_route_split') return pair(
    'Teile den Auftrag auf und wähle für jede Teilaufgabe eine Fachrolle.',
    'Split the request and select a role for each task.');
  return '';
}
