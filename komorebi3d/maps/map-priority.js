// Shared horizontal proximity policy for map features and deferred logo updates.
export const PRIORITY_REORDER_DISTANCE_M=50;
export function priorityDistanceSq(x,z,focusX,focusZ){
 const dx=x-focusX,dz=z-focusZ;
 return Number.isFinite(dx)&&Number.isFinite(dz)?dx*dx+dz*dz:Infinity;
}
export function comparePriority(a,b){
 return a.distanceSq-b.distanceSq||a.index-b.index;
}
export function shouldReprioritize(focusX,focusZ,nextX,nextZ){
 return Number.isFinite(nextX)&&Number.isFinite(nextZ)&&Math.hypot(nextX-focusX,nextZ-focusZ)>=PRIORITY_REORDER_DISTANCE_M;
}

// Conservative horizontal bounds for residency. Unknown locations are not
// silently classified as outside; callers must handle them separately.
export function boundsDistanceSq(bounds,x,z){
 if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite)||!Number.isFinite(x)||!Number.isFinite(z))return null;
 const [minX,maxX,minZ,maxZ]=bounds;
 if(minX>maxX||minZ>maxZ)return null;
 const dx=Math.max(minX-x,0,x-maxX),dz=Math.max(minZ-z,0,z-maxZ);
 return dx*dx+dz*dz;
}
export function transformHorizontalBounds(bounds,point){
 if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))return null;
 const [a,b,c,d]=bounds;
 if(a>b||c>d)return null;
 const corners=[[a,c],[a,d],[b,c],[b,d]].map(([x,z])=>point([x,0,z]));
 if(!corners.every(p=>Number.isFinite(p?.[0])&&Number.isFinite(p?.[2])))return null;
 return [Math.min(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[2])),Math.max(...corners.map(p=>p[2]))];
}
