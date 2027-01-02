// Shared PNG UV facade geometry for any named store. Only data-level
// geometry is generated here; the fixed Komorebi Engine is left untouched.
// Texture selection is handled by app-owned Renderer A/B facade layers.
import {paintConvenienceGlazing,entranceLogoSize,paintConvenienceFasciaDividers} from './facade-glazing.js';
import {CONVENIENCE_DOOR_WIDTH_M,groundGlazingTop} from './facade-glazing.js';
import {getFacadeImageAspectRatio} from '../../maps/map-facade-textures.js?v=startup-direct-20261207';
import {groundFacadeBlockedWalls,selectLogoWalls,facadeRoadRank,selectFourDirectionLogoWalls,selectTenantEntranceWall,selectTenantLogoWalls} from '../../maps/entrance-wall-selection.js?v=shared-facade-priority-v1-20261128';
// All fascia colors and image UV rectangles are disjoint parts of ONE plane.
// Local PNG, Wiki and Registry use the same wall-panel geometry.
const WALL_IMAGE_OFFSET_M=.012;
const WALL_COLOR_OFFSET_M=WALL_IMAGE_OFFSET_M;

// Horizontal density is independent of building height and floor count.
// Use the nominal full-size sign width and the existing wall-fit margin,
// not the occupied vertical span, to keep the selection stable across floors.
const MAX_UPPER_LOGO_HEIGHT_M=2.65;
const LOGO_WALL_MARGIN_M=.35;
const DENSE_LOGO_FRACTION=.8;
export function suppressDenseLogoWalls(polygon,indices,aspectRatio,assessment=null,maxHeight=MAX_UPPER_LOGO_HEIGHT_M,availableWidths=null){
 const n=polygon.length;
 if(indices.length<2||!Number.isFinite(aspectRatio)||aspectRatio<=0)return indices.slice();
 const widths=polygon.map((p,i)=>availableWidths?availableWidths.get(i)??0:Math.hypot(polygon[(i+1)%n][0]-p[0],polygon[(i+1)%n][1]-p[1]));
 const dense=new Set(indices.filter(i=>widths[i]>0&&
  Math.min(maxHeight*aspectRatio,Math.max(0,widths[i]-LOGO_WALL_MARGIN_M))/widths[i]>=DENSE_LOGO_FRACTION));
 // Only contiguous dense faces of the same frontage compete. Sharp corners
 // separate independent sign directions, using the frontage's 70 degree boundary.
 const ranks=new Map((assessment??[]).map(edge=>[edge.i,facadeRoadRank(edge)]));
 const sameFrontage=(i,j)=>{
  const a=polygon[i],b=polygon[(i+1)%n],c=polygon[j],d=polygon[(j+1)%n];
  const ax=b[0]-a[0],az=b[1]-a[1],bx=d[0]-c[0],bz=d[1]-c[1];
  return (ax*bx+az*bz)/(Math.hypot(ax,az)*Math.hypot(bx,bz))>Math.cos(70*Math.PI/180);
 };
 const visited=new Set(),removed=new Set();
 for(const i of dense){
  if(visited.has(i))continue;
  const cluster=[i];visited.add(i);
  for(let j=0;j<cluster.length;j++){
   const k=cluster[j];
   for(const neighbor of [(k+n-1)%n,(k+1)%n])
    if(dense.has(neighbor)&&!visited.has(neighbor)&&sameFrontage(k,neighbor)){visited.add(neighbor);cluster.push(neighbor);}
  }
  cluster.sort((a,b)=>(ranks.get(b)??0)-(ranks.get(a)??0)||widths[b]-widths[a]||a-b);
  for(const loser of cluster.slice(1))removed.add(loser);
 }
 return indices.filter(i=>!removed.has(i));
}

function texturedQuad(surface,a,b,c,d,ua,ub,uc,ud){
 for(const [p,uv] of [[a,ua],[b,ub],[c,uc],[a,ua],[c,uc],[d,ud]]){
  surface.positions.push(...p);
  surface.uvs.push(...uv);
 }
}
// A shared occupancy rule determines the facade, never a brand-name condition.
export function imageFacadeMode({bottom,top,groundGlassTop}={}){
 const ground=Number.isFinite(bottom)&&Number.isFinite(top)&&Number.isFinite(groundGlassTop)&&
  groundGlassTop>bottom+1e-8&&groundGlassTop<=top+1e-8;
 if(!ground)return 'upper-only';
 return top>groundGlassTop+1e-8?'ground-and-upper':'ground-only';
}

