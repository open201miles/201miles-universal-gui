import {domainWorkbenchRoute} from './domain-routes.mjs';
import {createIconElement} from './icons.mjs';
const ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
export function validatePins(data){
  if(data?.schema!=='bach.domain-pins.v1'||!/^[a-f0-9]{64}$/.test(data.version||'')||
     typeof data.persisted!=='boolean'||!Array.isArray(data.pins)||data.pins.length>256||data.total!==data.pins.length)
    throw new Error('Pinstand nicht bestätigt. Backendadapter prüfen.');
  const seen=new Set();
  for(const pin of data.pins){
    if(!pin||typeof pin.id!=='string'||!ID.test(pin.id)||seen.has(pin.id)||typeof pin.name!=='string'||
       !pin.name||pin.name.length>120||typeof pin.icon!=='string'||pin.icon.length>80)
      throw new Error('Pinliste enthält unbestätigte Einträge.');
    seen.add(pin.id);
  }
  return data;
}
export function pinReadbackMatches(data,id,pinned){
  validatePins(data);
  if(typeof id!=='string'||!ID.test(id)||typeof pinned!=='boolean')throw new Error('Ungültige Pinprüfung.');
  return data.pins.some(pin=>pin.id===id)===pinned;
}
export function pinMenuRoute(pin){
  if(!pin||typeof pin.id!=='string'||!ID.test(pin.id))throw new Error('Ungültige Domain-ID');
  return domainWorkbenchRoute(pin.workbench_url)||'/domains?domain='+encodeURIComponent(pin.id);
}
export function validatePinAck(data,id,pinned){
  validatePins(data);
  if(data.success!==true||data.id!==id||data.pinned!==pinned||data.persisted!==true||
     data.pins.some(p=>p.id===id)!==pinned)throw new Error('Speichern nicht bestätigt. Aktuellen Pinstand neu prüfen.');
  return data;
}
let current=null,loading=null,epoch=0,busy=false;
const listeners=new Set();
const notify=()=>listeners.forEach(fn=>fn(current,busy));
export function subscribePins(callback){listeners.add(callback);callback(current,busy);return()=>listeners.delete(callback);}
async function request(url,options={}){
  const response=await fetch(url,{cache:'no-store',...options,headers:{'Content-Type':'application/json',...options.headers}});
  let data;try{data=await response.json();}catch{throw new Error('Pinantwort nicht lesbar; bitte aktualisieren.');}
  if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail+' (HTTP '+response.status+')':'Pinanfrage nicht bestätigt (HTTP '+response.status+')');
  return data;
}
export async function loadDomainPins(){
  if(loading)return loading;
  const initial=epoch;
  loading=(async()=>{
    try{
      const data=validatePins(await request('/api/domains/pins'));
      if(initial===epoch){current=data;notify();}
      if(!current)throw new Error('Pinstand wird neu geprüft.');
      return current;
    }catch(error){if(initial===epoch){current=null;notify();}throw error;}
    finally{loading=null;}
  })();
  return loading;
}
export async function setDomainPin(id,pinned){
  if(busy)throw new Error('Eine Pinänderung wird bereits geprüft.');
  if(!current)throw new Error('Aktuellen Pinstand zuerst laden.');
  if(typeof id!=='string'||!ID.test(id)||typeof pinned!=='boolean')throw new Error('Ungültige Pinänderung.');
  const version=current.version;busy=true;epoch++;notify();
  try{
    const data=validatePinAck(await request('/api/domains/'+encodeURIComponent(id)+'/pin',
      {method:'POST',body:JSON.stringify({pinned,version})}),id,pinned);
    current=data;notify();return data;
  }catch(error){current=null;notify();throw error;}
  finally{busy=false;notify();}
}
// domain key -> Tabler icon name (icons.mjs)
const DOMAIN_ICONS={wrench:'tool',coins:'coins',stethoscope:'stethoscope',mask:'spy',scale:'scale',film:'movie',puzzle:'puzzle',heart:'heart',calendar:'calendar',users:'users',lock:'lock',brain:'brain',world:'world',package:'package',clipboard:'clipboard','file-text':'file-text'};
// Pure lookup (testable without a DOM): domain id or page glyph key -> Tabler icon name.
export function domainIconName(id){
  const pid=(id||'').toLowerCase();
  let key='puzzle';
  if(Object.hasOwn(DOMAIN_ICONS,pid))key=pid;
  else if(pid.includes('ati')||pid.includes('dev'))key='wrench';
  else if(pid.includes('steuer')||pid.includes('finan'))key='coins';
  else if(pid.includes('foerder')||pid.includes('therap'))key='stethoscope';
  else if(pid.includes('gesund')||pid.includes('health'))key='heart';
  else if(pid.includes('anonym')||pid.includes('privacy'))key='mask';
  else if(pid.includes('law')||pid.includes('recht'))key='scale';
  else if(pid.includes('clip')||pid.includes('media')||pid.includes('video'))key='film';
  else if(pid.includes('routine')||pid.includes('kalend'))key='calendar';
  else if(pid.includes('kontakt')||pid.includes('bezieh'))key='users';
  return DOMAIN_ICONS[key]||DOMAIN_ICONS.puzzle;
}
export function createDomainIconElement(id,emoji,size=16){
  const wrap=document.createElement('span');
  const lineSpan=document.createElement('span');lineSpan.className='icon-glyph icon-glyph-line';lineSpan.setAttribute('aria-hidden','true');
  const svg=createIconElement(document,domainIconName(id),{size});
  if(svg)lineSpan.append(svg);
  const emojiSpan=document.createElement('span');emojiSpan.className='icon-glyph icon-glyph-emoji';emojiSpan.setAttribute('aria-hidden','true');emojiSpan.textContent=emoji||'🧩';
  wrap.append(lineSpan,emojiSpan);
  return wrap;
}
// emoji in page headers/tabs -> key understood by domainIconName()
export const PAGE_GLYPH_ICONS=[
  ['👤','users'],['📅','calendar'],['💰','coins'],['🏥','heart'],
  ['👥','users'],['🧠','brain'],['🌐','world'],['🌱','heart'],
  ['📋','clipboard'],['🔒','lock'],['📜','file-text'],['📦','package']
];
export function enhancePageIconGlyphs(){
  if(typeof document==='undefined')return;
  const map=PAGE_GLYPH_ICONS;
  for(const el of document.querySelectorAll('.page-header h1, .tab-btn, .card-icon')){
    if(el.querySelector('.icon-glyph'))continue;
    const first=el.firstChild;
    if(!first||first.nodeType!==3)continue;
    const txt=first.nodeValue||'';
    for(const [em,key] of map){
      if(txt.trimStart().startsWith(em)){
        const rest=txt.replace(em,'');
        first.nodeValue=rest;
        const g=createDomainIconElement(key,em,el.tagName==='H1'?22:16);
        el.insertBefore(g,first);
        break;
      }
    }
  }
}
export function initializeDomainMenu(){
  try{enhancePageIconGlyphs();}catch{}

  const root=document.getElementById('domain-pins-menu');if(!root)return;
  subscribePins((snapshot)=>{
    root.replaceChildren();
    if(!snapshot){
      const p=document.createElement('span');p.className='dropdown-item';
      p.textContent='Pins noch nicht bestätigt';p.setAttribute('role','status');root.append(p);return;
    }
    if(!snapshot.pins.length){const p=document.createElement('span');p.className='dropdown-item';p.textContent='Keine Domänen angepinnt';root.append(p);}
    for(const pin of snapshot.pins){
      const a=document.createElement('a');a.className='dropdown-item';a.href=pinMenuRoute(pin);a.dataset.domainPin=pin.id;
      const icon=document.createElement('span');icon.className='dropdown-item-icon';
      icon.append(createDomainIconElement(pin.id,pin.icon,16));
      const body=document.createElement('span');body.className='dropdown-item-text';
      const title=document.createElement('span');title.className='dropdown-item-title';title.textContent=pin.name;
      const desc=document.createElement('span');desc.className='dropdown-item-desc';
      desc.textContent=domainWorkbenchRoute(pin.workbench_url)?'Fachseite':'Domänenübersicht';
      body.append(title,desc);a.append(icon,body);root.append(a);
    }
  });
  loadDomainPins().catch(()=>{});
  setInterval(()=>{if(!document.hidden&&!busy)loadDomainPins().catch(()=>{});},30000);
}
