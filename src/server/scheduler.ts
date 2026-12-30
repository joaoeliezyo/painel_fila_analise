// The first automatic collection happens after one interval. Busy ticks are skipped.
export function scheduleCollection(minutes:number|null, collect:()=>void, busy:()=>boolean, report:(error:unknown)=>void=console.error):()=>void {
  if(minutes===null)return ()=>{};
  const timer=setInterval(()=>{
    try{if(!busy())collect();}catch(error){report(error);}
  },minutes*60000);
  timer.unref();
  return ()=>clearInterval(timer);
}
