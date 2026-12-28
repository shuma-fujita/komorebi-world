import {measureStartup} from './startup-profile.js?v=registry-batch-20261207';
// Single source of truth for P154/Commons normal reverse and optional Logo Registry previews.
// Keep the normal reverse pixel algorithm unchanged; this module uses Canvas only when called.
// Swap the dominant lettering and background colors while preserving accents.
export function reverseCommonsColors(image){
 const w=image.naturalWidth,h=image.naturalHeight;
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
 ctx.drawImage(image,0,0);
 const pixels=ctx.getImageData(0,0,w,h),data=pixels.data;
 const read=(x,y)=>{const i=(y*w+x)*4;return [data[i],data[i+1],data[i+2],data[i+3]];};
 const corners=[[0,0],[w-1,0],[0,h-1],[w-1,h-1]].map(([x,y])=>read(x,y));
 const transparent=corners.every(p=>p[3]<32);
 const background=transparent?[255,255,255]:
  [0,1,2].map(c=>Math.round(corners.reduce((sum,p)=>sum+p[c],0)/4));
 // RGB distances are integral squared values; strict integer thresholds
 // are exactly equivalent to the original square-root comparisons.
 const distanceSq=(r,g,b,q)=>{
  const dr=r-q[0],dg=g-q[1],db=b-q[2];
  return dr*dr+dg*dg+db*db;
 };
 const bins=new Map(),step=Math.max(1,Math.floor(Math.max(w,h)/512));
 for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
  const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2];
  if(data[i+3]<224||(!transparent&&distanceSq(r,g,b,background)<3025))continue;
  const key=((r>>5)<<6)|((g>>5)<<3)|(b>>5);
  let bin=bins.get(key);
  if(!bin){bin={count:0,sum:[0,0,0]};bins.set(key,bin);}
  bin.count++;bin.sum[0]+=r;bin.sum[1]+=g;bin.sum[2]+=b;
 }
 // Map insertion order preserves the original stable-sort tie rule.
 let dominant=null;
 for(const bin of bins.values())if(!dominant||bin.count>dominant.count)dominant=bin;
 if(!dominant)return null;
 const primary=dominant.sum.map(sum=>Math.round(sum/dominant.count));
 const targetBackground=primary,targetLetter=background;
 // Keep the original hue-family arithmetic and thresholds, without allocating
 // temporary arrays per pixel. Retain Math.hypot and summation order.
 const mean=(primary[0]+primary[1]+primary[2])/3;
 const dc0=primary[0]-mean,dc1=primary[1]-mean,dc2=primary[2]-mean;
 const dominantLength=Math.hypot(dc0,dc1,dc2);
 const sameColorFamily=(r,g,b)=>{
  if(distanceSq(r,g,b,primary)<7225)return true;
  if(dominantLength<12)return false;
  const m=(r+g+b)/3,v0=r-m,v1=g-m,v2=b-m;
  const length=Math.hypot(v0,v1,v2);
  if(length<12)return false;
  const similarity=((0+v0*dc0)+v1*dc1+v2*dc2)/(length*dominantLength);
  return similarity>0.88;
 };
 for(let i=0;i<data.length;i+=4){
  const r=data[i],g=data[i+1],b=data[i+2],alpha=data[i+3]/255;
  const isLetter=alpha>0&&sameColorFamily(r,g,b);
  const isBackground=!transparent&&distanceSq(r,g,b,background)<3025;
  const coverage=isLetter?Math.min(1,alpha*8):alpha,rest=1-coverage;
  data[i]=Math.round((isLetter?targetLetter[0]:isBackground?targetBackground[0]:r)*coverage+targetBackground[0]*rest);
  data[i+1]=Math.round((isLetter?targetLetter[1]:isBackground?targetBackground[1]:g)*coverage+targetBackground[1]*rest);
  data[i+2]=Math.round((isLetter?targetLetter[2]:isBackground?targetBackground[2]:b)*coverage+targetBackground[2]*rest);
  data[i+3]=255;
 }
 ctx.putImageData(pixels,0,0);
 return {image:canvas,background:(primary[0]<<16)|(primary[1]<<8)|primary[2]};
}

