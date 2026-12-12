import {celestialAt,CELESTIAL_DISPLAY_SCALE} from './celestial.js';
export const INITIAL_DAY_MINUTES=720;
export const MOON_DISPLAY_MULTIPLIER=1;
export function moonAt(minutes,state=celestialAt(minutes)){
 const {sun,moon}=state;
 const toSun=sun.direction.map((v,i)=>v*sun.distanceKm-moon.direction[i]*moon.distanceKm);
 return {direction:moon.direction,toSun,angularRadius:moon.angularRadius*CELESTIAL_DISPLAY_SCALE*MOON_DISPLAY_MULTIPLIER};
}
export function createCelestialClock(latitude,longitude){
 let minutes=INITIAL_DAY_MINUTES,state=celestialAt(minutes,latitude,longitude);
 return {getMinutes:()=>minutes,getState:()=>state,
  setMinutes(value){if(!Number.isFinite(value))return false;const next=((Math.round(value)%1440)+1440)%1440;if(next===minutes)return false;minutes=next;state=celestialAt(minutes,latitude,longitude);return true;},
  setObserver(lat,lon){latitude=lat;longitude=lon;state=celestialAt(minutes,lat,lon);}
 };
}
