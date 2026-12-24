import {workspaceCopy} from "./workspace-copy.mjs";

const MODULE_NAMES = new Map([
  ["mile201", "mile201-Laufzeit"],
  ["ellmos-system-gui", "mile201-Oberfläche"],
  ["201miles-chat", "mile201-Chat"],
  ["201miles-scheduler", "Zeitplanung"],
  ["assistant-core", "Nachrichten und Benachrichtigungen"],
  ["connectors", "Nachrichtenkanäle"],
  ["lock-master", "Lock-Master"],
  ["policy-registry", "Regelregister"],
  ["ticket-master", "Ticket-Master"],
  ["usmc", "USMC"],
]);

const REASONS = new Map([
  ["optional_module_not_installed", "Das optionale Modul fehlt in dieser Umgebung."],
  ["installed_but_not_importable", "Das vorhandene Paket lässt sich nicht laden."],
  ["installed_import_not_owned", "Das vorhandene Paket stellt den erwarteten Import nicht bereit."],
  ["web_bundle_not_configured", "Für die Oberfläche ist kein Build hinterlegt."],
  ["unsupported_requires_python", "Die Python-Anforderung ließ sich nicht auswerten."],
  // Reason codes of `ocean module list` (GET /api/modules/catalog).
  ["removal-pending", "Eine Entfernung ist noch nicht abgeschlossen."],
  ["invalid-receipt", "Der Installationsbeleg ist ungültig oder gehört zu einem anderen Modul."],
  ["placement-verification-failed", "Das Modul wurde seit der Installation verändert."],
  ["no-installation-receipt", "Nicht über den Installer installiert."],
]);

const NATIVE_STATES = new Map([
  ["available", { label: "Verfügbar", tone: "success", icon: "check" }],
  ["degraded", { label: "Eingeschränkt", tone: "warning", icon: "alert-triangle" }],
  ["unavailable", { label: "Nicht verfügbar", tone: "muted", icon: "alert-circle" }],
]);
const UNKNOWN = { label: "Unbekannt", tone: "muted", icon: "help-circle" };

const CATALOG_STATES = new Map([
  ["absent", { label: "Nicht installiert", tone: "muted", icon: "package" }],
  ["installed", { label: "Installiert", tone: "success", icon: "check" }],
  ["pending", { label: "Entfernung offen", tone: "warning", icon: "clock" }],
  ["blocked", { label: "Gesperrt", tone: "warning", icon: "lock" }],
  ["modified", { label: "Verändert", tone: "warning", icon: "alert-triangle" }],
  ["unmanaged", { label: "Nicht verwaltet", tone: "muted", icon: "package" }],
]);

export const MODULE_ACTIONS_UNAVAILABLE = "Modulverwaltung ist auf diesem Host nicht verfügbar.";
export const MODULE_ACTION_RUNNING = "Vorgang läuft weiter. Prüfe den Modulstatus erneut.";
export const MODULE_ACTION_ROUTES = {
  install: { preview: "/api/modules/install/preview", apply: "/api/modules/install/apply" },
  remove: { preview: "/api/modules/remove/preview", apply: "/api/modules/remove/apply" },
};

export function parseModuleCatalog(payload) {
  if (payload?.ok !== true || !Array.isArray(payload.modules)) {
    throw new Error("Unbekannter Modulkatalog");
  }
  const ids = new Set();
  const blocked = payload.blocked == null ? "" : string(payload.blocked.message)
    || "Der Arbeitsbereich ist gesperrt.";
  const modules = payload.modules.map(module => {
    const id = module?.catalog_id;
    if (!string(id) || ids.has(id)) throw new Error("Ungültige Katalog-ID");
    ids.add(id);
    return {
      id,
      name: moduleName(id, module.name),
      state: string(module.state),
      status: CATALOG_STATES.get(module.state) || UNKNOWN,
      pin: { kind: string(module.pin?.kind), value: string(module.pin?.value) },
      actions: Array.isArray(module.actions) ? module.actions : [],
      reason: reasonText(module.reason),
      capabilities: [],
    };
  });
  return { modules, blocked };
}

export function moduleRouteAvailable(endpoints, method, path) {
  return Array.isArray(endpoints) && endpoints.some(endpoint =>
    endpoint?.method === method && endpoint.path === path && endpoint.available === true);
}

export function decideModuleAction(module, { host, endpoints, blocked, awaitingChange } = {}) {
  if (host !== "mile201") return { action: null, reason: MODULE_ACTIONS_UNAVAILABLE };
  if (blocked) return { action: null, reason: blocked };
  if (awaitingChange) return { action: null, reason: awaitingChange };
  const action = module.state === "absent" ? "install" : module.state === "installed" ? "remove" : null;
  if (!action || !module.actions.includes(action)) {
    return { action: null, reason: module.reason || "Für diesen Zustand ist keine Aktion freigegeben." };
  }
  const available = Object.values(MODULE_ACTION_ROUTES[action]).every(path =>
    moduleRouteAvailable(endpoints, "POST", path));
  return available ? { action, reason: "" } : { action: null, reason: MODULE_ACTIONS_UNAVAILABLE };
}

