import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const roots={'396cc0a8b9ed0c19948e972df481989b8d17b975':'.engine-mvt-ci','aeb84fc88f3e60c9c5a0717815ab2dd5e3a3551e':'.engine-mvt-frame-ci'};
registerHooks({resolve(specifier,context,next){
 const m=specifier.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/shuma-fujita\/komorebi-engine@([a-f0-9]{40})\/(.*)$/);
 if(m&&roots[m[1]])return next(pathToFileURL(resolve(roots[m[1]],m[2])).href,context);
 return next(specifier,context);
}});
const {createMvtScene}=await import('../komorebi3d/maps/mvt-scene.js');
const {vertexWgs84}=await import('../komorebi3d/maps/xyz-mvt-grid.js');
const a={status:'available',z:15,x:29118,y:12891,extent:16384,layers:{}},b={...a,x:a.x+1};
const p=vertexWgs84(a.x,a.y,16383,8192);
const order=[],states=[],released=[];
function* builder(map,{cooperativePriority}){
 assert.equal(cooperativePriority,true);
 // The next tile has a closer feature than the remaining feature in A.
 const xs=map.tile.x===a.x?[490,-500]:[-400,500];
 for(const x of xs){
  let c;
  do{c=yield {type:'candidate',x,z:0};if(c?.flushOnly)yield {type:'batch',batch:{meshes:[]}};}while(c?.flushOnly||c?.reprioritize);
  order.push([map.tile.x,x]);yield {type:'feature',counts:{buildings:0}};
 }
 return {counts:{buildings:0},mapFeatures:[]};
}
const scene=createMvtScene({origin:{latitude:p.lat,longitude:p.lon},createGeometry:m=>m,releaseGeometry:g=>released.push(g),buildSteps:builder,yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>states.push(s)});
scene.update([a,b]);
for(let i=0;i<100&&order.length<4;i++)await new Promise(r=>setImmediate(r));
assert.equal(order.length,4);
assert.equal(order[0][0],a.x);
assert.equal(order[1][0],b.x,'neighbor must compete before the first tile completes');
assert.equal(states.some(s=>s.status==='error'),false);
scene.dispose();
console.log('MVT cross-source frontier scheduling PASS');

 // Continuous motion while generators are yielding must not starve features.
{
 const movingOrder=[],movingStates=[];
 const q=vertexWgs84(a.x,a.y,8192,8192);
 let moving,frames=0;
 function* movingBuilder(map){
  for(let i=0;i<12;i++){
   for(;;){
    const c=yield {type:'candidate',x:i*5,z:0};
    if(c?.reprioritize){yield {type:'priority',phase:'distance'};yield {type:'priority',phase:'sort'};continue}
    if(c?.flushOnly){yield {type:'batch',batch:{meshes:[]}};continue}
    break;
   }
   movingOrder.push([map.tile.x,i]);yield {type:'feature',counts:{buildings:i+1}};
  }
  return {counts:{buildings:12},mapFeatures:[]};
 }
 moving=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},createGeometry:m=>m,releaseGeometry:()=>{},buildSteps:movingBuilder,onChange:s=>movingStates.push(s),yieldFrame:()=>new Promise(r=>setImmediate(()=>{
  frames++;
  moving.setFocus({lat:q.lat,lon:q.lon+(frames%2?.003:-.003)});
  moving.update(frames%2?[a,b]:[b,a]);
  r();
 }))});
 moving.update([a,b]);
 for(let i=0;i<500&&movingOrder.length<24;i++)await new Promise(r=>setImmediate(r));
 assert.equal(movingOrder.length,24,'continuous movement must not starve generation');
 assert.equal(new Set(movingOrder.map(x=>x.join('/'))).size,24,'processed features must not restart');
 assert.equal(movingStates.some(s=>s.status==='error'),false);
 moving.dispose();
}
console.log('MVT continuous-motion generation PASS');

