import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';

// Use the exact independent Engine revision in CI, without fetching runtime
// CDN URLs or rewriting production source. Unexpected remote imports fail.
const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@9a855bbde04252eed3dfc571b5a3be3f4fcfeaa5/';
registerHooks({resolve(specifier,context,next){
 if(specifier.startsWith(prefix)){
  return next(pathToFileURL(join(process.cwd(),'.engine-ci',specifier.slice(prefix.length))).href,context);
 }
 return next(specifier,context);
}});
const {createMapBuildSteps}=await import('../komorebi3d/maps/map-builder.js');
const {createMapCoordinates}=await import('../komorebi3d/maps/map-coordinates.js');
const {createMeshGeometry}=await import('../.engine-ci/engine/graphics/renderer/MeshRenderSnapshot.js');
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
   progressiveFeatures.push(...b.mapFeatures);
   for(const feature of b.mapFeatures)assert(Array.isArray(feature.points)&&feature.points.length>=2);
   for(const m of b.meshes){if(!m.positions.length)continue;const g=createMeshGeometry({id:'test:'+count++,positions:m.positions,normals:m.normals,colors:m.colors});vertices+=g.vertexCount;}
   for(const s of b.buildingSlices||[]){
    assert(ids.has(s.osmKey));const m=b.meshes[s.meshIndex];assert(m);
    assert(s.start>=0&&s.end>s.start&&s.end<=m.positions.length);
    assert.equal(s.start%9,0);assert.equal(s.end%9,0);
   }
  }
  assert(count>0&&vertices>0);
  console.log(generation+'/'+tileId+': '+count+' meshes, '+vertices+' vertices');
 }
}
