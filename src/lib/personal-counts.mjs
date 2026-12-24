import { getWorkspace } from "./workspace-host.mjs";
import { bindConsumerDevice } from "./consumer-api-auth.mjs";

export async function readPersonalCounts(fetchImpl = fetch) {
  try {
    const response = await fetchImpl("/api/personal/counts", {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    });
    if (response.headers.get("X-GUI-Auth-Mode") !== "device" ||
        response.headers.get("Cache-Control") !== "no-store") return null;
    if (response.status === 503) return { unavailable: true };
    if (response.status !== 200) return null;
    const { contacts, subscriptions, tax_documents } = await response.json();
    if ([contacts, subscriptions, tax_documents].every(value => Number.isSafeInteger(value) && value >= 0)) {
      return { contacts, subscriptions, tax_documents };
    }
  } catch {
    // Older hosts and signed-out devices have no personal overview.
  }
  return null;
}

export async function mountPersonalCounts() {
  const panel = document.getElementById("personal-counts");
  const title = document.getElementById("personal-title");
  const summary = document.getElementById("personal-summary");
  const device = bindConsumerDevice();
  if (!device || !window.bachDeviceFetchInstalled || !panel || !summary || !title) return;

  const lifetime = new AbortController();
  const options = {signal: lifetime.signal};
  function clear() {
    lifetime.abort();
    panel.hidden = true;
    summary.textContent = "";
    title.textContent = "";
  }
  function current() {
    if (lifetime.signal.aborted) return false;
    if (!panel.isConnected || !device.current() || document.getElementById("bach-device-login-needed")) {
      clear();
      return false;
    }
    return true;
  }
  window.addEventListener("pagehide", clear, options);
  window.addEventListener("pageshow", event => { if (event.persisted) clear(); }, options);
  window.addEventListener("storage", event => {
    if (device.affectedBy(event)) clear();
  }, options);
  window.addEventListener("focus", current, options);
  document.addEventListener("visibilitychange", current, options);

  const { host, capabilities } = await getWorkspace();
  const routes = capabilities?.endpoints;
  if (!current() || host !== "mile201" || !Array.isArray(routes) ||
      !routes.some(row => row?.path === "/api/personal/counts" && row.method === "GET" &&
        row.kind === "read" && row.auth === "device-bearer" && row.available === true)) return clear();

  const counts = await readPersonalCounts();
  if (!current() || !counts) return clear();
  function show() {
    const en = document.documentElement.lang === "en";
    title.textContent = en ? "Contacts, subscriptions and tax documents" : "Kontakte, Abos und Steuerbelege";
    summary.textContent = counts.unavailable
      ? (en ? "The local snapshot is unavailable." : "Die lokale Kopie ist nicht verfügbar.")
      : en
        ? `Local snapshot · Contacts: ${counts.contacts} · Subscriptions: ${counts.subscriptions} · Tax documents: ${counts.tax_documents}`
        : `Lokale Kopie · Kontakte: ${counts.contacts} · Abos: ${counts.subscriptions} · Steuerbelege: ${counts.tax_documents}`;
  }
  show();
  panel.hidden = false;
  window.addEventListener("bach-locale-change", show, options);

  // Same-tab logout does not emit a storage event. Never poll the server.
  const timer = setInterval(current, 1000);
  lifetime.signal.addEventListener("abort", () => clearInterval(timer), {once: true});
}
