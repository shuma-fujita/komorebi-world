// MINISTOP: Commons blue; approved device screenshot supplied yellow/red fascia.
// The logo contains no yellow pixels. White separators are structural white.
export default function facadeOptions(){
 return {
  backgroundColor:0xf9da49,
  backgroundSample:'fixed',
  logoVerticalRange:[.08,.92],
  sideBands:[
   {from:.56,to:.68,color:0xffffff},
   {from:.29,to:.56,color:0x003894},
   {from:.18,to:.29,color:0xffffff},
   {from:.07,to:.18,color:0xf23f32},
   {from:0,to:.07,color:0xffffff}
  ]
 };
}
