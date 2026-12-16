import assert from 'node:assert/strict';
import {paintImageFacade} from '../komorebi3d/objects/buildings/brand-facade.js';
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
const all=draw({tenantWallSpans:allSpans});
assert.deepEqual(all.positions,draw().positions);
const removed=draw({tenantWallSpans:[allSpans[1],allSpans[2]]});
assert.equal(removed.positions.length,0);
assert.ok(removed.backgroundPositions.length>0);
const disconnected=draw({tenantWallSpans:[{wallIndex:0,start:0,end:.2},{wallIndex:0,start:.4,end:.7},allSpans[1]]});
assert.equal(disconnected.positions.length,draw().positions.length);
assert.ok(disconnected.positions.filter((_,i)=>i%3===0).every(x=>x>=8-1e-6&&x<=14+1e-6));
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
console.log('Tenant logo candidates never expand PASS');
