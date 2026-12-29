import {pair, writeCopy} from './workspace-copy.mjs';
import {
  changeTaskLease, leaseTime, openReceiptBook, proofBody, remainingTime, ReservationError,
  supportsTaskLeases, taskObservation, ticketLeasePage,
} from './mile201-task-leases.mjs';

const date = (seconds, english) => new Date(seconds * 1000).toLocaleString(english ? 'en-GB' : 'de-DE',
  {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit'});

function interval(row) {
  return en => pair('Gerät {0} · von {1} bis {2} · Generation {3}',
    'Device {0} · from {1} to {2} · generation {3}', en, row.owner,
    date(row.issued_at, en), date(row.expires_at, en), row.fence);
}

export function reservationError(error) {
  if (error?.status === 409) return en => pair(
    'Die Aufgabe oder die Reservierung hat sich geändert. Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.',
    'The task or its reservation has changed. Reload the current version. This discards your draft.', en);
  if (error?.status === 401 || error?.status === 403) return en => pair(
    'Prüfe deine Geräteanmeldung und lade den aktuellen Stand.', 'Check device sign-in and reload the current version.', en);
  return en => pair('Reservierung nicht bestätigt. Lade zuerst den aktuellen Stand. Dabei wird dein Entwurf verworfen.',
    'Reservation unconfirmed. Reload the current version first. This discards your draft.', en);
}

function mountTicketLeases(el) {
  const panel = el('ticket-leases'), list = el('ticket-items'), feedback = el('ticket-feedback');
  const next = el('ticket-next'), refresh = el('ticket-refresh'), back = el('ticket-back');
  writeCopy(el('ticket-heading'), en => pair('Reservierte Tickets', 'Reserved tickets', en));
  writeCopy(el('ticket-guide'), en => pair(
    'Ticket-Master verwaltet diese Reservierungen. Jede Zeile zeigt die Ticketkennung und die Gültigkeit.',
    'Ticket Master manages these reservations. Each line shows the ticket ID and its validity period.', en));
  writeCopy(refresh, en => pair('Aktualisieren', 'Refresh', en));
  writeCopy(next, en => pair('Weitere Tickets', 'Next tickets', en));
  writeCopy(back, en => pair('Vorherige Tickets', 'Previous tickets', en));
  let cursors = [''], more = null, loading = false, generation = 0;
  async function load(pages) {
    if (loading) return;
    const request = ++generation;
    loading = true;
    next.disabled = back.disabled = refresh.disabled = true;
    list.setAttribute('aria-busy', 'true');
    writeCopy(feedback, en => pair('Lade Reservierungen …', 'Loading reservations…', en));
    list.replaceChildren();
    try {
      const result = await ticketLeasePage(pages.at(-1));
      if (request !== generation) return;
      cursors = pages;
      more = result.next;
      for (const row of result.items) {
        const li = document.createElement('li'), id = document.createElement('bdi'), details = document.createElement('span');
        id.dir = 'ltr';
        id.textContent = row.resource;
        writeCopy(details, interval(row));
        li.append(id, document.createElement('br'), details);
        list.append(li);
      }
      writeCopy(feedback, result.items.length
        ? en => pair('Seite {0} · {1} angezeigt', 'Page {0} · {1} shown', en, pages.length, result.items.length)
        : en => pair('Auf dieser Seite sind keine aktiven Reservierungen.', 'No active reservations on this page.', en));
    } catch {
      if (request !== generation) return;
      more = null;
      writeCopy(feedback, en => pair('Ticket-Reservierungen konnten nicht geladen werden.', 'Could not load ticket reservations.', en));
    } finally {
      if (request === generation) {
        loading = false;
        list.setAttribute('aria-busy', 'false');
        next.hidden = !more;
        back.hidden = cursors.length < 2;
        next.disabled = back.disabled = refresh.disabled = false;
        if (panel.open && panel.querySelector('button:focus')?.hidden) feedback.focus();
      }
    }
  }
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    ++generation;
    loading = false;
    list.replaceChildren();
    if (panel.open) void load(['']);
  });
  panel.addEventListener('toggle', () => { if (panel.open) void load(['']); });
  refresh.addEventListener('click', () => void load(['']));
  next.addEventListener('click', () => { if (more) void load([...cursors, more]); });
  back.addEventListener('click', () => { if (cursors.length > 1) void load(cursors.slice(0, -1)); });
  panel.hidden = false;
}

