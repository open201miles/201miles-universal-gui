import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  applyAgentOverviewToContainer,
  classifyActualStartType,
  classifyAgentAccess,
  classifyAgentFunction,
  createAgentOverviewContent,
  createAgentOverviewController,
  decorateAgentOverviewCard,
  isConfirmedAgentRunning,
  normalizeAgentOverviewPreferences,
  projectAgentOverview,
  projectRunningSourceNotice,
  readAgentOverviewPreferences,
  summarizeAgentActivity,
  workerActivityLabel,
  writeAgentOverviewPreferences,
} from '../src/lib/agent-overview.mjs';
import {tileModelLines} from '../src/lib/agent-tile.mjs';

const runningPage = readFileSync(new URL('../src/pages/agenten/running.astro', import.meta.url), 'utf8');
const dashboardPage = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
const dashboardStyle = readFileSync(new URL('../src/styles/workspace-start.css', import.meta.url), 'utf8');

test('access, function, and actual start are separate evidence facets', () => {
  assert.equal(classifyAgentAccess({backend:'ollama', model:'qwen'}), 'local');
  assert.equal(classifyAgentAccess({backend:'ollama', model:'qwen:cloud'}), 'cloud');
  assert.equal(classifyAgentAccess({backend:'openrouter', model:'provider/model'}), 'cloud');
  assert.equal(classifyAgentAccess({backend:'codex', model:'subscription-route'}), 'prompt');
  assert.equal(classifyAgentAccess({backend:'hermes', model:'possibly-local'}), 'unknown');
  assert.equal(classifyAgentAccess({backend:'new-provider', model:'model'}), 'unknown');
  assert.deepEqual(classifyAgentFunction({backend:'ollama', role_id:'reviewer'}, 'core'), {id:'reviewer', label:'reviewer'});
  assert.deepEqual(classifyAgentFunction({backend:'openrouter', role_id:'reviewer'}, 'core'), {id:'reviewer', label:'reviewer'});
  assert.equal(classifyActualStartType({run_mode:'always_on', trigger:'cron', mode:'safe'}), 'unknown');
});

test('only a verified running projection enters the active lane', () => {
  assert.equal(classifyActualStartType({actual_start_type:'manual'}), 'unknown');
  assert.equal(isConfirmedAgentRunning({runtime_verified:true,running:true,status:'running'}), true);
  assert.equal(isConfirmedAgentRunning({runtime_verified:true,running:true,status:'stopping'}), false);
  assert.equal(isConfirmedAgentRunning({runtime_verified:false,running:true,status:'running'}), false);
});

