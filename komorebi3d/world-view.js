import {createRenderer} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@7e89a18d7fe96211f599e5a7cf3e1f25d3f43bf1/engine/graphics/renderer/RendererFactory.js';
import {createMeshGeometry,createMeshRenderSnapshot} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@7e89a18d7fe96211f599e5a7cf3e1f25d3f43bf1/engine/graphics/renderer/MeshRenderSnapshot.js';
import {loadMap} from './maps/map-loader.js';
import {createMapBuildSteps,createLateLogoCandidateIndex} from './maps/map-builder.js?v=production-share-3';
import {createMapFacadeTextureLayer,prepareFacadeImageMetadata} from './maps/map-facade-textures.js?v=startup-direct-20261207';
import {createLogoWorkQueue} from './maps/logo-work-queue.js';
import {refreshRemoteLogoBuilding} from './maps/remote-logo-geometry.js';
import {enqueueRemoteLogoCandidate,advanceRemoteLogoCandidates,partitionRemoteLogoCandidates} from './maps/remote-logo-queue.js';
import {loadLogoRegistryCatalog,subscribeLogoRegistryEntries,registryImageError} from './maps/logo-registry-source.js?v=emission-settings-20261208';
import {loadWikidataLogo} from './maps/wikidata-logo.js?v=commons-edge-v1-20261128';
import {priorityDistanceSq,comparePriority,shouldReprioritize} from './maps/map-priority.js';
import {createWorldEnvironment} from './world-environment.js';
import {matsudoCameraNear,MATSUDO_FAR_M} from './maps/matsudo-camera-depth.js';
import {createForestScene} from './forest-scene.js';
import {createMapGeometrySession,reusableBuilding,publishSharedBatch,shareLiveBuilding} from './maps/map-geometry-session.js';
const sessions=new WeakMap();
let geometrySerial=0;
function sessionFor(environment){
 let session=sessions.get(environment);
 if(!session){session=createMapGeometrySession();sessions.set(environment,session);}
 return session;
}
const defaultYield=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
// Play owns the canvas, camera, actor state and frame loop. World owns map and render resources.
export function createWorldView({canvas,environment=createWorldEnvironment(),onStatus=()=>{},onMapLoaded=()=>{},yieldFrame=defaultYield}={}){
 if(!canvas)throw new TypeError('World requires a canvas');
 let forest=null,world=null,renderer=null,facades=null,detach=null,frame=0,registryDirty=true,disposed=false,busy=false,ready=false,controller=null;
 const session=sessionFor(environment);let detachMap=null;
 const poseState={x:0,z:0};
 const workQueue=createLogoWorkQueue(work=>requestAnimationFrame(()=>setTimeout(work,0)));
 const status=onStatus;
 const boundsCache=new WeakMap();
let uploadedCandidates=new Set();
function visibleGeometry(pose,aspect){
 const [ex,ey,ez]=pose.eye,dx=pose.target[0]-ex,dy=pose.target[1]-ey,dz=pose.target[2]-ez;
 const len=Math.hypot(dx,dy,dz);if(!(len>0&&aspect>0))return ()=>true;
 const fx=dx/len,fy=dy/len,fz=dz/len,tangent=Math.tan(pose.fovDegrees*Math.PI/360)*Math.hypot(1,aspect),cos=1/Math.hypot(1,tangent),sin=tangent*cos;
 return geometry=>{
  let b=boundsCache.get(geometry);
  if(!b){const p=geometry.positions,lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let i=0;i<p.length;i++){const j=i%3;lo[j]=Math.min(lo[j],p[i]);hi[j]=Math.max(hi[j],p[i]);}b={center:lo.map((v,i)=>(v+hi[i])/2),r:Math.hypot(...hi.map((v,i)=>v-lo[i]))/2};boundsCache.set(geometry,b);}
  const px=b.center[0]-ex,py=b.center[1]-ey,pz=b.center[2]-ez,depth=px*fx+py*fy+pz*fz,margin=b.r+20;
  return depth>=-margin&&depth<=pose.far+margin&&Math.sqrt(Math.max(0,px*px+py*py+pz*pz-depth*depth))*cos-depth*sin<=margin;
 };
}
function releaseRemovedGeometry(){
 const retained=new Set(world?[...world.meshes,...world.liveMeshes.values()].filter(Boolean):[]);
 for(const g of uploadedCandidates)if(!retained.has(g))renderer.releaseGeometry(g);
 uploadedCandidates=retained;
}
const wikiFailed=new Set();
const failed=id=>id.startsWith('registry:')?Boolean(registryImageError(id)):wikiFailed.has(id);
function requestWiki(id){if(!id.startsWith('registry:')&&!wikiFailed.has(id))void loadWikidataLogo(id).catch(()=>wikiFailed.add(id));}
function enqueue(candidate,registryOnly=false){
 if(!world)return;
 for(const id of enqueueRemoteLogoCandidate(world,candidate,{registryOnly,isFailed:failed}))requestWiki(id);
}
const unsubscribe=subscribeLogoRegistryEntries(domain=>{registryDirty=true;status('Registry メタデータ取得: '+domain);});
function refreshLogos(){
 if(!world)return;
 if(registryDirty){
  registryDirty=false;
  world.registryLogoIndex=createLateLogoCandidateIndex(world.sourceMap,1000);
  for(const candidate of world.registryLogoIndex?.candidates(world.mapFeatures)||[])enqueue(candidate,true);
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
   try{const swapped=refreshRemoteLogoBuilding(world,key,ready,createMeshGeometry);if(swapped)shareLiveBuilding(session,world,key);if(ready.some(id=>id.startsWith('registry:')))status('Registry '+(swapped?'描画反映':'看板生成対象なし')+' / '+(world.ready?'地図生成後':'地図生成中')+': '+key+' '+ready.join(', '));}
   catch(error){console.warn('Remote logo swap failed',key,error);}
   break;
  }
 }
}


 function release(){
  detachMap?.();detachMap=null;detach?.();detach=null;facades?.dispose();facades=null;renderer?.dispose();renderer=null;uploadedCandidates.clear();world=null;forest=null;ready=false;
 }
 async function load({source='new',tileId='0_0',backend='A',kind='map'}={}){
  if(disposed||busy||renderer)throw Error('Create a new World view for another map or backend');
  busy=true;controller=new AbortController();
  const check=()=>{if(disposed||controller.signal.aborted)throw new Error('World load cancelled');};
  try{
   // Optional image metadata and Registry requests run in parallel with map loading.
   // Neither is a prerequisite for renderer initialization or geometry generation.
   if(kind!=='forest'){
    void prepareFacadeImageMetadata().catch(error=>console.warn('Facade metadata unavailable',error));
    void loadLogoRegistryCatalog().then(catalog=>{if(disposed)return;registryDirty=true;status(catalog?'Registry 紐付け取得: '+Object.keys(catalog.mappings.logos).length+' / 店舗 '+Object.keys(catalog.mappings.stores).length:'Registry 取得失敗（公開JSON・索引を確認）');}).catch(error=>status('Registry 取得失敗: '+error.message));
   }
   const instance=await createRenderer(backend,{profile:'mesh',settings:{background:{color:'#c0d6c5'},fog:{enabled:true,mode:'linear',color:'#c0d6c5',start:kind==='forest'?120:1000,end:kind==='forest'?220:2200}}});
   if(disposed){instance.dispose();check();}
   renderer=instance;await renderer.initialize({canvas});check();detach=environment.attach(renderer);
   if(kind==='forest'){forest=createForestScene(createMeshGeometry);ready=true;status('森林生成完了');return {objects:forest.length};}
   facades=createMapFacadeTextureLayer(renderer,{workQueue});ready=true;
   const map=await loadMap({source,tileId,signal:controller.signal,onLog:status});check();
   onMapLoaded(map);check();
   world={sourceMap:map,tileId,transportIndices:new Map(),ready:false,meshes:[],texturedFaces:[],buildingSlices:new Map(),liveMeshes:new Map(),genericReady:new Map(),genericPending:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()},mapFeatures:[],labels:[]};
   detachMap=session.attach(world);
   const steps=createMapBuildSteps(map,{halfSize:1000,priorityX:poseState.x,priorityZ:poseState.z,timeBatched:true,splitPreparation:true,independentPlainBuildings:true,independentTransport:true,independentSurfaces:true,plainBuildingReuse:(key,input)=>reusableBuilding(session,world,key,input)});
   let control,started=performance.now();
   for(;;){
    check();const result=steps.next(control);control=undefined;
    if(result.done){world.ready=true;world.mapFeatures=result.value.mapFeatures;world.labels=result.value.labels;status('地図生成完了: '+result.value.counts.buildings+' 建物');return result.value.counts;}
    const step=result.value;
    if(step.type==='batch'){
     publishSharedBatch(session,world,step.batch,mesh=>createMeshGeometry({id:'world:'+ ++geometrySerial,positions:mesh.positions,normals:mesh.normals,colors:mesh.colors}));
     world.texturedFaces.push(...(step.batch.texturedFaces||[]));
     // Publish minimap features as each geometry batch arrives, as upstream does.
     world.mapFeatures.push(...(step.batch.mapFeatures||[]));
     for(const candidate of step.batch.genericLogoCandidates||[])enqueue(candidate);
     for(const candidate of world.registryLogoIndex?.candidates(step.batch.mapFeatures)||[])enqueue(candidate,true);
     status('地図生成 '+step.processed+' / '+step.total);
    }
    if(step.type==='feature'&&performance.now()-started>=6)control={flush:true,playerX:poseState.x,playerZ:poseState.z};
    if(step.type==='batch'||step.type==='preparation'||performance.now()-started>=6){await yieldFrame();started=performance.now();}
   }
  }catch(error){release();throw error;}finally{busy=false;}
 }
 let lastWidth=-1,lastHeight=-1;
 function resize(){const w=canvas.clientWidth*(globalThis.devicePixelRatio||1),h=canvas.clientHeight*(globalThis.devicePixelRatio||1);if(w!==lastWidth||h!==lastHeight){renderer.resize();lastWidth=w;lastHeight=h;}}
 function render(camera,{focus={x:0,z:0},objects=[],forestVisibility=()=>({}),flightAltitude=focus.y??0,protectedSphere=null}={}){
  if(disposed||!ready||!renderer)return false;
  poseState.x=focus.x;poseState.z=focus.z;
  const pose={...camera,far:camera.far??(forest?220:MATSUDO_FAR_M),near:camera.near??(forest? .1:matsudoCameraNear(camera,flightAltitude,protectedSphere))};
  if(forest){resize();const scene=forest.map(o=>({...o,...forestVisibility(o.name)}));renderer.render(createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...scene,...objects]}),[]);return true;}
  try{refreshLogos();}catch(error){console.warn('Optional logo update failed',error);}
  const visible=visibleGeometry(pose,canvas.clientWidth/Math.max(1,canvas.clientHeight));
  const meshes=world?[...world.meshes,...world.liveMeshes.values()].filter(g=>g&&visible(g)).map(g=>({id:g.id,geometry:g,position:[0,0,0],yaw:0,opacity:1,visible:true})):[];
  resize();renderer.render(createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...meshes,...objects]}),facades.prepare(world?.texturedFaces||[]));facades.releaseRetired();releaseRemovedGeometry();return true;
 }
 return {load,render,environment,get ready(){return Boolean(forest||world?.ready);},getMapFeatures:()=>world?.mapFeatures.slice()??[],getLabels:()=>world?.labels.slice()??[],dispose(){if(disposed)return;disposed=true;controller?.abort();unsubscribe?.();if(!busy)release();}};
}
