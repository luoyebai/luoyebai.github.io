---
title: 机械臂擦桌子，桌面比预想的高了 2 毫米
slug: arm-impedance-control
date: 2026-01-22
updated: 2027-01-02
tags: [机械臂, 运动控制, 力控]
summary: 海绵在压缩，机械臂也可能跟着抬起。沿着擦桌子的动作，看阻抗、导纳和力位混合控制各管哪件事。
cover: assets/bg/cyber.jpg
thumbPos: "100% 50%"
featured: false
draft: false
archived: false
---

让机械臂拿一块海绵，从桌子这头擦到那头。轨迹已经教好了。第二天换了张桌子，桌面高了 2 毫米。

如果机械臂还沿原来的高度走，海绵就得多压下去 2 毫米。换你用手擦，手腕大概会跟着往上让一点，海绵也会比原来压得扁一点。**桌面高出来的 2 毫米，手腕和海绵各承担了多少？**

光看桌子量不出来。先盯住机械臂的手腕。

## 三种方式，输入和输出不同

假设手腕和原定轨迹之间连着一根看不见的弹簧。桌面把手腕往上顶，弹簧就往下拉。我们可以在程序里规定这根弹簧有多硬。

比如刚度设成 400 N/m，每偏离 1 毫米就多拉 0.4 N。等手腕停稳，看看它比原来的位置高多少。

| 手腕上移 | 海绵比原来多压了 | 虚拟弹簧多往下拉 |
|---:|---:|---:|
| 0 mm | 2 mm | 0 N |
| 1 mm | 1 mm | 0.4 N |
| 2 mm | 0 mm | 0.8 N |

三行都假设手腕已经停稳，手腕上移的距离加上海绵多压缩的距离，刚好是 2 毫米。最后一列只算程序里这根弹簧的增量。要知道海绵实际压着桌子多大的力，还得知道原来压了多少、海绵有多软。这里先忽略手腕转动和其他部件的变形。

从手腕偏了多少，算出该往回拉多用力，这就是一种简单的**阻抗控制**。如果手里的机械臂只接受位置指令，倒是有个力传感器可读，可以换个方向算。

| 你手上有的量 | 下一步算什么 | 常用做法 |
|---|---|---|
| 手腕的位置和速度 | 产生多大的恢复力，再换成关节力矩 | 阻抗 |
| 测得的力和期望力相差多少 | 给位置控制器的新目标 | 导纳 |
| 沿桌面要走的路径、垂直桌面要维持的力 | 哪些方向跟踪运动，哪些方向跟踪力 | 力位混合 |

前两行可以对着同一根弹簧来理解。第三行关心方向。擦桌子时，手腕愿意上下让一让，沿桌面该擦到的地方仍然要擦到。

## 先把符号与单位写对

约定向上为正。实际高度减去目标高度，得到偏差 $e=x-x_d$。手腕高了 2 毫米，就把 **+0.002 米** 代进去。弹簧给出的力是 $-400\times 0.002=-0.8$ N，负号表示向下。

现在让手腕动起来。同样在目标上方 2 毫米，手腕可能还在被顶起，也可能正往回落。希望它回到目标附近能停住，可以再加一项专门阻碍相对运动的力，叫阻尼。目标高度固定时，手腕往上走，阻尼朝下。手腕往下走，阻尼就朝上。

<details class="article-derivation">
<summary>怎样从这根弹簧写到关节力矩？</summary>

如果还想指定受到外力时手腕加速有多快，可以把期望的运动关系写成

$$M_d\ddot e+D_d\dot e+K_de=F_{ext}$$

这里 $F_{ext}$ 是环境作用在机器人上的力。质量 $M_d$ 用 kg，阻尼 $D_d$ 用 N·s/m，刚度 $K_d$ 用 N/m。左边每一项算出来都是牛顿。

只实现弹簧和阻尼时，可以先算末端的指令力，再用雅可比矩阵的转置换成关节力矩。

