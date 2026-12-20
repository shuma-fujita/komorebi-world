import {glowLayout,createGlowCanvas,paddedGlowGeometry} from './logo-glow.js';
import {measureStartup} from './startup-profile.js?v=registry-batch-20261207';
// Application-owned UV facade renderer for the pinned Komorebi Engine.
// Opaque solid wall bands and PNG logo inlays share one facade plane.
// Keep the fixed Engine mesh contract unchanged.
import {loadWikidataLogo,reportWikidataLogoStage} from './wikidata-logo.js?v=commons-edge-v1-20261128';
import {registryLogoForId,loadRegistryLogoImage,prepareRegistryEmissionMask} from './logo-registry-source.js?v=emission-settings-20261208';
import {reverseCommonsColors,prepareRemoteLogoDisplay} from './logo-color-reverse.js?v=startup-direct-20261207';
import {WIKIDATA_SIGN_OVERRIDES} from '../objects/buildings/logos/wikidata-sign-config.js?v=logo-reversed-bool-v2-20261205';
// Commons-only brands have null PNG URLs; existing brands retain local PNG fallbacks.
// Optional per-brand sign background; other Commons logos keep automatic sampling.
const dynamicWikidataIds=new Map(),dynamicRegistryIds=new Map();
export function registerWikidataFacade(id){
 if(!/^Q[1-9]\d*$/.test(id))throw Error('Invalid Wikidata logo id');
 const texture='wikidata:'+id;
 dynamicWikidataIds.set(texture,id);
 return texture;
}
export function registerRegistryFacade(id){
 if(!registryLogoForId(id))throw Error('Invalid or unavailable Registry logo: '+id);
 dynamicRegistryIds.set(id,id);
 return id;
}
const registryForTexture=name=>dynamicRegistryIds.get(name)??(registryLogoForId(name)?.id||null);
const wikidataForTexture=name=>dynamicWikidataIds.get(name)??(/^wikidata:Q[1-9]\d*$/.test(name)?name.slice(9):null);
const hasFacadeTexture=name=>Object.hasOwn(TEXTURE_URLS,name)||dynamicWikidataIds.has(name)||dynamicRegistryIds.has(name);
// The local-PNG registry is also the single source of truth for name-only fallback.
// Removing a PNG URL automatically disables that fallback for the brand.
const TEXTURE_URLS=Object.freeze({
 nitori:null,
 yamadaDenki:null,
 komeda:null,
 acom:null,
 matsumotoKiyoshi:new URL('../assets/textures/brands/matsumoto-kiyoshi.png?v=matsumoto-kiyoshi-v1-20261127',import.meta.url).href,
 mosBurger:new URL('../assets/textures/brands/mos-burger-trimmed.png?v=mos-burger-v1-20261125',import.meta.url).href,
 daikokuya:new URL('../assets/textures/brands/daikokuya.png?v=doutor-daikokuya-v1-20261124',import.meta.url).href,
 doutor:new URL('../assets/textures/brands/doutor.png?v=doutor-padding-v2-20261124',import.meta.url).href,
 welcia:new URL('../assets/textures/brands/welcia.png?v=welcia-png-v1-20261124',import.meta.url).href,
 bamiyan:new URL('../assets/textures/brands/bamiyan.png',import.meta.url).href,
 kaikatsu:new URL('../assets/textures/brands/kaikatsu.png',import.meta.url).href,
 isomaru:new URL('../assets/textures/brands/isomaru.png?v=brand-png-20261123',import.meta.url).href,
 hoshino:new URL('../assets/textures/brands/hoshino.png?v=brand-png-20261123',import.meta.url).href
});
export const hasLocalFacadePng=brandId=>Boolean(TEXTURE_URLS[brandId]);

 // Local PNG brands still need dimensions before synchronous geometry creation.
 // Wikidata/QID facades are built only after their Commons image has loaded.
 const imageAspectRatios=new Map();
 let metadataPending=null;
 export function getFacadeImageAspectRatio(texture,fallback=1){
  return imageAspectRatios.get(texture)??fallback;
 }
 // A rectangular source is stored in a square UV texture. The physical sign
 // stretches that texture by facadeAspect, so compensate in the destination
 // rectangle: its physical width/height must equal the cropped source ratio.
 export function fitFacadeLogoImage(canvasWidth,canvasHeight,sourceWidth,sourceHeight,facadeAspect,padding=0,anchor='center'){
  if(![canvasWidth,canvasHeight,sourceWidth,sourceHeight,facadeAspect].every(
   v=>Number.isFinite(v)&&v>0)||!Number.isFinite(padding)||padding<0||padding>=.5)
   return null;
  const maxWidth=canvasWidth*(1-2*padding),maxHeight=canvasHeight*(1-2*padding);
  const uvRatio=(sourceWidth/sourceHeight)/facadeAspect;
  const width=Math.min(maxWidth,maxHeight*uvRatio),height=width/uvRatio;
  return {x:anchor==='top-left'?0:(canvasWidth-width)/2,y:anchor==='top-left'?0:(canvasHeight-height)/2,width,height};
 }
 export function prepareFacadeImageMetadata(){
  if(typeof Image==='undefined')return Promise.resolve(imageAspectRatios.size);
  if(metadataPending)return metadataPending;
  const pending=Object.entries(TEXTURE_URLS).filter(([name,url])=>url&&!imageAspectRatios.has(name));
  metadataPending=Promise.all(pending.map(([name,url])=>new Promise(resolve=>{
   const image=new Image();
    // TODO: 既存PNGロゴを全廃しRegistry方式へ移行したら、このPNG寸法取得処理ごと削除する。
    image.crossOrigin='anonymous';
   const timer=setTimeout(()=>{image.onload=null;image.onerror=null;resolve();},8000);
   image.onload=()=>{
    clearTimeout(timer);
    const w=image.naturalWidth,h=image.naturalHeight;
    if(w>0&&h>0)imageAspectRatios.set(name,w/h);
    resolve();
   };
   image.onerror=()=>{clearTimeout(timer);resolve();};
   image.src=url;
  }))).then(()=>imageAspectRatios.size).finally(()=>{metadataPending=null;});
  return metadataPending;
 }

