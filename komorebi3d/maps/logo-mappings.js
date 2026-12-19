// Read-only World mapping schema, lookup and public data loading. Editing belongs to Builder.
const EMPTY=()=>({version:3,logos:{},stores:{},tags:{}});
const DOMAIN=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const FILE='komorebi3d/maps/logo-mappings.json';
// Code stays pinned; mutable mapping data always follows World main.
export const logoMappingUrl='https://raw.githubusercontent.com/shuma-fujita/komorebi-world/main/'+FILE;

export function validLogoDomain(domain){
 return typeof domain==='string'&&domain.length<=253&&DOMAIN.test(domain);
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
const isPlain=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const safeKey=key=>typeof key==='string'&&Boolean(key.trim())&&
 !['__proto__','prototype','constructor'].includes(key);
const put=(map,key,value)=>Object.defineProperty(map,key,{value,enumerable:true,writable:true,configurable:true});
const MODES=['brand','name'];
export function displaySettings(record,type,allowLegacy=false){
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
function entryFrom(value,store=false,allowHidden=false){
 if(allowHidden&&isPlain(value)&&value.hidden===true&&Object.keys(value).length===1)return {hidden:true};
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
// Read legacy v1 without dropping mappings, but always return canonical v3.
// In v1 a brand mapping also matched brand-less POIs with the same name.
export function parseLogoMappings(value){
 if(!isPlain(value)||![1,2,3].includes(value.version))
  throw Error('ロゴ設定JSONのversionが不正です');
 const result=EMPTY();
 if(value.version===2||value.version===3){
  if(!isPlain(value.logos)||!isPlain(value.stores))throw Error('ロゴ設定JSONの構造が不正です');
  for(const [key,record] of Object.entries(value.logos)){
   if(!safeKey(key))throw Error('ロゴ設定JSONの登録名が不正です');
   put(result.logos,key,entryFrom(record));
  }
  for(const [key,record] of Object.entries(value.stores)){
   if(!/^(node|way|relation)\/[1-9]\d*$/.test(key))throw Error('ロゴ設定JSONのOSM IDが不正です');
   put(result.stores,key,entryFrom(record,true,true));
  }
  if(value.version===3){
   if(!isPlain(value.tags))throw Error('ロゴ設定JSONのtagsが不正です');
   for(const [key,record] of Object.entries(value.tags)){
    const sep=key.indexOf('='),tag=key.slice(0,sep),val=key.slice(sep+1);
    if(sep<=0||!safeKey(tag)||tag.trim()!==tag||/\s/.test(tag)||!val.trim()||val.trim()!==val)
     throw Error('ロゴ設定JSONのタグ条件が不正です');
    put(result.tags,key,entryFrom(record,true));
   }
  }else if(Object.hasOwn(value,'tags'))throw Error('タグ紐付けにはversion 3が必要です');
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
export function getLogoMapping(data,item,scope){
 const key=logoMappingKey(item,scope);
 if(!key)return '';
 if(scope==='store')return Object.hasOwn(data?.stores??{},key)?(data.stores[key].domain??''):'';
 const entry=Object.hasOwn(data?.logos??{},key)?data.logos[key]:null;
 return entry?.match?.includes(scope)?entry.domain:'';
}
export function isLogoHidden(data,item){
 const key=logoMappingKey(item,'store');
 return Boolean(key&&Object.hasOwn(data?.stores??{},key)&&data.stores[key].hidden===true);
}
export function getLogoEmission(data,item,scope){
 const key=logoMappingKey(item,scope);
 if(!key||!getLogoMapping(data,item,scope))return null;
 const entry=scope==='store'?data.stores[key]:data.logos[key];
 return entry.emission??null;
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
 // Stable priority for multiple tag matches: lexicographically smallest key.
 // Iterate only this POI's tags, not the mapping catalog.
 let best=null;
 for(const [key,value] of Object.entries(item?.tags??{})){
  if(typeof value!=='string'||key.includes('='))continue;
  const match=key+'='+value;
  if(Object.hasOwn(data?.tags??{},match)&&(best===null||match<best))best=match;
 }
 return best===null?null:data.tags[best];
}
// Store override > exact brand > exact name (brand absent) > exact tag.
export function resolveLogoMapping(data,item){
 return resolveLogoMappingEntry(data,item)?.domain??'';
}
export async function loadPublicLogoMappings(){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(logoMappingUrl+'?t='+Date.now(),{cache:'no-store',signal:controller.signal});
  if(!response.ok)throw Error('公開ロゴ設定の取得に失敗 HTTP '+response.status);
  return parseLogoMappings(await response.json());
 }finally{clearTimeout(timeout)}
}
