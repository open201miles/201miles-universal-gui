import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decideModuleAction,
  filterContracts,
  filterModules,
  MODULE_ACTION_ROUTES,
  MODULE_ACTION_RUNNING,
  MODULE_ACTIONS_UNAVAILABLE,
  moduleActionError,
  parseModuleCatalog,
  parseNativeModules,
  parseStackBindings,
  parseTransferContracts,
} from "../src/lib/workspace-modules.mjs";

test("the module catalog preserves exact IDs, reported pins, states, reasons and locks", () => {
  const states = ["absent", "installed", "pending", "blocked", "modified", "unmanaged", "future"];
  const { modules, blocked } = parseModuleCatalog({
    ok: true,
    blocked: { reason: "workspace-locked", message: "Wartung läuft" },
    modules: states.map(state => ({
      catalog_id: "Modul-" + state, state, pin: { kind: "commit", value: "abcd" },
      name: "Prüfmodul", reason: "Manuell verändert", actions: [],
    })),
  });
  assert.equal(blocked, "Wartung läuft");
  assert.deepEqual(modules.map(module => module.status.label), [
    "Nicht installiert", "Installiert", "Entfernung offen", "Gesperrt", "Verändert", "Nicht verwaltet", "Unbekannt",
  ]);
  assert.equal(modules[0].id, "Modul-absent");
  assert.equal(modules[0].name, "Prüfmodul");
  assert.equal(modules[0].reason, "Manuell verändert");
  assert.deepEqual(modules[0].pin, { kind: "commit", value: "abcd" });
  for (const code of ["removal-pending", "invalid-receipt", "placement-verification-failed", "no-installation-receipt"]) {
    const { reason } = parseModuleCatalog({ ok: true, modules: [{ catalog_id: "m", state: "blocked", pin: {}, actions: [], reason: code }] }).modules[0];
    assert.notEqual(reason, code);
  }
  assert.throws(() => parseModuleCatalog({ ok: false, modules: [] }));
  assert.throws(() => parseModuleCatalog({ ok: true, modules: [{ id: "registry-only" }] }));
  assert.throws(() => parseModuleCatalog({ ok: true, modules: [{ catalog_id: "x" }, { catalog_id: "x" }] }));
});

test("module actions require compatible states, server permission and both exact capabilities", () => {
  const endpoints = Object.values(MODULE_ACTION_ROUTES).flatMap(routes =>
    Object.values(routes).map(path => ({ method: "POST", path, available: true })));
  const context = { host: "mile201", endpoints };
  const absent = { state: "absent", actions: ["install"] };
  assert.equal(decideModuleAction(absent, context).action, "install");
  assert.equal(decideModuleAction({ state: "installed", actions: ["remove"] }, context).action, "remove");
  for (const state of ["pending", "blocked", "modified", "unmanaged", "unknown"]) {
    assert.deepEqual(decideModuleAction({ ...absent, state, reason: "Prüfgrund" }, context),
      { action: null, reason: "Prüfgrund" });
  }
  assert.equal(decideModuleAction({ ...absent, actions: ["remove"] }, context).action, null);
  assert.equal(decideModuleAction(absent, { ...context, blocked: "Wartung" }).reason, "Wartung");
  assert.equal(decideModuleAction(absent, { ...context, awaitingChange: MODULE_ACTION_RUNNING }).action, null);
  for (const incomplete of [
    { host: "shared" }, { host: "unknown" }, { endpoints: undefined },
    { endpoints: [{ ...endpoints[0], method: "GET" }, endpoints[1]] },
    { endpoints: [endpoints[0], { ...endpoints[1], available: false }] },
    { endpoints: endpoints.slice(1) },
  ]) {
    assert.deepEqual(decideModuleAction(absent, { ...context, ...incomplete }),
      { action: null, reason: MODULE_ACTIONS_UNAVAILABLE });
  }
});