export async function mountTaskLeases({endpoints, personal, el, onAction, onTime, onTransition}) {
  if (!supportsTaskLeases(endpoints)) return null;
  let book = await openReceiptBook();
  if (!personal) mountTicketLeases(el);
  const panel = el('lease'), status = el('lease-state'), info = el('lease-info'), warn = el('lease-warning');
  const controls = {take: el('lease-take'), renew: el('lease-renew'), release: el('lease-release')};
  writeCopy(controls.take, en => pair('30 Minuten reservieren', 'Reserve for 30 minutes', en));
  writeCopy(controls.renew, en => pair('Auf 30 Minuten verlängern', 'Renew for 30 minutes', en));
  writeCopy(controls.release, en => pair('Freigeben', 'Release', en));
  for (const [action, button] of Object.entries(controls)) {
    button.addEventListener('click', () => {
      if (!button.hidden && !button.disabled && !panel.hidden) onAction(action);
    });
  }

  let start, timer, restored = false, reopening = false;
  function invalidate(resuming) {
    clearTimeout(timer);
    start = undefined;
    restored = reopening = true;
    onTransition(resuming);
  }
  window.addEventListener('pagehide', event => {
    if (event.persisted) invalidate(false);
  });
  window.addEventListener('pageshow', async event => {
    if (!event.persisted) return;
    invalidate(true);
    const replacement = await openReceiptBook();
    if (!replacement.active) return;
    book = replacement;
    reopening = false;
    onTime();
  });

  function observe(task, since) {
    restored = reopening;
    clearTimeout(timer);
    start = since;
    const row = taskObservation(task);
    book.observe(row);
    const left = remainingTime(row, start);
    if (left > 0) timer = setTimeout(onTime, left + 10);
  }

  function state(task) {
    const row = taskObservation(task);
    if (!row) return 'unknown';
    if (!book.active || restored) return 'stale';
    if (row.state !== 'active') return row.state;
    if (!remainingTime(row, start)) return 'stale';
    if (book.lookup(row)) return 'tab';
    return row.mine ? 'device' : 'other';
  }

  function blocks(task) {
    return !!task && ['unknown', 'stale', 'other', 'device'].includes(state(task));
  }

  const titles = {
    free: en => pair('Aufgabe ist frei', 'Task is available', en),
    tab: en => pair('In diesem Tab reserviert', 'Reserved in this tab', en),
    device: en => pair('In einer anderen Sitzung dieses Geräts reserviert', 'Reserved in another session on this device', en),
    other: en => pair('Auf einem anderen Gerät reserviert', 'Reserved on another device', en),
    expired: en => pair('Reservierung abgelaufen', 'Reservation expired', en),
    unknown: en => pair('Reservierung nicht prüfbar', 'Reservation unavailable', en),
    stale: en => pair('Gültigkeit erneut prüfen', 'Check the reservation again', en),
  };

  function sync(task, {busy, dirty, readback}) {
    const mode = readback ? 'unknown' : state(task);
    panel.hidden = !task || mode === 'ineligible';
    if (panel.hidden) return;
    panel.dataset.owner = mode;
    writeCopy(status, titles[mode]);
    writeCopy(info, mode === 'free'
      ? en => pair('Reserviere die Aufgabe, bevor du länger daran arbeitest.',
        'Reserve this task before starting a longer edit.', en)
      : mode === 'unknown' || mode === 'stale'
        ? en => pair('Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.',
          'Reload the current version. This discards your draft.', en)
        : interval(task.lease));
    warn.hidden = true;
    if (mode === 'tab' && dirty) {
      writeCopy(warn, en => pair('Speichere deine Änderungen vor der Freigabe.', 'Save your changes before releasing.', en));
      warn.hidden = false;
    } else if (mode === 'tab' && !book.persistent) {
      writeCopy(warn, en => pair('Lass diese Seite bis zur Freigabe geöffnet.', 'Keep this page open until you release the task.', en));
      warn.hidden = false;
    }
    controls.take.hidden = readback || !['free', 'expired'].includes(mode);
    controls.release.hidden = controls.renew.hidden = readback || mode !== 'tab';
    controls.release.disabled = busy || dirty;
    controls.take.disabled = controls.renew.disabled = busy;
  }

  async function change(task, action) {
    const mode = state(task);
    if (action === 'take' ? !['free', 'expired'].includes(mode) : mode !== 'tab') throw new ReservationError(409);
    const current = book;
    const next = await changeTaskLease(task, action, current.lookup(task.lease));
    if (!current.active || current !== book) throw new ReservationError();
    current.record(next);
    return fresh => {
      const row = taskObservation(fresh);
      if (fresh?.version !== task.version || fresh?.id !== task.id || row?.state !== next.state
          || row.fence !== next.fence || (next.state === 'active' && (!book.lookup(row)
            || row.expires_at !== next.expires_at))) throw new ReservationError(409);
    };
  }

  function proof(task) {
    if (blocks(task)) throw new ReservationError(409);
    return state(task) === 'tab' ? proofBody(task.lease, book.lookup(task.lease)) : undefined;
  }

  function mark(link, task) {
    const row = taskObservation(task);
    if (row?.state !== 'active') return;
    const hint = document.createElement('span');
    hint.className = 'mile-lease-label';
    writeCopy(hint, en => pair('Reserviert bis {0} · Gerät {1}', 'Reserved until {0} · device {1}',
      en, date(row.expires_at, en), row.owner));
    link.append(hint);
  }

  return {observe, blocks, sync, change, proof, mark, get restoring() { return reopening || !book.active; }};
}
