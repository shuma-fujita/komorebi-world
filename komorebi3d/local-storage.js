// Origin-wide storage operations, independent of OSM and UI.
export function listLocalStorage(storage=globalThis.localStorage){
 const keys=[];
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);
  if(key!==null)keys.push(key);
 }
 keys.sort((a,b)=>a.localeCompare(b));
 return keys.map(key=>({key,value:storage.getItem(key)}));
}
export function removeCheckedStorageKey(key,expectedValue,storage=globalThis.localStorage,{remove=key=>storage.removeItem(key)}={}){
 if(typeof key!=='string'||!key)throw Error('削除対象キーがありません。');
 const existing=storage.getItem(key);
 if(existing===null)throw Error('このキーは既に削除されています。');
 if(existing!==expectedValue)throw Error('確認後に保存内容が変更されました。一覧を更新してから再確認してください。');
 remove(key);
 if(storage.getItem(key)!==null)throw Error('削除を確認できませんでした。');
 return {key};
}
