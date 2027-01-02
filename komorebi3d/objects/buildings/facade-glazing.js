// Shared, brand-independent facade window, entrance and fascia geometry.
export const CONVENIENCE_DOOR_WIDTH_M=4;
export const GROUND_GLAZING_FRACTION=.75;
export function groundGlazingTop(bottom,top){return bottom+(top-bottom)*GROUND_GLAZING_FRACTION;}
const CONVENIENCE_TARGET_PANEL_WIDTH_M=2;
export function conveniencePanelLayout(length,{entrance=false,doorWidth=CONVENIENCE_DOOR_WIDTH_M,targetWidth=CONVENIENCE_TARGET_PANEL_WIDTH_M}={}){
 if(!Number.isFinite(length)||length<=0)return {segments:[],entrance:false,door:null};
 const withDoor=entrance&&length>=doorWidth-1e-7;
 const segments=[];
 const divide=(start,end)=>{
  const span=end-start;
  if(span<=1e-8)return;
  const count=Math.max(1,Math.round(span/targetWidth));
  for(let i=0;i<count;i++)segments.push({start:start+span*i/count,end:start+span*(i+1)/count,door:false});
 };
 if(withDoor){
  const left=(length-doorWidth)/2,right=left+doorWidth;
  divide(0,left);
  segments.push({start:left,end:right,door:true});
  divide(right,length);
  return {segments,entrance:true,door:{start:left,end:right}};
 }
 divide(0,length);
 return {segments,entrance:false,door:null};
}

// Shared entrance sign sizing. Both legacy glyph signs and UV logos use the
// fixed 4m entrance interval and 91% of the existing fascia height.
// UV logos use fit=true to preserve their original aspect ratio.
export function entranceLogoSize(length,bandHeight,aspect=1.24,{fit=false}={}){
 const layout=conveniencePanelLayout(length,{entrance:true});
 if(!layout.door||!(bandHeight>0)||!(aspect>0))return {width:0,height:0};
 const maxWidth=(layout.door.end-layout.door.start)*.9;
 const maxHeight=bandHeight*.91;
 const height=fit?Math.min(maxHeight,maxWidth/aspect):maxHeight;
 return {width:Math.min(maxWidth,height*aspect),height};
}

// Material colors of the storefront joinery. They are surface properties only:
// brightness, reflections and day/night changes come from the shared lighting.
export const STOREFRONT_GLASS_COLOR=0xc4deda;
const ALUMINIUM=0xb9c0c4,GASKET=0x1e2124,STAINLESS=0xc8cdd0,BRUSH=0x3a3e41,SENSOR=0x2a2d30;
const BACK_WALL_GLASS=0xc4c9c7;
// Profile sizes in metres. Glass runs from the sill up to the fascia, so there is
// no transom; the automatic door is two frameless leaves with one meeting stile.
const SILL_H=.06,HEAD_H=.06,END_JAMB_W=.05,MULLION_W=.05,DOOR_JAMB_W=.06;
const DOOR_GUIDE_H=.03,DOOR_RAIL_BOTTOM_H=.08,DOOR_RAIL_TOP_H=.08,MEETING_STILE_W=.07;
const GASKET_W=.012,BRUSH_W=.006,SENSOR_W=.32,SENSOR_H=.05;

// Fascia panel joints: a thin seam over the panel boundaries, darkened from the
// color it crosses so it reads as a joint on every band rather than a gray strip.
const FASCIA_JOINT_W=.015,FASCIA_JOINT_TINT=[20,30,35],FASCIA_JOINT_STRENGTH=.28,FASCIA_JOINT_FALLBACK=0x9aa1a4;
export function fasciaJointColor(color){
 if(!Number.isInteger(color))return FASCIA_JOINT_FALLBACK;
 const mix=(channel,tint)=>Math.round(channel*(1-FASCIA_JOINT_STRENGTH)+tint*FASCIA_JOINT_STRENGTH);
 return mix(color>>16&255,FASCIA_JOINT_TINT[0])<<16|mix(color>>8&255,FASCIA_JOINT_TINT[1])<<8|mix(color&255,FASCIA_JOINT_TINT[2]);
}
// Shared fascia joints. Legacy signs and UV-branded shops use exactly the same
// panel boundaries above the glass. The entrance is centered in the fixed-width
// central panel. bands ({bottom,top,color}, absolute heights) and baseColor are
// the fascia colors behind the joint; without them a neutral joint is drawn.
export function paintConvenienceFasciaDividers(rect,{length,bottom,top,entrance=false,bands=[],baseColor=null}){
 if(!(length>0&&top>bottom))return false;
 const layout=conveniencePanelLayout(length,{entrance});
 const usable=(bands||[]).filter(b=>b&&Number.isInteger(b.color)&&b.top>bottom&&b.bottom<top);
 const ys=[bottom,top];
 for(const b of usable)for(const y of [b.bottom,b.top])if(y>bottom+1e-8&&y<top-1e-8)ys.push(y);
 ys.sort((a,b)=>a-b);
 const colorAt=y=>{
  let color=baseColor;
  for(const b of usable)if(y>=b.bottom&&y<b.top)color=b.color;
  return fasciaJointColor(color);
 };
 for(let i=1;i<layout.segments.length;i++){
  const boundary=layout.segments[i].start;
  if(layout.door&&Math.abs(boundary-length/2)<.00001)continue;
  for(let j=0;j<ys.length-1;j++)
   rect(boundary-FASCIA_JOINT_W/2,boundary+FASCIA_JOINT_W/2,ys[j],ys[j+1],colorAt((ys[j]+ys[j+1])/2),.008);
 }
 return true;
}

