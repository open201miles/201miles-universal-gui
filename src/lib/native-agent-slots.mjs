import { chatProviderNames, readChatProvider } from "./chat-provider.mjs";
import { offersDeviceEndpoint } from "./schedule-capabilities.mjs";

export function offersChatSource(endpoints, method = "GET") {
  return offersDeviceEndpoint(endpoints, "/api/chat-provider", method, method === "GET" ? "read" : "write")
    && !endpoints.find(row => row?.path === "/api/chat-provider" && row.method === method).reason_code;
}

// Slot flags are persisted settings. Only a separate, current host answer can establish availability.
export function slotChatSource(payload) {
  const state = readChatProvider(payload);
  if (!state) return null;
  const {selected, available, editable, reason_code: reason, backends} = state;
  if (!selected) {
    return !available && reason === "gui_chat_provider_not_configured" && editable
      ? {state: "empty", fixed: false} : null;
  }

  const {backend, model} = selected;
  if (typeof backend !== "string" || !model.trim() || model.trim() !== model
    || model.length > 200 || /:\/\/|[<>\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(model)) return null;
  const matches = backends.filter(row => row.id === backend);
  if (matches.length !== 1) return null;
  const [{models, reachable}] = matches;
  const offered = models.filter(entry => entry === model).length;
  if (offered > 1 || (!reachable && models.length)) return null;

  const detail = {name: chatProviderNames[backend], model, fixed: !editable};
  if (available) return reason === null && reachable && offered === 1 ? {...detail, state: "ready"} : null;
  if (reason === "gui_chat_library_unavailable") return {...detail, state: "missing"};
  if (reason === "gui_chat_local_auth_not_configured") return {...detail, state: "auth"};
  return reason === "gui_chat_model_unavailable" && !offered ? {...detail, state: "unavailable"} : null;
}

const SLOT_NAMES = new Map([
  ["assistant_primary", "Hauptassistent"],
  ["worker_background", "Hintergrund-Worker"],
  ["voice_relay", "Sprachweiterleitung"],
]);

const BACKEND_NAMES = new Map([
  ["local", "Lokal"],
  ["ollama", "Ollama"],
  ["201miles-chat", "mile201-Chat"],
]);

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function identifier(value, chars) {
  return typeof value === "string" && chars.test(value) ? value : "";
}

export function parseNativeAgentSlots(payload) {
  if (payload?.ok !== true || !record(payload.slots)) {
    throw new Error("Unbekannte Antwort für Agentenplätze");
  }

  return Object.entries(payload.slots).map(([key, slot]) => {
    const id = identifier(key, /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
    if (!id || !record(slot)) throw new Error("Ungültiger Eintrag für Agentenplatz");
    const backend = identifier(slot.backend, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/);
    const model = identifier(slot.model, /^(?!.*:\/\/)[A-Za-z0-9][A-Za-z0-9_.:/@ -]{0,159}$/);
    return {
      id,
      name: SLOT_NAMES.get(id) || (typeof slot.name === "string" && slot.name.trim().slice(0, 200)) || id,
      backend: BACKEND_NAMES.get(backend) || backend,
      model,
      enabled: typeof slot.enabled === "boolean" ? slot.enabled : null,
      mode: slot.mode === "safe" ? "Safe" : slot.mode === "full" ? "Full" : "",
    };
  });
}
