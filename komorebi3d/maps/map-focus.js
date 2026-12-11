// Camera-center ray against OSM building prisms. Pure geometry, no renderer dependency.
import {unplaceObjectPoint,unplaceObjectVector} from './object-placement.js';
const EPS=1e-7;
function insidePolygon(x,z,points){
 let inside=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[j],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1];
  const cross=(x-a[0])*dz-(z-a[1])*dx;
  if(Math.abs(cross)<EPS&&x>=Math.min(a[0],b[0])-EPS&&x<=Math.max(a[0],b[0])+EPS&&
     z>=Math.min(a[1],b[1])-EPS&&z<=Math.max(a[1],b[1])+EPS)return true;
  if((a[1]>z)!==(b[1]>z)&&x<(dx*(z-a[1])/(b[1]-a[1])+a[0]))inside=!inside;
 }
 return inside;
}
function intersectBuilding(building,eye,dir,maxDistance){
 const points=building.points,h=building.height;
 if(!Array.isArray(points)||points.length<3||!(h>0))return Infinity;
 const [ex,ey,ez]=eye,[dx,dy,dz]=dir;
 let [minX,maxX,minZ,maxZ]=building.bounds||[];
 if(!Number.isFinite(minX)||!Number.isFinite(maxX)||!Number.isFinite(minZ)||!Number.isFinite(maxZ)){
  minX=Infinity;maxX=-Infinity;minZ=Infinity;maxZ=-Infinity;
  for(const [x,z] of points){
   minX=Math.min(minX,x);maxX=Math.max(maxX,x);
   minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  }
 }
 // Cheap three-dimensional bounding-box rejection before polygon-edge tests.
 let lo=0,hi=maxDistance;
 for(const [p,d,min,max] of [[ex,dx,minX,maxX],[ey,dy,0,h],[ez,dz,minZ,maxZ]]){
  if(Math.abs(d)<EPS){if(p<min||p>max)return Infinity;continue;}
  const a=(min-p)/d,b=(max-p)/d;
  lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
  if(lo>hi)return Infinity;
 }
 let nearest=Infinity;
 if(Math.abs(dy)>EPS){
  for(const y of [0,h]){
   const t=(y-ey)/dy;
   if(t>EPS&&t<=maxDistance&&insidePolygon(ex+t*dx,ez+t*dz,points))nearest=Math.min(nearest,t);
  }
 }
 // Wall intersection: ray XZ versus each footprint edge, then check wall height.
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],sx=b[0]-a[0],sz=b[1]-a[1];
  const den=dx*sz-dz*sx;
  if(Math.abs(den)<EPS)continue;
  const px=a[0]-ex,pz=a[1]-ez;
  const t=(px*sz-pz*sx)/den,u=(px*dz-pz*dx)/den;
  if(t<=EPS||t>maxDistance||u< -EPS||u>1+EPS)continue;
  const y=ey+t*dy;
  if(y>=-EPS&&y<=h+EPS)nearest=Math.min(nearest,t);
 }
 return nearest;
}
// Screen tap ray uses the same camera basis and perspective as map-labels.js.
// Pixel x/y are relative to the target canvas; depth and nearest-surface
// resolution are shared with the camera-center picker.
export function pickBuildingAtScreen(buildings,camera,x,y,width,height,{maxDistance=Infinity}={}){
 if(!camera?.eye||!camera?.target||!(width>0&&height>0)||!Number.isFinite(x)||!Number.isFinite(y))return null;
 if(x<0||y<0||x>width||y>height)return null;
 const [ex,ey,ez]=camera.eye,[tx,ty,tz]=camera.target;
 let fx=tx-ex,fy=ty-ey,fz=tz-ez,fl=Math.hypot(fx,fy,fz);
 if(!(fl>EPS))return null;
 fx/=fl;fy/=fl;fz/=fl;
 const [ax,ay,az]=camera.up??[0,1,0];
 let rx=fy*az-fz*ay,ry=fz*ax-fx*az,rz=fx*ay-fy*ax,rl=Math.hypot(rx,ry,rz);
 if(rl<EPS){rx=1;ry=0;rz=0;rl=1;}
 rx/=rl;ry/=rl;rz/=rl;
 const ux=ry*fz-rz*fy,uy=rz*fx-rx*fz,uz=rx*fy-ry*fx;
 const tangent=Math.tan((camera.fovDegrees??45)*Math.PI/360);
 if(!(tangent>0))return null;
 const horizontal=(x-width/2)*2*tangent/height;
 const vertical=(height/2-y)*2*tangent/height;
 const dx=fx+horizontal*rx+vertical*ux;
 const dy=fy+horizontal*ry+vertical*uy;
 const dz=fz+horizontal*rz+vertical*uz;
 const dl=Math.hypot(dx,dy,dz);
 if(!(dl>EPS))return null;
 return pickBuildingAlongRay(buildings,camera.eye,[dx/dl,dy/dl,dz/dl],maxDistance);
}
function pickBuildingAlongRay(buildings,eye,dir,maxDistance){
 let best=null,bestDistance=maxDistance;
 for(const building of buildings){
  if(building.type!=='building'||building.osmId==null)continue;
  // Conservative horizontal rejection before the full prism intersection.
  // Invalid/missing bounds retain the original geometry fallback.
  const localEye=unplaceObjectPoint(building.pose,eye),localDir=unplaceObjectVector(building.pose,dir);
  const bounds=building.bounds;
  if(Number.isFinite(bestDistance)&&bounds&&
     Number.isFinite(bounds[0])&&Number.isFinite(bounds[1])&&
     Number.isFinite(bounds[2])&&Number.isFinite(bounds[3])&&
     bounds[0]<=bounds[1]&&bounds[2]<=bounds[3]){
   const endX=localEye[0]+localDir[0]*bestDistance,endZ=localEye[2]+localDir[2]*bestDistance;
   const pad=EPS*Math.max(1,bestDistance);
   if(bounds[1]<Math.min(localEye[0],endX)-pad||bounds[0]>Math.max(localEye[0],endX)+pad||
      bounds[3]<Math.min(localEye[2],endZ)-pad||bounds[2]>Math.max(localEye[2],endZ)+pad)continue;
  }
  const distance=intersectBuilding(building,localEye,localDir,bestDistance);
  if(distance<bestDistance){best=building;bestDistance=distance;}
 }
 return best?{...best,hitPoint:eye.map((v,i)=>v+bestDistance*dir[i])}:null;
}
export function pickFocusedBuilding(buildings,camera,{maxDistance=200}={}){
 if(!camera?.eye||!camera?.target||!Array.isArray(buildings))return null;
 const eye=camera.eye,delta=camera.target.map((v,i)=>v-eye[i]);
 const length=Math.hypot(...delta);
 if(!(length>EPS))return null;
 const dir=delta.map(v=>v/length);
 return pickBuildingAlongRay(buildings,eye,dir,maxDistance);
}
