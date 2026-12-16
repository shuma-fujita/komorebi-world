import assert from 'node:assert/strict';
import {facadeWallSlices,facadeGroupsOverlap} from '../komorebi3d/objects/buildings/tenant-facade-plan.js';
const a={bottom:0,top:4,tenantWallSpans:[{wallIndex:0,start:0,end:.4}]};
const b={bottom:0,top:4,tenantWallSpans:[{wallIndex:0,start:.4,end:.7}]};
assert.equal(facadeGroupsOverlap(a,b),false);
assert.equal(facadeGroupsOverlap(a,{...b,tenantWallSpans:[{wallIndex:0,start:.3,end:.7}]}),true);
assert.equal(facadeGroupsOverlap(a,{bottom:0,top:4}),true);
assert.equal(facadeGroupsOverlap(a,{bottom:4,top:8}),false);
const slices=facadeWallSlices([a,b],0);
assert.deepEqual(slices.map(s=>[s.start,s.end,s.groups.length]),[[0,.4,1],[.4,.7,1],[.7,1,0]]);
assert.deepEqual(facadeWallSlices([a,b],1),[{start:0,end:1,groups:[]}]);
assert.deepEqual(facadeWallSlices([a,{bottom:4,top:8}],0).map(s=>s.groups.length),[2,1]);
console.log('Tenant facade wall coverage PASS');

const stack={bottom:0,top:8,tenantWallSpans:[{wallIndex:0,start:0,end:.4,bottom:0,top:4},{wallIndex:0,start:0,end:.7,bottom:4,top:8}],tenantFloors:[a,{bottom:4,top:8,tenantWallSpans:[{wallIndex:0,start:0,end:.7}]}]};
assert.equal(facadeGroupsOverlap(stack,{...b,bottom:0,top:4}),false);
assert.equal(facadeGroupsOverlap(stack,{...b,bottom:4,top:8}),true);
assert.deepEqual(facadeWallSlices([stack],0).map(s=>[s.start,s.end,s.groups.map(g=>g.bottom)]),[[0,.4,[0,4]],[.4,.7,[4]],[.7,1,[]]]);
