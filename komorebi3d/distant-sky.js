// Observed stars remain fixed in the inertial equatorial frame.
import {createObservedStarField} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@1f10ada8424b24eaf3e04b5d5b57396797e9be04/engine/universe/celestial/observed-stars.js';
import catalog from './celestial-data/hyg-v41-mag6.json' with {type:'json'};
import {createLocalFrame,worldVectorToLocal} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/world/coordinates/local-frame.js';
import {OBSERVER_LATITUDE} from './celestial.js';
const rad=Math.PI/180;
export const STAR_FIELD=createObservedStarField(catalog.stars.map(([id,ra,dec,magnitude,colorIndex])=>({id,raRadians:ra*rad,decRadians:dec*rad,magnitude,colorIndex})));
// Inertial basis expressed in the legacy east/up/south render frame.
// Positive terrestrial rotation makes fixed celestial sources move westward.
export function distantSourceBasis(angle,latitude=OBSERVER_LATITUDE){
 const lat=latitude*Math.PI/180,s=Math.sin(lat),c=Math.cos(lat),h=Math.sin(angle),k=Math.cos(angle);
 const frame=createLocalFrame({origin:{x:0,y:0,z:0},east:{x:-h,y:0,z:-k},up:{x:c*k,y:s,z:-c*h},south:{x:s*k,y:-c,z:-s*h}});
 return [{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}].map(axis=>{
  const v=worldVectorToLocal(axis,frame);return [v.x,v.y,v.z];
 });
}
