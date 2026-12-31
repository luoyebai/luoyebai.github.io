// Node 22+ runs the exact same WASM modules as the article. No browser or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {engine} from '../runner.mjs';
const get = file=>readFile(new URL('../'+file,import.meta.url),'utf8');
const cases=JSON.parse(await get('cases.json'));
const [header,...records]=(await get('results/summary.csv')).trim().split(/\r?\n/);
const fields=header.split(',');
assert.equal(records.length,15,'expected four tasks, three modes and three ablations');
assert.equal(new Set(records.map(line=>line.split(',').slice(0,5).join(','))).size,15);
const sim=await engine();
assert.equal(sim.version,'3.14.0');
const required = ['motion_rms_mm','ik_motion_rms_mm','settled_mm','at_goal_mm',
  'peak_hand_mm','settled_ik_mm','min_joint_margin_rad','angle_rms_deg','span_peak_mm',
  'base_path_mm','com_margin_mm','arm_pair_gap_mm',
  'peak_cmd_rate_fraction','peak_cmd_accel_fraction','total_axis_samples'];
let maxDiff=0;
for(const record of records){
  const a=record.split(',');
  const row=Object.fromEntries(fields.map((key,i)=>[key,a[i]]));
  const s=cases.find(c=>c.key===row.case);
  const result=sim.run(row.mode,{...s,look:+row.preview,cost:+row.travel_cost,lag:+row.lag});
  const m=result.summary;
  let diff=0;
  for(const name of required) {
    const e=Math.abs(m[name]-Number(row[name]));
    diff=Math.max(e,diff);
    assert.ok(e<.002,[row.case,row.mode,name,e].join(' '));
  }
  assert.equal(result.frames.length, Math.round((s.seconds+1)/.02)+1);
  assert.ok(m.com_margin_mm>0 && m.arm_pair_gap_mm>0 && m.min_joint_margin_rad>0);
  assert.ok(m.peak_cmd_rate_fraction<=1.00001 && m.peak_cmd_accel_fraction<=1.00001);
  if(row.mode!=='mobile')assert.equal(m.base_path_mm,0);
  if(row.mode==='mobile' && row.case==='far' && +row.preview===12 && +row.travel_cost===1 && +row.lag===1) {
    const {q,c,ref,goal}=result.frames[100];
    const left4=sim.meta.names.indexOf('idx24_arm_l_joint4');
    assert.ok(left4>=0);
    for(const [actual,expected] of [[q[left4],-1.682979],[ref[left4],-1.682712],
                                   [c[left4],-1.661662],[goal[0],.843956],[goal[4],-.179440]]) {
      assert.ok(Math.abs(actual-expected)<2.e-6,'article k=100 worked example');
    }
  }
  maxDiff=Math.max(maxDiff,diff);
  console.log(row.case,row.mode,row.preview,row.travel_cost,row.lag,'rms',m.motion_rms_mm.toFixed(4),'mm','max |diff|',diff.toExponential(3));
}
console.log('MuJoCo',sim.version,records.length,'replays. Max absolute metric difference',maxDiff);
