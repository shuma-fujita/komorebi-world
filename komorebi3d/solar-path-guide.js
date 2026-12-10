// Development-only celestial sky guides. Renderer draws inside the sky,
// rather than an SVG over the world. Fixed 5-minute ephemeris samples.
import {sunDirection,moonDirection} from './celestial.js';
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
export const solarPathTracks=[
 {color:[1,245/255,210/255],arcs:buildArcs(sunDirection)},
 {color:[191/255,214/255,1],arcs:buildArcs(moonDirection)}
];
