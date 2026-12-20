// Unified brand-logo pipeline. OSM category is *not* the brand identity.
// A named POI may be a restaurant, pub, shop, office, leisure facility, etc.
import {LOGO_BRANDS} from './brands/index.js?v=remove-hidakaya-20261206';
import {getCustomFacadeOptions,hasCustomWikidataFacade} from './wikidata-sign-config.js?v=logo-reversed-bool-v2-20261205';
import {matchLogoFootprints} from './matching.js?v=dual-tag-store-levels-20261206';
import {plannedLogoGroups,facadeGroupsOverlap} from '../tenant-facade-plan.js';
import {resolveLogoLevels} from './levels.js?v=storey-height-20261206';
import {resolveTopLogoPlacement} from '../store-levels.js?v=storey-height-20261206';
import {paintImageFacade} from './facade.js?v=roof-facade-color-20261206';
import {registerWikidataFacade,registerRegistryFacade,hasLocalFacadePng,getFacadeImageAspectRatio} from '../../../maps/map-facade-textures.js?v=startup-direct-20261207';
import {isMappedLogoHidden,resolveMappedLogoDomain,resolveMappedLogoDisplay,resolveMappedLogoEmission,resolveMappedLogoPlacement,resolveMappedFacadeLines,registryLogoChoice,registryLogoTargets} from '../../../maps/logo-registry-source.js?v=emission-settings-20261208';
import {imageFacadeMode} from '../brand-facade.js?v=roof-facade-color-20261206';
import {facadeRoadRank} from '../../../maps/entrance-wall-selection.js';
import {isIgnoredWikidataLogo} from './wikidata-logo-ignore.js';
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase()
 .replace(/[\s\u2010-\u2015\u2212\uff0d-]/g,'');
const nameKeys=['brand:ja','brand','brand:en','name:ja','name','name:en'];
export function identifyLogoBrand(tags={},element=null){
 if(isMappedLogoHidden(tags,element))return null;
 // A manually linked domain uses exact OSM brand/name/store identity, never QID inference.
 const linkedDomain=resolveMappedLogoDomain(tags,element);
 const registryDisplay=linkedDomain?resolveMappedLogoDisplay(tags,element):null;
 const registryEmission=linkedDomain?resolveMappedLogoEmission(tags,element):null;
 const registryPlacement=linkedDomain?resolveMappedLogoPlacement(tags,element):null;
 const registryFacade=linkedDomain?resolveMappedFacadeLines(tags,element):null;
 const raw=String(tags['brand:wikidata']??'').trim();
 const qid=/^Q[1-9]\d*$/.test(raw)&&!isIgnoredWikidataLogo(raw)?raw:null;
 if(linkedDomain){
  // The existing generic P154 pipeline stays authoritative, even if a legacy
  // local PNG brand matches by its old name. Registry is only its fallback.
  if(qid)return {id:'wikidata:'+qid,names:[],wikidataId:qid,registryDomain:linkedDomain,registryDisplay,registryEmission,registryPlacement,registryFacade};
  return {id:'registry:'+linkedDomain,names:[],registryDomain:linkedDomain,registryDisplay,registryEmission,registryPlacement,registryFacade};
 }
 if(raw&&!qid)return null;
 const names=nameKeys.map(k=>normalize(tags[k])).filter(Boolean);
 const existing=LOGO_BRANDS.find(e=>e.brand.exactBrand!==undefined ? tags.brand===e.brand.exactBrand :
  names.some(name=>e.brand.names.some(alias=>name.startsWith(normalize(alias)))))?.brand;
 if(existing&&(qid||hasLocalFacadePng(existing.id)))return existing;
 return qid?{id:'wikidata:'+qid,names:[],wikidataId:qid}:null;
}
export function matchLogoBuildings(elements,project,halfSize,onWikiSkip=null){
 if(!onWikiSkip)return matchLogoFootprints(elements,project,halfSize,identifyLogoBrand);
 return matchLogoFootprints(elements,project,halfSize,(tags,element)=>{
  const brand=identifyLogoBrand(tags,element);
  const id=String(tags?.['brand:wikidata']??'').trim();
  if(/^Q[1-9]\d*$/.test(id)){
   const reason=isIgnoredWikidataLogo(id)?'ignore登録済み':brand&&!brand.wikidataId&&!brand.registryDomain?'既存ローカルロゴ使用':null;
   if(reason)onWikiSkip({id,name:String(tags['name:ja']||tags.name||tags['brand:ja']||tags.brand||'').trim(),reason,elementKey:element.type+'/'+element.id});
  }
  return brand;
 });
}
// Merge only touching floors of the same logo brand. Ground level belongs to
// the same group when it is contiguous with upper levels: no separate fascia.
// The existing image painter keeps its original maximum physical logo size.
export function contiguousLogoGroups(spans){
 const groups=[];
 for(const span of [...spans].sort((a,b)=>a.bottom-b.bottom||a.top-b.top)){
  const previous=groups.at(-1);
  if(previous&&span.bottom<=previous.top+1e-8)
   previous.top=Math.max(previous.top,span.top);
  else groups.push({...span});
 }
 return groups;
}