// One source for extracting a foreground layer independently of its background.
// PNG/WebP/JPEG use the same alpha/matte logic; original SVG stays untouched when
// there is no conversion. A complex opaque edge safely falls back to the original.
export function separateLogoLayer(original,painted,backgroundRGB){
 const w=painted.width||painted.naturalWidth,h=painted.height||painted.naturalHeight;
 if(!w||!h)return null;
 const originalCanvas=document.createElement('canvas'),layer=document.createElement('canvas');
 originalCanvas.width=layer.width=w;originalCanvas.height=layer.height=h;
 const originalCtx=originalCanvas.getContext('2d',{willReadFrequently:true});
 const layerCtx=layer.getContext('2d',{willReadFrequently:true});
 if(!originalCtx||!layerCtx)return null;
 originalCtx.drawImage(original,0,0,w,h);
 layerCtx.drawImage(painted,0,0,w,h);
 const originalData=originalCtx.getImageData(0,0,w,h).data;
 const layerImage=layerCtx.getImageData(0,0,w,h),data=layerImage.data;
 const corners=[0,w-1,w*(h-1),w*h-1].map(index=>[...originalData.slice(index*4,index*4+4)]);
 const transparent=corners.every(pixel=>pixel[3]<32);
 const flatOpaque=corners.every(pixel=>pixel[3]>248&&
  Math.max(...[0,1,2].map(c=>Math.abs(pixel[c]-corners[0][c])))<=8);
 // A transparent source already is a lossless logo-only layer when unmodified.
 if(original===painted&&transparent)return original;
 // A complex opaque edge isn't safely removable without inspecting its SVG.
 if(!transparent&&!flatOpaque)return null;
 const matte=backgroundRGB==null?
  (corners[0][0]<<16)|(corners[0][1]<<8)|corners[0][2]:backgroundRGB;
 const bg=[(matte>>16)&255,(matte>>8)&255,matte&255];
 // A full-width opaque background may contain multiple horizontal color bands.
 // Compare the original left/right edges, then use the corresponding transformed
 // row edge color as the matte. This removes reverse-only rectangular stripes
 // without erasing differently colored lettering or using brand-specific rules.
 const rowMattes=new Array(h).fill(null);
 if(!transparent&&original!==painted&&w>=6){
  const near=(dataA,i,dataB,j,tolerance)=>[0,1,2].every(c=>
   Math.abs(dataA[i+c]-dataB[j+c])<=tolerance);
  for(let y=0;y<h;y++){
   const left=y*w*4,right=(y*w+w-1)*4;
   if(originalData[left+3]<248||originalData[right+3]<248||
      !near(originalData,left,originalData,right,8)||
      !near(data,left,data,right,8))continue;
   // The edge color must cover a meaningful part of the row, not merely
   // match two coincidental points of a detailed illustration.
   let backgroundSamples=0,samples=0;
   const step=Math.max(1,Math.floor(w/32));
   for(let x=0;x<w;x+=step){
    const index=(y*w+x)*4;
    samples++;
    if(originalData[index+3]>=248&&near(originalData,index,originalData,left,12))
     backgroundSamples++;
   }
   if(backgroundSamples/samples<0.4)continue;
   rowMattes[y]=[data[left],data[left+1],data[left+2]];
  }
 }
 for(let y=0;y<h;y++){
  const rowBg=rowMattes[y]||bg;
  for(let x=0;x<w;x++){
   const i=(y*w+x)*4;
   let alpha;
   if(transparent){
    // Retain original anti-aliased coverage instead of threshold-cutting text.
    alpha=originalData[i+3]/255;
   }else{
    const difference=Math.max(...[0,1,2].map(c=>Math.abs(data[i+c]-rowBg[c])));
    alpha=difference<=2?0:Math.min(1,difference/32);
   }
   if(alpha<=0){
    data[i]=data[i+1]=data[i+2]=data[i+3]=0;
    continue;
   }
   if(alpha<1){
    // The legacy reverse is precomposited. Unmatte to avoid edge halos.
    for(let c=0;c<3;c++)
     data[i+c]=Math.max(0,Math.min(255,Math.round((data[i+c]-rowBg[c]*(1-alpha))/alpha)));
   }
   data[i+3]=Math.round(alpha*255);
  }
 }
 layerCtx.putImageData(layerImage,0,0);
 return layer;
}

export function prepareLogoDisplay(image,{reversed=false,background='auto'}={}){
 const manual=typeof background==='string'&&/^#[0-9a-f]{6}$/i.test(background)
  ?Number.parseInt(background.slice(1),16):null;
 const result=reversed?reverseCommonsColors(image):null;
 const converted=result?.image??image;
 const inferred=result?.background??null;
 // Keep unchanged images untouched (including SVG vectors) without a manual background.
 if(!result&&manual===null)return {image,background:null,separated:false};
 let layer=null;
 try{layer=separateLogoLayer(image,converted,result?result.background:null)}
 catch{/* Inaccessible pixel data: retain usable original or reverse result. */}
 return {image:layer||converted,background:manual??inferred,separated:Boolean(layer)};
}



