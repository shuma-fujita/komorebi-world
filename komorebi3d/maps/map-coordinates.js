import {createGeodeticBasis,geodeticToEcef,ecefToGeodetic,WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@7e89a18d7fe96211f599e5a7cf3e1f25d3f43bf1/engine/universe/coordinates/earth-wgs84.js';
import {createLocalFrame,worldToLocal,localToWorld as localToEcef} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@7e89a18d7fe96211f599e5a7cf3e1f25d3f43bf1/engine/world/coordinates/local-frame.js';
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
 const {semiMajorAxis:a,semiMinorAxis:b}=WGS84;
 const a2=a*a,b2=b*b,up=frame.up;
 const metric=(v,w)=>(v.x*w.x+v.y*w.y)/a2+v.z*w.z/b2;
 const aa=metric(up,up);
 // Intersect a line parallel to local up with the ellipsoid. The stable
 // quadratic root is the one close to the tangent plane, not the far side.
 function surfaceY(x,z){
  const q=localToEcef({x,y:0,z},frame);
  const bb=2*metric(q,up),cc=metric(q,q)-1;
  const disc=bb*bb-4*aa*cc;
  if(!(disc>=0))throw new RangeError('surface outside local ellipsoid chart');
  return -2*cc/(bb+Math.sqrt(disc));
 }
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
 return {xy,gridXY:grid.xy,gridToSurface,localToSurface,osmAt,surfaceY,frame,curved:true};
}