$$
\begin{aligned}
\mathbf F_{cmd}&=-\mathbf K\mathbf e-\mathbf D\dot{\mathbf e}\\
\boldsymbol\tau&=\mathbf J^\top\mathbf F_{cmd}+\boldsymbol\tau_{comp}
\end{aligned}
$$

$J^\top$ 在这里接收的是力。直接把加速度乘上去，单位就对不上。要让机器人表现出任意指定的惯量，还需要结合机器人本身的动力学来设计控制器。

读 [libfranka 的阻抗示例](https://frankarobotics.github.io/libfranka/0.15.0/cartesian_impedance_control_8cpp-example.html) 时，可以从输出力矩往前找误差、雅可比和补偿项。特别留意驱动已经补偿了哪些力，重力补偿重复加一次也会造成偏差。

</details>

### 先用一个滑块感受阻尼

点「运行」，再点「开始」。先让质量为 1 kg 的滑块从 0 走到 **10 毫米**。青线是它走到的位置，虚线是目标。刚度留在 16 N/m，只改阻尼比。每次改完都从头开始。

- 保持默认的 0.35，滑块第一次冲到约 **13.08 毫米**，多走了 30.8%。
- 调到 1，青线从下方靠近虚线。第 1 秒时走到了约 9.08 毫米。
- 调到 2，还是没越过虚线，可第 1 秒只走了约 6.32 毫米。阻尼大了，走向目标的过程也慢了下来。

```js run
demo.root.innerHTML = `
<style>.damping-demo{font:13px/1.5 system-ui}.damping-demo canvas{width:100%;height:auto;background:#0c1624;border-radius:12px}.damping-fields{display:flex;gap:12px;flex-wrap:wrap;margin:10px 0}.damping-fields label{flex:1;min-width:130px;display:grid;gap:3px}.damping-fields input{width:100%}.damping-actions{display:flex;gap:7px;flex-wrap:wrap}.damping-message{min-height:38px;margin:8px 0 0;font-size:12px}</style>
<section class="damping-demo" aria-label="阻尼响应实验">
 <canvas id="damping-canvas" width="640" height="180" role="img" aria-label="一厘米位置阶跃响应，青色为位置，虚线为目标"></canvas>
 <div class="damping-fields"><label>阻尼比 ζ <output id="damping-z-value"></output><input id="damping-z" aria-label="阻尼比" type="range" min="0.1" max="2" step="0.05" value="0.35"></label><label>刚度 K <output id="damping-k-value"></output><input id="damping-k" aria-label="刚度，牛顿每米" type="range" min="4" max="64" step="1" value="16"></label></div>
 <div class="damping-actions"><button id="damping-start" type="button">开始</button><button id="damping-pause" type="button" disabled>暂停</button><button id="damping-reset" type="button">重置参数</button></div>
 <p id="damping-metrics" class="demo-readout"></p><p id="damping-status" class="damping-message" role="status" aria-live="polite">用方向键或触屏调滑块，再开始观察 6 秒响应。</p>
</section>`;
const dampingNode = id => demo.root.querySelector('#damping-' + id);
const dampingCanvas = dampingNode('canvas'), dampingPaint = dampingCanvas.getContext('2d');
function newDamping() { return { x: 0, v: 0, steps: 0, time: 0, pending: 0, peak: 0, trace: [{t:0,x:0}], mode: 'ready' }; }
function dampingParameters() {
 const k = Number(dampingNode('k').value), zeta = Number(dampingNode('z').value);
 return { k, zeta, d: 2 * zeta * Math.sqrt(k) };
}
function stepDamping(s, p) {
 if (s.mode !== 'running') return;
 const dt = 0.005, target = 0.01;
 s.v += (p.k * (target - s.x) - p.d * s.v) * dt; s.x += s.v * dt;
 s.steps += 1; s.time = s.steps * dt; s.peak = Math.max(s.peak, s.x);
 if (s.steps % 4 === 0) s.trace.push({ t: s.time, x: s.x });
 if (s.steps >= 1200) s.mode = 'done';
}
let damping = newDamping();
function drawDamping() {
 const g = dampingPaint, p = dampingParameters(), mapX = t => 44 + t / 6 * 572, mapY = x => 151 - x / 0.02 * 124;
 g.clearRect(0,0,640,180); g.font='11px system-ui'; g.fillStyle='#b6c8da';
 g.fillText('位置 / mm',12,16); g.fillText('0',42,172); g.fillText('3',328,172); g.fillText('6 s',594,172);
 for (const y of [0,0.01,0.02]) {g.strokeStyle='#294052';g.beginPath();g.moveTo(44,mapY(y));g.lineTo(616,mapY(y));g.stroke();g.fillText(String(y*1000),14,mapY(y)+4);}
 g.strokeStyle='#d8b570';g.setLineDash([4,5]);g.beginPath();g.moveTo(44,mapY(0.01));g.lineTo(616,mapY(0.01));g.stroke();g.setLineDash([]);
 g.strokeStyle='#6de0c4';g.lineWidth=2;g.beginPath();damping.trace.forEach((s,i)=>{i?g.lineTo(mapX(s.t),mapY(s.x)):g.moveTo(mapX(s.t),mapY(s.x));});g.stroke();g.lineWidth=1;
 dampingNode('z-value').textContent=p.zeta.toFixed(2);dampingNode('k-value').textContent=p.k+' N/m';
 dampingNode('metrics').textContent='D = '+p.d.toFixed(2)+' N·s/m · 超调 '+(Math.max(0,damping.peak/0.01-1)*100).toFixed(1)+'% · 误差 '+(Math.abs(0.01-damping.x)*1000).toFixed(2)+' mm';
 dampingNode('pause').disabled=damping.mode!=='running'; dampingNode('start').disabled=damping.mode==='running';
 dampingNode('start').textContent=damping.mode==='paused'?'继续':'开始';
}
const dampingLoop=demo.animate(({delta})=>{
 damping.pending+=delta;const p=dampingParameters();
 while(damping.pending+1e-12>=0.005&&damping.mode==='running'){damping.pending-=0.005;stepDamping(damping,p);}
 drawDamping();if(damping.mode==='done'){dampingNode('status').textContent='6 秒记录结束。试试 ζ = 0.2、1、2，比较振荡与接近目标的速度。';return false;}
});
function resetDamping(defaults){dampingLoop.reset();if(defaults){dampingNode('z').value='0.35';dampingNode('k').value='16';}damping=newDamping();drawDamping();dampingNode('status').textContent='已准备新实验，点击开始。参数只用于简化模型。';}
dampingNode('start').onclick=()=>{if(damping.mode==='done')resetDamping(false);damping.mode='running';drawDamping();dampingNode('status').textContent='计算中；青色为真实位置，虚线为目标。';dampingLoop.start();};
dampingNode('pause').onclick=()=>{if(damping.mode!=='running')return;dampingLoop.pause();damping.mode='paused';drawDamping();dampingNode('status').textContent='已暂停，曲线与参数保留。';};
dampingNode('reset').onclick=()=>resetDamping(true);
dampingNode('z').oninput=dampingNode('k').oninput=()=>resetDamping(false);
drawDamping();
```

这个实验把海绵和桌子都拿走了，滑块只受虚拟弹簧和阻尼的作用。想看换了负载或反馈晚到时的曲线，可以去[机器人实验室](/lab/#把控制环调稳)。

## 一个可运行的一维计算

再做一次更短的实验。只取同一个位置，把速度反过来，看指令力会差多少。下面用 Python 3 标准库计算，质量换成 2 kg，刚度回到 400 N/m，阻尼比取 1。

```python
import math

def spring_damper(error_m, velocity_mps, stiffness, mass, zeta=1.0):
    if not all(math.isfinite(v) for v in (error_m, velocity_mps, stiffness, mass, zeta)):
        raise ValueError('参数必须有限')
    if mass <= 0 or stiffness < 0 or zeta < 0:
        raise ValueError('质量应为正，刚度和阻尼比不能为负')
    damping = 2.0 * zeta * math.sqrt(mass * stiffness)
    force = -stiffness * error_m - damping * velocity_mps
    return force, damping

force, damping = spring_damper(0.01, 0.02, 400.0, 2.0)
print(f'D = {damping:.3f} N·s/m, F = {force:.3f} N')
```

先运行原版，再把最后一次调用里的 `0.02` 改成 `-0.02`，也可以点代码旁的「对比」查看要改哪一处。两次算出的阻尼系数都是 56.569 N·s/m。

| 高出目标 1 cm 时 | 弹簧力 | 阻尼力 | 合力 |
|---|---:|---:|---:|
| 还在上升，+0.02 m/s | −4 N | −1.131 N | −5.131 N |
| 已经往回落，−0.02 m/s | −4 N | +1.131 N | −2.869 N |

两个位置读数一模一样。只看位置误差，很难解释为什么第二次向下拉的力小了。把速度一起记下来，就能看见阻尼在帮它减速。

这里用 $D=2\zeta\sqrt{mK}$ 计算阻尼系数，$\zeta$ 就是滑块实验里的阻尼比。这个公式适用于单个独立方向。六个方向互相耦合时，不能照着对矩阵逐项开平方，转动还涉及姿态表示和不同的单位。

## 导纳：把力反馈变成运动参考

换一台只能接收位置指令的机械臂。你算出了 −0.8 N，却没有地方填这个数。现在看手腕上的力传感器，假设桌子向上顶的力比希望的多了 2 N。下一条位置指令该往哪儿改？

手往上抬，海绵就会松一点。仍然借用刚度为 400 N/m 的虚拟弹簧，反过来做除法。假如这 2 N 的差一直保持到模型静止，参考位置会往上移 $2/400=0.005$ 米，也就是 **5 毫米**。

为什么桌面只高了 2 毫米，这里却算出 5 毫米？这一次给定的是一个持续的力差。真去擦桌子，刚抬起一点，海绵的压缩量就变了，下一次测到的力差也会变。5 毫米是用来核对单位和方向的静态结果。

<details class="article-derivation">
<summary>每次读到新的力，怎样更新位置参考？</summary>

$$
\begin{aligned}
F_{ext}-F_d&=M_d\ddot x_r+D_d\dot x_r\\
&\quad+K_d(x_r-x_0)
\end{aligned}
$$

$x_0$ 是原始参考位置，$x_r$ 是修正后准备交给位置控制器的目标。测得的外力 $F_{ext}$ 和期望力 $F_d$ 都以向上为正。把速度和加速度置零，就得到刚才那道除法。

运动中要根据实际采样间隔积分，同时限制参考位置、速度和加速度。把 $x_r$ 和实际位置画在一起。如果参考已经抬高，手腕还没动，外环可能一直在累积修正。等内环跟上，就容易一下子抬过头。此时要检查延迟、内环带宽、饱和和积分状态。

</details>

## 力位混合：先选对坐标系

把桌子的一头垫高。假如手腕还沿水平直线往前走，越靠近高处，海绵就会被压得越扁。即便力传感器的竖直读数没变，垂直桌面的力也未必没变。

在桌面上画两根箭头，一根沿着要擦的路线，另一根垂直桌面向外。沿第一根箭头检查走到了哪里，沿第二根箭头检查压了多紧。实际计算时，把测得的力投影到桌面法向，再同目标力比较。控制器可以用选择矩阵把各个方向分给力控制和运动控制。

海绵擦过桌面还有摩擦力。把测得的合力箭头直接当作桌面法向，方向就可能偏掉。需要另行核对桌面几何、标定和传感器零偏。

## 参数调试的顺序

假如日志里显示「越往前擦，力越大」，可以先把力的曲线暂时关掉，只看运动。点下面的「越界」，看看途经点 B。调低 B 点，找出末端刚好能跟上目标的高度。

```lab trajectory
```

这次实验连桌子都没有，末端也可能跟不上。遇到同样的现象，先检查目标是否可达。再把原始目标、修正目标和手腕实测位置画在一起，就能分清是哪两条曲线先分开。

回到接触实验，按顺序核对坐标方向、传感器零点、工具质量和重心补偿。比较单个方向的响应时，保留实际周期、接触力、速度和驱动饱和记录。再按允许的偏移和力的范围估算刚度，一次只改一个参数。

某个方向的刚度设成零，手腕在这个方向就少了把它拉回原位的力。拖动时这可能正合需要，同时要考虑漂移、速度和工作空间限制。能否求出雅可比的伪逆是另一个问题。

## 评价一次接触任务

擦完整张桌子，平均力刚好等于目标，结果就算好吗？如果海绵刚碰到桌子时砸得很重，随后又有一段悬了空，平均值也可能很漂亮。

把记录分成三段看。刚碰到时查峰值和超调，沿桌面走时查稳态力误差和漏擦的位置，离开时看手腕有没有突然弹起。比较两套参数要用同样的工具、工件、接触速度和高度误差范围，列出试验次数、完成时间、饱和次数和失败原因。

文中的数字只用于一维模型。实际接触还取决于工具、环境、驱动响应和保护机制，关节力矩限幅也不能直接当作末端接触力上限。

相关项目有[机械臂控制](/projects/arm-impedance-ctrl/)和[相机与手眼标定](/docs/camera-handeye-calibration/)。

<div hidden data-study>
<!-- 前置：分清位置、速度、力和力矩。复算只用 Python 3 标准库。 -->
<!-- 路线：ros-tools / parallel-ankle-kinematics / arm-impedance-ctrl / 阻抗与阻尼 -->
<!-- 摘要@三种方式输入和输出不同：桌面高出的 2 毫米由手腕上移和海绵压缩共同承担，先量手腕动了多少。 -->
<!-- 摘要@先把符号与单位写对：把位置偏差写成实际值减目标值，再核对刚度和阻尼的单位。 -->
<!-- 摘要@一个可运行的一维计算：同样偏离目标 1 厘米，离开和返回时阻尼力方向相反。 -->
<!-- 摘要@导纳把力反馈变成运动参考：恒定的 2 N 力差除以 400 N/m 得到 5 毫米的静态参考偏移，接触时力差会变。 -->
<!-- 摘要@力位混合先选对坐标系：在接触坐标系中让法向跟踪力、切向跟踪运动。 -->
<!-- 摘要@参数调试的顺序：先核对力传感器、坐标系和符号，再逐项改变刚度和阻尼。 -->
<!-- 摘要@评价一次接触任务：对照峰值接触力、误差、饱和次数和任务完成时间，保留失败样本。 -->
<!-- 符号：e=实际位置相对目标位置的偏差；x=位置，带下标时区分目标和参考；M=期望惯量；m=一维模型质量，单位为千克；D=阻尼系数，平移方向用 N·s/m；K=刚度，平移方向用 N/m；ζ=阻尼比，临界阻尼时等于 1；F=力，下标区分外力、指令力和期望力；J=末端雅可比，把关节速度映射到末端速度；τ=关节力矩，单位为 N·m -->
<!-- 讲解@def spring_damper：1=使用标准库检查数值并计算平方根。；3=接口统一使用米、米每秒和千克，阻尼比默认是 1。；4-5=拒绝无穷大和非数，避免错误值传到输出。；6-7=质量必须为正，刚度和阻尼比允许为零。；8=固定质量和刚度后，阻尼系数随阻尼比成正比。；9=恢复力反向拉回位置，阻尼项始终抵消速度。；10=返回指令力和阻尼系数，便于分别检查。；12=正偏 1 厘米且继续远离目标，两个力分量同向。；13=打印三位小数与单位。切到对比，把速度方向反过来。 -->
<!-- 对比@def spring_damper：0.01, 0.02⇒0.01, -0.02 -->
</div>
