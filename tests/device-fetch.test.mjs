import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../public/device-fetch.js',import.meta.url),'utf8');
function harness({credential='synthetic-device-fixture',blocked=false,status=200,authMode=null}={}) {
  const calls=[], notices=[];
  const location={origin:'https://gui.example.test',href:'https://gui.example.test/tasks'};
  const document={body:{prepend(node){notices.push(node);},replaceChildren(node){notices.splice(0,notices.length,node.children[0]);}},getElementById(){return notices[0]||null;},
    createElement(tag){return {tag,children:[],setAttribute(){},focus(){},append(...items){this.children.push(...items);}};}};
  const window={fetch:async(input,options)=>{calls.push({input,options});return {status,
    headers:new Headers(authMode ? {'X-GUI-Auth-Mode':authMode} : {})};}};
  const context=vm.createContext({window,location,document,URL,Request,Headers,
    localStorage:{getItem(){if(blocked)throw Error('Storage unavailable');return credential;}}});
  vm.runInContext(script,context);
  return {window,calls,notices,context};
}
test('device credential is attached only to a same-origin API, including Request inputs',async()=>{
  const h=harness();
  await h.window.fetch('/api/tasks');
  await h.window.fetch(new Request('https://gui.example.test/api/system/core-agents'));
  for(const call of h.calls)assert.equal(call.options.headers.get('Authorization'),'Bearer synthetic-device-fixture');
  for(const url of ['https://external.example.test/api/tasks','http://gui.example.test/api/tasks','/assets/image.png'])
    await h.window.fetch(url);
  for(const call of h.calls.slice(2))assert.equal(call.options.headers,undefined);
});
test('explicit authorization is preserved and caller headers are not mutated',async()=>{
  const h=harness(), headers={Authorization:'Explicit fixture',Accept:'application/json'};
  await h.window.fetch('/api/tasks',{headers});
  assert.equal(h.calls[0].options.headers.get('Authorization'),'Explicit fixture');
  assert.deepEqual(headers,{Authorization:'Explicit fixture',Accept:'application/json'});
});
test('missing or blocked storage does not invent an authorization header',async()=>{
  for(const options of [{credential:''},{blocked:true}]){
    const h=harness(options);await h.window.fetch('/api/tasks');
    assert.equal(h.calls[0].options.headers.has('Authorization'),false);
  }
});
test('authentication failures create one local login notice without disclosing credentials',async()=>{
  const h=harness({status:401});await h.window.fetch('/api/tasks');await h.window.fetch('/api/tasks');
  assert.equal(h.notices.length,1);
  assert.equal(h.notices[0].children[1].href,'/token-dashboard');
  assert.doesNotMatch(JSON.stringify(h.notices),/synthetic-device-fixture/);
});
test('reloading the script keeps one fetch wrapper',()=>{
  const h=harness(),original=h.window.fetch;vm.runInContext(script,h.context);assert.equal(h.window.fetch,original);
});

test('session authentication uses the native login rather than a device-token dashboard',async()=>{
  const h=harness({status:401,authMode:'session'});await h.window.fetch('/api/agent-triggers');
  assert.equal(h.notices.length,1);
  assert.equal(h.notices[0].children[1].href,'/login');
  assert.equal(h.notices[0].children[1].textContent,'Anmelden');
  assert.doesNotMatch(JSON.stringify(h.notices),/synthetic-device-fixture|Geräteanmeldung/);
});

test('a session permission denial does not falsely request a device login',async()=>{
  const h=harness({status:403,authMode:'session'});await h.window.fetch('/api/agent-triggers');
  assert.equal(h.notices.length,0);
});

test('the first authentication challenge is reachable in the workspace notice area', async () => {
  const h = harness({credential:'',status:401,authMode:'device'});
  const region = [];
  h.context.document.getElementById = id => id === 'workspace-notices'
    ? {prepend(item) {region.push(item);}} : region[0] || null;
  await Promise.all([h.window.fetch('/api/gui/brand'),h.window.fetch('/api/gui/capabilities')]);
  assert.equal(region.length, 1);
  assert.equal(h.notices.length, 0);
  assert.equal(region[0].children[1].href, '/token-dashboard');
  assert.equal(region[0].children[1].textContent, 'Gerät anmelden');
  assert.doesNotMatch(JSON.stringify(region), /synthetic-device-fixture/);
});

test('a different device blocks writes even before the other tab storage event arrives', async () => {
  const h = harness();
  h.context.localStorage.getItem = () => 'synthetic-replacement';
  await assert.rejects(h.window.fetch('/api/chat-control/chat', {method: 'POST'}), /device_session_changed/);
  assert.equal(h.calls.length, 0);
});

