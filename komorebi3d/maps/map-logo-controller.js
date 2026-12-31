import {refreshRemoteLogoBuilding} from './remote-logo-geometry.js';
import {enqueueRemoteLogoCandidate,advanceRemoteLogoCandidates,partitionRemoteLogoCandidates} from './remote-logo-queue.js';
import {loadLogoRegistryCatalog,subscribeLogoRegistryEntries,registryImageError} from './logo-registry-source.js?v=emission-settings-20261208';
import {loadWikidataLogo} from './wikidata-logo.js?v=commons-edge-v1-20261128';
import {priorityDistanceSq,comparePriority,shouldReprioritize} from './map-priority.js';
import {createRegistryCandidateCache} from './map-builder.js?v=production-share-3';
import {prepareFacadeImageMetadata} from './map-facade-textures.js?v=startup-direct-20261207';
// One lifecycle for Builder and Play. GPU resources remain owned by each view.
export function createMapLogoController({getWorld,getFacades,getFocus,createMeshGeometry,status=()=>{},onSwap=()=>{},replaceBuilding=null}){
 let registryDirty=true,disposed=false;
const wikiFailed=new Set();
const failed=id=>id.startsWith('registry:')?Boolean(registryImageError(id)):wikiFailed.has(id);
function requestWiki(id){if(!id.startsWith('registry:')&&!wikiFailed.has(id))void loadWikidataLogo(id).catch(()=>wikiFailed.add(id));}
function enqueue(candidate,registryOnly=false){
 const world=getWorld();if(!world)return;
 for(const id of enqueueRemoteLogoCandidate(world,candidate,{registryOnly,isFailed:failed}))requestWiki(id);
}
const unsubscribe=subscribeLogoRegistryEntries(domain=>{registryDirty=true;status('Registry メタデータ取得: '+domain);});
function refreshLogos(){
 const world=getWorld(),facades=getFacades(),poseState=getFocus();
 if(disposed||!world||!facades)return;
 if(registryDirty){
  registryDirty=false;
  if(world.getLateLogoCandidates){for(const candidate of world.getLateLogoCandidates())enqueue(candidate,true);}
  else{world.registryLogoIndex??=createRegistryCandidateCache(world.sourceMap,1000);
   for(const candidate of world.registryLogoIndex?.candidates(world.mapFeatures)||[])enqueue(candidate,true);}
 }
 const priority=world.genericLogoPriority;
 if(!priority.order||priority.dirty||shouldReprioritize(priority.focusX,priority.focusZ,poseState.x,poseState.z)){
 priority.focusX=poseState.x;priority.focusZ=poseState.z;priority.dirty=false;
 priority.order=[...world.genericPending.keys()].map((key,index)=>{
  const c=priority.centers.get(key);
  return {key,index,distanceSq:c?priorityDistanceSq(c.x,c.z,poseState.x,poseState.z):Infinity};
 }).sort(comparePriority);
 }
 for(const {key} of priority.order){
  let ids=world.genericPending.get(key);if(!ids)continue;
  const rejected=ids.filter(id=>failed(id)||facades.genericFailure(id));
  if(rejected.length){
   ids=advanceRemoteLogoCandidates(ids,rejected,world.genericFallbacks.get(key)||{}).filter(id=>!failed(id)&&!facades.genericFailure(id));
   for(const id of ids)requestWiki(id);
  }
  const {ready,waiting}=partitionRemoteLogoCandidates(ids,id=>facades.preloadGeneric(id));
  if(waiting.length)world.genericPending.set(key,waiting);else world.genericPending.delete(key);
  if(ready.length){
   try{const swapped=replaceBuilding?replaceBuilding(world,key,ready,createMeshGeometry):refreshRemoteLogoBuilding(world,key,ready,createMeshGeometry);if(swapped)onSwap(world,key);const registryIds=ready.filter(id=>id.startsWith('registry:'));if(registryIds.length)status('Registry '+(swapped?'描画反映':'看板生成対象なし')+' / '+(world.ready?'地図生成後':'地図生成中')+': '+key+' '+registryIds.join(', '));}
   catch(error){console.warn('Remote logo swap failed',key,error);}
   break;
  }
 }
}

 function start(){
  if(disposed)return;
  registryDirty=true;
  void prepareFacadeImageMetadata().catch(error=>console.warn('Facade metadata unavailable',error));
  void loadLogoRegistryCatalog().then(catalog=>{if(disposed)return;registryDirty=true;status(catalog?'Registry 紐付け取得: '+Object.keys(catalog.mappings.logos).length+' / 店舗 '+Object.keys(catalog.mappings.stores).length:'Registry 取得失敗（公開JSON・索引を確認）');}).catch(error=>{if(!disposed)status('Registry 取得失敗: '+error.message);});
 }
 function publishBatch(batch){
  const world=getWorld();if(disposed||!world)return;
  for(const candidate of batch.genericLogoCandidates||[])enqueue(candidate);
  if(!world.getLateLogoCandidates&&world.sourceMap)world.registryLogoIndex??=createRegistryCandidateCache(world.sourceMap,1000);
  for(const candidate of world.registryLogoIndex?.candidates(batch.mapFeatures)||[])enqueue(candidate,true);
 }
 function preload(id){
  const facades=getFacades();if(!facades||disposed||failed(id)||facades.genericFailure(id))return false;
  requestWiki(id);return facades.preloadGeneric(id);
 }
 return {start,publishBatch,refresh:refreshLogos,invalidate(){registryDirty=true;const world=getWorld();if(world)world.registryLogoIndex=null;},preload,dispose(){disposed=true;unsubscribe();}};
}
