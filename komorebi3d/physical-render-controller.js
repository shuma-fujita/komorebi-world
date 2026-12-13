// Latest-request coalescing. One job in flight; retain the previous complete
// frame until its replacement is ready. No physics on the render thread.
export function createPhysicalRenderController(renderer,{makeWorker=()=>new Worker(new URL('./physical-sky-worker.js',import.meta.url),{type:'module'}),onError=console.warn,publishGeometry=()=>{},onFallback=()=>{},onDiagnostics=()=>{},hdrObserver=false,humanLighting=false}={}){
 let worker=null,disposed=false,busy=false,desired=null,active=null,applied=null,serial=0,hasTransfer=false,failed=false;
 let calculated=0,committed=0,lastRequest=null,lastError=null,energy=null,stage='worker-create';
 const report=()=>onDiagnostics({mode:failed?'legacy-fallback':committed?'physical':'initializing',pending:busy,stage,calculated,committed,lastRequest,lastError,energy});
 const key=r=>JSON.stringify(r);
 function fail(error){
  failed=true;busy=false;lastError=stage+': '+String(error??'unknown error');worker?.terminate();worker=null;
  try{if(hdrObserver)renderer.setHdrObserver(null);renderer.setSkyRadiance(null);renderer.setLightTransfer(null);renderer.setIndirectLight(null);renderer.setDiscRadiance(null);}catch(cleanupError){onError(cleanupError);}
  finally{onFallback();}
  report();onError(error);
 }
 function pump(){
  if(disposed||failed||busy||!desired||key(desired)===applied)return;
  try{
   if(!worker){worker=makeWorker();worker.onmessage=receive;worker.onerror=e=>fail(e.message||e.error?.message||('Worker error event ('+(e.type||'error')+'); details unavailable'));worker.onmessageerror=()=>fail('Worker message deserialization failed');}
   active={id:++serial,request:desired};busy=true;stage=committed?'calculation':'worker-start';
   worker.postMessage({...active,needTransfer:!hasTransfer});report();
  }catch(e){fail(e);}
 }
 function receive({data}){
  if(disposed||failed)return;
  if(data.stage){stage=data.stage;if(data.error){fail(data.error);return;}report();return;}
  if(!busy||data.id!==active.id)return;
  busy=false;
  if(data.error){fail(data.error);return;}
  calculated++;energy=data.diagnostics??null;stage='renderer-apply';
  try{
   // An obsolete result may still be displayed while the newest job runs;
   // never mix the illumination and sky from different requests.
   if(data.transfer&&!hasTransfer){
    const {pixels,vacuumRgb,...meta}=data.transfer;
    renderer.setLightTransfer({table:{...meta,copyData:()=>pixels.slice()},vacuumRgb});hasTransfer=true;
   }
   const {pixels,exposure,...meta}=data.sky;
   if(humanLighting&&(!data.observer||data.observer.inputExposure!==exposure||data.indirect.exposure!==exposure))throw Error('Human physical frame exposure mismatch');
   renderer.setSkyRadiance({table:{...meta,copyData:()=>pixels.slice()},exposure,...(humanLighting?{humanWhite:data.observer.white}:{})});
   renderer.setIndirectLight(data.indirect);
   renderer.setDiscRadiance(data.discRadiance);
   renderer.setLighting(data.lighting);
   publishGeometry(data.geometry);
   if(hdrObserver){
    if(!data.observer||data.observer.inputExposure!==exposure||data.indirect.exposure!==exposure)throw Error('HDR physical frame exposure mismatch');
    renderer.setHdrObserver(data.observer);
   }
   applied=key(active.request);committed++;stage='applied';lastRequest={...active.request};report();
  }catch(e){fail(e);return;}
  pump();
 }
 return {
  request(r){
   if(disposed||failed)return;
   // Quantization bounds regeneration while flying; no camera direction key.
   const heightM=Math.max(0,Math.round(r.heightM/25)*25);
   desired={minutes:r.minutes,latitude:r.latitude,longitude:r.longitude,heightM,moonGain:r.moonGain??1};
   pump();
  },
  dispose(){disposed=true;worker?.terminate();worker=null;if(hdrObserver)renderer.setHdrObserver(null);},
  get state(){return failed?'failed':busy?'pending':applied?'ready':'idle';}
 };
}
