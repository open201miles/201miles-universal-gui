import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {countModuleRoles, mountRoleSocketPreview, renderRoleSocketPreview} from '../src/lib/role-socket-preview.mjs';

// Intentionally no HTML parser: using an HTML sink fails instead of hiding injection.
class Text {
  constructor(value) { this.nodeType = 3; this.textContent = String(value); }
}
class Element {
  constructor(tag) {
    this.nodeType = 1; this.tagName = tag; this.children = []; this.style = {};
    this.attributes = {}; this.events = new Map(); this.value = '';
  }
  set innerHTML(_value) { throw new Error('HTML parsing is forbidden'); }
  set outerHTML(_value) { throw new Error('HTML parsing is forbidden'); }
  insertAdjacentHTML() { throw new Error('HTML parsing is forbidden'); }
  setAttribute(name, value) {
    assert.ok(!/^on/i.test(name), 'event attributes are forbidden');
    this.attributes[name] = value;
  }
  set textContent(value) { this.children = [new Text(value)]; }
  get textContent() { return this.children.map(child => child.textContent).join(''); }
  append(...children) {
    for (const child of children) this.children.push(typeof child === 'string' ? new Text(child) : child);
  }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  addEventListener(name, callback) { this.events.set(name, callback); }
  change(value) { this.value = value; this.events.get('change')?.(); }
  click() { this.events.get('click')?.(); }
  input(value) { if (value !== undefined) this.value = value; this.events.get('input')?.(); }
  focus() { this.focused = true; }
}
function fixture() {
  const container = new Element('div'), select = new Element('select');
  const source = new Element('select'), more = new Element('button');
  const search = new Element('input'), status = new Element('p');
  select.value = 'claude';
  more.hidden = true;
  const document = {createElement: tag => new Element(tag),
    events: new Map(), addEventListener(name, callback) { this.events.set(name, callback); },
    dispatchEvent(event) { this.events.get(event.type)?.(event); },
    getElementById: id => ({'ocean-role-socket-list': container, 'ocean-socket-provider-select': select,
      'ocean-role-source-select': source, 'ocean-role-search': search, 'ocean-role-socket-status': status,
      'ocean-role-show-more': more})[id]};
  return {document, container, select, source, more, search, status};
}
function catalogue(template = {}) {
  return {templates: [{label:'Entwicklung', role_id:'developer', module_id:'example',
    source:'module_manifest_role', prompt:'roles/developer.md', prompt_text:'Lies den aktuellen Auftrag und prüfe ihn sorgfältig.', socket_id:'specialist', ...template}],
  role_socket_catalog: {provider_sockets: {specialist: {providers: {claude:'opus', codex:'gpt'}}}}};
}
function nodes(root) {
  return [root, ...root.children.flatMap(child => child.nodeType === 1 ? nodes(child) : [child])];
}
function assertStaticElements(root) {
  for (const node of nodes(root).filter(node => node.nodeType === 1)) {
    assert.ok(['div','strong','span','code','button'].includes(node.tagName), node.tagName);
    assert.deepEqual(Object.entries(node.attributes).filter(([name, value]) => name !== 'data-shared-only' || value !== ''), []);
    assert.equal(node.events.size, node.tagName === 'button' ? 1 : 0);
    if (node.tagName === 'button') assert.ok(node.events.has('click'));
    assert.ok(node.className === undefined || ['studio-state','btn'].includes(node.className));
    for (const value of Object.values(node.style)) assert.doesNotMatch(value, /javascript:|onerror|<|>/i);
  }
}

test('normal preview preserves module badge, prompt, socket and selected provider model', () => {
  const f = fixture();
  renderRoleSocketPreview(f.document, f.container, catalogue(), 'claude');
  assert.equal(f.container.children.length, 1);
  assert.equal(f.container.textContent, 'EntwicklungModulrolle: examplePrompt-Datei: roles/developer.mdModell-Profil specialist → opusAls Entwurf verwenden');
  const codes = nodes(f.container).filter(node => node.tagName === 'code');
  assert.deepEqual(codes.map(node => node.textContent), ['roles/developer.md','specialist']);
  assertStaticElements(f.container);
});

test('module-role selection keeps the declaration visible and sends resolved text to the editable proposal', () => {
  const f = fixture(), emitted = [];
  f.document.addEventListener('ocean-module-role-select', event => emitted.push(event.detail));
  renderRoleSocketPreview(f.document, f.container, catalogue(), 'claude');
  const button = nodes(f.container).find(node => node.tagName === 'button');
  assert.equal(button.textContent, 'Als Entwurf verwenden');
  button.click();
  assert.deepEqual(emitted, [{module_id:'example', role_id:'developer', label:'Entwicklung', prompt_text:'Lies den aktuellen Auftrag und prüfe ihn sorgfältig.'}]);
});

