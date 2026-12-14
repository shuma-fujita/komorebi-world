import {daylightAt,MOONLIGHT_MULTIPLIER} from './daylight.js';
import {createCelestialClock,moonAt} from './celestial-clock.js';
import {STAR_FIELD} from './distant-sky.js';
import {OBSERVER_LATITUDE,OBSERVER_LONGITUDE} from './celestial.js';
import {worldTimeAt} from './world-time.js';
import {createSolarPathTracks} from './solar-path-guide.js';
// A single world clock shared by every attached renderer. No DOM or game state.
export function createWorldEnvironment({latitude=OBSERVER_LATITUDE,longitude=OBSERVER_LONGITUDE,physicalLighting=false,skyFusionFrame=null,solarLightColor=null,skyAmbient=null}={}){
 function validate(lat,lon){if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180)throw new RangeError('Invalid observer coordinates');}
 validate(latitude,longitude);
 const clock=createCelestialClock(latitude,longitude),renderers=new Set();
 let legacyGain=MOONLIGHT_MULTIPLIER,legacyCache=null;
 const fusionKeys=new WeakMap();
 function legacyLighting(){if(!legacyCache){const lighting=daylightAt(clock.getMinutes(),legacyGain,clock.getState(),solarLightColor);legacyCache=skyAmbient?{...lighting,ambient:skyAmbient(lighting.directional.direction)}:lighting;}return legacyCache;}
 let publishedLighting=null;
 let guides=true,sunHalo=1,sunHaloRadius=4.2,starGain=1,physicalMoonGain=1,time=worldTimeAt(clock.getMinutes(),longitude),tracks=createSolarPathTracks(clock.getState());
 const physicalOwners=new Set();
 function apply(renderer){if(physicalOwners.has(renderer))return;const lighting=legacyLighting();renderer.setLighting(lighting);if(skyFusionFrame){const sun=lighting.directional.direction,key=sun.join(',');if(fusionKeys.get(renderer)!==key){renderer.setSkyRadiance(skyFusionFrame(sun));fusionKeys.set(renderer,key);}}renderer.setMoon(moonAt(clock.getMinutes(),clock.getState()));renderer.setDistantPoints(STAR_FIELD,clock.getState().basis);}
 function applyDisplay(renderer){renderer.setSunHaloGain(sunHalo);renderer.setSunHaloRadius?.(sunHaloRadius);renderer.setStarGain(starGain);}
 return {
  physicalLighting,getMoonGain:()=>physicalMoonGain,getObserver:()=>({latitude,longitude}),getMinutes:clock.getMinutes,getLighting:()=>physicalLighting?publishedLighting:legacyLighting(),getTime:()=>time,
  claimPhysical(renderer){
   if(!physicalLighting||!renderers.has(renderer))throw Error('Physical ownership requires an attached renderer');
   physicalOwners.add(renderer);
  },
  publishPhysicalGeometry(renderer,{moon,basis,lighting}){
   if(!physicalOwners.has(renderer))throw Error('Physical renderer is not owned');
   renderer.setMoon(moon);renderer.setDistantPoints(STAR_FIELD,basis);if(lighting)publishedLighting=lighting;
  },
  releasePhysical(renderer){if(physicalOwners.delete(renderer)&&renderers.has(renderer))apply(renderer);},
  attach(renderer,{physical=false}={}){if(physical&&!physicalLighting)throw Error('Physical mode disabled');renderer.setAtmosphereEnabled(true);if(physical)physicalOwners.add(renderer);else apply(renderer);applyDisplay(renderer);renderer.setSkyGuideTracks(guides?tracks:[]);renderers.add(renderer);return ()=>{physicalOwners.delete(renderer);renderers.delete(renderer);};},
  setMinutes(value){if(!clock.setMinutes(value))return false;legacyCache=null;time=worldTimeAt(clock.getMinutes(),longitude);tracks=createSolarPathTracks(clock.getState());for(const renderer of renderers){apply(renderer);if(guides)renderer.setSkyGuideTracks(tracks);}return true;},
  setStarObserver(lat,lon){validate(lat,lon);if(lat===latitude&&lon===longitude)return false;latitude=lat;longitude=lon;time=worldTimeAt(clock.getMinutes(),longitude);clock.setObserver(lat,lon);legacyCache=null;tracks=createSolarPathTracks(clock.getState());for(const renderer of renderers){apply(renderer);renderer.setSkyGuideTracks(guides?tracks:[]);}return true;},
  setUniverseSettings(settings){
   const {guides:nextGuides,sunHalo:nextSun,sunHaloRadius:nextRadius=4.2,moonGain,starGain:nextStar}=settings;
   if(typeof nextGuides!=='boolean'||![nextSun,moonGain,nextStar].every(v=>Number.isFinite(v)&&v>=0))throw new TypeError('Invalid universe settings');
   if(!Number.isFinite(nextRadius)||nextRadius<1||nextRadius>8)throw new RangeError('Invalid halo radius');
   const guideChanged=nextGuides!==guides,displayChanged=nextSun!==sunHalo||nextRadius!==sunHaloRadius||nextStar!==starGain;
   physicalMoonGain=moonGain;const moonChanged=legacyGain!==moonGain;legacyGain=moonGain;if(moonChanged)legacyCache=null;guides=nextGuides;sunHalo=nextSun;sunHaloRadius=nextRadius;starGain=nextStar;
   for(const renderer of renderers){if(guideChanged)renderer.setSkyGuideTracks(guides?tracks:[]);if(displayChanged)applyDisplay(renderer);if(moonChanged&&!physicalOwners.has(renderer))apply(renderer);}
  },
  setGuides(value){guides=Boolean(value);for(const renderer of renderers)renderer.setSkyGuideTracks(guides?tracks:[]);}
 };
}
