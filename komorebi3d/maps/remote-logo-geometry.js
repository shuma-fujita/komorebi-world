// Read-only scene geometry replacement for loaded remote logo images.
import {measureStartup} from './startup-profile.js?v=registry-batch-20261207';
import {buildMap} from './map-builder.js?v=production-share-3';
import {createMapCoordinates} from './map-coordinates.js?v=wgs84-grid-20261210';
import {matchLogoBuildings} from '../objects/buildings/logos/osm-adapter.js?v=remove-hidakaya-20261206';
import {createXyzSurfaceGrid} from './xyz-surface-grid.js';
const mapHalfSize=map=>map.tile?.scheme==='xyz'?createXyzSurfaceGrid(map.tile).halfSize:1000;
const facilities=['shop','amenity','tourism','office','leisure','healthcare'];
let revision=0;
const keyOf=e=>e.type+'/'+e.id;
const projected=(e,origin)=>origin.xy(e);
const inBounds=(x,z,b,m=0)=>x>=b[0]-m&&x<=b[1]+m&&z>=b[2]-m&&z<=b[3]+m;
function localContext(map,raw,origin){
 const coords=(raw.geometry||[]).map(p=>projected(p,origin));
 if(!coords.length)return {tile:map.tile,editorFacadeDecision:map.editorFacadeDecision,elements:[raw]};
 const xs=coords.map(p=>p[0]),zs=coords.map(p=>p[1]);
 const bounds=[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
 const elements=[raw];
 for(const e of map.elements){
  if(e===raw)continue;
  if(e.type==='node'&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)){
   const [x,z]=projected(e,origin);
   if(inBounds(x,z,bounds,3))elements.push(e);
  }else if(e.type==='way'&&Array.isArray(e.geometry)){
   // Near roads preserve the facade's front-facing orientation. Nearby
   // competing building footprints preserve the POI ownership decision.
   const margin=e.tags?.highway?120:e.tags?.building||facilities.some(k=>e.tags?.[k])?3:-1;
   if(margin>=0&&e.geometry.some(p=>{
    const [x,z]=projected(p,origin);
    return inBounds(x,z,bounds,margin);
   }))elements.push(e);
  }
 }
 return {tile:map.tile,editorFacadeDecision:map.editorFacadeDecision,elements};
}
// Generic local building regeneration; also used by the remote facade path.
export function rebuildOne(map,building,origin,enabledGenericLogos=null,remoteLogoOnly=null,coveredRegistryDomains=null,wallShellReadyLogos=null,sharedContext=null,swapPreparation=null){
 const id=keyOf(building);
 const context=sharedContext??measureStartup('logo:swap-context',id,()=>localContext(map,building,origin));
 const result=measureStartup(remoteLogoOnly?'logo:swap-overlay-build':wallShellReadyLogos?'logo:swap-shell-build':'logo:swap-edit-build',id,()=>buildMap(context,{
  halfSize:mapHalfSize(map),enabledGenericLogos,remoteLogoOnly,coveredRegistryDomains,wallShellReadyLogos,swapPreparation,
  remoteTargetKey:remoteLogoOnly||wallShellReadyLogos?id:null}));
 return measureStartup('logo:swap-extract',id,()=>{
 const texturedFaces=result.texturedFaces.filter(face=>face.ownerKey===id);
 const genericLogoCandidates=result.displayBatches.flatMap(batch=>batch.genericLogoCandidates||[]).filter(candidate=>candidate.osmKey===id);
 const feature=result.mapFeatures.find(f=>f.type==='building'&&f.osmType+'/'+f.osmId===id)||null;
 const label=result.labels.find(l=>l.kind==='building'&&l.osmType+'/'+l.osmId===id)||null;
 for(const batch of result.displayBatches){
  const slice=batch.buildingSlices?.find(item=>item.osmKey===id);
  if(!slice)continue;
  const m=batch.meshes[slice.meshIndex];
  if(!m)continue;
  return {data:{positions:m.positions.slice(slice.start,slice.end),
   normals:m.normals.slice(slice.start,slice.end),
   colors:m.colors.slice(slice.start,slice.end)},feature,label,texturedFaces,genericLogoCandidates,
   roofMaterialOwners:result.roofMaterialOwners?.get(id)??[]};
 }
 return {data:null,feature,label,texturedFaces,genericLogoCandidates,
  roofMaterialOwners:result.roofMaterialOwners?.get(id)??[]};
 });
}
// Copy-on-write replacement of a building range; shared peer geometry is immutable.
export function removeOriginalTriangles(world,key,createMeshGeometry){
 const span=world.buildingSlices.get(key);
 if(!span)return;
 const previous=world.meshes[span.meshIndex];
 if(!previous)throw Error('建物の元メッシュが見つかりません。');
 const without=data=>data.slice(0,span.start).concat(data.slice(span.end));
 const positions=without(previous.positions);
 const replacement=positions.length?createMeshGeometry({
  id:previous.id+':cut:'+ ++revision,positions,
  normals:without(previous.normals),colors:without(previous.colors)
 }):null;
 world.meshes[span.meshIndex]=replacement;
 world.buildingSlices.delete(key);
 const cutSize=span.end-span.start;
 for(const item of world.buildingSlices.values())
  if(item.meshIndex===span.meshIndex&&item.start>=span.end){
   item.start-=cutSize;item.end-=cutSize;
  }
}
// Remote image UV faces and glazing stay tenant-scoped. The shared opaque
// wall must be cut out under successful image facades (as local PNGs already
// do), otherwise Safari depth precision causes Z-fighting. Rebuild only the
// affected building's wall shell, without touching other tenants' UV faces.
export function refreshRemoteLogoBuilding(world,id,ids,createMeshGeometry,{onReplace=null}={}){
 // A fully logo-faced building may have no ordinary opaque mesh slice.
 // Its OSM building feature still owns future asynchronous logo updates.
 if(!world?.sourceMap||(!world.buildingSlices?.has(id)&&
   ![...(world.liveMeshes||new Map()).keys()].some(key=>key===id||key.startsWith(id+'|logo:'))&&
   !world.mapFeatures?.some(f=>f.type==='building'&&f.osmType+'/'+f.osmId===id)))return false;
 const building=measureStartup('logo:swap-find-building',id,()=>world.sourceMap.elements.find(e=>keyOf(e)===id));
 if(!building||!ids?.length)return false;
 const previous=world.genericReady?.get(id)||new Set();
 const wanted=[...new Set(ids)].filter(candidate=>!previous.has(candidate));
 if(!wanted.length)return false;
 const origin=createMapCoordinates(world.sourceMap.tile);
 // Reuse only within this synchronous swap. A later swap or OSM edit
 // always collects fresh surroundings; no persistent map cache is retained.
 const context=measureStartup('logo:swap-context',id,()=>localContext(world.sourceMap,building,origin));
 const swapPreparation=new Map();
 const overlay=(candidate,coveredDomains,ready=previous)=>rebuildOne(
  world.sourceMap,building,origin,new Set([...ready,candidate]),candidate,coveredDomains,null,context,swapPreparation);
 const keyDomain=candidate=>candidate.slice('registry:'.length,candidate.lastIndexOf(':'));
 const valid=(part,candidate)=>part.texturedFaces.some(face=>
  face.remoteLogoId===candidate&&(face.positions.length||face.backgroundPositions.length||face.roofCandidatePositions?.length));
 const incoming=new Map();
 // Validate Registry candidates first, so a failed Registry image never
 // suppresses a working Commons logo in the same tenant.
 for(const candidate of wanted.filter(candidate=>candidate.startsWith('registry:'))){
  const part=overlay(candidate,null);
  if(valid(part,candidate))incoming.set(candidate,part);
 }
 const covered=new Set([...previous,...incoming.keys()].filter(candidate=>candidate.startsWith('registry:'))
  .map(keyDomain));
 for(const candidate of wanted.filter(candidate=>!candidate.startsWith('registry:'))){
  const part=overlay(candidate,covered);
  if(valid(part,candidate))incoming.set(candidate,part);
 }
 if(!incoming.size)return false;
 // When Registry arrives after Commons, repaint ONLY those Wiki overlays that
 // share its tenant. All other existing logos and their GPU geometry survive.
 const accepted=new Set([...previous,...incoming.keys()]);
 const newlyCovered=new Set([...incoming.keys()].filter(candidate=>candidate.startsWith('registry:'))
  .map(keyDomain));
 if(newlyCovered.size){
  const tenants=measureStartup('logo:swap-registry-match',id,()=>matchLogoBuildings(context.elements,point=>projected(point,origin),mapHalfSize(world.sourceMap)).get(building.id)||[]);
  const linkedQids=new Set(tenants.filter(store=>newlyCovered.has(store.brand?.registryDomain))
   .map(store=>store.brand?.wikidataId).filter(Boolean));
  for(const candidate of previous)if(linkedQids.has(candidate))
   incoming.set(candidate,overlay(candidate,covered));
 }
 // Stage the wall-shell replacement BEFORE publishing overlays.
 // The building's background surface exists only after its own logo can paint.
 const shell=rebuildOne(world.sourceMap,building,origin,null,null,null,accepted,context,swapPreparation);
 const isBackdrop=face=>face.ownerKey===id&&face.positions?.length===0&&face.roofPositions?.length>0;
 const wasBranded=(world.texturedFaces||[]).some(isBackdrop);
 const nowBranded=shell.texturedFaces.some(isBackdrop);
 if(nowBranded&&(!wasBranded||[...incoming.values()].some(part=>part.texturedFaces.some(face=>face.tenantKey===id)))){
  // Owner metadata can move the entire aligned tenant column. Rebuild all
  // ready overlays for this building when its own image becomes available
  // or is replaced, so their cuts agree with the freshly generated shell.
  for(const candidate of accepted){
   const part=overlay(candidate,covered,accepted);
   incoming.set(candidate,part);
  }
 }
 // A streaming MVT scene publishes the same validated building patch into
 // its own spatial batch. The legacy map keeps its existing publication path.
 if(onReplace)return Boolean(onReplace({id,previous,accepted,incoming,shell}));
 const nextGeometry=new Map();
 for(const [candidate,part] of incoming)if(part.data?.positions.length)
  nextGeometry.set(candidate,measureStartup('logo:swap-overlay-geometry',id,()=>createMeshGeometry({
   id:'matsudo:remote-tenant:'+id+':'+candidate+':'+ ++revision,...part.data
  })));
 const shellGeometry=shell.data?.positions.length?measureStartup('logo:swap-shell-geometry',id,()=>createMeshGeometry({
  id:'matsudo:facade-wall:'+id+':'+ ++revision,...shell.data
 })):null;
 const replaced=new Set(incoming.keys());
 // Remove the original building slice only after all replacement geometry
 // has been built successfully. The scene keeps ordinary walls on failure.
 measureStartup('logo:swap-cut-original',id,()=>removeOriginalTriangles(world,id,createMeshGeometry));
 measureStartup('logo:swap-publish',id,()=>{
 if(shellGeometry)world.liveMeshes.set(id,shellGeometry);
 else world.liveMeshes.delete(id);
 // The shell is the sole source of local signs and the building backdrop.
 // Remove the old local panels (including legacy full-floor faces) as well:
 // otherwise they fight with the newly generated branded surface.
 world.texturedFaces=(world.texturedFaces||[]).filter(face=>
  face.ownerKey!==id||(face.remoteLogoId&&!replaced.has(face.remoteLogoId)));
 world.texturedFaces.push(...shell.texturedFaces.filter(face=>!face.remoteLogoId));
 for(const [candidate,part] of incoming){
  world.texturedFaces.push(...part.texturedFaces);
  const key=id+'|logo:'+candidate;
  if(nextGeometry.has(candidate))world.liveMeshes.set(key,nextGeometry.get(candidate));
  else world.liveMeshes.delete(key);
 }
 // Only the chosen top-floor facade owns the new cap. Changing face identity
 // forces A and B to recreate GPU buffers if remote ownership changes.
 world.texturedFaces=world.texturedFaces.map(face=>{
  if(face.ownerKey!==id||!face.remoteLogoId)return face;
  const owned=shell.roofMaterialOwners.includes(face.roofMaterialKey)&&
   Array.isArray(face.roofCandidatePositions)&&face.roofCandidatePositions.length>0;
  if(Boolean(face.roofPositions?.length)===owned)return face;
  return {...face,roofPositions:owned?face.roofCandidatePositions:[]};
 });
 world.genericReady.set(id,accepted);
 });
 return true;
}

// Keep the previous public name available for existing callers.
export const refreshGenericWikidataBuilding=refreshRemoteLogoBuilding;
