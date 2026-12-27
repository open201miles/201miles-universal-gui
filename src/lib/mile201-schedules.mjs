// SPDX-License-Identifier: MIT
import {createTriggerClient} from './agent-triggers.mjs';
import {validProfile} from './agent-permissions.mjs';
import {formatWhen} from './routines.mjs';
import {pair, plain, workspaceCopy} from './workspace-copy.mjs';

export const WEEKDAYS = Object.freeze([['1', 'Mo'], ['2', 'Di'], ['3', 'Mi'], ['4', 'Do'], ['5', 'Fr'], ['6', 'Sa'], ['0', 'So']]);
export const morningBriefing = () => ({
  title: plain(pair('Morgenbriefing', 'Morning briefing')), include_tasks: false,
  text: plain(pair('Schreibe mir einen kurzen Überblick für den Tag, höchstens zehn Zeilen. Nenne zuerst, was dringend ist, '
    + 'danach die nächsten sinnvollen Schritte. Erfinde nichts, was nicht in der Liste steht.',
  'Write me a short overview of the day, at most ten lines. Start with what is urgent, '
    + 'then name the next sensible steps. Do not invent anything that is not in the list.') + ' ' + pair(
    'Fehlt die Liste der offenen Aufgaben, sage ausdrücklich, dass du keinen Zugriff darauf hast.',
    'If the open task list is missing, explicitly say you have no access to it.')),
});

export function taskSharingHint(selected, agent, policy, en) {
  if (!selected) return pair('Die Liste ist abgewählt. Der Agent erhält keine offenen Aufgaben.',
    'The list is off. The agent will not receive open tasks.', en);
  if (!policy?.tasks || !validProfile(agent, policy)) return pair(
    'Die Freigabe ist unbekannt. Ob der Agent die Liste erhält, ist unklar. Prüfe seine Berechtigungen.',
    'The permission is unknown. The agent may not receive the list. Check its permissions.', en);
  if (!agent.allow_task_context) return pair(
    'Die Freigabe fehlt. Ohne sie erhält dieser Agent die Liste nicht. Du kannst sie beim Agenten erteilen.',
    'The permission is missing. This agent cannot receive the list until you grant access in its settings.', en);
  return pair('Dieser Agent kann die Liste erhalten. Die Freigabe wird bei jeder Ausführung geprüft.',
    'This agent can receive the list. Permission is checked on each run.', en);
}
const WEEKLY = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6](?:,[0-6])*)$/;
const outcomes = Object.freeze({
  open: 'Die Aufgabe ist noch offen:', in_progress: 'Der Agent arbeitet daran:', review: 'Fertig, wartet auf deine Prüfung:',
  blocked: 'Gescheitert:', done: 'Erledigt:', cancelled: 'Abgebrochen:',
});
const reasons = Object.freeze({
  before_last_change: 'Ausgelassen: Der Termin lag vor deiner letzten Änderung.',
  later_appointment_due: 'Ausgelassen: Nachgeholt wird nur der letzte verpasste Termin.',
  previous_task_unfinished: 'Ausgelassen: Die Aufgabe vom vorigen Termin war noch nicht fertig.',
  agent_missing: 'Nicht ausgeführt: Den Agenten gibt es nicht mehr, oder sein Gerät ist abgemeldet.',
});
const pad = number => String(number).padStart(2, '0');

/** What the host says about its schedules, or null if it cannot start agents on a schedule. */
export async function loadScheduleStatus(fetchImpl = fetch) {
  const response = await fetchImpl('/api/scheduler/status', {cache: 'no-store', redirect: 'error'});
  if (response.status >= 500) throw new Error('scheduler status failed');  // Not the same as an older host without it.
  const status = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(status?.supported_executors) && status.supported_executors.includes('agent')
    && status.appointments && typeof status.appointments === 'object' ? status : null;
}

export function createSchedules(fetchImpl = fetch) {
  const client = createTriggerClient(fetchImpl);
  return {...client, list: async () => (await client.list()).filter(trigger => !trigger.deleted)};
}

