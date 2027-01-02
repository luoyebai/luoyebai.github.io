import * as T from 'three';
import {OrbitControls} from '../../vendor/three/OrbitControls.js';
import {loadBody} from '../kinematics/models.js';
import {point,world,centerAt} from './state.mjs';
import {mm,compareTime,at,indexAt} from './readings.mjs';

const V=a=>new T.Vector3().fromArray(a), up=new T.Vector3(0,0,1), Y=new T.Vector3(0,1,0);
const mat=(color,props)=>new T.MeshStandardMaterial({color,roughness:.48,metalness:.16,...props});
const flat=(color,props)=>new T.MeshBasicMaterial({color,...props});
function part(parent,geo,material) {
  const m=new T.Mesh(geo,material);
  parent.add(m);
  return m;
}
function release(root) {
  const used=new Set();
  root.traverse(x=>{
    if(x.isInstancedMesh)used.add(x);
    if(x.geometry)used.add(x.geometry);
    for(const m of [].concat(x.material||[]))used.add(m);
  });
  used.forEach(x=>x.dispose());
  root.clear();
}
function rod(mesh,a,b,r) {
  const dir=b.clone().sub(a);
  mesh.position.copy(a).lerp(b,.5);
  mesh.scale.set(r,Math.max(.00001,dir.length()),r);
  if(dir.lengthSq()>1e-15)mesh.quaternion.setFromUnitVectors(Y,dir.normalize());
}
function tube(parent,radius,color,opacity=1){
  const material=mat(color,{transparent:opacity<1,opacity,depthWrite:opacity>=1});
  const cylinder=part(parent,new T.CylinderGeometry(1,1,1,24,1,true),material);
  const ends=[0,1].map(()=>part(parent,new T.SphereGeometry(1,24,16),material));
  return (a,b,r=radius,tone=color)=>{
    material.color.setHex(tone);
    rod(cylinder,a,b,r);
    [a,b].forEach((x,i)=>{
      ends[i].position.copy(x);ends[i].scale.setScalar(r);
      ends[i].quaternion.copy(cylinder.quaternion);
    });
  };
}

function addTrail(group,trace,color,dash,fade=false) {
  const pts=[];
  for(let k=0;k<trace.count;k++){
    const v=new T.Vector3().fromArray(trace.data,k*trace.stride+1);
    if(!pts.length || v.distanceToSquared(pts[pts.length-1])>1e-8)pts.push(v);
  }
  if(pts.length<2)return;
  // Segment instancing preserves the sampled polyline. Spline fitting
  // could suggest a different path close to an obstacle.
  const curve=new T.CurvePath();
  for(let i=1;i<pts.length;i++)curve.add(new T.LineCurve3(pts[i-1],pts[i]));
  const len=curve.getLength();
  const count=Math.max(1,Math.min(500,Math.ceil(len/(dash?.033:.012))));
  const mesh=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,8),
    flat(color,{transparent:fade||dash,opacity:fade?.54:1,depthWrite:!fade,depthTest:!dash}),count);
  const segment=new T.Object3D();
  for(let k=0;k<count;k++){
    const a=curve.getPoint(k/count),b=curve.getPoint(Math.min(1,(k+(dash?.56:1.06))/count));
    rod(segment,a,b,dash?.0029:.0041);
    segment.updateMatrix();
    mesh.setMatrixAt(k,segment.matrix);
  }
  mesh.renderOrder=dash?3:2;
  group.add(mesh);
}
// Reuse GPU buffers for both trails while the arm is moving.
function trailBuffer(scene,color,alpha) {
  const material=flat(color,{transparent:true,opacity:alpha,depthWrite:false});
  const line=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,8),material,180);
  line.frustumCulled=false;
  line.instanceMatrix.setUsage(T.DynamicDrawUsage);
  line.visible=false;scene.add(line);
  const segment=new T.Object3D(),from=new T.Vector3(),to=new T.Vector3(),direction=new T.Vector3();
  return {line,write(points){
    line.count=0;
    for(let i=1;i<points.length;i++){
      from.fromArray(points[i-1]);to.fromArray(points[i]);
      direction.subVectors(to,from);
      const length=direction.length();
      if(length<.0001)continue;
      segment.position.copy(from).lerp(to,.5);
      segment.quaternion.setFromUnitVectors(Y,direction.multiplyScalar(1/length));
      segment.scale.set(.0038,length+.0007,.0038);segment.updateMatrix();
      line.setMatrixAt(line.count++,segment.matrix);
    }
    line.visible=line.count>0;
    line.instanceMatrix.needsUpdate=true;
  }};
}

