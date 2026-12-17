// Shared entrance-side selector for all OSM storefronts.
// Exclude obstructed/non-road faces first, then choose the middle of the
// longest contiguous (cyclic) run of eligible footprint edges.
const ROAD_REACH_M=35;
const NEAR_BUILDING_M=4;

function intersect(a,b,c,d){
 const ux=b[0]-a[0],uz=b[1]-a[1],vx=d[0]-c[0],vz=d[1]-c[1];
 const denom=ux*vz-uz*vx;
 if(Math.abs(denom)<1e-9)return false;
 const wx=c[0]-a[0],wz=c[1]-a[1];
 const t=(wx*vz-wz*vx)/denom,u=(wx*uz-wz*ux)/denom;
 return t>1e-6&&t<1-1e-6&&u>=0&&u<=1;
}
function crossesFootprint(a,b,footprints){
 for(const polygon of footprints){
  for(let i=0;i<polygon.length;i++)
   if(intersect(a,b,polygon[i],polygon[(i+1)%polygon.length]))return true;
 }
 return false;
}
// Estimate curb contact from the same widths used for rendered road strips.
const WALL_CONTACT_M=2, WALK_ROAD_CONTACT_M=2;
// The widest rendered walking strip (pedestrian street) is 6m.
const MAX_WALK_CHAIN_GAP_M=WALL_CONTACT_M+6+WALK_ROAD_CONTACT_M;
function vehicleRoadPriority(hits){
 const walks=hits.filter(hit=>hit.pedestrian&&hit.gap<=WALL_CONTACT_M);
 let priority=0;
 for(const road of hits){
  if(road.pedestrian)continue;
  // A nearer walking strip must meet the vehicle strip locally. A road
  // somewhere else in the 35m search radius is not a connection.
  const viaWalk=walks.some(walk=>walk.forward<road.forward-1e-7&&
   Math.hypot(walk.point[0]-road.point[0],walk.point[1]-road.point[1])<=
    walk.halfWidth+road.halfWidth+WALK_ROAD_CONTACT_M);
  if(road.gap<=WALL_CONTACT_M&&!viaWalk)return 2;
  if(viaWalk)priority=1;
 }
 return priority;
}
function roadFacing(edge,roads,priorityFootprints=null){
 let closest=null;
 const hits=[];
 for(const [a,b,style] of roads){
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((edge.mid[0]-a[0])*dx+(edge.mid[1]-a[1])*dz)/(dx*dx+dz*dz||1)));
  const p=[a[0]+dx*t,a[1]+dz*t];
  const vx=p[0]-edge.mid[0],vz=p[1]-edge.mid[1];
  const forward=vx*edge.normal[0]+vz*edge.normal[1];
  const lateral=Math.abs(vx*edge.normal[1]-vz*edge.normal[0]);
  if(forward<=.01||forward>ROAD_REACH_M||lateral>edge.len/2+3)continue;
  const distance=Math.hypot(vx,vz);
  if(!closest||distance<closest.distance)closest={point:p,distance};
  // Untyped legacy callers and logo selection retain original behavior.
  if(priorityFootprints&&style&&Number.isFinite(style.width)&&style.width>0&&
   typeof style.pedestrian==='boolean'){
   const halfWidth=style.width/2;
   const gap=Math.max(0,Math.hypot(forward,Math.max(0,lateral-edge.len/2))-halfWidth);
   if(gap<=(style.pedestrian?WALL_CONTACT_M:MAX_WALK_CHAIN_GAP_M)&&
    !crossesFootprint(edge.mid,p,priorityFootprints))
    hits.push({point:p,forward,halfWidth,gap,pedestrian:style.pedestrian,highway:style.highway});
  }
 }
 if(closest&&priorityFootprints){
  closest.priority=vehicleRoadPriority(hits);
  // Entrance-only overrides: a nearby pedestrian street or major road.
  // Hits already satisfy the outward-facing and obstruction checks.
  if(hits.some(hit=>hit.highway==='pedestrian'&&hit.gap<=WALL_CONTACT_M))
   closest.entrancePriority=5;
  else if(hits.some(hit=>['primary','secondary','tertiary','trunk'].includes(hit.highway)&&hit.gap<=4.5))
   closest.entrancePriority=4;
 }
 return closest;
}
// An ordered run is contiguous along the building outline, not spatially
// nearest edges. The wrap-around case (last edge followed by first) is valid.
export function middleEntranceEdge(eligibleEdges,edgeCount){
 if(!Number.isInteger(edgeCount)||edgeCount<=0||!eligibleEdges?.length)return -1;
 const eligible=new Set(eligibleEdges.map(edge=>edge.i));
 if(eligible.size===edgeCount){
  const ordered=eligibleEdges.slice().sort((a,b)=>a.i-b.i);
  return centralEdge(ordered).i;
 }
 const starts=eligibleEdges.filter(edge=>!eligible.has((edge.i+edgeCount-1)%edgeCount));
 let best=null;
 for(const first of starts){
  const run=[];
  for(let index=first.i;eligible.has(index);index=(index+1)%edgeCount){
   const edge=eligibleEdges.find(e=>e.i===index);
   if(!edge||run.length>=edgeCount)break;
   run.push(edge);
  }
  const width=run.reduce((sum,e)=>sum+e.len,0);
  if(!best||run.length>best.run.length||
   run.length===best.run.length&&width>best.width+1e-8||
   run.length===best.run.length&&Math.abs(width-best.width)<=1e-8&&first.i<best.start){
   best={run,width,start:first.i};
  }
 }
 return best?centralEdge(best.run).i:-1;
}
function centralEdge(run){
 const n=run.length;
 if(n%2)return run[(n-1)/2];
 const a=run[n/2-1],b=run[n/2];
 return a.len>=b.len?a:b;
}
// Shared adjacent-building occlusion for any storefront surface, even short edges.
// Merge the projections of neighboring footprint edges inside the outward
// 3m wall strip. The union measures covered wall length, not building count.
// Clip in wall-local coordinates to avoid missing a neighbor beside the midpoint.
const BLOCKED_WALL_FRACTION=.5;
function wallCoverage(a,b,otherBuildings,outward){
 const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
 if(len<1e-7)return 0;
 const tx=dx/len,tz=dz/len,nx=outward*tz,nz=-outward*tx;
 const intervals=[];
 const project=p=>{const x=p[0]-a[0],z=p[1]-a[1];return [x*tx+z*tz,x*nx+z*nz];};
 for(const footprint of otherBuildings){
  if(!Array.isArray(footprint)||footprint.length<3)continue;
  const q=footprint.map(project);
  for(let i=0;i<q.length;i++){
   const [u,v]=q[i],[w,y]=q[(i+1)%q.length];
   // Clip each boundary segment to the open outward strip. Its projected
   // interval is exactly the set of wall rays crossing that boundary.
   const dv=y-v;
   let lo=0,hi=1;
   if(Math.abs(dv)<1e-9){if(v<=1e-7||v>=NEAR_BUILDING_M-1e-7)continue;}
   else{
    const t0=(1e-7-v)/dv,t1=(NEAR_BUILDING_M-1e-7-v)/dv;
    lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));
    if(hi<=lo)continue;
   }
   const x0=u+(w-u)*lo,x1=u+(w-u)*hi;
   const left=Math.max(0,Math.min(x0,x1)),right=Math.min(len,Math.max(x0,x1));
   if(right>left)intervals.push([left,right]);
  }
 }
 intervals.sort((a,b)=>a[0]-b[0]);
 let total=0,right=0;
 for(const [a,b] of intervals){if(b<=right)continue;total+=b-Math.max(a,right);right=b;}
 return total/len;
}
export function blockedBuildingWalls(polygon,otherBuildings=[]){
 const blocked=new Set();
 if(!Array.isArray(polygon)||polygon.length<3)return blocked;
 const area=polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-b[0]*a[1];},0);
 const outward=area>=0?1:-1;
 polygon.forEach((a,i)=>{
  if(wallCoverage(a,polygon[(i+1)%polygon.length],otherBuildings,outward)>=BLOCKED_WALL_FRACTION-1e-9)blocked.add(i);
 });
 return blocked;
}
// Ground facade continuity only: suppress a short isolated face between
// two physically blocked faces. Read the original set, never cascade.
export function groundFacadeBlockedWalls(polygon,blockedWalls,doorWidth=4){
 const result=new Set(blockedWalls??[]);
 if(!blockedWalls?.size||!Array.isArray(polygon))return result;
 const n=polygon.length;
 for(let i=0;i<n;i++){
  if(blockedWalls.has(i)||!blockedWalls.has((i+n-1)%n)||!blockedWalls.has((i+1)%n))continue;
  const a=polygon[i],b=polygon[(i+1)%n];
  if(Math.hypot(b[0]-a[0],b[1]-a[1])<doorWidth-1e-7)result.add(i);
 }
 return result;
}
// Shared facade-side candidate assessment for doors and upper-floor logos.
// The width threshold is a consumer choice: 4m for doors, 1.2m for logos.
// Road visibility and physical neighbor obstruction are evaluated once here.
export function eligibleFacadeWalls(polygon,roads=[],otherBuildings=[],minWidth=0,blockedWalls=null,preferVehicle=false){
 if(!Array.isArray(polygon)||polygon.length<3)return [];
 const area=polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-b[0]*a[1];},0);
 const outward=area>=0?1:-1;
 const occluded=blockedWalls instanceof Set?blockedWalls:blockedBuildingWalls(polygon,otherBuildings);
 return polygon.map((a,i)=>{
  const b=polygon[(i+1)%polygon.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  const edge={i,len,mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],
   normal:len?[outward*dz/len,-outward*dx/len]:[0,0]};
  const blocked=occluded.has(i);
  const road=len>0?roadFacing(edge,roads,preferVehicle&&!blocked?otherBuildings:null):null;
  const roadBlocked=!!road&&crossesFootprint(edge.mid,road.point,otherBuildings);
  return {...edge,blocked,road,roadBlocked,roadEligible:!!road&&!roadBlocked&&!blocked};
 }).filter(edge=>edge.len>=minWidth-1e-7&&!edge.blocked);
}

