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
assert.ok(stackFaces[0].positions.length+stackFaces[1].positions.length>=18);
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
 assert.equal(layout.get('node/1').length,2,'tenant signs on both broad representative facades');
 assert.equal(layout.get('node/2').length,2,'all tenants share their floor on both main facades');
 const main=layout.get(owner)[0],tenant=layout.get('node/1')[0];
 assert.ok(main.bottom>=9&&main.top<=12&&main.top>main.bottom,'building logo stays within the top actual floor');
 assert.ok(tenant.top<=6&&tenant.bottom>=3,'tenant stays on its recorded floor');
 assert.ok(layout.get('node/3')[0].bottom>=0);
 const upper=buildingLogoSignLayout([...stores.slice(0,2),{key:'node/top',brand:{id:'upper'},level:'3'}],owner,{'building:levels':'4'},12,null,polygon,[0]);
 const top=upper.get('node/top')[0];
 const upperMain=upper.get(owner).find(r=>r.wallIndex===top.wallIndex);
 assert.ok(top.end<=upperMain.start||upperMain.end<=top.start,'top-floor tenant is not suppressed or overlapped');
 const signs=[];
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{
  bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:signs,
  signRectangles:[main,tenant],logoAspectRatio:2
 }),true);
 assert.equal(signs.length,1);
 assert.equal(signs[0].positions.length,36);
 assert.ok(signs[0].backgroundPositions.length>0);
 assert.ok(signs[0].positions.every(Number.isFinite));
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{
  bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:[],
  signRectangles:[],logoAspectRatio:2
 }),false);
 assert.equal(buildingLogoSignLayout(stores,'way/other',{'building:levels':'4'},12,null,polygon,[0]),null,
  'no building-own logo retains previous facade mode');
 // A single upper-floor tenant (JTB) must be horizontally aligned with
 // a single tenant on any other floor, even with the building logo present.
 const sameRow=buildingLogoSignLayout([
  {key:owner,brand:{id:'mall'}},
  {key:'node/upper',brand:{id:'upper'},level:'3'},
  {key:'node/lower',brand:{id:'lower'},level:'1'}
 ],owner,{'building:levels':'4'},12,null,polygon,[0]);
 assert.deepEqual(
  [sameRow.get('node/upper')[0].start,sameRow.get('node/upper')[0].end],
  [sameRow.get('node/lower')[0].start,sameRow.get('node/lower')[0].end],
  'a building logo does not shift an otherwise identical tenant row');
 const mixedRows=buildingLogoSignLayout([
  {key:owner,brand:{id:'mall'}},
  {key:'node/upper',brand:{id:'upper'},level:'3'},
  ...['a','b','c'].map(key=>({key:'node/'+key,brand:{id:key},level:'0'}))
 ],owner,{'building:levels':'4'},12,null,polygon,[0]);
 for(const upper of mixedRows.get('node/upper')){
  const row=['a','b','c'].map(key=>mixedRows.get('node/'+key).find(r=>r.wallIndex===upper.wallIndex));
  assert.deepEqual([row[0].start,row[0].end],[upper.start,upper.end]);
  assert.ok(row.every(r=>r.frame));
  assert.ok(row[0].start>=row[1].end&&row[1].start>=row[2].end,'exterior rightward slots are disjoint');
  assert.ok(Math.abs(row[0].start-row[1].end-(row[1].start-row[2].end))<1e-8);
 }
 assert.ok(signs[0].colorBands.some(b=>b.color===0x808080&&b.positions.length===72),'four disjoint frame strips');
 const narrow=[[0,0],[10,0],[10,10],[0,10]];
 const narrowLayout=buildingLogoSignLayout([
  {key:owner,brand:{id:'mall'}},
  {key:'node/upper',brand:{id:'upper'},level:'3'}
 ],owner,{'building:levels':'4'},12,null,narrow,[0]);
 const logo=narrowLayout.get(owner)[0],sign=narrowLayout.get('node/upper')[0];
 assert.ok(sign.end<=logo.start||logo.end<=sign.start,
  'a narrow wall must still keep independent sign geometry disjoint');
 const twoUpper=buildingLogoSignLayout([
  {key:owner,brand:{id:'mall'}},
  {key:'node/a',brand:{id:'a'},level:'3'},
  {key:'node/b',brand:{id:'b'},level:'3'}
 ],owner,{'building:levels':'4'},12,null,polygon,[0]);
 for(const k of ['node/a','node/b']){
  const t=twoUpper.get(k)[0],main=twoUpper.get(owner)[0];
  assert.ok(t.end<=main.start||main.end<=t.start,
   'multiple upper-floor signs must not overlap the main building logo');
 }
 const broad=[[0,0],[60,0],[60,30],[0,30]];
 const wideStores=[{key:owner,brand:{id:'mall'}},
  {key:'node/top',brand:{id:'top'},level:'3'},
  {key:'node/lower',brand:{id:'lower'},level:'0'}];
 const fixed=buildingLogoSignLayout(wideStores,owner,{'building:levels':'4'},16,null,broad,[]);
 for(const rect of fixed.get('node/top')){
  const lower=fixed.get('node/lower').find(r=>r.wallIndex===rect.wallIndex);
  const main=fixed.get(owner).find(r=>r.wallIndex===rect.wallIndex);
  assert.deepEqual([rect.start,rect.end],[lower.start,lower.end]);
  assert.ok(Math.abs(main.start-2/3)<1e-8,'positive winding owner ends at exterior left third');
  assert.ok(Math.abs(rect.end-(2/3-.016))<1e-8,'tenant starts just after the fixed third');
  assert.ok(rect.end<=main.start,'owner and tenant are disjoint');
 }
 const reversed=buildingLogoSignLayout(wideStores,owner,{'building:levels':'4'},16,null,[...broad].reverse(),[]);
 for(const rect of reversed.get('node/top')){
  assert.ok(Math.abs(rect.start-(1/3+.016))<1e-8,'negative winding uses the same exterior-left boundary');
 }
 const noUpper=buildingLogoSignLayout(wideStores.filter(s=>s.level!=='3'),owner,{'building:levels':'4'},16,null,broad,[]);
 assert.deepEqual(noUpper.get('node/lower'),fixed.get('node/lower'),'top-floor occupancy does not shift columns');
  console.log('Building logo and tenant sign inlay layout PASS');
}

