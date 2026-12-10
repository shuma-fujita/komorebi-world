// One synchronous image operation per paint opportunity across both renderers.
// Network requests and decoding are not queued. Cancellation releases pending work.
export function createLogoWorkQueue(schedule){
 const pending=[];let scheduled=false;
 function request(){
  if(scheduled||!pending.length)return;
  scheduled=true;schedule(run);
 }
 function run(){
  scheduled=false;
  const job=pending.shift();
  if(!job)return;
  try{job.resolve(job.work());}catch(error){job.reject(error);}
  request();
 }
 return {
  enqueue(owner,work){
   return new Promise((resolve,reject)=>{
    pending.push({owner,work,resolve,reject});request();
   });
  },
  cancel(owner){
   for(let index=pending.length-1;index>=0;index--){
    if(pending[index].owner!==owner)continue;
    const [job]=pending.splice(index,1);
    job.reject(Error('Logo work cancelled'));
   }
  }
 };
}
