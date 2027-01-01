import { arm, gait, RAD } from './model.js';
import { IDS, prepareTree, editFrame, addFrame, removable, removeFrame, parents,
  cleanName, frameName, allNodes, frameTree } from './tf.js';
import { keyFor, trackedState } from './tracking.mjs';
import { SCENES, readState, sceneUrl, sanitize } from './state.js';

const $ = id => document.getElementById('kv-' + id);
const lab = document.getElementById('kinematics');
const compute = { arm, gait, frames:frameTree, trajectory: v => trackedState(v,tracks?.[v.preview]) };
const selections = lab.querySelectorAll('[data-scene]');
const cameraTools = lab.querySelectorAll('[data-camera], #kv-labels');
const frameTools = lab.querySelectorAll('[data-tf-mode]');
let frameMode = 'translate', selectFrame;
const memory = {};
const fields = {};
let scene, values, view, playing = false, frame = 0, last = 0, travel = 0;
let notifyTimer;
let worker, requested, solveTimer, tracks, solveError;

function formula(el, tex, fallback) {
  if (el.dataset.tex === tex && (tex || el.textContent === fallback)) return;
  delete el.dataset.rendered;
  el.dataset.tex = tex;
  el.textContent = fallback;
  window.__renderMath?.();
}

function comparison() {
  const largest = tracks ? Math.max(.001,...tracks.map(t=>t.rms)) : 1;
  [...$('comparison').children].forEach((row,i) => {
    row.classList.toggle('is-current',values.preview===i);
    text(row.querySelector('b'),tracks ? number(tracks[i].rms,2)+' cm' : '—');
    row.style.setProperty('--rms',(tracks ? tracks[i].rms*100/largest : 0)+'%');
  });
  text($('solver'), solveError ? '求解失败，暂时只显示目标路径。请重置或刷新重试。' :
    !tracks ? 'TinyMPC 正在计算两条轨迹…' :
    '当前方案最大误差为 '+number(tracks[values.preview].peak,2)+' cm。');
}

function requestTracks() {
  const key = keyFor(values);
  if (requested === key) return;
  requested = key;
  tracks = solveError = null;
  clearTimeout(solveTimer);
  const input = {...values};
  solveTimer = setTimeout(() => {
    const receive = data => {
      if (data.key !== requested) return;
      tracks = data.tracks;
      solveError = data.error;
      if (scene === 'trajectory') redraw([]);
    };
    try {
      if (!worker) {
        const url = new URL('track-worker.mjs',import.meta.url);
        url.search = new URL(import.meta.url).search;
        worker = new Worker(url,{type:'module'});
        worker.onmessage = event => receive(event.data);
        worker.onerror = () => {
          worker.terminate();
          worker = null;
          receive({key:requested,error:true});
        };
      }
      worker.postMessage({key,values:input});
    } catch {
      receive({key,error:true});
    }
  },45);
}