test('missing or empty resolved module prompt is unavailable and cannot be selected', () => {
  for (const prompt_text of [undefined, '']) {
    const f = fixture(), data = catalogue({prompt_text});
    renderRoleSocketPreview(f.document, f.container, data, 'claude');
    assert.match(f.container.textContent, /Prompt-Datei: roles\/developer\.md/);
    assert.match(f.container.textContent, /Der Inhalt der referenzierten Prompt-Datei fehlt oder ist leer/);
    assert.equal(nodes(f.container).some(node => node.tagName === 'button'), false);
  }
});

test('duplicate identities are unavailable across the full catalog even when filtering shows one row', async () => {
  const f = fixture(), data = catalogue();
  data.templates = [
    {...data.templates[0], label:'Visible reviewer'},
    {...data.templates[0], label:'Hidden duplicate'},
    {source:'module_manifest_role', label:'Missing prompt', module_id:'other-module', role_id:'writer', prompt:''},
  ];
  f.source.value = 'module';
  f.search.value = 'Visible reviewer';
  await mountRoleSocketPreview(f.document, async () => ({ok:true, json:async () => data}));
  assert.equal(f.container.children.length, 1);
  assert.equal(nodes(f.container).some(node => node.tagName === 'button'), false);
  assert.match(f.container.textContent, /doppelt vorhanden/);
  assert.match(f.status.textContent, /2 doppelte und 1 unvollständige Modulrollen/);

  f.search.input('Missing prompt');
  assert.equal(f.container.children.length, 1);
  assert.equal(nodes(f.container).some(node => node.tagName === 'button'), false);
  assert.match(f.container.textContent, /Modulkennung, Rollenkennung oder Prompt-Referenz/);
  assert.match(f.status.textContent, /2 doppelte und 1 unvollständige Modulrollen/);
});

const payloads = [
  '<img src=x onerror="globalThis.compromised=true">',
  '</code><svg onload="globalThis.compromised=true"></svg>',
  '<script>globalThis.compromised=true</script>',
  '" autofocus onfocus="globalThis.compromised=true',
  'javascript:globalThis.compromised=true',
  '&lt;img src=x onerror=compromised&gt;',
];
for (const field of ['label','role_id','prompt','module_id','tier','socket_id','semantic_route','model']) {
  test('untrusted ' + field + ' is literal text with no metadata-derived elements or attributes', () => {
    for (const payload of payloads) {
      const f = fixture(), data = catalogue(), template = data.templates[0];
      const provider = 'claude';
      if (field === 'role_id') { template.label = ''; template.role_id = payload; }
      else if (field === 'tier') { template.source = 'catalogue'; template.tier = payload; }
      else if (field === 'model') data.role_socket_catalog.provider_sockets.specialist.providers.claude = payload;
      else template[field] = payload;
      renderRoleSocketPreview(f.document, f.container, data, provider);
      assert.ok(f.container.textContent.includes(payload), field + ' remains visible as text');
      assertStaticElements(f.container);
    }
  });
}

test('semantic routes, role badges and the first twelve cards are rendered by default', () => {
  const f = fixture(), data = catalogue({source:'ocean_role_socket_catalog', tier:'coordinator', semantic_route:'research-umbrella'});
  data.templates = Array.from({length:15}, (_, index) => ({...data.templates[0], label:'Role ' + index}));
  renderRoleSocketPreview(f.document, f.container, data, 'missing-provider');
  assert.equal(f.container.children.length, 12);
  assert.match(f.container.children[0].textContent, /Role 0mile201-RollenkatalogUmbrella: research-umbrellaModell-Profil specialist → Keine Modellbindung/);
  assertStaticElements(f.container);
});

test('provider changes repaint cached text without fetching again or keeping stale cards', async () => {
  const f = fixture(), calls = [];
  await mountRoleSocketPreview(f.document, async path => { calls.push(path); return {ok:true, json:async()=>catalogue()}; });
  assert.match(f.container.textContent, /→ opus(?:Als Entwurf verwenden)?$/);
  const firstCard = f.container.children[0];
  f.select.change('codex');
  assert.match(f.container.textContent, /→ gpt(?:Als Entwurf verwenden)?$/);
  assert.equal(f.container.children.length, 1);
  assert.notEqual(f.container.children[0], firstCard);
  assert.deepEqual(calls, ['/api/agenten/library']);
  assertStaticElements(f.container);
});

test('a provider selected before the response uses that latest selection', async () => {
  const f = fixture();
  let resolve;
  const loading = mountRoleSocketPreview(f.document, () => new Promise(done => { resolve = done; }));
  f.select.change('codex');
  resolve({ok:true, json:async()=>catalogue()});
  await loading;
  assert.match(f.container.textContent, /→ gpt(?:Als Entwurf verwenden)?$/);
});

test('missing elements or unavailable catalogue do not create previews or execution requests', async () => {
  let calls = 0;
  await mountRoleSocketPreview({getElementById:()=>null}, async()=>{ calls++; });
  assert.equal(calls, 0);
  for (const response of [null, {ok:false}, {ok:true,json:async()=>{throw Error('unavailable');}}]) {
    const f = fixture();
    await mountRoleSocketPreview(f.document, async()=>{ if (response === null) throw Error('unavailable'); return response; });
    f.select.change('codex');
    assert.equal(f.container.children.length, 0);
  }
});

