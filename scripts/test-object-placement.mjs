import assert from 'node:assert/strict';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/';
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
