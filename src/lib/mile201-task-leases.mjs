// Native mile201 only. BACH's read-only lease history uses a different contract.
const protocol = 'mile201.task-lease.v1';
const ticket = /^T-[0-9]{8}-[0-9]{1,20}$/;
const uuid = /^[a-f0-9]{32}$/;
const integer = n => Number.isSafeInteger(n) && n > 0;
const time = n => integer(n) && n <= 253402300799;
const same = (a, b) => a.resource === b.resource && a.fence === b.fence
  && a.owner === b.owner && a.issued_at === b.issued_at;

export function supportsTaskLeases(endpoints) {
  return Array.isArray(endpoints) && ['', '/renew', '/release'].every(suffix => {
    const matches = endpoints.filter(row => row?.path === '/api/tasks/{id}/lease' + suffix && row.method === 'POST');
    const [row] = matches;
    return matches.length === 1 && row.protocol === protocol && row.kind === 'write'
      && row.auth === 'device-bearer' && row.available === true;
  });
}

function observation(row, key, receipt = false) {
  if (!row || row.resource !== key || !Number.isSafeInteger(row.fence) || row.fence < 0
      || Object.hasOwn(row, 'lease_id') !== receipt) return false;
  if (!receipt && ['free', 'ineligible'].includes(row.state)) return true;
  return row.fence > 0 && typeof row.mine === 'boolean'
    && typeof row.owner === 'string' && /^[a-f0-9]{12}$/.test(row.owner)
    && time(row.issued_at) && time(row.expires_at) && time(row.server_now)
    && row.issued_at <= row.server_now && row.expires_at > row.issued_at
    && row.expires_at - row.server_now <= 86400
    && row.state === (row.expires_at > row.server_now ? 'active' : 'expired');
}

export function taskObservation(task) {
  return integer(task?.id) && observation(task.lease, String(task.id)) ? task.lease : null;
}

export const leaseTime = () => ({wall: Date.now(), clock: performance.now()});

export function remainingTime(row, start, now = leaseTime()) {
  if (row?.state !== 'active' || !start) return 0;
  const wall = now.wall - start.wall, elapsed = now.clock - start.clock;
  if (wall < 0 || elapsed < 0 || !Number.isFinite(wall + elapsed)) return 0;
  // Include round-trip time and allow for whole-second server timestamps.
  return Math.max(0, (row.expires_at - row.server_now - 1) * 1000 - Math.max(wall, elapsed));
}

export function matchesReceipt(row, proof) {
  return row?.state === 'active' && row.mine === true && !!proof && same(row, proof)
    && typeof proof.lease_id === 'string' && uuid.test(proof.lease_id);
}

export class ReservationError extends Error {
  constructor(status = 0) {
    super('Reservation not confirmed');
    this.status = status;
  }
}

async function reply(response) {
  if (response.status !== 200 || response.redirected) throw new ReservationError(response.status);
  return response.json();
}

export function proofBody(row, proof) {
  if (!matchesReceipt(row, proof)) throw new ReservationError(409);
  return {lease_id: proof.lease_id, fence: row.fence};
}

export async function changeTaskLease(task, action, proof, fetchImpl = fetch) {
  const prior = taskObservation(task);
  if (!prior || !integer(task.version) || !['take', 'renew', 'release'].includes(action)) {
    throw new ReservationError();
  }
  const claiming = action === 'take';
  if (claiming && !['free', 'expired'].includes(prior.state)) throw new ReservationError(409);
  const payload = claiming
    ? {expected_version: task.version, expected_fence: prior.fence, ttl_seconds: 1800}
    : proofBody(prior, proof);
  const init = {
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  };
  const id = encodeURIComponent(task.id);
  const result = await reply(await (claiming
    ? fetchImpl(`/api/tasks/${id}/lease`, {...init, method: 'POST'})
    : action === 'renew'
      ? fetchImpl(`/api/tasks/${id}/lease/renew`, {...init, method: 'POST'})
      : fetchImpl(`/api/tasks/${id}/lease/release`, {...init, method: 'POST'})));
  if (action === 'release') {
    if (result?.state !== 'released' || result.resource !== prior.resource || result.fence !== prior.fence) {
      throw new ReservationError();
    }
    return {resource: prior.resource, fence: prior.fence, state: 'free'};
  }
  if (!observation(result, prior.resource, true) || !matchesReceipt(result, result)
      || result.expires_at - result.server_now !== 1800
      || (claiming ? result.fence !== prior.fence + 1 || result.issued_at !== result.server_now
        : !same(prior, result) || proof.lease_id !== result.lease_id || result.expires_at < prior.expires_at)) {
    throw new ReservationError();
  }
  return result;
}