// OSM identity, not a Komorebi-specific flag, determines the facade path.
 // Image download readiness affects when a logo appears, never which layout it uses.
export function hasOwnBuildingLogo(stores,ownerKey){
 return (stores||[]).some(s=>s.key===ownerKey&&s.brand&&(
  Boolean(s.brand.wikidataId)||Boolean(s.brand.registryDomain)||hasLocalFacadePng(s.brand.id)));
}

// Upper building signs and tenant frontage signs use distinct criteria.
// Four local axes are fitted to the footprint, not to compass directions.
function buildingSignWallPlan(polygon,blockedWalls=null,facadeAssessment=null){
 const n=polygon?.length??0;
 if(n<3)return {building:new Set(),tenants:new Set()};
 const area=polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%n];return sum+p[0]*q[1]-q[0]*p[1];},0);
 if(Math.abs(area)<1e-8)return {building:new Set(),tenants:new Set()};
 const sign=Math.sign(area);
 const edges=polygon.map((a,i)=>{
  const b=polygon[(i+1)%n],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  const angle=Math.atan2(-sign*dx,sign*dz);
  return {i,a,b,len,angle,normal:[Math.cos(angle),Math.sin(angle)]};
 });
 const valid=edges.filter(e=>e.len>=1.2);
 if(!valid.length)return {building:new Set(),tenants:new Set()};
 const c=valid.reduce((s,e)=>s+e.len*Math.cos(4*e.angle),0);
 const d=valid.reduce((s,e)=>s+e.len*Math.sin(4*e.angle),0);
 const total=valid.reduce((s,e)=>s+e.len,0);
 const longest=valid.reduce((a,b)=>a.len>=b.len?a:b);
 const axis=Math.hypot(c,d)>total*.15?Math.atan2(d,c)/4:longest.angle;
 const groups=[[],[],[],[]];
 const dot=(a,b)=>a.normal[0]*b.normal[0]+a.normal[1]*b.normal[1];
 const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
 // A recessed wall can still have an exposed portion. Reject walls whose
 // outward rays are mostly intercepted by their own building.
 function exposed(edge){
  let open=0;
  for(const t of [.1,.3,.5,.7,.9]){
   const p=edge.a.map((v,k)=>v+(edge.b[k]-v)*t);
   const hit=edges.some(other=>{
    if(other===edge)return false;
    const v=other.b.map((x,k)=>x-other.a[k]),w=other.a.map((x,k)=>x-p[k]);
    const den=cross(edge.normal,v);
    if(Math.abs(den)<1e-9)return false;
    const distance=cross(w,v)/den,u=cross(w,edge.normal)/den;
    return distance>1e-6&&u>1e-7&&u<1-1e-7;
   });
   if(!hit)open++;
  }
  return open>=3;
 }
 // Comparable faces favour the one adjoining a broader perpendicular
 // frontage (more useful corner visibility), then road evidence.
 const cornerWidth=e=>Math.max(...[edges[(e.i+n-1)%n],edges[(e.i+1)%n]]
  .map(other=>Math.abs(dot(e,other))<.5?other.len:0));
 const ranks=new Map((facadeAssessment??[]).map(e=>[e.i,facadeRoadRank(e)]));
 for(const e of valid){
  const step=Math.round((e.angle-axis)/(Math.PI/2));
  if(Math.abs(e.angle-axis-step*Math.PI/2)>Math.PI/6+1e-8||!exposed(e))continue;
  groups[(step%4+4)%4].push(e);
 }
 const representatives=groups.flatMap(group=>{
  if(!group.length)return [];
  const width=Math.max(...group.map(e=>e.len));
  return [group.filter(e=>e.len>=width*.95).sort((a,b)=>
   cornerWidth(b)-cornerWidth(a)||(ranks.get(b.i)??0)-(ranks.get(a.i)??0)||b.len-a.len||a.i-b.i)[0]];
 });
 // Ground obstruction is not a reason to suppress an upper building logo.
 // Tenant rows are limited to exposed, broad representative faces.
 const accessible=representatives.filter(e=>!blockedWalls?.has(e.i));
 const maxWidth=Math.max(0,...representatives.map(e=>e.len));
 const broad=accessible.filter(e=>e.len>=maxWidth*.55);
 const main=broad.length?broad:accessible.sort((a,b)=>b.len-a.len).slice(0,1);
 const roadMain=main.filter(e=>(ranks.get(e.i)??0)>0);
 return {building:new Set(representatives.map(e=>e.i)),tenants:new Set((roadMain.length?roadMain:main).map(e=>e.i))};
}