{
// Many tiny priority checkpoints must not each consume a whole frame.
// A second prepared source must generate while a long reorder is pending.
 const q=vertexWgs84(a.x,a.y,8192,8192);
 let instance,frames=0,triggered=false,prioritySteps=0,features=0,featuresDuringSort=0,sorting=false;
 function* builder(map){
  for(let i=0;i<180;i++){
   for(;;){
    const c=yield {type:'candidate',x:i,z:0};
    if(c?.flushOnly){yield {type:'batch',batch:{meshes:[]}};continue}
    if(c?.reprioritize){
     sorting=true;
     for(let k=0;k<160;k++){prioritySteps++;yield {type:'priority',phase:'sort'};}
     sorting=false;continue;
    }
    break;
   }
   features++;if(sorting)featuresDuringSort++;
   yield {type:'feature',counts:{buildings:i+1}};
  }
  return {counts:{buildings:180},mapFeatures:[]};
 }
 instance=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},createGeometry:m=>m,releaseGeometry:()=>{},buildSteps:builder,diagnostics:true,yieldFrame:()=>new Promise(r=>setImmediate(()=>{
  frames++;
  if(!triggered&&features>0&&features<360){triggered=true;instance.setFocus({lat:q.lat,lon:q.lon+.003});}
  r();
 }))});
 instance.update([a,b]);
 for(let i=0;i<100&&features<360;i++)await new Promise(r=>setImmediate(r));
 assert.equal(features,360,'small cooperative checkpoints must not require one frame each');
 assert.ok(frames<160,'sorting should consume fewer frames than checkpoints');
 assert.equal(instance.getDiagnostics().failed,false);
 instance.dispose();
}
console.log('MVT budgeted checkpoint scheduling PASS');

