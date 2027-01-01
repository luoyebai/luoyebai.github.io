// Same module in a web worker and in the command-line cross-check.
// All metrics sample a freshly forwarded state before sending the next command.
import createMujoco from '../../vendor/mujoco/mujoco.js';

export const DEFAULT_WEIGHTS=Object.freeze([3,.08,.22,2]);
export const METHODS=Object.freeze(['mpc','qp']);
const version=new URL(import.meta.url).search;

const local = new URL('.', import.meta.url);
const fsMode = local.protocol === 'file:';
async function read(name) {
  const url = new URL(name+version, local);
  if (fsMode) return (await import('node:fs/promises')).readFile(url, 'utf8');
  const r = await fetch(url);
  if (!r.ok) throw new Error(name + ' 加载失败 ' + r.status);
  return r.text();
}
const rms = xs => Math.sqrt(xs.reduce((a,x) => a+x*x,0)/xs.length);
const norm3 = (p,i,q,j) => Math.hypot(p[i]-q[j],p[i+1]-q[j+1],p[i+2]-q[j+2]);
function degrees(M,N,i) {
  let dot = 0;
  for(let k=i;k<i+9;k++) dot+=M[k]*N[k];
  return Math.acos(Math.max(-1,Math.min(1,(dot-1)/2)))*180/Math.PI;
}
function minGap(d,def) {
  const P=d.xpos, R=d.xmat;
  const [l,r] = def.map(a=>a.map(([j,x,y,z,rad])=>{
    const k=9*j, u=3*j;
    return [P[u]+R[k]*x+R[k+1]*y+R[k+2]*z,
      P[u+1]+R[k+3]*x+R[k+4]*y+R[k+5]*z,
      P[u+2]+R[k+6]*x+R[k+7]*y+R[k+8]*z,rad];
  }));
  let lo=Infinity;
  for(const a of l)for(const b of r)lo=Math.min(lo,norm3(a,0,b,0)-a[3]-b[3]);
  return lo*1000;
}
export async function engine(){
  const [mj, controller, metaText, ...xml]=await Promise.all([
    createMujoco(),import('./tinympc.mjs'+version).then(({default:create})=>
      create(fsMode?{}:{locateFile:name=>new URL(name+version,local).href})),read('model/robot.json'),
    ...['arms','upper','mobile'].map(name=>read('model/'+name+'.xml'))
  ]);
  const meta=JSON.parse(metaText);
  const models={arms:xml[0],upper:xml[1],mobile:xml[2]};
  const def=meta.spheres.map(s=>s.map(([name,...rest])=>[meta.bodies.indexOf(name),...rest]));
  const addr = controller._g2_buffer()/8;
  const buffer = () => controller.HEAPF64.subarray(addr,addr+1024);
  const config = ['home','anchors','axes','tcp','rot','limits'].flatMap(key=>meta[key].flat());
  // One MuJoCo model and one immutable IK path per body configuration.
  // Each controller starts from a reset keyframe and follows its OWN feedback.
  function simulate(mode,{dx,dy,dz,yaw,seconds,look=12,cost=1,lag=1,budget=400,weights=DEFAULT_WEIGHTS},
                    methods,onProgress,paired) {
    const fixed=meta.offset[mode];
    if(!Number.isInteger(fixed) || ![1,2].includes(lag) || ![400,4000].includes(budget))throw new Error('模型参数不正确');
    if(!Number.isInteger(look)||look<0||look>12||!Array.isArray(weights)||weights.length!==4||
       !weights.every(Number.isFinite)||!methods.every(name=>METHODS.includes(name)))
      throw new Error('跟踪参数不正确');
    const m=mj.MjModel.from_xml_string(models[mode]);
    const out={},errors=[];
    const runs=methods.map(method=>({method,key:method,weights}));
    if(paired && weights.some((w,i)=>w!==DEFAULT_WEIGHTS[i])){
      runs.push({method:'mpc',key:'baseline',weights:DEFAULT_WEIGHTS});
    }
    let d;
    try {
      const sub=Math.round(meta.h/meta.timestep);
      if(m.nq!==22-fixed || m.nv!==m.nu || m.nq!==m.nu || m.nsite!==2)throw new Error('模型维度不符');
      if(lag!==1) {
        const gain=m.actuator_gainprm, bias=m.actuator_biasprm;
        for(let i=0;i<m.nu;i++){
          if(i+fixed<3){gain[10*i]/=lag;bias[10*i+2]/=lag;}
          else bias[10*i+2]*=lag;
        }
      }
      d=new mj.MjData(m);
      let n;
      for(const [i,plan] of runs.entries()){
        const {method,key,weights:tuning}=plan;
        try {
          if(controller._g2_configure(METHODS.indexOf(method),...tuning)!==0)throw Error('权重超出可调范围');
          if(n===undefined){
            buffer().set(config);
            n=controller._g2_init(fixed,dx,dy,dz,yaw*Math.PI/180,seconds,cost,look);
          }
          if(n<0)throw Error('规划输入越界或无有效解 '+n);
          if(method==='mpc' && controller._g2_iteration_limit(budget)!==0)throw Error('迭代上限设置失败');
          const r=rollout(m,d,sub,mode,fixed,n,method,look,budget,
            part=>onProgress((i+part)/runs.length,key));
          // The optional reference is only used to quantify the effect of tuning.
          out[key]=key==='baseline'?r.summary:r;
        } catch(e) {
          if(!paired)throw e;
          errors.push({mode,method:key,message:e.message});
        }
      }
      return {out,errors};
    } finally {
      controller._g2_clear();
      d?.delete();m.delete();
    }
  }
  function rollout(m,d,sub,mode,fixed,n,method,look,budget,onProgress){
    mj.mj_resetDataKeyframe(m,d,0);
    mj.mj_forward(m,d);
    if(norm3(d.site_xpos,0,meta.tcp[0],0)>1.e-6 ||
       norm3(d.site_xpos,3,meta.tcp[1],0)>1.e-6)throw new Error('初始 TCP 或左右轴序不符');
    const weights=Array.from(buffer().subarray(124,128));
    let controlMs=0,maxKkt=0;
    const last=n+Math.round(1/meta.h), frames=[];
    let total=0,one=0,peakIter=0,limited=0,projected=0,path=0,maxRate=0,maxAccel=0;
    let minJoint=Infinity;
    for(let k=0;k<=last;k++) {
      if(k%25===0)onProgress(k/last);
      mj.mj_forward(m,d);
      const input=buffer();
      input.set(d.qpos,fixed);
      input.set(d.qvel,22+fixed);
      const start=performance.now();
      const rc=k<last?controller._g2_control(k):controller._g2_target(k);
      if(k<last)controlMs+=performance.now()-start;
      const b=buffer();
      if(rc!==0){
        const axis=meta.names[b[121]]||'未知轴';
        if(rc===-3||rc===-4){
          const issue=rc===-3?' 的位置、速度与制动约束无交集':' 所在分组未通过最优性检查';
          throw Error('第 '+k+' 拍，'+axis+issue+'。已停止分部 QP，请放慢动作或缩小位移。');
        }
        const details=rc>0?'，'+axis+' 未通过求解检查，最大迭代数 '+b[113]:'，输入状态异常';
        throw new Error('第 '+k+' 拍'+details+'。已停止本方案。'+
          (budget===400&&b[113]>=400?'可在「模型」里延长 MPC 迭代后重新计算。':'请放慢动作或缩小位移。'));
      }
      if(k<last){
        maxKkt=Math.max(maxKkt,b[123]);
        total+=22-fixed; one+=b[120]; limited+=b[114]; projected+=b[115];
        peakIter=Math.max(peakIter,b[113]); maxRate=Math.max(maxRate,b[117]); maxAccel=Math.max(maxAccel,b[116]);
      }
      const p=d.site_xpos, target=b.slice(88,94), gR=b.subarray(94,112);
      const errors=[0,3].map(i=>1000*norm3(p,i,target,i));
      const orientation=[0,9].map(i=>degrees(d.site_xmat,gR,i));
      const ikErr=rms([0,3].map(i=>1000*norm3(b,128+i,target,i)));
      const spacing=1000*Math.abs(norm3(p,0,p,3)-norm3(target,0,target,3));
      // The base is the first child of world in all three compiled plants.
      const com=d.subtree_com, x=d.xpos, R=d.xmat;
      const xCOM=(com[3]-x[3])*R[9]+(com[4]-x[4])*R[12];
      const yCOM=(com[3]-x[3])*R[10]+(com[4]-x[4])*R[13];
      const margin=1000*Math.min(.230-Math.abs(xCOM),.218-Math.abs(yCOM));
      for(let j=3;j<22;j++)minJoint=Math.min(minJoint,b[j]-meta.limits[j][0],meta.limits[j][1]-b[j]);
      if(k) path+=1000*Math.hypot(b[0]-frames[k-1].q[0],b[1]-frames[k-1].q[1]);
      const frame={
        t:k*meta.h, q:b.slice(0,22), c:b.slice(44,66), ref:b.slice(66,88), goal:target, tcp:p.slice(),
        pos:x.slice(),quat:d.xquat.slice(), err:rms(errors), errors, orientation, ikErr, spacing,
        gap:minGap(d,def), margin, com:[com[3],com[4]], path,
        iterations:k<last?b[113]:0,rate:k<last?b[117]:0,accel:k<last?b[116]:0,
        slew:k<last?100*b[122]:null,
        pitch:(b[3]+b[4]+b[5])*180/Math.PI
      };
      if (![frame.err,frame.margin,frame.gap,frame.slew??0,...frame.q,...frame.c].every(Number.isFinite))throw new Error('仿真出现无效数值');
      frames.push(frame);
      if(k===last)break;
      d.ctrl.set(b.subarray(44+fixed,66));
      // No qpos overwrites during the rollout. The plant integrates the actuator dynamics.
      for(let j=0;j<sub;j++)mj.mj_step(m,d);
    }
    if(maxRate>1.00001 || maxAccel>.100001 || minJoint<=0)
      throw new Error('本次轨迹超出指令或关节边界，已拒绝回放。请放慢动作。');
    const move=frames.slice(0,n+1);
    return {mode,method,weights,look:method==='qp'?1:look,n,frames,summary:{
      slew_rms_pct:rms(frames.slice(0,last).map(f=>f.slew)),max_qp_kkt:maxKkt,
      mean_control_us:controlMs>0?1000*controlMs/last:null,
      motion_rms_mm:rms(move.map(f=>f.err)),ik_motion_rms_mm:rms(move.map(f=>f.ikErr)),
      peak_hand_mm:Math.max(...frames.flatMap(f=>f.errors)),
      at_goal_mm:frames[n].err,settled_mm:frames[last].err,settled_ik_mm:frames[last].ikErr,
      angle_rms_deg:rms(move.flatMap(f=>f.orientation)),span_peak_mm:Math.max(...frames.map(f=>f.spacing)),
      base_path_mm:path,com_margin_mm:Math.min(...frames.map(f=>f.margin)),
      arm_pair_gap_mm:Math.min(...frames.map(f=>f.gap)),min_joint_margin_rad:minJoint,
      peak_cmd_rate_fraction:maxRate,peak_cmd_accel_fraction:maxAccel/.1,
      single_iteration:one,total_axis_samples:total,max_iterations:peakIter,limited_axis_samples:limited,projected_axis_samples:projected
    }};
  }
  function run(mode,options,onProgress=()=>{}){
    const method=options.method??'mpc';
    return simulate(mode,options,[method],onProgress,false).out[method];
  }
  function compare(mode,options,onProgress=()=>{}){
    return simulate(mode,options,METHODS,onProgress,true);
  }
  return {run,compare,meta,version:mj.mj_versionString()};
}