export async function ticketLeasePage(after = '', fetchImpl = fetch) {
  if (typeof after !== 'string' || (after && !ticket.test(after))) throw new ReservationError();
  const response = await fetchImpl('/api/tasks?limit=1&ticket_lease_after=' + encodeURIComponent(after), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  const result = await reply(response);
  const {items, next_after: next} = result?.ticket_leases ?? {};
  if (result?.ok !== true || !Array.isArray(items) || items.length > 25
      || !items.every((item, index) => typeof item?.resource === 'string' && ticket.test(item.resource)
        && item.resource > (index ? items[index - 1].resource : after)
        && observation(item, item.resource) && item.state === 'active')
      || (next !== null && (items.length !== 25 || next !== items.at(-1).resource))) {
    throw new ReservationError();
  }
  return {items, next};
}

// A duplicated tab can inherit a copy of sessionStorage. Only the live
// document holding the matching tab lock may restore those receipts.
const key = 'mile201.task-receipts.v1';

function holdTab(scope, env, isActive) {
  return new Promise(resolve => {
    env.navigator.locks.request(key + '.' + scope, {ifAvailable: true}, lock => {
      if (!isActive()) { resolve(false); return; }
      resolve(!!lock);
      if (lock) return new Promise(release => env.addEventListener('pagehide', release, {once: true}));
    }).catch(() => resolve(false));
  });
}

export async function openReceiptBook(env = window) {
  let store, scope, active = true;
  const entries = new Map();
  // pagehide also runs on entry into the back/forward cache. A frozen
  // document must never retain rights once it has released its Web Lock.
  env.addEventListener?.('pagehide', () => {
    active = false;
    store = null;
    entries.clear();
  }, {once: true});
  try {
    store = env.sessionStorage;
    const saved = JSON.parse(store.getItem(key) || 'null');
    if (typeof saved?.scope === 'string' && /^[a-f0-9-]{36}$/.test(saved.scope)
        && await holdTab(saved.scope, env, () => active)) {
      scope = saved.scope;
      if (active && Array.isArray(saved.entries)) {
        for (const entry of saved.entries) {
          if (entry?.expires_at * 1000 > Date.now() && typeof entry.resource === 'string') {
            entries.set(entry.resource, entry);
          }
        }
      }
    } else {
      scope = env.crypto.randomUUID();
      if (!await holdTab(scope, env, () => active)) store = null;
    }
  } catch {
    store = null;
  }

  function flush() {
    try {
      if (active && store) store.setItem(key, JSON.stringify({scope, entries: [...entries.values()]}));
    } catch {
      store = null;
    }
  }
  flush();
  return {
    get active() { return active; },
    get persistent() { return active && !!store; },
    lookup(row) {
      if (!active) return null;
      const current = entries.get(row?.resource);
      return matchesReceipt(row, current) ? current : null;
    },
    observe(row) {
      if (!row) return;
      const current = entries.get(row.resource);
      if (current && !matchesReceipt(row, current)) {
        entries.delete(row.resource);
        flush();
      }
    },
    record(row) {
      if (!active) return;
      this.observe(row);
      if (matchesReceipt(row, row)) {
        const {owner, resource, fence, issued_at, expires_at, lease_id} = row;
        entries.set(resource, {owner, resource, fence, issued_at, expires_at, lease_id});
        flush();
      }
    },
  };
}