// Base ranking: direct vehicle road > connected walking strip >
// original road-facing candidates > accessible walls. Ties retain the
// longest contiguous run and middle-edge selection.
// Common road score: direct vehicle > connected sidewalk > visible road > other.
export function facadeRoadRank(edge){
 return !edge||edge.blocked?0:edge.road?.priority?edge.road.priority+1:edge.roadEligible?1:0;
}
export function assessFacadeWalls(polygon,roads=[],otherBuildings=[],blockedWalls=null){
 return eligibleFacadeWalls(polygon,roads,otherBuildings,0,blockedWalls,true);
}
export function selectEntranceWall(polygon,roads=[],otherBuildings=[],doorWidth=4,blockedWalls=null,assessment=null){
 const structure=assessment??assessFacadeWalls(polygon,roads,otherBuildings,blockedWalls);
 const candidates=structure.filter(edge=>edge.len>=doorWidth-1e-7);
 const rank=edge=>edge.road?.entrancePriority??facadeRoadRank(edge);
 const priority=candidates.reduce((best,edge)=>Math.max(best,rank(edge)),0);
 const best=candidates.filter(edge=>rank(edge)===priority);
 // A visible lower-ranked middle wall can bridge two equally preferred
 // ends of one continuous frontage, but cannot extend it at either end.
 const keep=new Set(best.map(edge=>edge.i));
 if(priority>1){
  for(const run of frontageGroups(structure,polygon?.length||0)){
   const anchors=run.map((edge,i)=>keep.has(edge.i)?i:-1).filter(i=>i>=0);
   for(let j=1;j<anchors.length;j++){
    const middle=run.slice(anchors[j-1]+1,anchors[j]);
    if(middle.every(edge=>edge.roadEligible&&edge.len>=doorWidth-1e-7))
     for(const edge of middle)keep.add(edge.i);
   }
  }
 }
 return middleEntranceEdge(candidates.filter(edge=>keep.has(edge.i)),polygon?.length||0);
}

