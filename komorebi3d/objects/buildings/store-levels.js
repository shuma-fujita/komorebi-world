import {DEFAULT_STOREY_HEIGHT_M} from '../../maps/building-height.js?v=storey-height-20261206';
import {normalizeDrawingLevel} from '../../maps/osm-level-format.js?v=level-format-v1-20261124';
// One floor-span policy for legacy storefronts and image-backed brands.
// Missing levels may be inferred only from dual-tagging or a known single storey.
function positive(raw){
 if(raw===undefined||raw===null||!/^\d+(?:\.\d+)?$/.test(String(raw).trim()))return null;
 const n=Number(raw);
 return Number.isFinite(n)&&n>0?n:null;
}
export function resolveStorePaint(stores,tags,height,inferredLevels=null){
 if(!stores?.length||!Number.isFinite(height)||height<=0||'min_height' in tags||'building:min_level' in tags)return [];
 const count=positive(tags['building:levels']);
 if(tags['building:levels']!==undefined&&!Number.isSafeInteger(count))return [];
 const inferred=Number.isSafeInteger(inferredLevels)&&inferredLevels>0;
 const hasHeight=positive(tags.height)!==null;
 const knownGeometry=count!==null||hasHeight||inferred;
 const floorHeight=count!==null?height/count:inferred?height/inferredLevels:DEFAULT_STOREY_HEIGHT_M;
 if(!Number.isFinite(floorHeight)||floorHeight<=0)return [];
 const spans=[];
 for(const store of stores){
  // Only absent tags qualify; explicit malformed or underground levels never fall back.
  if(store.level==null){
   if(store.hasOtherFacilities)continue;
   if(store.sameBuilding&&store.facility){
    const floors=count??(inferred?inferredLevels:null);
    if(floors!==null){
     for(let i=0;i<floors;i++)spans.push({bottom:i*floorHeight,top:Math.min(height,(i+1)*floorHeight),brand:store.brand});
    }else if(hasHeight&&height>floorHeight){
     for(let bottom=0;bottom<height-1e-8;bottom+=floorHeight)spans.push({bottom,top:Math.min(height,bottom+floorHeight),brand:store.brand});
    }else spans.push({bottom:0,top:height,brand:store.brand});
   }else if(count===1)spans.push({bottom:0,top:height,brand:store.brand});
   continue;
  }
  if(!knownGeometry)continue;
  const raw=String(normalizeDrawingLevel(store.level)??'').trim();
  if(!/^-?\d+(?:\s*;\s*-?\d+)*$/.test(raw))continue;
  const levels=[...new Set(raw.split(';').map(Number))];
  if(levels.some(n=>!Number.isSafeInteger(n)||n>=0&&((count!==null&&n>=count)||n*floorHeight>=height-1e-8)))continue;
  for(const level of levels){
   if(level<0)continue;
   const bottom=level*floorHeight,top=Math.min(height,(level+1)*floorHeight);
   if(top>bottom)spans.push({bottom,top,brand:store.brand});
  }
 }
 spans.sort((a,b)=>a.bottom-b.bottom||a.top-b.top);
 // Conflicting brand claims cannot determine which storefront owns a floor.
 const ambiguous=new Set();
 for(let i=0;i<spans.length;i++)
  for(let j=i+1;j<spans.length&&spans[j].bottom<spans[i].top-1e-8;j++)
   if(spans[i].brand.id!==spans[j].brand.id){ambiguous.add(spans[i]);ambiguous.add(spans[j]);}
 const unique=[];
 for(const span of spans){
  if(ambiguous.has(span))continue;
  const last=unique.at(-1);
  if(last&&last.brand.id===span.brand.id&&span.bottom<last.top-1e-8)last.top=Math.max(last.top,span.top);
  else unique.push({...span});
 }
 return unique;
}
export function resolveImageBrandPaint(stores,tags,height,inferredLevels=null,brandId){
 return resolveStorePaint((stores||[]).filter(s=>s.brand?.id===brandId),tags,height,inferredLevels);
}

// Explicit roof-anchored sign placement is independent of the tenant's tagged
// floor, but never appropriates a different known tenant's floor or an ambiguous
// multi-tenant building. The existing wall selector remains authoritative.
export function resolveTopLogoPlacement(stores,tags,height,inferredLevels,brandId,placement){
 if(!placement||placement.anchor!=='top'||!['upper','fourDirections'].includes(placement.walls)||
    !Number.isSafeInteger(placement.floors)||placement.floors<1||
    !Number.isFinite(height)||height<=0||'min_height' in tags||'building:min_level' in tags)return [];
 const owners=(stores||[]).filter(s=>s.brand?.id===brandId);
 if(!owners.length)return [];
 const count=positive(tags['building:levels']);
 if(tags['building:levels']!==undefined&&!Number.isSafeInteger(count))return [];
 const inferred=Number.isSafeInteger(inferredLevels)&&inferredLevels>0?inferredLevels:null;
 const floors=count??inferred??Math.max(1,Math.ceil(height/DEFAULT_STOREY_HEIGHT_M-1e-8));
 const floorHeight=count!==null||inferred!==null?height/floors:DEFAULT_STOREY_HEIGHT_M;
 const bottom=Math.max(0,(floors-Math.min(floors,placement.floors))*floorHeight);
 const other=(stores||[]).filter(s=>s.brand?.id!==brandId);
 // Multiple facilities with no reliable level cannot be safely reassigned.
 if(other.some(s=>s.level==null)||owners.some(s=>s.hasOtherFacilities)&&!other.length)return [];
 for(const store of other){
  const spans=resolveStorePaint([store],tags,height,inferredLevels);
  if(!spans.length||spans.some(s=>s.bottom<height-1e-8&&s.top>bottom+1e-8))return [];
 }
 return bottom<height?[{bottom,top:height,brand:owners[0].brand}]:[];
}
