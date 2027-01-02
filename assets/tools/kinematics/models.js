import * as T from 'three';
import { ARM, QUAD, FEET, footPath, transform } from './model.js';

const X = new T.Vector3(1,0,0), Y = new T.Vector3(0,1,0), Z = new T.Vector3(0,0,1);
const ivory = 0xe5edf5, steel = 0x7a90a9;
const aqua = 0x2bd4c8, amber = 0xffa545;
const AXES = [0xf45e6a, 0x2dd5a6, 0x589bff];

// Each GLB retains the MJCF body hierarchy and fixed rotations. A slider
// supplies only the variable part of each joint's local transformation.
function joint(root, name, axis) {
  const body = root.getObjectByName(name);
  const rest = body.quaternion.clone(), rotation = new T.Quaternion();
  return angle => body.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axis,angle));
}

export async function loadBody(parent, name) {
  const { GLTFLoader } = await import('../../vendor/three/loaders/GLTFLoader.js');
  const walking = name === 'gait';
  const url = new URL(walking ? 'robots/go2.glb' : 'robots/ur5e.glb', import.meta.url);
  url.search = new URL(import.meta.url).search;
  const {scene: body} = await new GLTFLoader().loadAsync(url.href);
  body.rotation.x = Math.PI / 2; // glTF Y up → the lab's Z up
  body.scale.setScalar(100); // metres → centimetres
  let pose;
  if (walking) {
    body.position.z = QUAD.hip;
    const legs = FEET.map(({key}) => [
      joint(body,key+'_hip',X), joint(body,key+'_thigh',Y), joint(body,key+'_calf',Y)
    ]);
    pose = state => legs.forEach((leg,i) => leg.forEach((set,j) => set(state.legs[i].angles[j])));
  } else {
    const joints = [
      joint(body,'shoulder_link',Z), joint(body,'upper_arm_link',Y), joint(body,'forearm_link',Y),
      joint(body,'wrist_1_link',Y), joint(body,'wrist_2_link',Z), joint(body,'wrist_3_link',Y),
    ];
    pose = state => joints.forEach((set,i) => set(state.angles[i]));
  }
  parent.add(body);
  return pose;
}

// Keep all controls and trajectories usable offline if the requested GLB
// wasn't cached. This draws the actual solved joints without mesh assets.
function linkage(parent, kit, name) {
  if (name !== 'gait') {
    const line = kit.line(parent,8,0x65bdf6);
    return state => line([[0,0,0],...state.chain]);
  }
  const spine = kit.line(parent,2,steel);
  spine([[-QUAD.hipX,0,QUAD.hip],[QUAD.hipX,0,QUAD.hip]]);
  const legs = FEET.map(f => kit.line(parent,4,f.offset ? amber : aqua));
  return state => state.legs.forEach((l,i) => legs[i]([[l.hip[0],0,QUAD.hip],l.hip,l.knee,l.foot]));
}

function group(parent, position) {
  const child = new T.Group();
  if (position) child.position.fromArray(position);
  parent.add(child);
  return child;
}

function craft() {
  const geometry = new Map(), materials = new Map();
  function material(color, unlit, opacity) {
    const key = [color, unlit, opacity].join();
    if (!materials.has(key)) {
      const params = { color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 };
      const mat = unlit ? new T.MeshBasicMaterial(params)
        : new T.MeshStandardMaterial({ ...params, metalness: .26, roughness: .39 });
      materials.set(key, mat);
    }
    return materials.get(key);
  }

  function mesh(parent, key, build, color, xyz, unlit = false, opacity = 1) {
    if (!geometry.has(key)) geometry.set(key, build());
    const part = new T.Mesh(geometry.get(key), material(color, unlit, opacity));
    part.position.fromArray(xyz);
    parent.add(part);
    return part;
  }

  function disk(parent, xyz, r, h, color, top = r, unlit = false, opacity = 1) {
    const key = 'c' + [r,h,top].join();
    return mesh(parent, key, () => new T.CylinderGeometry(top, r, h, 42).rotateX(Math.PI / 2),
                color, xyz, unlit, opacity);
  }

  function ball(parent, r, color, unlit = false) {
    return mesh(parent, 's'+r, () => new T.SphereGeometry(r, 28, 20), color, [0,0,0], unlit);
  }

  function ring(parent, radius, thick, color) {
    return mesh(parent, 'r' + [radius, thick].join(), () => new T.TorusGeometry(radius, thick, 6, 60),
                color, [0,0,0], true);
  }

  function line(parent, count, color, dashed = false, opacity = 1, overlay = false) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(3*count), 3));
    const config = { color, transparent: opacity < 1, opacity, depthWrite: false };
    const mat = dashed ? new T.LineDashedMaterial({ ...config, dashSize: 1.45, gapSize: .85 })
                       : new T.LineBasicMaterial(config);
    const wire = new T.Line(geo, mat);
    wire.frustumCulled = false;
    if (overlay) {
      mat.depthTest = false;
      wire.renderOrder = 1;
    }
    parent.add(wire);
    return points => {
      for (let i = 0; i < count; i++) geo.attributes.position.setXYZ(i, ...points[i]);
      geo.attributes.position.needsUpdate = true;
      if (dashed) wire.computeLineDistances();
    };
  }

  const texture = document.createElement('canvas');
  texture.width = texture.height = 128;
  const brush = texture.getContext('2d');
  const shade = brush.createRadialGradient(64,64,0,64,64,64);
  shade.addColorStop(0, '#061124aa');
  shade.addColorStop(.4, '#0611245e');
  shade.addColorStop(1, '#06112400');
  brush.fillStyle = shade;
  brush.fillRect(0,0,128,128);
  const shadowMap = new T.CanvasTexture(texture);
  function shadow(parent, w, h) {
    const blob = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({
      map: shadowMap, transparent: true, depthWrite: false, opacity: .74,
    }));
    blob.position.z = .04;
    parent.add(blob);
    return blob;
  }

  return { disk, ball, ring, line, shadow };
}

