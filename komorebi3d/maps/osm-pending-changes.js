// Canonical local OSM tag-change cache: one key per OSM element.
// Legacy v1 keys are never migrated or automatically removed. Manage them
// explicitly through the localStorage administration panel.
// osmVersion=null: unsent local review; positive integer: confirmed OSM write.
// The map-source version (element.version) is independent of osmVersion.
// This module never sends changes to an OSM API.
const PREFIX='komorebi3d:osm-tag-changes:v2:';
const TYPES=new Set(['node','way','relation']);
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const warn=(onWarning,message)=>{
 if(typeof onWarning==='function'){try{onWarning(message);}catch(error){console.warn(message,error);}}
 else console.warn(message);
};
export function osmTagChangeStorageKey(type,id){
 const value=String(id??'');
 if(!TYPES.has(type)||!/^[1-9]\d*$/.test(value))throw Error('OSM要素の種別またはIDが不正です。');
 return PREFIX+type+'/'+value;
}
function normalizeChanges(changes){
 if(!changes||typeof changes!=='object'||Array.isArray(changes))throw Error('変更タグが不正です。');
 const result=Object.create(null);
 for(const [key,value] of Object.entries(changes)){
  if(!key||/[\u0000-\u001f=]/.test(key)||(value!==null&&typeof value!=='string'))
   throw Error('変更タグの名前または値が不正です。');
  result[key]=value;
 }
 if(!Object.keys(result).length)throw Error('保存するタグ変更がありません。');
 return result;
}
function normalizeTags(tags){
 if(tags===null||tags===undefined)return null;
 if(typeof tags!=='object'||Array.isArray(tags))throw Error('タグ一覧が不正です。');
 const result=Object.create(null);
 for(const [key,value] of Object.entries(tags)){
  if(!key||/[\u0000-\u001f=]/.test(key)||typeof value!=='string')
   throw Error('タグ一覧の名前または値が不正です。');
  result[key]=value;
 }
 return result;
}
// Only a baseline and its diff are needed to reconstruct the edited tags.
export function applyOsmTagChanges(baseTags,changes){
 const tags={...(baseTags||{})};
 for(const [name,value] of Object.entries(changes||{})){
  if(value===null)delete tags[name];else tags[name]=value;
 }
 return tags;
}
function normalizeVersion(version){
 if(version===null)return null;
 if(!Number.isSafeInteger(version)||version<1)throw Error('本番OSMの確定バージョンが不正です。');
 return version;
}
export function normalizeOsmTagChangeRecord(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('OSM変更データが不正です。');
 const type=value.type,id=String(value.id??'');
 osmTagChangeStorageKey(type,id);
 const osmVersion=normalizeVersion(value.osmVersion);
 const changes=normalizeChanges(value.changes);
 const baseTags=normalizeTags(value.baseTags);
 return {type,id,osmVersion,changes,baseTags};
}
function readKey(key,onWarning){
 try{
  const text=localStorage.getItem(key);
  if(text===null)return null;
  const entry=normalizeOsmTagChangeRecord(JSON.parse(text));
  if(osmTagChangeStorageKey(entry.type,entry.id)!==key)throw Error('保存キーとOSM IDが一致しません。');
  return entry;
 }catch(error){warn(onWarning,'OSMタグ変更の読み取り失敗: '+String(error.message||error));return null;}
}
export function getSavedOsmTagChange(type,id,{onWarning}={}){
 const key=osmTagChangeStorageKey(type,id);
 return readKey(key,onWarning);
}
export function getAllSavedOsmTagChanges({onWarning}={}){
 const keys=new Set();
 try{
  for(let i=0;i<localStorage.length;i++){
   const key=localStorage.key(i);
   if(key?.startsWith(PREFIX))keys.add(key);
  }
 }catch(error){warn(onWarning,'保存済みOSMタグ変更一覧の読み取り失敗: '+String(error.message||error));}
 const result=[];
 for(const key of keys){
  const suffix=key.slice(PREFIX.length),slash=suffix.indexOf('/');
  if(slash<1)continue;
  try{
   const record=getSavedOsmTagChange(suffix.slice(0,slash),suffix.slice(slash+1),{onWarning});
   if(record)result.push(record);
  }catch(error){warn(onWarning,'保存済みOSMタグ変更が不正です: '+String(error.message||error));}
 }
 return result;
}
// World may release absorbed map overlays and the generic storage panel
// may remove an explicitly selected record. No editor write path here.
export function releaseStoredOsmTagChange(type,id){
 const key=osmTagChangeStorageKey(type,id);
 localStorage.removeItem(key);
 if(localStorage.getItem(key)!==null)throw Error('保存データを開放できません: '+key);
 return {key,removedKeys:[key]};
}
export function getPendingOsmTagChange(type,id,options={}){
 const entry=getSavedOsmTagChange(type,id,options);
 return entry?.osmVersion===null||!entry?null:
  {type:entry.type,id:entry.id,version:entry.osmVersion,changes:entry.changes};
}
export function getAllPendingOsmTagChanges(options={}){
 return getAllSavedOsmTagChanges(options).filter(entry=>entry.osmVersion!==null)
  .map(entry=>({type:entry.type,id:entry.id,version:entry.osmVersion,changes:entry.changes}));
}
function absorbed(entry,element){
 if(entry.osmVersion!==null){
  const version=Number(element.version);
  return Number.isSafeInteger(version)&&version>=entry.osmVersion;
 }
 // An unsent local edit has no confirmed version; compare only its changes.
 const tags=element.tags||{};
 return Object.entries(entry.changes).every(([tag,val])=>
  val===null?!own(tags,tag):own(tags,tag)&&tags[tag]===val);
}
// Clear confirmed writes by version, local reviews by matching tag changes.
export function reconcilePendingOsmTagChanges(map,{source,onWarning}={}){
 if(source!=='new')return 0;
 if(!Array.isArray(map?.elements))throw Error('地図JSONの要素一覧が不正です。');
 const sourceById=new Map(map.elements.map(el=>[el.type+'/'+el.id,el]));
 let released=0;
 for(const entry of getAllSavedOsmTagChanges({onWarning})){
  const el=sourceById.get(entry.type+'/'+entry.id);
  if(!el||!absorbed(entry,el))continue;
  try{releaseStoredOsmTagChange(entry.type,entry.id);released++;}
  catch(error){warn(onWarning,'Geofabrik反映済み記録の開放失敗: '+String(error.message||error));}
 }
 return released;
}
// Apply exactly one saved overlay per element. Capture original Geofabrik
// tags for manual release, and never overwrite OSM map version with null.
export function applySavedOsmTagChangesToMap(map,{source,onWarning}={}){
 if(source!=='new')return 0;
 if(!Array.isArray(map?.elements))throw Error('地図JSONの要素一覧が不正です。');
 const originals=new Map();
 Object.defineProperty(map,'reviewStorageOriginalTags',{value:originals,configurable:true});
 const records=new Map(getAllSavedOsmTagChanges({onWarning}).map(entry=>[entry.type+'/'+entry.id,entry]));
 let count=0;
 for(const element of map.elements){
  const key=element.type+'/'+element.id,entry=records.get(key);
  if(!entry)continue;
  const mapVersion=Number(element.version);
  if(entry.osmVersion!==null&&Number.isSafeInteger(mapVersion)&&mapVersion>=entry.osmVersion)continue;
  originals.set(key,{...(element.tags||{})});
  element.tags=applyOsmTagChanges(element.tags,entry.changes);
  if(entry.osmVersion!==null)element.version=entry.osmVersion;
  count++;
 }
 return count;
}
// Backward-compatible exported name: applies the one canonical overlay.
export const applyPendingOsmTagChangesToMap=applySavedOsmTagChangesToMap;

 // v3 contract: stable local identity for unsent creations; official identity after confirmation.
 // Legacy v2 records remain untouched until an explicitly approved migration.
 const CHANGE_PREFIX='komorebi3d:osm-changes:v3:';
 export function osmChangeStorageKey(type,id){
  const value=String(id??'');
  if(!TYPES.has(type)||(!/^[1-9]\d*$/.test(value)&&!(type==='node'&&/^draft\/[a-zA-Z0-9-]+$/.test(value))))throw Error('Invalid OSM change identity');
  return CHANGE_PREFIX+type+'/'+value;
 }
 export function normalizeOsmChangeRecord(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid OSM change');
  const type=value.type,id=String(value.id??''),operation=value.operation;
  osmChangeStorageKey(type,id);
  const osmVersion=normalizeVersion(value.osmVersion),draft=id.startsWith('draft/');
  if(!['create','modify'].includes(operation)||draft&&(operation!=='create'||osmVersion!==null)||operation==='create'&&(type!=='node'||(!draft&&osmVersion===null)))throw Error('Invalid OSM change state');
  const changes=normalizeChanges(value.changes),baseTags=normalizeTags(value.baseTags);
  const record={type,id,osmVersion,operation,changes,baseTags};
  if(value.createAttempt!==undefined){
   if(!draft||operation!=='create'||!value.createAttempt||!/^\d+$/.test(String(value.createAttempt.changesetId)))throw Error('Invalid creation recovery state');
   record.createAttempt={changesetId:String(value.createAttempt.changesetId)};
  }
  // Exact metadata from a successful tag-only PUT; never a display overlay.
  if(value.confirmedSource!==undefined){
   const source=value.confirmedSource;
   if(osmVersion===null||!source||source.type!==type||String(source.id)!==id||source.version!==osmVersion||
      (source.visible!==undefined&&source.visible!==true))throw Error('Invalid confirmed OSM source');
   const tags=normalizeTags(source.tags);
   if(tags===null)throw Error('Missing confirmed OSM tags');
   const expected=applyOsmTagChanges(baseTags,changes);
   if(Object.keys(tags).length!==Object.keys(expected).length||Object.entries(tags).some(([k,v])=>!own(expected,k)||expected[k]!==v))throw Error('Confirmed OSM tags mismatch');
   const snapshot={type,id,version:osmVersion,tags,...(source.visible===true?{visible:true}:{})};
   if(type==='node'){
    const {lat,lon}=source;
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid confirmed node position');
    Object.assign(snapshot,{lat,lon});
   }else if(type==='way'){
    if(!Array.isArray(source.nodes)||source.nodes.length<2||source.nodes.some(ref=>!/^[1-9]\d*$/.test(String(ref))))throw Error('Invalid confirmed way nodes');
    snapshot.nodes=source.nodes.map(String);
   }else{
    if(!Array.isArray(source.members)||source.members.some(m=>!TYPES.has(m?.type)||!/^[1-9]\d*$/.test(String(m.ref))||typeof m.role!=='string'))throw Error('Invalid confirmed relation members');
    snapshot.members=source.members.map(m=>({type:m.type,ref:String(m.ref),role:m.role}));
   }
   record.confirmedSource=snapshot;
  }
  if(operation==='create'){
   const {lat,lon}=value.position||{};
   if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid node position');
   record.position={lat,lon};
  }
  return record;
 }
 export function readOsmChange(type,id,storage=globalThis.localStorage){
  const key=osmChangeStorageKey(type,id),raw=storage.getItem(key);
  if(raw===null)return null;
  const record=normalizeOsmChangeRecord(JSON.parse(raw));
  if(osmChangeStorageKey(record.type,record.id)!==key)throw Error('OSM change key mismatch');
  return record;
 }

 // Pure overlay plan. The caller supplies the original tile and its geographic
 // membership predicate. Never reconcile against a previously overlaid map.
 export function planOsmChanges(elements,values,{containsPosition,source}={}){
  if(!Array.isArray(elements))throw Error('Invalid source elements');
  if(source!=='new')return {elements:[...elements],absorbed:[]};
  if(typeof containsPosition!=='function')throw Error('Tile membership predicate required');
  const result=[...elements],absorbedKeys=[],indices=new Map();
  for(let i=0;i<elements.length;i++){
   const e=elements[i],key=e.type+'/'+e.id;
   if(!indices.has(key))indices.set(key,i);
  }
  const records=new Map();
  for(const value of values){
   const entry=normalizeOsmChangeRecord(value),key=entry.type+'/'+entry.id;
   if(records.has(key))throw Error('Duplicate OSM change identity');
   records.set(key,entry);
  }
  for(const [key,entry] of records){
   const index=indices.get(key),original=index===undefined?null:elements[index];
   if(original&&absorbed(entry,original)){
    absorbedKeys.push(osmChangeStorageKey(entry.type,entry.id));continue;
   }
   if(original){
    result[index]={...original,tags:entry.confirmedSource?{...entry.confirmedSource.tags}:applyOsmTagChanges(original.tags,entry.changes),...(entry.osmVersion===null?{}:{version:entry.osmVersion})};
   }else if(entry.operation==='create'&&containsPosition(entry.position)){
    const draft=entry.osmVersion===null;
    result.push({type:'node',id:draft?entry.id:Number(entry.id),...entry.position,tags:applyOsmTagChanges(entry.baseTags,entry.changes),...(draft?{komorebiDraft:entry.id}:{version:entry.osmVersion})});
   }
  }
  return {elements:result,absorbed:absorbedKeys};
 }

 // Storage primitives shared by the editor and map reconciliation.
 export function listOsmChanges({storage=globalThis.localStorage,onWarning}={}){
  if(!storage)return [];
  const keys=Array.from({length:storage.length},(_,i)=>storage.key(i));
  const result=[];
  for(const key of keys){
   if(!key?.startsWith(CHANGE_PREFIX))continue;
   try{
    const suffix=key.slice(CHANGE_PREFIX.length),slash=suffix.indexOf('/');
    const entry=readOsmChange(suffix.slice(0,slash),suffix.slice(slash+1),storage);
    if(entry)result.push(entry);
   }catch(error){warn(onWarning,'OSM v3 read failed: '+error.message);}
  }
  return result;
 }
 export function writeOsmChange(value,storage=globalThis.localStorage){
  const entry=normalizeOsmChangeRecord(value),key=osmChangeStorageKey(entry.type,entry.id);
  const previous=readOsmChange(entry.type,entry.id,storage);
  if(previous?.osmVersion!=null&&(entry.osmVersion===null||entry.osmVersion<previous.osmVersion))throw Error('Cannot replace confirmed OSM change with older state');
  if(previous?.createAttempt&&JSON.stringify(previous)!==JSON.stringify(entry))throw Error('Cannot overwrite an uncertain creation attempt');
  const serialized=JSON.stringify(entry);
  storage.setItem(key,serialized);
  if(storage.getItem(key)!==serialized)throw Error('OSM change write verification failed');
  return entry;
 }
 export function confirmOsmCreation(draftId,officialId,version,storage=globalThis.localStorage){
  const draft=readOsmChange('node',draftId,storage);
  if(!draft||!draftId.startsWith('draft/')||draft.operation!=='create'||draft.osmVersion!==null)throw Error('Missing unconfirmed creation');
  const {createAttempt,...submitted}=draft;
  const next=normalizeOsmChangeRecord({...submitted,id:String(officialId),osmVersion:version});
  if(next.osmVersion===null||next.id.startsWith('draft/'))throw Error('Invalid confirmed creation');
  const existing=readOsmChange('node',next.id,storage);
  if(existing&&JSON.stringify(existing)!==JSON.stringify(next))throw Error('Official identity already has a different saved change');
  const entry=writeOsmChange(next,storage);
  const key=osmChangeStorageKey('node',draftId);
  if(JSON.stringify(readOsmChange('node',draftId,storage))!==JSON.stringify(draft))throw Error('Draft changed during confirmation');
  storage.removeItem(key);
  if(storage.getItem(key)!==null)throw Error('Confirmed creation saved but draft release failed');
  return entry;
 }

 // Persist the recovery marker BEFORE the caller attempts an OSM create.
 // Never clear an uncertain attempt automatically or permit a second attempt.
 export function beginOsmCreation(draftId,changesetId,storage=globalThis.localStorage){
  const draft=readOsmChange('node',draftId,storage);
  if(!draft||!draftId.startsWith('draft/')||draft.operation!=='create'||draft.createAttempt)throw Error('Creation unavailable or already attempted');
  return writeOsmChange({...draft,createAttempt:{changesetId}},storage);
 }
