// Fixed repeating civil day, Matsudo, 2026-12-24 JST. No external runtime library.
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
export const SUN_DISTANCE_KM=147200000;
export const MOON_DISTANCE_KM=357000;
export const SUN_RADIUS_KM=695700;
export const MOON_RADIUS_KM=1737.4;
export const CELESTIAL_DISPLAY_SCALE=3.14;
const rad=Math.PI/180,lat=OBSERVER_LATITUDE*rad;
const sinLat=Math.sin(lat),cosLat=Math.cos(lat);
function wrap(minutes){
 if(!Number.isFinite(minutes))throw new TypeError('Invalid day minutes');
 return ((minutes%1440)+1440)%1440;
}
function direction(declination,hourAngle){
 const d=declination*rad,h=hourAngle;
 return [-Math.cos(d)*Math.sin(h),sinLat*Math.sin(d)+cosLat*Math.cos(d)*Math.cos(h),sinLat*Math.cos(d)*Math.cos(h)-cosLat*Math.sin(d)];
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
 const h=m>=set&&m<rise?h0+(m-set)*(2*Math.PI-2*h0)/(rise-set):
   2*Math.PI-h0+((m<set?m+1440:m)-rise)*(2*h0)/(1440+set-rise);
 return direction(d,h);
}
export function celestialAt(minutes){
 const sun=sunDirection(minutes),moon=moonDirection(minutes);
 return {sun:{direction:sun,distanceKm:SUN_DISTANCE_KM,angularRadius:Math.asin(SUN_RADIUS_KM/SUN_DISTANCE_KM)},
 moon:{direction:moon,distanceKm:MOON_DISTANCE_KM,angularRadius:Math.asin(MOON_RADIUS_KM/MOON_DISTANCE_KM)}};
}
