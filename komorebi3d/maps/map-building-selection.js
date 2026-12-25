import {pickBuildingAtScreen} from './map-focus.js';
import {buildingTenantDirectory} from '../objects/buildings/store-matching.js?v=way-owner-20261219';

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
 const shops=world.sourceMap?.elements&&world.coordinates?.xy?buildingTenantDirectory(world.sourceMap.elements,world.coordinates.xy,Math.max(1000,...(building.bounds||[]).map(Math.abs))+30,building.osmId):[];
 return {key,building,label,shops,hitPoint:hit.hitPoint,complete:Boolean(world.ready)};
}