function workpiece(parent) {
  const node=new T.Group();
  parent.add(node);
  const body=part(node,new T.BoxGeometry(),mat(0xea9833,{transparent:true,opacity:.78,depthWrite:false}));
  body.castShadow=true;
  const outline=new T.LineSegments(new T.EdgesGeometry(body.geometry),
    new T.LineBasicMaterial({color:0xffcf7d,transparent:true,opacity:.95}));
  outline.renderOrder=1;node.add(outline);
  const base=part(node,new T.BoxGeometry(),mat(0x384858));
  const cap=part(node,new T.BoxGeometry(),mat(0xffb549));
  // A high contrast lifting stripe follows the actual top face.
  return {node,body,update(o,p,active,ghost,unsafe) {
    node.position.fromArray(p);
    const [x,y,z]=o.half;
    outline.scale.set(2*x,2*y,2*z);
    body.scale.set(2*x,2*y,2*z-(ghost?0:.024));
    body.position.z=ghost?0:.004;
    body.material.opacity=ghost?.1:(active?.80:.7);
    body.material.color.setHex(unsafe?0xe04c49:(active?0xe99c3a:0x8295a3));
    body.castShadow=!ghost;
    outline.material.color.setHex(unsafe?0xff7e79:(active?0xffcf7d:0xadbdce));
    outline.material.opacity=ghost?.45:.97;
    base.visible=cap.visible=!ghost;
    base.position.z=-z+.008; base.scale.set(2*x,2*y,.016);
    cap.position.z=z-.004; cap.scale.set(2*x,2*y,.008);
    cap.material.color.setHex(unsafe?0xf45759:(active?0xffbd57:0xaab5bd));
  }};
}
export class Station {
  constructor(root,handlers) {
    this.host=root;this.handlers=handlers;
    const canvas=this.canvas=root.querySelector('#ap-view');
    const world3=this.scene=new T.Scene();
    const camera=this.camera=new T.PerspectiveCamera(33,1,.01,25);
    camera.up.copy(up);
    const opt={alpha:true,antialias:true,powerPreference:'low-power',preserveDrawingBuffer:false};
    try {
      const gl=canvas.getContext('webgl2',opt);
      if(gl){
        const r=this.renderer=new T.WebGLRenderer({...opt,context:gl,canvas});
        r.outputColorSpace=T.SRGBColorSpace;
        r.toneMapping=T.ACESFilmicToneMapping;
        r.toneMappingExposure=1.04;
        r.shadowMap.enabled=true;
        r.shadowMap.type=T.PCFSoftShadowMap;
      }
    }catch{this.renderer=null;}
    if(!this.renderer)this.wire=canvas.getContext('2d');
    this.buttons=[...root.querySelectorAll('[data-marker]')];
    this.ghost=root.querySelector('#ap-ghost');
    this.witness=root.querySelector('#ap-witness');
    this.ray=new T.Raycaster();
    this.camera.position.set(2,-1,1.2);
    this.dragInputs();
    this.controls=new OrbitControls(camera,canvas);
    this.controls.enablePan=false;
    this.controls.minDistance=.68;
    this.controls.maxDistance=5.5;
    this.controls.maxPolarAngle=Math.PI*.48;
    this.controls.addEventListener('change',()=>this.draw());
    this.controls.addEventListener('start',()=>{this.manual=true;});
    const hemi=new T.HemisphereLight(0xf3faff,0x94a9cb,1.75);
    const sun=new T.DirectionalLight(0xfff6e5,2.45);
    sun.position.set(1.5,-2.,3.6);
    sun.castShadow=true;
    Object.assign(sun.shadow.camera,{top:1.5,bottom:-1.5,left:-1.5,right:1.5,near:.05,far:9});
    sun.shadow.mapSize.set(1024,1024);
    sun.shadow.bias=-.0003;
    sun.shadow.normalBias=.004;
    const rim=new T.DirectionalLight(0x9ccfff,1.55);
    rim.position.set(-1.,1.5,2);
    world3.add(hemi,sun,rim);
    const floor=part(world3,new T.PlaneGeometry(4,4),new T.ShadowMaterial({opacity:.26}));
    floor.position.z=-.002;floor.receiveShadow=true;
    this.grid=new T.GridHelper(2.6,26,0x6799ba,0x7095ba);
    this.grid.position.set(.3,0,-.001);this.grid.rotation.x=Math.PI/2;
    this.grid.material.transparent=true;this.grid.material.opacity=.26;
    world3.add(this.grid);
    this.trails=new T.Group();world3.add(this.trails);
    this.boxes=Array.from({length:4},()=>workpiece(world3));
    this.ahead=trailBuffer(world3,0x3df0d4,.98);
    this.behind=trailBuffer(world3,0x6db9ff,.74);
    this.targets=[];
    this.body=new T.Group();this.body.scale.setScalar(.01);world3.add(this.body);
    this.capsules=new T.Group();world3.add(this.capsules);
    this.links=Array.from({length:10},()=>tube(this.capsules,.03,0x56b9ee));
    this.pin=part(world3,new T.SphereGeometry(.013,24,16),flat(0xf1fff9));
    this.guide=new T.Group();world3.add(this.guide);
    this.closest=tube(this.guide,.0028,0x5effd8);
    this.route=new T.Group();world3.add(this.route);
    this.marks=[0x2dc7ac,0x538df9].map(color=>{
      const group=new T.Group();world3.add(group);
      part(group,new T.TorusGeometry(.026,.004,12,36),flat(color));
      part(group,new T.SphereGeometry(.010,20,14),flat(color));
      const post=part(group,new T.CylinderGeometry(.0014,.0014,1,8),flat(color,{transparent:true,opacity:.7}));
      post.rotation.x=Math.PI/2;
      return {group,post};
    });
    this.fit();
    this.resize=new ResizeObserver(()=>this.fit());
    this.resize.observe(canvas);
    if(this.renderer)loadBody(this.body,'arm').then(move=>{
      if(this.dead){release(this.body);return;}
      this.body.traverse(x=>{if(x.isMesh){x.castShadow=true;x.receiveShadow=true;}});
      this.move=move;this.draw();
    }).catch(()=>{this.missing=true; this.draw();});
  }
  fit(){
    const w=this.width=this.canvas.clientWidth,h=this.height=this.canvas.clientHeight;
    if(!w||!h)return;
    const ratio=this.ratio=Math.min(2,window.devicePixelRatio||1);
    if(this.renderer){this.renderer.setPixelRatio(ratio);this.renderer.setSize(w,h,false);}
    else {this.canvas.width=w*ratio;this.canvas.height=h*ratio;}
    this.camera.aspect=w/h;
    this.camera.updateProjectionMatrix();
    if(!this.manual)this.look(this.mode||'iso');
    else this.draw();
  }
  look(mode){
    this.mode=mode; this.manual=false;
    const direction=mode==='top'?[.001,0,1]:mode==='side'?[1,0,.17]:[1.56,-.83,.94];
    const target=this.controls.target;
    target.set(this.driven?.44:.345,0,mode==='top'?.16:.282);
    const span=Math.max(1.,1.49/this.camera.aspect);
    const distance=this.driven?Math.max(mode==='top'?2.41:2.06,1.81/this.camera.aspect):1.72*span;
    this.camera.position.copy(V(direction).normalize().multiplyScalar(distance)).add(target);
    this.controls.update();
    this.draw();
  }
  project(p) {
    const v=V(p).project(this.camera);
    return [(v.x+1)*this.width/2,(1-v.y)*this.height/2,v.z];
  }
  update(s,result,path) {
    this.state=s;this.result=result;this.path=path;
    this.preview=false;
    this.objects=world(s);
    this.ahead.line.visible=this.behind.line.visible=false;
    for(const ghost of this.targets) ghost.node.visible=false;
    this.sweep=null;this.past=[];this.next=[];
    this.driven=s.scene==='shuttle';
    this.light=document.documentElement.dataset.mode==='light';
    this.grid.material.color.setHex(this.light?0x6a809a:0xaccbe6);
    this.grid.material.opacity=this.light?.32:.23;
    release(this.trails);release(this.route);
    for(const o of this.objects)if(o.keys){
      const a=o.keys[0][1],b=o.center;
      for(const side of [-1,1]){
        const rail=part(this.route,new T.BoxGeometry(a[0]-b[0]+2*o.half[0],.006,.004),mat(0xb18456));
        rail.position.set((a[0]+b[0])*.5,a[1]+side*.8*o.half[1],.002);
      }
    }
    const r=result;
    if(!r)return;
    const color=this.light?0x008479:0x36ecd2;
    if(r.trajectory&&!this.trial)addTrail(this.trails,r.trajectory.trace,color,false,path!=='trajectory');
    if(r.rejectedBrake&&!this.trial)addTrail(this.trails,r.rejectedBrake.trace,this.light?0xa05700:0xffc974,false,path!=='rejectedBrake');
    if(!compareTime(s,r) && r.reference && !['alternative','raw'].includes(path) && (r.report.verdict!=='clear'||path==='reference'))
      addTrail(this.trails,r.reference.trace,this.trial?color:this.light?0xd43252:0xff7892,true);
    if(r[path]&&['raw','alternative'].includes(path))addTrail(this.trails,r[path].trace,this.light?0x325ac8:0x99aaff,false);
  }
  stream(tick) {
    const t=tick.row[0],point=Array.from(tick.row.subarray(1,4));
    if(!this.past.length || t-this.past.at(-1).time>=.024){
      this.past.push({time:t,point});
      while(this.past.length>115 || this.past[0].time<t-2.5)this.past.shift();
    }
    this.behind.write(this.past.map(s=>s.point));
    if(tick.future)this.sweep=tick.future;
    const next=this.next=[point];
    for(let i=0;i<this.sweep?.length;i+=4)if(this.sweep[i]>t)
      next.push(Array.from(this.sweep.subarray(i+1,i+4)));
    this.ahead.line.material.color.setHex(this.light?0x007561:0x3df0d4);
    this.behind.line.material.color.setHex(this.light?0x3756ba:0x80beff);
    this.ahead.write(next);
    this.objects.forEach((o,i)=>{o.center=tick.positions[i];});
    this.buttons.forEach((button,i)=>button.classList.toggle('destination',tick.target===i));
    this.frame(tick.row);
  }
  frame(row){this.row=row;this.draw();}
  draw(){
    if(!this.state||!this.width||!this.height||this.dead)return;
    const s=this.state,row=this.row,visible=!!row&&!this.preview;
    this.camera.updateMatrixWorld();
    const objects=this.preview?world(s):this.objects;
    const t=row?.[0]??0;
    const future=s.scene==='replan'&&(this.trial||!this.result?.eventActive||t<s.notice-1e-9);
    const unsafe=visible&&!this.trial&&row[7]<=1e-10;
    for(let i=0;i<this.boxes.length;i++){
      const m=this.boxes[i],o=objects[i];
      m.node.visible=!!o;
      if(!o)continue;
      const danger=unsafe&&row[16]===1&&row[6]+Number(future)===i;
      m.update(o,centerAt(o,t),i===s.active,future&&!i,danger);
      if(this.driven && this.destinations?.[i]){
        const dest=this.destinations[i];
        const ghost=this.targets[i]??(this.targets[i]=workpiece(this.scene));
        ghost.node.visible=V(dest).distanceToSquared(m.node.position)>.00004;
        if(ghost.node.visible)ghost.update(o,dest,true,true,false);
      }
    }
    this.marks.forEach(({group,post},i)=>{
      const p=point(s,i?'g':'s');
      group.position.fromArray(p);
      post.position.z=-p[2]*.5;post.scale.y=p[2];
      const [x,y,z]=this.project(p);
      const el=this.buttons[i];
      el.hidden=z>1||z< -1||x<0||x>this.width||y<0||y>this.height;
      el.style.transform='translate('+Math.round(x-12)+'px,'+Math.round(y-34)+'px)';
    });
    this.body.visible=visible&&!!this.move&&!s.shell;
    if(this.body.visible)this.move({angles:row.subarray(20,26)});
    this.capsules.visible=visible&&!this.body.visible;
    if(this.capsules.visible){
      this.links.forEach((set,i)=>{
        const offset=32+i*8;
        const id=row[offset];
        const match=!this.trial&&id===row[5]&&Number.isFinite(row[4]);
        set(V(row.subarray(offset+1)),V(row.subarray(offset+4)),row[offset+7],
           match?(unsafe?0xec4763:0x19c9be):(i%2?0x74a2d4:0xb5cfe2));
      });
    }
    this.pin.visible=visible;
    this.trails.visible=visible;
    this.guide.visible=visible && !this.trial && row[4]<=.16 && row[4]>0;
    this.witness.hidden=this.ghost.hidden=true;
    if(visible){
      if(compareTime(s,this.result) && t<this.result.reference.finish){
        const trace=this.result.reference.trace;
        const raw=at(trace,indexAt(trace,t));
        const [x,y]=this.project(raw.subarray(1)), [tx,ty]=this.project(row.subarray(1));
        if(Math.hypot(x-tx,y-ty)>14 && x>9 && x<this.width-9 && y>9 && y<this.height-9){
          this.ghost.style.transform='translate('+Math.round(x-8)+'px,'+Math.round(y-8)+'px)';
          this.ghost.hidden=false;
        }
      }
      this.pin.position.fromArray(row,1);
      if(this.guide.visible){
        const a=V(row.subarray(10)),b=V(row.subarray(13));
        this.closest(a,b,.0035,unsafe?0xff3959:0x54f8c1);
      }
      if(!this.trial && row[4]<.10){
        const el=this.witness;
        const [x,y]=this.project(row.subarray(10));
        if(x>0&&x<this.width&&y>=40&&y<this.height-35){
          el.hidden=false;
          el.textContent=row[4]<=0?'相交':mm(row[4]);
          el.classList.toggle('danger',unsafe);
          const right=Math.max(8,Math.min(this.width-81,x+14));
          const overlaps=['s','g'].some(key=>{
            const [u,v]=this.project(point(s,key));
            return Math.abs(u-right-32)<52&&Math.abs(v-y-21)<30;
          });
          const px=overlaps?Math.max(8,x-89):right;
          el.style.transform='translate('+Math.round(px)+'px,'+Math.round(y-13)+'px)';
        }
      }
    }
    if(this.renderer)this.renderer.render(this.scene,this.camera);
    else if(this.wire)this.draw2D();
  }
  draw2D(){
    // The same camera and collision samples remain usable without WebGL.
    const c=this.wire;
    c.setTransform(this.ratio,0,0,this.ratio,0,0);
    c.clearRect(0,0,this.width,this.height);
    c.lineCap='round'; c.lineJoin='round';
    const vector=(a,b,width,color)=>{
      c.strokeStyle=color;c.lineWidth=width;
      c.beginPath();c.moveTo(...this.project(a));c.lineTo(...this.project(b));c.stroke();
    };
    for(let k=-9;k<=10;k++){
      vector([k*.1,-.9,0],[k*.1,1,0],1,'#8aaac03b');
      vector([-.5,k*.1,0],[1.1,k*.1,0],1,'#8aaac03b');
    }
    for(const b of this.boxes.concat(this.targets))if(b.node.visible){
      const p=b.node.position.toArray(),h=b.body.scale.toArray().map(x=>x/2);
      const pts=Array.from({length:8},(_,i)=>this.project(p.map((x,k)=>x+(i&(1<<k)?1:-1)*h[k])));
      c.fillStyle=b.body.material.opacity<.3?'#ffb55514':'#ffb55566';
      c.strokeStyle='#f19537';c.lineWidth=1;
      for(const face of [[0,1,3,2],[4,5,7,6],[0,4,5,1],[2,6,7,3],[0,4,6,2],[1,5,7,3]]){
        c.beginPath();
        face.forEach((v,i)=>i?c.lineTo(...pts[v]):c.moveTo(...pts[v]));
        c.closePath();c.fill();c.stroke();
      }
    }
    if(!this.row||!this.result||this.preview)return;
    const r=this.row;
    if(this.driven){
      for(const [line,color] of [[this.past.map(x=>x.point),'#719af4'],[this.next,'#13c6a0']])
        for(let i=1;i<line.length;i++)vector(line[i-1],line[i],2,color);
    }
    for(const key of this.trial?['reference']:['trajectory','rejectedBrake',...(['alternative','raw'].includes(this.path)?[this.path]:['reference'])]){
      if(key==='reference' && !this.trial && (compareTime(this.state,this.result)||(this.path==='trajectory' && this.result.report.verdict==='clear')))continue;
      const tr=this.result[key]?.trace;
      if(!tr)continue;
      c.strokeStyle=this.trial?'#25c9aa':key==='rejectedBrake'?'#ffc974':key==='trajectory'?'#25c9aa':key==='reference'?'#f66a82':'#719df2';
      c.lineWidth=2.5;c.setLineDash(key==='reference'?[6,5]:[]);c.beginPath();
      for(let i=0;i<tr.count;i++){
        const p=this.project(tr.data.subarray(i*tr.stride+1));
        if(!i)c.moveTo(...p);else c.lineTo(...p);
      }
      c.stroke();
    }
    c.setLineDash([]);
    for(let i=0;i<10;i++){
      const l=32+i*8;
      const a=r.subarray(l+1),b=r.subarray(l+4);
      const distance=V(a).distanceTo(this.camera.position);
      const span=Math.max(4,r[l+7]*this.height/(distance*Math.tan(this.camera.fov*Math.PI/360)));
      vector(a,b,span+2,'#27465c');
      vector(a,b,span,!this.trial&&r[5]===r[l]?(r[7]<=0?'#ec4763':'#26bcac'):(i%2?'#86b3e5':'#dae5f7'));
    }
  }
  dragInputs(){
    const canvas=this.canvas;
    const start=e=>{
      if(!this.state||!e.isPrimary||e.button!==0)return;
      const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
      let id=null,anchor,anchorForDrag;
      if(!this.driven)for(const key of ['s','g']){
        const p=point(this.state,key),[px,py]=this.project(p);
        if(Math.hypot(px-x,py-20-y)<18||Math.hypot(px-x,py-y)<12){
          id=key;anchor=V(p);break;
        }
      }
      this.ray.setFromCamera(new T.Vector2(2*x/rect.width-1,1-2*y/rect.height),this.camera);
      if(id===null){
        const hits=this.ray.intersectObjects(this.boxes.concat(this.targets).filter(x=>x.node.visible).map(x=>{
          x.node.updateMatrixWorld(true);
          return x.body;
        }),false);
        if(!hits.length)return;
        id=this.boxes.findIndex(x=>x.body===hits[0].object);
        if(id===-1){id=this.targets.findIndex(x=>x.body===hits[0].object);anchorForDrag=this.destinations[id];}
        else anchorForDrag=this.objects[id].center;
        anchor=hits[0].point;
      }
      const plane=new T.Plane(up,-anchor.z);
      const origin=this.ray.ray.intersectPlane(plane,new T.Vector3());
      if(!origin)return;
      e.stopImmediatePropagation(); e.preventDefault();
      this.drag={id,plane,origin,pointer:e.pointerId,x,y,moved:false};
      this.controls.enabled=false;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('moving');
      this.handlers.select(id,typeof id==='number'?(this.driven?anchorForDrag:this.objects[id].center):null);
    };
    canvas.addEventListener('pointerdown',start,true);
    canvas.addEventListener('pointermove',e=>{
      const d=this.drag;
      if(!d||e.pointerId!==d.pointer)return;
      const b=canvas.getBoundingClientRect();
      const x=e.clientX-b.left,y=e.clientY-b.top;
      if(!d.moved&&Math.hypot(x-d.x,y-d.y)<3)return;
      e.stopImmediatePropagation();
      this.ray.setFromCamera(new T.Vector2(2*x/b.width-1,1-2*y/b.height),this.camera);
      const v=this.ray.ray.intersectPlane(d.plane,new T.Vector3());
      if(v){
        d.moved=true;this.preview=!this.driven;
        const delta=v.sub(d.origin);
        this.handlers.move(d.id,delta.x*100,delta.y*100);
        if(!this.driven)this.draw();
      }
    },true);
    const finish=e=>{
      if(!this.drag||e.pointerId!==this.drag.pointer)return;
      e.stopImmediatePropagation();
      const moved=this.drag.moved;
      this.drag=null;this.controls.enabled=true;this.preview=false;
      canvas.classList.remove('moving');
      if(moved)this.handlers.commit();
      else this.draw();
    };
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,finish,true);
    canvas.addEventListener('keydown',e=>{
      const delta=this.camera.position.clone().sub(this.controls.target);
      switch(e.key){
        case 'ArrowLeft': case 'ArrowRight':delta.applyAxisAngle(up,e.key==='ArrowLeft'?.12:-.12);break;
        case 'ArrowUp': case 'ArrowDown':delta.applyAxisAngle(new T.Vector3(1,0,0).applyQuaternion(this.camera.quaternion),e.key==='ArrowUp'?-.08:.08);break;
        case '+': case '=':delta.multiplyScalar(.9);break;
        case '-':delta.multiplyScalar(1.1);break;
        default:return;
      }
      e.preventDefault();
      this.manual=true;
      this.camera.position.copy(this.controls.target).add(delta);
      this.controls.update();
    });
  }
  cancelDrag(){
    if(this.drag && this.canvas.hasPointerCapture(this.drag.pointer))
      this.canvas.releasePointerCapture(this.drag.pointer);
    this.drag=null;this.controls.enabled=true;this.preview=false;
    this.canvas.classList.remove('moving');
    this.buttons.forEach(b=>b.classList.remove('destination'));
  }
  dispose(){
    this.dead=true;
    this.resize.disconnect();
    this.controls.dispose();
    release(this.scene);
    this.renderer?.dispose();
  }
}
