// Rigid placement in the tile tangent frame, preserving building dimensions.
import {createGeodeticBasis} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@eb2f457a74f4acaffd9c5f206d93c488b442bfc8/engine/universe/coordinates/earth-wgs84.js';
import {worldVectorToLocal as ecefVectorToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@eb2f457a74f4acaffd9c5f206d93c488b442bfc8/engine/world/coordinates/local-frame.js';
const createLocalFrame=createGeodeticBasis;
export function buildingPose(coordinates,x,z){
 if(!coordinates.curved)return null;
 const {lat,lon}=coordinates.osmAt(x,z);
 const frame=createLocalFrame({latitude:lat,longitude:lon});
 const axis=v=>{const q=ecefVectorToLocal(v,coordinates.frame);return [q.x,q.y,q.z];};
 return {x,z,y:coordinates.surfaceY(x,z),east:axis(frame.east),up:axis(frame.up),south:axis(frame.south)};
}
export function rotateBuildingVector(p,v){
 if(!p)return v;
 return p.east.map((e,i)=>e*v[0]+p.up[i]*v[1]+p.south[i]*v[2]);
}
export function placeBuildingPoint(p,v){
 if(!p)return v;
 const q=rotateBuildingVector(p,[v[0]-p.x,v[1],v[2]-p.z]);
 return [q[0]+p.x,q[1]+p.y,q[2]+p.z];
}
export function unplaceBuildingVector(p,v){
 if(!p)return v;
 return [p.east,p.up,p.south].map(a=>a[0]*v[0]+a[1]*v[1]+a[2]*v[2]);
}
export function unplaceBuildingPoint(p,v){
 if(!p)return v;
 const q=unplaceBuildingVector(p,[v[0]-p.x,v[1]-p.y,v[2]-p.z]);
 return [q[0]+p.x,q[1],q[2]+p.z];
}
function transformArray(a,start,fn){
 for(let i=start;i<a.length;i+=3){
  const q=fn([a[i],a[i+1],a[i+2]]);
  a[i]=q[0];a[i+1]=q[1];a[i+2]=q[2];
 }
}
export function placeBuildingGeometry(p,mesh,start,faces){
 if(!p)return;
 const point=v=>placeBuildingPoint(p,v);
 transformArray(mesh.positions,start,point);
 transformArray(mesh.normals,start,v=>rotateBuildingVector(p,v));
 // The roof candidate may alias the currently displayed roof. Transform once.
 const seen=new Set();
 for(const face of faces){
  for(const a of [face.positions,face.backgroundPositions,face.roofPositions,face.roofCandidatePositions,
   face.facadeLine?.positions,...(face.colorBands||[]).map(b=>b.positions)]){
   if(!a||seen.has(a))continue;
   seen.add(a);transformArray(a,0,point);
  }
 }
}
