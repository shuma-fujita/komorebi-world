// Canonical v3 OSM change storage and pure overlay planner. No OSM API calls.
const TYPES=new Set(['node','way','relation']);
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const warn=(onWarning,message)=>{
 if(typeof onWarning==='function'){try{onWarning(message);}catch(error){console.warn(message,error);}}
 else console.warn(message);
};
function normalizeChanges(changes){
 if(!changes||typeof changes!=='object'||Array.isArray(changes))throw Error('変更タグが不正です。');
 const result=Object.create(null);
 for(const [key,value] of Object.entries(changes)){
  if(!key||/[\u0000-\u001f=]/.test(key)||(value!==null&&typeof value!=='string'))
   throw Error('変更タグの名前または値が不正です。');
  result[key]=value;
 }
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
export function normalizeNodePosition(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid node position');
 const {lat,lon}=value;
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid node position');
 return {lat,lon};
}
export function sameNodePosition(a,b){
 return !!a&&!!b&&Number.isFinite(a.lat)&&Number.isFinite(a.lon)&&a.lat===b.lat&&a.lon===b.lon;
}
function absorbed(entry,element){
 const releaseVersion=entry.osmVersion??entry.releaseVersion;
 if(releaseVersion!=null){
  const version=Number(element.version);
  return Number.isSafeInteger(version)&&version>=releaseVersion;
 }
 if(entry.operation==='create')return false;
 // Compatibility only: older v3 records have no original version to recover.
 const tags=element.tags||{};
 return (!entry.position||sameNodePosition(entry.position,element))&&Object.entries(entry.changes).every(([tag,val])=>
  val===null?!own(tags,tag):own(tags,tag)&&tags[tag]===val);
}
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
  if(value.releaseVersion!==undefined){
   if(osmVersion!==null||operation!=='modify'||draft||!Number.isSafeInteger(value.releaseVersion)||value.releaseVersion<2)throw Error('Invalid OSM release version');
   record.releaseVersion=value.releaseVersion;
  }
  if(value.createAttempt!==undefined){
   if(!draft||operation!=='create'||!value.createAttempt||!/^\d+$/.test(String(value.createAttempt.changesetId)))throw Error('Invalid creation recovery state');
   record.createAttempt={changesetId:String(value.createAttempt.changesetId)};
  }
  // Exact metadata from a successful PUT; never a display overlay.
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
  // Legacy v3 tag-only and creation records retain their exact representation.
  // A modification with a coordinate diff must carry an explicit baseline.
  if(operation==='create'){
   record.position=normalizeNodePosition(value.position);
   if(value.basePosition!==undefined){
    if(value.basePosition!==null)throw Error('Creation has no base position');
    record.basePosition=null;
   }
  }else if(value.position!==undefined||value.basePosition!==undefined){
   if(type!=='node')throw Error('Only nodes may have a position change');
   record.position=normalizeNodePosition(value.position);
   record.basePosition=normalizeNodePosition(value.basePosition);
  }
  if(record.position&&record.confirmedSource&&!sameNodePosition(record.position,record.confirmedSource))throw Error('Confirmed OSM position mismatch');
  if(!Object.keys(changes).length&&!(operation==='modify'&&record.position&&!sameNodePosition(record.position,record.basePosition)))throw Error('保存する変更がありません。');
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
    result[index]={...original,...(entry.position||{}),tags:entry.confirmedSource?{...entry.confirmedSource.tags}:applyOsmTagChanges(original.tags,entry.changes),...(entry.osmVersion===null?{}:{version:entry.osmVersion})};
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
