// Bounded extension of map diagnostics. Synchronous spans only; no new timers or GPU fences.
let current=null;
const now=()=>performance.now(),fmt=n=>n.toFixed(1);
export function startStartupProfile({detailed=false}={}){current={detailed,origin:now(),last:null,first:true,firstDelay:null,initial:null,stats:new Map(),bucket:new Map(),stack:[],gaps:[],maxGap:0,over100:0,finishAt:null};}
export function cancelStartupProfile(){current=null;}
export function finishStartupProfile(){if(current)current.finishAt=now()+5000;}
export function beginStartupSpan(){
 const s=current;if(!s)return null;
 const span={session:s,start:now(),child:0,parent:s.stack[s.stack.length-1]};
 s.stack.push(span);return span;
}
export function endStartupSpan(span,kind,id){
 if(!span)return;
 const s=span.session,start=span.start,parent=span.parent;
 const ms=now()-start,exclusive=Math.max(0,ms-span.child);
  s.stack.pop();if(parent)parent.child+=ms;
  const v=s.stats.get(kind)||{count:0,total:0,max:0,id:'',at:0};
  v.count++;v.total+=ms;
  if(v.count===1||ms>v.max){v.max=ms;v.id=id??'';v.at=start-s.origin;}
  s.stats.set(kind,v);
  const part=s.bucket.get(kind)||{ms:0,count:0};part.ms+=exclusive; s.bucket.set(kind,part);part.count++;
}
export function measureStartup(kind,id,work){
 const span=beginStartupSpan();
 try{return work();}finally{endStartupSpan(span,kind,id);}
}
function breakdown(s,start,end){
 const entries=[...s.bucket].sort((a,b)=>b[1].ms-a[1].ms),known=entries.reduce((sum,e)=>sum+e[1].ms,0);
 return {gap:end-start,start:start-s.origin,end:end-s.origin,entries,unknown:Math.max(0,end-start-known)};
}
export function startupFrame(emit,visible=true){
 const s=current;if(!s)return;
 const t=now();
 if(!visible){s.last=null;s.first=false;s.bucket.clear();return;}
 if(s.first){s.first=false;s.firstDelay=t-s.origin;if(s.firstDelay>100)s.initial=breakdown(s,s.origin,t);}
 if(s.last!==null){
  const gap=t-s.last;s.maxGap=Math.max(s.maxGap,gap);
  if(gap>100){
   s.over100++;s.gaps.push(breakdown(s,s.last,t));
   s.gaps.sort((a,b)=>b.gap-a.gap);if(s.gaps.length>5)s.gaps.pop();
  }
 }
 s.last=t;s.bucket.clear();
 if(s.finishAt!==null&&t>=s.finishAt){
  current=null;
  emit(profileLines(s,'地図終了後5秒まで'));
 }
}
export function startupCheckpoint(emit,label){if(current)emit(profileLines(current,label));}
function profileLines(s,label){
  const lines=['起動計測: 最大フレーム間隔 '+fmt(s.maxGap)+'ms / 100ms超 '+s.over100+'回 / '+label,
   '起動計測: 計測開始→最初のフレーム '+(s.firstDelay===null?'未観測':fmt(s.firstDelay)+'ms')];
  for(const [kind,v] of s.stats){
   if(!s.detailed&&(/^(registry:(arrival|match|levels|lookup:|enqueue:|editor)|logo:swap-)/.test(kind)))continue;
   lines.push('起動計測: '+kind+' / '+v.count+'回 / 合計 '+fmt(v.total)+'ms / 最大 '+fmt(v.max)+'ms / '+v.id+' / 開始 +'+fmt(v.at)+'ms');
  }
  for(const g of [...(s.initial?[s.initial]:[]),...s.gaps]){
   lines.push((g===s.initial?'初回フレーム待ち分析: ':'停止分析: ')+'+'+fmt(g.start)+'〜'+fmt(g.end)+'ms / '+fmt(g.gap)+'ms / 未分類 '+fmt(g.unknown)+'ms');
   lines.push('停止内訳（排他的）: '+g.entries.map(([k,v])=>k+' '+fmt(v.ms)+'ms('+v.count+'回)').join(' / '));
  }
  return lines;
}