/** The schedule a form describes. Throws a message for the person if a choice is missing. */
export function scheduleFromForm({kind, time, days = [], amount, unit, at, expression}, timezone) {
  if (kind === 'daily') return {kind, time, timezone};
  if (kind === 'weekly') {
    if (!days.length) throw new Error('Wähle mindestens einen Wochentag aus.');
    const [hour, minute] = time.split(':').map(Number);
    return {kind: 'cron', expression: `${minute} ${hour} * * ${days.join(',')}`, timezone};
  }
  if (kind === 'interval') {
    const seconds = Math.round(Number(amount) * (unit === 'hours' ? 3600 : 60));
    if (!(seconds >= 300)) throw new Error('Der Abstand muss mindestens fünf Minuten betragen.');
    return {kind, seconds};
  }
  if (kind === 'once') {
    const moment = new Date(at);
    if (Number.isNaN(moment.getTime()) || moment.getTime() <= Date.now()) throw new Error('Wähle einen Zeitpunkt in der Zukunft.');
    return {kind, at: moment.toISOString()};
  }
  return {kind: 'cron', expression: expression.trim().replace(/\s+/g, ' '), timezone};
}

/** The form values of a saved schedule. */
export function formFromSchedule(schedule) {
  if (schedule.kind === 'daily') return {kind: 'daily', time: schedule.time};
  if (schedule.kind === 'interval') {
    const hours = schedule.seconds % 3600 === 0;
    return {kind: 'interval', amount: schedule.seconds / (hours ? 3600 : 60), unit: hours ? 'hours' : 'minutes'};
  }
  if (schedule.kind === 'once') {
    const at = new Date(schedule.at);
    return {kind: 'once', at: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`};
  }
  const weekly = WEEKLY.exec(schedule.expression);
  return weekly ? {kind: 'weekly', time: `${pad(weekly[2])}:${pad(weekly[1])}`, days: weekly[3].split(',')}
    : {kind: 'cron', expression: schedule.expression};
}

export function describeSchedule(schedule, timezone) {
  const form = formFromSchedule(schedule);
  const zone = schedule.timezone && schedule.timezone !== timezone ? ` (${schedule.timezone})` : '';
  if (form.kind === 'daily') return `Täglich um ${form.time} Uhr${zone}`;
  if (form.kind === 'weekly') {
    return `${WEEKDAYS.filter(([day]) => form.days.includes(day)).map(([, label]) => label).join(', ')} um ${form.time} Uhr${zone}`;
  }
  if (form.kind === 'interval') {
    const [one, many] = form.unit === 'hours' ? ['Jede Stunde', 'Stunden'] : ['Jede Minute', 'Minuten'];
    return form.amount === 1 ? one : `Alle ${form.amount.toLocaleString('de-DE')} ${many}`;
  }
  return form.kind === 'once' ? `Einmalig am ${formatWhen(schedule.at)} Uhr` : `Cron ${form.expression}${zone}`;
}

/** What the page says about one schedule. `rows` fit `fact` in mile201-dom.mjs. */
export function describeTrigger(trigger, appointment, timezone) {
  const runs = trigger.executor === 'agent', last = appointment?.last;
  const rows = [{label: 'Wann', text: describeSchedule(trigger.schedule, timezone)}];
  if (runs && trigger.enabled && appointment?.next_due_at) rows.push({label: 'Als Nächstes', text: formatWhen(appointment.next_due_at) + ' Uhr'});
  if (last) {
    const task = last.task_id ? {id: last.task_id, title: workspaceCopy('Aufgabe ' + last.task_id)} : null;
    rows.push({label: 'Zuletzt', task, note: formatWhen(last.due_at) + ' Uhr', text: task ? outcomes[last.task_status] ?? ''
      : Object.hasOwn(reasons, last.reason_code ?? '') ? reasons[last.reason_code] : 'Der Termin konnte nicht ausgeführt werden.'});
  }
  return {
    title: runs ? trigger.payload?.title || trigger.id : trigger.id, rows,
    state: !runs ? {id: 'unavailable', label: 'Startet nichts', icon: 'alert-circle'}
      : !trigger.enabled ? {id: 'paused', label: 'Pausiert', icon: 'player-pause'}
      : appointment?.next_due_at ? {id: 'ready', label: 'Aktiv', icon: 'circle-check'}
      : {id: 'ended', label: 'Beendet', icon: 'check'},
  };
}
