import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedDist} from './fixtures/shared-dist.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const TYPES={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const roleTemplate={id:1,version:1,is_template:1,kind:'role',name:'coordination-template',title:'Koordinationsvorlage',description:'Synthesische Koordinationsrolle',persona_role:'task_worker',persona_prompt:'Vorlagenprompt'};
const agentTemplate={id:4,version:1,is_template:1,kind:'agent',name:'sample-agent',title:'Beispielagent',description:'Synthesischer Agent',persona_role:'task_worker',persona_prompt:'Agentenprompt'};
const existingRole={id:2,version:1,is_template:0,kind:'role',name:'saved-role',title:'Gespeicherte Rolle',description:'Vorhandener Rollenentwurf',persona_role:'task_worker',persona_prompt:'Gespeicherter Prompt'};
let browser,server,baseUrl,savedPayload;

test.before(async()=>{
  try{
    const {chromium}=await import('playwright-core');
    browser=await chromium.launch({headless:true,...(process.env.A12_BROWSER_EXECUTABLE?{executablePath:process.env.A12_BROWSER_EXECUTABLE}:{})});
  }catch{return;}
  const dist=await sharedDist(root);
  server=createServer(async(request,response)=>{
    const url=new URL(request.url,'http://127.0.0.1');
    if(url.pathname.startsWith('/api/')){
      let payload={};
      if(url.pathname==='/api/agent-studio/blueprints'&&request.method==='POST'){
        savedPayload=JSON.parse(await new Promise((resolve,reject)=>{let body='';request.on('data',chunk=>body+=chunk);request.on('end',()=>resolve(body));request.on('error',reject);}));
        response.writeHead(200,{'content-type':'application/json'});return response.end(JSON.stringify({id:3,version:1}));
      }else if(url.pathname==='/api/agenten/library')payload={templates:[
        {source:'ocean_role_socket_catalog',label:'Koordinationsrolle',role_id:'coordinator',tier:'coordination',semantic_route:'coordination',prompt:'Synthetischer Koordinationsprompt'},
        {source:'module_manifest_role',module_id:'sample-module',role_id:'reviewer',label:'Öffentliche Modulrolle',semantic_route:'reviewer',prompt:'Synthetischer Modulrollen-Prompt',prompt_text:'Synthetischer Modulrollen-Prompt',providers:['codex'],socket_id:'domain_specialist'}
      ],role_socket_catalog:{provider_sockets:{domain_specialist:{providers:{codex:{model:'synthetic-model'}}}}}};
      else if(url.pathname==='/api/agent-studio/blueprints')payload={templates:[roleTemplate,agentTemplate],blueprints:savedPayload?[existingRole,{...savedPayload,id:3,version:1,is_template:0}]:[existingRole],blueprint_revision_contract:'bach.blueprint-revisions.v1'};
      else if(url.pathname==='/api/agenten/teams')payload={teams:[]};
      else if(url.pathname==='/api/capabilities/skills')payload={skills:[]};
      else if(url.pathname==='/api/agent-studio/tools')payload={tools:[]};
      else if(url.pathname==='/api/agent-studio/contractus-presets'||url.pathname==='/api/agent-studio/governance-presets')payload={presets:[]};
      else if(url.pathname==='/api/system/core-agents')payload={configuration_version:'synthetic-config',agents:[]};
      else if(url.pathname==='/api/system/core-prompts')payload={configuration_version:'synthetic-prompts',prompts:{role_task_worker:{effective:'Synthetische Rollenbasis'}}};
      else{response.writeHead(404,{'content-type':'application/json'});return response.end(JSON.stringify({detail:'fixture route missing'}));}
      response.writeHead(200,{'content-type':'application/json'});return response.end(JSON.stringify(payload));
    }
    const path=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);
    const target=resolve(dist,'.'+path);
    if(target!==dist&&!target.startsWith(dist+sep)){response.writeHead(400);return response.end('Bad path');}
    const file=[target,target+'.html',join(target,'index.html')].find(candidate=>existsSync(candidate)&&extname(candidate));
    if(!file){response.writeHead(404);return response.end('Not found');}
    response.writeHead(200,{'content-type':TYPES[extname(file)]||'application/octet-stream'});return response.end(readFileSync(file));
  }).listen(0,'127.0.0.1');
  await new Promise(done=>server.once('listening',done));
  baseUrl='http://127.0.0.1:'+server.address().port;
});

test.after(async()=>{await browser?.close();server?.close();});

