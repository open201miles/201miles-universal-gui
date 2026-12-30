// The setup belongs to one paired device. A manifest and the presence of a slot grant no authority.
import { offersDeviceEndpoint } from "./schedule-capabilities.mjs";
import { pair, writeCopy } from "./workspace-copy.mjs";

const hex = (value, length) => typeof value === "string" && value.length === length && /^[a-f0-9]+$/.test(value);
const positive = n => Number.isSafeInteger(n) && n > 0;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function canChangeInbox(endpoints) {
  return offersDeviceEndpoint(endpoints, "/api/slots", "POST", "write") &&
    !endpoints.find(row => row?.path === "/api/slots" && row.method === "POST").reason_code;
}

export function trustedInboxReply(response) {
  return response.status === 200 && response.headers.get("X-GUI-Auth-Mode") === "device" &&
    response.headers.get("Cache-Control")?.toLowerCase().split(",").some(part => part.trim() === "no-store");
}

function validLabel(value) {
  // A blueprint title has up to 480 UTF-8 bytes. A renamed profile has up to 160 printable code points.
  if (typeof value !== "string" || !value || value.length > 480 || /[\u0000\p{Cs}]/u.test(value)) return false;
  return new TextEncoder().encode(value).length <= 480 ||
    (Array.from(value).length <= 160 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value));
}

export function readInbox(value) {
  if (!record(value) || value.schema !== "mile201.telegram-assignment.v1" || "target_verified" in value ||
      !hex(value.generation, 32) || !Array.isArray(value.choices)) return null;
  const {source, state, reason, choices, selected} = value;
  if (source !== null && (!record(source) || source.module_id !== "connectors" || !hex(source.commit, 40) ||
      typeof source.version !== "string" || !/^\d+\.\d+\.\d+$/.test(source.version))) return null;
  if (!["assigned", "unassigned", "paused", "unavailable"].includes(state) ||
      ![null, "model", "permission", "role", "source"].includes(reason)) return null;
  if ((source === null) !== ["permission", "source"].includes(reason) ||
      (!source && !["paused", "unavailable"].includes(state)) || (source && state === "unavailable") ||
      (state === "paused" && !reason) || (state === "assigned" && reason) ||
      (choices.length && reason && (reason !== "role" || state !== "paused")) ||
      (!choices.length && !reason)) return null;
  const keys = new Set(), agents = new Set();
  for (const card of choices) {
    if (!record(card) || !hex(card.fingerprint, 64) || keys.has(card.fingerprint) ||
        typeof card.agent_id !== "string" || agents.has(card.agent_id) ||
        !positive(card.profile_version) || !positive(card.role_version) ||
        !validLabel(card.name)) return null;
    const match = /^system-blueprint-([1-9]\d{0,9})$/.exec(card.agent_id);
    if (!match || card.chat_slot_id !== "module-role-" + match[1] + "-v" + card.role_version) return null;
    keys.add(card.fingerprint);
    agents.add(card.agent_id);
  }
  if (state === "assigned" ? !keys.has(selected) : selected !== null) return null;
  return value;
}

export function updatedInbox(reply, previous, choice) {
  const view = readInbox(reply?.telegram);
  if (!view || reply?.slot_id !== "telegram_inbox" || reply?.ok !== true ||
      view.generation === previous.generation || view.selected !== choice) return false;
  return choice === null ? ["unassigned", "unavailable"].includes(view.state) :
    view.state === "assigned" && previous.choices.some(item => item.fingerprint === choice);
}

export async function saveInbox(view, choice) {
  const updates = {
    action: choice === null ? "clear" : "assign", confirmed: true, expected_generation: view.generation,
    ...(choice === null ? {} : {choice}),
  };
  const response = await fetch("/api/slots", {
    method: "POST", cache: "no-store", redirect: "error", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({slot_id: "telegram_inbox", updates}),
  });
  return trustedInboxReply(response) && updatedInbox(await response.json(), view, choice);
}

function line(parent, tag, message) {
  const node = document.createElement(tag);
  parent.append(node);
  writeCopy(node, message);
  return node;
}

