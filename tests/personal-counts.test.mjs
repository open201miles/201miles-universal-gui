import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createWorkspaceReader } from "../src/lib/workspace-host.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPersonalCounts } from "../src/lib/personal-counts.mjs";

const headers = {"X-GUI-Auth-Mode": "device", "Cache-Control": "no-store"};

test("keeps only safe counts including zero", async () => {
  const values = { contacts: 0, subscriptions: 3, tax_documents: 2 };
  const result = await readPersonalCounts(async (url, options) => {
    assert.equal(url, "/api/personal/counts");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    return Response.json({ ...values, extra: "discard" }, {headers});
  });
  assert.deepEqual(result, values);
});

test("distinguishes an unavailable snapshot from a missing feature or invalid payload", async () => {
  for (const status of [401, 403, 404]) {
    assert.equal(await readPersonalCounts(async () => new Response(null, {status})), null);
  }
  assert.deepEqual(await readPersonalCounts(async () => new Response(null, {status: 503, headers})), {unavailable: true});
  for (const contacts of [undefined, -1, 0.1, "123", null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(await readPersonalCounts(async () => Response.json({contacts, subscriptions: 1, tax_documents: 0}, {headers})), null);
  }
});

test("the GUI device wrapper sends the same bearer for capabilities and personal counts", async t => {
  const values = { contacts: 1, subscriptions: 0, tax_documents: 2 };
  const calls = [];
  const window = {
    async fetch(path, options) {
      calls.push([path, options.headers.get("Authorization")]);
      return Response.json(path === "/api/gui/capabilities"
        ? { schema: "mile201.gui.capabilities.v1", system: { id: "mile201" } }
        : values, {headers});
    },
  };
  runInNewContext(readFileSync(new URL("../public/device-fetch.js", import.meta.url), "utf8"), {
    window, document: {}, location: new URL("https://gui.example.test/"), URL, Request, Headers,
    localStorage: { getItem: key => key === "bach_device_token" ? "synthetic-device-fixture" : null },
  });
  t.mock.method(globalThis, "fetch", window.fetch);
  const workspace = await createWorkspaceReader()();
  assert.equal(workspace.host, "mile201");
  assert.deepEqual(await readPersonalCounts(), values);
  assert.deepEqual(calls, [
    ["/api/gui/capabilities", "Bearer synthetic-device-fixture"],
    ["/api/personal/counts", "Bearer synthetic-device-fixture"],
  ]);
});

test("requires a device-authenticated non-cacheable response", async () => {
  for (const partial of [{}, {"Cache-Control": "no-store"}, {"X-GUI-Auth-Mode": "device"}]) {
    assert.equal(await readPersonalCounts(async () =>
      Response.json({contacts: 1, subscriptions: 2, tax_documents: 3}, {headers: partial})), null);
  }
});