export function buildingLogoWallIndices(polygon,mainWall=null,blockedWalls=null,facadeAssessment=null){
 return buildingSignWallPlan(polygon,blockedWalls,facadeAssessment).building;
}

export function buildingLogoSignLayout(stores,ownerKey,tags,height,inferredLevels,polygon,logoWallIndices,blockedWalls=null,facadeAssessment=null,entranceEdgeIndex=null,ownerAspectRatio=null){
 const own=(stores||[]).filter(s=>s.key===ownerKey&&s.brand);
 if(!own.length||!Number.isFinite(height)||height<=0)return null;
 const explicit=Number(tags['building:levels']);
 const count=Number.isSafeInteger(explicit)&&explicit>0?explicit:
  Number.isSafeInteger(inferredLevels)&&inferredLevels>0?inferredLevels:Math.max(1,Math.ceil(height/3));
 const step=height/count,topBottom=Math.max(0,height-step);
 const winding=polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%polygon.length];return sum+p[0]*q[1]-q[0]*p[1];},0);
 const signs=new Map(),ownKeys=new Set(own.map(s=>s.key));
 // Reserve enough room for any available owner image source. Metadata is
 // shared by shell and overlay generation, not scoped to the incoming tenant.
 const ratios=own.flatMap(s=>{
  const brand=s.brand,choice=brand.registryDomain?registryLogoChoice(brand.registryDomain,true,brand.registryDisplay):null;
  return [choice?getFacadeImageAspectRatio(choice.id,choice.ratio):null,
   brand.wikidataId?getFacadeImageAspectRatio('wikidata:'+brand.wikidataId,null):null,
   hasLocalFacadePng(brand.id)?getFacadeImageAspectRatio(brand.id,null):null];
 }).filter(r=>Number.isFinite(r)&&r>0);
 const ratio=Number.isFinite(ownerAspectRatio)&&ownerAspectRatio>0?ownerAspectRatio:ratios.length?Math.max(...ratios):1;
 const {building:buildingLogoWalls,tenants:mainWalls}=buildingSignWallPlan(polygon,blockedWalls,facadeAssessment);
 const put=(key,rect)=>{if(!signs.has(key))signs.set(key,[]);signs.get(key).push(rect);};
 const floors=new Map();
 for(const s of stores){
  if(ownKeys.has(s.key)||!s.brand||s.level==null)continue;
  for(const token of String(s.level).split(';')){
   const n=Number(token.trim());
   if(!Number.isSafeInteger(n)||n<0||n>=count)continue;
   if(!floors.has(n))floors.set(n,[]);
   if(!floors.get(n).some(item=>item.key===s.key))floors.get(n).push(s);
  }
 }
 for(let i=0;i<polygon.length;i++){
  const p=polygon[i],q=polygon[(i+1)%polygon.length];
  const wallLength=Math.hypot(q[0]-p[0],q[1]-p[1]);
  if(wallLength<.6)continue;
  const orient=(start,end)=>winding>0?[1-end,1-start]:[start,end];
  // Fixed physical left margin, with the top floor as the image
  // height budget. Reserve horizontal space only for upper-floor tenants.
  const margin=Math.min(.25,wallLength*.035),signLeft=margin/wallLength;
  let signRight=1-signLeft;
  const left=.035,right=.965,gap=.016;
  const maxTenants=Math.max(1,...[...floors.values()].map(row=>row.length));
  const nominalHalf=Math.min((right-left-gap)/2,2.4/wallLength,.14);
  let firstLeft=.5-nominalHalf;
  const nominalWidth=Math.min(2*nominalHalf,(right-firstLeft-(maxTenants-1)*gap)/maxTenants);
  const rowWidth=maxTenants*nominalWidth+(maxTenants-1)*gap;
  const upperRows=mainWalls.has(i)?floors.get(count-1):null;
  // Height-first owner image. Match the painter's 88% vertical / 90%
  // horizontal fit, moving the complete aligned tenant grid only as needed.
  // Preserve the existing small-window size; shrink the owner only when
  // the full row and owner cannot both fit on this physical wall.
  if(upperRows?.length&&buildingLogoWalls.has(i)){
   const wantedRight=signLeft+Math.max(0,step-.16)*.88*ratio/(.9*wallLength);
   firstLeft=Math.max(firstLeft,Math.min(right-rowWidth,wantedRight+.01));
   signRight=Math.min(signRight,firstLeft-.01);
  }
  const width=nominalWidth;
  if(buildingLogoWalls.has(i)&&signRight>signLeft)for(const s of own){
   const [start,end]=orient(signLeft,signRight);
   put(s.key,{wallIndex:i,start,end,bottom:topBottom+.08,top:height-.08,anchor:'top-left'});
  }
  if(!mainWalls.has(i))continue;
  for(const [floor,tenants] of floors){
   for(let n=0;n<tenants.length;n++){
    const half=width/2,center=firstLeft+half+n*(width+gap);
    if(half<=0)continue;
    const [start,end]=orient(center-half,center+half);
    const panelHeight=Math.min(step*.65,2.1),middle=(floor+.5)*step;
    if(end<=start||(end-start)*wallLength<.12||panelHeight<.12)continue;
    put(tenants[n].key,{wallIndex:i,start,end,bottom:middle-panelHeight/2,
     top:middle+panelHeight/2,frame:true});
   }
  }
 }
 return signs;
}

