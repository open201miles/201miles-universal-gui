import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const page = readFileSync(new URL("../src/pages/help.astro", import.meta.url), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1]
  .replace(/^\s*import \{ getWorkspaceHost \}.*$/m, "");
const report = {
  schema: "ellmos.doc-keeper-audit-report.v1",
  parity_check: {
    schema: "ellmos.open-ocean.cli-api-parity.v1",
    drift_detected: false,
  },
  findings: [],
};

function element() {
  return {
    isConnected: true, style: {}, addEventListener() {},
    children: [],
    textContent: "",
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); },
    set innerHTML(_value) { assert.fail("Audit data must be rendered as text"); },
  };
}

async function renderAudit(auditResponse, host = "shared", url = "/help") {
  const location = new URL(url, "http://localhost");
  const badge = element();
  const findings = element();
  const modules = element();
  const workspaceHelp = element();
  const sharedHelp = element();
  const requests = [];
  const focus = [];
  const target = Object.assign(element(), {
    focus(options) { focus.push(["focus", options.preventScroll]); },
    scrollIntoView() { focus.push(["scroll"]); },
  });
  const diagram = element();
  const original = element();
  const architecture = element();
  const modulesPanel = element();
  const nodes = {
    "workspace-memory": target,
    "kognitives-system-memory": original,
    "memory-process-map": diagram,
    "help-panel-architecture": architecture,
    "help-panel-modules": modulesPanel,
    "workspace-help": workspaceHelp,
    "shared-help": sharedHelp,
    "help-doc-audit-badge": badge,
    "help-doc-audit-findings": findings,
    "help-module-manifest-list": modules,
    "help-topic-list": element(), "help-topic-status": element(), "help-topic-search": element(),
    "help-topic-lang": element(), "help-topic-search-btn": element(),
    "help-topic-preview-title": element(), "help-topic-preview-body": element(),
  };
  for (const [id, node] of Object.entries(nodes)) node.id = id;
  const lookup = id => Object.values(nodes).find(node => node.id === id);
  await runInNewContext(script, {
    document: {
      createElement: element,
      getElementById: lookup,
      querySelectorAll: () => [],
    },
    getWorkspaceHost: async () => host,
    fetch: async (path) => {
      requests.push(path);
      if (path === "/api/domains/modules" || path.startsWith("/api/help/topics?")) return { ok: false };
      assert.equal(path, "/api/help/doc-audit");
      return auditResponse;
    },
    URLSearchParams,
    location, window: { location },
  });
  return { badge, findings, workspaceHelp, sharedHelp, requests, lookup, original, target, diagram, focus, architecture, modulesPanel };
}

test("reports missing or malformed audit responses as unavailable", async () => {
  assert.match(page, /role="status"[^>]*>Prüfstatus wird abgerufen/);
  for (const response of [{ ok: false }, { ok: true, json: async () => ({ findings: [] }) }]) {
    const { badge, findings } = await renderAudit(response);
    assert.equal(badge.textContent, "Prüfstatus nicht verfügbar");
    assert.equal(findings.children.length, 0);
  }
});

test("shows the limited CLI and language file check without a report date", async () => {
  const { badge } = await renderAudit({ ok: true, json: async () => report });
  assert.equal(badge.textContent, "Kurzcheck ohne datierten Bericht · Erwartete CLI-Einträge und Sprachdateien vorhanden");
});

test("dates archived findings and renders their fields even if the module service fails", async () => {
  const claim = "Literal <example> &text";
  const payload = {
    ...report,
    generated_at: "2026-11-01T12:00:00Z",
    parity_check: { ...report.parity_check, drift_detected: true },
    findings: [{
      cause: "unintended_erosion",
      doc_source: "SKILL.md",
      claim_statement: claim,
      deterministic_action: "review",
    }],
  };
  const { badge, findings } = await renderAudit({ ok: true, json: async () => payload });
  assert.match(badge.textContent, /^Bericht vom 01\.11\.2026.*Fehlende CLI-Einträge oder Sprachdateien$/);
  const [cause, , source, , actualClaim, , status] = findings.children[0].children;
  assert.equal(cause.textContent, "unintended_erosion");
  assert.equal(source.textContent, "SKILL.md");
  assert.equal(actualClaim, claim);
  assert.equal(status.textContent, "review");
});

test("native and signed-out help show the guide without legacy endpoint requests", async () => {
  for (const host of ["mile201", "signed-out"]) {
    const { workspaceHelp, sharedHelp, requests } = await renderAudit({ok: false}, host);
    assert.equal(workspaceHelp.hidden, false);
    assert.equal(sharedHelp.hidden, true);
    assert.deepEqual(requests, []);
  }
  const { workspaceHelp, sharedHelp, requests } = await renderAudit({ok: false}, "unknown");
  assert.equal(workspaceHelp.hidden, true);
  assert.equal(sharedHelp.hidden, false);
  assert.deepEqual(requests, ["/api/domains/modules", "/api/help/doc-audit", "/api/help/topics?lang=de&limit=60"]);
});

test("memory bookmarks transfer the diagram and focus only the requested local anchor", async () => {
  const anchor = "kognitives-system-memory";
  for (const host of ["mile201", "signed-out"]) {
    for (const hash of ["", "#other", "#" + anchor]) {
      const ui = await renderAudit({ok: false}, host, "/help?tab=architecture" + hash);
      assert.equal(ui.lookup(anchor), ui.target);
      assert.equal(ui.lookup("shared-memory"), ui.original);
      assert.equal(ui.lookup("workspace-memory"), undefined);
      assert.deepEqual(ui.target.children, [ui.diagram]);
      assert.deepEqual(ui.focus, hash === "#" + anchor ? [["focus", true], ["scroll"]] : []);
      assert.deepEqual(ui.requests, []);
    }
  }
  const unknown = await renderAudit({ok: false}, "unknown", "/help?tab=architecture#" + anchor);
  assert.equal(unknown.lookup(anchor), unknown.target);
  assert.deepEqual(unknown.focus, [["focus", true], ["scroll"]]);
  assert.deepEqual(unknown.requests, []);
  const shared = await renderAudit({ok: false}, "shared", "/help?tab=architecture#" + anchor);
  assert.equal(shared.lookup(anchor), shared.original);
  assert.equal(shared.architecture.style.display, "grid");
  assert.equal(shared.modulesPanel.style.display, "none");
  assert.deepEqual(shared.focus, []);
  assert.deepEqual(shared.requests, ["/api/domains/modules", "/api/help/doc-audit", "/api/help/topics?lang=de&limit=60"]);
});

test("memory anchors decode once and malformed escapes never move focus", async () => {
  for (const hash of ["kognitives%2Dsystem-memory", "%6Bognitives-system-memory", "%", "%E0%A4%A"]) {
    const ui = await renderAudit({ok: false}, "unknown", "/help?tab=architecture#" + hash);
    assert.deepEqual(ui.requests, []);
    assert.deepEqual(ui.focus, hash.endsWith("memory") ? [["focus", true], ["scroll"]] : []);
  }
  const twice = await renderAudit({ok: false}, "mile201", "/help?tab=architecture#%256Bognitives-system-memory");
  assert.deepEqual(twice.focus, []);
});
