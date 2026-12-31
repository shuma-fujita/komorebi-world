import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/';
registerHooks({resolve(specifier,context,next){
 if(specifier.startsWith(prefix))return next(pathToFileURL(resolve('.engine-mvt-ci',specifier.slice(prefix.length))).href,context);
 return next(specifier,context);
}});
const {createMapCoordinates,createMapCoordinateFrame}=await import('../komorebi3d/maps/map-coordinates.js');
const {createMapMotion}=await import('../komorebi3d/maps/map-motion.js');
for(const coordinates of [
 createMapCoordinates({scheme:'xyz',id:'15/29118/12891',x:29118,y:12891,z:15,extent:16384}),
 createMapCoordinateFrame({latitude:35.78444,longitude:139.90061}),
 createMapCoordinates({id:'0_0',gridX:0,gridY:0,sizeM:2000})
]){
 const p=coordinates.positionAt(300,-200,45),q=coordinates.chartAt(p);
 assert.ok(Math.hypot(q.x-300,q.z+200,q.height-45)<.01);
 const motion=createMapMotion(coordinates,{x:300,z:-200,height:45});
 const moved=motion.move({east:100,south:20,up:5});
 assert.ok(Math.abs(moved.height-50)<.01);
 assert.ok(moved.x>300&&moved.z>-200);
 assert.ok(Object.values(coordinates.poseAt(moved.position).origin).every(Number.isFinite));
 assert.ok(coordinates.surfacePose(300,-200).up.every(Number.isFinite));
}
console.log('Physical coordinate contract checks passed');
