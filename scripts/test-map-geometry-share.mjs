import assert from 'node:assert/strict';
import {matchingBuildingGeometry,releasePublishedMeshData,countRetainedMapGeometry,findReusablePlainBuildingSpan,matchBuildingGroup,matchingTransportGeometry} from '../komorebi3d/maps/map-geometry-share.js';
const data={positions:[1,2,3,4,5,6,7,8,9],normals:Array(9).fill(0),colors:Array(9).fill(1)};
const g=Object.freeze({...data,id:'one'});
const other={meshes:[g],buildingSlices:new Map([['way/1',{meshIndex:0,start:0,end:9}]]),liveMeshes:new Map([['way/2',g]])};
assert.equal(matchingBuildingGeometry(other,'way/1',data),g);
assert.equal(matchingBuildingGeometry(other,'way/2',data),g);
assert.equal(matchingBuildingGeometry(other,'way/3',data),null);
assert.equal(matchingBuildingGeometry(other,'way/1',{...data,colors:Array(9).fill(0)}),null);
other.buildingSlices.get('way/1').end=6;
assert.equal(matchingBuildingGeometry(other,'way/1',data),null);
other.liveMeshes.set('way/2',Object.freeze({...g,id:'edited',positions:Array(9).fill(9)}));
assert.equal(matchingBuildingGeometry(other,'way/2',data),null);
assert.equal(g.positions[0],1);
console.log('building sharing PASS');

const input={shape:'same',element:{type:'way',id:1,tags:{building:'yes'}}};
const plain={meshes:[g],buildingSlices:new Map([['way/1',{meshIndex:0,start:0,end:9,plainInput:input}]])};
assert.deepEqual(findReusablePlainBuildingSpan(plain,'way/1',input),{geometry:g,start:0,end:9});
assert.equal(findReusablePlainBuildingSpan(plain,'way/1',{...input,shape:'changed'}),null);
assert.equal(findReusablePlainBuildingSpan(plain,'way/1',{...input,element:{...input.element,tags:{building:'yes',height:'20'}}}),null);
plain.buildingSlices.get('way/1').end=6;
assert.deepEqual(findReusablePlainBuildingSpan(plain,'way/1',input),{geometry:g,start:0,end:6});
plain.buildingSlices.get('way/1').end=12;
assert.equal(findReusablePlainBuildingSpan(plain,'way/1',input),null);
plain.buildingSlices.delete('way/1');
assert.equal(findReusablePlainBuildingSpan(plain,'way/1',input),null);
console.log('plain building generation reuse PASS');

const raw={positions:[...g.positions],normals:[...g.normals],colors:[...g.colors]};
const batch={meshes:[raw],labels:[1],mapFeatures:[2]};
assert.equal(releasePublishedMeshData(batch),27);
assert.equal(batch.meshes.length,0);
assert.equal(raw.positions.length,0);
assert.equal(g.positions.length,9);
assert.deepEqual(batch.labels,[1]);
assert.deepEqual(batch.mapFeatures,[2]);
const held=Object.freeze({...g,vertexCount:3});
assert.deepEqual(countRetainedMapGeometry([{meshes:[held],liveMeshes:new Map()},{meshes:[held],liveMeshes:new Map()}]),{references:2,uniqueMeshes:1,referencedVertices:6,uniqueVertices:3,numericValues:27});
console.log('published geometry release PASS');

const groupGeometry=Object.freeze({
 positions:Object.freeze([...data.positions,...data.positions.map(x=>x+10)]),
 normals:Object.freeze([...data.normals,...data.normals]),
 colors:Object.freeze([...data.colors,...data.colors.map(()=>0)]),
 vertexCount:6
});
const groupWorld={meshes:[groupGeometry],buildingSlices:new Map([
 ['way/1',{meshIndex:0,start:0,end:9,plainInput:input}],
 ['way/2',{meshIndex:0,start:9,end:18}]
])};
const groupSlices=[{osmKey:'way/2',start:0,end:9},{osmKey:'way/1',start:9,end:18}];
const reversed={positions:[...groupGeometry.positions.slice(9),...groupGeometry.positions.slice(0,9)],normals:Array(18).fill(0),colors:[...Array(9).fill(0),...Array(9).fill(1)]};
const matched=matchBuildingGroup(groupWorld,groupSlices,reversed);
assert.equal(matched.geometry,groupGeometry);
assert.deepEqual(matched.ranges.map(r=>[r.start,r.end]),[[9,18],[0,9]]);
assert.equal(groupSlices[0].start,0);
assert.equal(matchBuildingGroup(groupWorld,groupSlices,{...reversed,colors:Array(18).fill(1)}),null);
assert.equal(matchBuildingGroup(groupWorld,[groupSlices[0],{...groupSlices[1],start:10}],reversed),null);
assert.equal(matchBuildingGroup(groupWorld,[groupSlices[0]],reversed),null);
assert.deepEqual(findReusablePlainBuildingSpan(groupWorld,'way/1',input),{geometry:groupGeometry,start:0,end:9});
assert.equal(findReusablePlainBuildingSpan(groupWorld,'way/1',{...input,shape:'changed'}),null);
groupWorld.buildingSlices.delete('way/2');
assert.equal(matchBuildingGroup(groupWorld,groupSlices,reversed),null);
console.log('grouped building sharing PASS');


{
 const asset=Object.freeze({positions:[0,0,0,1,0,0,0,0,1],normals:Array(9).fill(1),colors:Array(9).fill(.5)});
 const world={meshes:[asset],transportIndices:new Map([['road:way/1',0]])};
 assert.equal(matchingTransportGeometry(world,'road:way/1',asset),asset);
 assert.equal(matchingTransportGeometry(world,'road:way/1',{...asset,side:'front'}),null);
 assert.equal(matchingTransportGeometry(world,'road:way/1',{...asset,backOpacity:.2}),null);
 assert.equal(matchingTransportGeometry(world,'walk:way/1',asset),null);
 assert.equal(matchingTransportGeometry(world,'road:way/2',asset),null);
 for(const n of ['positions','normals','colors']){
  const changed={...asset,[n]:asset[n].map((x,i)=>i===0?x+1:x)};
  assert.equal(matchingTransportGeometry(world,'road:way/1',changed),null);
 }
 world.meshes[0]=null;
 assert.equal(matchingTransportGeometry(world,'road:way/1',asset),null);
}
console.log('Transport exact sharing PASS');