{
// Real shared builder, not a mocked feature frontier. Two buildings on each
// side of the boundary, with independent OSM identities and known distances.
 const building=(id,x,y)=>({type:3,osmType:'way',osmId:String(id),properties:{building:'yes',osm_type:'way',osm_id:String(id),osm_version:1},coordinates:new Int32Array([x,y,x+80,y,x+80,y+80,x,y+80,x,y]),offsets:new Uint32Array([0,5])});
 const left={...a,layers:{buildings:[building(101,16200,8150),building(103,500,8150)]}};
 const right={...b,layers:{buildings:[building(102,300,8150),building(104,15000,8150)]}};
 const produced=[],seen=new Set();let error,finished=false;
 const live=createMvtScene({origin:{latitude:p.lat,longitude:p.lon},createGeometry:m=>m,releaseGeometry:()=>{},diagnostics:true,yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>{
  if(s.status==='error')error=s.error;
  for(const k of s.buildingKeys)if(!seen.has(k)){seen.add(k);produced.push(k);}
  if(s.pending===false)finished=true;
 }});
 live.update([left,right]);
 for(let i=0;i<1000&&!finished&&!error;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 assert.equal(finished,true);
 assert.deepEqual(produced.slice(0,2),['way/101','way/102'],'real generated buildings must cross the tile boundary in near-first order');
 assert.equal(seen.size,4);
 assert.equal(live.getState().buildingKeys.length,4);
 assert.equal(live.getDiagnostics().processed,4);
 live.dispose();
}
console.log('MVT real shared builder global queue PASS');

{
// A relation polygon unsupported by terrainKind has valid source geometry
// but no priority center under the existing shared builder policy.
 const props=(id,tags)=>({...tags,osm_type:'way',osm_id:String(id),osm_version:1});
 const ring=new Int32Array([8100,8100,8200,8100,8200,8200,8100,8200,8100,8100]);
 const building={type:3,osmType:'way',osmId:'901',properties:props(901,{building:'yes'}),coordinates:ring,offsets:new Uint32Array([0,5])};
 const unsupported={...building,osmType:'relation',osmId:'902',properties:{osm_type:'relation',osm_id:'902',osm_version:1,landuse:'residential'}};
 const tile={...a,layers:{buildings:[building],surfaces:[unsupported]}};
 const selected=[],unknown=[];let finished=false,error;
 const live=createMvtScene({origin:{latitude:p.lat,longitude:p.lon},createGeometry:m=>m,releaseGeometry:()=>{},diagnostics:true,onTrace:e=>{if(e.event==='selected')selected.push(e);if(e.event==='unlocated')unknown.push(e);},yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>{if(s.status==='error')error=s.error;if(s.pending===false)finished=true;}});
 live.update([tile]);
 for(let i=0;i<1000&&!finished&&!error;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 assert.equal(finished,true);
 assert.deepEqual(selected.map(e=>e.key),['way/901','relation/902']);
 assert.equal(selected[1].distance,Infinity);
 assert.equal(unknown.length,1);
 assert.equal(unknown[0].key,'relation/902');
 assert.equal(live.getDiagnostics().unlocated,1);
 assert.equal(live.getState().buildingKeys.length,1);
 live.dispose();
}
console.log('MVT unknown priority position does not abort valid geometry PASS');

{
 const building=(id,x,y)=>({type:3,osmType:'way',osmId:String(id),properties:{building:'yes',osm_type:'way',osm_id:String(id),osm_version:1},coordinates:new Int32Array([x,y,x+80,y,x+80,y+80,x,y+80,x,y]),offsets:new Uint32Array([0,5])});
 const tile={...a,layers:{buildings:[building(701,1000,8000),building(702,14000,8000)]}};
 const start=vertexWgs84(a.x,a.y,1040,8040),end=vertexWgs84(a.x,a.y,14040,8040);
 let error;const selected=[],released=[];
 const live=createMvtScene({origin:{latitude:start.lat,longitude:start.lon},radiusM:100,createGeometry:m=>m,releaseGeometry:g=>released.push(g),diagnostics:true,onTrace:e=>{if(e.event==='selected')selected.push(e.key);},yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>{if(s.status==='error')error=s.error;}});
 live.update([tile]);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);assert.equal(live.getDiagnostics().running,false);
 assert.deepEqual(live.getState().buildingKeys,['way/701']);
 const target=live.getLogoTarget('way/701');
 assert(target,'visible building can be located for a remote-logo update');
 assert.equal(target.slice.osmKey,'way/701');
 assert.equal(target.renderInput.tile.scheme,'xyz');
 assert.equal(target.renderInput.elements.find(e=>e.type==='way'&&e.id===701)?.tags.building,'yes');
 assert(target.batch.geometry[target.slice.meshIndex]?.positions.length>=target.slice.end);
 assert.equal(live.getLogoTarget('way/702'),null,'unrendered building cannot be targeted');
 const old=live.getState().geometry.slice();
 live.setFocus(end);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);assert.equal(live.getDiagnostics().running,false);
 assert.deepEqual(live.getState().buildingKeys,['way/702']);
 assert.equal(live.getLogoTarget('way/701'),null,'retired source must not remain selectable for logo updates');
 assert(live.getLogoTarget('way/702'));
 assert.deepEqual(selected,['way/701','way/702']);
 const retired=old.filter(g=>!live.getState().geometry.includes(g));
 assert.ok(retired.length>0,'far batch leaves render state');
 assert.ok(retired.every(g=>released.filter(x=>x===g).length===1),'far batch GPU resources released once');
 live.setFocus(start);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 assert.deepEqual(live.getState().buildingKeys,['way/701']);
 assert(live.getLogoTarget('way/701'),'re-entry restores the remote-logo render target');
 assert.deepEqual(selected,['way/701','way/702','way/701'],'re-entry regenerates only the retired source');
 assert.ok(retired.every(g=>!live.getState().geometry.includes(g)),'retired CPU geometry is not reused');
 assert.ok(old.filter(g=>!retired.includes(g)).every(g=>live.getState().geometry.includes(g)),'unaffected terrain geometry remains identical');
 assert.ok(live.getDiagnostics().evictedBatches>=2);
 live.dispose();
}
console.log('MVT radius admission suspends and resumes without re-generating PASS');