function isFace(face){
 return hasFacadeTexture(face?.texture)&&Array.isArray(face.positions)&&
  Array.isArray(face.uvs)&&face.positions.length%18===0&&
  face.uvs.length===face.positions.length/3*2&&
  Array.isArray(face.backgroundPositions)&&face.backgroundPositions.length%18===0&&
  face.positions.length+face.backgroundPositions.length>0&&
  Number.isInteger(face.backgroundColor)&&face.backgroundColor>=0&&face.backgroundColor<=0xffffff;
}
// Match the actual uniform area of each brand image, rather than its old
// approximate fallback color. A solid RGB material is used in either case.
// Sample the four outermost corners. Require a majority of matching opaque
// colors; otherwise retain the configured fallback. Explicit legacy sample
// positions remain supported.
export function chooseFacadeCornerColor(pixels,fallback){
 const counts=new Map();
 for(const p of pixels){
  if(p[3]!==255)continue;
  const color=(p[0]<<16)|(p[1]<<8)|p[2];
  counts.set(color,(counts.get(color)||0)+1);
 }
 for(const [color,count] of counts)if(count>=3)return color;
 return fallback;
}
// Find the most common opaque color family along the actual PNG perimeter.
 // Return an actual sampled RGB, not the bucket's approximated color.
 export function chooseFacadeEdgeColor(pixels,fallback){
  const groups=new Map();
  for(const p of pixels){
   if(p[3]!==255)continue;
   const key=(p[0]>>4)*256+(p[1]>>4)*16+(p[2]>>4);
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(p);
  }
  const group=[...groups.values()].sort((a,b)=>b.length-a.length)[0];
  if(!group?.length)return fallback;
  const mean=[0,1,2].map(i=>group.reduce((sum,p)=>sum+p[i],0)/group.length);
  const distance=p=>mean.reduce((sum,m,i)=>sum+(p[i]-m)**2,0);
  const p=group.reduce((best,p)=>distance(p)<distance(best)?p:best);
  return (p[0]<<16)|(p[1]<<8)|p[2];
 }
 function sampledColor(face,resource){
 // A successfully fetched Commons logo defines its own facade background.
 // Never use the bundled PNG's legacy blue when the remote logo has white corners.
 if(face.backgroundSample!=='fixed'&&resource.dynamicReady&&resource.commonsCornerColor!==null&&resource.commonsCornerColor!==undefined)return resource.commonsCornerColor;
 if(!resource.ready||face.backgroundSample==='fixed')return face.backgroundColor;
 const [u,v]=face.backgroundUV||[.04,.04];
 const legacy=u!==.04||v!==.04;
 const edge=face.backgroundSample==='edge';
 const key=edge?'edge:'+face.backgroundColor:legacy?u+','+v:'corners:'+face.backgroundColor;
 if(resource.colors.has(key))return resource.colors.get(key)??face.backgroundColor;
 let color=null;
 try{
  const image=resource.image,w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(ctx&&w>0&&h>0){
   const read=(x,y)=>{
    ctx.clearRect(0,0,1,1);
    ctx.drawImage(image,x,y,1,1,0,0,1,1);
    return ctx.getImageData(0,0,1,1).data;
   };
   if(edge){
    const pixels=[];
    for(let i=0;i<12;i++){
     const x=Math.round((w-1)*i/11),y=Math.round((h-1)*i/11);
     pixels.push(read(x,0),read(x,h-1),read(0,y),read(w-1,y));
    }
    color=chooseFacadeEdgeColor(pixels,face.backgroundColor);
   }else if(legacy){
    const p=read(Math.min(w-1,Math.max(0,Math.floor(u*w))),Math.min(h-1,Math.max(0,Math.floor((1-v)*h))));
    if(p[3]===255)color=(p[0]<<16)|(p[1]<<8)|p[2];
   }else{
    color=chooseFacadeCornerColor([read(0,0),read(w-1,0),read(0,h-1),read(w-1,h-1)],face.backgroundColor);
   }
  }
 }catch{/* Keep the configured solid fallback when pixel access fails. */}
 resource.colors.set(key,color);
 return color??face.backgroundColor;
}
// One layer per canvas / active Engine renderer; no modifications to pinned Engine.
export function createMapFacadeTextureLayer(renderer,{workQueue=null}={}){
 const isThree=Boolean(renderer?.THREE);
 if(!renderer?.createSurface)throw new Error("Surface renderer required");
 let disposed=false;
 const workOwner={};
 const runImageWork=work=>{
 if(disposed)throw Error('Logo work cancelled');
 return workQueue?workQueue.enqueue(workOwner,()=>{
  if(disposed)throw Error('Logo work cancelled');
  return work();
 }):work();
 };
 const cache=new Map(),resources=new Map(),retired=[];
 const lineColors=new Map();
 function ensureLineColor(n){
  if(lineColors.has(n))return lineColors.get(n);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');ctx.fillStyle='#'+n.toString(16).padStart(6,'0');ctx.fillRect(0,0,1,1);
  const t=renderer.createSurfaceTexture();try{renderer.uploadSurfaceTexture(t,canvas);lineColors.set(n,t);return t;}catch(e){renderer.releaseSurfaceTexture(t);throw e;}
 }
 let lineTexture=null,lineGlowTexture=null;
 function lineTextures(){
  if(lineTexture&&lineGlowTexture)return;
  const make=(w,h,paint,data=false)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');if(!ctx)throw Error('Line canvas unavailable');const im=ctx.createImageData(w,h);for(let y=0;y<h;y++)im.data.set(paint(y,h),y*4);ctx.putImageData(im,0,0);const t=renderer.createSurfaceTexture({data});try{renderer.uploadSurfaceTexture(t,c);return t;}catch(e){renderer.releaseSurfaceTexture(t);throw e;}};
  if(!lineTexture)lineTexture=make(1,1,()=>[255,255,255,255]);
  if(!lineGlowTexture)lineGlowTexture=make(1,128,(y,h)=>{const d=Math.abs((y+.5)/h-.5)*7;const a=.65*Math.exp(-.5*(d/.7)**2)+.24*Math.exp(-.5*(d/1.6)**2);return [255,255,255,Math.round(255*a)];},true);
 }
 // PNG-free Commons brands use the same texture path with no network-dependent placeholder file.
 // Every brand owns its texture; all geometry and camera operations remain
 // identical across the fixed WebGL1/Three.js rendering backends.
 const resourceKey=(name,anchor)=>anchor==='top-left'?name+'|top-left':name;
 const faceResourceKey=face=>resourceKey(face.texture,face.logoAnchor);
 const ensureResource=(name,url,anchor='center')=>{
  const key=resourceKey(name,anchor);
  if(resources.has(key))return resources.get(key);
  const resource={name,url,ready:false,failed:false,image:new Image(),texture:null,material:null,colors:new Map()};
  resource.texture=renderer.createSurfaceTexture();
  const image=resource.image;
  // World modules and local PNG assets may be served from a different origin.
  // Request a CORS-enabled image before assigning src for GPU texture upload.
  // TODO: 既存PNGロゴを全廃したら、このPNG専用CORS設定・読込経路・専用設定を画像と一緒に削除する。
  if(url)image.crossOrigin='anonymous';
  image.decoding='async';
  const upload=source=>{
   if(disposed)return false;
   try{
    renderer.uploadSurfaceTexture(resource.texture,source);
    resource.image=source;resource.colors.clear();resource.ready=true;
    return true;
   }catch(error){resource.failed=true;console.warn('PNG facade upload failed:',name,error);return false;}
  };
  image.onload=()=>{
   const work=()=>{if(!disposed&&!resource.dynamicReady)measureStartup(isThree?"texture:three-mark":"texture:webgl-upload",name,()=>upload(image));};
   if(workQueue)void runImageWork(work).catch(error=>{if(!disposed){resource.failed=true;console.warn('Facade upload queue failed:',name,error);}});
   else work();
  };
  // Mirror the candidate used by Chappy Devkit's Wikidata Logo Lab.
  // Sample the unmodified Commons image; only a broad opaque field can supply
  // a background color. Otherwise use white rather than a logo glyph color.
  const inspectCommonsCorners=remote=>{
   try{
    const w=remote.naturalWidth,h=remote.naturalHeight;
    if(!(w>0&&h>0))return {color:null,transparent:null};
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)return {color:null,transparent:null};
    ctx.drawImage(remote,0,0);
    const data=ctx.getImageData(0,0,w,h).data;
    const at=(x,y)=>{
     const i=(y*w+x)*4;
     return [data[i],data[i+1],data[i+2],data[i+3]];
    };
    const corners=[at(0,0),at(w-1,0),at(0,h-1),at(w-1,h-1)];
    const transparent=corners.every(p=>p[3]===0);
    let minX=w,minY=h,maxX=-1,maxY=-1;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     if(data[(y*w+x)*4+3]===0)continue;
     minX=Math.min(minX,x);minY=Math.min(minY,y);
     maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    let color=0xffffff;
    if(maxX>=0){
     const bw=maxX-minX+1,bh=maxY-minY+1;
     const edge=[],inside=[];
     for(let i=0;i<64;i++){
      const x=Math.round(minX+(bw-1)*i/63),y=Math.round(minY+(bh-1)*i/63);
      edge.push(at(x,minY),at(x,maxY),at(minX,y),at(maxX,y));
     }
     for(let yi=0;yi<20;yi++)for(let xi=0;xi<20;xi++){
      const x=Math.round(minX+(bw-1)*(xi+.5)/20);
      const y=Math.round(minY+(bh-1)*(yi+.5)/20);
      inside.push(at(x,y));
     }
     const candidate=chooseFacadeEdgeColor(edge,null);
     if(candidate!==null){
      const key=(p)=>(p[0]>>4)*256+(p[1]>>4)*16+(p[2]>>4);
      const target=key([(candidate>>16)&255,(candidate>>8)&255,candidate&255]);
      const share=pixels=>pixels.filter(p=>p[3]===255&&key(p)===target).length/pixels.length;
      if(share(edge)>=.45&&share(inside)>=.35)color=candidate;
     }
    }
    return {color,transparent};
   }catch(error){
    return {color:null,transparent:null};
   }
  };
  const wikidataId=wikidataForTexture(name),registryId=registryForTexture(name);
  if(wikidataId||registryId)resource.activate=()=>{
   const backend=isThree?'B':'A';
   if(resource.activated)return;
   if(wikidataId)reportWikidataLogoStage(wikidataId,backend,'loading');
   resource.activated=true;
   const pending=wikidataId?loadWikidataLogo(wikidataId):loadRegistryLogoImage(registryId);
   pending.then(async remote=>{
    if(disposed){if(wikidataId)reportWikidataLogoStage(wikidataId,backend,'cancelled');return;}
    // Contain the remote logo in the existing sign rectangle, preserving aspect
    // without rebuilding the map or changing the shared facade wall selection.
    const width=image.naturalWidth||512,height=image.naturalHeight||512;
    let canvas=null,maskFit=null;
    // Fit the visible logo rather than transparent margins. If pixel reading
    // is blocked or the image is fully transparent, retain the original fit.
    let sx=0,sy=0,sw=remote.naturalWidth,sh=remote.naturalHeight;
    let cropStatus='未検出';
    await runImageWork(()=>measureStartup('logo:crop:'+backend,name+' '+sw+'x'+sh,()=>{try{
     const probe=document.createElement('canvas');
     probe.width=sw;probe.height=sh;
     const probeCtx=probe.getContext('2d',{willReadFrequently:true});
     if(probeCtx){
      probeCtx.drawImage(remote,0,0);
      const rgba=probeCtx.getImageData(0,0,sw,sh).data;
      let left=sw,top=sh,right=-1,bottom=-1;
      for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
       if(rgba[(y*sw+x)*4+3]<=8)continue;
       if(x<left)left=x;if(x>right)right=x;
       if(y<top)top=y;if(y>bottom)bottom=y;
      }
      if(right>=left&&bottom>=top){
       sx=left;sy=top;sw=right-left+1;sh=bottom-top+1;
       cropStatus='検出成功';
      }else cropStatus='不透明画素なし';
     }
    }catch(error){cropStatus='画素取得失敗: '+(error?.name||'Error');}}));
    // The UV rectangle already has the Commons aspect when metadata prepared
    // successfully. Fill the square texture in that case: UV geometry restores
    // the original proportions. Otherwise preserve the old contain fallback.
    const remoteAspect=remote.naturalWidth/remote.naturalHeight;
    // Remote images finish before their tenant overlay geometry is built.
    // The SAME module supplies the real image ratio when that mesh is created.
    imageAspectRatios.set(name,remoteAspect);
    const actualAspect=resource.geometryAspect??remoteAspect;
    const geometryMatchesCommons=resource.geometryAspect!==null&&
     Number.isFinite(actualAspect)&&actualAspect>0&&
     Math.abs(actualAspect/remoteAspect-1)<.01;
    // The visible alpha bounds may have a DIFFERENT aspect from the full file.
    // Preserve that visible aspect too, even when padding/cropping is applied.
    const corners=await runImageWork(()=>measureStartup("logo:background:"+backend,name,()=>inspectCommonsCorners(remote)));
    const padding=anchor!=='top-left'&&geometryMatchesCommons&&corners.transparent!==false ? .2 : 0;
    const fitted=fitFacadeLogoImage(width,height,sw,sh,actualAspect,padding,anchor);
    if(!fitted)throw Error('Invalid logo or facade aspect ratio');
    const signOverride=wikidataId?WIKIDATA_SIGN_OVERRIDES[wikidataId]:null;
    const display=registryId?registryLogoForId(registryId)?.display:null;
    // Explicit Registry display settings change only this sign texture.
    // Untouched P154, Registry and dedicated facades keep their original path.
    const styled=display&&(display.reversed===true||display.background!=='auto');
    const prepared=styled?await prepareRemoteLogoDisplay(remote,registryLogoForId(registryId).url,display,{transparentReplacement:'#FFFFFF',profileBackend:backend,profileId:name,runImageWork}):null;
     if(disposed)return;
    const reverse=!prepared&&signOverride?.reversed?await runImageWork(()=>measureStartup("logo:reverse-p154:"+backend,name,()=>reverseCommonsColors(remote))):null;
    const logoSource=prepared?.image??reverse?.image??remote;
    await runImageWork(()=>measureStartup("logo:canvas:"+backend,name,()=>{
     canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
     if(prepared?.vector){
      // Use the full vector viewBox; original pixel crop coordinates do not
      // necessarily match the decoded transformed SVG dimensions.
      const vectorFit=fitFacadeLogoImage(width,height,logoSource.naturalWidth,logoSource.naturalHeight,actualAspect,padding,anchor);
      if(!vectorFit)throw Error('Invalid vector logo aspect ratio');
      ctx.drawImage(logoSource,vectorFit.x,vectorFit.y,vectorFit.width,vectorFit.height);
      maskFit={sx:0,sy:0,sw:remote.naturalWidth,sh:remote.naturalHeight,dest:vectorFit};
     }else{ctx.drawImage(logoSource,sx,sy,sw,sh,fitted.x,fitted.y,fitted.width,fitted.height);maskFit={sx,sy,sw,sh,dest:fitted};}}));
    if(await runImageWork(()=>measureStartup(isThree?"texture:three-mark":"texture:webgl-upload",name,()=>upload(canvas)))){
     resource.commonsCornerColor=prepared?.background??signOverride?.background??reverse?.background??corners.color;
     if(wikidataId)reportWikidataLogoStage(wikidataId,'adoptedColor','success',resource.commonsCornerColor===null?'判定不可（従来色）':'#'+resource.commonsCornerColor.toString(16).padStart(6,'0'));
     resource.dynamicReady=true;
     resource.logoAspect=actualAspect;
     // Glow must sample the same fitted/styled pixels as the visible sign.
     if(registryId)resource.glowSource=canvas;
     if(registryId)void prepareRegistryEmissionMask(registryId,remote,work=>runImageWork(()=>measureStartup('logo:emission-mask',name,work))).then(mask=>{
      if(!mask||disposed||!maskFit||['empty','uncertain'].includes(mask.method))return;
      return runImageWork(()=>{
       if(disposed)return;
       const source=document.createElement('canvas');source.width=mask.width;source.height=mask.height;
       const ctx=source.getContext('2d');if(!ctx)return;
       const pixels=ctx.createImageData(mask.width,mask.height);
       for(let p=0;p<mask.mask.length;p++){const i=p*4;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=mask.mask[p];pixels.data[i+3]=255;}
       ctx.putImageData(pixels,0,0);
       const aligned=document.createElement('canvas');aligned.width=width;aligned.height=height;
       const out=aligned.getContext('2d');if(!out)return;
       out.fillStyle='#000';out.fillRect(0,0,width,height);
       const {sx,sy,sw,sh,dest}=maskFit,rx=mask.width/remote.naturalWidth,ry=mask.height/remote.naturalHeight;
       out.drawImage(source,sx*rx,sy*ry,sw*rx,sh*ry,dest.x,dest.y,dest.width,dest.height);
       const texture=renderer.createSurfaceTexture({data:true});
       try{renderer.uploadSurfaceTexture(texture,aligned);resource.emissionMask=texture;resource.emissionAligned=aligned;}
       catch(error){renderer.releaseSurfaceTexture(texture);throw error;}
      });
     }).catch(error=>{if(!disposed)console.warn('Optional emission texture unavailable:',name,error);});
     if(wikidataId)reportWikidataLogoStage(wikidataId,backend,'success');
    }
    else throw Error('Texture upload did not complete');
   }).catch(error=>{
    if(!disposed)resource.failed=true;
    if(wikidataId)reportWikidataLogoStage(wikidataId,backend,disposed?'cancelled':'failed',error?.message||error);
    console.warn('Remote logo unavailable:',name,error?.message||error);
   });
  };
  image.onerror=()=>{
   if(!disposed&&url){resource.failed=true;console.warn('PNG facade not found:',url);}
  };
  resources.set(key,resource);
  if(url)image.src=url;
  return resource;
 };
 for(const [name,url] of Object.entries(TEXTURE_URLS))ensureResource(name,url);
 function geometryFor(face){
  if(cache.has(face))return cache.get(face);
  const entry={wall:renderer.createSurface(face.backgroundPositions,null),logo:renderer.createSurface(face.positions,face.uvs),roof:renderer.createSurface(face.roofPositions||[],null),bands:(face.colorBands||[]).map(b=>({color:b.color,part:renderer.createSurface(b.positions,null)}))};
  if(face.facadeLine?.positions?.length){
   const l=face.facadeLine;
   entry.line=renderer.createSurface(l.positions,l.uvs);
   const g=paddedGlowGeometry(l.positions,l.uvs,0,3);
   entry.lineGlow=renderer.createSurface(g.positions,g.uvs);
  }
  cache.set(face,entry);return entry;
 }
 function ensureGlow(resource,config,color){
  if(!resource.dynamicReady||!config?.enabled||!(config.intensity>0))return null;
  const full=config.mode==='full';if(!full&&!resource.emissionAligned)return null;
  const key=full?'full':'logo';resource.glows??=new Map();
  if(resource.glows.has(key))return resource.glows.get(key);
  const layout=glowLayout(resource.logoAspect);if(!layout)return null;
  const record={layout,texture:null};resource.glows.set(key,record);
  Promise.resolve().then(()=>runImageWork(()=>{
   if(disposed)return;
   const canvas=createGlowCanvas(resource.glowSource,full?null:resource.emissionAligned,layout,color);
   const texture=renderer.createSurfaceTexture({data:true});
   try{renderer.uploadSurfaceTexture(texture,canvas);record.texture=texture;}
   catch(error){renderer.releaseSurfaceTexture(texture);throw error;}
  })).catch(error=>{if(!disposed)console.warn('Optional logo glow unavailable:',resource.name,error);});
  return record;
 }
 function forget(face,entry){
  for(const part of [entry.wall,entry.logo,entry.roof,entry.glow,entry.line,entry.lineGlow,...entry.bands.map(b=>b.part)])if(part)retired.push(part);
  cache.delete(face);
 }
 return {
  get state(){return disposed?'disposed':
   [...resources.values()].some(r=>r.ready)?'ready':
   [...resources.values()].some(r=>r.failed)?'failed':'loading';},
  // Start remote work without rendering placeholder geometry. A fully uploaded
  // image is required before replacing an ordinary building wall.
  genericFailure(id){
   const name=String(id).startsWith('registry:')?id:'wikidata:'+id;
   return Boolean(resources.get(name)?.failed);
  },
  preloadGeneric(id){
   if(disposed)return false;
   const name=String(id).startsWith('registry:')?registerRegistryFacade(id):registerWikidataFacade(id);
   const resource=ensureResource(name,null);
   resource.activate?.();
   return Boolean(resource.ready&&resource.dynamicReady);
  },
  prepare(faces){
   if(disposed)return [];
   const all=Array.isArray(faces)?faces.filter(isFace):[];
   for(const face of all)if(!resources.has(faceResourceKey(face)))ensureResource(face.texture,TEXTURE_URLS[face.texture]??null,face.logoAnchor);
   const current=new Set(all);
   for(const [face,entry] of cache)if(!current.has(face))forget(face,entry);
   const valid=all;
   // Collect the ratios of actual UV faces before activating any image load.
   // A mismatch (or missing ratio) always disables stretched full-canvas fill.
   const geometryAspects=new Map();
   for(const face of valid){
    const aspect=face.logoAspectRatio;
    const key=faceResourceKey(face);
    const previous=geometryAspects.get(key);
    geometryAspects.set(key,
     Number.isFinite(aspect)&&aspect>0&&(previous===undefined||previous!==null&&Math.abs(previous/aspect-1)<.01)
      ?aspect:null);
   }
   for(const [name,aspect] of geometryAspects){
    const resource=resources.get(name);
    if(resource&&!resource.activated)resource.geometryAspect=aspect;
   }
   for(const face of valid){
    const resource=resources.get(faceResourceKey(face));
    resource?.activate?.();
    if(cache.has(face))geometryFor(face);
    else measureStartup(isThree?'facade:geometry-three':'facade:geometry-webgl',face.texture,()=>geometryFor(face));
   }
   const items=[];
   for(const face of valid){
    const entry=cache.get(face),resource=resources.get(faceResourceKey(face)),color=sampledColor(face,resource);
    const config=face.emission;
    let emission=null;
    if(resource.dynamicReady&&config?.enabled&&config.intensity>0&&(config.mode==='full'||resource.emissionMask)){
     if(!entry.emission||entry.emission.mask!==resource.emissionMask){
      const srgb=n=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
      const n=config.color==='original'?null:parseInt(config.color.slice(1),16);
      entry.emission={strength:config.intensity,full:config.mode==='full',tint:n===null?[-1,-1,-1]:[srgb(n>>16&255),srgb(n>>8&255),srgb(n&255)],mask:resource.emissionMask};
     }
     emission=entry.emission;
    }
    for(const [part,tint,texture] of [[entry.wall,color,null],[entry.logo,color,resource.ready?resource.texture:null],[entry.roof,color,null],...entry.bands.map(b=>[b.part,b.color,null])])if(part)items.push(renderer.surfaceItem(part,tint,texture,part===entry.logo?emission:null));
    if(entry.line){
     const n=face.facadeLine.color;
     const tint=[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];
     const linear=tint.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
     // A white texture would replace the daytime tint in the existing inlay shader.
     // Use a one-pixel colored texture per color, shared by all configured buildings.
     const t=ensureLineColor(n);
     const e=config?.enabled&&config.intensity>0?{strength:config.intensity,full:true,tint:linear,mask:t}:null;
     items.push(renderer.surfaceItem(entry.line,n,t,e));
     if(e&&entry.lineGlow){lineTextures();const item=renderer.surfaceItem(entry.lineGlow,0xffffff,lineGlowTexture);item.surface.glow={strength:config.intensity,tint};items.push(item);}
    }
    const glow=emission?ensureGlow(resource,config,color):null;
    if(glow?.texture){
     if(entry.glow===undefined){const g=paddedGlowGeometry(face.positions,face.uvs,glow.layout.padX,glow.layout.padY);entry.glow=renderer.createSurface(g.positions,g.uvs);}
     if(entry.glow){
      if(!entry.glowItem){const item=renderer.surfaceItem(entry.glow,0xffffff,glow.texture);const n=config.color==='original'?null:parseInt(config.color.slice(1),16);item.surface.glow={strength:config.intensity,tint:n===null?[-1,-1,-1]:[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255]};entry.glowItem=item;}
      items.push(entry.glowItem);
     }
    }
   }
   return items;
  },
  releaseRetired(){for(const part of retired.splice(0))renderer.releaseGeometry(part);},
  dispose(){
   if(disposed)return;
   disposed=true;
   workQueue?.cancel(workOwner);
   for(const res of resources.values()){
    res.image.onload=null;res.image.onerror=null;
   }
   for(const [face,entry] of cache)forget(face,entry);
   for(const res of resources.values()){renderer.releaseSurfaceTexture(res.texture);if(res.emissionMask)renderer.releaseSurfaceTexture(res.emissionMask);for(const glow of res.glows?.values()??[])if(glow.texture)renderer.releaseSurfaceTexture(glow.texture);}
   for(const t of lineColors.values())renderer.releaseSurfaceTexture(t);lineColors.clear();
   if(lineTexture)renderer.releaseSurfaceTexture(lineTexture);if(lineGlowTexture)renderer.releaseSurfaceTexture(lineGlowTexture);
   resources.clear();
   for(const part of retired.splice(0))renderer.releaseGeometry(part);
  }
 };
}