// A sign belongs to a continuous street-facing frontage, not to each
// individual OSM edge or an arbitrary compass direction. Consecutive curved
// edges form one frontage; a sharp building corner starts another one.
// Representative faces with the same outward direction are deduplicated below.
const FRONTAGE_CORNER_COS=Math.cos(70*Math.PI/180);
const SHORT_CONNECTOR_M=1;
const MAX_CONNECTOR_RUN_M=2;
const CONNECTOR_SAME_SIDE_COS=Math.cos(35*Math.PI/180);
function frontageGroups(edges,edgeCount){
 if(!edges.length||!Number.isInteger(edgeCount)||edgeCount<3)return [];
 const byIndex=new Map(edges.map(edge=>[edge.i,edge]));
 const next=i=>(i+1)%edgeCount,prev=i=>(i+edgeCount-1)%edgeCount;
 const forcedJoin=new Set(),forcedBreak=new Set();
 // Tiny OSM jogs can point almost sideways despite connecting two walls
 // facing the same direction. Compare the walls on BOTH sides of the jog.
 // A chamfer at a real corner must never merge perpendicular storefronts.
 for(const first of edges){
  if(first.len>=SHORT_CONNECTOR_M)continue;
  const before=byIndex.get(prev(first.i));
  if(!before||before.len<SHORT_CONNECTOR_M)continue;
  const run=[];let index=first.i,after=null;
  for(let n=0;n<edgeCount;n++,index=next(index)){
   const edge=byIndex.get(index);
   if(!edge)break;
   if(edge.len>=SHORT_CONNECTOR_M){after=edge;break;}
   run.push(edge);
  }
  if(!after||!run.length)continue;
  const span=run.reduce((sum,edge)=>sum+edge.len,0);
  if(span>MAX_CONNECTOR_RUN_M)continue;
  const alignment=before.normal[0]*after.normal[0]+before.normal[1]*after.normal[1];
  if(alignment>CONNECTOR_SAME_SIDE_COS){
   forcedJoin.add(before.i);
   for(const edge of run)forcedJoin.add(edge.i);
  }else if(alignment<=FRONTAGE_CORNER_COS){
   forcedBreak.add(run.at(-1).i);
  }
 }
 const joined=(i,j)=>{
  const a=byIndex.get(i),b=byIndex.get(j);
  if(!a||!b||forcedBreak.has(i))return false;
  return forcedJoin.has(i)||
   a.normal[0]*b.normal[0]+a.normal[1]*b.normal[1]>FRONTAGE_CORNER_COS;
 };
 const starts=edges.filter(edge=>!joined(prev(edge.i),edge.i));
 // A completely smooth closed outline is one continuous frontage.
 if(!starts.length)starts.push(edges.reduce((a,b)=>a.i<b.i?a:b));
 const visited=new Set(),groups=[];
 for(const start of starts){
  if(visited.has(start.i))continue;
  const run=[];
  for(let i=start.i;!visited.has(i);i=next(i)){
   const edge=byIndex.get(i);
   if(!edge)break;
   run.push(edge);visited.add(i);
   if(!joined(i,next(i)))break;
  }
  if(run.length)groups.push(run);
 }
 return groups;
}
function frontageRepresentative(drawable){
 // Count walls large enough to carry a readable sign, not tiny OSM
 // subdivisions. Pick the middle face (longer middle on even counts),
 // rather than the midpoint in metres dominated by one oversized wall.
 const comfortable=Math.min(3,Math.max(...drawable.map(edge=>edge.len)));
 return centralEdge(drawable.filter(edge=>edge.len>=comfortable-1e-8)).i;
}
// One logo per outward direction, independent of building size and road distance.
const SAME_DIRECTION_COS=Math.cos(25*Math.PI/180);
function uniqueLogoDirections(frontages){
 const kept=[];
 const ranked=frontages.slice().sort((a,b)=>b.len-a.len||a.i-b.i);
 for(const candidate of ranked)
  if(!kept.some(other=>candidate.normal[0]*other.normal[0]+candidate.normal[1]*other.normal[1]>=SAME_DIRECTION_COS))
   kept.push(candidate);
 return kept.map(wall=>wall.i).sort((a,b)=>a-b);
}
// Keep the central sign on a continuous curved corner. Otherwise retain
// distinct directions until the building-wide comparison.
function frontageRepresentatives(drawable,closed=false){
 const primary=drawable.find(edge=>edge.i===frontageRepresentative(drawable));
 if(closed)return [primary];
 const comfortable=Math.min(3,Math.max(...drawable.map(edge=>edge.len)));
 const wide=drawable.filter(edge=>edge.len>=comfortable-1e-8);
 const index=wide.indexOf(primary),before=wide[index-1],after=wide[index+1];
 const dot=(a,b)=>a.normal[0]*b.normal[0]+a.normal[1]*b.normal[1];
 const cross=(a,b)=>a.normal[0]*b.normal[1]-a.normal[1]*b.normal[0];
 const same=(a,b)=>dot(a,b)>=SAME_DIRECTION_COS;
 const corner=before&&after&&!same(before,primary)&&!same(primary,after)&&
  cross(before,primary)*cross(primary,after)>0&&
  dot(before,primary)>FRONTAGE_CORNER_COS&&dot(primary,after)>FRONTAGE_CORNER_COS;
 if(corner)return [primary];
 const kept=[primary];
 for(const candidate of wide.slice().sort((a,b)=>b.len-a.len||a.i-b.i))
  if(!kept.some(other=>same(other,candidate)))kept.push(candidate);
 return kept;
}
export function selectLogoWalls(polygon,roads=[],otherBuildings=[],blockedWalls=null,assessment=null){
 // Recognize whole contiguous frontages BEFORE asking whether each tiny OSM
 // wall individually faces the road. Otherwise a short / oblique middle wall
 // creates two separate signs on the sides of one continuous storefront.
 // Unblocked walls too short for a logo still bridge the visual frontage.
 const structure=assessment??assessFacadeWalls(polygon,roads,otherBuildings,blockedWalls);
 const groups=frontageGroups(structure,polygon?.length||0);
 // A road is not required for a logo, but a facade facing a road through
 // another building is not an exposed sign face.
 const candidates=groups.flatMap(run=>{
  const drawable=run.filter(edge=>edge.len>=1.2&&!edge.roadBlocked);
  if(!drawable.length)return [];
  return frontageRepresentatives(drawable,run.length===polygon.length);
 });
 return uniqueLogoDirections(candidates);
}


