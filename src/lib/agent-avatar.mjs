import {workspaceCopy} from './workspace-copy.mjs';

export const ATLAS_PRESETS = [
  {id:'preset:companion',name:'Begleiter',x:0,y:0},
  {id:'preset:guardian',name:'Hintergrund',x:1,y:0},
  {id:'preset:connector',name:'Verbindung',x:2,y:0},
  {id:'preset:coordinator',name:'Koordination',x:0,y:1},
  {id:'preset:engineer',name:'Entwicklung',x:1,y:1},
  {id:'preset:researcher',name:'Recherche',x:2,y:1},
];
export const GEMINI_AVATAR_PRESETS = [
  {
    "id": "preset:gemini-claude-friendly",
    "name": "Claude · Begleiter"
  },
  {
    "id": "preset:gemini-claude-neon",
    "name": "Claude · Neon"
  },
  {
    "id": "preset:gemini-claude-opus",
    "name": "Claude · Opus"
  },
  {
    "id": "preset:gemini-copilot",
    "name": "Copilot"
  },
  {
    "id": "preset:gemini-gemini",
    "name": "Gemini · Sternenlicht"
  },
  {
    "id": "preset:gemini-gemini-umbruch",
    "name": "Gemini · Um:bruch"
  },
  {
    "id": "preset:gemini-buddha-chat",
    "name": "Buddha · Gespräch"
  },
  {
    "id": "preset:gemini-always-on",
    "name": "Always-On · Hintergrund"
  },
  {
    "id": "preset:gemini-operator",
    "name": "Operator"
  },
  {
    "id": "preset:gemini-ticket-master",
    "name": "Ticket-Master"
  },
  {
    "id": "preset:gemini-maintenance",
    "name": "Wartung"
  },
  {
    "id": "preset:gemini-system-auditor",
    "name": "System-Auditor"
  },
  {
    "id": "preset:gemini-law-checker",
    "name": "Rechtsprüfung"
  },
  {
    "id": "preset:gemini-researcher",
    "name": "Recherche · Gemini"
  },
  {
    "id": "preset:gemini-connector-a",
    "name": "Connector · Türkis"
  },
  {
    "id": "preset:gemini-connector-b",
    "name": "Connector · Blau"
  },
  {
    "id": "preset:gemini-maintainer",
    "name": "Maintainer"
  },
  {
    "id": "preset:gemini-task-solver",
    "name": "Task-Solver"
  },
  {
    "id": "preset:gemini-task-writer",
    "name": "Task-Writer"
  }
];
// These choices use the existing image-upload storage contract.
export const PORTABLE_AVATAR_PRESETS = [
{
    "id": "preset:comic-01-ati-technik",
    "name": "ATI · Comic"
  },
  {
    "id": "preset:comic-02-bueroassistenz",
    "name": "Büro · Comic"
  },
  {
    "id": "preset:comic-03-finanzassistenz",
    "name": "Finanzen · Comic"
  },
  {
    "id": "preset:comic-04-gesundheitsassistenz",
    "name": "Gesundheit · Comic"
  },
  {
    "id": "preset:comic-05-persoenliche-assistenz",
    "name": "Persönliche Assistenz · Comic"
  },
  {
    "id": "preset:comic-06-medienproduktion",
    "name": "Medienproduktion · Comic"
  },
  {
    "id": "preset:comic-07-forschung",
    "name": "Forschung · Comic"
  },
  {
    "id": "preset:comic-08-reflexion",
    "name": "Reflexion · Comic"
  },
  {
    "id": "preset:comic-09-versicherungen",
    "name": "Versicherungen · Comic"
  },
  {
    "id": "preset:comic-10-bewerbungen",
    "name": "Bewerbungen · Comic"
  },
  {
    "id": "preset:gemini-role-01-ati-developer",
    "name": "ATI · Gemini"
  },
  {
    "id": "preset:gemini-role-02-buero-office-assistant",
    "name": "Büro · Gemini"
  },
  {
    "id": "preset:gemini-role-03-finanz-finance-assistant",
    "name": "Finanzen · Gemini"
  },
  {
    "id": "preset:gemini-role-04-gesundheit-health-assistant",
    "name": "Gesundheit · Gemini"
  },
  {
    "id": "preset:gemini-role-05-persoenlich-personal-assistant",
    "name": "Persönliche Assistenz · Gemini"
  },
  {
    "id": "preset:gemini-role-06-produktion-media-producer",
    "name": "Medienproduktion · Gemini"
  },
  {
    "id": "preset:gemini-role-07-versicherung-protection-agent",
    "name": "Versicherungen · Gemini"
  },
  {
    "id": "preset:gemini-role-08-research-science-analyst",
    "name": "Forschung · Gemini"
  },
  {
    "id": "preset:gemini-role-09-test-qa-inspector",
    "name": "Test & QA · Gemini"
  },
  {
    "id": "preset:gemini-role-10-ocean-system-navigator",
    "name": "mile201 · Systemnavigation · Gemini"
  },
  {
    "id": "preset:robot-01-raupen-tueftler",
    "name": "Roboter · Raupen-Tüftler"
  },
  {
    "id": "preset:robot-02-schwebende-perle",
    "name": "Roboter · Schwebende Perle"
  },
  {
    "id": "preset:robot-03-kupfer-spinne",
    "name": "Roboter · Kupfer-Spinne"
  },
  {
    "id": "preset:robot-04-mint-gaertner",
    "name": "Roboter · Mint-Gärtner"
  },
  {
    "id": "preset:robot-05-roter-kugelbot",
    "name": "Roboter · Roter Kugelbot"
  },
  {
    "id": "preset:robot-06-lila-astronom",
    "name": "Roboter · Lila Astronom"
  },
  {
    "id": "preset:robot-07-teekessel-archivar",
    "name": "Roboter · Teekessel-Archivar"
  },
  {
    "id": "preset:robot-08-blauer-krabbenbot",
    "name": "Roboter · Blauer Krabbenbot"
  },
  {
    "id": "preset:robot-09-rosa-stoffbot",
    "name": "Roboter · Rosa Stoffbot"
  },
  {
    "id": "preset:robot-10-gruener-froschbot",
    "name": "Roboter · Grüner Froschbot"
  },
  {
    "id": "preset:fantasy-01-tuerkis-wolkenriese",
    "name": "Monster · Türkiser Wolkenriese"
  },
  {
    "id": "preset:fantasy-02-korall-gestaltwandler",
    "name": "Monster · Korall-Gestaltwandler"
  },
  {
    "id": "preset:fantasy-03-lila-traumsammler",
    "name": "Monster · Lila Traumsammler"
  },
  {
    "id": "preset:fantasy-04-orange-feuerfreund",
    "name": "Monster · Oranger Feuerfreund"
  },
  {
    "id": "preset:fantasy-05-mint-pflanzenhueter",
    "name": "Monster · Mint-Pflanzenhüter"
  },
  {
    "id": "preset:fantasy-06-blau-eiszauber",
    "name": "Monster · Blauer Eiszauber"
  },
  {
    "id": "preset:fantasy-07-gelb-lichtfunke",
    "name": "Monster · Gelber Lichtfunke"
  },
  {
    "id": "preset:fantasy-08-indigo-teleporter",
    "name": "Monster · Indigo-Teleporter"
  },
  {
    "id": "preset:fantasy-09-pfirsich-klangkuenstler",
    "name": "Monster · Pfirsich-Klangkünstler"
  },
  {
    "id": "preset:fantasy-10-rosa-sternenschweber",
    "name": "Monster · Rosa Sternenschweber"
  },
  {
    "id": "preset:fantasy-11-slime-smaragd",
    "name": "Slime · Smaragd"
  },
  {
    "id": "preset:fantasy-12-slime-himmelblau",
    "name": "Slime · Himmelblau"
  },
  {
    "id": "preset:fantasy-13-slime-rosa",
    "name": "Slime · Rosa"
  },
  {
    "id": "preset:fantasy-14-slime-goldgelb",
    "name": "Slime · Goldgelb"
  },
  {
    "id": "preset:fantasy-15-slime-violett",
    "name": "Slime · Violett"
  }

];
export const AVATAR_PRESETS = [...ATLAS_PRESETS,...GEMINI_AVATAR_PRESETS,...PORTABLE_AVATAR_PRESETS];
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;
const ASSET_URL_RE = /^\/_astro\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.(png|jpg|jpeg|webp)$/;
const MAX_DATA_URL_LENGTH = 240000;
const PICKER_PAGE_SIZE = 18;
const selectedDataUrls = new Map();
let injectedAssetCatalog = null;
let assetCatalogPromise = null;
let avatarObserver = null;
const avatarPickerDisposers = new WeakMap();

