import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const engineRefs=new Map([['5f76b841e3ebc3f6465798570c77acf02ee61e77','.engine-celestial-ci'],['396cc0a8b9ed0c19948e972df481989b8d17b975','.engine-ci'],['601b32dfa9c0b3ed91bbbb9ea61c7062f7df4349','.engine-stars-ci']]);
registerHooks({resolve(specifier,context,next){for(const [ref,dir] of engineRefs){const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@'+ref+'/';if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),dir,specifier.slice(prefix.length))).href,context);}return next(specifier,context);}});
const {createWorldEnvironment}=await import('../komorebi3d/world-environment.js');
const {celestialAt}=await import('../komorebi3d/celestial.js');
import assert from 'node:assert/strict';
for(let m=0;m<=1440;m+=5){const s=celestialAt(m);for(const body of [s.sun,s.moon]){assert.ok(Math.abs(Math.hypot(...body.direction)-1)<1e-12);assert.ok(body.distanceKm>0);}}
assert.ok(celestialAt(720).sun.direction[1]>0);assert.ok(celestialAt(0).sun.direction[1]<0);
const env=createWorldEnvironment();
function fake(){return {setSunHaloGain(v){this.sunHalo=v;},setStarGain(v){this.starGain=v;},setDistantPoints(stars,basis){this.stars=stars;this.basis=basis;},setLighting(v){this.lighting=v;},setMoon(v){this.moon=v;},setAtmosphereEnabled(v){this.atmosphere=v;},setSkyGuideTracks(v){this.tracks=v;}};}
const a=fake(),b=fake();const off=env.attach(a);env.attach(b);assert.equal(env.getMinutes(),720);assert(a.atmosphere&&b.atmosphere);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert(env.setMinutes(0));assert.equal(env.getMinutes(),0);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert.ok(a.lighting.directional.intensity>0,'Source remains active below the reference horizon');assert(a.lighting.reflected.intensity>=0);env.setGuides(false);assert.deepEqual(a.tracks,[]);off();const saved=a.lighting;env.setMinutes(720);assert.equal(a.lighting,saved);assert(b.lighting.directional.intensity>0);console.log('World environment synchronization PASS');

// Fixed-date clock is independent of host timezone and preserves rewind semantics.
const initial=env.getTime();assert.equal(initial.civilDate,'2026-12-24');assert.equal(initial.epochMs,Date.UTC(2026,11,24,3));
env.setMinutes(1439);const late=env.getTime();env.setMinutes(1440);const early=env.getTime();
assert.equal(early.civilDate,late.civilDate);assert.equal(late.epochMs-early.epochMs,1439*60000);
assert.equal(early.epochMs,Date.UTC(2026,11,23,15));
env.setMinutes(1);const next=env.getTime();assert.ok(Math.abs((next.earthRotationAngle-early.earthRotationAngle+2*Math.PI)%(2*Math.PI)-2*Math.PI*60/86164.0905)<1e-8);
assert.equal(env.setMinutes(NaN),false);assert.equal(env.getTime(),next);

// Orthonormal inertial basis, westward daily motion, shared immutable source data.
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
for(const m of [0,360,720,1080]){const basis=celestialAt(m).basis;for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert.ok(Math.abs(dot(basis[i],basis[j])-(i===j?1:0))<1e-12);}
assert.notDeepEqual(celestialAt(0).sun.direction,celestialAt(0,45,145).sun.direction);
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

// Source intensity must not be zero at the reference horizon or at midnight.
const {daylightAt}=await import('../komorebi3d/daylight.js');
for(let m=0;m<1440;m+=5)assert.ok(daylightAt(m).directional.intensity>0);

// Physical ownership blocks legacy clock and moon-gain writes, but leaves UI display settings live.
const physicalEnv=createWorldEnvironment({physicalLighting:true}),p=fake(),q=fake();
const detachP=physicalEnv.attach(p);physicalEnv.attach(q);physicalEnv.claimPhysical(p);
const held=p.lighting,heldMoon=p.moon,heldBasis=p.basis;
physicalEnv.setMinutes(0);assert.equal(p.lighting,held);assert.equal(p.moon,heldMoon);assert.equal(p.basis,heldBasis);assert.notEqual(q.lighting,held);
physicalEnv.setUniverseSettings({guides:false,sunHalo:0,moonGain:200000,starGain:2});assert.equal(p.lighting,held);assert.equal(p.starGain,2);
physicalEnv.publishPhysicalGeometry(p,{moon:{test:true},basis:[[1,0,0],[0,1,0],[0,0,1]]});assert.equal(p.moon.test,true);
physicalEnv.releasePhysical(p);assert.deepEqual(p.lighting,q.lighting);assert.deepEqual(p.moon,q.moon);
physicalEnv.claimPhysical(p);detachP();assert.throws(()=>physicalEnv.publishPhysicalGeometry(p,{moon:{},basis:[]}));

assert.equal(physicalEnv.getMoonGain(),200000);

const pure=createWorldEnvironment({physicalLighting:true}),pr=fake();pure.attach(pr,{physical:true});
assert.equal(pr.lighting,undefined);assert.equal(pure.getLighting(),null);
pure.setMinutes(120);assert.equal(pr.lighting,undefined);
pure.publishPhysicalGeometry(pr,{moon:{},basis:[[1,0,0],[0,1,0],[0,0,1]],lighting:{physical:true}});
assert.deepEqual(pure.getLighting(),{physical:true});
pure.releasePhysical(pr);assert.ok(pr.lighting.directional.intensity>0);

// No artificial ambient floor when the sun is well below the horizon.
assert.equal(daylightAt(0,0).ambient.intensity,0);
assert.equal(daylightAt(0,0).reflected.intensity,0);
assert.ok(daylightAt(720,0).ambient.intensity>0);
for(let m=0;m<1440;m+=5){const l=daylightAt(m,0);assert.ok(l.ambient.intensity>=0&&l.ambient.intensity<=.60);if(celestialAt(m).sun.direction[1]<=-.20)assert.equal(l.ambient.intensity,0);}

const lutEnv=createWorldEnvironment({solarLightColor:mu=>[1,.5+Math.max(0,mu)*.5,.25]});const lutRenderer=fake();lutEnv.attach(lutRenderer);assert.equal(lutRenderer.lighting.directional.linearRgb[0],1);assert.equal(lutRenderer.lighting.directional.linearRgb[2],.25);assert.equal(lutRenderer.lighting.directional.intensity,daylightAt(720).directional.intensity);lutEnv.setMinutes(0);assert.deepEqual(lutRenderer.lighting.directional.linearRgb,[1,.5,.25]);

const ambientEnv=createWorldEnvironment({skyAmbient:sun=>({linearRgb:[.2,.5,1],intensity:Math.max(0,sun[1])})});const ambientRenderer=fake();ambientEnv.attach(ambientRenderer);assert.deepEqual(ambientRenderer.lighting.ambient.linearRgb,[.2,.5,1]);assert.deepEqual(ambientRenderer.lighting.directional,daylightAt(720).directional);assert.deepEqual(ambientRenderer.lighting.reflected,daylightAt(720).reflected);ambientEnv.setMinutes(0);assert.equal(ambientRenderer.lighting.ambient.intensity,0);

// Both guides are closed, contain the actual sightline and preserve declination.
const guideEnv=createWorldEnvironment(),guideRenderer=fake();guideEnv.attach(guideRenderer);
for(const minute of [0,360,720,1080,1439]){
 guideEnv.setMinutes(minute);const state=celestialAt(minute);
 for(const [i,body] of [state.sun,state.moon].entries()){
  const arcs=guideRenderer.tracks[i].arcs;assert.equal(arcs.length,1);
  const points=arcs[0];assert.deepEqual(points[0],body.direction);assert.deepEqual(points.at(-1),points[0]);
  for(const p of points){assert.ok(Math.abs(Math.hypot(...p)-1)<1e-10);assert.ok(Math.abs(dot(p,state.basis[1])-dot(body.direction,state.basis[1]))<1e-10);}
 }
}
