// The first 20 entries are documented by armplan.mjs. The six joint
// angles, six velocities and (link, a, b, radius) capsules follow them.
import {linkNames} from './state.mjs';
export const sec=n=>Number.isFinite(n)?n.toFixed(2)+' s':'—';
export const mm=n=>Number.isFinite(n)?(Math.abs(n)<.00005?'0.0':(n*1000).toFixed(1))+' mm':'—';
export const link=i=>linkNames[i+1]||'—';
export const speed=row=>Math.hypot(...row.subarray(26,32));
export function compareTime(s,result){
  return s.scene==='moving'&&result&&(
    (result.route==='wait' && s.path==='trajectory') ||
    (result.route==='timed' && s.path==='alternative'));
}
export function indexAt(tr,t) {
  if(!Number.isFinite(t)||t<=tr.begin)return 0;
  if(t>=tr.finish)return tr.count-1;
  let lo=0,hi=tr.count-1;
  while(lo+1<hi) {
    const k=(lo+hi)>>1;
    if(tr.data[k*tr.stride]<=t)lo=k;else hi=k;
  }
  return t-tr.data[lo*tr.stride]<tr.data[hi*tr.stride]-t?lo:hi;
}

export function at(tr,i) {
  const begin=tr.stride*i;
  return tr.data.subarray(begin,begin+tr.stride);
}
export function describe(path,margin) {
  const tr=path.trace;
  let min=Infinity,near=0,conflict=-1,hit=-1;
  for(let i=0;i<tr.count;i++){
    const row=at(tr,i);
    if(row[4]<min){min=row[4];near=i;}
    if(conflict<0 && row[7]<=1e-10)conflict=i;
    if(hit<0 && row[4]<=0)hit=i;
  }
  const end=at(tr,tr.count-1);
  const motions=path.segments.filter(s=>s.profile!=='hold').length;
  return {min,near,conflict,hit,motions,margin,end:end[0]};
}
export function caption(s,result) {
  const p=result.trajectory, r=result.report;
  const rejected=result.rejectedBrake?.info;
  const gap=rejected?.min;
  const reason=gap<=0?'刹车预演中连杆和挡板相交。':gap<=s.margin/1000?
    '刹车预演最小间隙 '+mm(gap)+'，小于预留的 '+s.margin+' mm。':'反应和制动期间无法确认间隙。';
  const status={
    invalid:['输入无效','请重置场景或缩小参数范围。'],
    start:['起点受阻','起点已经违反间隙或自碰约束。移动挡板或改变起点。'],
    goal:['终点受阻','目标姿势没有足够空间。把挡板移开或改变终点。'],
    exhausted:['未找到路线','本次搜索用完预算。换一个种子或调整挡板，再试一次。'],
    timing:['暂无通行时段','在 14 秒内，没有候选路线通过检查。可调整策略、速度或障碍停留时间。'],
    brake:['来不及停',reason+'本次未通过检查，只能预览。'],
    stopped:['停下后无路','刹停段通过检查，后续未找到可行路线。只回放已验证的部分。']
  };
  if(result.status!=='ok')return status[result.status]||status.invalid;
  if(result.route==='replanned')return ['刹停后改道','在 '+r.stopped.toFixed(3)+' s 停下，留出 '+s.duration+' ms 计算，再从静止姿势出发。'];
  if(result.route==='unchanged')return ['沿原路走','新挡板没有侵入剩余路线。继续执行，关节速度不变。'];
  if(s.scene==='moving'){
    if(result.route==='wait'&&s.preset==='gates'&&p.segments.some(seg=>seg.profile==='hold'&&seg.begin>0))
      return ['中途等 '+sec(p.waiting),'先离开起点，给后闸让位。等前闸移开，再继续沿原路走。'];
    if(result.route==='wait')return [p.waiting?'等待 '+sec(p.waiting):'调整时序','调整出发或途中停留的时间，让挡板先过。'];
    if(result.route==='timed')return ['绕过挡板',p.waiting?'换一条路，并在途中停留 '+sec(p.waiting)+'。':'换一条路，避开挡板占用的时间。'];
    return ['直接通过','验算了相同时刻的机械臂和挡板位置，原路线就能通过。'];
  }
  const n=p.info.motions;
  if(result.route==='direct')return ['可以直连','从起点到终点，所有关节同步插值，整段都满足间隙。'];
  return ['已找到绕行路线','搜索得到 '+result.raw.info.motions+' 段，简化后保留 '+n+' 段。每次尝试拉直都重新检查碰撞。'];
}
export function download(name,content,mime) {
  const url=URL.createObjectURL(new Blob([content],{type:mime}));
  const a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
export function csv(s,result){
  const joints=['1','2','3','4','5','6'];
  const rows=[['scene','status','path','t_s','tcp_x_m','tcp_y_m','tcp_z_m','gap_m','link_id','obstacle_id',
    'min_slack_m','self_gap_m','floor_gap_m','phase',...joints.map(j=>'q'+j+'_rad'),...joints.map(j=>'v'+j+'_rad_s'),
    'margin_m','seed'].join(',')];
  for(const name of ['trajectory','reference','raw','alternative','rejectedBrake']){
    if(!result[name])continue;
    const tr=result[name].trace;
    for(let i=0;i<tr.count;i++){
      const r=at(tr,i);
      rows.push([s.scene,result.status,name,...r.slice(0,10),['move','brake','hold'][r[19]],
                 ...r.slice(20,32),s.margin/1000,s.seed].map(x=>typeof x==='number'&&!Number.isFinite(x)?'':x).join(','));
    }
  }
  return rows.join('\r\n')+'\r\n';
}