{
 // Building-sign panels must register the same wall cuts as their images.
 const {paintLogoBuilding}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const {facadeWallSlices}=await import('../komorebi3d/objects/buildings/tenant-facade-plan.js');
 const {welcia}=await import('../komorebi3d/objects/buildings/logos/brands/welcia.js');
 const owner='way/100',stores=[
  {key:owner,brand:welcia},
  {key:'node/1',brand:welcia,level:'1'},
  {key:'node/2',brand:welcia,level:'3'}
 ];
 const faces=[],claims=[],occupied=[];
 assert.ok(paintLogoBuilding(()=>{},mesh,polygon,stores,{'building:levels':'4'},12,null,
  faces,owner,occupied,null,null,[0],claims)>0);
 assert.equal(claims.filter(g=>g.tenantKey===owner).length,4,'building logo on all walls');
 assert.equal(claims.filter(g=>g.tenantKey==='node/1').length,2,'tenant logo on broad main walls');
 assert.equal(claims.filter(g=>g.tenantKey==='node/2').length,2,'top-floor tenant also visible on both main walls');
 assert.ok(claims.every(g=>g.tenantWallSpans.length===1),'no full-floor wall cut');
 assert.ok(facadeWallSlices(claims,0).some(s=>s.groups.length===0),'unclaimed wall remains');
 assert.ok(facadeWallSlices(claims,0).some(s=>s.groups.length>0),'accepted sign cuts the base wall');
 const rect={wallIndex:0,start:.1,end:.5,bottom:6,top:11.9},textures=[];
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{
  bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:textures,
  signRectangles:[rect],logoAspectRatio:2}),true);
 const face=textures[0];
 const triangles=values=>Array.from({length:values.length/9},(_,i)=>{
  const pts=values.slice(i*9,(i+1)*9);
  return {x:[pts[0],pts[3],pts[6]],y:[pts[1],pts[4],pts[7]],z:[pts[2],pts[5],pts[8]]};
 });
 const imageTris=triangles(face.positions),backgroundTris=triangles(face.backgroundPositions);
 assert.ok(imageTris.length&&backgroundTris.length);
 for(const img of imageTris)for(const bg of backgroundTris){
  // All inlay geometry is on the same plane, with no depth-biased overlay.
  assert.ok(Math.abs(img.z[0]-bg.z[0])<1e-8);
  const width=Math.min(Math.max(...img.x),Math.max(...bg.x))-Math.max(Math.min(...img.x),Math.min(...bg.x));
  const height=Math.min(Math.max(...img.y),Math.max(...bg.y))-Math.max(Math.min(...img.y),Math.min(...bg.y));
  assert.ok(width<=1e-8||height<=1e-8,'image and panel do not overlap');
 }
 console.log('Sign replacement wall-cut and disjoint image panels PASS');
}

