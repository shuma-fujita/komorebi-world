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
 assert.equal(mapping.resolveLogoMapping(data,{tags:{brand:'Other',name:'Example'}}),'');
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
assert.equal(resolve({amenity:'post_office',brand:'Other',name:'Example'}),post.domain);
assert.equal(resolve({amenity:'post_office',brand:'Example'},1),'store.example');
assert.equal(resolve({amenity:'post_offices'}),'');
assert.equal(resolve({name:'post_office'}),'');
assert.equal(resolve({shop:'other',amenity:'post_office'}),post.domain);
assert.equal(resolve({amenity:'post_office',shop:'other'}),post.domain);
for(const key of ['amenity','amenity=',' =post_office','__proto__=x'])assert.throws(()=>mapping.parseLogoMappings({version:3,logos:{},stores:{},tags:{[key]:post}}));
assert.throws(()=>mapping.parseLogoMappings({version:3,logos:{},stores:{}}));
assert.throws(()=>mapping.parseLogoMappings({...data,tags:{'amenity=post_office':post}}));
console.log('Logo v3 tag exact matching, priority, validation and v2 migration PASS');
