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

// The same form reads and writes one verified trigger, including a separate readback.
export function offersScheduleEditor(endpoints) {
  const has = (path, method = 'GET') => offersDeviceEndpoint(endpoints, path, method, method === 'GET' ? 'read' : 'write');
  return has('/api/scheduler/status') && has('/api/system/core-agents') && has('/api/agent-studio/blueprints') &&
    has('/api/agent-triggers') && has('/api/agent-triggers', 'POST') &&
    ['GET', 'PUT', 'DELETE'].every(method => has('/api/agent-triggers/{id}', method));
}
