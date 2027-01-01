// One fixed physics clock drives inference and the score, independent of RAF.
// Serialize model resets with inference so a restart cannot free live WASM data.
const asset = name => {
  const url = new URL(name,import.meta.url);
  url.search = new URL(import.meta.url).search;
  return url.href;
};
let modules;
let run, timer, next, pending, active = false, busy = false, epoch = 0;
function send(type,extra={}) {
  const snapshot = run.snapshot();
  self.postMessage({type,epoch,snapshot,...extra},[snapshot.pos.buffer]);
}
function needed() {
  return active && run && !run.result && (run.track.width || run.driving || run.auto);
}
function schedule() {
  clearTimeout(timer);
  if (pending || needed()) timer = setTimeout(update,pending ? 0 : Math.max(0,next-performance.now()));
}
async function update() {
  if (busy) return;
  busy = true;
  try {
    if (pending) {
      const {id,auto,seq} = pending;
      epoch = seq;
      pending = null;
      const progress = message=>self.postMessage({type:'progress',epoch,message});
      modules ??= Promise.all([import(asset('engine.mjs')),import(asset('course.mjs'))]);
      const [{createEngine},{Run,TRACKS}] = await modules;
      if (!Object.hasOwn(TRACKS,id)) throw new Error('未知关卡');
      const track = TRACKS[id];
      if (run && run.track !== track) {
        run.engine.dispose();
        run = null;
      }
      run = new Run(run?.engine || await createEngine(track,progress),track,auto);
      if (!pending) send('ready');
    } else if (needed()) {
      await run.tick();
      if (!pending) {
        send('frame');
        // Slow motion at the ledge gives a similar cue on a phone and a PC.
        next = Math.max(next+(run.slow ? 44 : 20),performance.now()-15);
      }
    }
  } catch (err) {
    active = false;
    if (!pending) self.postMessage({type:'error',epoch,message:String(err)});
  } finally {
    busy = false;
    schedule();
  }
}

self.onmessage = ({data:msg}) => {
  if (msg.type === 'load') {
    active = false;
    pending = msg;
    schedule();
  } else if (run && msg.seq === epoch && !pending) {
    if (msg.type === 'pause') {
      active = false;
      run.input([0,0,0]);
    }
    if (msg.type === 'start') {
      next = performance.now();
      active = true;
    }
    if (msg.type === 'drive') {
      if (!needed()) next = performance.now();
      run.input(msg.command);
    }
    if (msg.type === 'arm' && active && run.arm()) send('frame');
    if (!busy) schedule();
  }
};
