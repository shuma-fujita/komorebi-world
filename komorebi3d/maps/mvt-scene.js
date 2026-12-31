import {buildingOwners,prepareMvtBuildInput} from './mvt-build-input.js';
import {createMvtRenderFrame} from './mvt-render-frame.js';
import {createMapBuildSteps} from './map-builder.js';
// A transactional scene: a previous complete scene remains visible until
// the next set of visible tiles is built. Reuse only identical ownership.
export function createMvtScene({origin,createGeometry,releaseGeometry,onChange=()=>{},yieldFrame=()=>new Promise(r=>requestAnimationFrame(r)),buildSteps=createMapBuildSteps}){
 const chart=createMvtRenderFrame(origin);
 let active=new Map(),desired=[],revision=0,running=false,closed=false,serial=0;
 const signature=tiles=>tiles.map(t=>t.z+'/'+t.x+'/'+t.y).sort().join('|');
 let requestedSignature=null;
 function release(entry){for(const g of entry.geometry)releaseGeometry(g)}
 function state(){return {tiles:[...active.keys()],geometry:[...active.values()].flatMap(v=>v.geometry),faces:[...active.values()].flatMap(v=>v.faces),features:[...active.values()].flatMap(v=>v.features),buildingCount:[...active.values()].reduce((n,v)=>n+v.count,0),buildingKeys:[...active.values()].flatMap(v=>v.buildingKeys)}}
 async function build(tile,owners,token){
  const key=tile.z+'/'+tile.x+'/'+tile.y;
  const input=prepareMvtBuildInput(tile,{ownsBuilding:(id,k)=>owners.get(id)===k});
  const transform=chart.tileTransform(input.map.tile),entry={tile,geometry:[],faces:[],features:[],count:0,buildingKeys:[],ownership:ownership(tile,owners)};
  const steps=buildSteps(input.map,{halfSize:input.halfSize,timeBatched:true,splitPreparation:true});
  let control,clock=performance.now();
  try{
   for(;;){
    if(closed||token!==revision){steps.return?.();release(entry);return null}
    const r=steps.next(control);control=undefined;
    if(r.done){entry.count=r.value.counts.buildings;entry.features=(r.value.mapFeatures||[]).map(f=>({...f,points:f.points.map(([x,z])=>{const p=transform.point([x,0,z]);return [p[0],p[2]]})}));return entry}
    const s=r.value;
    if(s.type==='batch'){
     for(const m of s.batch.meshes)if(m.positions.length)entry.geometry.push(createGeometry({id:'mvt-scene:'+ ++serial,...transform.mesh(m)}));
     for(const slice of s.batch.buildingSlices||[])entry.buildingKeys.push(slice.osmKey);
     entry.faces.push(...(s.batch.texturedFaces||[]).map(transform.face));
    }
    if(s.type==='feature'&&performance.now()-clock>=6)control={flush:true,playerX:0,playerZ:0};
    if(s.type==='batch'||s.type==='preparation'||performance.now()-clock>=6){await yieldFrame();clock=performance.now()}
   }
  }catch(e){steps.return?.();release(entry);throw e}
 }
 function ownership(tile,owners){
  const k=tile.z+'/'+tile.x+'/'+tile.y;
  return (tile.layers.buildings||[]).map(f=>f.osmType+'/'+f.osmId).filter(id=>owners.get(id)===k).sort().join('|');
 }
 async function pump(){
  if(running||closed)return;running=true;
  try{
   while(!closed){
    const token=revision,tiles=desired,owners=buildingOwners(tiles),next=new Map(),created=[];
    try{
     for(const tile of tiles){
      if(closed||token!==revision)break;
      const k=tile.z+'/'+tile.x+'/'+tile.y,old=active.get(k);
      if(old?.tile===tile&&old.ownership===ownership(tile,owners)){next.set(k,old);continue}
      const entry=await build(tile,owners,token);if(!entry)break;
      next.set(k,entry);created.push(entry);
     }
     if(closed||token!==revision){created.forEach(release);continue}
     const previous=active;active=next;
     try{onChange({...state(),status:'ready'})}finally{for(const [k,v] of previous)if(active.get(k)!==v)release(v)}
     break;
    }catch(error){created.filter(v=>![...active.values()].includes(v)).forEach(release);if(!closed)onChange({...state(),status:'error',error:String(error?.message||error)});break}
   }
  }finally{running=false}
 }
 return {
  update(tiles){
   if(closed)return;
   const sig=signature(tiles);
   if(sig===requestedSignature&&tiles.every(t=>desired.includes(t)))return;
   requestedSignature=sig;desired=[...tiles];revision++;void pump();
  },
  getState:state,
  dispose(){if(closed)return;closed=true;revision++;for(const v of active.values())release(v);active.clear();desired=[];}
 };
}
