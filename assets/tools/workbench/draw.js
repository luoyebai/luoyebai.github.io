import { plotBounds, plotLayer } from '../../ui/plot.js';
import { COLS, ROWS, cell, xy } from './model.js';

export function board(w,h) {
  const size=Math.min((w-8)/COLS,(h-8)/ROWS);
  return {size,left:(w-COLS*size)/2,top:(h-ROWS*size)/2};
}
export function cellAt(canvas,x,y){
  const r=canvas.getBoundingClientRect(), box=board(r.width,r.height);
  const a=Math.floor((x-r.left-box.left)/box.size);
  const b=Math.floor((y-r.top-box.top)/box.size);
  return a<0||b<0||a>=COLS||b>=ROWS ? -1 : cell(a,b);
}
function brush(c,w,soft) {
  function line(points,stroke,width=1,dash=[]){
    if(points.length<2)return;
    c.beginPath();c.strokeStyle=stroke;c.lineWidth=width;c.setLineDash(dash);
    for(const pt of points)c.lineTo(...pt);
    c.stroke();c.setLineDash([]);
  }
  function circle(x,y,r,fill){
    c.beginPath();c.fillStyle=fill;c.arc(x,y,r,0,Math.PI*2);c.fill();
  }
  function rect(x,y,width,height,fill,radius=4){
    c.fillStyle=fill;c.beginPath();c.roundRect(x,y,width,height,radius);c.fill();
  }
  function label(text,x,y,align='center',fill=soft,size=w<390?11:12){
    c.textAlign=align;c.textBaseline='middle';c.fillStyle=fill;
    c.font=size+'px system-ui';c.fillText(text,x,y);
  }
  return {line,circle,rect,label};
}

