// Version the entire worker -> controller chain along with the page. Workers
// do not inherit the document import map.
let simulation;
self.onmessage=async({data:{request,settings}})=>{
  try{
    const sim=simulation ||= await (await import('./runner.mjs'+new URL(import.meta.url).search)).engine();
    const out={mpc:{},qp:{},baseline:{}}, errors=[];
    for(const mode of ['mobile','upper','arms']){
      try {
        const result=sim.compare(mode,settings,(part,method)=>self.postMessage({request,mode,method,part}));
        for(const [key,run] of Object.entries(result.out))out[key][mode]=run;
        errors.push(...result.errors);
      } catch(e){errors.push({mode,message:e.message});}
    }
    self.postMessage({request,out,errors,version:sim.version});
  } catch(e){self.postMessage({request,fatal:e.message});}
};
