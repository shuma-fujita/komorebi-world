import assert from 'node:assert/strict';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),'.engine-ci',specifier.slice(prefix.length))).href,context);return next(specifier,context);}});
const {createMapCoordinates}=await import('../komorebi3d/maps/map-coordinates.js');
const {objectPose,placeObjectPoint,unplaceObjectPoint,placeObjectGeometry}=await import('../komorebi3d/maps/object-placement.js');
const near=(a,b)=>assert(Math.abs(a-b)<1e-7);
for(const [gridX,gridY] of [[0,0],[-6,-4]]){
 const c=createMapCoordinates({id:gridX+'_'+gridY,gridX,gridY,sizeM:2000});
 const p=objectPose(c,900,-900),base=[900,0,-900],top=[900,12,-900];
 const q=placeObjectPoint(p,top),b=placeObjectPoint(p,base);
 near(Math.hypot(...q.map((v,i)=>v-b[i])),12);
 q.forEach((v,i)=>near(v-b[i],12*p.up[i]));
 unplaceObjectPoint(p,q).forEach((v,i)=>near(v,top[i]));
 const attached=[...top],mesh={positions:[...base,...top],normals:[0,1,0,0,1,0]};
 placeObjectGeometry(p,mesh,0,[attached,attached]);
 attached.forEach((v,i)=>near(v,q[i]));
 mesh.positions.slice(3).forEach((v,i)=>near(v,q[i]));
 mesh.normals.slice(0,3).forEach((v,i)=>near(v,p.up[i]));
}
assert.equal(objectPose(createMapCoordinates(null),0,0),null);
console.log('Map generic placement PASS');

 // Map chart / body-fixed position round trips, at nonzero height.
 for(const [gridX,gridY] of [[0,0],[-6,-4]]){
  const c=createMapCoordinates({id:gridX+'_'+gridY,gridX,gridY,sizeM:2000});
  const p=c.positionAt(900,-900,200),q=c.chartAt(p);
  assert(Math.abs(q.x-900)<1e-6);assert(Math.abs(q.z+900)<1e-6);assert(Math.abs(q.height-200)<1e-6);
  const next=c.advance(p,{east:20,south:10}),n=c.chartAt(next);
  assert(Math.abs(n.height-200)<1e-6);
  assert(Math.abs(Math.hypot(n.x-q.x,n.z-q.z)-Math.hypot(20,10))<.01);
  const pose=c.poseAt(next),r=c.renderPosition(next);
  for(const k of ['x','y','z'])near(pose.origin[k],r[k]);
  const ground=c.renderPosition(c.positionAt(n.x,n.z,0));
  assert(Math.abs(Math.hypot(r.x-ground.x,r.y-ground.y,r.z-ground.z)-200)<1e-6);
 }
 console.log('Map chart / surface motion PASS');

const {createMapMotion}=await import('../komorebi3d/maps/map-motion.js');
const {mapObjectRenderPose,mapCameraRenderPose}=await import('../komorebi3d/maps/map-render-pose.js');
const c=createMapCoordinates({id:'0_0',gridX:0,gridY:0,sizeM:2000});
const state=createMapMotion(c,{x:900,z:900,height:100},p=>({...p,x:Math.min(1000,p.x)}));
const moved=state.move({east:200});
near(moved.x,1000);near(moved.height,100);
const item={id:'arbitrary',position:[moved.x,moved.height,moved.z],yaw:.4};
const placed=mapObjectRenderPose(c,item);
const origin=c.renderPosition(moved.position);
for(const [i,k] of ['x','y','z'].entries())near(placed.position[i],origin[k]);
const camera=mapCameraRenderPose(c,{eye:[moved.x,110,moved.z+12],target:item.position},moved.x,moved.z);
for(let i=0;i<3;i++)near(camera.target[i],placed.position[i]);
near(Math.hypot(...camera.up),1);
near(Math.hypot(...camera.eye.map((v,i)=>v-camera.target[i])),Math.hypot(10,12));
assert.equal(mapObjectRenderPose(null,item),item);
console.log('Generic map motion and render poses PASS');

const {pickBuildingAtScreen,pickFocusedBuilding}=await import('../komorebi3d/maps/map-focus.js');
for(const coordinates of [createMapCoordinates(null),c]){
 const x=900,z=-900,pose=objectPose(coordinates,x,z);
 const building={type:'building',osmId:1,points:[[x-5,z-5],[x+5,z-5],[x+5,z+5],[x-5,z+5]],bounds:[x-5,x+5,z-5,z+5],height:12,pose};
 const camera=mapCameraRenderPose(coordinates,{eye:[x,6,z+30],target:[x,6,z],fovDegrees:45},x,z);
 for(const hit of [pickFocusedBuilding([building],camera),pickBuildingAtScreen([building],camera,100,100,200,200)]){
  assert.equal(hit?.osmId,1);const expected=placeObjectPoint(pose,[x,6,z+5]);hit.hitPoint.forEach((v,i)=>near(v,expected[i]));
 }
 assert.equal(pickBuildingAtScreen([building],camera,0,100,200,200),null);
}
console.log('Planar and curved map picking PASS');

