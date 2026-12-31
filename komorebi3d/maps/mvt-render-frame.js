import {createLocalFrame,localToEcef,ecefToLocal,localVectorToEcef,ecefVectorToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@aeb84fc88f3e60c9c5a0717815ab2dd5e3a3551e/engine/universe/coordinates/wgs84.js';
import {createXyzSurfaceGrid} from './xyz-surface-grid.js';
// The render chart is fixed for the lifetime of a scene. No XYZ metric
// coordinates are used as physical world positions.
export function createMvtRenderFrame(origin){
 const target=createLocalFrame(origin);
 const array=v=>[v.x,v.y,v.z],vector=(a,i=0)=>({x:a[i],y:a[i+1],z:a[i+2]});
 function tileTransform(tile){
  const source=createLocalFrame(createXyzSurfaceGrid(tile).center);
  const offset=array(ecefToLocal(source.origin,target));
  const axes=[source.east,source.up,source.south].map(v=>array(ecefVectorToLocal(v,target)));
  function convert(data,point){
   const out=new Array(data.length);
   for(let i=0;i<data.length;i+=3)for(let j=0;j<3;j++)out[i+j]=axes[0][j]*data[i]+axes[1][j]*data[i+1]+axes[2][j]*data[i+2]+(point?offset[j]:0);
   return out;
  }
  function face(f){
   const result={...f};
   for(const key of ['positions','backgroundPositions','roofPositions','roofCandidatePositions'])if(f[key])result[key]=convert(f[key],true);
   if(f.facadeLine)result.facadeLine={...f.facadeLine,positions:convert(f.facadeLine.positions,true)};
   if(f.colorBands)result.colorBands=f.colorBands.map(b=>({...b,positions:convert(b.positions,true)}));
   return result;
  }
  return {geodeticPoint(p){const q=ecefToLocal(createLocalFrame({latitude:p.lat,longitude:p.lon}).origin,source);return [q.x,q.z]},mesh(m){return {...m,positions:convert(m.positions,true),normals:convert(m.normals,false),colors:m.colors}},face,
   point(p){return array(ecefToLocal(localToEcef(vector(p),source),target))}};
 }
 return {tileTransform,frame:target,geodeticPoint(p){const q=ecefToLocal(createLocalFrame({latitude:p.lat,longitude:p.lon}).origin,target);return [q.x,q.z]}};
}
