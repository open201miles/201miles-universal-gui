import {bindConsumerDevice} from "./consumer-api-auth.mjs";
import {getWorkspace} from "./workspace-host.mjs";
import {pair} from "./workspace-copy.mjs";

const messages = {
  denied: () => pair("Melde dieses Gerät an und prüfe seine Freigabe für den Export.", "Sign in on this device and check its export permission."),
  unavailable: () => pair("Dieser Host bietet keinen Routinika-Export für gekoppelte Geräte an. Prüfe den Host und das Modul assistant-core.", "This host does not offer Routinika export for paired devices. Check the host and the assistant-core module."),
  prepare: () => pair("Vor dem Export muss die Administration die Routinen sichern und ihre Kennungen vorbereiten.", "Before export, ask the administrator to back up the routines and prepare their identifiers."),
  invalid: () => pair("Prüfe die Namen und Intervalle aller Routinen. Feste Tage lassen sich nicht übertragen.", "Check the names and intervals of all routines. Fixed days cannot be transferred."),
  pending: () => pair("Paket wird geprüft …", "Checking bundle…"),
  failed: () => pair("Kein gültiges Paket erhalten. Versuche es erneut.", "No valid bundle received. Try again."),
  requested: () => pair("Download angefordert. Prüfe deine Downloads.", "Download requested. Check your downloads."),
};

// Accept only the portable library subset. Never forward workspace metadata or attachments.
function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validBundle(data) {
  const empty = ["steps", "today", "history", "step_completions", "assets"];
  const fields = ["id", "title", "description", "has_time", "has_recurrence", "interval_type",
    "interval_value", "occurrences_per_interval", "is_active", "is_template"];
  return exactKeys(data, ["schema", "exported_at", "source", "settings", "items", ...empty]) &&
    data.schema === "routinika-bundle-v1" && typeof data.exported_at === "string" && Number.isFinite(Date.parse(data.exported_at)) &&
    exactKeys(data.source, ["app", "platform"]) && data.source.app === "mile201" && data.source.platform === "host" &&
    exactKeys(data.settings, []) && empty.every(key => Array.isArray(data[key]) && !data[key].length) &&
    Array.isArray(data.items) && data.items.every(item =>
      exactKeys(item, fields) && typeof item.id === "string" && /^[a-f0-9]{32}$/.test(item.id) &&
      typeof item.title === "string" && item.title.trim() && [...item.title].length <= 200 &&
      (item.description === null || typeof item.description === "string") &&
      item.has_time === 0 && item.has_recurrence === 1 && item.occurrences_per_interval === 1 &&
      ["täglich", "wöchentlich", "monatlich", "jährlich"].includes(item.interval_type) &&
      Number.isInteger(item.interval_value) && item.interval_value >= 1 && item.interval_value <= 365 &&
      [0, 1].includes(item.is_active) && item.is_template === 0) &&
    new Set(data.items.map(item => item.id)).size === data.items.length;
}

export async function mountRoutineExport() {
  const panel = document.getElementById("routine-export");
  const device = bindConsumerDevice();
  const {host, capabilities} = await getWorkspace();
  if (host !== "mile201") return;
  const pages = Array.isArray(capabilities?.pages) ? capabilities.pages.filter(row => row?.path === "/life") : [];
  if (pages.length !== 1 || !["configured", "available"].includes(pages[0].status)) return;
  const routes = Array.isArray(capabilities.endpoints) ? capabilities.endpoints.filter(row =>
    row?.path === "/api/routines/export" && row.method === "GET") : [];
  const offered = routes.length === 1 && routes[0].kind === "read" &&
    routes[0].auth === "device-bearer" && routes[0].available === true;
  const current = () => device?.current() && window.bachDeviceFetchInstalled &&
    panel.isConnected && !document.getElementById("bach-device-login-needed");
  const button = panel.querySelector("button");
  const note = panel.querySelector("p");
  const status = panel.querySelector("[role=status]");
  let state = current() ? (offered ? "" : "unavailable") : "denied";
  function show() {
    button.textContent = pair("Routinika-Paket herunterladen", "Download Routinika bundle");
    button.hidden = note.hidden = ["denied", "unavailable"].includes(state);
    button.disabled = button.hidden || state === "pending";
    note.textContent = pair("Alle Routinen mit Beschreibung, ohne Verlauf oder Fälligkeiten. Sichere Routinika Desktop vor dem Import. Dieser ersetzt passende Einträge und ihre Schritte.", "All routines with descriptions, without history or due dates. Back up Routinika Desktop before importing. Import replaces matching entries and their steps.");
    status.textContent = messages[state]?.() ?? "";
  }
  function deny() {
    state = "denied";
    show();
  }
  button.addEventListener("click", async () => {
    if (!current()) return deny();
    if (!offered || button.disabled) return;
    state = "pending";
    show();
    try {
      const response = await fetch("/api/routines/export", {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!current() || state !== "pending" || [401, 403].includes(response.status)) return deny();
      if ([404, 503].includes(response.status)) state = "unavailable";
      else if (response.status === 409) state = "prepare";
      else if (response.status === 422) state = "invalid";
      else {
        if (response.status !== 200 || response.headers.get("X-GUI-Auth-Mode") !== "device" ||
            response.headers.get("Cache-Control") !== "no-store" ||
            response.headers.get("Content-Type")?.split(";")[0] !== "application/json") throw new Error();
        const data = await response.json();
        if (!validBundle(data)) throw new Error();
        if (!current() || state !== "pending") return deny();
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type: "application/json"}));
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        link.href = url;
        link.download = "routinika-bundle-v1.json";
        link.click();
        state = "requested";
      }
    } catch {
      if (state === "pending") state = "failed";
    }
    if (current()) show(); else deny();
  });
  window.addEventListener("storage", event => { if (device?.affectedBy(event)) deny(); });
  window.addEventListener("pagehide", () => { if (state === "pending") deny(); });
  for (const event of ["focus", "pageshow", "bach-locale-change"]) {
    window.addEventListener(event, () => { if (current()) show(); else deny(); });
  }
  show();
  panel.hidden = false;
}
