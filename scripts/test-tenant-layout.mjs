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

// A full-height Way is a physical barrier. Empty rooms remain unassigned;
// moving a node in one room cannot change the ownership in another.
const barrier=way('wall',rect(8,0,4,10)),building=rect(0,0,20,10);
const one=buildTenantLayout(building,[barrier,node('a',3,5)]);
assert.equal(one.ok,true);
assert.ok(Math.abs(total(one.regions.find(r=>r.key==='a').pieces)-80)<1e-5);
assert.ok(Math.abs(total(one.unassigned)-80)<1e-5);
const splitRooms=[barrier,node('a',2,2),node('b',6,8),node('c',17,5)];
const rooms=buildTenantLayout(building,splitRooms);
assert.equal(rooms.ok,true);
assert.equal(rooms.unassigned.length,0);
assert.ok(Math.abs(total(rooms.regions.flatMap(r=>r.pieces))-200)<1e-5);
assert.deepEqual(buildTenantLayout(building,[...splitRooms].reverse()),rooms);
const moved=buildTenantLayout(building,[barrier,node('a',3,2),node('b',6,8),node('c',17,5)]);
assert.equal(moved.ok,true);
assert.deepEqual(moved.regions.find(r=>r.key==='c'),rooms.regions.find(r=>r.key==='c'));
for(const r of rooms.regions.filter(r=>r.key==='a'||r.key==='b'))assert.ok(r.pieces.flat().every(p=>p[0]<=8+1e-6));
assert.ok(rooms.regions.find(r=>r.key==='c').pieces.flat().every(p=>p[0]>=12-1e-6));
// A gap beside a Way is a passage, so the residual space stays connected.
const passage=buildTenantLayout(building,[way('wall',rect(8,0,4,9)),node('a',3,5)]);
assert.equal(passage.ok,true);
assert.equal(passage.unassigned.length,0);
assert.ok(Math.abs(total(passage.regions.find(r=>r.key==='a').pieces)-164)<1e-5);


// Dominant wall direction must survive a longer diagonal and small survey noise.
const trap=[[0,0],[30,0],[90,100],[0,100]];
const noisy=[[0,0],[10,-.25],[20,.25],[30,0],[90,100],[60,100.5],[30,99.5],[0,100],[.5,67],[-.5,33]];
const axisError=(axes,angle)=>Math.abs(Math.sin(4*(Math.atan2(axes[0][1],axes[0][0])-angle)))/4;
for(const poly of [trap,noisy]){
 for(const angle of [0,.43,1.56]){
  const rot=([x,y])=>[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)];
  const points=poly.map(rot),tenants=[node('a',10,20),node('b',25,80)].map(t=>({...t,point:rot(t.point)}));
  const result=buildTenantLayout(points,tenants);
  assert.equal(result.ok,true,result.reason);
  assert.ok(axisError(result.axes,angle)<.02);
  assert.ok(Math.abs(total(result.regions.flatMap(r=>r.pieces))-area(points))<1e-5);
  const reversed=buildTenantLayout([...points].reverse(),tenants);
  assert.ok(axisError(reversed.axes,Math.atan2(result.axes[0][1],result.axes[0][0]))<1e-8);
 }
}

console.log('Tenant layout PASS');
