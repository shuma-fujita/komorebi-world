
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
