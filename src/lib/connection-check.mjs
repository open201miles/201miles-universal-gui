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
  delivery_setup_blocked: ["telegram", () => pair("Das Nachrichtenmodul ist vorhanden. Für dieses Gerät wird keine Einzelmeldung angeboten. Der Telegram-Zugang wurde nicht geprüft.",
    "The messaging module is present. No one-time notice is offered for this device. Telegram access has not been checked.")],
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
  ready: () => pair("Die Kontoprüfung ist für dieses Gerät eingerichtet. Der Zugang wurde noch nicht geprüft.",
    "This device can check the account. Access has not yet been verified."),
  inconclusive: () => pair("Zugriff nicht bestätigt. Prüfe den Dienst zuerst wieder lokal.",
    "Access not confirmed. Check the service locally again first."),
  denied: () => pair("Melde dieses Gerät an und prüfe seine Freigabe.", "Sign in on this device and check its authorization."),
  unavailable: () => pair("Dieser Host bietet die lokale Prüfung noch nicht an.", "This host does not offer local checks yet."),
  pending: () => pair("Prüfung läuft …", "Checking…"),
  failed: () => pair("Die lokale Prüfung ist fehlgeschlagen. Versuche es erneut.", "The local check failed. Try again."),
};

function offers(endpoints, path, method, kind) {
  if (!Array.isArray(endpoints)) return false;
  const matches = endpoints.filter(row => row?.path === path && row.method === method);
  return matches.length === 1 && matches[0].kind === kind &&
    matches[0].auth === "device-bearer" && matches[0].available === true;
}

function confirmed(response) {
  return response.status === 200 && response.headers.get("X-GUI-Auth-Mode") === "device" &&
    response.headers.get("Cache-Control") === "no-store";
}

function accountChoice(service, data) {
  return (service === "mail" || service === "calendar") && Object.keys(data).length === 5 &&
    typeof data.binding === "string" && /^[a-f0-9]{64}$/.test(data.binding);
}

