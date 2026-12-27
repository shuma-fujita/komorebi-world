// Drawing-only normalization. Never mutate the original OSM tag.
export function normalizeDrawingLevel(raw){
 if(raw===undefined||raw===null)return raw;
 const value=String(raw).trim();
 return /^[+-]?\d+(?:\s*;\s*[+-]?\d+)*\s*(?:;\s*)+$/.test(value)?value.replace(/(?:;\s*)+$/,'').trim():value;
}
export function hasTrailingLevelSeparator(raw){
 return raw!==undefined&&raw!==null&&/;\s*$/.test(String(raw));
}

// OSM membership tokens: preserve the tag, parse only at the point of use.
// Empty tokens are ignored for editor display only; strict geometry rejects them.
export function splitLevel(level){return String(level??'').split(';').map(value=>value.trim()).filter(Boolean);}
export function parseIntegerLevel(level,{unsigned=false}={}){
 if(level==null)return null;
 const value=normalizeDrawingLevel(level);
 const tokens=value.split(';').map(token=>token.trim());
 const pattern=unsigned?/^\d+$/:/^-?\d+$/;
 if(!tokens.length||tokens.some(token=>!pattern.test(token)))return null;
 const numbers=tokens.map(Number);
 return numbers.every(Number.isSafeInteger)?[...new Set(numbers)]:null;
}

// Directory order uses the first recorded integer floor, as before.
// Reject malformed membership rather than accepting a numeric prefix.
export function compareTenantLevel(a,b){
 const x=parseIntegerLevel(a.tags?.level)?.[0],y=parseIntegerLevel(b.tags?.level)?.[0];
 if(x!==undefined&&y!==undefined&&x!==y)return y-x;
 if((x!==undefined)!==(y!==undefined))return x!==undefined?-1:1;
 return a.name.localeCompare(b.name,'ja');
}
