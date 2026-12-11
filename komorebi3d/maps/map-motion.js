// Canonical body-fixed position, with chart coordinates exposed for existing
// map bounds, controls and minimap. No object type, input or graphics dependency.
export function createMapMotion(coordinates,{x,z,height=0},constrain=p=>p){
 if(!coordinates.curved)throw new TypeError('Map motion requires curved coordinates');
 let position=coordinates.positionAt(x,z,height),chart={x,z,height};
 function reset(p){
  chart={...p};position=coordinates.positionAt(p.x,p.z,p.height);
  return snapshot();
 }
 function snapshot(){return {...chart,position:{...position}};}
 function move({east=0,south=0,up=0}={}){
  if(east===0&&south===0&&up===0)return snapshot();
  const next=coordinates.advance(position,{east,south,up});
  const proposed=coordinates.chartAt(next),limited=constrain({...proposed});
  if(limited.x!==proposed.x||limited.z!==proposed.z||limited.height!==proposed.height){
   return reset(limited);
  }
  position=next;chart=proposed;
  return snapshot();
 }
 return Object.freeze({move,reset,snapshot});
}
