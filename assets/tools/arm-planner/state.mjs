import {arm} from '../kinematics/model.js';

export const scenes=['avoid','moving','replan','shuttle'];
export const presets={
  avoid:[['barrier','一道挡板'],['elbow','只挡手臂'],['corner','两块挡板'],['blocked','堵住终点']],
  moving:[['short','短暂停留'],['long','长时间挡路'],['gates','两道闸门'],['clear','错开到达']],
  shuttle:[['single','单挡板'],['pair','双挡板']],
  replan:[['early','提前发现'],['late','来不及停'],['aside','路外出现']]
};
export const linkNames=['底座','肩部','上臂','前臂','腕部 1','腕部 2','法兰'];
export const names=['X','Y','Z'];
export const fields={
  sx:['起点 X',28,74,1,'cm'],sy:['起点 Y',-60,60,1,'cm'],sz:['起点 Z',10,64,1,'cm'],
  gx:['终点 X',28,74,1,'cm'],gy:['终点 Y',-60,60,1,'cm'],gz:['终点 Z',10,64,1,'cm'],
  margin:['预留间隙',0,80,1,'mm'],speed:['关节速度比例',30,100,5,'%'],
  seed:['随机种子',1,999,1,''],step:['搜索步长',.12,.8,.01,'rad'],
  pause:['中途停留',0,6,.1,'s'],cross:['移入用时',.35,3,.05,'s'],
  rear:['后闸移入用时',.35,3,.05,'s'],notice:['发现时刻',0,14,.01,'s'],delay:['反应延迟',0,400,10,'ms'],
  duration:['刹停后留给计算',0,600,10,'ms'],
  x:['前后 X',12,90,1,'cm'], y:['左右 Y',-60,60,1,'cm'],
  h:['高度',8,80,1,'cm'], w:['宽度 Y',4,54,1,'cm'],d:['厚度 X',4,42,1,'cm']
};
export const defaultArgs={
  sx:48,sy:-40,sz:26,gx:48,gy:40,gz:26,margin:25,speed:100,seed:7,step:.32,
  pause:0,cross:1.1,rear:1,notice:.45,delay:100,duration:150
};
const block={x:52,y:0,h:42,w:12,d:18};
export const objectKeys=Object.keys(block);

