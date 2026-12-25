import {loadSessionPage,loadSession,loadTaskPage,loadMemoryNotes,historyView} from '../lib/agent-history.mjs';
import {loadReturnTimeline,sessionReturnMarker} from '../lib/task-returns.mjs';
import {getWorkspace} from '../lib/workspace-host.mjs';
import {writeCopy} from '../lib/workspace-copy.mjs';
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text??'');if(cls)n.className=cls;return n;};
const stamp=value=>{const date=new Date(value??'');return Number.isFinite(date.getTime())?date.toLocaleString('de-DE'):'Zeit nicht erfasst';};
// Interface text that follows the chosen language. User content goes through node().
const copy=(tag,text,cls)=>{const n=node(tag,undefined,cls);writeCopy(n,text);return n;};
const day={day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'};
const maybeStamp=value=>{const date=new Date(value??'');return Number.isFinite(date.getTime())?date.toLocaleString('de-DE',day)+' Uhr':'';};
const copyLine=(parts,separator=' · ')=>{const p=node('p',undefined,'text-muted');
  parts.filter(Boolean).forEach((part,index)=>p.append(...(index?[separator]:[]),copy('span',part)));return p;};
const labels={pending:'Offen',in_progress:'In Bearbeitung',done:'Erledigt',blocked:'Blockiert',cancelled:'Abgebrochen',review:'Im Review'};
const eventLabels={lease_acquire:'Aufgabe übernommen',lease_renew:'Lease verlängert',lease_release:'Aufgabe zurückgegeben oder abgeschlossen',
  lease_update:'Taskinhalt aktualisiert',lease_decompose:'Aufgabe zerlegt',field_change:'Feld geändert',status_change:'Status geändert'};
const nativeEventLabels={...eventLabels,lease_renew:'Aufgabe verlängert',lease_update:'Aufgabe aktualisiert'};
function initialize(){
  const root=document.getElementById('native-history');if(!root)return;
  let tab='sessions',sessionOffset=0,taskOffset=0,epoch=0,detailEpoch=0,currentRequest=null;
  let view={native:false,tabs:null,profiles:true,returns:true};
  const profile=document.getElementById('history-profile'),archive=document.getElementById('history-archive'),sourceFilter=document.getElementById('history-source'),problemsOnly=document.getElementById('history-problems'),
    taskInput=document.getElementById('history-task'),taskStatus=document.getElementById('history-task-status'),
    content=document.getElementById('history-content'),status=document.getElementById('history-status'),
    count=document.getElementById('history-count'),prev=document.getElementById('history-prev'),next=document.getElementById('history-next'),
    modal=document.getElementById('history-dialog'),detail=document.getElementById('history-dialog-content');
  const selectedProfile=()=>view.profiles&&profile.value?Number(profile.value):null;
  const tabAllowed=name=>!view.native||view.tabs.includes(name);
  const put=(element,text)=>view.native?writeCopy(element,text):void(element.textContent=text);
  const line=(text,cls)=>view.native?copy('p',text,cls):node('p',text,cls);
  function taskLink(id,title='Aufgabe #'+id){const a=view.native?copy('a',title,'btn btn-secondary btn-sm'):node('a',title,'btn btn-secondary btn-sm');a.href='/tasks?task='+id;return a;}
  function showReturns(worker){
    if(!tabAllowed('returns'))return;
    root.querySelector('[data-history-tab="returns"]').click();
    document.querySelector('#returns-panel [data-return-timeline]').dispatchEvent(new CustomEvent('return-timeline:set',{detail:{worker}}));
  }
  function clearDetail(){detailEpoch++;if(modal.open)modal.close();detail.replaceChildren();}
  modal.querySelector('[data-close]').addEventListener('click',()=>modal.close());
  modal.addEventListener('close',()=>{detailEpoch++;detail.replaceChildren();});
  async function openDialog(row){
    const request=++detailEpoch,agent_id=selectedProfile();
    const includeTools=!view.native&&Boolean(document.getElementById('history-include-tools')?.checked);
    const resumeLink=document.getElementById('history-resume-link');
    if(resumeLink&&!view.native)resumeLink.href='/chat?resume_session='+encodeURIComponent(String(row.id));
    const heading=document.getElementById('history-dialog-title');
    if(row.name)heading.textContent=row.name;else put(heading,view.native?'Gespräch':'Gespeicherter Dialog');
    detail.replaceChildren(line(view.native?'Wird geladen…':'Gespeicherten Ausschnitt laden…'));
    if(!modal.open)modal.showModal();
    try{
      const data=await loadSession(row.id,agent_id,{include_tools:includeTools});
      if(request!==detailEpoch||!modal.open||selectedProfile()!==agent_id)return;
      const meta=view.native?maybeStamp(data.updated_at||data.created_at):stamp(data.updated_at||data.created_at)+' · '+(data.archived?'Archivierter Ausschnitt':'Aktueller gespeicherter Ausschnitt');
      detail.replaceChildren(...(meta?[line(meta,'text-muted')]:[]));
      if(!data.messages.length)detail.append(line(view.native?'Kein Text vorhanden.':'Keine sichtbaren Nachrichten gespeichert.'));
      for(const message of data.messages){
        const card=node('article',undefined,'history-message');card.dataset.role=message.role;
        const title=message.role==='user'?'Nutzer':message.role==='assistant'?'Agent':'Werkzeugergebnis';
        if(view.native){
          const heading=copy('h3',row.source==='worker'&&message.role==='user'?'Aufgabe':message.role==='user'?'Du':title);
          if(message.answer_status==='failed')heading.append(' · ',copy('span','Fehlgeschlagen'));
          card.append(heading,message.content?node('pre',message.content):copy('p','Dieser Lauf ist abgeschlossen, hat aber keinen Text hinterlassen.'));
        }else{
          card.append(node('h3',title+(message.answer_status==='failed'?' · Fehlgeschlagen':'')));
          card.append(node('pre',message.content||'Kein sichtbarer Ausgabetext gespeichert.'));
        }
        for(const id of message.completed_task_ids||[])card.append(taskLink(id,(view.native?'Aufgabe #':'Referenzierte Aufgabe #')+id));
        detail.append(card);
      }
      if(view.native&&data.messages.at(-1)?.role==='user')detail.append(copy('p','Noch kein Ergebnis.','text-muted'));
    }catch(error){if(request===detailEpoch&&modal.open)detail.replaceChildren(line(view.native?'Das konnte nicht geladen werden. Versuche es erneut.':'Dialog nicht verfügbar: '+error.message,'history-error'));}
  }
  function makePager(data,offset){
    prev.disabled=offset===0;next.disabled=!data.has_more;
    const length=data[tab==='sessions'?'sessions':'events'].length;
    put(count,data.total===0?'Keine Einträge':length?(offset+1)+'–'+(offset+length)+' von '+data.total:view.native?'Keine Einträge auf dieser Seite':'Keine Einträge auf dieser Seite · '+data.total+' insgesamt');
  }
  async function refresh(reset=false){
    if(reset){sessionOffset=0;taskOffset=0;}
    if(!tabAllowed(tab))return;
    const request=++epoch;currentRequest?.abort();currentRequest=new AbortController();
    const signal=currentRequest.signal;prev.disabled=true;next.disabled=true;
    put(count,'Wird geprüft…');status.hidden=false;put(status,'Lade Verlauf…');status.dataset.error='false';content.replaceChildren();
    try{
      if(tab==='sessions'){
        const data=await loadSessionPage({offset:sessionOffset,agent_id:selectedProfile(),archive:view.native?'all':archive.value,source:sourceFilter.value,problems:problemsOnly.checked,signal});
        if(request!==epoch)return;
        if(view.native){status.textContent='';status.hidden=true;}
        else status.textContent='Gespeicherte Ausschnitte · regulär höchstens '+data.save_limits.max_messages+' Nachrichten pro Transkript und '+data.save_limits.max_content_chars.toLocaleString('de-DE')+' Zeichen pro Nachricht.';
        if(!data.sessions.length)content.append(line(view.native?'Keine Chats oder Läufe in dieser Auswahl.':'Keine gespeicherten Dialoge in dieser Auswahl.','text-muted'));
        // PB-4: a worker session is a problem when its worker gave tasks back, not only when an answer failed.
        const returns=view.returns&&data.sessions.some(row=>row.source==='worker')?await loadReturnTimeline({hours:24}).then(r=>r.events,()=>[]):[];
        if(request!==epoch)return;
        for(const row of data.sessions){
          const card=node('article',undefined,'history-card');
          card.append(row.name||!view.native?node('h2',row.name||'Gespeicherter Dialog'):copy('h2','Gespräch'));
          card.append(view.native
            ?copyLine([maybeStamp(row.created_at),row.source==='worker'?'Agent':row.stored_message_count===1?'1 Nachricht':row.stored_message_count+' Nachrichten'])
            :node('p',stamp(row.created_at)+' · '+(row.archived?'Archiviert':'Aktuell gespeichert')+' · '+row.stored_message_count+' gespeicherte Nachrichten','text-muted'));
          const marker=view.returns?sessionReturnMarker(row,returns,24):null;
          if(row.failed_count>0||marker){
            const problem=view.native?copy('p','Fehlgeschlagen','history-error'):node('p','Problem: '+[row.failed_count>0?row.failed_count+' fehlgeschlagene Antwort(en)':'',marker?marker.label+' · '+marker.reason.title:''].filter(Boolean).join(' · '),'history-error');
            problem.dataset.sessionProblem=marker?'returns':'failed';
            if(marker){problem.title=marker.reason.hint;const open=node('button','Rückgaben ansehen','btn btn-secondary btn-sm');open.type='button';
              open.addEventListener('click',()=>showReturns(marker.worker));problem.append(' ',open);}
            card.append(problem);
          }
          const button=view.native?copy('button','Öffnen','btn btn-secondary'):node('button','Dialog lesen','btn btn-secondary');button.type='button';button.dataset.snapshotId=String(row.id);
          button.addEventListener('click',()=>openDialog(row));card.append(button);content.append(card);
        }
        makePager(data,sessionOffset);
      }else if(tab==='tasks'){
        const task_id=taskInput.value?Number(taskInput.value):null;
        const data=await loadTaskPage({offset:taskOffset,task_id,status:taskStatus.value||null,signal});
        if(request!==epoch)return;
        put(status,view.native?'Änderungen an Aufgaben. Der Filter nutzt den aktuellen Status.':'Dauerhaft erfasste Aufgabenereignisse. Der Statusfilter verwendet den aktuellen Aufgabenstatus.');
        if(!data.events.length)content.append(line(view.native?'Keine Änderungen in dieser Auswahl.':'Keine Taskereignisse in dieser Auswahl.','text-muted'));
        for(const event of data.events){
          const card=node('article',undefined,'history-card');
          card.append(node('h2',event.title));
          if(view.native){
            card.append(copyLine([maybeStamp(event.changed_at),nativeEventLabels[event.action]||'Aufgabe aktualisiert']));
            if(event.old_status&&event.new_status)card.append(copyLine([labels[event.old_status],labels[event.new_status]],' → '));
            if(labels[event.current_task_status])card.append(copyLine(['Jetzt:',labels[event.current_task_status]],' '));
            card.append(taskLink(event.task_id));content.append(card);continue;
          }
          card.append(node('p',stamp(event.changed_at)+' · '+(eventLabels[event.action]||event.action)+' · '+event.field,'text-muted'));
          if(event.old_status||event.new_status)card.append(node('p',(labels[event.old_status]||'Nicht erfasst')+' → '+(labels[event.new_status]||'Nicht erfasst')));
          card.append(node('p','Aktuell: '+(labels[event.current_task_status]||'Nicht im Register')));
          card.append(taskLink(event.task_id));content.append(card);
        }
        makePager(data,taskOffset);
      }else{
        const notes=await loadMemoryNotes({signal});if(request!==epoch)return;
        const isLessons=tab==='lessons';
        status.textContent=isLessons?'Kuratierte Lessons & Best-Practices aus abgeschlossenen Läufen (GUX-042).':'Erfasste Gedächtniszusammenfassungen. Die gespeicherten Dialoge stehen im Tab Dialoge.';
        count.textContent=notes.length+(isLessons?' Lessons / Notizen':' jüngste Notizen');
        if(!notes.length)content.append(node('p',isLessons?'Keine Lessons oder Best-Practices vorhanden.':'Keine Gedächtniszusammenfassungen vorhanden.','text-muted'));
        for(const note of notes){
          const card=node('article',undefined,'history-card');card.append(node('h2',note.summary||'Ohne Zusammenfassung'));
          card.append(node('p',stamp(note.started_at)+(note.ended_at?' – '+stamp(note.ended_at):''),'text-muted'));content.append(card);
        }
      }
    }catch(error){
      if(request!==epoch||error.name==='AbortError')return;
      status.hidden=false;put(status,view.native?'Der Verlauf konnte nicht geladen werden. Versuche es erneut.':'Verlauf nicht verfügbar: '+error.message);status.dataset.error='true';put(count,'Nicht verfügbar');content.replaceChildren();
    }
  }
  for(const button of root.querySelectorAll('[data-history-tab]'))button.addEventListener('click',()=>{
    const target=button.dataset.historyTab;
    if(!tabAllowed(target))return;
    clearDetail();tab=target;
    for(const b of root.querySelectorAll('[data-history-tab]'))b.setAttribute('aria-pressed',String(b===button));
    const inbox=tab==='inbox',funk=tab==='funk',returnsTab=tab==='returns';
    document.getElementById('history-panel').hidden=inbox||funk||returnsTab;document.getElementById('inbox-panel').hidden=!inbox;
    document.getElementById('returns-panel').hidden=!returnsTab;
    if(returnsTab)document.querySelector('#returns-panel [data-return-timeline]').dispatchEvent(new CustomEvent('return-timeline:set',{detail:{}}));
    const funkPanel=document.getElementById('funk-panel');if(funkPanel)funkPanel.hidden=!funk;
    const url=new URL(location.href);if(inbox)url.searchParams.set('tab','inbox');else if(funk)url.searchParams.set('tab','funk');else if(returnsTab)url.searchParams.set('tab','returns');else url.searchParams.delete('tab');history.replaceState(null,'',url);
    document.getElementById('history-session-filters').hidden=tab!=='sessions';
    document.getElementById('history-task-filters').hidden=tab!=='tasks';
    document.getElementById('history-pager').hidden=tab==='notes'||tab==='lessons';
    if(inbox)document.dispatchEvent(new CustomEvent('bach:inbox-show'));else if(!funk&&!returnsTab)refresh();
  });
  for(const input of [profile,archive,sourceFilter,problemsOnly,taskStatus])input.addEventListener('change',()=>{clearDetail();refresh(true);});
  document.getElementById('history-task-form').addEventListener('submit',event=>{event.preventDefault();if(taskInput.checkValidity())refresh(true);});
  document.getElementById('history-refresh').addEventListener('click',()=>{if(!tabAllowed(tab))return;if(tab==='inbox')document.dispatchEvent(new CustomEvent('bach:inbox-refresh'));else if(tab==='returns')document.querySelector('#returns-panel [data-rt-refresh]').click();else if(tab!=='funk')refresh();});
  prev.addEventListener('click',()=>{if(tab==='sessions')sessionOffset=Math.max(0,sessionOffset-25);else taskOffset=Math.max(0,taskOffset-25);refresh();});
  next.addEventListener('click',()=>{if(tab==='sessions')sessionOffset+=25;else taskOffset+=25;refresh();});
  async function start(){
    const workspace=await getWorkspace();
    view=historyView(workspace.host,workspace.capabilities);
    if(view.native){
      for(const button of root.querySelectorAll('[data-history-tab]'))button.hidden=!view.tabs.includes(button.dataset.historyTab);
      sourceFilter.replaceChildren(...[['Alles','all'],['Meine Chats','user'],['Agenten','worker']].map(([label,value])=>{const option=copy('option',label);option.value=value;return option;}));
      sourceFilter.value='all';
      if(document.title.includes(' | '))document.title='Verlauf | '+document.title.split(' | ').slice(1).join(' | ');
      else document.title='Verlauf';
    }
    if(view.profiles){
      try{
        const response=await fetch('/api/agents',{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);
        const data=await response.json();if(!Array.isArray(data.agents))throw new Error('Profilantwort ungültig');
        for(const item of data.agents){
          if(item.profile_chat_ready===true&&Number.isSafeInteger(item.id)&&item.id>0)
            profile.append(new Option(item.display_name||item.name||'Profil #'+item.id,String(item.id)));
        }
        const params=new URLSearchParams(location.search),selected=Number(params.get('profile'));
        if(selected>0&&Array.from(profile.options).some(o=>o.value===String(selected)))profile.value=String(selected);
      }catch{document.getElementById('history-profile-state').textContent='Profilauswahl derzeit nicht verfügbar.';}
    }
    const params=new URLSearchParams(location.search),task=Number(params.get('task')),wanted=params.get('tab');
    if(view.native&&!view.tabs.length){
      put(status,'Kein Verlauf verfügbar.');put(count,'Nicht verfügbar');
      document.getElementById('history-session-filters').hidden=true;
      document.getElementById('history-pager').hidden=true;
      return;
    }
    if(Number.isSafeInteger(task)&&task>0&&task<=2147483647&&tabAllowed('tasks')){taskInput.value=String(task);root.querySelector('[data-history-tab="tasks"]').click();}
    else if(wanted&&tabAllowed(wanted)&&['inbox','returns','funk'].includes(wanted))root.querySelector('[data-history-tab="'+wanted+'"]')?.click();
    else if(view.native&&view.tabs[0]!==tab)root.querySelector('[data-history-tab="'+view.tabs[0]+'"]').click();
    else{
      if(view.native&&wanted){const url=new URL(location.href);url.searchParams.delete('tab');history.replaceState(null,'',url);}
      await refresh();
    }
  }
  start();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});else initialize();
