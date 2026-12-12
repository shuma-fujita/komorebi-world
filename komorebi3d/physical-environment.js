import {SOLAR_EMITTER} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/universe/celestial/solar-emission.js';
import {LUNAR_REFLECTOR} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/universe/celestial/lunar-reflection.js';
import {spectralLuminosityAt} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/universe/celestial/thermal-emission.js';
import {EARTH_CLEAR_ATMOSPHERE} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/universe/celestial/earth-atmosphere.js';
import {WGS84} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/universe/coordinates/earth-wgs84.js';
import {createColumnDensityTable} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/world/radiation/column-density-table.js';
import {opticalCoefficientAt} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/world/radiation/medium-properties.js';
import {directRadiation,reflectedRadiation} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/world/radiation/source-radiation.js';
import {createCachedScattering} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/world/radiation/cached-scattering.js';
import {createSpectralIntegrator,xyzToLinearRgb,clipNegativeRgb} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/graphics/renderer/SpectralColor.js';
import {bakeSpectralTransmission} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/graphics/renderer/SpectralTransmission.js';
import {bakeSkyRadiance} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/graphics/renderer/PhysicalSky.js';
import {radiometricLight} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1910a3fd91b1d764c86cb74c3401ac5885498f6f/engine/graphics/renderer/RadiometricLight.js';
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
 shared={radiusM,integrator,wavelengthsM,transfer:Object.freeze({table:transfer,vacuumRgb:Object.freeze(vacuumRgb)}),evaluate};
 return shared;
}
export function createPhysicalEnvironment({exposure=0.003}={}){
 if(!Number.isFinite(exposure)||exposure<0)throw new RangeError('Invalid exposure');
 const r=resources();
 function frameAt({minutes,latitude,longitude,heightM=0,positionM=[0,heightM,0]}){
  if(!Number.isFinite(heightM)||heightM<0)throw new RangeError('Invalid observer height');
  const state=celestialAt(minutes,latitude,longitude);
  const position=s=>s.direction.map(v=>v*s.distanceKm*1000);
  const emitter={...SOLAR_EMITTER,positionM:position(state.sun),spectralLuminosity:w=>spectralLuminosityAt(SOLAR_EMITTER,w)};
  const reflector={...LUNAR_REFLECTOR,positionM:position(state.moon)};
  const sun=directRadiation({emitter,receiverPositionM:positionM});
  const moon=reflectedRadiation({emitter,reflector,receiverPositionM:positionM});
  const toRgb=s=>clipNegativeRgb(xyzToLinearRgb(r.integrator.integrate(s.unattenuated)));
  const lighting={ambient:radiometricLight([0,0,0],exposure),directional:radiometricLight(toRgb(sun),exposure,sun.direction),reflected:radiometricLight(toRgb(moon),exposure,moon.direction)};
  // Spherical local frame: X=east, Y=radial up, Z=south.
  const origin=[0,r.radiusM+heightM,0],sources=[sun,moon].map(s=>({direction:s.direction,irradiance:r.wavelengthsM.map(s.unattenuated)}));
  function spectrumForDirection(direction){
   const values=r.evaluate({origin,viewDirection:direction,sources});
   return w=>values[r.wavelengthsM.indexOf(w)];
  }
  function bakeSky({width=64,height=32}={}){
   return {table:bakeSkyRadiance({integrator:r.integrator,spectrumForDirection,width,height}),exposure};
  }
  return {lighting,bakeSky,spectrumForDirection};
 }
 return {transfer:r.transfer,frameAt};
}
