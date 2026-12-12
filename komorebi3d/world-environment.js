import {createDaylightController} from './daylight.js';
import {STAR_FIELD} from './distant-sky.js';
import {OBSERVER_LATITUDE,OBSERVER_LONGITUDE} from './celestial.js';
import {worldTimeAt} from './world-time.js';
import {createSolarPathTracks} from './solar-path-guide.js';
// A single world clock shared by every attached renderer. No DOM or game state.
export function createWorldEnvironment({latitude=OBSERVER_LATITUDE,longitude=OBSERVER_LONGITUDE,physicalLighting=false}={}){
 function validate(lat,lon){if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180)throw new RangeError('Invalid observer coordinates');}
 validate(latitude,longitude);
 const daylight=createDaylightController(latitude,longitude),renderers=new Set();
 let guides=true,sunHalo=1,starGain=1,physicalMoonGain=1,time=worldTimeAt(daylight.getMinutes(),longitude),tracks=createSolarPathTracks(latitude,longitude);
 const physicalOwners=new Set();
 function apply(renderer){if(physicalOwners.has(renderer))return;daylight.apply(renderer);renderer.setDistantPoints(STAR_FIELD,daylight.getBasis());}
 function applyDisplay(renderer){renderer.setSunHaloGain(sunHalo);renderer.setStarGain(starGain);}
 return {
  physicalLighting,getMoonGain:()=>physicalMoonGain,getObserver:()=>({latitude,longitude}),getMinutes:daylight.getMinutes,getLighting:daylight.getLighting,getTime:()=>time,
  claimPhysical(renderer){
   if(!physicalLighting||!renderers.has(renderer))throw Error('Physical ownership requires an attached renderer');
   physicalOwners.add(renderer);
  },
  publishPhysicalGeometry(renderer,{moon,basis}){
   if(!physicalOwners.has(renderer))throw Error('Physical renderer is not owned');
   renderer.setMoon(moon);renderer.setDistantPoints(STAR_FIELD,basis);
  },
  releasePhysical(renderer){if(physicalOwners.delete(renderer)&&renderers.has(renderer))apply(renderer);},
  attach(renderer){renderer.setAtmosphereEnabled(true);apply(renderer);applyDisplay(renderer);renderer.setSkyGuideTracks(guides?tracks:[]);renderers.add(renderer);return ()=>{physicalOwners.delete(renderer);renderers.delete(renderer);};},
  setMinutes(value){if(!daylight.setMinutes(value))return false;time=worldTimeAt(daylight.getMinutes(),longitude);for(const renderer of renderers)apply(renderer);return true;},
  setStarObserver(lat,lon){validate(lat,lon);if(lat===latitude&&lon===longitude)return false;latitude=lat;longitude=lon;time=worldTimeAt(daylight.getMinutes(),longitude);daylight.setObserver(lat,lon);tracks=createSolarPathTracks(lat,lon);for(const renderer of renderers){apply(renderer);renderer.setSkyGuideTracks(guides?tracks:[]);}return true;},
  setUniverseSettings(settings){
   const {guides:nextGuides,sunHalo:nextSun,moonGain,starGain:nextStar}=settings;
   if(typeof nextGuides!=='boolean'||![nextSun,moonGain,nextStar].every(v=>Number.isFinite(v)&&v>=0))throw new TypeError('Invalid universe settings');
   const guideChanged=nextGuides!==guides,displayChanged=nextSun!==sunHalo||nextStar!==starGain;
   physicalMoonGain=moonGain;const moonChanged=daylight.setMoonGain(moonGain);guides=nextGuides;sunHalo=nextSun;starGain=nextStar;
   for(const renderer of renderers){if(guideChanged)renderer.setSkyGuideTracks(guides?tracks:[]);if(displayChanged)applyDisplay(renderer);if(moonChanged&&!physicalOwners.has(renderer))daylight.apply(renderer);}
  },
  setGuides(value){guides=Boolean(value);for(const renderer of renderers)renderer.setSkyGuideTracks(guides?tracks:[]);}
 };
}
