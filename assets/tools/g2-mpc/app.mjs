import {bindScrubber} from '../../ui/plot.js';
import {readInputs, writeInputs, shareLink, followControls, fillRange, fitChoice, watchPalette,
  arrowNavigation, node, text} from '../../ui/lab.js';
import {buildView,schematic} from './view.mjs';
import {methods,modes,labels,fmt,compareText,drawChart,traceCsv,reading,speedUnit,chartWindow} from './report.mjs';

const $=id=>document.getElementById('g2-'+id);
const all=s=>Array.from(document.querySelectorAll(s));
const form=$('settings'), timeline=$('time'), canvas=$('trace'), status=$('status');
const wait=$('wait'), runButton=$('run'), fault=$('fault');
const params=new URLSearchParams(location.search),embedded=params.get('embed')==='1';
const weightInputs=all('.g2-weight input[type=range]');
const tuning={normal:weightInputs.map(x=>Number(x.defaultValue)),track:[9,.08,.22,.5],smooth:[1,.2,1,8]};
const sharedFields=()=>[...form.querySelectorAll('input[name]'),$('metric'),$('tolerance')];
const {clearLink}=shareLink($('lab'),()=>{
  playing(false);
  const url=new URL(location.pathname,location.origin),p=url.searchParams;
  p.set('group',selected);p.set('frame',index);p.set('controller',method);
  if(metric!=='err')p.set('trace',metric);
  if(metric==='speed')p.set('axis',axis);
  if(zoom){p.set('zoom','1');p.set('from',range.start);}
  const panel=form.querySelector('[role=tabpanel]:not([inert])');
  if(panel)p.set('panel',panel.id.slice(3));
  writeInputs(p,sharedFields());
  return url.href;
},'已复制当前帧、控制器和实验参数');
const names=['底盘 X','底盘 Y','偏航','腰腿 1','腰腿 2','腰腿 3','腰部侧倾','腰部旋转',
  ...['左臂','右臂'].flatMap(side=>Array.from({length:7},(_,i)=>side+' '+(i+1)))];
let selected=modes.includes(params.get('group'))?params.get('group'):'mobile';
let method=params.get('controller')==='qp'?'qp':'mpc';
let metric=['slew','speed'].includes(params.get('trace'))?params.get('trace'):'err';
let axis=/^\d{1,2}$/.test(params.get('axis'))&&Number(params.get('axis'))<22?Number(params.get('axis')):4;
let zoom=params.get('zoom')==='1',range;
let batch={mpc:{},qp:{},baseline:{}},index=0, animating=false, active=true, pending=false, changed=false;
let view,meta,cases,settings,worker,request=0,lastStamp,raf=0,resumeFrame=null,firstResult=true;
const seconds=n=>n.toFixed(2);
const byMode=()=>batch[method][selected];
const available=(key,mode=selected)=>batch[key][mode];
const weightValues=()=>weightInputs.map(x=>x.valueAsNumber);
const defaultHint='选择预设会自动计算。手动调整后点「计算并对比」。';

function asset(name){
  const url=new URL(name,import.meta.url);
  url.search=new URL(import.meta.url).search;
  return url;
}
const getJSON=async name=>{
  const r=await fetch(asset(name));
  if(!r.ok)throw Error('资源不可用 '+name);return r.json();
};
function progress(text,amount){
  wait.hidden=false;
  wait.querySelector('span').textContent=text;
  const p=wait.querySelector('progress');
  if(amount==null)p.removeAttribute('value');else p.value=amount;
}
function errorMessage(message){
  fault.textContent=message;
  fault.hidden=!message;
}
function fail(e) {
  playing(false);
  worker?.terminate();
  worker=null;
  pending=false;
  changed=true;
  controls(true);
  runButton.disabled=false;
  runButton.textContent=view?'重试计算':'重新加载实验';
  all('[data-preset],[data-tune],#g2-reset').forEach(b=>b.disabled=!view);
  compare();
  wait.hidden=true;
  status.textContent=view?'计算中断，可以重试':'模型加载中断，可以重试';
  $('decision').textContent='本轮未完成，重试后再对比误差。';
  $('locate').hidden=true;
  errorMessage((e.message||String(e))+' 请检查网络后重试。');
}

