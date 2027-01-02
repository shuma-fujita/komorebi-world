// Shared game search input. Search behavior is intentionally not implemented.
export function mountSearchUI(host){
 if(!host)return null;
 const existing=host.querySelector('.game-search');
 if(existing)return existing.querySelector('input');
 const doc=host.ownerDocument;
 const style=doc.createElement('style');
 style.textContent=`
.game-search{position:absolute;top:6px;left:50%;transform:translateX(-50%);z-index:5;display:flex;align-items:center;gap:7px;width:min(280px,80%);height:34px;padding:0 9px;border:1px solid #ffffff40;border-radius:9px;background:rgba(17,35,29,.78);color:#d3ead7;touch-action:auto;opacity:.30;transition:opacity .15s ease}
.game-search svg{width:15px;height:15px;flex:none}
.game-search input{min-width:0;width:100%;height:100%;padding:0;border:0;background:transparent;color:inherit;font:16px system-ui;touch-action:auto;outline:none}
.game-search input::placeholder{color:#b5c5cb}
.game-search:focus-within{opacity:1;border-color:#a5ddd7}
`;
 const label=doc.createElement('label');
 label.className='game-search';
 label.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" aria-label="検索" placeholder="検索" autocomplete="off" spellcheck="false">';
 label.append(style);
 host.append(label);
 return label.querySelector('input');
}
