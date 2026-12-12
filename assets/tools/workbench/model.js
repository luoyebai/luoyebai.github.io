// SI units throughout. The visual clock never controls numerical step size.
const clamp = (v, limit) => Math.min(limit, Math.max(-limit, v));

export function pid({kp, ki, kd, load, anti}) {
  // Unit mass driven by a force-limited actuator. Use derivative on
  // measurement so a change in the reference cannot inject a derivative kick.
  let x=0, v=0, sum=0, max=0, lastOutside=0, area=0;
  const rows=[], dt=.002;
  for(let i=0;i<=5000;i++){
    const t=i*dt, e=1-x;
    const wanted=kp*e+ki*sum-kd*v;
    const u=clamp(wanted,12);
    if(i%10===0) rows.push([t,x,u,e]);
    max=Math.max(max,x);
    if(Math.abs(e)>.02) lastOutside=t;
    if(i===5000)break;
    if(!anti || (wanted-u)*e<=0) sum+=e*dt;
    area+=Math.abs(e)*dt;
    v+=dt*(u-1.6*v-2*x-(t>=4?load:0));
    x+=v*dt;
  }
  return {rows, metrics:[Math.max(0,max-1)*100,100*Math.abs(1-x),area],lastOutside};
}

export function pendulum(angle) {
  return {x:0,v:0,a:0,theta:angle*Math.PI/180,omega:0,t:0,fallen:false};
}

export function stepPendulum(s,{gain,rate,feedback},dt=1/240) {
  // Point mass at the end of a massless rod. The cart is an ideal acceleration
  // source, with saturation. Positive angles tilt towards positive cart x.
  if(s.fallen)return;
  s.a=feedback?clamp(gain*s.theta+rate*s.omega+.8*s.x+1.45*s.v,10):0;
  const accel=(9.81*Math.sin(s.theta)-s.a*Math.cos(s.theta))/.7;
  s.omega+=dt*accel;
  s.theta+=dt*s.omega;
  s.x+=dt*(s.v+.5*s.a*dt);
  s.v+=dt*s.a;
  s.t+=dt;
  if(Math.abs(s.theta)>=Math.PI/2 || Math.abs(s.x)>=2.5)s.fallen=true;
}

export function kalman({noise, q, r, seed}) {
  // A seeded, fixed observation stream makes successive tunings comparable.
  let state=seed>>>0;
  function rand(){
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return (state+.5)/4294967296;
  }
  let x=0, p=1, observed=0, filtered=0;
  const rows=[];
  for(let i=0;i<=400;i++){
    const t=i/40;
    const truth=.7*Math.sin(t*1.36)+.22*Math.sin(3*t)+(t>=5?.8:0);
    const gaussian=Math.sqrt(-2*Math.log(rand()))*Math.cos(Math.PI*2*rand());
    const z=truth+noise*gaussian;
    p+=q;
    const k=p/(p+r);
    x+=k*(z-x);
    p*=(1-k);
    observed+=(z-truth)**2;filtered+=(x-truth)**2;
    rows.push([t,truth,z,x,k]);
  }
  return {rows,metrics:[Math.sqrt(observed/rows.length),Math.sqrt(filtered/rows.length),rows.at(-1)[4]]};
}

export const COLS=24, ROWS=16;
export const cell=(x,y)=>x+y*COLS;
export const xy=i=>[i%COLS,Math.floor(i/COLS)];
export function gridPreset(map=0){
  const walls=new Set();
  const start=cell(2,8),end=cell(21,7);
  if(map===0) {
    for(let i=0;i<14;i++) {
      walls.add(cell(7,i));
      walls.add(cell(16,i+2));
    }
    for(let i=0;i<8;i++)walls.add(cell(11,i+5));
  }else if(map===1){
    for(let i=0;i<ROWS;i++)walls.add(cell(12,i));
  }
  return {start,end,walls};
}
export function search({start,end,walls}) {
  const [gx,gy]=xy(end);
  const heuristic=i=>{const [x,y]=xy(i);return Math.abs(gx-x)+Math.abs(gy-y);};
  // At most 384 cells. A scan of the frontier keeps tie-breaking stable.
  const parent=new Map(), distance=new Map([[start,0]]), open=new Set([start]), closed=new Set();
  const steps=[],path=[];
  while(open.size){
    let best=null, cost=Infinity, h=Infinity;
    for(const i of open) {
      const hi=heuristic(i), f=hi+distance.get(i);
      if(f<cost || (f===cost && hi<h)){ best=i;cost=f;h=hi; }
    }
    open.delete(best);closed.add(best);
    const [x,y]=xy(best);
    if(best!==end){
      for(const [a,b] of [[x+1,y],[x,y+1],[x-1,y],[x,y-1]]){
        const n=cell(a,b);
        if(a<0||b<0||a>=COLS||b>=ROWS||closed.has(n)||walls.has(n))continue;
        const next=distance.get(best)+1;
        if(next>=(distance.get(n)??Infinity))continue;
        distance.set(n,next);parent.set(n,best);open.add(n);
      }
    }
    steps.push({index:best,frontier:[...open],g:distance.get(best),h});
    if(best===end){
      for(let cur=end;cur!==undefined;cur=parent.get(cur))path.unshift(cur);
      break;
    }
  }
  return {steps,path};
}

// Fixed-size hex bitmap. Neither raw image data nor arbitrary markup enters a URL.
export function mapCode({walls,start,end}){
  let bits='';
  for(let i=0;i<COLS*ROWS;i+=4){
    let n=0;
    for(let j=0;j<4;j++)n|=Number(walls.has(i+j))<<j;
    bits+=n.toString(16);
  }
  return start+'-'+end+'-'+bits;
}
export function readMap(text){
  const m=/^(\d{1,3})-(\d{1,3})-([0-9a-f]{96})$/.exec(text||'');
  if(!m || +m[1]>=COLS*ROWS || +m[2]>=COLS*ROWS || +m[1]===+m[2])return gridPreset();
  const start=+m[1],end=+m[2],walls=new Set();
  for(let i=0;i<COLS*ROWS;i++)if(i!==start&&i!==end&&(parseInt(m[3][i>>2],16)&1<<(i%4)))walls.add(i);
  return {start,end,walls};
}
