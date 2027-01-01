import {compareTenantLevel} from '../../maps/osm-level-format.js?v=level-format-v1-20261124';
import {isFacility,isRegisteredFacility} from '../../maps/facility-identity.js';
// Shared POI-to-OSM-footprint matcher: smallest containing building wins.
// A POI outside all footprints may match only one unique nearby building.
import {BUILDING_POI_OUTSIDE_TOLERANCE_METRES} from '../../maps/building-poi-match-const.js?v=shared-outside-1m-20261119';
function inside(point,points){
 const [x,z]=point;let result=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const [ax,az]=points[i],[bx,bz]=points[j];
  const cross=(x-ax)*(bz-az)-(z-az)*(bx-ax);
  if(Math.abs(cross)<1e-7&&x>=Math.min(ax,bx)-1e-7&&x<=Math.max(ax,bx)+1e-7&&z>=Math.min(az,bz)-1e-7&&z<=Math.max(az,bz)+1e-7)return true;
  if((az>z)!==(bz>z)&&x<(bx-ax)*(z-az)/(bz-az)+ax)result=!result;
 }
 return result;
}
// A way belongs to the smallest other building containing any of its vertices.
export function wayCandidates(polygon,cells,wide=[],grid=25){
 const result=new Set(wide);
 for(const [x,z] of polygon){
  if(!Number.isFinite(x)||!Number.isFinite(z))continue;
  for(const b of cells.get(Math.floor(x/grid)+','+Math.floor(z/grid))||[])result.add(b);
 }
 return result;
}
export function selectWayOwner(polygon,buildings,ownId){
 if(!polygon?.length)return null;
 let owner=null,smallest=Infinity;
 for(const b of buildings){
  if((b.osmId??b.id)===ownId||!b.points||b.points.length<3)continue;
  const [minX,maxX,minZ,maxZ]=b.bounds||[b.minX??-Infinity,b.maxX??Infinity,b.minZ??-Infinity,b.maxZ??Infinity];
  if(!polygon.some(p=>p[0]>=minX-1e-7&&p[0]<=maxX+1e-7&&p[1]>=minZ-1e-7&&p[1]<=maxZ+1e-7&&inside(p,b.points)))continue;
  const area=b.area??Math.abs(b.points.reduce((s,p,i)=>{const q=b.points[(i+1)%b.points.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
  if(!owner||area<smallest){owner=b;smallest=area;}
 }
 return owner;
}
function outsideDistance(point,poly){
 let closest=Infinity;
 for(let i=0;i<poly.length;i++){
  const a=poly[i],b=poly[(i+1)%poly.length],dx=b[0]-a[0],dz=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dz)/(dx*dx+dz*dz||1)));
  closest=Math.min(closest,Math.hypot(point[0]-a[0]-dx*t,point[1]-a[1]-dz*t));
 }
 return closest;
}
// A projection function belongs to one synchronous map preparation. Weak keys
// avoid retaining tiles after their build is discarded. Brand decisions remain
// live and independent; only geometry/ownership is reused.
const contexts=new WeakMap(),GRID=25;
export function withStoreFootprintReuse(project,work){
 contexts.set(project,null);
 try{return work();}finally{contexts.delete(project);}
}
const cellKey=(x,z)=>Math.floor(x/GRID)+','+Math.floor(z/GRID);
function footprintContext(elements,project,halfSize){
 const cached=contexts.get(project);
 if(cached?.elements===elements&&cached.halfSize===halfSize)return cached;
 const buildings=[],cells=new Map(),wide=[];
 const tolerance=BUILDING_POI_OUTSIDE_TOLERANCE_METRES;
 for(const element of elements){
  if(element.type!=='way'||!element.tags?.building||element.tags.building==='no'||!Array.isArray(element.geometry)||element.geometry.length<4)continue;
  const points=element.geometry.map(project);
  if(Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])>.5)continue;
  points.pop();if(points.length<3)continue;
  let twice=0;for(let i=0,j=points.length-1;i<points.length;j=i++)twice+=points[j][0]*points[i][1]-points[i][0]*points[j][1];
  const area=Math.abs(twice)/2;if(area<3||area>35000)continue;
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(const [x,z] of points){
   minX=Math.min(minX,x);maxX=Math.max(maxX,x);
   minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  }
  if(minX>halfSize||maxX< -halfSize||minZ>halfSize||maxZ< -halfSize)continue;
  const building={id:element.id,points,area,minX,maxX,minZ,maxZ,order:buildings.length};
  buildings.push(building);
  // Insert expanded bounds in source order, preserving equal-area tie order
  // and every possible candidate inside the existing outside tolerance.
  const x0=Math.floor((minX-tolerance)/GRID),x1=Math.floor((maxX+tolerance)/GRID);
  const z0=Math.floor((minZ-tolerance)/GRID),z1=Math.floor((maxZ+tolerance)/GRID);
  if(![x0,x1,z0,z1].every(Number.isSafeInteger)||(x1-x0+1)*(z1-z0+1)>4096){wide.push(building);continue;}
  for(let x=x0;x<=x1;x++)
   for(let z=z0;z<=z1;z++){
    const key=x+','+z,list=cells.get(key);
    if(list)list.push(building);else cells.set(key,[building]);
   }
 }
 const buildingById=new Map(),owners=new WeakMap();
 for(const b of buildings)buildingById.set(b.id,b);
 function locate(element){
  if(owners.has(element))return owners.get(element);
  const result=locateUncached(element);owners.set(element,result);return result;
 }
 function locateUncached(element){
  const own=element.type==='way'?buildingById.get(element.id):null;
  if(own)return {id:own.id,sameBuilding:true};
  // OSM shops may be mapped as an area (way), not only as a node.
  // Reuse the same smallest-containing-footprint ownership policy.
  let point=null;
  if(element.type==='node'&&Number.isFinite(element.lat)&&Number.isFinite(element.lon))
   point=project(element);
  else if(element.type==='way'&&Array.isArray(element.geometry)&&element.geometry.length>=4){
   const polygon=element.geometry.map(project);
   if(!polygon.every(p=>p.every(Number.isFinite))||Math.hypot(polygon[0][0]-polygon.at(-1)[0],polygon[0][1]-polygon.at(-1)[1])>.5)return null;
   polygon.pop();
   const owner=selectWayOwner(polygon,wayCandidates(polygon,cells,wide),element.id);
   return owner?{id:owner.id,sameBuilding:false}:null;
  }
  if(!own&&(!point||Math.abs(point[0])>halfSize||Math.abs(point[1])>halfSize))return null;
  const local=own?[]:cells.get(cellKey(...point))||[];
  const nearby=own?[]:wide.length?[...local,...wide].sort((a,b)=>a.order-b.order):local;
  let owner=own||null,outsideFootprint=false;
  if(!own)for(const b of nearby){
   if(point[0]<b.minX||point[0]>b.maxX||point[1]<b.minZ||point[1]>b.maxZ)continue;
   if(inside(point,b.points)&&(!owner||b.area<owner.area))owner=b;
  }
  if(!owner&&tolerance>0){
   const near=nearby.filter(b=>point[0]>=b.minX-tolerance&&point[0]<=b.maxX+tolerance&&point[1]>=b.minZ-tolerance&&point[1]<=b.maxZ+tolerance&&outsideDistance(point,b.points)<=tolerance);
   if(near.length===1){owner=near[0];outsideFootprint=true;}
  }
  return owner?{id:owner.id,sameBuilding:Boolean(own),outsideFootprint}:null;
 }
 const context={elements,halfSize,locate};
 if(contexts.has(project))contexts.set(project,context);return context;
}
export function matchStoreBuildings(elements,project,halfSize,identifyBrand){
 const {locate}=footprintContext(elements,project,halfSize);
 const matched=new Map(),facilityOwners=new Map();
 for(const element of elements){
  const brand=identifyBrand(element.tags,element);
  const facility=isFacility(element.tags);
  if(!brand&&!facility)continue;
  const owner=locate(element);
  if(!owner)continue;
  if(!facilityOwners.has(owner.id))facilityOwners.set(owner.id,new Set());
  facilityOwners.get(owner.id).add(element.type+'/'+element.id);
  if(!brand)continue;
  if(!matched.has(owner.id))matched.set(owner.id,[]);
  matched.get(owner.id).push({key:element.type+'/'+element.id,brand,sameBuilding:owner.sameBuilding,facility:facility,level:element.tags?.level,wikidata:element.tags?.['brand:wikidata'],
   name:String(element.tags?.['name:ja']||element.tags?.name||element.tags?.['brand:ja']||element.tags?.brand||'').trim()});
 }
 for(const [id,stores] of matched)for(const store of stores)store.hasOtherFacilities=facilityOwners.get(id).size>1;
 return matched;
}

