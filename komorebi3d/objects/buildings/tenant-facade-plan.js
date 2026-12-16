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
   keys:selected.map(t=>t.key),ok:layout.ok,reason:layout.reason??null,walls,regions:layout.ok?layout.regions:[],unassigned:layout.ok?layout.unassigned:[]});
 }
 return {sharedFloors,unresolved,exclusiveFloors:floors.filter(f=>!sharedFloors.some(s=>Math.abs(s.bottom-f.bottom)<1e-8)).map(f=>({bottom:f.bottom,top:f.top,keys:f.tenants.filter(t=>mode!=='logo'||logoKeys.has(t.key)).map(t=>t.key)})),wallCount:polygon.length};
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
 return a.tenantWallSpans.some(x=>b.tenantWallSpans.some(y=>x.wallIndex===y.wallIndex&&x.start<y.end-1e-8&&x.end>y.start+1e-8&&(x.bottom??a.bottom)<(y.top??b.top)-1e-8&&(x.top??a.top)>(y.bottom??b.bottom)+1e-8));
}
export function facadeWallSlices(groups,wallIndex){
 const boundaries=[0,1];
 for(const group of groups)for(const span of group.tenantWallSpans||[])
  if(span.wallIndex===wallIndex)boundaries.push(span.start,span.end);
 const ordered=[...new Set(boundaries)].sort((a,b)=>a-b);
 return ordered.slice(1).map((end,i)=>{
  const start=ordered[i],mid=(start+end)/2;
  return {start,end,groups:groups.flatMap(g=>g.tenantFloors?g.tenantFloors.filter(f=>f.tenantWallSpans.some(s=>s.wallIndex===wallIndex&&mid>=s.start&&mid<=s.end)):!g.tenantWallSpans||g.tenantWallSpans.some(s=>s.wallIndex===wallIndex&&mid>=s.start&&mid<=s.end)?[g]:[])};
 });
}
export function plannedLogoGroups(stores,brandId,placement,plan,legacySpans){
 let legacy=excludeSharedFloors(legacySpans,plan);
 if(placement)return {legacy,shared:[]};
 const initial=tenantFacadeGroups(plan,stores,brandId),shared=[];
 for(const key of new Set(initial.map(g=>g.tenantKey))){
  const parts=initial.filter(g=>g.tenantKey===key);
  for(const f of plan.exclusiveFloors||[]){
   if(f.keys.length!==1||f.keys[0]!==key||!legacySpans.some(s=>s.bottom<=f.bottom+1e-8&&s.top>=f.top-1e-8))continue;
   parts.push({tenantKey:key,bottom:f.bottom,top:f.top,groundGlassTop:f.bottom<1e-8?f.top:null,tenantWallSpans:Array.from({length:plan.wallCount},(_,wallIndex)=>({wallIndex,start:0,end:1}))});
  }
  parts.sort((a,b)=>a.bottom-b.bottom);
  const runs=[];
  for(const part of parts){
   const last=runs.at(-1);
   if(last&&Math.abs(last.at(-1).top-part.bottom)<1e-8)last.push(part);
   else runs.push([part]);
  }
  for(const run of runs){
   if(!run.some(part=>initial.includes(part)))continue;
   legacy=excludeSharedFloors(legacy,{sharedFloors:run});
   if(run.length===1){shared.push(run[0]);continue;}
   shared.push({tenantKey:key,bottom:run[0].bottom,top:run.at(-1).top,groundGlassTop:run[0].groundGlassTop,
    tenantWallSpans:run.flatMap(part=>part.tenantWallSpans.map(w=>({...w,bottom:part.bottom,top:part.top}))),tenantFloors:run});
  }
 }
 return {legacy,shared};
}

// The exact same top-floor partition supplies the roof and walls. An absent
// or invalid shared floor leaves the original roof policy untouched.
export function tenantRoofParts(plan,height,acceptedKeys=[]){
 const floor=plan?.sharedFloors.find(f=>f.ok&&Math.abs(f.top-height)<1e-6);
 if(!floor)return null;
 const keys=new Set(acceptedKeys),owned=[],plain=[...floor.unassigned];
 for(const region of floor.regions){
  if(keys.has(region.key))owned.push(region);
  else plain.push(...region.pieces);
 }
 return {owned,plain};
}

// A building cap is partitioned once, from final top-height occupancy.
// A material claim identifies the tenant and image source; the same decision
// is used for initial generation, candidate geometry and accepted shell.
export function planBuildingRoof(polygon,height,plan,claims=[]){
 const topClaims=claims.filter(c=>Math.abs(c.top-height)<1e-6);
 const shared=plan?.sharedFloors.find(f=>Math.abs(f.top-height)<1e-6);
 const plain=[],owned=[];
 if(shared){
  if(!shared.ok)return {plain:[polygon],owned};
  plain.push(...shared.unassigned);
  for(const region of shared.regions){
   const claim=topClaims.find(c=>c.tenantKey===region.key);
   if(claim)owned.push({key:region.key,claim,pieces:region.pieces});
   else plain.push(...region.pieces);
  }
 }else{
  const exclusive=plan?.exclusiveFloors?.find(f=>Math.abs(f.top-height)<1e-6&&f.keys.length===1);
  // Unsplit legacy claims have no tenant key. A scoped claim can own the
  // entire roof only if the top floor actually belongs to that tenant.
  const claim=topClaims.find(c=>!c.tenantKey||exclusive?.keys[0]===c.tenantKey);
  if(claim)owned.push({key:exclusive?.keys[0]??null,claim,pieces:[polygon]});
  else plain.push(polygon);
 }
 return {plain,owned};
}
export function roofMaterialKey(claim){return JSON.stringify([claim.tenantKey??null,claim.remoteLogoId??null]);}
