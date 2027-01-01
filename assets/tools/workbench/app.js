import {bindScrubber} from '../../ui/plot.js';
import {button, node, slider, toolbar, watchPalette, arrowNavigation, fillRange, text as set} from '../../ui/lab.js';
import {pid, pendulum, stepPendulum, kalman, search, gridPreset, mapCode, readMap, COLS, ROWS} from './model.js';
import {cellAt, paint} from './draw.js';

const lab=document.querySelector('#workbench');
const el=id=>document.getElementById(id);
const $=id=>el('wb-'+id);
const plot=$('plot'), scrub=$('time'), play=$('play'), status=el('kv-status');
const {tabs, select, notify, clearLink}=toolbar(lab,()=>{
  if(scene!=='pendulum'&&raf){pause();render();}
  return stateUrl(true,true);
});

const scenes={
  pid:{
    title:'怎样更快到达 1 米？',
    legend:['位置','目标','4 s 加载'],
    fields:{
      kp:['比例 Kp',24,0,80,1],ki:['积分 Ki',8,0,50,1],
      kd:['微分 Kd',5,0,20,.1],load:['额外负载',2,0,6,.5,' N'],
      anti:['抑制积分饱和',1]
    },
    presets:[['仅比例',{kp:24,ki:0,kd:0}],['快速收敛',{kp:36,ki:12,kd:8}],['强积分',{kp:35,ki:50,kd:1}]],
    note:'虚线是 1 米目标。沿曲线拖动，读出每一刻的位置和推力。改参数后会重新算完 10 秒。',
    metrics:['位置','驱动力','最大超调','末端误差']
  },
  kalman:{
    title:'测量值和估计值，谁更接近真值？',
    legend:['估计','真值','测量'],
    fields:{noise:['噪声标准差 σ',.32,.05,1,.01,' m'],q:['过程方差 Q',.01,.0001,.1,.0001],r:['测量方差 R',.1,.0001,1,.0001],seed:['样本种子',3,1,99,1]},
    presets:[['匹配 R',()=>({r:values.noise**2})],['更跟手',{q:.08,r:.02}],['更平滑',{q:.0003,r:.3}],['换一组噪声',()=>({seed:values.seed%99+1})]],
    note:'沿曲线拖动，看每一刻的估计值。固定种子可以重复使用同一组噪声。误差越小，整段曲线越接近真值。',
    metrics:['估计位置','当前增益','测量误差','滤波误差']
  },
  pendulum:{
    title:'能把摆杆扶回竖直吗？',
    legend:['小车','摆端','角度历史'],
    fields:{angle:['初始角度',8,-35,35,1,'°'],gain:['角度增益 Kθ',26,0,50,.5],rate:['角速度增益 Kω',6,0,16,.1],push:['扰动强度',.8,.2,3,.1,' rad/s'],feedback:['开启反馈',1]},
    presets:[['向左推',()=>impulse(-1)],['向右推',()=>impulse(1)],['稳定增益',{gain:26,rate:6,feedback:1}]],
    note:'点击播放或直接轻推摆杆。底部曲线显示最近 6 秒的倾角，超出 ±0.5 rad 的部分截断显示。改变初始角度可重新开始。',
    metrics:['倾角','角速度','小车位置','加速度']
  },
  astar:{
    title:'画一道墙，最短路会怎么变？',
    legend:['已访问','路径','待检查'],
    fields:{speed:['搜索速度',45,5,180,5,' 格/s']},
    presets:[['绕行地图',()=>newGrid(0)],['完全阻断',()=>newGrid(1)],['清空障碍',()=>newGrid(2)]],
    note:'S 是起点，G 是终点。在网格上按住拖动画墙或擦除。起点和终点可单独移动。点击单步，观察本轮取出的格子。',
    metrics:['已访问','待检查','当前 g + h','最短步数']
  }
};
const memory=new Map();
let scene,spec,values,data,map,brush,cursor,current=0,end=0;
let raf=0,clock=0,acc=0,trail=[],painting=false;
const fixed=(x,n=2)=>Math.abs(x)<.5*10**(-n)?(0).toFixed(n):x.toFixed(n);

