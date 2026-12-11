// Immutable shared observed diffuse sky. No runtime request to the catalog provider.
import metadata from './celestial-data/gaia-dr3/metadata.json' with {type:'json'};
let pending=null;
export function loadDiffuseSky(){
 if(!pending)pending=(async()=>{
  const response=await fetch(new URL('./celestial-data/gaia-dr3/gaia-dr3-g-diffuse.u16',import.meta.url));
  if(!response.ok)throw Error('Diffuse sky HTTP '+response.status);
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==metadata.width*metadata.height*2)throw Error('Invalid diffuse sky size');
  const view=new DataView(bytes),samples=new Uint16Array(metadata.width*metadata.height);
  // Display exposure only: retain observed relative brightness, no absolute visual calibration.
  const exposure=.08;
  for(let i=0;i<samples.length;i++)samples[i]=Math.round(view.getUint16(i*2,true)*exposure);
  return Object.freeze({width:metadata.width,height:metadata.height,samples});
 })().catch(error=>{pending=null;throw error;});
 return pending;
}
