import {toolbar,slider,button,node,text,fitChoice,fillRange,arrowNavigation,watchPalette} from '../../ui/lab.js';
import {bindScrubber} from '../../ui/plot.js';
import {scenes,presets,preset,fields,objectKeys,quantise,readState,isPreset,encode,buildQuery} from './state.mjs';
import {caption,compareTime,describe,at,indexAt,mm,sec,speed,link,csv,download} from './readings.mjs';
import {drawPlot} from './plot.mjs';
import {Station} from './view.mjs';
import {makeShuttle} from './shuttle.mjs';

const $=id=>document.getElementById('ap-'+id);
const root=$('lab'), all=sel=>[...root.querySelectorAll(sel)];
const params=new URLSearchParams(location.search);
let s=readState(params), endpoint='s',result=null,query=null,frame=0,rate=1;
let token=0,worker=null,timeout,debounce,loading,animating=false,request,previous;
let trial=false,priorRate=1,resumeOnReady=false;
let inFlight=false,nextJob=null;
let requestTime=Number(params.get('t')||0);
if(!Number.isFinite(requestTime)||requestTime<0)requestTime=0;
const url=()=>{
  const u=new URL(location.href);
  u.hash='';
  u.search=encode(s,current()?.[0]||0);
  return u.href;
};
const bar=toolbar(root,url);
const timeline=$('time'),plot=$('trace');
const active=()=>result?.[s.path];
const current=()=>active()?at(active().trace,Math.min(frame,active().trace.count-1)):null;
const pressed=(attr,value)=>all('[data-'+attr+']').forEach(
  e=>e.setAttribute('aria-pressed',String(e.getAttribute('data-'+attr)===value)));
const print=(key,v)=>{
  const unit=fields[key][4],step=fields[key][3];
  const digits=step>=1?0:step>=.1?1:2;
  return v.toFixed(digits)+(unit?' '+unit:'');
};
const selected=()=>s.obstacles[s.active];
const inputs=new Map();
const permanent=i=>s.scene!=='avoid'&&(i===0||(s.preset==='gates'&&i===1));
const objCaption=i=>s.preset==='gates'&&i<2?(i?'后闸 · 移入后停留':'前闸 · 移入后退出'):i===0&&s.scene==='moving'?'移动挡板':i===0&&s.scene==='replan'?'临时挡板':'固定挡板 '+(i+1);
const formatUnit=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—';
const station=new Station(root,{
  select(id,position) {
    if(s.scene==='shuttle'){
      if(!Number.isInteger(id))return;
      shuttle.select(id);
      station.origin=position.slice(0,2).map(x=>x*100);
      return;
    }
    play(false);
    if(typeof id==='string'){
      endpoint=id;s.panel='ends';
      station.origin=[s[id+'x'],s[id+'y']];
    }else{
      s.active=id;s.panel='environment';station.origin=[selected().x,selected().y];
    }
    sync();
  },
  move(id,dx,dy) {
    if(s.scene==='shuttle'){
      shuttle.edit(station.origin[0]+dx,station.origin[1]+dy);
      return;
    }
    const point=typeof id==='string';
    const target=point?s:selected(),prefix=point?id:'';
    target[prefix+'x']=quantise(prefix+'x',station.origin[0]+dx);
    target[prefix+'y']=quantise(prefix+'y',station.origin[1]+dy);
    updateValues();
    busy();
    ++token;
    clearTimeout(debounce);clearTimeout(timeout);clearTimeout(loading);
    text($('badge'),'松开后重新规划');
  },
  commit(){if(s.scene!=='shuttle'){s.path='trajectory';compute();}}
});
const shuttle=makeShuttle({root,station,bar,error:fail,reset:next=>switchScene('shuttle',next)});

function setField(key) {
  const obj=objectKeys.includes(key)?selected():s;
  inputs.get(key)?.update(obj[key]);
}
function updateValues(){
  for(const k of inputs.keys())setField(k);
  pressed('preset',isPreset(s)?s.preset:'');
}
function addField(id,k) {
  const [label,min,max,step]=fields[k];
  const parent=$(id);
  const update=slider(parent,{id:'ap-'+k,label,min,max,step,format:v=>print(k,v),
    input(value){
      const obj=objectKeys.includes(k)?selected():s;
      obj[k]=value;
      s.path='trajectory';
      pressed('preset',isPreset(s)?s.preset:'');
      queue();
    },commit(){if(debounce)compute();}
  });
  inputs.set(k,{update,row:parent.lastElementChild});
}

