// Image-backed logo patching for MVT spatial batches.
// Reuse the shared building/tenant remote-logo composer, but publish into
// scene-owned geometry. Never return MVT-quantized input as an OSM edit source.
import {refreshRemoteLogoBuilding} from './remote-logo-geometry.js';

export function batchLogoGeometry(batch){
 const list=(batch.geometry||[]).filter(Boolean);
 for(const record of batch.logoState?.values()||[]){
  if(record.shell)list.push(record.shell);
  for(const mesh of record.overlays.values())if(mesh)list.push(mesh);
 }
 return list;
}
export function batchLogoFaces(batch){
 const list=[...(batch.faces||[])];
 for(const record of batch.logoState?.values()||[]){
  list.push(...record.shellFaces);
  for(const faces of record.overlayFaces.values())list.push(...faces);
 }
 return list;
}
// Stage the shared mesh cut before mutating any published batch state.
export function stageMvtBuildingCut(batch,slice,createGeometry,nextId,staged){
   let cut=null,original=null;
   if(slice&&!slice.logoCut){
    original=batch.geometry[slice.meshIndex];
    if(original){
     if(![slice.start,slice.end].every(Number.isInteger)||slice.start<0||slice.end<=slice.start||
      slice.end>original.positions.length||slice.start%9||slice.end%9)throw new Error('Invalid MVT building slice');
     const without=name=>original[name].slice(0,slice.start).concat(original[name].slice(slice.end));
     const positions=without('positions');
     if(positions.length){
      cut=createGeometry({id:nextId('cut'),positions,normals:without('normals'),colors:without('colors'),
       side:original.side??'double',backOpacity:original.backOpacity??0});
      staged.push(cut);
     }
    }
   }
 return ()=>{
  const retired=[];
   // All allocations succeeded. Apply atomically to the active spatial batch.

   if(slice&&!slice.logoCut){
    if(original){
     batch.geometry[slice.meshIndex]=cut;
     retired.push(original);
     const length=slice.end-slice.start;
     for(const other of batch.buildingSlices){
      if(other!==slice&&other.meshIndex===slice.meshIndex&&other.start>=slice.end){
       other.start-=length;other.end-=length;
      }
     }
    }
    slice.logoCut=true;slice.start=0;slice.end=0;
   }
  return retired;
 };
}

export function applyMvtRemoteLogoPatch({target,key,ids,createGeometry,releaseGeometry,nextId}){
 const {renderInput,transform,batch,slice}=target;
 const existing=batch.logoState?.get(key)??null;
 const building=renderInput?.elements?.find(e=>e.type+'/'+e.id===key);
 if(!building||!Array.isArray(ids)||!ids.length)return false;
 // This is render-only transient MVT input; exact way refs and versions for
 // OSM editing must come from the separate authoritative source.
 const world={
  sourceMap:renderInput,
  buildingSlices:new Map(slice?[[key,slice]]:[]),
  liveMeshes:new Map(existing?[ [key,existing.shell] ]:[]),
  mapFeatures:batch.features.filter(f=>f.type==='building'),
  texturedFaces:batchLogoFaces(batch),
  genericReady:new Map([[key,existing?.ready??new Set()]])
 };
 const staged=[];
 function mesh(data,prefix){
  if(!data?.positions?.length)return null;
  const g=createGeometry({id:nextId(prefix),...transform.mesh(data)});
  staged.push(g);return g;
 }
 try{
  return refreshRemoteLogoBuilding(world,key,ids,createGeometry,{onReplace:({accepted,incoming,shell})=>{
   const newRecord={
    ready:accepted,
    shell:mesh(shell.data,'shell'),
    shellFaces:shell.texturedFaces.filter(f=>!f.remoteLogoId).map(transform.face),
    overlays:new Map(existing?.overlays||[]),
    overlayFaces:new Map(existing?.overlayFaces||[])
   };
   for(const [id,part] of incoming){
    newRecord.overlays.set(id,mesh(part.data,'logo'));
    newRecord.overlayFaces.set(id,part.texturedFaces.filter(f=>f.remoteLogoId===id).map(transform.face));
   }
   // Roof ownership is decided by the same shared shell used in JSON mode.
   for(const [id,faces] of newRecord.overlayFaces)newRecord.overlayFaces.set(id,faces.map(face=>{
    const owned=shell.roofMaterialOwners.includes(face.roofMaterialKey)&&
     Array.isArray(face.roofCandidatePositions)&&face.roofCandidatePositions.length>0;
    return Boolean(face.roofPositions?.length)===owned?face:{...face,roofPositions:owned?face.roofCandidatePositions:[]};
   }));
   const commitCut=stageMvtBuildingCut(batch,slice,createGeometry,nextId,staged);
   const retired=commitCut();
   batch.faces=batch.faces.filter(face=>face.ownerKey!==key);
   if(!batch.logoState)batch.logoState=new Map();
   batch.logoState.set(key,newRecord);
   if(existing){
    if(existing.shell)retired.push(existing.shell);
    for(const [id] of incoming){const old=existing.overlays.get(id);if(old)retired.push(old);}
   }
   for(const g of retired)releaseGeometry(g);
   return true;
  }});
 }catch(error){
  for(const g of staged)releaseGeometry(g);
  throw error;
 }
}

// Replace a building with a freshly composed ordinary shell. The caller
// supplies the updated render input and handles feature/candidate publication.
export function replaceMvtBuildingShell({target,key,shell,createGeometry,releaseGeometry,nextId}){
 const {batch,slice,transform}=target;
 const existing=batch.logoState?.get(key);
 const staged=[];
 let retired;
 try{
  const geometry=shell.data?.positions?.length?createGeometry({id:nextId('edit-shell'),...transform.mesh(shell.data)}):null;
  if(geometry)staged.push(geometry);
  const record={ready:new Set(),shell:geometry,shellFaces:shell.texturedFaces.filter(f=>!f.remoteLogoId).map(transform.face),overlays:new Map(),overlayFaces:new Map()};
  const faces=batch.faces.filter(face=>face.ownerKey!==key);
  const commitCut=stageMvtBuildingCut(batch,slice,createGeometry,nextId,staged);
  retired=commitCut();
  batch.faces=faces;
  if(!batch.logoState)batch.logoState=new Map();
  batch.logoState.set(key,record);
  if(existing){
   if(existing.shell)retired.push(existing.shell);
   for(const mesh of existing.overlays.values())if(mesh)retired.push(mesh);
  }
 }catch(error){
  for(const g of staged)releaseGeometry(g);
  throw error;
 }
 for(const g of retired)releaseGeometry(g);
 return true;
}