test("module HTTP errors distinguish authorization, rejection, conflict, lock and an ongoing apply", () => {
  assert.match(moduleActionError(401, "catalog"), /Melde dieses Gerät/);
  assert.equal(moduleActionError(403, "preview"), moduleActionError(401, "catalog"));
  assert.match(moduleActionError(422, "catalog"), /abgelehnt/);
  assert.equal(moduleActionError(400, "apply"), moduleActionError(422, "catalog"));
  assert.match(moduleActionError(409, "apply"), /neue Vorschau/);
  assert.match(moduleActionError(423, "apply"), /Arbeitsbereich ist gesperrt/);
  assert.equal(moduleActionError(503, "catalog"), MODULE_ACTIONS_UNAVAILABLE);
  assert.equal(moduleActionError(504, "apply"), MODULE_ACTION_RUNNING);
  assert.match(moduleActionError(504, "catalog"), /zu lange gedauert/);
  assert.match(moduleActionError(500, "catalog"), /Modulkatalog/);
  assert.match(moduleActionError(500, "apply"), /Ergebnis ist unklar/);
});

test("native module status, version, capabilities and reasons reflect reported values", () => {
  const modules = parseNativeModules({ ok: true, modules: [
    { id: "mile201", status: "available", version: "0.1.0", capabilities: ["runtime.host"] },
    { id: "voice", display_name: "Sprache", status: "degraded", reason: "installed_but_not_importable" },
    { id: "other", enabled: true },
  ] });
  assert.equal(modules[0].name, "mile201-Laufzeit");
  assert.equal(modules[0].status.label, "Verfügbar");
  assert.equal(modules[0].version, "0.1.0");
  assert.deepEqual(filterModules(modules, "RUNTIME.HOST").map(module => module.id), ["mile201"]);
  assert.deepEqual(filterModules(modules, " Sprache ").map(module => module.id), ["voice"]);
  assert.equal(modules[1].status.label, "Eingeschränkt");
  assert.match(modules[1].reason, /lässt sich nicht laden/);
  assert.equal(modules[2].status.label, "Unbekannt");
  assert.equal(modules[2].version, "");
});

test("shared stack binding groups and explicit availability retain separate meanings", () => {
  const modules = parseStackBindings({
    schema: "bach.ocean-stack-bindings.v1",
    modules: { "task-master": { bound: true, module: "taskplan.lease" } },
    capability_extensions: { voice: { bound: false }, talk: {} },
  });
  assert.deepEqual(modules.map(module => [module.group, module.status.label]), [
    ["Kernmodul", "Gebunden"], ["Erweiterung", "Ungebunden"], ["Erweiterung", "Unbekannt"],
  ]);
  assert.deepEqual(filterModules(modules, "lease").map(module => module.id), ["task-master"]);
});

test("contract search uses module and task ID while validation and completed steps use API evidence", () => {
  const result = parseTransferContracts({
    schema: "bach.module-transfer-contract-catalog.v1",
    required_steps: ["step_3_pinned_adapter", "step_7_removal_gate"],
    valid_contracts: 0,
    total_contracts: 2,
    contracts: [
      { module_id: "demo", task_id: 1854, steps: {
        step_3_pinned_adapter: { completed: true, adapter_path: "tools/demo.py" },
        step_7_removal_gate: { completed: false, removal_status: "retained_for_rollback" },
      } },
      { module_id: "another", task_id: 1855 },
    ],
    validations: [{ module_id: "demo", task_id: 1854, valid: false }],
  });
  assert.deepEqual(result.summary, { valid: 0, total: 2 });
  assert.equal(result.contracts[0].completeSteps, 1);
  assert.equal(result.contracts[0].requiredSteps, 2);
  assert.equal(result.contracts[0].adapterPath, "tools/demo.py");
  assert.equal(result.contracts[0].removalStatus, "retained_for_rollback");
  assert.equal(result.contracts[0].status.label, "Prüfabweichung");
  assert.equal(result.contracts[1].status.label, "Unbekannt");
  assert.equal(result.contracts[1].completeSteps, null);
  assert.deepEqual(filterContracts(result.contracts, "#1854").map(contract => contract.moduleId), ["demo"]);
  assert.deepEqual(filterContracts(result.contracts, "ano").map(contract => contract.taskId), ["1855"]);
});

test("empty lists are accepted while malformed and failed lists raise errors", () => {
  assert.deepEqual(parseNativeModules({ ok: true, modules: [] }), []);
  assert.deepEqual(parseStackBindings({ modules: {} }), []);
  assert.deepEqual(parseTransferContracts({ contracts: [] }), { contracts: [], summary: null });
  assert.throws(() => parseNativeModules({ ok: false, modules: [] }));
  assert.throws(() => parseNativeModules({ ok: true, modules: [{}] }));
  assert.throws(() => parseStackBindings({ modules: [] }));
  assert.throws(() => parseTransferContracts({ contracts: [{}] }));
});
