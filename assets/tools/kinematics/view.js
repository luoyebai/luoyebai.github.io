import * as T from 'three';
import { OrbitControls } from '../../vendor/three/OrbitControls.js';
import { createStage } from './models.js';
import { FrameHandles } from './handles.js';
import { transform, footPath, QUAD } from './model.js';

const V = coords => new T.Vector3(...coords);
const AXES = [[1,0,0], [0,1,0], [0,0,1]];
const tones = ['#fa6972', '#34d5a8', '#679eff'];
const point = (i, length) => AXES[i].map(x => x * length);
const origin = [0,0,0];

function bounds(scene, s) {
  if (scene === 'trajectory') return [
    [-15,-15,0],[15,15,0],[-15,15,0],[15,-15,0],[0,0,70], ...s.points,
  ];
  if (scene === 'arm') return [
    [-13,-13,0], [13,13,0], [13,-13,0], [-13,13,0],
    ...s.chain, s.target,
  ];
  if (scene === 'gait') {
    return [-36,36].flatMap(x => [-17,17].flatMap(y => [[x,y,0], [x,y,45]]));
  }
  return [
    s.world, ...s.nodes.flatMap(n=>[n.t,...AXES.map((_,i)=>transform(n.R,n.t,point(i,n.id==='A'?28:24)))]),
    transform(s.source.R,s.source.t,[s.local[0],0,0]),
    transform(s.source.R,s.source.t,[s.local[0],s.local[1],0]),
  ];
}

