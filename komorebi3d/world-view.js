import {createPhysicalRenderController} from './physical-render-controller.js';
import {skyOccluderFor} from './sky-occluder.js';
import {beginPerformanceFrame,markPerformance,renderMeasured,finishPerformanceFrame} from './performance-diagnostics.js';
import {createMapLogoController} from './maps/map-logo-controller.js';
import {createRenderer} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@32670688bb7a89b30abb0f76566146b65d34232b/engine/graphics/renderer/RendererFactory.js';
import {createMeshGeometry,createMeshRenderSnapshot} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@32670688bb7a89b30abb0f76566146b65d34232b/engine/graphics/renderer/MeshRenderSnapshot.js';
import {createMeshVisibility} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@32670688bb7a89b30abb0f76566146b65d34232b/engine/graphics/renderer/MeshVisibility.js';
import {loadMap} from './maps/map-loader.js';
import {createMapBuildSteps} from './maps/map-builder.js?v=production-share-3';
import {createMapFacadeTextureLayer} from './maps/map-facade-textures.js?v=startup-direct-20261207';
import {createLogoWorkQueue} from './maps/logo-work-queue.js';
import {createWorldEnvironment} from './world-environment.js';
import {matsudoCameraNear,MATSUDO_FAR_M} from './maps/matsudo-camera-depth.js';
import {createForestScene} from './forest-scene.js';
import {createMapGeometrySession,reusableBuilding,publishSharedBatch,shareLiveBuilding} from './maps/map-geometry-session.js';
import {createMapCoordinates} from './maps/map-coordinates.js?v=wgs84-grid-20261210';
import {mapObjectRenderPose,mapCameraRenderPose} from './maps/map-render-pose.js';
import {updateMapElement} from './maps/map-building-update.js';
import {selectMapBuilding} from './maps/map-building-selection.js';
const sessions=new WeakMap();
let geometrySerial=0;
function sessionFor(environment){
 let session=sessions.get(environment);
 if(!session){session=createMapGeometrySession();sessions.set(environment,session);}
 return session;
}
const defaultYield=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
// Play owns the canvas, camera, actor state and frame loop. World owns map and render resources.
export function createWorldView({canvas,environment=createWorldEnvironment(),onStatus=()=>{},onMapLoaded=()=>{},onPhysicalDiagnostics=()=>{},makePhysicalWorker,hdrObserver=false,humanLighting=false,legacyFog=true,sunDiscRadiusDegrees,rawStarDisplay=false,yieldFrame=defaultYield,visibilityMode='legacy'}={}){
 if(hdrObserver&&!environment.physicalLighting)throw Error('HDR requires physical lighting');
 if(!canvas)throw new TypeError('World requires a canvas');
 let physical=null,hdrError=null,hdrReportAt=-Infinity;
 function drawFrame(snapshot,surfaces,sample){
  try{renderMeasured(renderer,snapshot,surfaces,sample);}catch(error){
   if(!hdrObserver||!renderer.hdrObserver)throw error;
   hdrError=String(error);renderer.setHdrObserver(null);onPhysicalDiagnostics({hdrOnly:true,hdr:{mode:'error',error:hdrError}});
   renderMeasured(renderer,snapshot,surfaces,sample);
  }
  if(hdrObserver&&performance.now()-hdrReportAt>=250){hdrReportAt=performance.now();const state=renderer.getHdrObserverStatus?.();onPhysicalDiagnostics({hdrOnly:true,hdr:hdrError?{mode:'error',error:hdrError}:state?{mode:'active',...state}:{mode:'pending'}});}
 }
 let forest=null,world=null,renderer=null,facades=null,detach=null,frame=0,disposed=false,busy=false,ready=false,controller=null;
 const session=sessionFor(environment);let detachMap=null;
 const poseState={x:0,z:0};
 let lastRenderPose=null,lastChartCamera=null,lastFocus=null;
 function getMapViewState(){
  if(disposed||!world||!lastRenderPose)return null;
  const copyCamera=p=>({...p,eye:[...p.eye],target:[...p.target],...(p.up?{up:[...p.up]}:{})});
  return {source:world.mapSource,tileId:world.tileId,ready:world.ready,frameId:frame,
   camera:copyCamera(lastRenderPose),chartCamera:copyCamera(lastChartCamera),focus:{...lastFocus}};
 }
 function pickBuildingAt(x,y,width,height){
  if(disposed||!world||!lastRenderPose)return null;
  return selectMapBuilding(world,lastRenderPose,x,y,width,height);
 }
 // Current attributes and original map attributes are returned by value.
 function getElementState(type,id){
  if(disposed||!world)return null;
  const element=world.sourceMap.elements.find(e=>e.type===type&&String(e.id)===String(id));
  if(!element)return null;
  const key=type+'/'+id;
  const original=world.sourceMap.reviewStorageOriginalTags?.get(key);
  return {source:world.mapSource,tileId:world.tileId,ready:world.ready&&!busy,tags:{...element.tags},baseTags:{...(original??element.tags)},version:element.version??null};
 }
 function updateBuilding(request){
  if(request?.type!=='way')return {applied:false,reason:'invalid-building'};
  return updateElement(request);
 }
 function updateElement(request){
  if(disposed||busy||!world?.ready)return {applied:false,reason:'map-not-ready'};
  if(request?.source!==world.mapSource||request?.tileId!==world.tileId)return {applied:false,reason:'map-mismatch'};
  const state=getElementState(request.type,request.id);
  const result=updateMapElement(world,request,createMeshGeometry);
  if(result.applied&&state){
   const originals=world.sourceMap.reviewStorageOriginalTags;
   const key=request.type+'/'+request.id;
   if(originals&&!originals.has(key))originals.set(key,state.baseTags);
  }
  if(result.applied){
   logos.invalidate();
   logos.publishBatch({genericLogoCandidates:result.genericLogoCandidates,mapFeatures:[]});
  }
  return {applied:result.applied,...(result.applied?{buildingKey:result.buildingKey,buildingKeys:result.buildingKeys}:{reason:result.reason})};
 }
 const workQueue=createLogoWorkQueue(work=>requestAnimationFrame(()=>setTimeout(work,0)));
 const status=onStatus;
 const boundsCache=new WeakMap();
 const selector=visibilityMode==='fast'?createMeshVisibility():null;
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
const logos=createMapLogoController({getWorld:()=>world,getFacades:()=>facades,getFocus:()=>poseState,createMeshGeometry,status,onSwap:(world,key)=>shareLiveBuilding(session,world,key)});


 function release(){
  selector?.reset();physical?.dispose();physical=null;
  detachMap?.();detachMap=null;detach?.();detach=null;facades?.dispose();facades=null;renderer?.dispose();renderer=null;uploadedCandidates.clear();world=null;forest=null;ready=false;lastRenderPose=null;lastChartCamera=null;lastFocus=null;
 }
 async function load({source='new',tileId='0_0',backend='A',kind='map'}={}){
  if(disposed||busy||renderer)throw Error('Create a new World view for another map or backend');
  busy=true;controller=new AbortController();
  const check=()=>{if(disposed||controller.signal.aborted)throw new Error('World load cancelled');};
  try{
   // Optional image metadata and Registry requests run in parallel with map loading.
   // Neither is a prerequisite for renderer initialization or geometry generation.
   if(kind!=='forest')logos.start();
   const instance=await createRenderer(backend,{profile:'mesh',settings:{background:{color:'#c0d6c5'},fog:{enabled:legacyFog,mode:'linear',color:'#c0d6c5',start:kind==='forest'?120:1000,end:kind==='forest'?220:2200}}});
   if(disposed){instance.dispose();check();}
   renderer=instance;renderer.setRawStarDisplay(rawStarDisplay);if(sunDiscRadiusDegrees!==undefined)renderer.setSunDiscRadiusDegrees(sunDiscRadiusDegrees);await renderer.initialize({canvas});check();detach=environment.attach(renderer,{physical:Boolean(environment.physicalLighting)});
   if(environment.physicalLighting){
    const owned=renderer;environment.claimPhysical(owned);
    physical=createPhysicalRenderController(owned,{hdrObserver,humanLighting:humanLighting&&backend==='A'&&!hdrObserver,...(makePhysicalWorker?{makeWorker:makePhysicalWorker}:{}),publishGeometry:g=>environment.publishPhysicalGeometry(owned,g),onFallback:()=>environment.releasePhysical(owned),onDiagnostics:d=>{if(hdrError)owned.setHdrObserver(null);onPhysicalDiagnostics(d);},onError:e=>console.warn('Physical lighting unavailable',e)});
   }
   if(kind==='forest'){const occluder=skyOccluderFor();renderer.setSkyOccluder(occluder);renderer.setLightOccluder(occluder);forest=createForestScene(createMeshGeometry);ready=true;status('森林生成完了');return {objects:forest.length};}
   facades=createMapFacadeTextureLayer(renderer,{workQueue});ready=true;
   const map=await loadMap({source,tileId,signal:controller.signal,onLog:status});check();
   onMapLoaded(map);check();
   world={mapSource:source,sourceMap:map,coordinates:createMapCoordinates(map.tile),tileId,transportIndices:new Map(),ready:false,meshes:[],texturedFaces:[],buildingSlices:new Map(),liveMeshes:new Map(),genericReady:new Map(),genericPending:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()},mapFeatures:[],labels:[]};
   const occluder=skyOccluderFor(world.coordinates);renderer.setSkyOccluder(occluder);renderer.setLightOccluder(occluder);
   detachMap=session.attach(world);
   const steps=createMapBuildSteps(map,{halfSize:1000,priorityX:poseState.x,priorityZ:poseState.z,timeBatched:true,splitPreparation:true,independentPlainBuildings:true,independentTransport:true,independentSurfaces:true,plainBuildingReuse:(key,input)=>reusableBuilding(session,world,key,input)});
   let control,started=performance.now();
   for(;;){
    check();const result=steps.next(control);control=undefined;
    if(result.done){world.ready=true;world.mapFeatures=result.value.mapFeatures;world.labels=result.value.labels;status('地図生成完了: '+result.value.counts.buildings+' 建物');return result.value.counts;}
    const step=result.value;
    if(step.type==='batch'){
     publishSharedBatch(session,world,step.batch,mesh=>createMeshGeometry({id:'world:'+ ++geometrySerial,positions:mesh.positions,normals:mesh.normals,colors:mesh.colors,side:mesh.side,backOpacity:mesh.backOpacity}));
     world.texturedFaces.push(...(step.batch.texturedFaces||[]));
     // Publish minimap features as each geometry batch arrives, as upstream does.
     world.mapFeatures.push(...(step.batch.mapFeatures||[]));
     world.labels.push(...(step.batch.labels||[]));
     logos.publishBatch(step.batch);
     status('地図生成 '+step.processed+' / '+step.total);
    }
    if(step.type==='feature'&&performance.now()-started>=6)control={flush:true,playerX:poseState.x,playerZ:poseState.z};
    if(step.type==='batch'||step.type==='preparation'||performance.now()-started>=6){await yieldFrame();started=performance.now();}
   }
  }catch(error){release();throw error;}finally{busy=false;}
 }
 let lastWidth=-1,lastHeight=-1;
 let solarCamera=null;
 const isolatedGeometry=new Set();
 function clearIsolatedScene(){for(const g of isolatedGeometry)renderer?.releaseGeometry(g);isolatedGeometry.clear();}
 function renderIsolatedScene(camera,{geometry=[],texturedFaces=[]}={}){
  if(disposed||!ready||!renderer||!facades)return false;
  const retained=new Set(geometry.filter(Boolean));
  for(const g of isolatedGeometry)if(!retained.has(g))renderer.releaseGeometry(g);
  isolatedGeometry.clear();for(const g of retained)isolatedGeometry.add(g);
  resize();
  const snapshot=createMeshRenderSnapshot({frameId:++frame,camera,objects:[...retained].map(g=>({id:g.id,geometry:g,position:[0,0,0],yaw:0,opacity:1,visible:true}))});
  drawFrame(snapshot,facades.prepare(texturedFaces),null);facades.releaseRetired();
  return true;
 }
 function resize(){const w=canvas.clientWidth*(globalThis.devicePixelRatio||1),h=canvas.clientHeight*(globalThis.devicePixelRatio||1);if(w!==lastWidth||h!==lastHeight){renderer.resize();lastWidth=w;lastHeight=h;}}
 function render(camera,{focus={x:0,z:0},objects=[],forestVisibility=()=>({}),flightAltitude=focus.y??0,protectedSphere=null}={}){
  if(disposed||!ready||!renderer)return false;
  clearIsolatedScene();
  lastRenderPose=null;lastChartCamera=null;lastFocus=null;
  const sample=beginPerformanceFrame(renderer,()=>({app:'Play',visibilityMode,screen:canvas.parentElement?.id,ready:Boolean(forest||world?.ready),source:world?.mapSource,tile:world?.tileId??'forest',focus,camera,minutes:environment.getMinutes(),pixels:[canvas.width,canvas.height]}));
  let completed=false;
  try{
  poseState.x=focus.x;poseState.z=focus.z;
  const renderCamera=mapCameraRenderPose(world?.coordinates,camera,focus.x,focus.z);
  const pose={...renderCamera,far:camera.far??(forest?220:MATSUDO_FAR_M),near:camera.near??(forest? .1:matsudoCameraNear(camera,flightAltitude,protectedSphere))};
  solarCamera=pose;
  if(physical){const observer=environment.getObserver();physical.request({...observer,minutes:environment.getMinutes(),moonGain:environment.getMoonGain(),heightM:Math.max(0,camera.eye[1])});}
  if(forest){resize();const scene=forest.map(o=>({...o,...forestVisibility(o.name)}));const snapshot=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...scene,...objects]});if(sample){sample.totalMeshes=scene.length;sample.visibleMeshes=scene.length;sample.excludedMeshes=0;markPerformance(sample,'snapshotMs');}drawFrame(snapshot,[],sample);completed=true;return true;}
  try{logos.refresh();}catch(error){console.warn('Optional logo update failed',error);}
  if(sample)markPerformance(sample,'setupMs');
  const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight),visible=visibleGeometry(pose,aspect);
  const all=world?[...world.meshes,...world.liveMeshes.values()].filter(Boolean):[];
  const meshes=all.filter(g=>selector||visible(g)).map(g=>({id:g.id,geometry:g,position:[0,0,0],yaw:0,opacity:1,visible:true}));
  resize();const actors=objects.map(item=>mapObjectRenderPose(world?.coordinates,item));
  const surfaces=facades.prepare(world?.texturedFaces||[]);
  let snapshot;
  if(selector){
   // Static map and moving actors are both included in the current frame.
   // Facades remain on the legacy draw path; their bounds constrain mesh casters.
   const input=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...meshes,...actors]});
   const selected=selector.select({objects:input.objects,staticCount:meshes.length,camera:input.camera,aspect,width:canvas.width,height:canvas.height,sources:[renderer.lighting.directional,renderer.lighting.reflected],extraReceivers:surfaces});
   snapshot=createMeshRenderSnapshot({frameId:input.frameId,camera:pose,objects:selected.objects,shadowObjects:selected.shadowObjects});
   if(sample){sample.staticTreeRebuilt=selected.staticRebuilt;sample.dynamicTreeRebuilt=selected.dynamicRebuilt;sample.visibilityChecks=selected.checks;sample.visibilityCacheHit=selected.cacheHit;sample.gridCovered=selected.gridCovered;sample.selectedShadow0=selected.shadowObjects[0].length;sample.selectedShadow1=selected.shadowObjects[1].length;}
  }else snapshot=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...meshes,...actors]});
  if(sample){sample.totalMeshes=all.length;sample.visibleMeshes=selector?(()=>{const ids=new Set(all.map(g=>g.id));return snapshot.objects.filter(o=>ids.has(o.id)).length;})():meshes.length;sample.excludedMeshes=sample.totalMeshes-sample.visibleMeshes;markPerformance(sample,'visibilityMs');}
  drawFrame(snapshot,surfaces,sample);facades.releaseRetired();releaseRemovedGeometry();if(sample)markPerformance(sample,'cleanupMs');
  if(world){lastRenderPose=pose;lastChartCamera=camera;lastFocus=focus;}
  completed=true;return true;
  }finally{finishPerformanceFrame(renderer,sample,completed);}
 }
 // Read-only diagnostics for one selected object; no map traversal or image request.
 function getLogoDiagnostics(key,ids=[]){
  if(disposed||!world)return null;
  const applied=[...(world.genericReady.get(key)||[])];
  const pending=[...(world.genericPending.get(key)||[])];
  const faces=[...new Set(world.texturedFaces.filter(f=>f.ownerKey===key).map(f=>f.remoteLogoId||f.texture).filter(Boolean))];
  return {applied,pending,faces,failed:[...new Set([...ids,...applied,...pending])].filter(id=>facades?.genericFailure(id))};
 }
 function preloadLogo(id){return !disposed&&ready&&logos.preload(id);}
 return {load,render,environment,preloadLogo,getLogoDiagnostics,getMapViewState,getSolarDisplay:()=>!disposed&&solarCamera?renderer?.getSolarDisplay?.(solarCamera)??null:null,getElementState,updateBuilding,updateElement,pickBuildingAt,renderIsolatedScene,clearIsolatedScene,get ready(){return Boolean(forest||world?.ready);},getMapFeatures:()=>world?.mapFeatures.slice()??[],getLabels:()=>world?.labels.slice()??[],dispose(){if(disposed)return;disposed=true;controller?.abort();logos.dispose();if(!busy)release();}};
}
