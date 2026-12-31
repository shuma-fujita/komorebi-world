import {buildingOwners} from './mvt-build-input.js';
export const sceneTileKey=t=>t.z+'/'+t.x+'/'+t.y;
// Keep the owner of an already displayed whole footprint while its tile
// remains in the target set. Ownership is independent of camera distance.
export function preferredBuildingOwners(tiles,active){
 const owners=buildingOwners(tiles),keys=new Set(tiles.map(sceneTileKey));
 for(const [key,entry] of active){
  if(!keys.has(key))continue;
  for(const id of entry.ownedIds)if(owners.has(id))owners.set(id,key);
 }
 return owners;
}
export function ownedBuildingIds(tile,owners){
 const key=sceneTileKey(tile);
 return [...new Set((tile.layers.buildings||[]).map(f=>f.osmType+'/'+f.osmId).filter(id=>owners.get(id)===key))].sort();
}
