import assert from 'node:assert/strict';
import {collectBuildingTenants} from '../komorebi3d/objects/buildings/store-matching.js?v=dual-tag-store-levels-20261206';
import {groupBuildingTenantsByFloor} from '../komorebi3d/objects/buildings/tenant-layout-input.js';
const p=(lon,lat)=>({lon,lat});
const ring=(x,z,w,h)=>[p(x,z),p(x+w,z),p(x+w,z+h),p(x,z+h),p(x,z)];
const project=e=>[e.lon,e.lat];
const building={type:'way',id:1,tags:{building:'yes','building:levels':'2'},geometry:ring(0,0,20,10)};
const a={type:'way',id:2,tags:{shop:'clothes',level:'0'},geometry:ring(0,0,8,10)};
const b={type:'node',id:2,tags:{shop:'bakery',level:'0'},...p(11,4)};
const c={type:'node',id:3,tags:{amenity:'cafe',level:'0;1'},...p(17,7)};
const unknown={type:'node',id:4,tags:{shop:'yes'},...p(12,8)};
const outside={type:'node',id:5,tags:{shop:'yes',level:'0'},...p(40,40)};
const tenants=collectBuildingTenants([building,a,b,c,unknown,outside,b],project,100).get(1);
assert.deepEqual(tenants.map(t=>t.key),['way/2','node/2','node/3','node/4']);
assert.deepEqual(tenants[0].polygon,[[0,0],[8,0],[8,10],[0,10]]);
assert.deepEqual(tenants[1].point,[11,4]);
assert.equal(tenants[2].tags.level,'0;1');
const grouped=groupBuildingTenantsByFloor(tenants,building.tags,8);
assert.deepEqual(grouped.floors.map(f=>f.tenants.map(t=>t.key)),[['way/2','node/2','node/3'],['node/3']]);
assert.deepEqual(grouped.unresolved.map(t=>t.key),['node/4']);
assert.equal(grouped.floors[0].top,grouped.floors[1].bottom);
console.log('Tenant layout input PASS');

const {isRegisteredFacility,registeredNodeLabel}=await import('../komorebi3d/maps/facility-identity.js');
const draft={type:'node',id:-123,komorebiDraft:'draft/1',tags:{name:'Example',brand:'Example',level:'1'},...p(4,4)};
const confirmed={...draft,id:123,version:1};
const absorbed={...confirmed};delete absorbed.komorebiDraft;
assert.equal(isRegisteredFacility(draft),false);
assert.equal(registeredNodeLabel(draft,project),null);
for(const e of [confirmed,absorbed]){assert.equal(registeredNodeLabel(e,project).osmId,123);assert.equal(collectBuildingTenants([building,e,e],project,100).get(1).length,1);}

const {buildingTenantDirectory,registeredBuildingTenants,matchStoreBuildings}=await import('../komorebi3d/objects/buildings/store-matching.js?v=dual-tag-store-levels-20261206');
for(const e of [draft,confirmed,absorbed]){
 const elements=[building,e,e];
 const logos=matchStoreBuildings(elements,project,100,t=>t?.brand).get(1);
 assert.ok(logos?.length);
 const directory=buildingTenantDirectory(elements,project,100,1);
 const registered=registeredBuildingTenants(elements,project,100,1);
 assert.equal(directory.length,e===draft?0:1);
 assert.equal(registered.length,directory.length);
 if(directory.length){assert.equal(directory[0].osmId,e.id);assert.equal(directory[0].osmVersion,1);assert.equal(directory[0].tags.level,'1');}
}

// Both directory paths share strict OSM membership ordering, without rewriting tags.
const {compareTenantLevel,parseIntegerLevel}=await import('../komorebi3d/maps/osm-level-format.js');
const {shopsInFocusedBuilding}=await import('../komorebi3d/maps/map-occupants.js');
const inputs=[['F','0,1,2'],['C','-1;0;1'],['A','3;4;5'],['D','2abc'],['E',undefined],['B','0'],['G','1;;2']];
const nodes=inputs.map(([name,level],i)=>({type:'node',id:100+i,tags:{shop:'yes',name,...(level===undefined?{}:{level})},...p(5+i,5)}));
const expected=['A','B','C','D','E','F','G'];
assert.deepEqual(nodes.map(e=>({name:e.tags.name,tags:e.tags})).sort(compareTenantLevel).map(e=>e.name),expected);
assert.deepEqual(buildingTenantDirectory([building,...nodes],project,100,1).map(e=>e.name),expected);
const footprint={type:'building',osmType:'way',osmId:1,points:[[0,0],[20,0],[20,10],[0,10]]};
const labels=nodes.map(e=>({kind:'poi',osmId:e.id,name:e.tags.name,tags:e.tags,x:e.lon,z:e.lat}));
assert.deepEqual(shopsInFocusedBuilding([footprint],labels,'way:1').map(e=>e.name),expected);
assert.deepEqual(nodes.map(e=>e.tags.level),inputs.map(e=>e[1]));
assert.deepEqual(parseIntegerLevel('3;4;5'),[3,4,5]);
assert.equal(parseIntegerLevel('0,1,2'),null);
assert.equal(parseIntegerLevel('2abc'),null);
assert.equal(parseIntegerLevel('1;;2'),null);
console.log('Shared strict tenant level ordering PASS');

