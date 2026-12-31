import * as T from 'three';
import {OrbitControls} from '../../vendor/three/OrbitControls.js';

const dark=()=>document.documentElement.dataset.mode==='dark';
const file=name=>new URL('model/'+name,import.meta.url);
const get=async name=>{const res=await fetch(file(name));if(!res.ok)throw Error('无法读取 '+name);return res;};
const Z=new T.Vector3(0,0,1);
const colors={snow:0xf5f7fb,graphite:0x2a3544,glass:0x15212f,visor:0x142a40,amber:0xffa52d};
const v=(a,i=0)=>new T.Vector3().fromArray(a,i);
function surfaces(model,bin,meta){
  const materials={};
  for(const [name,color] of Object.entries(colors)){
    materials[name]=new T.MeshStandardMaterial({color,metalness:name==='snow'?.12:.23,roughness:name==='visor'?.20:.48,side:T.DoubleSide});
  }
  const shared={};
  for(const [id,parts] of Object.entries(model.meshes)){
    const group=new T.Group();
    for(const part of parts){
      const raw=new Int16Array(bin,part.v,part.n*6);
      const p=new Float32Array(part.n*3),n=new Float32Array(part.n*3);
      for(let i=0;i<part.n;i++)for(let j=0;j<3;j++){
        p[3*i+j]=raw[i*6+j]/50000;
        n[3*i+j]=raw[i*6+j+3]/32767;
      }
      const I=part.n>65535?Uint32Array:Uint16Array;
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.BufferAttribute(p,3));
      geometry.setAttribute('normal',new T.BufferAttribute(n,3));
      geometry.setIndex(new T.BufferAttribute(new I(bin,part.i,part.count),1));
      group.add(new T.Mesh(geometry,materials[part.paint]));
    }
    shared[id]=group;
  }
  return Object.entries(model.links).map(([name,id])=>[meta.bodies.indexOf(name),shared[id].clone()]);
}
function floorShadow(){
  const c=document.createElement('canvas');
  c.width=c.height=128;
  const g=c.getContext('2d'),a=g.createRadialGradient(64,64,4,64,64,64);
  a.addColorStop(0,'rgba(15,32,52,.40)');a.addColorStop(.58,'rgba(15,32,52,.19)');a.addColorStop(1,'rgba(15,32,52,0)');
  g.fillStyle=a;g.fillRect(0,0,128,128);
  return new T.Mesh(new T.PlaneGeometry(1.38,1.1),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}));
}
function line(a,b,r,color){
  const mesh=new T.Mesh(new T.CylinderGeometry(r,r,1,16),new T.MeshStandardMaterial({color,roughness:.35,metalness:.23}));
  placeLine(mesh,a,b);return mesh;
}
function placeLine(obj,a,b){
  const d=b.clone().sub(a);obj.position.lerpVectors(a,b,.5);
  obj.scale.y=d.length();
  if(d.length()>0)obj.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());
}
function marker(geometry,color,alpha=1){
  return new T.Mesh(geometry,new T.MeshBasicMaterial({color,transparent:alpha<1,opacity:alpha,depthWrite:alpha===1}));
}
function path(points,color,opacity=.75,high=false){
  const line=new T.Line(new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({color,opacity,transparent:true,depthTest:!high,depthWrite:false}));
  if(high)line.renderOrder=4;
  return line;
}
export async function buildView(panel,meta){
  const canvas=document.createElement('canvas');
  panel.replaceChildren(canvas);
  const webgl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
  if(!webgl)return schematic(panel,meta);
  const [info,bin]=await Promise.all([
    get('surfaces.json').then(r=>r.json()),get('surfaces.bin').then(r=>r.arrayBuffer())
  ]);
  const renderer=new T.WebGLRenderer({canvas,context:webgl,alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,30);camera.up.copy(Z);
  const controls=new OrbitControls(camera,canvas);controls.enablePan=false;controls.enableDamping=false;
  controls.minZoom=.72;controls.maxZoom=3.8;controls.minPolarAngle=.012;controls.maxPolarAngle=Math.PI*.50;
  const render=()=>renderer.render(scene,camera);
  const meshes=surfaces(info,bin,meta);
  for(const [,mesh] of meshes)scene.add(mesh);
  const sun=new T.DirectionalLight(0xfffcf7,2.17);sun.position.set(4,-3,6);
  const rim=new T.DirectionalLight(0xc3e2ff,2.1);rim.position.set(-3,2,3);
  const hemi=new T.HemisphereLight(0xf2f9ff,0x9eb3cf,1.7);
  scene.add(hemi,sun,rim);
  const grid=new T.GridHelper(18,90,0x84a4c4,0x90adc9);
  grid.rotation.x=Math.PI/2;grid.material.transparent=true;grid.material.opacity=.18;grid.material.depthWrite=false;
  const shadow=floorShadow();
  const baseBox=path([[-.230,-.218],[.230,-.218],[.230,.218],[-.230,.218],[-.230,-.218]].map(([x,y])=>new T.Vector3(x,y,0)),0x00ad94,.67,true);
  const center=marker(new T.OctahedronGeometry(.027),0x00aa91,.97);
  center.material.depthTest=false;center.renderOrder=6;
  scene.add(grid,shadow,baseBox,center);
  const hand=[];
  for(let j=0;j<2;j++){
    const ring=marker(new T.TorusGeometry(.035,.005,10,40),0xf78920);
    const ball=marker(new T.SphereGeometry(.021,22,12),0x007bff);
    const stem=line(new T.Vector3(),new T.Vector3(.1,0,0),.016,0x304963);
    const lineErr=path([new T.Vector3(),new T.Vector3()],0xfc8e2b,1);
    hand.push({ring,ball,stem,lineErr,end:meta.bodies.indexOf(j?'arm_r_link7':'arm_l_link7')});
    scene.add(ring,ball,stem,lineErr);
  }
  const target=marker(new T.BoxGeometry(.036,.46,.06),0xff9e21,.17);
  const border=path([[-.018,-.23],[.018,-.23],[.018,.23],[-.018,.23],[-.018,-.23]].map(([x,y])=>new T.Vector3(x,y,.03)),0xff9e21,.88);
  target.add(border);scene.add(target);
  let tracks=[],last=null,width=1,height=1;
  function resize(){
    width=Math.max(1,panel.clientWidth);height=Math.max(1,panel.clientHeight);
    renderer.setSize(width,height,false);
    const w=width/height,vh=Math.max(2.21,2.30/w);
    camera.top=vh/2;camera.bottom=-vh/2;camera.left=-vh*w/2;camera.right=vh*w/2;
    camera.updateProjectionMatrix();
    render();
  }
  function cam(which){
    camera.zoom=1;
    controls.target.set(.53,0,which==='top'?.7:.83);
    camera.position.copy(controls.target).add(new T.Vector3(...({iso:[2.2,-3.9,1.53],top:[0,-.055,4],side:[0,-4,.18]})[which]));
    camera.updateProjectionMatrix();controls.update();render();
  }
  function setTrace(frames){
    for(const l of tracks){scene.remove(l);l.geometry.dispose();l.material.dispose();}
    tracks=[0,3].map(i=>path(frames.map(f=>v(f.goal,i)),0xf09026,.73));
    tracks.push(...[0,3].map(i=>path(frames.map(f=>v(f.tcp,i)),0x007bff,.96)));
    tracks.push(path(frames.map(f=>new T.Vector3(f.q[0],f.q[1],.005)),0x139cd8,.67,true));
    scene.add(...tracks);
  }
  function draw(frames,index) {
    if(last!==frames){setTrace(frames);last=frames;}
    const f=frames[index];
    for(const [id,mesh] of meshes){
      mesh.position.fromArray(f.pos,3*id);
      const k=4*id,a=f.quat;
      mesh.quaternion.set(a[k+1],a[k+2],a[k+3],a[k]);
    }
    shadow.position.set(f.q[0],f.q[1],.002);shadow.rotation.z=f.q[2];
    baseBox.position.set(f.q[0],f.q[1],.004);baseBox.rotation.z=f.q[2];
    center.position.set(...f.com,.005);
    const a=v(f.goal),b=v(f.goal,3);
    target.position.lerpVectors(a,b,.5);target.rotation.z=Math.atan2(b.x-a.x,a.y-b.y);
    hand.forEach(({ring,ball,stem,lineErr,end},i)=>{
      const t=v(f.tcp,i*3),p=v(f.goal,i*3),w=v(f.pos,end*3);
      placeLine(stem,w.clone().lerp(t,.43),t);
      ring.position.copy(p);ball.position.copy(t);
      ring.quaternion.copy(camera.quaternion);
      lineErr.geometry.attributes.position.setXYZ(0,...t.toArray()).setXYZ(1,...p.toArray());
      lineErr.geometry.attributes.position.needsUpdate=true;
      lineErr.frustumCulled=false;
    });
    tracks[2].geometry.setDrawRange(0,index+1);tracks[3].geometry.setDrawRange(0,index+1);
    tracks[4].geometry.setDrawRange(0,index+1);render();
  }
  controls.addEventListener('change',()=>{for(const h of hand)h.ring.quaternion.copy(camera.quaternion);render();});
  const ro=new ResizeObserver(resize);ro.observe(panel);
  cam('iso');resize();
  return {cam,draw,type:'3D',dispose(){ro.disconnect();controls.dispose();
    scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});renderer.dispose();}};
}

