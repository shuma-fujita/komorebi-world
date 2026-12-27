
import assert from 'node:assert/strict';
import {normalizeOsmChangeRecord,osmChangeStorageKey,readOsmChange} from '../komorebi3d/maps/osm-pending-changes.js';
const draft={type:'node',id:'draft/test-1',osmVersion:null,operation:'create',changes:{name:'Example',level:'4'},baseTags:{},position:{lat:35,lon:139}};
const confirmed={...draft,id:'123',osmVersion:1};
for(const value of [draft,confirmed,{type:'way',id:'42',osmVersion:null,operation:'modify',changes:{name:'Example'},baseTags:{}}]){
 const key=osmChangeStorageKey(value.type,value.id);
 const storage={getItem:k=>k===key?JSON.stringify(value):null};
 assert.deepEqual(JSON.parse(JSON.stringify(readOsmChange(value.type,value.id,storage))),value);
}
for(const value of [{...draft,osmVersion:1},{...draft,position:{lat:91,lon:139}},{...confirmed,osmVersion:null},{...draft,operation:'modify'},{...draft,id:'draft/'}])assert.throws(()=>normalizeOsmChangeRecord(value));
assert.throws(()=>readOsmChange('node','123',{getItem:()=>JSON.stringify(draft)}));
console.log('OSM v3 record contract PASS');

const {planOsmChanges}=await import('../komorebi3d/maps/osm-pending-changes.js');
const options={source:'new',containsPosition:p=>p.lat===35};
const original={type:'node',id:123,version:1,lat:35,lon:139,tags:{name:'Example'}};
let plan=planOsmChanges([], [draft,confirmed],options);
assert.equal(plan.elements.length,2);
assert.equal(plan.elements[0].komorebiDraft,draft.id);
assert.equal(plan.elements[1].id,123);
assert.equal(plan.elements[1].version,1);
assert.equal(planOsmChanges([], [confirmed],{...options,containsPosition:()=>false}).elements.length,0);
plan=planOsmChanges([original],[confirmed],options);
assert.equal(plan.elements.length,1);
assert.deepEqual(plan.absorbed,[osmChangeStorageKey('node','123')]);
assert.equal(plan.elements[0],original);
const modify={type:'node',id:'123',operation:'modify',osmVersion:2,changes:{level:'5'},baseTags:{name:'Example'}};
plan=planOsmChanges([original],[modify],options);
assert.equal(plan.elements[0].tags.level,'5');
assert.equal(plan.elements[0].version,2);
assert.equal(original.tags.level,undefined);
assert.equal(planOsmChanges([], [modify],options).elements.length,0);
assert.equal(planOsmChanges([], [draft],{...options,source:'old'}).elements.length,0);
assert.throws(()=>planOsmChanges([], [draft,draft],options));
console.log('OSM v3 overlay plan PASS');