// Facade rows reject malformed membership, including empty tokens and commas.
const {buildingLogoSignLayout}=await import('../komorebi3d/objects/buildings/logos/osm-adapter.js');
const ownerKey='way/1',outline=[[0,0],[20,0],[20,10],[0,10]];
const signStores=[{key:ownerKey,brand:{id:'owner'}},...['0;1','0,1,2','1;;2','2abc',''].map((level,i)=>({key:'node/'+i,brand:{id:'brand'+i},level}))];
const signLayout=buildingLogoSignLayout(signStores,ownerKey,{'building:levels':'3'},9,null,outline,[0]);
assert.ok(signLayout.has('node/0'));
for(let i=1;i<5;i++)assert.equal(signLayout.has('node/'+i),false);
const {matchLoveHotelBuildings,resolveLoveHotelFloorSpans}=await import('../komorebi3d/objects/buildings/love-hotel/osm-adapter.js');
const hotelBuilding={...building,tags:{building:'yes','building:levels':'6'}};
const hotelNode=level=>({type:'node',id:201,tags:{amenity:'brothel',level},...p(5,5)});
for(const [level,expectedSpan] of [['0',[{bottom:0,top:3}]],['5',[{bottom:15,top:18}]],['0,1,2',[]],['2abc',[]]]){
 const matched=matchLoveHotelBuildings([hotelBuilding,hotelNode(level)],project,100);
 assert.deepEqual(resolveLoveHotelFloorSpans(1,matched,hotelBuilding.tags,18),expectedSpan);
 assert.equal(Object.hasOwn(matched.get(1),'levels'),false);
}
const special={...hotelBuilding,tags:{...hotelBuilding.tags,name:'第37東京ビル'}};
assert.deepEqual(resolveLoveHotelFloorSpans(1,matchLoveHotelBuildings([special,hotelNode('5')],project,100),special.tags,18),[{bottom:12,top:15}]);
console.log('Shared facade membership and hotel floor index PASS');

const {spawnSync}=await import('node:child_process');
const namedWay={...a,tags:{...a.tags,name:'Area shop'}};
const elements=[building,namedWay,...nodes,draft,unknown];
const positions=elements.map(e=>e.type==='node'?project(e):e.geometry.map(project));
const bridge=spawnSync(process.execPath,['--experimental-default-type=module',
 new URL('../komorebi3d/maps/building-editing-ownership.mjs',import.meta.url).pathname],
 {input:JSON.stringify({elements,positions,halfSize:100}),encoding:'utf8'});
assert.equal(bridge.status,0,bridge.stderr);
const groups=JSON.parse(bridge.stdout);
assert.deepEqual(groups['way/1'],buildingTenantDirectory(elements,project,100,1)
 .map(t=>t.osmType+'/'+t.osmId));
assert.ok(groups['way/1'].includes('way/2'));
assert.ok(!groups['way/1'].includes('node/-123'));
assert.ok(!groups['way/1'].includes('node/4'));
console.log('Offline editing ownership matches normal tenant directory PASS');

 // A unique exterior owner is retained, but ambiguous proximity is not.
const adjacent={...building,id:8,geometry:ring(21.5,0,20,10)};
const near={type:'node',id:301,tags:{shop:'yes',name:'Exterior'},...p(-0.5,5)};
const ambiguous={...near,id:302,...p(20.75,5)};
const distant={...near,id:303,...p(-1.5,5)};
const interior={...near,id:304,...p(5,5)};
const boundaryElements=[building,adjacent,near,ambiguous,distant,interior];
const boundaryPositions=boundaryElements.map(e=>e.type==='node'?project(e):e.geometry.map(project));
const boundaryBridge=spawnSync(process.execPath,['--experimental-default-type=module',
 new URL('../komorebi3d/maps/building-editing-ownership.mjs',import.meta.url).pathname],
 {input:JSON.stringify({elements:boundaryElements,positions:boundaryPositions,halfSize:100,includeMetadata:true}),encoding:'utf8'});
assert.equal(boundaryBridge.status,0,boundaryBridge.stderr);
const boundaryGroups=JSON.parse(boundaryBridge.stdout);
assert.deepEqual(Object.fromEntries(boundaryGroups['way/1'].map(t=>[t.key,t.outsideFootprint])),{'node/301':true,'node/304':false});
assert.deepEqual(boundaryGroups['way/8'],[]);
console.log('Offline exterior and ambiguous tenant ownership PASS');

 // Restrict output roots without removing competing footprints or changing ownership.
const adjacentTenant={...near,id:305,...p(25,5)};
const scopedElements=[...boundaryElements,adjacentTenant];
const scopedPositions=scopedElements.map(e=>e.type==='node'?project(e):e.geometry.map(project));
function scopedOwnership(rootKeys){
 const run=spawnSync(process.execPath,['--experimental-default-type=module',
  new URL('../komorebi3d/maps/building-editing-ownership.mjs',import.meta.url).pathname],
  {input:JSON.stringify({elements:scopedElements,positions:scopedPositions,halfSize:100,includeMetadata:true,rootKeys}),encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout);
}
const fullOwnership=scopedOwnership(undefined);
assert.deepEqual(fullOwnership['way/8'],[{key:'node/305',outsideFootprint:false}]);
assert.deepEqual(scopedOwnership(['way/1']),{'way/1':fullOwnership['way/1']});
assert.deepEqual(scopedOwnership(['way/8']),{'way/8':fullOwnership['way/8']});
assert.deepEqual(scopedOwnership([]),{});
assert.deepEqual(fullOwnership['way/1'],boundaryGroups['way/1']);
console.log('Scoped editing ownership preserves competing footprints PASS');