export function setAvatarAssetCatalog(catalog) {
  if (!catalog || typeof catalog !== 'object') throw new TypeError('Avatar-Katalog nicht verfügbar.');
  for (const [id, item] of Object.entries(catalog)) {
    if (!/^preset:[a-z0-9-]+$/.test(id) || !item || !ASSET_URL_RE.test(item.thumbnail) ||
        !ASSET_URL_RE.test(item.large) || (item.dataLoader != null && typeof item.dataLoader !== 'function') ||
        (item.sha256 != null && !/^[0-9a-f]{64}$/.test(item.sha256)) ||
        (item.legacySha256 != null && !/^[0-9a-f]{64}$/.test(item.legacySha256))) {
      throw new Error('Porträtquelle nicht verfügbar.');
    }
  }
  injectedAssetCatalog = Object.freeze({...catalog});
  assetCatalogPromise = Promise.resolve(injectedAssetCatalog);
}

function loadAvatarAssetCatalog() {
  if (injectedAssetCatalog) return Promise.resolve(injectedAssetCatalog);
  if (!assetCatalogPromise) {
    assetCatalogPromise = import('./agent-avatar-catalog.mjs').then(({AVATAR_ASSET_CATALOG}) => AVATAR_ASSET_CATALOG);
  }
  return assetCatalogPromise;
}

