// Offline adapter only. Input coordinates are the normal map's local metres.
import {buildingEditingOwnership} from '../objects/buildings/store-matching.js';
import {readFileSync} from 'node:fs';

const {elements,halfSize,includeMetadata=false,rootKeys,...input}=JSON.parse(readFileSync(0,'utf8'));
const positions=input.positions;
delete input.positions;
if(!Array.isArray(elements)||!Array.isArray(positions)||positions.length!==elements.length||
   !Number.isFinite(halfSize)||halfSize<=0)throw Error('Invalid ownership input');
const projected=new WeakMap();
function register(point,xy){
 if(!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite))throw Error('Invalid projected point');
 projected.set(point,xy);
}
for(let i=0;i<elements.length;i++){
 const e=elements[i],p=positions[i];
 if(e.type==='node')register(e,p);
 else if(e.type==='way'){
  if(!Array.isArray(e.geometry)||!Array.isArray(p)||p.length!==e.geometry.length)throw Error('Invalid projected way');
  e.geometry.forEach((point,j)=>register(point,p[j]));
 }
 positions[i]=null;
}
positions.length=0;
if(rootKeys!==undefined&&(!Array.isArray(rootKeys)||!rootKeys.every(k=>typeof k==='string'&&/^(way|relation)\/[1-9][0-9]*$/.test(k))))throw Error('Invalid ownership roots');
const groups=buildingEditingOwnership(elements,p=>projected.get(p),halfSize,{includeMetadata,rootKeys:rootKeys===undefined?undefined:new Set(rootKeys)});
process.stdout.write(JSON.stringify(Object.fromEntries(groups)));
