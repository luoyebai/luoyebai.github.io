import {buildView,schematic} from './view.mjs';
const $=id=>document.getElementById('g2-'+id);
const all=s=>Array.from(document.querySelectorAll(s));
const form=$('settings'), timeline=$('time'), canvas=$('trace'), status=$('status');
const wait=$('wait'), runButton=$('run'), fault=$('fault');
const params=new URLSearchParams(location.search),embedded=params.get('embed')==='1';
const modes=['arms','upper','mobile'];
const labels={arms:'仅双臂',upper:'上半身',mobile:'上半身 + 底盘'};
const names=['底盘 X','底盘 Y','偏航','腰腿 1','腰腿 2','腰腿 3','腰部侧倾','腰部旋转',
  ...['左臂','右臂'].flatMap(side=>Array.from({length:7},(_,i)=>side+' '+(i+1)))];
let selected=modes.includes(params.get('group'))?params.get('group'):'mobile';
let results={}, errors=[], index=0, animating=false, active=true, pending=false, changed=false;
let view,meta,cases,settings,worker,request=0,plotWidth=0,lastStamp,raf=0;
const fmt=x=>x>=100?x.toFixed(1):x.toFixed(2);
const seconds=n=>n.toFixed(2);
const byMode=()=>results[selected];
const at=(r,i)=>r.frames[Math.min(i,r.frames.length-1)];
const getJSON=async name=>{
  const r=await fetch(new URL(name,import.meta.url));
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
  playing(false);pending=false;runButton.disabled=false;all('[data-preset],#g2-reset').forEach(b=>b.disabled=false);
  wait.hidden=true;status.textContent='本轮未完成';$('decision').textContent='本轮未完成，请重新计算。';$('locate').hidden=true;
  errorMessage((e.message||String(e))+' 请检查网络或修改参数后重试。');
}
function fields(){
  for(const range of form.querySelectorAll('input[type=range]')){
    const output=range.parentElement.querySelector('output');
    range.style.setProperty('--fill',((range.value-range.min)/(range.max-range.min)*100)+'%');
    output.value=range.value+(range.dataset.unit==='°'?'':' ')+range.dataset.unit;
  }
}
function current(){
  const v=k=>Number(form.elements[k].value);
  return {dx:v('dx')/100,dy:v('dy')/100,dz:v('dz')/100,yaw:v('yaw'),seconds:v('seconds'),
     cost:v('cost'),look:form.elements.preview.checked?12:0,lag:form.elements.lag.checked?2:1,budget:form.elements.extend.checked?4000:400};
}
function preset(key) {
  const item=cases.find(x=>x.key===key)||cases[2];
  for(const k of ['dx','dy','dz','yaw','seconds'])form.elements[k].value=item[k]*(k[0]==='d'?100:1);
  all('[data-preset]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.preset===item.key)));
  fields();
}
function controls(disabled){
  for(const key of ['play','prev','time','next','download'])$(key).disabled=disabled;
}
function drawPlot() {
  if(!byMode())return;
  const {frames,n}=byMode(),last=frames.length-1,w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const scale=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  }
  const g=canvas.getContext('2d');
  g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,w,h);
  const top=12,bottom=h-26,left=43,right=w-15;
  const style=getComputedStyle($('lab'));
  const ink=style.getPropertyValue('--text-2').trim()||'#748495';
  const blue=style.getPropertyValue('--gt').trim(),orange=style.getPropertyValue('--ga').trim();
  const maximum=Math.max(.01,...frames.map(f=>Math.max(f.err,f.ikErr)));
  const unit=10**Math.floor(Math.log10(maximum));
  const ymax=Math.ceil(maximum/unit*2)*unit*.5;
  const X=i=>left+(right-left)*i/last,Y=y=>bottom-(bottom-top)*y/ymax;
  g.fillStyle=blue;g.globalAlpha=.078;g.fillRect(X(n),top,right-X(n),bottom-top);g.globalAlpha=1;
  g.fillStyle=ink;g.font='11px system-ui';g.textBaseline='middle';
  for(let i=0;i<=3;i++){
    const val=i*ymax/3;
    g.textAlign='right';
    g.fillText(val.toFixed(ymax<1?2:ymax<10?1:0),left-6,Y(val));
    g.beginPath();g.strokeStyle=ink;g.globalAlpha=.19;g.lineWidth=1;
    g.moveTo(left,Y(val));g.lineTo(right,Y(val));g.stroke();g.globalAlpha=1;
  }
  g.textAlign='center';
  for(let i=0;i<=4;i++){
    const t=i*frames[last].t/4;
    g.fillText((+t.toFixed(2))+'s',X(i*last/4),h-10);
  }
  for(const name of ['err','ikErr']){
    g.beginPath();g.setLineDash(name==='err'?[]:[5,4]);g.lineWidth=name==='err'?2.5:1.5;
    g.strokeStyle=name==='err'?blue:orange;
    frames.forEach((f,i)=>i?g.lineTo(X(i),Y(f[name])):g.moveTo(X(i),Y(f[name])));
    g.stroke();
  }
  g.setLineDash([]);g.strokeStyle=blue;g.lineWidth=1;
  g.beginPath();g.moveTo(X(index),top);g.lineTo(X(index),bottom);g.stroke();
  g.fillStyle=blue;g.beginPath();g.arc(X(index),Y(frames[index].err),4,0,Math.PI*2);g.fill();
  plotWidth=right-left;
}
function joints(){
  if(!byMode()||!document.querySelector('.g2-more').open)return;
  const f=byMode().frames[index],s=byMode().summary;
  $('extra').textContent='当前逆解残差 '+fmt(f.ikErr)+' mm，双手间距误差 '+fmt(f.spacing)+' mm。运动段姿态 RMS '+
    s.angle_rms_deg.toFixed(3)+'°，最小支撑余量 '+fmt(s.com_margin_mm)+' mm，两臂包围球最小净距 '+fmt(s.arm_pair_gap_mm)+
    ' mm。共 '+s.total_axis_samples.toLocaleString('zh-CN')+' 个单轴子问题，最大迭代数 '+s.max_iterations+'，触限 '+s.limited_axis_samples+' 轴次。';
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
  const last=r.frames.length-1; index=Math.min(last,Math.max(0,Math.round(i)));
  const f=r.frames[index];
  timeline.max=last;timeline.value=index;
  timeline.style.setProperty('--fill',(index/last*100)+'%');
  $('clock').value=seconds(f.t)+' / '+seconds(r.frames[last].t)+' s';
  $('left').textContent=fmt(f.errors[0]);$('right').textContent=fmt(f.errors[1]);
  $('err').textContent=fmt(f.err);$('ik').textContent=fmt(f.ikErr);
  $('com').textContent=fmt(f.margin);$('base').textContent=fmt(f.path);
  $('mark').textContent='G2 · '+(index>r.n?'保持目标':'轨迹跟踪')+(view.type==='3D'?'':' · 投影');
  view.draw(r.frames,index);drawPlot();joints();
}
function choose(mode){
  if(!results[mode])return;
  selected=mode;
  all('[data-mode-id]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.modeId===mode)));
  all('#g2-rows [data-result]').forEach(row=>row.classList.toggle('selected',row.dataset.result===mode));
  show(index);
}
function screenModes(){
  const metric=$('metric').value,limit=$('tolerance').valueAsNumber;
  const label=$('decision'),btn=$('locate');
  btn.hidden=true;
  if(pending||changed){label.textContent=pending?'正在重算候选轨迹':'目标参数已变，请重新计算三种方案。';return;}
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
function rows(){
  const body=$('rows');body.replaceChildren();
  for(const mode of modes){
    const r=results[mode],row=body.insertRow();
    const name=document.createElement('button');name.type='button';name.textContent=labels[mode];name.disabled=!r;
    row.insertCell().appendChild(name);
    row.dataset.result=mode;
    if(!r){const cell=row.insertCell();cell.colSpan=5;cell.textContent='未通过求解检查';continue;}
    for(const key of ['motion_rms_mm','settled_mm','peak_hand_mm','span_peak_mm','base_path_mm'])row.insertCell().textContent=fmt(r.summary[key]);
    row.addEventListener('click',()=>choose(mode));
  }
  all('[data-mode-id]').forEach(el=>{el.disabled=!results[el.dataset.modeId];});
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
function seek(i){playing(false);show(i);playing(false);}
function finished({out,errors:bad}){
  results=out;errors=bad;
  pending=false;runButton.disabled=false;all('[data-preset],#g2-reset').forEach(b=>b.disabled=false);wait.hidden=true;
  rows();screenModes();
  errorMessage(errors.map(e=>labels[e.mode]+' · '+e.message).join(' '));
  const mode=results[selected]?selected:modes.find(m=>results[m]);
  if(!mode){controls(true);status.textContent='无有效回放';return;}
  index=0;controls(false);choose(mode);
  status.textContent=changed?'参数已改，请重算':('预瞄 '+(settings.look*20)+' ms · '+(settings.lag===1?'标称响应':'慢响应')+(settings.budget>400?' · 4,000 轮上限':''));
  // Article links point to a measured sample. A subsequent run uses normal playback.
  const frame=params.get('frame');
  if(request===1 && /^\d{1,3}$/.test(frame) && Number(frame)<byMode().frames.length)seek(Number(frame));
  else if(matchMedia('(prefers-reduced-motion: reduce)').matches)seek(byMode().n);
  else playing(true);
}
function dispatch(){
  if(!worker||!view||pending)return;
  pending=true;changed=false;settings=current();screenModes();
  all('[data-preset],#g2-reset').forEach(b=>b.disabled=true);
  playing(false);controls(true);runButton.disabled=true;
  errorMessage('');progress('重算三种运动方案',0);status.textContent='TinyMPC 求解中';
  worker.postMessage({request:++request,settings});
}
function saveCsv(){
  const header=['mode','time_s','dx_m','dy_m','dz_m','yaw_deg','duration_s','preview_ms','base_cost','lag_factor','iteration_limit',
    'left_mm','right_mm','rms_mm','ik_mm','span_mm','path_mm','com_margin_mm','arm_pair_gap_mm','left_angle_deg','right_angle_deg',
    ...['goal','tcp'].flatMap(p=>['lx','ly','lz','rx','ry','rz'].map(c=>p+'_'+c+'_m')),
    ...['measured','ref','command'].flatMap(k=>meta.names.map(n=>k+'_'+n))];
  const rows=[header.join(',')];
  const s=settings;
  for(const m of modes)for(const f of results[m]?.frames||[]){
    const data=[m,f.t,s.dx,s.dy,s.dz,s.yaw,s.seconds,s.look*20,s.cost,s.lag,s.budget,...f.errors,f.err,f.ikErr,
      f.spacing,f.path,f.margin,f.gap,...f.orientation,...f.goal,...f.tcp,...f.q,...f.ref,...f.c];
    rows.push(data.map(x=>typeof x==='number'?Number(x.toPrecision(10)):x).join(','));
  }
  const blob=new Blob([rows.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='g2-mpc-'+s.seconds+'s.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function start(){
  progress('准备 MuJoCo、TinyMPC 与 G2 模型');
  [meta,cases]=await Promise.all([getJSON('model/robot.json'),getJSON('cases.json')]);
  worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
  worker.onerror=e=>fail(Error(e.message||'计算线程加载失败'));
  worker.onmessage=({data})=>{
    if(data.request!==request)return;
    if(data.fatal)fail(Error(data.fatal));
    else if(data.out)finished(data);
    else progress('正在计算 · '+labels[data.mode],(['mobile','upper','arms'].indexOf(data.mode)+data.part)/3);
  };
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
  form.addEventListener('input',e=>{
    fields();changed=true;screenModes();
    status.textContent='参数已改，请重算';
    if(!e.target.closest('details'))all('[data-preset]').forEach(el=>el.setAttribute('aria-pressed','false'));
  });
  $('tolerance').oninput=screenModes;$('metric').onchange=screenModes;
  $('reset').onclick=()=>{if(pending)return;form.reset();$('tolerance').value=1;$('metric').selectedIndex=0;preset('far');selected='mobile';dispatch();};
  form.onsubmit=e=>{e.preventDefault();dispatch();};
  all('[data-mode-id]').forEach(el=>el.onclick=()=>choose(el.dataset.modeId));
  all('[data-cam]').forEach(el=>el.onclick=()=>{
    view.cam(el.dataset.cam);
    all('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));
  });
  $('play').onclick=()=>{if(!animating&&index>=byMode().frames.length-1)show(0);playing(!animating);};
  $('prev').onclick=()=>seek(index-1);$('next').onclick=()=>seek(index+1);
  timeline.oninput=()=>seek(Number(timeline.value));
  $('download').onclick=saveCsv;
  document.querySelector('.g2-more').addEventListener('toggle',joints);
  canvas.onclick=e=>{if(byMode()&&plotWidth>0)seek((e.clientX-canvas.getBoundingClientRect().left-43)/plotWidth*(byMode().frames.length-1));};
  new ResizeObserver(drawPlot).observe(canvas);
  new MutationObserver(drawPlot).observe(document.documentElement,{attributes:true,attributeFilter:['data-mode','data-theme']});
  preset(params.get('case')||'far');
  if(params.get('preview')==='0'){
    form.elements.preview.checked=false;
    $('advanced').open=true;
  }
  dispatch();
}
if(embedded){
  const send=()=>parent.postMessage({type:'mujoco-size',height:$('lab').offsetHeight+4},'*');
  new ResizeObserver(send).observe($('lab'));send();
  window.addEventListener('message',evt=>{
    if(evt.source!==parent||evt.data?.type!=='mujoco-activity')return;
    const next=!!evt.data.active;
    if(active!==next){active=next;playing(animating);}
  });
}
document.addEventListener('visibilitychange',()=>playing(animating));
window.addEventListener('pagehide',e=>{if(!e.persisted){worker?.terminate();view?.dispose();}});
start().catch(fail);
