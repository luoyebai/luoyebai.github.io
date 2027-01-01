import { arrowNavigation } from '../../ui/lab.js';
import { TRACKS, GATES, relative } from './course.mjs';

const root = document.querySelector('.go2-play');
const get = selector => root.querySelector(selector);
const field = Object.fromEntries([...root.querySelectorAll('[data-field]')].map(el=>[el.dataset.field,el]));
const actions = Object.fromEntries([...root.querySelectorAll('[data-play]')].map(el=>[el.dataset.play,el]));
const intro = get('.go2-intro'), player = get('.go2-machine'), world = get('.go2-world');
const screen = get('.go2-screen'), stick = get('.go2-stick'), cover = get('.go2-overlay');
const courseButtons = root.querySelectorAll('[data-course]');
const tip = get('.go2-nav'), gauge = get('.go2-gap');
const external = get('[data-go2-page]');
const asset = name => {
  const url = new URL(name,import.meta.url);
  url.search = new URL(import.meta.url).search;
  return url;
};
const mobile = matchMedia('(pointer:coarse)');
const keys = new Set();
let course, worker, seq = 0, arena, scene, current, frame, demo = false;
let overhead = false, state = 'intro', primary, secondary, pointer;
const title = (el,value) => {
  el.title = value;
  el.setAttribute('aria-label',value);
};
function label(el,value) {
  if (el.textContent !== value) el.textContent = value;
}
const bestKey = 'blog.go2.rings.v1';
function best(time) {
  try {
    const previous = Number(localStorage.getItem(bestKey));
    if (time && (!(previous > 0) || time < previous)) {
      localStorage.setItem(bestKey,time.toFixed(2));
      return time;
    }
    return previous > 0 && Number.isFinite(previous) ? previous : null;
  } catch { return null; }
}
function select(id,update=true) {
  if (!Object.hasOwn(TRACKS,id)) id = 'walk';
  course = TRACKS[id];
  courseButtons.forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.course===id)));
  const gap = !!course.width;
  label(field.title,gap ? '让 Go2 跨过'+course.title : '开着 Go2 穿过光环');
  label(field.brief,gap ? 'Go2 自动助跑。指针进入绿区时，点「起跳」或按空格。' :
    '方向键或摇杆控制 Go2。按顺序穿过 5 个光环，挑战最短用时。');
  const poster = get('.go2-poster img');
  const src = asset(gap ? 'jump.webp' : 'rings.webp').href;
  if (poster.src !== src) poster.src = src;
  poster.alt = gap ? 'Unitree Go2 在仿真场地上跨沟' : 'Unitree Go2 在仿真赛道上奔跑';
  const url = new URL(external ? external.href : location.href);
  if (gap) url.searchParams.set('course',id);
  else url.searchParams.delete('course');
  if (external) external.href = url.href;
  else if (update) history.replaceState(history.state,'',url);
}
function message(type,params={}) {
  worker?.postMessage({type,seq,...params});
}
function draw() {
  frame = 0;
  if (!current || !arena || state==='intro') return;
  try { arena.draw(current,overhead ? 'top' : 'follow'); }
  catch (err) { failure(err); }
}
function paint() {
  if (!frame) frame = requestAnimationFrame(draw);
}
new ResizeObserver(paint).observe(world);

