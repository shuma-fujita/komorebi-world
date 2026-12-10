// Common rigid placement of map geometry, with no object type or ID.
export function objectPose(coordinates,x,z){
 return coordinates.curved?coordinates.surfacePose(x,z):null;
}
export function rotateObjectVector(p,v){
 if(!p)return v;
 return p.east.map((e,i)=>e*v[0]+p.up[i]*v[1]+p.south[i]*v[2]);
}
export function placeObjectPoint(p,v){
 if(!p)return v;
 const q=rotateObjectVector(p,[v[0]-p.x,v[1],v[2]-p.z]);
 return [q[0]+p.x,q[1]+p.y,q[2]+p.z];
}
export function unplaceObjectVector(p,v){
 if(!p)return v;
 return [p.east,p.up,p.south].map(a=>a[0]*v[0]+a[1]*v[1]+a[2]*v[2]);
}
export function unplaceObjectPoint(p,v){
 if(!p)return v;
 const q=unplaceObjectVector(p,[v[0]-p.x,v[1]-p.y,v[2]-p.z]);
 return [q[0]+p.x,q[1],q[2]+p.z];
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
