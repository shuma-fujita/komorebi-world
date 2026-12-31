import {isRegisteredFacility} from './facility-identity.js';
import {GROUND_SURFACE_RENDER} from '../ground-surface.js';
import {objectPose,placeObjectPoint,placeObjectGeometry} from './object-placement.js';
import {planTenantFacades,plannedLogoGroups,facadeWallSlices,planBuildingRoof,roofMaterialKey} from '../objects/buildings/tenant-facade-plan.js';
import {withStoreFootprintReuse,collectBuildingTenants,collectWayOwners} from '../objects/buildings/store-matching.js?v=way-owner-20261219';
import {measureStartup} from './startup-profile.js?v=registry-batch-20261207';
import {estimateBuildingHeight,validBuildingHeight} from './building-height.js?v=storey-height-20261206';
import {priorityDistanceSq,comparePriority,shouldReprioritize} from './map-priority.js?v=shared-distance-v1-20261129';
import {inferBuildingLevelsFromTenants} from './map-tenant-levels.js?v=way-owner-20261219';
import {matchLoveHotelBuildings,resolveLoveHotelColor,resolveLoveHotelFloorSpans} from '../objects/buildings/love-hotel/osm-adapter.js?v=brothel-floor5-20261119';
import {paintLoveHotelWall} from '../objects/buildings/love-hotel/common.js?v=brothel-floor5-20261119';
import {LOVE_HOTEL_COLOR} from '../objects/buildings/love-hotel/const.js?v=love-hotel-pink-20261119';
import {CONVENIENCE_DOOR_WIDTH_M,groundGlazingTop} from '../objects/buildings/facade-glazing.js';
import {groundFacadeBlockedWalls,selectEntranceWall,blockedBuildingWalls,selectLogoWalls,assessFacadeWalls} from './entrance-wall-selection.js?v=entrance-road-priority-20261206';
import {matchFoodBuildings,resolveFoodPaint} from '../objects/buildings/food/osm-adapter.js?v=storey-height-20261206';
import {matchLogoBuildings,paintLogoBuilding,contiguousLogoGroups,hasOwnBuildingLogo,isBuildingLogoOwner} from '../objects/buildings/logos/osm-adapter.js?v=remove-hidakaya-20261206';
import {buildingLogoBackground} from '../objects/buildings/brand-facade.js';
import {registryLogoChoice,registryLogoTargets,getLogoRegistryCatalog} from './logo-registry-source.js?v=emission-settings-20261208';
import {resolveLogoLevels} from '../objects/buildings/logos/levels.js?v=storey-height-20261206';
import {resolveTopLogoPlacement} from '../objects/buildings/store-levels.js?v=storey-height-20261206';
import {paintFoodWall} from '../objects/buildings/food/common.js?v=wall-dedup-step1-v1-20261124';
import {createMapCoordinates} from './map-coordinates.js?v=wgs84-grid-20261210';
import {curvedTriangleEmitter} from './curved-surfaces.js?v=wgs84-grid-20261210';
import {parkingAreaFromOsm} from '../objects/parking/osm-adapter.js?v=parking-surface-v1-20261122';
import {paintTerrain,terrainKind,collectWaterPolygons,paintExcavation,LAND_Y} from './terrain-surfaces.js?v=simple-terrain-depth1m-20261206';
import {paintParkingArea} from '../objects/parking/common.js?v=parking-orange-u-inward-v3-20261122';
// Step 4-B: keep the Step 3 initial ordering, then reprioritize only unfinished
// features when the helicopter moves >= 50m. Sorting yields every 512 operations
// so the browser can enforce the existing per-frame time budget.
function createFeatureWorkQueue(elements,xy,priorityX,priorityZ,external=false){
 const entries=elements.map((element,index)=>{
  const points=element.geometry?.length?element.geometry:(Number.isFinite(element.lat)&&Number.isFinite(element.lon)?[element]:
   terrainKind(element.tags)&&Array.isArray(element.polygons)?element.polygons.flatMap(p=>p.outer||[]):[]);
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(const point of points){
   const [x,z]=xy(point);
   if(!Number.isFinite(x)||!Number.isFinite(z))continue;
   minX=Math.min(minX,x);maxX=Math.max(maxX,x);
   minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  }
  const centerX=(minX+maxX)/2,centerZ=(minZ+maxZ)/2;
  const bounds=Number.isFinite(centerX)&&Number.isFinite(centerZ)?[minX,maxX,minZ,maxZ]:null;
  return {element,index,centerX,centerZ,bounds,distanceSq:priorityDistanceSq(centerX,centerZ,priorityX,priorityZ)};
 });
 if(!external)entries.sort(comparePriority);
 const compare=comparePriority;
 const total=entries.length;
 let pending=entries,cursor=0,focusX=priorityX,focusZ=priorityZ;
 const consumed=new Set();
 return {
  total,
  peek(){return pending[cursor]??null;},
  entries:()=>entries.map(({index,centerX,centerZ,bounds})=>({index,x:centerX,z:centerZ,bounds})),
  forgetIndex(index){consumed.delete(index);},
  takeIndex(index){const e=entries[index];if(!e||consumed.has(index))throw Error('Invalid external feature index '+index);consumed.add(index);return e;},
  takeNext(){return cursor<pending.length?pending[cursor++]:null;},
  *reprioritize(x,z){
   if(!shouldReprioritize(focusX,focusZ,x,z))return false;
   focusX=x;focusZ=z;
   const remaining=pending.length-cursor;
   if(remaining<2)return false;
   let source=pending.slice(cursor),destination=new Array(remaining);
   // Do not change the active queue until the new order is fully prepared.
   for(let i=0;i<remaining;i++){
    const entry=source[i];
    entry.distanceSq=priorityDistanceSq(entry.centerX,entry.centerZ,x,z);
    if((i+1)%512===0)yield {type:'priority',phase:'distance'};
   }
   // Incremental stable mergesort: bounded work per yield (no 20k-item sort spike).
   let operations=0;
   for(let width=1;width<remaining;width*=2){
    for(let start=0;start<remaining;start+=2*width){
     let left=start,right=Math.min(start+width,remaining),end=Math.min(start+2*width,remaining);
     const mid=right;
     for(let out=start;out<end;out++){
      if(left<mid&&(right>=end||compare(source[left],source[right])<=0))destination[out]=source[left++];
      else destination[out]=source[right++];
      if(++operations%512===0)yield {type:'priority',phase:'sort'};
     }
    }
    [source,destination]=[destination,source];
   }
   pending=source;cursor=0;
   yield {type:'priority',phase:'done'};
   return true;
  }
 };
}
// A single candidate planner serves the progressive build and late optional catalog arrival.
// Each source starts independently. A successful Registry image overrides only its linked tenant.
export function describeRemoteLogoCandidate(stores,tags,height,inferredLevels,osmKey,centerX,centerZ,tenantPlan=null){
 const qids=[...new Set((stores||[]).map(s=>s.brand?.wikidataId).filter(Boolean))];
 const ids=[],fallbacks={},skipped=[],names={};
 for(const id of qids){
  const matches=stores.filter(s=>s.brand?.wikidataId===id);
  const first=matches.find(s=>s.name);
  if(first)names[id]=first.name;
  const spans=matches.some(s=>isBuildingLogoOwner(s,osmKey,tags))?[{bottom:0,top:height}]:resolveLogoLevels(stores,tags,height,inferredLevels,'wikidata:'+id);
  const groups=plannedLogoGroups(stores,'wikidata:'+id,null,tenantPlan,spans);
   if(groups.legacy.length||groups.shared.length)ids.push(id);
  else skipped.push({id,name:names[id]||'',
   reason:matches.every(s=>s.level==null||String(s.level).trim()==='')?'levelタグなし':'描画可能な階なし'});
 }
 for(const target of registryLogoTargets(stores)){
  const eligible=(stores||[]).map(store=>target.stores.includes(store)
   ?{...store,brand:{...store.brand,id:target.brandId}}:store);
  const spans=target.stores.some(s=>isBuildingLogoOwner(s,osmKey,tags))?[{bottom:0,top:height}]:target.placement?resolveTopLogoPlacement(eligible,tags,height,inferredLevels,target.brandId,target.placement):resolveLogoLevels(eligible,tags,height,inferredLevels,target.brandId);
  const {legacy,shared}=plannedLogoGroups(eligible,target.brandId,target.placement,tenantPlan,spans);
   const ground=legacy.find(span=>Math.abs(span.bottom)<1e-8);
  // Building sign rectangles are painted without groundGlassTop (upper-only).
  // Request the same variant as paintLogoBuilding's sign-layout branch.
  const variants=target.stores.some(s=>isBuildingLogoOwner(s,osmKey,tags))
   ?[registryLogoChoice(target.domain,true,target.display)?.id].filter(Boolean)
   :[...new Set([...contiguousLogoGroups(legacy),...shared].map(group=>{
   const groundOnly=!target.placement&&(group.tenantWallSpans?group.groundGlassTop!==null&&group.top<=group.groundGlassTop+1e-8:ground&&group.bottom<1e-8&&group.top<=ground.top+1e-8);
   return registryLogoChoice(target.domain,!groundOnly,target.display)?.id;
  }).filter(Boolean))];
  ids.push(...variants);
 }
 const unique=[...new Set(ids)];
 return qids.length||unique.length?{osmKey,ids:unique,fallbacks,names,skipped,centerX,centerZ}:null;
}
// Snapshot currently available Registry-to-OSM matches once per metadata
// notification. A building can use this index as soon as its OWN batch is
// published, even if the rest of the map is still streaming.
// Shared per-source Registry index lifecycle for both streaming and legacy maps.
export function createRegistryCandidateCache(map,halfSize=1000){
 let previousCatalog=null,previousSize=-1,index=null;
 return {candidates(features){
  const catalog=getLogoRegistryCatalog(),size=catalog?.records.size??0;
  if(catalog!==previousCatalog||size!==previousSize){
   previousCatalog=catalog;previousSize=size;
   index=size?createLateLogoCandidateIndex(map,halfSize):null;
  }
  return index?.candidates(features)||[];
 }};
}
export function createLateLogoCandidateIndex(map,halfSize=1000){
 if(!getLogoRegistryCatalog()?.records.size||!map?.elements?.length)return null;
 const {xy}=createMapCoordinates(map.tile);
 const [matches,tenants,wayOwners]=withStoreFootprintReuse(xy,()=>[
  measureStartup("registry:match","",()=>matchLogoBuildings(map.elements,xy,halfSize)),
  collectBuildingTenants(map.elements,xy,halfSize),
  collectWayOwners(map.elements,xy,halfSize)
 ]);
  const matched=new Map([...matches].map(([id,stores])=>[String(id),stores]));
 const inferred=measureStartup("registry:levels","",()=>inferBuildingLevelsFromTenants(map.elements,xy,halfSize,wayOwners));
 return {
  candidates(features,domain=null){
   const candidates=[];
   for(const b of features||[]){
    if(b.type!=='building')continue;
    const stores=matched.get(String(b.osmId));
    if(!stores?.some(store=>store.brand?.registryDomain&&
     (!domain||store.brand.registryDomain===domain)))continue;
    const bounds=b.bounds||[];
    const missing=!Number.isFinite(Number(b.tags?.height))&&
     !Number.isFinite(Number(b.tags?.['building:levels']));
    const inferredLevels=missing?inferred.get(b.osmId)||null:null;
     const tenantPlan=!hasOwnBuildingLogo(stores,b.osmType+'/'+b.osmId,b.tags)
     ?planTenantFacades(b.points,tenants.get(b.osmId)||[],b.tags,b.height,inferredLevels):null;
     const candidate=describeRemoteLogoCandidate(stores,b.tags,b.height,
     missing?inferred.get(b.osmId)||null:null,b.osmType+'/'+b.osmId,
     (bounds[0]+bounds[1])/2,(bounds[2]+bounds[3])/2,tenantPlan);
    if(candidate?.ids.some(id=>id.startsWith('registry:')&&
     (!domain||id.startsWith('registry:'+domain+':'))))candidates.push(candidate);
   }
   return candidates;
  }
 };
}
// Compatibility for callers needing a one-shot lookup. The live map reuses
// an index instead of rescanning all OSM features at each building batch.
export function collectLateLogoCandidates(map,features,halfSize=1000){
 return createLateLogoCandidateIndex(map,halfSize)?.candidates(features)||[];
}

