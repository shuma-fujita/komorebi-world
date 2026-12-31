import {listOsmChanges,planOsmChanges,osmChangeStorageKey,normalizeOsmChangeRecord} from './osm-pending-changes.js?v=osm-base-changes-20261206';
import {captureOsmSourceElements} from './osm-source-snapshot.js?v=osm-review-20261225';
// Exact OSM input only: never pass quantized MVT geometry to this function.
export function prepareOsmEditingSource(map,{source,containsPosition,onLog=()=>{}}){
 if(typeof containsPosition!=='function')throw new TypeError('containsPosition required');
 // Capture the original OSM record before overlays mutate tags/version.
 captureOsmSourceElements(map);
 // Apply saved edits to every validated new tile, never the previous generation.
 if(source==='new'){
  const options={source,onWarning:msg=>onLog('OSM差分: '+msg)};
  const records=listOsmChanges(options);
  // Plan against raw Geofabrik, never against legacy overlays.
  const plan=planOsmChanges(records.length?map.elements.map(e=>({...e,tags:{...e.tags}})):map.elements,records,{source,containsPosition});
  const raw=map.elements;
  Object.defineProperty(map,'reviewStorageOriginalTags',{value:new Map(),configurable:true});
  // Only v3 records participate in rendering.
  Object.defineProperty(map,'komorebiV3Modified',{value:new Set(records.filter(e=>e.operation==='modify').map(e=>e.type+'/'+e.id)),configurable:true});
  // Retain the immutable baseline for editing and manual release.
  for(const entry of records){
   const key=entry.type+'/'+entry.id,original=map.osmSourceElements.get(key);
   if(original)map.reviewStorageOriginalTags.set(key,{...original.tags});
  }
  map.elements=plan.elements.map((e,i)=>i<raw.length?e:{...e,komorebiV3Creation:true});
  for(const key of plan.absorbed){
   try{
    const entry=records.find(e=>osmChangeStorageKey(e.type,e.id)===key);
    const current=JSON.parse(localStorage.getItem(key));
    if(current&&JSON.stringify(normalizeOsmChangeRecord(current))===JSON.stringify(entry))localStorage.removeItem(key);
   }catch(error){options.onWarning('v3 release failed: '+error.message);}
  }
  if(records.length)onLog('OSM v3記録: '+records.length+'件を照合');
 }
 return map;
}
