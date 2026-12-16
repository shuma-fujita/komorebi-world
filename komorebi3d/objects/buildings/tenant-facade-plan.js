import {groupBuildingTenantsByFloor} from './tenant-layout-input.js';
import {buildTenantLayout} from './tenant-layout.js';
import {tenantWallIntervals} from './tenant-wall-intervals.js';

// The plan is independent of logo availability and source. Keep the legacy
// whole-floor path for ordinary buildings; shared floors must never fall back
// to whole-wall painting when their geometry is ambiguous.
export function planTenantFacades(polygon,tenants,tags,height,inferredLevels=null){
 const {floors,unresolved}=groupBuildingTenantsByFloor(tenants,tags,height,inferredLevels);
 const sharedFloors=[];
 for(const floor of floors){
  if(floor.tenants.length<2)continue;
  const layout=buildTenantLayout(polygon,floor.tenants);
  const walls=layout.ok?tenantWallIntervals(polygon,layout):[];
  sharedFloors.push({bottom:floor.bottom,top:floor.top,
   keys:floor.tenants.map(t=>t.key),ok:layout.ok,reason:layout.reason??null,walls});
 }
 return {sharedFloors,unresolved};
}

// One entry per OSM tenant, even when multiple tenants use the same logo.
// The result describes physical facade ownership, not texture readiness.
export function tenantFacadeGroups(plan,stores,brandId){
 const result=[];
 for(const floor of plan?.sharedFloors||[]){
  if(!floor.ok)continue;
  for(const store of stores||[]){
   if(store.brand?.id!==brandId||!floor.keys.includes(store.key))continue;
   const tenantWallSpans=floor.walls.filter(w=>w.tenantKey===store.key);
   if(!tenantWallSpans.length)continue;
   result.push({tenantKey:store.key,bottom:floor.bottom,top:floor.top,
    groundGlassTop:floor.bottom<1e-8?floor.top:null,tenantWallSpans});
  }
 }
 return result;
}

// Retain unshared portions of a legacy span; shared floors are exclusively
// handled by the per-tenant path, including when no safe plan exists.
export function excludeSharedFloors(spans,plan){
 let result=spans.map(s=>({...s}));
 for(const floor of plan?.sharedFloors||[]){
  result=result.flatMap(s=>{
   if(s.top<=floor.bottom+1e-8||s.bottom>=floor.top-1e-8)return [s];
   return [
    ...(s.bottom<floor.bottom-1e-8?[{...s,top:floor.bottom}]:[]),
    ...(s.top>floor.top+1e-8?[{...s,bottom:floor.top}]:[])
   ];
  });
 }
 return result;
}
