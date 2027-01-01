import { arm, gait, frames, trajectory, inverseTransform, RAD } from './model.js';
import { SCENES, readState, sceneUrl, sanitize } from './state.js';

const $ = id => document.getElementById('kv-' + id);
const lab = document.getElementById('kinematics');
const compute = { arm, gait, frames, trajectory };
const selections = lab.querySelectorAll('[data-scene]');
const cameraTools = lab.querySelectorAll('[data-camera], #kv-labels');
const memory = {};
const fields = {};
let scene, values, view, playing = false, frame = 0, last = 0, travel = 0;
let notifyTimer;

function number(value, decimals = 1) {
  return (Math.abs(value) < .5 * 10**(-decimals) ? 0 : value).toFixed(decimals);
}
function format(def, n) {
  const digits = def.step === 1 ? 0 : def.step === .1 ? 1 : 2;
  return number(n,digits) + (def.unit === '°' || def.unit === '%' ? '' : ' ') + def.unit;
}
function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}
function node(tag, name = '', label = '') {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (label) el.textContent = label;
  return el;
}
function button(parent, name, label, click) {
  const el = node('button', name, label);
  el.type = 'button';
  el.addEventListener('click', click);
  parent.append(el);
  return el;
}
function notify(message) {
  const el = lab.querySelector('.kv-alert');
  text(el,message);
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => text(el,''),3000);
}
function writeUrl(push = false) {
  if (parent !== window) return;
  const href = sceneUrl(location.href, scene, values);
  if (href !== location.href) history[push ? 'pushState' : 'replaceState'](null,'',href);
}

function addField(parent, key, def) {
  const id = 'kv-' + key;
  if (def.choices) {
    const group = node('div','ui-segment');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',def.label);
    const options = def.choices.map(([value,label]) =>
      button(group,'',label,() => change({ [key]: value })));
    parent.append(group);
    fields[key] = () => options.forEach((el,i) => {
      el.setAttribute('aria-pressed',String(def.choices[i][0] === values[key]));
    });
    return;
  }
  const row = node('div','kv-field');
  const label = node('label','',def.label);
  label.htmlFor = id;
  const out = node('span','kv-value');
  out.setAttribute('aria-hidden','true');
  const field = node('input');
  Object.assign(field, { id, type: 'range', min:def.min, max:def.max, step:def.step });
  field.addEventListener('input', () => {
    if (key === 'phase') stop(false);
    change({ [key]:field.valueAsNumber }, false);
  });
  field.addEventListener('change', () => writeUrl());
  fields[key] = () => {
    const v = values[key], value = format(def,v);
    if (field.valueAsNumber !== v) field.value = String(v);
    field.setAttribute('aria-valuetext',value);
    field.style.setProperty('--progress', (v-def.min)/(def.max-def.min)*100 + '%');
    text(out,value);
  };
  row.append(label,out,field);
  parent.append(row);
}

function playLabel() {
  return (playing ? '暂停' : '播放') + (scene === 'gait' ? '步态' : '轨迹');
}
function makePlayer() {
  const controls = $('controls');
  const player = node('div','kv-player');
  const play = button(player,'btn primary small',playLabel(),() => playing ? stop() : start());
  play.id = 'kv-play';
  button(player,'ui-action','下一步 +5%',() => {
    stop(false);
    change({phase:scene === 'trajectory' && values.phase < 100 ?
      Math.min(100,values.phase+5) : (values.phase + 5) % 100});
  });
  controls.append(player);
  if (scene !== 'gait') return;
  const chart = node('div','kv-tracks');
  chart.setAttribute('role','img');
  chart.id = 'kv-support';
  ['左前 · 右后','右前 · 左后'].forEach((name, i) => {
    const line = node('div','kv-track');
    const rail = node('div','kv-rail');
    rail.append(node('i'),node('i'),node('b'));
    line.append(node('span','',name),rail);
    chart.append(line);
  });
  controls.append(chart);
}
function controls() {
  $('controls').replaceChildren();
  $('presets').replaceChildren();
  const spec = SCENES[scene];
  text($('prompt'),spec.prompt);
  if (scene === 'gait' || scene === 'trajectory') makePlayer();
  const details = node('details','kv-point');
  details.append(node('summary','','局部点 P 的位置'));
  const groups = {};
  for (const [key, def] of Object.entries(spec.controls)) {
    let target = ['px','py','pz'].includes(key) ? details : $('controls');
    if (scene === 'trajectory' && key.length === 2) {
      const id = key[0];
      if (!groups[id]) {
        const group = groups[id] = node('details','kv-point');
        group.name = 'kv-waypoint';
        group.open = id === 'b';
        group.append(node('summary','',({a:'A · 起点',b:'B · 途经点',c:'C · 终点'})[id]));
        target.append(group);
      }
      target = groups[id];
    }
    addField(target,key,def);
  }
  if (scene === 'frames') $('controls').append(details);
  spec.presets.forEach(([label,patch]) => {
    button($('presets'),'ui-action',label,() => {
      stop(false);
      if (view) view.manualView = false;
      change(patch);
    });
  });
  $('readings').replaceChildren();
  for (let i = 0; i < 4; i++) {
    const item = node('div');
    item.append(node('span'),node('b'));
    $('readings').append(item);
  }
}
function showReadings(items) {
  items.forEach(([name,value],i) => {
    const block = $('readings').children[i];
    text(block.firstChild,name);
    text(block.lastChild,value);
  });
}