// Count the visible coverage of SVG paint colors, not the number of SVG paths.
// An inconclusive or inaccessible canvas leaves the previous vector rule intact.
export function dominantSvgPaintByArea(pixels,width,height,colors,{minimumRatio=1.5}={}){
 if(!pixels||!width||!height||!Array.isArray(colors)||!colors.length)return null;
 const counts=colors.map(()=>0);
 const stride=Math.max(1,Math.floor(Math.max(width,height)/512));
 for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
  const i=(y*width+x)*4;
  if(pixels[i+3]<224)continue;
  let best=-1,nearest=Infinity;
  for(let j=0;j<colors.length;j++){
   const color=colors[j],d=Math.hypot(pixels[i]-color[0],pixels[i+1]-color[1],pixels[i+2]-color[2]);
   if(d<nearest){nearest=d;best=j}
  }
  if(nearest<=48)counts[best]++;
 }
 const ordered=counts.map((count,index)=>({count,index})).sort((a,b)=>b.count-a.count);
 if(!ordered[0]?.count||ordered.length>1&&ordered[0].count<ordered[1].count*minimumRatio)return null;
 return colors[ordered[0].index];
}
function visibleSvgPrimary(image,colors){
 if(!image?.naturalWidth||!image?.naturalHeight||!colors.length)return null;
 try{
  // Downsample only for scoring. The returned logo remains SVG vector data.
  const scale=Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight));
  const width=Math.max(1,Math.round(image.naturalWidth*scale));
  const height=Math.max(1,Math.round(image.naturalHeight*scale));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
  ctx.drawImage(image,0,0,width,height);
  return dominantSvgPaintByArea(ctx.getImageData(0,0,width,height).data,width,height,colors);
 }catch{return null} // e.g. a tainted image in a sandboxed iframe
}

// Protect secondary dark neutral SVG strokes and lettering when the reversed
// background would hide them. Keep colorful accents and readable black unchanged.
export function svgSecondaryContrastReplacement(paint,background){
 if(Math.max(...paint)>112||Math.max(...paint)-Math.min(...paint)>18)return null;
 const luminance=rgb=>rgb.reduce((sum,v,i)=>{
  const c=v/255,linear=c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
  return sum+linear*[0.2126,0.7152,0.0722][i];
 },0);
 const contrast=(a,b)=>{
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
 };
 return contrast(paint,background)<4.5&&contrast([255,255,255],background)>=4.5?'#ffffff':null;
}