function panel(name){
  if(!['path','weights','advanced'].includes(name))return;
  for(const el of all('.g2-tabs button')){
    const on=el.id==='g2-tab-'+name;
    el.setAttribute('aria-selected',String(on));el.tabIndex=on?0:-1;
    const group=document.getElementById(el.getAttribute('aria-controls'));
    group.inert=!on;group.hidden=false;
  }
  clearLink();
}
function weightControls(){
  for(const range of weightInputs){
    const item=range.parentElement;
    const edit=document.createElement('input');
    edit.type='number';edit.inputMode='decimal';edit.required=true;
    edit.setAttribute('aria-label',item.querySelector('label').textContent+' 数值');
    edit.setAttribute('aria-describedby','g2-weight-help');
    for(const key of ['min','max','step','defaultValue'])edit[key]=range[key];
    edit.addEventListener('invalid',()=>panel('weights'));
    edit.addEventListener('input',()=>{if(edit.validity.valid)range.value=edit.value;});
    range.before(edit);
  }
}
function fields(source){
  for(const range of form.querySelectorAll('input[type=range]')){
    const unit=range.dataset.unit;
    if(unit){
      const output=range.parentElement.querySelector('output');
      const n=range.name==='preview'?20*range.valueAsNumber:range.value;
      output.value=n+(unit==='°'?'':' ')+unit;
      fillRange(range,output.value);
    } else {
      const edit=range.previousElementSibling;
      // Do not reformat an in-progress decimal or silently accept an invalid value.
      if(!source||source===range)edit.value=range.value;
      fillRange(range,range.value);
    }
  }
  for(const b of all('[data-tune]')){
    const values=tuning[b.dataset.tune];
    b.setAttribute('aria-pressed',String(weightValues().every((v,i)=>v===values[i])));
  }
  if(source?.closest('#g2-weights')){
    const help={
      qpos:'Q₁ 越大，越看重实际位置贴近逆解目标。',
      qaux:'Q₂ 管关节指令位置和底盘实测速度。调大后，偏离参考的代价更高。',
      qvel:'Q₃ 越大，越看重指令速度跟上参考速度。',
      rslew:'R 越大，越不愿突然加减速。试试从 2 调到 10，再看「指令变化」。'
    };
    const name=source.parentElement.querySelector('[type=range]')?.name;
    if(help[name])$('weight-help').textContent=help[name];
  }
}
function current(){
  const v=k=>form.elements[k].valueAsNumber;
  return {dx:v('dx')/100,dy:v('dy')/100,dz:v('dz')/100,yaw:v('yaw'),seconds:v('seconds'),
    cost:v('cost'),look:v('preview'),lag:form.elements.lag.checked?2:1,
    budget:form.elements.extend.checked?4000:400,weights:weightValues()};
}
function preset(key) {
  const item=cases.find(x=>x.key===key)||cases[2];
  for(const k of ['dx','dy','dz','yaw','seconds'])form.elements[k].value=item[k]*(k[0]==='d'?100:1);
  presetLabel();fields();
}
function presetLabel(){
  const task=current();
  all('[data-preset]').forEach(el=>{
    const c=cases.find(x=>x.key===el.dataset.preset);
    el.setAttribute('aria-pressed',String(['dx','dy','dz','yaw','seconds'].every(k=>task[k]===c[k])));
  });
}
function controls(disabled){
  for(const key of ['play','prev','time','next','chart-prev','chart-next','zoom','share','download'])$(key).disabled=disabled;
  $('share').disabled=$('download').disabled=disabled||changed;
  for(const b of all('[data-method]'))b.disabled=disabled||!available(b.dataset.method);
  for(const b of all('[data-mode-id]'))b.disabled=disabled||!available(method,b.dataset.modeId);
  for(const b of all('#g2-rows button,#g2-methods button'))b.disabled=disabled||b.hasAttribute('data-failed');
}
function drawPlot(){
  if(!byMode())return;
  range=chartWindow(byMode(),index,zoom,range);
  drawChart(canvas,$('lab'),available('mpc'),available('qp'),metric,index,axis,range);
}
function compare(){
  const position=metric==='err',speed=metric==='speed';
  for(const b of all('[data-trace]'))b.setAttribute('aria-pressed',String(metric===b.dataset.trace));
  $('unit').textContent=position?'RMS · mm':speed?speedUnit(axis):'RMS · %';
  $('axis-box').hidden=!speed;
  $('ik-key').hidden=!position&&!speed;
  $('ref-title').textContent=speed?'参考速度':'逆解残差';
  canvas.setAttribute('aria-label',(position?'双手位置误差，单位毫米。':speed?names[axis]+' 的指令与参考速度。':'指令速度的每拍变化，占速度上限的百分比。')+
    '沿曲线拖动，或用时间轴选择对应帧。');
  $('gap').hidden=true;
  if(pending||changed||!byMode()){
    $('delta').textContent=pending?'正在计算两种控制器的轨迹':changed?'参数已变，下面仍为上次结果。':'本次没有可用的轨迹。';
    return;
  }
  const {text:summary,frame}=compareText(available('mpc'),available('qp'),metric,axis);
  $('delta').textContent=summary;
  if(frame!=null){
    $('gap').hidden=false;
    $('gap').textContent='定位最大差距 · '+seconds(byMode().frames[frame].t)+' s';
    $('gap').onclick=()=>{
      if(pending||changed)return;
      range=null;seek(frame);
      if(canvas.getBoundingClientRect().top<72)$('comparison').scrollIntoView({block:'start',behavior:'instant'});
    };
  }
}

