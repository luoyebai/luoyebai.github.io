// World coordinates are shared with the accessible DOM labels. Three looks
// down -Z with Y pointing up, so only the input Y axis and pitch change sign.
import * as T from '../../vendor/three/three.module.min.js';

const TAU = Math.PI * 2;
const xyz = p => [p.x, -p.y, p.z];
const rgb = (value, alpha) => [...value.map(n => n / 255), alpha];

function geometry(attributes) {
  const result = new T.BufferGeometry();
  for (const [key, [array, width]] of Object.entries(attributes)) {
    result.setAttribute(key, new T.Float32BufferAttribute(array, width));
  }
  return result;
}

function replace(mesh, next) {
  mesh.geometry.dispose();
  mesh.geometry = next;
}

// The fragments receive sRGB values from the site palette. The same shader
// draws distant stars, atmospheric glows and luminous knots on the ellipses.
function dust(uniforms) {
  const material = new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:`
      uniform float lens;
      attribute float diameter;
      attribute vec4 tint;
      varying vec4 ink;
      void main(){
        vec4 p = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(diameter * lens / -p.z, 1.5, 768.);
        ink = tint;
      }`,
    fragmentShader:`
      varying vec4 ink;
      void main(){
        float r = length(gl_PointCoord - .5) * 2.;
        float weight = 1. - smoothstep(.0, 1., r);
        gl_FragColor = vec4(ink.rgb, ink.a * weight * weight);
      }`,
  });
  return new T.Points(new T.BufferGeometry(), material);
}

function atmosphere(s, field, orbits) {
  const positions = [], colors = [], sizes = [], path = [], pathColor = [];
  const point = (p, color, alpha, size) => {
    positions.push(...p); colors.push(...rgb(color, alpha)); sizes.push(size);
  };
  // A reproducible shell of dim stars gives parallax without glittering
  // on every resize, palette change or switch between cameras.
  let seed = 71;
  function random() {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  }
  const {radius:r, height:h, palette} = s;
  for (let i=0; i<(s.compact ? 190 : 360); i++) {
    const a = random() * TAU, distance = r * (.38 + 1.35 * random());
    const y = (random() - .5) * 2.8 * Math.min(h, r);
    const p = [distance * Math.cos(a), y, distance * Math.sin(a)];
    const color = i % 4 ? palette.text : palette.accent;
    point(p, color, .27 + .47 * random(), 2 + random() * 6);
  }
  for (let i=0; i<s.domains.length; i++) {
    const members = s.cards.filter(c => c.domain === i && c.visibleMatch);
    if (!members.length) continue;
    const center = [0,0,0];
    for (const c of members) xyz(c.pos).forEach((v, axis) => center[axis] += v / members.length);
    const tone = s.domains[i].rgb;
    point(center, tone, palette.bright ? .15 : .23, r * 1.8);
    for (const c of members) {
      point(xyz(c.pos), tone, c.read ? .42 : .17, s.cardWidth * 1.7);
    }
  }
  for (let j=0; j<2; j++) {
    const tone = j ? palette.accent2 : palette.accent;
    const radius = r * (j ? 1.13 : 1.25);
    let before;
    for (let k=0; k<=160; k++) {
      const a = TAU * k / 160;
      const pos = [Math.cos(a)*radius, Math.sin(a+(j?2.46:-.95))*h*(j?-.58:-.76), Math.sin(a)*radius];
      if (before) {
        path.push(...before, ...pos);
        pathColor.push(...rgb(tone, .53), ...rgb(tone, .53));
        if ((k+j*10)%20 === 0) {
          point(pos, tone, .65, 32);
          point(pos, tone, 1, 11);
        }
      }
      before = pos;
    }
  }
  replace(field, geometry({position:[positions,3],tint:[colors,4],diameter:[sizes,1]}));
  replace(orbits, geometry({position:[path,3],tint:[pathColor,4]}));
}

