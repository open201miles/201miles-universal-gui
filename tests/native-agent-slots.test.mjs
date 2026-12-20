import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseNativeAgentSlots } from "../src/lib/native-agent-slots.mjs";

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
  assert.match(component, /if \(await getWorkspaceHost\(\) !== "mile201"\) return/);
  assert.match(component, /await fetch\("\/api\/slots", \{cache: "no-store", redirect: "error"\}\)/);
  assert.doesNotMatch(component, /method:\s*"POST"/);
});
