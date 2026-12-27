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

test("installed guides use only the public module and revision, never host URLs or catalog pins", () => {
  const sha = "a".repeat(40);
  const base = {profile: "marker", source_commit: sha, installation_kind: "git", readme_languages: ["en", "de"]};
  const source = changes => parseNativeModules({ok: true, modules: [{id: "mile201", ...base, ...changes}]})[0].source;
  const repositories = {
    "mile201": "open201miles/mile201",
    "201miles-chat": "open201miles/201miles-chat",
    "ellmos-scheduler": "open201miles/201miles-scheduler",
    "assistant-core": "open201miles/assistant-core",
    "task-master": "open201miles/task-master",
    "USMC": "open201miles/usmc",
    "GARDENER": "open201miles/gardener",
    "policy-registry": "open201miles/policy-registry",
    "lock-master": "open201miles/lock-master",
    "connectors": "open201miles/connectors",
    "ocean-resources": "open201miles/201miles-resources",
    "201miles-agent-bridge": "open201miles/201miles-agent-bridge",
    "ellmos-talk": "open201miles/201miles-talk",
    "llm-note": "13upto200/llm-note",
    "ellmos-tray": "open201miles/201miles-tray",
    "agents-heart": "open201miles/agents-heart",
    "clutch": "open201miles/clutch",
  };
  for (const [id, repo] of Object.entries(repositories)) {
    const row = source({id, detail: {repo_url: "https://invalid.example/path"}, docs: {readme: "../file"}});
    assert.equal(row.revision, sha);
    assert.deepEqual(row.guides.map(item => item.href), ["README_de.md", "README.md"].map(file =>
      "https://github.com/" + repo + "/blob/" + sha + "/" + file));
  }
  for (const invalid of [{installation_kind: null}, {installation_kind: "gui_archive"}, {profile: "other"},
    {id: "__proto__"}, {id: "mile201 "}, {id: "private"}, {module_kind: "web_bundle"},
    ...["main", "0".repeat(40), sha + "?x=y", sha + "/README.md", sha.toUpperCase()].map(source_commit => ({source_commit}))]) {
    assert.equal(source(invalid).revision, "");
    assert.deepEqual(source(invalid).guides, []);
  }
  assert.deepEqual(source({readme_languages: ["../../readme", "javascript:alert(1)", "de", "de"]}).guides.map(g => g.lang), ["de"]);
  assert.deepEqual(source({readme_languages: null}).guides, []);
  const archive = {id: "ellmos-system-gui", module_kind: "web_bundle", status: "available", available: true, installation_kind: "gui_archive"};
  assert.deepEqual(source(archive), {archive: true, revision: sha, guides: []});
  assert.equal(source({...archive, available: false}).revision, "");
});


test("only a matching host receipt identifies an optional profile component", async () => {
  const {workspaceCopy} = await import("../src/lib/workspace-copy.mjs");
  const sha = "a".repeat(40);
  const pin = {kind: "git-commit", value: sha};
  const item = {catalog_id: "clutch", state: "unmanaged", pin, actions: [], reason: "no-installation-receipt"};
  const inventory = parseNativeModules({ok: true, modules: [
    {id: "clutch", profile: "marker", source_commit: sha, installation_kind: "git", status: "unavailable"},
  ]});
  const read = (items, overrides = {}) =>
    parseModuleCatalog({ok: true, modules: [{...item, ...overrides}]}, items).modules[0];
  const row = read(inventory);
  assert.equal(row.status.label, "Im Systemprofil");
  assert.equal(workspaceCopy(row.status.label, true), "In system profile");
  assert.equal(workspaceCopy(row.reason, true), "Manage this module through the system update.");
  assert.equal(row.state, "unmanaged");
  assert.deepEqual(row.actions, []);
  assert.equal(decideModuleAction(row, {host: "mile201"}).action, null);
  for (const other of [null, [], [...inventory, ...inventory], [{...inventory[0], id: "another"}],
    [{...inventory[0], source: {revision: ""}}], [{...inventory[0], source: {revision: "b".repeat(40)}}]]) {
    assert.equal(read(other).reason, "Für dieses Modul liegt kein Beleg einer Einzelinstallation vor.");
  }
  for (const override of [{pin: {kind: "unknown", value: sha}}, {reason: "other"}, {state: "modified"},
    {actions: ["remove"]}, {state: "installed", actions: ["remove"]}]) {
    assert.notEqual(read(inventory, override).status.label, row.status.label);
  }
  assert.equal(workspaceCopy(read([]).reason, true), "There is no individual installation receipt for this module.");
});

test("required modules explain the update path without exposing a reason code", async () => {
  const {workspaceCopy} = await import("../src/lib/workspace-copy.mjs");
  const receipt = {catalog_id: "mile201", state: "blocked", actions: [], reason: "required-by-installation"};
  const [row] = parseModuleCatalog({ok: true, modules: [receipt]}).modules;
  assert.equal(row.status.label, "Pflichtmodul");
  assert.equal(workspaceCopy(row.status.label, true), "Required module");
  assert.equal(row.reason, "Änderungen an diesem Modul erfolgen über die Systemaktualisierung.");
  assert.equal(decideModuleAction(row, {host: "mile201"}).action, null);
});
