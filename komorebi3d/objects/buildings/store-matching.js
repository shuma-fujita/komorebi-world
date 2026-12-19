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
// Check every edge interval, including excursions across concave boundaries.
export function polygonInFootprint(polygon,footprint){
 if(polygon.length<3||footprint.length<3||!polygon.every(p=>inside(p,footprint)))return false;
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],dx=b[0]-a[0],dz=b[1]-a[1];
  const cuts=[0,1],length=dx*dx+dz*dz;
  if(!length)continue;
  for(let j=0;j<footprint.length;j++){
   const c=footprint[j],d=footprint[(j+1)%footprint.length],ex=d[0]-c[0],ez=d[1]-c[1],cx=c[0]-a[0],cz=c[1]-a[1],det=dx*ez-dz*ex;
   if(Math.abs(det)>1e-10){
    const t=(cx*ez-cz*ex)/det,u=(cx*dz-cz*dx)/det;
    if(t>0&&t<1&&u>=0&&u<=1)cuts.push(t);
   }else if(Math.abs(cx*dz-cz*dx)<1e-7){
    for(const p of [c,d]){
     const t=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/length;
     if(t>0&&t<1)cuts.push(t);
    }
   }
  }
  cuts.sort((a,b)=>a-b);
  for(let j=1;j<cuts.length;j++){
   const t=(cuts[j-1]+cuts[j])/2;
   if(!inside([a[0]+t*dx,a[1]+t*dz],footprint))return false;
  }
 }
 return true;
}
// Integrate overlapping vertical intervals between all vertex and edge-crossing x coordinates.
export function polygonOverlapRatio(a,b){
 if(!a||!b||a.length<3||b.length<3)return 0;
 const area=Math.abs(a.reduce((s,p,i)=>{const q=a[(i+1)%a.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
 if(!(area>1e-7))return 0;
 const edges=p=>p.map((v,i)=>[v,p[(i+1)%p.length]]);
 const ea=edges(a),eb=edges(b);
 const lo=Math.max(Math.min(...a.map(p=>p[0])),Math.min(...b.map(p=>p[0]))),hi=Math.min(Math.max(...a.map(p=>p[0])),Math.max(...b.map(p=>p[0])));
 if(hi<=lo)return 0;
 const cuts=[lo,hi,...[...a,...b].map(p=>p[0]).filter(x=>x>lo&&x<hi)];
 for(const [p,q] of ea)for(const [r,s] of eb){
  const dx=q[0]-p[0],dy=q[1]-p[1],ex=s[0]-r[0],ey=s[1]-r[1],det=dx*ey-dy*ex;
  if(!det)continue;
  const t=((r[0]-p[0])*ey-(r[1]-p[1])*ex)/det,u=((r[0]-p[0])*dy-(r[1]-p[1])*dx)/det;
  const x=p[0]+t*dx;if(t>0&&t<1&&u>0&&u<1&&x>lo&&x<hi)cuts.push(x);
 }
 cuts.sort((a,b)=>a-b);
 const intervals=(es,x)=>es.filter(([p,q])=>(p[0]>x)!==(q[0]>x)).map(([p,q])=>p[1]+(x-p[0])*(q[1]-p[1])/(q[0]-p[0])).sort((a,b)=>a-b);
 let overlap=0;
 for(let i=1;i<cuts.length;i++){
  const w=cuts[i]-cuts[i-1];if(w<=0)continue;
  const x=(cuts[i]+cuts[i-1])/2,aa=intervals(ea,x),bb=intervals(eb,x);
  for(let j=0;j+1<aa.length;j+=2)for(let k=0;k+1<bb.length;k+=2)overlap+=w*Math.max(0,Math.min(aa[j+1],bb[k+1])-Math.max(aa[j],bb[k]));
 }
 return Math.min(1,overlap/area);
}
export function wayCandidates(polygon,cells,wide=[],grid=25){
 const xs=polygon.map(p=>p[0]),zs=polygon.map(p=>p[1]);
 const x0=Math.floor(Math.min(...xs)/grid),x1=Math.floor(Math.max(...xs)/grid),z0=Math.floor(Math.min(...zs)/grid),z1=Math.floor(Math.max(...zs)/grid);
 const result=new Set(wide);
 if(![x0,x1,z0,z1].every(Number.isSafeInteger))return [];
 if((x1-x0+1)*(z1-z0+1)>4096){for(const list of cells.values())for(const b of list)result.add(b);}
 else for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)for(const b of cells.get(x+','+z)||[])result.add(b);
 return result;
}
export function selectWayOwner(polygon,buildings,ownId){
 if(!polygon?.length)return null;
 const xs=polygon.map(p=>p[0]),zs=polygon.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
 let owner=null,best=0,smallest=Infinity;
 for(const b of buildings){
  if((b.osmId??b.id)===ownId||!b.points)continue;
  const [a,c,d,e]=b.bounds||[b.minX??Math.min(...b.points.map(p=>p[0])),b.maxX??Math.max(...b.points.map(p=>p[0])),b.minZ??Math.min(...b.points.map(p=>p[1])),b.maxZ??Math.max(...b.points.map(p=>p[1]))];
  if(c<=minX||a>=maxX||e<=minZ||d>=maxZ)continue;
  const ratio=polygonOverlapRatio(polygon,b.points);
  if(ratio<.5-1e-9)continue;
  const area=b.area??Math.abs(b.points.reduce((s,p,i)=>{const q=b.points[(i+1)%b.points.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
  if(!owner||ratio>best+1e-9||(Math.abs(ratio-best)<=1e-9&&area<smallest)){owner=b;best=ratio;smallest=area;}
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
  const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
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
 const buildingById=new Map(buildings.map(b=>[b.id,b])),owners=new WeakMap();
 function locate(element){
  if(owners.has(element))return owners.get(element);
  const result=locateUncached(element);owners.set(element,result);return result;
 }
 function locateUncached(element){
  const own=element.type==='way'?buildingById.get(element.id):null;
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
   return owner?{id:owner.id,sameBuilding:false}:own?{id:own.id,sameBuilding:true}:null;
  }
  if(!own&&(!point||Math.abs(point[0])>halfSize||Math.abs(point[1])>halfSize))return null;
  const local=own?[]:cells.get(cellKey(...point))||[];
  const nearby=own?[]:wide.length?[...local,...wide].sort((a,b)=>a.order-b.order):local;
  let owner=own||null;
  if(!own)for(const b of nearby){
   if(point[0]<b.minX||point[0]>b.maxX||point[1]<b.minZ||point[1]>b.maxZ)continue;
   if(inside(point,b.points)&&(!owner||b.area<owner.area))owner=b;
  }
  if(!owner&&tolerance>0){
   const near=nearby.filter(b=>point[0]>=b.minX-tolerance&&point[0]<=b.maxX+tolerance&&point[1]>=b.minZ-tolerance&&point[1]<=b.maxZ+tolerance&&outsideDistance(point,b.points)<=tolerance);
   if(near.length===1)owner=near[0];
  }
  return owner?{id:owner.id,sameBuilding:Boolean(own)}:null;
 }
 const context={elements,halfSize,locate};
 if(contexts.has(project))contexts.set(project,context);return context;
}
export function matchStoreBuildings(elements,project,halfSize,identifyBrand){
 const {locate}=footprintContext(elements,project,halfSize);
 const matched=new Map(),facilityOwners=new Map();
 for(const element of elements){
  const brand=identifyBrand(element.tags,element);
  const facility=['shop','amenity','tourism','office','leisure','healthcare'].some(k=>element.tags?.[k]);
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
export function collectBuildingTenants(elements,project,halfSize){
 const {locate}=footprintContext(elements,project,halfSize);
 const result=new Map(),seen=new Set();
 for(const element of elements){
  if(!['node','way'].includes(element.type)||!['shop','amenity','tourism','office','leisure','healthcare'].some(k=>element.tags?.[k]))continue;
  const key=element.type+'/'+element.id;
  if(seen.has(key))continue;
  const owner=locate(element);
  if(!owner)continue;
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
  seen.add(key);
  if(!result.has(owner.id))result.set(owner.id,[]);
  result.get(owner.id).push({key,type:element.type,id:element.id,level:element.tags?.level,
   tags:{...element.tags},sameBuilding:owner.sameBuilding,point,polygon});
 }
 return result;
}
