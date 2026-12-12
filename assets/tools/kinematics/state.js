// One parameter schema drives the sliders, presets, URL reader and exporter.
const range = (label, value, min, max, unit, step = 1) =>
  ({ label, value, min, max, unit, step });

export const SCENES = {
  arm: {
    name: '机械臂逆解',
    prompt: '同一个目标，手臂能摆出几种姿势？',
    controls: {
      x: range('前后 X', 34, -60, 60, 'cm'),
      y: range('左右 Y', 16, -55, 55, 'cm'),
      z: range('高度 Z', 43, 6, 90, 'cm'),
      elbow: { label: '逆解分支', value: -1, choices: [[-1, '肘上'], [1, '肘下']] },
    },
    presets: [
      ['刚好伸直', { x: 58, y: 0, z: 38 }],
      ['目标太远', { x: 55, y: 35, z: 70 }],
      ['目标太近', { x: 2, y: 0, z: 39 }],
    ],
  },
  trajectory: {
    name: '轨迹规划',
    prompt: '从 A 经过 B 到 C，末端能跟上吗？',
    controls: {
      phase: range('回放进度', 0, 0, 100, '%', .1),
      period: range('全程用时', 4, 1, 10, 's', .1),
      ax: range('起点 X', 30, 5, 60, 'cm'),
      ay: range('起点 Y', -28, -50, 50, 'cm'),
      az: range('起点 Z', 16, 6, 90, 'cm'),
      bx: range('途经点 X', 38, 5, 60, 'cm'),
      by: range('途经点 Y', 0, -50, 50, 'cm'),
      bz: range('途经点 Z', 56, 6, 90, 'cm'),
      cx: range('终点 X', 30, 5, 60, 'cm'),
      cy: range('终点 Y', 28, -50, 50, 'cm'),
      cz: range('终点 Z', 16, 6, 90, 'cm'),
    },
    presets: [
      ['平移', { bx:30, by:0, bz:16, phase:50 }],
      ['抬升', { bx:38, by:0, bz:56, phase:50 }],
      ['越界', { bx:54, by:0, bz:82, phase:50 }],
    ],
  },
  gait: {
    name: '四足步态',
    prompt: '改变支撑占比，四只脚何时一起落地？',
    controls: {
      phase: range('当前相位', 16, 0, 100, '%', .1),
      duty: range('支撑占比', 55, 35, 70, '%'),
      period: range('周期', 1.2, .4, 2.4, 's', .05),
      stride: range('支撑行程', 16, 6, 28, 'cm'),
      height: range('抬脚高度', 9, 2, 14, 'cm'),
    },
    presets: [
      ['腾空', { duty: 42, phase: 46 }],
      ['交接', { duty: 50, phase: 50 }],
      ['重叠', { duty: 62, phase: 6 }],
    ],
  },
  frames: {
    name: '坐标系变换',
    prompt: '同一个点，在另一个坐标系里读数是多少？',
    controls: {
      reference: { label: '读数坐标系', value: 0, choices: [[0, '世界 A'], [1, '局部 B']] },
      x: range('平移 X', 28, -35, 35, 'cm'),
      y: range('平移 Y', 12, -35, 35, 'cm'),
      z: range('平移 Z', 23, -28, 35, 'cm'),
      yaw: range('偏航 Z', 35, -180, 180, '°'),
      pitch: range('俯仰 Y', -18, -90, 90, '°'),
      roll: range('横滚 X', 12, -180, 180, '°'),
      px: range('局部 X', 14, -22, 22, 'cm'),
      py: range('局部 Y', 8, -22, 22, 'cm'),
      pz: range('局部 Z', 11, -22, 22, 'cm'),
    },
    presets: [
      ['只平移', { roll: 0, yaw: 0, pitch: 0, x: 28, y: 12, z: 23 }],
      ['绕 Z 转 90°', { roll: 0, yaw: 90, pitch: 0, x: 28, y: 12, z: 23 }],
      ['原点重合', { x: 0, y: 0, z: 0, roll: 0, yaw: 35, pitch: -18 }],
    ],
  },
};

export function sanitize(def, input) {
  if (input == null || String(input).trim() === '') return def.value;
  const n = Number(input);
  if (!Number.isFinite(n)) return def.value;
  if (def.choices) return def.choices.some(([v]) => n === v) ? n : def.value;
  const bounded = Math.max(def.min, Math.min(def.max, n));
  return Number((Math.round(bounded / def.step) * def.step).toFixed(3)) || 0;
}

export function readState(params) {
  const choice = params.get('scene');
  const scene = Object.hasOwn(SCENES, choice) ? choice : 'arm';
  const values = {};
  for (const [key, def] of Object.entries(SCENES[scene].controls)) {
    values[key] = sanitize(def, params.get(key));
  }
  return { scene, values };
}

export function sceneUrl(href, scene, values, standalone = false) {
  const url = new URL(href), p = url.searchParams;
  // Preserve the site's theme, appearance and subpath. Drop stale controls
  // from a different scene (x/y/z have different meanings in two scenes).
  for (const s of Object.values(SCENES)) {
    for (const key of Object.keys(s.controls)) p.delete(key);
  }
  if (standalone) { p.delete('embed'); url.hash = ''; }
  p.set('scene', scene);
  for (const [key, def] of Object.entries(SCENES[scene].controls)) {
    const value = sanitize(def, values[key]);
    if (value !== def.value) p.set(key, String(value));
  }
  return url.href;
}
