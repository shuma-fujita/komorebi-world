import {isIgnoredWikidataLogo} from '../objects/buildings/logos/wikidata-logo-ignore.js';
// Runtime-only Wikimedia logo resolver. One request and decoded image per Wikidata entity.
// Fail closed: the caller retains its bundled PNG on network/CORS/metadata errors.
// Report runtime stages without coupling the resolver to a panel or renderer.
export function reportWikidataLogoStage(id,stage,state,detail=''){
 if(typeof window==='undefined')return;
 const event=new CustomEvent('komorebi:wikidata-logo',{detail:{id,stage,state,detail:String(detail).slice(0,180)}});
 window.dispatchEvent(event);
}
// Optional Commons file override per Wikidata entity. Remove an entry to use P154 automatically.
const logoOverrides=Object.freeze({
 Q38076:"McDonald's square 2020.svg",
 Q244457:"Subway 2016 logo.svg",
 Q848773:"Matsuya Foods.svg"
});
const pending=new Map(),results=new Map();
function rankStatement(statement,now){
 if(statement.rank==='deprecated'||statement.mainsnak?.snaktype!=='value')return -1;
 const qualifiers=statement.qualifiers||{};
 const timestamp=snak=>Date.parse(snak?.datavalue?.value?.time?.replace(/^\+/,'')||'');
 const starts=(qualifiers.P580||[]).map(timestamp).filter(Number.isFinite);
 const ends=(qualifiers.P582||[]).map(timestamp).filter(Number.isFinite);
 if(starts.length&&Math.min(...starts)>now)return -1;
 if(ends.length&&Math.max(...ends)<now)return -1;
 return (statement.rank==='preferred'?100:0)+(starts.length?10:0)+(starts.length?Math.max(...starts)/1e14:0);
}
export function selectWikidataLogoFile(entity,now=Date.now()){
 return (entity?.claims?.P154||[]).map((s,i)=>({s,i,score:rankStatement(s,now)}))
  .filter(x=>x.score>=0&&typeof x.s.mainsnak?.datavalue?.value==='string')
  .sort((a,b)=>b.score-a.score||a.i-b.i)[0]?.s.mainsnak.datavalue.value??null;
}
async function json(url){
 const response=await fetch(url,{mode:'cors',credentials:'omit'});
 if(!response.ok)throw Error('Wikimedia HTTP '+response.status);
 return response.json();
}
function loadImage(url){
 return new Promise((resolve,reject)=>{
  const image=new Image();image.crossOrigin='anonymous';image.decoding='async';
  image.onload=()=>image.naturalWidth&&image.naturalHeight?resolve(image):reject(Error('Empty Wikimedia logo'));
  image.onerror=()=>reject(Error('Wikimedia image CORS/load failed'));
  image.src=url;
 });
}
export function loadWikidataLogo(id){
 if(!/^Q[1-9]\d*$/.test(id))return Promise.reject(Error('Invalid Wikidata id'));
 // Enforce the same exclusion at the network boundary, including future callers.
 if(isIgnoredWikidataLogo(id)){
  reportWikidataLogoStage(id,'skip','skipped','ignore登録済み');
  return Promise.reject(Error('Wikidata logo ignored: '+id));
 }
 if(pending.has(id)){
  reportWikidataLogoStage(id,'skip','skipped',results.get(id)==='success'?'取得済み':results.get(id)==='failed'?'取得失敗済み（再通信なし）':'取得中（重複通信なし）');
  return pending.get(id);
 }
 if(!pending.has(id))pending.set(id,(async()=>{
  reportWikidataLogoStage(id,'wikidata','loading');
  const api='https://www.wikidata.org/w/api.php?origin=*&format=json&action=wbgetentities&props=claims&ids='+encodeURIComponent(id);
  const entity=(await json(api)).entities?.[id];
  if(!entity)throw Error('Wikidata entity missing');
  reportWikidataLogoStage(id,'wikidata','success');
  reportWikidataLogoStage(id,'p154','loading');
  const automaticFile=selectWikidataLogoFile(entity);
  const overrideFile=logoOverrides[id];
  if(!automaticFile&&!overrideFile)throw Error('Wikidata P154 missing');
  reportWikidataLogoStage(id,'p154',automaticFile?'success':'failed',automaticFile||'Wikidata P154 missing');
  const candidates=[...(overrideFile?[{filename:overrideFile,mode:'手動指定'}]:[]),
   ...(automaticFile&&automaticFile!==overrideFile?[{filename:automaticFile,mode:'自動選択（P154）'}]:[])];
  let lastError;
  for(const {filename,mode} of candidates){
   reportWikidataLogoStage(id,'commons','loading');
   try{
    const commons='https://commons.wikimedia.org/w/api.php?origin=*&format=json&action=query&prop=imageinfo&iiprop=url&iiurlwidth=512&titles='+encodeURIComponent('File:'+filename);
    const result=await json(commons);
    const pages=Object.values(result.query?.pages||{});
    const page=pages.find(p=>p.imageinfo?.length)||pages[0];
    const info=page?.imageinfo?.[0];
    const url=info?.thumburl||info?.url;
    if(!url){
     const reason=result.error?.info||result.warnings?.query?.['*']||
      (page?.missing!==undefined?'Commons file missing: '+filename:'Commons imageinfo URL missing');
     throw Error(String(reason).slice(0,180));
    }
    let parsed;
    try{parsed=new URL(url);}catch{throw Error('Invalid Commons image URL');}
    if(parsed.protocol!=='https:'||!['upload.wikimedia.org','thumb.wikimedia.org'].includes(parsed.hostname))
     throw Error('Unexpected Commons image host: '+parsed.hostname);
    const image=await loadImage(parsed.href);
    // Keep the exact Commons file identity with the decoded image for file-specific processing.
    image.commonsFilename=filename;
    results.set(id,'success');
    reportWikidataLogoStage(id,'commons','success',image.naturalWidth+'×'+image.naturalHeight);
    return image;
   }catch(error){
    lastError=error;
    reportWikidataLogoStage(id,'commons','failed',error?.message||error);
   }
  }
  throw lastError||Error('Commons logo unavailable');
 })().catch(error=>{
  results.set(id,'failed');
  reportWikidataLogoStage(id,'error','failed',error?.message||error);
  throw error;
 }));
 return pending.get(id);
}
