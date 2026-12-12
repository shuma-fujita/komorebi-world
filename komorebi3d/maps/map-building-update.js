// Local scene update for an existing building. No editor, storage or network dependency.
import {rebuildOne,removeOriginalTriangles,refreshRemoteLogoBuilding} from './remote-logo-geometry.js';
let serial=0;
export function updateMapBuilding(world,{type,id,tags,version}={},createMeshGeometry){
 if(!world?.ready||!world.sourceMap)return {applied:false,reason:'map-not-ready'};
 if(type!=='way'||id==null||!tags||typeof tags!=='object'||Array.isArray(tags))return {applied:false,reason:'invalid-building'};
 const key=type+'/'+id, map=world.sourceMap;
 const index=map.elements.findIndex(e=>e.type===type&&String(e.id)===String(id));
 if(index<0)return {applied:false,reason:'not-in-tile'};
 const old=map.elements[index];
 if(!Array.isArray(old.geometry)||!world.mapFeatures.some(f=>f.type==='building'&&f.osmType+'/'+f.osmId===key))return {applied:false,reason:'not-a-building'};
 if(version!=null&&Number(old.version)>Number(version))return {applied:false,reason:'newer-in-map'};
 // Stage CPU collections only on demand; immutable geometry is shared until replaced.
 const next={...old,tags:{...tags},...(version==null?{}:{version})};
 const elements=map.elements.slice();elements[index]=next;
 const staged={...world,sourceMap:{...map,elements},meshes:world.meshes.slice(),
  buildingSlices:new Map([...world.buildingSlices].map(([k,v])=>[k,{...v}])),
  liveMeshes:new Map(world.liveMeshes),texturedFaces:world.texturedFaces.slice(),
  mapFeatures:world.mapFeatures.slice(),labels:world.labels.slice(),
  genericReady:new Map(world.genericReady),genericPending:new Map(world.genericPending),
  genericFallbacks:new Map(world.genericFallbacks),
  genericLogoPriority:{...world.genericLogoPriority,centers:new Map(world.genericLogoPriority.centers)}};
 const replacement=rebuildOne(staged.sourceMap,next,world.coordinates);
 const mesh=replacement.data?.positions.length?createMeshGeometry({id:'world:building:'+key+':'+ ++serial,...replacement.data}):null;
 const readyBefore=[...(staged.genericReady.get(key)||[])];
 removeOriginalTriangles(staged,key,createMeshGeometry);
 for(const k of staged.liveMeshes.keys())if(k===key||k.startsWith(key+'|logo:'))staged.liveMeshes.delete(k);
 if(mesh)staged.liveMeshes.set(key,mesh);
 staged.texturedFaces=staged.texturedFaces.filter(face=>face.ownerKey!==key).concat(replacement.texturedFaces);
 staged.genericReady.delete(key);staged.genericPending.delete(key);staged.genericFallbacks.delete(key);
 staged.genericLogoPriority.centers.delete(key);staged.genericLogoPriority.dirty=true;
 const f=staged.mapFeatures.findIndex(item=>item.type==='building'&&item.osmType+'/'+item.osmId===key);
 staged.mapFeatures.splice(f,1,...(replacement.feature?[replacement.feature]:[]));
 const l=staged.labels.findIndex(item=>item.kind==='building'&&item.osmType+'/'+item.osmId===key);
 if(l>=0)staged.labels.splice(l,1,...(replacement.label?[replacement.label]:[]));
 else if(replacement.label)staged.labels.push(replacement.label);
 if(mesh&&readyBefore.length)refreshRemoteLogoBuilding(staged,key,readyBefore,createMeshGeometry);
 // Commit only after every geometry operation succeeds; no peer mutation.
 for(const name of ['sourceMap','meshes','buildingSlices','liveMeshes','texturedFaces','mapFeatures','labels','genericReady','genericPending','genericFallbacks','genericLogoPriority'])world[name]=staged[name];
 return {applied:true,buildingKey:key,genericLogoCandidates:replacement.genericLogoCandidates};
}
