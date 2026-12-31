"""Build the three G2-CRS plants from the public GenieSim URDF. No ROS installation needed.
python prepare.py <path-to-genie_sim_robot_model>  (see SOURCES.md)
"""
from pathlib import Path
import shutil, sys, tempfile, json, xml.etree.ElementTree as ET
import numpy as np
import mujoco as mj
from scipy.spatial.transform import Rotation as Rot
import xacro

OUT = Path(__file__).resolve().parents[1] / "model"
OUT.mkdir(exist_ok=True)
V = lambda s: np.fromstring(s, sep=' ')
S = lambda a: " ".join(f"{v:.12g}" for v in a)
Q = lambda rot: S(np.roll(rot.as_quat(), 1))
def origin(node):
    t = node.find("origin")
    return V(t.get("xyz")), Rot.from_euler("xyz", V(t.get("rpy")))

def expand(src):
    # Resolve ROS package references inside a disposable copy of the xacros.
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        for f in src.rglob("*.xacro"):
            dst = tmp / f.relative_to(src)
            dst.parent.mkdir(exist_ok=True, parents=True)
            dst.write_text(f.read_text(encoding="utf8").replace(
                "$(find genie_sim_robot_model)/robots/genie/g2/", tmp.as_posix()+"/"), encoding="utf8")
        return ET.fromstring(xacro.process_file(str(tmp/"g2_crs_no_gripper.urdf.xacro")).toxml())

HOME = np.array([0.,0.,0., -.46,.92,-.46,0.,0.,
    1.79728663,-1.19195932,-1.28001789,-1.93313602,1.29550986,.38998609,-.02502603,
   -1.79728917,-1.19195816, 1.28001040,-1.93313388,-1.29551541,.38998551, .02501354])