const {writeOsmChange,confirmOsmCreation,listOsmChanges}=await import('../komorebi3d/maps/osm-pending-changes.js');
const data=new Map();
const storage={get length(){return data.size},key:i=>[...data.keys()][i],getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
writeOsmChange(draft,storage);
assert.equal(listOsmChanges({storage}).length,1);
const failed={...storage,setItem(){throw Error('quota')}};
assert.throws(()=>confirmOsmCreation(draft.id,'123',1,failed));
assert.ok(readOsmChange('node',draft.id,storage));
assert.equal(readOsmChange('node','123',storage),null);
const failedRelease={...storage,removeItem(){throw Error('blocked')}};
assert.throws(()=>confirmOsmCreation(draft.id,'123',1,failedRelease));
assert.ok(readOsmChange('node',draft.id,storage));
assert.ok(readOsmChange('node','123',storage));
confirmOsmCreation(draft.id,'123',1,storage);
assert.equal(readOsmChange('node',draft.id,storage),null);
assert.equal(listOsmChanges({storage}).length,1);
assert.throws(()=>writeOsmChange({...confirmed,operation:'modify',osmVersion:null},storage));
console.log('OSM v3 storage transition PASS');

const {beginOsmCreation}=await import('../komorebi3d/maps/osm-pending-changes.js');
const recovery={...draft,id:'draft/recovery'};
writeOsmChange(recovery,storage);
beginOsmCreation(recovery.id,'456',storage);
assert.equal(readOsmChange('node',recovery.id,storage).createAttempt.changesetId,'456');
assert.throws(()=>beginOsmCreation(recovery.id,'457',storage));
assert.throws(()=>writeOsmChange(recovery,storage));
assert.throws(()=>confirmOsmCreation(recovery.id,'124',1,failed));
assert.equal(readOsmChange('node',recovery.id,storage).createAttempt.changesetId,'456');
const recovered=confirmOsmCreation(recovery.id,'124',1,storage);
assert.equal(recovered.createAttempt,undefined);
assert.equal(readOsmChange('node',recovery.id,storage),null);
assert.equal(planOsmChanges([], [recovered],options).elements.length,1);
assert.equal(planOsmChanges([{...original,id:124,version:2}], [recovered],options).absorbed.length,1);
console.log('OSM v3 uncertain creation recovery PASS');

 // Exact successful PUT metadata remains available without changing old records.
 const confirmedSnapshot={type:'node',id:'991',version:2,lat:35.78,lon:139.90,tags:{name:'GU',shop:'clothes'}};
 const confirmedRecord={type:'node',id:'991',operation:'modify',osmVersion:2,baseTags:{name:'GU'},changes:{shop:'clothes'},confirmedSource:confirmedSnapshot};
 assert.deepEqual(JSON.parse(JSON.stringify(normalizeOsmChangeRecord(confirmedRecord))).confirmedSource,confirmedSnapshot);
 assert.throws(()=>normalizeOsmChangeRecord({...confirmedRecord,confirmedSource:{...confirmedSnapshot,version:1}}));
 assert.throws(()=>normalizeOsmChangeRecord({...confirmedRecord,confirmedSource:{...confirmedSnapshot,tags:{name:'GU'}}}));
 assert.throws(()=>normalizeOsmChangeRecord({...confirmedRecord,confirmedSource:{...confirmedSnapshot,visible:false}}));
 console.log('Confirmed OSM source metadata PASS');

const staleSource={type:'node',id:991,version:1,lat:35.78,lon:139.90,tags:{name:'GU',obsolete:'yes'}};
assert.deepEqual(planOsmChanges([staleSource],[confirmedRecord],options).elements[0].tags,confirmedSnapshot.tags);
assert.deepEqual(planOsmChanges([{...staleSource,version:3}],[confirmedRecord],options).elements[0].tags,staleSource.tags);

 // Position-only and combined changes share the existing v3 key and overlay.
 const moved={type:'node',id:'123',operation:'modify',osmVersion:null,baseTags:{name:'Example'},changes:{},basePosition:{lat:35,lon:139},position:{lat:35.0001,lon:139.0002}};
 const normalizedMove=normalizeOsmChangeRecord(moved);
 assert.deepEqual(JSON.parse(JSON.stringify(normalizedMove)),moved);
 assert.deepEqual(JSON.parse(JSON.stringify(writeOsmChange({...moved,id:'321'},storage))),{...moved,id:'321'});
 const movePlan=planOsmChanges([original],[moved],options);
 assert.equal(movePlan.elements[0].lat,moved.position.lat);
 assert.equal(movePlan.elements[0].lon,moved.position.lon);
 assert.equal(movePlan.elements[0].tags.name,'Example');
 assert.equal(movePlan.absorbed.length,0);
 assert.equal(original.lat,35);
 assert.equal(planOsmChanges([{...original,...moved.position}],[moved],options).absorbed.length,1);
 assert.equal(planOsmChanges([original],[moved],{...options,source:'old'}).elements[0],original);
 assert.equal(planOsmChanges([], [moved],options).elements.length,0);
 const combined={...moved,changes:{level:'5'}};
 assert.equal(planOsmChanges([{...original,...moved.position}],[combined],options).absorbed.length,0);
 assert.equal(planOsmChanges([original],[combined],options).elements[0].tags.level,'5');
 assert.equal(planOsmChanges([{...original,...moved.position,tags:{name:'Example',level:'5'}}],[combined],options).absorbed.length,1);
 for(const bad of [{...moved,basePosition:undefined},{...moved,position:{lat:91,lon:139}},{...moved,position:moved.basePosition},{...moved,type:'way'}])assert.throws(()=>normalizeOsmChangeRecord(bad));
 const confirmedMove={...moved,osmVersion:2,confirmedSource:{type:'node',id:'123',version:2,...moved.position,tags:{name:'Example'}}};
 assert.deepEqual(normalizeOsmChangeRecord(confirmedMove).position,moved.position);
 assert.throws(()=>normalizeOsmChangeRecord({...confirmedMove,confirmedSource:{...confirmedMove.confirmedSource,...moved.basePosition}}));
 assert.equal(planOsmChanges([original],[confirmedMove],options).elements[0].version,2);
 assert.equal(planOsmChanges([{...original,version:3}],[confirmedMove],options).absorbed.length,1);
 console.log('Shared v3 node position modification contract PASS');

// Execute the real scene update with isolated geometry adapters: old and new owners
// must both be rebuilt, and releasing a saved position must restore the label.
const {readFileSync}=await import('node:fs');
const code=readFileSync(new URL('../komorebi3d/maps/map-building-update.js',import.meta.url),'utf8');
const {updateMapElement}=new Function('isFacility','normalizeNodePosition','rebuildOne','removeOriginalTriangles','refreshRemoteLogoBuilding','shopsInFocusedBuilding','TENANT_OUTSIDE_TOLERANCE_METRES',code.replace(/^import .*$/gm,'').replaceAll('export function ','function ')+'\nreturn {updateMapElement};')(
 tags=>!!tags?.name,p=>{if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))throw Error('bad point');return p;},
 (map,building)=>({data:null,texturedFaces:[],feature:features.find(f=>f.osmId===building.id),label:null,genericLogoCandidates:[]}),
 (world,key)=>rebuilt.push(key),()=>{},(buildings,labels,key)=>labels.filter(l=>{const f=buildings.find(b=>b.osmType+':'+b.osmId===key);return l.x>=f.bounds[0]&&l.x<=f.bounds[1];}),1);
