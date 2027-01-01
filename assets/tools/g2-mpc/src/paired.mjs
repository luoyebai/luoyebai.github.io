// Compare native reproducible metrics with the actual browser engine. The
// timers are intentionally excluded; they depend on the device and runtime.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {engine,DEFAULT_WEIGHTS} from '../runner.mjs';
import {compareText,traceCsv,reading,chartWindow} from '../report.mjs';

const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
const cases=JSON.parse(await read('cases.json'));
const [header,...records]=(await read('results/controllers.csv')).trim().split(/\r?\n/);
const sim=await engine(),fields=header.split(',');
const summary=['motion_rms_mm','ik_motion_rms_mm','at_goal_mm','settled_mm','peak_hand_mm',
  'span_peak_mm','base_path_mm','angle_rms_deg','min_joint_margin_rad',
  'peak_cmd_rate_fraction','peak_cmd_accel_fraction','slew_rms_pct'];
let maxDiff=0;
const seen=new Set();
for(const record of records){
  const raw=record.split(',');
  const row=Object.fromEntries(fields.map((key,i)=>[key,raw[i]]));
  const options={...cases.find(x=>x.key===row.case),method:row.method,look:+row.preview,lag:+row.lag};
  const weights=['q_pos','q_aux','q_vel','r_slew'].map(k=>+row[k]);
  if(row.method==='mpc')options.weights=weights;
  const r=sim.run(row.mode,options);
  assert.deepEqual(r.weights,weights);
  assert.equal(r.look,options.look);
  assert.equal(r.frames.at(-1).slew,null);
  assert.ok(r.summary.min_joint_margin_rad>0);
  assert.ok(r.summary.peak_cmd_rate_fraction<=1.00001&&r.summary.peak_cmd_accel_fraction<=1.00001);
  for(const key of summary){
    const diff=Math.abs(r.summary[key]-Number(row[key]));
    assert.ok(diff<.00002,[options.key,row.mode,row.method,key,diff].join(' '));
    maxDiff=Math.max(maxDiff,diff);
  }
  if(row.method==='qp'){
    assert.ok(r.summary.max_qp_kkt<1e-8);
    assert.equal(r.summary.projected_axis_samples,0);
  }
  if(row.lag==='1'&&(row.method==='qp'||row.preview==='12'&&weights.every((x,i)=>x===DEFAULT_WEIGHTS[i])))
    seen.add([row.case,row.mode,row.method].join(' '));
}
assert.equal(seen.size,24);
const far=cases.find(x=>x.key==='far');
const compare=options=>{
  const {out,errors}=sim.compare('mobile',{...far,...options});
  assert.deepEqual(errors,[]);
  assert.deepEqual(out.mpc.frames.map(f=>f.ref),out.qp.frames.map(f=>f.ref));
  assert.deepEqual(out.mpc.frames.map(f=>f.goal),out.qp.frames.map(f=>f.goal));
  assert.deepEqual(out.mpc.frames[0].q,out.qp.frames[0].q);
  return out;
};
const {mpc,qp,baseline}=compare({});
assert.equal(baseline,undefined);
const delta=compareText(mpc,qp,'err');
const segment=chartWindow(mpc,108,true);
assert.deepEqual(segment,{start:83,end:133});
assert.equal(chartWindow(mpc,111,true,segment),segment);
assert.deepEqual(chartWindow(mpc,0,true,segment),{start:0,end:50});
assert.deepEqual(chartWindow(mpc,247,true,segment),{start:200,end:250});
assert.deepEqual(chartWindow(mpc,121,false,segment),{start:0,end:250});
assert.equal(delta.frame,52);
assert.ok(delta.maximum>1.08 && delta.maximum<1.10);
assert.ok(mpc.summary.peak_hand_mm<1 && qp.summary.peak_hand_mm>1);
assert.equal(compareText(mpc,mpc,'err').frame,null);
const {out:upper}=sim.compare('upper',far);
assert.equal(compareText(upper.mpc,upper.qp,'err').frame,121);
const rounded=(x)=>x.toFixed(3);
assert.deepEqual([upper.mpc,upper.qp].map(r=>rounded(reading(r,108,'speed',4))),['0.137','-0.019']);
assert.deepEqual([upper.mpc,upper.qp].map(r=>rounded(r.frames[121].err)),['0.919','14.282']);
assert.ok(upper.mpc.frames[112].err>upper.qp.frames[112].err);
assert.equal(reading(upper.qp,250,'speed',4),null);
assert.equal(reading(mpc,100,'speed',0),mpc.frames[100].c[0]);
const slow=compare({lag:2});
assert.ok(slow.mpc.summary.motion_rms_mm<5&&slow.mpc.summary.motion_rms_mm>slow.qp.summary.motion_rms_mm);
assert.ok(compareText(slow.mpc,slow.qp,'err').text.includes('分部 QP 比 MPC'));
for(const [i,value] of [9,.4,1.,10].entries()){
  const weights=DEFAULT_WEIGHTS.with(i,value);
  const tuned=compare({weights});
  assert.deepEqual(tuned.mpc.weights,weights);
  assert.deepEqual(tuned.qp.frames,qp.frames);
  assert.notEqual(tuned.mpc.summary.motion_rms_mm,mpc.summary.motion_rms_mm);
  assert.equal(tuned.baseline.motion_rms_mm,mpc.summary.motion_rms_mm);
}
for(const look of [0,1,6]){
  const trial=compare({look});
  assert.deepEqual(trial.qp.frames,qp.frames);
  assert.equal(trial.mpc.look,look);
  assert.notEqual(trial.mpc.summary.motion_rms_mm,mpc.summary.motion_rms_mm);
}
for(const weights of [[0,.08,.22,2],[3,-1,.22,2],[3,.08,NaN,2],[3,.08,.22,0],[3,0,0]])
  assert.throws(()=>sim.run('mobile',{...far,weights}),/权重|参数/);
assert.deepEqual(compare({}).mpc.frames,mpc.frames,'must reset after failures and tuning');
const csv=traceCsv({mpc:{mobile:mpc},qp:{mobile:qp}},{...far,cost:1,lag:1,budget:400},sim.meta.names);
const rows=csv.trim().split('\r\n').map(s=>s.split(','));
assert.equal(rows.length,503);
assert.ok(rows.every(r=>r.length===rows[0].length));
for(const [method,row,look] of [['mpc',1,'240'],['qp',252,'20']]){
  assert.equal(rows[row][rows[0].indexOf('controller')],method);
  assert.equal(rows[row][rows[0].indexOf('preview_ms')],look);
  assert.equal(rows[row+250][rows[0].indexOf('slew_rms_pct')],'');
}
console.log(records.length,'native rows, all body pairs, four weights, preview, slow plant, reset, CSV. Max |diff|',maxDiff);
