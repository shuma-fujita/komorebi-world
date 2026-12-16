// Map convex tenant pieces back onto the original building wall indices.
// Distances are in projected metres; start/end are fractions along the original edge.
export function tenantWallIntervals(building,layout){
 const eps=1e-6;
 if(!layout?.ok)return [];
 const walls=[];
 for(let wallIndex=0;wallIndex<building.length;wallIndex++){
  const a=building[wallIndex],b=building[(wallIndex+1)%building.length];
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  if(length<=eps)continue;
  const along=p=>((p[0]-a[0])*dx+(p[1]-a[1])*dz)/length;
  const normal=p=>((p[0]-a[0])*dz-(p[1]-a[1])*dx)/length;
  const point=s=>[a[0]+dx*s/length,a[1]+dz*s/length];
  const candidates=[];
  for(const region of layout.regions){
   const intervals=[];
   for(const poly of region.pieces){
    for(let i=0;i<poly.length;i++){
     const p=poly[i],q=poly[(i+1)%poly.length];
     if(Math.abs(normal(p))>eps||Math.abs(normal(q))>eps)continue;
     const s=Math.max(0,Math.min(along(p),along(q))),e=Math.min(length,Math.max(along(p),along(q)));
     if(e-s>eps)intervals.push([s,e]);
    }
   }
   intervals.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   const merged=[];
   for(const [s,e] of intervals){
    const last=merged.at(-1);
    if(last&&s<=last[1]+eps)last[1]=Math.max(last[1],e);
    else merged.push([s,e]);
   }
   for(const [s,e] of merged)candidates.push({tenantKey:region.key,s,e});
  }
  // Never emit a wall span with conflicting ownership.
  candidates.sort((a,b)=>a.s-b.s||a.e-b.e);
  const conflicts=new Set();
  for(let i=0;i<candidates.length;i++)for(let j=i+1;j<candidates.length&&candidates[j].s<candidates[i].e-eps;j++){conflicts.add(i);conflicts.add(j);}
  for(let i=0;i<candidates.length;i++){
   if(conflicts.has(i))continue;
   const {tenantKey,s,e}=candidates[i];
   walls.push({tenantKey,wallIndex,start:s/length,end:e/length,width:e-s,center:point((s+e)/2),from:point(s),to:point(e)});
  }
 }
 return walls;
}
