// Run only in the simulator worker (or Node for the same closed-loop tests).
import createMujoco from '../../vendor/mujoco/mujoco.js';
import * as ort from '../../vendor/onnx/ort.wasm.min.mjs';

const local = new URL(import.meta.url);
const dt = .02;
const rest = new Float32Array([-.1,.9,-1.8,.1,.9,-1.8,-.1,.9,-1.8,.1,.9,-1.8]);
const terms = [3,3,3,2,1,12,12,12,187];
const models = new Map();
let runtime;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

async function read(file) {
  const url = new URL(file, local);
  if (url.protocol === 'file:') return (await import('node:fs/promises')).readFile(url);
  url.search = local.search;
  const response = await fetch(url);
  if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
  return new Uint8Array(await response.arrayBuffer());
}

function actor(name) {
  if (!['walk','narrow','wide'].includes(name)) throw new Error('未知策略');
  if (!models.has(name)) models.set(name, (async () => {
    const bytes = await read('policies/' + name + '.onnx');
    return ort.InferenceSession.create(bytes, {executionProviders:['wasm'], graphOptimizationLevel:'all'});
  })().catch(err => { models.delete(name); throw err; }));
  return models.get(name);
}

export function yaw(q) {
  const [w,x,y,z] = q;
  return Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z));
}

// The two jump actors expect five frames per term (oldest first), not
// five concatenated network inputs. First-frame padding matches mjlab.
export function history(buffer, frame, first) {
  let offset = 0;
  for (const n of terms) {
    const start = 5*offset;
    buffer.copyWithin(start,start+n,start+5*n);
    buffer.set(frame.subarray(offset,offset+n),start+4*n);
    if (first) for (let j=0;j<4;j++) buffer.copyWithin(start+j*n,start+4*n,start+5*n);
    offset += n;
  }
}

function terrain(track) {
  if (!track.width) return '<geom type="plane" size="0 0 .05" name="floor"/>';
  const x = track.edge, w = track.width;
  // Two real rigid platforms. The trench floor is exactly one metre lower.
  return '<geom type="box" size="12 15 .5" pos="'+ (x-12) +' 0 -.5" name="near"/>' +
    '<geom type="box" size="12 15 .5" pos="'+ (x+w+12) +' 0 -.5" name="far"/>' +
    '<geom type="plane" size="0 0 .05" pos="0 0 -1" name="pit"/>';
}

// Exact downward ray hits for these axis-aligned, flat platforms. Excludes
// the robot's own body and legs. Columns are X, rows are Y in the yaw frame.
export function scan(out, x, z, angle, track) {
  const c = Math.cos(angle), s = Math.sin(angle);
  let i = 0;
  for (let iy=-5;iy<=5;iy++) for (let ix=-8;ix<=8;ix++) {
    const worldX = x + .1*(ix*c-iy*s);
    const pit = worldX >= track.edge && worldX < track.edge+track.width;
    out[i++] = .2 * (pit ? z+1 : z);
  }
}

export function observe(frame, data, command, last, step, track) {
  const jumping = frame.length === 235;
  const q = data.xquat.subarray(4,8);
  const [w,x,y,z] = q;
  frame.set(data.sensordata.subarray(0,3),0);
  frame[3] = 2*(w*y-x*z);
  frame[4] = -2*(y*z+w*x);
  frame[5] = 2*(x*x+y*y)-1;
  frame.set(command,6);
  const clock = step*dt * (2*Math.PI)/(jumping ? .5 : .6);
  const moving = Math.hypot(...command) >= .1;
  frame[9] = moving ? Math.sin(clock) : 0;
  frame[10] = moving ? Math.cos(clock) : 0;
  const pos = data.qpos, vel = data.qvel;
  let start = 11;
  if (jumping) frame[start++] = data.xpos[5];
  for (let i=0;i<12;i++) {
    frame[start+i] = Math.fround(pos[i+7]) - rest[i];
    frame[start+12+i] = vel[i+6];
  }
  frame.set(last,start+24);
  if (jumping) scan(frame.subarray(48),data.xpos[3],data.xpos[5],yaw(q),track);
}

export async function createEngine(track,progress=()=>{}) {
  progress('正在载入物理引擎和行走策略…');
  runtime ??= createMujoco().catch(err => { runtime = null; throw err; });
  const [mj, source, walk] = await Promise.all([runtime,read('go2.xml'),actor('walk')]);
  if (track.width) progress('正在载入'+Math.round(track.width*100)+' cm 跨沟策略…');
  const jump = track.width ? await actor(track.id) : null;
  const xml = new TextDecoder().decode(source).replace('<worldbody>', '<worldbody>'+terrain(track));
  const model = mj.MjModel.from_xml_string(xml);
  const data = new mj.MjData(model);
  const obs = new Float32Array(47), frame = new Float32Array(235);
  const window = new Float32Array(1175), last = new Float32Array(12);
  const walkerInput = new ort.Tensor('float32',obs,[1,47]);
  const jumpInput = new ort.Tensor('float32',window,[1,1175]);
  let step, disposed = false;
  function reset() {
    mj.mj_resetData(model,data);
    const pos = data.qpos;
    pos.set([0,0,.33,1,0,0,0]);
    pos.set(rest,7);
    data.ctrl.set(rest);
    last.fill(0);
    window.fill(0);
    step = 0;
    mj.mj_forward(model,data);
  }

  async function advance(command, jumping = false) {
    if (disposed) throw new Error('仿真已关闭');
    observe(obs,data,command,last,step,track);
    if (jump) {
      observe(frame,data,command,last,step,track);
      history(window,frame,step===0);
    }
    const useJump = jump && jumping;
    const {ctrl} = await (useJump ? jump : walk).run({obs:useJump ? jumpInput : walkerInput});
    last.set(ctrl.data);
    ctrl.dispose();
    const target = data.ctrl;
    for (let i=0;i<12;i++) {
      if (!Number.isFinite(last[i])) throw new Error('策略输出异常');
      target[i] = rest[i] + .25 * last[i];
    }
    for (let sub=0;sub<4;sub++) mj.mj_step(model,data);
    step++;
    return data.qpos;
  }
  reset();
  return {
    data, reset, advance, get time() { return step*dt; },
    dispose() {
      if (disposed) return;
      disposed = true;
      walkerInput.dispose(); jumpInput.dispose();
      data.delete(); model.delete();
    },
  };
}