// One glass pane held by black gaskets on all four edges.
function glassPane(rect,u0,u1,y0,y1,color){
 if(!(u1>u0&&y1>y0))return;
 rect(u0,u1,y0,y1,color);
 rect(u0,u1,y0,Math.min(y1,y0+GASKET_W),GASKET,.004);
 rect(u0,u1,Math.max(y0,y1-GASKET_W),y1,GASKET,.004);
 rect(u0,Math.min(u1,u0+GASKET_W),y0,y1,GASKET,.004);
 rect(Math.max(u0,u1-GASKET_W),u1,y0,y1,GASKET,.004);
}

// grayEntranceSeams is accepted for older callers and no longer draws anything.
export function paintConvenienceGlazing(rect,{length,bottom=0,top,side='front',backWall=false,doorWidth=CONVENIENCE_DOOR_WIDTH_M}){
 if(!(length>0&&top>bottom))return false;
 const layout=conveniencePanelLayout(length,{entrance:side==='front',doorWidth});
 const glass=backWall&&side==='back'?BACK_WALL_GLASS:STOREFRONT_GLASS_COLOR;
 const height=top-bottom;
 const sill=Math.min(SILL_H,height*.1),head=Math.min(HEAD_H,height*.1);
 const paneTop=top-head;
 const jambAt=x=>x<=1e-7?[0,END_JAMB_W]:x>=length-1e-7?[length-END_JAMB_W,length]:[x-MULLION_W/2,x+MULLION_W/2];
 const isDoorEdge=x=>layout.door&&(Math.abs(x-layout.door.start)<1e-7||Math.abs(x-layout.door.end)<1e-7);
 // Fixed windows: one pane per panel, from the sill to the head.
 for(const seg of layout.segments){
  if(seg.door)continue;
  const left=isDoorEdge(seg.start)?seg.start+DOOR_JAMB_W/2:jambAt(seg.start)[1];
  const right=isDoorEdge(seg.end)?seg.end-DOOR_JAMB_W/2:jambAt(seg.end)[0];
  glassPane(rect,left,right,bottom+sill,paneTop,glass);
  rect(seg.start,seg.end,bottom,bottom+sill,ALUMINIUM,.006);
 }
 // Head across the whole wall, end jambs and the mullions between fixed panels.
 rect(0,length,paneTop,top,ALUMINIUM,.008);
 rect(0,END_JAMB_W,bottom,paneTop,ALUMINIUM,.01);
 rect(length-END_JAMB_W,length,bottom,paneTop,ALUMINIUM,.01);
 for(let i=1;i<layout.segments.length;i++){
  const x=layout.segments[i].start;
  if(isDoorEdge(x))continue;
  rect(x-MULLION_W/2,x+MULLION_W/2,bottom+sill,paneTop,ALUMINIUM,.01);
 }
 if(layout.door){
  const {start,end}=layout.door,mid=(start+end)/2;
  const inner0=start+DOOR_JAMB_W/2,inner1=end-DOOR_JAMB_W/2;
  const railBottom=bottom+DOOR_GUIDE_H+DOOR_RAIL_BOTTOM_H,railTop=paneTop-DOOR_RAIL_TOP_H;
  // Two frameless tempered-glass leaves.
  glassPane(rect,inner0,mid-MEETING_STILE_W/2,railBottom,railTop,glass);
  glassPane(rect,mid+MEETING_STILE_W/2,inner1,railBottom,railTop,glass);
  // Door jambs, top and bottom rails, the meeting stiles with their brush seal.
  for(const x of [start,end])rect(x-DOOR_JAMB_W/2,x+DOOR_JAMB_W/2,bottom,paneTop,ALUMINIUM,.012);
  rect(inner0,inner1,railTop,paneTop,ALUMINIUM,.01);
  rect(inner0,inner1,bottom+DOOR_GUIDE_H,railBottom,ALUMINIUM,.01);
  rect(inner0,inner1,railBottom-.02,railBottom-.015,0xa4acb0,.011);
  rect(mid-MEETING_STILE_W/2,mid+MEETING_STILE_W/2,bottom+DOOR_GUIDE_H,paneTop,ALUMINIUM,.012);
  rect(mid-BRUSH_W/2,mid+BRUSH_W/2,railBottom,railTop,BRUSH,.014);
  // Stainless floor guide and the activation sensor on the head.
  rect(start,end,bottom,bottom+DOOR_GUIDE_H,STAINLESS,.008);
  rect(mid-SENSOR_W/2,mid+SENSOR_W/2,top-head+.005,top-.005,SENSOR,.016);
 }
 return true;
}