{
 // The building's sampled logo color is now the sole source for the entire
 // facade and roof. Logo rectangles are physically absent from that backdrop.
 const {buildingLogoBackground}=await import('../komorebi3d/objects/buildings/brand-facade.js');
 const {paintLogoBuilding}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const {welcia}=await import('../komorebi3d/objects/buildings/logos/brands/welcia.js');
 const owner='way/100',stores=[
  {key:owner,brand:welcia},
  {key:'node/first',brand:welcia,level:'3'},
  {key:'node/second',brand:welcia,level:'3'},
  {key:'node/third',brand:welcia,level:'2'}
 ];
 const faces=[],groups=[];
 paintLogoBuilding(()=>{},mesh,polygon,stores,{'building:levels':'4'},12,null,
  faces,owner,[],null,null,[0],groups);
 const ownFace=faces.find(face=>face.tenantKey===owner);
 assert.ok(ownFace,'building owns a real logo texture');
 const roof=[0,12,0,20,12,0,20,12,10,0,12,0,20,12,10,0,12,10];
 const backdrop=buildingLogoBackground(polygon,12,ownFace,groups,roof);
 assert.equal(backdrop.texture,ownFace.texture,'roof and walls sample the building logo');
 assert.equal(backdrop.backgroundColor,ownFace.backgroundColor);
 assert.equal(backdrop.backgroundSample,ownFace.backgroundSample);
 assert.deepEqual(backdrop.roofPositions,roof);
 assert.equal(backdrop.positions.length,0,'the facade is not an overlapping image layer');
 assert.ok(backdrop.backgroundPositions.length>0);
 assert.equal(backdrop.backgroundPositions.length%18,0);
 // Positive winding: wall 0 has Z=-.012 and X=20*u.
 for(const claim of groups.filter(g=>g.tenantWallSpans[0].wallIndex===0)){
  const span=claim.tenantWallSpans[0];
  for(let i=0;i<backdrop.backgroundPositions.length;i+=9){
   const tri=backdrop.backgroundPositions.slice(i,i+9);
   if(![tri[2],tri[5],tri[8]].every(z=>Math.abs(z+.012)<1e-8))continue;
   const xs=[tri[0],tri[3],tri[6]],ys=[tri[1],tri[4],tri[7]];
   const xOverlap=Math.min(Math.max(...xs),20*span.end)-Math.max(Math.min(...xs),20*span.start);
   const yOverlap=Math.min(Math.max(...ys),claim.top)-Math.max(Math.min(...ys),claim.bottom);
   assert.ok(xOverlap<=1e-8||yOverlap<=1e-8,'branded backdrop never covers a sign panel');
  }
 }
 const first=groups.find(g=>g.tenantKey==='node/first').tenantWallSpans[0];
 const second=groups.find(g=>g.tenantKey==='node/second').tenantWallSpans[0];
 assert.ok(first.end<=second.start||second.end<=first.start,'tenant signs occupy disjoint consecutive slots');
 console.log('Building logo sampled color owns unobstructed walls and roof PASS');
}

