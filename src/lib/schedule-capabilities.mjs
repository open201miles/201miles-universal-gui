// Inspect the host's device capability snapshot without making requests.
export function offersDeviceEndpoint(endpoints, path, method, kind) {
  if (!Array.isArray(endpoints)) return false;
  const matches = endpoints.filter(row => row?.path === path && row.method === method);
  return matches.length === 1 && matches[0].kind === kind &&
    matches[0].auth === 'device-bearer' && matches[0].available === true;
}

export function offersRoutineNotice(endpoints) {
  return offersDeviceEndpoint(endpoints, '/api/routines/notice', 'GET', 'read') &&
    offersDeviceEndpoint(endpoints, '/api/routines/notice', 'POST', 'action');
}

export function offersScheduledNotice(endpoints) {
  return offersRoutineNotice(endpoints) &&
    offersDeviceEndpoint(endpoints, '/api/scheduler/status', 'GET', 'read');
}
