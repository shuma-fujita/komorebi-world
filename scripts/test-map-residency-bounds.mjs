import assert from 'node:assert/strict';
import {boundsDistanceSq,transformHorizontalBounds,residencyGroup} from '../komorebi3d/maps/map-priority.js';
// A long road crosses the range even though its midpoint is outside.
assert.equal(boundsDistanceSq([0,3000,-2,2],0,0),0);
assert.equal(boundsDistanceSq([100,200,200,300],0,0),50000);
assert.equal(boundsDistanceSq([100,200,200,300],100,300),0);
assert.equal(boundsDistanceSq(null,0,0),null);
assert.equal(boundsDistanceSq([2,1,0,1],0,0),null);
// A rotation can make either off-diagonal corner the extreme.
const bounds=transformHorizontalBounds([0,10,0,20],([x,y,z])=>[100+x-z,y,200+x+z]);
assert.deepEqual(bounds,[80,110,200,230]);
assert.equal(transformHorizontalBounds(null,p=>p),null);
console.log('MVT conservative feature bounds PASS');

assert.equal(residencyGroup([0,10,0,10],1,200),residencyGroup([20,30,20,30],2,200));
assert.notEqual(residencyGroup([0,10,0,10],1,200),residencyGroup([400,410,0,10],2,200));
assert.notEqual(residencyGroup(null,1,200),residencyGroup(null,2,200));
assert.notEqual(residencyGroup([0,900,0,10],1,200),residencyGroup([0,900,0,10],2,200));
console.log('MVT spatial batch group PASS');
