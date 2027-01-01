import {engine} from './runner.mjs';
let simulation;
self.onmessage=async({data:{request,settings}})=>{
  try{
    const sim=simulation ||= await engine();
    const out={};
    const errors=[];
    for(const mode of ['mobile','upper','arms']){
      try {
        out[mode]=sim.run(mode,settings,part=>self.postMessage({request,mode,part}));
      } catch(e){errors.push({mode,message:e.message});}
    }
    self.postMessage({request,out,errors,version:sim.version});
  } catch(e){self.postMessage({request,fatal:e.message});}
};
