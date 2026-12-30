import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseNativeAgentSlots, slotChatSource } from "../src/lib/native-agent-slots.mjs";

test("native slots describe saved settings without claiming runtime activity", () => {
  const slots = parseNativeAgentSlots({
    ok: true,
    slots: {
      assistant_primary: { enabled: true, mode: "safe", model: "family/model:tag", backend: "local", running: true },
      worker_background: { enabled: false, mode: "full", backend: "ollama" },
      custom_slot: { enabled: "yes", mode: "unverified" },
    },
  });
  assert.deepEqual(slots, [
    { id: "assistant_primary", name: "Hauptassistent", enabled: true, mode: "Safe", model: "family/model:tag", backend: "Lokal" },
    { id: "worker_background", name: "Hintergrund-Worker", enabled: false, mode: "Full", model: "", backend: "Ollama" },
    { id: "custom_slot", name: "custom_slot", enabled: null, mode: "", model: "", backend: "" },
  ]);
});

test("native slots show the name of an agent the host reports", () => {
  const names = slots => parseNativeAgentSlots({ ok: true, slots }).map(slot => slot.name);
  assert.deepEqual(names({
    "system-blueprint-3": { name: " Rechercheur " },
    "system-blueprint-4": { name: "" },
    "system-blueprint-5": { name: { text: "x" } },
    "system-blueprint-6": { name: "a".repeat(400) },
    assistant_primary: { name: "Fremder Name" },
  }), ["Rechercheur", "system-blueprint-4", "system-blueprint-5", "a".repeat(200), "Hauptassistent"]);
});

test("native slots omit unlisted config fields and reject endpoint-like values", () => {
  const [slot] = parseNativeAgentSlots({
    ok: true,
    slots: { voice_relay: {
      model: "https://example.test/model",
      backend: "https://example.test",
      custom_system_prompt: "test",
      api_token: "test",
    } },
  });
  assert.equal(slot.name, "Sprachweiterleitung");
  assert.equal(slot.model, "");
  assert.equal(slot.backend, "");
  assert.equal(slot.api_token, undefined);
  assert.equal(slot.custom_system_prompt, undefined);
});

test("native slots distinguish an empty catalog from failures and invalid payloads", () => {
  assert.deepEqual(parseNativeAgentSlots({ ok: true, slots: {} }), []);
  assert.throws(() => parseNativeAgentSlots({ ok: false, slots: {} }));
  assert.throws(() => parseNativeAgentSlots({ ok: true, slots: [] }));
  assert.throws(() => parseNativeAgentSlots({ ok: true, slots: { worker_background: null } }));
});

