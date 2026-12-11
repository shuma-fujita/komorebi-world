// Small, non-interactive overlay matching the map filename label.
export function createFrameRateIndicator(panel){
 if(!panel)return {setFps(){}};
 const label=panel.ownerDocument.createElement('div');
 label.className='komo-frame-rate-indicator';
 label.setAttribute('aria-label','描画フレームレート');
 label.style.cssText='position:absolute;left:6px;bottom:6px;z-index:1;max-width:calc(100% - 12px);padding:3px 5px;border-radius:4px;background:rgba(7,18,15,.35);color:rgba(247,255,249,.72);font:9px/1.3 ui-monospace,SFMono-Regular,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;user-select:none;';
 panel.appendChild(label);
 let previous;
 const setFps=value=>{
  const next=Number.isFinite(value)&&value>=0?Math.round(value)+' FPS':'-- FPS';
  if(next!==previous){label.textContent=next;previous=next;}
 };
 setFps(null);
 return {setFps};
}
