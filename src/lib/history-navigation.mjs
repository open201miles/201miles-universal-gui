function url(value) {
  try { return value ? new URL(value) : null; } catch { return null; }
}

export function canUseBrowserBack({
  nativeCanGoBack, historyLength = 0, href = '', referrer = '', navigationType,
  hasOpener = false, restored = false, addedLocalFragment = false,
} = {}) {
  // The Navigation API exposes same-origin entries contiguous to the current document.
  if (typeof nativeCanGoBack === 'boolean') return nativeCanGoBack;
  const current = url(href);
  if (!current || !['http:', 'https:'].includes(current.protocol) || historyLength < 2) return false;
  if (addedLocalFragment) return true;

  // Older engines cannot inspect the preceding entry. Require a normal incoming
  // navigation as well as a same-origin referrer and actual entries in this tab.
  if (hasOpener || restored || navigationType !== 'navigate') return false;
  return url(referrer)?.origin === current.origin;
}

export function observeBrowserBack(update, browser = window) {
  const {navigation, history, location, document, performance} = browser;
  let previousLength = history.length;
  let addedLocalFragment = false;
  let restored = false;

  function canGoBack() {
    return canUseBrowserBack({
      nativeCanGoBack: navigation?.canGoBack,
      historyLength: history.length,
      href: location.href,
      referrer: document.referrer,
      navigationType: performance?.getEntriesByType?.('navigation')?.[0]?.type,
      hasOpener: Boolean(browser.opener),
      addedLocalFragment,
      restored,
    });
  }

  const render = () => update(canGoBack());
  navigation?.addEventListener?.('currententrychange', render);
  browser.addEventListener('pageshow', event => {
    if (event.persisted) {
      restored = true;
      addedLocalFragment = false;
      previousLength = history.length;
    }
    render();
  });
  browser.addEventListener('popstate', render);
  browser.addEventListener('hashchange', event => {
    const before = url(event.oldURL);
    const after = url(event.newURL);
    addedLocalFragment = history.length > previousLength && before && after &&
      before.origin === after.origin && before.pathname === after.pathname && before.search === after.search;
    previousLength = history.length;
    render();
  });
  render();
  return canGoBack;
}