MODE = {"arms":8, "upper":3, "mobile":0}
BODY_KP = [32000,28000,19000,11500,7500]
ARM_KP = [2700,2700,1700,1500,650,500,360]
STEP = 0.002
TAU = 0.06
def plant(robot, mode):
    root=ET.Element('mujoco',model='G2 CRS '+mode)
    sub=ET.SubElement
    root.append(ET.Comment(" Adapted from AgiBot GenieSim G2 CRS. See ../SOURCES.md. "))
    sub(root,'compiler',angle='radian',balanceinertia='true',autolimits='true')
    sub(root,'option',timestep=str(STEP),integrator='implicitfast',gravity='0 0 -9.81')
    default=sub(root,'default')
    sub(default,'geom',contype='0',conaffinity='0',density='0',rgba='.78 .85 .94 1')
    wb=sub(root,'worldbody')
    sub(wb,'geom',type='plane',size='2 2 .05',rgba='.13 .19 .26 1')
    sub(wb,'light',pos='1 -1 3',dir='-.2 .2 -1')
    motor=sub(root,'actuator')
    links={e.get("name"):e for e in robot.findall('link')}
    joints=robot.findall('joint')
    names=['base_x','base_y','base_yaw']+[next(j.get('name') for j in joints if
        j.get('name').startswith(f'idx{i:02d}_')) for i in [*range(1,6),*range(21,28),*range(61,68)]]
    # qpos, ctrl and name order are independently checked after compilation.
    a0=MODE[mode]
    balls=[[],[]]
    def link(parent,name,offset,rot,joint=None):
        jname=joint.get('name') if joint is not None else None
        j=names.index(jname) if jname in names else -1
        if 0<=j<a0:
            rot=rot*Rot.from_rotvec(V(joint.find('axis').get('xyz'))*HOME[j])
        b=sub(parent,'body',name=name,pos=S(offset),quat=Q(rot),gravcomp='1')
        L=links[name]
        inert=L.find('inertial')
        if inert is not None:
            p,r=origin(inert)
            J=inert.find('inertia')
            mat=np.array([[float(J.get('i'+''.join(sorted([a,c])))) for c in 'xyz'] for a in 'xyz'])
            mat = r.as_matrix() @ mat @ r.as_matrix().T
            sub(b,'inertial',pos=S(p),mass=inert.find('mass').get('value'),
                fullinertia=S(mat[[0,1,2,0,0,1],[0,1,2,1,2,2]]))
        if name=='base_link':
            if mode=='mobile':
                for i,(axis,kv) in enumerate(zip(('1 0 0','0 1 0','0 0 1'),(2800,2800,240))):
                    sub(b,'joint',name=names[i],type='slide' if i<2 else 'hinge',axis=axis)
                    sub(motor,'velocity',name=names[i],joint=names[i],kv=str(kv))
            sub(b,'geom',type='box',size='.35 .30 .105',pos='0 0 .145',rgba='.19 .24 .32 1')
        if j>=a0:
            kp=BODY_KP[j-3] if j<8 else ARM_KP[(j-8)%7]
            limit=joint.find('limit')
            sub(b,'joint',name=jname,axis=joint.find('axis').get('xyz'),
                range=limit.get('lower')+' '+limit.get('upper'),armature='.08' if j<8 else '.015')
            sub(motor,'position',name=jname,joint=jname,kp=str(kp),kv=str(kp*TAU))
        if name.startswith('arm_') and name.endswith('_end_link'):
            side=name[4]
            sub(b,'site',name='tcp_'+side,pos='0 0 .105',size='.016',rgba='.1 .78 .68 1')
            sub(b,'geom',type='capsule',fromto='0 0 0 0 0 .105',size='.019',rgba='.12 .24 .36 1')
        if name.startswith('arm_') and '_link' in name and name[4] in 'lr':
            for geom in L.findall('collision'):
                sph=geom.find('geometry/sphere')
                if sph is None:continue
                center,_=origin(geom)
                balls[int(name[4]=='r')].append([name,*center.tolist(),float(sph.get('radius'))])
        if name=='head_link3':sub(b,'geom',type='ellipsoid',size='.105 .095 .110',pos='.01 0 .025',rgba='.1 .15 .23 1')
        if 'wheel' in name and name.endswith('link2'):
            sub(b,'geom',type='cylinder',size='.071 .036',euler='1.5708 0 0',rgba='.1 .15 .23 1')
        for cj in joints:
            if cj.find('parent').get('link')!=name: continue
            xyz,rot=origin(cj)
            cn=cj.find('child').get('link')
            if np.linalg.norm(xyz)>.045 and 'wheel' not in cn and cn!='head_base_link':
                rad=.043 if 'arm_' in cn and 'arm_base' not in cn else .066
                sub(b,'geom',type='capsule',size=str(rad),fromto='0 0 0 '+S(xyz))
            link(b,cn,xyz,rot,cj)
    link(wb,'base_link',np.array([0.,0.,.041]),Rot.identity())
    sub(sub(root,'keyframe'),'key',name='home',qpos=S(HOME[a0:]),ctrl=S(HOME[a0:]))
    ET.indent(root, space="  ")
    dest=OUT/f'{mode}.xml'
    dest.write_bytes(ET.tostring(root, encoding="utf-8"))
    model=mj.MjModel.from_xml_path(str(dest))
    data=mj.MjData(model)
    mj.mj_resetDataKeyframe(model,data,0)
    mj.mj_forward(model,data)
    assert model.nu==model.nq==model.nv==22-a0
    for i,n in enumerate(names[a0:]):
        assert model.joint(n).qposadr[0]==i and model.actuator(n).id==i
    sites=[data.site('tcp_'+s) for s in 'lr']
    print(mode,model.nq, 'mass',round(model.body_mass.sum(),3),'initial TCP',np.array([s.xpos for s in sites]).round(6).tolist())
    assert np.max(np.abs(data.qacc))<1e-6
    assert np.max(abs(np.array([s.xpos for s in sites])-np.array([[.56,.23,1.03],[.56,-.23,1.03]])))<1e-5
    if mode!='mobile': return
    metadata=dict(names=names, home=HOME.tolist(),anchors=data.xanchor.tolist(),axes=data.xaxis.tolist(),
      tcp=[s.xpos.tolist() for s in sites], rot=[s.xmat.tolist() for s in sites], limits=model.jnt_range.tolist(),
      bodies=[model.body(i).name for i in range(model.nbody)], spheres=balls, offset=MODE,
      h=.02, timestep=STEP, tau=TAU)
    (OUT/'robot.json').write_text(json.dumps(metadata,indent=1)+'\n',encoding='utf8',newline='\n')

def main():
    package=Path(sys.argv[1]).resolve()
    source=package/'robots/genie/g2'
    robot=expand(source)
    for mode in MODE:plant(robot,mode)
    for name in ['LICENSE','THIRD_PARTY_NOTICES']:
        shutil.copyfile(package/name,OUT.parent/'licenses'/('Agibot-'+name+'.txt'))
    from meshes import convert
    convert(source/'meshes', OUT, robot)
if __name__=='__main__':main()
