---
title: 机器人实验室
slug: lab
date: 2026-10-02
summary: 让执行器停在 1 米处，再给它加上负载、延迟和测量噪声。用两条曲线分清真实运动与传感器读数。
cover: assets/uploads/7286p3-7286p3-d0aaa302ed.webp
featured: false
draft: false
archived: false
order: 50
experiments:
  - { title: PID 调参, group: 控制与规划, summary: 比较超调量和稳态误差，试着抵消第 4 秒突然增加的负载。, href: /lab/workbench/?scene=pid }
  - { title: 倒立摆, group: 控制与规划, summary: 给小车施加扰动，观察摆杆能否重新直立。, href: /lab/workbench/?scene=pendulum }
  - { title: 卡尔曼滤波, group: 控制与规划, summary: 给同一条轨迹加上噪声，比较测量值与滤波估计。, href: /lab/workbench/?scene=kalman }
  - { title: A* 路径规划, group: 控制与规划, summary: 画出障碍，移动起点和终点，逐格回放搜索过程。, href: /lab/workbench/?scene=astar }
  - { title: 接收队列, group: 计算与控制, summary: 队列从 1 条加到 8 条，处理时的数据会更新鲜吗？, href: "/posts/dds-qos-tuning/#小实验消息到了为什么还是旧的" }
  - { title: 唤醒与截止时间, group: 计算与控制, summary: 计算用去 730 μs，线程最晚能在什么时候醒来？, href: "/posts/realtime-control-loop/#算得够快为什么还会迟到" }
  - { title: IMU 采样时序, group: 计算与控制, summary: 逐包查看 500 Hz 的状态流，找出重复的采样。, href: "/posts/humanoid-0-to-1-toolchain/#提前验证" }
  - { title: 对角小跑的支撑相, group: 计算与控制, summary: 把支撑占比从 45% 调到 55%，观察腾空和重叠。, href: "/posts/legacy-gait-tuning/#占空比调到-55多出来的-5-在哪" }
  - { title: 阻抗与阻尼, group: 计算与控制, summary: 跟踪 1 cm 的位置阶跃，观察阻尼怎样影响回弹。, href: "/posts/arm-impedance-control/#先用一个滑块感受阻尼" }
  - { title: MPC 跟踪, group: 计算与控制, summary: 分别惩罚输入和输入增量，对照第 60 步的误差。, href: "/posts/quadruped-mpc-kinematics/#一个可以自己拖的-mpc-例子" }
  - { title: 控制周期预算, group: 计算与控制, summary: 把采样、通信和求解耗时加起来，找出余量。, href: "/posts/runnable-demos/#例-1纯计算看输出" }
  - { title: 阻尼响应对比, group: 计算与控制, summary: 同一个目标，比较三种阻尼的峰值与振荡。, href: "/posts/runnable-demos/#例-2算完画出来" }
  - { title: 参数实验台, group: 计算与控制, summary: 拖动阻尼比和自然频率，比较调节时间。, href: "/posts/runnable-demos/#例-3带交互" }
  - { title: 延迟分布, group: 专题实验, summary: 用序号与延迟样本找出 P99、峰值和缺样。, href: "/posts/ros2-latency-benchmark/#看看最慢的那几包" }
  - { title: 两步约束优化, group: 专题实验, summary: 改变输入上限，比较截断与带约束的最优解。, href: "/posts/mpc-qp-workshop/#拖动边界看最优点" }
  - { title: 精灵 G2 全身 MPC, group: 专题实验, summary: 在 MuJoCo 中比较双臂、腰腿和底盘协同，核对双手轨迹与支撑余量。, href: /lab/g2-mpc/ }
  - { title: 滑块受力回放, group: 专题实验, summary: 在 MuJoCo 里回放五秒，逐帧核对受力和加速度。, href: "/posts/mujoco-dynamics-viewer/#把时间停在回弹之前" }
  - { title: 策略逐帧回放, group: 专题实验, summary: 换序或引入旧帧，定位训练与部署第一次不同的数值。, href: "/posts/sim2real-policy-checklist/#找到第一个不同的数" }
  - { title: 缓动曲线, group: 动画工具, summary: 预览运动节奏，生成 CSS cubic-bezier 参数。, href: "/posts/runnable-demos/#例-4缓动曲线工具" }
  - { title: 弹簧追踪器, group: 动画工具, summary: 拖动目标或施加冲量，观察弹簧回弹。, href: "/posts/runnable-demos/#例-5弹簧追踪器" }
  - { title: 陨石航线, group: 休息一下, summary: 在 45 秒内躲开陨石，可用键盘或触屏控制。, href: "/posts/runnable-demos/#例-6陨石航线" }
  - { title: 记忆翻牌, group: 休息一下, summary: 记住图案的位置，找齐八对相同的牌。, href: "/posts/runnable-demos/#例-7记忆翻牌" }
