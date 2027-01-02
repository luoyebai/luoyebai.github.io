// Two independent controllers, one clock and one stream of requested centres.
// Solve at a 10 ms simulation step. Never queue wall time while a tab is hidden.
const suffix=new URL(import.meta.url).search;
let modules,controllers,tick=0,demo=false;
async function open(query) {
  modules??=await import('./armplan.mjs'+suffix).then(m=>Promise.all([m.createPlanner(),m.createPlanner()]));
  const launch=q=>modules.map(m=>m.shuttle(q));
  try{return launch(query);}
  catch {
    // A saved target can cover A. Start the physical board outside the
    // cell and request the saved position through the same guarded sweep.
    return launch({...query,obstacles:query.obstacles.map((o,i)=>({...o,center:[1.1,i*.3-.25,o.center[2]]}))});
  }
}
const speed=f=>Math.hypot(...f.row.subarray(26,32));
self.onmessage=async({data})=>{
  try {
    if(data.query){
      controllers=await open(data.query);
      tick=0;
    }
    demo=data.demo && tick<315;
    const samples=[];
    let primary,reference,future,command;
    const n=data.steps;
    if(!Number.isInteger(n)||n<0||n>7||(!data.query&&n===0))throw Error('step');
    const start=performance.now();
    for(let i=0;i<Math.max(1,n);i++){
      command=data.targets;
      if(demo)command=[[tick>=35&&tick<290?.55:.86,0,.18]];
      const dt=n?.01:0,opts={obstacleSpeed:data.rail/100};
      primary=controllers[0].advance(dt,command,opts);
      reference=controllers[1].advance(dt,command,{...opts,stopFirst:true});
      if(primary.future)future=primary.future;
      if(n)tick++;
      if(tick>=315)demo=false;
      const f=primary,g=reference;
      samples.push([f.row[0],speed(f),speed(g),f.row[4]*1000,g.row[4]*1000,
        f.arrivals,g.arrivals,f.redirects,f.brakes,g.brakes,+f.limited,+g.limited,f.joinSpeed,
        ...command.flatMap(p=>p.slice(0,2)),...f.positions.flatMap(p=>p.slice(0,2)),
        ...g.positions.flatMap(p=>p.slice(0,2)),...f.row.subarray(20,32),...g.row.subarray(20,32)]);
    }
    primary.future=future||null;
    const buffers=[primary.row.buffer];
    if(future)buffers.push(future.buffer);
    self.postMessage({primary,samples,demo,command,elapsed:performance.now()-start},buffers);
  } catch {
    self.postMessage({error:'实时工位启动或运行失败。请重试，或重置工位和端点。'});
  }
};
