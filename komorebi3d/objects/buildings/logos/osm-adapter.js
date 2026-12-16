// Unified brand-logo pipeline. OSM category is *not* the brand identity.
// A named POI may be a restaurant, pub, shop, office, leisure facility, etc.
import {LOGO_BRANDS} from './brands/index.js?v=remove-hidakaya-20261206';
import {getCustomFacadeOptions,hasCustomWikidataFacade} from './wikidata-sign-config.js?v=logo-reversed-bool-v2-20261205';
import {matchLogoFootprints} from './matching.js?v=dual-tag-store-levels-20261206';
import {plannedLogoGroups,facadeGroupsOverlap} from '../tenant-facade-plan.js';
import {resolveLogoLevels} from './levels.js?v=storey-height-20261206';
import {resolveTopLogoPlacement} from '../store-levels.js?v=storey-height-20261206';
import {paintImageFacade} from './facade.js?v=roof-facade-color-20261206';
import {registerWikidataFacade,registerRegistryFacade,hasLocalFacadePng} from '../../../maps/map-facade-textures.js?v=startup-direct-20261207';
import {resolveMappedLogoDomain,resolveMappedLogoDisplay,resolveMappedLogoEmission,resolveMappedLogoPlacement,resolveMappedFacadeLines,registryLogoChoice,registryLogoTargets} from '../../../maps/logo-registry-source.js?v=emission-settings-20261208';
import {imageFacadeMode} from '../brand-facade.js?v=roof-facade-color-20261206';
import {isIgnoredWikidataLogo} from './wikidata-logo-ignore.js';
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase()
 .replace(/[\s\u2010-\u2015\u2212\uff0d-]/g,'');
const nameKeys=['brand:ja','brand','brand:en','name:ja','name','name:en'];
export function identifyLogoBrand(tags={},element=null){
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
export function paintLogoBuilding(quad,mesh,polygon,stores,tags,height,inferredLevels,texturedFaces,ownerKey,occupied=[],entranceEdgeIndex=null,blockedWalls=null,logoWallIndices=null,paintedGroups=null,facadeAssessment=null,enabledGenericLogos=null,remoteOnlyId=null,coveredRegistryDomains=null,tenantPlan=null,diagnose=null){
 let count=0;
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
  const spans=placement?resolveTopLogoPlacement(eligible,tags,height,inferredLevels,brand.id,placement):resolveLogoLevels(eligible,tags,height,inferredLevels,brand.id);
  const {legacy,shared}=plannedLogoGroups(eligible,brand.id,placement,tenantPlan,spans);
  const ground=legacy.find(span=>Math.abs(span.bottom)<1e-8);
  const groups=[...contiguousLogoGroups(legacy).map(group=>({...group,groundGlassTop:!placement&&group.bottom<1e-8&&ground?ground.top:null})),...shared];
  for(const group of groups){
   if(occupied.some(other=>facadeGroupsOverlap(group,other))){diagnose?.({stage:'occupied',brand:brand.id,tenant:group.tenantKey,bottom:group.bottom,top:group.top});continue;}
   const {groundGlassTop,tenantWallSpans}=group;
   const report=diagnose?data=>diagnose({...data,brand:brand.id,tenant:group.tenantKey,bottom:group.bottom,top:group.top}):null;
   if(paint(quad,mesh,polygon,{bottom:group.bottom,top:group.top,texturedFaces,ownerKey,
    groundGlassTop,entranceEdgeIndex,blockedWalls,logoWallIndices,facadeAssessment,tenantWallSpans,diagnose:report})){
    occupied.push(group);count++;
    // Report only successfully generated image facades, never speculative
    // occupancy or groups rejected by the painter / floor conflict check.
    paintedGroups?.push({bottom:group.bottom,top:group.top,groundGlassTop,...(tenantWallSpans?{tenantWallSpans}:{})});
   }
  }
 }
 return count;
}
