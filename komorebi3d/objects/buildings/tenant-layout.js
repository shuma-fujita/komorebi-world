// Orthogonal tenant layout in projected metres. Convex pieces are internal geometry, not exterior walls.
function createLayoutModule(){
 const EPS=1e-7;
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const signed=p=>p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1]},0)/2;
 const area=p=>Math.abs(signed(p));
 const valid=p=>p.length>=3&&area(p)>EPS;
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 function clean(p){
  const q=[];
  for(const a of p||[]){if(!Array.isArray(a)||a.length!==2||!a.every(Number.isFinite))return [];if(!q.length||distance(q.at(-1),a)>EPS)q.push([...a]);}
  if(q.length>1&&distance(q[0],q.at(-1))<=EPS)q.pop();
  let changed=true;
  while(changed&&q.length>=3){changed=false;for(let i=0;i<q.length;i++){const a=q[(i+q.length-1)%q.length],b=q[i],c=q[(i+1)%q.length];if(Math.abs(cross(a,b,c))<=EPS&& (b[0]-a[0])*(b[0]-c[0])+(b[1]-a[1])*(b[1]-c[1])<=EPS){q.splice(i,1);changed=true;break;}}}
  return signed(q)<0?q.reverse():q;
 }
 function on(a,b,p){return Math.abs(cross(a,b,p))<=EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS;}
 function intersects(a,b,c,d){const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);return (x>EPS&&y< -EPS||x< -EPS&&y>EPS)&&(z>EPS&&w< -EPS||z< -EPS&&w>EPS)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);}
 function triangulate(raw){
  const p=clean(raw);if(!valid(p))return null;
  for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){if(j===i+1||i===0&&j===p.length-1)continue;if(intersects(p[i],p[(i+1)%p.length],p[j],p[(j+1)%p.length]))return null;}
  const q=[...p],out=[];
  while(q.length>3){
   let found=false;
   for(let i=0;i<q.length;i++){
    const a=q[(i+q.length-1)%q.length],b=q[i],c=q[(i+1)%q.length];
    if(cross(a,b,c)<=EPS)continue;
    if(q.some(v=>v!==a&&v!==b&&v!==c&&cross(a,b,v)>=-EPS&&cross(b,c,v)>=-EPS&&cross(c,a,v)>=-EPS))continue;
    out.push([a,b,c]);q.splice(i,1);found=true;break;
   }
   if(!found)return null;
  }
  if(valid(q))out.push(q);
  return out;
 }
 function clip(p,f){
  const out=[];
  for(let i=0;i<p.length;i++){
   const a=p[i],b=p[(i+1)%p.length],u=f(a),v=f(b);
   if(u>=0)out.push(a);
   if((u>=0)!==(v>=0)){const t=u/(u-v);out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}
  }
  const q=clean(out);return valid(q)?q:null;
 }
 function subtractTriangle(p,t){
  let inside=p;const outside=[];
  for(let i=0;i<3&&inside;i++){
   const a=t[i],b=t[(i+1)%3],f=v=>cross(a,b,v);
   const piece=clip(inside,v=>-f(v));if(piece)outside.push(piece);
   inside=clip(inside,f);
  }
  return {outside,inside};
 }
 function basis(p){
  // Group parallel and perpendicular walls by length, tolerating survey noise.
  const period=Math.PI/2,tolerance=5*Math.PI/180,angularEps=1e-10;
  const canonical=a=>((a%period)+period)%period;
  const separation=(a,b)=>Math.min(Math.abs(a-b),period-Math.abs(a-b));
  const edges=p.map((a,i)=>{const b=p[(i+1)%p.length];return {length:distance(a,b),angle:canonical(Math.atan2(b[1]-a[1],b[0]-a[0]))};});
  edges.sort((a,b)=>a.angle-b.angle||b.length-a.length);
  const lengthEps=edges.reduce((s,e)=>s+e.length,0)*1e-12;
  let best=null;
  for(const candidate of edges.flatMap(e=>[canonical(e.angle-tolerance),canonical(e.angle+tolerance),e.angle])){
   const group=edges.filter(e=>separation(candidate,e.angle)<=tolerance+angularEps);
   const weight=group.reduce((s,e)=>s+e.length,0);
   const x=group.reduce((s,e)=>s+e.length*Math.cos(4*e.angle),0),y=group.reduce((s,e)=>s+e.length*Math.sin(4*e.angle),0);
   let angle=canonical(Math.atan2(y,x)/4);
   if(angle<angularEps||period-angle<angularEps)angle=0;
   const alignment=Math.hypot(x,y);
   if(!best||weight>best.weight+lengthEps||Math.abs(weight-best.weight)<=lengthEps&&(alignment>best.alignment+lengthEps||Math.abs(alignment-best.alignment)<=lengthEps&&angle<best.angle-angularEps))best={weight,alignment,angle};
  }
  const angle=best.angle;return [[Math.cos(angle),Math.sin(angle)],[-Math.sin(angle),Math.cos(angle)]];
 }
 const dot=(p,v)=>p[0]*v[0]+p[1]*v[1];
 const total=pieces=>pieces.reduce((s,p)=>s+area(p),0);
 function contains(p,v){return p.every((a,i)=>cross(a,p[(i+1)%p.length],v)>=-EPS);}
 // Positive-length shared edges connect the remaining convex pieces.
 // Point contacts do not connect rooms; T junctions do.
 function connected(a,b){
  for(let i=0;i<a.length;i++){const p=a[i],q=a[(i+1)%a.length],len=distance(p,q);if(len<=EPS)continue;
   const u=[(q[0]-p[0])/len,(q[1]-p[1])/len];
   for(let j=0;j<b.length;j++){const x=b[j],y=b[(j+1)%b.length];
    if(Math.abs(cross(p,q,x))/len>EPS||Math.abs(cross(p,q,y))/len>EPS)continue;
    const v=dot([x[0]-p[0],x[1]-p[1]],u),w=dot([y[0]-p[0],y[1]-p[1]],u);
    if(Math.min(len,Math.max(v,w))-Math.max(0,Math.min(v,w))>EPS)return true;
   }
  }
  return false;
 }
 function components(pieces){
  const seen=new Set(),out=[];
  for(let i=0;i<pieces.length;i++){if(seen.has(i))continue;const group=[],queue=[i];seen.add(i);
   for(let k=0;k<queue.length;k++){const j=queue[k];group.push(pieces[j]);
    for(let n=0;n<pieces.length;n++)if(!seen.has(n)&&connected(pieces[j],pieces[n])){seen.add(n);queue.push(n);}
   }
   out.push(group);
  }
  return out;
 }
 function buildTenantLayout(building,tenants){
  const footprint=clean(building),triangles=triangulate(footprint);
  const fail=reason=>({ok:false,reason,regions:[],unassigned:triangles||[]});
  if(!triangles)return fail('invalid-building');
  const axes=basis(footprint),regions=[],ways=[],nodes=[];
  let remaining=triangles;
  const keys=new Set();
  for(const t of tenants||[]){
   if(!t?.key||keys.has(t.key))return fail('duplicate-identity');keys.add(t.key);
   if(t.type==='way'){const tris=triangulate(t.polygon);if(!tris)return fail('invalid-way');ways.push({t,tris});}
   else if(t.type==='node'&&Array.isArray(t.point)&&t.point.length===2&&t.point.every(Number.isFinite))nodes.push(t);
   else return fail('invalid-tenant');
  }
  ways.sort((a,b)=>a.t.key<b.t.key?-1:a.t.key>b.t.key?1:0);
  for(const {t,tris} of ways){
   const pieces=[];
   for(const tri of tris){
    // Compare against previously assigned Way regions, never give overlap to
    // whichever tenant happens to occur first in the OSM input.
    for(const region of regions)for(const p of region.pieces){
     if(subtractTriangle(p,tri).inside)return fail('overlapping-ways');
    }
    const rest=[];
    for(const p of remaining){const s=subtractTriangle(p,tri);rest.push(...s.outside);if(s.inside)pieces.push(s.inside);}
    remaining=rest;
   }
   if(!pieces.length)return fail('way-outside-building');
   regions.push({key:t.key,type:'way',pieces});
  }
  for(const t of nodes)if(!remaining.some(p=>contains(p,t.point)))return fail('node-outside-remaining');
  function split(pieces,group){
   if(!group.length)return true;
   if(group.length===1){if(!pieces.length)return false;regions.push({key:group[0].key,type:'node',pieces});return true;}
   const lists=axes.map(axis=>group.map(t=>({t,value:dot(t.point,axis)})).sort((a,b)=>a.value-b.value||(a.t.key<b.t.key?-1:1)));
   const spread=lists.map(l=>l.at(-1).value-l[0].value);
   const order=spread[0]>=spread[1]?[0,1]:[1,0];
   for(const ai of order){
    const list=lists[ai],axis=axes[ai];
    const gaps=list.slice(1).map((v,i)=>({i:i+1,gap:v.value-list[i].value})).filter(v=>v.gap>EPS).sort((a,b)=>b.gap-a.gap||Math.abs(a.i-list.length/2)-Math.abs(b.i-list.length/2)||a.i-b.i);
    if(!gaps.length)continue;
    const i=gaps[0].i,mid=(list[i-1].value+list[i].value)/2;
    const lo=pieces.map(p=>clip(p,v=>mid-dot(v,axis))).filter(Boolean),hi=pieces.map(p=>clip(p,v=>dot(v,axis)-mid)).filter(Boolean);
    return split(lo,list.slice(0,i).map(v=>v.t))&&split(hi,list.slice(i).map(v=>v.t));
   }
   return false;
  }
  const unassigned=[],groups=components(remaining),members=groups.map(()=>[]);
  for(const t of nodes){
   const indices=groups.map((p,i)=>p.some(q=>contains(q,t.point))?i:-1).filter(i=>i>=0);
   if(indices.length!==1)return fail('ambiguous-node-component');
   members[indices[0]].push(t);
  }
  for(let i=0;i<groups.length;i++){
   if(!members[i].length){unassigned.push(...groups[i]);continue;}
   if(!split(groups[i],members[i]))return fail('indistinguishable-nodes');
  }
  return {ok:true,axes,regions,unassigned};
 }
 return {buildTenantLayout,area,total};
}
export const {buildTenantLayout}=createLayoutModule();
