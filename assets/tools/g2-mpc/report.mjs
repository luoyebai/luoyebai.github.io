import {plotBounds,plotLayer} from '../../ui/plot.js';

export const methods=['mpc','qp'];
export const labels={mpc:'MPC',qp:'分部 QP',baseline:'MPC 原权重',
  arms:'仅双臂',upper:'上半身',mobile:'上半身 + 底盘'};
export const modes=['arms','upper','mobile'];
export const fmt=value=>value==null?'—':Math.abs(value)<.0005?'0.000':
  value.toFixed(Math.abs(value)<10?3:Math.abs(value)<100?2:1);
export const speedUnit=axis=>axis<2?'m/s':'rad/s';

// Convert the position commands back to the speed chosen for [k,k+1].
// Base commands are already velocities. The first joint command starts at
// home and the last measurement has no outgoing command.
export function reading(run,k,metric,axis,reference=false){
  const f=run?.frames[k];
  if(!f)return null;
  if(metric!=='speed')return reference?f.ikErr:f[metric];
  const {frames}=run;
  if(!frames[k+1])return null;
  const h=frames[1].t;
  if(reference)return (frames[k+1].ref[axis]-f.ref[axis])/h;
  if(axis<3)return f.c[axis];
  return (f.c[axis]-(k?frames[k-1].c:f.ref)[axis])/h;
}

// Compare simultaneous samples, not the two (possibly asynchronous) peaks.
// There is no new command after the last measured state.
export function compareText(a,b,metric,axis=4){
  if(!a||!b)return {text:'当前分工只有一种有效回放，无法计算差距。'};
  const slew=metric==='slew';
  const key=slew?'slew_rms_pct':'motion_rms_mm';
  const x=a.summary[key],y=b.summary[key],gap=Math.abs(x-y);
  const name=slew?'全程指令变化':'运动段双手 RMS';
  const lower=x<y?'MPC':'分部 QP',other=x<y?'分部 QP':'MPC';
  const unit=slew?' 个百分点':' mm';
  let text=gap<.0005?name+'相差不到 0.001'+unit+'。':
    name+'，'+lower+' 比'+(other==='MPC'?' MPC':'分部 QP')+' 低 '+fmt(gap)+unit+'。';
  let frame=0,maximum=0;
  const count=a.frames.length-(metric==='err'?0:1);
  for(let i=0;i<count;i++){
    const delta=Math.abs(reading(a,i,metric,axis)-reading(b,i,metric,axis));
    if(delta>maximum){maximum=delta;frame=i;}
  }
  if(metric==='speed'){
    const amount=maximum<.0005?'不到 0.001':fmt(maximum);
    text='两条速度指令最多相差 '+amount+' '+speedUnit(axis)+'。点线是逆解给出的参考速度。';
  }
  return {text,frame:maximum>=.0005?frame:null,maximum};
}

// Keep the viewport fixed during a scrub. Re-centre for a jump beyond
// the visible segment, and clamp to a full interval at either endpoint.
export function chartWindow(run,index,zoom,prior){
  const last=run.frames.length-1,span=Math.min(last,Math.round(1/run.frames[1].t));
  if(!zoom)return {start:0,end:last};
  if(prior && prior.start>=0 && prior.end<=last && prior.end-prior.start===span &&
      index>=prior.start && index<=prior.end)return prior;
  const start=Math.min(last-span,Math.max(0,index-Math.floor(span/2)));
  return {start,end:start+span};
}

