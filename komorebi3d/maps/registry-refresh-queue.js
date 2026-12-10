// Coalesce metadata already available at the next paint opportunity.
// One target per scheduled turn; late arrivals never wait for all network requests.
export function createRegistryRefreshQueue({schedule,targets,refresh,onError=()=>{}}){
 const pending=new Set();let scheduled=false;
 function request(){if(scheduled)return;scheduled=true;schedule(start);}
 function start(){
  const domains=new Set(pending);pending.clear();
  const work=Array.from(targets());
  function step(){
   if(work.length){
    const target=work.shift();
    try{refresh(target,domains);}catch(error){onError(error,target);}
    if(work.length){schedule(step);return;}
   }
   scheduled=false;if(pending.size)request();
  }
  step();
 }
 return {add(domain){pending.add(domain);request();}};
}
