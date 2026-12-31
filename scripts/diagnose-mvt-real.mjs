// Read-only diagnostic of a fixed real Matsudo publication. No browser/GPU.
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const roots={'396cc0a8b9ed0c19948e972df481989b8d17b975':'.engine-mvt-ci','aeb84fc88f3e60c9c5a0717815ab2dd5e3a3551e':'.engine-mvt-frame-ci'};
registerHooks({resolve(specifier,context,next){const m=specifier.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/shuma-fujita\/komorebi-engine@([a-f0-9]{40})\/(.*)$/);if(m&&roots[m[1]])return next(pathToFileURL(resolve(roots[m[1]],m[2])).href,context);return next(specifier,context);}});
const require=createRequire(pathToFileURL(resolve('.mvt-diagnostic/package.json')));
const {default:Pbf}=await import(pathToFileURL(require.resolve('pbf')).href);
const {VectorTile}=await import(pathToFileURL(require.resolve('@mapbox/vector-tile')).href);
const {openMvtSnapshot}=await import('../komorebi3d/maps/mvt-loader.js');
const {createMvtScene}=await import('../komorebi3d/maps/mvt-scene.js');
const {createMapCoordinateFrame}=await import('../komorebi3d/maps/map-coordinates.js');
const sha='9e9257e6c33373be7025744e89092dd5ebe77b21';
const root=resolve('.mvt-data/komorebi3d/maps/data/mvt-z15');
const snapshot=await openMvtSnapshot({publicationSha:sha,decoder:b=>new VectorTile(new Pbf(b)),fetchImpl:async url=>new Response(await readFile(resolve(root,url.split('/mvt-z15/')[1])))});
const tiles=await Promise.all(Array.from({length:9},(_,i)=>snapshot.loadTile(29117+i%3,12890+Math.floor(i/3))));
const origin={latitude:35.78444,longitude:139.90061},chart=createMapCoordinateFrame(origin);
const percentile=(a,p)=>a.length?Math.round(a.slice().sort((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))]):null;
for(const mode of ['static','moving','staged']){
 let scene,finished=false,error,frames=0,switched=false;const events=[],start=performance.now();
 const selected=[],generated=[],published=[],batches=[],unlocated=[];
 scene=createMvtScene({origin,diagnostics:true,createGeometry:m=>m,releaseGeometry:()=>{},onTrace:e=>{
  if(e.event==='unlocated')unlocated.push(e);else if(e.event==='selected')selected.push(e);else if(e.event==='generated')generated.push(e);else if(e.event==='batch'){batches.push(e);published.push(...e.features)}else if(e.event==='publish')events.push(e);
 },onChange:s=>{if(s.status==='error')error=s.error;if(!s.pending)finished=true},yieldFrame:()=>new Promise(r=>setImmediate(()=>{
  frames++;
  if(mode==='moving'&&!switched&&selected.length>=500){switched=true;scene.setFocus(chart.osmAt(217,97));}
  if(mode==='staged'&&!switched&&batches.length){switched=true;scene.update(tiles);}
  r();
 }))});
 scene.setFocus(chart.osmAt(-42,28));
 scene.update(mode==='staged'?[tiles[4]]:tiles,{complete:mode!=='staged'});
 while(!finished&&!error&&selected.length<1500&&performance.now()-start<90000)await new Promise(r=>setImmediate(r));
 const diag=scene.getDiagnostics();
 const summary={mode,frames,elapsedMs:Math.round(performance.now()-start),error,stack:diag.error,unlocatedCount:unlocated.length,unlocated:unlocated.slice(0,20),selected:selected.length,generated:generated.length,published:published.length,buildings:published.filter(x=>x.type==='building').length,firstSelected:selected.slice(0,12),firstPublished:published.slice(0,12),windows:[0,100,500,1000].map(i=>{const a=selected.slice(i,i+100);return {i,count:a.length,p50:percentile(a.map(e=>e.distance),.5),p95:percentile(a.map(e=>e.distance),.95),max:percentile(a.map(e=>e.distance),1),tiles:[...new Set(a.map(e=>e.tile))]}}),first500PublishedRadius:percentile(published.slice(0,500).map(e=>e.distance),1),nonfinite:selected.filter(e=>!Number.isFinite(e.distance)).length,phase:diag.phase,failed:diag.failed};
 console.log(JSON.stringify(summary));scene.dispose();
 if(error||diag.failed||selected.length<1000)throw Error('Diagnostic failed '+mode+' '+error);
}