test('a result received after a device switch cannot reach the original page', async () => {
  const h = harness();
  const response = h.window.fetch('/api/chat-control/history');
  h.context.localStorage.getItem = () => null;
  await assert.rejects(response, /device_session_changed/);
  assert.equal(h.calls.length, 1);
});

test('a revoked device closes the old workspace without turning a permission denial into a logout', async () => {
  const h = harness({status:401,authMode:'device'});
  await h.window.fetch('/api/modules');
  assert.match(h.notices[0].children[0], /abgelaufen/);
  assert.equal(h.notices[0].children[1].href, '/token-dashboard');
  await assert.rejects(h.window.fetch('/api/tasks'), /device_session_changed/);
  const allowed = harness({status:403,authMode:'device'});
  await allowed.window.fetch('/api/modules');
  await allowed.window.fetch('/api/tasks');
  assert.equal(allowed.calls.length, 2);
});

test('early English device challenges preserve the original session barriers and targets', async () => {
  const expired = harness({status: 401, authMode: 'device'});
  expired.context.localStorage.getItem = key => key === 'bach-lang' ? 'en-US' : 'synthetic-device-fixture';
  await expired.window.fetch('/api/modules');
  assert.equal(expired.context.document.title, 'Sign-in expired');
  assert.equal(expired.notices[0].children[0], 'Your device sign-in has expired. ');
  assert.equal(expired.notices[0].children[1].href, '/token-dashboard');
  assert.equal(expired.notices[0].children[1].textContent, 'Sign in on this device');
  await assert.rejects(expired.window.fetch('/api/tasks'), /device_session_changed/);
  assert.equal(expired.calls.length, 1);

  const changed = harness();
  changed.context.document.documentElement = {lang: 'en', dataset: {workspaceHost: 'mile201'}};
  changed.window.bachI18n = {};
  changed.context.localStorage.getItem = () => 'synthetic-replacement';
  await assert.rejects(changed.window.fetch('/api/tasks', {method: 'POST'}), /device_session_changed/);
  assert.equal(changed.calls.length, 0);
  assert.equal(changed.context.document.title, 'Sign-in changed');
  assert.equal(changed.notices[0].children[0], 'Your device sign-in has changed. ');
  assert.equal(changed.notices[0].children[1].href, '/');
  assert.doesNotMatch(JSON.stringify(changed.notices), /synthetic/);
});

test('every language but German gets the English notice', async () => {
  const pack = JSON.parse(readFileSync(new URL('../src/i18n/world.json', import.meta.url), 'utf8'));
  for (const {code} of [...pack.supported_locales, {code: '?'}]) {
    const h = harness({status: 401, authMode: 'device'});
    h.context.localStorage.getItem = key => key === 'bach-lang' ? code : 'synthetic-device-fixture';
    await h.window.fetch('/api/modules');
    assert.equal(h.notices[0].children[1].textContent, ['de', '?'].includes(code) ? 'Gerät anmelden' : 'Sign in on this device', code);
  }
});

test('without a saved language the first notice follows the browser', async () => {
  const pack = JSON.parse(readFileSync(new URL('../src/i18n/world.json', import.meta.url), 'utf8'));
  // Each language comes before German, so one that the script does not know would show the German notice.
  const cases = pack.supported_locales.map(({code}) => [[code + '-XX', 'de'], code === 'de']);
  for (const [languages, german] of [...cases, [['nl-NL', 'de-AT'], true], [['nl-NL'], false]]) {
    for (const blocked of [false, true]) {
      const h = harness({status: 401, authMode: 'device'});
      h.context.document.documentElement = {lang: 'de', dataset: {}};
      h.context.navigator = {languages};
      h.context.localStorage.getItem = key => {
        if (key !== 'bach-lang') return 'synthetic-device-fixture';
        if (blocked) throw Error('Storage unavailable');
        return null;
      };
      await h.window.fetch('/api/modules');
      assert.equal(h.notices[0].children[1].textContent, german ? 'Gerät anmelden' : 'Sign in on this device', languages.join());
    }
  }
});

test('English challenges preserve login routes and the existing shared-host wording', async () => {
  for (const [mode, host, text, href] of [
    ['session', 'unknown', 'Sign in', '/login'],
    ['device', 'signed-out', 'Sign in on this device', '/token-dashboard'],
    ['session', 'shared', 'Anmelden', '/login'],
  ]) {
    const h = harness({credential: '', status: 401, authMode: mode});
    h.context.document.documentElement = {lang: 'en', dataset: {workspaceHost: host}};
    await h.window.fetch('/api/tasks');
    assert.equal(h.notices[0].children[1].textContent, text);
    assert.equal(h.notices[0].children[1].href, href);
  }
});
