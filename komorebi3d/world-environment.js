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
 let diffuseSky=null,faintStars=null;
 let guides=true,sunHalo=1,starGain=1,diffuseGain=1,time=worldTimeAt(daylight.getMinutes(),longitude),basis=distantSourceBasis(time.localSiderealAngle,latitude);
 function applyStars(renderer){renderer.setDistantPoints(STAR_FIELD,basis);if(diffuseSky)renderer.setDiffuseSky(diffuseSky,basis);if(faintStars)renderer.setFaintPoints(faintStars,basis);}
 function apply(renderer){daylight.apply(renderer);applyStars(renderer);}
 function applyDisplay(renderer){renderer.setSunHaloGain(sunHalo);renderer.setStarGain(starGain);renderer.setDiffuseGain(diffuseGain);}
 return {
  getMinutes:daylight.getMinutes,getLighting:daylight.getLighting,getTime:()=>time,
  attach(renderer){renderer.setAtmosphereEnabled(true);apply(renderer);applyDisplay(renderer);renderer.setSkyGuideTracks(guides?solarPathTracks:[]);renderers.add(renderer);return ()=>renderers.delete(renderer);},
  setMinutes(value){if(!daylight.setMinutes(value))return false;time=worldTimeAt(daylight.getMinutes(),longitude);basis=distantSourceBasis(time.localSiderealAngle,latitude);for(const renderer of renderers)apply(renderer);return true;},
  setFaintStars(stars){faintStars=stars;for(const renderer of renderers)renderer.setFaintPoints(stars,basis);},
  setDiffuseSky(map){diffuseSky=map;for(const renderer of renderers)renderer.setDiffuseSky(map,basis);},
  setStarObserver(lat,lon){validate(lat,lon);if(lat===latitude&&lon===longitude)return false;latitude=lat;longitude=lon;time=worldTimeAt(daylight.getMinutes(),longitude);basis=distantSourceBasis(time.localSiderealAngle,latitude);for(const renderer of renderers)applyStars(renderer);return true;},
  setUniverseSettings(settings){
   const {guides:nextGuides,sunHalo:nextSun,moonGain,starGain:nextStar,diffuseGain:nextDiffuse=1}=settings;
   if(typeof nextGuides!=='boolean'||![nextSun,moonGain,nextStar,nextDiffuse].every(v=>Number.isFinite(v)&&v>=0))throw new TypeError('Invalid universe settings');
   const guideChanged=nextGuides!==guides,displayChanged=nextSun!==sunHalo||nextStar!==starGain||nextDiffuse!==diffuseGain;
   const moonChanged=daylight.setMoonGain(moonGain);guides=nextGuides;sunHalo=nextSun;starGain=nextStar;diffuseGain=nextDiffuse;
   for(const renderer of renderers){if(guideChanged)renderer.setSkyGuideTracks(guides?solarPathTracks:[]);if(displayChanged)applyDisplay(renderer);if(moonChanged)daylight.apply(renderer);}
  },
  setGuides(value){guides=Boolean(value);for(const renderer of renderers)renderer.setSkyGuideTracks(guides?solarPathTracks:[]);}
 };
}
