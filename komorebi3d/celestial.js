// Fixed repeating civil day, Matsudo, 2026-12-24 JST. Fixed game configuration; common calculations are delegated to Engine.
// x east, y up, z south. Approximate daily paths, not a general ephemeris.
// Sun: Matsudo transit 11:40, altitude 30.8 degrees.
// https://hinodejikan.jp/chiba/matsudo/
// Moon: nearby NAOJ Tokyo/Chiba tables: rise 16:33-34, set 06:54-56,
// adjacent transits 23:09-10 (Dec 23), 00:16-18 (Dec 25), altitudes 81.8/80.5.
// https://eco.mtk.nao.ac.jp/koyomi/dni/2026/m1312.html.en
// The moon moves slower than the sun; a single fixed 24h circle cannot match
// both daily crossings. Use two smooth angular-rate segments, continuous at midnight.
export const CELESTIAL_DATE='2026-12-24';
export const OBSERVER_LATITUDE=35.78444;
export const OBSERVER_LONGITUDE=139.90061;
export const SUN_DISTANCE_KM=147200000;
export const MOON_DISTANCE_KM=357000;
import {SUN_RADIUS_KM,MOON_RADIUS_KM,angularRadius,equatorialDirection,twoArcAngle} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/universe/celestial/kinematics.js';
import {worldVectorToLocal,createLocalFrame} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/local-frame.js';
export {SUN_RADIUS_KM,MOON_RADIUS_KM};
export const CELESTIAL_DISPLAY_SCALE=3.14;
const rad=Math.PI/180,lat=OBSERVER_LATITUDE*rad;
const sinLat=Math.sin(lat),cosLat=Math.cos(lat);
function wrap(minutes){
 if(!Number.isFinite(minutes))throw new TypeError('Invalid day minutes');
 return ((minutes%1440)+1440)%1440;
}
// Equatorial axes from Universe, mapped to the existing observer tangent frame.
const observerFrame=createLocalFrame({origin:{x:0,y:0,z:0},east:{x:0,y:0,z:-1},up:{x:cosLat,y:sinLat,z:0},south:{x:sinLat,y:-cosLat,z:0}});
function direction(declination,hourAngle){
 const [x,y,z]=equatorialDirection(declination*rad,hourAngle);
 const v=worldVectorToLocal({x,y,z},observerFrame);
 return [v.x,v.y,v.z];
}
export function sunDirection(minutes){
 return direction(OBSERVER_LATITUDE+30.8-90,(wrap(minutes)-700)*Math.PI/720);
}
export function moonDirection(minutes){
 const m=wrap(minutes);
 // Apparent-horizon events are close to geometric center crossings; fit the
 // geometric path to the rounded local times and mean adjacent transit altitude.
 const d=OBSERVER_LATITUDE+81.15-90;
 const h0=Math.acos(-Math.tan(lat)*Math.tan(d*rad));
 const set=415,rise=993;
 // Positive hour angle at set, negative (modulo 2pi) at rise.
 // Interpolate angular speed between the two arcs; midnight is inside the visible arc.
 const h=twoArcAngle(m,{period:1440,start:set,end:rise,angle:h0});
 return direction(d,h);
}
export function celestialAt(minutes){
 const sun=sunDirection(minutes),moon=moonDirection(minutes);
 return {sun:{direction:sun,distanceKm:SUN_DISTANCE_KM,angularRadius:angularRadius(SUN_RADIUS_KM,SUN_DISTANCE_KM)},
 moon:{direction:moon,distanceKm:MOON_DISTANCE_KM,angularRadius:angularRadius(MOON_RADIUS_KM,MOON_DISTANCE_KM)}};
}