// Keep camera and perspective controls usable on browsers without WebGL 2.
// Draw the same solved joints as a depth-sorted linkage diagram.
function drawWire(ctx, name, s, project, w, h, travel, values) {
  ctx.clearRect(0,0,w,h);
  ctx.lineCap = 'round';
  function line(a,b,color,width = 1,dashed = false) {
    const p = project(a), q = project(b);
    if (!p || !q) return;
    ctx.beginPath();
    ctx.setLineDash(dashed ? [4,4] : []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.moveTo(p.x,p.y);
    ctx.lineTo(q.x,q.y);
    ctx.stroke();
  }
  function dot(a,r,color) {
    const p = project(a);
    if (!p) return;
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(p.x,p.y,r,0,2*Math.PI);
    ctx.fill();
  }
  const weight = Math.min(w/70,9);
  for (let i = -7; i <= 7; i++) {
    const x = i*10 - travel%10;
    line([x,-70,0],[x,70,0],'#8199bb44');
    line([-70,i*10,0],[70,i*10,0],'#8199bb44');
  }
  if (name === 'arm' || name === 'trajectory') {
    s.points?.forEach((p,i) => {
      if (i) line(s.points[i-1],p,'#f7a657',2);
      dot(p,4,'#f7a657');
    });
    s.trail?.forEach((p,i) => { if (i) line(s.trail[i-1],p,'#31d2c7',2); });
    let previous = origin;
    for (const point of s.chain) {
      line(previous,point,'#7393c2',weight*1.2);
      previous = point;
    }

    line(s.target,s.tip,'#ef675f',2,true);
    line(s.target,[s.target[0],s.target[1],0],'#eba546',1,true);
    for (const joint of [s.base,s.middle,s.tip]) dot(joint,weight,'#609bff');
    if (s.trail) {
      dot(s.tip,6,'#31d2c7');
      dot(s.target,4,'#f7a657');
    }
  } else if (name === 'gait') {
    const vertices = s.support.map(project);
    if (vertices.length && vertices.every(Boolean)) {
      ctx.beginPath();
      ctx.setLineDash([]);
      for (const p of vertices) ctx.lineTo(p.x,p.y);
      ctx.closePath();
      ctx.fillStyle = '#27bdb628';
      ctx.strokeStyle = '#27bdb6';
      ctx.fill();
      ctx.stroke();
    }
    const legs = s.legs.slice().sort((a,b) => (project(b.hip)?.z || 0) - (project(a.hip)?.z || 0));
    line([-QUAD.hipX,0,QUAD.hip],[QUAD.hipX,0,QUAD.hip],'#6d86ae',weight*3.5);
    for (const l of legs) {
      const color = l.offset ? '#eb9941' : '#27bdb6';
      let prev;
      for (let k=0; k<=48; k++) {
        const p = footPath(k/48, values.duty/100, values.stride, values.height);
        const next = [l.hip[0]+p.dx,l.hip[1],p.dz+.35];
        if (prev) line(prev,next,color);
        prev = next;
      }
      line(l.hip,[l.hip[0],0,QUAD.hip],'#6d86ae',weight*1.5);
      line(l.hip,l.knee,'#7796b3',weight);
      line(l.knee,l.foot,'#7396b7',weight*.7);
      for (const joint of [l.hip,l.knee]) dot(joint,weight*.82,color);
      dot(l.foot,weight*.72,l.contact ? color : '#7992a8');
    }
  } else {
    line(s.source.t,s.world,'#eba449',2);
    line(s.target.t,s.world,'#eba449',1,true);
    s.nodes.forEach(n=>{
      if (n.parent) line(s.nodes.find(p=>p.id===n.parent).t,n.t,'#7d96ac',2,true);
      const active = n.id===s.edit.id;
      const len = n.id==='A' ? 26 : active ? 21 : 14;
      AXES.forEach((_,i)=>line(n.t,transform(n.R,n.t,point(i,len)),tones[i],active?4:2));
    });

    dot(s.world,weight,'#eba449');
  }
}

export class View {
  constructor(viewport, moveTarget, selectFrame) {
    this.viewport = viewport;
    this.layer = viewport.querySelector('.kv-labels');
    this.target = viewport.querySelector('.kv-target');
    this.retry = viewport.querySelector('.kv-retry');
    this.retry.addEventListener('click', () => {
      this.update(this.name,this.values,this.state,this.travel,true);
      this.canvas.focus({preventScroll:true});
    });
    this.moveTarget = moveTarget;
    this.drag = null;
    this.labels = true;
    this.manualView = false;
    this.dirty = false;
    this.camera = new T.PerspectiveCamera(37, 1, .5, 5000);
    this.camera.up.set(0,0,1);
    this.camera.position.set(65,-145,94);
    this.world = new T.Scene();

    let canvas = document.createElement('canvas');
    const options = { antialias: true, alpha: true, powerPreference: 'low-power' };
    try {
      const context = canvas.getContext('webgl2', options);
      if (context) {
        this.renderer = new T.WebGLRenderer({canvas, context, ...options});
        this.renderer.outputColorSpace = T.SRGBColorSpace;
        this.renderer.toneMapping = T.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.07;
        this.stage = createStage(this.world);
      }
    } catch (err) {
      console.warn('三维视图改用线框模式', err);
      this.renderer?.dispose();
      this.renderer = null;
      canvas = document.createElement('canvas');
    }
    if (!this.renderer) {
      this.ctx = canvas.getContext('2d');
      viewport.querySelector('.kv-wire').hidden = false;
    }
    this.canvas = canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '三维视图。拖动空白处或按方向键转动视角，滚轮、双指或加减键缩放，Home 键复位。也可以用参数区的滑块调整姿态。');
    viewport.prepend(canvas);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.minPolarAngle = .018;
    this.controls.maxPolarAngle = Math.PI*.81;
    this.controls.rotateSpeed = .72;
    this.controls.zoomSpeed = .8;
    this.controls.dampingFactor = .16;
    this.controls.addEventListener('start', () => { this.manualView = true; });
    this.controls.addEventListener('change', () => this.invalidate());
    this.handles = new FrameHandles(this);
    this.layer.addEventListener('click',event=>{
      const id=event.target.dataset.frame;
      if (id && this.name==='frames') selectFrame(id);
    });
    this.handleKeyboard();
    this.handleDrag();
    // Cache the badge bounds on layout changes, not on every WebGL frame.
    const info = viewport.querySelector('.kv-stage-info');
    const observer = new ResizeObserver(() => {
      this.resize();
      this.infoBounds = {right:info.offsetLeft + info.offsetWidth, bottom:info.offsetTop + info.offsetHeight};
      this.invalidate();
    });
    observer.observe(viewport);
    observer.observe(info);
    canvas.addEventListener('webglcontextlost', () => {
      viewport.querySelector('.kv-issue').hidden = false;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      viewport.querySelector('.kv-issue').hidden = true;
      this.invalidate();
    });
    this.resize();
  }

  resize() {
    const w = this.viewport.clientWidth, h = this.viewport.clientHeight;
    if (!w || !h || w === this.w && h === this.h) return;
    this.handles.cancel();
    this.w = w;
    this.h = h;
    const dpr = Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.6);
    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w,h,false);
    } else {
      this.canvas.width = Math.round(w*dpr);
      this.canvas.height = Math.round(h*dpr);
      this.ctx.setTransform(dpr,0,0,dpr,0,0);
    }
    this.camera.aspect = w/h;
    this.camera.updateProjectionMatrix();
    if (this.name) this.fit();
  }

  keepFrameVisible() {
    const {edit}=this.state;
    const points=[edit.t,...AXES.map((_,i)=>transform(edit.R,edit.t,point(i,21)))];
    const center=this.project(edit.t);
    const r=this.handles.mode==='rotate' ? this.handles.radiusPx()+6 : 0;
    const outside=!center || center.x<r || center.y<r || center.x>this.w-r || center.y>this.h-r || points.some(xyz=>{
      const p=this.project(xyz);
      return !p || p.x<15 || p.y<20 || p.x>this.w-15 || p.y>this.h-15;
    });
    if (outside) this.fit();
  }

  fit(view) {
    const c = this.camera, ctl = this.controls;
    const points = bounds(this.name, this.state).map(V);
    const middle = new T.Box3().setFromPoints(points).getCenter(new T.Vector3());
    const directions = {
      home: this.name === 'frames' ? [.9,-.4,.31] :
            this.name === 'gait' ? [.62,-2,.88] :
            this.name === 'trajectory' ? [.02,-1.6,1.55] : [.92,-1.85,.92],
      top: [0,-.02,1], front: [0,-1,.03],
    };
    if (view) this.manualView = view !== 'home';
    // Flush residual orbit damping before applying an explicit camera preset.
    ctl.enableDamping = false;
    ctl.update();
    const look = view ? V(directions[view]).normalize() : c.position.clone().sub(ctl.target).normalize();
    ctl.target.copy(middle);
    c.position.copy(middle).add(look);
    c.lookAt(middle);
    const right = V([1,0,0]).applyQuaternion(c.quaternion);
    const up = V([0,1,0]).applyQuaternion(c.quaternion);
    const slopeY = Math.tan(c.fov*Math.PI/360), slopeX = slopeY*c.aspect;
    let distance = 0;
    for (const point of points) {
      point.sub(middle);
      const depth = point.dot(look);
      const pad = this.name === 'arm' || this.name === 'trajectory' ? 7 : 3;
      const x = (Math.abs(point.dot(right))+pad) / (slopeX*.88);
      const y = (Math.abs(point.dot(up))+pad) / (slopeY*.77);
      distance = Math.max(distance, x+depth, y+depth);
    }
    ctl.minDistance = Math.max(20, distance*.28);
    ctl.maxDistance = Math.max(280, distance*2.6);
    c.position.copy(middle).addScaledVector(look, distance);
    ctl.update();
    this.invalidate();
  }

  update(name, values, state, travel, retry = false) {
    const changed = this.name !== name;
    const structure = name==='frames' && state.nodes.map(n=>n.id).join('')+state.edit.id;
    Object.assign(this, {name, values, state, travel});
    if (changed) {
      this.drag = null;
      this.controls.enabled = true;
      this.manualView = false;
      this.target.hidden = name !== 'arm';
      this.makeLabels();
      this.fit('home');
    } else if (name !== 'gait' && !this.manualView && !this.drag &&
               (name !== 'trajectory' || this.route !== state.points.join())) this.fit();
    if (!changed && this.structure!==structure) this.makeLabels();
    this.structure = structure;
    this.route = state.points?.join();
    const ready = this.stage?.(name,values,state,travel,retry);
    if (changed || retry) {
      const notice = this.viewport.querySelector('.kv-loading');
      const wire = this.viewport.querySelector('.kv-wire');
      notice.hidden = !ready;
      wire.hidden = !!this.renderer;
      this.retry.hidden = true;
      if (ready) {
        notice.textContent = name === 'gait' ? '正在载入 Unitree Go2…' : '正在载入 UR5e…';
        ready.then(loaded => {
          if (name !== this.name) return;
          // Playback or a drag can change the pose during the download.
          this.stage(name,this.values,this.state,this.travel);
          notice.hidden = true;
          wire.hidden = loaded;
          this.retry.hidden = loaded;
          this.invalidate();
        });
      }
    }
    this.invalidate();
  }

  invalidate() {
    if (!this.name || this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => {
      this.dirty = false;
      const motion = document.documentElement.dataset.motion !== 'off' &&
                     !matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.controls.enableDamping = motion;
      if (!this.handles.drag) this.controls.update();
      this.camera.updateMatrixWorld();
      if (this.renderer) this.renderer.render(this.world, this.camera);
      else drawWire(this.ctx, this.name, this.state, a => this.project(a), this.w, this.h, this.travel, this.values);
      this.handles.draw();
      this.placeLabels();
    });
  }

  project(coords) {
    const v = V(coords).project(this.camera);
    if (v.z < -1 || v.z > 1) return null;
    return { x: (v.x+1)*this.w/2, y: (1-v.y)*this.h/2, z: v.z };
  }

  makeLabels() {
    this.layer.replaceChildren();
    const names = this.name === 'arm' ? ['目标', '肘关节', '肩关节', '可达边界'] :
      this.name === 'trajectory' ? ['A','B','C'] :
      this.name === 'gait' ? this.state.legs.map(l => l.label) :
      [...this.state.nodes.map(n=>n.id),'P','X','Y','Z','X′','Y′','Z′'];
    this.tags = names.map((name, i) => {
      const el = document.createElement('span');
      el.textContent = name;
      if (this.name === 'frames') {
        const offset=this.state.nodes.length+1;
        if (i>=offset) el.dataset.axis=(i-offset)%3;
        if (name===this.state.edit.id) el.dataset.group='a';
        if (i>0 && i<offset-1) {
          el.dataset.frame=name;
          if (name!==this.state.edit.id) el.title='编辑坐标系 '+name;
        }
      }
      if (this.name === 'gait') el.dataset.group = this.state.legs[i].offset ? 'b' : 'a';
      if (name === '目标' || name === 'P') el.dataset.group = 'b';
      this.layer.append(el);
      return el;
    });
  }

  placeLabels() {
    const s = this.state;
    const anchor = this.name === 'arm' ? this.project(s.target) : null;
    if (anchor) {
      this.target.style.transform = 'translate3d('+anchor.x+'px,'+anchor.y+'px,0) translate(-50%,-50%)';
      this.target.style.visibility = 'visible';
    } else this.target.style.visibility = 'hidden';
    this.layer.hidden = !this.labels;
    if (!this.labels) return;

    const placed = [];
    // 目标和实际法兰中心靠得很近时，文字不要盖在靶心或误差线上。
    if (anchor) {
      placed.push({...anchor,width:30});
      const tip = !s.reachable && this.project(s.tip);
      if (tip) placed.push({...tip,width:15});
    }
    const tags = this.name === 'arm' ? [s.target,s.middle,s.base,s.reachable ? null : s.tip] :
      this.name === 'trajectory' ? s.points :
      this.name === 'gait' ? s.legs.map(l => l.foot) :
      [...s.nodes.map(n=>n.t),s.world,...AXES.map((_, i) => point(i,28)),
       ...AXES.map((_, i) => transform(s.edit.R,s.edit.t,point(i,23)))];
    tags.forEach((xyz, i) => {
      const el = this.tags[i];
      const p = xyz && this.project(xyz);
      el.hidden = true;
      if (!p || p.x < 0 || p.x > this.w || p.y < 0 || p.y > this.h) return;
      const width = el.textContent.length > 2 ? 68 : this.name === 'frames' ? 26 : 45;
      const d = this.name === 'gait' ? 20 : -26;
      let offsets = [[0,d],[width/2+17,0],[-width/2-17,0],[0,-d]];
      if (this.name === 'frames') {
        offsets = [[0,24],[-23,9],[23,9],[0,-24],[-22,-18],[22,-18]];
        if (i===s.nodes.length) offsets=[[0,-28],[26,0],[-26,0],[0,25]];
        if (el.dataset.axis) {
          const root=this.project(i<s.nodes.length+4 ? origin : s.edit.t);
          // Extend the projected axis, so a label doesn't cover its arrowhead.
          const angle=root ? Math.atan2(p.y-root.y,p.x-root.x) : 0;
          offsets=[0,-.9,.9,-1.6,1.6].map(a=>[14*Math.cos(angle+a),14*Math.sin(angle+a)]);
        }
      }
      // Prefer labels clear of the selected arrows and rotation rings.
      if (this.name==='frames') {
        const clear=offsets.filter(([dx,dy])=>!this.handles.pick({x:p.x+dx,y:p.y+dy},true));
        if (clear.length) offsets=[...clear,...offsets];
      }
      for (const [dx,dy] of offsets) {
        const x = Math.round(p.x+dx), y = Math.round(p.y+dy);
        if (x < width/2 || x > this.w-width/2 || y < 20 || y > this.h-15) continue;
        if (this.infoBounds && x-width/2 < this.infoBounds.right+5 && y-14 < this.infoBounds.bottom) continue;
        if (placed.some(b => Math.abs(x-b.x) < (width+b.width)/2 && Math.abs(y-b.y) < 23)) continue;
        el.hidden = false;
        if (el.dataset.frame) {
          const covered=el.dataset.frame===s.edit.id || this.handles.pick({x,y},true);
          el.style.pointerEvents=covered?'none':'';
        }
        el.style.transform = 'translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';
        placed.push({x,y,width});
        break;
      }
    });
  }

  handleKeyboard() {
    this.canvas.addEventListener('keydown', event => {
      if (this.handles.drag) return;
      const ctl = this.controls;
      const v = this.camera.position.clone().sub(ctl.target);
      switch (event.key) {
        case 'ArrowLeft': v.applyAxisAngle(V([0,0,1]),-.11); break;
        case 'ArrowRight': v.applyAxisAngle(V([0,0,1]),.11); break;
        case 'ArrowUp': v.applyAxisAngle(V([1,0,0]).applyQuaternion(this.camera.quaternion),-.1); break;
        case 'ArrowDown': v.applyAxisAngle(V([1,0,0]).applyQuaternion(this.camera.quaternion),.1); break;
        case '=': case '+': v.multiplyScalar(.88); break;
        case '-': v.multiplyScalar(1.14); break;
        case 'Home': this.fit('home'); event.preventDefault(); return;
        default: return;
      }
      event.preventDefault();
      this.manualView = true;
      this.camera.position.copy(ctl.target).add(v);
      ctl.update();
    });
  }

  handleDrag() {
    const handle = this.target;
    const ray = new T.Raycaster();
    const hit = event => {
      const rect = this.canvas.getBoundingClientRect();
      const xy = new T.Vector2((event.clientX-rect.left)/rect.width*2-1,
                               1-(event.clientY-rect.top)/rect.height*2);
      ray.setFromCamera(xy, this.camera);
      return ray.ray.intersectPlane(this.drag.plane, new T.Vector3());
    };
    handle.addEventListener('pointerdown', event => {
      if (this.name !== 'arm' || this.drag) return;
      const target = V(this.state.target);
      this.drag = {
        pointer: event.pointerId,
        plane: new T.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new T.Vector3()),target),
      };
      const p = hit(event);
      if (!p) { this.drag = null; return; }
      this.drag.offset = target.sub(p);
      handle.setPointerCapture(event.pointerId);
      this.controls.enabled = false;
    });
    handle.addEventListener('pointermove', event => {
      if (event.pointerId !== this.drag?.pointer) return;
      const p = hit(event);
      if (!p) return;
      p.add(this.drag.offset);
      this.moveTarget({x:p.x, y:p.y, z:p.z}, false);
    });
    handle.addEventListener('lostpointercapture', () => {
      this.drag = null;
      this.controls.enabled = true;
      if (this.name === 'arm') this.moveTarget({},true);
    });
  }
}
