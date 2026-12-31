// Map CPU geometry sharing during streaming publication.
// No network, renderer cache mutation, or background scheduling.
// reuse only an exact whole-building geometry, never a slice.
export function matchingBuildingGeometry(other,key,data){
 if(!other||!data||!key)return null;
 const span=other.buildingSlices?.get(key);
 const candidate=span?other.meshes?.[span.meshIndex]:other.liveMeshes?.get(key);
 if(!candidate)return null;
 if(!Object.isFrozen(candidate)||!candidate.positions?.length)return null;
 if(span&&(span.start!==0||span.end!==candidate.positions.length))return null;
 for(const name of ['positions','normals','colors']){
  const a=data[name],b=candidate[name];
  if(!a||!b||a.length!==b.length)return null;
  for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))return null;
 }
 return candidate;
}

// Streaming caller only: consume raw geometry after publication; never touch frozen renderer arrays.
export function releasePublishedMeshData(batch){let released=0;for(const mesh of batch.meshes){for(const name of ['positions','normals','colors']){const a=mesh[name];if(!Array.isArray(a)||Object.isFrozen(a))throw Error('expected mutable build array');released+=a.length;mesh[name]=[];}}batch.meshes.length=0;return released;}

// Count identity-distinct CPU geometry held by the two map mesh collections.
export function countRetainedMapGeometry(worlds){const seen=new Set();let references=0,referencedVertices=0,uniqueVertices=0,numericValues=0;for(const world of worlds){if(!world)continue;for(const g of [...world.meshes,...world.liveMeshes.values()]){if(!g)continue;references++;referencedVertices+=g.vertexCount;if(seen.has(g))continue;seen.add(g);uniqueVertices+=g.vertexCount;for(const name of ['positions','normals','colors'])numericValues+=g[name].length;}}return {references,uniqueMeshes:seen.size,referencedVertices,uniqueVertices,numericValues};}

// Reuse a plain building range without allocating a sliced temporary array.
export function findReusablePlainBuildingSpan(other,key,input){
 const span=other?.buildingSlices?.get(key);
 if(!span)return null;
 if(!span.plainInput||!input)return null;
 const geometry=other.meshes?.[span.meshIndex];
 if(!geometry||!Object.isFrozen(geometry)||!Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<0||span.end<=span.start||span.end>geometry.positions.length)return null;
 if(span.plainInput.shape!==input.shape)return null;
 if(JSON.stringify(span.plainInput.element)!==JSON.stringify(input.element))return null;
 return {geometry,start:span.start,end:span.end};
}

// Reuse a complete grouped geometry, including a different member order.
export function matchBuildingGroup(other,slices,data){
 if(!other||!data||slices.length<2)return null;
 const first=other.buildingSlices?.get(slices[0].osmKey);
 if(!first)return null;
 const geometry=other.meshes?.[first.meshIndex];
 if(!geometry||!Object.isFrozen(geometry)||!geometry.positions?.length)return null;
 if(geometry.positions.length!==data.positions.length)return null;
 const ranges=[],keys=new Set();
 for(const s of slices){
  if(keys.has(s.osmKey))return null;
  keys.add(s.osmKey);
  const t=other.buildingSlices.get(s.osmKey);
  if(!t)return null;
  if(t.meshIndex!==first.meshIndex)return null;
  if(t.end-t.start!==s.end-s.start)return null;
  if(![s.start,s.end,t.start,t.end].every(Number.isInteger)||s.start<0||t.start<0||s.end<=s.start||t.end<=t.start||s.end>data.positions.length||t.end>geometry.positions.length)return null;
  ranges.push({slice:s,start:t.start,end:t.end});
 }
 function covers(spans,length){
  let end=0;
  for(const s of [...spans].sort((a,b)=>a.start-b.start)){
   if(s.start!==end)return false;
   end=s.end;
  }
  return end===length;
 }
 if(!covers(slices,data.positions.length)||!covers(ranges,geometry.positions.length))return null;
 for(const name of ['positions','normals','colors']){
  const a=data[name],b=geometry[name];
  if(!a||!b||a.length!==data.positions.length||b.length!==geometry.positions.length)return null;
  for(const r of ranges)for(let i=0;i<r.end-r.start;i++)
   if(!Object.is(a[r.slice.start+i],b[r.start+i]))return null;
 }
 return {geometry,ranges};
}

// compare a complete transport asset by source identity and all
// rendered attributes. Store indices, not extra strong geometry references.
export function matchingTransportGeometry(other,key,data){
 const index=other?.transportIndices?.get(key);
 if(!Number.isInteger(index)||index<0)return null;
 const g=other.meshes?.[index];
 if(!g||!Object.isFrozen(g)||!data?.positions?.length||(g.side??'double')!==(data.side??'double')||(g.backOpacity??0)!==(data.backOpacity??0))return null;
 for(const n of ['positions','normals','colors']){
  const a=data[n],v=g[n];
  if(!a||!v||a.length!==v.length)return null;
  for(let i=0;i<a.length;i++)if(!Object.is(a[i],v[i]))return null;
 }
 return g;
}
