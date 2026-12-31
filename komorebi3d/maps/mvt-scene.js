import {preferredBuildingOwners,ownedBuildingIds,sceneTileKey} from './mvt-scene-ownership.js';
import {prepareMvtBuildInput} from './mvt-build-input.js';
import {createMvtRenderFrame} from './mvt-render-frame.js';
import {createMapBuildSteps} from './map-builder.js';
import {releasePublishedMeshData} from './map-geometry-share.js';
import {batchLogoGeometry,batchLogoFaces,applyMvtRemoteLogoPatch,replaceMvtBuildingShell} from './mvt-remote-logo.js';
import {rebuildOne} from './remote-logo-geometry.js';
import {createMapCoordinates} from './map-coordinates.js?v=wgs84-grid-20261210';
import {createRegistryCandidateCache} from './map-builder.js';
// Only ordinary building metadata changes are candidates for a local swap.
// Geometry, membership and facility changes retain the full reconciliation path.
export function localMvtBuildingChanges(previous,next){
 if(previous.length!==next.length)return null;
 const keys=[];
 for(let i=0;i<previous.length;i++){
  const a=previous[i],b=next[i];
  if(JSON.stringify(a)===JSON.stringify(b))continue;
  if(a.type!==b.type||a.id!==b.id||!a.tags?.building||!b.tags?.building)return null;
  const {tags:at,version:av,...ag}=a,{tags:bt,version:bv,...bg}=b;
  if(JSON.stringify(ag)!==JSON.stringify(bg))return null;
  // Restrict the fast path to height/appearance metadata, not ownership,
  // facility matching, footprint classification or transport semantics.
  const allowed=new Set(['height','building:levels','building:colour','roof:colour','roof:height','roof:levels','roof:shape','min_height','building:min_level']);
  for(const tag of new Set([...Object.keys(at),...Object.keys(bt)]))
   if(at[tag]!==bt[tag]&&!allowed.has(tag))return null;
  const key=a.type+'/'+a.id;
  if(keys.includes(key))return null;
  keys.push(key);
 }
 return keys;
}
function lateIndex(job){return job.logoIndex??=createRegistryCandidateCache(job.renderInput,job.halfSize);}
import {shouldReprioritize,priorityDistanceSq,comparePriority,transformHorizontalBounds,boundsDistanceSq,residencyGroup} from './map-priority.js';

