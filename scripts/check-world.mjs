import {readdirSync,readFileSync,existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);}
const files=walk('komorebi3d').filter(p=>p.endsWith('.js'));
for(const file of files){
 const code=readFileSync(file,'utf8');
 const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:code,encoding:'utf8'});
 if(result.status!==0)throw new Error(file+'\n'+result.stderr);
 for(const match of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.{1,2}\/[^'"]+)['"]/g)){
  const target=resolve(dirname(file),match[1].split(/[?#]/)[0]);
  if(!existsSync(target))throw new Error(file+': missing '+match[1]);
 }
}
// World is currently a library; the browser entry is checked when integrated.
for(const entry of ['komorebi3d/world-environment.js','komorebi3d/maps/map-loader.js','komorebi3d/maps/map-builder.js'])if(!existsSync(entry))throw new Error('Missing World module: '+entry);
for(const file of files)if(/(?:^|\/)osm-(?:oauth|production|test|pending|tag-writer)|map-labels|building-editor-preview/.test(file))throw Error('Editor module in World: '+file);
console.log('Checked '+files.length+' JavaScript modules');
