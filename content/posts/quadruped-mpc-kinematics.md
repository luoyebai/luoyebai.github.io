---
title: 四足运控：MPC 代价函数推导与腿部正逆运动学
slug: quadruped-mpc-kinematics
date: 2026-03-08
updated: 2026-09-30
tags: [四足, 运动控制, MPC, 运动学]
summary: 拖动 MPC 权重，观察稳态误差。再从单腿运动学推到全身控制，复盘三种仿真地形上的表现。
cover: assets/uploads/5gk7m5-5gk7m5-e4275914b4.webp
featured: true
draft: false
archived: false
---

## 概述

给机器狗一个期望速度，最后发给 12 个关节的力矩是怎么算出来的？这篇笔记从宇树 Go2 Pro 的逆向分析出发，沿着运动规划、全身控制和电机驱动往下看。

### 任务清单

- 想先看曲线？打开 [MPC 交互实验](#一个可以自己拖的-mpc-例子)，把输入权重 R 拉大，再切换到增量加权，比较第 60 步的跟踪误差。
- 想自己推一遍？从 [代价函数](#公式含义) 到 [单腿正逆运动学](#机器狗运动学建模)，再看 [WBC 怎样把任务写成约束](#把任务写成约束优化)。
- 要接入控制器？核对 [MPC 和 WBC 的接口](#完整接口清单)、[电机指令](#从关节力矩到五个电机指令) 和 [状态观测器](#观测器mpc-的状态是估出来的)。
- 想看失败的地方？对照 [仿真参数](#仿真平台mujoco-ocs2-ros-2)，看 [粗糙地面的高边缘为什么跨不过去](#三种地形上的仿真结果)。

::: note 资料来源
电机混合控制、观测器、仿真链路和地形测试整理自学位论文《基于 MPC 算法的机器狗运动控制及在仿真平台中的应用研究》（2025）。原文引用的《宇树机器狗课程》PDF 是付费资料，不随文转载。
:::

---

## MPC 控制简介

### 原理概述

每个控制周期，MPC 从当前状态出发，预测接下来 $N$ 步的状态，求出一串使代价尽量小的控制量。控制器只执行第一步 $u(k)$。下一个周期拿到新状态，再把预测窗口向前移一步，重新求解。这就是滚动优化。下面用二次型代价函数推一遍。

### MPC 相关公式、代码

#### 代码实现及参考视频

- [SymPy 推导与计算代码](https://colab.research.google.com/github/luoyebai/mpc_study/blob/main/notebook/sympy_mpc.ipynb)（登录 Google 账号后可在 Colab 运行）
- [MPC 参考视频](https://www.bilibili.com/video/BV1Y44y1b7ke/)

#### 公式含义

先在一个只有两步的预测窗里算清楚每个量的位置，后面的矩阵就有了读法。用 $x_0=x(k)$ 表示刚刚观测到的状态，$u_0$ 是即将发出的第一条指令。设状态有 $n$ 个分量，输入有 $p$ 个分量。在这段预测窗内采用固定的离散线性模型，暂时忽略扰动。

$$
x_{i+1}=Ax_i+Bu_i,\qquad A\in\mathbb R^{n\times n},\quad B\in\mathbb R^{n\times p}
$$

把第一步的结果代回第二步，可以看到 $u_0$ 连续影响两步，而 $u_1$ 只影响第二步。

$$
\begin{aligned}
x_1&=Ax_0+Bu_0\\
x_2&=A^2x_0+ABu_0+Bu_1
\end{aligned}
$$

把当前状态也排在最上面，得到 $X=Mx_0+CU$。

$$
\begin{bmatrix}x_0\\x_1\\x_2\end{bmatrix}
=\underbrace{\begin{bmatrix}I\\A\\A^2\end{bmatrix}}_M x_0+
\underbrace{\begin{bmatrix}0&0\\B&0\\AB&B\end{bmatrix}}_C
\begin{bmatrix}u_0\\u_1\end{bmatrix}
$$

**为什么第一排全是零？** 现在才发出的指令无法改变已经量到的 $x_0$。写程序时可以用这一排检查索引，再检查第二排是否恰好从 $B$ 开始。

推广到 $N$ 步，$X$ 包含 $N+1$ 个状态，$U$ 包含 $N$ 个输入。$M$ 的第 $i$ 个块为 $A^i$。$C$ 有 $n(N+1)$ 行、$pN$ 列，按零起始的块索引填入

$$
C_{ij}=\begin{cases}
A^{i-1-j}B & j<i\\
0 & j\ge i
\end{cases}
$$

把每一步的目标叠成 $X^*$，记 $E=Mx_0+CU-X^*$。例如，这一节的目标固定不变，$X^*$ 就是把同一个目标向量重复 $N+1$ 次。直接惩罚输入大小时，代价写成

$$
J=E^\top\bar Q E+U^\top\bar R U
$$

| 权重 | 维度 | 这一项在比较什么 |
| --- | --- | --- |
| $Q$ | $n\times n$ | 当前到倒数第二个状态与各自目标的偏差 |
| $F$ | $n\times n$ | 预测终点与目标的偏差 |
| $R$ | $p\times p$ | 每一步输入与零的偏差 |

$\bar Q$ 是由 $N$ 个 $Q$ 和末尾一个 $F$ 组成的块对角矩阵，$\bar R$ 包含 $N$ 个 $R$。这里只用正的标量乘单位阵。给定初态时，当前这一项是常数，保留它会改变显示的总代价，但不影响最优输入。

求出整段 $U$ 后，只把第一条 $u_0$ 发给系统。下一拍重新测量状态，预测窗随之向前移动。可以对照 [OSQP 的 MPC 示例](https://osqp.org/docs/examples/mpc.html) 看带约束时怎样重复这个过程。

#### 修正稳态误差

想象一台需要持续用力才能抵消负载的执行器。即便位置已经对准，保持它的输入仍可能不为零。此时惩罚输入大小，就会在跟踪目标和减少输入之间折中。**调大 $R$ 并不必然导致发散**，也可能只让响应变慢或让最终偏差变大。

如果希望保持不变的输入不再产生这部分代价，可以改为惩罚相邻两拍的输入差。设上一拍实际执行了 $u_{-1}$，第一项必须以它为起点。

$$
\Delta U=
\begin{bmatrix}u_0-u_{-1}\\u_1-u_0\\\vdots\\u_{N-1}-u_{N-2}\end{bmatrix},
\quad J=E^\top\bar Q E+\Delta U^\top\bar R\Delta U
$$

举个单通道的例子，上一拍实际输入为 3，这次计划依次施加 4、4、2。三次增量是 1、0、−2。若 $R=1$，输入项的代价从 $4^2+4^2+2^2=36$ 变为 $1^2+0^2+(-2)^2=5$。两次用的是不同的评分规则，不能靠比较这两个数来判定控制效果。

换成增量加权能消除维持恒定输入的代价，但目标是否可达、闭环是否稳定、是否存在模型偏差仍要分别检查。可参考 [线性 MPC 的输入与输入变化率代价](https://www.mathworks.com/help/mpc/ug/optimization-problem.html)。

#### 一个具体的例子

- 状态转移方程如下：

$$
\begin{bmatrix}
x_1(k+1) \\
x_2(k+1) \\
\end{bmatrix}
=
\begin{bmatrix}
1  & 0.1 \\
-1  & -2 \\
\end{bmatrix}
\begin{bmatrix}
x_1(k) \\
x_2(k) \\
\end{bmatrix}
+
\begin{bmatrix}
0.2 & 1 \\
0.5 & 2 \\
\end{bmatrix}u(k)
$$

- 如果权重矩阵如下：

$$
Q
=
F
=
\begin{bmatrix}
100  & 0 \\
0  & 100 \\
\end{bmatrix}
\\
R
=
\begin{bmatrix}
0.1 & 0 \\
0 & 0.1 \\
\end{bmatrix}
$$

- 参考值（目标值）为：

$$
x^*
=
\begin{bmatrix}
400 \\
-400 \\
\end{bmatrix}
$$

- 不使用增量控制：

![直接加权时两路输入及其上下限](/assets/feishu/quadruped-mpc-kinematics/fig-01.webp)![直接加权时两个状态与目标虚线之间仍有间距](/assets/feishu/quadruped-mpc-kinematics/fig-02.webp)

- 使用增量控制：

![增量加权时输入的过渡过程](/assets/feishu/quadruped-mpc-kinematics/fig-03.webp)![增量加权后两个状态逐渐接近各自的目标](/assets/feishu/quadruped-mpc-kinematics/fig-04.webp)

---

## 机器狗运动学建模

![四足机器人模型的站立姿态](/assets/feishu/quadruped-mpc-kinematics/fig-05.webp)

### 参考来源与约定

下面的推导沿用 [robotsfan 的四足运动学笔记](https://www.robotsfan.com/posts/311d50f4.html)
的坐标系约定：从机身往外依次编号 $\{0\}$ 到 $\{3\}$，$\{0\}$ 固定在机身上，
$\{3\}$ 随小腿转动，足端 $P$ 在 $\{3\}$ 下的坐标恒为 $[0,0,l_3]^\top$。
旋转方向按**右手定则**确定。下文选择膝关节弯曲时角度为负的装配分支（$\theta_3 < 0$）——
这一点在写代码时最容易搞反，反了之后正运动学看着还挺正常，逆运动学就会解到机械限位外面去。

左右腿的连杆符号是**镜像**的，$l_1$ 在右腿取负、左腿取正（见下文式 (1)）。
实现里不要用两套公式，而是把符号放进参数，否则改一条腿的连杆长度就得改两份代码。

### 正运动学

![单腿三个关节轴、髋部偏置与足端坐标](/assets/feishu/quadruped-mpc-kinematics/fig-06.webp)

![从机身坐标系到小腿坐标系的变换顺序](/assets/feishu/quadruped-mpc-kinematics/fig-07.webp)

已知侧摆角 $\theta_1$、髋俯仰角 $\theta_2$ 和膝角 $\theta_3$，求足端在机身坐标系中的位置。用 $a,b$ 分别表示大腿和小腿的正长度。沿用图中的有符号偏移，两个向下的长度取负。

$$
l_1=\begin{cases}
+l_{\mathrm{abad}} & \text{左腿}\\
-l_{\mathrm{abad}} & \text{右腿}
\end{cases},
\quad l_2=-a,\quad l_3=-b \tag{1}
$$

用 $T(R,t)$ 表示先旋转再平移的齐次变换。这里的平移向量在父坐标系表达，末行始终是 $[0,0,0,1]$。

$$
\begin{aligned}
T_{01}&=T(R_x(\theta_1),0)\\
T_{12}&=T(R_y(\theta_2),0)\\
T_{23}&=T(R_y(\theta_3),[0,l_1,l_2]^\top)\\
[p_0^\top,1]^\top &=T_{01}T_{12}T_{23}[0,0,l_3,1]^\top
\end{aligned}
$$

先忽略侧摆。小腿相对机身的俯仰角是两个俯仰角之和 $\theta_2+\theta_3$。令向下的投影 $L=a\cos\theta_2+b\cos(\theta_2+\theta_3)$，再绕 $x$ 轴旋转，得到

$$
\begin{aligned}
x_p&=-a\sin\theta_2-b\sin(\theta_2+\theta_3)\\
y_p&=l_1\cos\theta_1+L\sin\theta_1\\
z_p&=l_1\sin\theta_1-L\cos\theta_1
\end{aligned}\tag{2}
$$

有个简单的自检方法。只改变侧摆角时，足端绕 $x$ 轴转，$x_p$ 必须不变。三个角都取零时应得到 $(0,l_1,-a-b)$。这是几何检查点，不要求真实关节能到达该位置。

### 逆运动学

![从正面观察单腿侧摆时足端的偏移](/assets/feishu/quadruped-mpc-kinematics/fig-08.webp)![在 yz 平面分离髋部偏置与腿长投影](/assets/feishu/quadruped-mpc-kinematics/fig-09.webp)

**第一步，解侧摆角。** 绕 $x$ 轴旋转保持 $yz$ 平面内的长度，所以 $y_p^2+z_p^2=l_1^2+L^2$。以下取足端在髋部下方、$L\ge 0$ 的分支。将旋转前的 $(l_1,-L)$ 与旋转后的 $(y_p,z_p)$ 做二维叉积和点积，就能用两个参数保留角度所在的象限。

$$
\begin{aligned}
L&=\sqrt{y_p^2+z_p^2-l_1^2}\\
\theta_1&=\operatorname{atan2}(l_1z_p+Ly_p,\ l_1y_p-Lz_p)
\end{aligned}
$$

若根号内明显为负，目标点不属于这个机构的工作空间。若两个平面向量长度都是零，位置本身无法确定侧摆角。

![从侧面观察弯膝时的大腿与小腿](/assets/feishu/quadruped-mpc-kinematics/fig-10.webp)![俯仰平面内髋、膝与足端构成的三角形](/assets/feishu/quadruped-mpc-kinematics/fig-11.webp)

**第二步，解膝角。** 去掉侧摆与横向偏置，髋到足端的距离平方为 $d^2=x_p^2+L^2$。先检查 $|a-b|\le d\le a+b$。余弦定理中三条边都要用平方，膝角则取本例的负分支。

$$
c_3=\frac{d^2-a^2-b^2}{2ab},\qquad
\theta_3=-\arccos(c_3)
$$

浮点舍入可能让 $c_3$ 在边界略微超出 $[-1,1]$。只有确认误差来自舍入时才截断。把所有越界值都截回去，会把不可达点误判为完全伸直或折叠。

**第三步，解髋俯仰角。** 足端在平面内的方向角，减去小腿弯折造成的角度偏移，就是髋角。

$$
\theta_2=\operatorname{atan2}(-x_p,L)-
\operatorname{atan2}(b\sin\theta_3,\ a+b\cos\theta_3)
$$

当 $a=b$ 且完全折叠时，足端与髋重合，髋角无法唯一确定。实际选解还需核对关节范围、与上一帧的连续性，并用正运动学回代检查位置误差。

**用一组数做往返检查。** 取左腿 $l_1=0.05$ m、$a=b=0.20$ m，三个角依次为 $0^\circ、30^\circ、-60^\circ$。两个俯仰段的水平投影恰好抵消，足端位置约为 $(0,0.05,-0.34641)$ m。代回逆解得到 $c_3=0.5$，于是膝角为 $-60^\circ$，髋角为 $30^\circ$。计算时用弧度，表格和界面显示时再换成度。

---

## 一个可以自己拖的 MPC 例子

这个实验用前面同一组 $A$ 和 $B$，连续执行 60 个控制周期。先固定预测步数 $N=8$，让输入权重 $R$ 从 0.1 增至 1。记下第 60 步的跟踪误差，再勾选“用输入增量加权”。注意观察哪一条输入还在变化，以及状态离目标有多远。

代码把两类代价都写成加权最小二乘问题。直接加权时，输入行取每拍的绝对输入。增量加权时，第一拍减去上一拍实际执行的输入，后面各拍做相邻差分。对增广矩阵做平面旋转再回代，就能求得整段绝对输入。面板只演示无约束情况，历史图中的输入上下限没有加入求解器。

运行后先点「设为基准」，再切换加权方式。对照图可以分别查看两个状态和两路输入。「历史」会保留最近 12 组参数，复制链接能把两次计算的参数一起分享给读者。

两组结果的代价值不能直接比较。第 60 步的误差也只能说明这一刻偏离多少，曲线还在变化时，不能把它当作稳态误差。

```js run
// ===== 第一部分：模型与求解器 =====
// 状态转移 x(k+1) = A x(k) + B u(k)，用的是前面「一个具体的例子」里那组矩阵
var A = [[1, 0.1], [-1, -2]];
var B = [[0.2, 1], [0.5, 2]];
var TARGET = [400, -400];
var STEPS = 60;                 // 闭环仿真步数
var N = 8, Q = 100, F = 100, R = 0.1, incremental = false;

// —— 矩阵运算——
function zeros(r, c) { var m = []; for (var i = 0; i < r; i++) { var w = []; for (var j = 0; j < c; j++) w.push(0); m.push(w); } return m; }
function mul(X, Y) {
  var n = X.length, k = Y.length, p = Y[0].length, o = zeros(n, p);
  for (var i = 0; i < n; i++) for (var t = 0; t < k; t++) {
    var v = X[i][t]; if (!v) continue;
    for (var j = 0; j < p; j++) o[i][j] += v * Y[t][j];
  }
  return o;
}
function add(X, Y) { return X.map(function (r, i) { return r.map(function (v, j) { return v + Y[i][j]; }); }); }

// —— 预测矩阵：X = M x(k) + C U(k)，X 有 n(N+1) 行、U 有 Np 行 ——
// x(i|k) = A^i x(k) + Σ_{j<i} A^(i-1-j) B u(j)
// C 的第 i 行、第 j 块是 **A^(i-1-j)B**，不是 A^(i-j)B。幂次整体错一位，
// 解出来的控制量会指数发散 —— 曲线看着像「算出来了」，数值却已经是 1e+72。
// 先把 A 的各次幂算好再填，比在循环里边乘边填不容易错。
function buildMC(N) {
  var n = 2, p = 2, rows = n * (N + 1);
  var M = zeros(rows, n), C = zeros(rows, N * p);
  var P = [];                                     // P[k] = A^k
  P[0] = [[1, 0], [0, 1]];
  for (var k = 1; k <= N; k++) P[k] = mul(A, P[k - 1]);

  for (var i = 0; i <= N; i++) {
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) M[i * n + r][c] = P[i][r][c];
    for (var j = 0; j < i; j++) {                 // u(j) 对 x(i) 的贡献
      var blk = mul(P[i - 1 - j], B);
      for (r = 0; r < n; r++) for (c = 0; c < p; c++) C[i * n + r][j * p + c] = blk[r][c];
    }
  }
  return { M: M, C: C, rows: rows };
}

// 把权重的平方根乘进各行，得到 min ||H U - b||²。
// 直接求每个时刻的绝对输入。差分只改变代价里的输入行。
function solveMPC(x, previous) {
  const mc = buildMC(N);
  const H = mc.C.map((row, i) => {
    const scale = Math.sqrt(i < 2*N ? Q : F);
    const rhs = TARGET[i % 2] - mc.M[i][0]*x[0] - mc.M[i][1]*x[1];
    return [...row, rhs].map(v => scale*v);
  });
  for (let i = 0; i < 2*N; i++) {
    const row = Array(2*N + 1).fill(0);
    row[i] = Math.sqrt(R);
    if (incremental) {
      if (i >= 2) row[i-2] = -row[i]; // 同一通道的前一拍
      else row[2*N] = row[i] * (previous ? previous[i] : 0);
    }
    H.push(row);
  }
  // Givens 旋转消掉对角线以下的元素，最后一列是右端项。
  // 对增广矩阵一起操作，避免显式构造逆矩阵。
  const n = 2*N;
  for (let col = 0; col < n; col++) {
    const pivot = H[col];
    for (let j = col+1; j < H.length; j++) {
      const row = H[j];
      if (row[col] === 0) continue;
      const norm = Math.hypot(pivot[col], row[col]);
      const c = pivot[col]/norm, s = row[col]/norm;
      for (let i = col; i <= n; i++) {
        const a = pivot[i], b = row[i];
        pivot[i] = c*a + s*b;
        row[i] = c*b - s*a;
      }
    }
  }
  const U = Array(n);
  for (let i = n-1; i >= 0; i--) {
    let rhs = H[i][n];
    for (let j = i+1; j < n; j++) rhs -= H[i][j]*U[j];
    U[i] = rhs/H[i][i];
  }
  return U;
}

function advance(x, u) {
  return A.map((a,i) => a[0]*x[0] + a[1]*x[1] + B[i][0]*u[0] + B[i][1]*u[1]);
}

// 逐拍代入预测状态。状态项包含当前拍，最后一拍单独使用 F。
function horizonCost(x, previous, U) {
  const error = state => (state[0]-TARGET[0])**2 + (state[1]-TARGET[1])**2;
  let cost = 0;
  for (let i = 0; i < N; i++) {
    const u = U.slice(2*i, 2*i+2);
    const d = incremental ? u.map((v,j) => v-previous[j]) : u;
    cost += Q*error(x) + R*(d[0]**2 + d[1]**2);
    x = advance(x, u);
    previous = u;
  }
  return cost + F*error(x);
}

function simulate() {
  let x = [0,0], previous = [0,0];
  const h = { x1:[0], x2:[0], u1:[], u2:[], initialCost:0 };
  for (let k = 0; k < STEPS; k++) {
    const U = solveMPC(x, previous);
    if (k === 0) h.initialCost = horizonCost(x, previous, U);
    previous = U.slice(0,2); // 只有这两个量实际施加到了系统
    x = advance(x, previous);
    h.x1.push(x[0]); h.x2.push(x[1]);
    h.u1.push(previous[0]); h.u2.push(previous[1]);
  }
  return h;
}

// @notebook mpc
// ===== 第二部分：接到界面上 =====
// 这段跑在沙箱 iframe 里（allow-scripts、不给 same-origin），
// 所以整块代码必须是自包含的：变量、样式、画布、面板都在这里建。
// 「自包含」也包括样式 —— 站点自己的 components.css 不在这个文档里，
// 不自己塞一份 <style> 的话，滑块和读数就是浏览器默认长相。
var style = document.createElement('style');
style.textContent =
  '.mpc{display:flex;flex-direction:column;gap:10px}' +
  '.mpc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:6px 14px}' +
  '.mpc-grid label{display:flex;align-items:center;gap:8px;font-size:12px;' +
    'color:var(--text-3,#9aa3b2);white-space:nowrap}' +
  '.mpc-grid output{min-width:3.2em;text-align:right;font-family:ui-monospace,monospace;' +
    'font-size:12px;color:var(--accent,#ff9d5c)}' +
  '.mpc-grid input[type=range]{flex:1 1 auto;min-width:0;accent-color:var(--accent,#ff9d5c)}' +
  '.mpc-check{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--text-3,#9aa3b2)}' +
  '.mpc-check input{accent-color:var(--accent,#ff9d5c)}' +
  '.mpc-canvas{width:100%;height:clamp(330px,54vw,410px);max-width:100%;border-radius:8px;' +
    'border:1px solid var(--border,rgba(255,255,255,.12))}' +
  '.mpc-readout{font-family:ui-monospace,monospace;font-size:12px;line-height:1.7;' +
    'color:var(--text-2,#c6c1be)}' +
  '.mpc-readout b{color:var(--text,#f4f3f3)}' +
  '.mpc-warn{color:var(--accent-2,#7aa2ff)}';
document.head.appendChild(style);

var panel = document.createElement('div');
panel.className = 'mpc';
panel.innerHTML =
  '<div class="mpc-grid">' +
    '<label>预测步数 N<output data-out="N">8</output><input type="range" min="1" max="25" step="1" value="8" data-p="N"></label>' +
    '<label>状态权重 Q<output data-out="Q">100</output><input type="range" min="1" max="400" step="1" value="100" data-p="Q"></label>' +
    '<label>末端权重 F<output data-out="F">100</output><input type="range" min="1" max="400" step="1" value="100" data-p="F"></label>' +
    '<label>输入权重 R<output data-out="R">0.10</output><input type="range" min="0.01" max="5" step="0.01" value="0.1" data-p="R"></label>' +
    '<label>目标 x₁*<output data-out="t1">400</output><input type="range" min="-500" max="500" step="10" value="400" data-p="t1"></label>' +
    '<label>目标 x₂*<output data-out="t2">-400</output><input type="range" min="-500" max="500" step="10" value="-400" data-p="t2"></label>' +
  '</div>' +
  '<label class="mpc-check"><input type="checkbox" data-p="inc"> 用输入增量加权（ΔU 而非 U）</label>' +
  '<canvas class="mpc-canvas" role="img" aria-label="上图是两个状态和虚线目标，下图是每个时刻实际施加的两路控制输入。图后列出第 60 步的误差。"></canvas>' +
  '<div class="mpc-readout"></div>';
demo.root.appendChild(panel);

var cv = panel.querySelector('canvas'), cx = cv.getContext('2d');
var readout = panel.querySelector('.mpc-readout');

function cssv(n, fb) {
  var s = getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  return s || fb;
}
var C1 = cssv('--accent', '#ff9d5c'), C2 = cssv('--accent-2', '#7aa2ff');
var C3 = cssv('--tok-string', '#98c379'), C4 = cssv('--tok-number', '#d19a66');
var GRID = cssv('--border', 'rgba(255,255,255,.12)'), TXT = cssv('--text-3', '#8b93a7');

function plot(h) {
  var W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  var ratio = Math.min(3, window.devicePixelRatio || 1);
  cv.width = Math.round(W * ratio);
  cv.height = Math.round(H * ratio);
  cx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  var pad = 46, top = 36, gap = 57;
  var topH = (H - top - 30 - gap) / 2, botY = top + topH + gap;
  cx.font = '12px system-ui, sans-serif';

  function range(lists) {
    var lo = Infinity, hi = -Infinity;
    lists.forEach(function (d) { d.forEach(function (v) { if (v < lo) lo = v; if (v > hi) hi = v; }); });
    if (!isFinite(lo)) { lo = -1; hi = 1; }
    if (hi - lo < 1e-9) hi = lo + 1;
    var m = (hi - lo) * 0.1;
    return { lo: lo - m, hi: hi + m };
  }
  function axes(y, hgt, rg, title) {
    var n = Math.max(2, h.x1.length - 1);
    cx.strokeStyle = GRID; cx.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      var yy = y + hgt * i / 4;
      cx.beginPath(); cx.moveTo(pad, yy); cx.lineTo(W - 18, yy); cx.stroke();
      cx.fillStyle = TXT; cx.textAlign = 'right';
      cx.fillText((rg.hi - (rg.hi - rg.lo) * i / 4).toFixed(0), pad - 8, yy + 4);
    }
    function X(k) { return pad + (W - pad - 18) * (k / n); }
    cx.textAlign = 'left';
    title.forEach(function (item, i) {
      var x = 12 + 56*i;
      cx.fillStyle = item[1]; cx.fillRect(x, y - 19, 13, 3);
      cx.fillStyle = TXT; cx.fillText(item[0], x + 18, y - 13);
    });
    cx.textAlign = 'center';
    for (var k = 0; k < n; k += 15) cx.fillText(String(k), X(k), y + hgt + 19);
    cx.textAlign = 'right'; cx.fillText(n + ' 步', W - 10, y + hgt + 19);
    return X;
  }
  function line(X, data, rg, y, hgt, colour) {
    cx.strokeStyle = colour; cx.lineWidth = 2; cx.beginPath();
    data.forEach(function (val, k) {
      var yy = y + hgt * (1 - (val - rg.lo) / (rg.hi - rg.lo));
      k ? cx.lineTo(X(k), yy) : cx.moveTo(X(k), yy);
    });
    cx.stroke();
  }

  var rs = range([h.x1, h.x2, TARGET]);
  var X1 = axes(top, topH, rs, [['x₁', C1], ['x₂', C2]]);
  cx.fillStyle = TXT; cx.textAlign = 'right'; cx.fillText('虚线为目标值', W - 12, top - 13);
  cx.strokeStyle = TXT; cx.setLineDash([4, 4]); cx.lineWidth = 1;
  TARGET.forEach(function (tv) {
    var yy = top + topH * (1 - (tv - rs.lo) / (rs.hi - rs.lo));
    cx.beginPath(); cx.moveTo(pad, yy); cx.lineTo(W - 18, yy); cx.stroke();
  });
  cx.setLineDash([]);
  line(X1, h.x1, rs, top, topH, C1);
  line(X1, h.x2, rs, top, topH, C2);

  var ru = range([h.u1, h.u2]);
  var X2 = axes(botY, topH, ru, [['u₁', C3], ['u₂', C4]]);
  // 第 k 次施加的输入保持到第 k+1 个时刻，最后一段是 [59,60)。
  [h.u1, h.u2].forEach(function (values, i) {
    cx.strokeStyle = i ? C4 : C3; cx.lineWidth = 2; cx.beginPath();
    values.forEach(function (v, k) {
      var y = botY + topH * (1 - (v - ru.lo) / (ru.hi - ru.lo));
      if (k) cx.lineTo(X2(k), y); else cx.moveTo(X2(k), y);
      cx.lineTo(X2(k + 1), y);
    });
    cx.stroke();
  });
}

var historyForPlot;
function run() {
  var h = simulate();
  historyForPlot = h;
  plot(h);
  var e1 = Math.abs(h.x1[h.x1.length - 1] - TARGET[0]);
  var e2 = Math.abs(h.x2[h.x2.length - 1] - TARGET[1]);
  recordMPC(h, false);
  readout.innerHTML =
    '代价 J(k=0) = <b>' + h.initialCost.toFixed(0) + '</b>　·　第 60 步误差 |x₁−x₁*| = <b>' +
    e1.toFixed(1) + '</b>，|x₂−x₂*| = <b>' + e2.toFixed(1) + '</b>　·　' +
    (incremental ? '增量加权 ΔU' : '直接加权 U') +
    (e1 > 1 || e2 > 1
      ? '<br><span class="mpc-warn">在相同权重下切换加权方式，比较第 60 步的偏差和输入变化。</span>'
      : '');
}

panel.querySelectorAll('[data-p]').forEach(function (el) {
  el.addEventListener('input', function () {
    var k = el.getAttribute('data-p');
    if (k === 'inc') incremental = el.checked;
    else if (k === 't1') TARGET[0] = parseFloat(el.value);
    else if (k === 't2') TARGET[1] = parseFloat(el.value);
    else if (k === 'N') N = parseInt(el.value, 10);
    else if (k === 'Q') Q = parseFloat(el.value);
    else if (k === 'F') F = parseFloat(el.value);
    else if (k === 'R') R = parseFloat(el.value);
    var out = panel.querySelector('[data-out="' + k + '"]');
    if (out) {
      out.textContent = k === 'R' ? R.toFixed(2)
        : k === 't1' ? String(TARGET[0]) : k === 't2' ? String(TARGET[1])
        : String(k === 'N' ? N : k === 'Q' ? Q : F);
    }
    run();
  });
});

function recordMPC(h, reference) {
  if (!demo.record) return;
  // 60 个实际控制输入产生 61 个状态，末行没有下一拍指令。
  const rows = h.x1.map((x,i) => [i,x,h.x2[i],h.u1[i] ?? null,h.u2[i] ?? null]);
  demo.record({params:[N,Q,F,R,TARGET[0],TARGET[1],Number(incremental)], reference, rows,
    metrics:[Math.abs(h.x1.at(-1)-TARGET[0]),Math.abs(h.x2.at(-1)-TARGET[1]),h.initialCost]});
}
function restoreMPC(values) {
  [N,Q,F,R,TARGET[0],TARGET[1]] = values;
  incremental = Boolean(values[6]);
  ['N','Q','F','R','t1','t2'].forEach((name,i) => {
    panel.querySelector('[data-p="'+name+'"]').value = values[i];
    panel.querySelector('[data-out="'+name+'"]').textContent = name === 'R' ? R.toFixed(2) : values[i];
  });
  panel.querySelector('[data-p="inc"]').checked = incremental;
}
if (demo.notebook?.reference) {
  restoreMPC(demo.notebook.reference);
  recordMPC(simulate(), true);
}
if (demo.notebook?.params) restoreMPC(demo.notebook.params);
// 只重绘，不在每次屏幕尺寸变化时重复求解 60 轮 MPC。
if (window.ResizeObserver) {
  new ResizeObserver(() => requestAnimationFrame(() => plot(historyForPlot))).observe(cv);
} else if (window.addEventListener) {
  window.addEventListener('resize', () => plot(historyForPlot));
}
run();

// ===== 第三部分：自检 =====
// 把解析解 U 代回 X = M x + C U，再和逐拍递推同一组 U 得到的状态比一遍。
// 纯看曲线是发现不了建模错误的 —— 幂次错一位时曲线照样画得出来，
// 只是数值已经发散到 1e+72。这个残差必须是小量。
(function selfCheck() {
  var x0 = [0, 0], U = solveMPC(x0, null);
  var mc = buildMC(N);
  var eta = 0, worst = 0;
  var man = x0.slice();
  for (var i = 0; i < N; i++) {                    // 逐步递推
    var u = [U[i * 2], U[i * 2 + 1]];
    man = [A[0][0] * man[0] + A[0][1] * man[1] + B[0][0] * u[0] + B[0][1] * u[1],
           A[1][0] * man[0] + A[1][1] * man[1] + B[1][0] * u[0] + B[1][1] * u[1]];
    var pred = add(mul(mc.M, [[x0[0]], [x0[1]]]),
                   mul(mc.C, U.map(function (v) { return [v]; })));
    var d = Math.max(Math.abs(pred[(i + 1) * 2][0] - man[0]),
                     Math.abs(pred[(i + 1) * 2 + 1][0] - man[1]));
    var scale = Math.max(1, Math.abs(man[0]), Math.abs(man[1]));
    eta = Math.max(eta, d / scale);
    worst = Math.max(worst, d);
  }
  window.__mpcCheck = { rel: eta, abs: worst, N: N, nrm: Math.hypot(U[0], U[1]) };
  console.log('预测矩阵自检：相对残差 ' + eta.toExponential(2) +
              '，绝对残差 ' + worst.toExponential(2) +
              (eta < 1e-9 ? ' ✓' : ' ✗ 建模有问题'));
})();


```

默认参数下可以用这组数核对实现。预测步数 8，状态和末端权重都为 100，输入权重 0.1，目标为 (400, −400)。直接加权时，第 60 步的状态约为 (442.21, −264.85)。只切换到增量加权，同一步的状态约为 (400.00, −400.00)。这些数字属于上面的无约束算例。

## WBC 控制简介

MPC 给出的是作用于质心的合力与合力矩。一台四足机器人有 12 个关节，从「机身要受多大的力」
到「每个关节出多少力矩」之间还差一步 —— 这一步就是全身控制（WBC）。

### 浮动基座模型

四足没有固定基座，机身自己就有 6 个自由度，所以广义坐标要写成
$\mathbf{q} = [\mathbf{q}_b^\top, \mathbf{q}_j^\top]^\top$，其中 $\mathbf{q}_b \in \mathbb{R}^6$
是机身位姿、$\mathbf{q}_j \in \mathbb{R}^{12}$ 是关节角。运动方程：

$$\mathbf{M}(\mathbf{q})\ddot{\mathbf{q}} + \mathbf{h}(\mathbf{q}, \dot{\mathbf{q}}) = \mathbf{S}^\top \boldsymbol{\tau} + \sum_i \mathbf{J}_{c_i}^\top \mathbf{f}_i$$

- $\mathbf{h}$ 收拢了科氏力、离心力与重力；
- $\mathbf{S} = [\mathbf{0}_{12\times6}\ \ \mathbf{I}_{12}]$ 是选择矩阵 —— 关节电机只能在
  $\mathbf{q}_j$ 这 12 维上出力，机身那 6 维**没有直接驱动**，只能靠足端接触力
  $\mathbf{f}_i$ 间接推动。这一条是腿式控制与机械臂最本质的区别；
- $\mathbf{J}_{c_i}$ 是第 $i$ 个接触点的雅可比。

理想静止接触还要求接触点不滑动、不弹跳，即加速度约束：

$$\mathbf{J}_{c_i}\ddot{\mathbf{q}} + \dot{\mathbf{J}}_{c_i}\dot{\mathbf{q}} = \mathbf{0}$$

### 把任务写成约束优化

WBC 的通用形式是：找到一个 $\ddot{\mathbf{q}}$、$\boldsymbol{\tau}$、$\mathbf{f}$，
在满足动力学与接触约束的前提下，尽量完成若干条任务。

| 约束 | 数学形式 | 物理含义 |
|---|---|---|
| 浮动基座动力学 | 上面第一式 | 力与加速度必须自洽 |
| 接触不滑动 | 上面第二式 | 支撑脚在惯性系里不动 |
| 摩擦锥 | $\sqrt{f_x^2+f_y^2} \le \mu f_z,\ f_z \ge 0$ | 脚不打滑、只能推不能拉 |
| 力矩上限 | $\lvert\tau_j\rvert \le \tau_j^{\max}$ | 电机能力边界 |
| 关节限位 | $\mathbf{q}_j^{\min} \le \mathbf{q}_j \le \mathbf{q}_j^{\max}$ | 机械行程 |

圆形摩擦锥可写成二阶锥约束。为了用线性不等式描述它，可以取内接的多棱锥。这样会排除一部分本来可行的切向力。观察到跟踪误差时，先看哪一条近似约束被触发。仅凭求解结果达到上限，无法断定足端已在滑动。

**怎样处理任务冲突？** 可以把质心、机身姿态和摆动足跟踪放在主要任务里，把关节姿态正则化放在次要任务里。加权求和允许两者互相补偿。若需要严格的优先级，可分层求解，在后续层中保留上一层已经达到的最优任务值。对于线性等式任务，也可以在主要任务的零空间内寻找次要任务的解。

### 一个容易踩的坑：接触计划与求解频率不匹配

举例来说，若 WBC 运行在 1 kHz，MPC 每秒更新 100 次，一份计划就要供约 10 次全身控制计算使用。假设摆动足在第 4 拍提前触地，后面 6 拍即便时间戳仍有效，接触假设也可能已经失效。先核对力传感器、估计器与接触标志的时序，再检查接触切换、重新规划与求解失败时的处理逻辑。

---

## 机器狗MPC-WBC控制原理

把两层接起来，关键在于**分清谁负责什么**：

| 层 | 频率 | 输入 | 输出 |
|---|---|---|---|
| 步态 / 落脚点规划 | 5 ~ 20 Hz | 期望速度、地形 | 接触序列、落脚点 |
| MPC | 30 ~ 100 Hz | 接触序列、机身状态 | 质心轨迹、接触力、机身姿态参考 |
| WBC | 500 ~ 1000 Hz | MPC 参考 + 关节实测 | 12 个关节力矩 |
| 电机驱动 | 1 ~ 5 kHz | 关节力矩 | 电流环 |

### 单刚体 MPC 的简化边界

MPC 层用单刚体模型：把整台机器人当成一个质量集中在质心的刚体，
腿只提供力，不考虑腿自身的惯量与动力学。写成状态空间：

$$\dot{\mathbf{x}} = \mathbf{A}\mathbf{x} + \mathbf{B}\mathbf{u},\qquad
\mathbf{x} = [\boldsymbol{\Theta}^\top, \mathbf{p}^\top, \boldsymbol{\omega}^\top, \dot{\mathbf{p}}^\top]^\top,\qquad
\mathbf{u} = [\mathbf{f}_1^\top, \dots, \mathbf{f}_4^\top]^\top$$

- 机身姿态用欧拉角、并忽略角速度与欧拉角速率的差异（小角度下近似成立）；
- 忽略腿摆动对整机角动量的贡献；
- 接触位置和接触序列**固定**，由上一层给定。

这些近似在 Trot 步态、中低速下足够用。一旦步频变高、腿摆得快，
或者要做一个大幅度的跳跃，被忽略的角动量项就不再是小量，
表现为机身姿态跟踪持续有稳态偏差 —— 这时候要么把腿的动力学补回模型，
要么把姿态环交给 WBC 单独管。

### 为什么力与加速度要分开求解

联合优化可以同时考虑接触力和全身加速度，但也要在多个预测步上处理更多变量和约束。分层实现允许规划器使用较长的预测窗，全身控制器则用最新状态在当前拍检查动力学与关节约束。

两层之间要传递接触力、轨迹、接触计划和时效信息。即使上层已经施加摩擦约束，下层若重新分配力，仍需检查实际求解结果。预测步数还受可用计算时间约束。

### 完整接口清单

只传接触力是不够的，接收方必须能判断参考是否还有效：

```text
Plan
  stamp            // 生成时刻
  valid_until      // 有效期，超期即作废
  frame_id         // 参考所在坐标系
  contact_mask     // 这一帧哪些脚应当支撑
  com_traj         // 预测窗内的质心轨迹
  base_pose_ref    // 机身姿态参考
  contact_forces   // 各支撑脚的力
  solver_status    // 求解器状态：ok / infeasible / timeout
  residuals        // 各任务的残差
```

超期与求解失败都要进入**可观测的状态转换**，而不是悄悄沿用上一帧：
把旧解当万能后备方案，出问题时现场没有任何线索。
规划与控制还必须共用同一个时间基准 —— 一边用传感器时间戳、一边用本地墙上时间，
是这类系统里最难查的一类抖动。

### 怎么调

1. **先核对站立任务。** 固定质心和姿态参考，检查支撑脚、时钟、状态估计、模型与约束残差。
2. **再调 MPC 权重。** 先明确输入代价惩罚的是绝对值还是相邻拍差值，再比较误差、输入变化和求解时间。
3. **最后加入步态。** 每次只改变支撑重叠时间、抬脚高度或机身高度中的一项，记录足端跟踪误差、关节饱和与机身姿态。

继续阅读：[早期步态调参笔记](/posts/legacy-gait-tuning/) 里那些「调参数之前先做什么」的检查，
放在这里同样成立；[运控回路的实时性](/posts/realtime-control-loop/) 讨论上面那张频率表
为什么需要同时记录周期与数据年龄。

---

<div id="电机不是只能力矩一个接口"></div>

## 从关节力矩到五个电机指令

WBC 求得了关节力矩，驱动器内部的电流环怎样接到这条指令？以这里使用的 Go2 关节接口为例，控制器一次下发五个量。前馈力矩直接给出期望出力，另外四项决定关节偏离目标角度和角速度时，驱动器要补多少力矩。

| 指令 | 含义 |
|---|---|
| $\tau_{ff}$ | 前馈力矩 |
| $q_{des}$ | 期望角度 |
| $\dot{q}_{des}$ | 期望角速度 |
| $K_p$ | 位置刚度 |
| $K_d$ | 阻尼系数 |

在这个接口中，控制器把它们合成为力矩，底层再交给永磁同步电机的 FOC 电流环：

$$\tau = \tau_{ff} + K_p\,(q_{des} - q) + K_d\,(\dot{q}_{des} - \dot{q})$$

这个形式的价值在于**一套接口能覆盖好几种控制**：把 $K_p,K_d$ 置零就退化成纯力矩控制，
把 $\tau_{ff}$ 置零会留下位置和速度反馈，只给 $K_p$ 就是刚度控制（阻抗控制的雏形）。
换控制方式不用换接口，这也是为什么上层可以随时在「MPC/WBC 出力矩」和
「直接把姿态参考下给电机的刚度」之间做取舍。

![力位速混合控制框图](/assets/paper/quadruped-mpc/mix-control-block.webp) ![前馈 + PD 反馈的追踪曲线](/assets/paper/quadruped-mpc/mix-control-tracking.webp)

左图是这 5 个量的合成关系（设定角度经 $K_p$、设定速度经 $K_d$、再加设定力矩），
右图是 Simulink 里单独跑一遍三种方案的结果（横轴时间、纵轴关节角，四条曲线分别是
`desired` / `PID` / `feedforward-feedback` / `feedforward`）：

- **只用前馈**：给定轨迹一动就跟不上，误差一路攒着，最后落到参考曲线下面；
- **只用 PID 反馈**：起步滞后，追上了还会过冲；
- **前馈 + 反馈**：动态跟踪误差最小 —— 所以底层用的就是这一种。

> **仿真里必须把这一层建出来，不能直接把力矩灌进关节。** 直接灌力矩的关节，
> 位置环是「理想」的：没有 PD 的延迟、没有饱和、没有摩擦，仿真里调好的 $K_p$ 拿到
> 实机上根本不是一回事。反过来说，实机调试时如果关节发烫、跟随发飘，
> 先怀疑的是这 5 个量配得对不对，而不是 MPC 的权重。

## 观测器：MPC 的状态是估出来的

前面 MPC 的状态 $\mathbf{x}$ 里有姿态、角速度、质心速度。这些量在仿真里可以随便取真值，
真机上却**没有一个是直接测出来的**：编码器只给关节角度，IMU 只给加速度和角速度。
所以观测器不是"锦上添花"，它直接决定 MPC 拿到的初值有多脏。

**腿部电机观测器。** 单个电机有三个可测量：角度 $q$、速度 $\dot q$、力矩 $\tau$。
状态转移里角度由速度积分得到，力矩又来自下面那一层的混合控制指令 ——
所以观测模型和真实的状态转移并不是同一个东西，这里只按最基础的形式建，
把和传感器数据怎么融合留给下一层（EKF）。

**IMU 提供什么？** 陀螺仪给出角速度测量，加速度计给出比力。即使机身静止也要处理重力和零偏。举例来说，若某一轴的角速度测量多出 0.1°/s，单独积分 60 秒就会积累约 6° 的角度误差。

**扩展卡尔曼滤波（EKF）。** 先用过程模型预测，再用测量与预测之差修正状态。接触可靠、足端近似静止时，可以利用关节运动学提供额外的速度约束。若脚在打滑，仍把零速度假设当成精确观测，估计就会被拉偏。把零偏加入状态只是第一步，还要有能区分零偏和真实运动的独立信息。

先在一维位置测量上看清增益的作用。保持噪声样本不变，逐渐增大测量方差 R，观察第 5 秒的位置突变要经过多久才能反映到估计值上。这里用标量卡尔曼滤波，方便单独观察这一步。

```lab kalman
```

## 仿真平台：MuJoCo + OCS2 + ROS 2

MuJoCo 是 Multi-Joint dynamics with Contact 的缩写，一个面向接触动力学的通用物理引擎：
场景写成 XML，用 C API 驱动，自带 OpenGL 可视化界面。选它的原因是腿式机器人的难点
几乎全在**接触**上（触地、打滑、冲击），而这正是它的设计目标。

验证分两步走：

1. **先不带仿真，只验规划。** 用 rviz2 + OCS2 跑 MPC：需要的东西只有机器人的描述文件
   和一组控制器参数，看质心轨迹、足端轨迹与接触力序列是否合理 ——
   这一步把"控制器本身写没写对"和"仿真接口通不通"分开，出问题不至于两处一起查。
2. **再接仿真。** 用 `unitree_sdk`（DDS）把 12 个关节的混合控制指令发给 MuJoCo 里的 Go2，
   同时从仿真里读回关节与 IMU 数据。**这一份接口在真机上就是发给电机的同一份** ——
   把底层控制和传感器读取封进 ROS 2 的 `hardware_interface`、在 URDF 里注册好之后，
   上层控制器不需要知道自己连的是仿真还是真机。

![Unitree SDK 与 MuJoCo 的交互方式](/assets/paper/quadruped-mpc/sdk-mujoco.webp)

跑起来用的参数如下（数值来自论文，单位按原表）：

| 项 | 值 | 说明 |
|---|---|---|
| 机身质量 | 6.921 kg | 含所有固定件 |
| 机身尺寸 | 0.3762 × 0.0935 × 0.114 m | 碰撞模型包围盒 |
| 机身惯量 Ixx / Iyy / Izz | 0.02448 / 0.098077 / 0.107 kg·m² | 相对质心 |
| 质心位置 x / y / z | 0.0211 / 0 / −0.0054 m | 相对机身坐标系原点 |
| 时间步长 dt | 0.015 s | 预测模型的离散周期 |
| 时域长度 | 1.0 s | 每次优化的时间范围 |
| MPC 求解频率 | 100 Hz | 节点重新求解的频率 |
| SQP 最大迭代 | 1 | 每轮只迭代一次，靠高频滚动补精度 |
| 摩擦系数 μ | 0.3 | 足端与地面 |
| 自碰撞最小距离 | 0.05 m | 8 对连杆，如 FL_calf–FR_calf |
| 初始基座高度 / 大腿 / 小腿 | 0.35 m / 0.72 rad / −1.44 rad | 站立初始状态 |
| 摆动高度 | 0.08 m | 抬腿的峰值高度 |
| 摆动抬升 / 着陆速度 | 0.05 / −0.1 m/s | 摆动相首末的垂直速度 |
| 摆动时间缩放 | 0.15 | 调整摆动相持续时间 |

单腿三个关节的能力边界（其他三条腿对称）：

| 关节 | 运动范围 (rad) | 最大扭矩 (N·m) | 最大速度 (rad/s) |
|---|---|---|---|
| 髋 FL_hip | −1.0472 ~ 1.0472 | 23.7 | 30.1 |
| 大腿 FL_thigh | −1.5708 ~ 3.4907 | 23.7 | 30.1 |
| 小腿 FL_calf | −2.7227 ~ −0.83776 | 45.43 | 15.70 |

注意小腿的限位是**整段为负**的，和前面正运动学里 $\theta_3 < 0$ 的约定是同一件事：
符号搞反了，逆运动学就会解到限位外面去，而正运动学看上去还是对的。
髋和踝的扭矩差了一倍（23.7 与 45.43），因为它们承担的是完全不同的负载 ——
约束里写"力矩上限"时不能所有关节套同一个数。

> **dt 和求解频率是两件事。** 0.015 s 对应约 66.7 Hz，而求解器跑在 100 Hz ——
> 前者决定预测模型的分辨率，后者是重新求解的节奏。把两个数当成一个来配，
> 改一个另一个跟着错，表现是"时域长度莫名其妙地变了"。

权重矩阵里有两处对比很有意思：

| 权重 | 值 | 作用 |
|---|---|---|
| 基座高度 $p_{base,z}$ | 1500 | 先保证机身不掉下去 |
| 基座水平位置 $p_{base,x/y}$ | 1000 | 抑制水平漂移 |
| 基座俯仰 / 横滚 | 300 | 维持机身水平 |
| 腿部关节角 | 2.5 ~ 5.0 | 关节跟踪（小腿权重更低） |
| 足端接触力 | 1.0 | 四足各方向均匀 |
| 足端相对速度 | 5000 | 抑制摆动腿抖动 |

机身那几个量比关节角高两个数量级：**先站住，再谈腿跟得准不准**。
而足端相对速度的权重（5000）远大于接触力（1.0），是典型的"量纲不同就不要横向比大小"——
它换来的效果是摆动腿不抖，代价是腾空相变得更"硬"。
另外这一版用的是 OCS2 的 `FullCentroidalDynamics`（完整质心动力学），
而不是前一节推的单刚体模型：腿的惯量与动量也算进去了，模型更准，但更重、对参数更敏感。

<div id="三种地形上的实测结果"></div>

## 三种地形上的仿真结果

![碎石地面](/assets/paper/quadruped-mpc/terrain-rubble.webp) ![粗糙地面](/assets/paper/quadruped-mpc/terrain-rough.webp) ![高度图生成的凹凸地面](/assets/paper/quadruped-mpc/terrain-heightmap.webp)

论文在 **MuJoCo** 中给同一套控制器换了三种地面。对照下表，区分仿真里已经观察到的现象与复现时还需要记录的量。

| 地面 | 观察结果 | 复现时最值得记录的量 |
|---|---|---|
| 堆积碎石 | 可以行走与旋转 | 预计接触与实际接触的时刻、支撑脚滑移 |
| 大块不规则起伏 | 能站能走，较高的边缘跨不过去 | 摆动足轨迹、边缘高度、碰撞时刻 |
| 高度图生成的凹凸地面 | 在所示场景中行走稳定 | 高度图的比例、速度指令、机身姿态误差 |

**跨不上边缘时先看脚碰到了哪里。** 这套配置把抬脚高度固定为 0.08 m，规划器没有接收前方边缘的高度。把期望轨迹、实际轨迹与地形放在同一坐标系里画出来。如果期望轨迹本身穿过边缘，首先要检查落脚点与净空。若期望轨迹留有余量，实际足端却碰到边缘，再检查跟踪误差、接触判断和关节饱和。单靠一段视频无法断定是哪一项占主导。

**受到外力后也可能出现求解不收敛或轨迹偏离。** 两者要分开查。先看求解状态、约束残差和时间戳，再看接触计划与实际触地是否一致。引入外力估计是一种可验证的改进方案，效果需要在相同的施力点、方向、幅值和持续时间下复测。

### 怎样和强化学习策略对照

若要比较两类控制器，先统一机器人模型、观测输入、关节限制、初始状态和地形。下面是对照试验的记录方法，不能据此给两类方案排出胜负。

| 问题 | 两边都要记录 | 进一步排查 |
|---|---|---|
| 足端有没有滑动 | 支撑期足端相对地面的速度和接触时间 | 检查策略的接触行为或规划器的摩擦约束 |
| 完成任务的代价 | 相同路线与速度下的完成率、耗时和能量 | 区分机械功估计与实测电能 |
| 受扰后怎样恢复 | 恢复时间、峰值偏差、失败次数 | 对照训练覆盖范围或估计器与模型误差 |
| 更换平台后要做什么 | 重新标定、验证所需的数据和工作量 | 核对观测与动作映射、参数及接口假设 |

这次仿真能支持的结论是，这套参数在所示地形上实现了基本行走，高边缘暴露了当前方案的局限。换另一台四足时，可以先复做本文三个小检查——关节角与足端位置能否往返，预测矩阵是否与逐拍递推一致，过期的接触计划是否被识别。然后再用新模型重做地形对照。

<div hidden data-study>
<!-- 前置：先复习矩阵乘法、离散状态方程和参考坐标系。可先用第 4 节的滑块验证直觉。 -->
<!-- 路线：ros-sim / legacy-gait-tuning / arm-impedance-ctrl / MPC 跟踪 -->
<!-- 摘要@概述：从机身速度目标追踪到十二个关节的指令，明确各层交换哪些量。 -->
<!-- 摘要@mpc-控制简介：把预测窗内的状态堆叠起来，比较惩罚输入和惩罚输入变化的两种代价。 -->
<!-- 摘要@机器狗运动学建模：先统一单腿坐标系与装配方向，再把逆解代回正解验证足端位置。 -->
<!-- 摘要@一个可以自己拖的-mpc-例子：固定预测步数，改变输入权重，看第 60 步的误差和两路实际输入。 -->
<!-- 摘要@wbc-控制简介：让关节加速度、力矩和接触力共同满足动力学与接触约束。 -->
<!-- 摘要@机器狗mpc-wbc控制原理：上层规划有时效的参考，下层按最新状态核对接触计划与可行性。 -->
<!-- 摘要@从关节力矩到五个电机指令：将前馈力矩和位置、速度反馈分开，检查五项指令分别怎样影响出力。 -->
<!-- 摘要@观测器mpc-的状态是估出来的：用 IMU 与关节数据修正状态，特别留意零偏和支撑脚打滑。 -->
<!-- 摘要@仿真平台mujoco-ocs2-ros-2：核对模型、控制频率与各模块接口，区分单刚体推导与完整质心模型。 -->
<!-- 摘要@三种地形上的仿真结果：对照碎石、粗糙表面和高度图的仿真结果，记录机器人卡在何处。 -->
<!-- 符号：N=每轮向前预测的步数；τ=关节力矩；μ=接触摩擦系数 -->
<!-- 符号@mpc-控制简介：x=单步状态向量；u=单步控制输入；X=堆叠后的预测状态，含起始状态；U=预测窗内的整段输入；A=离散状态转移矩阵；B=离散输入矩阵；C=各步输入对预测状态的贡献矩阵；M=把初始状态传播到各预测步的矩阵；Q=中间状态的跟踪误差权重；R=输入或输入增量的权重；F=预测窗末端的误差权重；E=预测状态与参考的差；J=待最小化的总代价；n=单步状态维度；p=单步输入维度；Δ=相邻两次输入之差 -->
<!-- 符号@机器狗运动学建模：P=足端位置；θ=关节角，下标标出第几个关节；l=连杆长度或带方向的偏移量 -->
<!-- 符号@一个可以自己拖的-mpc-例子：R=输入或输入增量权重；Q=状态跟踪权重；F=终端状态权重；U=预测窗内的整段输入；x=系统状态；u=当前一步的输入 -->
<!-- 符号@wbc-控制简介：q=包含机身位姿和关节角的广义坐标；M=广义质量矩阵；h=科氏力、离心力与重力项；S=从广义坐标中选择受驱动关节的矩阵；J=接触点雅可比；f=足端接触力 -->
<!-- 符号@机器狗mpc-wbc控制原理：x=单刚体模型的状态向量；A=连续系统状态矩阵；B=连续系统输入矩阵；u=四条腿的接触力组成的输入；Θ=机身欧拉角；ω=机身角速度；p=质心位置；f=单只脚的接触力 -->
<!-- 符号@从关节力矩到五个电机指令：q=关节角；K=反馈增益，下标 p 与 d 分别对应位置和速度 -->
<!-- 符号@观测器mpc-的状态是估出来的：q=关节角；x=由观测器估计的机身状态 -->
<!-- 讲解@function simulate()：93=两个状态相对目标的偏差分别平方，再相加。；95-96=每个预测步取出两路输入。；97=选择增量加权时，每个分量减去同一通道上一拍实际施加的值。；98-100=累加本步代价，推进状态，并更新下一步用到的基准。；102=预测窗末端的误差单独乘以 F。；105-107=闭环从零状态和零输入开始，准备记录状态与输入历史。；108=在 60 个控制周期里重复求解。；109=新一轮必须把上次真正施加的两路输入带入求解器。；110=面板里显示的是起始时刻整段计划的代价。；111=只执行本轮计划的前两个数，余下部分将在下一轮重算。；112=这一次状态更新也只使用实际输入。；113-114=把状态与本步实际施加的输入记进各自的历史。；115-117=把曲线数据交回界面，不改变控制算法。 -->
<!-- 对比@function simulate()：R = 0.1, incremental = false⇒R = 0.1, incremental = true -->
<!-- 讲解@contact_mask：1=这是一份规划器与全身控制器交换的参考。；2-3=先确认计划何时生成、何时失效。；4=位置和力都依赖坐标系。；5=用接触标志核对支撑假设。；6-8=把轨迹、参考姿态和接触力作为同一份计划处理。；9-10=把求解状态与残差一起记录，区分不可行、超时和跟踪不准。 -->
</div>
