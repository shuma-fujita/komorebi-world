import {groupBuildingTenantsByFloor} from './tenant-layout-input.js';
import {buildTenantLayout} from './tenant-layout.js';
import {tenantWallIntervals} from './tenant-wall-intervals.js';

// The plan is independent of logo availability and source. Keep the legacy
// whole-floor path for ordinary buildings; shared floors must never fall back
// to whole-wall painting when their geometry is ambiguous.
// Boolean true remains compatible with the previous all-tenant option.
export function normalizeTenantFacades(mode){return mode==='logo'?'logo':mode==='all'||mode===true?'all':'off';}
export function planTenantFacades(polygon,tenants,tags,height,inferredLevels=null,mode='all',logoStores=[]){
 mode=normalizeTenantFacades(mode);
 if(mode==='off')return {sharedFloors:[],unresolved:[]};
 const logoKeys=new Set(logoStores.filter(s=>s.brand?.id).map(s=>s.key));
 const {floors,unresolved}=groupBuildingTenantsByFloor(tenants,tags,height,inferredLevels);
 const sharedFloors=[];
 for(const floor of floors){
  const selected=mode==='logo'?floor.tenants.filter(t=>logoKeys.has(t.key)):floor.tenants;
  if(selected.length<2)continue;
  const layout=buildTenantLayout(polygon,selected);
  const walls=layout.ok?tenantWallIntervals(polygon,layout):[];
  sharedFloors.push({bottom:floor.bottom,top:floor.top,
   keys:selected.map(t=>t.key),ok:layout.ok,reason:layout.reason??null,walls});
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

// Shared floors use independent physical wall intervals. Legacy groups own
// the entire perimeter over their vertical span.
export function facadeGroupsOverlap(a,b){
 if(a.bottom>=b.top-1e-8||b.bottom>=a.top-1e-8)return false;
 if(!a.tenantWallSpans||!b.tenantWallSpans)return true;
 return a.tenantWallSpans.some(x=>b.tenantWallSpans.some(y=>x.wallIndex===y.wallIndex&&x.start<y.end-1e-8&&x.end>y.start+1e-8));
}
export function facadeWallSlices(groups,wallIndex){
 const boundaries=[0,1];
 for(const group of groups)for(const span of group.tenantWallSpans||[])
  if(span.wallIndex===wallIndex)boundaries.push(span.start,span.end);
 const ordered=[...new Set(boundaries)].sort((a,b)=>a-b);
 return ordered.slice(1).map((end,i)=>{
  const start=ordered[i],mid=(start+end)/2;
  return {start,end,groups:groups.filter(g=>!g.tenantWallSpans||g.tenantWallSpans.some(s=>s.wallIndex===wallIndex&&mid>=s.start&&mid<=s.end))};
 });
}
export function plannedLogoGroups(stores,brandId,placement,plan,legacySpans){
 const legacy=excludeSharedFloors(legacySpans,plan);
 return {legacy,shared:placement?[]:tenantFacadeGroups(plan,stores,brandId)};
}