export function paintLogoBuilding(quad,mesh,polygon,stores,tags,height,inferredLevels,texturedFaces,ownerKey,occupied=[],entranceEdgeIndex=null,blockedWalls=null,logoWallIndices=null,paintedGroups=null,facadeAssessment=null,enabledGenericLogos=null,remoteOnlyId=null,coveredRegistryDomains=null,tenantPlan=null,groundFacadeBlocked=null){
 let count=0;
 // Keep the building's registered sign layout fixed across off/logo/all
 // tenant split modes and before/after asynchronous image availability.
 const signLayout=hasOwnBuildingLogo(stores,ownerKey)
  ?buildingLogoSignLayout(stores,ownerKey,tags,height,inferredLevels,polygon,logoWallIndices,blockedWalls,facadeAssessment,entranceEdgeIndex):null;
 const genericIds=[...new Set((stores||[]).map(s=>s.brand?.wikidataId).filter(id=>id&&enabledGenericLogos?.has(id)))];
 const registryEntries=registryLogoTargets(stores).map(target=>({
  registryDomain:target.domain,
  placement:target.placement,
  brand:{id:target.brandId},
  // Keep different store-scoped styles separate without changing UV geometry.
  stores:(stores||[]).map(store=>target.stores.includes(store)
   ?{...store,brand:{...store.brand,id:target.brandId}}:store),
  paint:(quad,mesh,polygon,options={})=>{
   const mode=imageFacadeMode(options);
   const choice=registryLogoChoice(target.domain,mode!=='ground-only',target.display);
   if(!choice||!enabledGenericLogos?.has(choice.id)||
      remoteOnlyId?.startsWith('registry:')&&remoteOnlyId!==choice.id)return false;
   const start=options.texturedFaces?.length??0;
   const painted=paintImageFacade(quad,mesh,polygon,{
    ...options,texture:registerRegistryFacade(choice.id),
    logoAspectRatio:choice.ratio,backgroundColor:0xffffff,
    ...(target.placement?{fitUpperRegion:true}:{}),
    facadeLines:target.facade,logoWallMode:target.placement?.walls
   });
   if(painted&&target.emission&&options.texturedFaces)for(const face of options.texturedFaces.slice(start))face.emission=target.emission;
   return painted;
  }
 }));
 const entries=[...(remoteOnlyId?[]:LOGO_BRANDS),...genericIds.map(id=>({
  brand:{id:'wikidata:'+id},
  paint:(quad,mesh,polygon,options={})=>{
   const custom=hasCustomWikidataFacade(id)?getCustomFacadeOptions(id):{};
   // Never substitute guessed fascia colors when Commons sampling failed.
   if(custom===null)return false;
   return paintImageFacade(quad,mesh,polygon,{
    ...options,texture:registerWikidataFacade(id),backgroundColor:0xffffff,...custom});
  }
 })),...registryEntries].filter(entry=>{
  if(!remoteOnlyId)return true;
  if(remoteOnlyId.startsWith('registry:'))
   return Boolean(entry.registryDomain)&&remoteOnlyId.startsWith('registry:'+entry.registryDomain+':');
  return entry.brand.id==='wikidata:'+remoteOnlyId;
 });
 for(const {brand,paint,placement,stores:entryStores=stores} of entries){
  // Keep the same occupied-floor policy for Commons and Registry candidates.
  // Registry suppresses the P154 sign only for tenants linked to its domain.
  const eligible=remoteOnlyId&&!remoteOnlyId.startsWith('registry:')&&coveredRegistryDomains
   ?(entryStores||[]).filter(store=>!coveredRegistryDomains.has(store.brand?.registryDomain)):entryStores;
  if(signLayout){
   for(const store of eligible){
    if(store.brand?.id!==brand.id)continue;
    const signRectangles=signLayout.get(store.key);
    if(!signRectangles?.length)continue;
    // Image panels and normal-wall exclusions use the same exact intervals.
    // Ignore legacy whole-floor claims: the building's sign layout owns this facade.
    const accepted=signRectangles.filter(rect=>{
     const group={tenantKey:store.key,bottom:rect.bottom,top:rect.top,
      tenantWallSpans:[{wallIndex:rect.wallIndex,start:rect.start,end:rect.end}]};
     return !occupied.some(other=>other.tenantWallSpans&&facadeGroupsOverlap(group,other));
    });
    if(!accepted.length)continue;
    if(paint(quad,mesh,polygon,{bottom:0,top:height,texturedFaces,ownerKey,
     signRectangles:accepted,tenantKey:store.key,entranceEdgeIndex,blockedWalls,logoWallIndices,facadeAssessment})){
     for(const rect of accepted){
      const group={tenantKey:store.key,bottom:rect.bottom,top:rect.top,
       tenantWallSpans:[{wallIndex:rect.wallIndex,start:rect.start,end:rect.end}]};
      occupied.push(group);
      paintedGroups?.push(group);
     }
     count++;
    }
   }
   continue;
  }
  const spans=placement?resolveTopLogoPlacement(eligible,tags,height,inferredLevels,brand.id,placement):resolveLogoLevels(eligible,tags,height,inferredLevels,brand.id);
  const {legacy,shared}=plannedLogoGroups(eligible,brand.id,placement,tenantPlan,spans);
  const ground=legacy.find(span=>Math.abs(span.bottom)<1e-8);
  const groups=[...contiguousLogoGroups(legacy).map(group=>({...group,groundGlassTop:!placement&&group.bottom<1e-8&&ground?ground.top:null})),...shared];
  for(const group of groups){
   if(occupied.some(other=>facadeGroupsOverlap(group,other)))continue;
   const {groundGlassTop,tenantWallSpans,tenantFloors}=group;
   if(paint(quad,mesh,polygon,{bottom:group.bottom,top:group.top,texturedFaces,ownerKey,
    groundGlassTop,entranceEdgeIndex,blockedWalls,logoWallIndices,facadeAssessment,tenantWallSpans,tenantFloors,tenantKey:group.tenantKey,groundFacadeBlocked})){
    occupied.push(group);count++;
    // Report only successfully generated image facades, never speculative
    // occupancy or groups rejected by the painter / floor conflict check.
    paintedGroups?.push({tenantKey:group.tenantKey,bottom:group.bottom,top:group.top,groundGlassTop,...(tenantWallSpans?{tenantWallSpans}:{}),...(tenantFloors?{tenantFloors}:{})});
   }
  }
 }
 return count;
}
