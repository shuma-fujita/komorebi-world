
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