{
 // Real shared builder: a branded POI inside its same-named building produces
 // exactly the candidate that the remote logo pipeline needs. The candidate
 // must disappear with a far-away spatial batch, never outlive its geometry.
 const props=(type,id,tags)=>({...tags,osm_type:type,osm_id:String(id),osm_version:1});
 const building={type:3,osmType:'way',osmId:'881',properties:props('way',881,{building:'yes',name:'Test Store'}),coordinates:new Int32Array([1000,8000,1080,8000,1080,8080,1000,8080,1000,8000]),offsets:new Uint32Array([0,5])};
 const poi={type:1,osmType:'node',osmId:'882',properties:props('node',882,{name:'Test Store',shop:'supermarket','brand:wikidata':'Q9999'}),coordinates:new Int32Array([1040,8040]),offsets:new Uint32Array([0,1])};
 const tile={...a,layers:{buildings:[building],facilities:[poi]}};
 const near=vertexWgs84(a.x,a.y,1040,8040),far=vertexWgs84(a.x,a.y,14040,8040);
 let error;
 const live=createMvtScene({origin:{latitude:near.lat,longitude:near.lon},radiusM:120,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>new Promise(r=>setImmediate(r)),onChange:s=>{if(s.status==='error')error=s.error;}});
 live.update([tile]);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 const first=live.getState().logoCandidates;
 assert.equal(first.length,1);
 assert.equal(first[0].osmKey,'way/881');
 assert(first[0].ids.includes('Q9999'));
 assert(Number.isFinite(first[0].centerX)&&Number.isFinite(first[0].centerZ));
 const original=live.getState().geometry.slice();
 assert.equal(live.applyRemoteLogo('way/881',['Q9999']),true,'ready image can regenerate a single MVT building');
 assert(live.getState().faces.some(f=>f.remoteLogoId==='Q9999'),'shared logo painter emits the remote facade');
 assert(live.getLogoReady('way/881')?.has('Q9999'));
 assert(live.getState().geometry.some(g=>!original.includes(g)),'logo replacement publishes new geometry');
 live.setFocus(far);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 assert.equal(live.getState().logoCandidates.length,0,'retired map batch cannot retain remote logo candidates');
 assert.equal(live.getLogoReady('way/881'),null,'eviction retires remote-logo state');
 live.setFocus(near);
 for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
 assert.equal(error,undefined);
 assert.deepEqual(live.getState().logoCandidates.map(c=>c.osmKey),['way/881']);
 assert.equal(live.getLogoReady('way/881'),null,'reentry must not use retired geometry as a logo cache');
 assert.equal(live.applyRemoteLogo('way/881',['Q9999']),true,'cached image may paint a newly regenerated building');
 assert(live.getState().faces.some(f=>f.remoteLogoId==='Q9999'));
 live.dispose();
}
console.log('MVT logo candidates follow circular residency PASS');