function observerForAvatars() {
  if (typeof IntersectionObserver !== 'function') return null;
  if (!avatarObserver) {
    avatarObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        avatarObserver.unobserve(entry.target);
        const {avatarPreset, avatarAtlas, avatarVariant} = entry.target.dataset;
        hydrateAvatar(entry.target, avatarPreset, avatarAtlas, avatarVariant).catch(() => {});
      }
    }, {rootMargin: '128px'});
  }
  return avatarObserver;
}

function hydrateAvatar(element, id, atlasUrl, variant='thumbnail') {
  return loadAvatarAssetCatalog().then((catalog) => {
    if (element.isConnected === false) return;
    const asset = catalog[id];
    const url = asset?.[variant] || asset?.thumbnail;
    if (!ASSET_URL_RE.test(url || '')) throw new Error('Porträtquelle nicht verfügbar.');
    element.src = url;
    element.dataset.avatarLoaded = 'true';
  }).catch((error) => {
    if (element.isConnected === false) return;
    element.dataset.avatarLoadError = 'true';
    if (typeof element.removeAttribute === 'function') element.removeAttribute('src');
    element.style.backgroundImage = `url("${atlasUrl}")`;
  });
}

function queueAvatar(element, id, atlasUrl, variant='thumbnail') {
  element.dataset.avatarPreset = id;
  element.dataset.avatarAtlas = atlasUrl;
  element.dataset.avatarVariant = variant;
  const observer = observerForAvatars();
  if (observer) observer.observe(element);
  else hydrateAvatar(element, id, atlasUrl, variant).catch(() => {});
}

function unobserveAvatar(element) {
  avatarObserver?.unobserve(element);
}

function decodeDataUrl(value) {
  const match = typeof value === 'string' && value.length <= MAX_DATA_URL_LENGTH ? DATA_IMAGE_RE.exec(value) : null;
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return {mime: `image/${match[1]}`, bytes};
}

async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Bildprüfung wird nicht unterstützt.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function presetIdForDataUrl(value) {
  const cached = selectedDataUrls.get(value);
  if (cached) return cached;
  const decoded = decodeDataUrl(value);
  if (!decoded) return null;
  const hash = await sha256(decoded.bytes);
  const catalog = await loadAvatarAssetCatalog();
  return Object.entries(catalog).find(([, asset]) => asset.kind === 'portable' &&
    (asset.sha256 === hash || asset.legacySha256 === hash))?.[0] ?? null;
}

