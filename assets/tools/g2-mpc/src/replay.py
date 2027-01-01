"""Reproduce the public G2 exercise with native MuJoCo 3.14.0 and the identical C++ controller.
Usage: python src/replay.py /absolute/path/to/g2ctrl.dll --output check
"""
import argparse
import csv
import ctypes as ct
import json
from pathlib import Path
import math
import time
import numpy as np
import mujoco as mj

ROOT=Path(__file__).resolve().parents[1]
META=json.loads((ROOT/"model/robot.json").read_text(encoding="utf8"))
CASES=json.loads((ROOT/"cases.json").read_text(encoding="utf8"))
DT=META["h"]
MODES=("arms","upper","mobile")
DEFAULTS=(3.,.08,.22,2.)
METHODS=("mpc","qp")

def controller(dll):
    lib=ct.CDLL(str(Path(dll).resolve()))
    lib.g2_buffer.restype=ct.POINTER(ct.c_double)
    lib.g2_configure.argtypes=[ct.c_int]+[ct.c_double]*4
    lib.g2_init.argtypes=[ct.c_int]+[ct.c_double]*6+[ct.c_int]
    lib.g2_target.argtypes=lib.g2_control.argtypes=[ct.c_int]
    lib.g2_iteration_limit.argtypes=[ct.c_int]
    lib.g2_clear.restype=None
    return lib,np.ctypeslib.as_array(lib.g2_buffer(),shape=(1024,))

def init(lib,buf,mode,case,look,cost=1.,meta=META):
    i=0
    for key in ("home","anchors","axes","tcp","rot","limits"):
        v=np.array(meta[key]).reshape(-1)
        buf[i:i+len(v)]=v
        i+=len(v)
    n=lib.g2_init(meta['offset'][mode],case['dx'],case['dy'],case['dz'],
        math.radians(case['yaw']),case['seconds'],cost,look)
    if n<0:raise ValueError(f'planner rejected {case}, code {n}')
    return n

def angle(a,b):
    cos=(np.sum(a*b,axis=(1,2))-1.)*.5
    return np.rad2deg(np.arccos(np.clip(cos,-1.,1.)))

