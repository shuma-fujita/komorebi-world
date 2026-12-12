import {pickBuildingAtScreen} from './map-focus.js';
import {shopsInFocusedBuilding} from './map-occupants.js?v=shared-outside-1m-20261119';

// Read only the selected object's data. The caller retains no map-wide arrays.
// Keep non-enumerable preview inputs: spreading a picked feature would lose them.
export function selectMapBuilding(world,camera,x,y,width,height){
 if(!world||!camera)return null;
 const hit=pickBuildingAtScreen(world.mapFeatures,camera,x,y,width,height,{maxDistance:camera.far??Infinity});
 if(!hit)return null;
 const key=hit.osmType+':'+hit.osmId;
 const building=world.mapFeatures.find(f=>f.type==='building'&&f.osmType+':'+f.osmId===key);
 if(!building)return null;
 const label=world.labels.find(l=>l.kind==='building'&&l.osmType+':'+l.osmId===key)??null;
 const shops=shopsInFocusedBuilding(world.mapFeatures,world.labels,key);
 return {key,building,label,shops,hitPoint:hit.hitPoint,complete:Boolean(world.ready)};
}