function sync(){
  bar.select(s.scene);
  pressed('panel',s.panel);pressed('policy',s.policy);pressed('point',endpoint);
  pressed('plot',s.plot);pressed('view',s.cam);
  $('shell').setAttribute('aria-pressed',String(s.shell));
  for(const page of all('[data-page]'))page.hidden=page.dataset.page!==s.panel;
  if($('presets').dataset.mode!==s.scene){
    $('presets').replaceChildren();
    $('presets').dataset.mode=s.scene;
    for(const [k,l] of presets[s.scene]){
      const b=button($('presets'),'ui-action',l,()=>{
        const next=preset(s.scene,k);
        // Keep the user's endpoint, camera, seed and planner settings.
        Object.assign(s,{obstacles:next.obstacles,active:0,preset:k,path:'trajectory',
          pause:next.pause,cross:next.cross,rear:next.rear,notice:next.notice,delay:next.delay,duration:next.duration});
        sync();compute(0);
      });
      b.dataset.preset=k;
    }
  }
  const menu=$('target');
  if(menu.options.length!==s.obstacles.length||menu.options[0]?.label!==objCaption(0)){
    menu.options.length=0;
    s.obstacles.forEach((_,i)=>menu.append(new Option(objCaption(i),String(i))));
  }
  menu.value=String(s.active);
  $('remove').disabled=s.obstacles.length===1 || permanent(s.active);
  $('add').disabled=s.obstacles.length>=4;
  const primary=!s.active;
  const env=s.scene==='moving'&&primary?['pause','cross','x','y','h']:
    s.preset==='gates'&&s.active===1?['rear','x','y','h']:
    s.scene==='replan'&&primary?['notice','delay','x','y','h']:objectKeys;
  for(const [k,f] of inputs) {
    if(f.row.parentElement===$('env'))f.row.hidden=!env.includes(k);
    if(f.row.parentElement===$('pose'))f.row.hidden=k[0]!==endpoint;
    if(k==='duration')f.row.hidden=s.scene!=='replan';
  }
  $('policy').hidden=s.scene!=='moving';
  $('encounter').hidden=s.scene!=='replan';
  $('help').textContent=s.scene==='moving'?'只走原路时允许等。不等待时仍可绕行。':
    s.scene==='replan'?'刹停后预留的时间也要通过检查。':'步长决定两棵树每次能长多远。种子相同，搜索顺序相同。';
  updateValues();
}

