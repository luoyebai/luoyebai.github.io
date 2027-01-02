---
title: 可运行示例：让文章里的代码真的跑起来
slug: runnable-demos
date: 2026-09-24
updated: 2027-01-02
tags: [本站, 工具]
summary: 同一条阻尼曲线，怎么从一串数字变成能拖动的实验？从三行 Markdown 写起，最后做个能暂停、能重新洗牌的翻牌游戏。
cover: assets/uploads/yxj5ox-yxj5ox-3b300a8448.webp
coverPos: "72% 50%"
featured: true
draft: false
archived: false
---

写控制那几篇笔记的时候，碰到一个挺麻烦的地方。阻尼比取 0.4，截一张图。改到 0.7，再截一张。要是读到这里的人刚好想看 0.55 呢？

现在可以打开 [第三个例子](#例-3带交互)，点「运行」，把第一个滑块拖到 0.55。曲线下面的峰值、超调和调节时间也会跟着变。这个面板和普通代码块的区别，就在第一行多了一个 `run`。

在博客后台切到「源码」，点工具栏的「实验」，或者手动写下面三行。

````text
```js run
console.log('这段代码会在访客的浏览器里真的执行');
```
````

切回「页面效果」，点「运行」，能看到那句话就通了。点「查看代码」可以展开源码。想换成自己的计算，把中间那一行替换掉，回到预览再运行一次。每次运行都会新开一块空白面板，上次的变量也就清掉了。

- `js run` 用来算数、画图和绑定按钮。往输出区写字用 `console.log()` 或 `demo.log()`。要放滑块和画布，就把它们加到 `demo.root` 里面。
- `html run` 可以直接预览一段 HTML，试 CSS 和 SVG 很方便。
- 这里能运行的是 JavaScript 和 HTML。把第一行换成 `python run`，页面还是只展示 Python 源码。

打开文章时，这七个例子都不会自己启动。先点想看的那一块的「运行」，后面几个带动画的还要在面板里点「开始」。计算都在浏览器里完成。

| 示例 | 可以做什么 | 操作方式 |
| --- | --- | --- |
| [1 · 控制周期预算](#例-1纯计算看输出) | 看 1 ms 能不能做完这六件事 | 点运行，查看输出 |
| [2 · 阻尼响应对比](#例-2算完画出来) | 对比三条二阶响应曲线 | 点运行，比较峰值和超调 |
| [3 · 参数实验台](#例-3带交互) | 改变阻尼比和自然频率 | 拖动滑块，观察曲线 |
| [4 · 缓动曲线工具](#例-4缓动曲线工具) | 预览动画并生成 CSS 参数 | 调节控制点与时长，开始、暂停、重置 |
| [5 · 弹簧追踪器](#例-5弹簧追踪器) | 观察目标位置、阻尼与回弹 | 拖动目标，调参或施加一次冲量 |
| [6 · 陨石航线](#例-6陨石航线) | 45 秒躲避小游戏 | 方向键 / A、D，或拖动画布、按触屏按钮 |
| [7 · 记忆翻牌](#例-7记忆翻牌) | 找齐八对图案 | 点击卡片，或 Tab / 方向键选卡、Enter 翻开 |

有些实验已经做好了，连中间那段代码也可以省掉。在可视化编辑器里输入 `/lab`，选「A* 路径规划」，就是下面这一块。点「加载实验」，在起点和终点之间画一堵墙，给它留一个缺口，逐格回放一下搜索过程。课件里的「交互实验」模板还可以把问题放在前面，下一步再显示答案。

```lab astar
```

## 例 1：纯计算，看输出

先给这段程序 1 ms。采样、传输、估计、求解、分配、下发，一件接一件地做，最后还剩多少时间？六个数是为了算这笔账假设的预算。实测整轮的 p99 得从一轮轮的总耗时里取，不能把六个环节各自的 p99 加起来。

```js run
// 1 kHz 控制回路的延迟预算拆解
const budget = [
  ['传感器采样 + 驱动', 120],
  ['总线传输', 60],
  ['状态估计', 40],
  ['MPC 求解', 310],
  ['WBC / 关节分配', 90],
  ['下发 + 关节响应', 180],
];
const total = budget.reduce((s, [, us]) => s + us, 0);

console.log('控制周期 1000 µs，各段占用：');
for (const [name, us] of budget) {
  const bar = '█'.repeat(Math.max(1, Math.round(us / 18)));
  console.log(`${name}  ${String(us).padStart(4)} µs  ${bar}`);
}
console.log('');
console.log(`合计 ${total} µs，余量 ${1000 - total} µs`);
if (total > 1000) {
  console.error('已经超出周期，必须砍掉一些');
} else if (total > 800) {
  console.warn('余量不足 20%，还要测量实际唤醒延迟');
} else {
  console.log('各项预算之和未超过周期，仍需实测');
}
```

这里的六项合计 **800 µs**，在 1 ms 内还剩 200 µs。若这一轮晚醒 220 µs，即便各段都刚好达到预算，也会晚 20 µs 完成。去 [实时性实验](/posts/realtime-control-loop/#算得够快为什么还会迟到) 把计算耗时调到 800 µs，就能看到这个边界。

## 例 2：算完画出来

把目标位置从 0 改成 1。假如读数到了 1.621 才往回走，就多走了 0.621，这个多出来的 62.1% 叫超调。

点「运行」看三条曲线。粉色的 ζ = 0.15 会冲过目标一大截，蓝色的 ζ = 0.70 只多走约 4.6%，绿色的 ζ = 1.60 一直从下面靠近目标。要画出这张图，前几行先创建画布，`demo.root.appendChild(cv)` 把它放进面板，后面才开始逐点计算。

```js run
const cv = document.createElement('canvas');
cv.width = 760; cv.height = 260;
demo.root.appendChild(cv);
const g = cv.getContext('2d');

// m·x'' = k(x_d − x) − b·x'  →  二阶系统，ζ 阻尼比，ωn 自然频率
function step(zeta, wn = 7, T = 2.2, dt = 0.0005) {
  let x = 0, v = 0;
  const ys = [];
  for (let t = 0; t <= T; t += dt) {
    const a = wn * wn * (1 - x) - 2 * zeta * wn * v;
    v += a * dt;
    x += v * dt;
    ys.push(x);
  }
  return ys;
}

const cases = [
  { z: 0.15, color: '#ff7ab6', name: 'ζ=0.15 欠阻尼，超调大' },
  { z: 0.70, color: '#7aa2ff', name: 'ζ=0.70 接近临界，常用' },
  { z: 1.60, color: '#5ee7c4', name: 'ζ=1.60 过阻尼，慢但不超调' },
];

const PAD = 34, W = cv.width - PAD * 2, H = cv.height - PAD * 2;
const mapX = t => PAD + (t / 2.2) * W;
const mapY = y => PAD + H - (y / 1.8) * H;

// 坐标轴与目标线
g.strokeStyle = 'rgba(255,255,255,.16)';
g.lineWidth = 1;
g.beginPath();
g.moveTo(PAD, PAD); g.lineTo(PAD, PAD + H); g.lineTo(PAD + W, PAD + H);
g.stroke();
g.setLineDash([4, 4]);
g.beginPath(); g.moveTo(PAD, mapY(1)); g.lineTo(PAD + W, mapY(1)); g.stroke();
g.setLineDash([]);
g.fillStyle = 'rgba(255,255,255,.5)';
g.font = '12px ui-monospace, monospace';
g.fillText('目标 1.0', PAD + 6, mapY(1) - 6);
g.fillText('t / s', PAD + W - 30, PAD + H + 22);
g.fillText('x', PAD - 22, PAD + 10);

let overshootReport = [];
for (const { z, color, name } of cases) {
  const ys = step(z);
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  ys.forEach((y, i) => {
    const px = mapX((i / ys.length) * 2.2);
    const py = mapY(y);
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  });
  g.stroke();

  const peak = Math.max(...ys);
  const over = Math.max(0, peak - 1) * 100;
  overshootReport.push(`${name}  →  峰值 ${peak.toFixed(3)}，超调 ${over.toFixed(1)}%`);
}
g.fillStyle = 'rgba(255,255,255,.75)';
g.font = '12px ui-monospace, monospace';
cases.forEach((c, i) => {
  g.fillStyle = c.color;
  g.fillRect(PAD + 10, PAD + 8 + i * 17, 10, 3);
  g.fillStyle = 'rgba(255,255,255,.7)';
  g.fillText(c.name, PAD + 26, PAD + 14 + i * 17);
});

console.log('自然频率相同，分别试三个阻尼比 ζ');
overshootReport.forEach(s => console.log('  ' + s));
console.log('');
console.log('想让超调小就得加阻尼，但加过头响应会变慢——这就是 PD 里 D 项的取舍。');
```

## 例 3：带交互

上一个例子要看别的阻尼比，得去改 `cases`。这里换成两个滑块，每拖一下就重新调用 `draw()`。先把自然频率留在 7，试试这几组。

| 阻尼比 ζ | 峰值 | 超调 | 2% 调节时间 |
| --- | --- | --- | --- |
| 0.40 | 1.254 | 25.4% | 1.20 s |
| 0.70 | 1.046 | 4.6% | 0.85 s |
| 1.00 | 1.000 | 0.0% | 0.83 s |
| 1.60 | 0.995 | 0.0% | 1.65 s |

最后一列看的是曲线从什么时候开始一直留在 0.98～1.02 之间。ζ = 1.00 是临界阻尼。再往上调到 1.60，虽然同样没冲过去，等它靠近目标花的时间却差了将近一倍。图一共只画 2.2 秒，所以最后一行的峰值停在了 0.995。

再把阻尼比放回 0.40，自然频率从 7 拉到 14，看看 1.20 秒会变成多少。

```js run
const wrap = document.createElement('div');
wrap.innerHTML = `
  <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
    <label style="display:flex;gap:8px;align-items:center">
      阻尼比 ζ
      <input id="z" type="range" min="0.1" max="2" step="0.05" value="0.4" style="width:180px">
      <b id="zv" style="font-family:ui-monospace,monospace;min-width:3.2em">0.40</b>
    </label>
    <label style="display:flex;gap:8px;align-items:center">
      自然频率 ωn
      <input id="w" type="range" min="2" max="16" step="0.5" value="7" style="width:180px">
      <b id="wv" style="font-family:ui-monospace,monospace;min-width:3em">7.0</b>
    </label>
  </div>
  <canvas id="cv" width="760" height="240" style="display:block"></canvas>
  <p id="out" style="margin:10px 0 0;font-family:ui-monospace,monospace;font-size:13px"></p>`;
demo.root.appendChild(wrap);

const cv = wrap.querySelector('#cv');
const g = cv.getContext('2d');
const zIn = wrap.querySelector('#z'), wIn = wrap.querySelector('#w');
const zOut = wrap.querySelector('#zv'), wOut = wrap.querySelector('#wv');
const out = wrap.querySelector('#out');

function draw() {
  const zeta = parseFloat(zIn.value), wn = parseFloat(wIn.value);
  zOut.textContent = zeta.toFixed(2);
  wOut.textContent = wn.toFixed(1);

  const dt = 0.0005, T = 2.2;
  let x = 0, v = 0;
  const ys = [];
  for (let t = 0; t <= T; t += dt) {
    const a = wn * wn * (1 - x) - 2 * zeta * wn * v;
    v += a * dt; x += v * dt;
    ys.push(x);
  }
  const peak = Math.max(...ys);
  let lastOutside = -1;
  ys.forEach((y, i) => { if (Math.abs(y - 1) >= 0.02) lastOutside = i; });
  const settle = lastOutside + 1;
  const settleT = settle >= ys.length ? null : (settle + 1) * dt;

  g.clearRect(0, 0, cv.width, cv.height);
  const PAD = 32, W = cv.width - PAD * 2, H = cv.height - PAD * 2;
  const mapX = t => PAD + (t / T) * W;
  const mapY = y => PAD + H - (y / Math.max(1.9, peak * 1.1)) * H;

  g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(PAD, PAD); g.lineTo(PAD, PAD + H); g.lineTo(PAD + W, PAD + H); g.stroke();
  g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(PAD, mapY(1)); g.lineTo(PAD + W, mapY(1)); g.stroke();
  g.setLineDash([]);

  const grad = g.createLinearGradient(0, PAD, 0, PAD + H);
  grad.addColorStop(0, 'rgba(122,162,255,.35)');
  grad.addColorStop(1, 'rgba(122,162,255,0)');
  g.beginPath();
  g.moveTo(mapX(0), mapY(0));
  ys.forEach((y, i) => g.lineTo(mapX((i + 1) * dt), mapY(y)));
  g.lineTo(mapX(T), mapY(0));
  g.closePath(); g.fillStyle = grad; g.fill();

  g.beginPath();
  ys.forEach((y, i) => {
    const px = mapX((i + 1) * dt), py = mapY(y);
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  });
  g.strokeStyle = '#7aa2ff'; g.lineWidth = 2; g.stroke();

  out.textContent = `峰值 ${peak.toFixed(3)}   超调 ${(Math.max(0, peak - 1) * 100).toFixed(1)}%   ` +
    `2% 调节时间 ${settleT === null ? '>2.2' : settleT.toFixed(2)} s`;
}
zIn.addEventListener('input', draw);
wIn.addEventListener('input', draw);
draw();

console.log('先固定自然频率，比较 ζ 为 0.4、1 和 1.6 时的超调和调节时间。');
```

## 例 4：缓动曲线工具

同样让小球从左边跑到右边，能不能让它先往回退一点，再冲出去？把 Y₁ 拉到 −0.5，点「开始」。再把 Y₂ 调到 1.5，重置后重放一次，观察快到终点时的变化。

左边那条曲线的横轴是时间，纵轴是走完了多少路。横向控制点 X₁、X₂ 按 CSS 的 [cubic-bezier() 规则](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/easing-function/cubic-bezier) 限在 0～1，纵向可以超出去。比如动画播到一半，要沿横轴找 0.5，再读对应的纵坐标。代码里那段二分查找干的就是这件事。

暂停后点「开始」接着播，「重置」回到起点。调到满意，面板下方生成的 CSS 就能直接拿去用。

```js run
demo.root.innerHTML = `
  <style>
    .ease-lab{padding:12px;border:1px solid #34415e;border-radius:16px;background:#101827;color:#e8efff;font:14px/1.5 system-ui}
    .ease-lab *{box-sizing:border-box}.ease-lab h3{margin:0 0 6px;font-size:17px}
    .ease-lab canvas{display:block;width:100%;height:auto;max-height:160px;object-fit:contain;background:#0a1120;border-radius:12px}
    .ease-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px;margin:8px 0}
    .ease-fields label{display:grid;grid-template-columns:24px minmax(0,1fr) 32px;gap:4px;align-items:center}
    .ease-fields output{grid-column:3;grid-row:1;font-size:12px}.ease-fields input{grid-column:2;grid-row:1;width:100%;min-width:0;accent-color:#75e2d0}
    .ease-fields .ease-duration{grid-column:1/-1;grid-template-columns:34px minmax(0,1fr) 44px}.ease-actions{display:flex;gap:8px;flex-wrap:wrap}
    .ease-lab button{min-height:36px;padding:6px 11px;border:1px solid #51618a;border-radius:9px;background:#21324b;color:#fff;cursor:pointer}
    .ease-lab button:focus-visible{outline:3px solid #75e2d0;outline-offset:2px}
    .ease-code{display:block;margin:8px 0 0;padding:7px;border-radius:8px;background:#080e1b;font:11px/1.4 ui-monospace,monospace;overflow-wrap:anywhere;user-select:all}
    .ease-status{margin:6px 0 0;color:#b8c6e0;font-size:12px;line-height:1.4}
  </style>
  <section class="ease-lab">
    <h3>一条曲线，决定运动的节奏</h3>
    <canvas id="ease-canvas" width="640" height="160" aria-label="缓动曲线和小球运动预览"></canvas>
    <div class="ease-fields">
      <label>X₁ <output id="ease-x1-value"></output><input id="ease-x1" aria-label="第一个横向控制点" type="range" min="0" max="1" step="0.01" value="0.25"></label>
      <label>Y₁ <output id="ease-y1-value"></output><input id="ease-y1" aria-label="第一个纵向控制点" type="range" min="-0.5" max="1.5" step="0.01" value="0.1"></label>
      <label>X₂ <output id="ease-x2-value"></output><input id="ease-x2" aria-label="第二个横向控制点" type="range" min="0" max="1" step="0.01" value="0.25"></label>
      <label>Y₂ <output id="ease-y2-value"></output><input id="ease-y2" aria-label="第二个纵向控制点" type="range" min="-0.5" max="1.5" step="0.01" value="1"></label>
      <label class="ease-duration">时长 <output id="ease-duration-value"></output><input id="ease-duration" aria-label="动画时长，秒" type="range" min="0.5" max="4" step="0.1" value="1.8"></label>
    </div>
    <div class="ease-actions"><button id="ease-start">开始</button><button id="ease-pause">暂停</button><button id="ease-reset">重置</button></div>
    <code id="ease-code" class="ease-code"></code><p id="ease-status" class="ease-status" role="status">调好参数，再点开始。</p>
  </section>`;
const $ = id => demo.root.querySelector('#ease-' + id);
const canvas = $('canvas'), g = canvas.getContext('2d');
const controls = ['x1', 'y1', 'x2', 'y2', 'duration'];
let progress = 0;
function coordinate(t, a, b) {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
}
function easeAt(time, x1, y1, x2, y2) {
  if (time <= 0) return 0;
  if (time >= 1) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const t = (lo + hi) / 2;
    if (coordinate(t, x1, x2) < time) lo = t; else hi = t;
  }
  return coordinate((lo + hi) / 2, y1, y2);
}
function params() { return controls.map(name => Number($(name).value)); }
function paintEase() {
  const [x1, y1, x2, y2, duration] = params();
  controls.forEach((name, i) => $(name + '-value').textContent = params()[i].toFixed(2) + (name === 'duration' ? ' s' : ''));
  $('code').textContent = `transition: transform ${duration.toFixed(1)}s cubic-bezier(${x1}, ${y1}, ${x2}, ${y2});`;
  g.clearRect(0, 0, 640, 160);
  const px = x => 32 + x * 160, py = y => 128 - y * 88;
  g.strokeStyle = '#263653'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(px(i / 4), 22); g.lineTo(px(i / 4), 143); g.stroke();
  }
  g.setLineDash([4, 5]); g.beginPath(); g.moveTo(px(0), py(0)); g.lineTo(px(1), py(1)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = '#75e2d0'; g.lineWidth = 3; g.beginPath();
  for (let i = 0; i <= 80; i++) {
    const t = i / 80, x = px(coordinate(t, x1, x2)), y = py(coordinate(t, y1, y2));
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  const eased = easeAt(progress, x1, y1, x2, y2);
  g.fillStyle = '#f7b7d1'; g.beginPath(); g.arc(px(progress), py(eased), 5, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#344665'; g.lineWidth = 3; g.beginPath(); g.moveTo(300, 82); g.lineTo(550, 82); g.stroke();
  g.fillStyle = '#8fa2c5'; g.font = '12px system-ui'; g.fillText('起点', 286, 120); g.fillText('终点', 537, 120);
  g.fillText(`时间 ${(progress * 100).toFixed(0)}% · 位移 ${(eased * 100).toFixed(0)}%`, 304, 38);
  g.fillStyle = '#75e2d0'; g.shadowBlur = 18; g.shadowColor = '#75e2d0';
  g.beginPath(); g.arc(300 + eased * 250, 82, 13, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
}
const loop = demo.animate(({ time }) => {
  progress = Math.min(1, time / Number($('duration').value));
  paintEase();
  if (progress === 1) { $('status').textContent = '已到达终点。修改参数后可以再播放一次。'; return false; }
});
controls.forEach(name => $(name).addEventListener('input', paintEase));
$('start').onclick = () => {
  if (progress === 1) { loop.reset(); progress = 0; }
  loop.start(); $('status').textContent = '播放中；可以边播放边调参数。';
};
$('pause').onclick = () => { loop.pause(); $('status').textContent = '已暂停，再点开始可继续。'; };
$('reset').onclick = () => { loop.reset(); progress = 0; paintEase(); $('status').textContent = '回到起点，参数保持不变。'; };
paintEase();
```

## 例 5：弹簧追踪器

先点「开始」，再点「目标向右」。等小车停在虚线附近，点一次「轻推一下」。这次目标没动，小车却又跑出去了。把阻尼比从默认的 0.35 调到 1，再推一次，看看会来回穿过虚线几次。

可以直接点、拖画布，或者用左右键改目标。跟 [第三个例子](#例-3带交互) 用的是同一个单位质量模型，`x'' = ω²(target − x) − 2ζωx'`。刚才点「轻推一下」改的是速度，点「目标向右」改的是 `target`。

浏览器两次画面刷新之间，代码把时间分成不超过 `1/120 s` 的小段来算。轨迹最多留 80 个点，稳定后停止绘制。这里没有电机限幅、机械限位和传感器噪声，参数只用于这个小车模型。

```js run
demo.root.innerHTML = `
  <style>
    .spring-lab{padding:16px;border:1px solid #35445e;border-radius:16px;background:#101827;color:#e8efff;font:14px/1.5 system-ui}
    .spring-lab *{box-sizing:border-box}.spring-lab h3{margin:0 0 7px;font-size:17px}
    .spring-lab canvas{display:block;width:100%;max-width:640px;height:auto;margin-inline:auto;background:#091221;border-radius:12px;touch-action:none}
    .spring-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:10px 0}
    .spring-controls label{min-width:0}.spring-controls input{display:block;width:100%;accent-color:#88b8ff}
    .spring-buttons{display:flex;gap:7px;flex-wrap:wrap}.spring-lab button{padding:8px 11px;border:1px solid #536486;border-radius:8px;background:#22324c;color:#fff;cursor:pointer}
    .spring-lab :focus-visible{outline:3px solid #88b8ff;outline-offset:2px}.spring-lab p{margin:8px 0 0;color:#bac7e1;font-size:12px}
  </style>
  <section class="spring-lab"><h3>弹簧追踪器 · 拖动虚线目标</h3>
    <canvas id="spring-canvas" width="640" height="190" tabindex="0" aria-label="点击或拖动设置目标；左右方向键微调目标"></canvas>
    <div class="spring-controls">
      <label>自然频率 <output id="spring-frequency-value"></output><input id="spring-frequency" aria-label="自然频率" type="range" min="2" max="12" step="0.5" value="6"></label>
      <label>阻尼比 <output id="spring-damping-value"></output><input id="spring-damping" aria-label="阻尼比" type="range" min="0.1" max="2" step="0.05" value="0.35"></label>
    </div>
    <div class="spring-buttons"><button id="spring-start">开始</button><button id="spring-pause">暂停</button><button id="spring-reset">重置</button><button id="spring-kick">轻推一下</button><button id="spring-left">目标向左</button><button id="spring-right">目标向右</button></div>
    <p id="spring-status" role="status">设置目标后点开始；稳定后会自动停下。</p>
  </section>`;
const $ = id => demo.root.querySelector('#spring-' + id);
const canvas = $('canvas'), g = canvas.getContext('2d');
const state = { x: 0.18, v: 0, target: 0.72, quiet: 0, trail: [] };
function integrateSpring(model, delta, frequency, damping) {
  const count = Math.max(1, Math.ceil(delta * 120)), dt = delta / count;
  for (let i = 0; i < count; i++) {
    const acceleration = frequency * frequency * (model.target - model.x) - 2 * damping * frequency * model.v;
    model.v += acceleration * dt;
    model.x += model.v * dt;
  }
}
function paintSpring() {
  $('frequency-value').textContent = Number($('frequency').value).toFixed(1) + ' rad/s';
  $('damping-value').textContent = Number($('damping').value).toFixed(2);
  const px = x => 44 + x * 500;
  g.clearRect(0, 0, 640, 190);
  g.strokeStyle = '#263851'; g.lineWidth = 1;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(44 + i * 62.5, 24); g.lineTo(44 + i * 62.5, 165); g.stroke(); }
  g.strokeStyle = '#f5bdce'; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(px(state.target), 26); g.lineTo(px(state.target), 162); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#f5bdce'; g.font = '12px system-ui'; g.fillText('目标', px(state.target) - 12, 19);
  state.trail.forEach((x, i) => { g.globalAlpha = (i + 1) / state.trail.length * 0.3; g.fillStyle = '#88b8ff'; g.beginPath(); g.arc(px(x), 95, 4, 0, Math.PI * 2); g.fill(); });
  g.globalAlpha = 1; g.strokeStyle = '#7d9ecf'; g.lineWidth = 2; g.beginPath(); g.moveTo(24, 95);
  for (let i = 1; i <= 30; i++) g.lineTo(24 + (px(state.x) - 24) * i / 30, 95 + (i === 30 ? 0 : (i % 2 ? -9 : 9)));
  g.stroke(); g.fillStyle = '#88b8ff'; g.shadowBlur = 16; g.shadowColor = '#88b8ff';
  g.beginPath(); g.arc(px(state.x), 95, 13, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  g.fillStyle = '#b8c6e1'; g.font = '12px ui-monospace,monospace';
  g.fillText(`位置 ${state.x.toFixed(3)}  速度 ${state.v.toFixed(3)}  误差 ${(state.target - state.x).toFixed(3)}`, 35, 179);
}
const loop = demo.animate(({ delta }) => {
  integrateSpring(state, delta, Number($('frequency').value), Number($('damping').value));
  state.trail.push(state.x); if (state.trail.length > 80) state.trail.shift();
  state.quiet = Math.abs(state.target - state.x) < 0.001 && Math.abs(state.v) < 0.002 ? state.quiet + delta : 0;
  paintSpring();
  if (state.quiet > 0.6) { $('status').textContent = '已稳定。改变目标或轻推后，再点开始。'; return false; }
});
function setTarget(value) {
  state.target = Math.max(0.08, Math.min(0.92, value)); state.quiet = 0; paintSpring();
  if (!loop.isRunning()) $('status').textContent = '目标已修改，点开始观察追踪过程。';
}
function pointerTarget(event) {
  const rect = canvas.getBoundingClientRect();
  setTarget(((event.clientX - rect.left) / rect.width * 640 - 44) / 500);
}
canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); pointerTarget(event); };
canvas.onpointermove = event => { if (canvas.hasPointerCapture(event.pointerId)) pointerTarget(event); };
canvas.onkeydown = event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setTarget(state.target + (event.key === 'ArrowLeft' ? -0.04 : 0.04)); }
};
$('left').onclick = () => setTarget(state.target - 0.15);
$('right').onclick = () => setTarget(state.target + 0.15);
$('frequency').oninput = $('damping').oninput = () => { state.quiet = 0; paintSpring(); };
$('start').onclick = () => { state.quiet = 0; loop.start(); $('status').textContent = '追踪中，可以直接拖动目标或调参数。'; };
$('pause').onclick = () => { loop.pause(); $('status').textContent = '已暂停，位置和速度都已保留。'; };
$('kick').onclick = () => { state.v = Math.min(3, state.v + 1.2); state.quiet = 0; paintSpring(); if (!loop.isRunning()) $('status').textContent = '已施加一次速度扰动，点开始观察回弹。'; };
$('reset').onclick = () => { loop.reset(); Object.assign(state, { x: 0.18, v: 0, target: 0.72, quiet: 0, trail: [] }); paintSpring(); $('status').textContent = '已回到初始状态，参数保持不变。'; };
paintSpring();
```

## 例 6：陨石航线

现在左右移动躲陨石，护盾能扛三次，撑到 45 秒就过关。电脑上用左右键或 A、D，手机上可以按住下面的按钮，也可以直接拖画布。P 键暂停或继续，重置后要再点一次「开始」。

每撑过一整秒加 10 分，一颗陨石没撞到你、从底部飞出去再加 25 分。开局 3 秒，如果刚好躲过两颗，就应该是 80 分。

有时候机翼擦过陨石却没扣护盾，打开代码看一下就知道了。碰撞算的是两个圆之间的距离，画出来的飞船轮廓没参与计算。被撞到后还有 1.2 秒保护时间。每局的陨石随机生成，分数只保存在当前面板里。

```js run
demo.root.innerHTML = `
  <style>
    .orbit-game{padding:15px;border:1px solid #374868;border-radius:16px;background:#101827;color:#eef4ff;font:14px/1.5 system-ui}
    .orbit-game *{box-sizing:border-box}.orbit-game h3{margin:0;font-size:17px}.orbit-hud{display:flex;justify-content:space-between;gap:8px;margin:7px 0;color:#bcd0ed;font:12px/1.5 ui-monospace,monospace}
    .orbit-game canvas{display:block;width:100%;max-width:640px;height:auto;margin-inline:auto;background:#070d1b;border-radius:12px;touch-action:none}
    .orbit-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.orbit-game button{min-height:40px;padding:8px 13px;border:1px solid #516589;border-radius:9px;background:#213550;color:#fff;cursor:pointer;touch-action:none;user-select:none}
    .orbit-game :focus-visible{outline:3px solid #79e4d8;outline-offset:2px}.orbit-game p{margin:8px 0 0;color:#b9c9e2;font-size:12px}
  </style>
  <section class="orbit-game" id="orbit-panel"><h3>陨石航线 · 坚持 45 秒</h3>
    <div class="orbit-hud"><span id="orbit-score"></span><span id="orbit-time"></span><span id="orbit-lives"></span></div>
    <canvas id="orbit-canvas" width="640" height="230" tabindex="0" aria-label="陨石躲避游戏，左右方向键或拖动控制飞船"></canvas>
    <div class="orbit-actions"><button id="orbit-start">开始</button><button id="orbit-pause">暂停</button><button id="orbit-reset">重置</button><button id="orbit-left" aria-label="按住向左移动">← 向左</button><button id="orbit-right" aria-label="按住向右移动">向右 →</button></div>
    <p id="orbit-status" role="status">准备好了就点开始。方向键 / A、D 移动，P 暂停。</p>
  </section>`;
const $ = id => demo.root.querySelector('#orbit-' + id);
const canvas = $('canvas'), g = canvas.getContext('2d');
const held = new Set();
let targetX = null;
function newFlight() {
  return { mode: 'idle', elapsed: 0, lives: 3, dodged: 0, x: 320, shield: 0, spawn: 0.4, rocks: [] };
}
let game = newFlight();
function collides(x, rock) { return (x - rock.x) ** 2 + (204 - rock.y) ** 2 < (10 + rock.radius) ** 2; }
function flightScore(model) { return Math.floor(model.elapsed) * 10 + model.dodged * 25; }
function stepFlight(model, delta, direction, target, random = Math.random) {
  if (model.mode !== 'running') return;
  const steps = Math.max(1, Math.ceil(Math.min(delta, 0.05) * 120)), dt = Math.min(delta, 0.05) / steps;
  for (let i = 0; i < steps && model.mode === 'running'; i++) {
    model.elapsed = Math.min(45, model.elapsed + dt);
    model.shield = Math.max(0, model.shield - dt);
    const move = direction ? direction * 300 * dt : target === null ? 0 : Math.max(-300 * dt, Math.min(300 * dt, target - model.x));
    model.x = Math.max(15, Math.min(625, model.x + move));
    model.spawn -= dt;
    if (model.spawn <= 0) {
      if (model.rocks.length < 18) model.rocks.push({ x: 18 + random() * 604, y: -20, radius: 8 + random() * 8, speed: 70 + random() * 55 + model.elapsed * 1.2 });
      model.spawn += Math.max(0.22, 0.62 - model.elapsed * 0.007);
    }
    model.rocks = model.rocks.filter(rock => {
      rock.y += rock.speed * dt;
      if (rock.y - rock.radius > 230) { model.dodged += 1; return false; }
      if (model.shield === 0 && collides(model.x, rock)) {
        model.lives -= 1; model.shield = 1.2;
        if (model.lives === 0) model.mode = 'lost';
        return false;
      }
      return true;
    });
    if (model.elapsed >= 45 && model.mode === 'running') model.mode = 'won';
  }
}
function paintFlight() {
  g.clearRect(0, 0, 640, 230);
  for (let i = 0; i < 36; i++) {
    g.fillStyle = i % 3 ? '#314667' : '#708ba9';
    g.fillRect((i * 97 + 21) % 640, (i * 47 + game.elapsed * (12 + i % 9)) % 230, 2, 2);
  }
  game.rocks.forEach(rock => {
    g.fillStyle = '#e9a38e'; g.beginPath(); g.arc(rock.x, rock.y, rock.radius, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#8d605f'; g.beginPath(); g.arc(rock.x - 3, rock.y - 2, rock.radius * 0.28, 0, Math.PI * 2); g.fill();
  });
  g.globalAlpha = game.shield > 0 ? 0.45 + 0.5 * Math.abs(Math.sin(game.elapsed * 18)) : 1;
  g.fillStyle = '#79e4d8'; g.shadowColor = '#79e4d8'; g.shadowBlur = 14;
  g.beginPath(); g.moveTo(game.x, 188); g.lineTo(game.x - 13, 216); g.lineTo(game.x, 210); g.lineTo(game.x + 13, 216); g.closePath(); g.fill(); g.shadowBlur = 0; g.globalAlpha = 1;
  if (game.mode === 'idle' || game.mode === 'paused' || game.mode === 'won' || game.mode === 'lost') {
    g.fillStyle = '#091221d9'; g.fillRect(112, 77, 416, 68);
    g.fillStyle = '#eaf1ff'; g.font = '20px system-ui'; g.textAlign = 'center';
    g.fillText({ idle: '等待出发', paused: '航行已暂停', won: '安全抵达！', lost: '护盾耗尽，下次再来' }[game.mode], 320, 118); g.textAlign = 'left';
  }
  $('score').textContent = '得分 ' + flightScore(game);
  $('time').textContent = '剩余 ' + Math.ceil(Math.max(0, 45 - game.elapsed)) + ' s';
  $('lives').textContent = '护盾 ' + game.lives + ' / 3';
}
const loop = demo.animate(({ delta }) => {
  const direction = Number(held.has('right')) - Number(held.has('left'));
  stepFlight(game, delta, direction, targetX);
  paintFlight();
  if (game.mode === 'won' || game.mode === 'lost') {
    held.clear(); targetX = null; $('start').textContent = '再来一局';
    $('status').textContent = (game.mode === 'won' ? '挑战成功！' : '本局结束。') + ` 得分 ${flightScore(game)}，成功避过 ${game.dodged} 颗陨石。`;
    return false;
  }
});
function resetFlight() {
  loop.reset(); game = newFlight(); held.clear(); targetX = null; $('start').textContent = '开始';
  $('status').textContent = '已重置，点开始出发。'; paintFlight();
}
function startFlight() {
  if (game.mode === 'won' || game.mode === 'lost') resetFlight();
  game.mode = 'running'; loop.start(); $('status').textContent = '航行中。按 P 或暂停按钮可以休息。';
}
function pauseFlight() {
  if (game.mode !== 'running') return;
  game.mode = 'paused'; loop.pause(); held.clear(); targetX = null; paintFlight(); $('status').textContent = '已暂停，点开始继续。';
}
$('start').onclick = startFlight; $('pause').onclick = pauseFlight; $('reset').onclick = resetFlight;
$('panel').onkeydown = event => {
  const key = event.key.toLowerCase(), direction = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' }[key];
  if (direction) { event.preventDefault(); held.add(direction); targetX = null; }
  if (key === 'p' && !event.repeat) { event.preventDefault(); game.mode === 'running' ? pauseFlight() : startFlight(); }
};
$('panel').onkeyup = event => { const direction = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' }[event.key.toLowerCase()]; if (direction) held.delete(direction); };
window.addEventListener('blur', () => { held.clear(); targetX = null; });
['left', 'right'].forEach(direction => {
  const button = $(direction);
  button.onpointerdown = event => { button.setPointerCapture(event.pointerId); held.add(direction); targetX = null; };
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => held.delete(direction);
});
function steer(event) { const rect = canvas.getBoundingClientRect(); targetX = Math.max(15, Math.min(625, (event.clientX - rect.left) / rect.width * 640)); }
canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); steer(event); };
canvas.onpointermove = event => { if (canvas.hasPointerCapture(event.pointerId)) steer(event); };
paintFlight();
```

## 例 7：记忆翻牌

点「开始」，翻两张不同的牌，在它们盖回去之前按一下「暂停」。现在就算等上十秒，两张牌也还在。继续之后，它们才会用完剩下的展示时间。能不能做到这一点，正好拿来检查暂停功能写对了没有。

翻第二张算一步，翻错会展示 0.8 秒，等它们盖回去才能再选。共八对，全部一次配对成功就是 8 步。触屏直接点，键盘用 Tab 或方向键选牌，Enter 或空格翻开。每张牌都是原生按钮，重新洗牌用的是 Fisher–Yates 算法。

```js run
demo.root.innerHTML = `
  <style>
    .memory-game{padding:16px;border:1px solid #394964;border-radius:16px;background:#101827;color:#eef4ff;font:14px/1.5 system-ui}
    .memory-game *{box-sizing:border-box}.memory-game h3{margin:0;font-size:17px}.memory-hud{display:flex;gap:16px;flex-wrap:wrap;margin:6px 0 10px;color:#b9cceb;font-size:12px}
    .memory-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;max-width:420px;margin:auto}
    .memory-card{height:47px;min-width:0;border:1px solid #3c547a;border-radius:9px;background:linear-gradient(145deg,#263c61,#19253d);color:#92b2da;font:22px system-ui;cursor:pointer;transition:background .15s,transform .15s}
    .memory-card.is-open{background:#344267;color:#fff;transform:translateY(-1px)}.memory-card.is-matched{background:#173f42;border-color:#397c76;color:#a2f0d7}
    .memory-card:disabled{cursor:default;opacity:1}.memory-game :focus-visible{outline:3px solid #ecb1d5;outline-offset:2px}
    .memory-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.memory-actions button{padding:8px 14px;min-height:39px;border:1px solid #58698c;border-radius:9px;background:#263550;color:#fff;cursor:pointer}
    .memory-game p{margin:8px 0 0;color:#bccbe2;font-size:12px}@media(prefers-reduced-motion:reduce){.memory-card{transition:none}}
  </style>
  <section class="memory-game"><h3>记忆翻牌 · 找齐八对图案</h3>
    <div class="memory-hud"><span id="memory-pairs">0 / 8 对</span><span id="memory-moves">0 步</span><span id="memory-time">0 s</span></div>
    <div id="memory-grid" class="memory-grid" role="group" aria-label="十六张记忆卡片"></div>
    <div class="memory-actions"><button id="memory-start">开始</button><button id="memory-pause">暂停</button><button id="memory-reset">重新洗牌</button></div>
    <p id="memory-status" role="status">先点开始，再翻开任意两张牌。</p>
  </section>`;
const $ = id => demo.root.querySelector('#memory-' + id);
const symbols = ['🤖', '🔧', '⭐', '⚡', '🚀', '🌙', '🛰️', '🌸'];
const names = ['机器人', '扳手', '星星', '闪电', '火箭', '月亮', '卫星', '花'];
function shuffledPairs(random = Math.random) {
  const cards = [...symbols.keys(), ...symbols.keys()];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
function newMemory(random = Math.random) {
  return { cards: shuffledPairs(random), opened: [], matched: new Set(), moves: 0, time: 0, revealUntil: null, mode: 'idle' };
}
let game = newMemory(), buttons = [], lastSecond = -1;
function chooseCard(model, index) {
  if (model.mode !== 'running' || model.revealUntil !== null || !Number.isInteger(index) || model.matched.has(index) || model.opened.includes(index) || index < 0 || index >= model.cards.length) return false;
  model.opened.push(index);
  if (model.opened.length === 2) {
    model.moves += 1;
    const [a, b] = model.opened;
    if (model.cards[a] === model.cards[b]) {
      model.matched.add(a); model.matched.add(b); model.opened = [];
      if (model.matched.size === model.cards.length) model.mode = 'won';
    } else model.revealUntil = model.time + 0.8;
  }
  return true;
}
function tickMemory(model, delta) {
  if (model.mode !== 'running') return false;
  model.time += delta;
  if (model.revealUntil !== null && model.time >= model.revealUntil) {
    model.opened = []; model.revealUntil = null; return true;
  }
  return false;
}
function paintMemory() {
  buttons.forEach((button, index) => {
    const matched = game.matched.has(index), open = matched || game.opened.includes(index);
    button.textContent = open ? symbols[game.cards[index]] : '◇';
    button.classList.toggle('is-open', open); button.classList.toggle('is-matched', matched);
    button.disabled = matched;
    button.setAttribute('aria-label', `第 ${index + 1} 张，` + (open ? names[game.cards[index]] + (matched ? '，已配对' : '') : '未翻开'));
    button.setAttribute('aria-pressed', String(open));
  });
  $('pairs').textContent = game.matched.size / 2 + ' / 8 对'; $('moves').textContent = game.moves + ' 步';
  $('time').textContent = Math.floor(game.time) + ' s';
}
function selectCard(index) {
  if (!chooseCard(game, index)) return;
  paintMemory();
  if (game.mode === 'won') {
    loop.pause(); $('start').textContent = '再来一局';
    $('status').textContent = `全部找到！用了 ${game.moves} 步、${game.time.toFixed(1)} 秒。`;
  } else $('status').textContent = game.revealUntil !== null ? '这两张不同，记住它们的位置。' : game.opened.length ? '再选一张试试。' : '配对成功，继续寻找。';
}
function buildCards() {
  $('grid').textContent = '';
  buttons = game.cards.map((_, index) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'memory-card'; button.onclick = () => selectCard(index);
    button.onkeydown = event => {
      const shifts = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 };
      if (!(event.key in shifts)) return;
      event.preventDefault(); let next = index;
      for (let tries = 0; tries < 16; tries++) {
        next = (next + shifts[event.key] + 16) % 16;
        if (!buttons[next].disabled) { buttons[next].focus(); break; }
      }
    };
    $('grid').appendChild(button); return button;
  });
  paintMemory();
}
const loop = demo.animate(({ delta }) => {
  const flipped = tickMemory(game, delta), second = Math.floor(game.time);
  if (flipped || second !== lastSecond) { lastSecond = second; paintMemory(); }
  if (flipped) $('status').textContent = '卡片已盖回，继续找下一对。';
});
function resetMemory() {
  loop.reset(); game = newMemory(); lastSecond = -1; buildCards();
  $('start').textContent = '开始'; $('status').textContent = '已重新洗牌，点开始进行新一局。';
}
$('start').onclick = () => {
  if (game.mode === 'won') resetMemory();
  game.mode = 'running'; loop.start(); $('status').textContent = '找出相同的图案。暂停可以保留当前进度。';
};
$('pause').onclick = () => {
  if (game.mode !== 'running') return;
  game.mode = 'paused'; loop.pause(); $('status').textContent = '已暂停，计时和翻牌都已停止。';
};
$('reset').onclick = resetMemory;
buildCards();
```

::: tip 为什么暂停后牌不会自己翻回去
如果按下第二张牌的时候单独设一个 800 ms 的定时器，只停掉画面，定时器还会走。这里把展示时间和游戏时间交给同一个 `demo.animate(({ time, delta }) => { ... })`。`time` 是已经走过的时间，`delta` 是这一帧走了多久，单位都是秒。

刚创建的时钟停在 0。`start()` 开始，`pause()` 暂停，`reset()` 清零并暂停。重新洗牌、重画画面得自己做。回调返回 `false` 就能结束这次动画。

试着把游戏滚出屏幕，或者切到其他标签页再回来。离开的时间不会从这局里扣掉。每帧的 `delta` 也有上限，避免回来那一刻一下子补算很长一段。
:::

::: note 自己写的面板一片空白怎么办
先在第一行加 `console.log('开始绘制')`。看得到输出，就接着查画布有没有放进 `demo.root`，宽高有没有变成 0。

每个例子都跑在一个 [独立的 iframe](https://developer.mozilla.org/zh-CN/docs/Web/HTML/Reference/Elements/iframe) 里。本站只开了 `sandbox="allow-scripts"`，没开 `allow-same-origin`。在里面直接找正文的按钮，或者读取博客的 cookie、localStorage，都行不通。沙箱仍可能允许网络请求，发布前要看一遍代码会往哪里发数据。
:::

::: warn 先给循环设个上限
调试时先跑十次，打出结果再加次数。同步死循环可能连父页面一起卡住，超时提示和「重置」也得等浏览器能继续处理事件才生效。
:::

<div hidden data-study>
<!-- 前置：懂一点 JavaScript 就能改参数。只想看结果，直接点任一示例的「运行」。 -->
<!-- 路线：what-is-programming / realtime-control-loop / git-vis / 参数实验台 -->
<!-- 摘要@例-1纯计算看输出：六段耗时合计 800 微秒，留给其他环节的时间只有 200 微秒。 -->
<!-- 摘要@例-2算完画出来：比较阻尼比 0.15、0.70、1.60 的三条曲线，看看哪两条越过了目标。 -->
<!-- 摘要@例-3带交互：先固定自然频率，只调阻尼比，再对照调节时间和超调量。 -->
<!-- 摘要@例-4缓动曲线工具：拖动控制点看速度怎样变化，再复制曲线参数用于 CSS 动画。 -->
<!-- 摘要@例-5弹簧追踪器：移动目标或施加冲量，分辨弹簧恢复力和阻尼各自的作用。 -->
<!-- 摘要@例-6陨石航线：用键盘或触屏躲避陨石，留意碰撞后护盾和得分的变化。 -->
<!-- 摘要@例-7记忆翻牌：每轮翻两张牌。翻错后要等牌面复原，才能选择下一组。 -->
<!-- 讲解@budget.reduce：1-2=把一次控制周期分成串行阶段，耗时统一用微秒。；3-9=按执行顺序存入名称与时间。这里的六个值都是假设值。；10=从 0 开始累加，每轮只取数组里的第二个数。；12-13=按顺序取出阶段名和耗时。；14=每 18 微秒约画一个方块，最短也保留一格。；15-16=数字右对齐，便于横向比较各阶段。；17-18=用周期预算 1000 减去总耗时，预留 200 微秒。；19-20=超过 1000 微秒时，本轮已经错过截止时间。；21-22=总耗时大于 800 微秒但未超期时，提示余量不足两成。；23-25=刚好 800 微秒会走这个分支，仍要用实测检验。 -->
<!-- 对比@budget.reduce：310⇒550 -->
</div>
