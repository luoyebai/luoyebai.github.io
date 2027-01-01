import * as T from 'three';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { TRACKS, GATES, RADIUS, heading } from './course.mjs';

const tau = 2*Math.PI;
const v = (x,y,z) => new T.Vector3(x,y,z);
const path = new URL('../kinematics/robots/go2.glb',import.meta.url);
path.search = new URL(import.meta.url).search;

function texture(size,draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'),size);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
function add(parent,geo,material,x=0,y=0,z=0) {
  const object = new T.Mesh(geo,material);
  parent.add(object);
  object.position.set(x,y,z);
  return object;
}
function plain(color,opts={}) {
  return new T.MeshBasicMaterial({color,...opts});
}
function fade(color,opacity) {
  return plain(color,{transparent:true,opacity,depthWrite:false});
}
function free(group) {
  const resources = new Set();
  group.traverse(o=>{
    if (o.isInstancedMesh) resources.add(o);
    if (o.geometry) resources.add(o.geometry);
    for (const mat of [].concat(o.material||[])) {
      resources.add(mat);
      if (mat.map) resources.add(mat.map);
    }
  });
  group.removeFromParent();
  resources.forEach(r=>r.dispose());
}

// Packed into a single ground texture, so lane marks cost no extra draws.
// Map coordinates are metres, centred on (3, 1), Z up.
function pavement(track) {
  return texture(2048,(ctx,size)=>{
    ctx.scale(size/20,-size/20);
    ctx.translate(7,-11);
    const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
    rect('#527ea4',-7,-9,20,20);
    rect('#85a9c7',-5.6,-6.6,17.2,15.2);
    ctx.strokeStyle='#bad5e9';ctx.lineWidth=.044;ctx.strokeRect(-5.55,-6.55,17.1,15.1);
    for (let i=-9;i<13;i++) {
      rect('#bed6f040',i,-9,.012,20);
      rect('#bed6f040',-7,i,20,.012);
    }
    const path=pts=>{
      ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    };
    function route(pts,width,color) {
      path(pts);
      ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=width;
      ctx.strokeStyle=color;ctx.stroke();
    }
    if (!track.width) {
      const points=[[-1.5,0],...GATES];
      route(points,2.00,'#d3e7f7');
      route(points,1.94,'#6589b5');
      route(points,1.83,'#426c98');
      route(points,1.78,'#345e8a');
      ctx.setLineDash([.16,.15]);
      route(points,.018,'#cee6ff');
      ctx.setLineDash([]);
      points.slice(1).forEach(([x,y],i)=>{
        const [px,py] = points[i];
        ctx.save();
        ctx.translate((x+px)/2,(y+py)/2);
        ctx.rotate(Math.atan2(y-py,x-px));
        for(const dx of [-.07,.07]) route([[dx-.08,.13],[dx,0],[dx-.08,-.13]],.044,'#d5eeff');
        ctx.restore();
      });
    } else {
      rect('#315581',-6,-1.45,18,2.90);
      for(const y of [-1.45,1.45]) rect('#def1fc',-6,y-.018,18,.036);
      for(let i=-15;i<30;i++) for(const y of [-.72,.72]) rect('#91b6d8',i*.4,y,.17,.022);
      rect('#3cb6a7',track.edge-track.cue,-1.43,track.cue-track.takeover,2.86);
      for(const x of [track.edge-.09,track.edge+track.width]) {
        rect('#ffc064',x,-9,.09,20);
        for(let i=-36;i<44;i++) rect('#253657',x,i*.25,.09,.10);
      }
      const end = track.edge+track.width+.65;
      for(let i=0;i<2;i++) for(let j=-11;j<11;j++) {
        rect((i+j)%2 ? '#d2f2ff':'#213e5f',end+i*.09,j*.09,.09,.09);
      }
    }
    rect('#f2f9ff',-.48,-.67,.035,1.34);
    for(let i=-9;i<=9;i++) rect('#a4cce9',-.55,.07*i,.04,.018);
  });
}
function field(track,poster) {
  const group = new T.Group();
  const map = pavement(track);
  const floor = new T.MeshLambertMaterial({map});
  const slab = (x0,x1) => {
    const plane = new T.PlaneGeometry(x1-x0,20);
    const uv = plane.attributes.uv;
    for(let i=0;i<uv.count;i++) uv.setX(i,(x0+7+uv.getX(i)*(x1-x0))/20);
    add(group,plane,floor,(x0+x1)/2,1,0).receiveShadow = true;
  };
  if (track.width) {
    const a=track.edge, b=a+track.width;
    slab(-7,a);
    slab(b,13);
    for(const x of [a,b]) {
      const wall = new T.PlaneGeometry(1,20).rotateY(Math.PI/2);
      add(group,wall,plain(0x162b4b,{side:T.DoubleSide}),x,1,-.5);
      add(group,new T.BoxGeometry(.01,20,.026),plain(0xffac43),x,1,-.05);
    }
    add(group,new T.PlaneGeometry(20,20),plain(0x15243e),3,1,-1);
  } else slab(-7,13);
  const gates = track.width ? [] : GATES.map(([x,y],i)=>{
    const [px,py] = GATES[i-1] || [0,0];
    const angle = Math.atan2(y-py,x-px);
    const portal = new T.Group();
    group.add(portal);
    portal.position.set(x,y,.012);
    portal.rotation.z = angle+Math.PI/2;
    const glow = fade(0xffffff,.25);
    const lit = plain(0xffffff);
    const hoop = new T.Group();
    portal.add(hoop);
    const arc=(r,w,mat)=>add(hoop,new T.TorusGeometry(r,w,8,56,Math.PI).rotateX(Math.PI/2),mat);
    arc(RADIUS,.034,lit);
    arc(RADIUS,.065,glow);
    arc(RADIUS+.092,.007,lit);
    const base = add(portal,new T.RingGeometry(RADIUS-.045,RADIUS,64),lit);
    add(portal,new T.CircleGeometry(RADIUS,64),glow,0,0,-.004);
    const flag = texture(128,(ctx,s)=>{
      ctx.fillStyle='#142d49';
      ctx.strokeStyle='#fff';ctx.lineWidth=6;
      ctx.beginPath();ctx.arc(s/2,s/2,s/2-6,0,tau);ctx.fill();ctx.stroke();
      ctx.fillStyle='white';ctx.font='bold 74px sans-serif';ctx.textAlign='center';
      ctx.fillText(i+1,64,91);
    });
    const label = new T.Sprite(new T.SpriteMaterial({map:flag,depthWrite:false}));
    label.position.z=.925;label.visible=!poster;hoop.add(label);
    return count=>{
      const active = count===i, done = count>i;
      lit.color.setHex(done?0x73f9c3:active?0xffbd4a:0xa8eaff);
      glow.color.copy(lit.color);
      glow.opacity=active ? .31 : .13;
      label.scale.setScalar(active ? .31 : .25);
      hoop.visible = !done;
      base.position.z=active ? .006 : 0;
    };
  });
  return {group,gates};
}

function skyline(scene) {
  // Quiet waterfront and an open training deck. The distant shapes and
  // perimeter stripe are scenery outside the playable bounds.
  const sky = new T.Mesh(new T.SphereGeometry(64,40,24),new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false,
    vertexShader:`varying float h;
    void main(){h=position.z/64.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying float h;
    void main(){
      vec3 c=mix(vec3(.83,.94,1.),vec3(.15,.52,.99),smoothstep(-.04,.28,h));
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  }));
  sky.rotation.set(0,0,0);
  scene.add(sky);
  scene.fog = new T.FogExp2(0xc6e4fd,.048);
  const boxes = [];
  for(let i=0;i<52;i++){
    const a = i*tau/52, dist=23+4*Math.sin(i*4.1), h=1.1+.84*Math.sin(i*2.3)+1.8*(i%5===0);
    const x=3+dist*Math.cos(a), y=1+dist*Math.sin(a);
    boxes.push([x,y,h*.5-1,2.45,2.18,h+1,i%3?0x90b4d8:0xe0edff]);
    if (i%3===0) boxes.push([x,y,h-.36,1.64,1.6,.28,0x91b6d5]);
  }

  for(const [x,y,dx,dy] of [[-6.45,1,.18,19],[12.45,1,.18,19],[3,-8,19,.18],[3,10,19,.18]]) {
    boxes.push([x,y,.09,dx,dy,.18,0xe1edff],[x,y,.20,dx,dy,.04,0x68e9ed]);
  }
  const town = new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial(),boxes.length);
  const mat = new T.Matrix4();
  boxes.forEach(([x,y,z,dx,dy,dz,c],i)=>{
    town.setMatrixAt(i,mat.makeScale(dx,dy,dz).setPosition(x,y,z));
    town.setColorAt(i,new T.Color(c));
  });
  scene.add(town);
  add(scene,new T.PlaneGeometry(90,90),plain(0x77b1d1),3,1,-1.2);
}
function lightRig(scene,renderer,poster) {
  const sun = new T.DirectionalLight(0xfff7ea,2.45);
  const rim = new T.DirectionalLight(0xb9dfff,3.18);
  const fill = new T.HemisphereLight(0xffffff,0x91afcf,1.17);
  rim.position.set(-2,4,2);
  sun.castShadow = true;
  const shadow = sun.shadow;
  shadow.mapSize.setScalar(poster ? 1024 : 512);
  Object.assign(shadow.camera,{near:.2,far:12,left:-.95,right:.95,top:.95,bottom:-.95});
  shadow.camera.updateProjectionMatrix();
  shadow.normalBias=.0015; shadow.bias=-.0003; shadow.radius=3;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  scene.add(fill,rim,sun,sun.target);
  return sun;
}
function dog(scene,body) {
  const root = new T.Group();
  scene.add(root);
  // Menagerie GLB is in metres with the same local axes as the policy MJCF.
  body.rotation.x=Math.PI/2;
  body.traverse(el=>{if (el.isMesh) el.castShadow=true;});
  root.add(body);
  const gradient = texture(128,ctx=>{
    const g=ctx.createRadialGradient(64,64,0,64,64,64);
    g.addColorStop(0,'#071627cc');g.addColorStop(.5,'#07162763');g.addColorStop(1,'#07162700');
    ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  });
  const shade = (w,h) => add(scene,new T.PlaneGeometry(w,h),plain(0xffffff,{map:gradient,transparent:true,depthWrite:false}));
  const torso = shade(.97,.56);
  const rotation = new T.Quaternion(), footPos=new T.Vector3();
  const legs = ['FL','FR','RL','RR'].map(key=>{
    const joints = ['hip','thigh','calf'].map((name,j)=>{
      const part=body.getObjectByName(key+'_'+name), rest=part.quaternion.clone();
      const axis = j===0 ? v(1,0,0) : v(0,1,0);
      return value=>part.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axis,value));
    });
    return {joints,foot:body.getObjectByName(key+'_contact'),shadow:shade(.15,.12)};
  });
  return (q,angle,track)=>{
    const surface = x=> !track.width || x<=track.edge || x>=track.edge+track.width;
    root.position.fromArray(q);
    root.quaternion.set(q[4],q[5],q[6],q[3]);
    torso.position.set(q[0],q[1],.003);
    torso.rotation.z = angle;
    torso.material.opacity = surface(q[0]) ? Math.min(.57,Math.max(0,.89-1.36*q[2])) : 0;
    legs.forEach(({joints,foot,shadow},i)=>{
      joints.forEach((set,j)=>set(q[7+i*3+j]));
      foot.getWorldPosition(footPos);
      shadow.position.set(footPos.x,footPos.y,.004);
      shadow.material.opacity = surface(footPos.x) ? Math.max(0,.98-6*footPos.z) : 0;
    });
  };
}

export async function createArena(element,onLoss,poster=false) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:poster});
  if (!gl) return overheadMap(element,canvas);
  const scene = new T.Scene();
  const renderer = new T.WebGLRenderer({canvas,context:gl,antialias:true});
  const camera = new T.PerspectiveCamera(42,1,.025,100);
  camera.up.set(0,0,1);
  const sun = lightRig(scene,renderer,poster);
  skyline(scene);
  let setPose;
  try {
    const body = await new GLTFLoader().loadAsync(path.href);
    setPose = dog(scene,body.scene);
  } catch(error) {
    free(scene);sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();
    throw error;
  }
  let track, terrain, count, width, height, smoothYaw, lastTime;
  let closed = false;
  canvas.addEventListener('webglcontextlost',()=>{ if (!closed) onLoss?.(); });
  element.append(canvas);
  function draw(s,view) {
    const w=element.clientWidth,h=element.clientHeight;
    if (!w || !h || closed) return;
    if (w!==width || h!==height) {
      width=w; height=h;
      const pixelRatio = poster ? 1 : Math.min(devicePixelRatio,1.6,Math.sqrt(1450000/(w*h)));
      renderer.setSize(Math.round(w*pixelRatio),Math.round(h*pixelRatio),false);
      camera.aspect=w/h;
    }
    const q=s.pos, x=q[0],y=q[1],a=heading(q);
    const dt=s.time-lastTime;
    if (smoothYaw==null || dt<0 || dt>.25) smoothYaw=a;
    else {
      const turn=a-smoothYaw;
      smoothYaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*(1-Math.exp(-dt/.066));
    }
    lastTime=s.time;
    const ca=Math.cos(smoothYaw),sa=Math.sin(smoothYaw);
    if (track!==TRACKS[s.id]) {
      track=TRACKS[s.id];count=-1;
      if (terrain) free(terrain.group);
      terrain=field(track,poster);scene.add(terrain.group);
    }
    if (count!==s.gates) {
      count=s.gates;
      terrain.gates.forEach(set=>set(count));
    }
    setPose(q,a,track);
    sun.target.position.set(x,y,.15);
    sun.position.set(x+2,y-3,4.8);
    const narrow = Math.min(1,Math.max(0,(1.42-camera.aspect)/.80));
    camera.fov = 39+narrow*14;
    camera.up.set(0,0,1);
    if (view==='poster') {
      camera.fov=track.width ? 31 : 43;
      if (track.width) {
        camera.position.set(x+.81,y-1.25,.58);
        camera.lookAt(x+.03,y,.233);
      } else {
        camera.position.set(x-.8,y-1.17,.43);
        camera.lookAt(x+.31,y,.288);
      }

    } else if (view==='top') {
      const distance=track.width ? 3.6 : 7.5;
      camera.position.set(x,y,distance+narrow*.65);
      camera.up.set(...(track.width?[0,1,0]:[ca,sa,0]));
      camera.lookAt(x,y,0);
    } else if (track.width) {
      camera.position.set(x+.19,y-1.72-narrow*.36,.79);
      camera.lookAt(x+.20-narrow*.12,y,.25+Math.max(0,q[2]-.4)*.36);
    } else {
      camera.fov=48+narrow*9;
      const back = 1.95+narrow*.18;
      camera.position.set(x-back*ca,y-back*sa,1.35);
      camera.lookAt(x+.75*ca,y+.75*sa,.21);
    }
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  return { draw,canvas,dispose() {
    closed = true;
    free(scene);sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }};
}

// Fallback for a browser with WebGL disabled. Physics and policy inference
// are identical. The HUD identifies this as a flat view.
function overheadMap(element,canvas) {
  const ctx=canvas.getContext('2d');
  element.append(canvas);
  function draw(s) {
    const w=element.clientWidth,h=element.clientHeight, dpr=Math.min(2,devicePixelRatio);
    if (!w || !h) return;
    if (canvas.width!==Math.round(w*dpr) || canvas.height!==Math.round(h*dpr)) {
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#456f99';ctx.fillRect(0,0,w,h);
    const q=s.pos,track=TRACKS[s.id];
    const rect=(color,x,y,dx,dy)=>{ctx.fillStyle=color;ctx.fillRect(x,y,dx,dy);};
    ctx.translate(w*.5,h*.59);
    if (!track.width) {
      const k=Math.min(w/5.1,h/4.75);
      ctx.scale(k,-k);
      ctx.rotate(Math.PI/2-heading(q));
      ctx.translate(-q[0],-q[1]);
      for(let i=-10;i<15;i++){
        rect('#def0ff29',i,-10,.012,25);
        rect('#def0ff29',-10,i,25,.012);
      }
      for(const [i,[x,y]] of GATES.entries()) {
        ctx.strokeStyle=i===s.gates?'#ffc45d':i>s.gates?'#aadfff':'#63e3bb';
        ctx.beginPath();ctx.arc(x,y,RADIUS,0,tau);ctx.lineWidth=.057;ctx.stroke();
      }
      ctx.translate(q[0],q[1]);
      ctx.rotate(heading(q));
      for(const dx of [-.21,.12]) for(const dy of [-.19,.10]) rect('#203448',dx,dy,.1,.1);
      rect('white',-.25,-.1,.49,.2);rect('#1d3042',.23,-.08,.07,.16);
    } else {
      const k=Math.min(w/2.6,h/1.7);
      ctx.scale(k,-k);ctx.translate(-q[0]-.16,-.18);
      rect('#21354f',-1,-2,12,2);
      rect('#0e1d33',track.edge,-1,track.width,1);
      rect('#56edc6',track.edge-track.cue,-.02,track.cue-track.takeover,.02);
      ctx.translate(q[0],q[2]);
      ctx.rotate(Math.asin(Math.min(1,Math.max(-1,2*(q[4]*q[6]-q[3]*q[5])))));
      rect('white',-.24,-.06,.5,.12);rect('#1d3042',.24,-.05,.07,.1);
      for(const i of [1,3,0,2]) {
        const a=q[8+i*3],b=a+q[9+i*3],x=i<2?.193:-.193;
        const dx=x-.213*Math.sin(a), dz=-.213*Math.cos(a);
        ctx.strokeStyle=i%2?'#0c2134':'#acc3d8';
        ctx.lineWidth=.035;ctx.lineCap='round';ctx.beginPath();
        ctx.moveTo(x,0);ctx.lineTo(dx,dz);ctx.lineTo(dx-.213*Math.sin(b),dz-.213*Math.cos(b));ctx.stroke();
      }
    }
  }
  return {draw,canvas,flat:true,dispose:()=>canvas.remove()};
}
