import {vertexWgs84,tileKey,xyzAt,ZOOM,EXTENT} from './xyz-mvt-grid.js';
import {planOsmChanges} from './osm-pending-changes.js';
import {createXyzSurfaceGrid} from './xyz-surface-grid.js';

function rings(feature,tile){
 const result=[];
 for(let i=0;i<feature.offsets.length-1;i++){
  const ring=[];
  for(let j=feature.offsets[i];j<feature.offsets[i+1];j++)
   ring.push(vertexWgs84(tile.x,tile.y,feature.coordinates[j*2],feature.coordinates[j*2+1]));
  result.push(ring);
 }
 return result;
}
function area(r){
 let a=0;for(let i=0,j=r.length-1;i<r.length;j=i++)
  a+=r[j].lon*r[i].lat-r[i].lon*r[j].lat;
 return a/2;
}
function polygons(parts){
 const result=[];
 // MVT outer rings are clockwise in tile space (negative signed area in lon/lat).
 for(const ring of parts){
  if(ring.length<4||ring[0].lat!==ring.at(-1).lat||ring[0].lon!==ring.at(-1).lon)throw Error('Invalid closed MVT ring');
  const a=area(ring);
  if(a<0)result.push({outer:ring,inners:[]});
  else if(a>0&&result.length)result.at(-1).inners.push(ring);
  else throw Error('Invalid MVT polygon winding');
 }
 return result;
}
// This is a transient input to the shared mesh generator, not an editing source
// or a serialized legacy JSON tile. Never use quantized coordinates for OSM writes.
export function prepareMvtBuildInput(tile,{ownsBuilding=()=>true,changes=[]}={}){
 if(tile.status!=='available'||tile.z!==ZOOM||tile.extent!==EXTENT)throw Error('Decoded MVT tile required');
 const id=tileKey(tile.x,tile.y),meta={scheme:'xyz',id,x:tile.x,y:tile.y,z:tile.z,extent:tile.extent};
 const elements=[],skipped=[],seen=new Set();
 const order=['buildings','roads','railways','surfaces','facilities'];
 for(const layer of order)for(const f of tile.layers[layer]||[]){
  const key=f.osmType+'/'+f.osmId, numeric=Number(f.osmId);
  if(!Number.isSafeInteger(numeric)){skipped.push({layer,key,reason:'shared builder requires safe numeric ID'});continue}
  if(layer==='buildings'&&!ownsBuilding(key,id))continue;
  if(layer==='facilities'&&f.properties.building)continue;
  const tags={...f.properties};
  delete tags.osm_type;delete tags.osm_id;delete tags.osm_version;
  const base={type:f.osmType,id:numeric,version:f.properties.osm_version,tags};
  const parts=rings(f,tile);
  const signature=key+'|'+f.type+'|'+JSON.stringify(parts);
  if(seen.has(signature))continue;
  if(f.type===1&&layer==='facilities'&&parts.length===1&&parts[0].length===1){
   elements.push({...base,...parts[0][0]});seen.add(signature);continue;
  }
  if(f.type===2&&['roads','railways','surfaces','facilities'].includes(layer)){
   for(const geometry of parts)if(geometry.length>=2)elements.push({...base,geometry});
   seen.add(signature);continue;
  }
  if(f.type===3){
   let shapes;
   try{shapes=polygons(parts)}catch(error){skipped.push({layer,key,reason:error.message});continue}
   if(layer==='buildings'){
    if(shapes.length!==1||shapes[0].inners.length||!tags.building){
     skipped.push({layer,key,reason:'shared building builder does not support this footprint'});continue;
    }
    elements.push({...base,geometry:shapes[0].outer});seen.add(signature);continue;
   }
   if(layer==='surfaces'){
    if(base.type==='relation')elements.push({...base,tags:{...tags,type:'multipolygon'},polygons:shapes});
    else if(shapes.length===1&&!shapes[0].inners.length)elements.push({...base,geometry:shapes[0].outer});
    else {skipped.push({layer,key,reason:'complex nonrelation surface unsupported'});continue}
    seen.add(signature);continue;
   }
   if(layer==='facilities'&&shapes.length===1&&!shapes[0].inners.length&&!tags.building){
    elements.push({...base,geometry:shapes[0].outer});seen.add(signature);continue;
   }
  }
  skipped.push({layer,key,reason:'geometry not supported by shared builder'});
 }
 // Display-only overlay: never release storage or expose this as an OSM original.
 const rendered=changes.length?planOsmChanges(elements,changes,{source:'new',containsPosition:p=>{
  try{const address=xyzAt(p.lat,p.lon);return address.x===tile.x&&address.y===tile.y;}catch{return false;}
 }}).elements:elements;
 const grid=createXyzSurfaceGrid(meta);
 return {map:{source:'OpenStreetMap contributors',tile:meta,elements:rendered},halfSize:grid.halfSize,skipped};
}
// Whole building footprints are replicated by the exporter. Pick one owner
// among the current ready/display tiles; clipped transport must not be deduplicated.
export function buildingOwners(tiles){
 const owners=new Map();
 for(const tile of [...tiles].sort((a,b)=>a.x-b.x||a.y-b.y)){
  const id=tileKey(tile.x,tile.y);
  for(const f of tile.layers.buildings||[]){
   const key=f.osmType+'/'+f.osmId;
   if(!owners.has(key))owners.set(key,id);
  }
 }
 return owners;
}
export async function createMvtBuildSteps(tile,options={}){
 const {ownsBuilding,changes, ...buildOptions}=options;
 const input=prepareMvtBuildInput(tile,{ownsBuilding,changes});
 const {createMapBuildSteps}=await import('./map-builder.js');
 return {tile:input.map.tile,skipped:input.skipped,steps:createMapBuildSteps(input.map,{...buildOptions,halfSize:input.halfSize})};
}
