import { packTree, unpackTree, editFrame, syncTree, AXES_KEYS } from './tf.js';

// One parameter schema drives the sliders, presets, URL reader and exporter.
const range = (label, value, min, max, unit, step = 1) =>
  ({ label, value, min, max, unit, step });

export const SCENES = {
  frames: {
    name: '坐标系变换',
    prompt: 'TF 树',
    controls: {
      reference: { label: '读数坐标系', value: 0, choices: [[0, '世界 A'], [1, '局部 B']] },
      x: range('平移 X', 28, -100, 100, 'cm', .1),
      y: range('平移 Y', 12, -100, 100, 'cm', .1),
      z: range('平移 Z', 23, -100, 100, 'cm', .1),
      yaw: range('偏航 Z', 35, -180, 180, '°', .1),
      pitch: range('俯仰 Y', -18, -90, 90, '°', .1),
      roll: range('横滚 X', 12, -180, 180, '°', .1),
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
  arm: {
    name: '机械臂逆解',
    prompt: 'UR5e 的法兰朝下，肘能摆在哪儿？',
    controls: {
      x: range('前后 X', 61, -95, 95, 'cm', .1),
      y: range('左右 Y', 16, -95, 95, 'cm', .1),
      z: range('高度 Z', 40, 0, 105, 'cm', .1),
      elbow: { label: '逆解分支', value: -1, choices: [[-1, '肘上'], [1, '肘下']] },
    },
    presets: [
      ['刚好伸直', { x: 91.7, y: 13.4, z: 6.3 }],
      ['目标太远', { x: 85, y: 42, z: 66 }],
      ['靠近底座', { x: -3, y: -4, z: 46, elbow: -1 }],
    ],
  },
  trajectory: {
    name: '轨迹规划',
    prompt: 'TinyMPC 能提前刹住吗？',
    controls: {
      phase: range('回放进度', 0, 0, 100, '%', .1),
      preview: { label: 'TinyMPC 预瞄', value: 1, choices: [[0, '只看当前'], [1, '预瞄 0.3 秒']] },
      period: range('全程用时', 2.6, 1, 10, 's', .1),
      accel: range('单轴加速度上限', 180, 80, 400, 'cm/s²', 10),
      ax: range('起点 X', 49, 5, 90, 'cm'),
      ay: range('起点 Y', -37, -50, 50, 'cm'),
      az: range('起点 Z', 12, 6, 90, 'cm'),
      bx: range('途经点 X', 75, 5, 90, 'cm'),
      by: range('途经点 Y', 0, -50, 50, 'cm'),
      bz: range('途经点 Z', 34, 6, 90, 'cm'),
      cx: range('终点 X', 49, 5, 90, 'cm'),
      cy: range('终点 Y', 37, -50, 50, 'cm'),
      cz: range('终点 Z', 12, 6, 90, 'cm'),
    },
    presets: [
      ['平移', { bx:49, by:0, bz:12, phase:50 }],
      ['抬升', { bx:75, by:0, bz:34, phase:50 }],
      ['越界', { bx:84, by:0, bz:82, phase:50 }],
    ],
  },
  gait: {
    name: '四足步态',
    prompt: 'Go2 小跑时，四只脚何时一起落地？',
    controls: {
      phase: range('当前相位', 15, 0, 100, '%', .1),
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
  const scene = Object.hasOwn(SCENES, choice) ? choice : 'frames';
  const values = {};
  for (const [key, def] of Object.entries(SCENES[scene].controls)) {
    values[key] = sanitize(def, params.get(key));
  }
  if (scene === 'frames' && params.has('tf')) {
    const tree=unpackTree(params.get('tf'),(key,n)=>sanitize(SCENES.frames.controls[key],n));
    if (tree) {
      values.tree=tree;
      editFrame(values,tree.edit);
      syncTree(values);
    }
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
  p.delete('tf');
  const tf = scene==='frames' && values.tree && packTree(values.tree);
  if (tf) p.set('tf',tf);
  for (const [key, def] of Object.entries(SCENES[scene].controls)) {
    if (tf && (key==='reference' || AXES_KEYS.includes(key))) continue;
    const value = sanitize(def, values[key]);
    if (value !== def.value) p.set(key, String(value));
  }
  return url.href;
}