function joints(){
  if(!byMode()||!document.querySelector('.g2-more').open)return;
  const f=byMode().frames[index],s=byMode().summary;
  $('extra').textContent='当前逆解残差 '+fmt(f.ikErr)+' mm，双手间距误差 '+fmt(f.spacing)+' mm。运动段姿态 RMS '+
    s.angle_rms_deg.toFixed(3)+'°，最小支撑余量 '+fmt(s.com_margin_mm)+' mm，两臂包围球最小净距 '+fmt(s.arm_pair_gap_mm)+
    ' mm。'+(method==='mpc'?'共 '+s.total_axis_samples.toLocaleString('zh-CN')+' 个单轴子问题，单轴最多迭代 '+s.max_iterations+' 轮。':
      '每拍解 '+({arms:2,upper:3,mobile:4})[selected]+' 组 QP，每组最多迭代 '+s.max_iterations+' 轮。')+
    '触及指令速度或加速度限制 '+s.limited_axis_samples+' 轴次。';
  const count=22-meta.offset[selected];
  if($('joints').rows.length!==count){
    $('joints').replaceChildren();
    for(let i=22-count;i<22;i++){
      const row=$('joints').insertRow();
      for(const val of [names[i],'','','',i<2?'m · m/s':i===2?'rad · rad/s':'rad'])row.insertCell().textContent=val;
    }
  }
  for(let i=22-count;i<22;i++){
    const cells=$('joints').rows[i-22+count].cells;
    cells[1].textContent=f.ref[i].toFixed(4);
    cells[2].textContent=f.q[i].toFixed(4);
    cells[3].textContent=f.c[i].toFixed(4);
  }
}
function show(i){
  const r=byMode();if(!r||!view)return;
  clearLink();
  const last=r.frames.length-1;index=Math.min(last,Math.max(0,Math.round(i)));
  const f=r.frames[index];
  timeline.max=last;timeline.value=index;
  fillRange(timeline,seconds(f.t)+' 秒');
  $('clock').value=seconds(f.t)+' / '+seconds(r.frames[last].t)+' s';
  text($('sample'),seconds(f.t)+' s · 第 '+index+' 拍');
  $('chart-prev').disabled=pending||index===0;
  $('chart-next').disabled=pending||index===last;
  $('zoom').setAttribute('aria-pressed',String(zoom));
  text($('zoom'),zoom?'查看整段':'放大 1 秒');
  text($('left'),fmt(f.errors[0]));text($('right'),fmt(f.errors[1]));
  text($('err'),fmt(reading(available('mpc'),index,metric,axis)));
  text($('qp-err'),fmt(reading(available('qp'),index,metric,axis)));
  text($('ik'),fmt(reading(r,index,metric,axis,true)));
  text($('com'),fmt(f.margin));text($('base'),fmt(f.path));
  text($('mark'),labels[method]+' · '+(index>r.n?'保持目标':'轨迹跟踪')+(view.type==='3D'?'':' · 投影'));
  view.draw(r.frames,index);$('viz').classList.add('g2-ready');drawPlot();joints();
}
function statusLine(){
  if(!settings||pending)return;
  status.textContent=changed?'参数已改，请重算':(method==='qp'?'只看下一拍 20 ms':'预瞄 '+settings.look*20+' ms')+
    ' · '+(settings.lag===1?'标称响应':'慢响应')+(method==='mpc'&&settings.budget>400?' · 4,000 轮上限':'');
}
function choose(mode,key=method){
  if(pending||!available(key,mode))return;
  const switchMethod=key!==method;
  selected=mode;method=key;
  const off=meta.offset[selected],menu=$('axis');
  if(axis<off)axis=off===8?11:4;
  if(menu.options.length!==22-off){
    menu.options.length=0;
    names.slice(off).forEach((label,i)=>menu.add(new Option(label,i+off)));
  }
  menu.value=String(axis);
  if(switchMethod||!$('rows').children.length)rows();
  methodRows();
  for(const el of all('[data-mode-id]'))el.setAttribute('aria-pressed',String(el.dataset.modeId===mode));
  for(const el of all('[data-method]'))el.setAttribute('aria-pressed',String(el.dataset.method===method));
  for(const row of all('#g2-rows [data-result],#g2-methods [data-key]')){
    const active=row.dataset.result===mode||row.dataset.key===method;
    row.classList.toggle('selected',active);
    row.querySelector('button')?.setAttribute('aria-pressed',String(active));
  }
  $('engine').textContent='MuJoCo 3.14 · '+(method==='qp'?'单步分部 QP':'TinyMPC');
  $('part').textContent=labels[selected];
  $('active').textContent=labels[method];
  controls(false);screenModes();compare();statusLine();seek(index);
}

