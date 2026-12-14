import assert from 'node:assert/strict';
import {loadPublicLogoMappings,saveLogoMapping,saveLogoEmission,resolveLogoMapping} from '../komorebi3d/maps/logo-mappings.js';

const file='komorebi3d/maps/logo-mappings.json';
const publicUrl='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/main/'+file;
const apiUrl='https://api.github.com/repos/shuma-fujita/komorebi-world/contents/'+file;
const data={version:2,logos:{Existing:{domain:'existing.example',match:['brand','name']}},stores:{}};
const item={tags:{brand:'New Brand',name:'New Branch'},osmType:'node',osmId:123};
const unrelated={tags:{brand:'Another Brand',name:'Other Branch'},osmType:'node',osmId:456};
const display={horizontal:{background:'auto',reversed:false},symbol:{background:'#FFFFFF',reversed:false}};
const emission={enabled:true,mode:'logo',color:'original',intensity:1.5};
let stored=structuredClone(data),calls=[];
const originalFetch=globalThis.fetch;
globalThis.fetch=async (input,options={})=>{
 const url=String(input),method=options.method||'GET';
 calls.push({url,method});
 if(url.startsWith(publicUrl+'?t=')){
  assert.equal(method,'GET');assert.equal(options.cache,'no-store');assert.equal(options.headers,undefined);
  return {ok:true,json:async()=>structuredClone(stored)};
 }
 assert.equal(options.headers?.Authorization,'Bearer test-token');
 if(method==='GET'){
  assert.equal(url,apiUrl+'?ref=main');
  return {ok:true,json:async()=>({sha:'fixture-blob',content:Buffer.from(JSON.stringify(stored)).toString('base64')})};
 }
 assert.equal(method,'PUT');assert.equal(url,apiUrl);
 const body=JSON.parse(options.body);
 assert.equal(body.branch,'main');assert.equal(body.sha,'fixture-blob');
 stored=JSON.parse(Buffer.from(body.content,'base64').toString('utf8'));
 return {ok:true};
};
try{
 assert.deepEqual(await loadPublicLogoMappings(),data);
 const updated=await saveLogoMapping('test-token',item,'brand','new.example',display);
 assert.equal(resolveLogoMapping(updated,item),'new.example');
 assert.equal(resolveLogoMapping(updated,unrelated),'');
 assert.deepEqual(updated.logos.Existing,data.logos.Existing);
 assert.deepEqual(updated.logos['New Brand'].horizontal,display.horizontal);
 const emitted=await saveLogoEmission('test-token',item,'brand','new.example',emission);
 assert.deepEqual(emitted.logos['New Brand'].emission,emission);
 assert.deepEqual(await loadPublicLogoMappings(),emitted);
 assert.deepEqual(calls.map(c=>c.method),['GET','GET','PUT','GET','PUT','GET']);
 const prior=calls.length;
 await saveLogoMapping('test-token',item,'brand','new.example',display);
 assert.deepEqual(calls.slice(prior).map(c=>c.method),['GET']);
 console.log('World main logo mapping read, write, emission and unrelated mapping preservation PASS');
}finally{globalThis.fetch=originalFetch;}