function identity(parent, card) {
  const name = document.createElement("bdi");
  // A role title is user text. Keep its direction and control characters out of the ID.
  name.dir = "ltr";
  const label = document.createElement("span");
  label.dir = "auto";
  label.textContent = card.name.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]+/gu, " ").trim() || "…";
  const id = document.createElement("span");
  id.dir = "ltr";
  id.textContent = "#" + card.agent_id.slice("system-blueprint-".length);
  name.append(label, " · ", id);
  parent.append(name);
  line(parent, "small", en => pair("Rolle {0} · Profil {1}", "Role {0} · Profile {1}", en,
    card.role_version, card.profile_version));
}

export function inboxError(area) {
  area.replaceChildren();
  area.hidden = false;
  const text = line(area, "p", "Änderung nicht bestätigt. Bitte aktualisieren.");
  text.dataset.inboxError = "";
  text.setAttribute("role", "alert");
}

export function showInbox(area, view, editable, submit) {
  area.replaceChildren();
  area.hidden = !view;
  if (!view) return;
  const {state, choices, selected, source, reason} = view;
  line(area, "h3", "Privater Telegram-Eingang");
  const description = line(area, "p", state === "assigned" ? "Zugeordnet" :
    state === "paused" ? "Die Zuordnung ist pausiert." : "Keine Zuordnung. Der Eingang ruht.");
  description.dataset.inboxState = state;
  description.setAttribute("role", "status");
  if (selected) identity(description, choices.find(choice => choice.fingerprint === selected));
  if (reason) line(area, "p", {
    source: "Das installierte Modul ist nicht bestätigt.", permission: "Die lokale Freigabe fehlt.",
    role: "Prüfe die gespeicherte Rolle in deiner Agentenbibliothek.", model: "Kein Chatmodell eingerichtet.",
  }[reason]);
  if (source) {
    const origin = line(area, "p", "Modul und Version");
    const pin = document.createElement("code");
    pin.dir = "ltr";
    pin.textContent = "connectors · " + source.version + " · " + source.commit.slice(0, 12);
    origin.append(pin);
  }
  if (!editable) {
    line(area, "p", "Auf diesem Gerät ist die Zuordnung nur lesbar.");
    return;
  }
  const canRelease = ["assigned", "paused"].includes(state);
  if (!choices.length && !canRelease) return;
  const form = document.createElement("form");
  const group = document.createElement("fieldset");
  line(group, "legend", "Ziel für diesen Eingang");
  const alternatives = new Map();
  function addOption(card) {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "telegram-role";
    radio.value = card?.fingerprint ?? "clear";
    const text = document.createElement("span");
    if (card) identity(text, card);
    else writeCopy(text, "Zuordnung lösen");
    label.append(radio, text);
    group.append(label);
    alternatives.set(radio, card?.fingerprint ?? null);
  }
  for (const item of choices) if (item.fingerprint !== selected) addOption(item);
  if (canRelease) addOption(null);
  line(group, "p", "Nur Chat. Die Zuordnung startet keinen Dienst und sendet nichts.");
  const label = document.createElement("label");
  const confirm = document.createElement("input");
  confirm.type = "checkbox";
  confirm.disabled = true;
  label.append(confirm);
  line(label, "span", "Ich bestätige diese Änderung.");
  group.append(label);
  const save = line(group, "button", "Zuordnung speichern");
  save.type = "submit";
  save.disabled = true;
  let selectedRadio;
  group.addEventListener("change", event => {
    if (alternatives.has(event.target)) {
      selectedRadio = event.target;
      confirm.checked = false;
      confirm.disabled = false;
    }
    save.disabled = !(selectedRadio?.checked && confirm.checked);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (group.disabled || save.disabled || !confirm.checked || !selectedRadio?.checked ||
        !alternatives.has(selectedRadio) || !area.contains(form)) return;
    group.disabled = true;
    void submit(view, alternatives.get(selectedRadio));
  });
  form.append(group);
  area.append(form);
}
