import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {xyzAt,vertexWgs84,neighbors} from '../komorebi3d/maps/xyz-mvt-grid.js';
import {openMvtSnapshot,validateManifest} from '../komorebi3d/maps/mvt-loader.js';
const {x,y}=xyzAt(35.78444,139.90061);
assert.deepEqual({x,y},{x:29118,y:12891});
assert.deepEqual(vertexWgs84(x,y,16384,500),vertexWgs84(x+1,y,0,500));
assert.equal(neighbors(x,y,2).length,25);
const payload=new Uint8Array([1,2,3]),sha=createHash('sha256').update(payload).digest('hex');
const manifest={publication_schema:1,format:'MVT 2.1',zoom:15,extent:16384,scheme:'xyz',source:'OpenStreetMap contributors',license:'ODbL-1.0',pbf_sha256:'a'.repeat(64),region:[x,y,x+1,y],tiles:[{x,y,bytes:3,features:1,sha256:sha,brotli_bytes:3,brotli_sha256:sha}],empty_tiles:[[x+1,y]]};
assert.throws(()=>validateManifest({...manifest,empty_tiles:[]}));
const urls=[];
const fetchImpl=async(url)=>{urls.push(url);return url.endsWith('manifest.json')?{ok:true,json:async()=>manifest}:{ok:true,arrayBuffer:async()=>payload.buffer}};
const decoder=()=>({layers:{roads:{version:2,extent:16384,length:1,feature:()=>({type:2,properties:{osm_type:'way',osm_id:'9007199254740993'},loadGeometry:()=>[[{x:0,y:3},{x:16384,y:4}]]})}}});
const s=await openMvtSnapshot({publicationSha:'b'.repeat(40),fetchImpl,decoder,digestImpl:async b=>createHash('sha256').update(b).digest('hex')});
assert.equal((await s.loadTile(x+1,y)).status,'empty');
assert.equal((await s.loadTile(x+2,y)).status,'unlisted');
assert.equal(urls.length,1);
const tile=await s.loadTile(x,y);
assert.equal(tile.layers.roads[0].osmId,'9007199254740993');
assert.deepEqual([...tile.layers.roads[0].coordinates],[0,3,16384,4]);
assert.deepEqual([...tile.layers.roads[0].offsets],[0,2]);
assert.ok(urls.every(u=>u.includes('b'.repeat(40))));
await assert.rejects(s.loadTile(x,y,{compression:'brotli'}));
const bad=await openMvtSnapshot({publicationSha:'b'.repeat(40),fetchImpl,decoder,digestImpl:async()=> 'bad'});
await assert.rejects(bad.loadTile(x,y),/checksum/);
console.log('MVT loader synthetic tests passed');

await assert.rejects(s.loadEditingTile(x,y),/unavailable/);
const original={type:'way',id:123,version:7,visible:true,tags:{building:'yes'},nodes:[11,12],geometry:[{lat:35.7844412,lon:139.9006123},{lat:35.7844499,lon:139.9006199}]};
const doc={schemaVersion:1,source:manifest.source,pbf_sha256:manifest.pbf_sha256,z:15,x,y,elements:[original]};
const hashBytes=b=>createHash('sha256').update(b).digest('hex');
async function editingSnapshot(data,{corrupt=false}={}){
 const bytes=new TextEncoder().encode(JSON.stringify(data));
 const m={...manifest,editing_template:'editing/15/{x}/{y}.json',tiles:[{...manifest.tiles[0],editing:{bytes:bytes.length,sha256:corrupt?'0'.repeat(64):hashBytes(bytes),elements:1}}]};
 const requests=[];
 const snapshot=await openMvtSnapshot({publicationSha:'b'.repeat(40),decoder,digestImpl:async b=>hashBytes(b),fetchImpl:async url=>{
  requests.push(url);
  return url.endsWith('manifest.json')?{ok:true,json:async()=>m}:{ok:true,arrayBuffer:async()=>url.includes('/editing/')?bytes.buffer:payload.buffer};
 }});
 return {snapshot,requests};
}
const {snapshot,requests}=await editingSnapshot(doc);
await snapshot.loadTile(x,y);
assert.equal(requests.filter(u=>u.includes('/editing/')).length,0);
assert.deepEqual((await snapshot.loadEditingTile(x,y)).elements,[original]);
assert.ok(requests.at(-1).endsWith('/editing/15/'+x+'/'+y+'.json'));
assert.equal((await snapshot.loadEditingTile(x+1,y)).status,'empty');
assert.equal((await snapshot.loadEditingTile(x+2,y)).status,'unlisted');
for(const [data,options,pattern] of [
 [doc,{corrupt:true},/checksum/],
 [{...doc,pbf_sha256:'c'.repeat(64)},{},/provenance/],
 [{...doc,elements:[{...original,version:0}]},{},/Invalid OSM/],
 [{...doc,elements:[{...original,nodes:[]}]},{},/Incomplete OSM/]
]){
 const {snapshot}=await editingSnapshot(data,options);
 await assert.rejects(snapshot.loadEditingTile(x,y),pattern);
}
console.log('Exact editing source integrity and lazy loading checks passed');

