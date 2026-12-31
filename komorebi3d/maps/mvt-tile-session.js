import {xyzAt,neighbors,tileKey} from './xyz-mvt-grid.js';

// Owns decoded tile residency only. Rendering and physical objects belong to callers.
export function createMvtTileSession({snapshot,radius=1,prefetchRadius=2,retainRadius=2,maxConcurrent=2,compression='raw',onChange=()=>{}}={}){
 if(!snapshot||typeof snapshot.loadTile!=='function'||typeof snapshot.availability!=='function')throw new TypeError('MVT snapshot required');
 if(![radius,prefetchRadius,retainRadius].every(n=>Number.isInteger(n)&&n>=0&&n<=10)||radius>prefetchRadius||prefetchRadius>retainRadius||!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16)throw new RangeError('Invalid tile session limits');
 const records=new Map(),running=new Set();
 let wanted=new Map(),retained=new Set(),visible=new Set(),center=null,closed=false,notifying=false,dirty=false;
 function state(){
  return {center:center&&{...center},tiles:[...records.values()].map(r=>({key:r.key,x:r.x,y:r.y,status:r.status,visible:visible.has(r.key),tile:r.tile,error:r.error})),inFlight:running.size,closed};
 }
 function notify(){
  if(notifying){dirty=true;return}
  notifying=true;
  try{do{dirty=false;onChange(state())}while(dirty)}finally{notifying=false}
 }
 function pump(){
  if(closed)return;
  for(const [key,p] of wanted){
   if(running.size>=maxConcurrent)break;
   const r=records.get(key);
   if(!r||r.status!=='queued')continue;
   const controller=new AbortController();
   r.status='loading';r.controller=controller;
   const task={r,controller};running.add(task);
   Promise.resolve().then(()=>snapshot.loadTile(p.x,p.y,{signal:controller.signal,compression})).then(tile=>{
    if(closed||controller.signal.aborted||records.get(key)!==r)return;
    if(tile?.status!=='available'||tile.x!==r.x||tile.y!==r.y)throw new Error('Unexpected tile response '+key);
    r.tile=tile;r.status='ready';
   }).catch(error=>{
    if(closed||controller.signal.aborted||records.get(key)!==r)return;
    r.status='error';r.error=String(error?.message??error);
   }).finally(()=>{
    running.delete(task);
    if(records.get(key)===r)delete r.controller;
    if(!closed){pump();notify()}
   });
  }
 }
 function remove(key,r){
  records.delete(key);
  r.controller?.abort();
 }
 function updateTile(x,y){
  if(closed)throw new Error('Tile session disposed');
  tileKey(x,y);
  if(center?.x===x&&center?.y===y)return;
  center={x,y};
  const near=neighbors(x,y,radius),ahead=neighbors(x,y,prefetchRadius);
  visible=new Set(near.map(p=>tileKey(p.x,p.y)));
  retained=new Set(neighbors(x,y,retainRadius).map(p=>tileKey(p.x,p.y)));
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
  pump();notify();
 }
 return Object.freeze({
  updatePosition(latitude,longitude){const {x,y}=xyzAt(latitude,longitude);updateTile(x,y)},
  updateTile,
  getState:state,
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
