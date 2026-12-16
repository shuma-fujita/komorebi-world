import {normalizeTenantFacades} from '../objects/buildings/tenant-facade-plan.js';
import {matchingBuildingGeometry,releasePublishedMeshData,findReusablePlainBuildingSpan,matchBuildingGroup,matchingTransportGeometry} from './map-geometry-share.js';

// A session owns only live map references, never GPU resources or raw build arrays.
export function createMapGeometrySession(){
 const members=new Set();
 return {
  attach(world){members.add(world);return ()=>members.delete(world);},
  peers(world){return [...members].filter(other=>other!==world&&other.tileId===world.tileId&&normalizeTenantFacades(other.tenantFacades)===normalizeTenantFacades(world.tenantFacades));}
 };
}
export function reusableBuilding(session,world,key,input){
 for(const other of session.peers(world)){
  const span=findReusablePlainBuildingSpan(other,key,input);
  if(span)return span;
 }
 return null;
}
export function publishSharedBatch(session,world,batch,createGeometry){
 const offset=world.meshes.length,peers=session.peers(world);
 const byMesh=new Map();
 for(const slice of batch.buildingSlices||[]){
  if(!byMesh.has(slice.meshIndex))byMesh.set(slice.meshIndex,[]);
  byMesh.get(slice.meshIndex).push(slice);
 }
 for(let i=0;i<batch.meshes.length;i++){
  const mesh=batch.meshes[i],slices=byMesh.get(i)||[],transportKey=batch.transportKeys?.[i];
  const whole=slices.length===1&&slices[0].start===0&&slices[0].end===mesh.positions.length?slices[0]:null;
  let shared=null;
  for(const other of peers){
   if(transportKey)shared=matchingTransportGeometry(other,transportKey,mesh);
   else if(whole)shared=matchingBuildingGeometry(other,whole.osmKey,mesh);
   else if(slices.length>1){
    const group=matchBuildingGroup(other,slices,mesh);
    if(group){shared=group.geometry;for(const range of group.ranges){range.slice.start=range.start;range.slice.end=range.end;}}
   }
   if(shared)break;
  }
  if(transportKey)world.transportIndices.set(transportKey,world.meshes.length);
  world.meshes.push(shared||(mesh.positions.length?createGeometry(mesh):null));
 }
 for(const slice of batch.buildingSlices||[])world.buildingSlices.set(slice.osmKey,{...slice,meshIndex:offset+slice.meshIndex});
 return releasePublishedMeshData(batch);
}
export function shareLiveBuilding(session,world,key){
 const geometry=world.liveMeshes.get(key);
 if(!geometry)return;
 for(const other of session.peers(world)){
  const shared=matchingBuildingGeometry(other,key,geometry);
  if(shared){world.liveMeshes.set(key,shared);return;}
 }
}
