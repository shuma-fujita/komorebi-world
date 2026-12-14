import {beginGpuTiming,endGpuTiming} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/graphics/renderer/RenderPerformance.js';
// Temporary opt-in capture, outside the game panels. No persistent settings.
const auto=typeof document!=='undefined'&&new URLSearchParams(location.search).get('visibilityBench')==='1';
const enabled=typeof document!=='undefined'&&(auto||new URLSearchParams(location.search).get('perf')==='1');
let capture=null,report=null,button=null,shadowButton=null,shadowMode='full';
let optimizeRelight=false,relightButton=null;
const modes=['full','off','volume'];
const modeLabels={full:'影 ON',off:'影 OFF',volume:'影生成のみ'};
const capabilities=new WeakMap();
function graphicsCapabilities(renderer){
 const gl=renderer.gl??renderer.renderer?.getContext();
 if(!gl)return null;
 if(capabilities.has(gl))return capabilities.get(gl);
 const version=gl.getParameter(gl.VERSION),webgl2=typeof gl.drawBuffers==='function';
 const ext=gl.getSupportedExtensions()??[];
 const db=webgl2?null:gl.getExtension('WEBGL_draw_buffers');
 const result={version,contextAttributes:gl.getContextAttributes(),extensions:ext,maxDrawBuffers:webgl2?gl.getParameter(gl.MAX_DRAW_BUFFERS):db?gl.getParameter(db.MAX_DRAW_BUFFERS_WEBGL):1,maxColorAttachments:webgl2?gl.getParameter(gl.MAX_COLOR_ATTACHMENTS):db?gl.getParameter(db.MAX_COLOR_ATTACHMENTS_WEBGL):1,maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),maxRenderbufferSize:gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),maxViewportDims:Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS)),depthBits:gl.getParameter(gl.DEPTH_BITS),stencilBits:gl.getParameter(gl.STENCIL_BITS),samples:gl.getParameter(gl.SAMPLES),maxSamples:webgl2?gl.getParameter(gl.MAX_SAMPLES):null,formatSupportHints:{rgba8:true,rgba16f:webgl2?ext.includes('EXT_color_buffer_float')||ext.includes('EXT_color_buffer_half_float'):ext.includes('OES_texture_half_float')&&ext.includes('EXT_color_buffer_half_float'),rgba32f:webgl2?ext.includes('EXT_color_buffer_float'):ext.includes('OES_texture_float')&&ext.includes('WEBGL_color_buffer_float'),packedDepthStencilTexture:webgl2||ext.includes('WEBGL_depth_texture')}};
 capabilities.set(gl,result);return result;
}
function displayContext(renderer){
 const gl=renderer.gl??renderer.renderer?.getContext(),canvas=gl?.canvas;
 return {buffer:gl?[gl.drawingBufferWidth,gl.drawingBufferHeight]:null,css:canvas?[canvas.clientWidth,canvas.clientHeight]:null,dpr:globalThis.devicePixelRatio??1,viewport:[innerWidth,innerHeight],orientation:innerWidth>=innerHeight?'landscape':'portrait'};
}
const previous=new WeakMap();
const counts=['backgroundDraws','normalDraws','shadowDraws','relightDraws','alphaDraws','drawVertices','shadowCasters','shadowCacheHits','shadowCacheMisses','geometryBuilds','bufferUploads'];
const rounded=n=>Math.round(n*100)/100;
function summarize(samples){
 const keys=new Set(samples.flatMap(s=>Object.keys(s)));
 const metrics={};
 for(const key of keys){
  if(['start','mark','context','drawPhase','backend','gpuStatus'].includes(key))continue;
  const values=samples.map(s=>s[key]).filter(Number.isFinite).sort((a,b)=>a-b);
  if(!values.length)continue;
  metrics[key]={n:values.length,mean:rounded(values.reduce((a,b)=>a+b,0)/values.length),min:rounded(values[0]),p95:rounded(values[Math.ceil(values.length*.95)-1]),max:rounded(values.at(-1))};
 }
 const gpuStatus={};for(const s of samples)gpuStatus[s.gpuStatus]=(gpuStatus[s.gpuStatus]??0)+1;
 const effectiveFps=metrics.frameMs?.mean>0?rounded(1000/metrics.frameMs.mean):null;
 return {frames:samples.length,effectiveFps,backend:samples[0]?.backend,first:samples[0]?.context,last:samples.at(-1)?.context,gpuStatus,metrics};
}
function mount(){
 if(button||!enabled)return;
 button=document.createElement('button');button.type='button';button.textContent='性能ログ 3秒計測';
 button.style.cssText='position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147483647;padding:7px 12px;background:#162f27;color:white;border:1px solid #94b9a7;border-radius:8px;font:12px system-ui;touch-action:manipulation;';
 for(const event of ['pointerdown','pointerup','touchstart','touchend'])button.addEventListener(event,e=>e.stopPropagation());
 button.addEventListener('click',async e=>{
  e.stopPropagation();
  if(capture)return;
  if(report){
   const value=JSON.stringify(report,null,2);
   try{await navigator.clipboard.writeText(value);button.textContent='コピー済み・再計測';report=null;shadowButton.disabled=false;}
   catch{
    const box=document.createElement('textarea');box.value=value;box.readOnly=true;
    box.style.cssText='position:fixed;inset:12%;width:76%;height:76%;z-index:2147483647;font:12px monospace;';
    document.body.appendChild(box);box.focus();box.select();
    const close=document.createElement('button');close.textContent='ログを閉じる';close.style.cssText='position:fixed;top:6%;right:6%;z-index:2147483647;';
    close.onclick=()=>{box.remove();close.remove();report=null;shadowButton.disabled=false;button.textContent='性能ログ 3秒計測';};document.body.appendChild(close);
   }
   return;
  }
  const current={start:performance.now(),groups:new Map(),active:true};
  capture=current;shadowButton.disabled=true;button.disabled=true;button.textContent='計測中（3秒）';
  setTimeout(()=>{
   current.active=false;button.textContent='GPU結果を集計中';
   setTimeout(()=>{
    const groups=Array.from(current.groups.values()).filter(s=>s.length).map(summarize);
    report={version:6,relightOptimizationRequested:optimizeRelight,shadowMode,shadows:shadowMode!=='off',elapsedTargetMs:3000,generatedAt:new Date().toISOString(),groups,notes:['CPU ms includes submission and possible driver stalls; not GPU time.','shadowCasters counts caster-light pairs; shadowDraws includes stencil mask quads.','B normalDraws includes sky; B drawVertices is triangle-equivalent; B GPU upload count unavailable.','GPU timing is sampled asynchronously, not every frame.','Visibility counts refer to map geometry, not facade surfaces.','Format support is inferred from extensions; framebuffer completeness and multisampled offscreen rendering are not tested.','Volume mode generates stencil shadows but skips relighting. It is not a visual quality mode.']};
    console.log('Komorebi performance capture',report);
    capture=null;button.disabled=false;button.textContent='性能ログをコピー';
   },1650);
  },3000);
 });
 const bar=document.createElement('div');
 bar.style.cssText='position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;gap:6px;white-space:nowrap;';
 button.style.position='static';button.style.transform='none';
 shadowButton=document.createElement('button');shadowButton.type='button';shadowButton.textContent='影 ON';shadowButton.setAttribute('aria-label','影の診断モードを切り替える');shadowButton.style.cssText='padding:7px 12px;background:#162f27;color:white;border:1px solid #94b9a7;border-radius:8px;font:12px system-ui;touch-action:manipulation;';
 for(const event of ['pointerdown','pointerup','touchstart','touchend'])shadowButton.addEventListener(event,e=>e.stopPropagation());
 shadowButton.addEventListener('click',e=>{e.stopPropagation();if(capture||report)return;shadowMode=modes[(modes.indexOf(shadowMode)+1)%modes.length];shadowButton.textContent=modeLabels[shadowMode];});
 relightButton=document.createElement('button');relightButton.type='button';relightButton.textContent='影反映:現行';relightButton.style.cssText=shadowButton.style.cssText;
 for(const event of ['pointerdown','pointerup','touchstart','touchend'])relightButton.addEventListener(event,e=>e.stopPropagation());
 relightButton.onclick=e=>{e.stopPropagation();if(capture||report)return;optimizeRelight=!optimizeRelight;relightButton.textContent=optimizeRelight?'影反映:試験':'影反映:現行';};
 bar.append(shadowButton,relightButton,button);document.body.appendChild(bar);
}
if(enabled&&!auto){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();}
export function beginPerformanceFrame(renderer,context){
 if(!enabled||!capture?.active||document.hidden)return null;
 let group=capture.groups.get(renderer);
 if(!group){group=[];capture.groups.set(renderer,group);}
 const caps=graphicsCapabilities(renderer),display=displayContext(renderer);
 const start=performance.now();
 const sample={start,mark:start,context:{...context(),relightOptimizationRequested:optimizeRelight,relightOptimizationStatus:renderer.relightOptimizationStatus??'unsupported backend',shadowMode,shadows:shadowMode!=='off',display},gpuStatus:'not-sampled'};
 if(!group.length)sample.context.graphicsCapabilities=caps;
 for(const key of counts)sample[key]=0;
 sample.relightStateSkipped=0;sample.relightStateWrites=0;
 const prev=previous.get(renderer);
 if(prev?.captureStart===capture.start){sample.frameMs=start-prev.time;if(sample.frameMs>0)sample.fps=1000/sample.frameMs;}
 previous.set(renderer,{captureStart:capture.start,time:start});
 sample.group=group;renderer.performanceSample=sample;
 return sample;
}
export function markPerformance(sample,key){
 const now=performance.now();sample[key]=now-sample.mark;sample.mark=now;
}
export function renderMeasured(renderer,snapshot,surfaces,sample){
 if(enabled){renderer.performanceOptimizeRelight=optimizeRelight;renderer.performanceDisableShadows=shadowMode==='off';renderer.performanceSkipRelight=shadowMode==='volume';}
 if(!sample){renderer.render(snapshot,surfaces);return;}
 const gpu=beginGpuTiming(renderer,sample);
 const start=performance.now();
 try{renderer.render(snapshot,surfaces);}
 finally{sample.rendererMs=performance.now()-start;endGpuTiming(gpu);sample.mark=performance.now();}
}
export function finishPerformanceFrame(renderer,sample,completed){
 if(!sample)return;
 renderer.performanceSample=null;
 if(!completed)return;
 sample.context.relightOptimizationStatus=renderer.relightOptimizationStatus??'unsupported backend';
 sample.cpuMs=performance.now()-sample.start;
 sample.totalDraws=(sample.backgroundDraws??0)+sample.normalDraws+sample.shadowDraws+sample.relightDraws+sample.alphaDraws;
 const group=sample.group;delete sample.group;group.push(sample);
}

// Programmatic capture for Play's sequential A/B trial; no manual debug controls.
export function startVisibilityCapture(){if(!auto||capture)throw Error('Capture unavailable');capture={start:performance.now(),groups:new Map(),active:true};}
export function stopVisibilityCapture(){if(!capture)return [];const current=capture;current.active=false;capture=null;return Array.from(current.groups.values()).filter(s=>s.length).map(summarize);}
