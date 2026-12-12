// OSM surface shapes and simplified water excavation. Keep source geometry intact; clipping is
// rendering-only. No engine dependencies, water-width inference or tree meshes.
// Physical ground coincides with the object placement datum. Overlay heights
// below are rendering offsets, not terrain elevation or collision heights.
export const LAND_Y=0;
export const WATER_DEPTH_M=1;
export const WATER_Y=LAND_Y-WATER_DEPTH_M;
export const BANK_COLOR=0x9b886e;
export const TERRAIN_STYLES=Object.freeze({
 grass:Object.freeze({color:0xa4bd80,y:LAND_Y+.04}),
 farmland:Object.freeze({color:0xb5b27c,y:LAND_Y+.08}),
 forest:Object.freeze({color:0x63865c,y:LAND_Y+.12}),
 sand:Object.freeze({color:0xd9c7a0,y:LAND_Y+.16}),
 water:Object.freeze({color:0x6caccb,y:WATER_Y})
});
export function terrainKind(tags={}){
 if(tags.area==='no')return null;
 if(tags.natural==='water'||tags.waterway==='riverbank')return 'water';
 if(['sand','beach'].includes(tags.natural))return 'sand';
 if(tags.natural==='wood'||tags.landuse==='forest')return 'forest';
 if(tags.landuse==='farmland')return 'farmland';
 if(tags.natural==='grassland'||tags.landuse==='grass')return 'grass';
 return null;
}
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
function projectRing(raw,xy){
 if(!Array.isArray(raw)||raw.length<4||raw.some(p=>!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon)))return null;
 const points=raw.map(xy);
 if(points.some(p=>!p.every(Number.isFinite))||!same(points[0],points.at(-1)))return null;
 const ring=points.filter((p,i)=>i===0||!same(p,points[i-1]));
 ring.pop();
 return ring.length>=3?ring:null;
}
export function terrainPolygons(element,xy){
 if(!terrainKind(element.tags))return [];
 const records=element.type==='way'?[{outer:element.geometry,inners:[]}]:
  element.type==='relation'&&element.tags?.type==='multipolygon'&&Array.isArray(element.polygons)?element.polygons:[];
 const result=[];
 for(const record of records){
  const outer=projectRing(record?.outer,xy);
  if(!outer||!Array.isArray(record.inners))continue;
  const holes=record.inners.map(r=>projectRing(r,xy));
  if(holes.some(r=>!r))continue; // Never silently fill a malformed hole.
  result.push({outer,holes});
 }
 return result;
}
// A shared scan arrangement: each polygon is filled by even-odd parity,
// then polygon intervals are unioned (not XORed). Split bands at edge
// crossings so interval ordering cannot change inside a trapezoid.
const EPS=1e-8;
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const xAt=(e,z)=>e.lo[0]+(e.hi[0]-e.lo[0])*(z-e.lo[1])/(e.hi[1]-e.lo[1]);
const vertical=x=>({lo:[x,0],hi:[x,1]});
function uniqueLevels(values){
 const sorted=[...values].sort((a,b)=>a-b),out=[];
 for(const v of sorted)if(!out.length||v-out.at(-1)>EPS)out.push(v);
 return out;
}
function bounds({outer}){
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(const [x,z] of outer){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);}
 return {minX,maxX,minZ,maxZ};
}
const overlaps=(a,b)=>a.minX<=b.maxX&&a.maxX>=b.minX&&a.minZ<=b.maxZ&&a.maxZ>=b.minZ;
function unionIntervals(intervals,z){
 intervals.sort((a,b)=>xAt(a[0],z)-xAt(b[0],z));
 const out=[];
 for(const [l,r] of intervals){
  const last=out.at(-1);
  if(last&&xAt(l,z)<=xAt(last[1],z)+EPS){
   if(xAt(r,z)>xAt(last[1],z))last[1]=r;
  }else out.push([l,r]);
 }
 return out;
}
function subtractIntervals(base,cut,z){
 const out=[];
 for(const [l,r] of base){
  let left=l;
  for(const [a,b] of cut){
   if(xAt(b,z)<=xAt(left,z)+EPS)continue;
   if(xAt(a,z)>=xAt(r,z)-EPS)break;
   if(xAt(a,z)>xAt(left,z)+EPS)out.push([left,a]);
   if(xAt(b,z)>xAt(left,z))left=b;
   if(xAt(left,z)>=xAt(r,z)-EPS)break;
  }
  if(xAt(r,z)>xAt(left,z)+EPS)out.push([left,r]);
 }
 return out;
}
function* scanBands(subject,water,half){
 if(!Number.isFinite(half)||half<=0)return;
 const edges=[],levels=[-half,half],left=vertical(-half),right=vertical(half);
 const tileBounds={minX:-half,maxX:half,minZ:-half,maxZ:half};
 const groups=[...(subject||[]).map(p=>({p,water:false})),...water.map(p=>({p,water:true}))];
 for(const [id,{p,water:isWater}] of groups.entries()){
  if(!overlaps(bounds(p),tileBounds))continue;
  for(const ring of [p.outer,...p.holes])for(let i=0;i<ring.length;i++){
   const a=ring[i],b=ring[(i+1)%ring.length];
   if(a[1]>-half&&a[1]<half)levels.push(a[1]);
   if(a[1]===b[1])continue;
   const [lo,hi]=a[1]<b[1]?[a,b]:[b,a];
   if(hi[1]<=-half||lo[1]>=half)continue;
   const edge={lo,hi,id,isWater};
   edges.push(edge);
   // Tile edge crossings are also events; clipped interval ends stay linear.
   for(const x of [-half,half]){
    if((lo[0]<x&&hi[0]>x)||(lo[0]>x&&hi[0]<x)){
     const z=lo[1]+(hi[1]-lo[1])*(x-lo[0])/(hi[0]-lo[0]);
     if(z>-half&&z<half)levels.push(z);
    }
   }
  }
 }
 const zs=uniqueLevels(levels);
 edges.sort((a,b)=>a.lo[1]-b.lo[1]);
 let cursor=0,active=[];
 for(let i=1;i<zs.length;i++){
  const low=zs[i-1],high=zs[i],mid=(low+high)/2;
  active=active.filter(e=>e.hi[1]>mid);
  while(cursor<edges.length&&edges[cursor].lo[1]<mid){
   const e=edges[cursor++];if(e.hi[1]>mid)active.push(e);
  }
  const events=[low,high];
  for(let a=0;a<active.length;a++)for(let b=a+1;b<active.length;b++){
   const d0=xAt(active[a],low)-xAt(active[b],low),d1=xAt(active[a],high)-xAt(active[b],high);
   if((d0>EPS&&d1<-EPS)||(d0<-EPS&&d1>EPS))events.push(low+(high-low)*d0/(d0-d1));
  }
  const sub=uniqueLevels(events);
  for(let k=1;k<sub.length;k++){
   const bottom=sub[k-1],top=sub[k],z=(bottom+top)/2;
   const byId=new Map();
   for(const e of active){if(!byId.has(e.id))byId.set(e.id,[]);byId.get(e.id).push(e);}
   const wet=[],dry=[];
   for(const group of byId.values()){
    group.sort((a,b)=>xAt(a,z)-xAt(b,z));
    if(group.length%2)continue; // Malformed ring is not a valid fill.
    const target=group[0].isWater?wet:dry;
    for(let j=0;j<group.length;j+=2){
     let l=group[j],r=group[j+1];
     if(xAt(l,z)<-half)l=left;
     if(xAt(r,z)>half)r=right;
     if(xAt(r,z)>xAt(l,z)+EPS)target.push([l,r]);
    }
   }
   const waterIntervals=unionIntervals(wet,z);
   const landIntervals=subtractIntervals(subject===null?[[left,right]]:unionIntervals(dry,z),waterIntervals,z);
   yield {low:bottom,high:top,wet:waterIntervals,dry:landIntervals};
  }
 }
}
function* cellTriangles(intervals,low,high){
 for(const [l,r] of intervals){
  const cell=[[xAt(l,low),low],[xAt(r,low),low],[xAt(r,high),high],[xAt(l,high),high]];
  for(let k=1;k+1<cell.length;k++){
   const a=cell[0],b=cell[k],c=cell[k+1],area=cross(a,b,c);
   if(Math.abs(area)<=1e-9)continue;
   yield area>0?[a,c,b]:[a,b,c]; // Upward Y normal.
  }
 }
}
export function* terrainTriangles(polygon,half,water=[]){
 const box=bounds(polygon);
 for(const band of scanBands([polygon],water.filter(p=>overlaps(bounds(p),box)),half))
  yield* cellTriangles(band.dry,band.low,band.high);
}
export function collectWaterPolygons(elements,xy){
 return elements.flatMap(e=>terrainKind(e.tags)==='water'?terrainPolygons(e,xy):[]);
}
// Walls follow the boundary of the UNION only. Side walls follow the two
// interval ends; horizontal walls are the symmetric difference across bands.
export function* excavationParts(water,half){
 let previous=[];
 for(const {low,high,wet,dry} of scanBands(null,water,half)){
  yield {land:[...cellTriangles(dry,low,high)],water:[...cellTriangles(wet,low,high)]};
  for(const [l,r] of wet){
   if(xAt(l,(low+high)/2)>-half+EPS)yield {bank:[[xAt(l,low),low],[xAt(l,high),high]]};
   if(xAt(r,(low+high)/2)<half-EPS)yield {bank:[[xAt(r,high),high],[xAt(r,low),low]]};
  }
  if(low>-half+EPS&&low<half-EPS){
   // Evaluate both bands on the same seam, converting their ends to constants.
   const at=intervals=>unionIntervals(intervals.map(([l,r])=>[vertical(xAt(l,low)),vertical(xAt(r,low))]),low);
   const before=at(previous),after=at(wet);
   for(const [l,r] of subtractIntervals(after,before,low))
    yield {bank:[[xAt(r,low),low],[xAt(l,low),low]]};
   for(const [l,r] of subtractIntervals(before,after,low))
    yield {bank:[[xAt(l,low),low],[xAt(r,low),low]]};
  }
  previous=wet;
 }
}
function paintTriangles(mesh,triangles,y,color,tri){
 for(const triangle of triangles){
  const [a,b,c]=triangle.map(([x,z])=>[x,y,z]);
  tri(mesh,a,b,c,color);
 }
}
export function paintExcavation(mesh,water,half,tri,quad,groundColor,waterMesh=mesh){
 for(const part of excavationParts(water,half)){
  if(part.bank){
   const [[ax,az],[bx,bz]]=part.bank;
   if(Math.hypot(bx-ax,bz-az)<=EPS)continue;
   quad(waterMesh,[ax,WATER_Y,az],[ax,LAND_Y,az],[bx,LAND_Y,bz],[bx,WATER_Y,bz],BANK_COLOR);
  }else{
   paintTriangles(mesh,part.land,LAND_Y,groundColor,tri);
   paintTriangles(waterMesh,part.water,WATER_Y,TERRAIN_STYLES.water.color,tri);
  }
 }
}
export function paintTerrain(mesh,element,xy,half,tri,water=[]){
 const kind=terrainKind(element.tags);
 if(!kind||kind==='water')return; // Water is painted once in the ground batch.
 const {color,y}=TERRAIN_STYLES[kind];
 for(const polygon of terrainPolygons(element,xy))
  paintTriangles(mesh,terrainTriangles(polygon,half,water),y,color,tri);
}
