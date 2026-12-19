import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const page=read('src/pages/agenten/running.astro');
const start=page.indexOf('function workerReadiness('),end=page.indexOf('async function loadBackgroundWorkers(',start);
const readiness=vm.runInNewContext('('+page.slice(start,end).trim()+')');
function paths(directory){return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?paths(new URL(entry.name+'/',directory)):[new URL(entry.name,directory)]);}
test('all fifty-two productive pages, including fallback routes, redirects, governance sub routes and Routinen & Jobs, are present',()=>{
  assert.equal(paths(new URL('src/pages/',root)).filter(path=>path.pathname.endsWith('.astro')).length,52);
  for(const path of ['user-inbox','foerderplaner','agenten/blueprints','agenten/subscription-agents','routinen','notizen','skills/plugins','skills/mcp','skills/software','skills/ocean','daemon','system/ocean','system/installation-updates','prompt-library','chat','modules','talk','sensation','connectors','sessions'])assert.ok(read('src/pages/'+path+'.astro'));
});
test('the shared branding contract and bundled same-origin authentication stay intact',()=>{
  assert.match(read('src/components/Header.astro'),/\/api\/gui\/brand/);
  assert.match(read('src/layouts/BachLayout.astro'),/src="\/device-fetch\.js"/);
  assert.doesNotMatch(read('src/layouts/BachLayout.astro'),/src="\/static\/js\/device-fetch\.js"/);
});
test('Idle readiness and activity are never supplied by fixed success text',()=>{
  assert.match(page,/<p id="compute-turn-status">Nicht geprüft<\/p>/);
  assert.doesNotMatch(page,/Aktiv \(Bereit\)/);
  assert.match(page,/data\.schema !== 'bach\.workers\.status\.v1'/);
});
test('expired, failed, paused and unrecognized profiles do not count as ready',()=>{
  for(const status of ['expired','deleted','error','paused','starting','stopping','unexpected'])
    assert.equal(readiness({status,backend:'ollama',model:'synthetic-local'}).ready,false,status);
  for(const status of ['idle','completed'])assert.equal(readiness({status,backend:'ollama',model:'synthetic-local'}).ready,true,status);
  assert.equal(readiness({status:'idle',backend:'ollama',model:''}).canStart,false);
  assert.equal(readiness({status:'expired',backend:'ollama',model:'synthetic-local'}).canStart,false);
  assert.equal(readiness({status:'unexpected'}).label,'Status unbekannt');
});
test('every recorded imported file matches its final working source hash',()=>{
  const provenance=JSON.parse(read('SOURCE_PROVENANCE.json'));
  assert.equal(provenance.reviewed_source_commit,'8884fcd2277f5db89e1a267a81042b33358278b8');
  for(const [path,digest] of Object.entries(provenance.files_sha256))
    assert.equal(createHash('sha256').update(readFileSync(new URL(path,root))).digest('hex'),digest,path);
  // The BACH snapshot is immutable. Check its original hashes and the exact
  // chain of subsequent edits, as well as today's hashes above.
  const imported = provenance.source_imports.find(group =>
    group.source_repository === 'ellmos-ai/bach' &&
    group.source_commit === '64aee7be6dc01bda1b56eb5a86dbd71ac21c5ab2');
  const snapshot = {
    'src/pages/agenten/marblerun.astro': 'e05341bc22a50a90851d20dcbccda3cbd3580ef55cb8c5d4dc76f9723093fd71',
    'src/scripts/marblerun-studio.mjs': '93d399ed17c1ad2360568b4f11b85e72440317d76d033807be919afaa4729c51',
    'tests/marblerun-studio.test.mjs': 'f21ec6d0b86120108e29f76c0b5f3417d7198719bf2ed480ef9b1fe30513e0f3',
  };
  assert.ok(imported);
  assert.deepEqual(Object.keys(imported.files).sort(), Object.keys(snapshot).sort());
  for (const [path, original] of Object.entries(snapshot)) {
    assert.equal(imported.files[path].imported_sha256, original, path);
    let digest = original;
    const edits = provenance.followup_changes.flatMap(change =>
      Array.isArray(change.files) ? change.files.filter(file => file.path === path) : []);
    const start = edits.findIndex(file => file.previous_sha256 === original);
    if (start >= 0) {
      for (const file of edits.slice(start)) {
        assert.equal(file.previous_sha256, digest, path);
        digest = file.sha256;
      }
    }
    assert.equal(provenance.files_sha256[path], digest, path);
    assert.equal(createHash('sha256').update(readFileSync(new URL(path, root))).digest('hex'), digest, path);
  }
});