{
 // The presence of the building's OWN registered logo determines sign layout,
 // even when Commons has not downloaded; physical tenant-split plans cannot
 // change the size or place of its storefront signs.
 const {hasOwnBuildingLogo,paintLogoBuilding}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const {welcia}=await import('../komorebi3d/objects/buildings/logos/brands/welcia.js');
 const owner='way/300',stores=[
  {key:owner,brand:{id:'wikidata:Q11284027',wikidataId:'Q11284027'}},
  {key:'node/101',brand:welcia,level:'1',point:[1,2]},
  {key:'way/102',brand:welcia,level:'1',polygon:[[0,0],[1,0],[1,1],[0,1]]}
 ];
 assert.equal(hasOwnBuildingLogo(stores,owner),true);
 assert.equal(hasOwnBuildingLogo(stores.slice(1),owner),false);
 const collect=plan=>{
  const faces=[],groups=[];
  paintLogoBuilding(()=>{},mesh,polygon,stores,{'building:levels':'4'},12,null,
   faces,owner,[],null,null,[0],groups,null,null,null,null,plan);
  return {geometry:faces.map(f=>[f.positions,f.backgroundPositions]),groups};
 };
 const off=collect(null),all=collect({
  sharedFloors:[{bottom:3,top:6,keys:['node/101','way/102'],ok:true,
   walls:[{wallIndex:0,start:0,end:.1,tenantKey:'node/101'},{wallIndex:0,start:.1,end:1,tenantKey:'way/102'}]}],
  exclusiveFloors:[],wallCount:4
 });
 assert.deepEqual(all,off,'building logo facade is independent of tenant regions');
 assert.equal(off.groups.length,4,'both registered stores get one slot on each broad facade');
 for(const wallIndex of [0,2]){
  const groups=off.groups.filter(g=>g.tenantWallSpans[0].wallIndex===wallIndex);
  assert.deepEqual(groups.map(g=>g.tenantKey).sort(),['node/101','way/102']);
  const [one,two]=groups.map(g=>g.tenantWallSpans[0]);
  assert.ok(one.end<=two.start||two.end<=one.start,'each tenant gets its own non-overlapping sign');
 }
 console.log('Building-logo mode ignores physical tenant split and pending Commons PASS');
}

{
 // Equivalent directions use one representative, even with an inset wall.
 const {buildingLogoWallIndices,buildingLogoSignLayout}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const split=[[0,0],[8,0],[16,0],[16,10],[0,10]];
 const walls=buildingLogoWallIndices(split);
 assert.equal(walls.size,4,'splitting a straight wall does not create extra logos');
 assert.equal([...walls].filter(i=>i===0||i===1).length,1);
 const base=[[0,0],[16,0],[16,10],[0,10]];
 assert.equal(buildingLogoWallIndices(base).size,4,'four distinct directions retain their logos');
 // A deep recess has two outer walls with parallel outward normals,
 // plus an inward-facing return wall. No additional building logo belongs
 // inside that return wall, regardless of OSM vertex segmentation.
 const recessed=[[0,0],[-30,-63],[-4,-76],[10,-67],[48,-23],[94,-45],[100,-36],[15,7]];
 const chosen=buildingLogoWallIndices(recessed,3);
 assert.equal(chosen.size,4,'one logo per building-relative direction');
 const stores=[{key:'way/building',brand:{id:'building'}},
  {key:'node/shop',brand:{id:'shop'},level:'3'}];
 const result=buildingLogoSignLayout(stores,'way/building',{'building:levels':'4'},12,null,
  recessed,[0,3,4,5],null,null,3);
 const tenantWalls=result.get('node/shop').map(rect=>rect.wallIndex);
 assert.ok(tenantWalls.length>0&&tenantWalls.every(i=>chosen.has(i)),
  'tenant signs are restricted to representative building walls');
 const otherMain=buildingLogoSignLayout(stores,'way/building',{'building:levels':'4'},12,null,
  recessed,[0,3,4,5],null,null,0);
 assert.deepEqual(otherMain.get('node/shop'),result.get('node/shop'),
  'ground entrance selection must not relocate upper facade signs');
 // Long narrow footprint with divided sides and a short end jog.
 // Rotating the shape must not change the selected physical edges.
 const outline=[[0,0],[8,0],[8,65],[8,92],[-7,92],[-7,50],[-7,9],[2,9]];
 const blocked=new Set([0,3]);
 const check=p=>buildingLogoSignLayout(stores,'way/building',{'building:levels':'4'},12,null,p,[],blocked);
 const normal=check(outline),rotated=check(outline.map(([x,z])=>[x*.6-z*.8,x*.8+z*.6]));
 const indices=(layout,key)=>layout.get(key).map(r=>r.wallIndex).sort((a,b)=>a-b);
 assert.deepEqual(indices(normal,'way/building'),[1,3,4,6]);
 assert.deepEqual(indices(normal,'node/shop'),[1,4]);
 assert.deepEqual(indices(rotated,'way/building'),indices(normal,'way/building'));
 assert.deepEqual(indices(rotated,'node/shop'),indices(normal,'node/shop'));
 // On different-width walls the image is left-center aligned; only a
 // wall that cannot fit the full-height logo may reduce its size.
 const wideOutline=[[0,0],[60,0],[60,9],[0,9]];
 const signs=buildingLogoSignLayout(stores.slice(0,1),'way/building',{'building:levels':'4'},12,null,wideOutline,[]);
 const rectangles=signs.get('way/building');
 const emitted=[];
 assert.equal(paintImageFacade(()=>{},mesh,wideOutline,{bottom:0,top:12,texture:'test',backgroundColor:0xffffff,
  logoAspectRatio:2,texturedFaces:emitted,signRectangles:rectangles}),true);
 const positions=emitted[0].positions;
 const heights=rectangles.map((r,i)=>{
  const pts=positions.slice(i*18,(i+1)*18);
  const ys=pts.filter((_,j)=>j%3===1);
  assert.ok(Math.abs((Math.max(...ys)+Math.min(...ys))/2-(r.top+r.bottom)/2)<1e-7,'image is vertically centered');
  const a=wideOutline[r.wallIndex],b=wideOutline[(r.wallIndex+1)%wideOutline.length];
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const us=Array.from({length:6},(_,j)=>((pts[j*3]-a[0])*(b[0]-a[0])+(pts[j*3+2]-a[1])*(b[1]-a[1]))/len);
  assert.ok(Math.abs(Math.max(...us)-r.end*len)<1e-7,'image is exterior-left aligned');
  return Math.max(...ys)-Math.min(...ys);
 });
 assert.ok(heights[0]>heights[1]&&heights[1]>0,'short walls shrink only to fit');
 assert.ok(Math.abs(heights[0]-heights[2])<1e-7,'equal available height gives equal size');
 console.log('Building logo directions and main tenant frontage PASS');
}