function enable(on){
  for(const key of ['play','prev','next','time','rate','encounter','csv','json','share','risk','closest'])
    $(key).disabled=!on;
  for(const el of all('[data-path],#ap-events button,#ap-compare button,#ap-live'))el.disabled=!on;
}
function play(yes) {
  animating=!!yes&&!!active()&&active().trace.count>1;
  text($('play'),animating?'暂停':(active()&&frame===active().trace.count-1?'重播':'播放'));
  cancelAnimationFrame(request);
  if(animating){
    if(frame>=active().trace.count-1)display(0);
    const from=current()[0];previous=performance.now();
    const tick=stamp=>{
      if(!animating||!active())return;
      const tr=active().trace;
      const t=from+Math.max(0,stamp-previous)*rate/1000;
      const k=indexAt(tr,t);
      if(k!==frame)display(k);
      if(k>=tr.count-1)play(false);
      else request=requestAnimationFrame(tick);
    };
    request=requestAnimationFrame(tick);
  }
}
function display(k) {
  const path=active();
  if(!path)return;
  const tr=path.trace;
  frame=Math.min(tr.count-1,Math.max(0,Math.round(k)));
  const r=current();
  const outside=!trial&&r[7]<=1e-10;
  root.dataset.unsafe=String(outside);
  root.dataset.path=s.path;
  station.frame(r);
  timeline.value=String(frame);fillRange(timeline,sec(r[0]));
  text($('clock'),r[0].toFixed(2)+' / '+sec(tr.finish));
  $('prev').disabled=frame===0;$('next').disabled=frame===tr.count-1;
  $('play').disabled=tr.count===1;
  if(!animating)text($('play'),frame===tr.count-1?'重播':'播放');
  if(trial){
    const finished=frame===tr.count-1;
    text($('live'),finished?'再试一次':'放下挡板');
    text($('badge'),finished?'已经到达':'选择放下时机');
    text($('gap'),'—');text($('link'),'—');
    return;
  }
  const gap=Number.isFinite(r[4])?(r[4]<=0?'相交':mm(r[4])):'—';
  text($('gap'),gap);text($('link'),link(r[5]));
  const event=result.eventActive && r[0]<s.notice;
  const state=s.path==='rejectedBrake'?'刹车预演':s.path==='reference'?'原路预览':s.path==='raw'?'简化前':
    s.path==='alternative'?(result.route==='wait'?'绕行方案':'沿原路等'):
    event?'尚未发现':r[19]===1?'制动中':r[19]===2?(s.preset==='gates'?'中途等待':'原地等待'):caption(s,result)[0];
  const cause=r[16]===2?'自碰间隙不足':r[16]===3?'离台面太近':r[4]<=0?'相交':'间隙不足';
  text($('badge'),outside?state+' · '+cause:state);
  text($('sample'),sec(r[0])+' · '+(s.plot==='gap'?link(r[5])+' '+gap:speed(r).toFixed(2)+' rad/s'));
  $('encounter').disabled=!result.eventActive || r[0]>lastNotice()+1e-8;
  if($('detail').open)showJoints();
  drawPlot(plot,s,result,frame);
}
function seek(k){play(false);bar.clearLink();display(k);}

