import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterContracts,
  filterModules,
  parseNativeModules,
  parseStackBindings,
  parseTransferContracts,
} from "../src/lib/workspace-modules.mjs";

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
