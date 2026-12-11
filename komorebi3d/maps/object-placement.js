import {rotatePoseVector as rotateObjectVector,transformPosePoint as placeObjectPoint,inversePoseVector as unplaceObjectVector,inversePosePoint as unplaceObjectPoint} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1d77480632514d0aaf201b623e218d5b29bf04ac/engine/world/coordinates/local-frame.js';
export {rotateObjectVector,placeObjectPoint,unplaceObjectVector,unplaceObjectPoint};
// Common rigid placement of map geometry, with no object type or ID.
export function objectPose(coordinates,x,z){
 return coordinates.curved?coordinates.surfacePose(x,z):null;
}
function transformArray(a,start,fn){
 for(let i=start;i<a.length;i+=3){
  const q=fn([a[i],a[i+1],a[i+2]]);
  a[i]=q[0];a[i+1]=q[1];a[i+2]=q[2];
 }
}
// Bake one rigid object and any attached position arrays into the shared map batch.
// No object-type checks or knowledge of material/attachment semantics.
export function placeObjectGeometry(p,mesh,start,attachments=[]){
 if(!p)return;
 const point=v=>placeObjectPoint(p,v);
 transformArray(mesh.positions,start,point);
 transformArray(mesh.normals,start,v=>rotateObjectVector(p,v));
 const seen=new Set();
 for(const a of attachments){
  if(!a||seen.has(a))continue;
  seen.add(a);transformArray(a,0,point);
 }
}
