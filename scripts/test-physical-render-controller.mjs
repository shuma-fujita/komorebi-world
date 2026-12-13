import assert from 'node:assert/strict';
import {createPhysicalRenderController} from '../komorebi3d/physical-render-controller.js';
const diagnostics=[],sent=[],calls=[],worker={postMessage(x){sent.push(x);},terminate(){this.closed=true;}};
const renderer={setLightTransfer(x){calls.push('transfer');},setSkyRadiance(x){calls.push('sky');},setIndirectLight(x){calls.push('indirect');},setDiscRadiance(x){calls.push('disc');},setLighting(x){calls.push('light');}};
const c=createPhysicalRenderController(renderer,{makeWorker:()=>worker,onDiagnostics:d=>diagnostics.push(d),publishGeometry:g=>calls.push('geometry'),onError:e=>{throw Error(e);}});
const request=(minutes,heightM)=>c.request({minutes,heightM,latitude:35,longitude:139});
request(720,0);worker.onmessage({data:{stage:'module-import'}});assert.equal(diagnostics.at(-1).stage,'module-import');request(720,3);assert.equal(sent.length,1);
request(721,500);request(722,510);assert.equal(sent.length,1);
const reply=(i,transfer=false)=>worker.onmessage({data:{id:sent[i].id,lighting:{},diagnostics:{solarIrradianceWm2:1361},indirect:{},discRadiance:{},sky:{width:2,height:2,basis:[],exposure:1,pixels:new Float32Array(16)},...(transfer?{transfer:{width:2,height:2,vacuumRgb:[1,1,1],pixels:new Float32Array(16)}}:{})}});
reply(0,true);assert.deepEqual(calls,['transfer','sky','indirect','disc','light','geometry']);assert.equal(sent.length,2);assert.equal(sent[1].request.minutes,722);assert.equal(sent[1].request.heightM,500);assert.equal(sent[1].needTransfer,false);
reply(1);request(722,501);assert.equal(sent.length,2);assert.equal(c.state,'ready');c.request({minutes:722,heightM:501,latitude:35,longitude:139,moonGain:100000});assert.equal(sent.length,3);assert.equal(sent[2].request.moonGain,100000);assert.equal(sent[2].needTransfer,false);reply(2);assert.equal(diagnostics.at(-1).mode,'physical');assert.equal(diagnostics.at(-1).committed,3);assert.equal(diagnostics.at(-1).energy.solarIrradianceWm2,1361);assert.equal(diagnostics.at(-1).lastRequest.moonGain,100000);c.dispose();assert(worker.closed);request(723,0);assert.equal(sent.length,3);
console.log('Physical render scheduling PASS');

const failureDiagnostics=[],failureCalls=[],badWorker={postMessage(){},terminate(){failureCalls.push('terminate');}};
const badRenderer={setDiscRadiance(v){failureCalls.push(v===null?'clear disc':'disc');},setIndirectLight(v){failureCalls.push(v===null?'clear indirect':'indirect');},setSkyRadiance(v){failureCalls.push(v===null?'clear sky':'sky');},setLightTransfer(v){failureCalls.push(v===null?'clear transfer':'transfer');}};
const bad=createPhysicalRenderController(badRenderer,{makeWorker:()=>badWorker,onDiagnostics:d=>failureDiagnostics.push(d),onFallback:()=>failureCalls.push('fallback'),onError:()=>failureCalls.push('error')});
bad.request({minutes:0,heightM:0});badWorker.onerror({type:'error'});
assert.deepEqual(failureCalls,['terminate','clear sky','clear transfer','clear indirect','clear disc','fallback','error']);assert.equal(bad.state,'failed');assert.match(failureDiagnostics.at(-1).lastError,/worker-start: Worker error event/);

const hdrCalls=[],hdrSent=[],hdrWorker={postMessage(v){hdrSent.push(v)},terminate(){}};
const hdrRenderer=Object.fromEntries(['setLightTransfer','setSkyRadiance','setIndirectLight','setDiscRadiance','setLighting','setHdrObserver'].map(k=>[k,v=>hdrCalls.push([k,v])]));
const hdr=createPhysicalRenderController(hdrRenderer,{hdrObserver:true,makeWorker:()=>hdrWorker,onError:()=>{}});
hdr.request({minutes:720,heightM:25});
const observer={inputExposure:.003,white:[1,2,3]};
hdrWorker.onmessage({data:{id:hdrSent[0].id,observer,indirect:{exposure:.003},discRadiance:{},lighting:{},sky:{exposure:.003,pixels:new Float32Array(16)}}});
assert.equal(hdr.state,'ready');assert.deepEqual(hdrCalls.at(-1),['setHdrObserver',observer]);
hdr.request({minutes:721,heightM:25});hdrWorker.onmessage({data:{id:hdrSent[1].id,observer,indirect:{exposure:.006},sky:{exposure:.003,pixels:new Float32Array(16)}}});assert.equal(hdr.state,'failed');assert.ok(hdrCalls.some(([k,v])=>k==='setHdrObserver'&&v===null));

const humanCalls=[],humanSent=[],humanWorker={postMessage(v){humanSent.push(v)},terminate(){}};
const humanRenderer=Object.fromEntries(['setLightTransfer','setSkyRadiance','setIndirectLight','setDiscRadiance','setLighting'].map(k=>[k,v=>humanCalls.push([k,v])]));
const human=createPhysicalRenderController(humanRenderer,{humanLighting:true,makeWorker:()=>humanWorker,onError:()=>{}});
human.request({minutes:720,heightM:25});
humanWorker.onmessage({data:{id:humanSent[0].id,observer,indirect:{exposure:.003},discRadiance:{},lighting:{},sky:{exposure:.003,pixels:new Float32Array(16)}}});
assert.equal(human.state,'ready');assert.deepEqual(humanCalls.find(([k])=>k==='setSkyRadiance')[1].humanWhite,observer.white);
human.request({minutes:721,heightM:25});humanWorker.onmessage({data:{id:humanSent[1].id,observer,indirect:{exposure:.006},sky:{exposure:.003,pixels:new Float32Array(16)}}});assert.equal(human.state,'failed');
