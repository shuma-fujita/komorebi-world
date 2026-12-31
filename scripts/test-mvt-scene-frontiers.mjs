import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const roots={'396cc0a8b9ed0c19948e972df481989b8d17b975':'.engine-mvt-ci','aeb84fc88f3e60c9c5a0717815ab2dd5e3a3551e':'.engine-mvt-frame-ci'};
registerHooks({resolve(specifier,context,next){
 const m=specifier.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/shuma-fujita\/komorebi-engine@([a-f0-9]{40})\/(.*)$/);
 if(m&&roots[m[1]])return next(pathToFileURL(resolve(roots[m[1]],m[2])).href,context);
 return next(specifier,context);
}});
const {createMvtScene}=await import('../komorebi3d/maps/mvt-scene.js');
const {vertexWgs84}=await import('../komorebi3d/maps/xyz-mvt-grid.js');
const a={status:'available',z:15,x:29118,y:12891,extent:16384,layers:{}},b={...a,x:a.x+1};
const p=vertexWgs84(a.x,a.y,16383,8192);
const order=[],states=[],released=[];
function* builder(map,{cooperativePriority}){
 assert.equal(cooperativePriority,true);
 // The next tile has a closer feature than the remaining feature in A.
 const xs=map.tile.x===a.x?[490,-500]:[-400,500];
 for(const x of xs){
  let c;
  do{c=yield {type:'candidate',x,z:0};if(c?.flushOnly)yield {type:'batch',batch:{meshes:[]}};}while(c?.flushOnly||c?.reprioritize);
  order.push([map.tile.x,x]);yield {type:'feature',counts:{buildings:0}};
 }
 return {counts:{buildings:0},mapFeatures:[]};
}
const scene=createMvtScene({origin:{latitude:p.lat,longitude:p.lon},createGeometry:m=>m,releaseGeometry:g=>released.push(g),buildSteps:builder,yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>states.push(s)});
scene.update([a,b]);
for(let i=0;i<100&&order.length<4;i++)await new Promise(r=>setImmediate(r));
assert.equal(order.length,4);
assert.equal(order[0][0],a.x);
assert.equal(order[1][0],b.x,'neighbor must compete before the first tile completes');
assert.equal(states.some(s=>s.status==='error'),false);
scene.dispose();
console.log('MVT cross-source frontier scheduling PASS');
