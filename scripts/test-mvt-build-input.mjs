import assert from 'node:assert/strict';
import {createXyzSurfaceGrid} from '../komorebi3d/maps/xyz-surface-grid.js';
import {prepareMvtBuildInput,buildingOwners} from '../komorebi3d/maps/mvt-build-input.js';
const x=29118,y=12891,extent=16384,z=15;
const feature=(type,coords,props,id='123')=>({type,coordinates:new Int32Array(coords),offsets:new Uint32Array([0,coords.length/2]),osmType:'way',osmId:id,properties:{...props,osm_type:'way',osm_id:id,osm_version:1}});
const building=feature(3,[100,100,200,100,200,200,100,200,100,100],{building:'yes'});
const road=feature(2,[0,100,16384,100],{highway:'residential'},'456');
const tile={x,y,z,extent,status:'available',layers:{buildings:[building],roads:[road],facilities:[building]}};
const other={...tile,x:x+1};
const owners=buildingOwners([other,tile]);
assert.equal(owners.get('way/123'),'15/'+x+'/'+y);
const a=prepareMvtBuildInput(tile,{ownsBuilding:(key,id)=>owners.get(key)===id});
assert.equal(a.map.elements.length,2);
assert.equal(a.skipped.length,0);
assert.equal(a.map.elements[0].geometry.length,5);
assert.equal(a.map.elements[0].tags.osm_id,undefined);
const b=prepareMvtBuildInput(other,{ownsBuilding:(key,id)=>owners.get(key)===id});
assert.equal(b.map.elements.filter(e=>e.tags.building).length,0);
const g=createXyzSurfaceGrid(tile),h=createXyzSurfaceGrid(other);
assert.deepEqual(g.geodetic(g.halfSize,0),h.geodetic(-h.halfSize,0));
const pt=g.geodetic(120,-200),q=g.xy({lat:pt.latitude,lon:pt.longitude});
assert.ok(Math.hypot(q[0]-120,q[1]+200)<1e-5);
assert.ok(a.halfSize>450&&a.halfSize<550);
console.log('MVT build input and XYZ surface chart checks passed');

// Explicit saved changes affect transient rendering only; the decoded source
// remains unchanged and a fresh build without changes restores its tags.
const edit={type:'way',id:'123',operation:'modify',osmVersion:null,releaseVersion:2,baseTags:{building:'yes'},changes:{name:'Edited'}};
const position={lat:pt.latitude,lon:pt.longitude};
const draft={type:'node',id:'draft/test',operation:'create',osmVersion:null,baseTags:null,changes:{shop:'yes'},position};
const edited=prepareMvtBuildInput(tile,{changes:[edit,draft]});
assert.equal(edited.map.elements.find(e=>e.id===123).tags.name,'Edited');
assert.equal(edited.map.elements.find(e=>e.id==='draft/test').lat,position.lat);
assert.equal(prepareMvtBuildInput(other,{changes:[draft]}).map.elements.some(e=>e.id==='draft/test'),false);
assert.equal(building.properties.name,undefined);
assert.equal(prepareMvtBuildInput(tile).map.elements.find(e=>e.id===123).tags.name,undefined);
console.log('MVT transient saved change input PASS');