function display(next,heading='',details='',first,second) {
  state = next;
  root.dataset.state = state;
  const paused = state === 'paused';
  player.classList.toggle('is-paused',paused);
  title(actions.pause,paused ? '继续' : '暂停');
  actions.pause.disabled = !['play','paused'].includes(state);
  actions.retry.disabled = state==='loading';
  actions.view.disabled = !arena || arena.flat;
  cover.hidden = !heading;
  label(field.status,heading);
  label(field.details,details);
  for (const [el,action] of [[actions.confirm,first],[actions.other,second]]) {
    el.hidden = !action;
    if (action) label(el,action[0]);
  }
  primary = first?.[1];
  secondary = second?.[1];
  actions.jump.hidden = !course.width || demo || state !== 'play';
  stick.hidden = !!course.width || state !== 'play' || demo;
  actions.take.hidden = !demo || state !== 'play';
  tip.hidden = !!course.width || state !== 'play';
  gauge.hidden = !course.width || state !== 'play';
  get('.go2-hud').hidden = !current || state==='loading' || state==='error';
}
function update(s) {
  current = s;
  const gap = !!course.width;
  const distance = course.edge-s.pos[0];
  label(field.score,gap ? course.title+' · '+Math.round(course.width*100)+' cm' : '光环 '+s.gates+' / '+GATES.length);
  label(field.time,s.time.toFixed(2)+' s');
  label(field.speed,s.speed.toFixed(1)+' m/s');
  label(field.actor,(s.auto ? '演示 · ' : '')+(s.actor==='walk' ? '行走' : course.title+'跳跃'));
  field.actor.classList.toggle('is-jump',s.actor!=='walk');
  if (!gap && s.gates<GATES.length) {
    const {distance,angle} = relative(s.pos,GATES[s.gates]);
    tip.querySelector('svg').style.transform='rotate('+(-angle)+'rad)';
    label(field.next,distance.toFixed(1)+' m');
  } else if (gap) {
    const cursor = 100*Math.min(1,Math.max(0,s.pos[0]/course.edge));
    gauge.querySelector('b').style.left = cursor+'%';
    const past = distance < course.takeover;
    label(field.cue,s.launch!==null ? (s.actor==='walk' ? '恢复行走' : '跳跃策略接管') :
      s.armed ? '已就绪，等 Go2 蹬地' : past ? '错过时机，继续走' :
      s.zone ? '现在起跳！' : '距沟边 '+distance.toFixed(2)+' m');
    actions.jump.disabled = !s.zone || s.armed;
    label(actions.jump,s.armed ? '已触发' : past ? '错过了' : s.zone ? '起跳' : '准备');
  }
  paint();
}
function finish(s) {
  release();
  const descriptions = {
    finish:['5 个光环全部点亮', '用时 '+s.time.toFixed(2)+' 秒。'],
    clear:[s.launch===null ? '直接走过去了！' : '跨沟成功！',
      s.launch===null ? '这次没触发跳跃，Go2 靠行走策略迈过了沟。' : 'Go2 越过了 '+Math.round(course.width*100)+' cm 的沟，已经站稳。'],
    outside:['驶出了训练场','松开前进键，原地转向亮着的光环。'],
    fall:['Go2 摔倒了',course.width ? '等指针进入绿色区域，触发跳跃。' : '转弯时放慢一点再试。'],
    stuck:['这次卡在了沟边','指针进入绿色区域时，点「起跳」让跳跃策略接手。'],
  };
  const [heading,detail] = descriptions[s.result];
  const won = s.result==='finish'||s.result==='clear';
  const next = course.id==='walk' ? 'narrow' : course.id==='narrow' ? 'wide' : 'walk';
  let note = detail;
  if (demo) note += '演示结束，轮到你了。';
  else if (s.result==='finish') {
    const before = best(), record = best(s.time);
    if (record) {
      if (!before || s.time<before) note += '刷新了本机纪录！';
      label(field.best,'最佳 '+record.toFixed(2)+' s');
    }
  }
  const again = [demo?'我来试试':'再来一次',()=>load(false)];
  const onward = ['下一关 · '+TRACKS[next].title,()=>{ select(next); load(false); }];
  const watch = ['看演示',()=>load(true)];
  display('done',heading,note,won && !demo ? onward : again,won && !demo ? again : demo ? onward : watch);
  if (screen.contains(document.activeElement)) actions.confirm.focus({preventScroll:true});
}
function resume() {
  display('play');
  screen.focus({preventScroll:true});
  message('start');
}
function pause() {
  if (state!=='play') return;
  release();
  message('pause');
  display('paused','已暂停',course.width?'等指针进入绿色区域，再触发跳跃。':'对准金色光环，依次点亮五个。',['继续',resume],['退出',exit]);
}
function cleanup() {
  seq++;
  worker?.terminate(); worker = null;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  arena?.dispose(); arena = scene = current = null;
  world.replaceChildren();
}
function failure(err) {
  if (state==='intro' || state==='error') return;
  release();
  console.warn('Go2',String(err));
  cleanup();
  display('error','赛道未能启动','请检查网络和浏览器对 WebAssembly 的支持，再试一次。',['重新载入',()=>load(demo)],['退出',exit]);
}
function ready() {
  const visible = root.getBoundingClientRect();
  const record = course.width ? null : best();
  label(field.best,record ? '最佳 '+record.toFixed(2)+' s' : '');
  label(field.help, (arena.flat ? '平面模式 · ' : '')+(demo ? '正在自动演示，可以随时重来自己开。' :
    course.width ? '自动助跑 · 绿区按空格或点起跳 · 沟边自动慢放' :
    mobile.matches ? '上推摇杆前进，左右转向，下拉后退' : 'W / S 前后 · A / D 转向 · Q / E 横移 · 也可用方向键或摇杆'));
  display('play');
  if (document.hidden || visible.bottom<=0 || visible.top>=innerHeight) pause();
  else resume();
}
async function load(auto=false) {
  const first = state==='intro';
  release();
  const version = ++seq;
  demo = auto;
  current = null;
  intro.hidden = true;
  player.hidden = false;
  label(field.best,'');
  label(field.help,'仿真只在本机运行。');
  const bar = gauge.querySelector('i');
  if (course.width) {
    bar.style.left = 100*(1-course.cue/course.edge)+'%';
    bar.style.width = 100*(course.cue-course.takeover)/course.edge+'%';
  }
  display('loading','正在准备赛道',worker ? '载入'+course.title+'策略…' :
    '首次启动需要加载 Go2、MuJoCo 和策略模型。',null,['取消',exit]);
  if (first) {
    root.scrollIntoView({behavior:'instant',block:'center'});
    screen.focus({preventScroll:true});
  }
  try {
    if (!worker) {
      worker = new Worker(asset('worker.mjs'),{type:'module'});
      worker.onerror = e => failure(e.message);
      worker.onmessage = async ({data})=>{
        if (data.epoch!==seq) return;
        if (data.type==='error') { failure(data.message); return; }
        if (data.type==='progress') { label(field.details,data.message); return; }
        try {
          if (data.type==='ready') {
            if (!arena) label(field.details,'策略已就绪，正在载入 Go2 三维模型…');
            const view = await scene;
            if (data.epoch!==seq) return;
            arena = view;
            update(data.snapshot);
            ready();
          } else if (data.type==='frame') {
            update(data.snapshot);
            if (data.snapshot.result) finish(data.snapshot);
          }
        } catch (err) { if (data.epoch===seq) failure(err); }
      };
    }
    message('load',{id:course.id,auto});
    if (!scene) {
      const pending = import(asset('arena.mjs')).then(m=>m.createArena(world,()=>failure('WebGL 上下文已断开')));
      scene = pending;
      const view = await pending;
      if (scene!==pending) view.dispose();
      else arena = view;
    }
  } catch (err) { if (version===seq) failure(err); }
}