{
 // Registry metadata arriving after initial geometry must produce the same
 // candidate as a fresh build, and survive eviction/re-entry.
 const {loadLogoRegistryCatalog,subscribeLogoRegistryEntries}=await import('../komorebi3d/maps/logo-registry-source.js?v=emission-settings-20261208');
 const {createRegistryCandidateCache}=await import('../komorebi3d/maps/map-builder.js');
 const props=(type,id,tags)=>({...tags,osm_type:type,osm_id:String(id),osm_version:1});
 const building={type:3,osmType:'way',osmId:'991',properties:props('way',991,{building:'yes',name:'Registry Test'}),coordinates:new Int32Array([1000,8000,1200,8000,1200,8200,1000,8200,1000,8000]),offsets:new Uint32Array([0,5])};
 const poi={type:1,osmType:'node',osmId:'992',properties:props('node',992,{name:'Registry Test',shop:'supermarket'}),coordinates:new Int32Array([1100,8100]),offsets:new Uint32Array([0,1])};
 const tile={...a,layers:{buildings:[building],facilities:[poi]}};
 const near=vertexWgs84(a.x,a.y,1100,8100),far=vertexWgs84(a.x,a.y,14040,8100);
 const live=createMvtScene({origin:{latitude:near.lat,longitude:near.lon},radiusM:120,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>new Promise(r=>setImmediate(r))});
 const settle=async()=>{for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));assert.equal(live.getDiagnostics().running,false);assert.equal(live.getDiagnostics().failed,false);};
 const originalFetch=globalThis.fetch;
 let unsubscribe=()=>{};
 try{
  live.update([tile]);await settle();
  assert.equal(live.getLateLogoCandidates().length,0);
  const target=live.getLogoTarget('way/991');
  assert(target);
  const cache=createRegistryCandidateCache(target.renderInput);
  assert.deepEqual(cache.candidates(target.batch.localFeatures),[]);
  const entry=new Promise(resolve=>{unsubscribe=subscribeLogoRegistryEntries(resolve);});
  globalThis.fetch=async url=>({ok:true,json:async()=>String(url).includes('logo-mappings.json')?{version:3,logos:{'Registry Test':{domain:'example.com',match:['name']}},stores:{},tags:{}}:String(url).endsWith('index.json')?{brands:[{domain:'example.com',logos:[{type:'horizontal',file:'horizontal.svg',width:200,height:50}]}]}:null});
  await loadLogoRegistryCatalog();assert.equal(await entry,'example.com');
  const id='registry:example.com:horizontal';
  const late=live.getLateLogoCandidates();
  assert(late.some(c=>c.osmKey==='way/991'&&c.ids.includes(id)));
  assert.deepEqual(cache.candidates(target.batch.localFeatures).map(c=>c.ids),late.map(c=>c.ids));
  assert.equal(live.applyRemoteLogo('way/991',[id]),true);
  assert(live.getState().faces.some(f=>f.remoteLogoId===id));
  live.setFocus(far);await settle();
  assert.equal(live.getLogoReady('way/991'),null);
  live.setFocus(near);await settle();
  assert(live.getState().logoCandidates.some(c=>c.osmKey==='way/991'&&c.ids.includes(id)));
  assert.equal(live.applyRemoteLogo('way/991',[id]),true);
  assert(live.getState().faces.some(f=>f.remoteLogoId===id));
 }finally{unsubscribe();globalThis.fetch=originalFetch;live.dispose();}
}
console.log('Registry late metadata and MVT re-entry parity PASS');

{
 // Saved changes must reach the real streaming builder, without changing
 // the original tile's edit locator or leaking into another scene.
 const building={type:3,osmType:'way',osmId:'1101',properties:{building:'yes',name:'Original',osm_type:'way',osm_id:'1101',osm_version:1},coordinates:new Int32Array([8000,8000,8200,8000,8200,8200,8000,8200,8000,8000]),offsets:new Uint32Array([0,5])};
 const tile={...a,layers:{buildings:[building]}};
 const q=vertexWgs84(a.x,a.y,8100,8100);
 const edit={type:'way',id:'1101',operation:'modify',osmVersion:2,baseTags:{building:'yes',name:'Original'},changes:{name:'Edited'}};
 for(const changes of [[edit],[]]){
  const live=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},radiusM:120,getSavedChanges:()=>changes,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>new Promise(r=>setImmediate(r))});
  try{
   live.update([tile]);
   for(let i=0;i<500&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
   assert.equal(live.getDiagnostics().failed,false);
   assert.equal(live.getDiagnostics().running,false);
   const target=live.getLogoTarget('way/1101');
   assert(target);
   const rendered=target.renderInput.elements.find(e=>e.id===1101);
   assert.equal(rendered.tags.name,changes.length?'Edited':'Original');
   assert.equal(rendered.version,changes.length?2:1);
   assert.deepEqual(live.getEditingLocator('way',1101),{x:a.x,y:a.y,type:'way',id:'1101',version:1});
   assert.equal(building.properties.name,'Original');
  }finally{live.dispose();}
 }
}
console.log('MVT saved changes remain separate from editing locator PASS');

