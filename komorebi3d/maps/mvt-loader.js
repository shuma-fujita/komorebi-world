import {ZOOM,EXTENT,tileKey} from './xyz-mvt-grid.js';
const ROOT='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/';
let decoderPromise;
export function defaultMvtDecoder(){
 if(!decoderPromise)decoderPromise=Promise.all([
  import('https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'),
  import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.4/+esm')
 ]).then(([p,v])=>bytes=>new v.VectorTile(new p.default(bytes))).catch(e=>{decoderPromise=null;throw e});
 return decoderPromise;
}
function require(ok,message){if(!ok)throw new Error(message)}
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
async function digest(bytes){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
export function validateManifest(m){
 require(m?.publication_schema===1&&m.format==='MVT 2.1'&&m.zoom===ZOOM&&m.extent===EXTENT&&m.scheme==='xyz','Invalid MVT manifest format');
 require(m.source==='OpenStreetMap contributors'&&m.license==='ODbL-1.0'&&hash(m.pbf_sha256),'Invalid MVT provenance');
 require(Array.isArray(m.tiles)&&m.tiles.length&&Array.isArray(m.empty_tiles),'Invalid MVT inventory');
 const index=new Map();
 for(const t of m.tiles){
  const k=tileKey(t.x,t.y);
  require(!index.has(k)&&Number.isSafeInteger(t.bytes)&&t.bytes>0&&Number.isSafeInteger(t.features)&&t.features>=0&&hash(t.sha256),'Invalid MVT tile entry '+k);
  require(Number.isSafeInteger(t.brotli_bytes)&&t.brotli_bytes>0&&hash(t.brotli_sha256),'Invalid Brotli entry '+k);
  if(m.editing_template!==undefined){
   require(m.editing_template==='editing/15/{x}/{y}.json'&&Number.isSafeInteger(t.editing?.bytes)&&t.editing.bytes>0&&Number.isSafeInteger(t.editing.elements)&&t.editing.elements>0&&hash(t.editing.sha256),'Invalid editing inventory '+k);
  }
  if(m.editing_binary_template!==undefined){
   require(m.editing_binary_format==='KED1'&&m.editing_binary_template==='editing-binary/15/{x}/{y}.bin'&&m.editing_template===undefined&&Number.isSafeInteger(t.editing_binary?.bytes)&&t.editing_binary.bytes>=49&&Number.isSafeInteger(t.editing_binary.buildings)&&t.editing_binary.buildings>=0&&hash(t.editing_binary.sha256),'Invalid binary editing inventory '+k);
  }
  index.set(k,Object.freeze({...t,editing:t.editing?Object.freeze({...t.editing}):undefined,editing_binary:t.editing_binary?Object.freeze({...t.editing_binary}):undefined}));
 }
 for(const [x,y] of m.empty_tiles){const k=tileKey(x,y);require(!index.has(k),'Duplicate tile '+k);index.set(k,null)}
 if(m.region!==null){
  require(Array.isArray(m.region)&&m.region.length===4,'Invalid region');
  const [a,b,c,d]=m.region;tileKey(a,b);tileKey(c,d);
  require(a<=c&&b<=d&&index.size===(c-a+1)*(d-b+1),'Incomplete MVT grid');
  for(const k of index.keys()){const [,x,y]=k.split('/').map(Number);require(x>=a&&x<=c&&y>=b&&y<=d,'Tile outside region')}
 }
 return index;
}
// Geometry uses integer tile coordinates, not GPU or physical coordinates.
// Each feature owns a flat coordinate array and ring/part offsets.
export function decodeMvt(bytes,decoder,entry){
 const tile=decoder(bytes),layers={};let count=0;
 for(const [name,l] of Object.entries(tile.layers)){
  require(l.version===2&&l.extent===EXTENT,'Unexpected MVT layer format '+name);
  const features=[];
  for(let i=0;i<l.length;i++){
   const f=l.feature(i),p=f.properties;
   require([1,2,3].includes(f.type)&&['node','way','relation'].includes(p.osm_type)&&typeof p.osm_id==='string'&&/^\d+$/.test(p.osm_id),'Invalid MVT feature identity');
   const geometry=f.loadGeometry(),offsets=new Uint32Array(geometry.length+1);
   let n=0;for(let j=0;j<geometry.length;j++){offsets[j]=n;n+=geometry[j].length}offsets[geometry.length]=n;
   const coordinates=new Int32Array(n*2);let k=0;
   for(const part of geometry)for(const v of part){
    require(Number.isInteger(v.x)&&Number.isInteger(v.y)&&Math.abs(v.x)<=2147483647&&Math.abs(v.y)<=2147483647,'Invalid MVT coordinate');
    coordinates[k++]=v.x;coordinates[k++]=v.y;
   }
   features.push({type:f.type,osmType:p.osm_type,osmId:p.osm_id,properties:{...p},coordinates,offsets});
  }
  layers[name]=features;count+=features.length;
 }
 require(count===entry.features,'MVT feature count mismatch');
 return {x:entry.x,y:entry.y,z:ZOOM,extent:EXTENT,layers,featureCount:count};
}
export function validateEditingManifest(m){
 require(m?.publication_schema===1&&m.format==='KED1'&&m.zoom===ZOOM&&m.extent===EXTENT&&m.scheme==='xyz','Invalid editing manifest format');
 require(m.editing_binary_format==='KED1'&&m.editing_binary_template==='editing-binary/15/{x}/{y}.bin'&&m.editing_template===undefined,'Invalid editing template');
 require(Array.isArray(m.tiles)&&m.tiles.every(t=>t.editing_binary&&t.bytes===undefined&&t.editing===undefined),'Invalid independent editing inventory');
 // Reuse the shared XYZ, provenance and binary inventory validation.
 return validateManifest({...m,format:'MVT 2.1',tiles:m.tiles.map(t=>({...t,bytes:1,features:0,sha256:t.editing_binary.sha256,brotli_bytes:1,brotli_sha256:t.editing_binary.sha256}))});
}
// Resolve only when an editor explicitly requests originals. Pin the
// manifest and all subsequent tile reads to the same immutable commit.
export async function openLatestEditingSnapshot({fetchImpl=globalThis.fetch,signal,digestImpl=digest}={}){
 const url='https://api.github.com/repos/shuma-fujita/komorebi-world/commits?sha=main&path=komorebi3d%2Fmaps%2Fdata%2Fediting-z15%2Fmanifest.json&per_page=1';
 const res=await fetchImpl(url,{signal,cache:'no-store'});
 if(res.status===403||res.status===429){
  // GitHub's unauthenticated commits API can be rate-limited on mobile networks.
  // Fall back to a verified immutable editing publication, never to mutable main.
  return openEditingSnapshot({publicationSha:'35b2ad5f10973fba5eae0e9b150bfedb8412bff1',fetchImpl,signal,digestImpl});
 }
 require(res.ok,'Editing publication lookup HTTP '+res.status);
 const commits=await res.json();
 require(Array.isArray(commits)&&commits.length>0,'No editing publication available');
 signal?.throwIfAborted();
 return openEditingSnapshot({publicationSha:commits[0].sha,fetchImpl,signal,digestImpl});
}
export async function openEditingSnapshot({publicationSha,fetchImpl=globalThis.fetch,signal,digestImpl=digest}={}){
 require(typeof publicationSha==='string'&&/^[0-9a-f]{40}$/.test(publicationSha),'Explicit immutable editing publication SHA required');
 const root=ROOT+publicationSha+'/komorebi3d/maps/data/editing-z15/';
 const res=await fetchImpl(root+'manifest.json',{signal});
 require(res.ok,'Editing manifest HTTP '+res.status);
 const manifest=await res.json(),index=validateEditingManifest(manifest);
 return Object.freeze({
  publicationSha,manifest,
  async loadEditingBuilding(x,y,{key,version,signal}={}){
   const k=tileKey(x,y);
   if(!index.has(k))return {status:'unlisted',x,y,z:ZOOM};
   const entry=index.get(k);
   if(entry===null)return {status:'empty',x,y,z:ZOOM};
   require(manifest.editing_binary_template==='editing-binary/15/{x}/{y}.bin'&&entry.editing_binary,'Binary editing source unavailable '+k);
   require(typeof key==='string'&&/^(way|relation)\/[1-9][0-9]*$/.test(key)&&Number.isSafeInteger(version)&&version>0,'Invalid editing building locator');
   signal?.throwIfAborted();
   const response=await fetchImpl(root+'editing-binary/'+k+'.bin',{signal});
   require(response.ok,'Binary editing HTTP '+response.status+' '+k);
   const bytes=new Uint8Array(await response.arrayBuffer());
   require(bytes.byteLength===entry.editing_binary.bytes&&await digestImpl(bytes)===entry.editing_binary.sha256,'Binary editing checksum mismatch '+k);
   signal?.throwIfAborted();
   const {decodeEditingBuilding}=await import('./mvt-editing-binary.js');
   return decodeEditingBuilding(bytes,{x,y,key,version,pbfSha:manifest.pbf_sha256,buildings:entry.editing_binary.buildings,signal});
  },
 });
}
export async function openMvtSnapshot({publicationSha,fetchImpl=globalThis.fetch,signal,decoder,digestImpl=digest,decompressBrotli}={}){
 require(typeof publicationSha==='string'&&/^[0-9a-f]{40}$/.test(publicationSha),'Explicit immutable publication SHA required');
 const root=ROOT+publicationSha+'/komorebi3d/maps/data/mvt-z15/';
 const res=await fetchImpl(root+'manifest.json',{signal});
 require(res.ok,'MVT manifest HTTP '+res.status);
 const manifest=await res.json(),index=validateManifest(manifest);
 return Object.freeze({
  publicationSha,manifest,
  availability(x,y){const k=tileKey(x,y);return !index.has(k)?'unlisted':index.get(k)===null?'empty':'available'},
  async loadEditingBuilding(x,y,{key,version,signal}={}){
   const k=tileKey(x,y);
   if(!index.has(k))return {status:'unlisted',x,y,z:ZOOM};
   const entry=index.get(k);
   if(entry===null)return {status:'empty',x,y,z:ZOOM};
   require(manifest.editing_binary_template==='editing-binary/15/{x}/{y}.bin'&&entry.editing_binary,'Binary editing source unavailable '+k);
   require(typeof key==='string'&&/^(way|relation)\/[1-9][0-9]*$/.test(key)&&Number.isSafeInteger(version)&&version>0,'Invalid editing building locator');
   signal?.throwIfAborted();
   const response=await fetchImpl(root+'editing-binary/'+k+'.bin',{signal});
   require(response.ok,'Binary editing HTTP '+response.status+' '+k);
   const bytes=new Uint8Array(await response.arrayBuffer());
   require(bytes.byteLength===entry.editing_binary.bytes&&await digestImpl(bytes)===entry.editing_binary.sha256,'Binary editing checksum mismatch '+k);
   signal?.throwIfAborted();
   const {decodeEditingBuilding}=await import('./mvt-editing-binary.js');
   return decodeEditingBuilding(bytes,{x,y,key,version,pbfSha:manifest.pbf_sha256,buildings:entry.editing_binary.buildings,signal});
  },
  async loadEditingTile(x,y,{signal}={}){
   const k=tileKey(x,y);
   if(!index.has(k))return {status:'unlisted',x,y,z:ZOOM};
   const entry=index.get(k);
   if(entry===null)return {status:'empty',x,y,z:ZOOM,elements:[]};
   require(manifest.editing_template==='editing/15/{x}/{y}.json'&&entry.editing,'Exact OSM editing source unavailable '+k);
   const response=await fetchImpl(root+'editing/'+k+'.json',{signal});
   require(response.ok,'OSM editing HTTP '+response.status+' '+k);
   const bytes=new Uint8Array(await response.arrayBuffer());
   require(bytes.byteLength===entry.editing.bytes&&await digestImpl(bytes)===entry.editing.sha256,'OSM editing checksum mismatch '+k);
   signal?.throwIfAborted();
   const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   require(doc.schemaVersion===1&&doc.source===manifest.source&&doc.pbf_sha256===manifest.pbf_sha256&&doc.z===ZOOM&&doc.x===x&&doc.y===y&&Array.isArray(doc.elements)&&doc.elements.length===entry.editing.elements,'OSM editing provenance mismatch '+k);
   const keys=new Set();
   const position=p=>Number.isFinite(p?.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p?.lon)&&Math.abs(p.lon)<=180;
   for(const e of doc.elements){
    const key=e.type+'/'+e.id;
    require(['node','way','relation'].includes(e.type)&&Number.isSafeInteger(e.id)&&e.id>0&&!keys.has(key)&&Number.isSafeInteger(e.version)&&e.version>0&&e.visible===true&&e.tags&&typeof e.tags==='object'&&!Array.isArray(e.tags)&&Object.values(e.tags).every(v=>typeof v==='string'),'Invalid OSM editing record '+key);
    require(e.type==='node'?position(e):e.type==='way'?Array.isArray(e.nodes)&&Array.isArray(e.geometry)&&e.nodes.length>=2&&e.nodes.length===e.geometry.length&&e.nodes.every(n=>Number.isSafeInteger(n)&&n>0)&&e.geometry.every(position):Array.isArray(e.members)&&e.members.every(m=>['node','way','relation'].includes(m.type)&&Number.isSafeInteger(m.ref)&&m.ref>0&&typeof m.role==='string'),'Incomplete OSM editing record '+key);
    keys.add(key);
   }
   return {status:'available',...doc};
  },
  async loadTile(x,y,{signal,compression='raw',onTiming}={}){
   const k=tileKey(x,y);
   if(!index.has(k))return {status:'unlisted',x,y,z:ZOOM};
   const entry=index.get(k);
   if(entry===null)return {status:'empty',x,y,z:ZOOM};
   require(compression==='raw'||compression==='brotli','Invalid compression mode');
   const br=compression==='brotli';
   if(br)require(typeof decompressBrotli==='function','Explicit Brotli decoder required');
   const started=performance.now();
   const response=await fetchImpl(root+k+'.mvt'+(br?'.br':''),{signal});
   require(response.ok,'MVT tile HTTP '+response.status+' '+k);
   let bytes=new Uint8Array(await response.arrayBuffer());
   const downloaded=performance.now();
   require(bytes.byteLength===(br?entry.brotli_bytes:entry.bytes),'MVT byte length mismatch '+k);
   require(await digestImpl(bytes)===(br?entry.brotli_sha256:entry.sha256),'MVT checksum mismatch '+k);
   if(br){bytes=await decompressBrotli(bytes);require(bytes instanceof Uint8Array&&bytes.byteLength===entry.bytes&&await digestImpl(bytes)===entry.sha256,'Brotli payload mismatch '+k)}
   signal?.throwIfAborted();
   const verified=performance.now();
   const decode=decoder||await defaultMvtDecoder();
   signal?.throwIfAborted();
   const decoding=performance.now(),tile=decodeMvt(bytes,decode,entry);
   onTiming?.({fetchMs:Math.round(downloaded-started),verifyMs:Math.round(verified-downloaded),decoderWaitMs:Math.round(decoding-verified),decodeMs:Math.round(performance.now()-decoding),bytes:bytes.byteLength});
   return {status:'available',...tile};
  }
 });
}

// Resolve the display publication once per load; all tile reads stay immutable.
export async function openLatestMvtSnapshot(options={}){
 const {fetchImpl=globalThis.fetch,signal}=options;
 const url='https://api.github.com/repos/shuma-fujita/komorebi-world/commits?sha=main&path=komorebi3d%2Fmaps%2Fdata%2Fmvt-z15%2Fmanifest.json&per_page=1';
 const response=await fetchImpl(url,{signal,cache:'no-store'});
 if(response.status===403||response.status===429){
  return openMvtSnapshot({...options,publicationSha:'863cd5fa5cb3c210adc1fe45401faf841fea0b4b'});
 }
 require(response.ok,'MVT publication lookup HTTP '+response.status);
 const commits=await response.json();
 require(Array.isArray(commits)&&commits.length>0,'No MVT publication available');
 signal?.throwIfAborted();
 return openMvtSnapshot({...options,publicationSha:commits[0].sha});
}
