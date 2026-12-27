import assert from 'node:assert/strict';
import {matchStoreBuildings,collectBuildingTenants} from '../komorebi3d/objects/buildings/store-matching.js?v=dual-tag-store-levels-20261206';
import {planTenantFacades,tenantFacadeGroups,excludeSharedFloors,plannedLogoGroups,tenantRoofParts,planBuildingRoof,roofMaterialKey} from '../komorebi3d/objects/buildings/tenant-facade-plan.js';
const polygon=[[0,0],[20,0],[20,10],[0,10]];
const tags={'building:levels':'3'};
const brand={id:'same-brand'};
const tenants=[
 {key:'way/1',type:'way',level:'0',polygon:[[0,0],[8,0],[8,10],[0,10]]},
 {key:'node/1',type:'node',level:'0;1;2',point:[11,4]},
 {key:'node/2',type:'node',level:'0',point:[17,7]}
];
const plan=planTenantFacades(polygon,tenants,tags,12);
assert.equal(plan.sharedFloors.length,1);
const groups=tenantFacadeGroups(plan,[{key:'way/1',brand},{key:'node/1',brand}],brand.id);
assert.deepEqual(groups.map(g=>g.tenantKey),['way/1','node/1']);
assert.equal(groups[0].tenantWallSpans.find(w=>w.wallIndex===0).width,8);
assert.equal(groups[1].tenantWallSpans.find(w=>w.wallIndex===0).width,6);
assert.equal(groups[1].groundGlassTop,4);
assert.deepEqual(excludeSharedFloors([{bottom:0,top:12,brand}],plan),[{bottom:4,top:12,brand}]);
assert.deepEqual(excludeSharedFloors([{bottom:0,top:12,brand}],{sharedFloors:[{bottom:4,top:8}]}),[{bottom:0,top:4,brand},{bottom:8,top:12,brand}]);
const ambiguous=planTenantFacades(polygon,[{...tenants[1],level:'0'},{...tenants[2],point:[11,4]}],tags,12);
assert.equal(ambiguous.sharedFloors[0].ok,false);
assert.deepEqual(tenantFacadeGroups(ambiguous,[{key:'node/1',brand}],brand.id),[]);
assert.deepEqual(excludeSharedFloors([{bottom:0,top:4,brand}],ambiguous),[]);
const p=(lon,lat)=>({lon,lat});
const elements=[{type:'way',id:3,tags:{building:'yes',...tags},geometry:[...polygon,polygon[0]].map(([x,z])=>p(x,z))},
 {type:'node',id:1,tags:{shop:'yes',level:'0'},...p(5,5)}];
const project=e=>[e.lon,e.lat];
assert.equal(matchStoreBuildings(elements,project,100,t=>t?.shop?brand:null).get(3)[0].key,collectBuildingTenants(elements,project,100).get(3)[0].key);
console.log('Tenant facade ownership plan PASS');

const logoStores=[{key:'way/1',brand},{key:'node/1',brand}];
const logoOnly=planTenantFacades(polygon,tenants,tags,12,null,'logo',logoStores);
assert.deepEqual(logoOnly,plan);
assert.deepEqual(planTenantFacades(polygon,tenants,tags,12,null,'logo',logoStores.slice(0,1)),plan);
assert.equal(planTenantFacades(polygon,tenants,tags,12,null,'off',logoStores).sharedFloors.length,0);
assert.deepEqual(planTenantFacades(polygon,tenants,tags,12,null,'all',logoStores),plan);
assert.deepEqual(planTenantFacades(polygon,tenants,tags,12,null,true,logoStores),plan);

const stacked=plannedLogoGroups([{key:'node/1',brand}],brand.id,null,plan,[{bottom:0,top:4,brand},{bottom:4,top:8,brand},{bottom:8,top:12,brand}]);
assert.equal(stacked.legacy.length,0);
assert.equal(stacked.shared.length,1);
assert.equal(stacked.shared[0].tenantFloors.length,3);
assert.deepEqual(stacked.shared[0].tenantFloors.map(f=>f.shared),[true,false,false]);
assert.equal(stacked.shared[0].tenantFloors[0].tenantWallSpans.find(w=>w.wallIndex===0).width,6);
assert.equal(stacked.shared[0].tenantFloors[1].tenantWallSpans.find(w=>w.wallIndex===0).end,1);

