// Identify restaurant POIs and map them to real OSM building footprints.
import {matchStoreBuildings} from '../store-matching.js?v=dual-tag-store-levels-20261206';
import {resolveImageBrandPaint} from '../store-levels.js?v=storey-height-20261206';
import {resolveStorePaint} from '../store-levels.js?v=storey-height-20261206';
import {bamiyan} from './bamiyan.js?v=food-bamiyan-v1-20261122';
import {isomaru} from './isomaru.js?v=isomaru-wide-v1-20261122';
// Other image-logo brands use the category-independent logo pass.
const brands=[bamiyan,isomaru];
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s\u2010-\u2015\u2212\uff0d-]/g,'');
function identifyFood(tags){
 const amenity=tags?.amenity;
 if(!['fast_food','restaurant','pub'].includes(amenity))return null;
 const names=[tags?.['brand:ja'],tags?.brand,tags?.['brand:en'],tags?.['name:ja'],tags?.name,tags?.['name:en']];
 return brands.find(brand=>names.some(v=>{const n=normalize(v);return n&&brand.names.some(alias=>n.startsWith(normalize(alias)));}))||null;
}
export function matchFoodBuildings(elements,project,halfSize){
 return matchStoreBuildings(elements,project,halfSize,identifyFood);
}
// Same strict floor-spanning rules as every storefront.
export function resolveFoodPaint(stores,tags,height,inferredLevels=null){
 // Image-backed brands draw on UV wall faces rather than ordinary food stripes.
 const imageBrands=new Set(['bamiyan','isomaru']);
 return resolveStorePaint(stores?.filter(s=>!imageBrands.has(s.brand?.id)),tags,height,inferredLevels);
}
export function resolveBamiyanPaint(stores,tags,height,inferredLevels=null){
 return resolveImageBrandPaint(stores,tags,height,inferredLevels,'bamiyan');
}
export function resolveIsomaruPaint(stores,tags,height,inferredLevels=null){
 return resolveImageBrandPaint(stores,tags,height,inferredLevels,'isomaru');
}