export function paint(canvas, scene, data, position, map, cursor, trail) {
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!w||!h)return;
  const scale=Math.min(devicePixelRatio||1,2.5);
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  }
  const c=canvas.getContext('2d'),style=getComputedStyle(canvas);
  c.setTransform(scale,0,0,scale,0,0);c.clearRect(0,0,w,h);
  c.lineJoin='round';c.lineCap='round';
  const color=name=>style.getPropertyValue('--'+name).trim();
  const ink=color('text'),soft=color('text-2'),blue=color('wb-blue'),mint=color('wb-mint'),gold=color('wb-gold');
  const {line,circle,rect,label}=brush(c,w,soft);
  if(scene==='astar'){
    const {steps,path}=data;
    const {left,top,size:s}=board(w,h);
    const center=i=>{const [x,y]=xy(i);return [left+s*(x+.5),top+s*(y+.5)];};
    const step=steps[position-1],done=position===steps.length;
    const seen=new Set(steps.slice(0,position).map(e=>e.index)), open=new Set(step?.frontier);
    for(let i=0;i<COLS*ROWS;i++){
      const [x,y]=center(i);
      const wall=map.walls.has(i),visited=seen.has(i),queue=open.has(i);
      c.globalAlpha=wall?.68:queue?.6:visited?.26:.063;
      rect(x-s/2+1,y-s/2+1,s-2,s-2,wall?ink:queue?gold:visited?blue:ink,Math.min(3,s/7));
    }
    c.globalAlpha=1;
    if(done)line(path.map(center),mint,Math.max(2,s*.22));
    else if(step)circle(...center(step.index),s*.22,blue);
    for(const [i,col,txt] of [[map.start,blue,'S'],[map.end,mint,'G']]){
      const [x,y]=center(i);
      circle(x,y,s*.46,col);
      label(txt,x,y,'center',color('wb-on'),Math.min(12,Math.max(8,s*.72)));
    }
    if(canvas.matches(':focus-visible')){
      const [x,y]=center(cursor);c.lineWidth=2;c.strokeStyle=ink;c.strokeRect(x-s*.45,y-s*.45,s*.9,s*.9);
    }
    return;
  }
  if(scene==='pendulum'){
    const {x,theta,fallen}=data;
    const base=h*.60,center=w/2;
    const unit=Math.min((w-52)/5.6,h*.4);
    const sx=center+x*unit;
    // Enlarge the rod and cart on small screens, preserving the tilt angle.
    const length=Math.min(h*.44,w*.275);
    const tx=sx+Math.sin(theta)*length,ty=base-Math.cos(theta)*length;
    c.globalAlpha=.27;
    for(let i=-2;i<=2;i++){
      const xx=center+unit*i;
      line([[xx,base+22],[xx,base+31]],soft);
    }
    line([[sx,base],[sx,base-length-8]],ink,1,[4,5]);c.globalAlpha=1;
    line([[12,base+22],[w-12,base+22]],soft,2);
    for(let i=-2;i<=2;i+=2)label(i+' m',center+i*unit,base+41);
    rect(sx-25,base-3,50,17,blue,5);
    for(const offset of [-15,15]){
      circle(sx+offset,base+16,6,ink);circle(sx+offset,base+16,2,blue);
    }
    line([[sx,base],[tx,ty]],ink,5);
    circle(sx,base,6,blue);circle(sx,base,2,ink);
    circle(tx,ty,10,fallen?gold:mint);circle(tx-2,ty-3,3,'#ffffff88');
    const baseline=h*.885;
    c.globalAlpha=.22;line([[12,baseline],[w-12,baseline]],soft);c.globalAlpha=1;
    line(trail.map(([t,a])=>[w-12-(data.t-t)*(w-24)/6,baseline-Math.min(1,Math.max(-1,a*2))*h*.083]),gold,1.75);
    return;
  }
  const {rows}=data;
  const {left,right}=plotBounds(w), bottom=h-31, top=15;
  const {points,trace}=plotLayer(c,rows,[scene,w,h,scale,ink,soft,blue,mint,gold],pen=>{
    const {line,circle,label}=brush(pen,w,soft);
    const kal=scene==='kalman';
    const visible=kal?[1,2,3]:[1];
    const range=rows.flatMap(row=>visible.map(index=>row[index]));
    const min=Math.floor(Math.min(0,...range)*2)/2-.1;
    const max=Math.ceil(Math.max(1.1,...range)*2)/2+.1;
    const X=t=>left+t*(right-left)/10,Y=x=>bottom-(x-min)/(max-min)*(bottom-top);
    const step=max-min>4?1:.5;
    for(let i=Math.ceil(min/step);i<=max/step;i++){
      const y=Y(i*step);
      pen.globalAlpha=.14;line([[left,y],[right,y]],soft);pen.globalAlpha=1;
      label((i*step).toFixed(1),left-7,y,'right');
    }
    for(let t=0;t<=10;t+=2){
      pen.globalAlpha=.14;line([[X(t),top],[X(t),bottom]],soft);pen.globalAlpha=1;
      label(t+' s',X(t),bottom+17);
    }
    if(kal){
      pen.globalAlpha=.55;
      for(const [t,,z] of rows)circle(X(t),Y(z),1.55,gold);
      pen.globalAlpha=1;
      line(rows.map(row=>[X(row[0]),Y(row[1])]),mint,1.8,[6,4]);
    }else{
      line([[left,Y(1)],[right,Y(1)]],mint,1.8,[6,4]);
      line([[X(4),top],[X(4),bottom]],gold,1,[3,5]);
    }
    const col=kal?3:1, pts=rows.map(row=>[X(row[0]),Y(row[col])]);
    pen.globalAlpha=.32;line(pts,blue,2);
    const trace=new Path2D();
    for(const [x,y] of pts) trace.lineTo(x,y);
    return {points:pts,trace};
  });
  const [x,y]=points[position];
  c.save();
  c.beginPath();c.rect(0,0,x,h);c.clip();
  c.lineWidth=2.6;c.strokeStyle=blue;c.stroke(trace);
  c.restore();
  line([[x,top],[x,bottom]],soft,1,[2,5]);circle(x,y,6,ink);circle(x,y,4,blue);
}
