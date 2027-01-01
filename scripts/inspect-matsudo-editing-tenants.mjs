import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
const path='komorebi3d/maps/data/editing-z15/editing-binary/15/29118/12891.bin';
const bytes=readFileSync(path);
if(bytes.toString('ascii',0,4)!=='KED1')throw Error('Unexpected editing format');
const end=49+bytes.readUInt32BE(45);
const index=JSON.parse(bytes.toString('utf8',49,end));
const counts=[];
for(const [key,[offset,length]] of Object.entries(index)){
 const bundle=JSON.parse(inflateSync(bytes.subarray(end+offset,end+offset+length)).toString('utf8'));
 counts.push({key,name:bundle.building.tags?.name??bundle.building.tags?.['name:ja']??'',tenants:bundle.tenants.length,dependencies:bundle.dependencies?.length??0});
}
console.log('Central Matsudo KED1 buildings:',counts.length);
console.log('Largest tenant bundles:',JSON.stringify(counts.sort((a,b)=>b.tenants-a.tenants).slice(0,25)));
console.log('Named Atre candidates:',JSON.stringify(counts.filter(x=>/atre|atré|アトレ/i.test(x.name))));