def simulate(lib,buf,mode,case,look=12,cost=1.,plant_lag=1.0,budget=400,method="mpc",weights=DEFAULTS):
    m=mj.MjModel.from_xml_path(str(ROOT/f'model/{mode}.xml'))
    d=mj.MjData(m)
    off=META["offset"][mode]
    sub=round(DT/m.opt.timestep)
    assert np.isclose(sub*m.opt.timestep,DT)
    if plant_lag!=1.:
        # Position actuator kv and base velocity-loop time constant changed only in the plant.
        j0=max(0,3-off)
        m.actuator_biasprm[j0:,2]*=plant_lag
        m.actuator_gainprm[:j0,0]/=plant_lag
        m.actuator_biasprm[:j0,2]/=plant_lag
    mj.mj_resetDataKeyframe(m,d,0)
    mj.mj_forward(m,d)
    t=time.perf_counter()
    if len(weights)!=4 or lib.g2_configure(METHODS.index(method),*weights):
        raise ValueError("invalid servo weights")
    n=init(lib,buf,mode,case,look,cost)
    actual=buf[124:128].copy()
    if method=="mpc" and lib.g2_iteration_limit(budget):raise ValueError('iteration budget must be 400 or 4000')
    plan_ms=1000*(time.perf_counter()-t)
    nhold=round(1/DT)
    sites=[d.site('tcp_'+s) for s in 'lr']
    rows=[]; timings=[]; qlog=[]; clog=[]; flags=[]; refchk=mj.MjData(m)
    radii=[np.array([s[4] for s in balls]) for balls in META['spheres']]
    offsets=[np.array([s[1:4] for s in balls]) for balls in META['spheres']]
    ids=[np.array([m.body(s[0]).id for s in balls]) for balls in META['spheres']]
    support_min,clear_min=1.e5,1.e5
    base_id=m.body('base_link').id
    # Wheel-centre support rectangle in base coordinates. Quasistatic diagnostic only.
    support=np.array([.230,.218])
    fk_gap=0.
    for k in range(n+nhold+1):
        mj.mj_forward(m,d)
        buf[off:22]=d.qpos
        buf[22+off:44]=d.qvel
        lib.g2_target(k)
        tcp=np.stack([s.xpos for s in sites])
        R=np.stack([s.xmat for s in sites]).reshape(2,3,3)
        goal=buf[88:94].reshape(2,3)
        gR=buf[94:112].reshape(2,3,3)
        ik=buf[128:134].reshape(2,3)
        # Independent forward kinematics, with a separate data object from the simulation.
        refchk.qpos[:]=buf[66+off:88]
        mj.mj_forward(m,refchk)
        for side,s in enumerate("lr"):
            f=refchk.site("tcp_"+s)
            fk_gap=max(fk_gap,np.max(abs(f.xpos-ik[side])),
                np.max(abs(f.xmat-buf[134+side*9:143+side*9])))
        err=1000*np.linalg.norm(tcp-goal,axis=1)
        ang=angle(R,gR)
        errIK=1000*np.linalg.norm(ik-goal,axis=1)
        rel=1000*abs(np.linalg.norm(tcp[0]-tcp[1])-np.linalg.norm(goal[0]-goal[1]))
        pose=d.xmat[base_id].reshape(3,3)
        com=pose.T@(d.subtree_com[base_id]-d.xpos[base_id])
        margin=1000*min(support-np.abs(com[:2]))
        support_min=min(support_min,margin)
        centers=[d.xpos[I]+np.einsum('ijk,ik->ij',d.xmat[I].reshape(-1,3,3),p)
                    for I,p in zip(ids,offsets)]
        clearance=1000*np.min(np.linalg.norm(centers[0][:,None,:]-centers[1][None,:,:],axis=2)
                        -radii[0][:,None]-radii[1][None,:])
        clear_min=min(clear_min,clearance)
        row=dict(t_s=k*DT,com_margin_mm=margin,arm_pair_gap_mm=clearance,left_mm=err[0],right_mm=err[1],left_deg=ang[0],right_deg=ang[1],
            ik_left_mm=errIK[0],ik_right_mm=errIK[1],span_err_mm=rel,base_x_m=buf[0],
            base_y_m=buf[1],yaw_deg=math.degrees(buf[2]),pitch_deg=math.degrees(sum(buf[3:6])),
            tcp_l_x=tcp[0,0],tcp_l_y=tcp[0,1],tcp_l_z=tcp[0,2],
            tcp_r_x=tcp[1,0],tcp_r_y=tcp[1,1],tcp_r_z=tcp[1,2])
        rows.append(row); qlog.append(buf[:22].copy())
        if k==n+nhold:break
        t=time.perf_counter()
        failed=lib.g2_control(k)
        timings.append((time.perf_counter()-t)*1e6)
        if failed:raise RuntimeError(f'{mode}/{case["key"]}: solve failed at k={k}, flags {buf[112:121]}')
        if not np.isfinite(buf[44:66]).all():raise RuntimeError('nonfinite command')
        flags.append(buf[112:124].copy())
        d.ctrl[:]=buf[44+off:66]
        clog.append(buf[44:66].copy())
        mj.mj_step(m,d,nstep=sub)
    assert fk_gap<2.e-8, fk_gap
    lib.g2_clear()
    q,c,F=map(np.array,[qlog,clog,flags])
    rms=lambda x: float(np.mean(np.square(x))**.5)
    move=rows[:n+1]
    radial=lambda r: rms([r['left_mm'],r['right_mm']])
    err=lambda rr: rms([radial(r) for r in rr])
    mindist=min(np.min(q[:,3:]-np.array(META['limits'])[None,3:,0]),
                np.min(np.array(META['limits'])[None,3:,1]-q[:,3:]))
    assert mindist>0 and np.isfinite(q).all()
    assert F[:,4].max()<=.100001 and F[:,5].max()<=1.00001
    summary=dict(case=case['key'],mode=mode,preview=look if method=='mpc' else 1,travel_cost=cost,lag=plant_lag,
        motion_rms_mm=err(move),ik_motion_rms_mm=rms([[r['ik_left_mm'],r['ik_right_mm']] for r in move]),
        peak_hand_mm=max(max(r['left_mm'],r['right_mm']) for r in rows),
        at_goal_mm=radial(rows[n]),settled_mm=radial(rows[-1]),
        settled_ik_mm=rms([rows[-1]['ik_left_mm'],rows[-1]['ik_right_mm']]),
        angle_rms_deg=rms([[r['left_deg'],r['right_deg']] for r in move]),
        span_peak_mm=max(r['span_err_mm'] for r in rows),
        base_path_mm=np.linalg.norm(np.diff(q[:,:2],axis=0),axis=1).sum()*1000,
        base_final_x_mm=q[-1,0]*1000,base_final_y_mm=q[-1,1]*1000,base_final_yaw_deg=np.rad2deg(q[-1,2]),
        com_margin_mm=support_min,arm_pair_gap_mm=clear_min,
        min_joint_margin_rad=mindist,peak_cmd_rate_fraction=F[:,5].max(),
        peak_cmd_accel_fraction=F[:,4].max()/.1,limited_axis_samples=int(F[:,2].sum()),
        projected_axis_samples=int(F[:,3].sum()),total_axis_samples=len(F)*(22-off),
        failed_axis_samples=int(F[:,0].sum()),single_iteration=int(F[:,8].sum()),
        max_iterations=int(F[:,1].max()),max_primal=F[:,6].max(),max_dual=F[:,7].max(),
        max_fk_difference=fk_gap,method=method,q_pos=actual[0],q_aux=actual[1],
        q_vel=actual[2],r_slew=actual[3],slew_rms_pct=100*rms(F[:,10]),max_qp_kkt=F[:,11].max())
    return summary,rows,q,c,(plan_ms,np.percentile(timings,[50,99,100]))

