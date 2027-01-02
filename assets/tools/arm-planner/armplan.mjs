// Shared by the browser worker and Node. All units are m, rad and s.
// solve() returns independent copies of the segment coefficients and planning diagnostics.
const identity = [1,0,0,0,1,0,0,0,1];
const zero = [0,0,0];
const statuses=['ok','invalid','start','goal','exhausted','timing','brake','stopped'];
const routes=['direct','detour','wait','timed','unchanged','replanned','none'];
const verdicts=['clear','blocked','unresolved','invalid'];
const profiles=['move','brake','hold'];
const shapes=['box','sphere','capsule'];

function vector(a,n) {
  if (!a || a.length!==n || !Array.from(a).every(Number.isFinite)) throw TypeError('Expected '+n+' finite numbers');
  return a;
}
function flag(x) {
  if (typeof x!=='boolean') throw TypeError('Expected boolean');
  return +x;
}
function pack(req) {
  const {robot, start, goal, obstacles=[], options={}, event, now=0, floor,
    clearance=.02,groundClearance=.005,selfClearance=.003}=req;
  const n=robot?robot.joints.length:6;
  const buf=[2,robot?n:0];
  function pose(p={}) {
    buf.push(...vector(p.p??zero,3), ...vector(p.r??identity,9));
  }
  if (robot) {
    if (n<1 || n>16) throw RangeError('Expected 1–16 joints');
    pose(robot.base); pose(robot.tool);
    for (const j of robot.joints) {
      pose(j.origin);
      buf.push(...vector(j.axis,3),j.lo,j.hi,j.velocity,j.acceleration,flag(j.prismatic??false),j.scale??1);
    }
    buf.push(robot.body.length);
    for (const c of robot.body) buf.push(c.link,...vector(c.a,3),...vector(c.b,3),c.radius,flag(c.testFloor??true));
    const pairs=robot.exclusions??[];
    buf.push(pairs.length);
    for (const pair of pairs) buf.push(...vector(pair,2));
  }
  buf.push(...vector(start,n),...vector(goal,n));
  const {seed=7,iterations=1600,step=.32,refinement=24,speed=1,timeStep=.1,horizon=14,
    allowWait=true,allowDetour=true,broadPhase=true}=options;
  buf.push(seed,iterations,step,refinement,speed,timeStep,horizon,
    flag(allowWait),flag(allowDetour),flag(broadPhase),now,clearance,groundClearance,selfClearance);
  if (floor==null) buf.push(0); else buf.push(1,floor);
  function scene(items) {
    buf.push(items.length);
    for (const o of items) {
      const type=shapes.indexOf(o.type);
      if (type<0) throw TypeError('Expected box, sphere or capsule');
      if (type!==0 && o.rotation!=null) throw TypeError('Only boxes have a rotation. Use end for capsules.');
      buf.push(type,...vector(type===0?o.half:zero,3),type===0?0:o.radius,
        ...vector(type===2?o.end:zero,3),...vector(o.rotation??identity,9));
      const keys=o.keys??[[0,o.center]];
      buf.push(keys.length);
      for (const [time,p] of keys) buf.push(time,...vector(p,3));
    }
  }
  scene(obstacles);
  buf.push(+!!event);
  if (event) {
    buf.push(event.time,event.latency??.10,event.reserve??.15);
    scene(event.obstacles);
  }
  if (buf.length>16384 || !buf.every(Number.isFinite)) throw RangeError('Invalid scene size or number');
  return buf;
}

export const offsets=Object.freeze({
  time:0,tcp:1,gap:4,link:5,object:6,slack:7,selfGap:8,groundGap:9,
  robotPoint:10,worldPoint:13,kind:16,closestLink:17,other:18,profile:19,q:20
});