export function paintImageFacade(quad,mesh,polygon,{bottom,top,texturedFaces=null,ownerKey=null,texture,backgroundColor,drawFallbackLogo=null,logoAspectRatio=1,backgroundUV=[.04,.04],backgroundSample='corners',groundGlassTop=null,entranceEdgeIndex=null,logoOnGroundFasciaOnly=false,blockedWalls=null,logoWallIndices=null,facadeAssessment=null,sideBands=null,logoVerticalRange=null,logoSidePadding=0,bandsAcrossLogo=false,fitUpperRegion=false,facadeLines=null,logoWallMode='upper',tenantWallSpans=null,tenantFloors=null,tenantLogoRectangles=null,tenantKey=null,groundFacadeBlocked=null,signRectangles=null}={}){
 if(!Array.isArray(polygon)||polygon.length<4||
  !Number.isFinite(bottom)||!Number.isFinite(top)||bottom<0||top-bottom<1.5||
  !polygon.every(p=>p.length===2&&p.every(Number.isFinite))||
  typeof texture!=='string'||!texture||!Array.isArray(backgroundUV)||backgroundUV.length!==2||backgroundUV.some(v=>!Number.isFinite(v)||v<0||v>1)||!Number.isFinite(logoAspectRatio)||logoAspectRatio<=0||!Number.isInteger(backgroundColor)||backgroundColor<0||backgroundColor>0xffffff)return false;
 if(Array.isArray(tenantFloors)&&tenantFloors.length>1)return paintContinuousTenant(quad,mesh,polygon,{bottom,top,texturedFaces,ownerKey,texture,backgroundColor,drawFallbackLogo,logoAspectRatio,backgroundUV,backgroundSample,groundGlassTop,entranceEdgeIndex,logoOnGroundFasciaOnly,blockedWalls,logoWallIndices,facadeAssessment,sideBands,logoVerticalRange,logoSidePadding,bandsAcrossLogo,fitUpperRegion,facadeLines,logoWallMode,tenantFloors,tenantKey,groundFacadeBlocked});

 // Sign rectangles replace equal-sized sections of the opaque building wall.
 // Background strips and the image are disjoint parts of a single plane.
 if(Array.isArray(signRectangles)){
  if(!Array.isArray(texturedFaces)||!signRectangles.length)return false;
  const ratio=getFacadeImageAspectRatio(texture,logoAspectRatio);
  const winding=polygon.reduce((s,p,i)=>{const q=polygon[(i+1)%polygon.length];return s+p[0]*q[1]-q[0]*p[1];},0);
  if(Math.abs(winding)<.01)return false;
  const surface={texture,ownerKey,bottom,top,backgroundColor,backgroundUV,backgroundSample:'corners',
   logoAspectRatio:ratio,positions:[],uvs:[],backgroundPositions:[],colorBands:[],
   ...(signRectangles.every(r=>r.anchor==='left-center')?{logoAnchor:'left-center'}:{})};
  const panel=(a,b,c,d)=>surface.backgroundPositions.push(...a,...b,...c,...a,...c,...d);
  for(const r of signRectangles){
   const p=polygon[r.wallIndex],q=polygon[(r.wallIndex+1)%polygon.length];
   if(!p||!q||!Number.isFinite(r.start)||!Number.isFinite(r.end)||!Number.isFinite(r.bottom)||
      !Number.isFinite(r.top)||r.start<0||r.end>1||r.end<=r.start||r.bottom<0||
      r.top>top+1e-7||r.top<=r.bottom)continue;
   const dx=q[0]-p[0],dz=q[1]-p[1],length=Math.hypot(dx,dz);
   const width=length*(r.end-r.start),height=r.top-r.bottom;
   if(width<.12||height<.12)continue;
   const pos=(u,y)=>[p[0]+dx*u/length+Math.sign(winding)*dz/length*WALL_IMAGE_OFFSET_M,y,
    p[1]+dz*u/length-Math.sign(winding)*dx/length*WALL_IMAGE_OFFSET_M];
   let left=length*r.start,right=length*r.end;
   let lower=r.bottom,upper=r.top;
   if(r.frame){
    const thickness=Math.min(.05,width*.08,height*.08);
    let band=surface.colorBands.find(item=>item.color===0x808080);
    if(!band){band={color:0x808080,positions:[]};surface.colorBands.push(band);}
    const strip=(u0,u1,y0,y1)=>{
     const a=pos(u0,y0),b=pos(u1,y0),c=pos(u1,y1),d=pos(u0,y1);
     band.positions.push(...a,...b,...c,...a,...c,...d);
    };
    strip(left,right,lower,lower+thickness);
    strip(left,right,upper-thickness,upper);
    strip(left,left+thickness,lower+thickness,upper-thickness);
    strip(right-thickness,right,lower+thickness,upper-thickness);
    left+=thickness;right-=thickness;lower+=thickness;upper-=thickness;
   }
   const iw=Math.min((right-left)*.9,(upper-lower)*.88*ratio),ih=iw/ratio,middle=(left+right)/2;
   const anchored=r.anchor==='left-center';
   const imageLeft=anchored?(winding>0?right-iw:left):middle-iw/2;
   const imageRight=imageLeft+iw;
   const y1=(lower+upper+ih)/2,y0=y1-ih;
   panel(pos(left,lower),pos(imageLeft,lower),pos(imageLeft,upper),pos(left,upper));
   panel(pos(imageRight,lower),pos(right,lower),pos(right,upper),pos(imageRight,upper));
   panel(pos(imageLeft,lower),pos(imageRight,lower),pos(imageRight,y0),pos(imageLeft,y0));
   panel(pos(imageLeft,y1),pos(imageRight,y1),pos(imageRight,upper),pos(imageLeft,upper));
   const corners=[pos(imageLeft,y0),pos(imageRight,y0),pos(imageRight,y1),pos(imageLeft,y1)];
   const uv=winding>0?[[1,0],[0,0],[0,1],[1,1]]:[[0,0],[1,0],[1,1],[0,1]];
   texturedQuad(surface,...corners,...uv);
  }
  if(!surface.positions.length)return false;
  surface.bottom=Math.min(...signRectangles.map(r=>r.bottom));
  surface.top=Math.max(...signRectangles.map(r=>r.top));
  if(tenantKey)surface.tenantKey=tenantKey;
  texturedFaces.push(surface);
  return true;
 }
 // Use the actual decoded PNG ratio; retain the configured ratio only if the image could not load.
 if(Array.isArray(texturedFaces))logoAspectRatio=getFacadeImageAspectRatio(texture,logoAspectRatio);
 let twiceArea=0;
 for(let i=0;i<polygon.length;i++){
  const p=polygon[i],q=polygon[(i+1)%polygon.length];
  twiceArea+=p[0]*q[1]-q[0]*p[1];
 }
 if(Math.abs(twiceArea)<.01)return false;
 const outward=Math.sign(twiceArea);
 const fullWalls=polygon.map((a,i)=>{
  const b=polygon[(i+1)%polygon.length];
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  return {a,dx,dz,length,i};
 }).filter(w=>w.length>.1);
 // A tenant span retains the original wall orientation and index. Never construct
 // a closed tenant polygon here: its internal partition edges are not facades.
 const limited=Array.isArray(tenantWallSpans);
 const walls=limited?tenantWallSpans.flatMap(span=>{
  const w=fullWalls.find(w=>w.i===span.wallIndex);
  if(!w||!Number.isFinite(span.start)||!Number.isFinite(span.end)||span.start<0||span.end>1||span.end<=span.start)return [];
  const k=span.end-span.start;
  return [{...w,a:[w.a[0]+w.dx*span.start,w.a[1]+w.dz*span.start],dx:w.dx*k,dz:w.dz*k,length:w.length*k,start:span.start,end:span.end}];
 }).filter(w=>w.length>.1):fullWalls;
 // The shared wall selector groups contiguous road frontages and excludes
 // obstructed faces. Call it here too for editor previews
 // and direct painters which do not receive the map's road-aware selection.
 const selectedIndices=Array.isArray(logoWallIndices)
  ?logoWallIndices:selectLogoWalls(polygon,[],[],blockedWalls);
 const allowedLogos=new Set(selectedIndices);
 const logoWalls=fullWalls.filter(w=>allowedLogos.has(w.i));
 if(!walls.length)return false;
 const useTexture=Array.isArray(texturedFaces);
 const facadeMode=imageFacadeMode({bottom,top,groundGlassTop});
 const withGroundGlass=facadeMode!=='upper-only';
 const isGroundOnly=facadeMode==='ground-only';
 const groundBlocked=withGroundGlass?(groundFacadeBlocked??groundFacadeBlockedWalls(polygon,blockedWalls,CONVENIENCE_DOOR_WIDTH_M)):blockedWalls;
 // A branded ground floor reserves its upper 25% as the fascia.
 // The glazing ends below it; logos occupy only fascia + contiguous upper walls.
 const glassTop=withGroundGlass?groundGlazingTop(bottom,groundGlassTop):bottom;
 // The existing fascia height is fixed. Fit the image inside the full door-width area.
 const buildingEntranceWall=walls.filter(w=>w.i===entranceEdgeIndex&&w.length>=CONVENIENCE_DOOR_WIDTH_M-1e-7&&!blockedWalls?.has(w.i)).sort((a,b)=>b.length-a.length)[0];
 const entranceWall=limited&&withGroundGlass?selectTenantEntranceWall(polygon,walls,blockedWalls,facadeAssessment,CONVENIENCE_DOOR_WIDTH_M):buildingEntranceWall;
 const hasEntrance=isGroundOnly&&!!entranceWall;
 const isEntrance=w=>limited?w===entranceWall:w.i===entranceEdgeIndex;
 const logoAreaBottom=withGroundGlass?glassTop:bottom;
 let facadeLogoWalls=withGroundGlass&&Number.isInteger(entranceEdgeIndex)
  ?fullWalls.filter(w=>w.i===entranceEdgeIndex)
  :logoOnGroundFasciaOnly&&withGroundGlass?[]:logoWalls;
 if(limited&&withGroundGlass){
  facadeLogoWalls=entranceWall?[entranceWall]:[];
 }else if(facadeMode==='upper-only'){
  if(limited){
   facadeLogoWalls=selectTenantLogoWalls(polygon,walls,blockedWalls,facadeAssessment,logoWallMode);
  }else if(logoWallMode==='fourDirections'){
   const chosen=new Set(selectFourDirectionLogoWalls(polygon,facadeAssessment));
   facadeLogoWalls=fullWalls.filter(w=>chosen.has(w.i));
  }
  if(logoWallMode!=='fourDirections'){
   const widths=limited?new Map(facadeLogoWalls.map(w=>[w.i,w.length])):null;
   const retained=new Set(suppressDenseLogoWalls(polygon,facadeLogoWalls.map(w=>w.i),logoAspectRatio,facadeAssessment,fitUpperRegion?Math.max(0,top-bottom-.28):MAX_UPPER_LOGO_HEIGHT_M,widths));
   facadeLogoWalls=facadeLogoWalls.filter(w=>retained.has(w.i));
  }
 }
 // Keep decorative bands at one absolute height on every eligible wall,
 // including walls without a logo. The entrance wall determines that height.
 const bandReference=facadeLogoWalls[0]??null;
 const referenceFasciaOnly=logoOnGroundFasciaOnly&&isGroundOnly;
 const referenceTop=referenceFasciaOnly?groundGlassTop:top;
 const referenceEntranceSize=isGroundOnly&&bandReference
  ?(hasEntrance&&isEntrance(bandReference)
   ?{height:Math.min(groundGlassTop-logoAreaBottom,CONVENIENCE_DOOR_WIDTH_M/logoAspectRatio)}
   :entranceLogoSize(bandReference.length,groundGlassTop-logoAreaBottom,logoAspectRatio,{fit:true}))
  :null;
 const referenceHeight=bandReference?(referenceEntranceSize
  ?referenceEntranceSize.height
  :Math.min(fitUpperRegion?Infinity:MAX_UPPER_LOGO_HEIGHT_M,referenceTop-logoAreaBottom-.28,
   (bandReference.length-LOGO_WALL_MARGIN_M)/logoAspectRatio)):0;
 const referenceBottom=withGroundGlass?logoAreaBottom:(logoAreaBottom+referenceTop-referenceHeight)/2;
 const bandHeight=withGroundGlass?groundGlassTop-logoAreaBottom:referenceHeight;
 const surface={texture,ownerKey,bottom,top,backgroundColor,backgroundUV,backgroundSample,logoAspectRatio,
  backgroundPositions:[],positions:[],uvs:[],colorBands:[]};
 // Background color is geometry, never an image-covered wall.
 const place=(wall,u,y,offset)=>{
  const {a,dx,dz,length}=wall;
  return [a[0]+dx*u/length+outward*dz/length*offset,
   y,a[1]+dz*u/length-outward*dx/length*offset];
 };
 function face(w,u0,u1,y0,y1,uv0,uv1,uv2,uv3){
  if(u1<=u0||y1<=y0)return;
  const a=place(w,u0,y0,WALL_IMAGE_OFFSET_M),b=place(w,u1,y0,WALL_IMAGE_OFFSET_M);
  const c=place(w,u1,y1,WALL_IMAGE_OFFSET_M),d=place(w,u0,y1,WALL_IMAGE_OFFSET_M);
  texturedQuad(surface,a,b,c,d,uv0,uv1,uv2,uv3);
 }
 // Custom fascia colors are real wall panels, not stripes over a white
 // rectangle. Split the original plane into disjoint background/color/image
 // rectangles. This is shared by all sources; PNG is only a legacy adapter.
 const fasciaBands=Array.isArray(sideBands)&&bandHeight>0?sideBands
  .filter(b=>b&&b.from>=0&&b.to<=1&&b.to>b.from&&Number.isInteger(b.color))
  .map(b=>({bottom:referenceBottom+bandHeight*b.from,
   top:referenceBottom+bandHeight*b.to,color:b.color}))
   .filter(b=>b.bottom>=logoAreaBottom-1e-7&&b.top<=top+1e-7):[];
 // Perimeter strips occupy disjoint solid panel regions, independent of logo wall selection.
 const lineHeight=facadeLines&&!withGroundGlass?Math.min(facadeLines.lineHeight,(top-bottom)/4):0;
 const lineColor=lineHeight>0?parseInt(facadeLines.color.slice(1),16):null;
 const lines=lineHeight>0?[...(facadeLines.bottomLine?[{bottom,top:bottom+lineHeight}]:[]),...(facadeLines.topLine?[{bottom:top-lineHeight,top}]:[])]:[];
 if(lines.length)surface.facadeLine={color:lineColor,positions:[],uvs:[]};
 function panel(w,u0,u1,y0,y1,color){
  if(u1<=u0||y1<=y0)return;
  const a=place(w,u0,y0,WALL_COLOR_OFFSET_M),b=place(w,u1,y0,WALL_COLOR_OFFSET_M);
  const c=place(w,u1,y1,WALL_COLOR_OFFSET_M),d=place(w,u0,y1,WALL_COLOR_OFFSET_M);
  if(!useTexture){quad(mesh,a,b,c,d,color);return;}
  if(lines.some(line=>Math.abs(y0-line.bottom)<1e-7&&Math.abs(y1-line.top)<1e-7)&&color===lineColor){
   const uv=outward>0?[[1,0],[0,0],[0,1],[1,1]]:[[0,0],[1,0],[1,1],[0,1]];
   texturedQuad(surface.facadeLine,a,b,c,d,...uv);return;
  }
  let positions=surface.backgroundPositions;
  if(color!==backgroundColor){
   let item=surface.colorBands.find(b=>b.color===color);
   if(!item){item={color,positions:[]};surface.colorBands.push(item);}
   positions=item.positions;
  }
  positions.push(...a,...b,...c,...a,...c,...d);
 }
 // Split each ordinary panel at the exact fascia band boundaries. No second
 // stripe mesh, depth offset, or overlapping white polygon is generated.
 function solid(w,u0,u1,y0,y1,bandLeft=0,bandRight=0,skipLines=false){
  if(u1<=u0||y1<=y0)return;
  if(lines.length&&!skipLines){
   const ys=[y0,y1];for(const line of lines)for(const y of [line.bottom,line.top])if(y>y0&&y<y1)ys.push(y);
   ys.sort((a,b)=>a-b);
   for(let i=0;i<ys.length-1;i++){const lo=ys[i],hi=ys[i+1],mid=(lo+hi)/2;
    if(lines.some(l=>mid>=l.bottom&&mid<l.top))panel(w,u0,u1,lo,hi,lineColor);
    else solid(w,u0,u1,lo,hi,bandLeft,bandRight,true);
   }return;
  }
  if(!fasciaBands.length){panel(w,u0,u1,y0,y1,backgroundColor);return;}
  const xs=[u0,u1];
  if(!bandsAcrossLogo)for(const x of [bandLeft,bandRight])
   if(x>u0+1e-8&&x<u1-1e-8)xs.push(x);
  xs.sort((a,b)=>a-b);
  for(let i=0;i<xs.length-1;i++){
   const a=xs[i],b=xs[i+1],middle=(a+b)/2;
   const striped=bandsAcrossLogo||middle<=bandLeft||middle>=bandRight;
   if(!striped){panel(w,a,b,y0,y1,backgroundColor);continue;}
   const ys=[y0,y1];
   for(const stripe of fasciaBands){
    if(stripe.bottom>y0+1e-8&&stripe.bottom<y1-1e-8)ys.push(stripe.bottom);
    if(stripe.top>y0+1e-8&&stripe.top<y1-1e-8)ys.push(stripe.top);
   }
   ys.sort((a,b)=>a-b);
   for(let j=0;j<ys.length-1;j++){
    const lo=ys[j],hi=ys[j+1],ymid=(lo+hi)/2;
    // Last supplied band wins, matching the previous paint order.
    let color=backgroundColor;
    for(const stripe of fasciaBands)
     if(ymid>=stripe.bottom&&ymid<stripe.top)color=stripe.color;
    panel(w,a,b,lo,hi,color);
   }
  }
 }
 function imageInlay(w,u0,u1,y0,y1,uv){
  if(!bandsAcrossLogo||!fasciaBands.length){
   face(w,u0,u1,y0,y1,...uv);return;
  }
  // A continuous band may intersect the image on upper-floor facades.
  // Cut the image UV rectangle at the band edge, not draw over the image.
  const ys=[y0,y1];
  for(const stripe of fasciaBands){
   if(stripe.bottom>y0+1e-8&&stripe.bottom<y1-1e-8)ys.push(stripe.bottom);
   if(stripe.top>y0+1e-8&&stripe.top<y1-1e-8)ys.push(stripe.top);
  }
  ys.sort((a,b)=>a-b);
  const interpolate=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  for(let i=0;i<ys.length-1;i++){
   const lo=ys[i],hi=ys[i+1],mid=(lo+hi)/2;
   if(fasciaBands.some(b=>mid>=b.bottom&&mid<b.top)){
    solid(w,u0,u1,lo,hi);continue;
   }
   const low=(lo-y0)/(y1-y0),high=(hi-y0)/(y1-y0);
   face(w,u0,u1,lo,hi,
    interpolate(uv[0],uv[3],low),interpolate(uv[1],uv[2],low),
    interpolate(uv[1],uv[2],high),interpolate(uv[0],uv[3],high));
  }
 }
 for(const wall of walls){
  // For an obstructed ground-floor face, leave both glazing and the fascia
  // in the building's original wall material. Upper-storey branding remains.
  if(withGroundGlass&&groundBlocked?.has(wall.i)){
   if(top>groundGlassTop+1e-8)solid(wall,0,wall.length,groundGlassTop,top);
   continue;
  }
  const wallBottom=logoAreaBottom+(lines.some(l=>l.bottom===bottom)?lineHeight:0);
  const wallTop=top-(lines.some(l=>l.top===top)?lineHeight:0);
  for(const line of lines)panel(wall,0,wall.length,line.bottom,line.top,lineColor);
  if(withGroundGlass&&!groundBlocked?.has(wall.i)){
   // Existing convenience glass panels, with exactly one entrance edge.
   const rect=(u0,u1,y0,y1,tint,offset=0)=>{
    if(u1<=u0||y1<=y0)return;
    quad(mesh,place(wall,u0,y0,.09+offset),place(wall,u1,y0,.09+offset),
     place(wall,u1,y1,.09+offset),place(wall,u0,y1,.09+offset),tint);
   };
   paintConvenienceGlazing(rect,{length:wall.length,bottom,top:glassTop,
    side:isEntrance(wall)?'front':'side'});
   if(isGroundOnly&&isEntrance(wall)){
    // The panel joints continue the glass mullions through the fascia.
    // Each joint is a darker shade of the band it crosses, and stays
    // slightly ahead of the shared flush UV image layer.
    const fasciaRect=(u0,u1,y0,y1,tint,offset=0)=>{
     if(u1<=u0||y1<=y0)return;
     const depth=WALL_IMAGE_OFFSET_M+.002+offset;
     quad(mesh,place(wall,u0,y0,depth),place(wall,u1,y0,depth),
      place(wall,u1,y1,depth),place(wall,u0,y1,depth),tint);
    };
    paintConvenienceFasciaDividers(fasciaRect,{
     length:wall.length,bottom:glassTop,top:groundGlassTop,entrance:true,
     bands:fasciaBands,baseColor:backgroundColor
    });
   }
  }
  const customRect=Array.isArray(tenantLogoRectangles)?tenantLogoRectangles.find(r=>r.i===wall.i&&r.start>=wall.start-1e-8&&r.end<=wall.end+1e-8&&r.top>wallBottom+1e-8&&r.bottom<wallTop-1e-8):null;
  const isLogoWall=Array.isArray(tenantLogoRectangles)?!!customRect:facadeLogoWalls.includes(wall);
  if(!isLogoWall){
   solid(wall,0,wall.length,wallBottom,wallTop);
   continue;
  }
  // Preserve original image aspect ratio; square brands retain exact dimensions.
  // Optional convenience-style placement keeps the image immediately above
  // the automatic door, inside the ground-floor fascia rather than the upper wall.
  const fasciaOnly=logoOnGroundFasciaOnly&&isGroundOnly;
  const imageAreaTop=fasciaOnly?groundGlassTop:wallTop;
  // Restrict a sign image to its white center without moving the facade bands.
  const range=Array.isArray(logoVerticalRange)&&logoVerticalRange.length===2&&
   logoVerticalRange[0]>=0&&logoVerticalRange[1]<=1&&logoVerticalRange[1]>logoVerticalRange[0]
   ?logoVerticalRange:null;
  const imageBottomLimit=range&&withGroundGlass?logoAreaBottom+(groundGlassTop-logoAreaBottom)*range[0]:wallBottom;
  const imageTopLimit=range&&withGroundGlass?logoAreaBottom+(groundGlassTop-logoAreaBottom)*range[1]:imageAreaTop;
  const availableImageHeight=imageTopLimit-imageBottomLimit;
  // Convenience-scale signs apply to ground-only occupancy; continuous
  // upper-storey branding restores the full-height logo above the door.
  const entranceSize=isGroundOnly
   ?(hasEntrance&&isEntrance(wall)?{height:Math.min(availableImageHeight,CONVENIENCE_DOOR_WIDTH_M/logoAspectRatio),width:Math.min(CONVENIENCE_DOOR_WIDTH_M,availableImageHeight*logoAspectRatio)}:entranceLogoSize(wall.length,availableImageHeight,logoAspectRatio,{fit:true}))
   :null;
  const imageHeight=customRect?customRect.top-customRect.bottom:entranceSize
   ?entranceSize.height
   :Math.min(fitUpperRegion?Infinity:MAX_UPPER_LOGO_HEIGHT_M,availableImageHeight-.28,(wall.length-LOGO_WALL_MARGIN_M)/logoAspectRatio);
  if(imageHeight<=0){solid(wall,0,wall.length,wallBottom,wallTop);continue;}
  const imageWidth=customRect?(customRect.end-customRect.start)*wall.length/(wall.end-wall.start):entranceSize?entranceSize.width:imageHeight*logoAspectRatio;
  const left=customRect?(customRect.start-wall.start)*wall.length/(wall.end-wall.start):(wall.length-imageWidth)/2,right=left+imageWidth;
  // Extend only the white center plate, never stretch or shrink the logo texture.
  const sidePadding=Number.isFinite(logoSidePadding)?Math.max(0,logoSidePadding):0;
  const bandLeft=Math.max(0,left-sidePadding),bandRight=Math.min(wall.length,right+sidePadding);
  const logoBottom=customRect?Math.max(wallBottom,customRect.bottom):(imageBottomLimit+imageTopLimit)/2-imageHeight/2;
  const logoTop=customRect?Math.min(wallTop,customRect.top):(imageBottomLimit+imageTopLimit)/2+imageHeight/2;
  if(useTexture){
   // Four solid bands surround one inlaid PNG rectangle without overlap.
   // The same rectangle is rendered in solid color while its PNG is unavailable.
   solid(wall,0,left,wallBottom,wallTop,bandLeft,bandRight);
   solid(wall,right,wall.length,wallBottom,wallTop,bandLeft,bandRight);
   solid(wall,left,right,wallBottom,logoBottom,bandLeft,bandRight);
   solid(wall,left,right,Math.max(wallBottom,logoTop),wallTop,bandLeft,bandRight);
   // Exterior-visible left/right depends on OSM footprint winding.
// Positive signed area: edge a->b runs visually right-to-left;
// negative signed area: edge a->b runs visually left-to-right.
// Preserve the original V direction (PNG uploads already flip image rows).
const uv=outward>0
 ? [[1,0],[0,0],[0,1],[1,1]]
 : [[0,0],[1,0],[1,1],[0,1]];
if(customRect){
 const lo=(logoBottom-customRect.bottom)/imageHeight,hi=(logoTop-customRect.bottom)/imageHeight;
 imageInlay(wall,left,right,logoBottom,logoTop,[[uv[0][0],lo],[uv[1][0],lo],[uv[2][0],hi],[uv[3][0],hi]]);
}else imageInlay(wall,left,right,logoBottom,logoTop,uv);
  }else{
   solid(wall,0,wall.length,wallBottom,wallTop,left,right);
   // Direct non-textured painter fallback. McDonald's supplies its classic
   // arch painter; DAISO keeps the solid pink facade if PNG is unavailable.
   if(typeof drawFallbackLogo==='function'&&(!customRect||customRect.bottom>=wallBottom-1e-8&&customRect.top<=wallTop+1e-8)){
    const imagePoint=(x,y)=>place(wall,(left+right)/2+x*imageWidth/2.25,
     (customRect?(customRect.bottom+customRect.top)/2:(logoAreaBottom+top)/2)+y*imageHeight/3.1,WALL_IMAGE_OFFSET_M+.002);
    const logoQuad=(p0,p1,p2,p3,color)=>quad(mesh,
     imagePoint(p0[0],p0[1]),imagePoint(p1[0],p1[1]),
     imagePoint(p2[0],p2[1]),imagePoint(p3[0],p3[1]),color);
    drawFallbackLogo(logoQuad);
   }
  }
 }
 if(tenantKey)surface.tenantKey=tenantKey;
 if(limited)surface.tenantWallSpans=walls.map(w=>({wallIndex:w.i,start:w.start,end:w.end}));
 if(useTexture)texturedFaces.push(surface);
 return true;
}