const lastNotice=()=>Math.min(fields.notice[2],Math.floor(result.reference.finish*100)/100);
function setRate(value){
  rate=value;text($('rate'),rate+'×');
  if(animating)play(true);
}
function setTrial(on){
  if(trial===on)return;
  trial=station.trial=on;
  root.dataset.trial=String(on);
  const results=root.querySelector('.ap-results');
  results.inert=on;
  $('share').disabled=on;
  text($('live'),on?'放下挡板':'我来放挡板');
  text($('encounter'),on?'取消试验':'按此时间');
  if(on){
    priorRate=rate;
    setRate(.25);
    $('encounter').disabled=false;
    text($('outcome'),'轮到你了');
    text($('explain'),'原路线以四分之一速度回放。点“放下挡板”，看看剩下的距离够不够刹车。');
  }else{
    setRate(priorRate);
  }
}
function drop(){
  play(false);
  s.notice=Math.min(lastNotice(),quantise('notice',current()[0]));
  s.active=0;s.panel='environment';
  const resume=trial;
  refresh(s.notice);
  resumeOnReady=resume;
}
function toggleTrial(){
  if(trial&&frame<active().trace.count-1){drop();return;}
  play(false);
  setTrial(true);
  selectPath('reference',0);
  play(true);
}
function selectPath(key,t) {
  if(!result?.[key])return;
  const previousTime=t??current()?.[0]??0;
  s.path=key;bar.clearLink();
  const path=active();
  pressed('path',key);
  for(const el of all('[data-candidate]'))el.setAttribute('aria-pressed',String(el.dataset.candidate===key));
  const min=path.info.min;
  $('closest').disabled=!Number.isFinite(min);
  text($('closest'),$('closest').disabled?'暂时没有挡板':'最小间隙 · '+(min<=0?'相交':mm(min)));
  const legend=$('legend').children;
  legend[0].hidden=legend[1].hidden=!result.trajectory&&!result.rejectedBrake;
  text(legend[1],result.rejectedBrake?'刹车预演':result.status==='stopped'?'刹停段':'规划路线');
  legend[2].hidden=legend[3].hidden=result.report.verdict==='clear' && s.path==='trajectory';
  $('legend').classList.toggle('ap-same',compareTime(s,result));
  text(legend[3],compareTime(s,result)&&s.path==='trajectory'?'不等时的位置':s.path==='raw'?'简化前':s.path==='alternative'?'另一条路线':'原路');
  $('legend').classList.toggle('rejected',!!result.rejectedBrake);
  $('legend').classList.toggle('alternative',s.path==='alternative'||s.path==='raw');
  timeline.max=String(path.trace.count-1);
  text($('end-label'),(s.path==='reference'&&result.report.verdict!=='clear')||result.status!=='ok'?'预览时长':'到达时间');
  text($('wait'),sec(path.waiting));text($('end'),sec(path.finish));
  station.update(s,result,s.path);
  seek(indexAt(path.trace,previousTime));
  root.querySelectorAll('[data-row]').forEach(e=>e.classList.toggle('chosen',e.dataset.row===key));
}
function showJoints() {
  const r=current();
  if(!r)return;
  root.querySelectorAll('.ap-joints > div').forEach((e,i)=>{
    text(e.children[1],(r[20+i]*180/Math.PI).toFixed(1)+'°');
    text(e.children[2],r[26+i].toFixed(2)+' rad/s');
  });
}
function eventJump(target,time){
  if(!Number.isFinite(time)||!(result.trajectory||result.rejectedBrake))return;
  const b=button($('events'),'ui-action',target+' '+time.toFixed(3)+' s',()=>{
    selectPath(result.rejectedBrake?'rejectedBrake':'trajectory',time);
  });
  b.dataset.moment=target;
}
function compare(){
  const parent=$('compare');
  parent.replaceChildren();$('events').replaceChildren();
  const {reference,trajectory,raw,report:r}=result;
  const unsafe=r.verdict!=='clear';
  const labels={reference:s.scene==='avoid'?'关节直连':'原路预览',trajectory:result.status==='stopped'?'刹停段':'规划路线',raw:'简化前',rejectedBrake:'刹车预演',alternative:result.route==='wait'?'绕行方案':'沿原路等'};
  for(const el of all('[data-path]')){
    const k=el.dataset.path;
    text(el,labels[k]);
    el.hidden=!result[k] || (k==='raw'&&(s.scene!=='avoid'||raw.info.motions===trajectory?.info.motions&&raw.length===trajectory?.length));
    el.disabled=el.hidden;
  }
  if(result.eventActive){
    for(const [title,key] of [['发现','notice'],['开始刹车','brake'],[result.rejectedBrake?'预计停下':'停稳','stopped'],['再出发','resume']]){
      if(key==='resume'&&result.status!=='ok')continue;
      eventJump(title,r[key]);
    }
  }
  if(s.scene==='moving'&&s.policy==='auto'&&(r.viaWait!=null||r.viaDetour!=null)){
    for(const [title,key] of [['沿原路','viaWait'],['另找路线','viaDetour']]){
      const name=(result.route==='wait')===(key==='viaWait')?'trajectory':'alternative';
      const chip=button($('events'),'ui-action ap-chip',title+' '+(r[key]!=null?sec(r[key]):'未找到'),
        ()=>selectPath(name));
      chip.dataset.candidate=name;
      chip.disabled=r[key]==null||!result[name];
    }
  }
  if(s.scene==='moving'&&trajectory){
    const hold=trajectory.segments.find(seg=>seg.profile==='hold'&&seg.finish>seg.begin);
    if(hold){
      if(hold.begin>0)eventJump('停下等待',hold.begin);
      eventJump(hold.begin>0?'继续走':'出发',hold.finish);
    }
  }
  const risk=reference?.info.conflict;
  $('risk').disabled=!(risk>=0);
  text($('risk'),risk>=0?'原路首次越界 · '+sec(at(reference.trace,risk)[0]):unsafe?'原路未通过检查':'原路全程可通行');

  const table=node('table'),head=node('thead'),line=node('tr');
  table.setAttribute('aria-label','同一任务的路线对照');
  for(const label of ['路线','运动段','关节路程','用时','最小间隙'])line.append(node('th','',label));
  head.append(line);table.append(head);
  const body=node('tbody');
  for(const key of ['reference','raw','alternative','rejectedBrake','trajectory']){
    if(!result[key]||root.querySelector('[data-path="'+key+'"]')?.hidden)continue;
    const p=result[key];
    const row=node('tr');row.dataset.row=key;
    const cell=node('th');cell.scope='row';
    const control=button(cell,'ap-link',labels[key],()=>selectPath(key));
    control.setAttribute('aria-label','回放'+labels[key]);
    row.append(cell);
    const min=Number.isFinite(p.info.min)?(p.info.min<=0?'相交':mm(p.info.min)):'—';
    for(const v of [p.info.motions,p.length.toFixed(2)+' rad',sec(p.finish),min]){
      const td=node('td','',String(v));
      td.dataset.heading=line.children[row.children.length].textContent;
      row.append(td);
    }
    if((unsafe&&key==='reference')||key==='rejectedBrake'){
      row.classList.add('ap-unsafe');
      if(p.info.conflict<0)row.lastChild.textContent='未确认';
    }
    body.append(row);
  }
  table.append(body);parent.append(table);
  text($('stats'),'本机规划耗时约 '+formatUnit(result.elapsed,1)+' ms，搜索树共 '+r.vertices+' 个节点。'
    +'检查 '+r.edges+' 段运动，计算 '+r.pairs.toLocaleString('zh-CN')+' 次精确距离。'
    +'关节路程把每段的六维角度变化取长度后相加。'
    +'最小间隙来自回放采样，预留 '+s.margin+' mm。自碰另留 3 mm，台面另留 5 mm。');
}
function showOutcome(){
  const [title,explanation]=caption(s,result);
  root.dataset.outcome=result.status;
  text($('outcome'),title);
  text($('explain'),(result.adjusted?'原路线缩短，发现时刻已调至 '+sec(s.notice)+'。':'')+explanation);
}
function finalise(job) {
  clearTimeout(timeout);clearTimeout(loading);
  result=job;
  for(const k of ['trajectory','raw','reference','alternative','rejectedBrake'])if(result[k])result[k].info=describe(result[k],s.margin);
  if(!result.trajectory&&!result.reference){fail('没有可展示的路径。请调整起终点。');return;}
  if(s.path==='raw'&&(!result.raw||s.scene!=='avoid'||
    (result.raw.info.motions===result.trajectory?.info.motions&&result.raw.length===result.trajectory?.length)))s.path='trajectory';
  if(!result[s.path])s.path=result.trajectory?'trajectory':result.rejectedBrake?'rejectedBrake':'reference';
  enable(true);
  const event=result.eventActive;
  $('live').hidden=!event || !result.reference.finish;
  $('notice').max=event?Math.max(.01,lastNotice()):fields.notice[2];
  if(result.adjusted)query.event.time=s.notice=result.report.notice;
  updateValues();
  showOutcome();
  $('loading').hidden=true;
  $('retry').hidden=true;
  compare();
  selectPath(s.path,requestTime);
  root.setAttribute('aria-busy','false');
  if(resumeOnReady&&result.rejectedBrake)seek(result.rejectedBrake.info.near);
  if(resumeOnReady&&result.status==='ok'&&!document.hidden)play(true);
  resumeOnReady=false;
}

