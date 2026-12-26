// SPDX-License-Identifier: MIT
// Ordered flow nodes/arrows and drag-to-add adapted from skills-board.js renderFlowNodes.
export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function flowNodes(steps){
  if(!steps.length)return '<span class="chain-note">Agenten oder Skills hierher ziehen oder einen Schritt hinzufügen.</span>';
  return steps.map((node,index)=>`<div class="flow-node" data-index="${index}"><span class="node-icon">${index+1}</span><span>${escapeHtml(node.label)}</span></div>${index<steps.length-1?'<span class="flow-arrow" aria-hidden="true">→</span>':''}`).join('');
}
export function moveStep(steps,index,delta){
  const copy=steps.slice(); const next=index+delta;
  if(!Number.isInteger(index)||!Number.isInteger(delta)||index<0||index>=copy.length||next<0||next>=copy.length)return copy;
  [copy[index],copy[next]]=[copy[next],copy[index]];return copy;
}
export function phaseLabel(run){
  if(run.phase==='unconfirmed')return 'Lauf nicht bestätigt';
  const labels={ready:'Start vorbereitet',starting:'Schritt wird zugelassen',running:'Running',stopping:'Stop angefordert',complete:'Abgeschlossen',failed:'Schritt ohne bestätigtes Ergebnis',stopped:'Gestoppt'};
  return labels[run.phase]||'Status unbekannt';
}
export function selectedModels(chain,agents){
  return chain.steps.map(step=>agents.find(agent=>agent.id===(chain.mode==='skills'?chain.agent_slot:step.agent_slot))||{id:step.agent_slot,name:'Agent nicht verfügbar'});
}