// Choose an aspect-preserving rectangle from the union of owned floor strips.
// Only the sign rectangle is intersected; physical ownership never changes.
export function continuousTenantLogoRectangles(polygon,floors,{logoAspectRatio=1,blockedWalls=null,facadeAssessment=null,logoWallMode='upper',fitUpperRegion=false,texturedFaces=null}={}){
 const lengths=polygon.map((a,i)=>Math.hypot(polygon[(i+1)%polygon.length][0]-a[0],polygon[(i+1)%polygon.length][1]-a[1]));
 const candidates=[];
 // Use exclusive occupied floors for logo placement, not facade painting.
 // If all floors are shared, retain the existing placement across the full run.
 if(!floors.length)return candidates;
 const ground=floors.find(f=>f.groundGlassTop!==null);
 const exclusive=floors.filter(f=>f.shared===false);
 if(exclusive.length){
  // Separate exclusive runs cannot support a sign through an intervening
  // shared floor. Prefer the tallest usable contiguous run; ties keep floor order.
  const runs=[];
  for(const f of exclusive){
   const last=runs.at(-1);
   if(last&&Math.abs(last.at(-1).top-f.bottom)<1e-8)last.push(f);
   else runs.push([f]);
  }
  const usableHeight=run=>run.at(-1).top-(run[0].groundGlassTop!==null?groundGlazingTop(run[0].bottom,run[0].groundGlassTop):run[0].bottom);
  floors=runs.reduce((best,run)=>usableHeight(run)>usableHeight(best)+1e-8?run:best,runs[0]);
 }
 // The vertical anchor belongs to the selected run, not an individual wall.
 const centerY=(Math.min(...floors.map(f=>f.groundGlassTop!==null?groundGlazingTop(f.bottom,f.groundGlassTop):f.bottom))+Math.max(...floors.map(f=>f.top)))/2;
 for(let i=0;i<lengths.length;i++){
  const length=lengths[i];if(length<=.1)continue;
  const usableBottom=f=>f.groundGlassTop!==null?groundGlazingTop(f.bottom,f.groundGlassTop):f.bottom;
  const anchorFloors=floors.filter(f=>centerY>=usableBottom(f)-1e-8&&centerY<=f.top+1e-8);
  let anchorSpans=[[0,1]];
  for(const f of anchorFloors){
   const spans=f.groundGlassTop!==null&&blockedWalls?.has(i)?[]:f.tenantWallSpans.filter(w=>w.wallIndex===i);
   anchorSpans=anchorSpans.flatMap(([a,b])=>spans.map(w=>[Math.max(a,w.start),Math.min(b,w.end)]).filter(([c,d])=>d>c+1e-8));
  }
  let best=null,bestDistance=Infinity,bestHorizontalDistance=Infinity;
  for(let lo=0;lo<floors.length;lo++){
   let common=[[0,1]];
   for(let hi=lo;hi<floors.length;hi++){
    const f=floors[hi];if(hi>lo&&Math.abs(floors[hi-1].top-f.bottom)>1e-8)break;
    if(f.groundGlassTop!==null&&blockedWalls?.has(i))break;
    common=common.flatMap(([a,b])=>f.tenantWallSpans.filter(w=>w.wallIndex===i).map(w=>[Math.max(a,w.start),Math.min(b,w.end)]).filter(([c,d])=>d>c+1e-8));
    if(!common.length)break;
    const first=floors[lo],bottom=first.groundGlassTop!==null?groundGlazingTop(first.bottom,first.groundGlassTop):first.bottom,top=f.top;
    for(const [a,b] of common){
     const maxHeight=Math.min(fitUpperRegion?Infinity:MAX_UPPER_LOGO_HEIGHT_M,top-bottom-.28,((b-a)*length-LOGO_WALL_MARGIN_M)/logoAspectRatio);
     if(maxHeight<=0)continue;
     const centeredHeight=2*Math.min(centerY-bottom-.14,top-.14-centerY);
     const center=centeredHeight>1e-8?centerY:Math.max(bottom+.14+maxHeight/2,Math.min(top-.14-maxHeight/2,centerY));
     const heightLimit=centeredHeight>1e-8?Math.min(maxHeight,centeredHeight):maxHeight;
     const distance=Math.abs(center-centerY);
     // Use the center-height cross-section, not the intersection of unrelated floors,
     // as the horizontal anchor. Try centered signs before displaced ones.
     const anchors=anchorSpans.length?anchorSpans.map(([c,d])=>(c+d)/2):[(a+b)/2];
     for(const anchor of anchors){
      const centeredWidth=2*Math.min(anchor-a,b-anchor)*length-LOGO_WALL_MARGIN_M;
      const h=centeredWidth>1e-8?Math.min(heightLimit,centeredWidth/logoAspectRatio):heightLimit;
      if(h<=0)continue;
      const half=h*logoAspectRatio/length/2,margin=LOGO_WALL_MARGIN_M/(2*length);
      const mid=Math.max(a+margin+half,Math.min(b-margin-half,anchor));
      const horizontalDistance=Math.abs(mid-anchor);
      const rect={i,start:mid-half,end:mid+half,bottom:center-h/2,top:center+h/2,height:h,length:(b-a)*length,rangeStart:a};
      if(!best||distance<bestDistance-1e-8||
       Math.abs(distance-bestDistance)<=1e-8&&(horizontalDistance<bestHorizontalDistance-1e-8||
        Math.abs(horizontalDistance-bestHorizontalDistance)<=1e-8&&(h>best.height+1e-8||
         Math.abs(h-best.height)<=1e-8&&rect.length>best.length+1e-8))){
       best=rect;bestDistance=distance;bestHorizontalDistance=horizontalDistance;
      }
     }
    }
   }
  }
  if(best)candidates.push(best);
 }
 const groundWalls=ground?ground.tenantWallSpans.map(w=>({i:w.wallIndex,start:w.start,length:(w.end-w.start)*lengths[w.wallIndex]})):[];
 const entrance=ground?selectTenantEntranceWall(polygon,groundWalls,blockedWalls,facadeAssessment,CONVENIENCE_DOOR_WIDTH_M):null;
 if(entrance){const candidate=candidates.find(c=>c.i===entrance.i);if(candidate)return [candidate];}
 const selected=selectTenantLogoWalls(polygon,candidates.map(c=>({...c,start:c.rangeStart})),blockedWalls,facadeAssessment,logoWallMode);
 const widths=new Map(selected.map(w=>[w.i,w.length]));
 const indices=logoWallMode==='fourDirections'?selected.map(w=>w.i):suppressDenseLogoWalls(polygon,selected.map(w=>w.i),logoAspectRatio,facadeAssessment,MAX_UPPER_LOGO_HEIGHT_M,widths);
 return candidates.filter(c=>indices.includes(c.i));
}
function paintContinuousTenant(quad,mesh,polygon,options){
 const {tenantFloors:floors,texture,texturedFaces}=options;
 const ratio=Array.isArray(texturedFaces)?getFacadeImageAspectRatio(texture,options.logoAspectRatio):options.logoAspectRatio;
 const rectangles=continuousTenantLogoRectangles(polygon,floors,{...options,logoAspectRatio:ratio});
 let painted=false;
 for(const floor of floors){
  const ok=paintImageFacade(quad,mesh,polygon,{...options,tenantFloors:null,bottom:floor.bottom,top:floor.top,groundGlassTop:floor.groundGlassTop,tenantWallSpans:floor.tenantWallSpans,tenantLogoRectangles:rectangles});
  painted=ok||painted;
 }
 return painted;
}

 // A building's own logo provides the background color for its entire
 // existing shell (including the roof). No overlapping plain wall is emitted.
 // Sampled facade color is resolved by the same renderer path as logo panels.