function showArm(s) {
  const warning = !s.reachable;
  $('status').classList.toggle('kv-warning',warning);
  text($('status'),warning ? '目标超出工作空间' :
    s.singular ? '到达几何边界' : '目标可达');
  const [yaw,shoulder,elbow,...wrist] = s.angles.map(v => number(v / RAD) + '°');
  showReadings([['底座 J1',yaw],['肩 J2',shoulder],['肘 J3',elbow],['末端误差', number(s.residual,2) + ' cm']]);
  text($('cosine'),s.inside ? '目标离底座轴线不足 13.4 cm，无法满足腕部的横向偏移。' :
    'd = ' + number(s.distance,2) + ' cm，' + (warning ?
      '把目标代入公式得到 ' + number(s.cosine,4) + '，超出了余弦值的范围 [−1, 1]。' :
      'cos J3 = ' + number(s.cosine,4) + '。'));
  text($('wrist'),'腕部 J4、J5、J6 分别为 ' + wrist.join('、') + '。');
  text($('note'),warning ? '橙色是目标，青色是法兰中心。' +
    (s.inside ? '把目标移离底座轴线再试。' :
     s.distance < 3.3 ? '腕部离肩太近，试着向外挪一点。' : '手臂已经伸直，试着把目标拉回来。') :
    s.singular ? '到了几何边界。稍微移动目标，观察关节角的变化。' :
    '拖动靶心，试试「肘上」和「肘下」。法兰始终朝下，注意看手腕怎么跟着转。');
}

function showGait(s) {
  const { phase,duty,period,stride } = values;
  const tracks = $('support');
  tracks.style.setProperty('--duty',duty + '%');
  tracks.style.setProperty('--phase',phase + '%');
  const status = s.contacts === 0 ? '全部腾空' : s.contacts === 4 ? '四足支撑' :
    s.legs[0].contact ? '左前 · 右后支撑' : '右前 · 左后支撑';
  text($('status'),status);
  tracks.setAttribute('aria-label','支撑时序，当前' + status);
  showReadings([['支撑脚',s.contacts+' 只'],['前进速度',number(s.speed)+' cm/s'],
    ['四足重叠',s.overlap+'%'],['同时腾空',s.flight+'%']]);
  text($('speed'),stride+' cm ÷ ('+number(duty/100,2)+' × '+number(period,2)+' s) ≈ '+number(s.speed,2)+' cm/s。');
  text($('note'),'弧线描出足端轨迹。' + (s.contacts === 4 ? '四个落脚点围出支撑面。' :
    s.contacts === 2 ? '支撑区域收缩成一条对角线。' : '四脚离地，当前没有支撑区域。'));
}

function showTrajectory(s) {
  $('status').classList.toggle('kv-warning',!s.reachable);
  text($('status'),(s.segment ? 'B → C' : 'A → B') + (s.reachable ? ' · 可达' : ' · 超出工作空间'));
  showReadings([['用时',number(values.phase * values.period / 100,2)+' s'],
    ['目标速度',number(s.speed)+' cm/s'],['目标高度',number(s.target[2])+' cm'],
    ['末端误差',number(s.residual,2)+' cm']]);
  text($('note'),s.reachable ? '展开各点设置空间坐标。每段用时相同，机械臂在 B 点停稳后再出发。' :
    '红色虚线连接目标与实际末端。把途经点调近或降低，再次播放比较。');
}

function showFrames(s) {
  const reverse = values.reference === 1;
  const p = reverse ? s.back : s.world;
  const side = reverse ? 'B' : 'A';
  text($('status'),'当前读数 · '+ (reverse ? '局部 B' : '世界 A'));
  showReadings([['参考系', side], ...p.map((val,i) => ['P 的 ' + 'XYZ'[i],number(val,2)+' cm'])]);
  const rotation = reverse ? s.R.map((_,i) => s.R.map(row => row[i])) : s.R;
  const translation = reverse ? inverseTransform(s.R,s.t,[0,0,0]) : s.t;
  const matrix = $('matrix');
  const rows = rotation.map((r,i) => [...r,translation[i]]).concat([[0,0,0,1]]);
  matrix.replaceChildren(...rows.map((row,i) => {
    const tr = node('tr');
    row.forEach((v,j) => tr.append(node('td','',number(v, i === 3 ? 0 : j < 3 ? 2 : 3))));
    return tr;
  }));
  text($('direction'),(reverse ? 'A 到 B' : 'B 到 A')+' 的齐次变换');
  const triple = p => '(' + p.map(v => number(v,1)).join(', ') + ') cm';
  text($('back'),reverse ? '世界坐标减去平移量，再左乘 Rᵀ，得到局部点 ' + triple(s.back) + '。' :
    '局部点 ' + triple(s.local) + ' 变为世界点 ' + triple(s.world) + '。');
  text($('note'),'红、绿、蓝分别表示 X、Y、Z 轴。带撇号的轴跟随 B，金色虚线连接世界原点和 P。');
}

