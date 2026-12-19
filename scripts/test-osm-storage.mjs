import assert from 'node:assert/strict';
import {osmTagChangeStorageKey,getSavedOsmTagChange,applySavedOsmTagChangesToMap,reconcilePendingOsmTagChanges} from '../komorebi3d/maps/osm-pending-changes.js?v=osm-base-changes-20261206';
const storage=new Map();
globalThis.localStorage={get length(){return storage.size;},key:i=>[...storage.keys()][i],getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
const key=osmTagChangeStorageKey('way','123');
assert.equal(key,'komorebi3d:osm-tag-changes:v2:way/123');
localStorage.setItem(key,JSON.stringify({type:'way',id:'123',osmVersion:7,changes:{height:'30'},baseTags:{height:'10'}}));
const map=()=>({elements:[{type:'way',id:123,version:6,tags:{height:'10'}}]});
const old=map();assert.equal(reconcilePendingOsmTagChanges(old,{source:'old'}),0);assert.equal(applySavedOsmTagChangesToMap(old,{source:'old'}),0);assert.equal(old.elements[0].tags.height,'10');
const fresh=map();assert.equal(reconcilePendingOsmTagChanges(fresh,{source:'new'}),0);assert.equal(applySavedOsmTagChangesToMap(fresh,{source:'new'}),1);assert.equal(fresh.elements[0].tags.height,'30');assert.equal(fresh.reviewStorageOriginalTags.get('way/123').height,'10');
assert.equal(reconcilePendingOsmTagChanges({elements:[{type:'way',id:123,version:7,tags:{height:'30'}}]},{source:'new'}),1);assert.equal(getSavedOsmTagChange('way','123'),null);
// A previously released element may be saved again by the editor.
localStorage.setItem(key,JSON.stringify({type:'way',id:'123',osmVersion:null,changes:{height:'40'},baseTags:{height:'30'}}));
assert.equal(getSavedOsmTagChange('way','123').changes.height,'40');
console.log('World shared OSM storage contract PASS');
