import assert from 'node:assert/strict';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@56f933a4b727590b9291f211ad5316df9f1e2423/';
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
