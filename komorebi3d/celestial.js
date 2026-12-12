// Komorebi fixed civil date; all celestial geometry uses one inertial model.
import {solarSystemAt} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/universe/celestial/solar-system.js';
import {SUN_RADIUS_KM,MOON_RADIUS_KM,angularRadius} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/universe/celestial/kinematics.js';
import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/universe/coordinates/earth-wgs84.js';
import {createEllipsoidCoordinates} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/world/coordinates/ellipsoid.js';
import {createRotatingBodyFrame,createInertialObserverFrame} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/world/coordinates/rotating-body-frame.js';
import {worldToLocal,worldVectorToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@5f76b841e3ebc3f6465798570c77acf02ee61e77/engine/world/coordinates/local-frame.js';
export const CELESTIAL_DATE='2026-12-24',OBSERVER_LATITUDE=35.78444,OBSERVER_LONGITUDE=139.90061;
export const CELESTIAL_DISPLAY_SCALE=3.14;
export {SUN_RADIUS_KM,MOON_RADIUS_KM};
const midnight=Date.parse(CELESTIAL_DATE+'T00:00:00+09:00');
const coords=createEllipsoidCoordinates({semiMajorAxis:WGS84.semiMajorAxis/1000,flattening:WGS84.flattening});
const obj=([x,y,z])=>({x,y,z}),arr=({x,y,z})=>[x,y,z];
export function celestialAt(minutes,latitude=OBSERVER_LATITUDE,longitude=OBSERVER_LONGITUDE){
 if(!Number.isFinite(minutes))throw new TypeError('Invalid day minutes');
 // 1440 is the following midnight for guide sampling; the UI wraps separately.
 const system=solarSystemAt(midnight+minutes*60000);
 const body=createRotatingBodyFrame({origin:obj(system.earth.positionKm),rotationAngle:system.earth.rotationAngle});
 const frame=createInertialObserverFrame(body,coords.createGeodeticBasis({latitude,longitude}));
 function source(position,radius){
  const v=arr(worldToLocal(obj(position),frame)),distanceKm=Math.hypot(...v);
  return {direction:v.map(x=>x/distanceKm),distanceKm,angularRadius:angularRadius(radius,distanceKm)};
 }
 const basis=[[1,0,0],[0,1,0],[0,0,1]].map(v=>arr(worldVectorToLocal(obj(v),frame)));
 return {sun:source(system.sun.positionKm,SUN_RADIUS_KM),moon:source(system.moon.positionKm,MOON_RADIUS_KM),basis};
}
export const sunDirection=(minutes)=>celestialAt(minutes).sun.direction;
export const moonDirection=(minutes)=>celestialAt(minutes).moon.direction;