export function moduleActionError(status, phase) {
  switch (status) {
    case 401: case 403: return "Melde dieses Gerät an, um die Module zu sehen.";
    case 404: case 405: case 501: case 503: return MODULE_ACTIONS_UNAVAILABLE;
    case 400: case 422: return "Die Modulanfrage wurde abgelehnt.";
    case 409: return "Die Vorschau ist nicht mehr gültig. Erstelle eine neue Vorschau.";
    case 423: return "Der Arbeitsbereich ist gesperrt. Prüfe den Modulstatus erneut.";
    case 504: return phase === "apply" ? MODULE_ACTION_RUNNING
      : "Die Anfrage hat zu lange gedauert. Versuche es erneut.";
    default: return phase === "apply" ? "Das Ergebnis ist unklar. Prüfe den Modulstatus erneut."
      : phase === "catalog" ? "Der Modulkatalog konnte nicht geladen werden."
      : "Die Vorschau konnte nicht geladen werden.";
  }
}

function string(value) {
  return typeof value === "string" ? value.trim() : "";
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function moduleName(id, label) {
  return string(label) || MODULE_NAMES.get(id) || id;
}

function reasonText(value) {
  const reason = string(value);
  return REASONS.get(reason) || reason;
}

export function parseNativeModules(payload) {
  if (payload?.ok !== true || !Array.isArray(payload.modules)) {
    throw new Error("Unbekannte Modulantwort");
  }
  return payload.modules.map(module => {
    const id = string(module?.id);
    if (!id) throw new Error("Modul-ID fehlt");
    return {
      id,
      name: moduleName(id, module.display_name),
      status: NATIVE_STATES.get(module.status) || UNKNOWN,
      version: string(module.version),
      role: string(module.detail?.role),
      packageName: string(module.package_name),
      capabilities: Array.isArray(module.capabilities) ? module.capabilities.map(string).filter(Boolean) : [],
      reason: reasonText(module.reason || module.detail?.reason),
    };
  });
}

export function parseStackBindings(payload) {
  if (!record(payload?.modules) || payload.success === false ||
      (payload.schema && payload.schema !== "bach.ocean-stack-bindings.v1") ||
      (payload.capability_extensions != null && !record(payload.capability_extensions))) {
    throw new Error("Unbekannte Stack-Bindungen");
  }

  return [["Kernmodul", payload.modules], ["Erweiterung", payload.capability_extensions ?? {}]]
    .flatMap(([group, entries]) => Object.entries(entries).map(([id, binding]) => ({
      id,
      name: moduleName(id, binding?.display_name),
      group,
      status: binding?.bound === true ? { label: "Gebunden", tone: "success", icon: "check" }
        : binding?.bound === false ? { label: "Ungebunden", tone: "muted", icon: "alert-circle" } : UNKNOWN,
      version: string(binding?.version),
      packageName: string(binding?.module),
      capabilities: [],
    })));
}

export function parseTransferContracts(payload) {
  if (!Array.isArray(payload?.contracts) || payload.success === false ||
      (payload.schema && payload.schema !== "bach.module-transfer-contract-catalog.v1")) {
    throw new Error("Unbekannte Transferverträge");
  }

  const required = Array.isArray(payload.required_steps)
    ? [...new Set(payload.required_steps.map(string).filter(Boolean))]
    : [];
  const validationByTask = new Map(
    Array.isArray(payload.validations) ? payload.validations.map(result => [String(result?.task_id), result]) : [],
  );
  const contracts = payload.contracts.map(contract => {
    const moduleId = string(contract?.module_id);
    const taskId = Number.isSafeInteger(contract?.task_id) ? String(contract.task_id) : string(contract?.task_id);
    if (!moduleId || !taskId) throw new Error("Transfervertrag ohne Modul oder Aufgaben-ID");
    const result = validationByTask.get(taskId);
    const valid = result?.module_id === moduleId ? result.valid : null;
    const steps = contract.steps;
    return {
      moduleId,
      taskId,
      adapterPath: string(steps?.step_3_pinned_adapter?.adapter_path),
      removalStatus: string(steps?.step_7_removal_gate?.removal_status),
      completeSteps: required.length && record(steps) ? required.filter(key => steps[key]?.completed === true).length : null,
      requiredSteps: required.length || null,
      status: valid === true ? { label: "Validiert", tone: "success", icon: "check" }
        : valid === false ? { label: "Prüfabweichung", tone: "warning", icon: "alert-triangle" } : UNKNOWN,
    };
  });
  const total = payload.total_contracts;
  const valid = payload.valid_contracts;
  const summary = Number.isSafeInteger(total) && total >= contracts.length &&
    Number.isSafeInteger(valid) && valid >= 0 && valid <= total ? { valid, total } : null;
  return { contracts, summary };
}

function searchText(value) {
  return String(value ?? "").trim().toLocaleLowerCase("de");
}

export function filterModules(modules, query) {
  const needle = searchText(query);
  return modules.filter(module => [module.name, module.id, module.packageName, module.group,
    module.version, module.status.label, workspaceCopy(module.name), workspaceCopy(module.status.label), ...module.capabilities].some(value => searchText(value).includes(needle)));
}

export function filterContracts(contracts, query) {
  const needle = searchText(query).replace(/^#/, "");
  return contracts.filter(contract => searchText(contract.moduleId).includes(needle) || contract.taskId.includes(needle));
}
