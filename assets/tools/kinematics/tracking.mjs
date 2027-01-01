import {arm,trajectory} from './model.js';

// Both branches start at A with zero velocity. The actual reading is taken
// after IK, so an unreachable waypoint cannot disappear from the error.
const distance = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const ik = ([x,y,z]) => arm({x,y,z,elbow:-1});
export function keyFor(values) {
  return [values.period,values.accel,...'abc'.split('').flatMap(k=>
    ['x','y','z'].map(axis=>values[k+axis]))].join('/');
}
export function compareTracks(mod,values) {
  const steps = Math.round(values.period*50);
  if (steps<1 || steps>500) throw new Error('轨迹时长超出范围');
  const inputs = Array.from({length:steps+1},(_,i)=>trajectory({...values,phase:i*100/steps}).target);
  mod.HEAPF64.set(inputs.flat(),mod._route_buffer()/8);
  return [0,1].map(preview=>{
    const iterations = mod._track_route(steps,preview,values.accel);
    if (iterations < 0) throw new Error('TinyMPC 求解未完成 (' + iterations + ')');
    const ptr = mod._trace_buffer()/8;
    const positions = mod.HEAPF64.slice(ptr,ptr+3*(steps+1));
    let sum = 0, peak = 0;
    const tips = inputs.map((target,i)=>{
      const {tip} = ik(positions.subarray(3*i,3*i+3));
      const e = distance(tip,target);
      sum += e*e;
      peak = Math.max(peak,e);
      return tip;
    });
    const trail = Array.from({length:101},(_,i)=>tips[Math.round(i*steps/100)]);
    return {positions,steps,rms:Math.sqrt(sum/inputs.length),peak,iterations,trail};
  });
}
export function trackedState(values,track) {
  const plan = trajectory(values);
  if (!track) return plan;
  const {positions:p,steps,trail} = track;
  const index = values.phase*steps/100;
  const j = Math.min(Math.floor(index),steps-1);
  const t = index-j;
  const pose = ik([0,1,2].map(k=>p[3*j+k]*(1-t)+p[3*j+k+3]*t));
  return {...plan, ...pose, target:plan.target, reachable:plan.reachable,
    residual:distance(pose.tip,plan.target),trail};
}
