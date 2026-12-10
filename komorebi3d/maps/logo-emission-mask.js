// Source-space emission mask; no renderer, no mutation of logo pixels.
const distance=(data,i,r,g,b)=>Math.max(Math.abs(data[i]-r),Math.abs(data[i+1]-g),Math.abs(data[i+2]-b));
export function extractEmissionMask(data,width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||data.length!==width*height*4)
  throw Error('Invalid emission source pixels');
 const mask=new Uint8Array(width*height);
 let transparent=0,visible=0;
 for(let i=3;i<data.length;i+=4){if(data[i]<=8)transparent++;else visible++;}
 if(!visible)return {width,height,mask,method:'empty'};
 // True transparent artwork uses the source alpha, including antialiased edges.
 if(transparent>=Math.max(1,width*height*.01)){
  for(let p=0;p<mask.length;p++)mask[p]=data[p*4+3];
  return {width,height,mask,method:'alpha'};
 }
 // Opaque images: require a dominant, approximately uniform perimeter color.
 const edges=[];
 for(let x=0;x<width;x++){edges.push(x*4);if(height>1)edges.push(((height-1)*width+x)*4);}
 for(let y=1;y<height-1;y++){edges.push(y*width*4);if(width>1)edges.push((y*width+width-1)*4);}
 const bins=new Map();
 for(const i of edges){if(data[i+3]<240)continue;
  const key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4);
  const v=bins.get(key)||[0,0,0,0];v[0]++;v[1]+=data[i];v[2]+=data[i+1];v[3]+=data[i+2];bins.set(key,v);
 }
 const best=[...bins.values()].sort((a,b)=>b[0]-a[0])[0];
 if(!best||best[0]<edges.length*.5)return {width,height,mask,method:'uncertain'};
 const [r,g,b]=best.slice(1).map(v=>v/best[0]);
 let near=0,contrast=0,max=0;
 for(let p=0;p<mask.length;p++){
  const d=distance(data,p*4,r,g,b);if(d<=16)near++;if(d>=32)contrast++;max=Math.max(max,d);
 }
 // Do not light arbitrary photographs, uniform panels or ambiguous backgrounds.
 if(near<mask.length*.15||!contrast||max<32)return {width,height,mask,method:'uncertain'};
 for(let p=0;p<mask.length;p++){
  const d=distance(data,p*4,r,g,b);
  // Coverage is geometric, not relative brightness. Strong contrast is
  // fully covered even when a brighter outline is also present.
  mask[p]=Math.round(data[p*4+3]*Math.max(0,Math.min(1,(d-12)/36)));
 }
 return {width,height,mask,method:'background'};
}
export function rasterizeEmissionMask(image){
 const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
 if(!(w>0&&h>0))throw Error('Invalid emission image size');
 // Bound retained source-mask memory to 1 MiB per image.
 const scale=Math.min(1,1024/Math.max(w,h));
 const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('Emission canvas unavailable');
 ctx.drawImage(image,0,0,width,height);
 return extractEmissionMask(ctx.getImageData(0,0,width,height).data,width,height);
}
