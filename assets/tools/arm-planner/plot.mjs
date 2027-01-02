import {plotBounds,plotLayer} from '../../ui/plot.js';
import {at,speed} from './readings.mjs';

export function drawPlot(canvas,s,result,frame){
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
  if(w<5||h<5)return;
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(!result?.[s.path]){ctx.clearRect(0,0,w,h);return;}
  const path=result[s.path],times=path.trace,end=Math.max(.01,times.finish);
  const gap=s.plot==='gap', margin=s.margin;
  const value=gap?r=>Math.max(0,1000*r[4]):speed;
  const {left,right}=plotBounds(w),top=19,bottom=h-25;
  const x=t=>left+(right-left)*t/end;
  const light=document.documentElement.dataset.mode==='light';
  const safe=light?'#037864':'#46e1c8',before=light?'#b83e52':'#ff839e';
  const raw=light?'#3f58b8':'#9cb4ff';
  const colors={trajectory:safe,reference:before,raw,alternative:raw,rejectedBrake:light?"#a05700":"#ffc974"};
  const css=getComputedStyle(canvas);
  const fg=css.color,grid=css.getPropertyValue('--border-2');
  const list=(['raw','alternative'].includes(s.path)?['trajectory',s.path]:['reference','trajectory','rejectedBrake']).filter(k=>result[k]);
  if(s.path==='reference')list.reverse();
  const ymax=plotLayer(ctx,result,[w,h,dpr,s.path,s.plot,margin,fg,grid,light],c=>{
    let max=gap?Math.max(50,margin*1.6):.5;
    for(const key of list){
      const tr=result[key].trace;
      for(let i=0;i<tr.count;i++){
        const row=at(tr,i);
        if(row[0]>end)break;
        const y=value(row);
        if(Number.isFinite(y))max=Math.max(max,y);
      }
    }
    const unit=gap?(max>450?200:max>160?100:40):max>2?.8:.4;
    max=Math.ceil((max*1.03)/unit)*unit;
    const y=v=>bottom-v/max*(bottom-top);
    c.font='11px system-ui,sans-serif';
    c.lineWidth=1;c.textBaseline='middle';
    const line=(x1,y1,x2,y2)=>{c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();};
    c.fillStyle=fg;c.textAlign='right';
    for(let k=0;k<=4;k++){
      const v=k*max/4;
      c.strokeStyle=grid;
      line(left,y(v),right,y(v));
      c.fillText(v.toFixed(gap?0:1),left-8,y(v));
    }
    const n=w<450?3:5;
    for(let i=0;i<=n;i++){
      const u=end*i/n;
      c.textAlign=i===n?'right':'center';
      c.fillText(u.toFixed(2)+' s',x(u)+(i===n?5:0),h-10);
    }
    c.textAlign='left'; c.fillText(gap?'mm':'rad/s',left+1,8);
    if(gap){
      c.textAlign='right';c.fillStyle=before;
      c.fillText('预留 '+margin+' mm',right,8);
    }
    c.save();
    c.beginPath();c.rect(left-1,top,right-left+2,bottom-top+2);c.clip();
    if(gap){
      c.fillStyle=light?'#b6364817':'#fc637721';
      c.fillRect(left,y(margin),right-left,bottom-y(margin));
      c.strokeStyle=before;c.setLineDash([2,3]);
      line(left,y(margin),right,y(margin));
    }
    const {notice,brake,stopped,resume}=result.report;
    if(notice!=null) {
      c.strokeStyle=fg;c.setLineDash([2,4]);
      line(x(notice),top,x(notice),bottom);
      if(brake!=null&&stopped!=null){
        c.fillStyle=light?'#d9931624':'#ffc47624';
        c.fillRect(x(brake),top,x(stopped)-x(brake),bottom-top);
        if(resume!=null&&result.status==='ok'){
          c.fillStyle=light?'#098b7321':'#72edda17';
          c.fillRect(x(stopped),top,x(resume)-x(stopped),bottom-top);
        }
      }
    }
    for(const key of list){
      const tr=result[key].trace;
      c.setLineDash(key==='reference'?[6,4]:[]);
      c.strokeStyle=colors[key];
      c.lineWidth=key===s.path?2.6:1.6;
      c.beginPath();
      let drawing=false;
      for(let k=0;k<tr.count;k++){
        const row=at(tr,k),v=value(row);
        if(!Number.isFinite(v)){drawing=false;continue;}
        if(!drawing)c.moveTo(x(row[0]),y(v));
        else c.lineTo(x(row[0]),y(v));
        drawing=true;
        if(row[0]>=end)break;
      }
      c.stroke();
    }
    c.restore();
    return max;
  });
  const row=at(times,frame),cx=x(row[0]),v=value(row);
  ctx.strokeStyle=fg;ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(cx,top);ctx.lineTo(cx,bottom);ctx.stroke();
  if(Number.isFinite(v)){
    ctx.beginPath();ctx.arc(cx,bottom-v/ymax*(bottom-top),4.4,0,Math.PI*2);
    ctx.fillStyle=colors[s.path];ctx.fill();
    ctx.strokeStyle=light?'#fff':'#181926';ctx.lineWidth=1.3;ctx.stroke();
  }
}
