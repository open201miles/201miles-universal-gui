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