async function portablePresetDataUrl(id) {
  const catalog = await loadAvatarAssetCatalog();
  const asset = catalog[id];
  if (!asset || asset.kind !== 'portable' || typeof asset.dataLoader !== 'function' || !asset.sha256) throw new Error('Porträtquelle nicht verfügbar.');
  const dataUrl = await asset.dataLoader();
  const decoded = decodeDataUrl(dataUrl);
  if (!decoded || decoded.mime !== 'image/png') throw new Error('Porträtquelle nicht verfügbar.');
  const bytes = decoded.bytes;
  if (bytes.length > 180000 || await sha256(bytes) !== asset.sha256) throw new Error('Porträtquelle nicht verfügbar.');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  const value = `data:image/png;base64,${btoa(binary)}`;
  if (value.length > MAX_DATA_URL_LENGTH) throw new Error('Porträtquelle nicht verfügbar.');
  selectedDataUrls.set(value, id);
  return value;
}
const DEFAULTS = {buddha_chat:'companion',buddha_always_on:'guardian',buddha_connector:'connector',
  buddha_boss:'coordinator',buddha_developer:'engineer',buddha_research:'researcher',
  boss_routing:'coordinator',entwickler:'engineer',recherche:'researcher',connector:'connector'};

export function avatarVisual(value, identity={}) {
  if (decodeDataUrl(value)) {
    const presetId = selectedDataUrls.get(value);
    const preset = PORTABLE_AVATAR_PRESETS.find(item => item.id === presetId);
    if (preset) return {kind:'preset',id:preset.id,name:preset.name,asset:true,position:null};
    return {kind:'upload',url:value};
  }
  const fallback = 'preset:' + (DEFAULTS[identity.id] || DEFAULTS[identity.role_id || identity.persona_role] || 'companion');
  const preset = AVATAR_PRESETS.find(item=>item.id===value) || AVATAR_PRESETS.find(item=>item.id===fallback);
  return {kind:'preset',id:preset.id,name:preset.name,asset:!('x' in preset),position:('x' in preset)?(preset.x*50)+'% '+(preset.y*100)+'%':null};
}

export function createAvatar(document, value, identity, atlasUrl, className='') {
  const visual=avatarVisual(value,identity);
  const element=document.createElement(visual.kind==='upload'?'img':visual.asset?'img':'span');
  element.className=className;
  element.setAttribute('aria-hidden','true');
  if(visual.kind==='upload') {element.src=visual.url;element.alt='';element.decoding='async';}
  else {
    if (visual.asset) {
      if(typeof atlasUrl!=='string'||!ASSET_URL_RE.test(atlasUrl)) throw new Error('Porträtquelle nicht verfügbar.');
      element.alt='';element.loading='lazy';element.decoding='async';
      element.style.backgroundImage='none';
      element.style.backgroundSize='300% 200%';element.style.backgroundPosition='0% 0%';
      element.style.display='inline-block';
      if(typeof element.addEventListener==='function') element.addEventListener('error',()=>{
        if(typeof element.removeAttribute==='function') element.removeAttribute('src');
        element.dataset.avatarLoadError='true';
        element.style.backgroundImage=`url("${atlasUrl}")`;
      },{once:true});
      const variant=className.includes('avatar-preview')?'large':'thumbnail';
      queueAvatar(element,visual.id,atlasUrl,variant);return element;
    }
    if(typeof atlasUrl!=='string'||!ASSET_URL_RE.test(atlasUrl)) throw new Error('Porträtquelle nicht verfügbar.');
    element.dataset.avatarPreset=visual.id;
    element.style.backgroundImage='url("'+atlasUrl+'")';
    element.style.backgroundSize='300% 200%';element.style.backgroundPosition=visual.position;
    element.style.display='inline-block';
  }
  return element;
}