function verifiedStatus(service, data) {
  if (data?.service !== service || data.scope !== "remote_status" || data.account_verified !== true) return false;
  if (service === "calendar") return Object.keys(data).length === 3;
  return service === "mail" && Object.keys(data).length === 5 &&
    Number.isInteger(data.messages) && Number.isInteger(data.unseen) &&
    data.unseen >= 0 && data.unseen <= data.messages && data.messages <= 4294967295;
}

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
  const offered = offers(capabilities?.endpoints, "/api/connections/check", "GET", "read");
  const canCheck = offers(capabilities?.endpoints, "/api/connections/read-status", "POST", "action");
  // A device can be allowed a single scheduled notice without general Telegram access.
  const scheduledNotice = offers(capabilities?.endpoints, "/api/routines/notice", "GET", "read") &&
    offers(capabilities?.endpoints, "/api/routines/notice", "POST", "action") &&
    offers(capabilities?.endpoints, "/api/scheduler/status", "GET", "read");
  const title = document.getElementById("connections-title");
  title.removeAttribute("style");
  panel.prepend(title);
  const note = panel.querySelector("p");
  const label = panel.querySelector("label");
  const select = panel.querySelector("select");
  const button = panel.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const link = panel.querySelector("a");
  const account = panel.querySelector("#account-access");
  const confirm = account.querySelector("#allow-account");
  const check = account.querySelector("#check-account");
  for (const key of ["", ...Object.keys(choices)]) select.add(new Option("", key));
  const current = () => device?.current() && window.bachDeviceFetchInstalled &&
    panel.isConnected && !document.getElementById("bach-device-login-needed");
  let state = current() ? (offered ? "" : "unavailable") : "denied";
  let choice = null;
  let outcome = null;
  let version = 0;
  let busy = false;

  function showAccount() {
    const visible = Boolean(canCheck && choice && select.value === choice.service && !busy);
    account.hidden = account.disabled = !visible;
    check.disabled = !visible || !confirm.checked;
    if (!visible) return;
    const mail = choice.service === "mail";
    account.querySelector("legend").textContent = mail
      ? pair("Posteingang prüfen", "Check inbox")
      : pair("Kalenderzugriff prüfen", "Check calendar access");
    account.querySelector("p").textContent = mail
      ? pair("Der Host meldet sich beim Mailanbieter an und fragt nur die Anzahl aller und der ungelesenen Nachrichten ab. Er lädt keine Inhalte.",
        "The host signs in to the email provider to count all and unread messages. It does not retrieve their contents.")
      : pair("Der Host meldet sich beim Kalenderanbieter an und prüft das Leserecht. Er lädt keine Termine.",
        "The host signs in to the calendar provider to check read permission. It does not retrieve events.");
    account.querySelector("span").textContent = mail
      ? pair("Ich erlaube diese eine Abfrage beim Mailanbieter.", "I allow this one request to the email provider.")
      : pair("Ich erlaube diese eine Abfrage beim Kalenderanbieter.", "I allow this one request to the calendar provider.");
    check.textContent = pair("Einmal prüfen", "Check once");
  }
  function show() {
    title.textContent = pair("Verbindungen prüfen", "Check connections");
    note.textContent = pair("Mit „Lokal prüfen“ siehst du die verfügbaren Funktionen. Erst nach deiner Bestätigung kann der Host ein Konto prüfen. Er verschickt nichts und startet keine Synchronisierung.",
      "Check locally lists the features available here. Only a separate confirmation allows the host to check an account. It sends no messages and starts no sync.");
    label.textContent = pair("Dienst", "Service");
    for (const option of select.options) {
      option.textContent = option.value ? choices[option.value]() : pair("Dienst auswählen", "Choose a service");
    }
    button.textContent = pair("Lokal prüfen", "Check locally");
    select.disabled = busy || ["denied", "unavailable"].includes(state);
    button.disabled = select.disabled || !select.value;
    const entry = state === "delivery_setup_blocked" && scheduledNotice
      ? ["telegram", () => pair("Das Nachrichtenmodul ist vorhanden. Unter Zeitpläne kannst du für einen aktiven Zeitplan eine einzelne Telegram-Meldung prüfen und ausdrücklich freigeben. Der Zugang wurde nicht geprüft.",
        "The messaging module is present. Under Schedules, you can preview and explicitly allow one Telegram notice for an active schedule. Access has not been checked."), "/routinen"]
      : result[state];
    status.textContent = entry ? entry[1]() : messages[state]?.() ?? "";
    if (outcome) {
      status.textContent = outcome.service === "mail"
        ? pair("Posteingang geprüft. Insgesamt {0} Nachrichten, davon {1} ungelesen.", "Inbox checked. Total messages {0}, unread {1}.",
          undefined, outcome.messages, outcome.unseen)
        : pair("Leserechte bestätigt. Der Kalender kann gelesen werden.", "Calendar read access confirmed.");
    }
    link.hidden = !entry?.[2];
    link.removeAttribute("href");
    if (!link.hidden) {
      link.href = entry[2];
      link.textContent = links[entry[2]]();
    } else link.textContent = "";
    showAccount();
  }

  function reset(next) {
    version++;
    choice = null;
    outcome = null;
    confirm.checked = false;
    state = next;
    show();
  }

  function deny() {
    select.value = "";
    reset("denied");
  }

  async function run(service, remote) {
    const agreed = remote ? choice : null;
    busy = true;
    reset("pending");
    const id = version;
    const failed = remote ? "inconclusive" : "failed";
    try {
      const response = remote
        ? await fetch("/api/connections/read-status", {
          method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({service, binding: agreed.binding, confirm: true}),
        })
        : await fetch(`/api/connections/check?service=${service}`, {
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
        });
      if ([401, 403].includes(response.status)) return deny();
      if (!confirmed(response)) throw new Error();
      const data = await response.json();
      if (id !== version || select.value !== service) return;
      if (remote) {
        if (!verifiedStatus(service, data)) throw new Error();
        outcome = data;
        state = "";
      } else {
        if (data?.service !== service || data.scope !== "local_capabilities" || data.account_verified !== false ||
            typeof data.reason !== "string") throw new Error();
        if (data.reason === "account_check_available") {
          if (!canCheck || !accountChoice(service, data)) throw new Error();
          choice = {service, binding: data.binding};
          state = "ready";
        } else {
          if (!Object.hasOwn(result, data.reason) || result[data.reason][0] !== service) throw new Error();
          state = data.reason;
        }
      }
    } catch {
      if (id === version) state = failed;
    } finally {
      busy = false;
      if (!current()) deny();
      else if (id === version && select.value !== service) reset("");
      else show();
    }
  }

  select.addEventListener("change", () => {
    if (!current()) return deny();
    if (offered && state !== "denied") reset("");
  });
  button.addEventListener("click", () => {
    if (!current()) return deny();
    const service = select.value;
    if (busy || !offered || button.disabled || !Object.hasOwn(choices, service)) return;
    void run(service, false);
  });
  confirm.addEventListener("change", () => {
    if (!current()) return deny();
    showAccount();
  });
  check.addEventListener("click", () => {
    if (!current()) return deny();
    if (busy || !canCheck || !choice || choice.service !== select.value ||
        check.disabled || !confirm.checked || account.hidden || account.disabled) return;
    void run(choice.service, true);
  });
  window.addEventListener("pagehide", () => {
    if (offered && state !== "denied") reset("");
  });
  window.addEventListener("storage", event => { if (device?.affectedBy(event)) deny(); });
  window.addEventListener("focus", () => { if (!current()) deny(); });
  window.addEventListener("pageshow", () => { if (!current()) deny(); });
  window.addEventListener("bach-locale-change", () => { if (current()) show(); else deny(); });
  show();
  panel.hidden = false;
}
