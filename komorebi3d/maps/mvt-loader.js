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
  index.set(k,Object.freeze({...t}));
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
export async function openMvtSnapshot({publicationSha,fetchImpl=globalThis.fetch,signal,decoder,digestImpl=digest,decompressBrotli}={}){
 require(typeof publicationSha==='string'&&/^[0-9a-f]{40}$/.test(publicationSha),'Explicit immutable publication SHA required');
 const root=ROOT+publicationSha+'/komorebi3d/maps/data/mvt-z15/';
 const res=await fetchImpl(root+'manifest.json',{signal});
 require(res.ok,'MVT manifest HTTP '+res.status);
 const manifest=await res.json(),index=validateManifest(manifest);
 return Object.freeze({
  publicationSha,manifest,
  availability(x,y){const k=tileKey(x,y);return !index.has(k)?'unlisted':index.get(k)===null?'empty':'available'},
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
