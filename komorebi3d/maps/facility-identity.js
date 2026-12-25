const keys=['shop','amenity','tourism','office','leisure','healthcare'];
export function isFacility(tags){return keys.some(k=>tags?.[k])||Boolean((tags?.brand||tags?.['brand:wikidata'])&&(tags?.name||tags?.['name:ja']));}
export function isRegisteredFacility(element){return isFacility(element.tags)&&(!element.komorebiDraft||/^[1-9]\d*$/.test(String(element.id)));}
export function registeredNodeLabel(element,project,halfSize=1000){
 if(element.type!=='node'||!isRegisteredFacility(element)||!Number.isFinite(element.lat)||!Number.isFinite(element.lon))return null;
 const name=String(element.tags['name:ja']||element.tags.name||'').trim(),[x,z]=project(element);
 return name&&Number.isFinite(x)&&Number.isFinite(z)&&Math.abs(x)<=halfSize&&Math.abs(z)<=halfSize?{kind:'poi',osmType:'node',osmId:element.id,osmVersion:element.version??null,name,tags:{...element.tags},x,z,y:.9}:null;
}
