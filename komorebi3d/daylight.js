// Legacy compatibility lighting only.
import {sunDirection,celestialAt,MOON_RADIUS_KM} from './celestial.js';
export {sunDirection};
import {INITIAL_DAY_MINUTES,moonAt,MOON_DISPLAY_MULTIPLIER} from './celestial-clock.js';
export {INITIAL_DAY_MINUTES,moonAt,MOON_DISPLAY_MULTIPLIER};
const noon=sunDirection(INITIAL_DAY_MINUTES);
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
function color(a,b,t){
 return '#'+a.map((v,i)=>Math.round(mix(v,b[i],t)).toString(16).padStart(2,'0')).join('');
}
// Physical baseline, independent of apparent display size and ambient lighting.
// Approximate lunar geometric albedo and Lambert phase law; multiplier is the
// sole game-brightness control for reflected lunar light.
export const MOONLIGHT_MULTIPLIER=100000;
export function moonlightAt(minutes,multiplier=MOONLIGHT_MULTIPLIER,state=celestialAt(minutes)){
 if(!Number.isFinite(multiplier)||multiplier<0)throw new TypeError('Invalid moonlight multiplier');
 const {sun,moon}=state;
 const toSun=sun.direction.map((v,i)=>v*sun.distanceKm-moon.direction[i]*moon.distanceKm);
 const distance=Math.hypot(...toSun);
 const cosPhase=Math.max(-1,Math.min(1,-moon.direction.reduce((sum,v,i)=>sum+v*toSun[i],0)/distance));
 const phase=Math.acos(cosPhase);
 const phaseFactor=Math.max(0,(Math.sin(phase)+(Math.PI-phase)*Math.cos(phase))/Math.PI);
 // Body occlusion is evaluated at the receiving surface by Graphics.
 const above=Math.max(0,moon.direction[1]),elevation=Math.asin(above)*180/Math.PI;
 const airMass=1/(above+.50572*Math.pow(elevation+6.07995,-1.6364));
 const transmission=Math.exp(-.035*airMass);
 const ratio=.12*(MOON_RADIUS_KM/moon.distanceKm)**2*(sun.distanceKm/distance)**2;
 return {color:'#ffffff',direction:moon.direction,intensity:Math.min(16,.55*ratio*phaseFactor*transmission*multiplier)};
}
export function daylightAt(minutes,moonGain=MOONLIGHT_MULTIPLIER,state=celestialAt(minutes),solarLightColor=null){
 const direction=state.sun.direction,height=direction[1];
 // The sun emits in every direction at constant source strength.
 // Approximate atmospheric transmission along its ray, not clock-hour dimming.
 // Surface incidence is already calculated by the renderer's Lambert lighting.
 // Do not multiply by solar elevation a second time.
 const above=Math.max(0,height);
 const elevation=Math.asin(clamp(above))*180/Math.PI;
 const airMass=1/(above+.50572*Math.pow(elevation+6.07995,-1.6364));
 const noonElevation=Math.asin(noon[1])*180/Math.PI;
 const noonAirMass=1/(noon[1]+.50572*Math.pow(noonElevation+6.07995,-1.6364));
 const transmission=Math.min(1,Math.exp(-.035*(airMass-noonAirMass)));
 // Paired daylight appearance approximations for direct and diffuse light.
 // Neither is a calibrated human chromatic-adaptation model.
 // Direct sunlight: LUT trial (Play 10d0eb5, 2026-12-13) made noon
 // look yellow/late-afternoon-like; reverted in c65e202.
 // Diffuse skylight: raw sky-radiance trial (Play c16009a) made the
 // daytime city excessively blue; reverted in 0f19c17.
 // Keep both together until a validated common observer/display model
 // preserves natural daylight and the lightweight render path.
 // Direct color adds no light; diffuse intensity is solar-driven and
 // must remain zero without sunlight (no artificial night floor).
 const directSunNeutralBlend=smooth(height/.23);
 const directSunDisplayColor=color([255,155,87],[255,242,223],directSunNeutralBlend);
 const diffuseSkyNeutralBlend=smooth((height+.20)/.27);
 const diffuseSkyDisplayColor=color([150,173,220],[255,255,255],diffuseSkyNeutralBlend);
 const diffuseSkyIntensity=.60*diffuseSkyNeutralBlend;
 return {reflected:moonlightAt(minutes,moonGain,state),ambient:{
  color:diffuseSkyDisplayColor,
  intensity:diffuseSkyIntensity
 },directional:{
  ...(solarLightColor?{linearRgb:solarLightColor(height)}:{color:directSunDisplayColor}),
  intensity:.55*transmission,
  direction
 }};
}
export function createDaylightController(latitude,longitude){
 let minutes=INITIAL_DAY_MINUTES,moonGain=MOONLIGHT_MULTIPLIER,state=celestialAt(minutes,latitude,longitude),lighting,moon;
 function update(){lighting=daylightAt(minutes,moonGain,state);moon=moonAt(minutes,state);}
 update();
 return {
  getMinutes:()=>minutes,getLighting:()=>lighting,getBasis:()=>state.basis,
  setMinutes(value){
   if(!Number.isFinite(value))return false;
   const next=((Math.round(value)%1440)+1440)%1440;
   if(next===minutes)return false;
   minutes=next;state=celestialAt(minutes,latitude,longitude);update();return true;
  },
  setObserver(lat,lon){latitude=lat;longitude=lon;state=celestialAt(minutes,lat,lon);update();},
  setMoonGain(value){if(!Number.isFinite(value)||value<0)throw new RangeError('Invalid moon gain');if(value===moonGain)return false;moonGain=value;update();return true;},
  apply(renderer){if(renderer){renderer.setLighting(lighting);renderer.setMoon(moon);}}
 };
}
