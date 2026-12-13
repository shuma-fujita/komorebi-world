import {celestialAt} from './celestial.js';
import {moonAt} from './celestial-clock.js';
import {createPhysicalEnvironment} from './physical-environment.js';
let physical;
self.onmessage=({data})=>{
 const {id,request}=data;
 try{
  const started=performance.now();
  physical??=createPhysicalEnvironment();
  const f=physical.frameAt(request),sky=f.bakeSky();
  const indirect=f.bakeIndirect(sky);
  const pixels=sky.table.copyData(),transfer=physical.transfer;
  const state=celestialAt(request.minutes,request.latitude,request.longitude);
  const diagnostics={...f.diagnose(sky,indirect),workerMs:performance.now()-started};
  const payload={id,diagnostics,observer:f.observerInput(indirect),indirect,discRadiance:f.discRadiance,geometry:{moon:moonAt(request.minutes,state),basis:state.basis,lighting:f.lighting},lighting:f.lighting,sky:{width:sky.table.width,height:sky.table.height,basis:sky.table.basis,horizonMu:sky.table.horizonMu,exposure:sky.exposure,pixels}};
  const buffers=[pixels.buffer];
  if(data.needTransfer){const t=transfer.table,p=t.copyData();payload.transfer={width:t.width,height:t.height,radiusM:t.radiusM,topHeightM:t.topHeightM,vacuumRgb:transfer.vacuumRgb,pixels:p};buffers.push(p.buffer);}
  self.postMessage(payload,buffers);
 }catch(error){self.postMessage({id,error:String(error)});}
};