{
 const {replaceMvtBuildingShell,batchLogoGeometry,batchLogoFaces}=await import('../komorebi3d/maps/mvt-remote-logo.js');
 const data={positions:Array(18).fill(1),normals:Array(18).fill(2),colors:Array(18).fill(3)};
 const original={id:'original',...data},oldLogo={id:'old-logo'};
 const slice={osmKey:'way/1',meshIndex:0,start:0,end:9},peer={osmKey:'way/2',meshIndex:0,start:9,end:18};
 const batch={geometry:[original],buildingSlices:[slice,peer],faces:[{ownerKey:'way/1'},{ownerKey:'way/2'}],logoState:new Map([['way/1',{ready:new Set(['old']),shell:null,shellFaces:[],overlays:new Map([['old',oldLogo]]),overlayFaces:new Map([['old',[{ownerKey:'way/1',remoteLogoId:'old'}]]])}]])};
 const target={batch,slice,transform:{mesh:m=>m,face:f=>f}};
 const shell={data:{positions:Array(9).fill(4),normals:Array(9).fill(5),colors:Array(9).fill(6)},texturedFaces:[{ownerKey:'way/1'}]};
 const released=[];let serial=0;
 const options={target,key:'way/1',shell,releaseGeometry:g=>released.push(g),nextId:k=>k+':'+ ++serial};
 let allocations=0;
 assert.throws(()=>replaceMvtBuildingShell({...options,createGeometry:m=>{if(++allocations===2)throw Error('allocation failed');return m;}}),/allocation failed/);
 assert.equal(batch.geometry[0],original);
 assert.equal(peer.start,9);
 assert.equal(slice.logoCut,undefined);
 assert.equal(batch.logoState.get('way/1').overlays.get('old'),oldLogo);
 assert.equal(released.length,1);
 released.length=0;
 assert.equal(replaceMvtBuildingShell({...options,createGeometry:m=>m}),true);
 assert.equal(peer.start,0);assert.equal(peer.end,9);
 assert.deepEqual(batch.geometry[0].positions,original.positions.slice(9));
 assert.equal(batch.logoState.get('way/1').ready.size,0);
 assert.equal(batchLogoFaces(batch).some(f=>f.remoteLogoId==='old'),false);
 assert.equal(batchLogoFaces(batch).some(f=>f.ownerKey==='way/2'),true);
 assert.equal(batchLogoGeometry(batch).includes(oldLogo),false);
 assert.deepEqual(released,[original,oldLogo]);
 const previous=batch.logoState.get('way/1').shell;
 released.length=0;
 assert.equal(replaceMvtBuildingShell({...options,createGeometry:m=>m}),true);
 assert.equal(peer.end,9);
 assert.deepEqual(released,[previous]);
}
console.log('MVT building shell replacement and allocation rollback PASS');

