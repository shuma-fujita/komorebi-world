// Temporary spectral quadrature research: production modules remain untouched.
// Ozone cross sections (m²), Serdyuchenko et al. at 233 K, 10 nm bins,
// as tabulated by Bruneton: https://ebruneton.github.io/precomputed_atmospheric_scattering/atmosphere/demo/demo.cc.html
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {readFile,writeFile,mkdtemp,rm,cp} from 'node:fs/promises';
import assert from 'node:assert/strict';
const refs=new Map([['973b8d8351a3ff8e5c430fcbdc148461e1118e31','.engine-physical-ci'],['5f76b841e3ebc3f6465798570c77acf02ee61e77','.engine-celestial-ci']]);
registerHooks({resolve(specifier,context,next){for(const [ref,dir] of refs){const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@'+ref+'/';if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),dir,specifier.slice(prefix.length))).href,context);}return next(specifier,context);}});
const cross=[1.18e-27,2.182e-28,2.818e-28,6.636e-28,1.527e-27,2.763e-27,5.52e-27,8.451e-27,1.582e-26,2.316e-26,3.669e-26,4.924e-26,7.752e-26,9.016e-26,1.48e-25,1.602e-25,2.139e-25,2.755e-25,3.091e-25,3.5e-25,4.266e-25,4.672e-25,4.398e-25,4.701e-25,5.019e-25,4.305e-25,3.74e-25,3.215e-25,2.662e-25,2.238e-25,1.852e-25,1.473e-25,1.209e-25,9.423e-26,7.455e-26,6.566e-26,5.105e-26,4.15e-26,4.228e-26,3.237e-26,2.451e-26,2.801e-26,2.534e-26,1.624e-26,1.465e-26,2.078e-26,1.383e-26,7.105e-27];
const samples=cross.map((v,i)=>[(360+10*i)*1e-9,v*300*2.687e20/15000]);
const dir=await mkdtemp(join(process.cwd(),'.spectrum-research-'));
try{
 await cp('komorebi3d',dir,{recursive:true});
 const src=await readFile(join(dir,'physical-environment.js'),'utf8');
 const atmos=await readFile('.engine-physical-ci/engine/universe/celestial/earth-atmosphere.js','utf8');
 const oldTable='[[440e-9,.085e-6],[550e-9,1.881e-6],[680e-9,.650e-6]]';
 assert.ok(atmos.includes(oldTable));
 await writeFile(join(dir,'research-atmosphere.js'),atmos.replace(oldTable,JSON.stringify(samples)));
 const baseline=(await import(pathToFileURL(join(dir,'physical-environment.js')).href)).createPhysicalEnvironment();
 const configurations=[['baseline',440,680,24,false],['ozone-only',440,680,24,true],...[24,32,47,94].map(n=>['full-'+n,360,830,n,true])];
 const Y=v=>v[0]*.2126+v[1]*.7152+v[2]*.0722;
 for(const [name,minNm,maxNm,bands,expanded] of configurations){
  let env=baseline;
  if(expanded){
   const revised=src.replace(/from '[^']+\/earth-atmosphere\.js'/,"from './research-atmosphere.js'").replace('createSpectralIntegrator()',`createSpectralIntegrator({minNm:${minNm},maxNm:${maxNm},bands:${bands}})`);
   assert.notEqual(revised,src);
   const path=join(dir,name+'.js');await writeFile(path,revised);
   const start=performance.now();env=(await import(pathToFileURL(path).href)).createPhysicalEnvironment();
   console.log('SPECTRUM_INIT '+JSON.stringify({name,ms:performance.now()-start}));
  }
  for(const minutes of [0,720,960,1020]){
   const start=performance.now();
   const frame=env.frameAt({minutes,latitude:35.78444,longitude:139.90061,heightM:25,moonGain:1}),sky=frame.bakeSky(),indirect=frame.bakeIndirect(sky),white=frame.observerInput(indirect).white,d=frame.diagnose(sky,indirect);
   const ms=performance.now()-start;
   assert.ok([...white,...d.zenithRadianceRgb,...d.directRgb].every(Number.isFinite));
   console.log('SPECTRUM_COMPARE '+JSON.stringify({name,minutes,bands,ms,white,referenceCd:683*.18*Y(white),direct:d.directRgb,zenith:d.zenithRadianceRgb,indirectUp:d.indirectUpRgb,indirectDown:d.indirectDownRgb,solarElevation:d.solarElevationDeg}));
  }
 }
}finally{await rm(dir,{recursive:true,force:true});}
