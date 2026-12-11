import {createDaylightController} from './daylight.js';
import {STAR_FIELD,distantSourceBasis} from './distant-sky.js';
import {worldTimeAt} from './world-time.js';
import {solarPathTracks} from './solar-path-guide.js';
// A single world clock shared by every attached renderer. No DOM or game state.
export function createWorldEnvironment(){
 const daylight=createDaylightController(),renderers=new Set();
 let guides=true,time=worldTimeAt(daylight.getMinutes()),basis=distantSourceBasis(time.earthRotationAngle);
 function apply(renderer){daylight.apply(renderer);renderer.setDistantSources(STAR_FIELD.stars,basis);}
 return {
  getMinutes:daylight.getMinutes,getLighting:daylight.getLighting,getTime:()=>time,
  attach(renderer){renderer.setAtmosphereEnabled(true);apply(renderer);renderer.setSkyGuideTracks(guides?solarPathTracks:[]);renderers.add(renderer);return ()=>renderers.delete(renderer);},
  setMinutes(value){if(!daylight.setMinutes(value))return false;time=worldTimeAt(daylight.getMinutes());basis=distantSourceBasis(time.earthRotationAngle);for(const renderer of renderers)apply(renderer);return true;},
  setGuides(value){guides=Boolean(value);for(const renderer of renderers)renderer.setSkyGuideTracks(guides?solarPathTracks:[]);}
 };
}