// Both rails and particles evaluate the same quadratic curve in object
// space. The trailing points lag the head, so the direction is legible even
// while rotating the view. No CPU projection or vertex uploads on idle frames.
function stream(uniforms, particles, orbital = false) {
  const material = new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    defines:{PARTICLES:particles ? 1 : 0, ORBITAL:orbital ? 1 : 0},
    vertexShader:`
      uniform float lens, clock, distanceToCenter, radius, pixel, anchorOffset;
      attribute vec4 tint;
      #if !ORBITAL
        attribute vec3 control, destination;
        attribute vec4 phase;
        attribute vec4 emphasis;
      #endif
      varying vec4 ink;
      void main() {
        ink = tint;
        vec3 pos = position;
        #if !ORBITAL
          float t = phase.x;
          #if PARTICLES
            t = fract(phase.y + clock * phase.z - phase.x * .009);
            if (emphasis.y < 0.) t = 1. - t;
          #endif
          pos = mix(mix(position, control, t), mix(control, destination, t), t);
          ink.a *= emphasis.x;
        #endif
        vec4 p = modelViewMatrix * vec4(pos,1.);
        #if !ORBITAL
          p.x -= anchorOffset * mix(emphasis.z, emphasis.w, t);
        #endif
        gl_Position = projectionMatrix * p;
        float nearWeight = clamp(.5 + (p.z + distanceToCenter) / (2. * radius), .0, 1.);
        #if PARTICLES
          float size = clamp(lens / -p.z, .45 * pixel, 1.6 * pixel);
          gl_PointSize = max(1.8, size * (phase.x < .5 ? 11. : 6.) * phase.w);
          ink.a *= .52 + .48 * nearWeight;
          if (phase.x < .5) ink.rgb = mix(ink.rgb, vec3(1.), .34);
        #else
          ink.a *= .25 + .75 * nearWeight;
        #endif
      }`,
    fragmentShader:`
      varying vec4 ink;
      void main(){
        float weight = 1.;
        #if PARTICLES
          float r = length(gl_PointCoord - .5) * 2.;
          weight = .68 * (1. - smoothstep(.14,.43,r)) + .32 * (1. - smoothstep(.0,1.,r));
        #endif
        gl_FragColor = vec4(ink.rgb, clamp(ink.a * weight, .0, 1.));
      }`
  });
  const Shape = particles ? T.Points : T.LineSegments;
  return new Shape(new T.BufferGeometry(), material);
}

function paths(s, mesh, particles) {
  const start = [], end = [], control = [], phase = [], colors = [], emphasis = [];
  const segments = s.compact ? 12 : 20;
  const vertices = particles ? (s.compact ? 5 : 8) : segments * 2;
  s.edges.forEach((edge, index) => {
    const a = edge.a.node.date > edge.b.node.date ? edge.b : edge.a;
    const b = a === edge.a ? edge.b : edge.a;
    const from = xyz(a.pos), to = xyz(b.pos);
    const mid = from.map((value, i) => (value + to[i]) * .56);
    const distance = Math.hypot(...from.map((value, i) => value - to[i]));
    const speed = Math.max(.11, Math.min(.36, s.radius * .28 / distance));
    const color = s.domains[b.domain].rgb;
    for (let i=0; i<vertices; i++) {
      start.push(...from); end.push(...to); control.push(...mid);
      const t = particles ? i : Math.floor((i+1) / 2) / segments;
      phase.push(t, index * .618, speed, 1 - i / vertices * .8);
      const alpha = particles ? (i ? .58 * (1 - i/vertices) : 1) : .48 + Math.min(edge.w,3) * .09;
      colors.push(...rgb(color, alpha));
      emphasis.push(1,1,1,1);
    }
  });
  mesh.userData.vertices = vertices;
  replace(mesh, geometry({
    position:[start,3], destination:[end,3], control:[control,3],
    tint:[colors,4], phase:[phase,4], emphasis:[emphasis,4]
  }));
}

function highlight(s, mesh) {
  const attr = mesh.geometry.getAttribute('emphasis');
  const n = mesh.userData.vertices;
  s.edges.forEach((edge, i) => {
    const on = edge.a === s.active || edge.b === s.active;
    const newer = edge.a.node.date > edge.b.node.date ? edge.a : edge.b;
    const older = newer === edge.a ? edge.b : edge.a;
    const strength = !s.active ? 1 : on ? 1.9 : .11;
    for (let j=0; j<n; j++) attr.setXYZW(n*i+j, strength, newer === s.active ? -1 : 1, older.labelScale, newer.labelScale);
  });
  attr.needsUpdate = true;
}