async function open(path,viewport={width:1440,height:900}){
  const context=await browser.newContext({locale: 'de-DE', viewport});
  await silenceBrowser(context);
  const page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(baseUrl+path);
  await page.waitForFunction(()=>document.querySelector('#studio-status')?.textContent?.includes('Blueprints'));
  return{page,context,errors};
}

test('Rollen-Tab zeigt Rollenkatalog und editierbare Rollen getrennt von Vorlagen',async t=>{
  if(!browser)return t.skip('Kein Playwright-Browser verfügbar.');
  savedPayload=null;
  const{page,context,errors}=await open('/agenten/blueprints?tab=roles');
  try{
    assert.equal(await page.locator('#tab-roles').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#studio-roles-panel').isVisible(),true);
    assert.equal(await page.locator('#studio-library-panel').isVisible(),false);
    assert.equal(await page.locator('#studio-role-grid h3').allTextContents().then(values=>values.includes('Gespeicherte Rolle')),true);
    assert.equal(await page.getByText('Öffentliche Modulrolle',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Koordinationsrolle',{exact:true}).isVisible(),true);

    await page.goto(baseUrl+'/agenten/blueprints?tab=templates');
    await page.waitForFunction(()=>document.querySelector('#studio-status')?.textContent?.includes('Blueprints'));
    assert.equal(await page.locator('#tab-templates').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#studio-grid h3').allTextContents().then(values=>values.includes('Koordinationsvorlage')),false);
    assert.equal(await page.locator('#studio-grid h3').allTextContents().then(values=>values.includes('Beispielagent')),true);
    assert.equal(await page.locator('#studio-kind option[value="role"]').count(),0,'role filter is removed because roles have their own tab');

    await page.goto(baseUrl+'/agenten/blueprints?tab=roles');
    await page.waitForFunction(()=>document.querySelector('#studio-status')?.textContent?.includes('Blueprints'));
    await page.locator('#tab-roles').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'tab-prompt-agents');
    assert.equal(await page.locator('#tab-prompt-agents').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#tab-prompt-agents').evaluate(node=>node.matches(':focus-visible')),true);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'tab-roles');
    assert.equal(new URL(page.url()).searchParams.get('tab'),'roles');

    await page.getByRole('button',{name:'Als Entwurf verwenden'}).click();
    assert.equal(await page.locator('#blueprint-editor').isVisible(),true);
    assert.equal(await page.locator('#bp-kind').inputValue(),'role');
    await page.locator('#bp-title').fill('Review-Rolle aus Modul');
    await page.locator('#bp-persona').fill('Bearbeiteter synthetischer Rollenprompt');
    await page.getByRole('button',{name:'Blueprint speichern'}).click();
    await page.waitForFunction(()=>document.querySelector('#studio-status')?.textContent?.includes('Blueprint gespeichert'));
    assert.equal(savedPayload.kind,'role');
    assert.equal(savedPayload.persona_prompt,'Bearbeiteter synthetischer Rollenprompt');
    assert.deepEqual(savedPayload.module_role_origin,{schema:'bach.module-role-origin.v1',source:'module_manifest_role',module_id:'sample-module',role_id:'reviewer',source_revision:null});
    assert.equal(await page.locator('#tab-roles').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#studio-role-grid h3').allTextContents().then(values=>values.includes('Review-Rolle aus Modul')),true);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('alte direkte Reiter-URLs und schmale Rollenansicht bleiben erreichbar',async t=>{
  if(!browser)return t.skip('Kein Playwright-Browser verfügbar.');
  for(const [query,id] of [['?tab=templates','tab-templates'],['?tab=custom','tab-custom'],['?tab=teams','tab-teams'],['?tab=prompt-agents','tab-prompt-agents'],['?tab=subscription-agents','tab-prompt-agents'],['#prompt-agents','tab-prompt-agents'],['#ocean-role-socket-panel','tab-roles']]){
    const{page,context}=await open('/agenten/blueprints'+query,{width:390,height:844});
    try{
      assert.equal(await page.locator('#'+id).getAttribute('aria-selected'),'true',query);
      const widths=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
      assert.ok(widths.scroll<=widths.client,`${query}: horizontal overflow ${widths.scroll}>${widths.client}`);
    }finally{await context.close();}
  }
  const{page,context}=await open('/agenten/blueprints?edit=2');
  try{
    assert.equal(await page.locator('#tab-roles').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#blueprint-editor').isVisible(),true,'legacy direct edit link opens its existing role blueprint');
  }finally{await context.close();}
});
