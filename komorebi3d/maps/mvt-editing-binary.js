import {ZOOM,tileKey} from './xyz-mvt-grid.js';
const require=(ok,message)=>{if(!ok)throw Error(message)};
const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const parse=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const identity=e=>e?.type+'/'+e?.id;
export async function decodeEditingBuilding(bytes,{x,y,pbfSha,key,version,buildings,signal}){
 tileKey(x,y);
 require(bytes instanceof Uint8Array&&bytes.length>=49,'Truncated editing header');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 require(String.fromCharCode(...bytes.subarray(0,4))==='KED1'&&bytes[4]===ZOOM&&
  view.getUint32(5)===x&&view.getUint32(9)===y&&hex(bytes.subarray(13,45))===pbfSha,'Editing provenance mismatch');
 const start=49+view.getUint32(45);
 require(start<=bytes.length,'Truncated editing index');
 const index=parse(bytes.subarray(49,start));
 require(index&&typeof index==='object'&&!Array.isArray(index)&&Object.keys(index).length===buildings,'Invalid editing index');
 require(Object.hasOwn(index,key),'Building editing original unavailable '+key);
 const span=index[key];
 require(Array.isArray(span)&&span.length===2&&span.every(Number.isSafeInteger),'Invalid editing span');
 const [offset,count]=span;
 require(offset>=0&&count>0&&start+offset+count<=bytes.length,'Invalid editing block bounds');
 signal?.throwIfAborted();
 const stream=new Blob([bytes.subarray(start+offset,start+offset+count)]).stream().pipeThrough(new DecompressionStream('deflate'));
 const reader=stream.getReader(),chunks=[];
 let length=0;
 try{
  for(;;){
   signal?.throwIfAborted();
   const {done,value}=await reader.read();
   if(done)break;
   length+=value.length;
   require(length<=64*1024*1024,'Editing block exceeds safety limit');
   chunks.push(value);
  }
 }finally{await reader.cancel();reader.releaseLock()}
 signal?.throwIfAborted();
 const raw=new Uint8Array(length);let cursor=0;
 for(const chunk of chunks){raw.set(chunk,cursor);cursor+=chunk.length}
 const bundle=parse(raw);
 require(identity(bundle.building)===key&&bundle.building.version===version,'Editing building identity/version mismatch');
 require(Array.isArray(bundle.tenants)&&bundle.dependencies&&typeof bundle.dependencies==='object'&&!Array.isArray(bundle.dependencies),'Invalid editing bundle');
 const metadata=bundle.tenant_metadata;
 if(metadata!==undefined){
  require(metadata&&typeof metadata==='object'&&!Array.isArray(metadata)&&Object.keys(metadata).length===bundle.tenants.length&&bundle.tenants.every(e=>Object.hasOwn(metadata,identity(e))),'Tenant metadata identity mismatch');
  require(Object.values(metadata).every(v=>v&&typeof v==='object'&&Object.keys(v).length===1&&typeof v.outsideFootprint==='boolean'),'Invalid tenant metadata');
 }
 const elements=[bundle.building,...bundle.tenants,...Object.values(bundle.dependencies)];
 const ids=new Set();
 const position=p=>Number.isFinite(p?.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p?.lon)&&Math.abs(p.lon)<=180;
 for(const e of elements){
  const id=identity(e);
  require(['node','way','relation'].includes(e.type)&&Number.isSafeInteger(e.id)&&e.id>0&&!ids.has(id)&&Number.isSafeInteger(e.version)&&e.version>0&&e.visible===true&&e.tags&&typeof e.tags==='object'&&!Array.isArray(e.tags)&&Object.values(e.tags).every(v=>typeof v==='string'),'Invalid editing record '+id);
  require(e.type==='node'?position(e):e.type==='way'?Array.isArray(e.nodes)&&Array.isArray(e.geometry)&&e.nodes.length>=2&&e.nodes.length===e.geometry.length&&e.nodes.every(n=>Number.isSafeInteger(n)&&n>0)&&e.geometry.every(position):Array.isArray(e.members)&&e.members.every(m=>['node','way','relation'].includes(m.type)&&Number.isSafeInteger(m.ref)&&m.ref>0&&typeof m.role==='string'),'Incomplete editing record '+id);
  ids.add(id);
 }
 for(const [id,e] of Object.entries(bundle.dependencies))require(id===identity(e),'Editing dependency key mismatch');
 for(const e of elements){
  if(e.type==='way')for(const n of e.nodes)require(ids.has('node/'+n),'Missing editing node');
  if(e.type==='relation')for(const m of e.members)require(ids.has(m.type+'/'+m.ref),'Missing editing member');
 }
 return {status:'available',x,y,z:ZOOM,building:bundle.building,tenants:bundle.tenants,tenantMetadata:metadata??{},elements};
}