function redraw(keys = Object.keys(SCENES[scene].controls)) {
  for (const key of keys) fields[key]();
  const s = compute[scene](values);
  if (scene === 'arm') showArm(s);
  if (scene === 'trajectory') showTrajectory(s);
  if (scene === 'gait') showGait(s);
  if (scene === 'frames') showFrames(s);
  view?.update(scene,values,s,travel);
}

function change(patch, commit = true) {
  const inputs = SCENES[scene].controls;
  for (const [k,n] of Object.entries(patch)) values[k] = sanitize(inputs[k],n);
  lab.querySelector('.kv-share-field').hidden = true;
  if (scene === 'gait' && !playing) travel = gait(values).step*values.phase/100;
  redraw(Object.keys(patch));
  if (commit) writeUrl();
}

function openScene(next, params) {
  stop(false);
  scene = next;
  values = params || memory[next] || readState(new URLSearchParams({scene})).values;
  memory[next] = values;
  lab.dataset.kineScene = scene;
  lab.querySelector('.kv-share-field').hidden = true;
  $('status').classList.remove('kv-warning');
  selections.forEach(el => el.setAttribute('aria-pressed',String(el.dataset.scene === scene)));
  lab.querySelectorAll('[data-guide]').forEach(el => { el.hidden = el.dataset.guide !== scene; });
  travel = scene === 'gait' ? gait(values).step * values.phase / 100 : 0;
  controls();
  redraw();
}

function restore() {
  const state = readState(new URLSearchParams(location.search));
  openScene(state.scene, state.values);
}
function stop(commit = true) {
  if (!playing) return;
  playing = false;
  cancelAnimationFrame(frame);
  text($('play'),playLabel());
  if (commit) writeUrl();
}
function start() {
  if (playing || !['gait','trajectory'].includes(scene)) return;
  lab.querySelector('.kv-share-field').hidden = true;
  playing = true;
  text($('play'),playLabel());
  if (scene === 'trajectory' && values.phase === 100) change({phase:0},false);
  last = performance.now();
  let phase = values.phase;
  function tick(now) {
    if (!playing) return;
    const elapsed = (now-last)/1000;
    if (elapsed >= 1/32) {
      last = now;
      const increment = elapsed / values.period;
      phase += 100*increment;
      if (scene === 'gait') {
        phase %= 100;
        travel += values.stride * increment / (values.duty/100);
      } else phase = Math.min(phase,100);
      values.phase = Math.round(phase*10)/10;
      redraw(['phase']);
      if (phase === 100) { stop(); return; }
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}

selections.forEach(button => button.addEventListener('click', () => {
  if (scene === button.dataset.scene) return;
  stop();
  openScene(button.dataset.scene);
  writeUrl(true);
}));
window.addEventListener('popstate', restore);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
window.addEventListener('pagehide', () => stop(false));

$('reset').addEventListener('click', () => {
  stop(false);
  if (view) view.manualView = false;
  change(readState(new URLSearchParams({scene})).values);
  view?.fit('home');
  notify('已恢复初始参数和视角');
});
$('share').addEventListener('click', async () => {
  stop();
  const href = sceneUrl(location.href, scene, values, true);
  const box = lab.querySelector('.kv-share-field');
  try {
    await navigator.clipboard.writeText(href);
    box.hidden = true;
    notify('已复制当前实验和参数');
  } catch {
    const input = box.querySelector('input');
    box.hidden = false;
    input.value = href;
    input.focus();
    input.select();
  }
});

cameraTools.forEach(button => {
  button.disabled = true;
  button.addEventListener('click',() => {
    if (button.dataset.camera) view.fit(button.dataset.camera);
    else {
      view.labels = !view.labels;
      button.setAttribute('aria-pressed',String(view.labels));
      view.invalidate();
    }
  });
});

document.addEventListener('lab-pause', () => stop(false));
restore();
const viewport = $('view');
async function loadRenderer() {
  const notice = viewport.querySelector('.kv-loading');
  try {
    const { View } = await import('./view.js');
    view = new View(viewport,change);
    redraw();
    cameraTools.forEach(button => button.disabled = false);
  } catch (err) {
    console.error(err);
    view = null;
    text(notice,'三维模型暂未载入。可继续调整参数、查看计算结果或刷新页面重试。');
  }
}

if ('IntersectionObserver' in window) {
  let started = false;
  new IntersectionObserver(entries => {
    const visible = entries.some(entry => entry.isIntersecting);
    if (!visible) { stop(); return; }
    if (!started) { started = true; loadRenderer(); }
  }, { rootMargin:'180px' }).observe(lab);
} else loadRenderer();
