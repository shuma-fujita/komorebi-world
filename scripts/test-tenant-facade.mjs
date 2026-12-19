import assert from 'node:assert/strict';
import {paintImageFacade,continuousTenantLogoRectangles,suppressDenseLogoWalls} from '../komorebi3d/objects/buildings/brand-facade.js';
const polygon=[[0,0],[20,0],[20,10],[0,10]];
const faces=[],mesh={};
const options={bottom:4,top:8,texture:'test',backgroundColor:0xffffff,logoAspectRatio:2,logoWallIndices:[0],texturedFaces:faces,tenantWallSpans:[{wallIndex:0,start:.4,end:.7}]};
assert.equal(paintImageFacade(()=>{},mesh,polygon,options),true);
assert.equal(faces.length,1);
const face=faces[0];
assert.ok(face.positions.length>0);
for(const values of [face.positions,face.backgroundPositions])for(let i=0;i<values.length;i+=3){
 assert.ok(values[i]>=8-1e-6&&values[i]<=14+1e-6,'horizontal extent');
 assert.ok(Math.abs(values[i+2]+.012)<1e-6,'original wall only');
 assert.ok(values[i+1]>=4&&values[i+1]<=8);
}
const xs=face.positions.filter((_,i)=>i%3===0);
const ys=face.positions.filter((_,i)=>i%3===1);
assert.ok(Math.abs((Math.min(...xs)+Math.max(...xs))/2-11)<1e-6);
assert.ok(Math.abs((Math.max(...xs)-Math.min(...xs))/(Math.max(...ys)-Math.min(...ys))-2)<1e-6);
assert.equal(paintImageFacade(()=>{},mesh,polygon,{...options,tenantWallSpans:[]}),false);
const plain=[];
assert.equal(paintImageFacade(()=>{},mesh,polygon,{...options,texturedFaces:plain,tenantWallSpans:null}),true);
assert.ok(plain[0].backgroundPositions.length>face.backgroundPositions.length);
console.log('Tenant facade segment geometry PASS');

// Compare the actual emitted logo geometry against the original wall selection.
function draw(overrides={}){
 const output=[];
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{...options,tenantWallSpans:null,texturedFaces:output,...overrides}),true);
 return output[0];
}
const allSpans=polygon.map((_,wallIndex)=>({wallIndex,start:0,end:1}));
const all=draw({tenantWallSpans:allSpans,logoWallIndices:null});
assert.deepEqual(all.positions,draw({logoWallIndices:null}).positions);
const removed=draw({tenantWallSpans:[allSpans[1],allSpans[2]],blockedWalls:new Set([1,2])});
assert.equal(removed.positions.length,0);
assert.ok(removed.backgroundPositions.length>0);
const disconnected=draw({tenantWallSpans:[{wallIndex:0,start:0,end:.2},{wallIndex:0,start:.4,end:.7},allSpans[1]]});
const onFirst=[];
for(let i=0;i<disconnected.positions.length;i+=3)if(Math.abs(disconnected.positions[i+2]+.012)<1e-6)onFirst.push(disconnected.positions[i]);
assert.equal(onFirst.length,6);
assert.ok(onFirst.every(x=>x>=8-1e-6&&x<=14+1e-6));
const ground={bottom:0,top:4,groundGlassTop:4,entranceEdgeIndex:1,logoWallIndices:[0,1,2,3]};
assert.ok(draw({...ground,tenantWallSpans:allSpans}).positions.length>0);
const relocated=draw({...ground,tenantWallSpans:[allSpans[0]]});
assert.equal(relocated.positions.length,18);
assert.ok(relocated.positions.filter((_,i)=>i%3===2).every(z=>Math.abs(z+.012)<1e-6));
assert.equal(draw({...ground,tenantWallSpans:[allSpans[0]],blockedWalls:new Set([0])}).positions.length,0);
assert.equal(draw({...ground,tenantWallSpans:[{wallIndex:0,start:0,end:.1}]}).positions.length,0);
const multiple=draw({...ground,tenantWallSpans:[allSpans[0],allSpans[2]]});
assert.equal(multiple.positions.length,18);
const four={logoWallMode:'fourDirections'};
assert.deepEqual(draw({...four,tenantWallSpans:allSpans}).positions,draw(four).positions);
const dense={logoAspectRatio:10,logoWallIndices:[0,1,2,3]};
assert.deepEqual(draw({...dense,tenantWallSpans:allSpans}).positions,draw(dense).positions);
console.log('Tenant facade selection uses owned wall widths PASS');

