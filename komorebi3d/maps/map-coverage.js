import {xyzAt} from './xyz-mvt-grid.js';
import {createTileGrid} from './tile-grid.js';

// Publication coverage is independent of decoded tile residency.
export function createMvtCoverage(snapshot){
 if(typeof snapshot?.availability!=='function')throw new TypeError('MVT snapshot required');
 return ({lat,lon})=>{
  let address;
  try{address=xyzAt(lat,lon);}catch(error){if(error instanceof RangeError)return false;throw error;}
  const status=snapshot.availability(address.x,address.y);
  return status==='available'||status==='empty';
 };
}

export function createLegacyCoverage(tile){
 const grid=createTileGrid(tile),half=tile.sizeM/2;
 return point=>{
  const [x,z]=grid.xy(point);
  return Math.abs(x)<=half&&Math.abs(z)<=half;
 };
}

// Keep altitude independent of horizontal publication coverage.
// Try axis-separated movement at the edge to preserve boundary sliding.
export function createCoverageConstraint(coordinates,contains,previous,{minHeight=0,maxHeight=500}={}){
 const allowed=p=>contains(coordinates.osmAt(p.x,p.z));
 return proposed=>{
  const from=previous();
  const height=Math.max(minHeight,Math.min(maxHeight,proposed.height));
  if(allowed(proposed))return {...proposed,height};
  const xOnly={x:proposed.x,z:from.z,height};
  const zOnly={x:from.x,z:proposed.z,height};
  const xOK=allowed(xOnly),zOK=allowed(zOnly);
  if(xOK&&zOK)return Math.abs(proposed.x-from.x)>=Math.abs(proposed.z-from.z)?xOnly:zOnly;
  if(xOK)return xOnly;
  if(zOK)return zOnly;
  return {x:from.x,z:from.z,height};
 };
}