function screenModes(){
  clearLink();
  const results=batch[method],metric=$('metric').value,limit=$('tolerance').valueAsNumber;
  const label=$('decision'),btn=$('locate');
  btn.hidden=true;
  if(pending||changed){label.textContent=pending?'正在重算候选轨迹':'设置已变，请重新计算。';return;}
  if(!(limit>0&&Number.isFinite(limit))){label.textContent='请填写大于零的误差上限。';return;}
  const valid=modes.filter(m=>results[m]);
  if(!valid.length){label.textContent='暂无有效轨迹。';return;}
  const match=valid.find(m=>results[m].summary[metric]<=limit);
  const best=match||valid.reduce((a,b)=>results[a].summary[metric]<=results[b].summary[metric]?a:b);
  const {frames,summary}=results[best],value=summary[metric];
  const peak=metric==='peak_hand_mm';
  const k=peak?frames.findIndex(f=>Math.max(...f.errors)===value):frames.length-1;
  const side=peak?(frames[k].errors[0]>=frames[k].errors[1]?'左手误差':'右手误差'):'双手 RMS';
  const delta=Math.abs(limit-value);
  const margin=delta===0?'正好达到上限':(match?'余量 ':'超出量 ')+(delta<.001?'不足 0.001':delta.toFixed(3))+' mm';
  label.textContent=(match?'优先看「':'未达标，最接近的是「')+labels[best]+'」。'+
    seconds(frames[k].t)+' s 时'+side+'为 '+value.toFixed(3)+' mm，'+margin+'。';
  btn.textContent=peak?'查看峰值帧 ↗':'查看保持结束帧 ↗';
  btn.hidden=false;
  btn.onclick=()=>{
    if(changed||pending)return;
    choose(best);seek(k);
    $('viz').scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
}
function resultRow(body,id,key,chooseRow){
  const row=body.insertRow();
  const name=node('button','',labels[key]);name.type='button';row.insertCell().append(name);
  row.dataset[id]=key;
  row.addEventListener('click',()=>{if(!name.disabled)chooseRow();});
  for(let i=0;i<5;i++)row.insertCell();
  return row;
}
function fillResult(row,values){
  const name=row.querySelector('button');
  if(name){
    name.toggleAttribute('data-failed',!values);
    name.disabled=!values;
  }
  if(!values){
    row.cells[1].colSpan=5;
    row.cells[1].textContent='未通过求解检查';
    while(row.cells.length>2)row.deleteCell(-1);
    return;
  }
  row.cells[1].removeAttribute('colspan');
  values.forEach((v,i)=>text(row.cells[i+1]||row.insertCell(),v));
}
function rows(){
  for(const mode of modes){
    const row=$('rows').querySelector('[data-result="'+mode+'"]')||
      resultRow($('rows'),'result',mode,()=>choose(mode));
    const s=available(method,mode)?.summary;
    fillResult(row,s&&[s.motion_rms_mm,s.settled_mm,s.peak_hand_mm,s.span_peak_mm,s.base_path_mm].map(fmt));
  }
}
function methodRows(){
  const body=$('methods');
  const baseline=available('baseline');
  for(const key of methods){
    if(!body.querySelector('[data-key="'+key+'"]'))resultRow(body,'key',key,()=>choose(selected,key));
  }
  const original=body.querySelector('.g2-baseline');
  if(!baseline)original?.remove();
  else if(!original){
    const row=body.insertRow();row.className='g2-baseline';
    const title=row.insertCell();
    title.append(node('span','','MPC'),' ',node('span','','原权重'));
    for(let i=0;i<5;i++)row.insertCell();
  }
  body.closest('.g2-pair').classList.toggle('has-baseline',!!baseline);
  for(const row of body.rows){
    const s=row.dataset.key?available(row.dataset.key)?.summary:baseline;
    const time=s?.mean_control_us;
    fillResult(row,s&&[fmt(s.motion_rms_mm),fmt(s.settled_mm),fmt(s.peak_hand_mm),
      s.slew_rms_pct.toFixed(3),time==null?'—':'≈'+Number(time.toPrecision(2))]);
  }
  $('caption').textContent=(baseline?'「MPC 原权重」只还原 Q、R，其余设置相同。':'')+
    '点控制器名称切换同一帧的回放。沿图拖动可以暂停，末尾的阴影是保持目标的 1 秒。';
}

function tick(stamp){
  raf=0;
  if(!animating||!active||document.hidden||!byMode())return;
  if(lastStamp==null)lastStamp=stamp-index*20;
  const next=Math.round((stamp-lastStamp)/20);
  if(next!==index)show(next);
  if(index===byMode().frames.length-1)playing(false);
  else raf=requestAnimationFrame(tick);
}
function playing(on){
  if(raf)cancelAnimationFrame(raf);
  raf=0;animating=on;lastStamp=null;
  $('play').textContent=on?'暂停':byMode()&&index===byMode().frames.length-1?'重播':'播放';
  if(on && active && !document.hidden)raf=requestAnimationFrame(tick);
}
function seek(i){show(i);playing(false);}
function finished({out,errors}){
  batch=out;
  pending=false;runButton.disabled=false;wait.hidden=true;
  for(const b of all('[data-preset],[data-tune],#g2-reset'))b.disabled=false;
  rows();
  errorMessage(errors.map(e=>[labels[e.method],labels[e.mode],e.message].filter(Boolean).join(' · ')).join('\n'));
  // Prefer the requested body. A failed controller never supplies a partial
  // score or inherits a stale frame from a previous trial.
  const mode=[selected,...modes].find(m=>methods.some(key=>available(key,m)));
  if(!mode){
    controls(true);$('viz').classList.remove('g2-ready');status.textContent='无有效回放';compare();screenModes();
    $('methods').replaceChildren();$('joints').replaceChildren();$('extra').textContent='';
    for(const id of ['left','right','err','qp-err','ik','base','com'])text($(id),'—');
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    return;
  }
  index=0;
  choose(mode,available(method,mode)?method:methods.find(key=>available(key,mode)));
  const frame=params.get('frame');
  range=null;
  if(firstResult&&zoom&&/^\d{1,3}$/.test(params.get('from'))){
    const start=Number(params.get('from'));
    range={start,end:start+Math.round(1/byMode().frames[1].t)};
  }
  if(firstResult && /^\d{1,3}$/.test(frame) && Number(frame)<byMode().frames.length)seek(Number(frame));
  else if(resumeFrame!=null)seek(resumeFrame);
  else if(matchMedia('(prefers-reduced-motion: reduce)').matches)seek(byMode().n);
  else if(!changed)playing(true);
  firstResult=false;
}
function dispatch(keepFrame=false){
  if(!view||pending||!form.reportValidity())return;
  resumeFrame=keepFrame&&byMode()&&!animating?index:null;
  pending=true;changed=false;settings=current();screenModes();compare();
  runButton.textContent='计算并对比';
  $('hint').textContent=defaultHint;
  for(const b of all('[data-preset],[data-tune],#g2-reset'))b.disabled=true;
  playing(false);controls(true);runButton.disabled=true;
  errorMessage('');progress('生成三种分工的参考轨迹',0);status.textContent='两种控制器求解中';
  try {
    if(!worker)connectWorker();
    worker.postMessage({request:++request,settings});
  } catch (e) { fail(e); }
}
function saveCsv(){
  if(pending||changed||!byMode())return;
  const blob=new Blob([traceCsv(batch,settings,meta.names)],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='g2-mpc-qp-'+settings.seconds+'s.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function connectWorker(){
  const current=worker=new Worker(asset('./worker.mjs'),{type:'module'});
  current.onerror=e=>{
    if(worker!==current)return;
    e.preventDefault();
    fail(Error(e.message||'计算线程加载失败'));
  };
  current.onmessage=({data})=>{
    if(worker!==current||data.request!==request)return;
    if(data.fatal)fail(Error(data.fatal));
    else if(data.out)finished(data);
    else progress(labels[data.method]+' · '+labels[data.mode],(['mobile','upper','arms'].indexOf(data.mode)+data.part)/3);
  };
}
function init(){
  weightControls();panel('path');fields();
  followControls($('lab'));
  fitChoice($('metric'));fitChoice($('axis'));
  $('axis').onchange=()=>{axis=Number($('axis').value);compare();show(index);};
  for(const group of all('.g2-modes,.g2-cam,.g2-switch,.g2-tuning,#g2-presets'))arrowNavigation(group);
  for(const el of all('.g2-tabs button'))el.onclick=()=>panel(el.id.slice(7));
  for(const el of all('[data-method]'))el.onclick=()=>choose(selected,el.dataset.method);
  for(const el of all('[data-trace]'))el.onclick=()=>{
    metric=el.dataset.trace;compare();show(index);
  };
  for(const el of all('[data-tune]'))el.onclick=()=>{
    if(!view||pending)return;
    weightInputs.forEach((field,i)=>field.value=tuning[el.dataset.tune][i]);
    fields();dispatch(true);
  };
  form.addEventListener('input',e=>{
    fields(e.target);changed=true;
    if(e.target.closest('#g2-path'))presetLabel();
    playing(false);screenModes();compare();
    $('download').disabled=$('share').disabled=true;
    $('hint').textContent='参数已改，回放仍为上次结果。请点「计算并对比」。';
    status.textContent='参数已改，请重算';
  });
  $('tolerance').oninput=screenModes;$('metric').onchange=screenModes;
  $('reset').onclick=()=>{
    if(pending||!view)return;
    form.reset();$('tolerance').value=1;$('metric').selectedIndex=0;
    method='mpc';selected='mobile';metric='err';axis=4;zoom=false;range=null;
    panel('path');preset('far');dispatch();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    if(view)dispatch(true);
    else prepare().catch(fail);
  };

  all('[data-mode-id]').forEach(el=>el.onclick=()=>choose(el.dataset.modeId));
  all('[data-cam]').forEach(el=>el.onclick=()=>{
    if(!view)return;
    view.cam(el.dataset.cam);
    all('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));
  });
  $('play').onclick=()=>{if(!animating&&index>=byMode().frames.length-1)show(0);playing(!animating);};
  $('chart-prev').onclick=$('prev').onclick=()=>seek(index-1);
  $('chart-next').onclick=$('next').onclick=()=>seek(index+1);
  $('zoom').onclick=()=>{zoom=!zoom;range=null;seek(index);};
  timeline.oninput=()=>seek(Number(timeline.value));
  $('download').onclick=saveCsv;
  document.querySelector('.g2-more').addEventListener('toggle',joints);
  bindScrubber(canvas,()=>!pending&&!!byMode(),ratio=>{
    const i=Math.round(range.start+ratio*(range.end-range.start));
    if(i!==index||animating)seek(i);
  });
  new ResizeObserver(drawPlot).observe(canvas);
  watchPalette(drawPlot);
}
async function prepare(){
  pending=true;
  runButton.disabled=true;
  $('reset').disabled=true;
  all('[data-tune]').forEach(b=>b.disabled=true);
  errorMessage('');
  status.textContent='正在加载物理引擎';
  progress('准备 MuJoCo、TinyMPC 与 G2 模型');
  [meta,cases]=await Promise.all([getJSON('model/robot.json'),getJSON('cases.json')]);
  try{view=await buildView($('viz'),meta);}
  catch(err){
    console.warn('3D 视图不可用，切换到关节投影',err);
    view=schematic($('viz'),meta);
  }
  for(const c of cases){
    const el=document.createElement('button');el.type='button';el.dataset.preset=c.key;el.textContent=c.name;
    el.addEventListener('click',()=>{if(pending)return;preset(c.key);dispatch();});
    $('presets').appendChild(el);
  }
  preset(params.get('case')||'far');
  // Legacy shared links used a boolean preview switch (0 or 1).
  if(params.get('preview')==='0')form.elements.preview.value=0;
  readInputs(params,sharedFields());
  const spec=current();
  const tab=spec.weights.some((v,i)=>v!==tuning.normal[i])?'weights':
    spec.look!==12||spec.cost!==1||spec.lag!==1||spec.budget!==400?'advanced':'path';
  panel(params.get('panel')||tab);
  fields();presetLabel();

  pending=false;
  dispatch();
}
if(embedded){
  window.addEventListener('message',evt=>{
    if(evt.source!==parent||evt.data?.type!=='mujoco-activity')return;
    const next=!!evt.data.active;
    if(active!==next){active=next;playing(animating);}
  });
}
document.addEventListener('visibilitychange',()=>playing(animating));
window.addEventListener('pagehide',e=>{if(!e.persisted){worker?.terminate();view?.dispose();}});
init();
prepare().catch(fail);