function armModel(parent, kit) {
  const {ball,ring,line,shadow} = kit;
  shadow(parent, 66, 52);

  const end = ball(parent, 1.8, aqua, true);
  const target = ball(parent, 1.2, amber, true);
  const ground = ring(parent, 3.1, .13, amber);
  const height = line(parent, 2, amber, true, .88);
  const error = line(parent, 2, 0xff7b71, true, 1, true);
  // An unreachable target and the flange may overlap the wrist in projection.
  // Keep the residual visible even then, without making the arm transparent.
  for (const marker of [end,target]) {
    marker.material = marker.material.clone();
    marker.material.depthTest = marker.material.depthWrite = false;
    marker.renderOrder = 2;
  }
  const perimeter = ring(parent, Math.hypot(ARM.upper + ARM.lower + ARM.wristLength, ARM.liftY + ARM.elbowY + ARM.wristY), .07, 0x6585b6);
  const route = group(parent);
  const path = line(route, 3, amber, true);
  const tracking = group(route);
  const trail = line(tracking, 101, aqua);
  const markers = [aqua,amber,aqua].map(color => ball(route,1.25,color,true));
  perimeter.position.z = .1;
  perimeter.material = perimeter.material.clone();
  perimeter.material.transparent = true;
  perimeter.material.opacity = .48;

  return (values, state) => {
    perimeter.visible = !state.points;
    end.position.fromArray(state.tip);
    end.visible = !state.reachable || !!state.trail;
    target.position.fromArray(state.target);
    target.visible = !state.reachable || !state.points || !!state.trail;
    tracking.visible = !!state.trail;
    if (state.trail) trail(state.trail);
    route.visible = !!state.points;
    if (state.points) {
      path(state.points);
      markers.forEach((marker,i) => marker.position.fromArray(state.points[i]));
    }
    ground.position.set(state.target[0], state.target[1], .22);
    height([ground.position.toArray(), state.target]);
    error([state.target, state.tip]);
  };
}

function quadModel(parent, kit) {
  const {disk,ring,line,shadow} = kit;
  shadow(parent, 90, 48);
  const supports = FEET.map(({x,y,offset}) => {
    const color = offset ? amber : aqua;
    const pad = disk(parent, [x,y,.15], 4.6,.12,color,4.6,true,.28);
    const edge = ring(parent,4.5,.14,color);
    const blob = shadow(parent,14,12);
    const path = line(parent, 81, color, false, .78);
    return {pad,edge,blob,path};
  });
  const area = new T.BufferGeometry();
  area.setAttribute('position',new T.BufferAttribute(new Float32Array(12),3));
  area.setIndex([0,1,2,2,3,0]);
  const polygon = new T.Mesh(area,new T.MeshBasicMaterial({
    color:aqua, side:T.DoubleSide, transparent:true, opacity:.18, depthWrite:false,
  }));
  polygon.frustumCulled = false;
  parent.add(polygon);
  const boundary = group(parent);
  const outline = line(boundary,5,aqua);
  let curve = '';
  return (values, state) => {
    const pts = state.support;
    polygon.visible = pts.length === 4;
    boundary.visible = pts.length > 0;
    if (boundary.visible) outline(Array.from({length:5},(_,i) => pts[i % pts.length]));
    if (polygon.visible) {
      pts.forEach((p,i) => area.attributes.position.setXYZ(i,...p));
      area.attributes.position.needsUpdate = true;
    }
    const pathKey = [values.stride, values.duty, values.height].join();
    state.legs.forEach((l, i) => {
      const {pad,edge,blob,path} = supports[i];

      const [x,y,z] = l.foot;
      pad.visible = edge.visible = l.contact;
      pad.position.set(x,y,.15);
      edge.position.set(x,y,.27);
      blob.position.set(x,y,.1);
      blob.material.opacity = .83 / (1 + (z - QUAD.sole) * .16);
      if (curve !== pathKey) {
        path(Array.from({length:81}, (_, k) => {
          const p = footPath(k/80, values.duty / 100, values.stride, values.height);
          return [l.hip[0]+p.dx,l.hip[1],p.dz+.35];
        }));
      }
    });
    curve = pathKey;
  };
}

