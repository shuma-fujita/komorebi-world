import {createDaylightController} from './daylight.js';
import {STAR_FIELD,distantSourceBasis} from './distant-sky.js';
import {OBSERVER_LATITUDE,OBSERVER_LONGITUDE} from './celestial.js';
import {worldTimeAt} from './world-time.js';
import {solarPathTracks} from './solar-path-guide.js';
// A single world clock shared by every attached renderer. No DOM or game state.
export function createWorldEnvironment({latitude=OBSERVER_LATITUDE,longitude=OBSERVER_LONGITUDE}={}){
 function validate(lat,lon){if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180)throw new RangeError('Invalid observer coordinates');}
 validate(latitude,longitude);
 const daylight=createDaylightController(),renderers=new Set();
 let guides=true,time=worldTimeAt(daylight.getMinutes(),longitude),basis=distantSourceBasis(time.localSiderealAngle,latitude);
 function apply(renderer){daylight.apply(renderer);renderer.setDistantPoints(STAR_FIELD,basis);}
 return {
  getMinutes:daylight.getMinutes,getLighting:daylight.getLighting,getTime:()=>time,
  attach(renderer){renderer.setAtmosphereEnabled(true);apply(renderer);renderer.setSkyGuideTracks(guides?solarPathTracks:[]);renderers.add(renderer);return ()=>renderers.delete(renderer);},
  setMinutes(value){if(!daylight.setMinutes(value))return false;time=worldTimeAt(daylight.getMinutes(),longitude);basis=distantSourceBasis(time.localSiderealAngle,latitude);for(const renderer of renderers)apply(renderer);return true;},
  setStarObserver(lat,lon){validate(lat,lon);if(lat===latitude&&lon===longitude)return false;latitude=lat;longitude=lon;time=worldTimeAt(daylight.getMinutes(),longitude);basis=distantSourceBasis(time.localSiderealAngle,latitude);for(const renderer of renderers)renderer.setDistantPoints(STAR_FIELD,basis);return true;},
  setGuides(value){guides=Boolean(value);for(const renderer of renderers)renderer.setSkyGuideTracks(guides?solarPathTracks:[]);}
 };
}
