import assert from 'node:assert/strict';
import * as mapping from '../komorebi3d/maps/logo-mappings.js';
const data={version:2,logos:{Example:{domain:'example.org',match:['brand','name']}},stores:{}};
const original=globalThis.fetch;
globalThis.fetch=async (input,options)=>{
 assert.match(String(input),/^https:\/\/raw\.githubusercontent\.com\/shuma-fujita\/komorebi-world\/main\/komorebi3d\/maps\/logo-mappings\.json\?t=\d+$/);
 assert.equal(options.method,undefined);assert.equal(options.headers,undefined);assert.equal(options.cache,'no-store');
 return {ok:true,json:async()=>structuredClone(data)};
};
try{
 assert.deepEqual(await mapping.loadPublicLogoMappings(),{...data,version:3,tags:{}});
 assert.equal(mapping.resolveLogoMapping(data,{tags:{brand:'Example'}}),'example.org');
 assert.equal(mapping.resolveLogoMapping(data,{tags:{brand:'Other',name:'Example'}}),'example.org');
 for(const name of ['saveLogoMapping','saveLogoEmission','setLogoMapping','setLogoEmission','validLogoSelection'])assert.equal(mapping[name],undefined,name);
 console.log('World read-only logo data contract PASS');
}finally{globalThis.fetch=original;}

const post={domain:'post.japanpost.jp',horizontal:{background:'#CC0000',reversed:false},symbol:{background:'auto',reversed:false}};
const v3=mapping.parseLogoMappings({version:3,logos:{Example:{domain:'example.org',match:['brand','name']}},stores:{'node/1':{domain:'store.example'}},tags:{'amenity=post_office':post,'shop=other':{domain:'other.example'}}});
const resolve=(tags,id=2)=>mapping.resolveLogoMapping(v3,{tags,osmType:'node',osmId:id});
assert.equal(resolve({amenity:'post_office',name:'松戸郵便局'}),post.domain);
assert.equal(resolve({amenity:'post_office',name:'新宿郵便局',brand:'日本郵便'}),post.domain);
assert.deepEqual(mapping.resolveLogoMappingEntry(v3,{tags:{amenity:'post_office'}}),post);
assert.equal(resolve({amenity:'post_office',brand:'Example'}),'example.org');
assert.equal(resolve({amenity:'post_office',name:'Example'}),'example.org');
assert.equal(resolve({amenity:'post_office',brand:'Other',name:'Example'}),'example.org');
assert.equal(resolve({amenity:'post_office',brand:'Example'},1),'store.example');
assert.equal(resolve({amenity:'post_offices'}),'');
assert.equal(resolve({name:'post_office'}),'');
assert.equal(resolve({shop:'other',amenity:'post_office'}),post.domain);
assert.equal(resolve({amenity:'post_office',shop:'other'}),post.domain);
for(const key of ['amenity','amenity=',' =post_office','__proto__=x'])assert.throws(()=>mapping.parseLogoMappings({version:3,logos:{},stores:{},tags:{[key]:post}}));
assert.throws(()=>mapping.parseLogoMappings({version:3,logos:{},stores:{}}));
assert.throws(()=>mapping.parseLogoMappings({...data,tags:{'amenity=post_office':post}}));
const priority=mapping.parseLogoMappings({version:3,logos:{Brand:{domain:'brand.example',match:['brand']},Name:{domain:'name.example',match:['name']},'ほけんの窓口':{domain:'hokennomadoguchi.com',match:['name']}},stores:{'node/1':{domain:'store.example'}},tags:{}});
const pick=(tags,osmId=2)=>mapping.resolveLogoMapping(priority,{tags,osmType:'node',osmId});
assert.equal(pick({brand:'Brand',name:'Name'}),'brand.example');
assert.equal(pick({brand:'Unknown',name:'Name'}),'name.example');
assert.equal(pick({brand:'ほけんの窓口',name:'ほけんの窓口'}),'hokennomadoguchi.com');
assert.equal(pick({brand:'Brand',name:'Name'},1),'store.example');
assert.equal(pick({brand:'Name'}),'');
console.log('Logo v3 tag exact matching, priority, validation and v2 migration PASS');

// Verify a domain that exists only in tags is actually fetched and renderable.
const registry=await import('../komorebi3d/maps/logo-registry-source.js');
const tagOnly={version:3,logos:{},stores:{},tags:{'amenity=post_office':{...post,emission:{enabled:true,mode:'logo',color:'original',intensity:1}}}};
const requests=[];
globalThis.fetch=async input=>{
 const url=String(input);requests.push(url);
 if(url.includes('logo-mappings.json'))return {ok:true,json:async()=>tagOnly};
 if(url.endsWith('/index.json'))return {ok:true,json:async()=>({brands:[{domain:post.domain}]})};
 if(url.endsWith('/metadata.json'))return {ok:true,json:async()=>({domain:post.domain,logos:{horizontal:{ext:'svg',width:200,height:60}}})};
 throw Error('Unexpected request '+url);
};
try{
 const ready=new Promise(resolve=>{const off=registry.subscribeLogoRegistryEntries(domain=>{if(domain===post.domain){off();resolve();}});});
 const catalog=await registry.loadLogoRegistryCatalog();
 assert(catalog.maskedDomains.has(post.domain));
 await Promise.race([ready,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('tag-only metadata not published')),1000);timer.unref();})]);
 assert(requests.some(url=>url.includes('/logos/'+post.domain+'/metadata.json')));
 assert.equal(registry.resolveMappedLogoDomain({amenity:'post_office'}),post.domain);
 assert.equal(registry.resolveMappedLogoDisplay({amenity:'post_office'}).horizontal.background,'#CC0000');
 assert.equal(registry.registryLogoChoice(post.domain).type,'horizontal');
 console.log('Tag-only registry catalog and emission coverage PASS');
}finally{globalThis.fetch=original;}

const hidden=mapping.parseLogoMappings({version:3,logos:{Example:{domain:'example.org',match:['brand','name']}},stores:{'way/1':{hidden:true}},tags:{}});
const building={osmType:'way',osmId:1,tags:{name:'Example'}};
assert.equal(mapping.isLogoHidden(hidden,building),true);
assert.equal(mapping.resolveLogoMapping(hidden,building),'');
assert.equal(mapping.resolveLogoMapping(hidden,{...building,osmType:'node'}),'example.org');
assert.throws(()=>mapping.parseLogoMappings({...hidden,stores:{'way/1':{hidden:true,domain:'example.org'}}}));
assert.throws(()=>mapping.parseLogoMappings({...hidden,tags:{'shop=mall':{hidden:true}}}));
console.log('Individual logo visibility overrides PASS');
