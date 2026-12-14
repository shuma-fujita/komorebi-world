// Instantaneous diurnal small circles, not a prediction of tomorrow's ephemeris.
// The clock's local inertial north axis and current sightline define each circle.
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function circle(direction,axis){
 const h=dot(direction,axis),radial=direction.map((v,i)=>v-h*axis[i]),tangent=cross(axis,radial);
 const points=[direction];
 for(let i=1;i<288;i++){
  const a=2*Math.PI*i/288,c=Math.cos(a),s=Math.sin(a);
  points.push(axis.map((v,j)=>h*v+c*radial[j]+s*tangent[j]));
 }
 points.push(direction);
 return [points];
}
export function createSolarPathTracks(state){
 const axis=state.basis[1];
 return [
  {color:[1,245/255,210/255],arcs:circle(state.sun.direction,axis)},
  {color:[191/255,214/255,1],arcs:circle(state.moon.direction,axis)}
 ];
}
