import assert from 'node:assert/strict';
import {paintImageFacade} from '../komorebi3d/objects/buildings/brand-facade.js';
const polygon=[[0,0],[20,0],[20,10],[0,10]];
const faces=[],mesh={};
const options={bottom:4,top:8,texture:'test',backgroundColor:0xffffff,logoAspectRatio:2,texturedFaces:faces,tenantWallSpans:[{wallIndex:0,start:.4,end:.7}]};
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
