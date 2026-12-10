import assert from 'node:assert/strict';
import {createWorldEnvironment} from '../komorebi3d/world-environment.js';
const env=createWorldEnvironment();
function fake(){return {setLighting(v){this.lighting=v;},setMoon(v){this.moon=v;},setAtmosphereEnabled(v){this.atmosphere=v;},setSkyGuideTracks(v){this.tracks=v;}};}
const a=fake(),b=fake();const off=env.attach(a);env.attach(b);assert.equal(env.getMinutes(),720);assert(a.atmosphere&&b.atmosphere);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert(env.setMinutes(0));assert.equal(env.getMinutes(),0);assert.deepEqual(a.lighting,b.lighting);assert.deepEqual(a.moon,b.moon);assert.equal(a.lighting.directional.intensity,0);assert(a.lighting.reflected.intensity>=0);env.setGuides(false);assert.deepEqual(a.tracks,[]);off();const saved=a.lighting;env.setMinutes(720);assert.equal(a.lighting,saved);assert(b.lighting.directional.intensity>0);console.log('World environment synchronization PASS');
