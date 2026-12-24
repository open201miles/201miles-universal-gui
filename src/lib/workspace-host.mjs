import {capabilityProvider} from './gui-capabilities.mjs';
import {writeCopy} from './workspace-copy.mjs';

// A label, URL, locally stored value or missing endpoint cannot identify a host.
// Share one capability read per document between the shell and page components.
export function createWorkspaceReader(fetchImpl = fetch, timeout = 4000) {
  let pending;
  async function readWorkspace() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchImpl('/api/gui/capabilities', {
        cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403 && response.headers?.get?.('X-GUI-Auth-Mode') === 'device') {
        return {host: 'signed-out', capabilities: null};
      }
      // A missing route permits an explicit compatibility check, never host identification.
      if (response.status === 404) return {host: 'unknown', capabilities: null, routeMissing: true};
      if (!response.ok) return {host: 'unknown', capabilities: null};
      const value = await response.json();
      const provider = capabilityProvider(value);
      if (provider === 'mile201') return {host: 'mile201', capabilities: value};
      if (provider === 'bach') return {host: 'shared', capabilities: value};
    } catch {
      // Older shared hosts do not advertise capabilities. Keep their usual UI.
    } finally {
      clearTimeout(timer);
    }
    return {host: 'unknown', capabilities: null};
  }
  return function workspace({refresh = false} = {}) {
    if (refresh || !pending) pending = readWorkspace();
    return pending;
  };
}

// A confirmed shared host serves the legacy template even without a GUI asset.
export function anonymizerNotice(host, capabilities) {
  if (host === 'signed-out') return 'Melde dich an, um die Anonymisierung zu prüfen.';
  if (host !== 'shared' && host !== 'mile201') return 'Die Verfügbarkeit der Anonymisierung konnte nicht geprüft werden.';
  const pages = Array.isArray(capabilities?.pages)
    ? capabilities.pages.filter(page => page?.path === '/anonymizer') : [];
  // Only a missing declaration permits the legacy shared-host fallback.
  if (host === 'shared' && !pages.length) return null;
  const ready = pages.length > 0 && pages.every(page => ['configured', 'available'].includes(page.status));
  return ready ? null : 'Die Anonymisierung ist hier nicht verfügbar.';
}

export const getWorkspace = createWorkspaceReader();
export async function getWorkspaceHost(options) {
  return (await getWorkspace(options)).host;
}

// Both host layouts share the same page heading. Keep it with the actions in
// the active header, or above the sign-in notice until access is available.
export function placeWorkspaceHeading(id, target, label) {
  const title = document.getElementById(id);
  if (!title || !target) return;
  title.removeAttribute('style');
  title.removeAttribute('data-i18n');
  writeCopy(title, label);
  target.prepend(title);
}