// A single set of axes keeps the two traces comparable on every theme.
// Colour, line pattern and point shape all encode the method.
export function drawChart(canvas,root,mpc,qp,metric,index,axis,range){
  const run=mpc||qp;
  if(!run)return;
  const {frames,n}=run,w=canvas.clientWidth,h=canvas.clientHeight;
  const {start,end}=range,span=end-start;
  if(!w||!h)return;
  const scale=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  }
  const g=canvas.getContext('2d');
  g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,w,h);
  const top=12,bottom=h-26,{left,right}=plotBounds(w);
  const style=getComputedStyle(root);
  const ink=style.getPropertyValue('--text-2').trim()||'#748495';
  const primary=style.getPropertyValue('--gt').trim(),secondary=style.getPropertyValue('--ga').trim();
  const {X,Y}=plotLayer(g,frames,[w,h,scale,ink,primary,secondary,metric,qp,mpc,axis,start,end],pen=>{
    const values=(r,ref=false)=>Array.from({length:span+1},(_,k)=>reading(r,k+start,metric,axis,ref));
    const series=[
      metric!=='slew'&&[values(run,true),ink,[2,4],1.7],
      qp&&[values(qp),secondary,[7,4],2.3],
      mpc&&[values(mpc),primary,[],2.4]
    ].filter(Boolean);
    const maximum=Math.max(.01,...series.flatMap(([data])=>data.map(v=>Math.abs(v??0))));
    const unit=10**Math.floor(Math.log10(maximum));
    const ymax=Math.ceil(maximum/unit*2)*unit*.5;
    const ymin=metric==='speed'?-ymax:0;
    const X=i=>left+(right-left)*(i-start)/span,Y=y=>bottom-(bottom-top)*(y-ymin)/(ymax-ymin);

    if(n<end){
      const x=X(Math.max(n,start));
      pen.fillStyle=primary;pen.globalAlpha=.078;pen.fillRect(x,top,right-x,bottom-top);pen.globalAlpha=1;
    }
    pen.fillStyle=ink;pen.font='11px system-ui';pen.textBaseline='middle';
    const marks=metric==='speed'?4:3;
    for(let i=0;i<=marks;i++){
      const val=ymin+i*(ymax-ymin)/marks;
      pen.textAlign='right';
      pen.fillText(val.toFixed(ymax<.1?3:ymax<1?2:ymax<10?1:0),left-6,Y(val));
      pen.beginPath();pen.strokeStyle=ink;pen.globalAlpha=val===0 ? .45 : .19;pen.lineWidth=1;
      pen.moveTo(left,Y(val));pen.lineTo(right,Y(val));pen.stroke();pen.globalAlpha=1;
    }
    pen.textAlign='center';
    for(let i=0;i<=4;i++){
      const tick=start+i*span/4;
      pen.fillText((+(tick*frames[1].t).toFixed(2))+'s',X(tick),h-10);
    }
    for(const [data,color,dash,width] of series){
      pen.beginPath();pen.setLineDash(dash);pen.lineWidth=width;pen.strokeStyle=color;
      data.forEach((v,i)=>{
        if(v!=null)i?pen.lineTo(X(start+i),Y(v)):pen.moveTo(X(start+i),Y(v));
      });
      pen.stroke();
    }
    return {X,Y};
  });
  g.setLineDash([]);g.strokeStyle=ink;g.lineWidth=1;
  g.beginPath();g.moveTo(X(index),top);g.lineTo(X(index),bottom);g.stroke();
  const q=reading(qp,index,metric,axis),m=reading(mpc,index,metric,axis);
  if(q!=null){
    g.fillStyle=secondary;g.fillRect(X(index)-4,Y(q)-4,8,8);
  }
  if(m!=null){
    g.fillStyle=primary;g.beginPath();g.arc(X(index),Y(m),3.6,0,Math.PI*2);g.fill();
  }
}

export function traceCsv(results,s,names){
  const header=['mode','time_s','dx_m','dy_m','dz_m','yaw_deg','duration_s','preview_ms','base_cost','lag_factor','iteration_limit',
    'left_mm','right_mm','rms_mm','ik_mm','span_mm','path_mm','com_margin_mm','arm_pair_gap_mm','left_angle_deg','right_angle_deg',
    ...['goal','tcp'].flatMap(p=>['lx','ly','lz','rx','ry','rz'].map(c=>p+'_'+c+'_m')),
    ...['measured','ref','command'].flatMap(k=>names.map(n=>k+'_'+n)),
    'controller','q_pos','q_aux','q_vel','r_slew','slew_rms_pct','mean_control_us','frame'];
  const rows=[header.join(',')];
  for(const m of modes)for(const method of methods){
    const result=results[method][m];
    if(!result)continue;
    for(const [k,f] of result.frames.entries()){
      const data=[m,f.t,s.dx,s.dy,s.dz,s.yaw,s.seconds,result.look*20,s.cost,s.lag,method==='mpc'?s.budget:'',
        ...f.errors,f.err,f.ikErr,f.spacing,f.path,f.margin,f.gap,...f.orientation,...f.goal,...f.tcp,...f.q,...f.ref,...f.c,
        method,...result.weights,f.slew,result.summary.mean_control_us,k];
      rows.push(data.map(x=>typeof x==='number'?Number(x.toPrecision(10)):x).join(','));
    }
  }
  return rows.join('\r\n')+'\r\n';
}