export async function createPlanner({moduleURL,wasmURL}={}) {
  const local=new URL(import.meta.url);
  const target=new URL(moduleURL??('./armplan-core.mjs'+local.search),local);
  const {default:factory}=await import(target.href);
  const options=target.protocol==='file:' && !wasmURL ? {} : {
    locateFile:name=>new URL(wasmURL??(name+target.search),target).href
  };
  const m=await factory(options);
  const base=m._amp_data()/8;
  const take=n=>m.HEAPF64.slice(base,base+n);
  let paths=[],dof=0,bodies=0,session=0;
  function solve(req) {
    paths=[];session++;
    const data=pack(req);
    m.HEAPF64.set(data,base);
    const count=m._amp_solve(data.length);
    if (!count) throw RangeError('Invalid robot, query, time window or search settings');
    const out=take(count);
    let i=0;
    if (out[i++]!==2) throw Error('Mismatched planner build');
    dof=out[i++];bodies=out[i++];
    const status=statuses[out[i++]],route=routes[out[i++]],eventActive=!!out[i++];
    if (!status || !route) throw Error('Unknown planner status. Check the build version.');
    const report={};
    for (const key of ['iterations','vertices','proposals','states','poses','pairs','culled',
                       'edges','unresolved','viaWait','viaDetour','notice','brake','stopped','resume']) {
      const value=out[i++];
      report[key]=Number.isFinite(value)?value:null;
    }
    report.verdict=verdicts[out[i++]];
    const witness=out[i++];
    report.witness=report.verdict==='blocked'?witness:null;
    paths=[0,1,2,3,4].map(id=>{
      const size=out[i++];
      if (!size) return null;
      const begin=out[i++],finish=out[i++],waiting=out[i++],length=out[i++];
      const segments=Array.from({length:size},(_,j)=>{
        const s=take(m._amp_segment(id,j));
        if (s.length!==4+2*dof) throw Error('Segment length mismatch');
        return {profile:profiles[s[0]],begin:s[1],end:s[2],finish:s[3],
                from:Array.from(s.slice(4,4+dof)),to:Array.from(s.slice(4+dof))};
      });
      return {id,begin,finish,waiting,length,segments};
    });
    if (count!==i) throw Error('Unexpected planner data');
    const [trajectory,reference,raw,alternative,rejectedBrake]=paths;
    return {status,route,eventActive,report,dof,bodies,trajectory,reference,raw,alternative,rejectedBrake};
  }
  function read(id,t,capsules) {
    if (!Number.isInteger(id) || !paths[id] || !Number.isFinite(t) || typeof capsules!=='boolean') throw RangeError('Unknown path or invalid time');
    const n=m._amp_sample(id,t,+capsules);
    if (n!==20+2*dof+(capsules?8*bodies:0)) throw Error('Sample length mismatch');
    return m.HEAPF64.subarray(base,base+n);
  }
  function sample(id,t,capsules=false) {return read(id,t,capsules).slice();}
  function trace(id,{hz=100,capsules=false,maxSamples=3001,moments=[]}={}) {
    if (!Number.isInteger(id) || !paths[id] || !Number.isFinite(hz) || !(hz>0) || !Number.isInteger(maxSamples) || maxSamples<2 || maxSamples>50000)
      throw RangeError('Unknown path or invalid sampling rate');
    const {begin,finish}=paths[id];
    const intervals=Math.min(maxSamples-1,Math.ceil((finish-begin)*hz));
    const stride=20+2*dof+(capsules?8*bodies:0);
    const dt=intervals?(finish-begin)/intervals:0;
    const times=Array.from({length:intervals+1},(_,k)=>k===intervals?finish:begin+dt*k);
    const extra=Array.from(moments).filter(t=>Number.isFinite(t)&&t>begin&&t<finish);
    if(extra.length>5000)throw RangeError('Too many event samples');
    if(extra.length)times.push(...extra);
    const sorted=extra.length?[...new Set(times)].sort((a,b)=>a-b):times;
    const data=new Float64Array(sorted.length*stride);
    for(let k=0;k<sorted.length;k++) data.set(read(id,sorted[k],capsules),k*stride);
    return {data,stride,begin,finish,dt:extra.length?null:dt,count:sorted.length};
  }
  // One mutable session per module instance. Calling solve() or starting
  // another loop invalidates every handle to the previous run.
  function shuttle(req) {
    const key=++session;
    paths=[];
    const data=pack(req);
    m.HEAPF64.set(data,base);
    if (!m._amp_loop(data.length)) throw RangeError('Invalid shuttle configuration or obstructed start');
    const n=req.robot?.joints.length??6, nc=req.robot?.body.length??10;
    const centres=(req.obstacles??[]).map(o=>Array.from(o.keys?.[0][1]??o.center));
    const actions=['continue','depart','redirect','brake','wait','reverse','yield'];
    let version=-1;
    return {advance(dt,targets=centres,{obstacleSpeed=.85,stopFirst=false}={}) {
      if (session!==key) throw Error('Expired shuttle');
      if (!Number.isFinite(dt)||!Number.isFinite(obstacleSpeed)||targets.length!==centres.length)
        throw RangeError('Invalid tick');
      const input=[dt,obstacleSpeed,flag(stopFirst)];
      for (const target of targets)input.push(...vector(target,3));
      m.HEAPF64.set(input,base);
      const size=m._amp_tick(input.length),offset=12+3*centres.length;
      if (size!==offset+20+2*n+8*nc) throw RangeError('Shuttle tick rejected');
      const out=take(size);
      const [target,code,limited,blocked,arrivals,redirects,brakes,revision,guards,
             joinSpeed,finish,legs]=out;
      const positions=centres.map((_,i)=>Array.from(out.subarray(12+3*i,15+3*i)));
      for (let i=0;i<targets.length;i++) centres[i]=Array.from(targets[i]);
      const row=out.subarray(offset);
      let future=null;
      if (version!==revision) {
        future=take(m._amp_future(73));
        version=revision;
      }
      return {target,action:actions[code],limited:!!limited,blocked:!!blocked,arrivals,redirects,brakes,
              revision,guards,joinSpeed,finish,legs,positions,row,future};
    }};
  }
  return {solve,sample,trace,shuttle};
}
