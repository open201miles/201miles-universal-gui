import {bindConsumerDevice} from "./consumer-api-auth.mjs";
import {getWorkspace} from "./workspace-host.mjs";
import {pair} from "./workspace-copy.mjs";

const choices = {
  mail: () => pair("E-Mail", "Email"),
  calendar: () => pair("Kalender", "Calendar"),
  telegram: () => "Telegram",
  briefing: () => pair("Morgenbriefing", "Morning briefing"),
};

const result = {
  mail_provider_missing: ["mail", () => pair("Der Host hat keinen Anbieter für E-Mail-Konten. Nutze vorerst dein Mailprogramm.", "This host has no email account provider. Use your email app for now.")],
  internal_calendar_only: ["calendar", () => pair("Das interne Kalendermodul ist verfügbar. Externe Kalenderkonten lassen sich hier noch nicht einrichten.", "The internal calendar module is available. External calendar accounts cannot be set up here yet."), "/life"],
  calendar_module_missing: ["calendar", () => pair("Das Kalendermodul fehlt. Prüfe assistant-core unter Module.", "The calendar module is missing. Check assistant-core under Modules."), "/modules"],
  messaging_module_missing: ["telegram", () => pair("Das Nachrichtenmodul fehlt oder ist deaktiviert. Prüfe connectors unter Module.", "The messaging module is missing or disabled. Check connectors under Modules."), "/modules"],
  delivery_setup_blocked: ["telegram", () => pair("Das Nachrichtenmodul ist vorhanden. Telegram-Versand ist gesperrt. Der Host unterstützt noch keine sichere Freigabe des Ziels.", "The messaging module is present. Telegram delivery is blocked. This host cannot securely authorize a destination yet.")],
  scheduler_module_missing: ["briefing", () => pair("Der Zeitplandienst fehlt oder ist inkompatibel. Prüfe den Scheduler unter Module.", "The scheduling service is missing or incompatible. Check the scheduler under Modules."), "/modules"],
  schedule_execution_blocked: ["briefing", () => pair("Zeitpläne können derzeit nicht zuverlässig ausgeführt werden. Prüfe den Dienst unter Zeitpläne.", "Schedules cannot run reliably right now. Check the service under Schedules."), "/routinen"],
  briefing_template_available: ["briefing", () => pair("Öffne unter Zeitpläne die Vorlage Morgenbriefing. Prüfe Agent, Uhrzeit und Zeitzone. Für die Aufgabenliste brauchen Agent und Zeitplan deine Freigabe. Schließe die Vorschau ohne Speichern, um keinen Zeitplan anzulegen.", "Open the morning briefing template under Schedules. Review the agent, time and time zone. Both the agent and schedule need your permission to use the task list. Close without saving to preview only."), "/routinen"],
};
const links = {
  "/life": () => pair("Kalender öffnen", "Open calendar"),
  "/modules": () => pair("Module prüfen", "Check modules"),
  "/routinen": () => pair("Zeitpläne öffnen", "Open schedules"),
};
const messages = {
  denied: () => pair("Melde dieses Gerät an und prüfe seine Freigabe.", "Sign in on this device and check its authorization."),
  unavailable: () => pair("Dieser Host bietet die lokale Prüfung noch nicht an.", "This host does not offer local checks yet."),
  pending: () => pair("Prüfung läuft …", "Checking…"),
  failed: () => pair("Die lokale Prüfung ist fehlgeschlagen. Versuche es erneut.", "The local check failed. Try again."),
};

export async function mountConnectionCheck() {
  const panel = document.getElementById("connection-check");
  const shared = document.querySelector(".connectors-page");
  const device = bindConsumerDevice();
  const {host, capabilities} = await getWorkspace();
  if (host === "signed-out") return;
  if (host !== "mile201") {
    shared.hidden = false;
    return;
  }
  const offered = Array.isArray(capabilities?.endpoints) && capabilities.endpoints.some(row =>
    row?.path === "/api/connections/check" && row.method === "GET" && row.kind === "read" &&
    row.auth === "device-bearer" && row.available === true);
  const title = document.getElementById("connections-title");
  title.removeAttribute("style");
  panel.prepend(title);
  const note = panel.querySelector("p");
  const label = panel.querySelector("label");
  const select = panel.querySelector("select");
  const button = panel.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const link = panel.querySelector("a");
  for (const key of ["", ...Object.keys(choices)]) select.add(new Option("", key));
  const current = () => device?.current() && window.bachDeviceFetchInstalled &&
    panel.isConnected && !document.getElementById("bach-device-login-needed");
  let state = current() ? (offered ? "" : "unavailable") : "denied";
  function show() {
    title.textContent = pair("Verbindungen prüfen", "Check connections");
    note.textContent = pair("Die Prüfung zeigt nur lokale Funktionen. Sie öffnet kein Konto, verschickt nichts und startet keinen Zeitplan.", "This checks local features only. It does not open an account, send anything or start a schedule.");
    label.textContent = pair("Dienst", "Service");
    for (const option of select.options) {
      option.textContent = option.value ? choices[option.value]() : pair("Dienst auswählen", "Choose a service");
    }
    button.textContent = pair("Lokal prüfen", "Check locally");
    select.disabled = ["denied", "unavailable", "pending"].includes(state);
    button.disabled = select.disabled || !select.value;
    const entry = result[state];
    status.textContent = entry ? entry[1]() : messages[state]?.() ?? "";
    link.hidden = !entry?.[2];
    link.removeAttribute("href");
    if (!link.hidden) {
      link.href = entry[2];
      link.textContent = links[entry[2]]();
    } else link.textContent = "";
  }
  function deny() {
    select.value = "";
    state = "denied";
    show();
  }
  select.addEventListener("change", () => {
    if (!current()) return deny();
    if (!select.disabled) state = "";
    show();
  });
  button.addEventListener("click", async () => {
    if (!current()) return deny();
    const service = select.value;
    if (!offered || button.disabled || !Object.hasOwn(choices, service)) return;
    state = "pending";
    show();
    try {
      const response = await fetch(`/api/connections/check?service=${service}`, {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
      });
      if ([401, 403].includes(response.status)) return deny();
      if (response.status !== 200 || response.headers.get("X-GUI-Auth-Mode") !== "device" ||
          response.headers.get("Cache-Control") !== "no-store") throw new Error();
      const data = await response.json();
      if (data?.service !== service || data.scope !== "local_capabilities" || data.account_verified !== false ||
          typeof data.reason !== "string" || !Object.hasOwn(result, data.reason) ||
          result[data.reason][0] !== service) throw new Error();
      if (state === "pending") state = data.reason;
    } catch {
      if (state === "pending") state = "failed";
    }
    if (current()) show(); else deny();
  });
  window.addEventListener("storage", event => { if (device?.affectedBy(event)) deny(); });
  window.addEventListener("focus", () => { if (!current()) deny(); });
  window.addEventListener("pageshow", () => { if (!current()) deny(); });
  window.addEventListener("bach-locale-change", () => { if (current()) show(); else deny(); });
  show();
  panel.hidden = false;
}
