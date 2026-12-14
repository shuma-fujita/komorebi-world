// Public mapping data belongs to Komorebi. No Devkit JS or storage dependency.
const EMPTY=()=>({version:2,logos:{},stores:{}});
const DOMAIN=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const REPO_API='https://api.github.com/repos/shuma-fujita/komorebi-world';
const FILE='komorebi3d/maps/logo-mappings.json';
export const LOGO_PICKER_URL='https://shuma-fujita.github.io/chappy-devkit/logo-registry/index.html';
export const LOGO_PICKER_ORIGIN=new URL(LOGO_PICKER_URL).origin;
// Code stays pinned; mutable mapping data always follows World main.
export const logoMappingUrl='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/main/'+FILE;

export function validLogoDomain(domain){
 return typeof domain==='string'&&domain.length<=253&&DOMAIN.test(domain);
}
export function validLogoSelection(value){
 if(!value||typeof value!=='object'||value.type!=='logo-selected'||!validLogoDomain(value.domain))return false;
 if(value.version===1)return true; // Existing generic Picker messages stay valid.
 if(value.version!==2||!isPlain(value.logos)||
    Object.keys(value.logos).some(k=>!['horizontal','symbol'].includes(k)))return false;
 try{
  for(const type of ['horizontal','symbol']){
   if(!Object.hasOwn(value.logos,type))return false;
   displaySettings(value.logos,type);
  }
  return true;
 }catch{return false}
}
export function logoMappingKey(item,scope){
 const tags=item?.tags||{};
 if(scope==='store'){
  const type=item?.osmType,id=item?.osmId;
  return ['node','way','relation'].includes(type)&&/^[1-9]\d*$/.test(String(id))?type+'/'+id:null;
 }
 const brand=typeof tags.brand==='string'?tags.brand:'';
 const name=typeof tags.name==='string'?tags.name:'';
 const permitted=s=>s.trim()&&!['__proto__','prototype','constructor'].includes(s);
 if(scope==='brand')return permitted(brand)?brand:null;
 if(scope==='name')return !brand.trim()&&permitted(name)?name:null;
 return null;
}
export function logoMappingScope(item){
 return logoMappingKey(item,'brand')?'brand':logoMappingKey(item,'name')?'name':'store';
}
const isPlain=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const safeKey=key=>typeof key==='string'&&Boolean(key.trim())&&
 !['__proto__','prototype','constructor'].includes(key);