export function validateCatalog(data){
  const id=value=>Number.isSafeInteger(value)&&value>0, runId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
  if(data?.schema!=='bach.native-sequences.v1'||typeof data.runtime_available!=='boolean'||
     !Array.isArray(data.chains)||!Array.isArray(data.agents)||!Array.isArray(data.skills)||!Array.isArray(data.runs)||
     typeof data.service_instance!=='string'||!data.service_instance||
     !/^[a-f0-9]{64}$/.test(data.configuration_version||''))throw new Error('Nativer Kettenkatalog nicht bestätigt.');
  if(data.chains.some(c=>!id(c.id)||!Number.isSafeInteger(c.version)||c.version<0||!Array.isArray(c.steps)||
     typeof c.name!=='string'||typeof c.legacy!=='boolean')||
     data.agents.some(a=>typeof a.id!=='string'||typeof a.name!=='string'||typeof a.enabled!=='boolean')||
     data.skills.some(s=>typeof s.id!=='string'||typeof s.name!=='string')||
     data.runs.some(r=>!runId(r.run_id)||!id(r.chain_id)||typeof r.phase!=='string'||
       !Number.isSafeInteger(r.cursor)||!Number.isSafeInteger(r.step_count)||!Array.isArray(r.steps)||!Array.isArray(r.completed)||
       r.steps.some(s=>!id(s.task_id)||!Number.isSafeInteger(s.cursor))))
    throw new Error('Katalog enthält unbestätigte Ketten-, Agenten- oder Laufdaten.');
  return data;
}
export function startPreview(chain,catalog){
  validateCatalog(catalog);
  const current=catalog.chains.find(item=>item.id===chain.id&&item.version===chain.version);
  if(!current)throw new Error('Kettenversion geändert; Vorschau neu öffnen.');
  return {chain:structuredClone(current),version:current.version,configuration_version:catalog.configuration_version,
    expected_service_instance:catalog.service_instance,models:selectedModels(current,catalog.agents).map(item=>({...item}))};
}
if(typeof document!=='undefined')document.addEventListener('bach:page-connected', initialize, {once:true});
function initialize(){
  const $=id=>document.getElementById(id),state={catalog:null,edit:null,steps:[],start:null,startRequest:null,startSnapshot:null,startRejectionStatus:null,pendingStart:false,busy:false,loading:false,queryHandled:false};
  function notify(id,text,error=false){
    const status=$(id);
    if(status.textContent!==text)status.textContent=text;
    status.dataset.error=String(error);
  }
  function showPlaceholder(id,text,state){
    const box=$(id);
    const previous=box.firstElementChild;
    if(previous?.classList.contains('chain-placeholder')&&previous.textContent===text&&previous.dataset.state===state)return;
    const message=document.createElement('p');
    message.className='chain-placeholder';
    message.dataset.state=state;
    message.textContent=text;
    box.replaceChildren(message);
  }
  let disabledControls=[];
  function setBusy(value){
    state.busy=value;
    if(value){
      disabledControls=[...document.querySelectorAll('button,input,select,textarea')].map(control=>[control,control.disabled]);
      disabledControls.forEach(([control])=>control.disabled=true);
    }else{
      disabledControls.forEach(([control,disabled])=>{if(control.isConnected)control.disabled=disabled;});disabledControls=[];
      $('chain-input').disabled=state.pendingStart;
      $('chain-new').disabled=!state.catalog;
    }
  }
  async function api(path,options={}){
    const response=await fetch(path,{...options,headers:{'Content-Type':'application/json',...options.headers}});
    let data;try{data=await response.json();}catch{throw new Error('Antwort nicht lesbar (HTTP '+response.status+')');}
    if(!response.ok||data.ok===false){
      const error=new Error((data.detail||data.error||'Anfrage nicht bestätigt')+' (HTTP '+response.status+')');
      if(!response.ok)error.status=response.status;
      throw error;
    }
    return data;
  }
  const button=(label,action)=>{const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.addEventListener('click',()=>{if(!state.busy)action();});return b;};
  const option=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o;};
  const agentText=a=>`${a.name} · ${a.backend||'Anbieter unbekannt'} / ${a.model||'Modell unbekannt'}`;
  const selectedChain=id=>state.catalog.chains.find(c=>c.id===id);
  async function load(){
    if(state.loading)return false;state.loading=true;
    try{
      const catalog=validateCatalog(await api('/api/marblerun/catalog'));state.catalog=catalog;
      $('chain-new').disabled=state.busy;
      const confirmed=state.pendingStart&&catalog.runs.some(run=>run.run_id===state.startRequest.request_id&&
        run.chain_id===state.start.id&&run.service_instance===state.startRequest.expected_service_instance);
      if(confirmed){state.pendingStart=false;if($('chain-start-dialog').open){$('chain-input').disabled=true;notify('chain-start-status','Der Lauf ist im Katalog bestätigt.');$('chain-start-submit').disabled=true;}}
      render();
      notify('chain-status',state.pendingStart?'Start noch nicht bestätigt. Öffne dieselbe Kette zum Prüfen derselben Startkennung.':
        catalog.runtime_available?'Katalog geladen. Die Ausführung ist verfügbar.':catalog.unavailable_reason||'Ausführung nicht verfügbar.',
        state.pendingStart||!catalog.runtime_available);
      if(!state.queryHandled&&!state.busy){
        state.queryHandled=true;const query=new URLSearchParams(location.search);
        if(query.has('edit')){
          const chain=selectedChain(Number(query.get('edit')));if(chain)openEditor(chain);else notify('chain-status','Die angeforderte Kette ist nicht verfügbar.',true);
        }else if(query.get('new')==='1')openEditor();
      }
      return true;
    }catch(error){
      state.catalog=null;
      $('chain-new').disabled=true;
      showPlaceholder('chains-grid','Agentenketten konnten nicht geladen werden.','unavailable');
      showPlaceholder('chain-runs','Der Verlauf der Kettenläufe ist nicht verfügbar.','unavailable');
      notify('chain-status','Kettenkatalog konnte nicht geladen werden. '+error.message,true);
      return false;
    }
    finally{state.loading=false;}
  }
  function render(){
    $('chains-grid').replaceChildren();
    for(const chain of state.catalog.chains){
      const card=document.createElement('article');card.className='chain-card';card.dataset.chainId=chain.id;
      const title=document.createElement('h3');title.textContent=chain.title||chain.name;
      const note=document.createElement('p');note.className='chain-note';note.textContent=`${chain.steps.length} Schritte · ${chain.legacy?'Zuordnung erforderlich':chain.mode==='skills'?'Ein Agent · Skillfolge':'Agentenfolge'} · Version ${chain.version}`;
      const description=document.createElement('p');description.textContent=chain.description||'';
      const actions=document.createElement('div');actions.className='chain-actions';
      const start=button('Starten',()=>openStart(chain));start.disabled=chain.legacy||!state.catalog.runtime_available;
      actions.append(start,button(chain.legacy?'Zuordnen':'Bearbeiten',()=>openEditor(chain)),button('Löschen',async()=>{
        if(!confirm('Kette „'+(chain.title||chain.name)+'“ löschen?'))return;
        setBusy(true);
        try{
          const deleted=await api('/api/marblerun/chains/'+chain.id+'?version='+chain.version,{method:'DELETE'});
          if(deleted.deleted!==true||deleted.chain_id!==chain.id)throw new Error('Löschung nicht bestätigt; Katalog neu prüfen.');
          await load();
        }catch(error){notify('chain-status',error.message,true);}finally{setBusy(false);}
      }));
      card.append(title,note);
      if(chain.description)card.append(description);
      card.append(actions);
      $('chains-grid').append(card);
    }
    if(!state.catalog.chains.length)showPlaceholder('chains-grid','Noch keine Agentenkette gespeichert.','empty');
    $('chain-runs').replaceChildren();
    for(const run of state.catalog.runs){
      const card=document.createElement('article');card.className='chain-card';card.dataset.runId=run.run_id;
      const h=document.createElement('h3');h.textContent=phaseLabel(run)+' · '+run.cursor+'/'+run.step_count;
      const note=document.createElement('p');note.className='chain-note';note.textContent='Lauf '+run.run_id+' · '+(selectedChain(run.chain_id)?.title||'Kette #'+run.chain_id);
      card.append(h,note);
      if(run.stop_requested){const p=document.createElement('p');p.textContent='Stop wurde dauerhaft angefordert.';card.append(p);}
      if(run.reason){const p=document.createElement('p');p.textContent=run.reason;card.append(p);}
      for(const step of run.steps){const p=document.createElement('p');p.className='chain-note';const link=document.createElement('a');link.href='/tasks?task='+step.task_id;link.textContent='Task #'+step.task_id;p.append('Schritt '+(step.cursor+1)+' · ',link);card.append(p);}
      if(run.completed.length){const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Fachliche Ergebnisse';details.append(summary);for(const result of run.completed){const pre=document.createElement('pre');pre.textContent=result.output;details.append(pre);}card.append(details);}
      if(!['complete','failed','stopped'].includes(run.phase)){
        const stop=button(run.stop_requested?'Stopstatus prüfen':'Stop',async()=>{
          setBusy(true);
          try{await api('/api/marblerun/runs/'+run.run_id+'/stop',{method:'POST',body:'{}'});await load();}
          catch(error){notify('chain-status',error.message,true);}finally{setBusy(false);}
        });stop.disabled=run.runtime_verified!==true;card.append(stop);
      }
      $('chain-runs').append(card);
    }
    if(!state.catalog.runs.length)showPlaceholder('chain-runs','Noch keine Kettenläufe.','empty');
  }
  function openEditor(chain=null){
    if(state.busy||!state.catalog)return;
    state.edit=chain;state.steps=(chain?.steps||[]).map(s=>typeof s==='object'?{label:s.label||s.name||s.id||'Schritt',agent_slot:s.agent_slot||'',skill_ids:s.skill_ids||[],instructions:s.instructions||''}:{label:String(s),agent_slot:'',skill_ids:[],instructions:''});
    $('chain-editor-title').textContent=chain?'Kette bearbeiten · Version '+chain.version:'Neue Kette';
    $('chain-name').value=chain?.name||'';$('chain-title').value=chain?.title||'';$('chain-description').value=chain?.description||'';
    $('chain-mode').value=chain?.mode==='skills'?'skills':'agents';
    $('chain-palette-search').value='';
    $('chain-agent').replaceChildren(option('','Agent auswählen'),...state.catalog.agents.map(a=>option(a.id,agentText(a))));$('chain-agent').value=chain?.agent_slot||'';
    notify('chain-editor-status',chain?.legacy?'Ordne jedem bestehenden Schritt einen ausführenden Agenten oder Skill zu.':'');
    renderEditor();$('chain-editor').showModal();
  }
  function renderEditor(){
    const skillMode=$('chain-mode').value==='skills';$('chain-agent-field').hidden=!skillMode;
    $('chain-palette').replaceChildren();
    const search=$('chain-palette-search').value.toLocaleLowerCase('de');
    const palette=(skillMode?state.catalog.skills:state.catalog.agents).filter(item=>(item.name+' '+item.id).toLocaleLowerCase('de').includes(search)).slice(0,24);
    if(!palette.length){
      const empty=document.createElement('p');
      empty.className='chain-note';
      empty.textContent=skillMode?'Keine passenden Skills gefunden.':'Keine passenden Agenten gefunden.';
      $('chain-palette').append(empty);
    }
    for(const item of palette){
      const b=button(item.name,()=>addFromPalette(item.id));b.classList.add('chain-button');b.draggable=true;
      b.addEventListener('dragstart',event=>event.dataTransfer.setData('application/bach-sequence-step',JSON.stringify({mode:$('chain-mode').value,id:item.id})));
      $('chain-palette').append(b);
    }
    $('pipeline-canvas').innerHTML=flowNodes(state.steps);$('chain-steps').replaceChildren();
    state.steps.forEach((step,index)=>{
      const card=document.createElement('div');card.className='chain-step';
      const head=document.createElement('div');head.className='chain-step-heading';const title=document.createElement('strong');title.textContent='Schritt '+(index+1);
      const controls=document.createElement('div');controls.className='chain-step-controls';
      title.tabIndex=-1;
      function reorder(delta,direction){
        state.steps=moveStep(state.steps,index,delta);
        renderEditor();
        const moved=$('chain-steps').children[index+delta];
        const control=moved?.querySelector('[data-move="'+direction+'"]:not(:disabled)');
        (control||moved?.querySelector('strong'))?.focus();
      }
      const up=button('↑',()=>reorder(-1,'up'));up.disabled=index===0;up.dataset.move='up';up.setAttribute('aria-label','Schritt nach oben verschieben');
      const down=button('↓',()=>reorder(1,'down'));down.disabled=index===state.steps.length-1;down.dataset.move='down';down.setAttribute('aria-label','Schritt nach unten verschieben');
      controls.append(up,down,button('Entfernen',()=>{state.steps.splice(index,1);renderEditor();}));head.append(title,controls);card.append(head);
      function field(label,input){const l=document.createElement('label');l.textContent=label;l.append(input);card.append(l);}
      const label=document.createElement('input');label.required=true;label.maxLength=120;label.value=step.label;label.addEventListener('input',()=>{step.label=label.value;$('pipeline-canvas').innerHTML=flowNodes(state.steps);});field('Bezeichnung',label);
      const select=document.createElement('select');select.required=true;select.append(option('',skillMode?'Skill auswählen':'Agent auswählen'));
      for(const item of skillMode?state.catalog.skills:state.catalog.agents)select.append(option(item.id,skillMode?item.name:agentText(item)));
      select.value=skillMode?(step.skill_ids[0]||''):step.agent_slot;
      select.addEventListener('change',()=>{if(skillMode)step.skill_ids=select.value?[select.value]:[];else step.agent_slot=select.value;});field(skillMode?'Skill':'Ausführender Agent',select);
      const instructions=document.createElement('textarea');instructions.rows=2;instructions.maxLength=12000;instructions.value=step.instructions;instructions.addEventListener('input',()=>step.instructions=instructions.value);field('Schrittanweisung',instructions);
      $('chain-steps').append(card);
    });
  }
  function addFromPalette(id){
    if(state.steps.length>=32){notify('chain-editor-status','Höchstens 32 Schritte.',true);return;}
    const skillMode=$('chain-mode').value==='skills',item=(skillMode?state.catalog.skills:state.catalog.agents).find(x=>x.id===id);
    if(!item)return;
    state.steps.push({label:item.name,agent_slot:skillMode?'':item.id,skill_ids:skillMode?[item.id]:[],instructions:''});renderEditor();
  }
  function openStart(chain){
    if(state.busy||!state.catalog||chain.legacy||!state.catalog.runtime_available)return;
    if(state.pendingStart&&state.start.id!==chain.id){notify('chain-status','Prüfe zuerst den nicht bestätigten Start der bisherigen Kette.',true);return;}
    if(!state.pendingStart){
      try{state.startSnapshot=startPreview(chain,state.catalog);}catch(error){notify('chain-status',error.message,true);return;}
      state.start=state.startSnapshot.chain;chain=state.start;state.startRequest=null;state.startRejectionStatus=null;
    }else chain=state.start;
    $('chain-start-title').textContent='„'+(chain.title||chain.name)+'“ starten';
    const models=state.startSnapshot.models;$('chain-start-summary').textContent=models.map((a,i)=>`${i+1}. ${agentText(a)}`).join(' → ');
    $('chain-start-preview').innerHTML=flowNodes(chain.steps);$('chain-input').value=state.startRequest?.input||'';$('chain-input').disabled=state.pendingStart;
    $('chain-start-submit').disabled=false;$('chain-start-check').hidden=!state.pendingStart;notify('chain-start-status',state.pendingStart?'Wiederholung prüft denselben Auftrag mit derselben Startkennung.':'');$('chain-start-dialog').showModal();
  }
  $('chain-form').addEventListener('submit',async event=>{
    event.preventDefault();if(state.busy||!$('chain-form').reportValidity())return;
    const data={name:$('chain-name').value,title:$('chain-title').value,description:$('chain-description').value,mode:$('chain-mode').value,agent_slot:$('chain-agent').value,steps:state.steps};
    if(!data.steps.length||(data.mode==='skills'&&!data.agent_slot)){notify('chain-editor-status','Wähle einen Agenten und mindestens einen Schritt.',true);return;}
    setBusy(true);
    try{
      const saved=await api('/api/marblerun/chains'+(state.edit?'/'+state.edit.id:''),{method:state.edit?'PUT':'POST',body:JSON.stringify(state.edit?{version:state.edit.version,definition:data}:data)});
      if(saved.ok!==true||!saved.chain||saved.chain.name!==data.name||!Number.isSafeInteger(saved.chain.id)||
         saved.chain.version!==(state.edit?state.edit.version+1:1))throw new Error('Gespeicherte Kettenversion nicht bestätigt; Katalog neu prüfen.');
      $('chain-editor').close();await load();
    }catch(error){notify('chain-editor-status',error.message,true);}finally{setBusy(false);}
  });
  $('chain-start-form').addEventListener('submit',async event=>{
    event.preventDefault();if(state.busy||!state.catalog||!state.start||!$('chain-start-form').reportValidity())return;
    state.startRequest??={request_id:crypto.randomUUID().replaceAll('-',''),version:state.startSnapshot.version,configuration_version:state.startSnapshot.configuration_version,expected_service_instance:state.startSnapshot.expected_service_instance,input:$('chain-input').value};
    state.pendingStart=true;setBusy(true);
    try{
      const data=await api('/api/marblerun/chains/'+state.start.id+'/run',{method:'POST',body:JSON.stringify(state.startRequest)});
      if(data.accepted!==true||data.run?.run_id!==state.startRequest.request_id||data.run?.chain_id!==state.start.id||
         data.run?.service_instance!==state.startRequest.expected_service_instance)throw new Error('Startkennung nicht bestätigt');
      state.pendingStart=false;$('chain-start-dialog').close();await load();
     }catch(error){
      state.startRejectionStatus=[400,404,409].includes(error.status)?error.status:null;
      $('chain-start-check').hidden=false;
      notify('chain-start-status',error.message+' Prüfe denselben Auftrag mit derselben Startkennung oder kläre die Ablehnung.',true);
    }
    finally{setBusy(false);}

  });
  $('chain-start-check').addEventListener('click',async()=>{
    if(state.busy||!state.pendingStart||!state.startRequest)return;
    const request=state.startRequest,chainId=state.start.id,oldInput=request.input;let reopen=null;
    setBusy(true);
    try{
      const catalog=validateCatalog(await api('/api/marblerun/catalog'));
      let observed=null,missing=false;
      try{observed=await api('/api/marblerun/runs/'+request.request_id);}catch(error){if(error.status===404)missing=true;else throw error;}
      if(observed?.ok===true&&observed.run?.run_id===request.request_id&&observed.run?.chain_id===chainId&&
        observed.run?.service_instance===request.expected_service_instance){
        state.pendingStart=false;state.catalog=catalog;$('chain-start-dialog').close();render();
        notify('chain-status','Der ursprüngliche Lauf ist bestätigt; seinen tatsächlichen Status zeigt die Laufkarte.');
      }else if(missing&&[400,404,409].includes(state.startRejectionStatus)&&catalog.service_instance===request.expected_service_instance&&
        !catalog.runs.some(run=>run.run_id===request.request_id)){
        state.pendingStart=false;state.startRequest=null;state.catalog=catalog;render();
        reopen=selectedChain(chainId)||null;
        if(!reopen){$('chain-start-dialog').close();notify('chain-status','Der abgewiesene Start hat keinen Lauf angelegt. Die Kette ist inzwischen nicht mehr vorhanden.',true);}
      }else notify('chain-start-status','Zulassung bleibt ungeklärt. Auftrag und Startkennung bleiben gebunden; es wird kein neuer Start erzeugt.',true);
    }catch(error){notify('chain-start-status','Klärung nicht bestätigt: '+error.message,true);}
    finally{setBusy(false);$('chain-start-check').hidden=!state.pendingStart;}
    if(reopen){openStart(reopen);$('chain-input').value=oldInput;notify('chain-start-status','Ablehnung und fehlender Lauf sind bestätigt. Prüfe die aktuelle Modellvorschau, korrigiere den Auftrag und bestätige den Start erneut.');}
  });
  $('chain-mode').addEventListener('change',renderEditor);$('chain-add-step').addEventListener('click',()=>{if(state.steps.length<32){state.steps.push({label:'Neuer Schritt',agent_slot:'',skill_ids:[],instructions:''});renderEditor();}});
  $('chain-palette-search').addEventListener('input',renderEditor);
  $('pipeline-canvas').addEventListener('dragover',event=>{event.preventDefault();$('pipeline-canvas').classList.add('drag-over');});
  $('pipeline-canvas').addEventListener('dragleave',()=>$('pipeline-canvas').classList.remove('drag-over'));
  $('pipeline-canvas').addEventListener('drop',event=>{event.preventDefault();$('pipeline-canvas').classList.remove('drag-over');try{const item=JSON.parse(event.dataTransfer.getData('application/bach-sequence-step'));if(item.mode===$('chain-mode').value)addFromPalette(item.id);}catch{notify('chain-editor-status','Schritt nicht erkannt.',true);}});
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{if(!state.busy)$(b.dataset.close).close();}));
  for(const dialog of [$('chain-editor'),$('chain-start-dialog')])dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();});
  $('chain-new').addEventListener('click',()=>openEditor());$('chain-refresh').addEventListener('click',()=>{if(!state.busy)load();});load();
  setInterval(()=>{if(!document.hidden&&!state.busy&&!$('chain-editor').open&&!$('chain-start-dialog').open)load();},5000);
}