// Door selection and road rendering share the same category and width.
function roadStyle(highway){
 const pedestrian=['footway','pedestrian','path','steps','cycleway','corridor','living_street'].includes(highway);
 const width=pedestrian?(highway==='pedestrian'?6:2.2):['primary','secondary','tertiary','trunk'].includes(highway)?10:['service','residential','unclassified'].includes(highway)?5.5:3.2;
 return {pedestrian,width,highway};
}
// Shared wall decision; editor requests it only on opening a building.
function resolveFacadeDecision(p,roadSegments,nearbyBuildings){
 const blockedWalls=blockedBuildingWalls(p,nearbyBuildings);
 const groundFacadeBlocked=groundFacadeBlockedWalls(p,blockedWalls,CONVENIENCE_DOOR_WIDTH_M);
 const facadeAssessment=assessFacadeWalls(p,roadSegments,nearbyBuildings,blockedWalls);
 const frontEdge=selectEntranceWall(p,roadSegments,nearbyBuildings,CONVENIENCE_DOOR_WIDTH_M,blockedWalls,facadeAssessment);
 const logoWallIndices=selectLogoWalls(p,roadSegments,nearbyBuildings,blockedWalls,facadeAssessment);
 return {blockedWalls,groundFacadeBlocked,facadeAssessment,frontEdge,logoWallIndices};
}
export function getEditorFacadeDecision(map,feature,coordinates=null){
 if(!map?.elements||!feature?.points?.length)return null;
 const p=feature.points,{xy}=coordinates??createMapCoordinates(map.tile);
 const xs=p.map(q=>q[0]),zs=p.map(q=>q[1]),minX=Math.floor((Math.min(...xs)-35)/50),maxX=Math.floor((Math.max(...xs)+35)/50),minZ=Math.floor((Math.min(...zs)-35)/50),maxZ=Math.floor((Math.max(...zs)+35)/50);
 const roads=[],nearby=new Map();
 for(const way of map.elements){
  if(way.tags?.highway&&!['construction','proposed'].includes(way.tags.highway)){
   const pts=(way.geometry||[]).map(xy),style=roadStyle(way.tags.highway);
   for(let i=1;i<pts.length;i++)roads.push([pts[i-1],pts[i],style]);
  }
  if(way.id===feature.osmId||!way.tags?.building||way.tags.building==='no'||!Array.isArray(way.geometry)||way.geometry.length<4)continue;
  const pts=way.geometry.map(xy);
  if(Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][1]-pts.at(-1)[1])>.5)continue;
  pts.pop();
  const x=pts.map(q=>q[0]),z=pts.map(q=>q[1]);
  if(Math.floor(Math.max(...x)/50)>=minX&&Math.floor(Math.min(...x)/50)<=maxX&&Math.floor(Math.max(...z)/50)>=minZ&&Math.floor(Math.min(...z)/50)<=maxZ)nearby.set(way.id,pts);
 }
 const d=resolveFacadeDecision(p,roads,[...nearby.values()]);
 return {...d,ownerKey:feature.osmType+'/'+feature.osmId,blockedWalls:[...d.blockedWalls],groundFacadeBlocked:[...d.groundFacadeBlocked]};
}
// Convert verified OSM map data into renderer-independent meshes and roof labels.
// Defaults preserve the original Matsudo 500m test snapshot.
// One geometry implementation feeds both the legacy synchronous builder and
// the time-budgeted Step 3 renderer. Each yield occurs AFTER a whole OSM item.
export function* createMapBuildSteps(map,{latitude=35.78444,longitude=139.90061,halfSize=250,priorityX=0,priorityZ=0,timeBatched=false,splitPreparation=false,profile=null,enabledGenericLogos=null,remoteLogoOnly=null,coveredRegistryDomains=null,wallShellReadyLogos=null,swapPreparation=null,remoteTargetKey=null,plainBuildingReuse=null,independentPlainBuildings=false,independentTransport=false,independentSurfaces=false,cooperativePriority=false,externalPriority=false,streamingResidency=false,onWikiSkip=null}={}){
 // Legacy snapshots keep their exact origin; indexed 2km tiles derive it
 // from the immutable EPSG:6677 grid rather than caller-supplied coordinates.
 const coordinates=createMapCoordinates(map.tile,{latitude,longitude});
 const HALF=halfSize,{xy,gridXY}=coordinates;
 // Caller-owned cache is confined to one synchronous remote-logo swap.
 const reuse=(key,work)=>{
  if(!swapPreparation)return work();
  if(!swapPreparation.has(key))swapPreparation.set(key,measureStartup('logo:swap-prepare-'+key,'',work));
  return swapPreparation.get(key);
 };
const color=c=>[(c>>16&255)/255,(c>>8&255)/255,(c&255)/255];
const palette=[0xc9bba8,0x9baeb8,0xb7b0a8,0xdbbfaa,0xabae9e,0xc4a99d];
function builder(){return {positions:[],normals:[],colors:[]};}
function groundBuilder(){return {...builder(),...GROUND_SURFACE_RENDER};}
function tri(mesh,a,b,c,tint){
 const u=b.map((v,i)=>v-a[i]),v=c.map((w,i)=>w-a[i]);
 const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
 const length=Math.hypot(...n)||1,norm=n.map(x=>x/length),rgb=color(tint);
 for(const p of [a,b,c]){mesh.positions.push(...p);mesh.normals.push(...norm);mesh.colors.push(...rgb);}
}
function quad(m,a,b,c,d,t){tri(m,a,b,c,t);tri(m,a,c,d,t);}
 const gridTri=coordinates.curved?curvedTriangleEmitter(tri,coordinates.gridToSurface):tri;
 const localTri=coordinates.curved?curvedTriangleEmitter(tri,coordinates.localToSurface):tri;
 const gridQuad=(m,a,b,c,d,t)=>{gridTri(m,a,b,c,t);gridTri(m,a,c,d,t);};
 const localQuad=(m,a,b,c,d,t)=>{localTri(m,a,b,c,t);localTri(m,a,c,d,t);};
function signedArea(p){let sum=0;for(let i=0,j=p.length-1;i<p.length;j=i++)sum+=p[j][0]*p[i][1]-p[i][0]*p[j][1];return sum/2;}
function top(m,p,h,t,emit=tri){
 // Simple ear clipping handles concave OSM footprints without a Three.js dependency.
 const idx=p.map((_,i)=>i),ccw=signedArea(p)>0;
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 let guard=0;
 while(idx.length>3&&guard++<p.length*p.length){
  let found=false;
  for(let i=0;i<idx.length;i++){
   const ia=idx[(i+idx.length-1)%idx.length],ib=idx[i],ic=idx[(i+1)%idx.length],a=p[ia],b=p[ib],c=p[ic];
   if((ccw?1:-1)*cross(a,b,c)<=1e-7)continue;
   let overlaps=false;
   for(const j of idx)if(j!==ia&&j!==ib&&j!==ic){
    const q=p[j],s1=cross(a,b,q),s2=cross(b,c,q),s3=cross(c,a,q);
    if(ccw?Math.min(s1,s2,s3)>=-1e-7:Math.max(s1,s2,s3)<=1e-7){overlaps=true;break;}
   }
   if(overlaps)continue;
   if(ccw)emit(m,[a[0],h,a[1]],[c[0],h,c[1]],[b[0],h,b[1]],t);
   else emit(m,[a[0],h,a[1]],[b[0],h,b[1]],[c[0],h,c[1]],t);
   idx.splice(i,1);found=true;break;
  }
  if(!found)break;
 }
 if(idx.length===3){const a=p[idx[0]],b=p[idx[1]],c=p[idx[2]];if(ccw)emit(m,[a[0],h,a[1]],[c[0],h,c[1]],[b[0],h,b[1]],t);else emit(m,[a[0],h,a[1]],[b[0],h,b[1]],[c[0],h,c[1]],t);}
}
// Reuse the building's original cap triangulation for a facade-owned roof.
// Its original cap is OMITTED when the facade receives these triangles.
function roofPositions(p,h){const mesh=builder();top(mesh,p,h,0xffffff);return mesh.positions;}
// All facade routes publish material claims into this one building-cap rule.
// Candidate roof geometry is retained for asynchronous material arbitration.
function applyBuildingRoof(m,p,h,plan,claims,faces,tint,emitPlain=true){
 const roof=planBuildingRoof(p,h,plan,claims);
 const assigned=new Set();
 for(const {claim,pieces} of roof.owned){
  const key=roofMaterialKey(claim);
  const face=faces.find(f=>Math.abs(f.top-h)<1e-6&&roofMaterialKey(f)===key&&!assigned.has(f));
  if(face){
   assigned.add(face);
   face.roofMaterialKey=key;
   face.roofCandidatePositions=pieces.flatMap(piece=>roofPositions(piece,h));
   // Copy arrays: object placement transforms both arrays independently.
   face.roofPositions=face.roofCandidatePositions.slice();
  }
 }
 if(emitPlain)for(const piece of roof.plain)top(m,piece,h,tint);
 return roof.owned.map(({claim})=>roofMaterialKey(claim));
}
// Step 1: remove the original opaque wall only where the accepted image
// facade generates its own solid background. The shared image painter skips
// edges <= 0.1m, leaves blocked ground floors unpainted, and reserves the
// bottom 75% for glazing. Keep the backing behind glazing until Step 3.
function imageWallExclusions(groups,length,blocked){
 if(length<=.1||!groups.length)return [];
 return groups.map(({bottom,top,groundGlassTop})=>{
  const ground=Number.isFinite(groundGlassTop)&&groundGlassTop>bottom+1e-8&&groundGlassTop<=top+1e-8;
  return {bottom:ground?(blocked?groundGlassTop:groundGlazingTop(bottom,groundGlassTop)):bottom,top};
 }).filter(span=>span.top>span.bottom+1e-8).sort((a,b)=>a.bottom-b.bottom);
}
function building(m,p,h,t,spans,front,tags,pinkSpans=[],foodSpans=[],blockedWalls=new Set(),paintedGroups=[],texturedFaces=null,ownerKey=null,roofTint=t,groundFacadeBlocked=blockedWalls){
 const n=p.length,area=signedArea(p),outward=area>0?1:-1;
 const edges=p.map((a,i)=>{
  const b=p[(i+1)%n],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
  return {a,b,len,mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],normal:[outward*dz/len,-outward*dx/len]};
 });
 let back=-1,bestDot=.35;
 for(let i=0;front>=0&&i<n;i++)if(i!==front){
  const dot=-(edges[front].normal[0]*edges[i].normal[0]+edges[front].normal[1]*edges[i].normal[1]);
  if(dot>bestDot){bestDot=dot;back=i;}
 }
 for(let i=0;i<n;i++){
  const e=edges[i],side=i===front?'front':i===back?'back':'side';
  const blocked=blockedWalls.has(i);
  for(const slice of facadeWallSlices(paintedGroups,i)){
   const point=u=>[e.a[0]+(e.b[0]-e.a[0])*u,e.a[1]+(e.b[1]-e.a[1])*u];
   paintFoodWall(quad,m,point(slice.start),point(slice.end),h,t,spans,foodSpans,side,outward,blocked,
    imageWallExclusions(slice.groups,e.len*(slice.end-slice.start),groundFacadeBlocked.has(i)),texturedFaces,ownerKey);
  }
  paintLoveHotelWall(quad,m,e.a,e.b,pinkSpans,LOVE_HOTEL_COLOR,outward);
 }
 if(roofTint!==null)top(m,p,h,roofTint);
 return front;
}
function strip(m,points,width,t,y=.265){
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  if(len<.01)continue;
  const nx=-dz/len*width/2,nz=dx/len*width/2;
  localQuad(m,[a[0]-nx,y,a[1]-nz],[a[0]+nx,y,a[1]+nz],[b[0]+nx,y,b[1]+nz],[b[0]-nx,y,b[1]-nz],t);
 }
}
function rectangle(m,x0,z0,x1,z1,t){gridQuad(m,[x0,LAND_Y,z0],[x0,LAND_Y,z1],[x1,LAND_Y,z1],[x1,LAND_Y,z0],t);}
 let buildings=palette.map(builder),roads=groundBuilder(),walks=groundBuilder(),rails=groundBuilder(),parkings=groundBuilder(),terrain=groundBuilder();
 let transportMeshes=[];
 let buildingSlices=[]; // Per-building spans inside existing grouped batch meshes.
 let genericLogoCandidates=[]; // Defer only unknown-QID signage; normal walls remain.
 let texturedFaces=[]; // UV-mapped facade surfaces live outside the fixed Engine mesh contract.
 const roofMaterialOwners=new Map(); // Accepted cap material keys per building.
 const floor=groundBuilder(),waterAndBanks=groundBuilder(),labels=[],mapFeatures=[],poiLabels=[];

 // Step 1: prioritize complete OSM features nearest the helicopter.
 // Step 2: group completed feature geometries for gradual display.
 // Step 3: yield between complete features when the caller's time budget expires.
 // The original element index breaks distance ties deterministically.
 const originalOrder=new WeakMap();
 const measurePreparation=(name,work)=>{
  if(!profile)return work();
  const started=performance.now();
  try{return work();}finally{profile.record('prep:'+name,performance.now()-started);}
 };
 // Only remote swaps opt in: all source elements remain available to
 // ownership, height and wall/road assessment, but only the target is painted.
 const targetOnly=remoteTargetKey!==null&&Boolean(remoteLogoOnly||wallShellReadyLogos);
 const featureQueue=measurePreparation('描画順序',()=>createFeatureWorkQueue(
  targetOnly?map.elements.filter(e=>e.type+'/'+e.id===remoteTargetKey):map.elements,xy,priorityX,priorityZ,externalPriority));
 if(splitPreparation)yield {type:'preparation',phase:'order'};
 // Every batch contains only fully generated features. Keep the ground
 // in its own first batch so the helicopter always has visible terrain.
 const displayBatches=[{meshes:[floor],...(independentSurfaces?{transportKeys:['terrain:ground']}:{ }),labels:[],mapFeatures:[],texturedFaces:[],start:-1,end:-1}];
 const batchSize=Math.max(1,Math.ceil(featureQueue.total/24));
 let batchStart=0,processed=0,lastLabelIndex=0,lastFeatureIndex=0,lastPoiIndex=0;
 // Track the REAL processed order, not the initially predicted distance rank.
 // This remains identical in Step 4-A and stays valid after reprioritization.
 const processedIndices=[],completedBatchByIndex=new Array(featureQueue.total);
 function flushBatch(end){
  const meshes=[...buildings,roads,walks,rails,parkings,terrain,...transportMeshes.map(t=>t.mesh)].filter(m=>m.positions.length>0);
  const batch={meshes,start:batchStart,end,...(externalPriority?{sourceIndices:processedIndices.slice(streamingResidency?0:batchStart,streamingResidency?undefined:end+1)}:{}),labels:[...labels.slice(lastLabelIndex),...poiLabels.slice(lastPoiIndex)],mapFeatures:mapFeatures.slice(lastFeatureIndex),
   buildingSlices:buildingSlices.map(slice=>({osmKey:slice.osmKey,meshIndex:meshes.indexOf(slice.mesh),start:slice.start,end:slice.end,...(slice.plainInput?{plainInput:slice.plainInput}:{})})),
   genericLogoCandidates,texturedFaces};
  const transportByMesh=new Map(transportMeshes.map(t=>[t.mesh,t]));
  if(independentTransport||independentSurfaces)batch.transportKeys=meshes.map(m=>transportByMesh.get(m)?.key||null);
  if(meshes.length||batch.labels.length||batch.mapFeatures.length){
   if(!streamingResidency){displayBatches.push(batch);
     for(let i=batchStart;i<=end;i++)completedBatchByIndex[processedIndices[i]]=batch;}
  }
  if(streamingResidency){labels.length=0;mapFeatures.length=0;poiLabels.length=0;processedIndices.length=0;lastLabelIndex=0;lastFeatureIndex=0;lastPoiIndex=0;}
  else {lastLabelIndex=labels.length;lastFeatureIndex=mapFeatures.length;lastPoiIndex=poiLabels.length;}
  buildings=palette.map(builder);roads=groundBuilder();walks=groundBuilder();rails=groundBuilder();parkings=groundBuilder();terrain=groundBuilder();
  transportMeshes=[];buildingSlices=[];genericLogoCandidates=[];texturedFaces=[];
  batchStart=end+1;
  return batch;
 }
 const [foodBuildings,logoBuildings,buildingTenants,wayOwners]=reuse('stores',()=>withStoreFootprintReuse(xy,()=>[
  measurePreparation('飲食店紐付け',()=>matchFoodBuildings(map.elements,xy,HALF)),
  measurePreparation('ロゴ紐付け',()=>matchLogoBuildings(map.elements,xy,HALF,onWikiSkip)),
   measurePreparation('テナント情報',()=>collectBuildingTenants(map.elements,xy,HALF)),
  collectWayOwners(map.elements,xy,HALF)
 ]));
 if(splitPreparation)yield {type:'preparation',phase:'stores'};
 const loveHotelBuildings=reuse('hotel',()=>measurePreparation('ラブホテル紐付け',()=>matchLoveHotelBuildings(map.elements,xy,HALF)));
 if(splitPreparation)yield {type:'preparation',phase:'hotel'};
 const inferredTenantLevels=reuse('levels',()=>measurePreparation('階数推定',()=>inferBuildingLevelsFromTenants(map.elements,xy,HALF,wayOwners)));
 if(splitPreparation)yield {type:'preparation',phase:'levels'};
 // All buildings participate in common obstruction checks, regardless of brand.
 // Preproject them once rather than repeatedly scanning OSM geometry per wall.
 const CELL=50;
 const cellKey=(x,z)=>x+','+z;
 const buildingCells=reuse('buildings',()=>measurePreparation('建物位置整理',()=>{
 const buildingCells=new Map();
 for(const way of map.elements){
   if(!way.tags?.building||way.tags.building==='no'||!Array.isArray(way.geometry)||
    way.geometry.length<4)continue;
   const points=way.geometry.map(xy);
   if(Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])>.5)continue;
   points.pop();
   if(points.length<3)continue;
   const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
   const other={id:way.id,points};
   for(let x=Math.floor(Math.min(...xs)/CELL);x<=Math.floor(Math.max(...xs)/CELL);x++)
    for(let z=Math.floor(Math.min(...zs)/CELL);z<=Math.floor(Math.max(...zs)/CELL);z++){
     const key=cellKey(x,z);
     if(!buildingCells.has(key))buildingCells.set(key,[]);
     buildingCells.get(key).push(other);
    }
  }
 return buildingCells;
 }));
 if(splitPreparation)yield {type:'preparation',phase:'buildings'};
 const roadSegments=reuse('roads',()=>measurePreparation('道路情報整理',()=>{
 const roadSegments=[];
 for(const way of map.elements){
   if(!way.tags?.highway||['construction','proposed'].includes(way.tags.highway))continue;
   const pts=(way.geometry||[]).map(xy),style=roadStyle(way.tags.highway);
   for(let i=1;i<pts.length;i++)roadSegments.push([pts[i-1],pts[i],style]);
  }
 return roadSegments;
 }));
 if(splitPreparation)yield {type:'preparation',phase:'roads'};
 // Preserve distinct OSM identities even when names and positions match.
 // First valid occurrence in source order wins, independent of flight priority.
 const poiSourceByKey=new Map(),publishedPoiKeys=new Set();
 if(!targetOnly)measurePreparation('施設ラベル整理',()=>{
 for(const e of map.elements){
   if(!['node','way'].includes(e.type)||!isRegisteredFacility(e))continue;
   const name=String(e.tags['name:ja']||e.tags.name||'').trim();
   if(!name)continue;
   if(e.type==='way'){
    const polygon=(e.geometry||[]).map(xy);
    if(polygon.length<4||!polygon.every(p=>p.every(Number.isFinite))||Math.hypot(polygon[0][0]-polygon.at(-1)[0],polygon[0][1]-polygon.at(-1)[1])>.5)continue;
    const key=e.type+':'+e.id;if(!poiSourceByKey.has(key))poiSourceByKey.set(key,e);
    continue;
   }
   if(!Number.isFinite(e.lat)||!Number.isFinite(e.lon))continue;
   const [x,z]=xy(e);
   if(Math.abs(x)>HALF||Math.abs(z)>HALF)continue;
   const key=e.type+':'+e.id;
   if(!poiSourceByKey.has(key))poiSourceByKey.set(key,e);
  }
 });
 if(splitPreparation)yield {type:'preparation',phase:'labels'};
 const waterPolygons=measurePreparation('水面情報収集',()=>remoteLogoOnly||wallShellReadyLogos?[]:collectWaterPolygons(map.elements,gridXY));
 if(!targetOnly)measurePreparation('地面・河岸生成',()=>{
 if(waterPolygons.length)paintExcavation(floor,waterPolygons,HALF,gridTri,gridQuad,0x9fce8d,waterAndBanks);
  else rectangle(floor,-HALF,-HALF,HALF,HALF,0x9fce8d);
 });
 if(waterAndBanks.positions.length){displayBatches[0].meshes.push(waterAndBanks);if(independentSurfaces)displayBatches[0].transportKeys.push('terrain:water-banks');}
 let buildingCount=0,roadCount=0,railCount=0;
 // Make terrain visible before entering the CPU-intensive feature loop.
 yield {type:'batch',batch:displayBatches[0],processed:0,total:featureQueue.total};
 for(let remaining=featureQueue.total;streamingResidency||remaining>0;remaining--){
  let selectedIndex;
  if(externalPriority){
   for(;;){
    const command=yield {type:'external',entries:processed===0?featureQueue.entries():undefined};
    if(command?.flushOnly){if(batchStart<processed)yield {type:'batch',batch:flushBatch(processed-1),processed,total:featureQueue.total};continue}
    if(streamingResidency&&Array.isArray(command?.forget)){for(const index of command.forget)featureQueue.forgetIndex(index);continue;}
    if(!Number.isInteger(command?.index))throw Error('External feature index required');selectedIndex=command.index;break;
   }
  }else if(cooperativePriority){
   // A streaming caller merges these sorted frontiers across decoded regions.
   // Yield before consuming the feature, so a paused stream retains its work.
   for(;;){
    const next=featureQueue.peek();
    const command=yield {type:'candidate',x:next.centerX,z:next.centerZ};
    if(command?.flushOnly){if(batchStart<processed)yield {type:'batch',batch:flushBatch(processed-1),processed,total:featureQueue.total};continue}
    if(command?.reprioritize){yield* featureQueue.reprioritize(command.playerX,command.playerZ);continue}
    break;
   }
  }
  const {element:e,index}=externalPriority?featureQueue.takeIndex(selectedIndex):featureQueue.takeNext();
  function processElement(){
  const tags=e.tags||{},p=(e.geometry||[]).map(xy);
  if(!remoteLogoOnly&&!wallShellReadyLogos){
   // Land and water/banks retain one batch per material, not per feature. Surface overlays
   // retain the existing clipping against this map's own water polygons.
   const kind=independentSurfaces?terrainKind(e.tags):null;
   if(independentSurfaces&&kind&&kind!=='water'){
    const mesh=groundBuilder();
    paintTerrain(mesh,e,gridXY,HALF,gridTri,waterPolygons);
    if(mesh.positions.length)transportMeshes.push({mesh,key:'terrain:'+e.type+'/'+e.id});
   }else if(!independentSurfaces)paintTerrain(terrain,e,gridXY,HALF,gridTri,waterPolygons);
  }
  const parking=targetOnly?null:parkingAreaFromOsm(e,p,HALF);
  if(parking){
   const mesh=independentSurfaces?groundBuilder():parkings;
   paintParkingArea(mesh,parking.points,(m,p,h,t)=>top(m,p,h,t,localTri),localQuad);
   if(independentSurfaces&&mesh.positions.length)transportMeshes.push({mesh,key:'parking:'+e.type+'/'+e.id});
  }
  // Point-of-interest nodes have coordinates, not a way geometry.
  // Keep their OSM position as the ground-level anchor.
  if(e.type==='node'&&poiSourceByKey.get(e.type+':'+e.id)===e&&!publishedPoiKeys.has(e.type+':'+e.id)){
   publishedPoiKeys.add(e.type+':'+e.id);
   const name=String(tags['name:ja']||tags.name||'').trim();
   if(name&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)){
    const [x,z]=xy(e);
    if(Math.abs(x)<=HALF&&Math.abs(z)<=HALF)
     {const label={kind:'poi',osmType:e.type,osmId:e.id,osmVersion:e.version??null,name,tags:{...tags},x,z,y:.9};poiLabels.push(label);originalOrder.set(label,index);}
   }
  }
  if(e.type==='way'&&poiSourceByKey.get(e.type+':'+e.id)===e&&!publishedPoiKeys.has(e.type+':'+e.id)){
   publishedPoiKeys.add(e.type+':'+e.id);
   const label={kind:'tenant-way',osmType:e.type,osmId:e.id,osmVersion:e.version??null,name:String(tags['name:ja']||tags.name).trim(),tags:{...tags},polygon:p.slice(0,-1),ownerBuildingId:wayOwners.get(e.id)===e.id?null:(wayOwners.get(e.id)??null)};
   poiLabels.push(label);originalOrder.set(label,index);
  }
  if(p.length<2)return;
  if(tags.building&&tags.building!=='no'&&p.length>=4){
   if(Math.hypot(p[0][0]-p[p.length-1][0],p[0][1]-p[p.length-1][1])>.5)return;
   p.pop();if(p.length<3)return;
   const area=Math.abs(signedArea(p));if(area<3||area>35000)return;
   const xs=p.map(q=>q[0]),zs=p.map(q=>q[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
   if(minX>HALF||maxX< -HALF||minZ>HALF||maxZ< -HALF)return;
   let height=Number.parseFloat(tags.height);
   const levels=Number.parseFloat(tags['building:levels']);
   const validHeight=validBuildingHeight(height);
   const validLevels=Number.isFinite(levels)&&levels>0;
   // Infer only where neither authoritative height nor floor count is usable.
   const inferredLevels=!validHeight&&!validLevels?(inferredTenantLevels.get(e.id)||null):null;
   if(!validHeight)height=estimateBuildingHeight(validLevels?levels:inferredLevels);
   const tint=resolveLoveHotelColor(e.id,loveHotelBuildings,palette[e.id%palette.length],tags,height,inferredLevels);
   const pinkSpans=resolveLoveHotelFloorSpans(e.id,loveHotelBuildings,tags,height,inferredLevels)||[];
   const foodSpans=resolveFoodPaint(foodBuildings.get(e.id),tags,height,inferredLevels);
   const logoStores=logoBuildings.get(e.id)||[];
    const ownerKey=e.type+'/'+e.id;
    // Building-owned logos are composed from OSM floors and ordered signs.
    // Physical tenant regions are used only for buildings without their own logo.
    const tenantPlan=!hasOwnBuildingLogo(logoStores,ownerKey,tags)&&logoStores.length
     ?planTenantFacades(p,buildingTenants.get(e.id)||[],tags,height,inferredLevels):null;
   // Plain walls and cap only: no image, tenant paint or hotel overlays.
   // Compare projected footprint, resolved height/color and raw OSM identity.
   // The plain wall painter ignores front/blocked/side when no exclusions exist.
   const pose=objectPose(coordinates,(minX+maxX)/2,(minZ+maxZ)/2);
   const plainInput=plainBuildingReuse&&!remoteLogoOnly&&!wallShellReadyLogos&&!logoStores.length&&!foodSpans.length&&!pinkSpans.length
    ?{element:e,shape:JSON.stringify([p,height,tint,pose])}:null;
   // Opt-in: one immutable published asset per ordinary building, independent
   // of distance order, palette groups, and time-based batch boundaries.
   const separate=independentPlainBuildings&&!!plainInput;
   const buildingMesh=separate?builder():buildings[e.id%palette.length];
   const buildingStart=buildingMesh.positions.length,faceStart=texturedFaces.length;
   if(separate)buildings.push(buildingMesh);
   const reused=plainInput?plainBuildingReuse(e.type+'/'+e.id,plainInput):null;
   if(reused){
    const geometry=reused.geometry||reused;
    const start=reused.start??0,end=reused.end??geometry.positions.length;
    for(const name of ['positions','normals','colors'])
     for(let i=start;i<end;i++)buildingMesh[name].push(geometry[name][i]);
   }else{
   const nearby=new Map();
   for(let x=Math.floor((minX-35)/CELL);x<=Math.floor((maxX+35)/CELL);x++)
    for(let z=Math.floor((minZ-35)/CELL);z<=Math.floor((maxZ+35)/CELL);z++)
     for(const other of buildingCells.get(cellKey(x,z))||[])
      if(other.id!==e.id)nearby.set(other.id,other.points);
   const nearbyBuildings=[...nearby.values()];
   const decision=map.editorFacadeDecision?.ownerKey===ownerKey?map.editorFacadeDecision:null;
   const {blockedWalls,groundFacadeBlocked,facadeAssessment,frontEdge,logoWallIndices}=decision
    ?{...decision,blockedWalls:new Set(decision.blockedWalls),groundFacadeBlocked:new Set(decision.groundFacadeBlocked)}
    :resolveFacadeDecision(p,roadSegments,nearbyBuildings);
   // Shared POI / building association. The tagged
   // zero-based 'level' owns placement; no station/building/floor IDs here.
   // Only actual rendered storefront spans can reserve a floor against a PNG logo.
   const otherStoreSpans=[...foodSpans];
   // First generate actual branded surfaces, then fill only the remaining
   // original wall intervals. The fallback solid color is still present even
   // while PNGs are loading or unavailable in the isolated editor preview.
   const paintedGroups=[];
   const shellFaces=[];
   // Reuse the exact drawing floor policy before requesting remote images.
   // A valid floor is necessary, though facade/occupancy checks can still reject a sign.
   const candidate=describeRemoteLogoCandidate(logoStores,tags,height,inferredLevels,
    e.type+'/'+e.id,(minX+maxX)/2,(minZ+maxZ)/2,tenantPlan);
   if(remoteLogoOnly){
    // The image/glazing of just this tenant is kept as an independent mesh.
    // Opaque wall exclusions are handled by the same painter in the shell.
    const occupied=[...otherStoreSpans];
    paintLogoBuilding(quad,builder(),p,logoStores,tags,height,inferredLevels,[],
     e.type+'/'+e.id,occupied,frontEdge,blockedWalls,logoWallIndices,[],facadeAssessment,null,null,null,tenantPlan,groundFacadeBlocked);
    paintLogoBuilding(quad,buildingMesh,p,logoStores,tags,height,inferredLevels,
     texturedFaces,e.type+'/'+e.id,occupied,frontEdge,blockedWalls,logoWallIndices,[],
     facadeAssessment,enabledGenericLogos??new Set([remoteLogoOnly]),remoteLogoOnly,coveredRegistryDomains,tenantPlan,groundFacadeBlocked);
    for(const face of texturedFaces)if(face.ownerKey===e.type+'/'+e.id){
     face.remoteLogoId=remoteLogoOnly;

    }
    const faces=texturedFaces.slice(faceStart);
    applyBuildingRoof(buildingMesh,p,height,tenantPlan,faces,faces,tint,false);
   }else{
    if(candidate&&!wallShellReadyLogos)genericLogoCandidates.push(candidate);
    // Local PNGs are a temporary source adapter. They always use the same
    // image painter and wall-occlusion contract as external images.
    paintLogoBuilding(quad,buildingMesh,p,logoStores,tags,height,
     inferredLevels,texturedFaces,e.type+'/'+e.id,otherStoreSpans,frontEdge,
     blockedWalls,logoWallIndices,paintedGroups,facadeAssessment,
     wallShellReadyLogos?null:enabledGenericLogos,null,null,tenantPlan,groundFacadeBlocked);
    if(wallShellReadyLogos){
     // The initial batch was published with ordinary walls. When a remote
     // image succeeds, recompute ONLY its building's opaque wall shell.
     // Derive the occupied wall intervals with the original shared painter;
     // discard remote glazing here because its independent tenant overlay
     // already owns that geometry and its UV faces.
     const occupied=[...otherStoreSpans];
     const covered=new Set([...wallShellReadyLogos]
      .filter(id=>id.startsWith('registry:'))
      .map(id=>id.slice('registry:'.length,id.lastIndexOf(':'))));
     const remoteIds=[...wallShellReadyLogos].sort((a,b)=>
      Number(b.startsWith('registry:'))-Number(a.startsWith('registry:')));
     for(const id of remoteIds){
      const start=paintedGroups.length;
      paintLogoBuilding(quad,builder(),p,logoStores,
       tags,height,inferredLevels,shellFaces,e.type+'/'+e.id,occupied,frontEdge,
       blockedWalls,logoWallIndices,paintedGroups,facadeAssessment,
       new Set([id]),id,covered,tenantPlan,groundFacadeBlocked);
      for(let k=start;k<paintedGroups.length;k++)paintedGroups[k].remoteLogoId=id;
     }
    }
    // Reuse the image's existing sampled backdrop color for the entire shell.
    // The wall is partitioned into disjoint image, sign and background regions.
    // Only the building's own accepted logo triggers this mode.
    const ownerKey=e.type+'/'+e.id;
    const ownerFace=[...texturedFaces.slice(faceStart),...shellFaces]
     .find(face=>face.tenantKey===ownerKey&&face.positions?.length);
    const branded=ownerFace?buildingLogoBackground(p,height,ownerFace,paintedGroups,roofPositions(p,height)):null;
    if(branded){
     texturedFaces.push(branded);
     roofMaterialOwners.set(ownerKey,[]);
    }else{
     const plainRoofTint=pinkSpans.some(span=>Math.abs(span.top-height)<1e-6)?LOVE_HOTEL_COLOR:tint;
     const roofKeys=applyBuildingRoof(buildingMesh,p,height,tenantPlan,paintedGroups,texturedFaces.slice(faceStart),plainRoofTint);
     roofMaterialOwners.set(ownerKey,roofKeys);
     building(buildingMesh,p,height,tint,[],frontEdge,tags,pinkSpans,foodSpans,
      blockedWalls,paintedGroups,texturedFaces,ownerKey,null,groundFacadeBlocked);
    }
   }
   placeObjectGeometry(pose,buildingMesh,buildingStart,texturedFaces.slice(faceStart).flatMap(face=>[face.positions,face.backgroundPositions,face.roofPositions,face.roofCandidatePositions,face.facadeLine?.positions,...(face.colorBands||[]).map(b=>b.positions)]));
   }
   if(buildingMesh.positions.length>buildingStart)
    buildingSlices.push({osmKey:e.type+'/'+e.id,mesh:buildingMesh,start:buildingStart,end:buildingMesh.positions.length,...(plainInput?{plainInput}:{})});
   {const feature={type:'building',points:p,height,area,...(pose?{pose}:{}),osmType:e.type,osmId:e.id,osmVersion:e.version??null,tags:{...tags},bounds:[minX,maxX,minZ,maxZ]};
    // Keep a non-enumerable source for an isolated editor preview; no change to feature JSON/logging.
    Object.defineProperty(feature,'previewSource',{value:e});
    Object.defineProperty(feature,'previewTile',{value:map.tile??null});
    mapFeatures.push(feature);originalOrder.set(feature,index);}
   const name=String(tags['name:ja']||tags.name||'').trim();
   if(name){const [x,y,z]=placeObjectPoint(pose,[(minX+maxX)/2,height+.9,(minZ+maxZ)/2]);const label={kind:'building',osmType:e.type,osmId:e.id,osmVersion:e.version??null,name,tags:{...tags},x,z,y};labels.push(label);originalOrder.set(label,index);}
   buildingCount++;
  }
  if(targetOnly)return;
  if(tags.highway&&!['construction','proposed'].includes(tags.highway)){
   const {pedestrian,width}=roadStyle(tags.highway);
   const kind=pedestrian?'walk':'road';
   const mesh=independentTransport?groundBuilder():pedestrian?walks:roads;
   strip(mesh,p,width,pedestrian?0xc7c6b4:0x596570,pedestrian?.272:.267);
   if(independentTransport&&mesh.positions.length)transportMeshes.push({mesh,key:kind+':'+e.type+'/'+e.id});
   {const feature={type:'road',points:p};mapFeatures.push(feature);originalOrder.set(feature,index);}
   roadCount++;
  }else if(tags.railway&&['rail','light_rail','tram'].includes(tags.railway)){
   const mesh=independentTransport?groundBuilder():rails;
   strip(mesh,p,3.1,0x806e65,.295);
   if(independentTransport&&mesh.positions.length)transportMeshes.push({mesh,key:'rail:'+e.type+'/'+e.id});
   {const feature={type:'rail',points:p};mapFeatures.push(feature);originalOrder.set(feature,index);}railCount++;
  }

  }
  if(profile){
   const start=performance.now();
   processElement();
   profile.record('feature',performance.now()-start,e.id);
  }else processElement();
  processedIndices.push(index);
  processed++;
  // Caller requests a flush when its frame-time budget is exhausted.
  // Synchronous callers retain Step 2's fixed-size geometry batches.
  const control=yield {type:'feature',processed,total:featureQueue.total,counts:{buildings:buildingCount,roads:roadCount,rails:railCount}};
  const flushRequested=control&&typeof control==='object'?Boolean(control.flush):Boolean(control);
  if(flushRequested||(!timeBatched&&processed%batchSize===0)){
   const batch=flushBatch(processed-1);
   yield {type:'batch',batch,processed,total:featureQueue.total};
  }
  if(!externalPriority&&control&&typeof control==='object'&&timeBatched)
   yield* featureQueue.reprioritize(control.playerX,control.playerZ);
 }
 if(batchStart<processed){
  const batch=flushBatch(processed-1);
  yield {type:'batch',batch,processed,total:featureQueue.total};
 }
 // Step 5: measure the final synchronous sections separately. No geometry,
 // ordering or yield behavior changes; this runs only when profiling is enabled.
 let finalClock=profile?performance.now():0;
 // Keep label and minimap feature order identical to the legacy build.
 labels.sort((a,b)=>originalOrder.get(a)-originalOrder.get(b));
 poiLabels.sort((a,b)=>originalOrder.get(a)-originalOrder.get(b));
 mapFeatures.sort((a,b)=>originalOrder.get(a)-originalOrder.get(b));
 if(profile){profile.record('final-sort',performance.now()-finalClock);finalClock=performance.now();}
 // POIs are already published by identity in their own progressive batch.
 for(const poi of poiLabels)labels.push(poi);
 if(profile){profile.record('final-poi',performance.now()-finalClock);finalClock=performance.now();}
 // Attach the final, identity-preserved labels and minimap features to their
 // originating feature's priority batch. The complete collections keep
 // their legacy order for comparisons and other callers.
 for(const batch of displayBatches){
  batch.labels=[];
  batch.mapFeatures=[];
 }
 function batchFor(item){
  return completedBatchByIndex[originalOrder.get(item)]??displayBatches[0];
 }
 for(const label of labels)batchFor(label).labels.push(label);
 for(const feature of mapFeatures)batchFor(feature).mapFeatures.push(feature);
 if(profile){profile.record('final-batches',performance.now()-finalClock);finalClock=performance.now();}
 const meshes=displayBatches.flatMap(batch=>batch.meshes);
 if(profile)profile.record('final-meshes',performance.now()-finalClock);
 return {meshes,displayBatches,labels,mapFeatures,roofMaterialOwners,
  texturedFaces:displayBatches.flatMap(batch=>batch.texturedFaces||[]),
  counts:{buildings:buildingCount,roads:roadCount,rails:railCount}};
}

// Existing callers can still request the identical full-map result.
export function buildMap(map,options={}){
 const steps=createMapBuildSteps(map,options);
 let result=steps.next();
 while(!result.done)result=steps.next();
 return result.value;
}
