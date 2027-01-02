import {xyzAt,neighbors,tileKey,circleTiles,ZOOM} from './xyz-mvt-grid.js';

// Owns decoded tile residency only. Rendering and physical objects belong to callers.
export function createMvtTileSession({snapshot,radiusM=null,radius=1,prefetchRadius=2,retainRadius=2,maxConcurrent=2,initialCenterOnly=false,compression='raw',onChange=()=>{}}={}){
 if(!snapshot||typeof snapshot.loadTile!=='function'||typeof snapshot.availability!=='function')throw new TypeError('MVT snapshot required');
 if(![radius,prefetchRadius,retainRadius].every(n=>Number.isInteger(n)&&n>=0&&n<=10)||radius>prefetchRadius||prefetchRadius>retainRadius||!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16)throw new RangeError('Invalid tile session limits');
 if(radiusM!==null&&(!Number.isFinite(radiusM)||radiusM<=0))throw new RangeError('Invalid radiusM');
 const records=new Map(),running=new Set();
 let expanded=!initialCenterOnly,focus=null;
 const history=[];
 const record=(r,event,detail={})=>{history.push({key:r.key,event,at:Math.round(performance.now()),...detail});if(history.length>100)history.shift()};
 let wanted=new Map(),retained=new Set(),visible=new Set(),center=null,closed=false,notifying=false,dirty=false;
 function state(){
  return {center:center&&{...center},focus:focus&&{...focus},tiles:[...records.values()].sort((a,b)=>rank(a)-rank(b)).map(r=>({key:r.key,x:r.x,y:r.y,status:r.status,visible:visible.has(r.key),tile:r.tile,error:r.error})),inFlight:running.size,closed};
 }
 function notify(){
  if(notifying){dirty=true;return}
  notifying=true;
  try{do{dirty=false;onChange(state())}while(dirty)}finally{notifying=false}
 }
 function rank(p){if(!focus)return 0;const n=2**ZOOM,raw=p.x+.5-focus.x,dx=((raw+n/2)%n+n)%n-n/2,dy=p.y+.5-focus.y;return (p.x===center.x&&p.y===center.y?-100:visible.has(tileKey(p.x,p.y))?0:100)+dx*dx+dy*dy;}
 function pump(){
  if(closed)return;
  for(const [key,p] of [...wanted].sort((a,b)=>rank(a[1])-rank(b[1]))){
   if(running.size>=maxConcurrent)break;
   const r=records.get(key);
   if(!r||r.status!=='queued')continue;
   const controller=new AbortController();
   r.status='loading';r.controller=controller;r.started=performance.now();record(r,'start');
   const task={r,controller};running.add(task);
   Promise.resolve().then(()=>snapshot.loadTile(p.x,p.y,{signal:controller.signal,compression,onTiming:timing=>{r.timing=timing;record(r,'timing',timing)}})).then(tile=>{
    if(closed||controller.signal.aborted||records.get(key)!==r)return;
    if(tile?.status!=='available'||tile.x!==r.x||tile.y!==r.y)throw new Error('Unexpected tile response '+key);
    r.tile=tile;r.status='ready';record(r,'ready',{ms:Math.round(performance.now()-r.started),features:tile.featureCount});
   }).catch(error=>{
    if(closed||controller.signal.aborted||records.get(key)!==r)return;
    r.status='error';r.error=String(error?.message??error);record(r,'error',{error:r.error});
   }).finally(()=>{
    running.delete(task);
    if(records.get(key)===r&&r.controller===controller){delete r.controller;if(controller.signal.aborted&&r.status==='loading')r.status='queued';}
    if(!closed){pump();notify()}
   });
  }
 }
 function remove(key,r){
  records.delete(key);
  if(r.controller){record(r,'abort');r.controller.abort();}
 }
 function updateTile(x,y,fx=x+.5,fy=y+.5,force=false){
  if(closed)throw new Error('Tile session disposed');
  tileKey(x,y);
  if(!force&&center?.x===x&&center?.y===y&&focus&&Math.hypot(fx-focus.x,fy-focus.y)<(radiusM===null?.05:.01))return;
  focus={x:fx,y:fy};
  center={x,y};
  const circular=radiusM!==null;
  const near=expanded&&circular?circleTiles(fx,fy,radiusM):neighbors(x,y,expanded?radius:0),ahead=circular?near:neighbors(x,y,expanded?prefetchRadius:0);
  visible=new Set(near.map(p=>tileKey(p.x,p.y)));
  retained=circular?new Set(visible):new Set(neighbors(x,y,retainRadius).map(p=>tileKey(p.x,p.y)));
  wanted=new Map([...near,...ahead].map(p=>[tileKey(p.x,p.y),p]));
  // Near tiles first; retain ready tiles through small movements, but do not
  // waste bandwidth on obsolete queued/in-flight requests.
  for(const [key,r] of records){
   if(!retained.has(key)||(!wanted.has(key)&&r.status!=='ready'))remove(key,r);
  }
  for(const [key,p] of wanted){
   if(records.has(key))continue;
   const availability=snapshot.availability(p.x,p.y);
   if(!['available','empty','unlisted'].includes(availability))throw new Error('Invalid availability '+key);
   records.set(key,{key,x:p.x,y:p.y,status:availability==='available'?'queued':availability});
  }
  // A priority change reorders queued work, not already useful transfers.
  // Only requests outside the wanted set are cancelled. This avoids repeated
  // abort/restart on a moving focus and guarantees useful transfers finish.
  pump();notify();
 }
 return Object.freeze({
  updatePosition(latitude,longitude){const {x,y}=xyzAt(latitude,longitude);const n=2**ZOOM;updateTile(x,y,(longitude+180)/360*n,(1-Math.asinh(Math.tan(latitude*Math.PI/180))/Math.PI)*n/2)},
  expand(){if(closed||expanded)return;expanded=true;if(center)updateTile(center.x,center.y,focus.x,focus.y,true)},
  setRadiusM(value){if(closed)return;if(!Number.isFinite(value)||value<=0||radiusM===null)throw new RangeError('Invalid radiusM');if(value===radiusM)return;radiusM=value;if(center)updateTile(center.x,center.y,focus.x,focus.y,true);},
  updateTile,
  getState:state,
  getDiagnostics(){return {expanded,radiusM,center,focus,inFlight:running.size,records:[...records.values()].map(r=>({key:r.key,status:r.status,visible:visible.has(r.key),features:r.tile?.featureCount,error:r.error,ageMs:r.status==='loading'?Math.round(performance.now()-r.started):undefined,timing:r.timing})),history:history.slice()};},
  retryFailed(){
   if(closed)return;
   for(const [key,r] of records)if(wanted.has(key)&&r.status==='error'){r.status='queued';delete r.error}
   pump();notify();
  },
  dispose(){
   if(closed)return;
   closed=true;
   for(const [key,r] of records)remove(key,r);
   wanted.clear();retained.clear();visible.clear();center=null;notify();
  }
 });
}