function number(value, decimals = 1) {
  return (Math.abs(value) < .5 * 10**(-decimals) ? 0 : value).toFixed(decimals);
}
function format(def, n) {
  const digits = Number.isInteger(def.step) ? 0 : def.step === .1 ? 1 : 2;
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
function makeHierarchy(tree, choose) {
  const panel=node('div','kv-hierarchy');
  panel.id='kv-tf-tree';
  panel.setAttribute('aria-labelledby','kv-prompt');
  const rows=new Map();
  let layout;
  function branch(frame,nodes) {
    const li=node('li');
    const id=frame.id;
    const row=id==='A' ? node('div','kv-tf-node') :
      button(li,'kv-tf-node','',()=>choose(id));
    if (id==='A') li.append(row);
    row.dataset.frame=id;
    const label=node('span','kv-tf-label');
    const point=node('small','kv-tf-point','P');
    const reference=node('small','kv-tf-reference','读数');
    row.append(node('b','',id),label);
    if (id==='A') row.append(node('small','kv-tf-fixed','固定'));
    row.append(point,reference);
    rows.set(id,{row,label,point,reference});
    const children=nodes.filter(n=>n.parent===id);
    if (children.length) {
      const list=node('ul');
      list.append(...children.map(child=>branch(child,nodes)));
      li.append(list);
    }
    return li;
  }
  panel.addEventListener('keydown',event=>{
    const id=event.target.dataset.frame;
    if (!id) return;
    const siblings=[...panel.querySelectorAll('button')];
    const index=siblings.indexOf(event.target);
    const up=tree.nodes.find(n=>n.id===id).parent;
    const down=tree.nodes.find(n=>n.parent===id);
    const next={
      ArrowUp:siblings[index-1], ArrowDown:siblings[index+1],
      ArrowLeft:up!=='A' && rows.get(up).row, ArrowRight:down && rows.get(down.id).row,
      Home:siblings[0], End:siblings.at(-1),
    }[event.key];
    if (next?.focus) { event.preventDefault(); next.focus(); }
  });
  function sync(nodes) {
    const key=nodes.map(n=>n.id+n.parent).join();
    if (key!==layout) {
      layout=key;
      rows.clear();
      const list=node('ul');
      list.append(branch(nodes[0],nodes));
      panel.replaceChildren(list);
    }
    for (const n of nodes) {
      const {row,label,point,reference}=rows.get(n.id);
      const source=tree.source===n.id, target=tree.target===n.id;
      text(label,n.name);
      point.hidden=!source;
      reference.hidden=!target;
      const description=[frameName(n),n.parent?'父坐标系 '+n.parent:'固定坐标系',
        source?'点 P 所在系':'',target?'读数坐标系':''].filter(Boolean).join('，');
      row.title=description;
      if (n.parent) {
        row.setAttribute('aria-label',description);
        row.setAttribute('aria-pressed',String(n.id===tree.edit));
      }
    }
    const {row}=rows.get(tree.edit);
    // Reveal the selected row without moving the page or the sticky viewport.
    const box=panel.getBoundingClientRect();
    const item=row.getBoundingClientRect();
    if (item.top<box.top+4) panel.scrollTop+=item.top-box.top-4;
    if (item.bottom>box.bottom-4) panel.scrollTop+=item.bottom-box.bottom+4;
  }
  return {panel,sync};
}

function makeTreeEditor() {
  const tree = prepareTree(values);
  const el = node('div','kv-tree');
  const pair = node('div','kv-tf-row kv-tf-pair');
  const branch = node('div','kv-tf-row kv-edge');
  const tools = $('tf-tools');
  tools.replaceChildren();
  $('tf-pick').replaceChildren();
  selectFrame = id=>{
    if (id===tree.edit) return;
    editFrame(values,id);
    refresh();
  };
  const hierarchy=makeHierarchy(tree,selectFrame);
  const pick = (row,id,label,select)=>{
    const field = node('label','',label);
    const menu = node('select');
    menu.id = 'kv-tf-'+id;
    menu.addEventListener('change',()=>{select(menu.value);refresh();});
    field.append(menu);
    row.append(field);
    return (nodes,key)=>{
      menu.replaceChildren(...nodes.map(n=>{
        const desc=id==='edit' ? n.parent+' → '+frameName(n) : frameName(n);
        const opt=node('option','',desc);
        opt.value=n.id;
        return opt;
      }));
      menu.value=key;
    };
  };
  const active = ()=>tree.nodes.find(n=>n.id===tree.edit);
  const edit = pick($('tf-pick'),'edit','编辑',id=>editFrame(values,id));
  const plus = button(tools,'ui-action','＋ 新增 TF',()=>{
    if (!addFrame(values)) return;
    refresh();
  });
  plus.id = 'kv-tf-add';
  const remove = button(tools,'ui-action','删除',()=>{
    if (!removeFrame(values)) return;
    refresh();
    hierarchy.panel.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  });
  remove.id = 'kv-tf-remove';
  const parent = pick(branch,'parent','父坐标系',id=>{active().parent=id;});
  const label = node('label','','名称');
  const name = node('input');
  name.id = 'kv-tf-name';
  name.type = 'text';
  name.maxLength = 16;
  name.autocomplete = 'off';
  name.addEventListener('change',()=>{
    active().name=cleanName(name.value);
    refresh();
  });
  name.addEventListener('keydown',e=>{
    if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); name.blur(); }
  });
  label.append(name);
  branch.append(label);
  const source = pick(pair,'source','点 P 所在系',id=>{tree.source=id;});
  pair.append(node('span','','→'));
  const target = pick(pair,'target','读数坐标系',id=>{tree.target=id;});
  el.append(hierarchy.panel,branch);
  $('controls').append(el);
  function sync() {
    const nodes=allNodes(tree);
    hierarchy.sync(nodes);
    edit(tree.nodes,tree.edit);
    parent(parents(tree),active().parent);
    name.value=active().name;
    name.placeholder=tree.edit==='B' ? '例如 底座' : '例如 相机';
    source(nodes,tree.source);
    target(nodes,tree.target);
    plus.disabled=tree.nodes.length>=IDS.length;
    plus.setAttribute('aria-label','新增 TF，当前父坐标系 '+tree.edit);
    plus.title=plus.disabled ? '已达 '+IDS.length+' 个变换' : '在 '+tree.edit+' 下新建子坐标系';
    remove.disabled=!removable(tree);
    remove.title=tree.edit==='B'?'保留基础坐标系 B':remove.disabled?'先移走或删除子坐标系':'删除坐标系 '+tree.edit;
  }
  function refresh() {
    sync();
    lab.querySelector('.kv-share-field').hidden = true;
    redraw();
    // Keep the chosen zoom when renaming a frame or switching tree nodes.
    if (view?.manualView) view.keepFrameVisible();
    writeUrl();
  }
  sync();
  return pair;
}

