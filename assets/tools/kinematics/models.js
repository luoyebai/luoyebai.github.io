import * as T from 'three';
import { ARM, QUAD, FEET, footPath } from './model.js';

const X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1);
const ivory = 0xe5edf5, steel = 0x7a90a9, dark = 0x26344a, ink = 0x101926;
const blue = 0x4580f4, aqua = 0x2bd4c8, amber = 0xffa545;
const AXES = [0xf45e6a, 0x2dd5a6, 0x589bff];

// Bevelled shells with normals from the rounded edge profile. A closed mesh
// stays smooth even where a BoxGeometry splits normals across its six faces.
function shell(w, d, h, r) {
  const geo = new T.BoxGeometry(w, d, h, 6, 6, 6);
  const { position, normal } = geo.attributes;
  const corner = new T.Vector3(w/2 - r, d/2 - r, h/2 - r);
  const min = corner.clone().negate();
  const p = new T.Vector3(), center = new T.Vector3(), n = new T.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    center.copy(p).clamp(min, corner);
    n.subVectors(p, center).normalize();
    if (!n.lengthSq()) n.fromBufferAttribute(normal, i);
    p.copy(center).addScaledVector(n, r);
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geo;
}

function group(parent, position) {
  const child = new T.Group();
  if (position) child.position.fromArray(position);
  parent.add(child);
  return child;
}

function join(part, from, to) {
  const axis = new T.Vector3().fromArray(to).sub(new T.Vector3().fromArray(from));
  part.position.fromArray(from);
  part.quaternion.setFromUnitVectors(Z, axis.normalize());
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

  function box(parent, xyz, dims, color, radius = .6, unlit = false) {
    const r = Math.min(radius, Math.min(...dims) * .48);
    return mesh(parent, 'b' + [...dims, r].join(), () => shell(...dims, r), color, xyz, unlit);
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

  function line(parent, count, color, dashed = false, opacity = 1) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(3*count), 3));
    const config = { color, transparent: opacity < 1, opacity, depthWrite: false };
    const mat = dashed ? new T.LineDashedMaterial({ ...config, dashSize: 1.45, gapSize: .85 })
                       : new T.LineBasicMaterial(config);
    const wire = new T.Line(geo, mat);
    wire.frustumCulled = false;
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

  // Rotary drive, with a silver bezel, a colored encoder cover and a central bolt.
  function servo(parent, r, width, color, both = true) {
    const part = group(parent);
    disk(part, [0,0,0], r, width, dark);
    for (const sign of both ? [-1,1] : [1]) {
      const face = group(part, [0,0,sign*width/2]);
      if (sign < 0) face.rotation.x = Math.PI;
      disk(face, [0,0,0], r*.95, .54, steel);
      disk(face, [0,0,.31], r*.82, .38, ink);
      disk(face, [0,0,.6], r*.7, .28, color);
      disk(face, [0,0,.79], r*.28, .21, steel);
      disk(face, [0,0,.91], r*.13, .13, dark);
    }
    return part;
  }

  return { box, disk, ball, ring, line, shadow, servo };
}

