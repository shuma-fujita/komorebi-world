// Shared Matsudo building height policy. OSM height overrides estimated floors.
export const DEFAULT_STOREY_HEIGHT_M=4;
export const MAX_ESTIMATED_BUILDING_HEIGHT_M=180;
export function estimateBuildingHeight(levels){
 return Number.isFinite(levels)&&levels>0
  ?Math.min(MAX_ESTIMATED_BUILDING_HEIGHT_M,levels*DEFAULT_STOREY_HEIGHT_M)
  :DEFAULT_STOREY_HEIGHT_M;
}
export function validBuildingHeight(height){
 return Number.isFinite(height)&&height>=2&&height<=MAX_ESTIMATED_BUILDING_HEIGHT_M;
}