// Vector-only preview path. Unsupported structures return null; SVG previews retain their original vector. Never insert source XML into the page.
export function reverseSvgColors(text,{reversed=true,background=null,transparentReplacement=null,image=null}={}){
 if(typeof text!=='string'||text.length>5*1024*1024||/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))return null;
 const doc=new DOMParser().parseFromString(text,'image/svg+xml'),root=doc.documentElement;
 if(root.localName!=='svg'||root.namespaceURI!=='http://www.w3.org/2000/svg'||doc.querySelector('parsererror'))return null;
 const shapes=new Set(['path','rect','circle','ellipse','polygon','polyline','line','text','tspan']);
 const allowed=new Set(['svg','g','title','desc','defs','style','clipPath',...shapes]);
 const clipIds=new Set(),ids=new Set(),clipRefs=[];
 // Only unambiguous local clip references are supported; keep definitions intact.
 for(const e of [root,...root.querySelectorAll('[id]')]){
  if(!e.hasAttribute('id'))continue;
  const id=e.getAttribute('id');
  if(ids.has(id))return null;
  ids.add(id);
  if(e.localName==='clipPath')clipIds.add(id);
 }
 const classes=new Map();
 for(const style of root.querySelectorAll('style')){
  const css=style.textContent;
  const rule=/(\.[\w-]+(?:\s*,\s*\.[\w-]+)*)\s*\{\s*((?:(?:fill|stroke|stroke-width)\s*:\s*[^;{}]+;?\s*)+)\}/g;
  if(css.replace(rule,'').trim())return null;
  for(const m of css.matchAll(rule)){
   for(const selector of m[1].split(',')){
   const name=selector.trim().slice(1);
   const paints=classes.get(name)||{};
   for(const d of m[2].split(';')){
    const [k,v]=d.split(':');if(v)paints[k.trim()]=v.trim();
   }
   classes.set(name,paints);
   }
  }
  style.remove();
 }
 const parse=value=>{
  const v=value.trim().toLowerCase();
  if(v==='none')return null;
  const named={black:'#000000',white:'#ffffff',red:'#ff0000',green:'#008000',blue:'#0000ff'};
  let h=named[v]||v;
  if(/^#[0-9a-f]{3}$/.test(h))h='#'+[...h.slice(1)].map(c=>c+c).join('');
  if(/^#[0-9a-f]{6}$/.test(h))return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
  const m=v.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
  if(m&&m.slice(1).every(n=>Number(n)<=255))return m.slice(1).map(Number);
  throw new Error('Unsupported paint');
 };
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const hex=p=>'#'+p.map(v=>v.toString(16).padStart(2,'0')).join('');
 const entries=[];
 try{
  for(const e of [root,...root.querySelectorAll('*')]){
   if(e.namespaceURI!==root.namespaceURI||!allowed.has(e.localName))return null;
   for(const a of e.attributes){
    if(a.name==='clip-path'){
     const ref=/^url\(\s*#([\w.-]+)\s*\)$/.exec(a.value);
     if(a.value!=='none'&&(!ref||e===root||e.closest('defs,clipPath')))return null;
     if(ref)clipRefs.push(ref[1]);
     continue;
    }
    if(a.name==='clipPathUnits'){
     if(e.localName!=='clipPath'||!['userSpaceOnUse','objectBoundingBox'].includes(a.value))return null;
     continue;
    }
    if(a.name==='clip-rule'){
     if(!['nonzero','evenodd'].includes(a.value))return null;
     continue;
    }
    if(!/^(xmlns|viewBox|width|height|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|d|points|fill|fill-rule|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|stroke-opacity|fill-opacity|opacity|transform|preserveAspectRatio|id|font-size|font-family|font-weight|text-anchor|version|class)$/.test(a.name)||/url\s*\(|javascript:|data:/i.test(a.value))return null;
   }
   for(const name of (e.getAttribute('class')||'').split(/\s+/)){
    for(const [k,v] of Object.entries(classes.get(name)||{})){
     if(/url\s*\(|javascript:|data:/i.test(v))return null;
     e.setAttribute(k,v);
    }
   }
   if(!shapes.has(e.localName)||e.closest('defs,clipPath'))continue;
   for(const attr of ['fill','stroke']){
    let owner=e;while(owner&&!owner.hasAttribute(attr))owner=owner.parentElement;
    const rgb=parse(owner?.getAttribute(attr)??(attr==='fill'?'black':'none'));
    if(rgb)entries.push({e,attr,rgb});
   }
  }
 }catch{return null}
 if(clipRefs.some(id=>!clipIds.has(id))||!entries.length)return null;
 // Initial vector heuristic: count painted shapes, not pixels. A full-viewBox
 // first rectangle is treated as a background only when its geometry matches.
 const vb=(root.getAttribute('viewBox')||'').trim().split(/[ ,]+/).map(Number);
 const first=[...root.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line,text')].find(e=>!e.closest('defs,clipPath'));
 const bgEntry=entries.find(x=>x.e===first&&x.attr==='fill');
 const full=first?.localName==='rect'&&bgEntry&&!first.closest('[transform],[clip-path]')&&!first.hasAttribute('rx')&&!first.hasAttribute('ry')&&vb.length===4&&
  ['x','y','width','height'].every((a,i)=>Number(first.getAttribute(a)??(i<2?0:NaN))===vb[i]);
 const bg=background&&/^#[0-9a-f]{6}$/i.test(background)?parse(background):full?bgEntry.rgb:transparentReplacement?parse(transparentReplacement):null;
 if(!reversed){
  if(full)first.remove();
  return {svg:new XMLSerializer().serializeToString(root),background:null};
 }
 const bins=new Map();
 for(const x of entries){
  if(x===bgEntry&&full||full&&distance(x.rgb,bgEntry.rgb)<55)continue;
  const k=hex(x.rgb);const b=bins.get(k)||{rgb:x.rgb,count:0};b.count++;bins.set(k,b);
 }
 const previousPrimary=[...bins.values()].sort((a,b)=>b.count-a.count)[0]?.rgb;
 const primary=visibleSvgPrimary(image,[...bins.values()].map(x=>x.rgb))||previousPrimary;
 if(!primary)return null;
 const chroma=p=>{const mean=p.reduce((a,b)=>a+b,0)/3;return p.map(v=>v-mean)};
 const pc=chroma(primary),pl=Math.hypot(...pc);
 for(const x of entries){
  if(full&&x.e===first)continue;
  const c=chroma(x.rgb),l=Math.hypot(...c);
  const same=distance(x.rgb,primary)<85||(l>=12&&pl>=12&&c.reduce((s,v,i)=>s+v*pc[i],0)/(l*pl)>0.88);
  if(same)x.e.setAttribute(x.attr,bg?hex(bg):'none');
  else if(full&&distance(x.rgb,bgEntry.rgb)<55)x.e.setAttribute(x.attr,hex(primary));
  else{
   const readable=svgSecondaryContrastReplacement(x.rgb,primary);
   if(readable)x.e.setAttribute(x.attr,readable);
  }
 }
 if(full)first.remove();
 if(!bg){
  // Paint a vector background with holes at the original primary shapes.
  // Clone the original geometry before changing its paint to black in a mask.
  const ns=root.namespaceURI;
  const mask=doc.createElementNS(ns,'mask');
  let id='reverse-cutout';while(doc.getElementById(id))id+='-';
  mask.setAttribute('id',id);mask.setAttribute('maskUnits','userSpaceOnUse');
  if(vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0)return null;
  const rect=()=>{const e=doc.createElementNS(ns,'rect');['x','y','width','height'].forEach((a,i)=>e.setAttribute(a,String(vb[i])));return e;};
  ['x','y','width','height'].forEach((a,i)=>mask.setAttribute(a,String(vb[i])));
  const white=rect();white.setAttribute('fill','white');mask.append(white);
  const copy=root.cloneNode(true);
  for(const e of copy.querySelectorAll('[id]'))e.removeAttribute('id');
  const originals=[...root.querySelectorAll('*')],clones=[...copy.querySelectorAll('*')];
  for(let i=0;i<originals.length;i++){
   const e=originals[i],c=clones[i];
   if(!shapes.has(e.localName)||e.closest('defs,clipPath'))continue;
   for(const attr of ['fill','stroke']){
    const entry=entries.find(x=>x.e===e&&x.attr===attr);
    c.setAttribute(attr,entry&&e.getAttribute(attr)==='none'?'black':'none');
   }
  }
  // The mask's copied visible geometry uses the original clip definitions.
  // Drop copied definitions rather than duplicating or stripping their IDs.
  for(const e of copy.querySelectorAll('defs,clipPath'))e.remove();
  while(copy.firstChild)mask.append(copy.firstChild);
  const defs=doc.createElementNS(ns,'defs');defs.append(mask);
  const backdrop=rect();backdrop.setAttribute('fill',hex(primary));backdrop.setAttribute('mask','url(#'+id+')');
  root.prepend(defs,backdrop);
 }
 return {svg:new XMLSerializer().serializeToString(root),background:(primary[0]<<16)|(primary[1]<<8)|primary[2],transparentCutout:!bg};
}

 // Shared format dispatch for texture consumers. SVG paint changes happen
 // before rasterization; unsupported SVGs retain their original image.
 export async function prepareRemoteLogoDisplay(image,url,settings,{transparentReplacement=null,profileBackend='',profileId=null,runImageWork=work=>work()}={}){
  if(!/\.svg(?:[?#]|$)/i.test(url))return runImageWork(()=>measureStartup("logo:reverse-raster"+(profileBackend?":"+profileBackend:""),profileId??url,()=>prepareLogoDisplay(image,settings)));
  const manual=/^#[0-9a-f]{6}$/i.test(settings.background)?settings.background:null;
  const fallback={image,background:manual?parseInt(manual.slice(1),16):null,vector:true};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
  try{
   const response=await fetch(url,{credentials:'omit',signal:controller.signal});
   if(!response.ok)throw Error('SVG HTTP '+response.status);
   const svgText=await response.text();
   const result=await runImageWork(()=>measureStartup("logo:reverse-svg"+(profileBackend?":"+profileBackend:""),profileId??url,()=>reverseSvgColors(svgText,{reversed:settings.reversed,background:manual,transparentReplacement,image})));
   if(!result)throw Error('Unsupported SVG structure');
   const vector=new Image();
   vector.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(result.svg);
   await vector.decode();
   return {image:vector,background:result.background??fallback.background,vector:true};
  }catch(error){
   console.warn('SVG direct processing unavailable:',error?.message||error);
   return fallback;
  }finally{clearTimeout(timer)}
 }