function controls() {
  $('controls').replaceChildren();
  $('presets').replaceChildren();
  const spec = SCENES[scene];
  text($('prompt'),spec.prompt);
  if (scene === 'gait' || scene === 'trajectory') makePlayer();
  $('tf-bar').hidden=$('tf-tools').hidden=scene!=='frames';
  selectFrame=null;
  const pair = scene==='frames' && makeTreeEditor();
  const details = node('details','kv-point');
  details.append(node('summary','','局部点 P 的位置'));
  const groups = {};
  for (const [key, def] of Object.entries(spec.controls)) {
    if (scene==='frames' && key==='reference') {
      fields.reference=()=>{};
      continue;
    }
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
  if (scene === 'frames') $('controls').append(pair,details);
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
  if (s.inside) {
    formula($('cosine'),'','目标离底座轴线不足 13.4 cm，手腕放不下。');
  } else if (warning) {
    const comparison = s.distance<3.3 ? '<3.3' : '>81.7';
    formula($('cosine'),String.raw`d=${number(s.distance,3)}${comparison}\,\mathrm{cm}`,'肩到腕的距离超出范围');
  } else {
    const d = number(s.distance,2), c = number(s.cosine,4);
    formula($('cosine'),String.raw`d=${d}\,\mathrm{cm}\quad\cos q_3=${c}`,
      'd = '+d+' cm，cos q₃ = '+c);
  }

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
  formula($('speed'),String.raw`\frac{${stride}}{${number(duty/100,2)}\times ${number(period,2)}}\approx ${number(s.speed,2)}\,\mathrm{cm/s}`,number(s.speed,2)+' cm/s');
  text($('note'),'弧线描出足端轨迹。' + (s.contacts === 4 ? '四个落脚点围出支撑面。' :
    s.contacts === 2 ? '支撑区域收缩成一条对角线。' : '四脚离地，当前没有支撑区域。'));
}

function showTrajectory(s) {
  $('status').classList.toggle('kv-warning',!s.reachable || !!solveError);
  const plan = !tracks ? (solveError ? '仅显示目标' : '计算中') : values.preview ? '预瞄 0.3 秒' : '只看当前';
  text($('status'),(s.segment ? 'B → C' : 'A → B') + ' · ' + (s.reachable ? plan : '目标越界'));
  showReadings([['用时',number(values.phase * values.period / 100,2)+' s'],
    ['目标速度',number(s.speed)+' cm/s'],['目标高度',number(s.target[2])+' cm'],
    ['末端误差',tracks ? number(s.residual,2)+' cm' : '—']]);
  text($('note'),solveError ? 'TinyMPC 未完成求解，暂时只回放目标。' :
    !s.reachable ? '目标伸得太远了，试试降低途经点 B。' :
    '黄点是目标，青点是末端。拖到 50%，切换预瞄看差距。');
}

function showFrames(s) {
  const {source,target,reading:p,edit} = s;
  text($('status'),view?.handles.feedback ||
    '拖动 '+edit.id+(frameMode==='rotate' ? ' 的圆环旋转' : ' 的箭头平移'));
  showReadings([['参考系', target.id], ...p.map((val,i) => ['P 的 ' + 'XYZ'[i],number(val,2)+' cm'])]);
  const rows = s.R.map((r,i) => [...r,s.t[i]]).concat([[0,0,0,1]]);
  const cells = rows.map((row,i) => row.map((v,j) => number(v,i===3 ? 0 : j<3 ? 2 : 1)));
  formula($('matrix'),'\\begin{bmatrix}'+cells.map(row=>row.join('&')).join('\\\\')+'\\end{bmatrix}',
    cells.map(row=>row.join(' ')).join('\n'));
  text($('direction'),source.id+' 到 '+target.id+' 的齐次变换');
  const triple = p => '(' + p.map(v => number(v,1)).join(', ') + ') cm';
  text($('back'),frameName(target)+' 中的 P '+triple(p));
  text($('chain'),source.id===target.id ? '两个坐标系相同，变换矩阵就是单位矩阵。' :
    '换算路径  '+s.route.join(' → ')+'。右侧一列是平移量，单位为厘米。');
  text($('note'),frameMode==='rotate' ?
    '红、绿、蓝三条环分别绕 '+edit.id+' 的 X、Y、Z 轴转动。试试拖蓝环，看子坐标系怎么跟着转。' :
    '红、绿、蓝分别对应 X、Y、Z。沿 '+edit.id+' 的轴移动时，上面的平移量按父坐标系 '+edit.parent+' 计算。');
}

function redraw(keys = Object.keys(SCENES[scene].controls)) {
  for (const key of keys) fields[key]();
  if (scene === 'trajectory') {
    requestTracks();
    if (keys.length !== 1 || keys[0] !== 'phase') comparison();
  }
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
  view?.handles.cancel();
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
window.addEventListener('pagehide', () => {
  view?.handles.cancel();
  stop(false);
});

$('reset').addEventListener('click', () => {
  stop(false);
  if (view) view.manualView = false;
  if (solveError) requested = null;
  const defaults=readState(new URLSearchParams({scene})).values;
  if (scene==='frames') {
    setFrameMode('translate');
    openScene(scene,defaults);
    writeUrl();
  } else change(defaults);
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

function setFrameMode(mode) {
  view?.handles.cancel();
  frameMode=mode;
  frameTools.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.tfMode===mode)));
  if (view) view.handles.setMode(mode);
  if (scene==='frames') {
    redraw([]);
    if (view?.manualView) view.keepFrameVisible();
  }
}
frameTools.forEach(el=>el.addEventListener('click',()=>setFrameMode(el.dataset.tfMode)));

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
    view = new View(viewport,change,id=>selectFrame?.(id));
    view.handles.setMode(frameMode);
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