// Four building-relative directions, independent of street frontage and
// ground-level obstruction. Upper signs must not inherit door-level blocking.
// Length-weighted fourth angular harmonic identifies orthogonal facade axes.
export function selectFourDirectionLogoWalls(polygon,assessment=null,widths=null){
 if(!Array.isArray(polygon)||polygon.length<3||!polygon.every(p=>p?.length===2&&p.every(Number.isFinite)))return [];
 const area=polygon.reduce((s,a,i)=>{const b=polygon[(i+1)%polygon.length];return s+a[0]*b[1]-b[0]*a[1];},0);
 if(Math.abs(area)<1e-8)return [];
 const sign=Math.sign(area),edges=[];
 let c=0,s=0,total=0;
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  if(len<1e-7)continue;
  const angle=Math.atan2(-sign*dx,sign*dz);
  edges.push({i,len,angle});
  c+=len*Math.cos(4*angle);s+=len*Math.sin(4*angle);total+=len;
 }
 if(!edges.length)return [];
 const longest=edges.slice().sort((a,b)=>b.len-a.len||a.i-b.i)[0];
 const axis=Math.hypot(c,s)>total*.15?Math.atan2(s,c)/4:longest.angle;
 const ranks=new Map((assessment??[]).map(e=>[e.i,facadeRoadRank(e)]));
 const groups=[[],[],[],[]];
 const available=widths?edges.filter(edge=>widths.has(edge.i)).map(edge=>({...edge,len:widths.get(edge.i)})):edges;
 const maxWidth=Math.max(0,...available.map(edge=>edge.len));
 for(const edge of available){
  if(edge.len<Math.max(1.2,maxWidth*.12))continue;
  const delta=edge.angle-axis,step=Math.round(delta/(Math.PI/2));
  if(Math.abs(delta-step*Math.PI/2)>Math.PI/6+1e-8)continue;
  groups[(step%4+4)%4].push(edge);
 }
 return groups.filter(g=>g.length).map(g=>g.sort((a,b)=>
  Math.abs(b.len-a.len)>1e-7?b.len-a.len:(ranks.get(b.i)??0)-(ranks.get(a.i)??0)||a.i-b.i)[0].i).sort((a,b)=>a-b);
}