const {deflateSync}=await import('node:zlib');
const dependencies=Object.fromEntries(original.nodes.map((id,i)=>['node/'+id,{type:'node',id,version:1,visible:true,tags:{},...original.geometry[i]}]));
const tenant={type:'node',id:99,version:2,visible:true,tags:{shop:'yes',name:'Fixture'},...original.geometry[0]};
const bundle={building:original,tenants:[tenant],dependencies,tenant_metadata:{'node/99':{outsideFootprint:true}}};
const block=deflateSync(JSON.stringify(bundle));
// A second deliberately invalid block proves that only the requested block is decoded.
const other=Buffer.from('not a compressed block');
const idx=Buffer.from(JSON.stringify({'way/123':[0,block.length],'way/456':[block.length,other.length]}));
const header=Buffer.alloc(49);header.write('KED1');header[4]=15;header.writeUInt32BE(x,5);header.writeUInt32BE(y,9);Buffer.from(manifest.pbf_sha256,'hex').copy(header,13);header.writeUInt32BE(idx.length,45);
const binary=Buffer.concat([header,idx,block,other]);
const binaryManifest={...manifest,editing_binary_format:'KED1',editing_binary_template:'editing-binary/15/{x}/{y}.bin',tiles:[{...manifest.tiles[0],editing_binary:{bytes:binary.length,sha256:hashBytes(binary),buildings:2}}]};
const binaryRequests=[];
const binarySnapshot=await openMvtSnapshot({publicationSha:'b'.repeat(40),decoder,digestImpl:async b=>hashBytes(b),fetchImpl:async url=>{
 binaryRequests.push(url);
 return url.endsWith('manifest.json')?{ok:true,json:async()=>binaryManifest}:{ok:true,arrayBuffer:async()=>url.includes('/editing-binary/')?Uint8Array.from(binary).buffer:payload.buffer};
}});
await binarySnapshot.loadTile(x,y);
assert.equal(binaryRequests.length,2);
const loaded=await binarySnapshot.loadEditingBuilding(x,y,{key:'way/123',version:7});
assert.equal(binaryRequests.length,3);
assert.ok(binaryRequests.at(-1).endsWith('/editing-binary/15/'+x+'/'+y+'.bin'));
assert.deepEqual(loaded.building,original);
assert.deepEqual(loaded.tenants,[tenant]);
assert.deepEqual(loaded.tenantMetadata,{'node/99':{outsideFootprint:true}});
assert.deepEqual(loaded.elements,[original,tenant,...Object.values(dependencies)]);
await assert.rejects(binarySnapshot.loadEditingBuilding(x,y,{key:'way/123',version:8}),/version/);
await assert.rejects(binarySnapshot.loadEditingBuilding(x,y,{key:'way/999',version:7}),/unavailable/);
const before=binaryRequests.length;
assert.equal((await binarySnapshot.loadEditingBuilding(x+1,y,{key:'way/123',version:7})).status,'empty');
assert.equal(binaryRequests.length,before);
console.log('Binary editing single-tile lazy lookup and exact originals PASS');