export function mountAvatarPicker(container,value,identity,atlasUrl,onSelect) {
  if(typeof atlasUrl!=='string'||!ASSET_URL_RE.test(atlasUrl)) throw new Error('Porträtquelle nicht verfügbar.');
  avatarPickerDisposers.get(container)?.();
  let selectedId=avatarVisual(value,identity).kind==='preset'?avatarVisual(value,identity).id:null;
  let confirmedSelectedId=selectedId;
  let page=Math.max(0,Math.floor(Math.max(0,AVATAR_PRESETS.findIndex((preset)=>preset.id===selectedId))/PICKER_PAGE_SIZE));
  let statusText='';let generation=0;let selectionGeneration=0;let selectionPending=false;let disposed=false;let pageImages=[];
  const document=container.ownerDocument;
  const dispose=()=>{
    if(disposed)return;
    disposed=true;generation+=1;selectionGeneration+=1;selectionPending=false;
    for(const image of pageImages)unobserveAvatar(image);
    pageImages=[];
    if(avatarPickerDisposers.get(container)===dispose)avatarPickerDisposers.delete(container);
  };
  avatarPickerDisposers.set(container,dispose);
  const render=()=>{
    if(disposed)return;
    generation+=1;
    for(const image of pageImages)unobserveAvatar(image);
    pageImages=[];
    const grid=document.createElement('div');grid.className='avatar-preset-grid';
    const start=page*PICKER_PAGE_SIZE;const presets=AVATAR_PRESETS.slice(start,start+PICKER_PAGE_SIZE);
    for(const preset of presets){
      const button=document.createElement('button');button.type='button';
      button.className='avatar-preset-choice';button.dataset.preset=preset.id;button.title=workspaceCopy(preset.name);
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-pressed',String(selectedId===preset.id));
      const image=createAvatar(document,preset.id,identity,atlasUrl,'avatar-preset-image');
      if(image.dataset.avatarVariant)pageImages.push(image);
      button.append(image);
      const name=document.createElement('span');name.textContent=button.title;button.append(name);
      button.addEventListener('click',async()=>{
        if(disposed)return;
        const selectionToken=++selectionGeneration;
        selectionPending=true;
        try{
          statusText='';selectedId=preset.id;render();
          const selectedValue=PORTABLE_AVATAR_PRESETS.some((item)=>item.id===preset.id)
            ?await portablePresetDataUrl(preset.id):preset.id;
          if(disposed||selectionToken!==selectionGeneration)return;
          await onSelect(selectedValue);
          if(disposed)return;
          confirmedSelectedId=preset.id;
          if(selectionToken===selectionGeneration)selectionPending=false;
          else if(!selectionPending){selectedId=confirmedSelectedId;render();}
        }catch{
          if(disposed||selectionToken!==selectionGeneration)return;
          selectionPending=false;
          selectedId=confirmedSelectedId;
          statusText='Dieses Bild ist gerade nicht verfügbar. Die bisherige Auswahl bleibt erhalten.';
          render();
        }
      });
      grid.append(button);
    }
    const controls=document.createElement('div');controls.className='avatar-preset-pagination';
    const previous=document.createElement('button');previous.type='button';previous.className='button button-secondary';
    previous.textContent=workspaceCopy('Zurück');previous.setAttribute('aria-label',workspaceCopy('Vorherige Avatar-Seite'));previous.disabled=page===0;
    previous.addEventListener('click',()=>{if(page>0){page-=1;statusText='';render();}});
    const pageLabel=document.createElement('span');pageLabel.setAttribute('aria-live','polite');
    pageLabel.textContent=workspaceCopy(`${start+1}–${Math.min(start+PICKER_PAGE_SIZE,AVATAR_PRESETS.length)} von ${AVATAR_PRESETS.length}`);
    const next=document.createElement('button');next.type='button';next.className='button button-secondary';
    next.textContent=workspaceCopy('Weiter');next.setAttribute('aria-label',workspaceCopy('Nächste Avatar-Seite'));next.disabled=start+PICKER_PAGE_SIZE>=AVATAR_PRESETS.length;
    next.addEventListener('click',()=>{if(start+PICKER_PAGE_SIZE<AVATAR_PRESETS.length){page+=1;statusText='';render();}});
    controls.append(previous,pageLabel,next);
    const status=document.createElement('p');status.className='avatar-preset-status';status.setAttribute('role','status');
    status.textContent=workspaceCopy(statusText);
    container.replaceChildren(grid,controls,status);
  };
  render();
  if(!selectedId&&decodeDataUrl(value)){
    const initialValue=value;const token=generation;
    void presetIdForDataUrl(value).then((id)=>{
      if(disposed||!id||initialValue!==value||token!==generation)return;
      selectedId=id;confirmedSelectedId=id;page=Math.floor(Math.max(0,AVATAR_PRESETS.findIndex((preset)=>preset.id===id))/PICKER_PAGE_SIZE);render();
    }).catch(()=>{});
  }
  return dispose;
}

if(typeof window!=='undefined') window.BachAvatars={createAvatar,mountAvatarPicker};