const roofTenants=[{key:'node/a',type:'node',level:'1',point:[5,5]},{key:'node/b',type:'node',level:'1',point:[15,5]}];
const roofPlan=planTenantFacades(polygon,roofTenants,{'building:levels':'2'},8);
const roof=tenantRoofParts(roofPlan,8,['node/a']);
const area=p=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-a[1]*b[0]},0)/2);
const sum=pieces=>pieces.reduce((s,p)=>s+area(p),0);
assert.equal(roof.owned.length,1);
assert.ok(Math.abs(sum(roof.owned[0].pieces)-100)<1e-7);
assert.ok(Math.abs(sum(roof.plain)-100)<1e-7);
assert.equal(tenantRoofParts(roofPlan,12,['node/a']),null);
assert.ok(Math.abs(sum(tenantRoofParts(roofPlan,8,[]).plain)-200)<1e-7);
assert.equal(tenantRoofParts(roofPlan,8,['node/a','node/b']).plain.length,0);

// Shared, exclusive, legacy and unresolved floors use one cap policy.
const topA={tenantKey:'node/a',top:8,remoteLogoId:'wiki-a'};
const topB={tenantKey:'node/b',top:8,remoteLogoId:'wiki-b'};
const cap=planBuildingRoof(polygon,8,roofPlan,[topA,topB]);
assert.equal(cap.owned.length,2);
assert.equal(cap.plain.length,0);
assert.ok(Math.abs(sum(cap.owned.flatMap(r=>r.pieces))-200)<1e-7);
const partial=planBuildingRoof(polygon,8,roofPlan,[topA]);
assert.ok(Math.abs(sum(partial.plain)-100)<1e-7);
const exclusivePlan={sharedFloors:[{bottom:0,top:4,ok:true}],exclusiveFloors:[{bottom:4,top:8,keys:['node/a']}]};
assert.equal(planBuildingRoof(polygon,8,exclusivePlan,[topA]).owned[0].pieces[0],polygon);
assert.equal(planBuildingRoof(polygon,8,exclusivePlan,[topB]).owned.length,0);
assert.equal(planBuildingRoof(polygon,8,null,[{top:8,remoteLogoId:'wiki-a'}]).owned.length,1);
assert.equal(planBuildingRoof(polygon,8,null,[{top:4}]).owned.length,0);
assert.equal(planBuildingRoof(polygon,8,{sharedFloors:[{top:8,ok:false}]},[topA]).plain[0],polygon);
assert.notEqual(roofMaterialKey(topA),roofMaterialKey(topB));

// Unsaved preview and saved local draft nodes reserve geometry without fake OSM tags.
const draftElements=[elements[0],{...elements[1],tags:{shop:'yes',level:'0;1'},...p(10,5)},
 {type:'node',id:-1,komorebiDraft:'draft/3-A',tags:{level:'0'},...p(3,5)},
 {type:'node',id:'draft/3-B',komorebiDraft:'draft/3-B',tags:{level:'0'},...p(17,5)},
 {type:'node',id:99,tags:{level:'0'},...p(1,1)}];
const draftTenants=collectBuildingTenants(draftElements,project,100).get(3);
assert.equal(draftTenants.length,3);
const draftPlan=planTenantFacades(polygon,draftTenants,tags,12,null,'logo', [{key:'node/1',brand}]);
assert.equal(draftPlan.sharedFloors.length,1);
assert.ok(Math.abs(draftPlan.sharedFloors[0].walls.find(w=>w.tenantKey==='node/1'&&w.wallIndex===0).width-7)<1e-7);
assert.deepEqual(draftPlan.exclusiveFloors.find(f=>f.bottom===4).keys,['node/1']);
assert.equal(collectBuildingTenants(draftElements.slice(0,2),project,100).get(3).length,1);