{
 const {fitFacadeLogoImage}=await import('../komorebi3d/maps/map-facade-textures.js');
 assert.deepEqual(fitFacadeLogoImage(512,512,640,100,6.4,0,'left-center'),{x:0,y:0,width:512,height:512});
 const centered=fitFacadeLogoImage(512,512,640,100,6.4,.2);
 assert.ok(centered.x>100&&centered.y>100,'tenant padding stays centered');
 const owner=fitFacadeLogoImage(512,512,400,100,6.4,0,'left-center');
 const wideOwner=fitFacadeLogoImage(512,512,800,100,6.4,0,'left-center');
 assert.equal(wideOwner.x,0);assert.ok(wideOwner.y>0);assert.ok(Math.abs(wideOwner.y*2+wideOwner.height-512)<1e-8);
 assert.equal(owner.x,0);assert.ok(Math.abs(owner.y-(512-owner.height)/2)<1e-8);
 assert.ok(Math.abs(owner.width/owner.height*6.4-4)<1e-8,'owner crop preserves aspect');
 const output=[];
 assert.equal(paintImageFacade(()=>{},mesh,polygon,{bottom:0,top:12,texture:'test',backgroundColor:0xffffff,texturedFaces:output,signRectangles:[{wallIndex:0,start:.1,end:.5,bottom:9,top:11.9,anchor:'left-center'}]}),true);
 assert.equal(output[0].logoAnchor,'left-center');
}

// Continuous logo placement: fixed vertical anchor, independent of lower-floor width.
{
 const floor=(bottom,top,start=0,end=1,groundGlassTop=null)=>({bottom,top,groundGlassTop,tenantWallSpans:[{wallIndex:0,start,end}]});
 const cases=[
  [[floor(12,16,.1,.8),floor(16,20),floor(20,24)],18],
  [[floor(4,8),floor(8,12)],8],
  [[floor(0,4,0,1,4),floor(4,8)],5.5],
  [[floor(0,4,.45,.55,4),floor(4,8)],5.5],
  [[floor(0,4,0,.1,4),floor(4,8)],5.5],
  [[floor(0,4,.9,1,4),floor(4,8)],5.5]
 ];
 for(const [floors,center] of cases){
  const rect=continuousTenantLogoRectangles(polygon,floors,{logoAspectRatio:2})[0];
  assert.ok(rect&&Math.abs((rect.bottom+rect.top)/2-center)<1e-8);
  assert.ok(rect.bottom>= (floors[0].groundGlassTop===null?floors[0].bottom:3));
 }
 console.log('Continuous logo usable-height centering PASS');
}

