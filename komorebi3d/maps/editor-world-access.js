// Shared editing capabilities; consumers receive the running World's module identity.
import {placeObjectPoint} from './object-placement.js';
import {DEFAULT_STOREY_HEIGHT_M,estimateBuildingHeight,validBuildingHeight} from './building-height.js?v=storey-height-20261206';
import {buildMap} from './map-builder.js?v=production-share-3';
import {createMapCoordinates} from './map-coordinates.js?v=wgs84-grid-20261210';
import {refreshRemoteLogoBuilding} from './remote-logo-geometry.js';
import {subscribeLogoRegistryEntries} from './logo-registry-source.js?v=emission-settings-20261208';
import {buildTenantLayout} from '../objects/buildings/tenant-layout.js';
import {collectBuildingTenants} from '../objects/buildings/store-matching.js?v=way-owner-20261219';
export const worldPreview=Object.freeze({placeObjectPoint,DEFAULT_STOREY_HEIGHT_M,estimateBuildingHeight,validBuildingHeight,buildMap,createMapCoordinates,refreshRemoteLogoBuilding,subscribeLogoRegistryEntries,buildTenantLayout});
export function getBuildingOccupants(world,feature){
 if(!world?.sourceMap?.elements||!world.coordinates?.xy||!feature?.bounds||!world.ready)throw Error('地図データ未準備');
 const current=world.mapFeatures.find(f=>f.type==='building'&&f.osmType===feature.osmType&&String(f.osmId)===String(feature.osmId));
 if(!current)throw Error('建物が地図にありません');
 return collectBuildingTenants(world.sourceMap.elements,world.coordinates.xy,Math.max(1000,...current.bounds.map(Math.abs))+30).get(current.osmId)||[];
}
