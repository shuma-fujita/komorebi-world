import {reconcilePendingOsmTagChanges,applySavedOsmTagChangesToMap} from './osm-pending-changes.js?v=osm-base-changes-20261206';
import {captureOsmSourceElements} from './osm-source-snapshot.js?v=osm-review-20261225';
// Two independent 2km Matsudo snapshots. No 500m or live Overpass fetch.
// Code is pinned by consumers; map data follows World main independently.
const MAP_DATA_ROOT='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/main/komorebi3d/maps/';
const TILE_ROOTS=Object.freeze({
 old:'./maps/data/tiles-2km-geofabrik-previous/',
 new:'./maps/data/tiles-2km-geofabrik/'
});
export const TEST_TILE_ID='0_0';
export const FREE_TILE_ID='-6_-4';
const facilityKeys=['shop','amenity','tourism','office','leisure','healthcare'];
function verify(map){
 if(map?.source!=='OpenStreetMap contributors'||!Array.isArray(map.elements))throw Error('OSM形式不正');
 const buildings=map.elements.filter(e=>e.type==='way'&&e.tags?.building&&e.geometry?.length>=4).length;
 const roads=map.elements.filter(e=>e.type==='way'&&e.tags?.highway&&e.geometry?.length>=2).length;
 const facilities=map.elements.filter(e=>facilityKeys.some(k=>e.tags?.[k])).length;
 if(buildings<10||roads<10||facilities<1)throw Error('地図JSONデータ不足');
 return map;
}
export async function loadMap({onLog=()=>{},signal,source='old',tileId=TEST_TILE_ID}={}){
 if(!/^-?\d+_-?\d+$/.test(tileId))throw Error('不明なタイルID: '+tileId);
 if(!Object.prototype.hasOwnProperty.call(TILE_ROOTS,source))throw Error('不明な地図ソース: '+source);
 const start=performance.now();
 const root=new URL(TILE_ROOTS[source].replace('./maps/','./'),MAP_DATA_ROOT).href;
 const label=source==='old'?'旧2km (Geofabrik前回世代)':'新2km (Geofabrik)';
 onLog('JSON: '+label+' 索引読み込み開始');
 const indexResponse=await fetch(root+'index.json',{cache:'no-cache',signal});
 onLog('JSON: '+label+' 索引 HTTP '+indexResponse.status+' / '+Math.round(performance.now()-start)+'ms');
 if(!indexResponse.ok)throw Error(label+' 索引 HTTP '+indexResponse.status);
 const index=await indexResponse.json();
 const filename=index?.tiles?.[tileId];
 const prefix='tile_'+tileId+'_';
 const stamp=typeof filename==='string'&&filename.startsWith(prefix)&&filename.endsWith('.json')?filename.slice(prefix.length,-5):'';
 if(stamp.length!==14||!/^[0-9]{14}/.test(stamp))throw Error(label+' タイル指定が不正: '+tileId);
 const response=await fetch(root+filename,{cache:'no-cache',signal});
 onLog('JSON: '+label+' '+filename+' HTTP '+response.status+' / '+Math.round(performance.now()-start)+'ms');
 if(!response.ok)throw Error(label+' JSON HTTP '+response.status);
 const map=verify(await response.json());
 if(map.tile?.id!==tileId||map.tile?.sizeM!==2000||map.tile?.gridX!==Number(tileId.split('_')[0])||map.tile?.gridY!==Number(tileId.split('_')[1]))
  throw Error(label+' タイルID/サイズ/原点が不正: '+tileId);
 // Retain the exact filename chosen by this map's index.json, not a guessed timestamp.
 map.tileFilename=filename;
 // Capture the original OSM record before overlays mutate tags/version.
 captureOsmSourceElements(map);
 // Apply saved edits to every validated new tile, never the previous generation.
 if(source==='new'){
  const options={source,onWarning:msg=>onLog('OSM差分: '+msg)};
  reconcilePendingOsmTagChanges(map,options);
  const applied=applySavedOsmTagChangesToMap(map,options);
  if(applied)onLog('OSMタグ変更: '+applied+'件を新2km表示に反映');
 }
 onLog('JSON: '+label+' 検証PASS / 要素 '+map.elements.length+'件 / '+Math.round(performance.now()-start)+'ms');
 return map;
}
