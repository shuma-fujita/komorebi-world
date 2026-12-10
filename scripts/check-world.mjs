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
if(!existsSync('komorebi3d/dev.html'))throw new Error('Missing Builder entry');
console.log('Checked '+files.length+' JavaScript modules');
