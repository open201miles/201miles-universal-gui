// SPDX-License-Identifier: MIT
// One editor for the former factory and the real blueprint/controller contracts.
import {editorPrompt} from '../lib/installed-roles.mjs';
import {mountAgentLibrary, previewPath} from './agent-library.mjs';
import {renderIconSvg} from '../lib/icons.mjs';
import {createRevisionDialog} from '../lib/blueprint-revisions.mjs';
import {confirmedAgentReply, permissionPolicy} from '../lib/agent-permissions.mjs';
import {editPermissions} from '../lib/agent-permission-dialogs.mjs';
import {consumerApiHeaders} from '../lib/consumer-api-auth.mjs';
import {getWorkspace} from '../lib/workspace-host.mjs';
import {pair as local, plain, workspaceCopy, workspaceEnglish, writeCopy} from '../lib/workspace-copy.mjs';
import {loadChatProvider} from '../lib/chat-provider.mjs';
import {mile201AgentMessage} from '../lib/mile201-agents.mjs';
import {applyAgentColor, normalizeAgentColor, colorReadbackMatches} from './agent-color.mjs';
import {createAvatar,mountAvatarPicker} from '../lib/agent-avatar.mjs';
import {createSymbol,mountSymbolPicker} from '../lib/ticket-symbol.mjs';
export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
export function blueprintState(blueprint) {
  const slot = blueprint.instance;
  if (!slot) return "Vorlage";
  if (slot.runtime_verified !== true) return "Konfiguriert · Status unbekannt";
  if (slot.running === true) return "Running";
  if (slot.enabled === false) return "Aus";
  return slot.living === true ? "Living · bereit" : slot.status || "Konfiguriert";
}
export function executionSettings(blueprint, fallback = {}) {
  return {...fallback, ...(blueprint.contractus?.execution || {}), ...(blueprint.instance || {})};
}
export function modelBindingMatches(saved, sent) {
  if (saved?.backend !== sent.backend || saved?.model !== sent.model) return false;
  const savedFallbacks = saved?.model_fallbacks;
  if (!Object.hasOwn(sent, "model_fallbacks")) return savedFallbacks === undefined;
  return Array.isArray(savedFallbacks) && savedFallbacks.length === sent.model_fallbacks.length
    && sent.model_fallbacks.every((target, index) => target?.backend === savedFallbacks[index]?.backend
      && target?.model === savedFallbacks[index]?.model);
}
export function sameModuleRoleOrigin(left, right) {
  if (left == null || right == null) return left == null && right == null;
  return left.schema === right.schema && left.source === right.source
    && left.module_id === right.module_id && left.role_id === right.role_id
    && left.source_revision === right.source_revision;
}
export function rolePromptMaxLength(origin) {
  return origin?.schema === "bach.module-role-origin.v1" && ["module_manifest_role","skill_frontmatter_role"].includes(origin.source)
    && typeof origin.module_id === "string" && !!origin.module_id.trim()
    && typeof origin.role_id === "string" && !!origin.role_id.trim()
    && (origin.source_revision === null || typeof origin.source_revision === "string")
    ? 65536 : 20000;
}
export function blueprintEditorErrorMessage(error) {
  const reason = error instanceof Error ? error.message : String(error ?? '');
  if (['agent_schedule_active', 'agent_schedule_check_unavailable', 'agent_role_source_removed',
    'agent_role_source_changed', 'agent_role_source_unavailable'].includes(reason)) return () => mile201AgentMessage({code: reason});
  if (reason === 'module_role_origin_not_unique_or_current')
    return 'Die ausgewählte Modulrolle ist im aktuellen Katalog nicht mehr eindeutig verfügbar. Deine Eingaben bleiben erhalten. Bitte aktualisiere den Katalog und wähle eine aktuelle Rolle aus.';
  if (reason === 'blueprint_version_conflict' || reason === 'agent_profile_configuration_conflict')
    return 'Die Rolle wurde inzwischen an anderer Stelle geändert. Lade die Seite neu und versuche es noch einmal.';
  if (reason === 'chat provider request failed') return 'Die Modellauswahl ist gerade nicht erreichbar. Versuche es gleich noch einmal.';
  if (reason === 'agent_run_active') return 'Der Agent arbeitet gerade. Halte ihn zuerst unter „Deine Agenten“ an.';
  if (reason === 'module_role_catalog_unavailable')
    return 'Der Modulrollenkatalog ist derzeit nicht erreichbar. Deine Eingaben bleiben erhalten. Bitte versuche es später erneut.';
  if (reason === 'module_role_origin_invalid')
    return 'Die Modulherkunft konnte nicht bestätigt werden. Deine Eingaben bleiben erhalten. Bitte wähle die Rolle erneut aus dem aktuellen Katalog.';
  return reason || 'Die Änderung konnte nicht bestätigt werden.';
}
export function instanceSettings(blueprint, core) {
  const defaults = {...core?.agents?.find(slot => slot.id === "buddha_chat")};
  delete defaults.model_fallbacks;
  const fresh = core?.agents?.find(slot => slot.blueprint_id === blueprint.id);
  const settings = {...executionSettings({...blueprint, instance:null}, defaults), ...(fresh || {})};
  if (fresh && !Object.hasOwn(fresh, "model_fallbacks")) delete settings.model_fallbacks;
  return settings;
}
function showModelFallbacks(note, fallbacks) {
  note.hidden = !Array.isArray(fallbacks) || fallbacks.length === 0;
  note.textContent = note.hidden ? "" : "Ausweichmodelle in dieser Reihenfolge: " +
    fallbacks.map(target => target?.backend + " · " + target?.model).join(", ");
}
export function startLabel(slot) {
  const remoteModel = /:cloud(?:\s|$)/i.test([slot.model,slot.resolved_model].filter(Boolean).join(" "));
  return ["ollama","lmstudio"].includes(slot.backend) && !remoteModel ? "Lokal starten" : "Cloud/API starten";
}
/** An unused name for a role whose author only wrote a title. */
export function roleName(title, taken) {
  const base = title.toLocaleLowerCase('de').replaceAll('ä','ae').replaceAll('ö','oe').replaceAll('ü','ue').replaceAll('ß','ss')
    .replace(/[^a-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70) || 'rolle';
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = base + '-' + i;
  return name;
}
export function normalizeTools(names) {
  const aliases = {
    read_files:["read_file","list_directory"], search_content:["search_text"],
    directory_list:["list_directory"], write_files:["write_file","edit_file","create_directory"],
    run_tests:["safe_shell"],
    git_guarded_p001:["start_task_worktree","finish_task"], code_analyze:["read_file","search_text"],
  };
  return [...new Set(names.flatMap(name => aliases[name] || [name]))];
}
export function correlatedStart(result, workerId, requestId) {
  const receipt = result?.execution;
  return result?.runtime_verified === true &&
    receipt?.schema === "bach.worker-execution.v1" &&
    receipt.worker_id === workerId && receipt.start_request_id === requestId &&
    /^[a-f0-9]{32}$/.test(receipt.service_instance || "") &&
    /^[a-f0-9]{32}$/.test(receipt.generation || "") &&
    typeof receipt.terminal === "boolean" && typeof receipt.worker_thread_started === "boolean";
}

export function promptMutationPayload(configurationVersion, text, reset = false) {
  return reset
    ? {configuration_version: configurationVersion}
    : {configuration_version: configurationVersion, text};
}

if (typeof document !== "undefined") initializeStudio();

function initializeStudio() {
  const $ = id => document.getElementById(id);
  const initialParams = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
  const requestedTab = initialParams.get("tab") === "subscription-agents" ? "prompt-agents" : initialParams.get("tab");
  const initialLibrary = ["templates", "custom", "roles", "prompt-agents", "teams"].includes(requestedTab)
    ? requestedTab
    : (typeof location !== "undefined" && location.hash === "#ocean-role-socket-panel"
      ? "roles"
      : (typeof location !== "undefined" && location.hash === "#prompt-agents" ? "prompt-agents" : "templates"));
  // Nothing is "empty" before the first answer has arrived.
  const state = {load:"loading",mile201:false,colorSupported:false,blueprints:[], teams:[], skills:[], tools:[], contracts:[], governance:[], core:null,
    prompts:null, library:initialLibrary, edit:null, instance:null, instanceVersion:null, instanceConfig:null, promptVersion:null,
    team:null, copy:null, revisionContract:null, avatar:"", symbol:"", modelRequest:0};
  state.pendingModuleRoleOrigin=null;
  let editorGeneration=0, editorRequest=0, roleRequest=0;
  // Library events can arrive before shell capabilities. Resolve the host once per document.
  const credential=()=>consumerApiHeaders().get("Authorization");
  const originalDevice=credential();
  let legacyBootstrap, composeRoles;
  const hostReady=getWorkspace().then(async ({host,routeMissing,capabilities})=>{
    if(credential()!==originalDevice)return false;
    state.mile201=host==="mile201";
    if(state.mile201 && $("agent-library") && capabilities?.endpoints?.some(e=>
        e?.path===previewPath && e.method==="POST" && e.available===true)){
      composeRoles=mountAgentLibrary($("agent-library"),{
        loadLibrary:()=>api("/api/agenten/library",{cache:"no-store",redirect:"error"}),
        plan:payload=>post("/api/agent-studio/route-preview",payload),
        saveDraft:payload=>post("/api/agent-studio/blueprints",payload),
        current:()=>credential()===originalDevice,
        refresh:async id=>await loadData()?byId(id):null,setUp:setUpMile201Agent});
    }
    if(state.mile201 || host==="shared")return true;
    if(host!=="unknown" || routeMissing!==true)return false;
    // A missing capability route alone does not distinguish an old shared host.
    try{
      const catalogue=await api("/api/agent-studio/blueprints");
      if(!Array.isArray(catalogue?.blueprints)||!Array.isArray(catalogue.templates))return false;
      const prompts=await api("/api/system/core-prompts");
      if(typeof prompts?.configuration_version!=="string" || !prompts.configuration_version.trim() ||
         !Object.entries(prompts.prompts||{}).some(([key,prompt])=>key.startsWith("role_") &&
           typeof prompt?.effective==="string" && prompt.effective.trim()))return false;
      legacyBootstrap={catalogue,prompts};
      return true;
    }catch{return false;}
  });
  async function editorReady(){
    const request=++editorRequest, generation=editorGeneration;
    const ready=await hostReady && credential()===originalDevice;
    if(request!==editorRequest || generation!==editorGeneration || !$("blueprint-editor"))return false;
    if(!ready)notify("studio-status",()=>local("Host nicht bestätigt. Bitte neu laden.","Host not verified. Please reload."),true);
    return ready;
  }
  const conflictingNames = new Set();
  function moduleName(role) {
    const slug=("modul-"+role.module_id+"-"+role.role_id).toLocaleLowerCase("de").replace(/[^a-z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,64);
    const base=slug||"modulrollen-entwurf";
    return state.mile201 ? roleName(base, [...state.blueprints.map(bp => bp.name), ...conflictingNames]) : base;
  }
  const noun = () => state.mile201?"Rolle":"Blueprint";
  const labels = {agent:"Agent",role:"Rolle",skill:"Skill-Vorlage",workflow:"Workflow-Vorlage",service:"Service-Vorlage",contractus:"Arbeitsvertrag"};
  const notify = (id,text,error=false) => { const node=$(id); if(node){writeCopy(node,text);node.dataset.error=String(error);} };
  const close = id => $(id).close();
  const byId = id => state.blueprints.find(bp => Number(bp.id) === Number(id));
  const currentLocal = () => state.core?.agents?.find(slot => slot.id === "buddha_chat") || {};
  const atlasUrl = $("studio-portrait-source").dataset.portraitAtlas;
  const symbolUrls=JSON.parse($("studio-portrait-source").dataset.ticketSymbols);
  async function api(path, options={}) {
    const response = await fetch(path, {...options,headers:{"Content-Type":"application/json",...options.headers}});
    let data; try { data = await response.json(); } catch { throw new Error("Antwort nicht lesbar (HTTP "+response.status+")"); }
    if (credential()!==originalDevice) throw new Error("device_session_changed");
    if (!response.ok) throw Object.assign(new Error(typeof data?.detail === "string" ? data.detail : "HTTP "+response.status), {status: response.status});
    if (path === "/api/system/core-agents" && !confirmedAgentReply(data)) throw new Error(local("Host nicht bestätigt. Bitte neu laden.","Host not verified. Please reload."));
    return data;
  }
  const post = (path,payload) => api(path,{method:"POST",body:JSON.stringify(payload)});
  const revisions=createRevisionDialog({document,onRestored:async saved=>{
    const current=await loadData() && byId(saved.id);
    if(!current||current.version!==saved.version)throw new Error('Die neue Vorlagenversion ist gespeichert, ihr Readback ist noch nicht bestätigt. Bitte neu laden.');
    notify('studio-status','Vorlage als neue Version '+saved.version+' wiederhergestellt. Bestehende Agenten bleiben unverändert.');
  }});
  const checked = id => [...$(id).querySelectorAll('input[type="checkbox"]:checked')].map(box => box.value);
  function choose(select, value) {
    if (value && ![...select.options].some(option => option.value === String(value))) select.add(new Option(String(value)+" (gespeichert)",String(value)));
    select.value = String(value ?? "");
  }
  function selectOptions(select,items,value) {
    select.replaceChildren(...items.map(item => {const option=new Option(item.label,item.value);option.disabled=item.disabled===true;return option;}));
    choose(select,value ?? items[0]?.value ?? "");
  }
  function optionList(target, items, selected) {
    const selectedSet = new Set(selected);
    target.innerHTML=items.map(item => '<label class="studio-option"><input type="checkbox" value="'+escapeHtml(item.id)+'" '+(selectedSet.has(item.id)?"checked":"")+' /><span>'+escapeHtml(item.name)+'<small>'+escapeHtml(item.description || "")+'</small></span></label>').join("");
  }
  function render() {
    const custom=state.blueprints.filter(bp=>!bp.is_template&&bp.kind!=="role"), templates=state.blueprints.filter(bp=>bp.is_template&&bp.kind!=="role");
    const roles=state.blueprints.filter(bp=>bp.kind==="role");
    if(state.mile201)state.library="roles";
    const ready=state.load==="ready",waiting=workspaceCopy(state.load==="failed"?"Nicht geladen.":"Wird geladen …");
    for(const [name,items] of Object.entries({custom,templates,roles,teams:state.teams}))$("count-"+name).textContent=ready?items.length:"–";
    const showTeams=state.library==="teams", showPromptAgents=state.library==="prompt-agents", showRoles=state.library==="roles";
    document.querySelectorAll("[data-library]").forEach(button=>{
      const selected=button.dataset.library===state.library;
      button.setAttribute("aria-selected",String(selected));
      button.tabIndex=selected?0:-1;
    });
    $("studio-library-panel").hidden=showTeams||showPromptAgents||showRoles;
    $("studio-library-panel").setAttribute("aria-labelledby",state.library==="custom"?"tab-custom":"tab-templates");
    $("studio-roles-panel").hidden=!showRoles;
    $("studio-teams").hidden=!showTeams;
    if($("studio-prompt-agents"))$("studio-prompt-agents").hidden=!showPromptAgents;
    if($("studio-toolbar"))$("studio-toolbar").hidden=showPromptAgents||showTeams;
    $("studio-kind").closest("label").hidden=showRoles;
    writeCopy($("studio-new"),showRoles?"Neue Rolle":"Neue Vorlage");
    if(showPromptAgents) return;
    if(showTeams) { renderTeams(ready?"":waiting); return; }
    const query=$("studio-search").value.toLocaleLowerCase("de"),kind=$("studio-kind").value;
    const grid=showRoles?$("studio-role-grid"):$("studio-grid");
    const items=(showRoles?roles:(state.library==="templates"?templates:custom)).filter(bp=>(showRoles||!kind||bp.kind===kind)&&
      [bp.title,bp.name,bp.description,bp.persona_role,bp.module_id,bp.module_role_origin?.module_id,bp.module_role_origin?.role_id].join(" ").toLocaleLowerCase("de").includes(query));
    if(showRoles)$("studio-role-blueprint-count").textContent=state.mile201||!ready?"":roles.length+" gespeichert";
    grid.innerHTML=items.map(bp=>{
      if(state.mile201)return mile201Card(bp);
      const id=Number(bp.id), slot=bp.instance, canExecute=["agent","role"].includes(bp.kind);
      const image=canExecute?'<span data-portrait-blueprint="'+id+'"></span>':'<span data-symbol-blueprint="'+id+'"></span>';
      const model=slot?.model||bp.contractus?.execution?.model;
      const moduleOrigin = bp.module_role_origin;
      const roleSource = moduleOrigin?.source === "module_manifest_role" && typeof moduleOrigin.module_id === "string" && moduleOrigin.module_id
        ? "Modulrolle: " + moduleOrigin.module_id
        : bp.role_source === "module_manifest_role" && typeof bp.module_id === "string" && bp.module_id
          ? "Modulrolle: " + bp.module_id
        : bp.role_source === "ocean_role_socket_catalog" ? "mile201-Rollenkatalog" : "";
      return '<article class="studio-card" data-color-blueprint="'+id+'"><div class="studio-card-top">'+image+'<span class="studio-state" data-running="'+String(slot?.running===true)+'">'+escapeHtml(blueprintState(bp))+'</span></div>'+
        '<div><h3>'+escapeHtml(bp.title||bp.name)+'</h3><p>'+escapeHtml(bp.description||bp.persona_role||labels[bp.kind])+'</p>'+
        (roleSource?'<p class="studio-note">'+escapeHtml(roleSource)+'</p>':"")+'</div>'+
        '<div class="studio-card-details"><span>'+escapeHtml(labels[bp.kind]||bp.kind)+'</span><span>· Version '+escapeHtml(bp.version)+'</span>'+(model?'<span>· '+escapeHtml(model)+'</span>':"")+'</div>'+
        '<div class="studio-card-actions"><button class="btn" data-revisions="'+id+'">Versionen</button><button class="btn" data-copy="'+id+'">'+(bp.is_template?"Kopie erstellen":"Duplizieren")+'</button>'+
        (!bp.is_template?'<button class="btn" data-edit="'+id+'">Bearbeiten</button>':"")+
        (canExecute?'<button class="btn" data-instance="'+id+'">'+(slot?"Agent aktualisieren":"Als Agent einrichten")+'</button>':"")+
        (slot?'<a class="btn" href="/tasks?assigned_slot='+encodeURIComponent(slot.id)+'">Aufgaben</a>':"")+
        (slot&&slot.runtime_verified===true&&slot.running===false&&slot.enabled!==false?'<button class="btn btn-primary" data-start="'+id+'">'+startLabel(slot)+'</button>':"")+
        (!bp.is_template&&deletable(slot)?'<button class="btn" data-delete="'+id+'">Entfernen</button>':"")+'</div></article>';
    }).join("") || '<div class="studio-empty">'+(!ready?waiting:state.mile201?workspaceCopy("Du hast noch keine Rolle. Wähle unten eine mitgelieferte aus oder schreibe eine eigene."):query||(!showRoles&&kind)?"Keine passenden Blueprints.":showRoles?"Noch keine Rollen-Blueprints. Wähle oben eine Modul- oder Koordinationsrolle als Vorschlag.":"Noch keine eigenen Blueprints. Lege einen an oder übernimm eine Vorlage.")+'</div>';
    for (const card of grid.querySelectorAll("[data-color-blueprint]")) {
      const bp = byId(card.dataset.colorBlueprint);
      applyAgentColor(card, bp.instance || {color:bp.color,color_source:"blueprint"});
    }
    for(const target of grid.querySelectorAll('[data-portrait-blueprint]')) {
      const bp=byId(target.dataset.portraitBlueprint),slot=bp.instance;
      target.replaceChildren(createAvatar(document,slot?.avatar||bp.contractus?.execution?.avatar,slot||bp,atlasUrl,'studio-card-avatar'));
    }
    for(const target of grid.querySelectorAll('[data-symbol-blueprint]')) {
      const bp=byId(target.dataset.symbolBlueprint);
      target.replaceChildren(createSymbol(document,bp.contractus?.execution?.symbol,symbolUrls,
        {skill:'wissen',workflow:'scripts',service:'server',contractus:'office'}[bp.kind]||'topics_ai'));
    }
  }
  const deletable = slot => !slot||(slot.deletable===true&&slot.running!==true);
  function mile201Card(bp) {
    const id=Number(bp.id),slot=bp.instance,outdated=slot&&slot.blueprint_version!==bp.version;
    return '<article class="studio-card" data-color-blueprint="'+id+'"><div class="studio-card-top"><span data-portrait-blueprint="'+id+'"></span>'+
      (slot?'<span class="studio-state">'+workspaceCopy('Als Agent eingerichtet')+'</span>':"")+'</div>'+
      '<div><h3>'+escapeHtml(bp.title||bp.name)+'</h3>'+(bp.description?'<p>'+escapeHtml(bp.description)+'</p>':"")+
      (bp.module_role_origin?'<p class="studio-note">'+escapeHtml(bp.module_role_origin.source==="skill_frontmatter_role"
        ? "Skill · "+bp.module_role_origin.module_id.slice(6)
        : local("Aus dem Modul {0}","From the module {0}",undefined,bp.module_role_origin.module_id))+'</p>':"")+
      (Array.isArray(bp.role_bindings)?'<p class="studio-note">'+escapeHtml(bp.role_bindings.map(item=>'@'+item.id).join(" · "))+'</p>':"")+
      (outdated?'<p class="studio-note">'+escapeHtml(local("Der Agent arbeitet noch mit Version {0} dieser Rolle.","The agent still uses version {0} of this role.",undefined,slot.blueprint_version))+'</p>':"")+'</div>'+
      '<div class="studio-card-details"><span>'+escapeHtml(workspaceCopy('Version '+bp.version))+'</span></div>'+
      '<div class="studio-card-actions">'+
      (!slot||outdated?'<button class="btn btn-primary" data-instance="'+id+'">'+(slot?local("Agent aktualisieren","Update agent"):local("Als Agent einrichten","Set up as agent"))+'</button>':"")+
      (slot?'<a class="btn" href="/agenten/running">'+workspaceCopy('Zum Agenten')+'</a>':"")+
      (composeRoles&&Array.isArray(bp.role_bindings)?'<button class="btn" data-compose="'+id+'">'+local("Fachrollen ändern","Change roles")+'</button>':"")+
      (composeRoles&&/^module-role-[1-9][0-9]*-v[1-9][0-9]*$/.test(bp.chat_slot_id)?
        '<a class="btn" href="/chat?role='+bp.chat_slot_id+'">'+local("Rollenchat","Role chat")+'</a>':"")+
      '<button class="btn" data-edit="'+id+'">'+workspaceCopy('Bearbeiten')+'</button><button class="btn" data-copy="'+id+'">'+workspaceCopy('Duplizieren')+'</button>'+
      '<button class="btn" data-revisions="'+id+'">'+workspaceCopy('Versionen')+'</button>'+
      (deletable(slot)?'<button class="btn" data-delete="'+id+'">'+workspaceCopy('Entfernen')+'</button>':"")+'</div></article>';
  }
  // The host has one local model, so there is nothing to choose here.
  async function setUpMile201Agent(bp) {
    const [core,{selected}]=await Promise.all([api("/api/system/core-agents",{cache:"no-store",redirect:"error"}),loadChatProvider()]);
    if(!selected){
      notify("studio-status","Dafür braucht der Host ein lokales Chatmodell. ",true);
      $("studio-status").append(Object.assign(document.createElement("a"),{href:"/settings#chat-model",textContent:workspaceCopy("Modell auswählen")}));
      return;
    }
    const policy = permissionPolicy(core);
    const libraryRole = Object.hasOwn(bp, 'role_bindings') || bp.module_role_origin?.source === 'skill_frontmatter_role';
    if (policy?.invalid || !Array.isArray(core?.agents)
        || (!policy && (libraryRole || core.agents.some(agent => agent?.memory_mode !== undefined)))) {
      const error = new Error(local('Berechtigungen nicht bestätigt. Bitte aktualisieren.', 'Permissions not confirmed. Please refresh.'));
      error.code = 'agent_permissions_unconfirmed';
      throw error;
    }
    if (policy) {
      // A template or a new role revision must never carry a previous grant.
      const matches = core.agents.filter(agent => agent?.blueprint_id === bp.id || agent?.id === 'system-blueprint-' + bp.id);
      if (matches.length > 1 || !!bp.instance !== !!matches.length) {
        throw new Error(local('Profil geändert. Bitte aktualisieren.', 'Profile changed. Please refresh.'));
      }
      return editPermissions({previous: matches[0], name: bp.title || bp.name, id: bp.id, blueprintVersion: bp.version,
        version: core.configuration_version, policy, execution: selected,
        afterSave: () => location.assign('/agenten/running')});
    }
    const result=await post("/api/agent-studio/blueprints/"+bp.id+"/materialize",{expected_version:bp.version,
      configuration_version:core.configuration_version,execution:{backend:selected.backend,model:selected.model,mode:"safe"}});
    if(result.slot_id!=="system-blueprint-"+bp.id)throw new Error("Der Agent wurde nicht bestätigt. Lade die Seite neu.");
    location.assign("/agenten/running");
  }
  // What an earlier answer has shown stays. Only a first failure needs its own state.
  function failed() {
    if(state.load==="ready"||!$("studio-status"))return;
    state.load="failed";render();
  }
  async function loadData(current=()=>true) {
    if(!await hostReady || !$("studio-status")){
      failed();
      notify("studio-status",()=>local("Host nicht bestätigt. Bitte neu laden.","Host not verified. Please reload."),true);
      return false;
    }
    if(state.mile201)return loadMile201Roles(current);
    const request=++roleRequest;
    const relevant=()=>request===roleRequest && current() && credential()===originalDevice && $("studio-status");
    if(!relevant())return false;
    notify("studio-status","Bibliothek wird geladen…");
    const bootstrap=legacyBootstrap;
    legacyBootstrap=undefined;
    let data;
    try{data=bootstrap?.catalogue ?? await api("/api/agent-studio/blueprints");}
    catch(error){
      if(!relevant())return false;
      failed();
      throw error;
    }
    if(!relevant())return false;
    const requests=[["teams","/api/agenten/teams","teams"],["skills","/api/capabilities/skills","skills"],
      ["tools","/api/agent-studio/tools","tools"],["contracts","/api/agent-studio/contractus-presets","presets"],
      ["governance","/api/agent-studio/governance-presets","presets"],["core","/api/system/core-agents",null],
      ["prompts","/api/system/core-prompts",null]];
    // Auxiliary responses belong to the same catalogue. Do not publish partial state.
    const results=await Promise.allSettled(requests.map(async([key,url,field])=>{
      const value=key==="prompts" && bootstrap ? bootstrap.prompts : await api(url);
      return field ? value[field]||[] : value;
    }));
    if(!relevant() || results.some(result=>result.status==="rejected" &&
        result.reason?.message==="device_session_changed"))return false;
    state.load="ready";
    state.blueprints=[...(data.templates||[]),...(data.blueprints||[])];
    state.colorSupported=data.color_contract==="bach.agent-colors.v1";
    state.revisionContract=data.blueprint_revision_contract;
    results.forEach((result,index)=>{
      if(result.status==="fulfilled")state[requests[index][0]]=result.value;
    });
    const unavailable=results.map((result,index)=>result.status==="rejected"?requests[index][0]:null).filter(Boolean);
    render(); notify("studio-status",unavailable.length?"Bibliothek geladen; nicht erreichbar: "+unavailable.join(", "):state.blueprints.length+" Blueprints · Änderungen werden mit ihrer aktuellen Version gespeichert.",!!unavailable.length);
    return true;
  }
  async function loadMile201Roles(current=()=>true) {
    const panel=$("ocean-role-socket-panel");
    panel.parentElement.append(panel); // Own roles come first.
    $("bp-name").required=false;
    const request=++roleRequest;
    const relevant=()=>request===roleRequest && current() && $("studio-status");
    let data;
    try{data=await api("/api/agent-studio/blueprints");}
    catch(error){
      if(!relevant())return false;
      failed();
      throw new Error("Die Rollen konnten nicht geladen werden. Versuche es mit „Aktualisieren“ noch einmal.");
    }
    if(!relevant())return false;
    state.load="ready";state.blueprints=data.blueprints||[];state.revisionContract=data.blueprint_revision_contract;
    render();notify("studio-status","");
    return true;
  }
  function renderRoles(value) {
    const roles=Object.keys(state.prompts?.prompts||{}).filter(key=>key.startsWith("role_")).map(key=>({value:key.slice(5),label:key.slice(5).replaceAll("_"," ")}));
    selectOptions($("bp-role"),[{value:"task_worker",label:"Eigene Rolle"},...roles],value||"personal-assistant");
  }
  function drawAvatar() {
    const identity={persona_role:$("bp-role").value};
    $("bp-avatar-preview").replaceChildren(createAvatar(document,state.avatar,identity,atlasUrl,'agent-avatar-preview'));
    mountAvatarPicker($("bp-avatar-presets"),state.avatar,identity,atlasUrl,value=>{state.avatar=value;drawAvatar();});
    mountSymbolPicker($("bp-symbols"),state.symbol,symbolUrls,value=>{state.symbol=value;drawAvatar();});
  }
  function editorPayload() {
    const previous=state.edit||state.copy||{};
    const storedFallbacks=previous.contractus?.execution?.model_fallbacks;
    const execution={...(Array.isArray(storedFallbacks)?{model_fallbacks:storedFallbacks}:{}),backend:$("bp-backend").value,model:$("bp-model").value.trim(),mode:$("bp-mode").value,
      think:$("bp-think").checked,include_system_prompt:$("bp-include-system").checked,
      custom_system_prompt:$("bp-system").value,avatar:state.avatar,symbol:state.symbol,
      pause_after:$("bp-pause-basis").value==="none"?0:Number($("bp-pause-after").value),pause_minutes:Number($("bp-pause-minutes").value),pause_basis:$("bp-pause-basis").value==="tasks"?"tasks":"runs"};
    return {name:$("bp-name").value.trim().toLowerCase()||roleName($("bp-title").value.trim(),state.blueprints.map(bp=>bp.name)),title:$("bp-title").value.trim(),kind:$("bp-kind").value,
      description:$("bp-description").value,...(state.colorSupported?{color:$("bp-use-color").checked ? normalizeAgentColor($("bp-color").value) : null}:{}),persona_role:$("bp-role").value,persona_prompt:$("bp-persona").value,
      ...(state.copy?{derived_from:{blueprint_id:state.copy.id,version:state.copy.version,sha256:state.copy.content_sha256}}:{}),
      ...(state.pendingModuleRoleOrigin?{module_role_origin:state.pendingModuleRoleOrigin}:{}),
       expected_version:state.edit?.version||0,is_template:0,skills:checked("bp-skills"),animus_type:["claude","codex"].includes(execution.backend)?"cli":"api",
      modus:$("bp-modus").value,contractus:{...(previous.contractus||{}),turns:Number($("bp-turns").value),execution},
      governance:{...(previous.governance||{}),profile:$("bp-governance").value,tool_whitelist:checked("bp-tools")}};
  }
  function openEditor(blueprint=null,copy=false) {
    if(copy&&(state.revisionContract!=="bach.blueprint-revisions.v1"||
       !Number.isSafeInteger(blueprint?.id)||blueprint.id<=0||
       !Number.isSafeInteger(blueprint?.version)||blueprint.version<=0||
       !/^[a-f0-9]{64}$/.test(blueprint?.content_sha256||"")))
      throw new Error("Kopieren ist erst mit belegter Quellversion und passendem Backend verfügbar. Bitte aktualisieren.");
    state.copy=copy?blueprint:null;
    state.edit=blueprint&&!copy?blueprint:null;
    state.pendingModuleRoleOrigin=null;
    const bp=blueprint||{}, config=executionSettings(bp,currentLocal());
    editorGeneration++;
    $("bp-save").disabled=false;
    $("blueprint-form").toggleAttribute("data-role-editor",state.mile201);
    $("blueprint-form").reset();$("bp-name").readOnly=!!state.edit;
    $("bp-persona").maxLength=rolePromptMaxLength(state.edit?.module_role_origin);
    $("bp-name").value=copy?(bp.name+"-kopie-"+crypto.randomUUID().slice(0,6)):bp.name||"";
    $("bp-title").value=copy?plain(local("{0} · Kopie","{0} · Copy",workspaceEnglish(),bp.title||bp.name)):bp.title||"";
    $("bp-description").value=bp.description||"";choose($("bp-kind"),bp.kind||"agent");
    $("bp-use-color").checked=!!normalizeAgentColor(bp.color);
    $("bp-color").value=normalizeAgentColor(bp.color)||"#3b82f6";
    $("bp-use-color").disabled = !state.colorSupported;
    $("bp-color").disabled = !state.colorSupported || !$("bp-use-color").checked;
    $("bp-color-status").textContent=state.colorSupported?"Akzent der Kachel; Status und Text bleiben unabhängig.":"Farbkonfiguration ist an diesem Backend noch nicht verfügbar.";
    if(state.mile201)$("bp-kind").value="role";
    renderRoles(state.mile201?"task_worker":bp.persona_role);
    $("bp-persona").value=bp.persona_prompt||state.prompts?.prompts?.["role_"+$("bp-role").value]?.effective||"";
    $("bp-include-system").checked=config.include_system_prompt!==false;
    $("bp-system").value=config.custom_system_prompt||"";$("bp-system").disabled=!$("bp-include-system").checked;
    $("bp-system-default").textContent=state.prompts?.prompts?.system_default?.effective||"Systemvorlage derzeit nicht erreichbar.";
    choose($("bp-backend"),config.backend||"ollama");$("bp-model").value=config.model||"";
    showModelFallbacks($("bp-model-fallbacks"),bp.contractus?.execution?.model_fallbacks);
    choose($("bp-mode"),config.mode||"safe");$("bp-think").checked=config.think!==false;
    $("bp-turns").value=bp.contractus?.turns??bp.contractus?.max_turns??20;
    $("bp-pause-after").value=config.pause_after??5;$("bp-pause-minutes").value=config.pause_minutes??1;
    choose($("bp-pause-basis"),Number(config.pause_after??5)===0?"none":config.pause_basis||"runs");choose($("bp-modus"),bp.modus||"casualis");syncPauseFields();
    state.avatar=config.avatar||"";state.symbol=config.symbol||"";drawAvatar();
    selectOptions($("bp-contractus-preset"),[{value:"",label:"Eigener Arbeitsvertrag"},...state.contracts.map(p=>({value:p.id,label:p.title,disabled:p.execution_supported===false}))],"");
    selectOptions($("bp-governance"),state.governance.map(p=>({value:p.id,label:p.name})),bp.governance?.profile||"fail_closed_standard");
    const skillItems=state.skills.map(skill=>({id:skill.id,name:skill.name||skill.id,description:skill.evidence_type==="filesystem_present"?"Dateisystem · "+(skill.category||""):"Katalogeintrag · Installation nicht bestätigt"}));
    for(const id of bp.skills||[]) if(!skillItems.some(item=>item.id===id))skillItems.push({id,name:id,description:"Gespeichert · Quelle nicht verfügbar"});
    optionList($("bp-skills"),skillItems,bp.skills||[]);
    const selected=normalizeTools(bp.governance?.tool_whitelist||["read_file","list_directory","search_text","task_manage"]);
    const toolItems=state.tools.map(tool=>({id:tool.name,name:tool.name,description:tool.description}));
    for(const name of selected)if(!toolItems.some(item=>item.id===name))toolItems.push({id:name,name,description:"Nicht im aktuellen Toolkatalog · Freigabe vor Instanziierung ändern"});
    optionList($("bp-tools"),toolItems,selected);
    $("bp-tools-source").textContent="Native Toolfreigaben werden bei Ankündigung und Ausführung geprüft. Hooker-Anbindung wird hier nicht als Laufnachweis ausgewiesen.";
    writeCopy($("editor-title"),noun()+(state.edit?" bearbeiten":" anlegen"));writeCopy($("bp-save"),noun()+" speichern");
    writeCopy($("editor-revision"),state.edit?"Version "+bp.version:copy?(state.mile201?"Kopie":"Kopie einer Vorlage"):state.mile201?"":"Neuer Blueprint");
    $("bp-preview-text").hidden=true;notify("editor-status","");$("blueprint-editor").showModal();
    if(!state.mile201)loadModels("bp").catch(error=>notify("editor-status",error.message,true));
  }
  async function loadModels(prefix) {
    const backend=$(prefix+"-backend").value;
    const data=await api("/api/system/workers/models?backend="+encodeURIComponent(backend));
    const list=$(prefix+"-models");
    if($(prefix+"-backend").value!==backend)return;
    list.replaceChildren(...(data.models||[]).filter(name=>typeof name==="string").map(name=>new Option(name,name)));
  }
  async function openInstance(bp) {
    if(state.mile201)return setUpMile201Agent(bp);
    state.instance=bp;
    const core=await api("/api/system/core-agents");state.core=core;state.instanceVersion=core.configuration_version;
    const config=instanceSettings(bp,core);state.instanceConfig=config;
    $("instance-backend").replaceChildren(...[...$("bp-backend").options].map(option=>new Option(option.text,option.value)));
    choose($("instance-backend"),config.backend||"ollama");$("instance-model").value=config.model||"";
    showModelFallbacks($("instance-model-fallbacks"),config.model_fallbacks);
    choose($("instance-mode"),config.mode||"safe");$("instance-description").textContent=bp.title||bp.name;
    notify("instance-status","");$("instance-editor").showModal();loadModels("instance").catch(error=>notify("instance-status",error.message,true));
  }
  async function runBlueprint(bp,button) {
    const core=await api("/api/system/core-agents"),slot=core.agents?.find(item=>item.blueprint_id===bp.id);
    if(!slot||slot.runtime_verified!==true||slot.running!==false)throw new Error("Aktueller Workerzustand erlaubt keinen Start. Living & Running prüfen.");
    const requestId=crypto.randomUUID().replaceAll("-","");
    button.disabled=true;
    try {
      const result=await post("/api/agent-studio/blueprints/"+bp.id+"/start",{expected_version:bp.version,configuration_version:core.configuration_version,start_request_id:requestId});
      if(!correlatedStart(result,slot.id,requestId))throw new Error("Startbeleg nicht bestätigt. Status vor einem weiteren Start prüfen.");
      if(!await loadData())return;
      notify("studio-status",result.execution.terminal?"Lauf beendet · "+(result.execution.error_code||result.execution.state):
        result.execution.worker_thread_started?"Worker gestartet · Aufgaben im Taskboard zuweisen.":"Start angenommen · Startvorgang läuft.");
    }finally{button.disabled=false;}
  }
  function showPrompt() {
    const prompt=state.prompts?.prompts?.[$("prompt-key").value];
    $("prompt-effective").value=prompt?.effective||"";$("prompt-default").textContent=prompt?.default||"";
    const badge=$("prompt-source-badge");
    if(badge){
      const customized=prompt?.is_custom===true;
      badge.textContent=customized?"Benutzerdefiniert angepasst":"Werkstandard (selbstheilend)";
      badge.dataset.running=customized?"false":"true";
    }
    $("prompt-save").disabled=state.prompts?.mutation_supported!==true;
    $("prompt-reset").disabled=$("prompt-save").disabled;
  }
  function renderTeams(waiting) {
    $("studio-team-grid").innerHTML=state.teams.map(team=>'<article class="studio-card"><div class="studio-card-top"><span class="studio-card-icon">'+renderIconSvg('users',{size:20})+'</span><span class="studio-state">Teamkonfiguration</span></div><h3>'+escapeHtml(team.name)+'</h3><p>'+escapeHtml(team.description||"")+'</p><p>Koordination: '+escapeHtml(team.leader_agent||"–")+'<br>Mitglieder: '+escapeHtml(team.member_agents||"–")+'</p><div class="studio-card-actions"><button class="btn" data-team="'+Number(team.id)+'">Bearbeiten</button><a class="btn" href="/agenten/marblerun">Ablauf erstellen</a></div></article>').join("")||'<p class="studio-empty">'+(waiting||"Noch keine Teams gespeichert.")+'</p>';
  }
  function teamLeaders(value) {
    const members=checked("team-members");
    selectOptions($("team-leader"),members.map(name=>({value:name,label:state.blueprints.find(bp=>bp.name===name)?.title||name})),members.includes(value)?value:members[0]||"");
    const drafts=Object.fromEntries([...$("team-models").querySelectorAll("input")].map(input=>[input.dataset.member,input.value]));
    $("team-models").innerHTML=members.map(name=>'<label>'+escapeHtml(state.blueprints.find(bp=>bp.name===name)?.title||name)+'<input data-member="'+escapeHtml(name)+'" maxlength="120" value="'+escapeHtml(drafts[name]??state.team?.member_models?.[name]??"")+'" placeholder="Agenten-Modellbindung" /></label>').join("");
  }
  function openTeam(team=null) {
    state.team=team;$("team-form").reset();$("team-models").replaceChildren();$("team-name").value=team?.name||"";$("team-description").value=team?.description||"";
    choose($("team-strategy"),team?.strategy||"swarm_parallel");
    const members=(team?.member_agents||"").split(",").map(name=>name.trim()).filter(Boolean);
    optionList($("team-members"),state.blueprints.filter(bp=>["agent","role"].includes(bp.kind)).map(bp=>({id:bp.name,name:bp.title||bp.name})),members);
    teamLeaders(team?.leader_agent);$("team-title").textContent=team?"Team bearbeiten":"Team anlegen";notify("team-status","");$("team-editor").showModal();
  }
  function syncPauseFields() {
    const disabled = $("bp-pause-basis").value === "none";
    for (const id of ["bp-pause-after","bp-pause-minutes"]) {
      $(id).disabled = disabled;
      if (!disabled && Number($(id).value) === 0) $(id).value = "1";
    }
  }
  const handle = (id,event,fn,status="studio-status") => $(id).addEventListener(event,async e=>{try{await fn(e);}catch(error){notify(status,blueprintEditorErrorMessage(error),true);}});
  $("bp-pause-basis").addEventListener("change",syncPauseFields);
  $("bp-use-color").addEventListener("change",()=>{$("bp-color").disabled=!$("bp-use-color").checked;});
  document.querySelectorAll("[data-close]").forEach(button=>button.addEventListener("click",()=>close(button.dataset.close)));
  const libraryTabs=[...document.querySelectorAll("[data-library]")];
  const selectLibrary=(name)=>{
    state.library=name;
    try {
      const url=new URL(location.href);
      if(state.library==="templates") url.searchParams.delete("tab");
      else url.searchParams.set("tab",state.library);
      history.replaceState(null,"",url.pathname+url.search+url.hash);
    } catch {}
    render();
  };
  libraryTabs.forEach((button,index)=>{
    button.addEventListener("click",()=>selectLibrary(button.dataset.library));
    button.addEventListener("keydown",event=>{
      const next=event.key==="ArrowRight"?(index+1)%libraryTabs.length:event.key==="ArrowLeft"?(index+libraryTabs.length-1)%libraryTabs.length:event.key==="Home"?0:event.key==="End"?libraryTabs.length-1:-1;
      if(next<0)return;
      event.preventDefault();
      libraryTabs[next].focus();
      selectLibrary(libraryTabs[next].dataset.library);
    });
  });
  handle("studio-refresh","click",()=>loadData());handle("studio-new","click",async()=>{if(!await editorReady())return;openEditor();if(state.library==="roles")$("bp-kind").value="role";});
  document.addEventListener("ocean-module-role-select",async event=>{
    const role=event.detail && {...event.detail};
    if(!role||typeof role.module_id!=="string"||typeof role.role_id!=="string"||!editorPrompt(role.prompt_text))return;
    if(!await editorReady())return;
    const editor=$("blueprint-editor");
    if(editor.open&&!confirm(local("Den aktuellen Editor verwerfen und einen neuen Rollenentwurf öffnen?","Discard the open editor and start a new role draft?")))return;
    if(editor.open)editor.close();
    openEditor();
    state.pendingModuleRoleOrigin={schema:"bach.module-role-origin.v1",
      source:role.source==="skill_frontmatter_role"?"skill_frontmatter_role":"module_manifest_role",
      module_id:role.module_id,role_id:role.role_id,source_revision:role.source_revision ?? null};
    $("bp-persona").maxLength=rolePromptMaxLength(state.pendingModuleRoleOrigin);
    $("bp-name").value=moduleName(role);
    $("bp-title").value=role.label;
    $("bp-kind").value="role";
    $("bp-role").value="task_worker";
    $("bp-persona").value=role.prompt_text;
    notify("editor-status",state.mile201?"Du kannst alles ändern. Beim Speichern entsteht deine eigene Fassung.":
      "Vorschlag aus Modulrolle "+role.module_id+" · Prompt bleibt editierbar. Speichern erstellt einen eigenen Entwurf.");
  });
  handle("studio-search","input",render);handle("studio-kind","change",render);
  const handleBlueprintGridClick=async event=>{
    const button=event.target.closest("[data-compose],[data-edit],[data-copy],[data-instance],[data-start],[data-delete],[data-revisions]");if(!button)return;
    const attr=Object.keys(button.dataset).find(key=>["compose","edit","copy","instance","start","delete","revisions"].includes(key)),bp=byId(button.dataset[attr]);if(!bp)return;
    if(attr==="compose"){
      if(composeRoles){await composeRoles(bp);$("agent-library").scrollIntoView({block:"start"});}
      return;
    }
    if(attr==="revisions")await revisions.open(bp,state.revisionContract);else if(attr==="edit")openEditor(bp);else if(attr==="copy")openEditor(bp,true);else if(attr==="instance")await openInstance(bp);else if(attr==="start")await runBlueprint(bp,button);
    else if(confirm(!bp.instance?local("{2} „{0}“ entfernen?","Remove the role “{0}”?",workspaceEnglish(),bp.title||bp.name,"",noun())
      :local("{2} „{0}“ und den eingerichteten Agenten „{1}“ entfernen?","Remove the role “{0}” and its agent “{1}”?",workspaceEnglish(),
        bp.title||bp.name,bp.instance.name||bp.instance.id,noun()))){await api("/api/agent-studio/blueprints/"+bp.id+"?expected_version="+encodeURIComponent(bp.version),{method:"DELETE"});await loadData();}
  };
  handle("studio-grid","click",handleBlueprintGridClick);
  handle("studio-role-grid","click",handleBlueprintGridClick);
  handle("bp-role","change",()=>{const prompt=state.prompts?.prompts?.["role_"+$("bp-role").value]?.effective;if(prompt)$("bp-persona").value=prompt;drawAvatar();},"editor-status");
  handle("bp-include-system","change",()=>{$("bp-system").disabled=!$("bp-include-system").checked;},"editor-status");
  handle("bp-backend","change",()=>loadModels("bp"),"editor-status");
  handle("bp-skill-search","input",()=>{const query=$("bp-skill-search").value.toLowerCase();$("bp-skills").querySelectorAll("label").forEach(label=>label.hidden=!label.textContent.toLowerCase().includes(query));},"editor-status");
  handle("bp-contractus-preset","change",()=>{const p=state.contracts.find(item=>item.id===$("bp-contractus-preset").value);if(p){$("bp-turns").value=p.turns;choose($("bp-modus"),p.modus);$("bp-pause-minutes").value=Math.ceil(p.cooldown_seconds/60);}},"editor-status");
  handle("bp-governance","change",()=>{const preset=state.governance.find(p=>p.id===$("bp-governance").value);if(preset){const selected=new Set(normalizeTools(preset.tool_whitelist||[]));$("bp-tools").querySelectorAll("input").forEach(box=>box.checked=selected.has(box.value));if(preset.id==="read_only_research")$("bp-mode").value="safe";}},"editor-status");
  handle("bp-avatar-clear","click",()=>{state.avatar="";drawAvatar();},"editor-status");
  handle("bp-avatar-upload","change",async()=>{
    const file=$("bp-avatar-upload").files?.[0];if(!file)return;if(file.size>180000||!["image/png","image/jpeg","image/webp"].includes(file.type))throw new Error("Bitte PNG, JPEG oder WebP bis 180 KB verwenden.");
    state.avatar=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});drawAvatar();
  },"editor-status");
  handle("bp-preview","click",async()=>{const data=await post("/api/agent-studio/synthesize-prompt",{blueprint:editorPayload()});$("bp-preview-text").textContent=data.start_prompt;$("bp-preview-text").hidden=false;},"editor-status");
  handle("blueprint-form","submit",async event=>{
    event.preventDefault();
    const button=$("bp-save"), dialog=$("blueprint-editor"), generation=editorGeneration;
    const current=()=>generation===editorGeneration && dialog.isConnected && dialog.open;
    if (button.disabled || !current() || !generation) return;
    const mile201=state.mile201;
    const originalName=$("bp-name").value;
    let retry=true, showStatus=false;
    const payload=editorPayload();
    const moduleDraft=state.mile201 && !state.edit && !state.copy && state.pendingModuleRoleOrigin;
    const knownIds=mile201 && new Set(state.blueprints.map(bp => bp.id));
    button.disabled=true;
    const expectedModuleOrigin=state.pendingModuleRoleOrigin||state.edit?.module_role_origin||null;
    try{
      let saved;
      try {
        saved=await post("/api/agent-studio/blueprints",payload);
      } catch (error) {
        if (!current()) return;
        if (moduleDraft && ["module_role_not_bound", "module_role_origin_not_unique_or_current"].includes(error.message)) {
          retry=false;
          showStatus=true;
          notify("editor-status", ()=>local(
            "Die ausgewählte Modulrolle ist nicht mehr aktuell. Kopiere deine Eingaben, lade die Seite neu und wähle die Rolle erneut aus.",
            "The selected module role is out of date. Copy your edits, reload the page and select the role again."), true);
          return;
        }
        if (!moduleDraft || error.status !== 409 || error.message !== "blueprint_name_conflict") {
          if(mile201 && (!error.status || error.status>=500))retry=false;
          throw error;
        }
        // Another window won this name. Never switch to editing its role or repeat a write.
        conflictingNames.add(payload.name);
        showStatus=true;
        $("bp-name").value=moduleName(moduleDraft);
        notify("editor-status", ()=>local(
          "Kennung belegt. Speichere erneut, um eine neue Kennung zu verwenden.",
          "ID taken. Save again to use a new ID."), true);
        return;
      }
      if (!current()) return;
      if (mile201) {
        // An ambiguous write must be checked in the catalogue before another attempt.
        retry=false;
        if (saved?.success!==true || saved.status!=="saved" || !Number.isSafeInteger(saved.id) || saved.id<=0 ||
            saved.version!==payload.expected_version+1 || !/^[a-f0-9]{64}$/.test(saved.snapshot_sha256) ||
            (state.edit ? saved.id!==state.edit.id : knownIds.has(saved.id))) throw new Error("receipt");
        if (!await loadMile201Roles(current)) throw new Error("superseded");
        if (!current()) return;
        const role=byId(saved.id);
        if (role?.id!==saved.id || role.version!==saved.version || role.content_sha256!==saved.snapshot_sha256 ||
            ["kind","name","title","description","persona_role"].some(key=>role[key]!==payload[key])) throw new Error("readback");
      } else {
        const loaded=await loadData(current);
        if (!current()) return;
        if (!loaded || credential()!==originalDevice) {
          retry=false;
          notify("editor-status",()=>local("Speichern unbestätigt. Bitte neu laden.","Save unconfirmed. Please reload."),true);
          return;
        }
      }
      const readback=byId(saved.id);if(!readback||Number(readback.version)!==payload.expected_version+1||readback.persona_prompt!==payload.persona_prompt||!colorReadbackMatches(readback,payload.color))throw new Error("Gespeicherte Version nicht bestätigt. Entwurf bleibt geöffnet.");
      if(!sameModuleRoleOrigin(readback.module_role_origin,expectedModuleOrigin))throw new Error("Modulherkunft des Entwurfs nicht bestätigt. Bitte aktualisieren.");
      if(!modelBindingMatches(readback.contractus?.execution,payload.contractus.execution))
        throw new Error("Gespeicherte Modellbindung nicht bestätigt. Entwurf bleibt geöffnet.");
      if(payload.derived_from&&(!readback.derived_from||
         readback.derived_from.blueprint_id!==payload.derived_from.blueprint_id||
         readback.derived_from.version!==payload.derived_from.version||
         readback.derived_from.sha256!==payload.derived_from.sha256))
         throw new Error("Herkunft der Kopie nicht bestätigt. Bitte die Bibliothek neu laden.");
       if (!mile201 && !state.edit && $("bp-name").value!==originalName) {
         notify("editor-status",()=>local("Neue Kennung noch nicht gespeichert. Erneutes Speichern legt einen eigenen Entwurf an.",
           "The new ID is unsaved. Saving again creates a separate draft."),true);
         return;
       }
       if (JSON.stringify({...editorPayload(),name:payload.name})!==JSON.stringify(payload)) {
         // The user kept typing. A deliberate follow-up save edits the verified version.
         state.edit=readback;
         state.copy=null;
         state.pendingModuleRoleOrigin=null;
         $("bp-name").value=readback.name;
         $("bp-name").readOnly=true;
         $("editor-title").textContent=mile201?local("Rolle bearbeiten","Edit role"):"Blueprint bearbeiten";
         $("editor-revision").textContent="Version "+readback.version;
         retry=true;
         notify("editor-status",()=>local("Neue Änderungen sind noch nicht gespeichert.","Your latest changes are not saved yet."),true);
         return;
       }
       close("blueprint-editor");state.library=payload.kind==="role"?"roles":"custom";render();notify("studio-status",noun()+" gespeichert · Version "+readback.version);
    }catch(error){
      if (!current()) return;
      if (!mile201) throw error;
      showStatus=true;
      notify("editor-status",retry?blueprintEditorErrorMessage(error):()=>local(
        "Speichern unbestätigt. Sichere deinen Text und prüfe die Rollenliste vor einem neuen Versuch.",
        "Save unconfirmed. Copy your text and check the role list before trying again."),true);
    }finally{
      if(current()){
        button.disabled=!retry;
        if(showStatus){
          if(retry)button.focus({preventScroll:true});
          $("editor-status").scrollIntoView({block:"nearest",behavior:"instant"});
        }
      }
    }
  },"editor-status");
  handle("instance-backend","change",()=>loadModels("instance"),"instance-status");
  handle("instance-form","submit",async event=>{
    event.preventDefault();const bp=state.instance;const execution={...state.instanceConfig,backend:$("instance-backend").value,model:$("instance-model").value.trim(),mode:$("instance-mode").value};
    $("instance-save").disabled=true;
    try{
      const result=await post("/api/agent-studio/blueprints/"+bp.id+"/materialize",{expected_version:bp.version,configuration_version:state.instanceVersion,execution});
      if(result.worker_started!==false||result.slot_id!=="system-blueprint-"+bp.id)throw new Error("Instanziierung nicht bestätigt.");
      const observed=await api("/api/system/core-agents");
      const slot=observed.agents?.find(item=>item.id===result.slot_id);
      if(typeof result.configuration_version!=="string"||observed.configuration_version!==result.configuration_version||
         !modelBindingMatches(slot,{...execution,model_fallbacks:execution.model_fallbacks??[]}))
        throw new Error("Modellbindung des Agenten nicht bestätigt. Bitte aktualisieren.");
      close("instance-editor");if(!await loadData())return;notify("studio-status","Agent eingerichtet · "+(slot.living===true?"Living-Agent bereit":"Runtime-Status wird unter Living & Running geprüft"));
    }finally{$("instance-save").disabled=false;}
  },"instance-status");
  handle("studio-prompts","click",async()=>{
    state.prompts=await api("/api/system/core-prompts");state.promptVersion=state.prompts.configuration_version;
    selectOptions($("prompt-key"),Object.keys(state.prompts.prompts||{}).map(key=>({value:key,label:key==="system_default"?"Systemprompt (Standard · Buddha)":"Rolle: "+key.slice(5).replaceAll("_"," ")})),"system_default");
    showPrompt();notify("prompt-status","");$("prompt-editor").showModal();
  });
  handle("prompt-key","change",showPrompt,"prompt-status");
  async function mutatePrompt(reset=false) {
    const key=$("prompt-key").value;
    const payload=promptMutationPayload(state.promptVersion,$("prompt-effective").value,reset);
    const result=await api("/api/system/core-prompts/"+encodeURIComponent(key)+(reset?"/reset":""),{method:reset?"POST":"PUT",body:JSON.stringify(payload)});
    if(result.ack?.configuration_saved!==true||result.ack?.worker_started!==false)throw new Error("Promptanpassung nicht bestätigt.");
    state.prompts=result;state.promptVersion=result.configuration_version;showPrompt();notify("prompt-status",reset?"Werkstandard wiederhergestellt.":"Anpassung gespeichert.");
  }
  handle("prompt-save","click",()=>mutatePrompt(),"prompt-status");
  handle("prompt-reset","click",()=>mutatePrompt(true),"prompt-status");
  handle("studio-new-team","click",()=>openTeam());
  handle("studio-team-grid","click",event=>{const button=event.target.closest("[data-team]");if(button)openTeam(state.teams.find(team=>Number(team.id)===Number(button.dataset.team)));});
  handle("team-members","change",()=>teamLeaders($("team-leader").value),"team-status");
  handle("team-form","submit",async event=>{
    event.preventDefault();const payload={name:$("team-name").value.trim(),description:$("team-description").value,strategy:$("team-strategy").value,leader_agent:$("team-leader").value,member_agents:checked("team-members").join(", "),expected_version:state.team?.version||0};
    payload.member_models=Object.fromEntries([...$("team-models").querySelectorAll("input")].filter(input=>input.value.trim()).map(input=>[input.dataset.member,input.value.trim()]));
    if(!payload.leader_agent)throw new Error("Bitte mindestens ein Mitglied auswählen.");
    await post("/api/agenten/teams"+(state.team?"/"+state.team.id:""),payload);close("team-editor");await loadData();
  },"team-status");
  render();
  window.addEventListener('bach-locale-change',()=>{if(state.mile201)render();});
  const initialEditor=editorGeneration;
  loadData().then(loaded=>{
    if(loaded===false || credential()!==originalDevice || editorGeneration!==initialEditor || !$("blueprint-editor"))return;
    const params=new URLSearchParams(location.search),id=params.get("edit")||params.get("copy");
    const bp=id?byId(id):state.blueprints.find(item=>item.name===params.get("blueprint"));
    const tab=params.get("tab")==="subscription-agents"?"prompt-agents":params.get("tab");
    if(["custom","templates","roles","teams","prompt-agents"].includes(tab)){state.library=tab;render();}
    else if(bp?.kind==="role"&&!params.has("tab")){state.library="roles";render();}
    if(bp && state.library!=="prompt-agents")openEditor(bp,params.has("copy")||bp.is_template===1);else if(params.has("new"))openEditor();
    const team=params.get("create")==="team", prompts=params.get("restore")==="prompts";
    if(state.mile201 && (team || prompts)){
      notify("studio-status",()=>local(
        "Teams und globale Prompts sind auf diesem Host nicht verfügbar. Hier kannst du Rollen bearbeiten.",
        "Teams and global prompts are unavailable on this host. You can edit roles here."
      ));
      return;
    }
    if(team)openTeam();
    if(prompts)$("studio-prompts")?.click();
  }).catch(error=>notify("studio-status",error.message,true));
}