const expanded = () => document.fullscreenElement===root || root.classList.contains('is-expanded');
function fullscreenLabel() {
  title(actions.expand,expanded()?'退出全屏':'全屏');
  paint();
}
async function fullscreen() {
  if (document.fullscreenElement===root) await document.exitFullscreen();
  else if (root.classList.contains('is-expanded')) root.classList.remove('is-expanded');
  else {
    try { await root.requestFullscreen(); }
    catch { root.classList.add('is-expanded'); }
  }
  fullscreenLabel();
  if (state==='play') screen.focus({preventScroll:true});
}
function exit() {
  if (expanded()) fullscreen().catch(()=>{});
  release();
  cleanup();
  display('intro');
  intro.hidden = false;
  player.hidden = true;
  actions.start.focus({preventScroll:true});
}
function setView() {
  if (!arena || arena.flat) return;
  overhead = !overhead;
  actions.view.setAttribute('aria-pressed',String(overhead));
  title(actions.view,overhead?'切换跟随':'切换俯视');
  if (state==='play') screen.focus({preventScroll:true});
  paint();
}
function drive(cmd) {
  if (state==='play' && !course.width && !demo) message('drive',{command:cmd});
}
function release() {
  keys.clear();
  pointer = undefined;
  stick.firstElementChild.style.transform = '';
  drive([0,0,0]);
}
const bindings = {KeyW:[0,1],ArrowUp:[0,1],KeyS:[0,-1],ArrowDown:[0,-1],
  KeyA:[1,1],ArrowLeft:[1,1],KeyD:[1,-1],ArrowRight:[1,-1],KeyQ:[2,1],KeyE:[2,-1]};