test("native slots use a read while the shared startup and lazy timeline follow the host decision", () => {
  const page = readFileSync(new URL("../src/pages/agenten/running.astro", import.meta.url), "utf8");
  const component = readFileSync(new URL("../src/components/NativeAgentSlots.astro", import.meta.url), "utf8");
  assert.match(page, /<div data-shared-agent-runtime hidden inert>/);
  assert.match(page, /<ReturnTimeline id="rt-running" lazy=\{true\}/);
  const sharedBoot = page.slice(page.indexOf("async function openSharedAgentWorkspace"));
  assert.match(sharedBoot, /if \(host === 'signed-out'\)/);
  assert.match(sharedBoot, /if \(host === 'mile201'\) return;[\s\S]*shared\.dispatchEvent/);
  const sharedHandler = page.slice(page.indexOf(".addEventListener('agent-workspace:shared-ready'"));
  assert.match(sharedHandler, /return-timeline:set[\s\S]*refreshAll\(\)[\s\S]*setInterval\(loadBackgroundWorkers,/);
  assert.match(component, /if \(host !== "mile201"\) return/);
  assert.match(component, /await fetch\("\/api\/slots", \{cache: "no-store", redirect: "error"\}\)/);
  assert.doesNotMatch(component, /method:\s*"POST"/);
});

const provider = {
  schema: 'mile201.chat-provider.v1', available: true, reason_code: null, editable: false,
  selected: {backend: 'ollama', model: 'sample/team:4'},
  backends: [{id: 'ollama', reachable: true, models: ['sample/team:4']}],
};

test("a live source needs a unique, reachable offer and a consistent host verdict", () => {
  const ready = {state: 'ready', name: 'Ollama', model: 'sample/team:4', fixed: true};
  assert.deepEqual(slotChatSource(provider), ready);
  assert.deepEqual(slotChatSource({...provider, editable: true}), {...ready, fixed: false});
  assert.deepEqual(slotChatSource({...provider, available: false, reason_code: 'gui_chat_model_unavailable',
    backends: [{id: 'ollama', reachable: false, models: []}]}), {...ready, state: 'unavailable'});
  assert.deepEqual(slotChatSource({...provider, available: false, reason_code: 'gui_chat_library_unavailable'}),
    {...ready, state: 'missing'});
  assert.deepEqual(slotChatSource({...provider, editable: true, selected: null, available: false,
    reason_code: 'gui_chat_provider_not_configured'}), {state: 'empty', fixed: false});
});

test("saved slots, unconfirmed sources and invalid identifiers never imply live availability", () => {
  const offer = provider.backends[0];
  assert.equal(slotChatSource({ok: true, slots: {}}), null);
  const bad = [
    null, {schema: 'unknown'}, {available: 1}, {selected: null},
    {selected: {backend: ['ollama'], model: 'sample/team:4'}}, {backends: [{...offer, id: ['ollama']}]},
    {reason_code: 'gui_chat_model_unavailable'}, {available: false}, {available: false, reason_code: 'unknown'},
    {backends: []}, {backends: [offer, offer]}, {backends: [{...offer, models: []}]},
    {backends: [{...offer, models: ['sample/team:4', 'sample/team:4']}]},
    {backends: [{...offer, reachable: false}]},
  ];
  for (const model of ['https://example.test/x', '', '\t', 'a\nb', 'x'.repeat(201), '<tag>', 'a\u202eb']) {
    bad.push({selected: {backend: 'ollama', model}, backends: [{...offer, models: [model]}]});
  }
  for (const override of bad) {
    assert.equal(slotChatSource(override && {...provider, ...override}), null, JSON.stringify(override));
  }
});

import { canChangeInbox, readInbox, updatedInbox } from "../src/lib/telegram-assignment.mjs";

const candidates = [1, 2].map(n => ({
  agent_id: "system-blueprint-" + n, name: "Robin", profile_version: 2, role_version: 3,
  fingerprint: String(n).repeat(64), chat_slot_id: "module-role-" + n + "-v3",
}));
const idle = {
  schema: "mile201.telegram-assignment.v1", state: "unassigned", reason: null,
  generation: "0".repeat(32), choices: candidates, selected: null,
  source: {module_id: "connectors", commit: "a".repeat(40), version: "1.2.2"},
};
const inboxWrite = {path: "/api/slots", method: "POST", auth: "device-bearer", kind: "write", available: true};

test("private inbox requires one device offer and an unambiguous owner revision", () => {
  assert.equal(canChangeInbox([inboxWrite]), true);
  for (const offers of [null, [], [inboxWrite, inboxWrite], [{...inboxWrite, reason_code: "closed"}],
    [{...inboxWrite, auth: "none"}], [{...inboxWrite, available: false}], [{...inboxWrite, kind: "read"}]]) {
    assert.equal(canChangeInbox(offers), false);
  }
  assert.deepEqual(readInbox(idle), idle);
  for (const change of [
    {choices: [candidates[1], candidates[1]]}, {state: "assigned"}, {reason: "model"},
    {selected: candidates[0].fingerprint}, {source: null}, {state: "paused", reason: null},
    {source: {...idle.source, module_id: "other"}}, {source: {...idle.source, commit: "not verified"}},
    {generation: []}, {schema: "other"}, {state: "running"}, {target_verified: true},
  ]) assert.equal(readInbox({...idle, ...change}), null);
  for (const change of [
    {agent_id: "system-blueprint-2"}, {role_version: 4}, {profile_version: true}, {fingerprint: []},
    {chat_slot_id: "buddha_chat"}, {name: "bad\u0000"}, {name: ["label"]}, {agent_id: "user-2"},
  ]) assert.equal(readInbox({...idle, choices: [{...candidates[0], ...change}]}), null);
  const paused = {...idle, state: "paused", reason: "permission", choices: [], source: null};
  assert.deepEqual(readInbox(paused), paused);
});

test("private inbox requires a matching confirmation with a new generation", () => {
  const choice = candidates[1].fingerprint;
  const assigned = {...idle, state: "assigned", generation: "a".repeat(32), selected: choice};
  const reply = {ok: true, slot_id: "telegram_inbox", telegram: assigned};
  assert.equal(updatedInbox(reply, idle, choice), true);
  assert.equal(updatedInbox(reply, idle, null), false);
  assert.equal(updatedInbox(reply, idle, candidates[0].fingerprint), false);
  assert.equal(updatedInbox(reply, assigned, choice), false);
  assert.equal(updatedInbox({...reply, ok: 1}, idle, choice), false);
  assert.equal(updatedInbox({...reply, slot_id: "other"}, idle, choice), false);
  assert.equal(updatedInbox({...reply, telegram: {...idle, generation: "b".repeat(32)}}, assigned, null), true);
});

test("private inbox accepts the host's UTF-8 titles and printable device labels", () => {
  const view = name => ({...idle, choices: [{...candidates[0], name}]});
  for (const name of ["r".repeat(480), "ä".repeat(240), "🌎".repeat(160), "خط\n\u202eTest"]) {
    assert.ok(readInbox(view(name)));
  }
  for (const name of ["r".repeat(481), "ä".repeat(241), "🌎".repeat(161), "x\u0000y"]) {
    assert.equal(readInbox(view(name)), null);
  }
});
