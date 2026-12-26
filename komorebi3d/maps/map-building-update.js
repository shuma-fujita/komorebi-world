import {isFacility} from './facility-identity.js';
import {normalizeNodePosition} from './osm-pending-changes.js?v=osm-base-changes-20261206';
// Local scene update for an existing building. No editor, storage or network dependency.
import {rebuildOne,removeOriginalTriangles,refreshRemoteLogoBuilding} from './remote-logo-geometry.js';
import {shopsInFocusedBuilding,TENANT_OUTSIDE_TOLERANCE_METRES} from './map-occupants.js?v=shared-outside-1m-20261119';

let serial=0;
export function updateMapBuilding(world,request,createMeshGeometry){
 if(request?.type!=='way')return {applied:false,reason:'invalid-building'};
 return updateMapElement(world,request,createMeshGeometry);
}
export function updateMapElement(world,{type,id,tags,version,position}={},createMeshGeometry){
 if(!world?.ready||!world.sourceMap)return {applied:false,reason:'map-not-ready'};
 if(!['way','node'].includes(type)||id==null||!tags||typeof tags!=='object'||Array.isArray(tags))return {applied:false,reason:'invalid-element'};
 const key=type+'/'+id, map=world.sourceMap;
 const index=map.elements.findIndex(e=>e.type===type&&String(e.id)===String(id));
 if(index<0)return {applied:false,reason:'not-in-tile'};
 const old=map.elements[index];
 if(type==='way'&&!Array.isArray(old.geometry))return {applied:false,reason:'invalid-geometry'};
 if(type==='node'&&(!Number.isFinite(old.lat)||!Number.isFinite(old.lon)))return {applied:false,reason:'invalid-point'};
 if(type==='node'&&!isFacility(old.tags)&&!isFacility(tags))return {applied:false,reason:'not-a-facility'};
 if(version!=null&&Number(old.version)>Number(version))return {applied:false,reason:'newer-in-map'};
 // Stage CPU collections only on demand; immutable geometry is shared until replaced.
 let point={};
 if(position!==undefined){
  if(type!=='node')return {applied:false,reason:'invalid-point'};
  try{point=normalizeNodePosition(position);}catch{return {applied:false,reason:'invalid-point'};}
 }
 const next={...old,...point,tags:{...tags},...(version==null?{}:{version})};
 const elements=map.elements.slice();elements[index]=next;
 // Preserve non-enumerable source metadata across atomic replacement.
 const sourceMap=Object.defineProperties({},Object.getOwnPropertyDescriptors(map));
 sourceMap.elements=elements;
 const staged={...world,sourceMap,meshes:world.meshes.slice(),
  buildingSlices:new Map([...world.buildingSlices].map(([k,v])=>[k,{...v}])),
  liveMeshes:new Map(world.liveMeshes),texturedFaces:world.texturedFaces.slice(),
  mapFeatures:world.mapFeatures.slice(),labels:world.labels.slice(),
  genericReady:new Map(world.genericReady),genericPending:new Map(world.genericPending),
  genericFallbacks:new Map(world.genericFallbacks),
  genericLogoPriority:{...world.genericLogoPriority,centers:new Map(world.genericLogoPriority.centers)}};
 const affected=[];
 if(type==='way')affected.push(key);
 else{
  const [x,z]=world.coordinates.xy(next);
  const poi={kind:'poi',osmType:type,osmId:next.id,osmVersion:next.version??null,name:String(tags['name:ja']||tags.name||'').trim(),tags:{...tags},x,z,y:.9};
  for(const node of [old,next]){
   if(!isFacility(node.tags))continue;
   const [nx,nz]=world.coordinates.xy(node);
   const probe={...poi,x:nx,z:nz,tags:node.tags};
   const candidates=world.mapFeatures.filter(f=>f.type==='building'&&f.bounds&&nx>=f.bounds[0]-TENANT_OUTSIDE_TOLERANCE_METRES&&nx<=f.bounds[1]+TENANT_OUTSIDE_TOLERANCE_METRES&&nz>=f.bounds[2]-TENANT_OUTSIDE_TOLERANCE_METRES&&nz<=f.bounds[3]+TENANT_OUTSIDE_TOLERANCE_METRES);
   const owners=candidates.filter(f=>shopsInFocusedBuilding(world.mapFeatures,[probe],f.osmType+':'+f.osmId).length).sort((a,b)=>a.area-b.area);
   if(owners.length){const owner=owners[0].osmType+'/'+owners[0].osmId;if(!affected.includes(owner))affected.push(owner);}
  }
  const labelIndex=staged.labels.findIndex(l=>l.kind==='poi'&&l.osmType===type&&String(l.osmId)===String(id));
  const label=poi.name&&isFacility(tags)&&Math.abs(x)<=1000&&Math.abs(z)<=1000?poi:null;
  if(labelIndex>=0)staged.labels.splice(labelIndex,1,...(label?[label]:[]));
  else if(label)staged.labels.push(label);
 }
 const genericLogoCandidates=[];
 for(const key of affected){
 const building=staged.sourceMap.elements.find(e=>e.type+'/'+e.id===key);
 if(!building)throw Error('Building source missing: '+key);
 const replacement=rebuildOne(staged.sourceMap,building,world.coordinates,null,null,null,null,null,null,world.tenantFacades);
 const mesh=replacement.data?.positions.length?createMeshGeometry({id:'world:building:'+key+':'+ ++serial,...replacement.data}):null;
 const readyBefore=[...(staged.genericReady.get(key)||[])];
 removeOriginalTriangles(staged,key,createMeshGeometry);
 for(const k of staged.liveMeshes.keys())if(k===key||k.startsWith(key+'|logo:'))staged.liveMeshes.delete(k);
 if(mesh)staged.liveMeshes.set(key,mesh);
 staged.texturedFaces=staged.texturedFaces.filter(face=>face.ownerKey!==key).concat(replacement.texturedFaces);
 staged.genericReady.delete(key);staged.genericPending.delete(key);staged.genericFallbacks.delete(key);
 staged.genericLogoPriority.centers.delete(key);staged.genericLogoPriority.dirty=true;
 const f=staged.mapFeatures.findIndex(item=>item.type==='building'&&item.osmType+'/'+item.osmId===key);
 if(f>=0)staged.mapFeatures.splice(f,1,...(replacement.feature?[replacement.feature]:[]));
 else if(replacement.feature)staged.mapFeatures.push(replacement.feature);
 const l=staged.labels.findIndex(item=>item.kind==='building'&&item.osmType+'/'+item.osmId===key);
 if(l>=0)staged.labels.splice(l,1,...(replacement.label?[replacement.label]:[]));
 else if(replacement.label)staged.labels.push(replacement.label);
 if(mesh&&readyBefore.length)refreshRemoteLogoBuilding(staged,key,readyBefore,createMeshGeometry);
 genericLogoCandidates.push(...replacement.genericLogoCandidates);
 }
 // Commit only after every geometry operation succeeds; no peer mutation.
 for(const name of ['sourceMap','meshes','buildingSlices','liveMeshes','texturedFaces','mapFeatures','labels','genericReady','genericPending','genericFallbacks','genericLogoPriority'])world[name]=staged[name];
 return {applied:true,buildingKey:type==='way'?key:(affected[0]??null),buildingKeys:affected,genericLogoCandidates};
}
