import assert from 'node:assert/strict';
import {createMvtTileSession} from '../komorebi3d/maps/mvt-tile-session.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const pending=[],calls=[];
const snapshot={availability(x,y){return x===101&&y===100?'empty':x===99&&y===100?'unlisted':'available'},loadTile(x,y,{signal}){
 calls.push([x,y]);return new Promise((resolve,reject)=>pending.push({x,y,signal,resolve,reject}));
}};
const s=createMvtTileSession({snapshot,radius:0,prefetchRadius:1,retainRadius:2,maxConcurrent:2});
s.updateTile(100,100);await flush();
assert.equal(calls.length,2);assert.deepEqual(calls[0],[100,100]);
assert.equal(s.getState().tiles.find(t=>t.x===101&&t.y===100).status,'empty');
assert.equal(s.getState().tiles.find(t=>t.x===99&&t.y===100).status,'unlisted');
pending[0].resolve({status:'available',x:100,y:100});await flush();
assert.equal(s.getState().tiles.find(t=>t.x===100&&t.y===100).status,'ready');
assert.equal(calls.length,3);
s.updateTile(101,100);await flush();
assert.equal(s.getState().tiles.find(t=>t.x===100&&t.y===100).status,'ready');
assert.equal(s.getState().tiles.find(t=>t.x===100&&t.y===100).visible,false);
s.updateTile(200,200);await flush();
assert.ok(pending[1].signal.aborted);assert.ok(pending[2].signal.aborted);
assert.ok(!s.getState().tiles.some(t=>t.x===100));
pending[1].resolve({status:'available',x:pending[1].x,y:pending[1].y});
pending[2].reject(new Error('aborted'));await flush();
assert.deepEqual(calls[3],[200,200]);
assert.ok(!s.getState().tiles.some(t=>t.x===100));
pending[3].reject(new Error('network'));await flush();
assert.equal(s.getState().tiles.find(t=>t.x===200&&t.y===200).status,'error');
s.retryFailed();
s.dispose();
for(const p of pending)p.resolve({status:'available',x:p.x,y:p.y});
await flush();assert.equal(s.getState().tiles.length,0);assert.equal(s.getState().inFlight,0);
assert.throws(()=>s.updateTile(1,1));
console.log('MVT tile session synthetic tests passed');

const startupCalls=[];
const fast={availability:()=> 'available',async loadTile(x,y){startupCalls.push([x,y]);return {status:'available',x,y}}};
const startup=createMvtTileSession({snapshot:fast,initialCenterOnly:true,maxConcurrent:2});
startup.updateTile(100,100);await flush();
assert.deepEqual(startupCalls,[[100,100]],'only the current tile may load before first display');
startup.updateTile(100,100,100.95,100.5);
startup.expand();await flush();
assert.deepEqual(startupCalls[1],[101,100],'east neighbor is first when focus approaches east edge');
startup.dispose();
console.log('MVT startup and intra-tile priority PASS');

{
 const calls=[],pending=[];
 const network={availability:()=> 'available',loadTile(x,y,{signal}){calls.push([x,y]);return new Promise(resolve=>pending.push({x,y,signal,resolve}))}};
 const moving=createMvtTileSession({snapshot:network,maxConcurrent:2});
 moving.updateTile(100,100,100.05,100.5);await flush();
 for(let i=0;i<12;i++)moving.updateTile(100,100,i%2?100.95:100.05,100.5);
 assert.equal(calls.length,2);
 assert.ok(pending.every(p=>!p.signal.aborted),'useful in-flight requests must survive priority changes');
 pending[0].resolve({status:'available',x:pending[0].x,y:pending[0].y});await flush();
 assert.equal(calls.length,3,'queued work must continue after movement');
 moving.dispose();for(const p of pending)p.resolve({status:'available',x:p.x,y:p.y});await flush();
}
console.log('MVT continuous-motion fetch PASS');

{
 const circularCalls=[];
 const circle=createMvtTileSession({snapshot:{availability:()=> 'available',async loadTile(x,y){circularCalls.push([x,y]);return {status:'available',x,y}}},radiusM:980});
 const x=29118,y=12891;
 circle.updateTile(x,y,x+.5,y+.5);await flush();
 const before=circle.getState().tiles;
 assert.equal(before.length,9);
 assert.ok(before.every(t=>t.visible&&t.status==='ready'));
 circle.updateTile(x,y,x+.5,y+.05);await flush();
 const after=circle.getState().tiles;
 assert.ok(after.length<before.length,'circle membership changes inside the same XYZ tile');
 assert.ok(after.every(t=>t.visible&&t.status==='ready'));
 for(const t of after)assert.equal(t.tile,before.find(b=>b.key===t.key).tile,'overlapping tiles reuse decoded data');
 assert.equal(circularCalls.length,before.length,'no new requests for retained tiles');
 circle.updateTile(x,y-1,x+.5,y-.5);await flush();
 assert.ok(circle.getState().tiles.every(t=>t.visible));
 assert.ok(!circle.getState().tiles.some(t=>t.y===y+1),'departed tiles are released');
 circle.dispose();
 const larger=createMvtTileSession({snapshot:{availability:()=> 'empty',loadTile(){throw Error('unexpected fetch')}},radiusM:2000});
 larger.updateTile(x,y);
 assert.ok(larger.getState().tiles.length>9,'radius is configurable, not capped at nine');
 larger.dispose();
}
console.log('MVT metric circle residency PASS');
