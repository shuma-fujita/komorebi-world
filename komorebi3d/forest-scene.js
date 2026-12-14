import {GROUND_SURFACE_RENDER} from './ground-surface.js';
// Static forest geometry extracted from the original dev scene. Actor and visibility policy belong to Play.
import {FOREST_TREE_POSITIONS} from './objects/forest/layout.js';
export {FOREST_TREE_POSITIONS};
export function createForestScene(createMeshGeometry){
 const CAFE_X=-25,CAFE_Z=-20,BUILDING_HEIGHT_SCALE=.90;
const parts=[];function part(name,offset=[0,0,0],render={}){const m={p:[],n:[],c:[]};parts.push({name,m,offset,render});return m}function rgb(c){return[(c>>16&255)/255,(c>>8&255)/255,(c&255)/255]}function tri(m,a,b,c,col){const u=b.map((v,i)=>v-a[i]),v=c.map((w,i)=>w-a[i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n)||1;for(const p of [a,b,c]){m.p.push(...p);m.n.push(...n.map(v=>v/l));m.c.push(...rgb(col))}}function quad(m,a,b,c,d,col){tri(m,a,b,c,col);tri(m,a,c,d,col)}function cube(m,x,y,z,w,h,d,col){const l=x-w/2,r=x+w/2,f=z+d/2,b=z-d/2,t=y+h;quad(m,[l,y,f],[r,y,f],[r,t,f],[l,t,f],col);quad(m,[r,y,b],[l,y,b],[l,t,b],[r,t,b],col);quad(m,[l,y,b],[l,y,f],[l,t,f],[l,t,b],col);quad(m,[r,y,f],[r,y,b],[r,t,b],[r,t,f],col);quad(m,[l,t,f],[r,t,f],[r,t,b],[l,t,b],col);quad(m,[l,y,b],[r,y,b],[r,y,f],[l,y,f],col)}function ellipsoid(m,x,y,z,rx,ry,rz,col,lat=10,lon=14){const p=(a,b)=>[x+rx*Math.sin(a)*Math.cos(b),y+ry*Math.cos(a),z+rz*Math.sin(a)*Math.sin(b)];for(let i=0;i<lat;i++)for(let j=0;j<lon;j++){const a=p(i*Math.PI/lat,j*2*Math.PI/lon),b=p((i+1)*Math.PI/lat,j*2*Math.PI/lon),c=p(i*Math.PI/lat,(j+1)*2*Math.PI/lon),d=p((i+1)*Math.PI/lat,(j+1)*2*Math.PI/lon);tri(m,a,c,b,col);tri(m,c,d,b,col)}}function sphere(m,x,y,z,r,col){ellipsoid(m,x,y,z,r,r,r,col)}function slab(m,a,b,c,d,t,col){const down=p=>[p[0],p[1]-t,p[2]];quad(m,a,b,c,d,col);quad(m,down(d),down(c),down(b),down(a),0x49352e);for(const [u,v] of [[a,b],[b,c],[c,d],[d,a]])quad(m,u,v,down(v),down(u),0x49352e)}
const floor=part('ground',undefined,GROUND_SURFACE_RENDER);quad(floor,[-50,0,-50],[-50,0,50],[50,0,50],[50,0,-50],0x9fce8d);const tree=part('tree',[-18,0,-40]);cube(tree,0,0,0,.8,4.4,.8,0x97714d);for(const p of [[0,5,0,1.8],[-1,4.5,0,1.4],[1,4.5,0,1.4],[0,6,0,1.4]])sphere(tree,...p,0x78bb7c);

 // Tree v1/v2/v3 compare along the northern edge; v2 also occupies v1's former spot.
 // Original Tree v1 mesh geometry stays unchanged.
 function treeBranch(m,a,b,r0,r1,color,sides=7){
  const d=b.map((x,i)=>x-a[i]),len=Math.hypot(...d)||1,axis=d.map(x=>x/len),ref=Math.abs(axis[1])>.85?[1,0,0]:[0,1,0];
  const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  let u=cross(axis,ref),ul=Math.hypot(...u)||1;u=u.map(x=>x/ul);const v=cross(axis,u);
  const ring=(p,r,i)=>p.map((x,k)=>x+r*(u[k]*Math.cos(i*2*Math.PI/sides)+v[k]*Math.sin(i*2*Math.PI/sides)));
  for(let i=0;i<sides;i++)quad(m,ring(a,r0,i),ring(a,r0,i+1),ring(b,r1,i+1),ring(b,r1,i),color);
 }
 const treeLeaf=(m,p,color)=>ellipsoid(m,...p,color,6,8);
 const treeV2=part('tree-v2',[-5,0,-40]),v2Bark=0x88664a;
 treeBranch(treeV2,[0,0,0],[0,2.8,0],.58,.45,v2Bark);
 treeBranch(treeV2,[0,2.8,0],[.1,5.8,0],.45,.22,v2Bark);
 const v2Tips=[[-1.85,5.15,-.35],[1.95,5.2,.3],[-1.15,6.55,.9],[1.3,6.5,-.8],[.15,7.2,.15]];
 v2Tips.forEach((p,i)=>treeBranch(treeV2,[0,3+i*.49,0],p,.23,.08,v2Bark,6));
 const v2Crowns=[
 [-1.8,5.25,-.35,1.32,1.5,1.25],[-.95,6.25,.95,1.3,1.5,1.2],[1.95,5.3,.35,1.3,1.5,1.3],
 [1.2,6.35,-.75,1.42,1.5,1.35],[.1,7.05,.12,1.38,1.42,1.38],[-.65,5.75,-1,1.2,1.3,1.1],
 [.75,5.95,1.2,1.15,1.35,1.1],[-1.2,5.1,1.05,1.15,1.25,1.1],[1.2,5.05,-1.15,1.15,1.25,1.1]];
 const v2Greens=[0x609a5e,0x6dad65,0x76b978,0x57965b];
 v2Crowns.forEach((p,i)=>treeLeaf(treeV2,p,v2Greens[i%v2Greens.length]));
 const treeV3=part('tree-v3',[10,0,-40]),v3Bark=0x73523b;
 treeBranch(treeV3,[0,0,0],[.12,3.8,0],.95,.67,v3Bark,9);
 treeBranch(treeV3,[.12,3.8,0],[0,6.8,.15],.67,.28,v3Bark,9);
 const v3Tips=[[-2.8,5.8,-.6],[2.9,5.8,.5],[-2.15,7.65,1.45],[2.2,7.5,-1.55],[.2,8.8,.15],[.25,6.9,2.7],[-.5,6.7,-2.5]];
 v3Tips.forEach((p,i)=>treeBranch(treeV3,[.08,3.4+i*.31,0],p,.36,.1,v3Bark,7));
 const v3Crowns=[
 [-2.9,6,-.65,1.6,1.7,1.6],[2.9,5.95,.55,1.75,1.8,1.65],[-2.2,7.5,1.4,1.7,1.8,1.55],
 [2.15,7.35,-1.5,1.7,1.85,1.55],[.2,8.65,.1,1.75,1.95,1.7],[.3,6.9,2.65,1.55,1.65,1.55],
 [-.6,6.65,-2.5,1.6,1.65,1.55],[-1.4,8.6,-.2,1.65,1.7,1.6],[1.6,8.55,.2,1.6,1.75,1.6],
 [-3.1,5.8,1.25,1.35,1.45,1.4],[3.1,5.75,-1.2,1.3,1.5,1.35],[-1.15,7.55,-1.8,1.65,1.7,1.6],
 [1.15,7.7,1.75,1.65,1.7,1.6],[0,9.2,-.65,1.5,1.55,1.45],[-.1,6.15,.1,1.75,1.6,1.75]];
 const v3Greens=[0x3e8243,0x4e9351,0x599f59,0x6ba761,0x478c4b];
 v3Crowns.forEach((p,i)=>treeLeaf(treeV3,p,v3Greens[i%v3Greens.length]));

const origin=[4.5,0,-4.5],base=part('foundation',origin),walls=part('walls',origin),frontWall=part('front-wall',origin),siding=part('siding',origin),roof=part('roof',origin),windows=part('windows',origin),door=part('door',origin),porch=part('porch',origin),chimney=part('chimney',origin),floors=part('floorBase',origin),timber=0xb98a5b,dark=0x654832,glass=0x83b8c1,stone=0x96938b;cube(base,0,-.3,0,14,.35,10,stone);cube(floors,0,-.09,0,13.6,.16,9.6,0xa17b53);for(const x of [-3.95,3.95])cube(frontWall,x,0,4.9,6.1,6.2,.2,timber);cube(frontWall,0,2.6,4.9,1.8,3.6,.2,timber);cube(walls,0,0,-4.9,14,6.2,.2,timber);for(const x of [-6.9,6.9])cube(walls,x,0,0,.2,6.2,10,timber);for(let i=0;i<20;i++){const y=.15+i*.3,c=[0xc59a6b,0xb88a59,0xc39868,0xb08252][i%4];cube(siding,0,y,-5.07,14,.245,.04,c);for(const x of [-7.04,7.04])cube(siding,x,y,0,.04,.245,10,c);if(y>=2.6)cube(frontWall,0,y,5.07,14,.245,.04,c);else for(const x of [-3.95,3.95])cube(frontWall,x,y,5.07,6.1,.245,.04,c)}for(const x of [-7,7])for(const z of [-5,5])cube(siding,x,0,z,.24,6.2,.24,dark);slab(roof,[-7.6,6.2,5.6],[0,8.8,5.6],[0,8.8,-5.6],[-7.6,6.2,-5.6],.3,0x795144);slab(roof,[0,8.8,5.6],[7.6,6.2,5.6],[7.6,6.2,-5.6],[0,8.8,-5.6],.3,0x795144);tri(roof,[-7,6.2,5],[7,6.2,5],[0,8.8,5],0x946a46);tri(roof,[7,6.2,-5],[-7,6.2,-5],[0,8.8,-5],0x946a46);for(let i=1;i<9;i++){const t=i/9;for(const s of [-1,1])cube(roof,s*7.6*(1-t),6.2+2.6*t+.015,0,.055,.04,11.2,0x503b35)}function windowFront(x,y,z,w,h){cube(windows,x,y,z,w,h,.08,0x45646a);cube(windows,x,y+.05,z+.065,w-.22,h-.22,.055,glass);for(const xx of [x-w/2,x+w/2])cube(windows,xx,y,z+.14,.16,h+.22,.2,dark);for(const yy of [y,y+h])cube(windows,x,yy,z+.14,w+.22,.16,.2,dark);cube(windows,x,y+h/2,z+.2,w,.09,.1,0xd4a774);cube(windows,x,y,z+.2,.09,h,.1,0xd4a774);cube(windows,x,y-.14,z+.2,w+.4,.12,.3,stone)}for(const y of [1.25,4.35])for(const x of [-5.05,-2.6,2.6,5.05])windowFront(x,y,5.18,1.35,1.5);for(const y of [1.25,4.35])for(const x of [-4.5,0,4.5])windowFront(x,y,-5.18,1.6,1.5);// Door stays open: the existing frame remains, the door leaf is omitted.for(const x of [-.95,.95])cube(door,x,0,5.12,.12,2.75,.16,dark);cube(door,0,2.67,5.13,2.12,.16,.16,dark);cube(porch,0,-.14,6.25,4.5,.22,2.5,stone);for(let i=0;i<10;i++)cube(porch,-2+i*.44,.1,6.25,.4,.1,2.25,0xa5794b);for(const x of [-2,2])cube(porch,x,.1,7.32,.19,3.15,.19,dark);cube(porch,0,3.25,6.25,4.7,.23,2.8,0x60463b);cube(porch,0,-.34,7.7,2.4,.22,.65,stone);cube(chimney,4.7,5.4,-2.8,1.4,3.4,1.4,stone);for(let i=0;i<9;i++){const y=5.5+i*.36;cube(chimney,4.7,y,-2.8,1.43,.045,1.43,0x696760);cube(chimney,4.7+(i%2?.28:-.28),y+.1,-2.07,.045,.22,.045,0x77746b)}cube(chimney,4.7,8.8,-2.8,1.7,.22,1.7,0x655f59);
// Walkable two-storey interior, separate meshes so both renderers can hide upper levels.
const secondFloor=part('interior-upper-floor',origin);
cube(secondFloor,0,3.28,0,13.55,.16,9.55,0xc99a67);
const staircase=part('interior-stairs',origin);
for(let i=0;i<17;i++){const z=3.95-i*.45;cube(staircase,4.85, i*.197,z,2.05,.195,.46, i%2?0xb98a58:0xc69a67);}
for(const x of [3.72,5.98])cube(staircase,x,.2,.45,.13,3.5,.13,0x6e4d35);
const furniture=part('interior-furniture',origin);
cube(furniture,-3.9,0,-1.8,2.7,.55,1.1,0x8c6247);
cube(furniture,-3.9,.55,-1.8,2.7,.3,1.1,0xd9b89a);
cube(furniture,-3.9,.55,-2.3,2.7,1,.25,0x94674d);
cube(furniture,-1.15,0,-2.1,1.5,.8,.85,0xb68a5b);
cube(furniture,-4.5,0,-4.25,3.1,.85,1.35,0x8a6545);
cube(furniture,-4.5,.85,-4.25,3.1,.12,1.35,0xe8d6b1);
cube(furniture,1.4,0,-4.15,2.3,.85,1.3,0xa67b4f);
cube(furniture,1.4,.85,-4.15,2.3,.1,1.3,0xe4d0a6);
const bedroom=part('interior-bedroom',origin);
cube(bedroom,-3.8,3.44,-2.1,3.5,.45,4.25,0x8d644c);
cube(bedroom,-3.8,3.9,-2.1,3.15,.35,3.85,0xf2e6d1);
cube(bedroom,-3.8,4.25,-3.25,2.65,.18,1.05,0xf8f4e7);
cube(bedroom,-3.8,4.25,-.8,3.0,.11,2.25,0xb6c6a1);
cube(bedroom,-1.1,3.44,-3.3,.95,.65,.95,0x9e744f);
cube(bedroom,1.35,3.44,-2.1,2.1,.85,.8,0xa47a54);
cube(bedroom,1.35,4.29,-2.1,2.1,.09,.8,0xe0bd8b);
const upperRug=part('interior-bedroom-rug',origin);
cube(upperRug,-.3,3.45,1.5,3.4,.025,2.1,0xb9a7a1);
// Komorebi Forest Cafe v1: shared Renderer A/B 3D geometry at provisional coordinates.
const cafeOrigin=[CAFE_X,0,CAFE_Z];
const cafeFoundation=part('cafe-foundation',cafeOrigin);
const cafeFloor=part('cafe-floor',cafeOrigin);
const cafeSideWalls=part('cafe-side-walls',cafeOrigin);
const cafeBackWall=part('cafe-back-wall',cafeOrigin);
const cafeFrontWall=part('cafe-front-wall',cafeOrigin);
const cafeSideWindows=part('cafe-side-windows',cafeOrigin);
const cafeBackWindows=part('cafe-back-windows',cafeOrigin);
const cafeFrontGlass=part('cafe-front-glass',cafeOrigin);
const cafeFrontTrim=part('cafe-front-trim',cafeOrigin);
const cafeRoof=part('cafe-roof',cafeOrigin);
const cafeDeck=part('cafe-deck',cafeOrigin);
const cafeFurniture=part('cafe-furniture',cafeOrigin);
const cafeCounter=part('cafe-counter',cafeOrigin);
const cafeEquipment=part('cafe-equipment',cafeOrigin);
const cafeSigns=part('cafe-sign',cafeOrigin);
const woodLight=0xd2aa78,woodDeep=0x80563a,woodMedium=0xac7b50;
const cafeGlass=0x91c9d0,frameWood=0x76533c;
cube(cafeFoundation,0,-.14,0,14,.14,10,0xb6aea0);
cube(cafeFloor,0,0,0,13.8,.13,9.8,0xbf945f);
for(let i=0;i<21;i++)cube(cafeFloor,-6.55+i*.66,.13,0,.035,.012,9.76,0xa67d54);
// Wide glass spans between floor-level timber sills and overhead wooden beams.
for(const x of [-6.96,6.96]){
 cube(cafeSideWalls,x,0,0,.19,1.05,10,woodLight);
 cube(cafeSideWalls,x,2.98,0,.19,.7,10,woodLight);
 for(const z of [-3.75,-1.25,1.25,3.75]){
  cube(cafeSideWindows,x,1.05,z,.075,1.93,2.37,cafeGlass);
  cube(cafeSideWalls,x,1.02,z-1.23,.25,2.01,.15,frameWood);
 }
 for(const z of [-5,0,5])cube(cafeSideWalls,x,0,z,.26,3.68,.27,frameWood);
}
cube(cafeBackWall,0,0,-4.96,14,.98,.18,woodLight);
cube(cafeBackWall,0,3.03,-4.96,14,.65,.18,woodLight);
for(const x of [-5.25,-1.75,1.75,5.25]){
 cube(cafeBackWindows,x,.98,-4.96,3.37,2.05,.09,cafeGlass);
 cube(cafeBackWall,x,1.96,-5.045,.06,2.04,.1,0xcbd6bd);
}
for(const x of [-7,-3.5,0,3.5,7])cube(cafeBackWall,x,0,-4.97,.21,3.68,.25,frameWood);
// Front: two glazed wall sections flanking a genuinely open 3m wide entry.
for(const x of [-4.25,4.25]){
 cube(cafeFrontWall,x,0,4.96,5.5,.98,.2,woodLight);
 cube(cafeFrontWall,x,3.0,4.96,5.5,.68,.2,woodLight);
 cube(cafeFrontGlass,x,.98,4.97,5.18,2.02,.09,cafeGlass);
 cube(cafeFrontTrim,x,1.97,5.08,.08,2.03,.16,0xe3d8b5);
 for(const xx of [x-2.62,x+2.62])cube(cafeFrontTrim,xx,0,5.03,.2,3.67,.25,frameWood);
}
cube(cafeFrontWall,0,2.78,4.95,3,.9,.2,woodLight);
for(const x of [-1.5,1.5])cube(cafeFrontTrim,x,0,5.06,.18,2.9,.3,frameWood);
cube(cafeFrontTrim,0,2.86,5.07,3.25,.16,.3,frameWood);
for(const x of [-7,7])for(const z of [-5,5])cube(cafeSideWalls,x,0,z,.28,3.7,.28,frameWood);
// Gabled roof hidden when indoors; building remains fully visible outside.
slab(cafeRoof,[-7.55,3.69,5.55],[0,5.95,5.55],[0,5.95,-5.55],[-7.55,3.69,-5.55],.24,0x6d5847);
slab(cafeRoof,[0,5.95,5.55],[7.55,3.69,5.55],[7.55,3.69,-5.55],[0,5.95,-5.55],.24,0x6d5847);
tri(cafeRoof,[-7,3.65,5],[7,3.65,5],[0,5.95,5],0xb78355);
tri(cafeRoof,[7,3.65,-5],[-7,3.65,-5],[0,5.95,-5],0xb78355);
cube(cafeRoof,0,5.92,0,.2,.14,11.2,0x453f37);
// Coffee pictogram on a timber sign at the entrance.
cube(cafeSigns,0,3.18,5.22,2.65,.55,.17,0x6a4a37);
cube(cafeSigns,0,3.36,5.33,.73,.035,.025,0xf1e8ca);
cube(cafeSigns,0,3.03,5.34,.62,.06,.035,0xf1e8ca);
cube(cafeSigns,.42,3.12,5.35,.08,.17,.035,0xf1e8ca);
for(const x of [-.2,0,.2])cube(cafeSigns,x,3.45,5.35,.035,.13,.035,0xf1e8ca);
// 10x4m wood deck flush with the interior floor and free central walkway.
cube(cafeDeck,0,0,7,10,.13,4,0xa7774f);
for(let i=0;i<13;i++)cube(cafeDeck,0,.13,5.2+i*.29,9.78,.012,.025,i%2?0x926540:0xbd9160);
for(const x of [-4.95,4.95])cube(cafeDeck,x,0,7,.14,.18,4,0x73543d);
function makeCafeTable(m,x,z,w=1.45,d=1.2){
 cube(m,x,.72,z,w,.12,d,0xb98656);
 for(const dx of [-w*.35,w*.35])for(const dz of [-d*.34,d*.34])
  cube(m,x+dx,.13,z+dz,.11,.59,.11,woodDeep);
}
function makeCafeChair(m,x,z){
 cube(m,x,.39,z,.56,.09,.55,0xa87951);
 for(const dx of [-.22,.22])cube(m,x+dx,.11,z,.075,.28,.08,woodDeep);
 cube(m,x,.45,z+.27,.58,.58,.09,0xa87951);
}
// Four interior tables + window-facing seats.
for(const z of [-1.2,1.8])for(const x of [-3.15,1.75]){
 makeCafeTable(cafeFurniture,x,z);
 makeCafeChair(cafeFurniture,x,z-1.05);
 makeCafeChair(cafeFurniture,x,z+1.05);
}
// Service counter on the right, with open preparation area behind it.
cube(cafeCounter,4.25,0,.5,1.15,1.08,5,woodMedium);
cube(cafeCounter,4.25,1.08,.5,1.32,.12,5.13,0xe2c59b);
cube(cafeCounter,5.8,0,.2,1.35,.85,4.8,0x96704c);
cube(cafeCounter,5.8,.85,.2,1.48,.1,4.9,0xd8b98b);
cube(cafeCounter,-1.65,0,-3.88,7.7,.89,.7,0x9e714b);
cube(cafeCounter,-1.65,.89,-3.88,7.8,.1,.76,0xd0a377);
for(const x of [-4.35,-1.85,.65])makeCafeChair(cafeFurniture,x,-2.85);
cube(cafeCounter,3.83,0,-2.27,1.3,.86,1.25,woodMedium);
cube(cafeEquipment,3.83,.86,-2.27,1.29,.46,1.24,0xa3cbd0);
cube(cafeEquipment,3.83,1.32,-2.27,1.42,.08,1.35,0x66513a);
for(const x of [3.5,3.82,4.12])ellipsoid(cafeEquipment,x,1.0,-2.28,.14,.075,.13,0xe9d6a4);
cube(cafeEquipment,4.0,1.2,2.25,.55,.22,.47,0x4c5450);
cube(cafeEquipment,4.0,1.43,2.25,.45,.13,.38,0xd9cfb3);
cube(cafeEquipment,5.8,.95,.3,.77,.68,.65,0x5c625f);
cube(cafeEquipment,5.8,1.54,.36,.69,.13,.5,0x3a4241);
for(const x of [5.54,6.05])cube(cafeEquipment,x,1.35,.65,.13,.42,.1,0xd1d8cf);
for(const y of [1.7,2.35])cube(cafeEquipment,6.58,y,.4,.42,.095,4.5,0x875d3b);
for(const z of [-1.3,.4,1.8]){cube(cafeEquipment,6.4,1.8,z,.17,.38,.28,0xe9d8b2);cube(cafeEquipment,6.42,2.45,z,.15,.28,.26,0x71966c);}
for(const z of [-1.8,.1,2.0]){cube(cafeEquipment,4.25,2.93,z,.06,.34,.06,0x74604d);ellipsoid(cafeEquipment,4.25,2.61,z,.4,.22,.4,0xe9cb97,6,8);}
for(const x of [-3.8,0,2.5]){cube(cafeEquipment,x,3.25,.2,.055,.25,.055,0x7b6145);ellipsoid(cafeEquipment,x,2.95,.2,.37,.22,.37,0xe9d8b0,6,9);}
// Outdoor tables leave direct open path to the 3m doorway.
for(const x of [-3.1,3.1]){
 makeCafeTable(cafeFurniture,x,7.05,1.4,1.3);
 makeCafeChair(cafeFurniture,x,6.05);
 makeCafeChair(cafeFurniture,x,8.1);
}
// Lightweight forest floor detail: shared meshes for grass, mossy rocks and deadwood.
// Visual-only details stay away from building entrances and the house/cafe passage.
const forestUnderstory=part('forest-understory');
const forestRocks=part('forest-rocks');
const forestDeadwood=part('forest-deadwood');
for(let i=0;i<FOREST_TREE_POSITIONS.length;i++){
 const [tx,tz]=FOREST_TREE_POSITIONS[i];
 // Fern-like crossed leaves around existing trunks, in irregular clusters.
 for(let j=0;j<6;j++){
  const a=(i*2.399+j*1.047),d=1.6+(j%3)*.44;
  const x=tx+Math.cos(a)*d,z=tz+Math.sin(a)*d;
  const h=.26+((i+j)%4)*.075;
  const color=[0x497c44,0x5c9653,0x6da15d,0x376e42][(i+j)%4];
  const axis=Math.cos(a+.45),side=Math.sin(a+.45);
  for(const sign of [-1,1]){
   tri(forestUnderstory,[x-.19*axis,0,z-.19*side],[x+.19*axis,0,z+.19*side],[x+sign*.09*side,h,z-sign*.09*axis],color);
   tri(forestUnderstory,[x+.19*axis,0,z+.19*side],[x-.19*axis,0,z-.19*side],[x+sign*.09*side,h,z-sign*.09*axis],color);
  }
 }
 if(i%2===0){
  const x=tx+3.1,z=tz-2.1;
  ellipsoid(forestRocks,x,0,z,.42+(i%3)*.1,.28+(i%4)*.04,.35,0x858d7b,4,6);
  ellipsoid(forestRocks,x-.10,.21,z-.07,.24,.09,.23,0x67966b,4,6);
 }
 if(i%4===0){
  const x=tx-2.8,z=tz+2.4;
  treeBranch(forestDeadwood,[x,0,z],[x,.45+(i%3)*.08,z],.34,.30,0x735942,6);
  ellipsoid(forestDeadwood,x,.46+(i%3)*.08,z,.32,.045,.32,0xb79d78,4,6);
 }
 if(i%6===0){
  const x=tx+2.3,z=tz+2.9;
  treeBranch(forestDeadwood,[x,.19,z],[x+1.45,.18,z+.38],.20,.14,0x6f573f,6);
 }
}


// v0.4 visual-only wildflower meadow. No changes to Core or collision boundaries.
const meadow=part('meadow');
for(let i=0;i<46;i++){
 const x=-9.1+(i*1.61803398875%1)*17.8;
 const z=1.7+(i*.754877666%1)*7.0;
 if(Math.hypot(x+7,z+5)<2.1||Math.hypot(x-4.5,z-3)<1.3||Math.hypot(x,z-4.5)<1.1)continue;
 const h=.13+(i%4)*.045;
 cube(meadow,x,0,z,.045,h,.045,0x568c53);
 const petals=[0xf5e6b2,0xf0b9a8,0xe8d8f3,0xffffff][i%4];
 sphere(meadow,x,h+.055,z,.095,petals);
 sphere(meadow,x,h+.065,z,.035,0xe4b955);
}
const grass=part('grass-details');
for(let i=0;i<64;i++){
 const x=-9.2+(i*.61803398875%1)*18.4,z=1.4+(i*.41421356237%1)*7.4;
 if(Math.hypot(x-4.5,z-3)<1.25||Math.hypot(x,z-4.5)<1)continue;
 cube(grass,x,0,z,.09,.12+(i%3)*.06,.065,[0x7cb96c,0x83bc70,0x69aa61][i%3]);
}
// Scale only scene objects: ground coordinates and terrain remain exactly unchanged.
// Correct normals where building mesh scaling is nonuniform.
const houseMeshNames=new Set(['foundation','walls','front-wall','siding','roof','windows',
 'door','porch','chimney','floorBase','interior-upper-floor','interior-stairs',
 'interior-furniture','interior-bedroom','interior-bedroom-rug']);
function scalePartMesh(mesh,sx,sy,sz){
 for(let i=0;i<mesh.p.length;i+=3){
  mesh.p[i]*=sx;mesh.p[i+1]*=sy;mesh.p[i+2]*=sz;
  const nx=mesh.n[i]/sx,ny=mesh.n[i+1]/sy,nz=mesh.n[i+2]/sz;
  const length=Math.hypot(nx,ny,nz)||1;
  mesh.n[i]=nx/length;mesh.n[i+1]=ny/length;mesh.n[i+2]=nz/length;
 }
}
for(const piece of parts){
 const n=piece.name;
 const uniform=n==='tree'?1.05:n==='tree-v2'?1.08:n==='tree-v3'?1.10:1;
 const vertical=n.startsWith('cafe-')||houseMeshNames.has(n)?BUILDING_HEIGHT_SCALE:1;
 if(uniform!==1||vertical!==1)scalePartMesh(piece.m,uniform,uniform*vertical,uniform);
}

const objects=parts.filter(p=>p.m.p.length).map((p,i)=>({id:p.name+':'+i,name:p.name,geometry:createMeshGeometry({id:'forest:'+p.name+':'+i,positions:p.m.p,normals:p.m.n,colors:p.m.c,...p.render}),position:p.offset,yaw:0,opacity:1,visible:true}));
const v2=objects.find(o=>o.name==='tree-v2');
objects.push({...v2,id:'tree-v2-original-spot',position:[-7,0,-5]});
for(const [i,[x,z]] of FOREST_TREE_POSITIONS.entries())objects.push({...v2,id:'forest-v2-'+i,position:[x,0,z],yaw:i*2.399963});
return objects;
}
