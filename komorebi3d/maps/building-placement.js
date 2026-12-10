// Legacy building API for external editor callers; math is shared with all map objects.
import {placeObjectGeometry} from './object-placement.js';
export {objectPose as buildingPose,rotateObjectVector as rotateBuildingVector,placeObjectPoint as placeBuildingPoint,unplaceObjectVector as unplaceBuildingVector,unplaceObjectPoint as unplaceBuildingPoint} from './object-placement.js';
export function placeBuildingGeometry(p,mesh,start,faces){
 const attachments=faces.flatMap(face=>[face.positions,face.backgroundPositions,face.roofPositions,face.roofCandidatePositions,face.facadeLine?.positions,...(face.colorBands||[]).map(b=>b.positions)]);
 placeObjectGeometry(p,mesh,start,attachments);
}
