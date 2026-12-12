// World supplies the ellipsoid and the exact render-frame pose; Graphics
// handles per-camera ray occlusion. All lengths are metres.
import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/universe/coordinates/earth-wgs84.js';
import {createEllipsoidCoordinates} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/ellipsoid.js';
import {OBSERVER_LATITUDE,OBSERVER_LONGITUDE} from './celestial.js';
const model=createEllipsoidCoordinates(WGS84);
const arr=({x,y,z})=>[x,y,z];
export function skyOccluderFor(coordinates){
 const f=coordinates?.frame??model.createGeodeticBasis({latitude:OBSERVER_LATITUDE,longitude:OBSERVER_LONGITUDE});
 return {origin:arr(f.origin),axes:[arr(f.east),arr(f.up),arr(f.south)],radii:[WGS84.semiMajorAxis,WGS84.semiMajorAxis,WGS84.semiMinorAxis]};
}
