// Same-origin localStorage inventory for the fifth Komorebi panel.
// No migration, bulk deletion, OSM API calls, or silent key removal.
import {normalizeOsmChangeRecord} from './maps/osm-pending-changes.js?v=osm-base-changes-20261206';
import {listLocalStorage,removeCheckedStorageKey} from './local-storage.js';
const PREFIX='komorebi3d:osm-changes:v3:';
const RE_SHARED=/^(node|way|relation)\/([1-9]\d*|draft\/[a-zA-Z0-9-]+)$/;
const sensitiveKey=key=>/(?:token|oauth|secret|password|passwd|credential|auth|session|bearer|jwt|cookie|api[_:-]?key|private[_:-]?key)/i.test(key);
const sensitiveValue=value=>/(?:access_token|refresh_token|client_secret|authorization|bearer\s+[a-z0-9._~-]|["'](?:token|secret|password|api[_-]?key|session)["']\s*:)/i.test(value);
export function keyDescription(key){
 if(key==='komorebi-builder-test-settings-v1')return 'Builderのテスト操作パネル設定';
 if(key==='komorebi-play-test-settings-v1')return 'Playのテスト操作パネル設定';
 if(key==='komorebi3d-last-world-dev')return '最後に選択したワールド';
 if(key==='komorebi-builder-map-sources-v1')return 'BuilderのA/B地図世代選択';
 if(key==='komorebi3d-render-mode-dev')return '前回選択した描画モード（A / B / 比較）';
 if(key==='komorebi3d-osm-test-links-v1')return '本番OSM要素とテストOSMのコピー先IDの対応';
 if(key.startsWith(PREFIX))return '共通OSM変更（作成・更新／位置・タグ・送信状態）';
 return 'サイト内の保存データ（用途はキー名・内容で確認）';
}
// Use only the saved diff and baseline to display an OSM name; no remote lookup.
// Obsolete full-tag snapshots are deliberately ignored.
export function storedOsmName(key,value){
 if(!key.startsWith(PREFIX)||typeof value!=='string'||sensitiveKey(key)||sensitiveValue(value))return '';
 try{
  const record=JSON.parse(value);
  if(!record||typeof record!=='object'||Array.isArray(record))return '';
  const candidates=[record.changes,record.baseTags];
  for(const tags of candidates){
   if(!tags||typeof tags!=='object'||Array.isArray(tags))continue;
   for(const field of ['name','name:ja']){
    const name=tags[field];
    if(typeof name==='string'&&name.trim())return name.trim();
   }
  }
 }catch{}
 return '';
}
export {listLocalStorage};
export function deleteLocalStorageKey(key,expectedValue,storage=globalThis.localStorage){
 const suffix=typeof key==='string'&&key.startsWith(PREFIX)?key.slice(PREFIX.length):null;
 const match=suffix?.match(RE_SHARED);
 if(suffix!==null){
  const record=normalizeOsmChangeRecord(JSON.parse(expectedValue));
  if(!match||record.type!==match[1]||record.id!==match[2])throw Error('OSM変更の識別子が不正です。');
  if(record.createAttempt||record.osmVersion!==null)throw Error('本番送信済みまたは登録結果の確認が必要な記録は削除できません。');
 }
 // Preserve obsolete records as ordinary inventory; never remove them automatically.
 removeCheckedStorageKey(key,expectedValue,storage);
 return {key,osm:match?{type:match[1],id:match[2]}:null};
}
const text=(doc,tag,value,className)=>{
 const el=doc.createElement(tag);
 if(className)el.className=className;
 el.textContent=value;
 return el;
};
// OSM ID tap presets the search field in both game and mock; never copies or modifies stored data.
export function mountLocalStorageManager(doc=document,{readOnly=false}={}){
 const panel=doc.getElementById('storage-panel');
 if(!panel||panel.dataset.storageMounted==='true')return null;
 panel.dataset.storageMounted='true';
 const filter=panel.querySelector('#storage-filter');
 const clear=panel.querySelector('#storage-filter-clear');
 const refresh=panel.querySelector('#storage-refresh');
 const count=panel.querySelector('#storage-count');
 const entries=panel.querySelector('#storage-entries');
 const feedback=panel.querySelector('#storage-feedback');
 if(!filter||!clear||!refresh||!count||!entries||!feedback)throw Error('localStorage管理パネルの部品が見つかりません。');
 const render=()=>{
  clear.hidden=!filter.value.length;
  entries.replaceChildren();
  let rows;
  try{rows=listLocalStorage();}
  catch(error){
   count.textContent='localStorageを読み取れません。';
   feedback.textContent='⚠ '+String(error.message||error);
   return;
  }
  const q=filter.value.trim().toLocaleLowerCase();
  const visible=rows.filter(item=>item.key.toLocaleLowerCase().includes(q)||storedOsmName(item.key,item.value).toLocaleLowerCase().includes(q));
  count.textContent='保存済み '+rows.length+'件 / 表示 '+visible.length+'件';
  if(!visible.length){
   entries.appendChild(text(doc,'p',rows.length?'一致するキーはありません。':'localStorageにはまだ保存がありません。','storage-entry-empty'));
  }
  for(const item of visible){
   const row=doc.createElement('article');
   row.className='storage-entry';
   row.dataset.key=item.key;
   // Any storage key may be tapped to preset its complete text into search.
   const keyButton=text(doc,'button',item.key,'storage-entry-key');
   keyButton.type='button';
   keyButton.title='タップするとこのキーで検索';
   keyButton.setAttribute('aria-label','保存キーで検索：'+item.key);
   keyButton.style.cssText='display:block;box-sizing:border-box;width:100%;min-height:40px;margin:0;padding:8px 0;border:0;border-radius:0;background:transparent;color:#d7ffe5;font:700 11px/1.5 ui-monospace,SFMono-Regular,monospace;text-align:left;white-space:normal;overflow-wrap:anywhere;touch-action:manipulation;cursor:pointer;';
   keyButton.addEventListener('click',()=>{
    filter.value=item.key;
    feedback.textContent='保存キーを検索欄に設定しました。';
    render();
    filter.scrollIntoView?.({block:'nearest'});
   });
   row.appendChild(keyButton);
   row.appendChild(text(doc,'p',keyDescription(item.key),'storage-entry-about'));
   const meta=text(doc,'p','値 '+(item.value?.length??0).toLocaleString()+'文字','storage-entry-meta');
   const name=storedOsmName(item.key,item.value);
   if(name){
    // Preserve the original meta line: use only its unused right-hand space.
    meta.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;';
    const nameLabel=text(doc,'span',name,'storage-entry-name');
    nameLabel.style.cssText='font:700 12px/1.5 system-ui,-apple-system,sans-serif;color:#d7ffe5;text-align:right;overflow-wrap:anywhere;min-width:0;';
    meta.appendChild(nameLabel);
   }
   row.appendChild(meta);
   const details=doc.createElement('details');
   const toggle=text(doc,'summary','保存内容を確認');
   const pre=text(doc,'pre','');
   details.append(toggle,pre);
   details.addEventListener('toggle',()=>{
    if(!details.open){pre.textContent='';return;}
    try{
     const now=localStorage.getItem(item.key);
     if(now===null)pre.textContent='このキーは削除されています。一覧を更新してください。';
     else if(sensitiveKey(item.key)||sensitiveValue(now))pre.textContent='認証情報を含む可能性があるため値は非表示です。';
     else {
      try{pre.textContent=JSON.stringify(JSON.parse(now),null,2);}
      catch{pre.textContent=now;}
     }
    }catch(error){pre.textContent='読み取りエラー: '+String(error.message||error);}
   });
   row.appendChild(details);
   if(readOnly){
    entries.appendChild(row);
    continue;
   }
   const remove=text(doc,'button','このキーを削除','storage-delete');
   remove.type='button';
   const ask=doc.createElement('div');
   ask.className='storage-confirm';
   ask.hidden=true;
   const prompt=text(doc,'p','以下のキーを削除します。元に戻せません。');
   const keyLine=text(doc,'code',item.key,'storage-entry-key');
   const actions=doc.createElement('div');
   actions.className='storage-confirm-actions';
   const cancel=text(doc,'button','キャンセル');
   cancel.type='button';
   const confirm=text(doc,'button','このキーを削除する','storage-confirm-delete');
   confirm.type='button';
   cancel.addEventListener('click',()=>{ask.hidden=true;remove.hidden=false;});
   remove.addEventListener('click',()=>{ask.hidden=false;remove.hidden=true;feedback.textContent='';});
   confirm.addEventListener('click',()=>{
    try{
     const result=deleteLocalStorageKey(item.key,item.value);
     doc.defaultView?.dispatchEvent(new CustomEvent('komorebi:local-storage-deleted',{detail:result}));
     feedback.textContent='✅ '+item.key+' を削除しました。';
     render();
    }catch(error){
     feedback.textContent='⚠ '+String(error.message||error);
     render();
    }
   });
   actions.append(cancel,confirm);
   ask.append(prompt,keyLine,actions);
   row.append(remove,ask);
   entries.appendChild(row);
  }
 };
 const refreshView=()=>{feedback.textContent='';render();};
 filter.addEventListener('input',()=>{feedback.textContent='';render();});
 clear.addEventListener('click',()=>{
  filter.value='';
  feedback.textContent='';
  render();
  filter.focus();
 });
 refresh.addEventListener('click',refreshView);
 panel.addEventListener('komorebi:panel-shown',render);
 doc.defaultView?.addEventListener('storage',render);
 doc.defaultView?.addEventListener('komorebi:local-storage-mutated',render);
 doc.defaultView?.addEventListener('focus',render);
 doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)render();});
 render();
 return {refresh:render};
}
