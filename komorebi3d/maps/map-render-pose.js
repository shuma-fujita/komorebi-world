// Convert local chart poses to the shared render frame. Static map meshes are
// already in that frame and must not be transformed a second time.
import {rotateObjectVector,placeObjectPoint} from './object-placement.js';
export function mapObjectRenderPose(coordinates,item){
 if(!coordinates?.curved)return item;
 const [x,height,z]=item.position;
 const pose=coordinates.poseAt(coordinates.positionAt(x,z,height));
 const a=item.yaw??0,c=Math.cos(a),s=Math.sin(a);
 const rotation=item.rotation??[c,0,-s,0,1,0,s,0,c];
 const axis=v=>[v.x,v.y,v.z],basis={east:axis(pose.east),up:axis(pose.up),south:axis(pose.south)};
 return {...item,position:axis(pose.origin),rotation:[...rotateObjectVector(basis,rotation.slice(0,3)),...rotateObjectVector(basis,rotation.slice(3,6)),...rotateObjectVector(basis,rotation.slice(6,9))]};
}
export function mapCameraRenderPose(coordinates,camera,x,z){
 if(!coordinates?.curved)return camera;
 const pose=coordinates.surfacePose(x,z);
 return {...camera,eye:placeObjectPoint(pose,camera.eye),target:placeObjectPoint(pose,camera.target),up:rotateObjectVector(pose,camera.up??[0,1,0])};
}
