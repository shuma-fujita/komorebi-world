import {createObservedStarField} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1f10ada8424b24eaf3e04b5d5b57396797e9be04/engine/universe/celestial/observed-stars.js';
import metadata from './celestial-data/hyg-faint/metadata.json' with {type:'json'};
let pending;
export async function loadFaintStars(count=50000){
 if(![50000,100000,metadata.count].includes(count))throw new RangeError('Invalid benchmark count');
 if(!pending)pending=fetch(new URL('./celestial-data/hyg-faint/stars.bin',import.meta.url)).then(async r=>{
  if(!r.ok)throw Error('Faint stars HTTP '+r.status);
  const b=await r.arrayBuffer();if(b.byteLength!==metadata.count*20)throw Error('Invalid faint catalog size');
  return new DataView(b);
 }).catch(e=>{pending=null;throw e;});
 const v=await pending,rows=[],rad=Math.PI/180;
 for(let i=0;i<count;i++){const p=i*20;rows.push({id:'HYG:'+v.getUint32(p,true),raRadians:v.getFloat32(p+4,true)*rad,decRadians:v.getFloat32(p+8,true)*rad,magnitude:v.getFloat32(p+12,true),colorIndex:v.getFloat32(p+16,true)});}
 return createObservedStarField(rows);
}