export function preset(scene,key) {
  const selected=presets[scene].find(p=>p[0]===key)?.[0] || presets[scene][0][0];
  const state={scene,preset:selected,...defaultArgs,obstacles:[{...block}],active:0,
    policy:'auto',panel:'environment',path:'trajectory',plot:'gap',cam:'iso',shell:false};
  const o=state.obstacles[0];
  switch (selected) {
    case 'pair':
    case 'single':
      state.speed=75;state.rail=85;state.demo=false;
      Object.assign(o,{x:86,y:0,h:36,w:11,d:14});
      if(selected==='pair'){
        o.y=-14;
        state.obstacles.push({x:83,y:22,h:30,w:10,d:11});
      }
      break;
    case 'elbow':Object.assign(o,{x:36,h:56,w:10,d:12});break;
    case 'corner':state.obstacles.push({x:69,y:23,w:12,h:49,d:14});break;
    case 'blocked':Object.assign(o,{x:48,y:40});break;
    case 'long':state.pause=2.9;break;
    case 'gates':
      state.pause=2.9;
      state.obstacles.push({x:48,y:-40,h:34,w:9,d:10});
      break;
    case 'clear':state.cross=2.8;break;
    case 'late':state.notice=.6;break;
    case 'aside':o.x=86;break;
  }
  return state;
}
export function quantise(key,n) {
  const [,lo,hi,step]=fields[key];
  return Number((lo+Math.round((Math.max(lo,Math.min(hi,n))-lo)/step)*step).toFixed(3));
}
export function readState(params) {
  const scene=scenes.includes(params.get('scene'))?params.get('scene'):'avoid';
  const state=preset(scene,params.get('preset'));
  const pick=(k,options)=>{if(options.includes(params.get(k)))state[k]=params.get(k);};
  pick('panel',['environment','ends','planner']);
  pick('cam',['iso','top','side']);
  pick('policy',['auto','wait','move']);
  pick('plot',['gap','speed']);
  pick('path',['trajectory','reference','raw','alternative','rejectedBrake']);
  state.shell=params.get('shell')==='1';
  for (const k of Object.keys(defaultArgs)){
    const raw=params.get(k);
    if(raw?.trim() && Number.isFinite(Number(raw)))state[k]=quantise(k,Number(raw));
  }
  const blocks=params.getAll('box').slice(0,4).map(raw=>raw.split(',')).filter(
    parts=>parts.length===objectKeys.length&&parts.every(p=>p.trim()&&Number.isFinite(Number(p))));
  const valid=scene==='shuttle'?blocks.length===state.obstacles.length:blocks.length>=(state.preset==='gates'?2:1);
  if(valid)state.obstacles=blocks.map(arr=>Object.fromEntries(objectKeys.map((key,i)=>[key,quantise(key,Number(arr[i]))])));
  const focus=Number(params.get('active'));
  if (Number.isInteger(focus)&&focus>=0&&focus<state.obstacles.length)state.active=focus;
  if (scene==='shuttle'){
    state.demo=state.preset==='single'&&params.get('demo')==='1';
    if(state.demo)state.obstacles=preset(scene,'single').obstacles;
    state.rail=Number(params.get('rail'))||85;
    state.rail=Math.max(30,Math.min(130,Math.round(state.rail/5)*5));
  }
  return state;
}
export function isPreset(state,ref=preset(state.scene,state.preset)) {
  return JSON.stringify(state.obstacles)===JSON.stringify(ref.obstacles) &&
    ['pause','cross','rear','notice','delay','duration'].every(k=>ref[k]===state[k]);
}
export function encode(state,seconds) {
  const p=new URLSearchParams({scene:state.scene,preset:state.preset});
  const defaults=preset(state.scene,state.preset);
  for(const k of [...Object.keys(defaultArgs),'panel','cam','path','policy','plot','active']){
    if(state[k]!==defaults[k])p.set(k,String(state[k]));
  }
  if(state.shell)p.set('shell','1');
  if(!state.demo && JSON.stringify(defaults.obstacles)!==JSON.stringify(state.obstacles))
    for(const o of state.obstacles)p.append('box',objectKeys.map(k=>o[k]).join(','));
  if(state.scene==='shuttle'){
    if(state.demo)p.set('demo','1');
    if(state.rail!==85)p.set('rail',String(state.rail));
  }else p.set('t',seconds.toFixed(5));
  return p;
}
export const point=(s,which)=>['x','y','z'].map(axis=>s[which+axis]/100);
export function blockSpec(obj){
  return {type:'box',center:[obj.x/100,obj.y/100,obj.h/200],half:[obj.d/200,obj.w/200,obj.h/200]};
}
export function world(s) {
  const blocks=s.obstacles.map(blockSpec);
  if(s.scene==='moving'){
    const b=blocks[0];
    const outer=[b.center[0]+.48,b.center[1],b.center[2]];
    b.keys=[[0,outer],[s.cross,b.center]];
    if(s.pause>0)b.keys.push([s.cross+s.pause,b.center]);
    b.keys.push([s.cross*2+s.pause,outer]);
    if(s.preset==='gates'){
      const rear=blocks[1], [x,y,z]=rear.center;
      rear.keys=[[0,[x+.48,y,z]],[s.rear,rear.center]];
    }
  }
  return blocks;
}
export function centerAt(o,t) {
  if(!o.keys)return o.center;
  const k=o.keys;
  if(t<=k[0][0])return k[0][1];
  for(let i=1;i<k.length;i++)if(t<=k[i][0]){
    const [a,p]=k[i-1],[b,q]=k[i];
    return p.map((v,j)=>v+(t-a)/(b-a)*(q[j]-v));
  }
  return k[k.length-1][1];
}
export function buildQuery(s) {
  const pose=(key,label)=>{
    const result=arm({x:s[key+'x'],y:s[key+'y'],z:s[key+'z'],elbow:-1});
    if(!result.reachable)throw Error(label+'超出当前逆解范围。把 X、Y 或高度调小一些。');
    return result.angles;
  };
  const start=pose('s','起点'),goal=pose('g','终点');
  const obstacles=world(s);
  const req={start,goal,floor:0,clearance:s.margin/1000,obstacles,
    options:{seed:s.seed,speed:s.speed/100,step:s.step,iterations:1600,
      allowWait:s.scene!=='moving'||s.policy!=='move',
      allowDetour:s.scene!=='moving'||s.policy!=='wait'}};
  if(s.scene==='replan'){
    req.event={obstacles,time:s.notice,latency:s.delay/1000,reserve:s.duration/1000};
    req.obstacles=obstacles.slice(1);
  }
  return req;
}