function stateUrl(full=false,withSample=false){
  const url=new URL(location.href);
  url.searchParams.set('scene',scene);
  for(const scene of Object.values(scenes))for(const key in scene.fields)url.searchParams.delete(key);
  url.searchParams.delete('map');
  url.searchParams.delete('sample');
  if(withSample && scene!=='pendulum')url.searchParams.set('sample',current);
  for(const [key,v] of Object.entries(values))if(v!==spec.fields[key][1])url.searchParams.set(key,v);
  if(scene==='astar')url.searchParams.set('map',mapCode(map));
  if(full){url.searchParams.delete('embed');url.hash='';}
  return url.href;
}
function sync(push=false){
  clearLink();
  if(window.parent!==window)return;
  history[push?'pushState':'replaceState'](null,'',stateUrl());
}
function fields(){
  const target=$('controls');
  target.replaceChildren();
  if(scene==='astar'){
    const bar=document.createElement('div');bar.className='ui-segment';
    bar.setAttribute('role','group');bar.setAttribute('aria-label','选择画笔');
    for(const tool of ['画墙','擦除','起点','终点']){
      const b=button(bar,'',tool,()=>{
        brush=tool;
        for(const choice of bar.children)choice.setAttribute('aria-pressed',String(choice===b));
      });
      b.setAttribute('aria-pressed',String(brush===tool));
    }
    arrowNavigation(bar);
    target.append(bar);
  }
  for(const [key,[name,,min,max,step,unit='']] of Object.entries(spec.fields)){
    function update(n) {
      values[key]=n;
      if(scene==='pendulum' && key!=='angle'){render();return;}
      if(scene!=='astar')recompute();
    }
    if(step){
      const setValue=slider(target,{
        id:'wb-'+key, label:name, min, max, step,
        format:v=>v+unit, input:update, commit:()=>sync(),
      });
      setValue(values[key]);
    }else{
      const row=node('label','wb-check',name);
      const input=node('input','ui-check');
      Object.assign(input,{type:'checkbox',id:'wb-'+key,checked:!!values[key]});
      input.oninput=()=>update(Number(input.checked));
      input.onchange=()=>sync();
      row.append(input);
      target.append(row);
    }
  }
}