function busy(){
  if(root.getAttribute('aria-busy')==='true')return;
  play(false);setTrial(false);resumeOnReady=false;
  bar.clearLink();enable(false);
  root.setAttribute('aria-busy','true');
  $('retry').hidden=true;
  text($('badge'),'重新规划中');
}
function fail(message,retry=false){
  clearTimeout(timeout);clearTimeout(loading);clearTimeout(debounce);debounce=0;
  play(false);enable(false);result=null;resumeOnReady=false;
  $('live').hidden=true;
  root.setAttribute('aria-busy','false');
  root.dataset.outcome='error';root.dataset.unsafe='false';
  $('loading').hidden=true;$('retry').hidden=!retry;
  text($('outcome'),'未生成路线');text($('explain'),message);text($('badge'),'请调整参数');
  for(const id of ['gap','link','wait','end','clock','risk','closest','sample','stats'])text($(id),'—');
  for(const id of ['compare','events'])$(id).replaceChildren();
  for(const row of root.querySelectorAll('.ap-joints b,.ap-joints small'))text(row,'—');
  station.update(s,null,s.path);station.frame(null);
  drawPlot(plot,s,null,0);
}
function resetWorker(){
  worker?.terminate();worker=null;
  inFlight=false;nextJob=null;
}
function restart(){
  resetWorker();
  fail('规划线程未响应。请重试或恢复默认场景。',true);
}
function queue(){
  clearTimeout(debounce);
  if(active())requestTime=current()[0];
  busy();
  ++token;
  clearTimeout(timeout);
  station.update(s,null,s.path);
  station.frame(null);
  debounce=setTimeout(()=>compute(),100);
}
// WebAssembly is synchronous in the worker. Keep at most one request in
// progress and one replacement so a slider sweep never queues old scenes.
function dispatch(job){
  if(inFlight){nextJob=job;return;}
  inFlight=true;
  worker.postMessage(job);
}
function compute(time) {
  clearTimeout(debounce);debounce=0;
  clearTimeout(timeout);clearTimeout(loading);
  ++token;
  if(Number.isFinite(time))requestTime=time;
  else if(active())requestTime=current()[0];
  busy();
  if(s.scene==='shuttle'){
    try{shuttle.open(s);}catch(err){shuttle.stop();fail(err.message,true);}
    return;
  }
  try {query=buildQuery(s);}
  catch(err){fail(err.message);return;}
  loading=setTimeout(()=>{
    $('loading').hidden=false;
    text($('loading'),'正在检查连杆和挡板…');
  },180);
  if(!worker){
    try{
      const url=new URL('./worker.mjs',import.meta.url);
      url.search=new URL(import.meta.url).search;
      const owner=worker=new Worker(url,{type:'module'});
      owner.onerror=e=>{e.preventDefault();if(owner===worker)restart();};
      owner.onmessage=({data})=>{
        if(owner!==worker)return;
        inFlight=false;
        const pending=nextJob;nextJob=null;
        if(pending?.token===token){dispatch(pending);return;}
        if(data.token!==token)return;
        if(data.error){resetWorker();fail(data.error,true);return;}
        finalise(data.result);
      };
    }catch{restart();return;}
  }
  dispatch({token,query});
  timeout=setTimeout(restart,12000);
}
function switchScene(id,next){
  if(!scenes.includes(id))return;
  station.cancelDrag();
  if(s.scene==='shuttle'||id==='shuttle'){
    shuttle.stop();resetWorker();play(false);
    setTrial(false);
    result=null;query=null;station.row=null;
  }
  s=next||preset(id);
  root.dataset.stream=String(id==='shuttle');
  $('view').setAttribute('aria-label',id==='shuttle'?
    '实时往返。拖动挡板，或使用挡板位置滑块。拖动空白处转动视角，方向键转动，加减键缩放。':
    'UR5e 工作台。拖动挡板或 A、B 改变位置，拖动空白处转动视角，方向键转动，加减键缩放。');
  endpoint='s';frame=0;
  text($('results-title'),s.plot==='gap'?'沿途离挡板有多近？':'关节什么时候停下来？');
  station.driven=id==='shuttle';
  station.look(s.cam);
  sync();
  compute(next?requestTime:0);
}
function refresh(t){
  s.path='trajectory';sync();compute(t);
}
function bind(){
  for(const k of ['pause','cross','rear','notice','delay',...objectKeys])addField('env',k);
  for(const k of ['sx','sy','sz','gx','gy','gz'])addField('pose',k);
  for(const k of ['margin','speed','step','seed','duration'])addField('settings',k);
  for(let i=1;i<=6;i++){
    const row=node('div');
    row.append(node('span','','J'+i),node('b','','—'),node('small','','—'));
    root.querySelector('.ap-joints').append(row);
  }
  for(const id of ['panels','points','policy','choices','plots','presets'])arrowNavigation($(id));
  arrowNavigation(root.querySelector('.ap-cameras'));
  for(const tab of bar.tabs)tab.onclick=()=>switchScene(tab.dataset.scene);
  for(const b of all('[data-panel]'))b.onclick=()=>{s.panel=b.dataset.panel;sync();};
  for(const b of all('[data-point]'))b.onclick=()=>{endpoint=b.dataset.point;sync();};
  for(const b of all('[data-policy]'))b.onclick=()=>{s.policy=b.dataset.policy;refresh();};
  for(const b of all('[data-view]'))b.onclick=()=>{
    s.cam=b.dataset.view;pressed('view',s.cam);station.look(s.cam);bar.clearLink();
  };
  for(const b of all('[data-path]'))b.onclick=()=>selectPath(b.dataset.path);
  for(const b of all('[data-plot]'))b.onclick=()=>{
    s.plot=b.dataset.plot;pressed('plot',s.plot);bar.clearLink();
    const gap=s.plot==='gap';
    plot.setAttribute('aria-label','沿途'+(gap?'间隙，单位毫米':'关节速率，单位弧度每秒')+'，横轴为秒');
    text($('results-title'),gap?'沿途离挡板有多近？':'关节什么时候停下来？');
    if(active())display(frame);
  };
  fitChoice($('target'));
  $('target').onchange=()=>{s.active=Number($('target').value);sync();station.draw();};
  $('add').onclick=()=>{
    if(s.obstacles.length>=4)return;
    s.active=s.obstacles.length;
    s.obstacles.push([{},{x:71,y:21,w:12,d:12,h:50},{x:45,y:-19,w:10,d:10,h:28},
      {x:26,y:42,w:14,d:10,h:40}][s.active]);
    refresh();
  };
  $('remove').onclick=()=>{
    if(s.obstacles.length<=1||permanent(s.active))return;
    s.obstacles.splice(s.active,1);
    s.active=Math.max(0,s.active-1);
    refresh();
  };
  $('swap').onclick=()=>{
    for(const k of 'xyz')[s['s'+k],s['g'+k]]=[s['g'+k],s['s'+k]];
    refresh(0);
  };
  $('shell').onclick=()=>{
    s.shell=!s.shell;
    $('shell').setAttribute('aria-pressed',String(s.shell));bar.clearLink();
    station.draw();
  };
  $('run').onclick=()=>{s.seed=s.seed%999+1;refresh();};
  $('reset').onclick=()=>switchScene(s.scene);
  $('retry').onclick=()=>compute(0);
  $('live').onclick=toggleTrial;
  $('encounter').onclick=()=>{
    if(!trial){drop();return;}
    play(false);setTrial(false);showOutcome();
    selectPath(result.trajectory?'trajectory':result.rejectedBrake?'rejectedBrake':'reference',s.notice);
  };
  $('play').onclick=()=>play(!animating);
  $('prev').onclick=()=>seek(frame-1);
  $('next').onclick=()=>seek(frame+1);
  $('rate').onclick=()=>setRate(rate===1?.5:rate===.5?.25:1);
  timeline.oninput=()=>seek(timeline.valueAsNumber);
  $('closest').onclick=()=>seek(active().info.near);
  $('risk').onclick=()=>selectPath('reference',at(result.reference.trace,result.reference.info.conflict)[0]);
  $('detail').ontoggle=()=>{if($('detail').open)showJoints();};
  $('csv').onclick=()=>download('ur5e-'+s.scene+'.csv',csv(s,result),'text/csv;charset=utf-8');
  $('json').onclick=()=>download('ur5e-'+s.scene+'.json',JSON.stringify(query,null,2)+'\n','application/json');
  bindScrubber(plot,()=>!!active()&&!timeline.disabled,t=>seek(indexAt(active().trace,active().finish*t)));
  new ResizeObserver(()=>drawPlot(plot,s,result,frame)).observe(plot);
  watchPalette(()=>{
    if(s.scene==='shuttle'){shuttle.repaint();return;}
    station.update(s,result,s.path);station.draw();
    drawPlot(plot,s,result,frame);
  });
  document.addEventListener('lab-pause',()=>play(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false);});
  window.addEventListener('pagehide',event=>{
    play(false);
    if(!event.persisted){worker?.terminate();station.dispose();}
  });
}
bind();
switchScene(s.scene,s);