const put=(map,key,value)=>Object.defineProperty(map,key,{value,enumerable:true,writable:true,configurable:true});
const MODES=['brand','name'];
function displaySettings(record,type,allowLegacy=false){
 if(!Object.hasOwn(record,type))return null;
 const input=record[type];
 // Only persisted older v2 data can use the retired string field. Picker v2
 // notifications and new writes must use the boolean 'reversed' contract.
 const allowed=allowLegacy?['background','reversed','reverse']:['background','reversed'];
 if(!isPlain(input)||Object.keys(input).some(k=>!allowed.includes(k)))
  throw Error('ロゴの表示設定が不正です');
 const output={};
 if(Object.hasOwn(input,'background')){
  if(input.background!=='auto'&&!(typeof input.background==='string'&&/^#[0-9a-fA-F]{6}$/.test(input.background)))
   throw Error('ロゴ背景色が不正です');
  output.background=input.background;
 }
 if(Object.hasOwn(input,'reversed')){
  if(typeof input.reversed!=='boolean')throw Error('ロゴreversed設定はbooleanで指定してください');
  output.reversed=input.reversed;
 }
 if(Object.hasOwn(input,'reverse')){
  if(Object.hasOwn(input,'reversed'))throw Error('旧reverseとreversedは同時に指定できません');
  if(!['none','full'].includes(input.reverse))throw Error('旧ロゴreverse設定が不正です');
  output.reversed=input.reverse==='full';
 }
 return output;
}
export function parseEmission(value){
 if(!isPlain(value)||Object.keys(value).some(k=>!['enabled','mode','color','intensity'].includes(k))||
  typeof value.enabled!=='boolean'||!['logo','full'].includes(value.mode)||
  !(value.color==='original'||typeof value.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(value.color))||
  typeof value.intensity!=='number'||!Number.isFinite(value.intensity)||value.intensity<0||value.intensity>3)
  throw Error('発光設定が不正です');
 return {enabled:value.enabled,mode:value.mode,color:value.color==='original'?'original':value.color.toUpperCase(),intensity:value.intensity};
}
export function parseLogoPlacement(value){
 if(!isPlain(value)||Object.keys(value).some(k=>!['anchor','floors','walls'].includes(k))||
    value.anchor!=='top'||!Number.isSafeInteger(value.floors)||value.floors<1||
    !['upper','fourDirections'].includes(value.walls))throw Error('ロゴ配置設定が不正です');
 return {anchor:'top',floors:value.floors,walls:value.walls};
}
export function parseFacadeLines(value){
 if(!isPlain(value)||Object.keys(value).some(k=>!['topLine','bottomLine','lineHeight','color'].includes(k))||
 typeof value.topLine!=='boolean'||typeof value.bottomLine!=='boolean'||
 !Number.isFinite(value.lineHeight)||value.lineHeight<=0||value.lineHeight>1||
 typeof value.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(value.color))throw Error('ファサードライン設定が不正です');
 return {...value,color:value.color.toUpperCase()};
}
function entryFrom(value,store=false){
 if(!isPlain(value)||!validLogoDomain(value.domain))throw Error('ロゴ設定JSONのドメインが不正です');
 const allowed=store?['domain','horizontal','symbol','emission','placement','facade']:['domain','match','horizontal','symbol','emission','placement','facade'];
 if(Object.keys(value).some(k=>!allowed.includes(k)))throw Error('ロゴ設定JSONに未知の項目があります');
 const entry={domain:value.domain};
 if(!store){
  if(!Array.isArray(value.match)||!value.match.length||
     new Set(value.match).size!==value.match.length||
     value.match.some(kind=>!MODES.includes(kind)))
   throw Error('ロゴ設定JSONのmatchが不正です');
  entry.match=MODES.filter(kind=>value.match.includes(kind));
 }
 for(const type of ['horizontal','symbol']){
  const config=displaySettings(value,type,true);
  if(config)entry[type]=config;
 }
 if(Object.hasOwn(value,'emission'))entry.emission=parseEmission(value.emission);
 if(Object.hasOwn(value,'placement'))entry.placement=parseLogoPlacement(value.placement);
 if(Object.hasOwn(value,'facade'))entry.facade=parseFacadeLines(value.facade);
 return entry;
}
// Read legacy v1 without dropping mappings, but always return canonical v2.
// In v1 a brand mapping also matched brand-less POIs with the same name.
export function parseLogoMappings(value){
 if(!isPlain(value)||![1,2].includes(value.version))
  throw Error('ロゴ設定JSONのversionが不正です');
 const result=EMPTY();
 if(value.version===2){
  if(!isPlain(value.logos)||!isPlain(value.stores))throw Error('ロゴ設定JSONの構造が不正です');
  for(const [key,record] of Object.entries(value.logos)){
   if(!safeKey(key))throw Error('ロゴ設定JSONの登録名が不正です');
   put(result.logos,key,entryFrom(record));
  }
  for(const [key,record] of Object.entries(value.stores)){
   if(!/^(node|way|relation)\/[1-9]\d*$/.test(key))throw Error('ロゴ設定JSONのOSM IDが不正です');
   put(result.stores,key,entryFrom(record,true));
  }
  return result;
 }
 for(const part of ['brands','names','stores']){
  if(!isPlain(value[part]))throw Error('旧ロゴ設定JSONの'+part+'が不正です');
  for(const [key,domain] of Object.entries(value[part])){
   if(!safeKey(key)||!validLogoDomain(domain))throw Error('旧ロゴ設定JSONに不正な紐付けがあります');
   if(part==='stores'){
    if(!/^(node|way|relation)\/[1-9]\d*$/.test(key))throw Error('旧ロゴ設定JSONのOSM IDが不正です');
    put(result.stores,key,{domain});continue;
   }
   const old=Object.hasOwn(result.logos,key)?result.logos[key]:null;
   if(old){
    if(old.domain!==domain)throw Error('旧JSONに同じ名前の異なるbrand/name紐付けがあります。手動確認が必要です：'+key);
    old.match=MODES.filter(kind=>kind==='name'||old.match.includes(kind));
   }else{
    put(result.logos,key,{domain,match:part==='brands'?['brand','name']:['name']});
   }
  }
 }
 return result;
}
// Optional display is only supplied by the interactive editor Picker (v2).
// A legacy domain-only update preserves settings when the linked domain matches.
export function setLogoMapping(data,item,scope,domain,display=null){
 if(!['brand','name','store'].includes(scope))throw Error('設定範囲が不正です');
 const key=logoMappingKey(item,scope);
 if(!key)throw Error('この店舗には設定できる識別情報がありません');
 if(domain!==null&&!validLogoDomain(domain))throw Error('ドメインが不正です');
 const next=parseLogoMappings(data);
 let config=null;
 if(display!==null){
  if(!isPlain(display)||Object.keys(display).some(k=>!['horizontal','symbol'].includes(k)))
   throw Error('ロゴ表示設定が不正です');
  config={};
  for(const type of ['horizontal','symbol']){
   const value=displaySettings(display,type);
   if(value)config[type]=value;
  }
 }
 if(scope==='store'){
  if(domain===null)delete next.stores[key];
  else{
   const existing=Object.hasOwn(next.stores,key)?next.stores[key]:null;
   put(next.stores,key,{...(existing||{}),domain,...(config??{})});
  }
  return next;
 }
 const old=Object.hasOwn(next.logos,key)?next.logos[key]:null;
 if(domain===null){
  if(scope==='brand'||!old?.match.includes('brand'))delete next.logos[key];
  else put(next.logos,key,{...old,match:old.match.filter(kind=>kind!=='name')});
  return next;
 }
 if(old&&old.domain!==domain&&
    (scope==='name'&&old.match.includes('brand')||
     scope==='brand'&&!old.match.includes('brand')))
  throw Error('同じ名前のbrand/nameに別のロゴは設定できません。店舗個別設定を使用してください：'+key);
 const match=scope==='brand'?['brand','name']:
  old?.match.includes('brand')?['brand','name']:['name'];
 put(next.logos,key,{...(old||{}),domain,match,...(config??{})});
 return next;
}
export function getLogoMapping(data,item,scope){
 const key=logoMappingKey(item,scope);
 if(!key)return '';
 if(scope==='store')return Object.hasOwn(data?.stores??{},key)?data.stores[key].domain:'';
 const entry=Object.hasOwn(data?.logos??{},key)?data.logos[key]:null;
 return entry?.match?.includes(scope)?entry.domain:'';
}
export function getLogoEmission(data,item,scope){
 const key=logoMappingKey(item,scope);
 if(!key||!getLogoMapping(data,item,scope))return null;
 const entry=scope==='store'?data.stores[key]:data.logos[key];
 return entry.emission??null;
}
export function setLogoEmission(data,item,scope,expectedDomain,emission){
 const next=parseLogoMappings(data),key=logoMappingKey(item,scope);
 if(!key||!validLogoDomain(expectedDomain)||getLogoMapping(next,item,scope)!==expectedDomain)
  throw Error('ロゴ紐付けが未設定または変更されています。再読み込みしてください');
 const entry=scope==='store'?next.stores[key]:next.logos[key];
 entry.emission=parseEmission(emission);
 return next;
}
export function getLogoMappingDisplay(data,item,scope){
 const key=logoMappingKey(item,scope);
 if(!key)return {};
 const entry=scope==='store'?data?.stores?.[key]:data?.logos?.[key];
 if(!entry||(scope!=='store'&&!entry.match?.includes(scope)))return {};
 return Object.fromEntries(['horizontal','symbol']
  .filter(type=>entry[type])
  .map(type=>[type,entry[type]]));
}
export function resolveLogoMappingEntry(data,item){
 for(const scope of ['store','brand','name']){
  const key=logoMappingKey(item,scope);
  if(!key)continue;
  const entry=scope==='store'?data?.stores?.[key]:data?.logos?.[key];
  if(entry&&(scope==='store'||entry.match?.includes(scope)))return entry;
 }
 return null;
}
// O(1) key access per POI; no per-store traversal of the logo catalog.
// Store override > exact brand > exact name only when brand is absent.
export function resolveLogoMapping(data,item){
 return getLogoMapping(data,item,'store')||
  getLogoMapping(data,item,'brand')||
  getLogoMapping(data,item,'name');
}
export async function loadPublicLogoMappings(){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(logoMappingUrl+'?t='+Date.now(),{cache:'no-store',signal:controller.signal});
  if(!response.ok)throw Error('公開ロゴ設定の取得に失敗 HTTP '+response.status);
  return parseLogoMappings(await response.json());
 }finally{clearTimeout(timeout)}
}
function encodeBase64Unicode(str){
 const bytes=new TextEncoder().encode(str);let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(binary);
}
export function saveLogoEmission(token,item,scope,domain,emission){
 const validated=parseEmission(emission);
 return updateLogoFile(token,item,scope,data=>setLogoEmission(data,item,scope,domain,validated),'Update logo emission');
}
export function saveLogoMapping(token,item,scope,domain,display=null){
 if(domain!==null&&!validLogoDomain(domain))throw Error('ドメインが不正です');
 return updateLogoFile(token,item,scope,data=>setLogoMapping(data,item,scope,domain,display),'Update logo mapping');
}
async function updateLogoFile(token,item,scope,mutate,message){
 const key=logoMappingKey(item,scope);
 if(!key)throw Error('設定対象が不正です');
 if(!token?.trim())throw Error('GitHub PATが必要です');
 const url=REPO_API+'/contents/'+FILE,headers={
  Accept:'application/vnd.github+json',Authorization:'Bearer '+token.trim(),
  'Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'
 };
 // Always read the current main file before updating; GitHub verifies sha for conflicts.
 const current=await fetch(url+'?ref=main',{headers,cache:'no-store'});
 if(!current.ok)throw Error('GitHubの設定読み取りに失敗 HTTP '+current.status);
 const raw=await current.json();
 if(typeof raw.content!=='string'||typeof raw.sha!=='string')throw Error('GitHubファイル形式が不正です');
 const bytes=Uint8Array.from(atob(raw.content.replace(/\s/g,'')),ch=>ch.charCodeAt(0));
 const data=parseLogoMappings(JSON.parse(new TextDecoder().decode(bytes)));
 const updated=mutate(data);
 if(JSON.stringify(updated)===JSON.stringify(data))return data;
 const response=await fetch(url,{method:'PUT',headers,body:JSON.stringify({
  message:'common: '+message+' ('+scope+' '+key+')',
  sha:raw.sha,branch:'main',content:encodeBase64Unicode(JSON.stringify(updated,null,2)+'\n')
 })});
 if(!response.ok)throw Error(response.status===409?'GitHub mainが更新されました。再試行してください':response.status===401||response.status===403?'GitHub書き込み権限またはPATを確認してください':'GitHub保存失敗 HTTP '+response.status);
 return updated;
}