function activate(id, params=new URLSearchParams()){
  pause();
  scene=Object.hasOwn(scenes,id)?id:'pid';spec=scenes[scene];values={};
  lab.dataset.active=scene;
  for(const [key,[,initial,min,max,step]] of Object.entries(spec.fields)){
    const n=Number(params.get(key));
    values[key]= !params.get(key)||!Number.isFinite(n)?initial:step?
      Number((Math.round(Math.min(max,Math.max(min,n))/step)*step).toFixed(5)):Number(n===1);
  }
  brush='画墙';painting=false;map=readMap(params.get('map'));cursor=map.start;
  select(scene);

  $('prompt').textContent=spec.title;el('kv-note').textContent=spec.note;
  $('legend').replaceChildren(...spec.legend.map(t=>{
    const el=document.createElement('span');el.textContent=t;return el;
  }));
  const grid=scene==='astar';
  plot.setAttribute('role',grid?'application':'img');plot.tabIndex=grid?0:-1;
  plot.setAttribute('aria-label',grid?'路径地图，方向键移动光标，空格使用画笔':
    spec.title+(scene==='pendulum'?'':' 可在曲线上拖动或用下方进度条选择时间。'));
  scrub.hidden=scene==='pendulum';$('step').textContent=grid?'单步':scene==='pendulum'?'+0.1 秒':'+0.5 秒';
  el('kv-presets').replaceChildren();
  for(const [name,action] of spec.presets)button(el('kv-presets'),'ui-action',name,()=>{
    const patch=typeof action==='function'?action():action;
    if(!patch)return;
    Object.assign(values,patch);fields();recompute();sync();
  });
  el('kv-readings').replaceChildren(...spec.metrics.map(label=>{
    const block=document.createElement('div'),name=document.createElement('span');
    name.textContent=label;block.append(name,document.createElement('b'));return block;
  }));
  fields();recompute();
  if(scene!=='pendulum' && /^\d{1,4}$/.test(params.get('sample'))) {
    seek(Math.min(end,Number(params.get('sample'))));
  }
}
function pause(){
  cancelAnimationFrame(raf);raf=0;acc=0;
  play.textContent='播放';play.setAttribute('aria-pressed','false');
}
function recompute(){
  pause();trail=[];current=0;
  if(scene==='pendulum'){
    data=pendulum(values.angle);end=Infinity;trail=[[0,data.theta]];
  }else if(scene==='astar'){
    data=search(map);end=data.steps.length;
  }else{
    data=(scene==='pid'?pid:kalman)(values);
    current=end=data.rows.length-1;
  }
  scrub.max=Number.isFinite(end)?end:1;
  render();
}
function render(){
  paint(plot,scene,data,current,map,cursor,trail);
  const grid=scene==='astar', live=scene==='pendulum';
  let read, message;
  if(!live)scrub.value=current;
  if(grid){
    const step=data.steps[current-1],done=current===end;
    message=done?(data.path.length?'已找到最短路':'终点不可达'):current?'逐格搜索':'编辑地图';
    read=[current,step?.frontier.length??1,step?step.g+' + '+step.h:'—',done&&data.path.length?data.path.length-1:'—'];
    set($('now'),current+' / '+end);
  }else if(live){
    const {t,theta,omega,x,a,fallen}=data;
    message=fallen?(Math.abs(x)>=2.5?'超出轨道':'摆杆倒下'):!values.feedback?'反馈关闭':Math.abs(a)>=10?'驱动饱和':'反馈控制';
    read=[fixed(theta*180/Math.PI,1)+'°',fixed(omega)+' rad/s',fixed(x)+' m',fixed(a,1)+' m/s²'];
    set($('now'),fixed(t,1)+' s');
  }else{
    const row=data.rows[current], m=data.metrics;
    message=scene==='pid'?(Math.abs(row[2])>=12?'推力饱和':'位置跟踪'):'位置估计';
    read=scene==='pid'?[fixed(row[1],3)+' m',fixed(row[2],1)+' N',fixed(m[0],1)+'%',fixed(m[1],1)+'%']:
      [fixed(row[3],3)+' m',fixed(row[4],3),fixed(m[0],3)+' m',fixed(m[1],3)+' m'];
    set($('now'),fixed(row[0])+' s');
  }
  if(!live) fillRange(scrub, grid?current+' / '+end+' 格':$('now').textContent);
  set(status,message);
  status.classList.toggle('kv-warning',!!data.fallen||(grid&&current===end&&!data.path.length));
  read.forEach((v,i)=>set(el('kv-readings').children[i].lastChild,String(v)));
  set(play,raf?'暂停':(current===end||data.fallen)?'回放':current?'继续':'播放');
}
function advance(n){
  if(scene==='pendulum'){
    for(let j=0;j<n&&!data.fallen;j++){
      stepPendulum(data,values);current++;
      if(current%4===0)trail.push([data.t,data.theta]);
    }
    trail=trail.filter(([t])=>data.t-t<=6);
  }else current=Math.min(end,current+n);
  if(current===end||data.fallen)pause();
  render();
}
function start(){
  if(raf)return;
  clearLink();
  if(data.fallen)recompute();
  if(current===end)current=0;
  clock=performance.now();
  function tick(now){
    const fps=scene==='pendulum'?240:scene==='astar'?values.speed:end/10;
    acc+=Math.min(.12,(now-clock)/1000)*fps;
    clock=now;
    const steps=Math.floor(acc);
    if(steps){acc-=steps;advance(steps);}
    if(raf)raf=requestAnimationFrame(tick);
  }
  raf=requestAnimationFrame(tick);
  play.setAttribute('aria-pressed','true');render();
}
function impulse(sign){
  if(data.fallen)recompute();
  data.omega+=sign*values.push;
  start();render();
}
function newGrid(id){
  map=gridPreset(id);cursor=map.start;recompute();sync();
}
function edit(i,update=true){
  if(i<0)return;
  cursor=i;
  if(brush==='起点'||brush==='终点'){
    if(i===map.start || i===map.end)return;
    map[brush==='起点'?'start':'end']=i;map.walls.delete(i);
  }else{
    if(i===map.start||i===map.end)return;
    const draw=brush==='画墙';
    if(map.walls.has(i)===draw)return;
    if(draw)map.walls.add(i);else map.walls.delete(i);
  }
  if(update)recompute();
  return true;
}
plot.onpointerdown=e=>{
  if(scene!=='astar'||e.button!==0)return;
  const i=cellAt(plot,e.clientX,e.clientY);if(i<0)return;
  painting=true;plot.setPointerCapture(e.pointerId);edit(i);
};
plot.onpointermove=e=>{
  if(!painting||scene!=='astar')return;
  const i=cellAt(plot,e.clientX,e.clientY);
  if(i<0||i===cursor)return;
  const x=cursor%COLS,y=Math.floor(cursor/COLS);
  const dx=i%COLS-x,dy=Math.floor(i/COLS)-y;
  const n=Math.max(Math.abs(dx),Math.abs(dy));
  // Fill every cell crossed by a fast swipe, then run A* once for this event.
  let dirty=false;
  for(let t=1;t<=n;t++){
    if(edit(Math.round(x+dx*t/n)+COLS*Math.round(y+dy*t/n),false))dirty=true;
  }
  if(dirty)recompute();
};
plot.onlostpointercapture=()=>{if(painting){painting=false;sync();}};
plot.onkeydown=e=>{
  if(scene!=='astar')return;
  const arrow={ArrowUp:-COLS,ArrowDown:COLS,ArrowLeft:-1,ArrowRight:1}[e.key];
  if(e.key===' '||e.key==='Enter'){if(edit(cursor,false)){recompute();sync();}e.preventDefault();return;}
  else if(arrow){
    const next=cursor+arrow;
    if(next>=0&&next<COLS*ROWS && Math.abs(next%COLS-cursor%COLS)<=1)cursor=next;
  }else return;
  e.preventDefault();render();
};
plot.onfocus=plot.onblur=()=>render();
play.onclick=()=>{if(raf){pause();render();}else start();};
$('step').onclick=()=>{
  clearLink();pause();
  if(current===end||data.fallen)recompute();
  if(current===end)current=0;
  advance(scene==='pendulum'?24:scene==='astar'?1:end/20);
};
function seek(n){
  if(!raf && current===n)return;
  clearLink();pause();current=n;render();
}
scrub.oninput=()=>seek(scrub.valueAsNumber);
bindScrubber(plot,()=>scene==='pid'||scene==='kalman',ratio=>seek(Math.round(ratio*end)));
$('reset').onclick=()=>{activate(scene);sync();notify('已恢复初始参数');};

// Keep a draft for each tab without persisting anything to the browser profile.
// Opening a URL or using the back button still restores that entry verbatim.
for(const t of tabs)t.onclick=()=>{
  const next=t.dataset.scene;
  if(scene===next)return;
  memory.set(scene,new URL(stateUrl(false,true)).searchParams);
  activate(next,memory.get(next));
  sync(true);
};
function restore(){
  if(scene)memory.set(scene,new URL(stateUrl(false,true)).searchParams);
  const params=new URLSearchParams(location.search);
  activate(params.get('scene'),params);
}
restore();
window.addEventListener('popstate',restore);
const suspend=()=>{if(raf){pause();render();}};
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();});
window.addEventListener('pagehide',suspend);
document.addEventListener('lab-pause',suspend);
new IntersectionObserver(([e])=>{if(!e.isIntersecting)suspend();}).observe(plot);
new ResizeObserver(render).observe(plot);
watchPalette(render);
