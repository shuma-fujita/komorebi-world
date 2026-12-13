import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const refs=new Map([['3f9f3fbfb751b7823bb4fe3b070cd00de7952f85','.engine-sky-ci'],['973b8d8351a3ff8e5c430fcbdc148461e1118e31','.engine-physical-ci'],['5f76b841e3ebc3f6465798570c77acf02ee61e77','.engine-celestial-ci']]);
registerHooks({resolve(specifier,context,next){for(const [ref,dir] of refs){const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@'+ref+'/';if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),dir,specifier.slice(prefix.length))).href,context);}return next(specifier,context);}});
const {createPhysicalEnvironment}=await import('../komorebi3d/physical-environment.js');
const a=createPhysicalEnvironment(),b=createPhysicalEnvironment();
assert.equal(a.transfer,b.transfer);
const noon=a.frameAt({minutes:720}),night=a.frameAt({minutes:0});
assert(noon.lighting.directional.intensity>0&&night.lighting.directional.intensity>0);
assert(noon.lighting.directional.direction[1]>0&&night.lighting.directional.direction[1]<0);
assert(noon.lighting.reflected.intensity<noon.lighting.directional.intensity/10000);
assert.equal(noon.lighting.ambient.intensity,0);
const sky=noon.bakeSky({width:8,height:4});
assert.equal(sky.table.byteLength,512);
assert(sky.table.copyData().some((v,i)=>i%4!==3&&v>0));
const nightSky=night.bakeSky({width:8,height:4});
assert.notDeepEqual(sky.table.copyData(),nightSky.table.copyData());
const high=a.frameAt({minutes:720,heightM:500}).bakeSky({width:8,height:4});
assert.notDeepEqual(high.table.copyData(),sky.table.copyData());
console.log('Physical world composition PASS');

const indirect=noon.bakeIndirect(sky,{azimuthCount:8,verticalCount:8});
assert.equal(indirect.coefficients.length,9);assert(indirect.coefficients.flat().every(Number.isFinite));
const {evaluateDiffuseIrradiance}=await import('https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/graphics/renderer/DiffuseIrradiance.js');
const black=createPhysicalEnvironment({groundReflectance:0}).frameAt({minutes:720});
const blackIndirect=black.bakeIndirect(sky,{azimuthCount:8,verticalCount:8});
assert(evaluateDiffuseIrradiance(indirect.coefficients,[0,-1,0])[1]>evaluateDiffuseIrradiance(blackIndirect.coefficients,[0,-1,0])[1]);
assert.throws(()=>createPhysicalEnvironment({groundReflectance:1.1}));

// Game gain scales the reflected source, not the emitter or atmosphere.
const noMoon=a.frameAt({minutes:0,moonGain:0}),boost=a.frameAt({minutes:0,moonGain:100000});
assert.equal(noMoon.lighting.reflected.intensity,0);
assert.deepEqual(boost.lighting.directional,night.lighting.directional);
assert.ok(night.lighting.reflected.intensity>0);
assert.ok(Math.abs(boost.lighting.reflected.intensity/night.lighting.reflected.intensity-100000)<1e-6);
const darkSky=noMoon.bakeSky({width:8,height:4}),brightSky=boost.bakeSky({width:8,height:4});
assert(brightSky.table.copyData().some((v,i)=>i%4!==3&&v>darkSky.table.copyData()[i]+1e-8));
const darkIndirect=noMoon.bakeIndirect(darkSky,{azimuthCount:8,verticalCount:8});
const brightIndirect=boost.bakeIndirect(brightSky,{azimuthCount:8,verticalCount:8});
assert(evaluateDiffuseIrradiance(brightIndirect.coefficients,[0,-1,0])[1]>evaluateDiffuseIrradiance(darkIndirect.coefficients,[0,-1,0])[1]);
assert.throws(()=>a.frameAt({minutes:0,moonGain:-1}));

// Resolved surface radiance, not unresolved flux or game illumination gain.
for(const frame of [noon,night,noMoon,boost]){
 assert(frame.discRadiance.sun.every(v=>Number.isFinite(v)&&v>0));
 assert(frame.discRadiance.moon.every(v=>Number.isFinite(v)&&v>0));
 assert(frame.discRadiance.sun[1]>frame.discRadiance.moon[1]);
}
assert.deepEqual(noMoon.discRadiance,boost.discRadiance);
assert.deepEqual(noon.discRadiance.sun,night.discRadiance.sun);
const doubled=createPhysicalEnvironment({exposure:.006}).frameAt({minutes:720});
for(const body of ['sun','moon'])assert.deepEqual(doubled.discRadiance[body],noon.discRadiance[body].map(v=>v*2));

const audit=noon.diagnose(sky,indirect);
assert(audit.solarIrradianceWm2>1200&&audit.solarIrradianceWm2<1500);
assert(audit.solarElevationDeg>0);
assert(audit.transmission440550680.every(x=>x>=0&&x<=1));
assert(audit.zenithExposedRgb.every(Number.isFinite));
console.log('Physical energy audit noon',JSON.stringify(audit));

const white=noon.observerInput(indirect);
assert.equal(white.inputExposure,.003);assert(white.white.every(v=>Number.isFinite(v)&&v>0));
const expected=evaluateDiffuseIrradiance(indirect.coefficients,[0,1,0]);
for(const light of [noon.lighting.directional,noon.lighting.reflected]){const mu=Math.max(0,light.direction[1]);if(!mu)continue;const tr=a.transfer.table.sample(0,mu);for(let k=0;k<3;k++)expected[k]+=light.linearRgb[k]*light.intensity/.003*mu*tr[k]/a.transfer.vacuumRgb[k];}
white.white.forEach((v,k)=>assert.ok(Math.abs(v-expected[k]/Math.PI)<1e-8));
assert.deepEqual(doubled.observerInput(indirect).white,white.white);
console.log('Observer neutral radiance reference PASS');

assert.equal(sky.table.horizonMu,0);
assert.ok(high.table.horizonMu<0);