test('confirmed Running cards remain visible while mixed source state is explicitly uncertain', () => {
  const notice = projectRunningSourceNotice([
    {count:1,state:'available'},
    {count:0,state:'unconfirmed'},
  ]);
  assert.equal(notice.hidden, false);
  assert.match(notice.text, /Bestätigte Läufe werden angezeigt/);
  assert.match(notice.text, /unvollständig oder nicht verfügbar/);

  assert.equal(workerActivityLabel(1, true), '1 bestätigt aktiv (Running) · weitere Laufzustände unbestätigt');
  assert.equal(workerActivityLabel(0, true), '0 bestätigt aktiv (Running) · weitere Laufzustände unbestätigt');
  assert.doesNotMatch(workerActivityLabel(0, true), /\b0 aktiv \(Running\)/);
  assert.deepEqual(projectRunningSourceNotice([
    {count:1,state:'available'},
    {count:0,state:'available'},
  ]), {hidden:true,text:''});
  assert.deepEqual(projectRunningSourceNotice([
    {count:0,state:'available'},
    {count:0,state:'available'},
  ]), {hidden:false,text:'Kein Agentenlauf aktiv.'});
  assert.match(runningPage, /projectRunningSourceNotice\(sources,/);
  assert.match(runningPage, /workerActivityLabel\?\.\(runningWorkers\.length, workerStatusUnknown\)/);
});

test('dashboard never reports zero when either live source has uncertain runtime state', () => {
  const confirmed = summarizeAgentActivity({schema:'bach.workers.status.v1',availability:'available',workers:[
    {id:'worker',runtime_verified:true,running:true,status:'running'},
    {id:'system-copy',system:true,runtime_verified:false,running:true,status:'running'},
  ]},{schema:'bach.core-system-agents.v1',agents:[
    {id:'core',runtime_verified:true,running:false,status:'idle'},
  ]});
  assert.equal(confirmed.available, true);
  assert.equal(confirmed.complete, true);
  assert.equal(confirmed.active.length, 1);
  assert.equal(confirmed.total, 2);
  const uncertain = summarizeAgentActivity({schema:'bach.workers.status.v1',availability:'available',workers:[
    {id:'starting',runtime_verified:true,running:false,status:'starting'},
  ]},{schema:'bach.core-system-agents.v1',agents:[]});
  assert.equal(uncertain.available, true);
  assert.equal(uncertain.complete, false);
  assert.equal(uncertain.active.length, 0);
  const unavailable = summarizeAgentActivity({schema:'bach.workers.status.v1',availability:'unavailable',workers:[]},{schema:'bach.core-system-agents.v1',agents:[]});
  assert.equal(unavailable.available, false);
});

test('pure projection filters and groups interleaved facets consistently', () => {
  const records = [
    {source:'worker',agent:{id:'zulu',name:'Zulu',backend:'ollama',model:'qwen',status:'idle'}},
    {source:'worker',agent:{id:'alpha',name:'Alpha',backend:'openrouter',model:'x',status:'idle'}},
    {source:'worker',agent:{id:'beta',name:'Beta',backend:'lmstudio',model:'local',status:'idle'}},
  ];
  const grouped = projectAgentOverview(records, {sort:'name',group:'access'});
  assert.deepEqual(grouped.groups.map(group=>group.label), ['Cloud / API','Lokal']);
  assert.deepEqual(grouped.groups.map(group=>group.items.map(item=>item.name)), [['Alpha'],['Beta','Zulu']]);
  const filtered = projectAgentOverview(records, {access:'local',query:'bet',sort:'name'});
  assert.deepEqual(filtered.items.map(item=>item.name), ['Beta']);
  assert.equal(filtered.total, 3);
  assert.equal(filtered.visible, 1);
});

test('preference storage failures fall back without interrupting the controls', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {configurable:true,get(){throw new Error('blocked storage getter');}});
    assert.deepEqual(readAgentOverviewPreferences(), normalizeAgentOverviewPreferences({}));
    assert.deepEqual(writeAgentOverviewPreferences({view:'list'}), normalizeAgentOverviewPreferences({view:'list'}));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

class FakeElement {
  constructor(tag, ownerDocument) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.dataset = {};
    this.children = [];
    this.hidden = false;
    this.className = '';
    this.parentNode = null;
    this.textContent = '';
    this.classList = {toggle:(name, enabled)=>{
      const classes = new Set(this.className.split(/\s+/).filter(Boolean));
      if (enabled) classes.add(name); else classes.delete(name);
      this.className = [...classes].join(' ');
      return enabled;
    }};
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(child=>child !== node);
      node.parentNode = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  addEventListener(type, callback) {
    this.listeners ||= {};
    this.listeners[type] = callback;
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child=>child !== this);
    this.parentNode = null;
  }
  querySelectorAll(selector) {
    if (selector === ':scope > [data-agent-overview-group]') return this.children.filter(node=>node.dataset.agentOverviewGroup);
    return [];
  }
}

function fakeContainer() {
  const document = {createElement(tag){return new FakeElement(tag, document);}};
  return new FakeElement('div', document);
}

function fakeOverviewRoot() {
  const controls = [];
  const document = {
    createElement(tag){return new FakeElement(tag, document);},
    querySelectorAll(selector){return selector === '[data-agent-overview-control]' ? controls : [];},
  };
  for (const key of ['query','access','function','start','sort','group','view']) {
    const control = new FakeElement(key === 'query' ? 'input' : 'select', document);
    control.dataset.agentOverviewControl = key;
    controls.push(control);
  }
  return {document, controls};
}

