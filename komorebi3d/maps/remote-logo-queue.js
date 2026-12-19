// Shared remote-logo state transitions. Wiki and Registry use the same queue.
export function advanceRemoteLogoCandidates(ids,failed,fallbacks={}){
 const rejected=new Set(failed);
 const next=new Set(ids.filter(id=>!rejected.has(id)));
 for(const id of rejected){
  for(const alternative of fallbacks[id]||[])if(!rejected.has(alternative))next.add(alternative);
 }
 return [...next];
}

// Each store's logo can become ready independently. A pending or stalled
// candidate for another store in the same building must not block it.
export function partitionRemoteLogoCandidates(ids,isReady){
 const ready=[],waiting=[];
 for(const id of ids)(isReady(id)?ready:waiting).push(id);
 return {ready,waiting};
}

// Register ready-to-fetch logos only after their building has been published.
// Initial map candidates and later Registry notifications MUST use this same
// path, merging rather than replacing pending work for a different tenant.
export function enqueueRemoteLogoCandidate(world,candidate,{registryOnly=false,domain=null,isFailed=()=>false}={}){
 const key=candidate?.osmKey;
 // Brand-colored buildings can be represented entirely by facade surfaces:
 // no ordinary building triangle or live mesh is required to own a remote logo.
 if(!key||!world?.genericPending||!world.buildingSlices?.has(key)&&
  ![...(world.liveMeshes||new Map()).keys()].some(id=>id===key||id.startsWith(key+'|logo:'))&&
  !world.mapFeatures?.some(f=>f.type==='building'&&f.osmType+'/'+f.osmId===key))return [];
 const waiting=world.genericPending.get(key)||[];
 const queued=new Set(waiting),finished=world.genericReady?.get(key)||new Set();
 const requested=(candidate.ids||[]).filter(id=>
  (!registryOnly||id.startsWith('registry:'))&&
  (!domain||id.startsWith('registry:'+domain+':'))&&
  !queued.has(id)&&!finished.has(id)&&!isFailed(id));
 if(!requested.length)return [];
 world.genericPending.set(key,[...waiting,...requested]);
 if(world.genericFallbacks)world.genericFallbacks.set(key,{
  ...(world.genericFallbacks.get(key)||{}),...(candidate.fallbacks||{})
 });
 if(world.genericLogoPriority){
  world.genericLogoPriority.centers?.set(key,{x:candidate.centerX,z:candidate.centerZ});
  world.genericLogoPriority.dirty=true;
 }
 return requested;
}