function armModel(parent, kit) {
  const { box, disk, ball, ring, line, shadow, servo } = kit;
  shadow(parent, 59, 42);
  disk(parent, [0,0,1], 14, 2, dark, 13.4);
  disk(parent, [0,0,2.9], 12.4, 1.8, steel);
  disk(parent, [0,0,4.2], 10.1, .8, blue, 10.1, true);
  const turret = group(parent);
  disk(turret, [0,0,6.3], 10.4, 3.4, dark);
  disk(turret, [0,0,12], 10.1, 8, ivory, 7.8);
  box(turret, [0,0,25.8], [13,12,24], ivory, 2.8);
  box(turret, [0,-6.05,23.2], [5,.28,10], dark);
  box(turret, [0,-6.27,25.4], [2.4,.28,2.4], aqua, .22, true);
  const shoulder = servo(turret, 7.6, 15.2, blue);
  shoulder.position.z = ARM.shoulder;
  shoulder.rotation.x = Math.PI / 2;
  const elbow = servo(turret, 5.4, 13.6, blue);
  elbow.rotation.x = Math.PI / 2;
  const wrist = servo(turret, 3.7, 8, steel);
  wrist.rotation.x = Math.PI / 2;

  const upper = group(turret);
  box(upper, [0,2.6,16], [8.6,6.4,31], ivory, 2.3);
  box(upper, [0,-.68,16.8], [4,.35,15], steel);
  box(upper, [0,-.88,19], [1.8,.3,7], blue, .15);
  box(upper, [0,5.83,16.4], [3,.28,14], blue);

  const lower = group(turret);
  box(lower, [0,-2.8,12.5], [6.5,5.8,25], ivory, 2);
  box(lower, [0,-5.7,13.8], [3,.4,13.5], dark);
  box(lower, [0,-5.95,17.8], [1,.3,4], aqua, .15, true);
  box(lower, [0,.14,14], [3,.4,13], steel);
  const end = ball(parent, 1.8, aqua, true);
  const target = ball(parent, 1.2, amber, true);
  const ground = ring(parent, 3.1, .13, amber);
  const height = line(parent, 2, amber, true, .88);
  const error = line(parent, 2, 0xff7b71, true);
  const perimeter = ring(parent, 58, .065, 0x6585b6);
  const route = group(parent);
  const path = line(route, 3, amber);
  const markers = [aqua,amber,aqua].map(color => ball(route,1.25,color,true));
  perimeter.position.z = .1;
  perimeter.material = perimeter.material.clone();
  perimeter.material.transparent = true;
  perimeter.material.opacity = .48;

  return (values, state) => {
    turret.rotation.z = state.yaw;
    const [,q1,q2] = state.angles;
    elbow.position.set(ARM.upper * Math.cos(q1), 0, ARM.shoulder + ARM.upper * Math.sin(q1));
    wrist.position.set(elbow.position.x + ARM.lower * Math.cos(q1 + q2), 0,
                       elbow.position.z + ARM.lower * Math.sin(q1 + q2));
    upper.position.copy(shoulder.position);
    upper.rotation.y = Math.PI/2 - q1;
    lower.position.copy(elbow.position);
    lower.rotation.y = Math.PI/2 - q1 - q2;
    end.position.fromArray(state.tip);
    end.visible = !state.reachable;
    target.position.fromArray(state.target);
    target.visible = !state.reachable;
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
  const { box, disk, ball, ring, line, shadow, servo } = kit;
  shadow(parent, 95, 46);
  box(parent, [0,0,35.5], [52,18,12], dark, 3.8);
  box(parent, [-1,0,39], [49,19.4,10], ivory, 3.4);
  box(parent, [-1,0,43.8], [28,12,.68], steel, .32);
  box(parent, [26,0,38.7], [7.5,17,10], ink, 2);
  box(parent, [29.8,0,41.3], [.35,10,.9], aqua, .15, true);
  for (const side of [-1,1]) {
    box(parent, [0,9.72*side,38.3], [19,.45,3.3], dark);
    box(parent, [5,10*side,38.3], [6,.16,.85], blue, .07, true);
    const lens = disk(parent, [29.7,4.2*side,37.7], 1.75, .88, steel);
    lens.rotation.y = Math.PI/2;
    const eye = disk(parent, [30.2,4.2*side,37.7], 1.12, .36, ink);
    eye.rotation.y = Math.PI/2;
  }
  const supports = FEET.map(({x,y,offset}) => {
    const sign = Math.sign(y), color = offset ? amber : aqua;
    const hip = servo(parent, 5.3, 7.8, color, false);
    hip.rotation.x = -sign * Math.PI / 2;
    hip.position.set(x,y,QUAD.hip);
    const upper = group(parent);
    box(upper, [0,0,11], [6.5,5,21], ivory, 1.7);
    box(upper, [0,sign*2.5,11.4], [3,.46,10], dark);
    const knee = servo(parent, 3.8, 6, color, false);
    knee.rotation.x = -sign * Math.PI / 2;
    const lower = group(parent);
    disk(lower,[0,0,11.5], 2,23,steel,1.3);
    disk(lower,[0,0,17.8],1.71,7.3,dark,1.44);
    disk(lower,[0,0,20.7],1.58,1.1,color,1.5,true);
    const foot = ball(parent, QUAD.sole, dark);
    const pad = disk(parent, [x,y,.15], 4.6,.12,color,4.6,true,.28);
    const edge = ring(parent,4.5,.14,color);
    const blob = shadow(parent,14,12);
    const path = line(parent, 81, color, false, .78);
    return {upper,knee,lower,foot,pad,edge,blob,path};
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
      const {upper,knee,lower,foot,pad,edge,blob,path} = supports[i];
      join(upper, l.hip, l.knee);
      join(lower, l.knee, l.foot);
      knee.position.fromArray(l.knee);
      foot.position.fromArray(l.foot);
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
  const fixed = group(parent), mobile = group(parent);
  function axes(node, length, radius, origin) {
    ball(node, 1.75, origin);
    const plate = disk(node,[0,0,0],length*.58,.09,origin,length*.58,true,.12);
    plate.renderOrder = -1;
    ring(node, length*.58, .11, origin);
    AXES.forEach((color, i) => {
      const axis = group(node);
      axis.quaternion.setFromUnitVectors(Z, [X, new T.Vector3(0,1,0), Z][i]);
      disk(axis,[0,0,(length-4)/2],radius,length-4,color,radius,true);
      disk(axis,[0,0,length-2],1.42,4,color,0,true);
    });
  }
  axes(fixed, 26, .43, steel);
  axes(mobile, 21, .62, ivory);
  const point = ball(mobile,1.9,amber,true);
  const translation = line(parent,2,0x8b9fbe,true);
  const local = line(parent,2,amber);
  const world = line(parent,2,amber,true,.8);
  const split = line(mobile,4,0x9eabcc,true,.9);
  return (_, state) => {
    const { R, t, local: p } = state;
    mobile.position.fromArray(t);
    const matrix = new T.Matrix4().set(
      ...R[0],0, ...R[1],0, ...R[2],0, 0,0,0,1
    );
    mobile.quaternion.setFromRotationMatrix(matrix);
    point.position.fromArray(p);
    translation([[0,0,0],t]);
    local([t,state.world]);
    world([[0,0,0],state.world]);
    split([[0,0,0],[p[0],0,0],[p[0],p[1],0],p]);
  };
}

export function createStage(scene) {
  const kit = craft();
  const groups = {};
  const builders = { arm: armModel, trajectory: armModel, gait: quadModel, frames: frameModel };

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
  return function update(name, values, state, travel) {
    if (!groups[name]) {
      const node = group(scene);
      groups[name] = { node, update: builders[name](node, kit) };
    }
    for (const id in groups) groups[id].node.visible = id === name;
    groups[name].update(values, state);
    grid.position.x = -travel % 10;
    grid.position.z = name === 'frames' ? -.3 : 0;
  };
}