function frameModel(parent, kit) {
  const { ball, disk, line, ring } = kit;
  const fixed = group(parent), pool = new Map();
  function axes(node, length, radius, origin) {
    ball(node, 1.75, origin);
    if (node===fixed) {
      const plate = disk(node,[0,0,0],length*.58,.09,origin,length*.58,true,.12);
      plate.renderOrder = -1;
      ring(node, length*.58, .11, origin);
    }
    AXES.forEach((color, i) => {
      const axis = group(node);
      axis.quaternion.setFromUnitVectors(Z, [X, new T.Vector3(0,1,0), Z][i]);
      disk(axis,[0,0,(length-4)/2],radius,length-4,color,radius,true);
      disk(axis,[0,0,length-2],1.42,4,color,0,true);
    });
  }
  axes(fixed, 26, .43, steel);
  const point = ball(parent,1.5,amber,true);
  const segment = line(parent,2,amber);
  const reading = line(parent,2,amber,true,.8);
  const split = line(parent,4,0x9eabcc,true,.9);
  const matrix = new T.Matrix4();
  return (_, state) => {
    const {source,target,edit,nodes,local:p,world} = state;
    for (const entry of pool.values()) entry.wrapper.visible=false;
    nodes.slice(1).forEach(({id,parent:key,t,R})=>{
      if (!pool.has(id)) {
        const wrapper=group(parent),body=group(wrapper);
        body.name='frame-'+id;
        axes(body,21,.62,ivory);
        pool.set(id,{wrapper,body,edge:line(wrapper,2,0x9ab4ce,true)});
      }
      const {wrapper,body,edge}=pool.get(id);
      wrapper.visible=true;
      body.position.fromArray(t);
      body.scale.setScalar(edit.id===id ? 1 : .68);
      body.quaternion.setFromRotationMatrix(matrix.set(...R[0],0,...R[1],0,...R[2],0,0,0,0,1));
      edge([nodes.find(n=>n.id===key).t,t]);
    });
    point.position.fromArray(world);
    segment([source.t,world]);
    reading([target.t,world]);
    const step = (x,y,z)=>transform(source.R,source.t,[x,y,z]);
    split([source.t,step(p[0],0,0),step(p[0],p[1],0),world]);
  };
}

export function createStage(scene) {
  const kit = craft();
  const groups = {};
  const builders = { arm: armModel, gait: quadModel, frames: frameModel };

  const fill = new T.HemisphereLight(0xf3f8ff, 0x7e8faf, 1.46);
  const key = new T.DirectionalLight(0xfff9eb, 2.32);
  key.position.set(2,-4,6);
  const rim = new T.DirectionalLight(0x9dc5ff, 2.4);
  rim.position.set(-3,4,3);
  const bounce = new T.DirectionalLight(0xb0eafa, .85);
  bounce.position.set(4,1,0);
  scene.add(fill, key, rim, bounce);
  const grid = new T.GridHelper(300, 30, 0x7493ab, 0x7493ab);
  grid.rotation.x = Math.PI/2;
  grid.material.transparent = true;
  grid.material.opacity = .19;
  grid.material.depthWrite = false;
  grid.renderOrder = -5;
  scene.add(grid);
  // The arm and trajectory tabs share a single UR5e, including in-flight
  // downloads. A late response only updates its own hidden group.
  return function update(name, values, state, travel, retry = false) {
    const id = name === 'trajectory' ? 'arm' : name;
    if (!groups[id]) {
      const node = group(scene);
      groups[id] = { node, overlay: builders[id](node,kit) };
    }
    for (const key in groups) groups[key].node.visible = key === id;
    const active = groups[id];
    if (id !== 'frames' && (!active.ready || retry)) {
      active.ready = loadBody(active.node,id).then(pose => {
        if (active.wire) active.wire.visible = false;
        active.pose = pose;
        return true;
      }).catch(err => {
        console.warn('模型未能载入，改用关节连线',err);
        if (!active.wire) {
          active.wire = group(active.node);
          active.pose = linkage(active.wire,kit,id);
        }
        return false;
      });
    }
    active.pose?.(state);
    active.overlay(values,state);
    grid.position.x = -travel % 10;
    grid.position.z = name === 'frames' ? -.3 : 0;
    return active.ready;
  };
}