test('malformed metadata cannot supply conversion hooks, tags or provider attributes', () => {
  const f = fixture(), data = catalogue({label:{toString(){throw Error('must not coerce');}},
    role_id:'fallback role', prompt:[], socket_id:{}, module_id:null});
  renderRoleSocketPreview(f.document, f.container, data, 'claude');
  assert.equal(f.container.textContent, 'fallback roleModulrollePrompt-Datei: Modell-Profil domain_specialist → Keine ModellbindungNicht auswählbar: Für diese Modulrolle fehlen Modulkennung, Rollenkennung oder Prompt-Referenz.');
  assertStaticElements(f.container);
});

test('the template page uses the bundled text renderer and removes the inline sink (bibliothek is a redirect since PB-5a)', () => {
  for (const name of ['blueprints']) {
    const source = readFileSync(new URL('../src/pages/agenten/' + name + '.astro', import.meta.url), 'utf8');
    assert.match(source, /import \{mountRoleSocketPreview\} from "\.\.\/\.\.\/lib\/role-socket-preview\.mjs"/);
    assert.match(source, /mountRoleSocketPreview\(document\)/);
    assert.doesNotMatch(source, /initOceanRoleSockets|container\.innerHTML\s*=\s*templates/);
  }
});

test('the module role count is counted from the catalogue, never a fixed number', () => {
  const role = source => ({role_id: 'r', source});
  assert.equal(countModuleRoles({templates: [role('module_manifest_role'), role('module_manifest_role'), role('system'), null]}), 2);
  assert.equal(countModuleRoles({templates: []}), 0);
  assert.equal(countModuleRoles({}), null);
  assert.equal(countModuleRoles(null), null);
  assert.equal(countModuleRoles({templates: 'x'}), null);
});

test('the heading shows the counted number, and no number when the catalogue is unavailable', async () => {
  const f = fixture();
  const count = new Element('span');
  f.document.getElementById = id => ({'ocean-role-socket-list': f.container, 'ocean-socket-provider-select': f.select, 'ocean-module-role-count': count})[id];
  await mountRoleSocketPreview(f.document, async () => ({ok: true, json: async () => ({templates: [{source: 'module_manifest_role'}, {source: 'module_manifest_role'}, {source: 'module_manifest_role'}]})}));
  assert.equal(count.textContent, '3 ');
  const none = new Element('span'); none.textContent = 'x';
  const status = new Element('p');
  f.document.getElementById = id => ({'ocean-role-socket-list': f.container, 'ocean-socket-provider-select': f.select, 'ocean-module-role-count': none, 'ocean-role-socket-status': status})[id];
  await mountRoleSocketPreview(f.document, async () => ({ok: true, json: async () => ({})}));
  assert.equal(none.textContent, '');
  assert.equal(f.container.children.length, 0);
  assert.match(status.textContent, /Rollenliste fehlt oder ist ungültig/);
  await mountRoleSocketPreview(f.document, async () => ({ok: true, json: async () => ({templates: []})}));
  assert.equal(none.textContent, '0 ');
  assert.equal(status.textContent, '0 passende Rollen im Katalog.');
  await mountRoleSocketPreview(f.document, async () => { throw Error('offline'); });
  assert.equal(none.textContent, '');
  const page = readFileSync(new URL('../src/pages/agenten/blueprints.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /19 Modul-Rollen/);
  assert.match(page, /id="ocean-module-role-count"/);
});


test('module roles behind builtin roles can be shown without losing the provider selection', async () => {
  const f = fixture(), data = catalogue();
  const moduleRole = data.templates[0];
  data.templates = [
    ...Array.from({length: 13}, (_, i) => ({...moduleRole, source: 'builtin', label: 'Ocean ' + i})),
    ...Array.from({length: 19}, (_, i) => ({...moduleRole, role_id:'role-' + i, label: 'Modul ' + i})),
  ];
  await mountRoleSocketPreview(f.document, async () => ({ok:true, json:async () => data}));
  assert.equal(f.container.children.length, 12);
  assert.equal(f.more.hidden, false);
  assert.doesNotMatch(f.container.textContent, /Modul 0/);
  f.source.change('module');
  assert.equal(f.container.children.length, 12);
  assert.doesNotMatch(f.container.textContent, /Ocean 0/);
  f.more.click();
  assert.equal(f.container.children.length, 19);
  assert.equal(f.container.children[12].focused, true);
  assert.equal(f.more.hidden, true);
  f.select.change('codex');
  assert.equal(f.container.children.length, 19);
  assert.match(f.container.children[18].textContent, /Modul 18.*→ gptAls Entwurf verwenden/);
});

test('a provider excluded by the role or missing from the socket has no model binding', () => {
  const f = fixture(), data = catalogue({providers:['claude']});
  for (const provider of ['codex', 'unbekannt', '__proto__']) {
    renderRoleSocketPreview(f.document, f.container, data, provider);
    assert.match(f.container.textContent, /→ Keine Modellbindung(?:Als Entwurf verwenden)?$/);
  }
});
