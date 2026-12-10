// Surface triangle subdivision in a deterministic 100 m chart lattice.
// Clip in X/Z (including vertical riverbanks), preserving winding and height.
// A cell diagonal is <= sqrt(2)*100 m, giving sub-mm curvature sagitta.
export const SURFACE_CELL_M=100;
const EPS=1e-8;
function intersection(a,b,axis,cut){
 // Canonical endpoint ordering keeps shared intersections reproducible.
 if(a[axis]>b[axis])[a,b]=[b,a];
 const t=(cut-a[axis])/(b[axis]-a[axis]);
 const p=a.map((v,i)=>v+(b[i]-v)*t);p[axis]=cut;return p;
}
function clip(poly,axis,cut,lower){
 const out=[];
 for(let i=0;i<poly.length;i++){
  const a=poly[i],b=poly[(i+1)%poly.length];
  const inside=v=>lower?v[axis]<=cut:v[axis]>=cut;
  if(inside(a))out.push(a);
  if(inside(a)!==inside(b))out.push(intersection(a,b,axis,cut));
 }
 return out;
}
function* cells(poly,axisIndex=0){
 if(poly.length<3)return;
 if(axisIndex===2){yield poly;return;}
 const axis=axisIndex===0?0:2;
 const min=Math.min(...poly.map(p=>p[axis])),max=Math.max(...poly.map(p=>p[axis]));
 const first=Math.floor((min+EPS)/SURFACE_CELL_M)+1;
 const last=Math.ceil((max-EPS)/SURFACE_CELL_M)-1;
 if(first>last){yield* cells(poly,axisIndex+1);return;}
 const cut=Math.floor((first+last)/2)*SURFACE_CELL_M;
 yield* cells(clip(poly,axis,cut,true),axisIndex);
 yield* cells(clip(poly,axis,cut,false),axisIndex);
}
function area2(a,b,c){
 const u=b.map((v,i)=>v-a[i]),v=c.map((w,i)=>w-a[i]);
 return Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);
}
export function* surfaceTriangles(a,b,c){
 for(const poly of cells([a,b,c]))
  for(let i=1;i+1<poly.length;i++)
   if(area2(poly[0],poly[i],poly[i+1])>1e-10)yield [poly[0],poly[i],poly[i+1]];
}
export function curvedTriangleEmitter(emit,transform){
 return (mesh,a,b,c,tint)=>{
  for(const triangle of surfaceTriangles(a,b,c)){
   const [p,q,r]=triangle.map(transform);
   emit(mesh,p,q,r,tint);
  }
 };
}
