// Development-only celestial sky guides. Renderer draws inside the sky,
// rather than an SVG over the world. Fixed 5-minute ephemeris samples.
import {celestialAt,OBSERVER_LATITUDE,OBSERVER_LONGITUDE} from './celestial.js';
function buildArcs(direction){
 const arcs=[];let previous=direction(0),arc=previous[1]>0?[previous]:[];
 for(let m=5;m<=1440;m+=5){
  const next=direction(m);
  if((previous[1]>0)!==(next[1]>0)){
   const t=previous[1]/(previous[1]-next[1]);
   const edge=previous.map((v,i)=>v+(next[i]-v)*t);
   if(previous[1]>0){arc.push(edge);arcs.push(arc);arc=[];}
   else arc=[edge];
  }
  if(next[1]>0)arc.push(next);
  previous=next;
 }
 if(arc.length)arcs.push(arc);
 return arcs;
}
export function createSolarPathTracks(latitude=OBSERVER_LATITUDE,longitude=OBSERVER_LONGITUDE){
 const samples=new Map();
 function sample(m){if(!samples.has(m))samples.set(m,celestialAt(m,latitude,longitude));return samples.get(m);}
 return [
 {color:[1,245/255,210/255],arcs:buildArcs(m=>sample(m).sun.direction)},
 {color:[191/255,214/255,1],arcs:buildArcs(m=>sample(m).moon.direction)}
 ];
}
