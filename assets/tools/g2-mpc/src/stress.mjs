// Deterministic slider coverage. A stopped trajectory must not contribute a score.
// A converged numerical solution may still miss the task-space target.
import assert from 'node:assert/strict';
import {engine} from '../runner.mjs';

const sim=await engine();
let seed=607132;
const integer=(lo,hi)=>{
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  return lo+Math.floor(seed/2**32*(hi-lo+1));
};
const tests=[
  {dx:0,dy:0,dz:0,yaw:0,seconds:4},
  {dx:.85,dy:.18,dz:-.30,yaw:15,seconds:3,cost:4,look:0,lag:2},
  {dx:.85,dy:-.18,dz:.15,yaw:-15,seconds:3,cost:.5,look:12,lag:2},
  {dx:0,dy:-.18,dz:.15,yaw:15,seconds:8,cost:4,look:12,lag:1}
];
for(let i=0;i<20;i++)tests.push({
  dx:integer(0,85)/100,dy:integer(-18,18)/100,dz:integer(-30,15)/100,
  yaw:integer(-15,15),seconds:integer(6,16)/2,cost:integer(1,8)/2,look:integer(0,1)*12,lag:integer(1,2)
});

function check(trajectory,task){
  const {frames,summary:r}=trajectory;
  assert.equal(frames.length,Math.round(50*(task.seconds+1))+1);
  assert.ok(r.peak_cmd_rate_fraction<=1.00001 && r.peak_cmd_accel_fraction<=1.00001);
  assert.ok(r.min_joint_margin_rad>0);
  if(task===tests[0])assert.ok(r.peak_hand_mm<1e-5);
}
let count=0,stopped=0,extra=0,peak=0,qpRuns=0;
for(const [i,c] of tests.entries()){
  for(const mode of ['arms','upper','mobile']){
    let first;
    try {
      first=sim.run(mode,c);
    } catch(error){
      if(!error.message.includes('最大迭代数 400。')) throw error;
      ++stopped;
      console.log('Stopped',i,mode,JSON.stringify(c),error.message);
    }
    if(first)check(first,c);
    const longer=sim.run(mode,{...c,budget:4000});
    check(longer,c);
    const qp=sim.run(mode,{...c,method:'qp'});
    check(qp,c);
    assert.deepEqual(qp.frames.map(f=>f.ref),longer.frames.map(f=>f.ref));
    assert.equal(qp.summary.projected_axis_samples,0);
    assert.ok(qp.summary.max_qp_kkt<1e-8);
    ++qpRuns;
    if(first){
      assert.ok(Math.abs(first.summary.motion_rms_mm-longer.summary.motion_rms_mm)<1e-6);
    }else{
      ++extra;
      console.log('Extended',i,mode,'peak iterations',longer.summary.max_iterations);
    }
    peak=Math.max(peak,longer.summary.max_iterations);
    ++count;
  }
}
assert.equal(count,72);
assert.equal(qpRuns,72);
console.log("QP completions",qpRuns);
assert.equal(stopped,extra);
console.log('Default completions',count-stopped,'/',count,'extended',count,'/',count,'peak iterations',peak);