function handleKey(e) {
  if (e.defaultPrevented || state!=='play' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code==='KeyP' || e.code==='Escape' && !expanded()) {
    if (e.type==='keydown'&&!e.repeat) pause();
    return;
  }
  if (demo || e.target.closest('button') && e.code==='Space') return;
  if (e.code==='Space' && course.width) {
    e.preventDefault();
    if (e.type==='keydown'&&!e.repeat) message('arm');
  } else if (!course.width && Object.hasOwn(bindings,e.code)) {
    e.preventDefault();
    if (e.repeat) return;
    if (e.type==='keydown') keys.add(e.code); else keys.delete(e.code);
    const cmd=[0,0,0];
    for (const code of keys) {
      const [i,v] = bindings[code];
      cmd[i]+=v;
    }
    drive(cmd);
  }
}
function drag(e) {
  if (pointer!==e.pointerId) return;
  const box = stick.getBoundingClientRect();
  const x = e.clientX-box.left-box.width/2, y = e.clientY-box.top-box.height/2;
  const radius = box.width*.33, scale = Math.max(radius,Math.hypot(x,y));
  stick.firstElementChild.style.transform='translate('+radius*x/scale+'px,'+radius*y/scale+'px)';
  const axis = n=>Math.abs(n)<.13 ? 0 : n;
  drive([axis(-y/scale),axis(-x/scale),0]);
}
stick.addEventListener('pointerdown',e=>{
  if (pointer!==undefined || e.button!==0) return;
  pointer = e.pointerId;
  screen.focus({preventScroll:true});
  stick.setPointerCapture(pointer);
  drag(e);
});
stick.addEventListener('pointermove',drag);
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  stick.addEventListener(type,e=>{ if (e.pointerId===pointer) release(); });
}
arrowNavigation(get('.go2-tracks'));
root.addEventListener('keydown',handleKey);
root.addEventListener('keyup',handleKey);
root.addEventListener('keydown',e=>{
  if (e.key==='Escape' && root.classList.contains('is-expanded')) fullscreen();
});
root.addEventListener('focusout',e=>{ if (!root.contains(e.relatedTarget)) release(); });
document.addEventListener('fullscreenchange',fullscreenLabel);
document.addEventListener('visibilitychange',()=>{ if(document.hidden) pause(); });
window.addEventListener('blur',pause);
window.addEventListener('pagehide',pause);
new IntersectionObserver(([entry])=>{ if (!entry.isIntersecting) pause(); }).observe(screen);
courseButtons.forEach(button=>button.addEventListener('click',()=>{
  if (course.id===button.dataset.course) {
    if (state==='play') screen.focus({preventScroll:true});
    return;
  }
  select(button.dataset.course);
  if (state!=='intro') load(false);
}));
const handlers = {
  start:()=>load(false), poster:()=>load(false), demo:()=>load(true), retry:()=>load(false), take:()=>load(false),
  pause:()=>state==='paused'?resume():pause(), expand:fullscreen, exit, view:setView,
  confirm:()=>primary?.(), other:()=>secondary?.(), jump:()=>{message('arm');screen.focus({preventScroll:true});},
};
for (const [name,el] of Object.entries(actions)) el.addEventListener('click',handlers[name]);
select(new URLSearchParams(location.search).get('course'),false);
display('intro');