---

## 把控制环调稳

让执行器从 **0 m** 移动到 **1 m**。点击「运行」打开实验，拖动滑块预览响应曲线。确定参数后，点击「开始挑战」计时。

```js run
// @notebook control
demo.root.innerHTML = `
<style>
  .control-lab { --actual: color-mix(in oklab, #00b3a1 65%, var(--text)); --sensor: color-mix(in oklab, #aa79f0 68%, var(--text)); font: 14px/1.55 var(--font-sans, system-ui, sans-serif); }
  .control-top, .control-legend { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .control-top strong { font-size: 15px; }
  .control-top select { min-height: 40px; border-radius: var(--radius-sm, 8px); font-size: 13px; }
  #control-status[data-mode=success] { color: var(--actual); }
  .control-legend { justify-content: start; gap: 12px; margin: 6px 0 2px; }
  .control-legend button { display: inline-flex; align-items: center; gap: 5px; padding: 0 2px; font-size: 13px; background: transparent; border: none; color: var(--text-2); }
  .control-legend button::before { content: ""; width: 16px; border-top: 3px solid var(--actual); }
  #control-measured::before { border-top: 2px dashed var(--sensor); }
  .control-legend button[aria-pressed=false] { color: var(--text-3); text-decoration: line-through; }
  .control-legend button[aria-pressed=false]::before { border-color: currentColor; }
  .control-legend button:hover { color: var(--text); }
  #control-zoom { margin-left: auto; color: var(--accent); }
  #control-zoom::before { display: none; }
  .control-lab canvas { width: 100%; height: clamp(220px, 37vw, 270px); background: var(--surface-2); }
  .control-stats { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); margin: 16px 0; text-align: center; font-size: 12px; color: var(--text-2); }
  .control-stats span + span { border-inline-start: 1px solid var(--border-2); }
  .control-stats output { display: block; font-weight: 600; font-size: clamp(15px, 3vw, 19px); color: var(--text); }
  .control-fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 22px; }
  .control-fields label { display: grid; grid-template-columns: 1fr auto; gap: 0; font-size: 13px; }
  .control-fields input { grid-column: 1 / -1; width: 100%; min-width: 0; min-height: 40px; margin: 0; }
  .control-fields output { color: var(--accent); }
  .control-lab .demo-controls { margin: 6px 0 0; gap: 8px; }
  .control-lab .demo-controls button { min-height: 42px; font-weight: 550; }
  #control-start { color: var(--accent-contrast, var(--surface)); background: var(--accent); border-color: var(--accent); }
  #control-start:hover:not(:disabled) { background: color-mix(in oklab, var(--accent) 85%, var(--text)); }
  .control-message { margin: 10px 0 0; font-size: 13px; color: var(--text-2); }
  @media(max-width: 480px) {
    .control-fields { gap: 14px; }
    .control-fields label { display: flex; flex-direction: column; align-items: stretch; }
    .control-lab .demo-controls button { flex: 1 auto; padding-inline: 4px; font-size: 13px; }
    .control-legend { gap: 6px; }
    .control-legend button { font-size: 12px; }
    .control-stats output { font-size: 14px; }
    .control-top strong { font-size: 14px; }
    .control-message { font-size: 12px; }
  }
</style>
<section class="control-lab" aria-label="一维控制挑战">
  <div class="control-top">
    <strong id="control-status">响应预览</strong>
    <select id="control-level" aria-label="选择控制关卡"><option value="base">01 · 基础响应</option><option value="load">02 · 带上负载</option><option value="delay">03 · 迟到的反馈</option><option value="noise">04 · 测量有噪声</option></select>
  </div>
  <div class="control-legend" role="group" aria-label="切换曲线和坐标范围">
    <button type="button" id="control-x" aria-pressed="true">真实位置</button>
    <button type="button" id="control-measured" aria-pressed="true">测量值</button>
    <button type="button" id="control-zoom" aria-controls="control-canvas">放大误差</button>
  </div>
  <canvas id="control-canvas" width="640" height="250" role="img" aria-label="执行器与响应曲线，青色实线为真实位置，紫色虚线为测量值，目标为 1 米。"></canvas>
  <div class="control-stats" aria-live="off">
    <span>模拟时间<output aria-live="off" id="control-time"></output></span>
    <span>最大超调<output aria-live="off" id="control-peak"></output></span>
    <span>位置误差<output aria-live="off" id="control-error"></output></span>
  </div>
  <div class="control-fields">
    <label for="control-k">刚度 K <output for="control-k" id="control-k-value"></output><input id="control-k" aria-label="刚度，牛顿每米" type="range" min="4" max="40" step="1" value="18"></label>
    <label for="control-d">阻尼 D <output for="control-d" id="control-d-value"></output><input id="control-d" aria-label="阻尼，牛顿秒每米" type="range" min="1" max="18" step="0.1" value="2"></label>
  </div>
  <div class="demo-controls">
    <button id="control-start" type="button">开始挑战</button>
    <button id="control-pause" type="button" disabled>暂停</button>
    <button id="control-reset" type="button">重置本关</button>
  </div>
  <p class="control-message" id="control-message" role="status" aria-live="polite"></p>
</section>`;
const controlNode = id => demo.root.querySelector('#control-' + id);
const controlCanvas = controlNode('canvas'), controlPaint = controlCanvas.getContext('2d');
const controlK = controlNode('k'), controlD = controlNode('d'), controlLevel = controlNode('level');
const controlStep = 0.005, controlDuration = 10;
function newChallenge() {
  return { x: 0, v: 0, time: 0, steps: 0, pending: 0, peak: 0, stable: 0, measured: 0,
    mode: 'ready', history: [{ x: 0, v: 0 }], trace: [{ t: 0, x: 0, measured: 0 }] };
}
function controlParameters() {
  return { k: Math.max(4, Math.min(40, Number(controlK.value) || 18)),
    d: Math.max(1, Math.min(18, Number(controlD.value) || 2)) };
}
// Fixed 5 ms integration steps; rendering speed never changes the experiment.
function integrateChallenge(s, p, level) {
  if (s.mode !== 'running') return;
  s.steps += 1; s.time = s.steps * controlStep;
  const changed = s.time >= 2;
  const mass = level === 'load' && changed ? 1.8 : 1;
  const delaySteps = level === 'delay' && changed ? 20 : 0;
  const past = s.history[Math.max(0, s.history.length - 1 - delaySteps)];
  const noise = level === 'noise' && changed ? 0.006 * (Math.sin(43 * s.time) + 0.5 * Math.sin(71 * s.time)) : 0;
  s.measured = past.x + noise;
  const force = Math.max(-18, Math.min(18, p.k * (1 - s.measured) - p.d * past.v));
  s.v += force / mass * controlStep; s.x += s.v * controlStep;
  s.history.push({ x: s.x, v: s.v });
  if (s.history.length > 21) s.history.shift();
  s.peak = Math.max(s.peak, s.x - 1);
  s.stable = s.time >= 2 && Math.abs(1 - s.x) <= 0.02 && Math.abs(s.v) <= 0.03 ? s.stable + controlStep : 0;
  if (s.steps % 4 === 0) s.trace.push({ t: s.time, x: s.x, measured: s.measured });
  if (!Number.isFinite(s.x) || Math.abs(s.x) > 3 || Math.abs(s.v) > 20) s.mode = 'unstable';
  else if (s.steps >= controlDuration / controlStep) s.mode = s.peak <= 0.15 && s.stable >= 2 ? 'success' : 'retry';
}
let challenge = newChallenge(), preview, zoomed = false;
const visible = { x:true, measured:true };
const css = getComputedStyle(controlCanvas);
const ink = name => css.getPropertyValue('--' + name).trim();
const colors = { x:ink('actual'), measured:ink('sensor'), text:ink('text-2'), grid:ink('border-2'), accent:ink('accent') };
const phase = { ready:'响应预览', running:'实时响应', paused:'已暂停', success:'挑战成功', retry:'未达目标', unstable:'响应异常' };
function readout(id, text) {
  const el = controlNode(id);
  if (el.textContent !== text) {
    el.textContent = text;
    if (id === 'status') el.setAttribute('data-mode', challenge.mode);
  }
}
const levels = ['base', 'load', 'delay', 'noise'];
function recordTrial(result, params, reference = false) {
  if (!demo.record) return;
  const rows = result.trace.map(v => [v.t, v.x, v.measured]);
  if (rows.at(-1)[0] < result.time) rows.push([result.time, result.x, result.measured]);
  demo.record({params, reference, rows,
    metrics: [result.peak * 100, Math.abs(1 - result.x) * 100, result.time]});
}
function predict(level, p) {
  const trial = newChallenge();
  trial.mode = 'running';
  while (trial.mode === 'running') integrateChallenge(trial, p, level);
  return trial;
}
// 首页用自然角频率 6 rad/s 的连续解析解，不含实际挑战中的 ±18 N 限制。
function idealReference(k, d) {
  const omega = Math.sqrt(k), z = d / (2 * omega);
  const beta = Math.sqrt(Math.abs(1 - z * z));
  const rows = [];
  for (let i = 0; i <= 500; i++) {
    const t = i / 50, u = t * omega;
    const wave = z === 1 ? 1 + u : z < 1
      ? Math.cos(beta*u) + z/beta * Math.sin(beta*u)
      : Math.cosh(beta*u) + z/beta * Math.sinh(beta*u);
    const x = 1 - Math.exp(-z*u) * wave;
    rows.push([t,x,x]);
  }
  const peak = z < 1 ? 100 * Math.exp(-Math.PI * z / beta) : 0;
  demo.record({reference:true, params:[4,k,d], rows,
    metrics:[peak, Math.abs(1 - rows.at(-1)[1]) * 100, 10]});
}
if (demo.notebook?.reference) {
  const [level, k, d] = demo.notebook.reference;
  if (level === 4) idealReference(k,d);
  else recordTrial(predict(levels[level], {k,d}), [level,k,d], true);
}
if (demo.notebook?.params) {
  const [level, k, d] = demo.notebook.params;
  controlLevel.value = levels[level];
  controlK.value = k;
  controlD.value = d;
}
// Preview a separate run with exactly the same fixed integrator. The timer and
// the scored trial stay at zero until the user starts the animation.
function previewChallenge() {
  const p = controlParameters();
  preview = predict(controlLevel.value, p);
  recordTrial(preview, [levels.indexOf(controlLevel.value), p.k, p.d]);
  const values = preview.trace.flatMap(point => [point.x, point.measured]);
  preview.low = Math.floor(Math.min(...values) * 2) / 2;
  preview.high = Math.max(1.5, Math.ceil(Math.max(...values) * 2) / 2);
  readout('k-value', p.k + ' N/m');
  readout('d-value', p.d.toFixed(1) + ' N·s/m');
  challengeMessage('拖动滑块预览 10 秒响应。试着把最大超调控制在 15% 以内。');
  drawChallenge();
}
let w, h;
function sizeChallenge() {
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  if (!controlCanvas.clientWidth || !controlCanvas.clientHeight) return;
  if (w === controlCanvas.clientWidth && h === controlCanvas.clientHeight &&
      controlCanvas.width === Math.round(w * ratio) && controlCanvas.height === Math.round(h * ratio)) return;
  w = controlCanvas.clientWidth; h = controlCanvas.clientHeight;
  controlCanvas.width = Math.round(w * ratio); controlCanvas.height = Math.round(h * ratio);
  controlPaint.setTransform(controlCanvas.width / w, 0, 0, controlCanvas.height / h, 0, 0);
  if (preview) drawChallenge();
}
function drawChallenge() {
  if (!w || !h) return;
  const g = controlPaint, s = challenge.mode === 'ready' ? preview : challenge;
  const left = 36, right = w - 18, top = 76, bottom = h - 28;
  const low = zoomed ? 0.96 : preview.low, high = zoomed ? 1.04 : preview.high;
  const px = t => left + t / controlDuration * (right - left);
  const py = x => bottom - (x - low) / (high - low) * (bottom - top);
  function line(x1, y1, x2, y2, color, width = 1) {
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
    g.strokeStyle = color; g.lineWidth = width; g.stroke();
  }
  function dot(x, y, r, color) {
    g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fillStyle = color; g.fill();
  }
  g.clearRect(0, 0, w, h);
  g.font = '12px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const track = x => left + (x - preview.low) / (preview.high - preview.low) * (right - left);
  const goal = track(1), cart = track(Math.max(preview.low, Math.min(preview.high, s.x)));
  line(left, 38, right, 38, colors.grid, 3);
  line(track(0), 38, cart, 38, colors.x, 3);
  line(goal, 22, goal, 41, colors.text, 2);
  g.fillStyle = colors.text; g.fillText('目标 1 m', goal, 13); g.fillText('0 m', track(0), 13);
  g.fillStyle = colors.x; g.beginPath(); g.roundRect(cart - 12, 22, 24, 12, 4); g.fill();
  for (const offset of [-7, 7]) dot(cart + offset, 35, 3, colors.x);
  g.textAlign = 'left'; g.fillStyle = colors.text;
  g.fillText(zoomed ? '位置偏差 / cm' : '位置 / m', 10, 55);
  if (zoomed) {
    g.textAlign = 'right';
    g.fillText('色带 ±2 cm', w - 12, 55);
  }
  g.textAlign = 'center';
  for (let t = 0; t <= controlDuration; t += 2) {
    const x = px(t), disturbance = t === 2 && controlLevel.value !== 'base';
    if (disturbance) g.setLineDash([3, 4]);
    line(x, top, x, bottom, disturbance ? colors.accent : colors.grid);
    g.setLineDash([]);
    g.fillStyle = disturbance ? colors.accent : colors.text;
    g.fillText(t === controlDuration ? '10 s' : String(t), x, bottom + 16);
  }
  if (zoomed) {
    g.fillStyle = colors.x; g.globalAlpha = 0.09;
    g.fillRect(left, py(1.02), right - left, py(0.98) - py(1.02)); g.globalAlpha = 1;
  }
  g.textAlign = 'right';
  for (let i = 0; i <= (zoomed ? 4 : (high - low) * 2); i++) {
    const y = low + i * (zoomed ? 0.02 : 0.5);
    if (high - low > 3 && !Number.isInteger(y)) continue;
    if (y === 1) g.setLineDash([5, 4]);
    line(left, py(y), right, py(y), y === 1 ? colors.text : colors.grid);
    g.setLineDash([]); g.fillStyle = colors.text;
    g.fillText(zoomed ? String(i * 2 - 4) : y.toFixed(1), left - 7, py(y));
  }
  g.save(); g.beginPath(); g.rect(left - 4, top - 5, right - left + 8, bottom - top + 10); g.clip();
  for (const key of ['x', 'measured']) {
    if (!visible[key]) continue;
    g.strokeStyle = colors[key]; g.lineWidth = key === 'x' ? 2.8 : 1.5;
    g.setLineDash(key === 'x' ? [] : [5, 5]); g.beginPath();
    for (const sample of s.trace) g.lineTo(px(sample.t), py(sample[key]));
    g.lineTo(px(s.time), py(s[key])); g.stroke();
    dot(px(s.time), py(s[key]), key === 'x' ? 4 : 2, colors[key]);
  }
  g.restore();
  if (zoomed && (s.x < low || s.x > high)) {
    g.textAlign = 'center'; g.fillStyle = colors.text;
    g.fillText(s.x < low ? '↓ 低于图示范围' : '↑ 高于图示范围', (left + right) / 2, s.x < low ? bottom - 10 : top + 10);
  }
  readout('time', s.time.toFixed(1) + ' s');
  readout('peak', (s.peak * 100).toFixed(1) + '%');
  readout('error', (Math.abs(1 - s.x) * 100).toFixed(1) + ' cm');
  readout('status', phase[challenge.mode]);
  controlNode('pause').disabled = challenge.mode !== 'running';
  controlNode('start').disabled = challenge.mode === 'running';
  readout('start', challenge.mode === 'paused' ? '继续挑战' : '开始挑战');
}
for (const key of Object.keys(visible)) {
  controlNode(key).onclick = () => {
    visible[key] = !visible[key];
    if (!visible.x && !visible.measured) visible[key === 'x' ? 'measured' : 'x'] = true;
    for (const id of Object.keys(visible)) controlNode(id).setAttribute('aria-pressed', String(visible[id]));
    drawChallenge();
  };
}
controlNode('zoom').onclick = () => {
  zoomed = !zoomed;
  readout('zoom', zoomed ? '查看全程' : '放大误差');
  drawChallenge();
};
function challengeMessage(text) { controlNode('message').textContent = text; }
function finishChallenge() {
  if (challenge.mode === 'success') challengeMessage('通关！超调达标，最后 2 秒的位置和速度也保持稳定。');
  else if (challenge.mode === 'unstable') challengeMessage('本轮响应超出范围，计算已停止。降低刚度或增大阻尼后再试。');
  else challengeMessage(challenge.peak > 0.15 ? '超调超过 15%。试试增大阻尼，或降低刚度。' : '最后连续稳定时间不足 2 秒。过大的阻尼也会拖慢响应。');
}
const controlLoop = demo.animate(({ delta }) => {
  challenge.pending += delta;
  const p = controlParameters();
  while (challenge.pending + 1e-12 >= controlStep && challenge.mode === 'running') {
    challenge.pending -= controlStep; integrateChallenge(challenge, p, controlLevel.value);
  }
  drawChallenge();
  if (challenge.mode !== 'running') { finishChallenge(); return false; }
});
function resetChallenge(defaults) {
  controlLoop.reset();
  if (defaults) { controlK.value = '18'; controlD.value = '2'; }
  challenge = newChallenge(); previewChallenge();
}
controlNode('start').onclick = () => {
  if (!['ready', 'paused'].includes(challenge.mode)) resetChallenge(false);
  challenge.mode = 'running'; challengeMessage({base:'质量 1 kg，无额外扰动。',load:'第 2 秒增加负载，质量变为 1.8 kg。',delay:'第 2 秒引入 100 ms 反馈延迟。',noise:'第 2 秒叠加位置测量噪声，点「放大误差」查看细节。'}[controlLevel.value]);
  drawChallenge(); controlLoop.start();
};
controlNode('pause').onclick = () => { if (challenge.mode !== 'running') return; controlLoop.pause(); challenge.mode = 'paused'; drawChallenge(); challengeMessage('点「继续挑战」从此处恢复。修改参数会重新试算。'); };
controlNode('reset').onclick = () => resetChallenge(true);
controlLevel.onchange = () => resetChallenge(true);
controlK.oninput = controlD.oninput = () => resetChallenge(false);
sizeChallenge();
previewChallenge();
// 合并同一帧的尺寸变化，避免在观察器回调内改动画布并再次触发布局。
let resizePending = false;
function scheduleSize() {
  if (resizePending) return;
  resizePending = true;
  requestAnimationFrame(() => { resizePending = false; sizeChallenge(); });
}
if (window.ResizeObserver) new ResizeObserver(scheduleSize).observe(controlCanvas);
window.addEventListener('resize', scheduleSize);
```

### 四个关卡

每轮模拟 10 秒。整轮超调不超过 15%，且最后连续至少 2 秒满足位置误差 ≤ 2 cm、速度 ≤ 3 cm/s，即可通过。调整参数会暂停并重置起点，切换关卡会恢复默认值。

| 关卡 | 第 2 秒发生什么 | 想一想 |
| --- | --- | --- |
| 01 · 基础响应 | 无额外变化，质量为 1 kg | 为什么阻尼过小会反复摆动？ |
| 02 · 带上负载 | 质量从 1 kg 增加到 1.8 kg | 同一组参数，还能保持同样快的响应吗？ |
| 03 · 迟到的反馈 | 反馈延迟从 0 增加到 100 ms | 对过去的位置用力，会怎样？ |
| 04 · 测量有噪声 | 位置测量叠加两种固定频率扰动，幅值之和不超过 9 mm | 误差曲线里的细小抖动一定是真实运动吗？ |

### 比较两次试验

先点「重置本关」，让第一关回到默认值。预览会算完整轮 10 秒，点击「开始挑战」才能看到执行器从起点出发。在「实验记录」里把当前结果设为基准，只把阻尼 D 从 2 调到 8。对照图里的实线代表当前试验，虚线代表基准。用方向键可以逐格微调。

**为什么从首页带入后，曲线会有差别？** 首页给定自然角频率 6 rad/s，按质量 1 kg 换算得到刚度 36 N/m、阻尼 $D=12\zeta$。初始位置相差 1 m，弹簧想施加 36 N，而这里的执行器最多只能输出 18 N。带入时会同时画出首页的理想响应和限力仿真。要比较下表，请先回到默认参数。

每次调参后，浏览器会保留最近 12 组不同参数、曲线和结果。点「历史」可恢复或对比。复制参数链接可以复现当前曲线与基准，下载的离线报告还会保留实验条件和两条通道的图。

| 刚度 K（N/m） | 阻尼 D（N·s/m） | 最大超调显示值 | 观察重点 |
| --- | --- | --- | --- |
| 18 | 2 | 46.6% | 第一次越过目标后，还要来回几次？ |
| 18 | 8 | 0.0% | 第一次接近目标慢了，但几乎没有回弹 |
| 16 | 8 | 0.0% | 保持阻尼不变，比较进入 ±2 cm 色带的时间 |

**两次都显示 0.0%，曲线为什么不同？** 读数只保留一位小数。在线性模型里，阻尼比 $\zeta = D/(2\sqrt{mK})$。质量是 1 kg 时，后两行的阻尼比分别约为 0.943 和 1。前者仍有极小的超调，后者恰好是临界阻尼。点「放大误差」，看哪条曲线先进入色带并留在里面。

### 哪条曲线代表真实运动？

切换关卡后滑块会复位。第 3 关把参数调回 **K = 18、D = 2**，让执行器到第 2 秒仍在摆动。这时加入 100 ms 延迟，观察紫色测量曲线比青色真实位置晚多久到达波峰。再到第 4 关改用 **K = 16、D = 8**，放大误差，轮流隐藏两条曲线，判断抖动主要来自哪里。

模型按 $F=K(1-x_{measured})-D v_{measured}$ 计算驱动力，限制在 ±18 N，积分步长为 5 ms。负载关改变质量，延迟关同时延后位置和速度反馈，噪声关只扰动位置读数。模拟省略了摩擦、驱动内环和多关节耦合，参数只供这个模型比较。

要把弹簧和阻尼换成接触任务中的力，继续读 [机械臂阻抗与力位混合控制](/posts/arm-impedance-control/)。想找出反馈为什么会迟到，试试 [接收队列实验](/posts/dds-qos-tuning/#小实验消息到了为什么还是旧的)。
