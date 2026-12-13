// Temporary SP2/current physical comparison; no runtime changes.
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const refs=new Map([
 ['94f1cb772e7f382b4cb98ccc397029da43278cc2','.engine-spectrum-ci'],
 ['973b8d8351a3ff8e5c430fcbdc148461e1118e31','.engine-physical-ci'],
 ['5f76b841e3ebc3f6465798570c77acf02ee61e77','.engine-celestial-ci']
]);
registerHooks({resolve(specifier,context,next){for(const [ref,dir] of refs){const prefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@'+ref+'/';if(specifier.startsWith(prefix))return next(pathToFileURL(join(process.cwd(),dir,specifier.slice(prefix.length))).href,context);}return next(specifier,context);}});
async function worker(path){
 const messages=[];
 const scope={postMessage(v){messages.push(v)}};
 globalThis.self=scope;
 await import(path);
 return request=>{messages.length=0;globalThis.self=scope;scope.onmessage({data:{id:1,request,needTransfer:false}});const p=messages.at(-1);if(!p||p.error)throw Error(p?.error??'No worker output');return p;};
}
const old=await worker('../.sp2-world-ci/komorebi3d/physical-sky-worker.js');
const now=await worker('../komorebi3d/physical-sky-worker.js');
const Y=v=>v[0]*.2126+v[1]*.7152+v[2]*.0722;
for(const heightM of [25,500])for(const minutes of [0,720,960,1020]){
 const request={minutes,heightM,latitude:35.78444,longitude:139.90061,moonGain:1};
 const a=old(request),b=now(request);
 // Spectrum intentionally differs; celestial geometry and bolometric source remain invariant.
 assert.deepEqual(a.geometry.moon,b.geometry.moon);
 assert.deepEqual(a.geometry.basis,b.geometry.basis);
 for(const k of ['directional','reflected'])assert.deepEqual(a.lighting[k].direction,b.lighting[k].direction);
 for(const k of ['solarLuminosityW','solarDistanceM','solarIrradianceWm2','solarElevationDeg'])assert.equal(a.diagnostics[k],b.diagnostics[k]);
 assert.ok(b.observer.white.every(Number.isFinite));
 const summarize=p=>({white:p.observer.white,referenceCd:683*.18*Y(p.observer.white),zenith:p.diagnostics.zenithRadianceRgb,indirectUp:p.diagnostics.indirectUpRgb,indirectDown:p.diagnostics.indirectDownRgb,moon:p.lighting.reflected,solarElevation:p.diagnostics.solarElevationDeg});
 console.log('SP2_COMPARE '+JSON.stringify({request,sp2:summarize(a),current:summarize(b),relativeWhite:Y(b.observer.white)/Math.max(Y(a.observer.white),1e-30)}));
}
