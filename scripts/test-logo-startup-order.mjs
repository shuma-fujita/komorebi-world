import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const view=readFileSync('komorebi3d/world-view.js','utf8');
const code=readFileSync('komorebi3d/maps/map-logo-controller.js','utf8');
assert(view.indexOf('logos.start()')<view.indexOf('await createRenderer'));
assert(view.includes('logos.publishBatch(step.batch)'));
assert(view.includes('logos.refresh()'));
assert(code.includes('void loadLogoRegistryCatalog()'));
assert(code.includes('void prepareFacadeImageMetadata()'));
assert(!/await\s+(?:prepareFacadeImageMetadata|loadLogoRegistryCatalog)\s*\(/.test(code));
assert(code.includes('world.registryLogoIndex?.candidates(batch.mapFeatures)'));
console.log('Shared optional logo lifecycle PASS');

// Public map view state is read-only and is published only after drawing.
const start=view.indexOf(' function getMapViewState(){');
const end=view.indexOf('\n }',start)+3;
assert(start>=0&&end>start);
const getState=new Function('world','disposed','lastRenderPose','lastChartCamera','lastFocus','frame','mvt',view.slice(start,end)+'\nreturn getMapViewState();');
const camera={eye:[1,2,3],target:[4,5,6],up:[0,1,0],near:.1,far:2200};
const chart={eye:[7,8,9],target:[4,5,6]};
const focus={x:1,y:2,z:3};
const map={mapSource:'new',tileId:'0_0',ready:true};
assert.equal(getState(map,false,null,chart,focus,1),null);
assert.equal(getState(null,false,camera,chart,focus,1),null);
assert.equal(getState(map,true,camera,chart,focus,1),null);
const state=getState(map,false,camera,chart,focus,9);
const stream={state:{features:[]},snapshot:{publicationSha:'a'.repeat(40)}};
assert.deepEqual(getState(null,false,camera,chart,focus,9,stream),{source:'mvt',tileId:'a'.repeat(40),ready:true,frameId:9,camera,chartCamera:chart,focus});
assert.equal(getState(null,false,camera,chart,focus,9,{...stream,state:null}),null);
assert.deepEqual(state,{source:'new',tileId:'0_0',ready:true,frameId:9,camera,chartCamera:chart,focus});
state.camera.eye[0]=99;state.chartCamera.target[0]=99;state.focus.x=99;
assert.equal(camera.eye[0],1);assert.equal(chart.target[0],4);assert.equal(focus.x,1);
const mvtDraw=view.indexOf('drawFrame(snapshot,facades.prepare(mvt.state?.faces');
const mvtReturn=view.indexOf('completed=true;return true;',mvtDraw);
assert(mvtDraw>=0&&mvtReturn>mvtDraw);
assert(view.slice(mvtDraw,mvtReturn).includes('lastRenderPose=pose;lastChartCamera=camera;lastFocus=focus;'));
assert(view.includes('if(world){lastRenderPose=pose;lastChartCamera=camera;lastFocus=focus;}'));
console.log('World map view state checks PASS');

const publicApiStart=view.lastIndexOf(' return {load,render,');
assert(publicApiStart>=0,'Missing world view public API return');
const publicApi=view.slice(publicApiStart);
for(const name of ['getMapViewState','getElementState','updateBuilding','updateElement','preloadLogo','getLogoDiagnostics','renderIsolatedScene','clearIsolatedScene']){
 assert(new RegExp('(?:[,{]\\s*)'+name+'\\s*(?=[:,}])').test(publicApi),`Missing public API: ${name}`);
}
const updateStart=view.indexOf(' function updateElement(request){');
const updateEnd=view.indexOf('\n }',updateStart)+3;
const update=new Function('world','disposed','busy','updateMapElement','createMeshGeometry','logos','getElementState',view.slice(updateStart,updateEnd)+'\nreturn updateElement;');
let updates=0,invalidates=0,publishes=0;
const invoke=(world,disposed=false,busy=false)=>update(world,disposed,busy,()=>{updates++;return {applied:true,buildingKey:'way/1',buildingKeys:['way/1'],genericLogoCandidates:[]};},()=>{}, {invalidate(){invalidates++;},publishBatch(){publishes++;}},()=>null);
assert.equal(invoke(map)({source:'old',tileId:'0_0'}).reason,'map-mismatch');
assert.equal(invoke(map,true)({source:'new',tileId:'0_0'}).reason,'map-not-ready');
assert.equal(invoke(map,false,true)({source:'new',tileId:'0_0'}).reason,'map-not-ready');
assert.deepEqual(invoke(map)({source:'new',tileId:'0_0'}),{applied:true,buildingKey:'way/1',buildingKeys:['way/1']});
assert.deepEqual([updates,invalidates,publishes],[1,1,1]);
console.log('World local building update view contract PASS');

assert(view.includes('world.labels.push(...(step.batch.labels||[]))'));
const {registerHooks}=await import('node:module');
const {pathToFileURL}=await import('node:url');
const {join}=await import('node:path');
const enginePrefix='https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith(enginePrefix))return next(pathToFileURL(join(process.cwd(),'.engine-ci',specifier.slice(enginePrefix.length))).href,context);return next(specifier,context);}});
const {selectMapBuilding}=await import('../komorebi3d/maps/map-building-selection.js');
const feature={type:'building',osmType:'way',osmId:1,points:[[-2,-2],[2,-2],[2,2],[-2,2]],bounds:[-2,2,-2,2],height:10};
Object.defineProperty(feature,'previewSource',{value:{id:1}});
const other={...feature,osmId:2,points:[[20,20],[24,20],[24,24],[20,24]],bounds:[20,24,20,24]};
const shop={kind:'poi',osmType:'node',osmId:9,x:0,z:0,name:'店舗',tags:{shop:'yes'}};
const distant={...shop,osmId:10,x:22,z:22};
const roof={kind:'building',osmType:'way',osmId:1,name:'対象'};
const sourceBuilding=f=>({type:'way',id:f.osmId,tags:{building:'yes'},geometry:[...f.points,f.points[0]].map(([lon,lat])=>({lon,lat}))});
const sourceShop=s=>({type:'node',id:s.osmId,version:1,lon:s.x,lat:s.z,tags:{...s.tags,name:s.name}});
const partial={ready:false,mapFeatures:[feature,other],labels:[distant,roof],sourceMap:{elements:[sourceBuilding(feature),sourceBuilding(other),sourceShop(shop),sourceShop(distant)]},coordinates:{xy:e=>[e.lon,e.lat]}};
const cam={eye:[0,5,15],target:[0,5,0],fovDegrees:45,far:100};
const picked=selectMapBuilding(partial,cam,50,50,100,100);
assert.equal(picked.key,'way:1');assert.equal(picked.building,feature);assert.equal(picked.building.previewSource.id,1);assert.equal(picked.label,roof);assert.deepEqual(picked.shops,[{...shop,osmVersion:1,y:.9,tags:{...shop.tags,name:shop.name}}]);assert.equal(picked.complete,false);
assert.equal(selectMapBuilding(partial,cam,0,0,100,100),null);
assert.equal(selectMapBuilding(null,cam,50,50,100,100),null);
assert.equal(selectMapBuilding(partial,null,50,50,100,100),null);
partial.ready=true;assert.equal(selectMapBuilding(partial,cam,50,50,100,100).complete,true);
console.log('World on-demand building selection PASS');
const {placeObjectPoint,unplaceObjectPoint}=await import('../komorebi3d/maps/object-placement.js');
const {xyzAt,vertexWgs84}=await import('../komorebi3d/maps/xyz-mvt-grid.js');
const {createMapCoordinateFrame}=await import('../komorebi3d/maps/map-coordinates.js');
const edge=vertexWgs84(29118,12891,16384,8192);
const coordinates=createMapCoordinateFrame({latitude:edge.lat,longitude:edge.lon});
const pickStart=view.indexOf(' function pickBuildingAt('),pickEnd=view.indexOf('\n }',pickStart)+3;
const makePick=new Function('disposed','world','mvt','lastRenderPose','selectMapBuilding','placeObjectPoint','unplaceObjectPoint','xyzAt',view.slice(pickStart,pickEnd)+'\nreturn pickBuildingAt;');
const crossing={...feature,points:[[-20,-10],[20,-10],[20,10],[-20,10]],bounds:[-20,20,-10,10]};
const mvtState={features:[crossing],pending:false};
const publicationSha='a'.repeat(40);
const pickStream={state:mvtState,coordinates,snapshot:{publicationSha}};
const pick=(world,stream,camera)=>makePick(false,world,stream,camera,selectMapBuilding,placeObjectPoint,unplaceObjectPoint,xyzAt)(50,50,100,100);
for(const [east,expectedX] of [[-5,29118],[5,29119]]){
 const camera={eye:[east,30,0],target:[east,0,0],up:[0,0,-1],far:100};
 const hit=pick(null,pickStream,camera);
 assert.equal(hit.building,crossing);
 assert.deepEqual(hit.editingTile,{x:expectedX,y:12891,publicationSha});
}
assert.equal(pick(null,{state:null},cam),null);
assert.equal(pick(partial,null,cam).building,feature);
console.log('World tap tile boundary selection PASS');


assert(view.includes('clearIsolatedScene();\n  lastRenderPose=null'));
const sceneStart=view.indexOf(' const isolatedGeometry=new Set();'),sceneEnd=view.indexOf(' function resize()',sceneStart);
const released=[],snapshots=[];
const scene=new Function('renderer','facades','createMeshRenderSnapshot','drawFrame','resize','disposed','ready','frame',view.slice(sceneStart,sceneEnd)+'\nreturn {renderIsolatedScene,clearIsolatedScene};')({releaseGeometry:g=>released.push(g)},{prepare:f=>f,releaseRetired(){}},s=>s,(s,f)=>snapshots.push([s,f]),()=>{},false,true,0);
const ga={id:'a'},gb={id:'b'};assert(scene.renderIsolatedScene(camera,{geometry:[ga],texturedFaces:[1]}));assert(scene.renderIsolatedScene(camera,{geometry:[gb]}));assert.deepEqual(released,[ga]);assert.equal(snapshots[0][0].objects[0].geometry,ga);scene.clearIsolatedScene();scene.clearIsolatedScene();assert.deepEqual(released,[ga,gb]);
console.log('Generic isolated scene renderer lifecycle PASS');

const preloadStart=view.indexOf(' function preloadLogo(id){');
assert(preloadStart>=0);
const preload=new Function('disposed','ready','logos',view.slice(preloadStart,view.indexOf('\n',preloadStart))+'\nreturn preloadLogo;');
let preloads=0;const logoStub={preload(id){preloads++;return id==='registry:example:1';}};
assert.equal(preload(true,true,logoStub)('registry:example:1'),false);
assert.equal(preload(false,false,logoStub)('registry:example:1'),false);
assert.equal(preload(false,true,logoStub)('registry:example:1'),true);
assert.equal(preload(false,true,logoStub)('missing'),false);assert.equal(preloads,2);
console.log('Public per-view logo preload lifecycle PASS');

const diagStart=view.indexOf(' function getLogoDiagnostics('),diagEnd=view.indexOf(' function preloadLogo(',diagStart);
const makeDiag=new Function('disposed','world','facades',view.slice(diagStart,diagEnd)+'\nreturn getLogoDiagnostics;');
const diagWorld={genericReady:new Map([['way/1',new Set(['registry:a:horizontal'])]]),genericPending:new Map([['way/1',['Q1']]]),texturedFaces:[{ownerKey:'way/1',remoteLogoId:'registry:a:horizontal'},{ownerKey:'way/2',texture:'other'}]};
const diag=makeDiag(false,diagWorld,{genericFailure:id=>id==='Q1'});
assert.deepEqual(diag('way/1'),{applied:['registry:a:horizontal'],pending:['Q1'],faces:['registry:a:horizontal'],failed:['Q1']});
assert.equal(makeDiag(true,diagWorld,null)('way/1'),null);
assert.deepEqual(diag('way/2'),{applied:[],pending:[],faces:['other'],failed:[]});
console.log('Selected object logo diagnostics PASS');

const elementStart=view.indexOf(' function getElementState('),elementEnd=view.indexOf(' function updateBuilding(',elementStart);
const elementState=new Function('disposed','world','busy','getOsmSourceElement',view.slice(elementStart,elementEnd)+'\nreturn getElementState;');
const sampleMap={mapSource:'new',tileId:'0_0',ready:true,sourceMap:{elements:[{type:'way',id:1,tags:{name:'edited'},version:2}],reviewStorageOriginalTags:new Map([['way/1',{name:'original'}]])}};
const element=elementState(false,sampleMap,false,()=>null)('way','1');assert.deepEqual(element,{source:'new',tileId:'0_0',ready:true,tags:{name:'edited'},baseTags:{name:'original'},version:2,osmSource:null});element.baseTags.name='changed';assert.equal(sampleMap.sourceMap.reviewStorageOriginalTags.get('way/1').name,'original');
assert.equal(elementState(false,sampleMap,true,()=>null)('way',1).ready,false);assert.equal(elementState(true,sampleMap,false,()=>null)('way',1),null);

{
 const {enqueueRemoteLogoCandidate}=await import('../komorebi3d/maps/remote-logo-queue.js');
 const world={genericPending:new Map(),genericReady:new Map(),buildingSlices:new Map(),
  liveMeshes:new Map(),mapFeatures:[{type:'building',osmType:'way',osmId:300}],
  genericLogoPriority:{centers:new Map()}};
 const candidate={osmKey:'way/300',ids:['Q11284027'],centerX:2,centerZ:1};
 assert.deepEqual(enqueueRemoteLogoCandidate(world,candidate),['Q11284027'],
  'a wall- and roof-colored building with no opaque mesh must still fetch logos');
 assert.deepEqual(world.genericPending.get('way/300'),['Q11284027']);
 assert.deepEqual(enqueueRemoteLogoCandidate(world,candidate),[]);
 console.log('Remote logos remain reachable after fully colored facade replacement PASS');
}

{
 const start=view.indexOf(' async function loadBuildingEditingSource(');
 const end=view.indexOf(' // Synchronous read for editor consumers',start);
 const make=new Function('mvt','disposed','loadEditingTile','openLatestEditingSnapshot','assignedBuildingTenant','createMapCoordinates',view.slice(start,end)+'\nreturn loadBuildingEditingSource;');
 const locator={type:'way',id:123,x:29118,y:12891,version:7};
 const building={type:'way',id:123,version:7,tags:{building:'yes'}};
 const tenant={type:'node',id:99,version:2,tags:{shop:'yes'}};
 const requests=[];
 const stream={scene:{getEditingLocator:()=>locator},snapshot:{
  publicationSha:'a'.repeat(40),manifest:{editing_binary_template:'editing-binary/15/{x}/{y}.bin'},
  async loadEditingBuilding(x,y,options){requests.push({x,y,key:options.key,version:options.version});return {elements:[building,tenant],tenants:[tenant],tenantMetadata:{'node/99':{outsideFootprint:true}}};}
 }};
 const load=make(stream,false,()=>{throw Error('Unexpected legacy fetch');},null,(element,project,metadata)=>({key:element.type+'/'+element.id,metadata}),()=>({xy:()=>[0,0]}));
 const editingTile={x:29119,y:12891,publicationSha:stream.snapshot.publicationSha};
 assert.equal(requests.length,0);
 await assert.rejects(load('way',123,{editingTile:{...editingTile,publicationSha:'b'.repeat(40)}}),/stale/);
 assert.equal(requests.length,0);
 const result=await load('way',123,{editingTile});
 assert.deepEqual(requests,[{x:29119,y:12891,key:'way/123',version:7}]);
 assert.equal(result.tileId,'15/29119/12891');
 assert.deepEqual(stream.editingSelection.originals.get('node/99'),tenant);
 assert.notEqual(stream.editingSelection.originals.get('node/99'),tenant);
 assert.deepEqual(stream.editingSelection.tenantKeys,['node/99']);
 assert.deepEqual(stream.editingSelection.tenantMetadata,{'node/99':{outsideFootprint:true}});
 const separate={scene:stream.scene,snapshot:{publicationSha:stream.snapshot.publicationSha,manifest:{}}};
 let lookups=0;
 const independent=make(separate,false,()=>{throw Error('Unexpected legacy fetch');},async()=>{
  lookups++;
  return {...stream.snapshot,publicationSha:'c'.repeat(40)};
 },(element,project,metadata)=>({key:element.type+'/'+element.id,metadata}),()=>({xy:()=>[0,0]}));
 await assert.rejects(independent('way',123,{editingTile:{...editingTile,publicationSha:'b'.repeat(40)}}),/stale/);
 assert.equal(lookups,0);
 const independentResult=await independent('way',123,{editingTile});
 assert.equal(lookups,1);
 assert.equal(independentResult.editingPublicationSha,'c'.repeat(40));
 assert.equal(independentResult.publicationSha,'a'.repeat(40));
 assert.equal(separate.editingSelection.editingPublicationSha,'c'.repeat(40));
 const failed=make(separate,false,()=>{throw Error('Unexpected legacy fetch');},async()=>{throw Error('Editing unavailable');});
 const before=separate.editingSelection;
 await assert.rejects(failed('way',123,{editingTile}),/Editing unavailable/);
 assert.equal(separate.editingSelection,before);
 console.log('Explicit tap tile hydration and tenant originals PASS');
}
