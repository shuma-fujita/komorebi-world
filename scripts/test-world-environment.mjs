import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const engineRefs=new Map([['396cc0a8b9ed0c19948e972df481989b8d17b975','.engine-ci'],['1f10ada8424b24eaf3e04b5d5b57396797e9be04','.engine-stars-ci']]);
registerHooks({resolve(specifier,context,next){for(const [ref,dir] of engineRefs){const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@'+ref+'/';if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),dir,specifier.slice(prefix.length))).href,context);}return next(specifier,context);}});
const {createWorldEnvironment}=await import('../komorebi3d/world-environment.js');
const {celestialAt}=await import('../komorebi3d/celestial.js');
const {distantSourceBasis}=await import('../komorebi3d/distant-sky.js');
// Independent reference: legacy fixed-day model, retained here solely to protect migration fidelity.
const legacy="// Fixed repeating civil day, Matsudo, 2026-12-24 JST. No external runtime library.\n// x east, y up, z south. Approximate daily paths, not a general ephemeris.\n// Sun: Matsudo transit 11:40, altitude 30.8 degrees.\n// https://hinodejikan.jp/chiba/matsudo/\n// Moon: nearby NAOJ Tokyo/Chiba tables: rise 16:33-34, set 06:54-56,\n// adjacent transits 23:09-10 (Dec 23), 00:16-18 (Dec 25), altitudes 81.8/80.5.\n// https://eco.mtk.nao.ac.jp/koyomi/dni/2026/m1312.html.en\n// The moon moves slower than the sun; a single fixed 24h circle cannot match\n// both daily crossings. Use two smooth angular-rate segments, continuous at midnight.\nexport const CELESTIAL_DATE='2026-12-24';\nexport const OBSERVER_LATITUDE=35.78444;\nexport const SUN_DISTANCE_KM=147200000;\nexport const MOON_DISTANCE_KM=357000;\nexport const SUN_RADIUS_KM=695700;\nexport const MOON_RADIUS_KM=1737.4;\nexport const CELESTIAL_DISPLAY_SCALE=3.14;\nconst rad=Math.PI/180,lat=OBSERVER_LATITUDE*rad;\nconst sinLat=Math.sin(lat),cosLat=Math.cos(lat);\nfunction wrap(minutes){\n if(!Number.isFinite(minutes))throw new TypeError('Invalid day minutes');\n return ((minutes%1440)+1440)%1440;\n}\nfunction direction(declination,hourAngle){\n const d=declination*rad,h=hourAngle;\n return [-Math.cos(d)*Math.sin(h),sinLat*Math.sin(d)+cosLat*Math.cos(d)*Math.cos(h),sinLat*Math.cos(d)*Math.cos(h)-cosLat*Math.sin(d)];\n}\nexport function sunDirection(minutes){\n return direction(OBSERVER_LATITUDE+30.8-90,(wrap(minutes)-700)*Math.PI/720);\n}\nexport function moonDirection(minutes){\n const m=wrap(minutes);\n // Apparent-horizon events are close to geometric center crossings; fit the\n // geometric path to the rounded local times and mean adjacent transit altitude.\n const d=OBSERVER_LATITUDE+81.15-90;\n const h0=Math.acos(-Math.tan(lat)*Math.tan(d*rad));\n const set=415,rise=993;\n // Positive hour angle at set, negative (modulo 2pi) at rise.\n // Interpolate angular speed between the two arcs; midnight is inside the visible arc.\n const h=m>=set&&m<rise?h0+(m-set)*(2*Math.PI-2*h0)/(rise-set):\n   2*Math.PI-h0+((m<set?m+1440:m)-rise)*(2*h0)/(1440+set-rise);\n return direction(d,h);\n}\nexport function celestialAt(minutes){\n const sun=sunDirection(minutes),moon=moonDirection(minutes);\n return {sun:{direction:sun,distanceKm:SUN_DISTANCE_KM,angularRadius:Math.asin(SUN_RADIUS_KM/SUN_DISTANCE_KM)},\n moon:{direction:moon,distanceKm:MOON_DISTANCE_KM,angularRadius:Math.asin(MOON_RADIUS_KM/MOON_DISTANCE_KM)}};\n}\n";
const previous=await import('data:text/javascript;base64,'+Buffer.from(legacy).toString('base64'));
for(let minute=0;minute<1440;minute++){
 const a=celestialAt(minute),b=previous.celestialAt(minute);
 for(const body of ['sun','moon']){
  assert.equal(a[body].distanceKm,b[body].distanceKm);
  assert.ok(Math.abs(a[body].angularRadius-b[body].angularRadius)<1e-12);
  a[body].direction.forEach((v,i)=>assert.ok(Math.abs(v-b[body].direction[i])<1e-12,body+' minute '+minute));
 }
}
import assert from 'node:assert/strict';
const env=createWorldEnvironment();
function fake(){return {setFaintPoints(stars,basis){this.faint=stars;this.faintBasis=basis;},setDiffuseGain(v){this.diffuseGain=v;},setDiffuseSky(map,basis){this.diffuse=map;this.diffuseBasis=basis;},setSunHaloGain(v){this.sunHalo=v;},setStarGain(v){this.starGain=v;},setDistantPoints(stars,basis){this.stars=stars;this.basis=basis;},setLighting(v){this.lighting=v;},setMoon(v){this.moon=v;},setAtmosphereEnabled(v){this.atmosphere=v;},setSkyGuideTracks(v){this.tracks=v;}};}
const a=fake(),b=fake();const off=env.attach(a);env.attach(b);assert.equal(env.getMinutes(),720);assert(a.atmosphere&&b.atmosphere);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert(env.setMinutes(0));assert.equal(env.getMinutes(),0);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert.equal(a.lighting.directional.intensity,0);assert(a.lighting.reflected.intensity>=0);env.setGuides(false);assert.deepEqual(a.tracks,[]);off();const saved=a.lighting;env.setMinutes(720);assert.equal(a.lighting,saved);assert(b.lighting.directional.intensity>0);console.log('World environment synchronization PASS');

// Fixed-date clock is independent of host timezone and preserves rewind semantics.
const initial=env.getTime();assert.equal(initial.civilDate,'2026-12-24');assert.equal(initial.epochMs,Date.UTC(2026,11,24,3));
env.setMinutes(1439);const late=env.getTime();env.setMinutes(1440);const early=env.getTime();
assert.equal(early.civilDate,late.civilDate);assert.equal(late.epochMs-early.epochMs,1439*60000);
assert.equal(early.epochMs,Date.UTC(2026,11,23,15));
env.setMinutes(1);const next=env.getTime();assert.ok(Math.abs((next.earthRotationAngle-early.earthRotationAngle+2*Math.PI)%(2*Math.PI)-2*Math.PI*60/86164.0905)<1e-8);
assert.equal(env.setMinutes(NaN),false);assert.equal(env.getTime(),next);

// Orthonormal inertial basis, westward daily motion, shared immutable source data.
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
for(const angle of [0,.4,Math.PI,2*Math.PI]){
 const basis=distantSourceBasis(angle);
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert.ok(Math.abs(dot(basis[i],basis[j])-(i===j?1:0))<1e-12);
}
assert.ok(distantSourceBasis(.1,0)[0][0]<0);
assert.equal(a.stars,b.stars);assert.ok(Object.isFrozen(b.stars));
const stars=b.stars,basis=b.basis;env.setMinutes(2);assert.equal(b.stars,stars);assert.notDeepEqual(b.basis,basis);assert.equal(a.stars,stars);
const c=fake();env.attach(c);assert.equal(c.stars,b.stars);assert.deepEqual(c.basis,b.basis);

assert.equal(stars.length,5070);
assert.equal(new Set(stars.map(s=>s.id)).size,5070);
const before=b.basis;assert(env.setStarObserver(45,145));assert.equal(b.stars,stars);assert.notDeepEqual(b.basis,before);assert.equal(env.setStarObserver(45,145),false);
const north=b.basis[1];assert.ok(Math.abs(north[1]-Math.sin(Math.PI/4))<1e-12);
assert(env.setStarObserver(24,123));assert.equal(b.stars,stars);assert.ok(Math.abs(b.basis[1][1]-Math.sin(24*Math.PI/180))<1e-12);
assert.throws(()=>env.setStarObserver(100,0));

// Display gains are independent of light sources; late attachments inherit the settings.
env.setMinutes(0);const original=b.lighting,field=b.stars;
env.setUniverseSettings({guides:false,sunHalo:0,moonGain:200000,starGain:5});
assert.deepEqual(b.lighting.directional,original.directional);assert.deepEqual(b.lighting.ambient,original.ambient);assert.ok(b.lighting.reflected.intensity>original.reflected.intensity);assert.equal(b.stars,field);assert.equal(b.sunHalo,0);assert.equal(b.starGain,5);assert.deepEqual(b.tracks,[]);
const later=fake();env.attach(later);assert.deepEqual(later.lighting,b.lighting);assert.equal(later.sunHalo,b.sunHalo);assert.equal(later.starGain,b.starGain);assert.deepEqual(later.tracks,[]);
env.setMinutes(1);assert.equal(b.sunHalo,0);assert.equal(b.starGain,5);assert.equal(b.stars,field);

const diffuse={width:2,height:2,samples:new Uint16Array([0,100,200,65535])};
env.setDiffuseSky(diffuse);assert.equal(b.diffuse,diffuse);assert.deepEqual(b.diffuseBasis,b.basis);env.setMinutes(42);assert.equal(b.diffuse,diffuse);assert.deepEqual(b.diffuseBasis,b.basis);const attached=fake();env.attach(attached);assert.equal(attached.diffuse,diffuse);assert.deepEqual(attached.diffuseBasis,b.basis);env.setStarObserver(30,135);assert.deepEqual(attached.diffuseBasis,attached.basis);

env.setUniverseSettings({guides:false,sunHalo:1,moonGain:100000,starGain:0,diffuseGain:5});assert.equal(b.starGain,0);assert.equal(b.diffuseGain,5);env.setUniverseSettings({guides:false,sunHalo:1,moonGain:100000,starGain:3,diffuseGain:0});assert.equal(b.starGain,3);assert.equal(b.diffuseGain,0);

const faint=Object.freeze(stars.slice(0,2));env.setFaintStars(faint);env.setMinutes(3);assert.equal(b.faint,faint);assert.deepEqual(b.faintBasis,b.basis);assert.equal(b.stars,stars);
