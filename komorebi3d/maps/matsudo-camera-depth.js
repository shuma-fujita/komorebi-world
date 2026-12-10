import {adaptiveNearPlane} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@55aba57bddc55232292b2a928c6769fae85c6e34/engine/graphics/renderer/AdaptiveNearPlane.js';
// Scene policy only. The renderer owns the depth calculation.
export const MATSUDO_NEAR_MIN_M=.1;
export const MATSUDO_NEAR_MAX_M=6;
export const MATSUDO_FAR_M=2200;
export function matsudoCameraNear(pose,flightAltitude,protectedSphere=null){
 return adaptiveNearPlane(pose,{referenceHeight:flightAltitude,minNear:MATSUDO_NEAR_MIN_M,maxNear:MATSUDO_NEAR_MAX_M,baseNear:4,lowHeight:15,highHeight:80,boostStart:250,boostFull:450,far:pose?.far??MATSUDO_FAR_M,protectedSphere});
}
