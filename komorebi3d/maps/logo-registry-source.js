// Optional external logo catalog. No dependency on the external application's JavaScript.
import {loadPublicLogoMappings,resolveLogoMapping,resolveLogoMappingEntry,validLogoDomain,isLogoHidden} from './logo-mappings.js?v=emission-settings-20261208';
import {rasterizeEmissionMask} from './logo-emission-mask.js';
const BASE='https://shuma-fujita.github.io/chappy-devkit/logo-registry/';
const VALID_FILE=/^(?:horizontal|symbol)(?:_[0-9]+)?\.(?:svg|png|webp|jpg|jpeg|avif)$/;
const VALID_EXT=/^(?:svg|png|webp|jpg|jpeg|avif)$/;
// Accept current metadata keyed by logo type and legacy array records during rollout.
// Construct filenames locally, rather than trusting a path from public metadata.
function metadataLogoEntries(logos){
 if(Array.isArray(logos))return logos;
 if(!logos||typeof logos!=='object')return [];
 return ['horizontal','symbol'].flatMap(type=>{
  if(!Object.hasOwn(logos,type))return [];
  const value=logos[type];
  if(!value||typeof value!=='object'||!VALID_EXT.test(value.ext))return [];
  return [{type,file:type+'.'+value.ext,width:value.width,height:value.height}];
 });
}
const imagePromises=new Map(),imageErrors=new Map();
const maskPromises=new Map(),maskResults=new Map();
let catalog=null,catalogPending=null,mappings=null,mappingsPending=null;
// Policy is independent of optional image metadata and index availability.
export function prepareLogoVisibility(){
 if(!mappingsPending)mappingsPending=loadPublicLogoMappings().then(data=>{mappings=data;return data;}).catch(error=>{console.warn('Logo mapping unavailable:',error?.message||error);return null;});
 return mappingsPending;
}
export function isMappedLogoHidden(tags,element){
 return isLogoHidden(mappings,{tags,osmType:element?.type,osmId:element?.id});
}
const entryListeners=new Set();
// Publish each domain as soon as its metadata is valid, without waiting
// for other brands' requests to finish or time out.
export function subscribeLogoRegistryEntries(listener){
 entryListeners.add(listener);
 return ()=>entryListeners.delete(listener);
}
function publishRegistryEntry(domain,entries){
 const logos=new Map();
 for(const logo of entries){
  if(!['horizontal','symbol'].includes(logo?.type)||!VALID_FILE.test(logo.file)||
     !logo.file.startsWith(logo.type+'.')&&!logo.file.startsWith(logo.type+'_'))continue;
  const width=Number(logo.width),height=Number(logo.height);
  if(!(width>0&&height>0&&width<30000&&height<30000))continue;
  logos.set(logo.type,{file:logo.file,ratio:width/height});
 }
 if(!logos.size)return;
 catalog.records.set(domain,logos);
 for(const listener of entryListeners){
  try{listener(domain)}catch(error){
   console.warn('Optional Registry entry listener failed:',domain,error);
  }
 }
}
const domainList=data=>new Set([...Object.values(data.logos),...Object.values(data.stores),...Object.values(data.tags??{})].map(entry=>entry.domain).filter(validLogoDomain));
async function readRegistryIndex(){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),6000);
 try{
  const response=await fetch(BASE+'index.json',{cache:'no-store',signal:controller.signal,credentials:'omit'});
  if(!response.ok)throw Error('Logo Registry HTTP '+response.status);
  const body=await response.json();
  if(!Array.isArray(body?.brands))throw Error('Logo Registry index format');
  return body.brands;
 }finally{clearTimeout(timer)}
}
async function readRegistryMetadata(domain){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),6000);
 try{
  const response=await fetch(BASE+'logos/'+encodeURIComponent(domain)+'/metadata.json',
   {cache:'no-store',signal:controller.signal,credentials:'omit'});
  if(!response.ok)throw Error('Registry metadata HTTP '+response.status);
  return await response.json();
 }finally{clearTimeout(timer)}
}
// The search index carries only identifiers. Fetch once per mapped brand,
// never once per shop. Legacy index rows remain readable during migration.
// Start early, but never await this from geometry loading or the game loop.
// Failure is contained: ordinary walls and controls remain usable.
export function loadLogoRegistryCatalog(){
 if(catalogPending)return catalogPending;
 catalogPending=(async()=>{
  const mappings=await prepareLogoVisibility();
  if(!mappings)return null;
  const mapped=domainList(mappings),records=new Map();
  const rows=mapped.size?(await readRegistryIndex())
   .filter(row=>row&&validLogoDomain(row.domain)&&mapped.has(row.domain)):[];
  const maskedDomains=new Set([...Object.values(mappings.logos),...Object.values(mappings.stores),...Object.values(mappings.tags??{})]
   .filter(entry=>entry.emission?.enabled&&entry.emission.mode==='logo'&&entry.emission.intensity>0).map(entry=>entry.domain));
  catalog={mappings,records,maskedDomains};
  // There is no final Promise.all barrier: each result becomes visible and
  // notifies the map independently. The game never awaits the whole catalog.
  for(const row of rows){
   void (async()=>{
    try{
     const detail=Array.isArray(row.logos)?row:await readRegistryMetadata(row.domain);
     if(!detail||detail.domain!==row.domain||
        (detail.folder!==undefined&&detail.folder!==row.domain)||
        (row.id&&row.id!==detail.id)||!detail.logos)return;
     publishRegistryEntry(row.domain,metadataLogoEntries(detail.logos));
    }catch(error){
     console.warn('Optional registry metadata unavailable:',row.domain,error?.message||error);
    }
   })();
  }
  return catalog;
 })().catch(error=>{
  console.warn('Optional logo registry unavailable:',error?.message||error);
  return null;
 });
 return catalogPending;
}
export function getLogoRegistryCatalog(){return catalog;}
export function resolveMappedLogoDomain(tags,element){
 if(!catalog)return null;
 const item={tags,osmType:element?.type,osmId:element?.id};
 const domain=resolveLogoMapping(catalog.mappings,item);
 return domain&&catalog.records.has(domain)?domain:null;
}
export function resolveMappedLogoEmission(tags,element){
 if(!catalog)return null;
 const entry=resolveLogoMappingEntry(catalog.mappings,{tags,osmType:element?.type,osmId:element?.id});
 const e=entry?.emission;return e?.enabled&&e.intensity>0?e:null;
}
export function resolveMappedFacadeLines(tags,element){
 if(!catalog)return null;
 return resolveLogoMappingEntry(catalog.mappings,{tags,osmType:element?.type,osmId:element?.id})?.facade??null;
}
export function resolveMappedLogoPlacement(tags,element){
 if(!catalog)return null;
 return resolveLogoMappingEntry(catalog.mappings,{tags,osmType:element?.type,osmId:element?.id})?.placement??null;
}
export function resolveMappedLogoDisplay(tags,element){
 if(!catalog)return null;
 const item={tags,osmType:element?.type,osmId:element?.id};
 const entry=resolveLogoMappingEntry(catalog.mappings,item);
 return entry?{horizontal:entry.horizontal||null,symbol:entry.symbol||null}:null;
}
// Style-specific texture IDs prevent two tenants sharing an image but using
// different colors from accidentally sharing the same GPU texture.
function normalizedDisplay(input){
 const reversed=input?.reversed===true;
 const background=typeof input?.background==='string'&&/^#[0-9a-f]{6}$/i.test(input.background)
  ?input.background.toUpperCase():'auto';
 return {reversed,background};
}
// Use the same grouping for initial and late-arriving building candidates.
// A single domain can have store-specific display settings; never merge those
// tenants into one texture just because the source SVG is identical.
export function registryLogoTargets(stores){
 const groups=new Map();
 for(const store of stores||[]){
  const domain=store.brand?.registryDomain;
  if(!domain)continue;
  const display=store.brand.registryDisplay||null;
  const emission=store.brand.registryEmission||null;
  const placement=store.brand.registryPlacement||null;
  const facade=store.brand.registryFacade||null;
  const key=domain+'|'+JSON.stringify(display)+'|'+JSON.stringify(emission)+'|'+JSON.stringify(placement)+'|'+JSON.stringify(facade);
  let group=groups.get(key);
  if(!group){
   group={domain,display,emission,placement,facade,brandId:'registry:'+domain+':group:'+groups.size,stores:[]};
   groups.set(key,group);
  }
  group.stores.push(store);
 }
 return [...groups.values()];
}
export function registryLogoChoice(domain,upper=false,settings=null){
 if(!catalog||!validLogoDomain(domain))return null;
 const logos=catalog.records.get(domain);
 if(!logos)return null;
 const preferred=upper?'symbol':'horizontal';
 const type=logos.has(preferred)?preferred:(preferred==='symbol'?'horizontal':'symbol');
 const item=logos.get(type);
 if(!item)return null;
 const display=normalizedDisplay(settings?.[type]);
 const variant=!display.reversed&&display.background==='auto'?'':':'+
  (display.reversed?'r1':'r0')+'-'+
  (display.background==='auto'?'auto':display.background.slice(1));
 return {id:'registry:'+domain+':'+type+variant,domain,type,ratio:item.ratio,display,
  url:BASE+'logos/'+encodeURIComponent(domain)+'/'+encodeURIComponent(item.file)};
}
export function registryLogoForId(id){
 const match=/^registry:([a-z0-9.-]+):(horizontal|symbol)(?::(r0|r1)-(auto|[0-9A-F]{6}))?$/.exec(String(id));
 if(!match)return null;
 const settings={};
 settings[match[2]]={reversed:match[3]==='r1',
  background:match[4]&&match[4]!=='auto'?'#'+match[4]:'auto'};
 const choice=registryLogoChoice(match[1],match[2]==='symbol',settings);
 return choice?.id===id?choice:null;
}
// Source masks are shared by URL across display variants, renderers and map generations.
// Full-panel mode needs no pixel mask; it uses a constant coverage in the later renderer.
export function prepareRegistryEmissionMask(id,image,runWork=work=>work()){
 const choice=registryLogoForId(id);
 if(!choice||!catalog?.maskedDomains.has(choice.domain))return Promise.resolve(null);
 const key=choice.url;
 if(maskPromises.has(key))return maskPromises.get(key);
 const job=Promise.resolve().then(()=>runWork(()=>rasterizeEmissionMask(image))).then(result=>{
  maskResults.set(key,result);return result;
 }).catch(error=>{
  // Cancelled layer work may be retried by another renderer. Never fail normal logo loading.
  maskPromises.delete(key);console.warn('Optional emission mask unavailable:',id,error?.message||error);return null;
 });
 maskPromises.set(key,job);return job;
}
export function getRegistryEmissionMask(id){
 const choice=registryLogoForId(id);return choice?maskResults.get(choice.url)??null:null;
}
export function registryImageError(id){return imageErrors.get(id)||null;}
export function loadRegistryLogoImage(id){
 const choice=registryLogoForId(id);
 if(!choice)return Promise.reject(Error('Registry logo unavailable'));
 if(imagePromises.has(id))return imagePromises.get(id);
 const job=new Promise((resolve,reject)=>{
  const image=new Image();
  image.crossOrigin='anonymous';image.decoding='async';
  const timer=setTimeout(()=>finish(Error('Registry logo timeout')),7000);
  let done=false;
  const finish=(error)=>{
   if(done)return;
   done=true;clearTimeout(timer);image.onload=null;image.onerror=null;
   if(error){imageErrors.set(id,error.message);reject(error)}
   else resolve(image);
  };
  image.onload=()=>image.naturalWidth&&image.naturalHeight?finish(null):finish(Error('Empty registry logo'));
  image.onerror=()=>finish(Error('Registry logo failed to load'));
  image.src=choice.url;
 });
 imagePromises.set(id,job);
 return job;
}