{
 const footprint=(id)=>({type:3,osmType:'way',osmId:String(id),properties:{building:'yes',name:'Original',osm_version:1},coordinates:new Int32Array([8000,8000,8200,8000,8200,8200,8000,8200,8000,8000]),offsets:new Uint32Array([0,5])});
 const tiles=[{...a,layers:{buildings:[footprint(1201)]}},{...b,layers:{buildings:[footprint(1202)]}}];
 const q=vertexWgs84(a.x,a.y,16383,8100);
 let changes=[];
 const live=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},radiusM:980,getSavedChanges:()=>changes,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>new Promise(r=>setImmediate(r))});
 const settle=async()=>{
  for(let i=0;i<1000&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
  assert.equal(live.getDiagnostics().running,false);
  assert.equal(live.getDiagnostics().failed,false);
 };
 try{
  live.update(tiles);await settle();
  const peer=live.getLogoTarget('way/1202');
  assert(peer);
  const original=live.getLogoTarget('way/1201');
  assert(original);
  assert.equal(live.refreshSavedChanges(),false);
  for(const name of ['Edited','Edited again',null]){
   changes=name?[{type:'way',id:'1201',operation:'modify',osmVersion:2,baseTags:{building:'yes',name:'Original'},changes:{name}}]:[];
   assert.equal(live.refreshSavedChanges(),true);
   await settle();
   const target=live.getLogoTarget('way/1201');
   assert(target);
   assert.equal(target.renderInput.elements.find(e=>e.id===1201).tags.name,name??'Original');
   assert.equal(live.getLogoTarget('way/1202').batch,peer.batch);
   assert.equal(live.getEditingLocator('way',1201).version,1);
   assert.equal(live.refreshSavedChanges(),false);
  }
 }finally{live.dispose();}
}
console.log('MVT saved change refresh and unaffected tile preservation PASS');

{
 const building={type:3,osmType:'way',osmId:'1301',properties:{building:'yes',name:'Original',osm_version:1},coordinates:new Int32Array([8000,8000,8200,8000,8200,8200,8000,8200,8000,8000]),offsets:new Uint32Array([0,5])};
 const tile={...a,layers:{buildings:[building]}},q=vertexWgs84(a.x,a.y,8100,8100);
 let changes=[],pause=false,resume=null;
 const live=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},radiusM:120,getSavedChanges:()=>changes,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>pause?new Promise(r=>{resume=r;}):new Promise(r=>setImmediate(r))});
 const settle=async()=>{
  for(let i=0;i<1000&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
  assert.equal(live.getDiagnostics().running,false);
  assert.equal(live.getDiagnostics().failed,false);
 };
 try{
  live.update([tile]);await settle();
  const original=live.getLogoTarget('way/1301');
  assert(original);
  pause=true;
  changes=[{type:'way',id:'1301',operation:'modify',osmVersion:2,baseTags:{building:'yes',name:'Original'},changes:{name:'Cancelled'}}];
  assert.equal(live.refreshSavedChanges(),true);
  for(let i=0;i<100&&!resume;i++)await new Promise(r=>setImmediate(r));
  assert(resume,'replacement must reach a cooperative checkpoint');
  changes=[];
  assert.equal(live.refreshSavedChanges(),true);
  pause=false;resume();resume=null;
  await settle();
  const target=live.getLogoTarget('way/1301');
  assert.equal(target.batch,original.batch);
  assert.equal(target.renderInput.elements.find(e=>e.id===1301).tags.name,'Original');
  assert.equal(live.refreshSavedChanges(),false);
 }finally{pause=false;resume?.();live.dispose();}
}
console.log('MVT in-flight saved change cancellation PASS');

{
 const {localMvtBuildingChanges}=await import('../komorebi3d/maps/mvt-scene.js');
 const original={type:'way',id:1401,version:1,tags:{building:'yes',name:'Original',height:'10'},geometry:[{lat:35,lon:139}]};
 const edit=tags=>({...original,version:2,tags:{...original.tags,...tags}});
 assert.deepEqual(localMvtBuildingChanges([original],[edit({height:'20'})]),['way/1401']);
 assert.deepEqual(localMvtBuildingChanges([original],[original]),[]);
 assert.equal(localMvtBuildingChanges([original],[edit({name:'New'})]),null);
 assert.equal(localMvtBuildingChanges([original],[edit({shop:'clothes'})]),null);
 assert.equal(localMvtBuildingChanges([original],[edit({building:'no'})]),null);
 assert.equal(localMvtBuildingChanges([original],[{...original,geometry:[{lat:36,lon:139}]}]),null);
 assert.equal(localMvtBuildingChanges([original],[]),null);
 assert.equal(localMvtBuildingChanges([original,original],[edit({height:'20'}),edit({height:'30'})]),null);
}
console.log('MVT local building edit classification PASS');

