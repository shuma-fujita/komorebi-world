import {preferredBuildingOwners,ownedBuildingIds,sceneTileKey} from './mvt-scene-ownership.js';
import {prepareMvtBuildInput} from './mvt-build-input.js';
import {createMvtRenderFrame} from './mvt-render-frame.js';
import {createMapBuildSteps} from './map-builder.js';
// Publish newly ready tiles individually. Existing owners remain visible until
// any necessary ownership transfers can be committed together.
export function createMvtScene({origin,createGeometry,releaseGeometry,onChange=()=>{},yieldFrame=()=>new Promise(r=>requestAnimationFrame(r)),buildSteps=createMapBuildSteps}){
 const chart=createMvtRenderFrame(origin);
 let active=new Map(),desired=[],revision=0,running=false,closed=false,serial=0;
 const signature=tiles=>tiles.map(t=>t.z+'/'+t.x+'/'+t.y).sort().join('|');
 let requestedSignature=null,complete=true,partial=null,focus={lat:origin.latitude,lon:origin.longitude};
 function release(entry){for(const g of entry.geometry)releaseGeometry(g)}
 function state(){const entries=[...active.values(),...(partial?[partial]:[])];return {tiles:entries.map(e=>sceneTileKey(e.tile)),geometry:entries.flatMap(v=>v.geometry),faces:entries.flatMap(v=>v.faces),features:entries.flatMap(v=>v.features),buildingCount:entries.reduce((n,v)=>n+v.count,0),buildingKeys:entries.flatMap(v=>v.buildingKeys)}}
 async function build(tile,owners,token,progressive=false){
  const key=tile.z+'/'+tile.x+'/'+tile.y;
  const input=prepareMvtBuildInput(tile,{ownsBuilding:(id,k)=>owners.get(id)===k});
  const transform=chart.tileTransform(input.map.tile),entry={tile,geometry:[],faces:[],features:[],count:0,buildingKeys:[],ownedIds:ownedBuildingIds(tile,owners)};
  const local=()=>transform.geodeticPoint(focus);
  const [priorityX,priorityZ]=local();
  const steps=buildSteps(input.map,{halfSize:input.halfSize,priorityX,priorityZ,timeBatched:true,splitPreparation:true});
  const convertFeature=f=>({...f,points:f.points.map(([x,z])=>{const p=transform.point([x,0,z]);return [p[0],p[2]]})});
  function discard(){if(partial===entry){partial=null;if(!closed)onChange({...state(),status:'ready',pending:true});}release(entry)}
  let control,clock=performance.now();
  try{
   for(;;){
    if(closed||token!==revision){steps.return?.();discard();return null}
    const r=steps.next(control);control=undefined;
    if(r.done){entry.count=r.value.counts.buildings;entry.features=(r.value.mapFeatures||[]).map(convertFeature);if(partial===entry)partial=null;return entry}
    const s=r.value;
    if(s.type==='batch'){
     for(const m of s.batch.meshes)if(m.positions.length)entry.geometry.push(createGeometry({id:'mvt-scene:'+ ++serial,...transform.mesh(m)}));
     for(const slice of s.batch.buildingSlices||[])entry.buildingKeys.push(slice.osmKey??slice.key);
     entry.faces.push(...(s.batch.texturedFaces||[]).map(transform.face));
     if(progressive){entry.features.push(...(s.batch.mapFeatures||[]).map(convertFeature));partial=entry;onChange({...state(),status:'ready',pending:true});}
    }
    if(s.type==='feature'){entry.count=s.counts?.buildings??entry.count;if(performance.now()-clock>=6){const [playerX,playerZ]=local();control={flush:true,playerX,playerZ};}}
    if(s.type==='batch'||s.type==='preparation'||performance.now()-clock>=6){await yieldFrame();clock=performance.now()}
   }
  }catch(e){steps.return?.();discard();throw e}
 }
 function sameOwnership(entry,tile,owners){
  return entry.tile===tile&&entry.ownedIds.join('|')===ownedBuildingIds(tile,owners).join('|');
 }
 function publish(next,pending){
  const previous=active;active=next;
  try{onChange({...state(),status:'ready',pending})}
  finally{for(const [key,entry] of previous)if(active.get(key)!==entry)release(entry)}
 }
 async function pump(){
  if(running||closed)return;running=true;
  try{
   while(!closed){
    const token=revision,tiles=desired,allReady=complete;
    // The old scene is retained during loading, but cap temporary expansion.
    // Once the target is complete, reconcile and trim atomically.
    const maxResident=Math.max(18,tiles.length*2);
    try{
     for(const tile of tiles){
      if(closed||token!==revision)break;
      const key=sceneTileKey(tile);
      if(active.has(key)||active.size>=maxResident)continue;
      const union=[...active.values()].map(e=>e.tile).concat(tile);
      const owners=preferredBuildingOwners(union,active);
      const entry=await build(tile,owners,token,true);
      if(!entry)break;
      if(closed||token!==revision){release(entry);break}
      const next=new Map(active);next.set(key,entry);publish(next,true);
     }
     if(closed||token!==revision)continue;
     if(tiles!==desired||allReady!==complete)continue;
     if(!allReady)break;
     const owners=preferredBuildingOwners(tiles,active),next=new Map(),created=[];
     try{
      for(const tile of tiles){
       if(closed||token!==revision)break;
       const key=sceneTileKey(tile),old=active.get(key);
       if(old&&sameOwnership(old,tile,owners)){next.set(key,old);continue}
       const entry=await build(tile,owners,token);if(!entry)break;
       next.set(key,entry);created.push(entry);
      }
      if(closed||token!==revision||tiles!==desired||allReady!==complete){created.forEach(release);continue}
      publish(next,false);break;
     }catch(error){created.filter(e=>![...active.values()].includes(e)).forEach(release);throw error}
    }catch(error){
     if(closed)break;
     if(token!==revision)continue;
     requestedSignature=null;onChange({...state(),status:'error',error:String(error?.message||error)});break;
    }
   }
  }finally{running=false}
 }
 return {
  update(tiles,{complete:allReady=true}={}){
   if(closed)return;
   const sig=signature(tiles);
   if(sig===requestedSignature&&allReady===complete&&tiles.every(t=>desired.includes(t)))return;
   // Adding decoded tiles to an unchanged target must not restart a build.
   if(desired.some(t=>!tiles.includes(t)))revision++;
   requestedSignature=sig;desired=[...tiles];complete=allReady;void pump();
  },
  setFocus(p){focus={...p}},
  getState:state,
  dispose(){if(closed)return;closed=true;revision++;for(const v of active.values())release(v);active.clear();desired=[];}
 };
}