// Reuse the building's road/obstruction assessment and entrance ranking, but
// substitute the actual available tenant width. Internal edges never enter.
export function selectTenantEntranceWall(polygon,walls,blockedWalls=null,assessment=null,doorWidth=4){
 const structure=assessment??assessFacadeWalls(polygon,[],[],blockedWalls);
 const byIndex=new Map();
 for(const wall of walls){
  if(blockedWalls?.has(wall.i))continue;
  const old=byIndex.get(wall.i);
  if(!old||wall.length>old.length)byIndex.set(wall.i,wall);
 }
 const scoped=structure.filter(edge=>byIndex.has(edge.i)).map(edge=>({...edge,len:byIndex.get(edge.i).length}));
 return byIndex.get(selectEntranceWall(polygon,[],[],doorWidth,blockedWalls,scoped))??null;
}

// The same frontage selector, with the actual owned interval widths and
// original normals/road assessment. Keep one segment per original edge.
export function selectTenantLogoWalls(polygon,walls,blockedWalls=null,assessment=null,mode='upper'){
 const byIndex=new Map();
 for(const wall of walls){
  const previous=byIndex.get(wall.i);
  if(!previous||wall.length>previous.length||wall.length===previous.length&&wall.start<previous.start)byIndex.set(wall.i,wall);
 }
 const widths=new Map([...byIndex].map(([i,w])=>[i,w.length]));
 const structure=assessment??assessFacadeWalls(polygon,[],[],blockedWalls);
 const scoped=structure.filter(edge=>byIndex.has(edge.i)&&!blockedWalls?.has(edge.i)).map(edge=>({...edge,len:widths.get(edge.i)}));
 const indices=mode==='fourDirections'?selectFourDirectionLogoWalls(polygon,assessment,widths):selectLogoWalls(polygon,[],[],blockedWalls,scoped);
 return indices.map(i=>byIndex.get(i)).filter(Boolean);
}
