// The canvas and overlay share the same camera, including in wireframe mode.
// Pick in screen pixels so thin axes remain usable with a finger. Compute the
// motion in 3D, always relative to the pose at pointerdown.
import * as T from 'three';
import { RAD } from './model.js';
import { translateAxis, rotateAxis, AXES_KEYS } from './tf.js';
import { SCENES } from './state.js';

const vec = () => new T.Vector3();
const steps = 96;
const arc = Math.PI*2/steps;
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
function add(parent,tag,name) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
  el.setAttribute('class',name);
  parent.append(el);
  return el;
}
function path(el,points) {
  el.setAttribute('d','M'+points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join('L'));
}
function nearest(p,points) {
  let distance=Infinity, index=0;
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i], x=b.x-a.x, y=b.y-a.y;
    const k=clamp(((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y || 1),0,1);
    const d=(a.x+k*x-p.x)**2+(a.y+k*y-p.y)**2;
    if (d<distance) { distance=d; index=i-1+k; }
  }
  return {distance:Math.sqrt(distance),index};
}

export class FrameHandles {
  constructor(view) {
    this.view=view;
    const {viewport,canvas}=view;
    this.svg=add(viewport,'svg','kv-handles');
    this.svg.setAttribute('aria-hidden','true');
    this.groups=[0,1,2].map(i=>{
      const group=add(this.svg,'g','kv-handle');
      group.dataset.axis='xyz'[i];
      const back=add(group,'path','kv-back');
      const front=add(group,'path','kv-front');
      const grip=add(group,'circle','kv-grip');
      grip.setAttribute('r','5');
      return {group,back,front,grip};
    });
    this.ray=new T.Raycaster();
    this.setMode('translate');
    // Take the gesture before OrbitControls only if an actual handle was hit.
    canvas.addEventListener('pointerdown',e=>this.start(e),true);
    canvas.addEventListener('pointermove',e=>this.move(e),true);
    canvas.addEventListener('pointerleave',()=>{ if (!this.drag) this.highlight(); });
    canvas.addEventListener('pointerup',e=>{
      if (e.pointerId!==this.drag?.id) return;
      this.move(e);
      this.finish(false);
    },true);
    for (const type of ['pointercancel','lostpointercapture']) {
      canvas.addEventListener(type,e=>{
        if (e.pointerId===this.drag?.id) this.cancel();
      },true);
    }
    window.addEventListener('keydown',e=>{
      if (e.key==='Escape' && this.drag) { e.preventDefault(); this.cancel(); }
    });
    window.addEventListener('blur',()=>this.cancel());
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) this.cancel(); });
  }

  setMode(mode) {
    this.mode=mode;
    this.svg.dataset.mode=mode;
    this.highlight();
    this.view.invalidate();
  }

  highlight(axis) {
    const {canvas}=this.view;
    canvas.classList.toggle('kv-can-drag',axis!=null);
    canvas.classList.toggle('kv-dragging',!!this.drag);
    for (const [i,{group}] of this.groups.entries()) {
      group.classList.toggle('is-active',i===axis);
      group.classList.toggle('is-quiet',!!this.drag && i!==axis);
    }
  }

  radiusPx() {
    return clamp(Math.min(this.view.w,this.view.h)*.18,43,108);
  }

  draw() {
    const {view}=this;
    this.targets=[];
    const visible=view.name==='frames';
    if (visible!==this.visible) {
      this.visible=visible;
      this.svg.style.display=visible?'':'none';
      this.highlight();
    }
    if (!visible) return;
    const {edit}=view.state;
    const origin=vec().fromArray(edit.t);
    const eye=view.camera.position.clone().sub(origin);
    const depth=-eye.dot(view.camera.getWorldDirection(vec()));
    const unit=2*depth*Math.tan(view.camera.fov*RAD/2)/view.h;
    const axes=edit.R.map((_,i)=>vec().set(...edit.R.map(row=>row[i])));
    const screen=v=>view.project(v.toArray());
    const radiusPx=this.radiusPx();
    const radius=unit*radiusPx;
    this.groups.forEach(({group,front,back,grip},i)=>{
      group.style.display='none';
      if (!screen(origin)) return;
      const axis=axes[i], u=axes[(i+1)%3], v=axes[(i+2)%3];
      const target={origin,axis,u,v,unit,i,radiusPx};
      if (this.mode==='translate') {
        const points=[2,21].map(t=>screen(origin.clone().addScaledVector(axis,t)));
        if (!points.every(Boolean)) return;
        path(front,points);
        target.points=points;
      } else {
        // The first half of the ring faces the camera. The small grab point
        // sits between the two other axes rather than at a ring crossing.
        const near=Math.atan2(eye.dot(v),eye.dot(u));
        const start=near-Math.PI/2;
        const at=angle=>screen(origin.clone().addScaledVector(u,radius*Math.cos(angle))
          .addScaledVector(v,radius*Math.sin(angle)));
        const points=Array.from({length:steps+1},(_,k)=>at(start+k*arc));
        if (!points.every(Boolean)) return;
        path(front,points.slice(0,steps/2+1));
        path(back,points.slice(steps/2));
        const mark=at((Math.floor(near/(Math.PI/2))+.5)*Math.PI/2);
        grip.setAttribute('cx',mark.x);
        grip.setAttribute('cy',mark.y);
        Object.assign(target,{points,mark});
      }
      this.targets.push(target);
      group.style.display='';
    });
  }

  pointer(e) {
    const {canvas,w,h}=this.view;
    const rect=canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*w/rect.width,y:(e.clientY-rect.top)*h/rect.height};
  }

  pick(p,touch) {
    let best=touch ? 18:11, result;
    for (const target of this.targets || []) {
      const {distance,index}=nearest(p,target.points);
      const onGrip=target.mark && Math.hypot(p.x-target.mark.x,p.y-target.mark.y)<8;
      if (onGrip || distance<best) {
        result={...target,index};
        if (onGrip) break;
        best=distance;
      }
    }
    return result;
  }

  hit(p,d) {
    const {camera,w,h}=this.view;
    this.ray.setFromCamera({x:2*p.x/w-1,y:1-2*p.y/h},camera);
    return this.ray.ray.intersectPlane(d.plane,vec())?.sub(d.origin);
  }

  start(e) {
    const {view}=this;
    if (view.name!=='frames' || this.drag || e.button!==0 || !e.isPrimary) return;
    const from=this.pointer(e);
    const d=this.pick(from,e.pointerType==='touch');
    if (!d) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const {origin,axis,u,v}=d;
    const eye=view.camera.position.clone().sub(origin).normalize();
    const normal=this.mode==='rotate' ? axis : eye.clone().addScaledVector(axis,-eye.dot(axis));
    d.plane=new T.Plane().setFromNormalAndCoplanarPoint(normal.normalize(),origin);
    const hit=this.hit(from,d);
    if (this.mode==='translate') {
      // An end-on axis projects to a dot. Use upward motion for depth there.
      d.aligned=!hit || Math.abs(eye.dot(axis))>.987;
      d.initial=hit?.dot(axis);
    } else {
      d.angle=0;
      d.previous=hit && Math.atan2(hit.dot(v),hit.dot(u));
      // At grazing incidence a ray/plane intersection is ill-conditioned.
      // Follow the projected tangent of the arc grabbed by the user instead.
      if (!hit || Math.abs(eye.dot(axis))<.18) {
        const j=Math.round(d.index)%steps;
        const a=d.points[(j+steps-1)%steps], b=d.points[(j+1)%steps];
        d.tangent=new T.Vector2(b.x-a.x,b.y-a.y).normalize();
      }
    }
    this.drag={...d,id:e.pointerId,from,pose:view.state.edit,manual:view.manualView};
    view.controls.enabled=false;
    view.manualView=true;
    view.canvas.setPointerCapture(e.pointerId);
    this.highlight(d.i);
  }

  move(e) {
    if (this.view.name!=='frames') return;
    const d=this.drag;
    if (!d) {
      if (!e.buttons && e.pointerType!=='touch') this.highlight(this.pick(this.pointer(e))?.i);
      return;
    }
    if (e.pointerId!==d.id) return;
    const p=this.pointer(e);
    const dx=p.x-d.from.x,dy=p.y-d.from.y;
    if (!d.patch && dx*dx+dy*dy<4) return;
    const hit=this.hit(p,d);
    const axis='XYZ'[d.i]+'′';
    if (this.mode==='translate') {
      if (!hit && !d.aligned) return;
      let distance=d.aligned ? -dy*d.unit : hit.dot(d.axis)-d.initial;
      if (e.shiftKey) distance=Math.round(distance);
      const {patch,delta,limited}=translateAxis(d.pose,d.i,distance,SCENES.frames.controls);
      d.patch=patch;
      this.feedback=d.pose.id+' · 沿 '+axis+' '+signed(delta)+' cm'+(limited?' · 已到边界':'');
    } else {
      if (d.tangent) {
        d.angle=(dx*d.tangent.x+dy*d.tangent.y)/d.radiusPx;
      } else {
        if (!hit || hit.length()<d.unit*4) return;
        const next=Math.atan2(hit.dot(d.v),hit.dot(d.u));
        const diff=next-d.previous;
        d.angle+=Math.atan2(Math.sin(diff),Math.cos(diff));
        d.previous=next;
      }
      let degrees=d.angle/RAD;
      if (e.shiftKey) degrees=Math.round(degrees/5)*5;
      d.patch=rotateAxis(d.pose,d.i,degrees);
      this.feedback=d.pose.id+' · 绕 '+axis+' '+signed(degrees)+'°';
    }
    if (!this.pending) this.pending=requestAnimationFrame(()=>{
      this.pending=null;
      this.view.moveTarget(d.patch,false);
    });
  }

  cancel() {
    if (this.drag) this.finish(true);
  }

  finish(cancelled) {
    const {view,drag:d}=this;
    cancelAnimationFrame(this.pending);
    this.pending=this.drag=null;
    this.feedback='';
    if (view.canvas.hasPointerCapture(d.id)) view.canvas.releasePointerCapture(d.id);
    view.controls.enabled=true;
    this.highlight();
    if (cancelled || !d.patch) view.manualView=d.manual;
    if (d.patch && view.name==='frames' && view.state.edit.id===d.pose.id) {
      const restore=Object.fromEntries(AXES_KEYS.map(k=>[k,d.pose[k]]));
      view.moveTarget(cancelled ? restore : d.patch,!cancelled);
      if (!cancelled) view.keepFrameVisible();
    }
  }
}

function signed(n) {
  return (n>=.05?'+':'')+(Math.abs(n)<.05 ? 0:n).toFixed(1);
}
