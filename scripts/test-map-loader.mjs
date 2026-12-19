import assert from 'node:assert/strict';
import {loadMap} from '../komorebi3d/maps/map-loader.js';
const base='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/main/komorebi3d/maps/data/';
const calls=[];
globalThis.localStorage={length:0,key:()=>null,getItem:()=>null};
const elements=[...Array.from({length:10},(_,i)=>({type:'way',id:i+1,tags:{building:'yes'},geometry:[{},{},{},{}]})),...Array.from({length:10},(_,i)=>({type:'way',id:i+11,tags:{highway:'residential'},geometry:[{},{}]})),{type:'node',id:21,tags:{shop:'yes'}}];
let tileUnderTest=null;
globalThis.fetch=async(url,opts)=>{calls.push({url,opts});const id=tileUnderTest??(url.includes('previous')?'-6_-4':'0_0');const file='tile_'+id+'_20261210000000.json';return {ok:true,status:200,json:async()=>url.endsWith('index.json')?{tiles:{[id]:file}}:{source:'OpenStreetMap contributors',elements:structuredClone(elements),tile:{id,sizeM:2000,gridX:Number(id.split('_')[0]),gridY:Number(id.split('_')[1])}}};};
const signal=new AbortController().signal;
assert.equal((await loadMap({source:'old',tileId:'-6_-4',signal})).tileFilename,'tile_-6_-4_20261210000000.json');
assert.equal((await loadMap({source:'new',tileId:'0_0',signal})).tileFilename,'tile_0_0_20261210000000.json');
assert.deepEqual(calls.map(x=>x.url),[base+'tiles-2km-geofabrik-previous/index.json',base+'tiles-2km-geofabrik-previous/tile_-6_-4_20261210000000.json',base+'tiles-2km-geofabrik/index.json',base+'tiles-2km-geofabrik/tile_0_0_20261210000000.json']);
assert(calls.every(x=>x.opts.signal===signal&&x.opts.cache==='no-cache'));
console.log('World map data source contract PASS');

// Saved changes apply to every new tile, never the previous generation.
tileUnderTest='-6_-4';
const key='komorebi3d:osm-tag-changes:v2:way/1';
const record=JSON.stringify({type:'way',id:'1',osmVersion:null,changes:{building:'retail'},baseTags:{building:'yes'}});
globalThis.localStorage={length:1,key:()=>key,getItem:k=>k===key?record:null};
assert.equal((await loadMap({source:'old',tileId:tileUnderTest})).elements[0].tags.building,'yes');
assert.equal((await loadMap({source:'new',tileId:tileUnderTest})).elements[0].tags.building,'retail');