{
 const building={type:3,osmType:'way',osmId:'1501',properties:{building:'yes',height:'10',osm_version:1},coordinates:new Int32Array([8000,8000,8200,8000,8200,8200,8000,8200,8000,8000]),offsets:new Uint32Array([0,5])};
 const tile={...a,layers:{buildings:[building]}};
 const q=vertexWgs84(a.x,a.y,8100,8100),p=vertexWgs84(a.x,a.y,1000,1000);
 const near=q,far=p;
 let changes=[];
 const live=createMvtScene({origin:{latitude:q.lat,longitude:q.lon},radiusM:120,getSavedChanges:()=>changes,createGeometry:m=>m,releaseGeometry:()=>{},yieldFrame:()=>new Promise(r=>setImmediate(r))});
 const settle=async()=>{
  for(let i=0;i<1000&&live.getDiagnostics().running;i++)await new Promise(r=>setImmediate(r));
  assert.equal(live.getDiagnostics().running,false);
  assert.equal(live.getDiagnostics().failed,false);
 };
 try{
  live.update([tile]);await settle();
  const original=live.getLogoTarget('way/1501');
  assert(original);
  const meshHeight=target=>{
   const {batch,slice}=target;
   assert(slice);
   const positions=batch.geometry[slice.meshIndex].positions;
   let min=Infinity,max=-Infinity;
   for(let i=slice.start+1;i<slice.end;i+=3){min=Math.min(min,positions[i]);max=Math.max(max,positions[i]);}
   assert(Number.isFinite(min)&&Number.isFinite(max));
   return max-min;
  };
  const originalHeight=meshHeight(original);
  changes=[{type:'way',id:'1501',operation:'modify',osmVersion:2,baseTags:{building:'yes',height:'10'},changes:{height:'30'}}];
  assert.equal(live.refreshSavedChanges(),true);await settle();
  const edited=live.getLogoTarget('way/1501');
  assert.equal(edited.renderInput.elements.find(e=>e.id===1501).tags.height,'30');
  const editedHeight=meshHeight(edited);
  assert(editedHeight>originalHeight+15,'edited height must reach actual mesh geometry');
  live.setFocus(far);await settle();
  assert.equal(live.getLogoTarget('way/1501'),null);
  live.setFocus(near);await settle();
  const returned=live.getLogoTarget('way/1501');
  assert(returned);
  assert.notEqual(returned.batch,edited.batch);
  assert.equal(returned.renderInput.elements.find(e=>e.id===1501).tags.height,'30');
  assert(Math.abs(meshHeight(returned)-editedHeight)<0.01,'re-entry must preserve edited mesh height');
  assert.equal(live.getEditingLocator('way',1501).version,1);
  // Deleting a saved draft must restore the original mesh, including after
  // the edited building was evicted and regenerated on re-entry.
  changes=[];
  assert.equal(live.refreshSavedChanges(),true);await settle();
  const restored=live.getLogoTarget('way/1501');
  assert(restored);
  assert.equal(restored.renderInput.elements.find(e=>e.id===1501).tags.height,'10');
  assert(Math.abs(meshHeight(restored)-originalHeight)<0.01,'draft removal must restore original mesh height');
  assert.equal(live.refreshSavedChanges(),false,'unchanged storage must not rebuild geometry');
  assert.equal(building.properties.height,'10');
 }finally{live.dispose();}
}
console.log('MVT saved building height survives eviction and re-entry PASS');