test('the same access filter and grouping control affect Ready and Running DOM cards', () => {
  const ready = fakeContainer();
  const running = fakeContainer();
  const readyLocal = new FakeElement('article', ready.ownerDocument);
  const runningCloud = new FakeElement('article', running.ownerDocument);
  const runningLocal = new FakeElement('article', running.ownerDocument);
  decorateAgentOverviewCard(readyLocal, {id:'ready-local',name:'Zulu',backend:'ollama',model:'qwen',status:'idle'}, {source:'worker',lane:'ready'});
  decorateAgentOverviewCard(runningCloud, {id:'active-cloud',name:'Alpha',backend:'openrouter',model:'x',status:'running'}, {source:'worker',lane:'running'});
  decorateAgentOverviewCard(runningLocal, {id:'active-local',name:'Beta',backend:'lmstudio',model:'local',status:'running'}, {source:'core',lane:'running'});
  ready.append(readyLocal);
  running.append(runningCloud,runningLocal);
  const groupedState = {access:'all',function:'all',start:'all',sort:'name',group:'access',view:'cards'};
  applyAgentOverviewToContainer(ready, groupedState, [readyLocal]);
  applyAgentOverviewToContainer(running, groupedState, [runningCloud,runningLocal]);
  assert.deepEqual(running.children.filter(node=>node.dataset.agentOverviewGroup).map(node=>node.textContent), ['Cloud / API','Lokal']);
  assert.deepEqual(running.children.filter(node=>node.dataset.agentOverviewCard).map(node=>node.dataset.agentOverviewName), ['Alpha','Beta']);

  const cloudOnly = {...groupedState, access:'cloud', group:'none', view:'list'};
  assert.deepEqual(applyAgentOverviewToContainer(ready, cloudOnly, [readyLocal]), {total:1,visible:0});
  assert.deepEqual(applyAgentOverviewToContainer(running, cloudOnly, [runningCloud,runningLocal]), {total:2,visible:1});
  assert.equal(readyLocal.hidden, true);
  assert.equal(runningCloud.hidden, false);
  assert.equal(runningLocal.hidden, true);
  assert.match(running.className, /agent-overview-list/);
});

test('filter changes immediately refresh the shared visible-count caption', () => {
  const root = fakeOverviewRoot();
  const container = new FakeElement('div', root.document);
  const local = new FakeElement('article', root.document);
  const cloud = new FakeElement('article', root.document);
  container.append(local, cloud);
  const captions = [];
  const controller = createAgentOverviewController(root.document, {
    storage:{getItem(){return null;},setItem(){}},
    onRefresh:projection=>captions.push(`${projection.visible} von ${projection.total}`),
  });
  controller.beginContainer(container);
  controller.register(container, local, {id:'local',backend:'ollama',model:'qwen',status:'running'});
  controller.register(container, cloud, {id:'cloud',backend:'openrouter',model:'x',status:'running'});
  controller.bind();
  assert.equal(captions.at(-1), '2 von 2');

  const access = root.controls.find(control=>control.dataset.agentOverviewControl==='access');
  access.value = 'local';
  access.listeners.change();
  assert.equal(local.hidden, false);
  assert.equal(cloud.hidden, true);
  assert.equal(captions.at(-1), '1 von 2');
  assert.match(runningPage, /createAgentOverviewController\(document, \{onRefresh:updateAgentOverviewSummary\}\)/);
  assert.match(dashboardPage, /createAgentOverviewController\(document, \{onRefresh:updateDashboardOverviewSummary\}\)/);
});

