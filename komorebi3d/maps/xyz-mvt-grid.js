// XYZ addresses are independent of the physical WGS84/ECEF world frame.
export const ZOOM=15, EXTENT=16384;
const N=2**ZOOM, MAX_LAT=85.0511287798066;
export function tileKey(x,y){
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=N||y<0||y>=N)throw new RangeError('Invalid XYZ');
 return ZOOM+'/'+x+'/'+y;
}
export function xyzAt(lat,lon){
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>MAX_LAT||lon< -180||lon>=180)throw new RangeError('Outside XYZ coverage');
 const clamp=v=>Math.max(0,Math.min(N-1,Math.floor(v)));
 return {x:clamp((lon+180)/360*N),y:clamp((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*N/2)};
}
export function vertexWgs84(x,y,u,v,extent=EXTENT){
 tileKey(x,y);
 if(!Number.isFinite(u)||!Number.isFinite(v)||!Number.isFinite(extent)||extent<=0)throw new RangeError('Invalid vertex');
 return {lon:(x+u/extent)/N*360-180,lat:Math.atan(Math.sinh(Math.PI*(1-2*(y+v/extent)/N)))*180/Math.PI};
}
export function neighbors(x,y,radius=1){
 tileKey(x,y);
 if(!Number.isInteger(radius)||radius<0||radius>50)throw new RangeError('Invalid radius');
 const result=[];
 for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
  if(y+dy<0||y+dy>=N)continue;
  result.push({x:(x+dx+N)%N,y:y+dy,distance:Math.hypot(dx,dy)});
 }
 return result.sort((a,b)=>a.distance-b.distance);
}