// Merge feature frontiers, not entire tile builds. Each suspended generator
// retains its preparation, completed meshes and unprocessed feature queue.
// Tile coordinates are used only for decoding, clipping and source residency.
export function createMvtScene({origin,createGeometry,releaseGeometry,onChange=()=>{},yieldFrame=()=>new Promise(r=>requestAnimationFrame(r)),buildSteps=createMapBuildSteps,diagnostics=false,onTrace=null,radiusM=null,batchCellM=200,getSavedChanges=()=>[]}){
 const chart=createMvtRenderFrame(origin);
 const trace=onTrace?event=>onTrace({at:performance.now(),...event}):null;
 const selected=new WeakMap();
 const jobs=new Map();
 let desired=[],complete=false,running=false,closed=false,serial=0,revision=0,failed=false;
 let savedChanges=getSavedChanges(),savedSignature=JSON.stringify(savedChanges);
 let focus={lat:origin.latitude,lon:origin.longitude};
 const external=buildSteps===createMapBuildSteps;
 if(radiusM!==null&&(!external||!Number.isFinite(radiusM)||radiusM<=0))throw new RangeError('Invalid MVT scene radius');
 const inRange=(e,p)=>{const d=boundsDistanceSq(e.bounds,...p);return radiusM===null||d===null||d<=radiusM*radiusM;};
 // Small retention hysteresis applies to already generated render batches only.
 const retentionMarginM=30;
 if(!Number.isFinite(batchCellM)||batchCellM<=0)throw new RangeError('Invalid batchCellM');
 let lastWake=null;
 let queue=[],cursor=0,queueDirty=true,queueFocus=null;
 const metrics={processed:0,steps:0,prioritySteps:0,priorityMs:0,prepareMs:0,featureMs:0,batchMs:0,maxStepMs:0,reconcileStarts:0,reconcileCancels:0,capSkips:0,unlocated:0,lastProgress:performance.now(),error:null,retiredBatches:0,evictedBatches:0,requeuedFeatures:0};
 let phase='idle';
 const key=sceneTileKey;
 const chartPoint=p=>chart.geodeticPoint(p);
 const local=j=>j.transform.geodeticPoint(focus);
 const activeBatches=j=>j.batches.filter(b=>b.active);
 const state=()=>{const a=[...jobs.values()];
  if(radiusM===null)return {tiles:a.filter(j=>j.geometry.length).map(j=>key(j.tile)),geometry:a.flatMap(j=>j.geometry),faces:a.flatMap(j=>j.faces),features:a.flatMap(j=>j.features),buildingCount:a.reduce((n,j)=>n+j.count,0),buildingKeys:a.flatMap(j=>j.buildingKeys),logoCandidates:a.flatMap(j=>j.logoCandidates)};
  const batches=a.flatMap(activeBatches),buildingKeys=batches.flatMap(b=>b.buildingKeys);
  return {tiles:a.filter(j=>activeBatches(j).some(b=>b.geometry.length)).map(j=>key(j.tile)),geometry:batches.flatMap(batchLogoGeometry),faces:batches.flatMap(batchLogoFaces),features:batches.flatMap(b=>b.features),buildingCount:buildingKeys.length,buildingKeys,logoCandidates:batches.flatMap(b=>b.logoCandidates)};
 };
 // Retire complete distant batches, including the CPU vertex copies.
 // Keep source preparation and requeue only their exact source indices.
 function refreshResidency(){
  if(radiusM===null)return false;
  const point=chartPoint(focus);let changed=false;
  for(const j of jobs.values()){
   const keep=[];
   for(const b of j.batches){
    const distance=boundsDistanceSq(b.bounds,...point);
    if(distance===null||distance<=(radiusM+retentionMarginM)**2){keep.push(b);continue;}
    for(const g of batchLogoGeometry(b))releaseGeometry(g);
    for(const i of b.indices){j.consumed.delete(i);j.forget.add(i);metrics.requeuedFeatures++;}
    b.geometry.length=0;b.faces.length=0;b.features.length=0;b.buildingKeys.length=0;b.buildingSlices.length=0;b.logoCandidates.length=0;b.localFeatures.length=0;b.logoState?.clear();
    metrics.retiredBatches++;metrics.evictedBatches++;changed=true;queueDirty=true;
   }
   j.batches=keep;
  }
  return changed;
 }
 function publish(pending=true){if(!closed){refreshResidency();const snapshot=state();if(trace)trace({event:'publish',pending,buildings:snapshot.buildingCount,features:snapshot.features.length,meshes:snapshot.geometry.length});onChange({...snapshot,status:'ready',pending})}}
 function release(j){j.steps.return?.();for(const g of radiusM===null?j.geometry:activeBatches(j).flatMap(batchLogoGeometry))releaseGeometry(g);j.geometry=[];j.batches=[];j.faces=[];j.features=[];j.logoCandidates=[];j.renderInput=null;}
 function make(tile,owners){
  const input=prepareMvtBuildInput(tile,{ownsBuilding:(id,k)=>owners.get(id)===k,changes:savedChanges});
  const transform=chart.tileTransform(input.map.tile),[priorityX,priorityZ]=transform.geodeticPoint(focus);
  const steps=buildSteps(input.map,{halfSize:input.halfSize,priorityX,priorityZ,timeBatched:true,splitPreparation:true,cooperativePriority:true,externalPriority:external,streamingResidency:radiusM!==null});
  return {tile,transform,steps,halfSize:input.halfSize,renderInput:input.map,source:trace?input.map.elements:null,event:null,done:false,forget:new Set(),batchGroup:null,batches:[],geometry:[],faces:[],features:[],logoCandidates:[],count:0,buildingKeys:[],ownedIds:ownedBuildingIds(tile,owners),priorityX,priorityZ,processed:0,total:input.map.elements.length};
 }
 function convertFeature(j,f){return {...f,points:f.points.map(([x,z])=>{const p=j.transform.point([x,0,z]);return [p[0],p[2]]})}}
 function advance(j,control){
  const started=diagnostics?performance.now():0,previous=j.event?.type;
  const r=j.steps.next(control);
  if(diagnostics){const ms=performance.now()-started;metrics.steps++;metrics.maxStepMs=Math.max(metrics.maxStepMs,ms);const type=r.value?.type;if(type==='priority'||previous==='priority'||control?.reprioritize){metrics.prioritySteps++;metrics.priorityMs+=ms;}else if(type==='preparation'||!previous)metrics.prepareMs+=ms;else if(type==='feature')metrics.featureMs+=ms;}
  if(r.done){j.done=true;j.event=null;j.count=r.value.counts.buildings;if(radiusM===null)j.features=(r.value.mapFeatures||[]).map(f=>convertFeature(j,f));return}
  const e=j.event=r.value;
  if(e.type==='external'&&e.entries&&!j.entries){
   j.entries=e.entries.map(e=>{
    if(!Number.isFinite(e.x)||!Number.isFinite(e.z)){
     if(diagnostics)metrics.unlocated++;
     if(trace){const item=j.source[e.index];trace({event:'unlocated',tile:key(j.tile),index:e.index,key:item.type+'/'+item.id,tags:item.tags});}
     // Preserve the common priority policy: unknown location sorts last.
     // Never feed an invalid coordinate into a physical frame transform.
     return {job:j,index:e.index,x:NaN,z:NaN,bounds:null};
    }
    const p=j.transform.point([e.x,0,e.z]);return {job:j,index:e.index,x:p[0],z:p[2],bounds:transformHorizontalBounds(e.bounds,j.transform.point)};
   });j.consumed=new Set();queueDirty=true;
  }
  if(e.type==='feature'&&trace){const item=selected.get(j);if(item)trace({event:'generated',...item,processed:e.processed,buildings:e.counts?.buildings,roads:e.counts?.roads,rails:e.counts?.rails});}
  if(e.type==='feature'){j.count=e.counts?.buildings??j.count;j.processed=e.processed??j.processed+1;j.total=e.total??j.total;if(diagnostics){metrics.processed++;metrics.lastProgress=performance.now();}}
  if(e.type==='batch'){
   j.batchGroup=null;
   const batchStart=diagnostics?performance.now():0;
   if(trace){const point=chartPoint(focus);trace({event:'batch',tile:key(j.tile),processed:e.processed,meshes:e.batch.meshes.length,buildings:(e.batch.buildingSlices||[]).map(s=>s.osmKey),features:(e.batch.mapFeatures||[]).map(f=>{const p=convertFeature(j,f).points;const xs=p.map(p=>p[0]),zs=p.map(p=>p[1]);const x=(Math.min(...xs)+Math.max(...xs))/2,z=(Math.min(...zs)+Math.max(...zs))/2;return {type:f.type,key:f.osmType+'/'+f.osmId,x,z,distance:Math.hypot(x-point[0],z-point[1])};})});}
   const geometry=e.batch.meshes.filter(m=>m.positions.length).map(m=>createGeometry({id:'mvt-scene:'+ ++serial,...j.transform.mesh(m)}));
   const buildingKeys=(e.batch.buildingSlices||[]).map(slice=>slice.osmKey??slice.key);
    // Retain only building-to-GPU subranges, not a second copy of vertex arrays.
    // The referenced renderInput is reconstructed from quantized MVT and MUST
    // never be exposed to the authoritative OSM editor/save pipeline.
    const buildingSlices=(e.batch.buildingSlices||[]).map(({osmKey,meshIndex,start,end})=>({osmKey,meshIndex,start,end}));
   const faces=(e.batch.texturedFaces||[]).map(j.transform.face),features=(e.batch.mapFeatures||[]).map(f=>convertFeature(j,f)),localFeatures=e.batch.mapFeatures||[];
    // MVT must preserve shared-builder logo candidates as tile-owned render
    // inputs. These follow the same spatial residency as the building batches;
    // coordinates are transformed once into the common scene chart.
    const late=lateIndex(j)?.candidates(localFeatures)||[];
    const logoCandidates=[...(e.batch.genericLogoCandidates||[]),...late].map(candidate=>{
     const p=j.transform.point([candidate.centerX,0,candidate.centerZ]);
     return {...candidate,centerX:p[0],centerZ:p[2]};
    });
   if(radiusM===null){j.geometry.push(...geometry);j.buildingKeys.push(...buildingKeys);j.faces.push(...faces);j.features.push(...features);j.logoCandidates.push(...logoCandidates);}
   else {
    const entries=(e.batch.sourceIndices||[]).map(i=>j.entries?.[i]?.bounds);
    let bounds=null;
    if(entries.length&&entries.every(Boolean)){
     bounds=[Infinity,-Infinity,Infinity,-Infinity];
     for(const b of entries){bounds[0]=Math.min(bounds[0],b[0]);bounds[1]=Math.max(bounds[1],b[1]);bounds[2]=Math.min(bounds[2],b[2]);bounds[3]=Math.max(bounds[3],b[3]);}
     // Include rendered extents, e.g. road width, not merely OSM centerlines.
     for(const g of geometry)for(let i=0;i<g.positions.length;i+=3){const x=g.positions[i],z=g.positions[i+2];bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.max(bounds[1],x);bounds[2]=Math.min(bounds[2],z);bounds[3]=Math.max(bounds[3],z);}
    }
    j.batches.push({active:true,bounds,indices:e.batch.sourceIndices||[],geometry,faces,features,localFeatures:[...localFeatures],buildingKeys,buildingSlices,logoCandidates});
    // The streaming scene has copied these arrays. Avoid retaining a second
    // complete raw vertex set in the suspended shared builder.
    releasePublishedMeshData(e.batch);
   }
   if(diagnostics)metrics.batchMs+=performance.now()-batchStart;
  }
 }
 // Flush before adding an unrelated spatial group to the mutable builder.
 // The flush itself is a cooperative checkpoint; the selected entry stays queued.
 function prepareGroup(j,e){
  if(radiusM===null)return true;
  const group=residencyGroup(e.bounds,e.index,batchCellM);
  if(j.batchGroup!==null&&j.batchGroup!==group){
   advance(j,{flushOnly:true});
   if(j.event?.type==='batch')advance(j);
   if(j.event?.type!=='external')return false;
  }
  j.batchGroup=group;return true;
 }
 function candidateDistance(j,point){
  if(!Number.isFinite(j.event.x)||!Number.isFinite(j.event.z))return Infinity;
  const p=j.transform.point([j.event.x,0,j.event.z]);
  const d=(p[0]-point[0])**2+(p[2]-point[1])**2;
  return Number.isFinite(d)?d:Infinity;
 }
 function addReady(){
  for(const tile of desired){
   if(jobs.has(key(tile)))continue;
   if(jobs.size>=Math.max(18,desired.length*2)){if(diagnostics)metrics.capSkips++;continue;}
   const owners=preferredBuildingOwners([...jobs.values()].map(j=>j.tile).concat(tile),jobs);
   jobs.set(key(tile),make(tile,owners));queueDirty=true;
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
    if(old&&(old.done||radiusM!==null)&&!old.savedChangesDirty&&old.tile===tile&&old.ownedIds.join('|')===ids.join('|')){next.set(k,old);continue}
    const j=make(tile,owners);created.push(j);let clock=performance.now();
    while(!j.done){
     if(closed||token!==revision)return false;
     const [x,z]=local(j);
     if(j.event?.type==='external'){
      const point=chartPoint(focus),entry=j.entries.filter(e=>!j.consumed.has(e.index)&&inRange(e,point)).sort((a,b)=>priorityDistanceSq(a.x,a.z,...point)-priorityDistanceSq(b.x,b.z,...point)||a.index-b.index)[0];
      if(!entry){advance(j,{flushOnly:true});if(j.event?.type==='batch')advance(j);break;}
      if(!prepareGroup(j,entry))continue;
      j.consumed.add(entry.index);advance(j,{index:entry.index});
     }else advance(j,j.event?.type==='feature'?{flush:performance.now()-clock>=6,playerX:x,playerZ:z}:undefined);
     if(j.event?.type==='batch'||j.event?.type==='preparation'||performance.now()-clock>=6){await yieldFrame();clock=performance.now()}
    }
    next.set(k,j);
   }
   if(closed||token!==revision)return false;
   const previous=[...jobs];jobs.clear();for(const [k,j] of next)jobs.set(k,j);
   queueDirty=true;committed=true;publish(false);for(const [k,j] of previous)if(jobs.get(k)!==j)release(j);
   return true;
  }finally{if(diagnostics&&!committed)metrics.reconcileCancels++;for(const j of created)if(jobs.get(key(j.tile))!==j)release(j)}
 }
 async function pump(){
  if(running||closed||failed)return;running=true;
  try{
   while(!closed){
    // Reconcile saved edits before spending another frame generating from
    // a stale suspended source. The replacement retains the old published
    // batches until the new source is ready.
    if(complete&&[...jobs.values()].some(j=>j.savedChangesDirty)){
     phase='reconcile-saved';const token=revision;
     if(!await reconcile(token))continue;
    }
    addReady();
    if(refreshResidency())publish();
    const wanted=new Set(desired.map(key));
    const pending=[...jobs.values()].filter(j=>wanted.has(key(j.tile))&&!j.done);
    if(pending.length){
     const clock=performance.now(),deadline=clock+6,point=chartPoint(focus);
     const readyType=external?'external':'candidate';
     // Finish source preparation before selecting across the ready set.
     // A source already at a feature frontier is never drained first.
     let preparing=pending.find(j=>j.event?.type!==readyType);
     while(preparing&&!closed&&performance.now()<deadline){
      phase='prepare:'+String(preparing.event?.type??'start');
      advance(preparing,preparing.event?.type==='feature'?{flush:true}:undefined);
      preparing=pending.find(j=>!j.done&&j.event?.type!==readyType);
     }
     if(preparing){publish();await yieldFrame();continue}
     const touched=new Set();
     if(external){
      // One global work list, using a common physical chart. Membership and
      // movement invalidate only the unfinished list, never generated meshes.
      if(queueDirty||!queueFocus||shouldReprioritize(...queueFocus,...point)){
       phase='priority';const started=performance.now();
       queue=pending.flatMap(j=>(j.entries||[]).filter(e=>!j.consumed.has(e.index)&&inRange(e,point)));
       for(const e of queue)e.distanceSq=priorityDistanceSq(e.x,e.z,...point);
       queue.sort(comparePriority);
       cursor=0;queueDirty=false;queueFocus=point;
       if(diagnostics){metrics.prioritySteps++;metrics.priorityMs+=performance.now()-started;}
      }
      while(cursor<queue.length&&!closed&&(touched.size===0||performance.now()<deadline)){
       const e=queue[cursor++],j=e.job;
       if(j.done||j.consumed.has(e.index)||!wanted.has(key(j.tile))||!inRange(e,point))continue;
       if(j.event?.type!=='external'){queueDirty=true;break}
       if(j.forget.size){const forget=[...j.forget];j.forget.clear();advance(j,{forget});if(j.event?.type!=='external'){queueDirty=true;break;}}
       if(!prepareGroup(j,e)){queueDirty=true;break;}
       phase='generate';j.consumed.add(e.index);
       if(trace){const element=j.source[e.index],item={tile:key(j.tile),index:e.index,key:element.type+'/'+element.id,kind:element.tags?.building?'building':element.tags?.highway?'road':element.tags?.railway?'rail':'other',x:e.x,z:e.z,focusX:point[0],focusZ:point[1],distance:Math.sqrt(priorityDistanceSq(e.x,e.z,...point)),queueDistance:Math.sqrt(e.distanceSq),bounds:e.bounds,boundsDistanceM:e.bounds?Math.sqrt(boundsDistanceSq(e.bounds,...point)):null};selected.set(j,item);trace({event:'selected',...item});}
       advance(j,{index:e.index});touched.add(j);
       if(j.event?.type==='feature')advance(j,{flush:false});
       if(j.event?.type!=='external'&&!j.done)break;
      }
     }else{
      // Compatibility path for injected cooperative generators. Production
      // never uses independent source priority sorts.
      for(const j of pending){
       if(j.done||j.event?.type!=='candidate')continue;
       if(refresh(j)){
        while(j.event?.type==='priority'&&performance.now()<deadline)advance(j);
        if(j.event?.type==='priority')break;
       }
      }
      let candidates=pending.filter(j=>!j.done&&j.event?.type==='candidate');
      while(candidates.length&&!closed&&(touched.size===0||performance.now()<deadline)){
       candidates.sort((a,b)=>candidateDistance(a,point)-candidateDistance(b,point));
       const j=candidates[0];advance(j);touched.add(j);
       if(j.event?.type==='feature')advance(j,{flush:false});
       candidates=candidates.filter(j=>!j.done&&j.event?.type==='candidate');
      }
     }
     for(const j of touched)if(!j.done&&j.event?.type===readyType)advance(j,{flushOnly:true});
     if(radiusM!==null&&external&&!touched.size&&cursor>=queue.length){
      // No eligible work: keep unfinished generators suspended, not spinning.
      if(complete){const token=revision;if(!await reconcile(token))continue;}else publish(false);
      break;
     }
     publish();await yieldFrame();continue;
    }
    if(complete){phase='reconcile';const token=revision;if(await reconcile(token))break;continue}
    break;
   }
  }catch(error){failed=true;metrics.error=String(error?.stack||error);if(!closed)onChange({...state(),status:'error',error:String(error?.message||error)})}
  finally{running=false;phase=failed?'error':'idle'}
 }
 // Render-only lookup for a future targeted remote-logo regeneration. A
 // building lookup cannot authorize editing: MVT lacks exact OSM originals.
 function getLogoTarget(osmKey){
  if(closed||typeof osmKey!=='string')return null;
  for(const j of jobs.values())for(const batch of activeBatches(j)){
   const slice=batch.buildingSlices.find(s=>s.osmKey===osmKey)??null;
   const feature=batch.features.find(f=>f.type==='building'&&f.osmType+'/'+f.osmId===osmKey);
   if(j.renderInput&&(slice||feature))
    return {renderInput:j.renderInput,transform:j.transform,batch,slice};
  }
  return null;
 }
 function tryLocalEdit(j,next){
  // A suspended generator retains old preparation and can regenerate an
  // evicted feature. Until it supports replacement, use reconciliation.
  if(running||!external||radiusM===null||!j.done||j.savedChangesDirty)return false;
  const keys=localMvtBuildingChanges(j.renderInput.elements,next.map.elements);
  if(keys?.length!==1)return false;
  const osmKey=keys[0],target=getLogoTarget(osmKey);
  if(!target||target.renderInput!==j.renderInput)return false;
  const building=next.map.elements.find(e=>e.type+'/'+e.id===osmKey);
  const shell=rebuildOne(next.map,building,createMapCoordinates(next.map.tile));
  if(!shell.feature||!shell.data?.positions?.length)return false;
  const {batch}=target;
  const matches=f=>f.type==='building'&&f.osmType+'/'+f.osmId===osmKey;
  const features=batch.features.map(f=>matches(f)?convertFeature(j,shell.feature):f);
  const localFeatures=batch.localFeatures.map(f=>matches(f)?shell.feature:f);
  const index=createRegistryCandidateCache(next.map,j.halfSize);
  const candidates=[...shell.genericLogoCandidates,...index.candidates([shell.feature])].map(candidate=>{
   const p=j.transform.point([candidate.centerX,0,candidate.centerZ]);
   return {...candidate,centerX:p[0],centerZ:p[2]};
  });
  replaceMvtBuildingShell({target,key:osmKey,shell,createGeometry,releaseGeometry,nextId:kind=>'mvt-scene:'+kind+':'+ ++serial});
  batch.features=features;batch.localFeatures=localFeatures;
  batch.logoCandidates=[...batch.logoCandidates.filter(c=>c.osmKey!==osmKey),...candidates];
  j.renderInput=next.map;j.logoIndex=index;
  return true;
 }
 return {
  getLogoTarget,
  refreshSavedChanges(){
   if(closed)return false;
   const changes=getSavedChanges(),signature=JSON.stringify(changes);
   if(signature===savedSignature)return false;
   savedChanges=changes;savedSignature=signature;
   let changed=false,localChanged=false;
   for(const j of jobs.values()){
    const owned=new Set(j.ownedIds);
    const next=prepareMvtBuildInput(j.tile,{ownsBuilding:id=>owned.has(id),changes});
    const dirty=JSON.stringify(next.map.elements)!==JSON.stringify(j.renderInput.elements);
    if(dirty||j.savedChangesDirty)changed=true;
    let applied=false;
    if(dirty){
     try{applied=tryLocalEdit(j,next);}
     catch(error){
      // Keep the source dirty so the ordinary reconciliation can recover
      // even if the optional fast path could not compose or allocate a shell.
      console.warn('MVT local building replacement failed; rebuilding tile',error);
     }
    }
    j.savedChangesDirty=dirty&&!applied;
    if(applied)localChanged=true;
   }
   if(localChanged)publish();
   // Cancel an in-flight replacement even when the latest edit restores
   // the currently published input, or only affects a not-yet-admitted tile.
   revision++;queueDirty=true;failed=false;void pump();
   return changed;
  },
  getEditingLocator(type,id){
   const key=type+'/'+id;
   for(const j of jobs.values()){
    if(!activeBatches(j).some(b=>b.features.some(f=>f.type==='building'&&f.osmType+'/'+f.osmId===key)))continue;
    for(const features of Object.values(j.tile.layers)){
     const feature=features.find(f=>f.osmType===type&&String(f.osmId)===String(id));
     if(feature){
      const version=feature.properties.osm_version;
      if(!Number.isSafeInteger(version)||version<=0)return null;
      return {x:j.tile.x,y:j.tile.y,type,id:String(id),version};
     }
    }
   }
   return null;
  },
  getLogoReady(osmKey){return getLogoTarget(osmKey)?.batch.logoState?.get(osmKey)?.ready??null;},
  // A loaded image triggers one targeted rebuild via the common facade
  // composer. The old JSON loader is not involved.
  applyRemoteLogo(osmKey,ids){
   const target=getLogoTarget(osmKey);
   if(!target||!ids?.length)return false;
   const applied=applyMvtRemoteLogoPatch({
    target,key:osmKey,ids,createGeometry,releaseGeometry,
    nextId:kind=>'mvt-scene:'+kind+':'+ ++serial
   });
   if(applied)publish();
   return applied;
  },
  getLateLogoCandidates(){
   const result=[];
   for(const j of jobs.values()){
    if(!j.renderInput)continue;
    const local=[...activeBatches(j)].flatMap(b=>b.localFeatures);
    if(!local.length)continue;
    const index=lateIndex(j);
    for(const candidate of index?.candidates(local)||[]){
     const p=j.transform.point([candidate.centerX,0,candidate.centerZ]);
     result.push({...candidate,centerX:p[0],centerZ:p[2]});
    }
   }
   return result;
  },
  update(tiles,{complete:ready=true}={}){
   if(closed)return;
   if(ready===complete&&tiles.length===desired.length&&tiles.every((t,i)=>t===desired[i]))return;
   // A change of priority order is not a change of source membership.
   // Never invalidate an ownership transfer merely because the player moved.
   const membershipChanged=tiles.length!==desired.length||tiles.some(t=>!desired.includes(t));
   if(membershipChanged||ready!==complete){revision++;queueDirty=true;}
   desired=[...tiles];complete=ready;failed=false;void pump();
  },
  setFocus(p){focus={...p};if(radiusM!==null&&!closed&&!failed){const point=chartPoint(focus);if(!lastWake||Math.hypot(point[0]-lastWake[0],point[1]-lastWake[1])>=10){lastWake=point;queueDirty=true;void pump();}}},
  getState:state,
  getDiagnostics(){const wanted=new Set(desired.map(key));return {...metrics,batchCellM,phase,running,failed,complete,revision,desired:[...wanted],jobs:[...jobs.values()].map(j=>({key:key(j.tile),wanted:wanted.has(key(j.tile)),done:j.done,phase:j.event?.type??'none',processed:j.processed,total:j.total,meshes:radiusM===null?j.geometry.length:activeBatches(j).reduce((n,b)=>n+b.geometry.length,0),retainedBatches:j.batches.length,inactiveBatches:j.batches.filter(b=>!b.active).length})),unadmitted:desired.filter(t=>!jobs.has(key(t))).map(key),lastProgressAgoMs:performance.now()-metrics.lastProgress};},
  dispose(){if(closed)return;closed=true;revision++;for(const j of jobs.values())release(j);jobs.clear();desired=[];}
 };
}
