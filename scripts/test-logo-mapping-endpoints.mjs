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
 assert.deepEqual(await mapping.loadPublicLogoMappings(),data);
 assert.equal(mapping.resolveLogoMapping(data,{tags:{brand:'Example'}}),'example.org');
 assert.equal(mapping.resolveLogoMapping(data,{tags:{brand:'Other',name:'Example'}}),'');
 for(const name of ['saveLogoMapping','saveLogoEmission','setLogoMapping','setLogoEmission','validLogoSelection'])assert.equal(mapping[name],undefined,name);
 console.log('World read-only logo data contract PASS');
}finally{globalThis.fetch=original;}
