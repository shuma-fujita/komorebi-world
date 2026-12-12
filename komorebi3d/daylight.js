// Komorebi time-to-light policy; celestial geometry is independent.
import {sunDirection,celestialAt,CELESTIAL_DISPLAY_SCALE,MOON_RADIUS_KM} from './celestial.js';
export {sunDirection};
export const INITIAL_DAY_MINUTES=720;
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
 // Fraction of the apparent physical disc above a flat geometric horizon.
 const x=Math.max(-1,Math.min(1,Math.asin(moon.direction[1])/moon.angularRadius));
 const visible=(Math.acos(-x)+x*Math.sqrt(Math.max(0,1-x*x)))/Math.PI;
 const above=Math.max(0,moon.direction[1]),elevation=Math.asin(above)*180/Math.PI;
 const airMass=1/(above+.50572*Math.pow(elevation+6.07995,-1.6364));
 const transmission=Math.exp(-.035*airMass);
 const ratio=.12*(MOON_RADIUS_KM/moon.distanceKm)**2*(sun.distanceKm/distance)**2;
 return {color:'#ffffff',direction:moon.direction,intensity:Math.min(16,.55*ratio*phaseFactor*visible*transmission*multiplier)};
}
export function daylightAt(minutes,moonGain=MOONLIGHT_MULTIPLIER,state=celestialAt(minutes)){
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
 // Smooth geometric horizon occlusion; the sky remains lit around the horizon.
 const visible=smooth(height/.008);
 const skyLight=smooth((height+.20)/.27);
 const warmth=smooth(height/.23);
 return {reflected:moonlightAt(minutes,moonGain,state),ambient:{
  color:color([150,173,220],[255,255,255],skyLight),
  intensity:mix(.14,.60,skyLight)
 },directional:{
  color:color([255,155,87],[255,242,223],warmth),
  intensity:.55*transmission*visible,
  direction
 }};
}
// Independent moon state; incoming light is the vector from moon to sun.
// Match the existing visual solar radius, with a separately adjustable moon multiplier.
export const MOON_DISPLAY_MULTIPLIER=1;
export function moonAt(minutes,state=celestialAt(minutes)){
 const {sun,moon}=state;
 const toSun=sun.direction.map((v,i)=>v*sun.distanceKm-moon.direction[i]*moon.distanceKm);
 return {direction:moon.direction,toSun,angularRadius:moon.angularRadius*CELESTIAL_DISPLAY_SCALE*MOON_DISPLAY_MULTIPLIER};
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