test('Running and Dashboard use the same persisted controller and projection', () => {
  const values = new Map();
  const storage = {getItem(key){return values.get(key) || null;},setItem(key,value){values.set(key,value);}};
  const firstRoot = fakeOverviewRoot();
  const firstContainer = new FakeElement('div', firstRoot.document);
  const firstLocal = new FakeElement('article', firstRoot.document);
  const firstCloud = new FakeElement('article', firstRoot.document);
  firstContainer.append(firstLocal, firstCloud);
  const runningController = createAgentOverviewController(firstRoot.document, {storage});
  runningController.bind();
  runningController.beginContainer(firstContainer);
  runningController.register(firstContainer, firstLocal, {id:'local',backend:'ollama',model:'qwen',status:'running'}, {source:'worker',lane:'running'});
  runningController.register(firstContainer, firstCloud, {id:'cloud',backend:'openrouter',model:'x',status:'running'}, {source:'core',lane:'running'});
  firstRoot.controls.find(control=>control.dataset.agentOverviewControl==='access').value = 'cloud';
  firstRoot.controls.find(control=>control.dataset.agentOverviewControl==='access').listeners.change();
  assert.equal(firstLocal.hidden, true);
  assert.equal(firstCloud.hidden, false);

  const dashboardRoot = fakeOverviewRoot();
  const dashboardContainer = new FakeElement('div', dashboardRoot.document);
  const dashboardLocal = new FakeElement('article', dashboardRoot.document);
  const dashboardCloud = new FakeElement('article', dashboardRoot.document);
  dashboardContainer.append(dashboardLocal, dashboardCloud);
  const dashboardController = createAgentOverviewController(dashboardRoot.document, {storage});
  dashboardController.beginContainer(dashboardContainer);
  dashboardController.register(dashboardContainer, dashboardLocal, {id:'local',backend:'lmstudio',model:'local',status:'running'}, {source:'worker',lane:'running'});
  dashboardController.register(dashboardContainer, dashboardCloud, {id:'cloud',backend:'openrouter',model:'x',status:'running'}, {source:'core',lane:'running'});
  dashboardController.bind();
  assert.equal(dashboardController.state.access, 'cloud');
  assert.equal(dashboardLocal.hidden, true);
  assert.equal(dashboardCloud.hidden, false);
});

