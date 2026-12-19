function url(value) {
  try { return value ? new URL(value) : null; } catch { return null; }
}

export function canUseBrowserBack({
  nativeCanGoBack, historyLength = 0, href = '', referrer = '', navigationType,
  hasOpener = false, restored = false, addedLocalFragment = false, internalTransition = false,
} = {}) {
  // The Navigation API only exposes contiguous same-origin entries.
  if (typeof nativeCanGoBack === 'boolean') return nativeCanGoBack;
  const current = url(href);
  if (!current || !['http:', 'https:'].includes(current.protocol) || historyLength < 2) return false;
  if (addedLocalFragment) return true;
  if (!internalTransition || hasOpener || restored || navigationType !== 'navigate') return false;
  return url(referrer)?.origin === current.origin;
}

// A same-origin referrer can also be the result of location.replace() after an
// external entry. In older browsers require a matching link and a growing stack.
// Share the one-use receipt with every back control in the same document.
const transitions = new WeakMap();
const receiptKey = 'bach-back-transition';

function trackLinks(browser) {
  const {document, location, history} = browser;
  if (transitions.has(document)) return transitions.get(document);
  let arrived = false;
  try {
    const storage = browser.sessionStorage;
    const raw = storage.getItem(receiptKey);
    storage.removeItem(receiptKey);
    if (raw) {
      const receipt = JSON.parse(raw);
      const age = Date.now() - receipt.at;
      arrived = age >= 0 && age < 30000 && history.length === receipt.length + 1 &&
        receipt.from === url(document.referrer)?.pathname && receipt.to === location.pathname;
    }
  } catch { /* Storage is optional. Only offer a known destination. */ }
  transitions.set(document, arrived);
  browser.addEventListener('click', event => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target?.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const to = url(link.href);
    if (to?.origin !== location.origin ||
        (to.pathname === location.pathname && to.search === location.search)) return;
    try {
      // No query, fragment, or URL to navigate to is persisted.
      browser.sessionStorage.setItem(receiptKey, JSON.stringify({
        from: location.pathname, to: to.pathname, length: history.length, at: Date.now(),
      }));
    } catch { /* Private sessions can deny storage. */ }
  });
  return arrived;
}

export function observeBrowserBack(update, browser = window) {
  const {navigation, history, location, document, performance} = browser;
  const legacy = typeof navigation?.canGoBack !== 'boolean';
  const internalTransition = legacy && trackLinks(browser);
  const initial = location.href;
  const fragments = new Set();
  let previousLength = history.length;
  let restored = false;

  function canGoBack() {
    return canUseBrowserBack({
      nativeCanGoBack: navigation?.canGoBack,
      historyLength: history.length,
      href: location.href,
      referrer: document.referrer,
      navigationType: performance?.getEntriesByType?.('navigation')?.[0]?.type,
      hasOpener: Boolean(browser.opener),
      addedLocalFragment: fragments.has(location.href),
      internalTransition,
      restored,
    });
  }

  const render = () => update(canGoBack());
  navigation?.addEventListener?.('currententrychange', render);
  browser.addEventListener('pageshow', event => {
    if (event.persisted) {
      restored = true;
      previousLength = history.length;
    }
    render();
  });
  browser.addEventListener('popstate', render);
  if (legacy) browser.addEventListener('hashchange', event => {
    const before = url(event.oldURL);
    const after = url(event.newURL);
    // Traversal keeps history.length constant. Remember earlier local anchors
    // so Back from #b to #a still offers the step from #a to the initial page.
    if (history.length > previousLength && before && after && after.href !== initial &&
        before.origin === after.origin && before.pathname === after.pathname &&
        before.search === after.search && before.hash !== after.hash) {
      fragments.add(after.href);
    }
    previousLength = history.length;
    render();
  });
  render();
  return canGoBack;
}
