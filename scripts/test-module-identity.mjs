import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync('komorebi3d/'+p,'utf8');
const spec=(path,name)=>{const found=[...read(path).matchAll(/from\s*['"]([^'"]+)['"]/g)].map(m=>m[1]).find(s=>s.includes('/'+name+'.js'));assert(found,path+' '+name);return found.split('/').pop();};
const facade=spec('world-view.js','map-facade-textures');
for(const p of ['objects/buildings/brand-facade.js','objects/buildings/logos/osm-adapter.js'])assert.equal(spec(p,'map-facade-textures'),facade,p);
assert.equal(spec('world-view.js','map-builder'),spec('maps/remote-logo-geometry.js','map-builder'));
console.log('Shared facade metadata and map module identity PASS');
