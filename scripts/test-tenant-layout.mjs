import assert from 'node:assert/strict';
import {buildTenantLayout} from '../komorebi3d/objects/buildings/tenant-layout.js';
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const node=(key,x,y)=>({key,type:"node",point:[x,y]});
const way=(key,polygon)=>({key,type:"way",polygon});
const area=p=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1]},0)/2);
const total=pieces=>pieces.reduce((s,p)=>s+area(p),0);
const cases=[[[[0,0],[20,0],[20,10],[0,10]],[{"key":"a","type":"way","polygon":[[0,0],[8,0],[8,10],[0,10]]},{"key":"b","type":"node","point":[11,4]},{"key":"c","type":"node","point":[17,7]}],[80,60,60]],[[[0,0],[20,0],[20,10],[0,10]],[{"key":"a","type":"way","polygon":[[0,0],[20,0],[20,4],[0,4]]},{"key":"b","type":"node","point":[5,6]},{"key":"c","type":"node","point":[15,8]}],[80,60,60]],[[[0,0],[10,0],[10,14],[0,14]],[{"key":"b","type":"node","point":[3,3]},{"key":"c","type":"node","point":[7,11]}],[70,70]],[[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]],[{"key":"a","type":"node","point":[2,2]},{"key":"b","type":"node","point":[2,8]},{"key":"c","type":"node","point":[8,2]}],null],[[[0,0],[10,0],[10,10],[0,10]],[{"key":"a","type":"way","polygon":[[0,0],[10,0],[0,10]]},{"key":"b","type":"node","point":[8,8]}],[50,50]]];
for(const [poly,tenants,expected] of cases){
 const r=buildTenantLayout(poly,tenants);
 assert.equal(r.ok,true,r.reason);
 assert.ok(Math.abs(total(r.regions.flatMap(x=>x.pieces))-area(poly))<1e-5);
 if(expected)assert.ok(r.regions.every((x,i)=>Math.abs(total(x.pieces)-expected[i])<1e-5));
 const reversed=buildTenantLayout(poly,[...tenants].reverse());
 assert.deepEqual(reversed,r);
}
const rotate=p=>[p[0]*.8-p[1]*.6,p[0]*.6+p[1]*.8];
const rotated=buildTenantLayout(rect(0,0,10,14).map(rotate),[node('b',3,3),node('c',7,11)].map(t=>({...t,point:rotate(t.point)})));
assert.equal(rotated.ok,true);
assert.ok(rotated.regions.every(r=>Math.abs(total(r.pieces)-70)<1e-5));
assert.equal(buildTenantLayout(rect(0,0,10,10),[node('a',2,2),node('b',2,2)]).reason,'indistinguishable-nodes');
assert.equal(buildTenantLayout(rect(0,0,10,10),[way('a',rect(0,0,6,6)),way('b',rect(4,4,6,6))]).reason,'overlapping-ways');
const partial=buildTenantLayout(rect(0,0,10,10),[way('a',rect(0,0,4,10))]);
assert.ok(Math.abs(total(partial.unassigned)-60)<1e-5);
console.log('Tenant layout PASS');