export function createNebula(canvas, context, failure) {
  const renderer = new T.WebGLRenderer({canvas, context, alpha:true});
  renderer.setClearColor(0,0);
  const scene = new T.Scene(), bodies = new T.Scene(), world = new T.Group(), camera = new T.PerspectiveCamera();
  renderer.autoClear = false;
  scene.add(world);
  const uniforms = {
    lens:{value:1}, pixel:{value:1}, clock:{value:0}, radius:{value:1}, distanceToCenter:{value:1}, anchorOffset:{value:0}
  };
  const field = dust(uniforms);
  const orbits = stream(uniforms, false, true), rails = stream(uniforms, false);
  const pulses = stream(uniforms, true);
  [field,orbits,rails,pulses].forEach((mesh,i) => {
    mesh.frustumCulled = false;
    mesh.renderOrder = i;
    world.add(mesh);
  });
  const key = new T.DirectionalLight(0xfff9ef, 2.75);
  key.position.set(-3, 4, 2);
  bodies.add(key, new T.HemisphereLight(0xdfeeff,0x8a84ac,1.65));
  // Spheres and rings share a batch. Offset in the camera plane so the
  // spherical beacons meet the leading edge of their billboard labels.
  const sphere = new T.SphereGeometry(1,24,16), ring = new T.TorusGeometry(1.48,.065,6,48);
  const surface = new T.MeshStandardMaterial({roughness:.37, metalness:.18});
  const luminous = new T.MeshBasicMaterial();
  const matrix = new T.Object3D(), color = new T.Color();
  let planets, rings;
  function updateNodes(s) {
    if (!planets || planets.count !== s.cards.length) {
      if (planets) {
        bodies.remove(planets, rings); planets.dispose(); rings.dispose();
      }
      planets = new T.InstancedMesh(sphere, surface, s.cards.length);
      rings = new T.InstancedMesh(ring, luminous, s.cards.length);
      planets.frustumCulled = rings.frustumCulled = false;
      bodies.add(planets,rings);
    }
    s.cards.forEach((card,i) => {
      matrix.position.set(card.pos.x,-card.pos.y,card.pos.z).applyQuaternion(world.quaternion);
      matrix.position.x -= uniforms.anchorOffset.value * card.labelScale;
      const visible = card.visibleMatch && card.obscured < .62;
      const size = visible ? card.labelScale * (card.read ? 14 : 11.4) : .001;
      matrix.scale.setScalar(size);
      matrix.rotation.set(0,0,0);
      matrix.updateMatrix();
      planets.setMatrixAt(i,matrix.matrix);
      const tint = s.domains[card.domain].rgb;
      color.setRGB(...tint.map(n => n/255),T.SRGBColorSpace);
      if (s.active && s.active !== card && !s.active.rel[card.node.id]) color.multiplyScalar(.3);
      planets.setColorAt(i,color);
      matrix.rotation.set(1.09, .24, -.38);
      if (!card.read && s.active !== card) matrix.scale.setScalar(.001);
      matrix.updateMatrix();
      rings.setMatrixAt(i,matrix.matrix);
      rings.setColorAt(i,color);
    });
    for (const mesh of [planets,rings]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  let version = -1, active, compact, timer = 0, last = 0, allow = false;
  const scales = [];
  function pause() {
    if (timer) cancelAnimationFrame(timer);
    timer = 0; last = 0; allow = false;
  }
  function paint(time) {
    if (allow && last) uniforms.clock.value = (uniforms.clock.value + Math.max(0, Math.min(.1, (time-last)/1000))) % 3600;
    last = time;
    // Keep the graph edges behind the beacons, even when an orbit passes
    // between the camera and a rear node. Spheres still occlude each other.
    renderer.clear();
    renderer.render(scene,camera);
    renderer.clearDepth();
    renderer.render(bodies,camera);
  }
  function animate(time) {
    timer = 0;
    if (!allow || context.isContextLost() || document.hidden) return;
    if (time - last >= (compact ? 1000/18 : 1000/30)-1) {
      try { paint(time); }
      catch (error) { failure(); return; }
    }
    timer = requestAnimationFrame(animate);
  }
  function render(s) {
    const {cam, width, screenHeight, dpr} = s;
    if (renderer.getPixelRatio() !== dpr || canvas.width !== Math.floor(width*dpr) || canvas.height !== Math.floor(screenHeight*dpr)) {
      renderer.setPixelRatio(dpr); renderer.setSize(width,screenHeight,false);
    }
    camera.position.z = cam.f - cam.dist;
    camera.fov = 2 * Math.atan(screenHeight / (2 * cam.f)) * 180 / Math.PI;
    camera.aspect = width / screenHeight;
    camera.near = camera.position.z * .015;
    camera.far = camera.position.z * 4;
    camera.updateProjectionMatrix();
    world.rotation.set(-s.pitch,s.yaw,0,'XYZ');
    uniforms.lens.value = cam.f * dpr;
    uniforms.pixel.value = dpr;
    uniforms.radius.value = s.radius;
    uniforms.anchorOffset.value = s.cardWidth * .42;
    uniforms.distanceToCenter.value = camera.position.z;
    if (version !== s.version || compact !== s.compact) {
      version = s.version; compact = s.compact;
      atmosphere(s, field, orbits);
      paths(s, rails, false); paths(s, pulses, true); active = undefined;
    }
    if (active !== s.active || s.cards.some((card,i) => scales[i] !== card.labelScale)) {
      s.cards.forEach((card,i) => scales[i] = card.labelScale);
      active = s.active;
      highlight(s,rails); highlight(s,pulses);
    }
    updateNodes(s);
    allow = s.animate && s.edges.length > 0;
    paint(performance.now());
    if (allow && !timer) timer = requestAnimationFrame(animate);
    if (!allow) pause();
  }
  return {render, pause, lost:() => context.isContextLost(), dispose() { pause(); renderer.dispose(); }};
}