test('verified core errors and unknown states never become ready',()=>{
  const start=page.indexOf('function coreAgentLabel('),end=page.indexOf('const runningGroupStates',start);
  const label=vm.runInNewContext('('+page.slice(start,end).trim()+')');
  const base={runtime_verified:true,enabled:true,backend:'ollama',model:'synthetic-local'};
  assert.equal(label({...base,status:'error'}),'Fehler · Status prüfen');
  assert.equal(label({...base,status:'expired'}),'Abgelaufen');
  assert.equal(label({...base,status:'unexpected'}),'Status unbekannt');
  assert.equal(label({...base,status:'idle',model:''}),'Modell oder Anbieter fehlt');
  assert.equal(label({...base,status:'idle'}),'Ready · Living');
  const worker={...base,id:'worker-synthetic',execution_kind:'worker',status:'idle',worker_active:false};
  assert.equal(label(worker),'Aktiviert · Start nicht bestätigt');
  assert.equal(label({...worker,worker_active:true}),'Ready · Living');
  assert.equal(label({...worker,worker_active:true,running:true,status:'running'}),'Running');
  assert.equal(label({...worker,worker_active:true,runtime_verified:false}),'Status unbekannt');
  assert.equal(label({...worker,worker_active:null}),'Status unbekannt');
  assert.equal(label({...worker,worker_active:undefined}),'Status unbekannt');
  assert.equal(label({...base,status:'running',running:true,runtime_verified:false}),'Status unbekannt');
  assert.match(page,/const startNotConfirmed = source === 'core' && ctx\.statusLabel === 'Aktiviert · Start nicht bestätigt'/);
  assert.match(page,/agent\.enabled === false \|\| startNotConfirmed/);
});

test('the Agenten-Werkstatt icon is consistent across navigation, heading, and shortcut',()=>{
  const navigation=JSON.parse(read('src/config/nav_config.json'));
  const links=Object.values(navigation.presets).flatMap(preset=>preset.sections.flatMap(section=>section.items.flatMap(item=>item.children||[item])));
  const workshop=links.find(item=>item.href==='/agenten/blueprints');
  assert.equal(workshop?.label,'Agenten-Bibliothek');
  assert.equal(workshop?.icon,'robot');
  assert.ok(read('src/pages/agenten/fabrika.astro').includes('/agenten/blueprints'));
  const dashboard=read('src/pages/index.astro');
  assert.doesNotMatch(dashboard,/Schnellstart &amp; Arbeitsbereiche/);
});

test('the deprecated Agents-Board is absent from navigation',()=>{
  const navigation=JSON.parse(read('src/config/nav_config.json'));
  const hrefs=Object.values(navigation.presets).flatMap(preset=>[
    preset.home.href,
    ...preset.sections.flatMap(section=>section.items.flatMap(item=>[item.href,...(item.children||[]).map(child=>child.href)].filter(Boolean))),
  ]);
  assert.ok(hrefs.includes('/agenten/blueprints'));
  assert.ok(hrefs.includes('/agenten/marblerun'));
  assert.ok(hrefs.includes('/tasks'));
  assert.ok(hrefs.includes('/skills'));
  assert.ok(!hrefs.includes('/agents-board'));
  assert.ok(!hrefs.includes('/skills-board'));
});

test('the Agenten-Werkstatt keeps its editor without an image background',()=>{
  const page=read('src/pages/agenten/blueprints.astro');
  assert.doesNotMatch(page,/workshopBackground|--workshop-image|workshop-scene::before|background-image/);
  assert.ok(page.includes('<div class="workshop-scene">'));
  for (const id of ['studio-new','bp-persona','bp-contractus-preset','bp-save'])
    assert.ok(page.includes('id="'+id+'"'));
});
