// Large traces stay off the rendering thread. Each response owns its buffers.
const suffix=new URL(import.meta.url).search;
const ready=import('./armplan.mjs'+suffix).then(({createPlanner})=>createPlanner());
self.onmessage=async({data:{token,query}})=>{
  try{
    const engine=await ready;
    const start=performance.now();
    let result;
    try { result=engine.solve(query); }
    catch(e){
      if(query.event) {
        const previous=engine.solve({...query,event:null});
        if(!previous.trajectory || previous.trajectory.finish>=query.event.time)throw e;
        // Moving an endpoint may shorten the original motion past the selected time.
        query.event.time=Math.floor(previous.trajectory.finish*100)/100;
        result=engine.solve(query);
        result.adjusted=true;
      }else throw e;
    }
    result.elapsed=performance.now()-start;
    const buffers=[];
    for(const key of ['trajectory','reference','raw','alternative','rejectedBrake']){
      const path=result[key];
      if(!path || (key==='raw' && query.event)){result[key]=null;continue;}
      const {notice,brake,stopped,resume}=result.report;
      const moments=[notice,brake,stopped,resume,...path.segments.map(x=>x.finish)];
      const trace=engine.trace(path.id,{capsules:true,hz:100,maxSamples:2001,moments});
      path.trace=trace;
      buffers.push(trace.data.buffer);
    }
    self.postMessage({token,result},buffers);
  }catch(err){
    const message=err?.message||'';
    self.postMessage({token,error:/[\u4e00-\u9fa5]/.test(message)?message:'规划模块加载或求解失败。请重试，或恢复默认场景。'});
  }
};
