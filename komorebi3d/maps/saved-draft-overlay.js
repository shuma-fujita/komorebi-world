import {registeredNodeLabel} from './facility-identity.js';
import {updateMapElement} from './map-building-update.js';
// World owns the unified map overlay and releases absorbed creation records.
import {getOsmSourceElement} from './osm-source-snapshot.js';
import {getSavedOsmTagChange,applyOsmTagChanges} from './osm-pending-changes.js';
export function syncSavedDrafts(world,source,createMeshGeometry,logos,storage=globalThis.localStorage){
 if(!world?.sourceMap||!storage)return;
 const prefix='komorebi:floor-node-drafts:v1:'+source+':';
 const wanted=new Map();
 for(const key of Array.from({length:storage.length},(_,i)=>storage.key(i))){if(!key?.startsWith(prefix))continue;
  const owner=key.slice(prefix.length),feature=world.sourceMap.elements.find(e=>e.tags?.building&&e.type+':'+e.id===owner);
  if(!feature)continue;
  let records;try{records=JSON.parse(storage.getItem(key));}catch{continue;}
  if(!Array.isArray(records))continue;
  const absorbed=new Set();
  for(const d of records){
   if(!d?.draftNode||!Array.isArray(d.draftPoint)||d.draftPoint.length!==2||!d.draftPoint.every(Number.isFinite)||!d.tags)continue;
   if(d.tileId!=null&&String(d.tileId)!==String(world.sourceMap.tile?.id))continue;
   const official=String(d.createAttempt?.officialId??'');
   if(official&&!/^[1-9]\d*$/.test(official))continue;
   if(official&&source==='new'&&Number(getOsmSourceElement(world.sourceMap,'node',official)?.version)>=1){absorbed.add(d);continue;}
   const geo=Number.isFinite(d.geo?.lat)&&Number.isFinite(d.geo?.lon)?d.geo:world.coordinates.osmAt(...d.draftPoint);
   if(!Number.isFinite(geo.lat)||!Number.isFinite(geo.lon))continue;
   const identity=owner+'/'+d.osmId;
   let hash=0;for(const c of identity)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
   let id=-(10000000000+hash);while([...wanted.values()].some(e=>e.id===id))id--;
   if(official)id=Number(official);
   const saved=official?getSavedOsmTagChange('node',official):null;
   wanted.set(identity,{type:'node',id,lat:geo.lat,lon:geo.lon,tags:saved?applyOsmTagChanges(d.tags,saved.changes):{...d.tags},...(official?{version:saved?.osmVersion??1}:{}),komorebiDraft:identity,komorebiOwner:owner});
  }
  if(absorbed.size){try{const remaining=records.filter(d=>!absorbed.has(d));if(remaining.length)storage.setItem(key,JSON.stringify(remaining));else storage.removeItem(key);}catch(error){console.warn('Absorbed creation release failed',error);}}
 }
 const previous=world.sourceMap.elements.filter(e=>e.komorebiDraft);
 if(!world.ready){world.sourceMap.elements=world.sourceMap.elements.filter(e=>!e.komorebiDraft).concat([...wanted.values()]);return;}
 const affected=new Set([...previous,...wanted.values()].map(e=>e.komorebiOwner));
 for(const owner of affected){
  const old=previous.filter(e=>e.komorebiOwner===owner),next=[...wanted.values()].filter(e=>e.komorebiOwner===owner);
  if(JSON.stringify(old)===JSON.stringify(next))continue;
  const [type,id]=owner.split(':');
  const building=world.sourceMap.elements.find(e=>e.type===type&&String(e.id)===id);
  if(!building)continue;
  const original=world.sourceMap;
  const staged=Object.defineProperties({},Object.getOwnPropertyDescriptors(original));
  staged.elements=original.elements.filter(e=>e.komorebiOwner!==owner).concat(next);
  world.sourceMap=staged;
  try{
   const result=updateMapElement(world,{type,id,tags:building.tags,version:building.version},createMeshGeometry);
   if(!result.applied){world.sourceMap=original;console.warn('Saved draft building update skipped',owner,result.reason);continue;}
   const ids=new Set([...old,...next].map(e=>String(e.id)));
   world.labels=world.labels.filter(l=>l.kind!=='poi'||!ids.has(String(l.osmId)));
   const registered=world.sourceMap.elements.filter(e=>e.type==='node'&&ids.has(String(e.id)));
   const seen=new Set();for(const e of registered){const label=registeredNodeLabel(e,world.coordinates.xy);if(label&&!seen.has(String(e.id))){seen.add(String(e.id));world.labels.push(label);}}
   logos?.invalidate();logos?.publishBatch({genericLogoCandidates:result.genericLogoCandidates,mapFeatures:[]});
  }catch(error){world.sourceMap=original;console.warn('Saved draft update failed',error);}
 }
}

export function observeSavedDrafts(sync,target=globalThis.window){
 if(!target?.addEventListener)return ()=>{};
 const changed=()=>sync();
 const deleted=e=>{if(e.detail?.key?.startsWith('komorebi:floor-node-drafts:v1:'))sync();};
 const storage=e=>{if(e.key===null||e.key?.startsWith('komorebi:floor-node-drafts:v1:'))sync();};
 target.addEventListener('komorebi:local-storage-mutated',changed);target.addEventListener('komorebi:floor-drafts-changed',changed);target.addEventListener('komorebi:local-storage-deleted',deleted);target.addEventListener('storage',storage);
 return ()=>{target.removeEventListener('komorebi:local-storage-mutated',changed);target.removeEventListener('komorebi:floor-drafts-changed',changed);target.removeEventListener('komorebi:local-storage-deleted',deleted);target.removeEventListener('storage',storage);};
}
