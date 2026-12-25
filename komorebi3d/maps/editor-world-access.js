import {isRegisteredFacility} from './facility-identity.js';
// Shared editing capabilities; consumers receive the running World's module identity.
import {placeObjectPoint} from './object-placement.js';
import {DEFAULT_STOREY_HEIGHT_M,estimateBuildingHeight,validBuildingHeight} from './building-height.js?v=storey-height-20261206';
import {buildMap,getEditorFacadeDecision} from './map-builder.js?v=production-share-3';
import {createMapCoordinates} from './map-coordinates.js?v=wgs84-grid-20261210';
import {refreshRemoteLogoBuilding} from './remote-logo-geometry.js';
import {subscribeLogoRegistryEntries} from './logo-registry-source.js?v=emission-settings-20261208';
import {buildTenantLayout} from '../objects/buildings/tenant-layout.js';
import {collectBuildingTenants} from '../objects/buildings/store-matching.js?v=way-owner-20261219';
export const worldPreview=Object.freeze({placeObjectPoint,DEFAULT_STOREY_HEIGHT_M,estimateBuildingHeight,validBuildingHeight,buildMap,createMapCoordinates,refreshRemoteLogoBuilding,subscribeLogoRegistryEntries,buildTenantLayout});
export function getBuildingOccupants(world,feature){
 const checks={sourceMap:Boolean(world?.sourceMap?.elements),coordinates:typeof world?.coordinates?.xy==='function',building:Array.isArray(feature?.bounds),ready:Boolean(world?.ready)};
 const fail=(message,cause)=>Object.assign(new Error(message),{floorDiagnostic:{operation:'getBuildingOccupants',checks,cause}});
 // Rendering completion is informational; source data and the selected footprint are sufficient.
 const missing=['sourceMap','coordinates','building'].filter(key=>!checks[key]);
 if(missing.length)throw fail('地図データ未準備',missing.map(key=>({sourceMap:'world.sourceMap.elements',coordinates:'world.coordinates.xy',building:'feature.bounds',ready:'world.ready'}[key])+' = unavailable').join(', '));
 const current=world.mapFeatures.find(f=>f.type==='building'&&f.osmType===feature.osmType&&String(f.osmId)===String(feature.osmId));
 if(!current){checks.building=false;throw fail('建物が地図にありません','mapFeatures: building not found');}
 try{return collectBuildingTenants(world.sourceMap.elements.filter(e=>!e.komorebiDraft||isRegisteredFacility(e)),world.coordinates.xy,Math.max(1000,...current.bounds.map(Math.abs))+30).get(current.osmId)||[];}
 catch(error){throw fail('店舗情報取得失敗',String(error?.message||error));}
}

export function getBuildingFacadeDecision(world,feature){return getEditorFacadeDecision(world?.sourceMap,feature);}
