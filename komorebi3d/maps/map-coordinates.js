import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/universe/coordinates/earth-wgs84.js';
import {createLocalFrame,worldToLocal,localToWorld as localToEcef,frameToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/local-frame.js';
import {createEllipsoidCoordinates} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/ellipsoid.js';
import {createEllipsoidSurfaceChart} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/ellipsoid-surface-chart.js';
import {createSurfaceFrame} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/surface-frame.js';
import {createSurfaceMotion} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/surface-motion.js';
const model=createEllipsoidCoordinates(WGS84);
const motion=createSurfaceMotion(model);
const {createGeodeticBasis,geodeticToEcef,ecefToGeodetic}=model;
const geodeticToLocal=(point,frame)=>worldToLocal(geodeticToEcef(point),frame);
const localToGeodetic=(point,frame)=>ecefToGeodetic(localToEcef(point,frame));
import {createXyzSurfaceGrid} from './xyz-surface-grid.js';
import {createTileGrid} from './tile-grid.js?v=wgs84-grid-20261210';

// OSM coordinates and all non-surface geometry share the tile's east/up/south
// tangent frame. Grid-space is used ONLY for clipping land/water at the exact
// EPSG:6677 boundary. Legacy unindexed fixtures retain the planar convention.
export function createMapCoordinates(tile,center={latitude:35.78444,longitude:139.90061}){
 if(!tile){
  const scale=111320*Math.cos(center.latitude*Math.PI/180);
  const xy=p=>[(p.lon-center.longitude)*scale,-(p.lat-center.latitude)*111320];
  return {xy,gridXY:xy,osmAt:(x,z)=>({lon:center.longitude+x/scale,lat:center.latitude-z/111320}),curved:false};
 }
 const grid=tile.scheme==='xyz'?createXyzSurfaceGrid(tile):createTileGrid(tile);
 return createMapCoordinateFrame(grid.center,grid);
}
// Fixed physical chart for streaming maps; XYZ is only a tile address.
export function createMapCoordinateFrame(center,grid=null){
 const frame=createLocalFrame(createGeodeticBasis(center));
 const {surfaceY}=createEllipsoidSurfaceChart(WGS84,frame);
 const xy=p=>{
  if(!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon)||Math.abs(p.lat)>90||Math.abs(p.lon)>180)return [NaN,NaN];
  const q=geodeticToLocal({latitude:p.lat,longitude:p.lon},frame);
  return [q.x,q.z];
 };
 // Bounded cache: scan-band and grid-cell triangles reuse many vertices.
 const cache=new Map();
 function gridToSurface([x,y,z]){
  const key=x+','+z;
  let g=cache.get(key);
  if(!g){
   if(!grid)throw Error('Surface clipping grid required');
   g=grid.geodetic(x,z);
   if(cache.size>=8192)cache.clear();
   cache.set(key,g);
  }
  const q=geodeticToLocal({...g,height:y},frame);
  return [q.x,q.y,q.z];
 }
 function localToSurface([x,y,z]){return [x,surfaceY(x,z)+y,z];}
 function osmAt(x,z){
  const q=localToGeodetic({x,y:surfaceY(x,z),z},frame);
  return {lat:q.latitude,lon:q.longitude};
 }
 function surfacePose(x,z){
  const {lat,lon}=osmAt(x,z);
  const pose=frameToLocal(createSurfaceFrame(model,{latitude:lat,longitude:lon}),frame);
  const axis=v=>[v.x,v.y,v.z];
  // Preserve chart anchor exactly; the inverse geodetic calculation may round.
  return {x,z,y:surfaceY(x,z),east:axis(pose.east),up:axis(pose.up),south:axis(pose.south)};
 }
 // The chart is an address for a surface location, not an elevated Cartesian
 // position. Elevation is ellipsoidal height; the canonical position is ECEF.
 function positionAt(x,z,height=0){
  const {lat,lon}=osmAt(x,z);
  return motion.positionAt({latitude:lat,longitude:lon,height});
 }
 function chartAt(position){
  const {latitude,longitude,height}=motion.pointAt(position);
  const [x,z]=xy({lat:latitude,lon:longitude});
  return {x,z,height};
 }
 function advance(position,displacement){return motion.advance(position,displacement);}
 function poseAt(position){return motion.poseIn(position,frame);}
 function renderPosition(position){return motion.positionIn(position,frame);}
 return {xy,gridXY:grid?.xy??xy,gridToSurface,localToSurface,osmAt,surfaceY,surfacePose,frame,curved:true,positionAt,chartAt,advance,poseAt,renderPosition};
}
