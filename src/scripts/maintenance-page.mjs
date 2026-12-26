// SPDX-License-Identifier: MIT
// Live status reader for /maintenance (PB-5 #3989). Uses DOM nodes & textContent only.

import {pageEnglish, pair} from '../lib/workspace-copy.mjs';

const requests = new WeakMap();

// UTC receipts carry up to six fractional digits. Date.parse alone accepts
// nonexistent calendar dates and silently drops sub-millisecond differences.
function receiptTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^((?!0000)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
  if (!match) return null;
  const ms = Date.parse(match[1] + 'Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== match[1]) return null;
  return {ms, micros: Number((match[2] ?? '').padEnd(6, '0'))};
}

function elapsed(end, start) {
  return (end.ms - start.ms) * 1000 + end.micros - start.micros;
}

// Older BACH hosts enumerate files. They report neither source freshness
// nor integrity. Never treat a different version of a receipt as this format.
function directoryCount(row) {
  const b = row?.backup;
  return b && typeof b === 'object' && !Array.isArray(b) && !row.error
    && !['schema', 'source', 'availability', 'observed_at'].some(key => Object.hasOwn(row, key))
    && Object.keys(b).every(key => key === 'backup_count' || key === 'last_backup')
    && Number.isSafeInteger(b.backup_count) && b.backup_count >= 0;
}

// The marker is aggregate evidence from the configured backup service.
// It says nothing about the number of copies retained or the result of a restore.
function showReceipts(doc, row) {
  const b = row.backup;
  const first = receiptTime(b?.oldest_backup), last = receiptTime(b?.last_backup), observed = receiptTime(row.observed_at);
  if (row.availability === 'available' && row.error === null && b?.source === 'snapshot_heartbeat'
      && Number.isSafeInteger(b.backup_count) && b.backup_count > 0 && b.backup_count <= 16
      && first && last && observed && elapsed(last, first) >= 0 && elapsed(observed, last) >= 0
      && (b.backup_count > 1 || elapsed(last, first) === 0) && elapsed(observed, first) <= 48 * 3600 * 1e6) {
    const count = b.backup_count;
    setText(doc, 'maint-kpi-backup', count === 1 ? pair('1 Quelle', '1 source')
      : pair('{0} Quellen', '{0} sources', pageEnglish(), count));
    const time = new Date(first.ms).toLocaleString(pageEnglish() ? 'en-GB' : 'de-DE');
    setText(doc, 'maint-backup-detail', pair(
      'Ältester Beleg vom {0}. Der Sicherungsdienst hat die Kopien geprüft. Teste die Wiederherstellung gesondert.',
      'Oldest receipt from {0}. The backup service checked the copies. Test restoring them separately.', pageEnglish(), time));
    return true;
  }
  setText(doc, 'maint-kpi-backup', pair('Unbestätigt', 'Unconfirmed'));
  const hints = {
    backup_provider_not_configured: pair('Die Anzeige der Sicherungen ist nicht eingerichtet.', 'Backup reporting is not configured.'),
    backup_configuration_invalid: pair('Prüfe die Konfiguration der Sicherungsquellen.', 'Check the backup source settings.'),
    backup_receipt_missing: pair('Mindestens ein Beleg oder eine Sicherung fehlt.', 'A receipt or backup is missing.'),
    backup_receipt_stale: pair('Mindestens ein Beleg ist älter als 48 Stunden.', 'A receipt is more than 48 hours old.'),
    backup_receipt_invalid: pair('Beleg und Sicherung passen nicht zusammen.', 'The receipt and backup do not match.'),
  };
  setText(doc, 'maint-backup-detail', Object.hasOwn(hints, row.error) ? hints[row.error]
    : pair('Der Sicherungsstand lässt sich gerade nicht bestätigen.', 'The backup status could not be confirmed.'));
  return false;
}

function setText(doc, id, value) {
  const el = doc.getElementById(id);
  if (el) el.textContent = String(value);
}

function setBadge(doc, id, label, tone = '') {
  const el = doc.getElementById(id);
  if (!el) return;
  el.textContent = label;
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

function formatIso(value) {
  if (!value || typeof value !== 'string') return '–';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleString(pageEnglish() ? 'en-GB' : 'de-DE');
}

async function readJsonResponse(responsePromise) {
  try {
    const res = await responsePromise;
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || 'Netzwerkfehler', data: null };
  }
}

export async function refreshMaintenanceStatus(doc = document, fetcher = globalThis.fetch) {
  setText(doc, 'maint-live-status', pair("Prüfe Live-Quellen (Wartung, Daemon, Locks, Datenbank)…", "Checking services, locks, memory and backup receipts…"));

  const refresh = {};
  requests.set(doc, refresh);
  const [wartung, daemon, locks, memory] = await Promise.all([
    readJsonResponse(fetcher('/api/wartung/status', { cache: 'no-store' })),
    readJsonResponse(fetcher('/api/daemon/status', { cache: 'no-store' })),
    readJsonResponse(fetcher('/api/governance/locks', { cache: 'no-store' })),
    readJsonResponse(fetcher('/api/memory/cognitive-state', { cache: 'no-store' })),
  ]);

  if (requests.get(doc) !== refresh) return {superseded: true};
  let okCount = 0;

  // 1. System-Health & Daemon
  if (daemon.ok && typeof daemon.data?.running === 'boolean' && !daemon.data.error) {
    okCount += 1;
    const d = daemon.data;
    const running = d.running === true;
    const pid = d.pid ? `PID ${d.pid}` : pair("ohne PID", "no PID");
    const verified = d.identity === 'verified' ? pair(" · verifiziert", " · verified") : '';
    setBadge(doc, 'maint-health-badge', running ? pair('Aktiv ({0}{1})', 'Running ({0}{1})', pageEnglish(), pid, verified) : pair('Dienst gestoppt', 'Service stopped'), running ? 'ok' : 'warn');
    const jobs = d.stats?.active_jobs ?? d.stats?.total_jobs;
    const runsToday = d.stats?.runs_today;
    const latestRun = Array.isArray(d.last_runs) && d.last_runs.length ? d.last_runs[0] : null;
    const detail = [
      Number.isInteger(jobs) ? pair('{0} Jobs aktiv', '{0} active jobs', pageEnglish(), jobs) : pair("Jobs nicht bestätigt", "Jobs unconfirmed"),
      Number.isInteger(runsToday) ? pair('{0} Läufe heute', '{0} runs today', pageEnglish(), runsToday) : null,
      latestRun ? pair('Letzter Lauf · {0} ({1})', 'Last run · {0} ({1})', pageEnglish(), latestRun.name, latestRun.result) : null,
    ].filter(Boolean).join(' · ');
    setText(doc, 'maint-health-detail', detail);
    setText(doc, 'maint-kpi-daemon', running ? pair('Aktiv ({0})', 'Running ({0})', pageEnglish(), pid) : pair("Gestoppt", "Stopped"));
  } else {
    setBadge(doc, 'maint-health-badge', pair("Nicht erreichbar", "Unreachable"), 'err');
    setText(doc, 'maint-health-detail', pair("Dienststatus nicht bestätigt.", "Service status unconfirmed."));
    setText(doc, 'maint-kpi-daemon', pair("Unbekannt", "Unknown"));
  }

  // 2. Datenbankpflege & Backups
  const memData = memory.ok && memory.data && typeof memory.data === 'object' ? memory.data : null;
  const memLzg = memData?.langzeit_gedaechtnis && typeof memData.langzeit_gedaechtnis === 'object' ? memData.langzeit_gedaechtnis : null;
  const memParts = memLzg
    ? [
        Number.isInteger(memLzg.facts?.count) ? pair('{0} Fakten', '{0} facts', pageEnglish(), memLzg.facts.count.toLocaleString(pageEnglish() ? 'en-GB' : 'de-DE')) : null,
        Number.isInteger(memLzg.lessons?.count) ? `${memLzg.lessons.count.toLocaleString('de-DE')} Lessons` : null,
        Number.isInteger(memLzg.working?.count) ? `${memLzg.working.count.toLocaleString('de-DE')} Working` : null,
        Number.isInteger(memLzg.sessions?.count) ? `${memLzg.sessions.count.toLocaleString('de-DE')} Sessions` : null,
      ].filter(Boolean)
    : [];
  const memAvail = memData?.availability;
  const memConfirmed = Boolean(
    memData
    && memLzg
    && !memData.error
    && (memAvail === undefined || memAvail === 'available')
    && memParts.length > 0
  );
  if (memConfirmed) {
    okCount += 1;
    setText(doc, 'maint-db-detail', memParts.join(' · '));
    setBadge(doc, 'maint-db-badge', pair("Gedächtnisquelle erreichbar", "Memory source available"), 'ok');
  } else if (memData?.schema === 'mile201.cognitive-state.v1' && memData.source === 'usmc'
      && memAvail === 'unavailable' && memData.error === 'memory_store_not_initialized' && memLzg === null) {
    setBadge(doc, 'maint-db-badge', pair('Noch ungenutzt', 'Not in use yet'), 'warn');
    setText(doc, 'maint-db-detail', pair(
      'Der Gedächtnisspeicher ist noch nicht initialisiert. Diese Prüfung legt keine Einträge an.',
      'The memory store has not been initialized yet. This check creates no entries.'));
  } else if (memData && (memAvail === 'unavailable' || memData.error)) {
    setBadge(doc, 'maint-db-badge', pair("Nicht verfügbar", "Unavailable"), 'err');
    setText(doc, 'maint-db-detail', pair('Die Gedächtnisquelle meldet keine bestätigten Bestände.', 'Memory counts are not available.'));
  } else {
    setBadge(doc, 'maint-db-badge', pair("Nicht geprüft", "Unchecked"), 'warn');
    setText(doc, 'maint-db-detail', pair("Gedächtnisstand nicht bestätigt.", "Memory status unconfirmed."));
  }

  if (wartung.ok && wartung.data?.schema === 'mile201.wartung-status.v1') {
    if (showReceipts(doc, wartung.data)) okCount += 1;
  } else if (wartung.ok && directoryCount(wartung.data)) {
    okCount += 1;
    const {backup_count: count, last_backup: date} = wartung.data.backup;
    const last = formatIso(date);
    const countLabel = count === 0 ? pair('Kein Backup gezählt', 'No backups counted')
      : count === 1 ? pair('1 Backup', '1 backup') : pair('{0} Backups', '{0} backups', pageEnglish(), count);
    setText(doc, 'maint-kpi-backup', countLabel);
    setText(doc, 'maint-backup-detail', !count
      ? pair('Keine Sicherungen im Verzeichnis gezählt.', 'No backups counted in the directory.')
      : pair('Dateien im Verzeichnis gezählt. Letzte Änderung am {0}. Integrität nicht geprüft.',
        'Files counted in the directory. Last modified on {0}. Integrity unchecked.', pageEnglish(), last));
  } else {
    setText(doc, 'maint-kpi-backup', pair('Unbekannt', 'Unknown'));
    setText(doc, 'maint-backup-detail', pair('Wartungsstatus nicht bestätigt.', 'Maintenance status could not be confirmed.'));
  }

  // 3. Lock-Hygiene & Sperren
  if (locks.ok && locks.data) {
    const count = Number.isSafeInteger(locks.data.count) && locks.data.count >= 0 ? locks.data.count : null;
    const avail = locks.data.availability === 'available' && !locks.data.error && count !== null;
    if (avail) okCount += 1;
    setBadge(doc, 'maint-locks-badge', avail ? (count === 0 ? pair("0 Sperren", "0 locks") : pair('{0} aktiv', '{0} active', pageEnglish(), count)) : pair("Unbekannt", "Unknown"), avail ? 'ok' : 'warn');
    setText(doc, 'maint-kpi-locks', avail ? pair('{0} aktiv', '{0} active', pageEnglish(), count) : pair("Unbekannt", "Unknown"));
    setText(
      doc,
      'maint-locks-detail',
      avail
        ? pair('Quelle {0} · Stand {1}', 'Source {0} · Updated {1}', pageEnglish(), locks.data.source || 'lock_scan', formatIso(locks.data.scanned_at))
        : pair('Die Sperren lassen sich gerade nicht prüfen.', 'Locks cannot be checked right now.'),
    );
  } else {
    setBadge(doc, 'maint-locks-badge', pair("Nicht erreichbar", "Unreachable"), 'err');
    setText(doc, 'maint-kpi-locks', pair("Unbekannt", "Unknown"));
    setText(doc, 'maint-locks-detail', pair("Sperren nicht bestätigt.", "Lock status unconfirmed."));
  }

  const now = new Date().toLocaleTimeString(pageEnglish() ? 'en-GB' : 'de-DE');
  setText(doc, 'maint-kpi-sources', pair('{0} / 4 erreichbar', '{0} / 4 reachable', pageEnglish(), okCount));
  setText(doc, 'maint-live-status', pair('{0} von 4 Quellen bestätigt · Stand {1}', '{0} of 4 sources confirmed · Checked at {1}', pageEnglish(), okCount, now));
  return { okCount, wartung, daemon, locks, memory };
}

export function initializeMaintenancePage(doc = document, fetcher = globalThis.fetch) {
  const btn = doc.getElementById('maint-refresh-btn');
  if (!btn) return;
  btn.addEventListener('click', () => refreshMaintenanceStatus(doc, fetcher));
  refreshMaintenanceStatus(doc, fetcher);
}

if (typeof document !== 'undefined') {
  document.addEventListener('bach:page-connected', () => initializeMaintenancePage(), {once: true});
}