// Tenant layout input is independent of logo availability. Keep the original
 // OSM identity and level, and use the same ownership policy as storefronts.
// Convert already assigned original records without searching for owners.
export function assignedBuildingTenant(element,project,{sameBuilding=false,outsideFootprint=false}={}){
 const key=element.type+'/'+element.id;
  let point=null,polygon=null;
  if(element.type==='node'){
   const p=project(element);
   if(p.every(Number.isFinite))point=p;
  }else{
   const geometry=element.geometry||[];
   if(geometry.length>=4&&geometry.every(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))){
    const points=geometry.map(project);
    if(points.every(p=>p.every(Number.isFinite))&&Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])<=.5){
     points.pop();
     const area=Math.abs(points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p[0]*q[1]-q[0]*p[1];},0))/2;
     if(area>1e-7)polygon=points;
    }
   }
  }

 return {key,type:element.type,id:element.id,level:element.tags?.level,
  tags:{...element.tags},sameBuilding,version:element.version??null,outsideFootprint:Boolean(outsideFootprint),point,polygon};
}

export function collectBuildingTenants(elements,project,halfSize,{rootKeys}={}){
 const {locate}=footprintContext(elements,project,halfSize);
 const result=new Map(),seen=new Set();
 for(const element of elements){
  if(!['node','way'].includes(element.type)||(!isFacility(element.tags)&&!element.komorebiDraft))continue;
  const key=element.type+'/'+element.id;
  if(seen.has(key))continue;
  const owner=locate(element);
  if(!owner)continue;
  seen.add(key);
  if(rootKeys&&!rootKeys.has('way/'+owner.id))continue;
  if(!result.has(owner.id))result.set(owner.id,[]);
  result.get(owner.id).push(assignedBuildingTenant(element,project,owner));
 }
 return result;
}

