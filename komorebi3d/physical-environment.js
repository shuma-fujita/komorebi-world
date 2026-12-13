import {sphericalSurfaceHit,surfaceReflectedRadiance} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/surface-reflection.js';
import {createRadiativeMedium} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/radiative-transfer.js';
import {projectDiffuseIrradiance,evaluateDiffuseIrradiance} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/graphics/renderer/DiffuseIrradiance.js';
import {prepareSkyRadiance,sampleSkyRadiance} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@3f9f3fbfb751b7823bb4fe3b070cd00de7952f85/engine/graphics/renderer/PhysicalSky.js';
import {SOLAR_EMITTER} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/universe/celestial/solar-emission.js';
import {LUNAR_REFLECTOR} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/universe/celestial/lunar-reflection.js';
import {spectralLuminosityAt} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/universe/celestial/thermal-emission.js';
import {EARTH_CLEAR_ATMOSPHERE} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/universe/celestial/earth-atmosphere.js';
import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/universe/coordinates/earth-wgs84.js';
import {createColumnDensityTable} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/column-density-table.js';
import {opticalCoefficientAt} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/medium-properties.js';
import {directRadiation,reflectedRadiation} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/source-radiation.js';
import {createCachedScattering} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/world/radiation/cached-scattering.js';
import {createSpectralIntegrator,xyzToLinearRgb,clipNegativeRgb} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/graphics/renderer/SpectralColor.js';
import {bakeSpectralTransmission} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/graphics/renderer/SpectralTransmission.js';
import {bakeSkyRadiance} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@3f9f3fbfb751b7823bb4fe3b070cd00de7952f85/engine/graphics/renderer/PhysicalSky.js';
import {radiometricLight} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@973b8d8351a3ff8e5c430fcbdc148461e1118e31/engine/graphics/renderer/RadiometricLight.js';
import {celestialAt} from './celestial.js';
// Composition boundary: engines never import one another. Clear atmosphere
// is immutable for this world. Initialization is lazy and shared by views.
let shared;
function resources(){
 if(shared)return shared;
 const radiusM=WGS84.semiMajorAxis,medium=EARTH_CLEAR_ATMOSPHERE;
 const integrator=createSpectralIntegrator(),wavelengthsM=integrator.samples.map(s=>s.wavelengthM);
 const table=createColumnDensityTable({radiusM,medium});
 // Normalize the spectral shape to a fixed reference distance only for
 // numerical conditioning. Per-source irradiance uses the real distance.
 const incidentSpectrum=w=>spectralLuminosityAt(SOLAR_EMITTER,w)/(4*Math.PI*149597870700**2);
 const vacuumRgb=xyzToLinearRgb(integrator.integrate(incidentSpectrum));
 const transfer=bakeSpectralTransmission({table,integrator,incidentSpectrum,extinctionCoefficients:w=>medium.components.map(c=>opticalCoefficientAt(c.scattering,w)+opticalCoefficientAt(c.absorption,w))});
 const evaluate=createCachedScattering({medium,table,wavelengthsM});
 shared={radiusM,integrator,wavelengthsM,columnTable:table,medium,rayMedium:createRadiativeMedium({shape:{semiMajorAxis:radiusM,flattening:0},medium}),transfer:Object.freeze({table:transfer,vacuumRgb:Object.freeze(vacuumRgb)}),evaluate};
 return shared;
}
export function createPhysicalEnvironment({exposure=0.003,groundReflectance=0.2}={}){
 if(!Number.isFinite(exposure)||exposure<0)throw new RangeError('Invalid exposure');
 if(!Number.isFinite(groundReflectance)||groundReflectance<0||groundReflectance>1)throw new RangeError('Invalid ground reflectance');
 const r=resources();
 function frameAt({minutes,latitude,longitude,heightM=0,positionM=[0,heightM,0],moonGain=1}){
  if(!Number.isFinite(heightM)||heightM<0)throw new RangeError('Invalid observer height');
  if(!Number.isFinite(moonGain)||moonGain<0)throw new RangeError('Invalid moon gain');
  const state=celestialAt(minutes,latitude,longitude);
  const position=s=>s.direction.map(v=>v*s.distanceKm*1000);
  const emitter={...SOLAR_EMITTER,positionM:position(state.sun),spectralLuminosity:w=>spectralLuminosityAt(SOLAR_EMITTER,w)};
  const reflector={...LUNAR_REFLECTOR,positionM:position(state.moon)};
  const sun=directRadiation({emitter,receiverPositionM:positionM});
  const physicalMoon=reflectedRadiation({emitter,reflector,receiverPositionM:positionM});
  // Game visibility policy, after physical reflection and before all paths.
  const moon={...physicalMoon,unattenuated:w=>physicalMoon.unattenuated(w)*moonGain};
  const toRgb=s=>clipNegativeRgb(xyzToLinearRgb(r.integrator.integrate(s.unattenuated)));
  // Uniform emitting sphere: luminosity = 4*pi^2*R^2*surface radiance.
  // Lambertian moon: normal-incidence irradiance times reflectance/pi.
  // Disc radiance is independent of the gameplay lunar illumination gain.
  const sunMoonDistance=Math.hypot(...emitter.positionM.map((x,i)=>x-reflector.positionM[i]));
  const exposedRgb=spectrum=>clipNegativeRgb(xyzToLinearRgb(r.integrator.integrate(spectrum))).map(x=>x*exposure);
  const discRadiance={sun:exposedRgb(w=>emitter.spectralLuminosity(w)/(4*Math.PI**2*emitter.radiusM**2)),moon:exposedRgb(w=>surfaceReflectedRadiance({incidentIrradiance:emitter.spectralLuminosity(w)/(4*Math.PI*sunMoonDistance**2),reflectance:reflector.diffuseReflectance}))};
  const lighting={ambient:radiometricLight([0,0,0],exposure),directional:radiometricLight(toRgb(sun),exposure,sun.direction),reflected:radiometricLight(toRgb(moon),exposure,moon.direction)};
  // Spherical local frame: X=east, Y=radial up, Z=south.
  const origin=[0,r.radiusM+heightM,0],sources=[sun,moon].map(s=>({direction:s.direction,irradiance:r.wavelengthsM.map(s.unattenuated)}));
  function spectrumForDirection(direction){
   const values=r.evaluate({origin,viewDirection:direction,sources});
   return w=>values[r.wavelengthsM.indexOf(w)];
  }
  function bakeSky({width=64,height=32}={}){
   return {table:bakeSkyRadiance({integrator:r.integrator,spectrumForDirection,width,height,horizonMu:-Math.sqrt(Math.max(0,1-(r.radiusM/(r.radiusM+heightM))**2))}),exposure};
  }
  // Ground is a homogeneous gray Lambert surface for now. Evaluate
  // incident sky once at the local ground reference; direct incidence
  // varies with the normal at each ground hit. Return paths use finite rays.
  function bakeIndirect(sky,{azimuthCount=32,verticalCount=32}={}){
   const sampledSky=prepareSkyRadiance({table:sky.table,exposure:1});
   const groundSky=r.wavelengthsM.map(()=>0);
   const n=12,m=24,omega=2*Math.PI/(n*m);
   for(let j=0;j<n;j++){
    const y=(j+.5)/n,a=Math.sqrt(1-y*y);
    for(let i=0;i<m;i++){
     const phi=2*Math.PI*(i+.5)/m;
     const L=r.evaluate({origin:[0,r.radiusM,0],viewDirection:[a*Math.cos(phi),y,a*Math.sin(phi)],sources});
     L.forEach((v,k)=>groundSky[k]+=v*y*omega);
    }
   }
   const coefficients=projectDiffuseIrradiance({azimuthCount,verticalCount,radianceForDirection:d=>{
    const scattered=sampleSkyRadiance(sampledSky,d);
    const hit=sphericalSurfaceHit({radiusM:r.radiusM,origin,direction:d});
    if(!hit||groundReflectance===0)return scattered;
    const direct=sources.map(s=>{
     const mu=Math.max(0,Math.min(1,hit.normal.reduce((sum,v,i)=>sum+v*s.direction[i],0)));
     return {mu,s};
    });
    const rgb=clipNegativeRgb(xyzToLinearRgb(r.integrator.integrate(w=>{
     const k=r.wavelengthsM.indexOf(w);
     let E=groundSky[k];
     for(const {mu,s} of direct)if(mu>0)E+=s.irradiance[k]*mu*r.columnTable.transmission(0,mu,w).transmittance;
     // Start just above the ground and trace toward the observer to avoid
     // treating the reflecting endpoint as an intervening solid occluder.
     const offset=Math.min(.01,hit.distanceM);
     const start=hit.position.map((v,i)=>v-d[i]*offset);
     const t=hit.distanceM<=offset?1:r.rayMedium.transmission({origin:start,direction:d.map(v=>-v),maxDistanceM:hit.distanceM-offset,wavelengthM:w,steps:16}).transmittance;
     return surfaceReflectedRadiance({incidentIrradiance:E,reflectance:groundReflectance})*t;
    })));
    return scattered.map((v,k)=>v+rgb[k]);
   }});
   return {coefficients,exposure};
  }
  // Neutral unit-reflectance Lambert reference, not a display correction.
  // Same local radial normal, RGB transmission approximation and SH input
  // as the researched observer lab. Independent of storage exposure.
  function observerInput(indirect){
   const white=evaluateDiffuseIrradiance(indirect.coefficients,[0,1,0]);
   const h=Math.min(heightM,r.columnTable.topHeightM);
   for(const source of [sun,moon]){
    const mu=Math.max(0,source.direction[1]);if(mu===0)continue;
    const trans=r.transfer.table.sample(h,mu),rgb=toRgb(source);
    for(let k=0;k<3;k++)white[k]+=rgb[k]*mu*trans[k]/r.transfer.vacuumRgb[k];
   }
   return {inputExposure:exposure,white:white.map(v=>Math.max(0,v/Math.PI))};
  }
  function diagnose(sky,indirect){
   const rgb=spectrum=>clipNegativeRgb(xyzToLinearRgb(r.integrator.integrate(spectrum)));
   const h=Math.min(heightM,r.columnTable.topHeightM),mu=sun.direction[1];
   const trans=[440e-9,550e-9,680e-9].map(w=>r.columnTable.transmission(h,mu,w).transmittance);
   const direct=rgb(w=>sun.unattenuated(w)*r.columnTable.transmission(h,mu,w).transmittance);
   const vacuum=toRgb(sun);
   const sampled=prepareSkyRadiance(sky);
   const zenith=rgb(spectrumForDirection([0,1,0]));
   const skyZenith=sampleSkyRadiance(sampled,[0,1,0]);
   const skySun=sampleSkyRadiance(sampled,sun.direction);
   const upward=evaluateDiffuseIrradiance(indirect.coefficients,[0,1,0]);
   const downward=evaluateDiffuseIrradiance(indirect.coefficients,[0,-1,0]);
   return {exposure,solarLuminosityW:emitter.luminosityW,solarDistanceM:sun.distanceM,solarIrradianceWm2:emitter.luminosityW/(4*Math.PI*sun.distanceM**2),solarElevationDeg:Math.asin(mu)*180/Math.PI,transmission440550680:trans,vacuumRgb:vacuum,directRgb:direct,directExposedRgb:direct.map(x=>x*exposure),lutRatio:r.transfer.table.sample(h,mu).map((x,i)=>x/r.transfer.vacuumRgb[i]),zenithRadianceRgb:zenith,zenithExposedRgb:skyZenith,sunwardExposedRgb:skySun,indirectUpRgb:upward.map(x=>x*exposure/Math.PI),indirectDownRgb:downward.map(x=>x*exposure/Math.PI),discSunRgb:discRadiance.sun};
  }
  return {lighting,discRadiance,bakeSky,bakeIndirect,spectrumForDirection,observerInput,diagnose};
 }
 return {transfer:r.transfer,frameAt};
}
