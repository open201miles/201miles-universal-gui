const deviceKey = 'bach_device_token';

function readDevice() {
  try {
    const raw = localStorage.getItem(deviceKey);
    return raw && !/[^\x21-\x7e]/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

// Compare storage values before HTTP header normalization. Keep credentials private.
export function bindConsumerDevice() {
  const initial = readDevice();
  if (!initial) return null;
  return {
    current: () => readDevice() === initial,
    affectedBy: event => event.key === null || event.key === deviceKey,
  };
}

export function consumerApiHeaders(initial = {}) {
  const headers = new Headers(initial);
  const token = readDevice();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
}
