// Plain building-wall fallback for legacy food spans and image-facade exclusions.
export function composeFoodStorefrontSpans(convenienceSpans=[],foodSpans=[]){
 const spans=[...(convenienceSpans||[])];
 for(const food of foodSpans||[]){
  if(spans.some(existing=>food.bottom<existing.top-1e-8&&food.top>existing.bottom+1e-8))continue;
  spans.push(food);
 }
 return spans.sort((a,b)=>a.bottom-b.bottom||a.top-b.top);
}
export function paintFoodWall(quad,mesh,a,b,height,baseColor,convenienceSpans,foodSpans,side='side',outward=1,blocked=false,plainWallExclusions=[]){
 const emit=(bottom,top)=>{
  if(top>bottom+1e-8)quad(mesh,[a[0],bottom,a[1]],[b[0],bottom,b[1]],[b[0],top,b[1]],[a[0],top,a[1]],baseColor);
 };
 let cursor=0;
 for(const exclusion of [...plainWallExclusions].sort((x,y)=>x.bottom-y.bottom)){
  if(exclusion.bottom>cursor)emit(cursor,Math.min(height,exclusion.bottom));
  cursor=Math.max(cursor,Math.min(height,exclusion.top));
  if(cursor>=height-1e-8)return;
 }
 emit(cursor,height);
}
