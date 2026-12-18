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
]);

const NATIVE_STATES = new Map([
  ["available", { label: "Verfügbar", tone: "success", icon: "check" }],
  ["degraded", { label: "Eingeschränkt", tone: "warning", icon: "alert-triangle" }],
  ["unavailable", { label: "Nicht verfügbar", tone: "muted", icon: "alert-circle" }],
]);
const UNKNOWN = { label: "Unbekannt", tone: "muted", icon: "help-circle" };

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
    module.version, module.status.label, ...module.capabilities].some(value => searchText(value).includes(needle)));
}

export function filterContracts(contracts, query) {
  const needle = searchText(query).replace(/^#/, "");
  return contracts.filter(contract => searchText(contract.moduleId).includes(needle) || contract.taskId.includes(needle));
}