def write_csv(path,rows):
    with open(path,'w',encoding='utf8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator='\n')
        w.writeheader()
        for row in rows:
            w.writerow({k:f'{v:.10g}' if isinstance(v,(float,np.floating)) else v for k,v in row.items()})

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('library')
    parser.add_argument('--output',default='check',type=Path)
    parser.add_argument('--method',choices=METHODS,default='mpc')
    parser.add_argument('--weights',type=float,nargs=4,metavar=('Q_POS','Q_AUX','Q_VEL','R_SLEW'))
    args=parser.parse_args()
    if args.method=='qp' and args.weights:
        parser.error('the QP baseline has fixed weights')
    args.output.mkdir(parents=True,exist_ok=True)
    lib,buf=controller(args.library)
    allrows=[]
    print("MuJoCo",mj.__version__,"h",DT)
    for case in CASES:
        runs=[(mode,12 if args.method=='mpc' else 1,1.,1.) for mode in MODES]
        if case['key']=='far':
            if args.method=='mpc':runs.append(('mobile',0,1.,1.))
            h=runs[0][1]
            runs.extend([('mobile',h,1.,2.),('mobile',h,4.,1.)])
        for mode,look,cost,lag in runs:
            r,rows,q,c,ts=simulate(lib,buf,mode,case,look,cost,lag,method=args.method,
                                   weights=args.weights or DEFAULTS)
            print(f'{case["key"]:5} {mode:7} H{look:2} cost={cost:.1f} lag={lag:.1f} RMS {r["motion_rms_mm"]:7.2f} end {r["settled_mm"]:7.3f} IK {r["settled_ik_mm"]:6.3f} span {r["span_peak_mm"]:6.2f} base {r["base_path_mm"]:6.2f} limit {r["limited_axis_samples"]}  plan {ts[0]:.1f} ms, loop p50/p99/peak us {ts[1].round(1)}')
            allrows.append(r)
            if look>0 and cost==lag==1:
                write_csv(args.output/(case['key']+'-'+mode+'.csv'),rows)
    write_csv(args.output/'summary.csv',allrows)
if __name__=='__main__':main()