// Orthographic projections retain the measured MuJoCo poses on devices without WebGL2.
export function schematic(panel,meta) {
  const canvas=document.createElement('canvas');
  panel.replaceChildren(canvas);
  const g=canvas.getContext('2d');
  let which='iso',last,k=0;
  const idx=s=>meta.bodies.indexOf(s);
  function draw(frames,index){
    last=frames;k=index;
    const f=frames[index],W=panel.clientWidth,H=panel.clientHeight;
    const px=Math.min(2,devicePixelRatio);
    canvas.width=W*px;canvas.height=H*px;g.scale(px,px);
    const s=Math.min(W/1.98,(H-65)/1.8);
    function P([x,y,z]){
      if(which==='top')return [W*.5+(x-.45)*s,H*.5-y*s];
      const iso=which==='iso';
      return [W*.5+((x-.45)*(iso?.88:1)+(iso?.42:0)*y)*s,H*.5-(z-.83+(iso?.14:0)*y)*s];
    }
    function segment(a,b,color,w){g.beginPath();g.moveTo(...P(a));g.lineTo(...P(b));g.strokeStyle=color;g.lineWidth=w;g.lineCap='round';g.stroke();}
    function circle(a,r,c,outline=false){g.beginPath();g.arc(...P(a),r,0,Math.PI*2);g.fillStyle=g.strokeStyle=c;g.lineWidth=2;if(outline)g.stroke();else g.fill()}
    const position=n=>f.pos.subarray(3*idx(n),3*idx(n)+3);
    const [x,y]=f.q;
    const main=dark()?'#d9e6f3':'#41617d';
    segment([x-.23,y,.14],[x+.23,y,.14],main,s*.19);
    for(const side of ['l','r']){
      const names=['body_link1','body_link2','body_link3','body_link5','arm_base_link',...[1,2,4,6,7].map(i=>'arm_'+side+'_link'+i)];
      names.slice(1).forEach((n,i)=>{segment(position(names[i]),position(n),main,s*(i<4?.083:.046));circle(position(n),s*.03,'#7995b1');});
      circle(position('head_link3'),s*.095,main);
      const at=side==='l'?0:3;
      segment(position(names.at(-1)),f.tcp.subarray(at),main,s*.025);
      circle(f.tcp.subarray(at),s*.025,'#047df9');circle(f.goal.subarray(at),s*.043,'#fa8e23',true);
    }
    segment(f.goal,f.goal.subarray(3),'#fa8e23',2);circle([...f.com,.01],s*.02,'#009e89');
  }
  const ro=new ResizeObserver(()=>{if(last)draw(last,k);});ro.observe(panel);
  return {type:'投影',cam(c){which=c;if(last)draw(last,k);},draw,dispose:()=>ro.disconnect()};
}
