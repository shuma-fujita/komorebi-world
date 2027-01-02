import assert from 'node:assert/strict';
import {paintConvenienceGlazing,paintConvenienceFasciaDividers,fasciaJointColor,STOREFRONT_GLASS_COLOR} from '../komorebi3d/objects/buildings/facade-glazing.js';

const ALUMINIUM=0xb9c0c4,STAINLESS=0xc8cdd0,SENSOR=0x2a2d30;
const RETIRED=[0x273b47,0x8c9497,0x304957,0xb7d0db,0xbcd3dd,0xc3c9cb];
const eps=1e-7;
function collect(paint,options){
 const rects=[];
 paint((u0,u1,y0,y1,color,offset=0)=>rects.push({u0,u1,y0,y1,color,offset}),options);
 return rects;
}

// A 12m entrance wall with a 3m glazed storey below the fascia.
const front=collect(paintConvenienceGlazing,{length:12,bottom:0,top:3,side:'front'});
assert.ok(front.length>0);
for(const r of front){
 assert.ok(r.u0>=-eps&&r.u1<=12+eps,'joinery stays inside the wall');
 assert.ok(r.y0>=-eps&&r.y1<=3+eps,'joinery never enters the fascia');
 assert.ok(!RETIRED.includes(r.color),'retired flat colors are gone');
}
assert.ok(front.some(r=>r.color===STOREFRONT_GLASS_COLOR),'glass uses the storefront material');

// No transom: no horizontal aluminium member crosses the door between its rails.
const door={start:4,end:8,mid:6};
const transoms=front.filter(r=>r.color===ALUMINIUM&&r.u0<door.mid&&r.u1>door.mid&&r.y0>.2&&r.y1<2.8);
assert.equal(transoms.length,0,'automatic door has no transom');

// Inside the door only the meeting stile stands: no stiles beside the leaves.
const doorVerticals=front.filter(r=>r.color===ALUMINIUM&&r.u0>door.start+.1&&r.u1<door.end-.1&&r.y1-r.y0>1);
assert.equal(doorVerticals.length,1);
assert.ok(Math.abs((doorVerticals[0].u0+doorVerticals[0].u1)/2-door.mid)<eps,'single meeting stile in the middle');

// Floor guide and sensor belong to the entrance only.
assert.ok(front.some(r=>r.color===STAINLESS&&Math.abs(r.u0-door.start)<eps&&Math.abs(r.u1-door.end)<eps));
assert.equal(front.filter(r=>r.color===SENSOR).length,1);

// Mullions keep the 2m rhythm on fixed windows.
for(const x of [2,10])
 assert.ok(front.some(r=>r.color===ALUMINIUM&&Math.abs((r.u0+r.u1)/2-x)<eps&&r.y1-r.y0>2),'mullion at '+x+'m');

// Side walls and walls narrower than the door get fixed windows only.
for(const options of [{length:12,top:3,side:'side'},{length:3.5,top:3,side:'front'}]){
 const rects=collect(paintConvenienceGlazing,options);
 assert.ok(rects.length>0);
 assert.ok(!rects.some(r=>r.color===STAINLESS||r.color===SENSOR),'no door on '+JSON.stringify(options));
}

// Fascia joints: thin seams at the panel boundaries, darker than each band.
const bands=[{bottom:3,top:3.086,color:0x1d6f8c},{bottom:3.757,top:4,color:0x1d6f8c}];
const joints=collect(paintConvenienceFasciaDividers,{length:12,bottom:3,top:4,entrance:true,bands,baseColor:0xffffff});
const centers=[...new Set(joints.map(r=>Math.round((r.u0+r.u1)/2*1000)/1000))].sort((a,b)=>a-b);
assert.deepEqual(centers,[2,4,8,10]);
for(const r of joints){
 assert.ok(r.u1-r.u0<.02,'joint is a hairline, not a strip');
 const mid=(r.y0+r.y1)/2;
 const under=bands.find(b=>mid>=b.bottom&&mid<b.top)?.color??0xffffff;
 assert.equal(r.color,fasciaJointColor(under));
 assert.ok((r.color&255)<(under&255)||under===0,'joint is darker than '+under.toString(16));
}
// Without color information a neutral joint is still drawn.
const plain=collect(paintConvenienceFasciaDividers,{length:12,bottom:3,top:4,entrance:true});
assert.equal(plain.length,4);

console.log('facade glazing: ok');