const features=[{type:'building',osmType:'way',osmId:1,bounds:[0,10,0,10],area:100},{type:'building',osmType:'way',osmId:2,bounds:[20,30,0,10],area:100}];
const rebuilt=[];
const scene={ready:true,sourceMap:{elements:[{type:'node',id:123,lat:5,lon:5,tags:{name:'Example'},version:1},...features.map(f=>({type:'way',id:f.osmId,tags:{building:'yes'},geometry:[]}))]},coordinates:{xy:p=>[p.lon,p.lat]},meshes:[],buildingSlices:new Map(),liveMeshes:new Map(),texturedFaces:[],mapFeatures:features.slice(),labels:[],genericReady:new Map(),genericPending:new Map(),genericFallbacks:new Map(),genericLogoPriority:{centers:new Map()}};
const first=updateMapElement(scene,{type:'node',id:123,tags:{name:'Example'},version:1,position:{lat:5,lon:25}},()=>null);
assert.deepEqual(first.buildingKeys,['way/1','way/2']);assert.deepEqual(rebuilt,['way/1','way/2']);assert.equal(scene.labels[0].x,25);
rebuilt.length=0;
assert.deepEqual(updateMapElement(scene,{type:'node',id:123,tags:{name:'Example'},version:1,position:{lat:5,lon:5}},()=>null).buildingKeys,['way/2','way/1']);
assert.equal(scene.labels[0].x,5);
assert.equal(updateMapElement(scene,{type:'node',id:123,tags:{name:'Example'},position:{lat:NaN,lon:5}},()=>null).applied,false);
console.log('Live node movement and release rebuild both owners PASS');

// New manual records and confirmed records share the same version threshold.
const manual={...modify,osmVersion:null,releaseVersion:2};
for(const entry of [manual,modify]){
 assert.equal(planOsmChanges([{...original,tags:{name:'Example',level:'5'}}],[entry],options).absorbed.length,0);
 for(const version of [2,3]){
  const remote={...original,version,tags:{name:'Other',level:'9'}};
  const result=planOsmChanges([remote],[entry],options);
  assert.deepEqual(result.absorbed,[osmChangeStorageKey('node','123')]);
  assert.equal(result.elements[0],remote);
 }
}
assert.equal(normalizeOsmChangeRecord(manual).releaseVersion,2);
assert.throws(()=>normalizeOsmChangeRecord({...manual,releaseVersion:null}));
assert.throws(()=>normalizeOsmChangeRecord({...modify,releaseVersion:2}));
assert.throws(()=>normalizeOsmChangeRecord({...draft,releaseVersion:2}));
assert.equal(planOsmChanges([{...original,version:3}],[manual],{...options,source:'old'}).absorbed.length,0);
console.log('Shared manual and confirmed version release PASS');
