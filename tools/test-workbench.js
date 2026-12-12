const test = require('node:test');
const assert = require('node:assert/strict');
const {pid,kalman,pendulum,stepPendulum,gridPreset,search,mapCode,readMap,xy} = require('../assets/tools/workbench/model.js');
const {trajectory,gait} = require('../assets/tools/kinematics/model.js');
const {readState} = require('../assets/tools/kinematics/state.js');

test('PID saturates and counteracts the external load', () => {
  const gains = {kp:36,ki:12,kd:8,load:2,anti:true};
  const result = pid(gains);
  assert.equal(result.rows.length,501);
  assert.equal(result.rows[0][2],12);
  assert(result.rows.every(row => Math.abs(row[2])<=12 && row.every(Number.isFinite)));
  assert(result.metrics[1]<pid({...gains,ki:0}).metrics[1]);
  assert.deepEqual(pid({...gains,load:0}).rows.slice(0,201),result.rows.slice(0,201));
});
test('inverted pendulum recovers with feedback and falls without it', () => {
  for(const feedback of [true,false]){
    const s=pendulum(8);
    for(let i=0;i<2400;i++)stepPendulum(s,{gain:26,rate:6,feedback});
    assert.equal(s.fallen,!feedback);
    if(feedback)assert(Math.abs(s.theta)<.01);
  }
});
test('Kalman settings reuse the same observations and reduce error with matched noise',()=>{
  const options={noise:.32,q:.01,r:.1024,seed:2};
  const a=kalman(options), b=kalman({...options,r:1});
  assert.deepEqual(a.rows.map(row=>row[2]), b.rows.map(row=>row[2]));
  assert(a.metrics[1]<a.metrics[0]);
  assert(a.rows.every(row=>row[4]>0 && row[4]<1));
});
test('A* handles detours, unreachable goals, keyboard maps and malformed share links',()=>{
  for(const i of [0,1,2]){
    const board=gridPreset(i);
    const {path,steps}=search(board);
    assert.deepEqual(readMap(mapCode(board)),board);
    assert.equal(new Set(steps.map(s=>s.index)).size,steps.length);
    if(i===1){assert.equal(path.length,0);continue;}
    assert.equal(path[0],board.start);
    assert.equal(path.at(-1),board.end);
    if(i===2)assert.equal(path.length,21);
    else assert(path.length>21);
    path.forEach((idx,n)=>{
      assert(!board.walls.has(idx));
      if(n)assert.equal(xy(idx).reduce((d,v,j)=>d+Math.abs(v-xy(path[n-1])[j]),0),1);
    });
  }
  assert.deepEqual(readMap('400-500-'+'0'.repeat(96)),gridPreset());
});
test('robot stops at all three waypoints, and support polygons degenerate during flight',()=>{
  const state=readState(new URLSearchParams('scene=trajectory')).values;
  for(const phase of [0,50,100]){
    const s=trajectory({...state,phase});
    assert.equal(s.speed,0);
    assert.deepEqual(s.target,s.points[phase/50]);
    assert(s.residual<1e-8);
  }
  assert(trajectory({...state,phase:50,bx:54,bz:82}).residual>0);
  const walk=readState(new URLSearchParams('scene=gait')).values;
  for(const [duty,phase,n] of [[42,46,0],[50,50,2],[62,6,4]]){
    const s=gait({...walk,duty,phase});
    assert.equal(s.support.length,n);
    assert.equal(s.contacts,n);
  }
});