const {removeOriginalTriangles}=await import('../komorebi3d/maps/remote-logo-geometry.js');
const mesh=Object.freeze({id:'shared',positions:Object.freeze([1,2,3,4,5,6]),normals:Object.freeze([0,1,0,0,1,0]),colors:Object.freeze([1,1,1,0,0,0])});
const scene={meshes:[mesh],buildingSlices:new Map([['way/1',{meshIndex:0,start:0,end:3}],['way/2',{meshIndex:0,start:3,end:6}]])};
removeOriginalTriangles(scene,'way/1',data=>Object.freeze(data));
assert.deepEqual(scene.meshes[0].positions,[4,5,6]);assert.deepEqual(mesh.positions,[1,2,3,4,5,6]);
assert.deepEqual(scene.buildingSlices.get('way/2'),{meshIndex:0,start:0,end:3});assert(!scene.buildingSlices.has('way/1'));
removeOriginalTriangles(scene,'way/2',data=>Object.freeze(data));assert.equal(scene.meshes[0],null);
console.log('Shared building range replacement PASS');

const {updateMapBuilding}=await import('../komorebi3d/maps/map-building-update.js');
const {rebuildOne}=await import('../komorebi3d/maps/remote-logo-geometry.js');
const tile={id:'0_0',gridX:0,gridY:0,sizeM:2000};
const raw={type:'way',id:101,version:1,tags:{building:'yes',height:'9',name:'Before'},geometry:[[0,0],[10,0],[10,10],[0,10],[0,0]].map(([x,z])=>c.osmAt(x,z))};
const sourceMap={tile,elements:[raw]};
const first=rebuildOne(sourceMap,raw,c);
assert(first.feature);assert(first.data?.positions.length);assert.equal(first.feature.height,9);
const geom=data=>Object.freeze(data);
const neighbor=Object.freeze({id:'neighbor',positions:[0,0,0],normals:[0,1,0],colors:[1,1,1]});
const updateScene={ready:true,sourceMap,coordinates:c,meshes:[neighbor],buildingSlices:new Map(),liveMeshes:new Map([['way/101',geom({id:'old',...first.data})]]),texturedFaces:first.texturedFaces,mapFeatures:[first.feature],labels:[first.label],genericReady:new Map(),genericPending:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()}};
const request={type:'way',id:101,version:2,tags:{building:'yes',height:'15',name:'After'}};
const oldMesh=updateScene.liveMeshes.get('way/101');
assert.throws(()=>updateMapBuilding(updateScene,request,()=>{throw Error('geometry failure');}),/geometry failure/);
assert.equal(updateScene.sourceMap,sourceMap);assert.equal(updateScene.liveMeshes.get('way/101'),oldMesh);
assert.equal(updateScene.mapFeatures[0],first.feature);
const changed=updateMapBuilding(updateScene,request,geom);
assert(changed.applied);assert.equal(updateScene.mapFeatures[0].height,15);assert.equal(updateScene.labels[0].name,'After');
assert.equal(updateScene.sourceMap.elements[0].version,2);assert.equal(raw.tags.height,'9');assert.equal(updateScene.meshes[0],neighbor);
assert.notEqual(updateScene.liveMeshes.get('way/101'),oldMesh);
assert.equal(updateMapBuilding(updateScene,{...request,version:1},geom).reason,'newer-in-map');
assert.equal(updateMapBuilding(updateScene,{...request,id:999},geom).reason,'not-in-tile');
console.log('Local building update and failure isolation PASS');

const {updateMapElement}=await import('../komorebi3d/maps/map-building-update.js');
const poiRaw={type:'node',id:201,version:1,tags:{shop:'convenience',name:'Before shop',level:'0'},...c.osmAt(5,5)};
updateScene.sourceMap={...updateScene.sourceMap,elements:[...updateScene.sourceMap.elements,poiRaw]};
updateScene.labels.push({kind:'poi',osmType:'node',osmId:201,name:'Before shop',x:5,z:5,y:.9,tags:poiRaw.tags});
const pointRequest={type:'node',id:201,version:2,tags:{shop:'convenience',name:'After shop',level:'1'}};
const previousSource=updateScene.sourceMap,previousLabels=updateScene.labels,previousMeshes=updateScene.liveMeshes;
assert.throws(()=>updateMapElement(updateScene,pointRequest,()=>{throw Error('point geometry failure');}),/point geometry failure/);
assert.equal(updateScene.sourceMap,previousSource);assert.equal(updateScene.labels,previousLabels);assert.equal(updateScene.liveMeshes,previousMeshes);
const pointResult=updateMapElement(updateScene,pointRequest,geom);
assert.deepEqual(pointResult.buildingKeys,['way/101']);
assert.equal(updateScene.labels.find(l=>l.kind==='poi').name,'After shop');
assert.equal(updateScene.labels.find(l=>l.kind==='poi').tags.level,'1');
assert.equal(poiRaw.tags.name,'Before shop');
assert.equal(updateScene.meshes[0],neighbor);
assert.equal(updateMapElement(updateScene,{...pointRequest,version:1},geom).reason,'newer-in-map');
const removed=updateMapElement(updateScene,{...pointRequest,version:3,tags:{}},geom);
assert(removed.applied);assert(!updateScene.labels.some(l=>l.kind==='poi'&&l.osmId===201));
const outdoor={type:'node',id:202,version:1,tags:{amenity:'bench',name:'Outside'},...c.osmAt(100,100)};
updateScene.sourceMap={...updateScene.sourceMap,elements:[...updateScene.sourceMap.elements,outdoor]};
const untouched=updateScene.liveMeshes.get('way/101');
assert.deepEqual(updateMapElement(updateScene,{type:'node',id:202,version:2,tags:{amenity:'bench',name:'New outside'}},geom).buildingKeys,[]);
assert.equal(updateScene.liveMeshes.get('way/101'),untouched);
assert.equal(updateScene.labels.find(l=>l.osmId===202).name,'New outside');
console.log('Facility point update and dependent building isolation PASS');
