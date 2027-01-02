import {slider,button,text,arrowNavigation} from '../../ui/lab.js';
import {buildQuery,preset,world,quantise} from './state.mjs';
import {mm,sec,link,download} from './readings.mjs';

const $=name=>document.getElementById('ap-'+name);
const nodes=key=>[...document.querySelectorAll('#ap-lab [data-'+key+']')];
function press(key,current){
  for(const btn of nodes(key))btn.setAttribute('aria-pressed',String(btn.dataset[key]===current));
}
const goalName=i=>i?'B':'A';
const peakJoin=tick=>tick.joinSpeed.toFixed(3)+' rad/s';
const toTargets=s=>world(s).map(o=>o.center);
const recordTitle='t_s,speed_flow_rad_s,speed_stop_rad_s,gap_flow_mm,gap_stop_mm,arrivals_flow,arrivals_stop,redirects,brakes_flow,brakes_stop,limited_flow,limited_stop,join_max_rad_s';
function record(rows,count){
  const fields=[recordTitle];
  for(const who of ['requested','flow','stop'])for(let i=1;i<=count;i++)fields.push(who+i+'_x_m',who+i+'_y_m');
  for(const who of ['flow','stop'])for(const group of ['q','dq'])for(let i=1;i<=6;i++)fields.push(who+'_'+group+i);
  return [fields.join(','),...rows.map(r=>r.map(v=>Number(v.toFixed(7))).join(','))].join('\n')+'\n';
}
function graph(canvas,log,mode,margin){
  const ctx=canvas.getContext('2d'),w=canvas.clientWidth,h=canvas.clientHeight;
  if(!ctx||!w||!h||!log.length)return;
  const ratio=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  const css=getComputedStyle(canvas);
  const end=Math.max(8,log.at(-1)[0]),start=end-8;
  const first=Math.max(0,log.length-802),gap=mode==='gap',idx=gap?3:1;
  const left=38,right=w-10,top=19,bottom=h-23;
  let high=gap?300:1.5;
  for(let i=first;i<log.length;i++)high=Math.max(high,log[i][idx],log[i][idx+1]);
  const grid=gap?150:.6;
  high=Math.ceil(high/grid)*grid;
  const x=t=>left+(right-left)*(t-start)/8,y=v=>bottom-(bottom-top)*v/high;
  const line=(a,b,c,d)=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke();};
  ctx.font='12px system-ui,sans-serif';ctx.textBaseline='middle';
  ctx.fillStyle=css.color;ctx.textAlign='left';ctx.fillText(gap?'mm':'rad/s',left,7);
  ctx.textAlign='right';ctx.strokeStyle=css.getPropertyValue('--border-2').trim();
  ctx.setLineDash([]);ctx.lineWidth=1;
  for(let i=0;i<4;i++){
    const value=high*i/3;
    line(left,y(value),right,y(value));
    ctx.fillText(value.toFixed(gap?0:1),left-7,y(value));
  }
  for(let i=0;i<=4;i++){
    ctx.textAlign=i===4?'right':'center';const t=start+i*2;
    ctx.fillText(t.toFixed(1)+' s',x(t),h-9);
  }
  ctx.save();ctx.beginPath();ctx.rect(left-1,top-3,right-left+2,bottom-top+5);ctx.clip();
  if(gap){
    ctx.fillStyle=css.getPropertyValue('--ap-blocked').trim();ctx.globalAlpha=.15;
    ctx.fillRect(left,y(margin),right-left,bottom-y(margin));ctx.globalAlpha=1;
  }
  for(const i of [0,1]){
    ctx.lineWidth=i?1.9:2.6;ctx.strokeStyle=css.getPropertyValue(i?'--ap-blocked':'--ap-route').trim();
    ctx.setLineDash(i?[5,4]:[]);ctx.beginPath();
    for(let k=first;k<log.length;k++){
      const row=log[k];
      if(k===first)ctx.moveTo(x(row[0]),y(row[idx+i]));else ctx.lineTo(x(row[0]),y(row[idx+i]));
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function makeShuttle({root,station,bar,reset,error}) {
  let worker=null,s=null,playing=false,frame=null,logs=[],mode='speed',pace=1;
  let inflight=false,loopId=0,budget=0,clock=0,watchdog,dirty=false,seen=false,lastPaint=0,visibilityHold=false;
  const updates={};
  function updateInputs() {
    const chosen=s.obstacles[s.active];
    updates.x(chosen.x);updates.y(chosen.y);updates.rail(s.rail);
    press('block',String(s.active));
    station.destinations=toTargets(s);
    bar.clearLink();
  }
  function edit(x,y) {
    if(!s)return;
    s.demo=false;
    Object.assign(s.obstacles[s.active],{x:quantise('x',x),y:quantise('y',y)});
    updateInputs();dirty=true;
    if(!playing)station.draw();
  }
  function select(i) {
    s.active=i;
    updateInputs();
    station.draw();
  }
  function repaint() {
    if(!s)return;
    graph($('roll'),logs,mode,s.margin);
    if(frame){
      station.light=document.documentElement.dataset.mode==='light';
      station.grid.material.color.setHex(station.light?0x6a809a:0xaccbe6);
      station.grid.material.opacity=station.light?.32:.23;
      station.stream(frame);
    }
  }
  function summary(f) {
    const goal=goalName(f.target);
    text($('direction'),'前往 '+goal);
    const badge=!playing?'已暂停':f.limited?'挡板受限':f.blocked?(f.legs?'正在让行':'等待通路'):
      f.legs>1?'绕向 '+goal:'前往 '+goal;
    text($('badge'),badge);
    const [name,detail]=!playing?['已暂停','继续后，挡板会朝你指定的位置移动。']:
      f.limited?['挡板移动受限','按指针移动会挤进手臂。实心挡板只沿通过检查的路线移动，试着往旁边拖一点。']:
      f.blocked?(f.legs?['减速或让行','暂时没有通往 '+goal+' 的路线。先给挡板让出空间。']:
        ['等待通路','通往 '+goal+' 的路被挡住了。把挡板移开，手臂会自动继续。']):
      s.demo?['演示中','观察手臂改道时的速率。直接拖动挡板就能接手。']:
      f.legs>1?['正在绕行','青色是接下来的路线，蓝色是刚刚走过的轨迹。']:
      ['连续往返','把挡板拖到青色路线上。只要原路仍能通过，机械臂就沿原路走。'];
    text($('outcome'),name);text($('explain'),detail);
    root.dataset.limited=String(f.limited);
    root.dataset.running=String(playing);
  }
  // Sample timestamps describe the end of a 10 ms tick. A replacement starts at its beginning.
  function display({primary:f,samples,demo,command}) {
    const old=frame;
    frame=f;
    if(s.demo) {
      s.demo=demo;
      const x=Math.round(command[0][0]*100);
      if(s.obstacles[0].x!==x){s.obstacles[0].x=x;updateInputs();}
    }
    station.stream(f);
    const row=f.row;
    if(f.redirects!==(old?.redirects||0)) {
      const changed=samples.find(r=>r[7]===f.redirects);
      text($('last'),sec(changed[0]-.01)+' 改道。接上新路线时，转得最快的关节仍有 '+peakJoin(f)+'。');
    }else if(f.brakes!==(old?.brakes||0)){
      const changed=samples.find(r=>r[8]===f.brakes);
      text($('last'),sec(changed[0]-.01)+' 开始制动。新路线暂时没能通过检查。');
    }
    const previous=logs.at(-1);
    for(const [index,id] of [[5,'f-first'],[6,'b-first']]){
      if(!previous?.[index] && samples.at(-1)[index]){
        text($(id),sec(samples.find(r=>r[index])[0]));
      }
    }

    logs.push(...samples);
    if(logs.length>3001)logs.splice(0,logs.length-3001);
    text($('gap'),mm(row[4]));text($('link'),link(row[5]));
    text($('switches'),f.redirects+' 次');text($('arrivals'),f.arrivals+' 次');
    text($('elapsed'),sec(row[0]));summary(f);
    const r=samples.at(-1);
    for(const [id,v] of [['f-arr',r[5]],['b-arr',r[6]],['f-stop',r[8]],['b-stop',r[9]],
      ['f-gap',mm(r[3]/1000)],['b-gap',mm(r[4]/1000)]])text($(id),String(v));
    if(!seen){
      seen=true;
      root.setAttribute('aria-busy','false');root.dataset.outcome='ok';
      $('share').disabled=false;$('loading').hidden=true;
      $('hold').disabled=$('record').disabled=false;
    }
    const now=performance.now();
    if(!old||now-lastPaint>=65||!playing){graph($('roll'),logs,mode,s.margin);lastPaint=now;}
  }
  function stop(){
    clearTimeout(watchdog);cancelAnimationFrame(loopId);
    playing=false;visibilityHold=false;inflight=false;
    worker?.terminate();worker=null;s=null;frame=null;logs=[];
    station.destinations=null;root.dataset.running='false';root.dataset.limited='false';
  }
  function fail(message){
    stop();
    error(message||'实时规划线程未响应。请重新加载或重置场景。',true);
    $('hold').disabled=$('record').disabled=true;
  }
  function send(steps,query){
    if(!worker||inflight)return;
    inflight=true;
    worker.postMessage({query,steps,targets:station.destinations,rail:s.rail,demo:s.demo});
    watchdog=setTimeout(()=>fail(),query?16000:5000);
  }
  // Backpressure: only the newest pointer position matters. Keep at most
  // 70 ms of work; a suspended tab must never catch up by jumping ahead.
  function update(time){
    if(!playing||!worker)return;
    if(clock)budget=Math.min(70,budget+Math.max(0,time-clock)*pace);
    clock=time;
    if(!inflight && budget>=10) {
      const n=Math.floor(budget/10);
      budget-=n*10;send(n);
    }
    if(dirty){dirty=false;station.draw();}
    loopId=requestAnimationFrame(update);
  }
  function run(on) {
    if(!worker)return;
    cancelAnimationFrame(loopId);clock=0;budget=0;
    playing=on && !document.hidden;
    text($('hold'),playing?'暂停':'继续');
    if(frame)summary(frame);
    if(playing)loopId=requestAnimationFrame(update);
    else repaint();
  }
  function open(state){
    stop();s=state;seen=false;
    const query=buildQuery(s);
    station.update(s,{report:{verdict:'clear'}},'trajectory');station.frame(null);
    root.dataset.path='trajectory';root.dataset.unsafe='false';root.dataset.outcome='ok';
    $('live').hidden=true;
    $('legend').className='';
    const labels=$('legend').querySelectorAll('span');
    text(labels[0],'规划');text(labels[1],'已走');
    text($('last'),'观察曲线，看看改道时关节有没有停下。');
    text($('badge'),'准备往返');text($('loading'),'正在加载实时工位…');
    $('loading').hidden=false;$('hold').disabled=$('record').disabled=true;
    text($('elapsed'),'0.00 s');
    for(const id of ['f-first','b-first','f-gap','b-gap','gap','link'])text($(id),'—');
    for(const id of ['f-stop','b-stop','f-arr','b-arr'])text($(id),'0');
    for(const id of ['switches','arrivals'])text($(id),'0 次');
    $('roll').getContext('2d')?.clearRect(0,0,$('roll').width,$('roll').height);
    text($('outcome'),'准备往返');text($('explain'),'正在检查起点和挡板。');
    $('pick').replaceChildren();
    s.obstacles.forEach((_,i)=>{
      const b=button($('pick'),'','挡板 '+(i+1),()=>select(i));b.dataset.block=i;
    });
    $('pick').hidden=s.obstacles.length<2;
    press('cell',s.preset);
    updateInputs();
    const url=new URL('./shuttle-worker.mjs',import.meta.url);
    url.search=new URL(import.meta.url).search;
    const owner=worker=new Worker(url,{type:'module'});
    owner.onerror=e=>{e.preventDefault();if(worker===owner)fail();};
    owner.onmessage=({data})=>{
      if(owner!==worker)return;
      inflight=false;clearTimeout(watchdog);
      if(data.error){fail(data.error);return;}
      display(data);
    };
    send(0,query);run(true);
  }
  function restart(cell,demo=false){
    if(!s)return;
    const next=preset('shuttle',cell);
    Object.assign(next,{demo,cam:s.cam,shell:s.shell});
    reset(next);
  }
  for(const [key,label,min,max,step,unit] of [
    ['x','前后 X',12,90,1,'cm'],['y','左右 Y',-60,60,1,'cm'],['rail','挡板速度',30,130,5,'cm/s']
  ]){
    updates[key]=slider($('drag-fields'),{id:'ap-drag-'+key,label,min,max,step,format:v=>v+' '+unit,
      input(v){
        if(!s)return;
        const o=s.obstacles[s.active];
        if(key==='rail'){s.rail=v;bar.clearLink();}
        else edit(key==='x'?v:o.x,key==='y'?v:o.y);
      }});
  }
  for(const b of nodes('cell'))b.onclick=()=>restart(b.dataset.cell);
  $('script').onclick=()=>restart('single',true);
  for(const b of nodes('place'))b.onclick=()=>{
    if(!s)return;
    const dest=b.dataset.place;
    if(dest==='out')edit(89,s.obstacles.length===1?0:s.active?28:-28);
    else if(dest==='route')edit(55,0);
    else {
      const key=frame?.target===0?'s':'g';
      edit(s[key+'x'],s[key+'y']);
    }
  };
  for(const b of nodes('reading'))b.onclick=()=>{
    mode=b.dataset.reading;press('reading',mode);
    $('roll').setAttribute('aria-label','两种策略最近 8 秒的'+(mode==='gap'?'间隙':'关节速率'));
    repaint();
  };
  for(const id of ['cell','pick','reading'])arrowNavigation($(id));
  $('hold').onclick=()=>run(!playing);
  $('pace').onclick=()=>{pace=pace===1?.5:pace===.5?.25:1;text($('pace'),pace+'×');};
  $('record').onclick=()=>{if(s&&logs.length)download('ur5e-shuttle.csv',record(logs,s.obstacles.length),'text/csv;charset=utf-8');};
  new ResizeObserver(()=>{if(s)graph($('roll'),logs,mode,s.margin);}).observe($('roll'));
  document.addEventListener('visibilitychange',()=>{
    if(!s)return;
    if(document.hidden){visibilityHold=playing;run(false);}
    else if(visibilityHold){visibilityHold=false;run(true);}
  });
  document.addEventListener('lab-pause',()=>{visibilityHold=false;run(false);});
  window.addEventListener('pagehide',e=>{if(e.persisted)run(false);else stop();});
  return {open,select,edit,stop,repaint};
}