export function buildingLogoBackground(polygon,height,logoFace,signClaims,roofPositions=[]){
 if(!logoFace||!Array.isArray(polygon)||polygon.length<3||!Number.isFinite(height)||height<=0)return null;
 const winding=polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%polygon.length];return sum+p[0]*q[1]-q[0]*p[1];},0);
 if(Math.abs(winding)<.01)return null;
 const surface={texture:logoFace.texture,ownerKey:logoFace.ownerKey,bottom:0,top:height,
  backgroundColor:logoFace.backgroundColor,backgroundUV:logoFace.backgroundUV,
  backgroundSample:logoFace.backgroundSample,logoAspectRatio:logoFace.logoAspectRatio,
  positions:[],uvs:[],backgroundPositions:[],roofPositions};
 const outward=Math.sign(winding);
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],dx=b[0]-a[0],dz=b[1]-a[1];
  const length=Math.hypot(dx,dz);if(length<=.1)continue;
  const claims=(signClaims||[]).flatMap(group=>(group.tenantWallSpans||[])
   .filter(span=>span.wallIndex===i).map(span=>({
    start:span.start,end:span.end,bottom:group.bottom,top:group.top
   }))).filter(r=>r.start<r.end&&r.top>r.bottom);
  const bounds=[...new Set([0,1,...claims.flatMap(r=>[r.start,r.end])])].sort((x,y)=>x-y);
  const pos=(u,y)=>[a[0]+dx*u+outward*dz/length*WALL_IMAGE_OFFSET_M,y,
   a[1]+dz*u-outward*dx/length*WALL_IMAGE_OFFSET_M];
  const emit=(u0,u1,y0,y1)=>{
   if(u1-u0<1e-8||y1-y0<1e-8)return;
   const p0=pos(u0,y0),p1=pos(u1,y0),p2=pos(u1,y1),p3=pos(u0,y1);
   surface.backgroundPositions.push(...p0,...p1,...p2,...p0,...p2,...p3);
  };
  for(let j=0;j<bounds.length-1;j++){
   const start=bounds[j],end=bounds[j+1],mid=(start+end)/2;
   let bottom=0;
   const intervals=claims.filter(r=>r.start<=mid&&r.end>=mid)
    .map(r=>({bottom:Math.max(0,r.bottom),top:Math.min(height,r.top)}))
    .sort((a,b)=>a.bottom-b.bottom);
   for(const interval of intervals){
    emit(start,end,bottom,Math.max(bottom,interval.bottom));
    bottom=Math.max(bottom,interval.top);
   }
   emit(start,end,bottom,height);
  }
 }
 return surface;
}