test('the controls are wired to existing lanes and Core profiles are in the shared Ready section', () => {
  for (const id of ['agent-overview-access','agent-overview-function','agent-overview-start','agent-overview-sort','agent-overview-group','agent-overview-view']) {
    assert.match(runningPage, new RegExp(`id="${id}"`));
  }
  assert.match(runningPage, /registerAgentOverviewCard\(readyGrid, card, worker, 'worker', 'ready'\)/);
  assert.match(runningPage, /registerAgentOverviewCard\(runningList, card, worker, 'worker', 'running'\)/);
  assert.match(runningPage, /registerAgentOverviewCard\(runningTarget, card, agent, 'core', 'running'\)/);
  assert.match(runningPage, /registerAgentOverviewCard\(target, card, agent, 'core', 'ready'\)/);
  assert.ok(runningPage.indexOf('id="core-agent-cards"') < runningPage.indexOf('id="models-resources"'));
  for (const key of ['query','access','function','start','sort','group','view']) assert.match(dashboardPage, new RegExp(`data-agent-overview-control="${key}"`));
  assert.match(dashboardPage, /fetch\("\/api\/system\/workers"\)/);
  assert.match(dashboardPage, /fetch\("\/api\/system\/core-agents"\)/);
  assert.match(dashboardPage, /createAgentOverviewController\(document, \{onRefresh:updateDashboardOverviewSummary\}\)/);
  assert.match(dashboardPage, /if \(confirmedActivity\.complete\) \{\s*setStatus\(agentStatus, "activity", "Derzeit sind keine Agenten aktiv\."/);
  assert.match(dashboardPage, /if \(host === "mile201" \|\| host === "signed-out"\) \{[\s\S]*?return;[\s\S]*fetch\("\/api\/system\/workers"\)/);
});

function collectText(node) {
  return [node.textContent || '', ...(node.children || []).flatMap(collectText)].join(' ');
}

test('Dashboard and Running share the same complete read-only card content', () => {
  const document = fakeContainer().ownerDocument;
  const avatar = new FakeElement('img', document);
  avatar.className = 'agent-avatar-preview';
  const symbol = new FakeElement('img', document);
  symbol.className = 'ticket-symbol';
  const content = createAgentOverviewContent(document, {
    id:'worker-7', name:'Reviewer', backend:'ollama', model:'qwen3.5:4b', role_id:'reviewer',
    runtime_verified:true, task_id:2217, current_tool:'read_file', tool_round:3,
    max_tool_rounds:8, current_activity:'Prüft die Abgabe',
  }, {source:'worker', statusLabel:'Running · bestätigt', avatarNode:avatar, symbolNode:symbol});
  const text = collectText(content);
  for (const expected of ['Reviewer','Running · bestätigt','ID: worker-7','Zugang / Funktion: Lokal · reviewer',
    'Modell: qwen3.5:4b','Tatsächliche Startart: unbekannt','Task: #2217',
    'Aktuelles Werkzeug: read_file','Runde: 3','Rundenbudget: 8','Aktivität: Prüft die Abgabe'])
    assert.ok(text.includes(expected), `shared card is missing ${expected}`);
  assert.match(avatar.className, /agent-overview-runtime-avatar/);
  assert.match(symbol.className, /agent-overview-runtime-symbol/);

  const noRuntimeDetails = createAgentOverviewContent(document, {id:'worker-8',name:'Unknown'});
  const unknownText = collectText(noRuntimeDetails);
  assert.ok(!unknownText.includes('Runde: 0'));
  assert.ok(!unknownText.includes('Task: #0'));
  assert.match(runningPage, /createAgentOverviewMeta\(document, agent/);
  assert.match(dashboardPage, /createAgentOverviewContent\(document, agent/);
});

test('compact list hides filtered cards and secondary details, with avatars visible on Start', () => {
  assert.match(runningPage, /\.agent-overview-list \[data-agent-overview-card\]:not\(\[hidden\]\)\)\s*\{display:flex!important/);
  assert.match(dashboardStyle, /\.workspace-start \[hidden\]\s*\{\s*display: none !important/);
  assert.match(runningPage, /agent-overview-list \.agent-overview-runtime-avatar[^\n]*display:none!important/);
  assert.match(runningPage, /agent-overview-list \.agent-overview-runtime-meta[^\n]*display:none!important/);
  assert.match(dashboardStyle, /dashboard-running-agents\.agent-overview-list \.agent-overview-runtime-meta\s*\{\s*display: none/);
  assert.doesNotMatch(dashboardStyle, /agent-overview-runtime-avatar\s*\{\s*display:\s*none/);
  assert.match(runningPage, /@media\(max-width:680px\)\s*\{\.agent-overview-controls \.agent-overview-search \{grid-column:span 1\}\}/);
  assert.match(dashboardPage, /<details class="workspace-agent-filter">/);
  assert.match(dashboardStyle, /workspace-agent-search\s*\{[\s\S]*width: min\(100%, 25rem\)/);
});

test('Running and history lead, model bindings stay on agents, and shared resources require measurements', () => {
  const runningPosition = runningPage.indexOf('id="running-agents-title"');
  const historyPosition = runningPage.indexOf('id="activity-timeline"');
  const readyPosition = runningPage.indexOf('id="ready-agents-title"');
  const resourcesPosition = runningPage.indexOf('id="models-resources"');
  assert.ok(runningPosition >= 0 && runningPosition < historyPosition);
  assert.ok(historyPosition < readyPosition && readyPosition < resourcesPosition);
  assert.doesNotMatch(runningPage, /import ModelSockets|<ModelSockets\s*\/>/);
  assert.doesNotMatch(runningPage, /BachModelSockets|bach:model-sockets-changed|Systemslot\(s\)|Systemslot-Laufstatus nicht verfügbar/);
  // PB-5b: the binding line comes from the one tile component (tileModelLines), not from per-card templates.
  assert.match(runningPage, /tileModelLines\(agent\)/);
  assert.deepEqual(tileModelLines({model: 'qwen'}), ['Modellbindung: qwen']);
  assert.deepEqual(tileModelLines({}), ['Modellbindung: Modell fehlt']);
  assert.match(runningPage, /Die Modellbindung steht direkt beim Agentenprofil/);
  const resourceView = runningPage.match(/<details class="card hardware-torch" id="models-resources"[\s\S]*?<\/details>/)?.[0];
  assert.ok(resourceView, 'measured resources must have a distinct Models & Resources section');
  assert.match(resourceView, /Modelle & Ressourcen/);
  assert.match(resourceView, /fackel-loaded-models/);
  assert.match(resourceView, /Modellresidenz und RAM-Anteil je Agent oder Modell bleiben ohne eigenen Beleg unbekannt/);
  assert.doesNotMatch(resourceView, /Steckplatz|Agentenslot|ModelSockets|model-socket-editor/);
  assert.match(runningPage, /cap\.state === 'measured' && reportedModelCount !== null/);
  assert.match(runningPage, /Number\.isFinite\(cap\.capacity_gib\) && cap\.capacity_gib > 0/);
  assert.match(runningPage, /Ollama meldet geladene Modelle:/);
  assert.ok(runningPage.includes("cap.state === 'measured' ? 'Messung unvollständig'"));
  assert.doesNotMatch(runningPage, /Number\(cap\.loaded_model_count\) \|\| 0/);
});

test('Ready worker profiles do not show persisted model resolution as current, Running ones do', () => {
  // PB-5b: both lanes use the same tile and the same model lines; only a confirmed run reports "Läuft mit".
  const stored = {model: 'A', backend: 'ollama', resolved_model: 'B', runtime_verified: true, running: false, status: 'idle'};
  const ready = tileModelLines(stored);
  assert.match(ready[0], /^Modellbindung: A/);
  assert.ok(!ready.some(line => /Läuft mit|B$/.test(line)), 'a stored resolution is not current');
  const live = tileModelLines({...stored, running: true, status: 'running'});
  assert.ok(live.includes('Läuft mit: B'));
  assert.doesNotMatch(runningPage, /innerHTML\s*=\s*(profileWorkers|runningWorkers)\.map|Aufgelöst: <code>/, 'no per-lane card template is left');
  assert.match(runningPage, /readyGrid\.replaceChildren\(\.\.\.profileWorkers\.map\(worker =>/);
  assert.match(runningPage, /runningList\.replaceChildren\(\.\.\.runningWorkers\.map\(worker =>/);
});

test('Core Ready cards suppress stale resolved models until the agent is confirmed running', () => {
  // PB-5b: the guard lives in the one tile component; the page only places running core cards in the running lane.
  assert.match(runningPage, /if \(activeCoreIds\.has\(String\(agent\.id\)\)\)|const isRunning = activeCoreIds\.has\(String\(agent\.id\)\)/);
  const staleReadyCore = {
    runtime_verified: true, running: false, model: 'Model-A', resolved_model: 'Model-B',
  };
  const confirmedRunningCore = { ...staleReadyCore, running: true };
  assert.deepEqual(tileModelLines(staleReadyCore), ['Modellbindung: Model-A']);
  assert.deepEqual(tileModelLines(confirmedRunningCore), ['Modellbindung: Model-A', 'Läuft mit: Model-B']);
});

test('status sorting groups ready/living, paused (including disabled core profiles), and error agents together by default', () => {
  const defaults = normalizeAgentOverviewPreferences({});
  assert.equal(defaults.sort, 'status');
  const records = [
    {source: 'core', agent: {id: 'boss-paused', name: 'Boss Pausiert', enabled: false, status: 'idle', backend: 'ollama', model: 'qwen'}},
    {source: 'worker', agent: {id: 'w-err-2', name: 'Worker Fehler B', status: 'error', backend: 'ollama-cloud', model: 'glm:cloud'}},
    {source: 'worker', agent: {id: 'w-ready', name: 'DeepSeek Bereit', status: 'idle', backend: 'ollama-cloud', model: 'deepseek:cloud'}},
    {source: 'worker', agent: {id: 'w-paused', name: 'Cloud Pausiert', status: 'paused', backend: 'ollama-cloud', model: 'gpt:cloud'}},
    {source: 'core', agent: {id: 'boss-ready', name: 'Boss Bereit', enabled: true, status: 'idle', backend: 'ollama', model: 'qwen'}},
    {source: 'worker', agent: {id: 'w-err-1', name: 'Worker Fehler A', status: 'error', backend: 'ollama-cloud', model: 'glm:cloud'}},
  ];
  const projected = projectAgentOverview(records, {});
  assert.deepEqual(
    projected.items.map(item => `${item.name}:${item.status}`),
    [
      'Boss Bereit:ready',
      'DeepSeek Bereit:ready',
      'Boss Pausiert:paused',
      'Cloud Pausiert:paused',
      'Worker Fehler A:error',
      'Worker Fehler B:error',
    ]
  );
  const groupedByStatus = projectAgentOverview(records, {group: 'status'});
  assert.deepEqual(groupedByStatus.groups.map(g => g.label), [
    'Bereit (Living)',
    'Pausiert',
    'Fehler · Status prüfen',
  ]);
  assert.match(runningPage, /function rememberTileDetailsState\(/);
  assert.match(runningPage, /function restoreTileDetailsState\(/);
  assert.match(runningPage, /function syncCombinedReadyAgentsGrid\(/);
});
