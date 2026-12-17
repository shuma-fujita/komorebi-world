import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';

// Use the exact independent Engine revision in CI, without fetching runtime
// CDN URLs or rewriting production source. Unexpected remote imports fail.
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/';
registerHooks({resolve(specifier,context,next){
 if(specifier.startsWith(prefix)){
  return next(pathToFileURL(join(process.cwd(),'.engine-ci',specifier.slice(prefix.length))).href,context);
 }
 return next(specifier,context);
}});
const {createMapBuildSteps}=await import('../komorebi3d/maps/map-builder.js');
const {createMapCoordinates}=await import('../komorebi3d/maps/map-coordinates.js');
const {createMeshGeometry}=await import('../.engine-graphics-ci/engine/graphics/renderer/MeshRenderSnapshot.js');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
for(const generation of ['tiles-2km-geofabrik-previous','tiles-2km-geofabrik']){
 const root=join('komorebi3d/maps/data',generation),index=read(join(root,'index.json'));
 for(const tileId of ['0_0','-6_-4']){
  const file=index.tiles[tileId];
  assert.match(file,new RegExp('^tile_'+tileId+'_[0-9]{14}\\.json$'));
  const map=read(join(root,file));
  assert.equal(map.source,'OpenStreetMap contributors');
  assert.equal(map.tile.id,tileId);assert.equal(map.tile.sizeM,2000);
  const [gx,gy]=tileId.split('_').map(Number);
  assert.equal(map.tile.gridX,gx);assert.equal(map.tile.gridY,gy);
  const ids=new Set();
  for(const e of map.elements){const key=e.type+'/'+e.id;assert(!ids.has(key),'Duplicate OSM element '+key);ids.add(key);}
  const coordinates=createMapCoordinates(map.tile);
  for(const [x,z] of [[0,0],[-900,900],[900,-900]]){
   const point=coordinates.osmAt(x,z),roundtrip=coordinates.xy(point);
   assert(Math.hypot(roundtrip[0]-x,roundtrip[1]-z)<.01,'Coordinate roundtrip exceeds 1cm');
  }
  const steps=createMapBuildSteps(map,{halfSize:1000,timeBatched:true,splitPreparation:true});
  let count=0,vertices=0,control;const progressiveFeatures=[];
  for(;;){
   const step=steps.next(control);control=undefined;
   if(step.done){
    assert(step.value.counts.buildings>10);assert(step.value.counts.roads>10);
    assert(step.value.labels.length>0);
    assert(progressiveFeatures.length>0,'No progressive minimap data');
    assert.equal(progressiveFeatures.length,step.value.mapFeatures.length);
    assert.equal(new Set(progressiveFeatures).size,progressiveFeatures.length);
    for(const feature of step.value.mapFeatures)assert(progressiveFeatures.includes(feature));
    break;
   }
   if(step.value.type==='feature'&&step.value.processed%200===0)control={flush:true,playerX:0,playerZ:0};
   if(step.value.type!=='batch')continue;
   const b=step.value.batch;
   if(b.start===-1){for(const m of b.meshes){assert.equal(m.side,'front');assert(m.backOpacity>0&&m.backOpacity<1);}}
   progressiveFeatures.push(...b.mapFeatures);
   for(const feature of b.mapFeatures)assert(Array.isArray(feature.points)&&feature.points.length>=2);
   for(const m of b.meshes){if(!m.positions.length)continue;const g=createMeshGeometry({id:'test:'+count++,positions:m.positions,normals:m.normals,colors:m.colors,side:m.side,backOpacity:m.backOpacity});assert.equal(g.side,m.side);assert.equal(g.backOpacity,m.backOpacity);if(m.side==='front'&&!(b.start===-1&&m!==b.meshes[0]))for(let i=1;i<m.normals.length;i+=3)assert(m.normals[i]>0,'Ground winding must face upward');vertices+=g.vertexCount;}
   for(const s of b.buildingSlices||[]){
    assert(ids.has(s.osmKey));const m=b.meshes[s.meshIndex];assert(m);assert.equal(m.backOpacity,undefined,'Buildings must not inherit ground transparency');
    assert(s.start>=0&&s.end>s.start&&s.end<=m.positions.length);
    assert.equal(s.start%9,0);assert.equal(s.end%9,0);
   }
  }
  assert(count>0&&vertices>0);
  console.log(generation+'/'+tileId+': '+count+' meshes, '+vertices+' vertices');
 }
}

// Neighbor coverage is the union of wall rays, even when the midpoint is open.
{
 const {blockedBuildingWalls}=await import('../komorebi3d/maps/entrance-wall-selection.js');
 const p=[[0,0],[20,0],[20,10],[0,10]];
 const rect=(a,b)=>[[a,-1],[b,-1],[b,-4],[a,-4]];
 if(!blockedBuildingWalls(p,[rect(0,9),rect(13,19)]).has(0))throw Error('Neighbor gap must not expose a mostly blocked wall');
 if(blockedBuildingWalls(p,[rect(8,12)]).has(0))throw Error('Minor obstruction must not hide a whole wall');
 if(blockedBuildingWalls(p,[rect(0,7),rect(2,8)]).has(0))throw Error('Overlapping neighbors must not double count coverage');
 if(!blockedBuildingWalls(p,[rect(0,10)]).has(0))throw Error('Half coverage must hide a wall');
}