// Reuse the same per-preparation ownership cache as logo and facade matching.
export function collectWayOwners(elements,project,halfSize){
 const {locate}=footprintContext(elements,project,halfSize),result=new Map();
 for(const e of elements){
  if(e.type!=='way'||!isFacility(e.tags))continue;
  const owner=locate(e);
  result.set(e.id,owner?owner.id:null);
 }
 return result;
}

// Registered directory and editor use the same source ownership as facade generation.
export function registeredBuildingTenants(elements,project,halfSize,buildingId){
 return (collectBuildingTenants(elements.filter(e=>!e.komorebiDraft||isRegisteredFacility(e)),project,halfSize).get(buildingId)||[]);
}
// Both directory display and offline editing packaging consume this list.
function directoryEntries(tenants,buildingId){
 return tenants.filter(t=>!t.sameBuilding).flatMap(t=>{
  const name=String(t.tags['name:ja']||t.tags.name||'').trim();
  if(!name)return [];
  const base={osmType:t.type,osmId:t.id,osmVersion:t.version,name,tags:t.tags};
  if(t.type==='node'&&t.point)return [{...base,kind:'poi',x:t.point[0],z:t.point[1],y:.9,...(t.outsideFootprint?{outsideFootprint:true}:{})}];
  if(t.type==='way'&&t.polygon)return [{...base,kind:'tenant-way',polygon:t.polygon,ownerBuildingId:buildingId}];
  return [];
 }).sort(compareTenantLevel);
}

export function buildingTenantDirectory(elements,project,halfSize,buildingId){
 return directoryEntries(registeredBuildingTenants(elements,project,halfSize,buildingId),buildingId);
}

// Offline packaging uses the same directory membership, not a second
// geometric ownership algorithm. The caller supplies the normal map chart.
export function buildingEditingOwnership(elements,project,halfSize,{includeMetadata=false,rootKeys}={}){
 const registered=elements.filter(e=>!e.komorebiDraft||isRegisteredFacility(e));
 const tenants=collectBuildingTenants(registered,project,halfSize,{rootKeys});
 const result=new Map();
 for(const e of registered){
  if(e.type!=='way'||!e.tags?.building||e.tags.building==='no')continue;
  if(rootKeys&&!rootKeys.has('way/'+e.id))continue;
  const assigned=tenants.get(e.id)||[];
  const directory=directoryEntries(assigned,e.id);
  const byKey=new Map(assigned.map(t=>[t.key,t]));
  result.set('way/'+e.id,directory.map(t=>{
   const key=t.osmType+'/'+t.osmId;
   return includeMetadata?{key,outsideFootprint:byKey.get(key).outsideFootprint}:key;
  }));
 }
 return result;
}
