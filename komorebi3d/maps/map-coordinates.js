import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/universe/coordinates/earth-wgs84.js';
import {createLocalFrame,worldToLocal,localToWorld as localToEcef,frameToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/world/coordinates/local-frame.js';
import {createEllipsoidCoordinates} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/world/coordinates/ellipsoid.js';
import {createEllipsoidSurfaceChart} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/world/coordinates/ellipsoid-surface-chart.js';
import {createSurfaceFrame} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/world/coordinates/surface-frame.js';
const model=createEllipsoidCoordinates(WGS84);
const {createGeodeticBasis,geodeticToEcef,ecefToGeodetic}=model;
const geodeticToLocal=(point,frame)=>worldToLocal(geodeticToEcef(point),frame);
const localToGeodetic=(point,frame)=>ecefToGeodetic(localToEcef(point,frame));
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
 const grid=createTileGrid(tile),frame=createLocalFrame(createGeodeticBasis(grid.center));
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
 return {xy,gridXY:grid.xy,gridToSurface,localToSurface,osmAt,surfaceY,surfacePose,frame,curved:true};
}
