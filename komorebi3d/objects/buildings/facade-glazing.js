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

// Shared fascia separators. Legacy signs and UV-branded shops use exactly
// the same panel boundaries, 6.5cm width, and gray color above the glass.
// The entrance is centered in the fixed-width central panel.
export function paintConvenienceFasciaDividers(rect,{length,bottom,top,entrance=false}){
 if(!(length>0&&top>bottom))return false;
 const layout=conveniencePanelLayout(length,{entrance});
 const frame=.065;
 for(let i=1;i<layout.segments.length;i++){
  const boundary=layout.segments[i].start;
  if(layout.door&&Math.abs(boundary-length/2)<.00001)continue;
  rect(boundary-frame/2,boundary+frame/2,bottom,top,0xc3c9cb,.008);
 }
 return true;
}

export function paintConvenienceGlazing(rect,{length,bottom=0,top,side='front',backWall=false,doorWidth=CONVENIENCE_DOOR_WIDTH_M,grayEntranceSeams=true}){
 if(!(length>0&&top>bottom))return false;
 const layout=conveniencePanelLayout(length,{entrance:side==='front',doorWidth});
 const frame=.065,glassBottom=bottom+.06,glass=0xbcd3dd,frameColor=0x273b47;
 for(const seg of layout.segments)
  rect(seg.start,seg.end,bottom,top,backWall&&side==='back'?0xc4c9c7:glass);
 for(let i=1;i<layout.segments.length;i++){
  const x=layout.segments[i].start;
  rect(x-frame/2,x+frame/2,glassBottom,top,frameColor,.008);
 }
 if(layout.door){
  const {start,end}=layout.door;
  rect(start,end,glassBottom,top,0xb7d0db,.011);
  rect(start,start+frame,glassBottom,top,frameColor,.018);
  rect(end-frame,end,glassBottom,top,frameColor,.018);
  rect(length/2-frame/2,length/2+frame/2,glassBottom,top,frameColor,.019);
  // The 1F-only convenience mode has gray entrance separators. A shop
  // continuing upstairs keeps its glass/doors but omits those gray strips.
  if(grayEntranceSeams){
   const seamColor=0x8c9497,seamWidth=.065;
   for(const x of [start,end])
    rect(x-seamWidth/2,x+seamWidth/2,glassBottom,top,seamColor,.03);
  }
  const handleY=bottom+(top-bottom)*.46,handleH=Math.min(.32,(top-bottom)*.16);
  rect(length/2-.12,length/2-.095,handleY,handleY+handleH,0x304957,.025);
  rect(length/2+.095,length/2+.12,handleY,handleY+handleH,0x304957,.025);
 }
 return true;
}