// Independent perpendicular dense signs retain both owned intervals.
const short=draw({logoAspectRatio:10,tenantWallSpans:[{wallIndex:0,start:0,end:.12},{wallIndex:3,start:0,end:.65}]});
assert.equal(short.positions.length,36);
assert.equal(short.positions.filter((_,i)=>i%3===0&&Math.abs(short.positions[i]+.012)<1e-6).length,6);
assert.equal(short.positions.filter((_,i)=>i%3===2&&Math.abs(short.positions[i]+.012)<1e-6).length,6);
// Four-direction placement keeps building axes but ranks owned intervals.
const narrowFour=draw({logoWallMode:'fourDirections',tenantWallSpans:[{wallIndex:0,start:0,end:.02},allSpans[2]]});
assert.equal(narrowFour.positions.length,18);
assert.ok(narrowFour.positions.filter((_,i)=>i%3===2).every(z=>Math.abs(z-10.012)<1e-6));

const levels=[{bottom:0,top:4,groundGlassTop:4,tenantWallSpans:[{wallIndex:0,start:0,end:.4}]},{bottom:4,top:8,groundGlassTop:null,tenantWallSpans:[{wallIndex:0,start:0,end:.7}]}];
const rectangles=continuousTenantLogoRectangles(polygon,levels,{logoAspectRatio:2});
assert.equal(rectangles.length,1);
const stackFaces=[];
assert.equal(paintImageFacade(()=>{},mesh,polygon,{...options,bottom:0,top:8,groundGlassTop:4,tenantFloors:levels,texturedFaces:stackFaces}),true);
assert.equal(stackFaces.length,2);
assert.equal(stackFaces[0].positions.length+stackFaces[1].positions.length,18);
assert.ok(stackFaces[1].backgroundPositions.filter((_,i)=>i%3===0).some(x=>x>8));

// Dense signs on a gently turning frontage still compete; sharp corners do not.
const bend=[[0,0],[10,0],[18,4],[18,12],[0,12]];
assert.deepEqual(suppressDenseLogoWalls(bend,[0,1],10),[0]);
assert.deepEqual(suppressDenseLogoWalls(polygon,[0,1],10),[0,1]);

// Ground facade gaps are suppressed before emitting any facade geometry.
{
 const {groundFacadeBlockedWalls}=await import('../komorebi3d/maps/entrance-wall-selection.js');
 const p=[[0,0],[12,0],[12,8],[10,8],[10,10],[8,10],[8,12],[0,12]];
 const physical=new Set([2,4,6,7]);
 const ground=groundFacadeBlockedWalls(p,physical);
 assert.deepEqual([...ground].sort(),[2,3,4,5,6,7]);
 assert.deepEqual([...physical],[2,4,6,7]);
 assert.deepEqual([...groundFacadeBlockedWalls(p,new Set([1,3]))],[1,3,2]);
 const wide=[[0,0],[10,0],[10,10],[0,10]];
 assert.deepEqual([...groundFacadeBlockedWalls(wide,new Set([1,3]))],[1,3]);
}

{
 const {buildingLogoSignLayout}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const owner='way/100', stores=[
  {key:owner,brand:{id:'mall'},level:'1'},
  {key:'node/1',brand:{id:'tenant-a'},level:'1'},
  {key:'node/2',brand:{id:'tenant-b'},level:'1'},
  {key:'node/3',brand:{id:'tenant-c'},level:'0'}
 ];
 const layout=buildingLogoSignLayout(stores,owner,{'building:levels':'4'},12,null,polygon,[0]);
 assert.equal(layout.get(owner).length,4,'building logo on each wall');
 assert.equal(layout.get('node/1').length,1,'tenant signs only on main facade');
 assert.equal(layout.get('node/2').length,1,'all tenants share their floor');
 const main=layout.get(owner)[0],tenant=layout.get('node/1')[0];
 assert.equal(main.bottom,6.08,'building logo spans top two actual floors');
 assert.ok(tenant.top<=6&&tenant.bottom>=3,'tenant stays on its recorded floor');
 assert.ok(layout.get('node/3')[0].bottom>=0);
 const upper=buildingLogoSignLayout([...stores.slice(0,2),{key:'node/top',brand:{id:'upper'},level:'3'}],owner,{'building:levels':'4'},12,null,polygon,[0]);
 const top=upper.get('node/top')[0];
 assert.ok(top.start<main.end||top.end>main.start,'top-floor tenant is not suppressed');
 const signs=[];
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{
  bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:signs,
  signRectangles:[main,tenant],logoAspectRatio:2
 }),true);
 assert.equal(signs.length,1);
 assert.equal(signs[0].positions.length,36);
 assert.equal(signs[0].backgroundPositions.length,36);
 assert.ok(signs[0].positions.every(Number.isFinite));
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{
  bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:[],
  signRectangles:[],logoAspectRatio:2
 }),false);
 assert.equal(buildingLogoSignLayout(stores,'way/other',{'building:levels':'4'},12,null,polygon,[0]),null,
  'no building-own logo retains previous facade mode');
 console.log('Building logo and tenant sign inlay layout PASS');
}
