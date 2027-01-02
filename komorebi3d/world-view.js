import {createPhysicalRenderController} from './physical-render-controller.js';
import {skyOccluderFor} from './sky-occluder.js';
import {beginPerformanceFrame,markPerformance,renderMeasured,finishPerformanceFrame} from './performance-diagnostics.js';
import {createMapLogoController} from './maps/map-logo-controller.js';
import {refreshRemoteLogoBuilding} from './maps/remote-logo-geometry.js';
import {createRenderer} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@86ed7f7b426707e0e1cc41eaa9196664bfbfbc2c/engine/graphics/renderer/RendererFactory.js';
import {createMeshGeometry,createMeshRenderSnapshot} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@86ed7f7b426707e0e1cc41eaa9196664bfbfbc2c/engine/graphics/renderer/MeshRenderSnapshot.js';
import {prepareLogoVisibility} from './maps/logo-registry-source.js?v=emission-settings-20261208';
import {loadMap} from './maps/map-loader.js';
import {getOsmSourceElement} from './maps/osm-source-snapshot.js?v=osm-review-20261225';
import {createMapBuildSteps} from './maps/map-builder.js?v=production-share-3';
import {createMapFacadeTextureLayer} from './maps/map-facade-textures.js?v=startup-direct-20261207';
import {createLogoWorkQueue} from './maps/logo-work-queue.js';
import {createWorldEnvironment} from './world-environment.js';
import {matsudoCameraNear,MATSUDO_FAR_M} from './maps/matsudo-camera-depth.js';
import {createForestScene} from './forest-scene.js';
import {createMapGeometrySession,reusableBuilding,publishSharedBatch,shareLiveBuilding} from './maps/map-geometry-session.js';
import {openMvtSnapshot,openLatestMvtSnapshot,openLatestEditingSnapshot} from './maps/mvt-loader.js';
import {createMvtCoverage,createLegacyCoverage} from './maps/map-coverage.js';
import {createMvtTileSession} from './maps/mvt-tile-session.js';
import {createMvtScene} from './maps/mvt-scene.js';
import {createMapCoordinateFrame} from './maps/map-coordinates.js';
import {createMapCoordinates} from './maps/map-coordinates.js?v=wgs84-grid-20261210';
import {mapObjectRenderPose,mapCameraRenderPose} from './maps/map-render-pose.js';
import {listOsmChanges} from './maps/osm-pending-changes.js';
import {syncSavedDrafts,observeSavedDrafts} from './maps/saved-draft-overlay.js';
import {updateMapElement} from './maps/map-building-update.js';
import {assignedBuildingTenant} from './objects/buildings/store-matching.js?v=way-owner-20261219';
import {getBuildingOccupants,getBuildingFacadeDecision} from './maps/editor-world-access.js';
import {selectMapBuilding} from './maps/map-building-selection.js';
import {placeObjectPoint,unplaceObjectPoint} from './maps/object-placement.js';
import {xyzAt} from './maps/xyz-mvt-grid.js';
const sessions=new WeakMap();
let geometrySerial=0;
function sessionFor(environment){
 let session=sessions.get(environment);
 if(!session){session=createMapGeometrySession();sessions.set(environment,session);}
 return session;
}
const defaultYield=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
// Play owns the canvas, camera, actor state and frame loop. World owns map and render resources.
export function createWorldView({canvas,environment=createWorldEnvironment(),onStatus=()=>{},onMapLoaded=()=>{},onPhysicalDiagnostics=()=>{},makePhysicalWorker,hdrObserver=false,humanLighting=false,legacyFog=true,sunDiscRadiusDegrees,rawStarDisplay=false,yieldFrame=defaultYield,mvtDiagnostics=false,mvtRadiusM=900,shadowsEnabled=true,appName='Play',attachEnvironment=true}={}){
 if(!attachEnvironment&&environment.physicalLighting)throw Error('Physical lighting requires environment attachment');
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
 let previewRadiusM=mvtRadiusM;
 function setMapRadius(value,{commit=true}={}){
  if(!Number.isFinite(value)||value<10||value>1000||value%10!==0)throw new RangeError('Invalid map radius');
  previewRadiusM=value;
  if(!commit||value===mvtRadiusM)return;
  mvtRadiusM=value;
  if(mvt){mvt.tiles.setRadiusM(value);mvt.scene.setRadiusM(value);}
 }
 function setShadowsEnabled(enabled){
  shadowsEnabled=Boolean(enabled);
  if(!renderer)return;
  renderer.performanceDisableShadows=!shadowsEnabled;
  if(!shadowsEnabled){const pass=renderer.shadowVolumes;if(pass)for(const geometry of pass.volumeCache.keys())pass.releaseGeometry(geometry);}
 }
 let forest=null,world=null,renderer=null,facades=null,detach=null,frame=0,disposed=false,busy=false,ready=false,controller=null;
 const session=sessionFor(environment);let detachMap=null;
 const poseState={x:0,z:0};
 let mvt=null, mapCoverage=null;
 let lastRenderPose=null,lastChartCamera=null,lastFocus=null;
 function getMapViewState(){
  if(disposed||(!world&&!mvt?.state)||!lastRenderPose)return null;
  const copyCamera=p=>({...p,eye:[...p.eye],target:[...p.target],...(p.up?{up:[...p.up]}:{})});
  return {source:mvt?'mvt':world.mapSource,tileId:mvt?mvt.snapshot.publicationSha:world.tileId,ready:mvt?Boolean(mvt.state):world.ready,frameId:frame,
   camera:copyCamera(lastRenderPose),chartCamera:copyCamera(lastChartCamera),focus:{...lastFocus}};
 }
 function pickBuildingAt(x,y,width,height){
  if(disposed||!lastRenderPose)return null;
  if(mvt){
   if(!mvt.state)return null;
   const hit=selectMapBuilding({mapFeatures:mvt.state.features,labels:[],ready:!mvt.state.pending},lastRenderPose,x,y,width,height);
   if(!hit)return null;
   // Project the selected prism surface down in its own placement frame,
   // not along the camera ray to an unrelated ground location.
   const local=unplaceObjectPoint(hit.building.pose,hit.hitPoint);
   const ground=placeObjectPoint(hit.building.pose,[local[0],0,local[2]]);
   const p=mvt.coordinates.osmAt(ground[0],ground[2]);
   const {x:tileX,y:tileY}=xyzAt(p.lat,p.lon);
   return {...hit,editingTile:{x:tileX,y:tileY,publicationSha:mvt.snapshot.publicationSha}};

  }
  return world?selectMapBuilding(world,lastRenderPose,x,y,width,height):null;
 }
 // Current attributes and original map attributes are returned by value.
 function getElementState(type,id){
  if(disposed||!world)return null;
  const element=world.sourceMap.elements.find(e=>e.type===type&&String(e.id)===String(id));
  if(!element)return null;
  const key=type+'/'+id;
  const original=world.sourceMap.reviewStorageOriginalTags?.get(key);
  return {source:world.mapSource,tileId:world.tileId,ready:world.ready&&!busy,tags:{...element.tags},baseTags:{...(original??element.tags)},version:element.version??null,
   ...(type==='node'?{position:{lat:element.lat,lon:element.lon}}:{}),osmSource:getOsmSourceElement(world.sourceMap,type,id)};
 }
 // Explicit selection-time access; never used by the render loop.
 async function loadEditingTile(x,y,{signal}={}){
  const stream=mvt;
  if(disposed||!stream)throw Error('MVT editing source unavailable');
  const result=await stream.snapshot.loadEditingTile(x,y,{signal});
  if(disposed||mvt!==stream)throw Error('MVT snapshot changed during editing source load');
  return result;
 }
 async function loadBuildingEditingSource(type,id,{signal,editingTile}={}){
  const stream=mvt;
  const locator=stream?.scene?.getEditingLocator(type,id);
  if(!locator)throw Error('Selected MVT building has no verified editing locator');
  const independent=stream.snapshot.manifest.editing_template===undefined&&stream.snapshot.manifest.editing_binary_template===undefined;
  const binary=independent||stream.snapshot.manifest.editing_binary_template!==undefined;
  if(binary&&(!editingTile||editingTile.publicationSha!==stream.snapshot.publicationSha))
   throw Error('Selected building tap tile unavailable or stale');
  const address=binary?editingTile:locator;
  const editingSnapshot=independent?await openLatestEditingSnapshot({signal}):stream.snapshot;
  signal?.throwIfAborted();
  if(disposed||mvt!==stream)throw Error('MVT snapshot changed during editing publication lookup');
  const result=binary
   ?await editingSnapshot.loadEditingBuilding(address.x,address.y,{key:type+'/'+id,version:locator.version,signal})
   :await loadEditingTile(locator.x,locator.y,{signal});
  signal?.throwIfAborted();
  if(disposed||mvt!==stream)throw Error('MVT snapshot changed during editing source load');
  const current=stream.scene.getEditingLocator(type,id);
  if(mvt!==stream||!current||current.x!==locator.x||current.y!==locator.y||current.version!==locator.version)
   throw Error('Selected MVT building changed during editing source load');
  const original=result.elements?.find(e=>e.type===type&&String(e.id)===String(id));
  if(!original||original.version!==locator.version)throw Error('OSM editing identity or version mismatch');
  stream.editingSelection={locator,editingPublicationSha:editingSnapshot.publicationSha,tenantKeys:binary?result.tenants.map(e=>e.type+'/'+e.id):null,tenantMetadata:binary?structuredClone(result.tenantMetadata??{}):null,originals:new Map(result.elements.map(element=>[element.type+'/'+element.id,structuredClone(element)]))};
  return {publicationSha:stream.snapshot.publicationSha,editingPublicationSha:editingSnapshot.publicationSha,tileId:'15/'+address.x+'/'+address.y,osmSource:structuredClone(original),previewTile:{scheme:'xyz',z:15,x:address.x,y:address.y,extent:16384},previewTenants:binary?structuredClone(result.tenants):null,previewFloorTenants:binary?result.tenants.map(e=>assignedBuildingTenant(e,createMapCoordinates({scheme:'xyz',z:15,x:address.x,y:address.y,extent:16384}).xy,result.tenantMetadata?.[e.type+'/'+e.id])):null};
 }
 // Synchronous read for editor consumers, only after explicit verified hydration.
 function currentEditingSelection(){
  const selected=mvt?.editingSelection;
  if(disposed||!selected)return null;
  const locator=selected.locator;
  const current=mvt.scene.getEditingLocator(locator.type,locator.id);
  return current&&current.x===locator.x&&current.y===locator.y&&current.version===locator.version?selected:null;
 }
 function getEditingElementState(type,id){
  const selected=currentEditingSelection();
  if(!selected)return null;
  const record=selected.originals.get(type+'/'+id);
  if(!record)return null;
  const original=structuredClone(record);
  return {source:'mvt',tileId:mvt.snapshot.publicationSha,ready:true,tags:{...original.tags},baseTags:{...original.tags},version:original.version,...(type==='node'?{position:{lat:original.lat,lon:original.lon}}:{}),osmSource:original};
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
const logos=createMapLogoController({
 getWorld:()=>mvt?.logoWorld??world,getFacades:()=>facades,getFocus:()=>poseState,createMeshGeometry,status,
 onSwap:(target,key)=>{if(!mvt)shareLiveBuilding(session,target,key);},
 replaceBuilding:(target,key,ids,make)=>{
  if(!mvt)return refreshRemoteLogoBuilding(target,key,ids,make);
  const applied=mvt.scene?.applyRemoteLogo(key,ids)??false;
  if(applied){const ready=mvt.scene.getLogoReady(key);if(ready)target.genericReady.set(key,new Set(ready));}
  return applied;
 }
});


 let draftDirty=false;
 const stopDraftObserver=observeSavedDrafts(()=>{if(mvt){mvt.scene?.refreshSavedChanges();return;}if(world?.ready&&!busy)syncSavedDrafts(world,world.mapSource,createMeshGeometry,logos);else draftDirty=true;});
 function release(){
  mapCoverage=null;
  if(mvt){const old=mvt;mvt=null;old.tiles?.dispose();old.scene?.dispose();}
  physical?.dispose();physical=null;
  detachMap?.();detachMap=null;detach?.();detach=null;facades?.dispose();facades=null;renderer?.dispose();renderer=null;uploadedCandidates.clear();world=null;forest=null;ready=false;lastRenderPose=null;lastChartCamera=null;lastFocus=null;
 }
 function startMvtStream(origin,coordinates,snapshot){
    const stream={origin,coordinates,snapshot,editingSelection:null,scene:null,tiles:null,state:null,firstDraw:false,started:performance.now(),draw:{frames:0,visible:0,total:0,ms:0,lastAt:0},error:null,logoWorld:{
 genericPending:new Map(),genericReady:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()},
 buildingSlices:new Map(),mapFeatures:[],ready:true,
 getLateLogoCandidates:()=>stream.scene?.getLateLogoCandidates()??[]
 }};mvt=stream;
    const ownedRenderer=renderer;
    stream.scene=createMvtScene({origin,getSavedChanges:()=>listOsmChanges(),radiusM:mvtRadiusM,diagnostics:mvtDiagnostics,createGeometry:createMeshGeometry,releaseGeometry:g=>{if(renderer===ownedRenderer)ownedRenderer.releaseGeometry(g)},yieldFrame,onChange:state=>{
     if(disposed||mvt!==stream)return;
     if(state.status==='error'){stream.error=state.error;status('MVT生成失敗: '+state.error);return}
     stream.state=state;
     const logoWorld=stream.logoWorld;
     const visibleKeys=new Set([...state.buildingKeys,...state.features.filter(f=>f.type==='building').map(f=>f.osmType+'/'+f.osmId)]);
     for(const map of [logoWorld.genericPending,logoWorld.genericReady,logoWorld.genericFallbacks,logoWorld.genericLogoPriority.centers])
      for(const key of map.keys())if(!visibleKeys.has(key))map.delete(key);
     // A replacement batch can retain the same OSM key but lose its old
     // image geometry. Reconcile readiness with the actual scene, not identity.
     for(const [key,ready] of logoWorld.genericReady){
      const current=stream.scene?.getLogoReady(key);
      if(current&&ready.size===current.size&&[...ready].every(id=>current.has(id)))continue;
      if(current?.size)logoWorld.genericReady.set(key,new Set(current));
      else logoWorld.genericReady.delete(key);
      logoWorld.genericFallbacks.delete(key);
     }
     logoWorld.genericLogoPriority.dirty=true;
     logoWorld.buildingSlices=new Map([...visibleKeys].map(key=>[key,true]));
     logoWorld.mapFeatures=state.features;
     logos.publishBatch({genericLogoCandidates:state.logoCandidates,mapFeatures:[]});
     status('MVT表示 '+state.tiles.length+' tiles / '+state.buildingCount+' 建物'+(state.pending?' / 追加生成中':''));
    }});
    stream.tiles=createMvtTileSession({snapshot,initialCenterOnly:true,radiusM:mvtRadiusM,maxConcurrent:2,onChange:state=>{
     if(disposed||mvt!==stream)return;
     const visible=state.tiles.filter(t=>t.visible);
     if(!stream.firstDraw&&visible.length&&visible.every(t=>['empty','unlisted'].includes(t.status)))stream.tiles.expand();
     const failed=visible.filter(t=>t.status==='error');
     if(failed.length)status('MVT取得失敗: '+failed.map(t=>t.key+' '+t.error).join('; '));
     const complete=visible.every(t=>['ready','empty','unlisted'].includes(t.status));
     const tiles=visible.filter(t=>t.status==='ready').map(t=>t.tile);
     stream.scene.update(tiles,{complete});
    }});
    const initial=coordinates.osmAt(poseState.x,poseState.z);stream.scene.setFocus(initial);stream.tiles.updatePosition(initial.lat,initial.lon);

 }
 function resetMapForWarp(x,z){
  if(!Number.isFinite(x)||!Number.isFinite(z))throw new TypeError('Invalid warp position');
  poseState.x=x;poseState.z=z;
  if(disposed||!mvt)return;
  const old=mvt;mvt=null;
  old.tiles.dispose();old.scene.dispose();
  for(const g of uploadedCandidates)renderer.releaseGeometry(g);
  uploadedCandidates.clear();
  facades.dispose();facades=createMapFacadeTextureLayer(renderer,{workQueue});
  lastRenderPose=null;lastChartCamera=null;lastFocus=null;
  startMvtStream(old.origin,old.coordinates,old.snapshot);
 }
 async function load({source='new',tileId='0_0',backend='A',kind='mvt',publicationSha,origin={latitude:35.78444,longitude:139.90061}}={}){
  if(disposed||busy||renderer)throw Error('Create a new World view for another map or backend');
  busy=true;controller=new AbortController();
  const check=()=>{if(disposed||controller.signal.aborted)throw new Error('World load cancelled');};
  try{
   // Optional image metadata and Registry requests run in parallel with map loading.
   // Neither is a prerequisite for renderer initialization or geometry generation.
   if(kind==='map'||kind==='mvt')logos.start();
   const instance=await createRenderer(backend,{profile:'mesh',settings:{background:{color:'#c0d6c5'},fog:{enabled:legacyFog,mode:'linear',color:'#c0d6c5',start:kind==='forest'?120:1000,end:kind==='forest'?220:2200}}});
   if(disposed){instance.dispose();check();}
   renderer=instance;renderer.setRawStarDisplay(rawStarDisplay);if(sunDiscRadiusDegrees!==undefined)renderer.setSunDiscRadiusDegrees(sunDiscRadiusDegrees);await renderer.initialize({canvas});check();setShadowsEnabled(shadowsEnabled);if(attachEnvironment)detach=environment.attach(renderer,{physical:Boolean(environment.physicalLighting)});
   if(environment.physicalLighting){
    const owned=renderer;environment.claimPhysical(owned);
    physical=createPhysicalRenderController(owned,{hdrObserver,humanLighting:humanLighting&&backend==='A'&&!hdrObserver,...(makePhysicalWorker?{makeWorker:makePhysicalWorker}:{}),publishGeometry:g=>environment.publishPhysicalGeometry(owned,g),onFallback:()=>environment.releasePhysical(owned),onDiagnostics:d=>{if(hdrError)owned.setHdrObserver(null);onPhysicalDiagnostics(d);},onError:e=>console.warn('Physical lighting unavailable',e)});
   }
   if(kind==='forest'){const occluder=skyOccluderFor();renderer.setSkyOccluder(occluder);renderer.setLightOccluder(occluder);forest=createForestScene(createMeshGeometry);ready=true;status('森林生成完了');return {objects:forest.length};}
   facades=createMapFacadeTextureLayer(renderer,{workQueue});ready=true;
   if(kind==='mvt'){
    if(!origin)throw Error('MVT origin required');
    const coordinates=createMapCoordinateFrame(origin);
    const [snapshot]=await Promise.all([(publicationSha===undefined?openLatestMvtSnapshot({signal:controller.signal}):openMvtSnapshot({publicationSha,signal:controller.signal})),prepareLogoVisibility()]);check();
    const occluder=skyOccluderFor(coordinates);renderer.setSkyOccluder(occluder);renderer.setLightOccluder(occluder);
    mapCoverage=createMvtCoverage(snapshot);
    startMvtStream(origin,coordinates,snapshot);
    status('MVT配信 '+snapshot.publicationSha+' / 読み込み開始');return {streaming:true};
   }
   // TODO(REMOVE-LEGACY-JSON): Delete the kind='map' JSON load/build path and its
   // map-loader dependency once both Play and Builder exclusively use MVT, including
   // logos, picking, and exact OSM editing-source hydration. Never treat MVT
   // quantized geometry as the original OSM edit source.
   const map=await loadMap({source,tileId,signal:controller.signal,onLog:status});check();
   mapCoverage=createLegacyCoverage(map.tile);
   onMapLoaded(map);check();
   // Visibility overrides must be resolved before any local or remote logo geometry.
   await prepareLogoVisibility();check();
   world={mapSource:source,sourceMap:map,coordinates:createMapCoordinates(map.tile),tileId,transportIndices:new Map(),ready:false,meshes:[],texturedFaces:[],buildingSlices:new Map(),liveMeshes:new Map(),genericReady:new Map(),genericPending:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()},mapFeatures:[],labels:[]};
   syncSavedDrafts(world,source,createMeshGeometry,logos);draftDirty=false;
   const occluder=skyOccluderFor(world.coordinates);renderer.setSkyOccluder(occluder);renderer.setLightOccluder(occluder);
   detachMap=session.attach(world);
   const steps=createMapBuildSteps(map,{halfSize:1000,priorityX:poseState.x,priorityZ:poseState.z,timeBatched:true,splitPreparation:true,independentPlainBuildings:true,independentTransport:true,independentSurfaces:true,onWikiSkip:({id,name,reason,elementKey})=>status('Wikidata スキップ: '+[name,id,reason,elementKey].filter(Boolean).join(' / ')),plainBuildingReuse:(key,input)=>reusableBuilding(session,world,key,input)});
   let control,started=performance.now();
   for(;;){
    check();const result=steps.next(control);control=undefined;
    if(result.done){world.ready=true;world.mapFeatures=result.value.mapFeatures;world.labels=result.value.labels;if(draftDirty){syncSavedDrafts(world,source,createMeshGeometry,logos);draftDirty=false;}status('地図生成完了: '+result.value.counts.buildings+' 建物');return result.value.counts;}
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
  const sample=beginPerformanceFrame(renderer,()=>({app:appName,screen:canvas.parentElement?.id,ready:Boolean(forest||world?.ready),source:world?.mapSource,tile:world?.tileId??'forest',focus,camera,minutes:environment.getMinutes(),pixels:[canvas.width,canvas.height]}));
  let completed=false;
  try{
  poseState.x=focus.x;poseState.z=focus.z;
  const coordinates=mvt?.coordinates??world?.coordinates;
  if(mvt){const p=coordinates.osmAt(focus.x,focus.z);mvt.scene.setFocus(p);mvt.tiles.updatePosition(p.lat,p.lon);}
  const renderCamera=mapCameraRenderPose(coordinates,camera,focus.x,focus.z);
  const pose={...renderCamera,far:camera.far??(forest?220:MATSUDO_FAR_M),near:camera.near??(forest? .1:matsudoCameraNear(camera,flightAltitude,protectedSphere))};
  solarCamera=pose;
  if(physical){const observer=environment.getObserver();physical.request({...observer,minutes:environment.getMinutes(),moonGain:environment.getMoonGain(),heightM:Math.max(0,camera.eye[1])});}
  if(forest){resize();const scene=forest.map(o=>({...o,...forestVisibility(o.name)}));const snapshot=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...scene,...objects]});if(sample){sample.totalMeshes=scene.length;sample.visibleMeshes=scene.length;sample.excludedMeshes=0;markPerformance(sample,'snapshotMs');}drawFrame(snapshot,[],sample);completed=true;return true;}
  if(mvt){
   try{logos.refresh();}catch(error){console.warn('Optional MVT logo update failed',error);}
   const visible=visibleGeometry(pose,canvas.clientWidth/Math.max(1,canvas.clientHeight));
   const horizontalClip={center:[focus.x,focus.z],radius:previewRadiusM};
   const meshes=(mvt.state?.geometry??[]).filter(visible).map(g=>({id:g.id,geometry:g,position:[0,0,0],horizontalClip}));
   resize();const snapshot=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...meshes,...objects.map(item=>mapObjectRenderPose(coordinates,item))]});
   const drawStart=mvtDiagnostics?performance.now():0;
   drawFrame(snapshot,facades.prepare(mvt.state?.faces??[]).map(item=>({...item,horizontalClip})),sample);facades.releaseRetired();
   lastRenderPose=pose;lastChartCamera=camera;lastFocus=focus;
   if(mvtDiagnostics){mvt.draw.frames++;mvt.draw.visible=meshes.length;mvt.draw.total=mvt.state?.geometry.length??0;mvt.draw.ms+=performance.now()-drawStart;mvt.draw.lastAt=performance.now();}
   if(!mvt.firstDraw&&mvt.state?.geometry.length&&meshes.length){mvt.firstDraw=true;status('MVT初期地図描画 '+Math.round(performance.now())+' ms（ページ開始） / '+Math.round(performance.now()-mvt.started)+' ms（取得開始後）');mvt.tiles.expand();}
   completed=true;return true;
  }
  try{logos.refresh();}catch(error){console.warn('Optional logo update failed',error);}
  if(sample)markPerformance(sample,'setupMs');
  const visible=visibleGeometry(pose,canvas.clientWidth/Math.max(1,canvas.clientHeight));
  const meshes=world?[...world.meshes,...world.liveMeshes.values()].filter(g=>g&&visible(g)).map(g=>({id:g.id,geometry:g,position:[0,0,0],yaw:0,opacity:1,visible:true})):[];
  if(sample){sample.totalMeshes=(world?.meshes.length??0)+(world?.liveMeshes.size??0);sample.visibleMeshes=meshes.length;sample.excludedMeshes=sample.totalMeshes-meshes.length;markPerformance(sample,'visibilityMs');}
  resize();const snapshot=createMeshRenderSnapshot({frameId:++frame,camera:pose,objects:[...meshes,...objects.map(item=>mapObjectRenderPose(world?.coordinates,item))]});
  if(sample)markPerformance(sample,'snapshotMs');
  const surfaces=facades.prepare(world?.texturedFaces||[]);if(sample)markPerformance(sample,'facadeMs');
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
 function refreshSavedDrafts(){if(disposed)return;if(mvt){mvt.scene?.refreshSavedChanges();return;}if(world?.ready&&!busy)syncSavedDrafts(world,world.mapSource,createMeshGeometry,logos);else draftDirty=true;}
 function preloadLogo(id){return !disposed&&ready&&logos.preload(id);}
 return {load,render,resetMapForWarp,setShadowsEnabled,setMapRadius,environment,getMapCoverage:()=>disposed?null:mapCoverage,refreshSavedDrafts,getMvtDiagnostics(){return mvtDiagnostics&&mvt?{elapsedMs:Math.round(performance.now()-mvt.started),firstDraw:mvt.firstDraw,error:mvt.error,draw:{...mvt.draw},fetch:mvt.tiles?.getDiagnostics(),scene:mvt.scene?.getDiagnostics()}:null},preloadLogo,getLogoDiagnostics,getMapViewState,getSolarDisplay:()=>!disposed&&solarCamera?renderer?.getSolarDisplay?.(solarCamera)??null:null,getElementState:(type,id)=>mvt?getEditingElementState(type,id):getElementState(type,id),loadEditingTile,loadBuildingEditingSource,getBuildingOccupants:feature=>{
  if(!mvt)return getBuildingOccupants(world,feature);
  const selected=currentEditingSelection();
  if(!selected||selected.locator.type!==feature?.osmType||selected.locator.id!==String(feature?.osmId))throw Error('編集原本を確認できません');
  if(selected.tenantKeys){
   return selected.tenantKeys.map(key=>assignedBuildingTenant(selected.originals.get(key),mvt.coordinates.xy,selected.tenantMetadata?.[key]));
  }
  const elements=[...selected.originals.values()];
  const original=selected.originals.get(selected.locator.type+'/'+selected.locator.id);
  return getBuildingOccupants({sourceMap:{elements},coordinates:mvt.coordinates,mapFeatures:[{...feature,osmId:original.id}],ready:true},{...feature,osmId:original.id});
 },getBuildingFacadeDecision:feature=>{
  if(!mvt)return getBuildingFacadeDecision(world,feature);
  const selected=currentEditingSelection();
  if(!selected||selected.locator.type!==feature?.osmType||selected.locator.id!==String(feature?.osmId))return null;
  const original=selected.originals.get(selected.locator.type+'/'+selected.locator.id);
  return getBuildingFacadeDecision({sourceMap:{elements:[...selected.originals.values()]},coordinates:mvt.coordinates},{...feature,osmId:original.id});
 },updateBuilding,updateElement,pickBuildingAt,renderIsolatedScene,clearIsolatedScene,get ready(){return Boolean(forest||world?.ready||mvt?.state);},getMapFeatures:()=>mvt?.state?.features??world?.mapFeatures.slice()??[],getLabels:()=>world?.labels.slice()??[],dispose(){if(disposed)return;disposed=true;stopDraftObserver();controller?.abort();logos.dispose();if(!busy)release();}};
}
