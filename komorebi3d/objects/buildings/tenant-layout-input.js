import {resolveStorePaint} from './store-levels.js?v=storey-height-20261206';

// Reuse the existing floor inference and validation policy, but resolve each
// tenant separately: different tenants on one floor must not cancel each other.
// Identity here is the original OSM key, not a logo/brand identifier.
export function groupBuildingTenantsByFloor(tenants,tags,height,inferredLevels=null){
 const floors=new Map(),unresolved=[];
 for(const tenant of tenants||[]){
  const spans=resolveStorePaint([{...tenant,facility:true,hasOtherFacilities:tenants.length>1,
   brand:{id:tenant.key}}],tags,height,inferredLevels);
  if(!spans.length){unresolved.push(tenant);continue;}
  for(const {bottom,top} of spans){
   const key=bottom;
   if(!floors.has(key))floors.set(key,{bottom,top,tenants:[]});
   floors.get(key).tenants.push(tenant);
  }
 }
 return {floors:[...floors.values()].sort((a,b)=>a.bottom-b.bottom),unresolved};
}