// Floors outside a logo's height must not move or shrink the logo.
{
 const floor=(bottom,top,start=0,end=1,groundGlassTop=null)=>({bottom,top,groundGlassTop,tenantWallSpans:[{wallIndex:0,start,end}]});
 const wall=[[0,0],[30,0],[30,15],[0,15]];
 const logo=floors=>continuousTenantLogoRectangles(wall,floors,{logoAspectRatio:3})[0];
 const geometry=r=>[r.start,r.end,r.bottom,r.top];
 const near=(a,b)=>Math.abs(a-b)<1e-8;
 for(const stack of [
  (a,b)=>[floor(12,16,a,b),floor(16,20),floor(20,24)],
  (a,b)=>[floor(0,4,a,b,4),floor(4,8)]
 ]){
  const expected=logo(stack(0,1));
  assert.ok(near((expected.start+expected.end)/2,.5));
  for(const [a,b] of [[.25,1],[.5,1],[.75,1],[0,.25],[.45,.55]]){
   const actual=logo(stack(a,b));
   assert.ok(geometry(actual).every((v,i)=>near(v,geometry(expected)[i])));
  }
 }
 const partial=logo([floor(12,16,.5,1),floor(16,20,.5,1),floor(20,24)]);
 assert.ok(near((partial.start+partial.end)/2,.75),'center within occupied wall at anchor height');
 const boundary=logo([floor(4,8,.5,1),floor(8,12)]);
 assert.ok(near((boundary.start+boundary.end)/2,.75),'shared wall at floor boundary');
 console.log('Continuous logo anchor cross-section invariance PASS');
}

// Shared floors remain painted but are excluded from logo placement if an exclusive run exists.
{
 const floor=(bottom,top,shared,start=0,end=1,groundGlassTop=null)=>({bottom,top,shared,groundGlassTop,tenantWallSpans:[{wallIndex:0,start,end}]});
 const wall=[[0,0],[30,0],[30,15],[0,15]];
 const logo=floors=>continuousTenantLogoRectangles(wall,floors,{logoAspectRatio:3})[0];
 const center=r=>(r.bottom+r.top)/2;
 const stack=[floor(12,16,true,.5,1),floor(16,20,false),floor(20,24,false)];
 assert.ok(Math.abs(center(logo(stack))-20)<1e-8);
 const ground=[floor(0,4,true,.45,.55,4),floor(4,8,false)];
 assert.ok(Math.abs(center(logo(ground))-6)<1e-8);
 assert.ok(Math.abs(center(logo([floor(0,4,false,0,1,4),floor(4,8,false)]))-5.5)<1e-8);
 const shared=stack.map(f=>({...f,shared:true}));
 assert.deepEqual(logo(shared),logo(shared.map(({shared,...f})=>f)));
 const gap=[floor(4,8,false),floor(8,12,true,.5,1),floor(12,16,false),floor(16,20,false)];
 assert.ok(Math.abs(center(logo(gap))-16)<1e-8);
 assert.ok(logo(gap).bottom>=12&&logo(gap).top<=20);
 const rendered=[];
 assert.equal(paintImageFacade(()=>{},mesh,wall,{bottom:12,top:24,texture:'test',backgroundColor:0xffffff,logoAspectRatio:3,tenantFloors:stack,texturedFaces:rendered}),true);
 assert.equal(rendered.length,3,'all occupied floors retain their facade');
 assert.equal(rendered[0].positions.length,0,'shared floor has no logo');
 assert.ok(rendered[0].backgroundPositions.length>0,'shared floor retains color');
 console.log('Exclusive floor logo placement and shared facade preservation PASS');
}

// Explicit building visibility wins over same-name inferred ownership.
{
 const {prepareLogoVisibility}=await import('../komorebi3d/maps/logo-registry-source.js?v=emission-settings-20261208');
 const {isBuildingLogoOwner,buildingLogoSignLayout}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>({ok:true,json:async()=>({version:3,logos:{},stores:{'way/9001':{hidden:true}},tags:{}})});
 try{
  await prepareLogoVisibility();
  const tags={name:'Example','building:levels':'4'};
  const same={key:'node/9002',name:'Example',sameBuilding:false,facility:true,brand:{id:'example'}};
  const tenant={key:'node/9003',name:'Other',level:'1',brand:{id:'other'}};
  assert.equal(isBuildingLogoOwner(same,'way/9001',tags),false);
  assert.equal(isBuildingLogoOwner({...same,key:'way/9001'},'way/9001',tags),false);
  assert.equal(isBuildingLogoOwner(same,'way/9004',tags),true);
  assert.equal(isBuildingLogoOwner(tenant,'way/9004',tags),false);
  assert.equal(buildingLogoSignLayout([same,tenant],'way/9001',tags,12,null,polygon,[0]),null);
 }finally{globalThis.fetch=originalFetch;}
}
