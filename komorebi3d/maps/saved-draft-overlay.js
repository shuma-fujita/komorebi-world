import {registeredNodeLabel} from './facility-identity.js';
import {updateMapElement} from './map-building-update.js';
// World owns the unified map overlay and releases absorbed creation records.
import {getOsmSourceElement} from './osm-source-snapshot.js';
import {getSavedOsmTagChange,applyOsmTagChanges,listOsmChanges,planOsmChanges} from './osm-pending-changes.js';
import {collectBuildingTenants} from '../objects/buildings/store-matching.js';
import {createTileGrid} from './tile-grid.js?v=wgs84-grid-20261210';
export function syncSavedDrafts(world,source,createMeshGeometry,logos,storage=globalThis.localStorage){
 if(!world?.sourceMap||!storage)return;
 // Reconcile existing-element v3 edits against immutable source metadata.
 if(source==='new'&&world.ready){
  const records=listOsmChanges({storage});
  const active=new Map(records.filter(e=>e.operation==='modify').map(e=>[e.type+'/'+e.id,e]));
  const tracked=new Set([...(world.sourceMap.komorebiV3Modified||[]),...active.keys()]);
  for(const key of tracked){
   const [type,id]=key.split('/');
   const original=getOsmSourceElement(world.sourceMap,type,id);
   if(!original)continue;
   const current=world.sourceMap.elements.find(e=>e.type===type&&String(e.id)===id);
   if(!current)continue;
   const legacy=getSavedOsmTagChange(type,id);
   const entry=active.get(key);
   const plan=planOsmChanges([original],entry?[entry]:[],{source,containsPosition:()=>false});
   const desired=entry?plan.elements[0]:legacy?{...original,tags:applyOsmTagChanges(original.tags,legacy.changes),version:legacy.osmVersion??original.version}:original;
   if(JSON.stringify(current.tags)===JSON.stringify(desired.tags)&&current.version===desired.version)continue;
   // Releasing a local overlay may restore an older source version. Stage
   // the source version before invoking the normal guarded geometry update.
   const before=world.sourceMap;
   const staged=Object.defineProperties({},Object.getOwnPropertyDescriptors(before));
   staged.elements=before.elements.map(e=>e===current?{...e,version:original.version}:e);
   world.sourceMap=staged;
   try{
    const result=updateMapElement(world,{type,id,tags:desired.tags,version:desired.version},createMeshGeometry);
    if(!result.applied){world.sourceMap=before;continue;}
    logos?.invalidate();logos?.publishBatch({genericLogoCandidates:result.genericLogoCandidates,mapFeatures:[]});
   }catch(error){world.sourceMap=before;console.warn('Unified modification update failed',error);}
  }
  Object.defineProperty(world.sourceMap,'komorebiV3Modified',{value:tracked,configurable:true});
 }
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
 // Reuse the startup planner for v3 creations, with ownership determined
 // by the same footprint policy as the normal storefront renderer.
 if(source==='new'&&world.sourceMap.tile){
  const records=listOsmChanges({storage}).filter(e=>e.operation==='create');
  const grid=createTileGrid(world.sourceMap.tile);
  const originals=[...(world.sourceMap.osmSourceElements?.values()||[])];
  const plan=planOsmChanges(originals,records,{source,containsPosition:p=>{
   const [x,z]=grid.xy(p);return x>=-1000&&x<1000&&z>-1000&&z<=1000;
  }});
  const nodes=plan.elements.slice(originals.length);
  const base=world.sourceMap.elements.filter(e=>!e.komorebiDraft&&!e.komorebiV3Creation&&!(e.type==='node'&&nodes.some(n=>String(n.id)===String(e.id))));
  const owners=collectBuildingTenants(base.concat(nodes),world.coordinates.xy,1030);
  const assigned=new Set();
  const byId=new Map(nodes.map(e=>[String(e.id),e]));
  for(const [id,tenants] of owners){
   for(const t of tenants){
    const node=t.type==='node'?byId.get(String(t.id)):null;
    if(!node)continue;
    assigned.add(String(node.id));
    const owner='way:'+id,identity='v3:'+node.id;
    for(const [key,e] of wanted)if(String(e.id)===String(node.id))wanted.delete(key);
    wanted.set(identity,{...node,komorebiDraft:identity,komorebiOwner:owner,komorebiV3Creation:true});
   }
  }
  // Standalone facilities have no building mesh to refresh, but still
  // belong to the source map and registered POI directory.
  for(const node of nodes){
   if(assigned.has(String(node.id)))continue;
   wanted.set('v3:'+node.id,{...node,komorebiV3Creation:true});
  }
 }
 const previous=world.sourceMap.elements.filter(e=>e.komorebiDraft||e.komorebiV3Creation);
 if(!world.ready){world.sourceMap.elements=world.sourceMap.elements.filter(e=>!e.komorebiDraft&&!e.komorebiV3Creation).concat([...wanted.values()]);return;}
 const standaloneOld=previous.filter(e=>e.komorebiV3Creation&&!e.komorebiOwner);
 const standaloneNext=[...wanted.values()].filter(e=>e.komorebiV3Creation&&!e.komorebiOwner);
 if(JSON.stringify(standaloneOld)!==JSON.stringify(standaloneNext)){
  const ids=new Set([...standaloneOld,...standaloneNext].map(e=>String(e.id)));
  world.sourceMap.elements=world.sourceMap.elements.filter(e=>!standaloneOld.includes(e)).concat(standaloneNext);
  world.labels=world.labels.filter(l=>l.kind!=='poi'||!ids.has(String(l.osmId)));
  for(const e of standaloneNext){const label=registeredNodeLabel(e,world.coordinates.xy);if(label)world.labels.push(label);}
 }
 const affected=new Set([...previous,...wanted.values()].map(e=>e.komorebiOwner));
 for(const owner of affected){
  if(!owner)continue;
  const old=previous.filter(e=>e.komorebiOwner===owner),next=[...wanted.values()].filter(e=>e.komorebiOwner===owner);
  if(JSON.stringify(old)===JSON.stringify(next))continue;
  const [type,id]=owner.split(':');
  const building=world.sourceMap.elements.find(e=>e.type===type&&String(e.id)===id);
  if(!building)continue;
  const original=world.sourceMap;
  const staged=Object.defineProperties({},Object.getOwnPropertyDescriptors(original));
  staged.elements=original.elements.filter(e=>e.komorebiOwner!==owner&&!(e.komorebiV3Creation&&next.some(n=>String(n.id)===String(e.id)))).concat(next);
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
 const deleted=e=>{if((e.detail?.key?.startsWith('komorebi:floor-node-drafts:v1:')||e.detail?.key?.startsWith('komorebi3d:osm-changes:v3:')))sync();};
 const storage=e=>{if(e.key===null||(e.key?.startsWith('komorebi:floor-node-drafts:v1:')||e.key?.startsWith('komorebi3d:osm-changes:v3:')))sync();};
 target.addEventListener('komorebi:local-storage-mutated',changed);target.addEventListener('komorebi:floor-drafts-changed',changed);target.addEventListener('komorebi:local-storage-deleted',deleted);target.addEventListener('storage',storage);
 return ()=>{target.removeEventListener('komorebi:local-storage-mutated',changed);target.removeEventListener('komorebi:floor-drafts-changed',changed);target.removeEventListener('komorebi:local-storage-deleted',deleted);target.removeEventListener('storage',storage);};
}
