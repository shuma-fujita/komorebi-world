// Local optical glow: padded, preblurred coverage and color. No screen buffer.
export function glowLayout(aspect){
 if(!Number.isFinite(aspect)||aspect<=0)return null;
 const w=Math.max(8,Math.round(256*Math.min(1,aspect))),h=Math.max(8,Math.round(256*Math.min(1,1/aspect)));
 const short=Math.min(w,h),sigma=Math.max(1.25,short*.075),outerSigma=Math.max(2.5,short*.23),margin=Math.ceil(outerSigma*3)+2;
 return {w,h,margin,sigma,outerSigma,width:w+2*margin,height:h+2*margin,padX:margin/w,padY:margin/h};
}
// Separable Gaussian over premultiplied color and coverage, zero outside the image.
export function blurGlowPixels(input,width,height,sigma){
 const radius=Math.ceil(sigma*3),kernel=Array.from({length:2*radius+1},(_,i)=>Math.exp(-.5*((i-radius)/sigma)**2));
 const total=kernel.reduce((a,b)=>a+b,0);for(let i=0;i<kernel.length;i++)kernel[i]/=total;
 const temp=new Float32Array(input.length),output=new Float32Array(input.length);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let k=-radius;k<=radius;k++){
  if(x+k<0||x+k>=width)continue;
  const a=(y*width+x)*4,b=(y*width+x+k)*4,t=kernel[k+radius];
  for(let c=0;c<4;c++)temp[a+c]+=input[b+c]*t;
 }
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let k=-radius;k<=radius;k++){
  if(y+k<0||y+k>=height)continue;
  const a=(y*width+x)*4,b=((y+k)*width+x)*4,t=kernel[k+radius];
  for(let c=0;c<4;c++)output[a+c]+=temp[b+c]*t;
 }
 return output;
}
export function createGlowCanvas(image,mask,layout,background){
 const {w,h,margin,sigma,outerSigma,width,height}=layout;
 const sample=document.createElement('canvas');sample.width=w;sample.height=h;
 const ctx=sample.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Glow canvas unavailable');
 ctx.fillStyle='#'+background.toString(16).padStart(6,'0');ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
 const colors=ctx.getImageData(0,0,w,h).data;
 let coverage=null;
 if(mask){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.drawImage(mask,0,0,w,h);coverage=ctx.getImageData(0,0,w,h).data;}
 const pixels=new Float32Array(width*height*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,j=((y+margin)*width+x+margin)*4,a=coverage?coverage[i]/255:1;
  // Prefer saturated source pixels for the halo hue; white outlines must
  // not dominate the color of a colored luminous glyph.
  const r=colors[i]/255,g=colors[i+1]/255,b=colors[i+2]/255;
  const peak=Math.max(r,g,b),low=Math.min(r,g,b),sat=peak>0?1-low/peak:0;
  const weight=.12+.88*sat;
  for(let c=0;c<3;c++)pixels[j+c]=colors[i+c]/255*a*weight;
  pixels[j+3]=a;
 }
 const blurred=blurGlowPixels(pixels,width,height,sigma);
 const outer=blurGlowPixels(pixels,width,height,outerSigma);
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const out=canvas.getContext('2d');if(!out)throw Error('Glow output unavailable');
 const data=out.createImageData(width,height);
 for(let i=0;i<blurred.length;i+=4){
  const a=blurred[i+3],b=outer[i+3];if(a+b<1e-6)continue;
  const rgb=[0,1,2].map(c=>blurred[i+c]+outer[i+c]*1.6);
  const peak=Math.max(...rgb);
  if(peak>1e-8)for(let c=0;c<3;c++)data.data[i+c]=Math.round(255*rgb[c]/peak);
  // Two spatial scales share one cached texture and one additive draw.
  const halo=Math.max(0,a-.60*pixels[i+3])*.85+b*1.5;
  data.data[i+3]=Math.round(255*Math.min(1,halo));
 }
 out.putImageData(data,0,0);return canvas;
}
// Existing facade quads use canonical UVs even when their winding differs.
// Derive outward orientation from +U cross +V and build front-facing padded quads.
export function paddedGlowGeometry(positions,uvs,padX,padY){
 const p=[],uv=[];
 for(let i=0,j=0;i+17<positions.length;i+=18,j+=12){
  const a=positions.slice(i,i+3),b=positions.slice(i+3,i+6),d=positions.slice(i+15,i+18);
  const du=uvs[j+2]-uvs[j],dv=uvs[j+11]-uvs[j+1];
  // Only complete rectangular sign UVs. Partial-band inlays cannot safely expand.
  if(Math.abs(du)<.999999||Math.abs(dv)<.999999)continue;
  const u=b.map((v,k)=>(v-a[k])/du),v=d.map((n,k)=>(n-a[k])/dv);
  const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],len=Math.hypot(...cross);
  if(!(len>1e-8))continue;
  const origin=a.map((n,k)=>n-u[k]*uvs[j]-v[k]*uvs[j+1]+cross[k]/len*.006);
  for(const [s,t] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
   const x=s*(1+2*padX)-padX,y=t*(1+2*padY)-padY;
   p.push(...origin.map((n,k)=>n+u[k]*x+v[k]*y));uv.push(s,t);
  }
 }
 return {positions:p,uvs:uv};
}
