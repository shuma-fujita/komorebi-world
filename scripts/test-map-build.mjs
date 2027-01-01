import assert from 'node:assert/strict';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';

// Use the exact independent Engine revision in CI, without fetching runtime
// CDN URLs or rewriting production source. Unexpected remote imports fail.
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/';
registerHooks({resolve(specifier,context,next){
 if(specifier.startsWith(prefix)){
  return next(pathToFileURL(join(process.cwd(),'.engine-ci',specifier.slice(prefix.length))).href,context);
 }
 return next(specifier,context);
}});
// Neighbor coverage is the union of wall rays, even when the midpoint is open.
{
 const {blockedBuildingWalls}=await import('../komorebi3d/maps/entrance-wall-selection.js');
 const p=[[0,0],[20,0],[20,10],[0,10]];
 const rect=(a,b)=>[[a,-1],[b,-1],[b,-4],[a,-4]];
 if(!blockedBuildingWalls(p,[rect(0,9),rect(13,19)]).has(0))throw Error('Neighbor gap must not expose a mostly blocked wall');
 if(blockedBuildingWalls(p,[rect(8,12)]).has(0))throw Error('Minor obstruction must not hide a whole wall');
 if(blockedBuildingWalls(p,[rect(0,7),rect(2,8)]).has(0))throw Error('Overlapping neighbors must not double count coverage');
 if(!blockedBuildingWalls(p,[rect(0,10)]).has(0))throw Error('Half coverage must hide a wall');
}


// A named building and the same named, footprint-owned branded POI form one
// building business. Other POIs keep their tenant-window placement, and no
// different-name tenant is promoted to a building identity.
{
 const {isBuildingLogoOwner,hasOwnBuildingLogo,buildingLogoSignLayout}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const {describeRemoteLogoCandidate}=await import('../komorebi3d/maps/map-builder.js');
 const tags={building:'retail',name:'架空百貨店'};
 const owner={key:'node/10',sameBuilding:false,facility:true,name:'架空百貨店',brand:{id:'wikidata:Q3088746',wikidataId:'Q3088746'},level:null};
 const tenant={key:'node/11',sameBuilding:false,facility:true,name:'別の店舗',brand:{id:'wikidata:Q654321',wikidataId:'Q654321'},level:'2'};
 const stores=[owner,tenant];
 assert(isBuildingLogoOwner(owner,'way/3',tags));
 assert(hasOwnBuildingLogo(stores,'way/3',tags));
 assert(!isBuildingLogoOwner(tenant,'way/3',tags));
 assert(!hasOwnBuildingLogo([owner],'way/3',{name:'別建物'}));
 assert(!hasOwnBuildingLogo([owner],'way/3',{}));
 assert(!hasOwnBuildingLogo([{...owner,sameBuilding:true}],'way/3',tags));
 assert(hasOwnBuildingLogo([{...owner,key:'way/3',sameBuilding:true}],'way/3',{}));
 const polygon=[[0,0],[20,0],[20,10],[0,10]];
 const layout=buildingLogoSignLayout(stores,'way/3',tags,18,null,polygon);
 assert(layout?.get(owner.key)?.some(r=>r.anchor==='left-center'),'owner gets building sign');
 assert(layout?.get(tenant.key)?.some(r=>r.frame===true),'different tenant gets framed window');
 const candidate=describeRemoteLogoCandidate(stores,tags,18,null,'way/3',0,0,null);
 assert(candidate?.ids.includes('Q3088746'),'owner logo without level is requested');
 const unmatched=describeRemoteLogoCandidate([owner],{name:'別建物'},18,null,'way/3',0,0,null);
 assert(!unmatched?.ids.includes('Q3088746'),'unmatched names do not create building signs');
 console.log('Named building and footprint-owned brand logo contract PASS');
}
