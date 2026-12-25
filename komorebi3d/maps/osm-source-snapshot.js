// Immutable Geofabrik source snapshot, captured before local OSM overlays.
// Never derive production write metadata from an already edited map element.
export function captureOsmSourceElements(map){
 if(!Array.isArray(map?.elements))throw Error('地図データが不正です。');
 const originals=new Map();
 for(const element of map.elements){
  if(!['node','way','relation'].includes(element.type))continue;
  const source={type:element.type,id:element.id,version:element.version,
   visible:element.visible,tags:{...(element.tags||{})}};
  if(element.type==='node'){source.lat=element.lat;source.lon=element.lon;}
  if(element.type==='way')source.nodes=Array.isArray(element.nodes)?[...element.nodes]:null;
  if(element.type==='relation')source.members=Array.isArray(element.members)?
   element.members.map(m=>({type:m.type,ref:m.ref,role:m.role})):null;
  originals.set(element.type+'/'+element.id,Object.freeze({
   ...source,tags:Object.freeze(source.tags),
   ...(Array.isArray(source.nodes)?{nodes:Object.freeze(source.nodes)}:{}),
   ...(Array.isArray(source.members)?{members:Object.freeze(source.members.map(m=>Object.freeze(m)))}:{})
  }));
 }
 Object.defineProperty(map,'osmSourceElements',{value:originals,configurable:true});
 return originals.size;
}
export function getOsmSourceElement(map,type,id){
 const source=map?.osmSourceElements?.get(type+'/'+id);
 if(!source)return null;
 return {...source,tags:{...source.tags},
  ...(Array.isArray(source.nodes)?{nodes:[...source.nodes]}:{}),
  ...(Array.isArray(source.members)?{members:source.members.map(m=>({...m}))}:{})};
}
