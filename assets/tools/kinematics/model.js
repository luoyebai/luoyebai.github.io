// All geometry in centimetres, angles in radians, time in seconds.
// World and body axes are +X forward, +Y left, +Z up.
export const RAD = Math.PI / 180;
export const ARM = { shoulder: 38, upper: 32, lower: 26 };
export const QUAD = { upper: 22, lower: 23, sole: 2.5, hip: 36 };
export const FEET = [
  { key: 'LF', label: '左前', x: 22, y: 13, offset: 0 },
  { key: 'RF', label: '右前', x: 22, y: -13, offset: .5 },
  { key: 'LH', label: '左后', x: -22, y: 13, offset: .5 },
  { key: 'RH', label: '右后', x: -22, y: -13, offset: 0 },
];

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const EPS = 1e-10;

export function planarIK(x, z, a, b, sign) {
  // The nearest reachable endpoint has the requested polar angle. Clamping
  // the cosine also handles tiny roundoff at the two workspace boundaries.
  const D = (x*x + z*z - a*a - b*b) / (2*a*b);
  const joint = sign * Math.acos(clamp(D, -1, 1));
  const angle = Math.atan2(z, x) - Math.atan2(b * Math.sin(joint), a + b * Math.cos(joint));
  const u = a * Math.cos(angle), v = a * Math.sin(angle);
  return {
    D, angle, joint, elbow: [u, v],
    tip: [u + b * Math.cos(angle + joint), v + b * Math.sin(angle + joint)],
    reachable: Math.abs(D) <= 1 + EPS,
    singular: Math.abs(D) >= 1 - EPS,
  };
}

export function arm({ x, y, z, elbow }) {
  const radius = Math.hypot(x, y);
  const yaw = radius < EPS ? 0 : Math.atan2(y, x);
  const { shoulder, upper, lower } = ARM;
  const ik = planarIK(radius, z - shoulder, upper, lower, elbow);
  const inWorld = ([r, h]) => [r * Math.cos(yaw), r * Math.sin(yaw), h + shoulder];
  const tip = inWorld(ik.tip);
  return {
    target: [x, y, z], base: [0, 0, shoulder], middle: inWorld(ik.elbow), tip,
    azimuthFree: radius < EPS, angles: [yaw, ik.angle, ik.joint], yaw,
    reachable: ik.reachable, singular: ik.singular, cosine: ik.D,
    distance: Math.hypot(radius, z - shoulder),
    residual: Math.hypot(tip[0] - x, tip[1] - y, tip[2] - z),
  };
}

// Stop at each waypoint. Quintic time scaling keeps velocity and acceleration
// continuous, even where the next straight segment has a different direction.
export function trajectory(values) {
  const points = ['a','b','c'].map(id => ['x','y','z'].map(axis => values[id+axis]));
  const segment = values.phase < 50 ? 0 : 1;
  const u = values.phase / 50 - segment;
  const fraction = u**3 * (10 - 15*u + 6*u*u);
  const start = points[segment], delta = points[segment+1].map((v,i) => v-start[i]);
  const [x,y,z] = start.map((v,i) => v + fraction*delta[i]);
  return { ...arm({ x, y, z, elbow:-1 }), points, segment,
    speed: Math.hypot(...delta) * 60*u*u*(1-u)**2 / values.period };
}

export function footPath(phase, duty, stride, height) {
  // Values such as (0.55 + 0.5) % 1 may land just below a phase edge.
  const f = Math.round((phase - Math.floor(phase)) * 1e12) / 1e12 % 1;
  if (f < duty) return { dx: stride * (.5 - f / duty), dz: 0, contact: true };
  const t = (f - duty) / (1 - duty);
  // Smoothstep in the ground frame. Subtract the body's translation during
  // swing so the relative horizontal speed joins stance continuously.
  const dx = stride * ((t*t*(3 - 2*t) - (1 - duty) * t) / duty - .5);
  return { dx, dz: height * Math.sin(Math.PI*t)**2, contact: false };
}

export function gait({ phase, duty, stride, height, period }) {
  const ratio = duty / 100;
  const f = phase / 100;
  const legs = FEET.map(({ key, label, x, y, offset }) => {
    const { dx, dz, contact } = footPath(f + offset, ratio, stride, height);
    const ik = planarIK(dx, dz + QUAD.sole - QUAD.hip, QUAD.upper, QUAD.lower, 1);
    return {
      key, label, offset, contact, hip: [x, y, QUAD.hip],
      knee: [x + ik.elbow[0], y, QUAD.hip + ik.elbow[1]],
      foot: [x + ik.tip[0], y, QUAD.hip + ik.tip[1]],
      reachable: ik.reachable,
    };
  });
  // Trace contact points in perimeter order. Two diagonal supports form a
  // segment, not a filled region. During flight the support set is empty.
  const support = [0,1,3,2].map(i => legs[i]).filter(l => l.contact)
    .map(l => [l.foot[0],l.foot[1],.23]);
  return {
    legs, support, contacts: support.length,
    overlap: Math.max(0, 2*duty - 100), flight: Math.max(0, 100 - 2*duty),
    speed: stride / (ratio * period), step: stride / ratio,
  };
}

export function transform(R, t, p) {
  return R.map((row, i) => row[0]*p[0] + row[1]*p[1] + row[2]*p[2] + t[i]);
}

export function inverseTransform(R, t, p) {
  // Inverse of a rigid transform uses the transpose, applied after subtracting t.
  const v = p.map((x, i) => x - t[i]);
  return R.map((_, i) => R[0][i]*v[0] + R[1][i]*v[1] + R[2][i]*v[2]);
}

export function frames({ x, y, z, roll, pitch, yaw, px, py, pz }) {
  // Column vectors. Rotation maps local vectors to world coordinates.
  const [cr, cp, cy] = [roll, pitch, yaw].map(a => Math.cos(a * RAD));
  const [sr, sp, sy] = [roll, pitch, yaw].map(a => Math.sin(a * RAD));
  const R = [
    [cy*cp, cy*sp*sr - sy*cr, cy*sp*cr + sy*sr],
    [sy*cp, sy*sp*sr + cy*cr, sy*sp*cr - cy*sr],
    [-sp, cp*sr, cp*cr],
  ];
  const local = [px, py, pz], t = [x, y, z];
  const world = transform(R, t, local);
  const back = inverseTransform(R, t, world);
  return { R, t, local, world, back };
}
