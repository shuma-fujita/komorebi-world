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
