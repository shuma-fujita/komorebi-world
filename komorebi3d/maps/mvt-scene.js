import {preferredBuildingOwners,ownedBuildingIds,sceneTileKey} from './mvt-scene-ownership.js';
import {prepareMvtBuildInput} from './mvt-build-input.js';
import {createMvtRenderFrame} from './mvt-render-frame.js';
import {createMapBuildSteps} from './map-builder.js';
import {shouldReprioritize} from './map-priority.js';

// Merge feature frontiers, not entire tile builds. Each suspended generator
// retains its preparation, completed meshes and unprocessed feature queue.
// Tile coordinates are used only for decoding, clipping and source residency.
export function createMvtScene({origin,createGeometry,releaseGeometry,onChange=()=>{},yieldFrame=()=>new Promise(r=>requestAnimationFrame(r)),buildSteps=createMapBuildSteps,diagnostics=false}){
 const chart=createMvtRenderFrame(origin);
 const jobs=new Map();
 let desired=[],complete=false,running=false,closed=false,serial=0,revision=0,failed=false;
 let focus={lat:origin.latitude,lon:origin.longitude};
 const refreshCycle=new Set();
 const metrics={processed:0,steps:0,prioritySteps:0,priorityMs:0,prepareMs:0,featureMs:0,batchMs:0,maxStepMs:0,reconcileStarts:0,reconcileCancels:0,capSkips:0,lastProgress:performance.now(),error:null};
 let phase='idle';
 const key=sceneTileKey;
 const chartPoint=p=>chart.geodeticPoint(p);
 const local=j=>j.transform.geodeticPoint(focus);
 const state=()=>{const a=[...jobs.values()];return {tiles:a.filter(j=>j.geometry.length).map(j=>key(j.tile)),geometry:a.flatMap(j=>j.geometry),faces:a.flatMap(j=>j.faces),features:a.flatMap(j=>j.features),buildingCount:a.reduce((n,j)=>n+j.count,0),buildingKeys:a.flatMap(j=>j.buildingKeys)}};
 function publish(pending=true){if(!closed)onChange({...state(),status:'ready',pending})}
 function release(j){j.steps.return?.();for(const g of j.geometry)releaseGeometry(g);j.geometry=[];}
 function make(tile,owners){
  const input=prepareMvtBuildInput(tile,{ownsBuilding:(id,k)=>owners.get(id)===k});
  const transform=chart.tileTransform(input.map.tile),[priorityX,priorityZ]=transform.geodeticPoint(focus);
  const steps=buildSteps(input.map,{halfSize:input.halfSize,priorityX,priorityZ,timeBatched:true,splitPreparation:true,cooperativePriority:true});
  return {tile,transform,steps,event:null,done:false,geometry:[],faces:[],features:[],count:0,buildingKeys:[],ownedIds:ownedBuildingIds(tile,owners),priorityX,priorityZ,processed:0,total:input.map.elements.length};
 }
 function convertFeature(j,f){return {...f,points:f.points.map(([x,z])=>{const p=j.transform.point([x,0,z]);return [p[0],p[2]]})}}
 function advance(j,control){
  const started=diagnostics?performance.now():0,previous=j.event?.type;
  const r=j.steps.next(control);
  if(diagnostics){const ms=performance.now()-started;metrics.steps++;metrics.maxStepMs=Math.max(metrics.maxStepMs,ms);const type=r.value?.type;if(type==='priority'||previous==='priority'||control?.reprioritize){metrics.prioritySteps++;metrics.priorityMs+=ms;}else if(type==='preparation'||!previous)metrics.prepareMs+=ms;else if(type==='feature')metrics.featureMs+=ms;}
  if(r.done){j.done=true;j.event=null;j.count=r.value.counts.buildings;j.features=(r.value.mapFeatures||[]).map(f=>convertFeature(j,f));return}
  const e=j.event=r.value;
  if(e.type==='feature'){j.count=e.counts?.buildings??j.count;j.processed=e.processed??j.processed+1;j.total=e.total??j.total;if(diagnostics){metrics.processed++;metrics.lastProgress=performance.now();}}
  if(e.type==='batch'){
   const batchStart=diagnostics?performance.now():0;
   for(const m of e.batch.meshes)if(m.positions.length)j.geometry.push(createGeometry({id:'mvt-scene:'+ ++serial,...j.transform.mesh(m)}));
   for(const slice of e.batch.buildingSlices||[])j.buildingKeys.push(slice.osmKey??slice.key);
   j.faces.push(...(e.batch.texturedFaces||[]).map(j.transform.face));
   j.features.push(...(e.batch.mapFeatures||[]).map(f=>convertFeature(j,f)));
   if(diagnostics)metrics.batchMs+=performance.now()-batchStart;
  }
 }
 function candidateDistance(j,point){
  const p=j.transform.point([j.event.x,0,j.event.z]);
  const d=(p[0]-point[0])**2+(p[2]-point[1])**2;
  return Number.isFinite(d)?d:Infinity;
 }
 function addReady(){
  for(const tile of desired){
   if(jobs.has(key(tile)))continue;
   if(jobs.size>=18){if(diagnostics)metrics.capSkips++;continue;}
   const owners=preferredBuildingOwners([...jobs.values()].map(j=>j.tile).concat(tile),jobs);
   jobs.set(key(tile),make(tile,owners));
  }
 }
 function refresh(j){
  const [x,z]=local(j);
  if(!shouldReprioritize(j.priorityX,j.priorityZ,x,z))return false;
  j.priorityX=x;j.priorityZ=z;
  advance(j,{reprioritize:true,playerX:x,playerZ:z});return true;
 }
 // Reconcile departing footprint owners only after replacement data is ready.
 // Replacement generators are isolated until the atomic ownership transfer.
 async function reconcile(token){
  if(diagnostics)metrics.reconcileStarts++;
  let committed=false;
  const owners=preferredBuildingOwners(desired,jobs),next=new Map(),created=[];
  try{
   for(const tile of desired){
    if(closed||token!==revision)return false;
    const k=key(tile),old=jobs.get(k),ids=ownedBuildingIds(tile,owners);
    if(old?.done&&old.tile===tile&&old.ownedIds.join('|')===ids.join('|')){next.set(k,old);continue}
    const j=make(tile,owners);created.push(j);let clock=performance.now();
    while(!j.done){
     if(closed||token!==revision)return false;
     const [x,z]=local(j);
     advance(j,j.event?.type==='feature'?{flush:performance.now()-clock>=6,playerX:x,playerZ:z}:undefined);
     if(j.event?.type==='batch'||j.event?.type==='preparation'||performance.now()-clock>=6){await yieldFrame();clock=performance.now()}
    }
    next.set(k,j);
   }
   if(closed||token!==revision)return false;
   const previous=[...jobs];jobs.clear();for(const [k,j] of next)jobs.set(k,j);
   committed=true;publish(false);for(const [k,j] of previous)if(jobs.get(k)!==j)release(j);
   return true;
  }finally{if(diagnostics&&!committed)metrics.reconcileCancels++;for(const j of created)if(jobs.get(key(j.tile))!==j)release(j)}
 }
 async function pump(){
  if(running||closed||failed)return;running=true;
  try{
   while(!closed){
    addReady();
    const wanted=new Set(desired.map(key));
    const pending=[...jobs.values()].filter(j=>wanted.has(key(j.tile))&&!j.done);
    // Use the same frame budget for cooperative preparation, sorting and
    // generation. A generator yield is a checkpoint, not a frame boundary.
    if(pending.length){
     const clock=performance.now(),deadline=clock+6,maintenanceDeadline=clock+2;
     const point=chartPoint(focus),touched=new Set();
     // Continue one maintenance stream at a time. Never block ready feature
     // frontiers on all other sources finishing their preparation or sorting.
     let maintenance=pending.find(j=>j.event?.type!=='candidate');
     if(!maintenance){
      maintenance=pending.find(j=>!refreshCycle.has(j)&&(()=>{const [x,z]=local(j);return shouldReprioritize(j.priorityX,j.priorityZ,x,z)})());
      if(maintenance){phase='priority';refreshCycle.add(maintenance);refresh(maintenance);}
     }
     if(maintenance){
      phase='prepare:'+String(maintenance.event?.type??'start');
      do{
       if(maintenance.done||maintenance.event?.type==='candidate')break;
       advance(maintenance,maintenance.event?.type==='feature'?{flush:true}:undefined);
      }while(!closed&&performance.now()<maintenanceDeadline);
     }
     let generated=false;
     // Even if maintenance exhausted the budget, allow one complete feature
     // when a frontier is ready. Single synchronous operations can overrun.
     for(;;){
      if(closed)break;
      const candidates=pending.filter(j=>!j.done&&j.event?.type==='candidate');
      if(!candidates.length)break;
      if(generated&&performance.now()>=deadline)break;
      candidates.sort((a,b)=>candidateDistance(a,point)-candidateDistance(b,point));
      const j=candidates[0];phase='generate';advance(j);touched.add(j);
      if(j.event?.type==='feature'){generated=true;advance(j,{flush:false});}
      // Allow non-feature events from custom generators without spinning.
      else if(j.event?.type==='candidate')break;
     }
     if(generated){
      // A completed sorting cycle may be repeated only after real work.
      // Preserve the lock for any source still in the middle of a sort.
      for(const j of refreshCycle)if(j.event?.type==='candidate'||j.done)refreshCycle.delete(j);
     }
     for(const j of touched)if(!j.done&&j.event?.type==='candidate')advance(j,{flushOnly:true});
     publish();await yieldFrame();continue;
    }
    if(complete){phase='reconcile';const token=revision;if(await reconcile(token))break;continue}
    break;
   }
  }catch(error){failed=true;metrics.error=String(error?.stack||error);if(!closed)onChange({...state(),status:'error',error:String(error?.message||error)})}
  finally{running=false;phase=failed?'error':'idle'}
 }
 return {
  update(tiles,{complete:ready=true}={}){
   if(closed)return;
   if(ready===complete&&tiles.length===desired.length&&tiles.every((t,i)=>t===desired[i]))return;
   // A change of priority order is not a change of source membership.
   // Never invalidate an ownership transfer merely because the player moved.
   const membershipChanged=tiles.length!==desired.length||tiles.some(t=>!desired.includes(t));
   if(membershipChanged||ready!==complete)revision++;
   desired=[...tiles];complete=ready;failed=false;void pump();
  },
  setFocus(p){focus={...p}},
  getState:state,
  getDiagnostics(){const wanted=new Set(desired.map(key));return {...metrics,phase,running,failed,complete,revision,desired:[...wanted],jobs:[...jobs.values()].map(j=>({key:key(j.tile),wanted:wanted.has(key(j.tile)),done:j.done,phase:j.event?.type??'none',processed:j.processed,total:j.total,meshes:j.geometry.length})),unadmitted:desired.filter(t=>!jobs.has(key(t))).map(key),lastProgressAgoMs:performance.now()-metrics.lastProgress};},
  dispose(){if(closed)return;closed=true;revision++;for(const j of jobs.values())release(j);jobs.clear();desired=[];}
 };
}
