---
title: 四足运控：MPC 代价函数推导与腿部正逆运动学
slug: quadruped-mpc-kinematics
date: 2026-03-08
updated: 2027-01-02
tags: [四足, 运动控制, MPC, 运动学]
summary: 抬脚高度设了 8 cm，为什么还是会绊住？从 Go2 的一条前腿看起，试算 MPC 的两种权重，再把接触力换成电机指令。
cover: assets/uploads/5gk7m5-5gk7m5-e4275914b4.webp
coverPos: "50% 34%"
featured: true
draft: false
archived: false
---

## 概述

先翻到 [最后三张仿真图](#三种地形上的仿真结果)。同一只机器狗，碎石上能走，还能转弯。换到中间那块高低不平的地面，走到高一点的边缘就跨不过去了。

再翻一下参数，抬脚高度写的是 0.08 m。那前面有一级 6 cm 高的台阶，脚就一定能迈过去吗？

拿左前脚想一下。8 cm 是这一脚摆到**最高点**时的高度。脚尖经过台阶边缘时，可能还在往上抬，也可能已经往下落了。更麻烦的是，程序里希望脚抬到哪儿，和电机带着它实际走到哪儿，还隔着好几步。

### 任务清单

当时从宇树 Go2 Pro 入手，想弄明白手柄给了一个前进速度，最后 12 个电机各自收到什么。把左前脚这一步拆开，可以对着下面几个位置看。

| 想看的东西 | 在文中哪里找 |
| --- | --- |
| 抬脚和落脚之间，机身下一刻要往哪儿走 | [MPC 的代价函数](#公式含义) 和 [能改权重的例子](#一个可以自己拖的-mpc-例子) |
| 知道左前脚要抬到哪儿，三个关节各转多少 | [单腿正逆运动学](#机器狗运动学建模) |
| 左前脚离地以后，剩下的脚怎么出力 | [WBC 的约束](#把任务写成约束优化) 和 [两层之间传什么](#完整接口清单) |
| 关节收到了什么，下一轮又能读回来什么 | [电机指令](#从关节力矩到五个电机指令) 和 [状态观测器](#观测器mpc-的状态是估出来的) |
| 绊住的那一帧，脚尖离地有多高 | [仿真参数](#仿真平台mujoco-ocs2-ros-2) 和 [地形对照](#三种地形上的仿真结果) |

::: note 资料来源
电机混合控制、观测器、仿真链路和地形测试整理自学位论文《基于 MPC 算法的机器狗运动控制及在仿真平台中的应用研究》（2025）。原文引用的《宇树机器狗课程》PDF 是付费资料，不随文转载。
:::

---

## MPC 控制简介

### 原理概述

假设左前脚还在空中，计划过 30 ms 落地。这时先得让其他支撑脚把身体托住。等左前脚落稳，它也能分担一部分力了。如果只算眼前这一瞬间，就用不上后面要换脚的消息。

模型预测控制（MPC）会把接下来一段时间放在一起算。给定现在的状态和模型，试一串输入，往前推 $N$ 步，看机身离目标有多远、为了跟上它又花了多大力气。选好一串输入，**这一次只用最前面的一组**。下次读到新状态，哪怕脚比原计划早落地，也有机会按更新后的接触情况再算一遍。

下面先拿两个状态、两路输入的数学例子把这个过程跑通。它暂时不带机器狗的关节、摩擦和接触约束。后面再把这些加回来。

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

下面两行分别算下一步的两个状态。为了和前面的记号对应，等号右边第一块矩阵是 $A$，第二块是 $B$。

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

两个状态的误差都乘 100，最后一步也一样。两路输入各自的平方乘 0.1。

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

希望第一个状态停在 400，第二个停在 −400。

$$
x^*
=
\begin{bmatrix}
400 \\
-400 \\
\end{bmatrix}
$$

现在先别急着求最优解。假设已经到了目标位置，下一步把两路输入都清零，再代回去算一遍。

$$
A x^*=
\begin{bmatrix}
400-40\\-400+800
\end{bmatrix}
=
\begin{bmatrix}
360\\400
\end{bmatrix}
$$

只隔一步，第二个数就从 −400 跑到了 +400。想原地不动，就得让 $Bu$ 补上 $(40,-800)^\top$。把两行方程联立起来，得到 $u_1=-8800$、$u_2=1800$。这两个数很大，但只要状态一直停在目标上，每一步要给的输入就一直是这两个数。

再看这两组旧图。第一组每一步都要为这两个数的**大小**付出代价，右图的实线和目标虚线之间还留了一段距离。

![直接加权时两路输入及其上下限](/assets/feishu/quadruped-mpc-kinematics/fig-01.webp)![直接加权时两个状态与目标虚线之间仍有间距](/assets/feishu/quadruped-mpc-kinematics/fig-02.webp)

第二组只算这两路输入比上一步**改了多少**。等输入不再变化，哪怕维持在很大的数值上，这一项也会变成 0。可以跳到 [交互实验](#一个可以自己拖的-mpc-例子) 看它最后把两路输入停在了哪里。

![增量加权时输入的过渡过程](/assets/feishu/quadruped-mpc-kinematics/fig-03.webp)![增量加权后两个状态逐渐接近各自的目标](/assets/feishu/quadruped-mpc-kinematics/fig-04.webp)

---

## 机器狗运动学建模

![四足机器人模型的站立姿态](/assets/feishu/quadruped-mpc-kinematics/fig-05.webp)

### 参考来源与约定

回到左前脚。现在已经有了想走的轨迹，下一步要把轨迹上的每个点换成三个关节角。反过来，从电机读到角度，还要能把脚尖的位置算回来。这两遍能不能对上，拿一个站立姿势就能试。

沿用 robotsfan 四足运动学笔记里的坐标系。从机身往外依次编号 $\{0\}$ 到 $\{3\}$，$\{0\}$ 固定在机身上，$\{3\}$ 跟着小腿转。站在小腿上看，脚尖 $P$ 一直在 $[0,0,l_3]^\top$ 这个位置。

先看膝盖往哪边弯。三个关节的正方向按右手定则定，本文取弯膝时 $\theta_3<0$ 的那组解。左右腿镜像安装，髋部横向偏置 $l_1$ 左腿取正、右腿取负。这样换到右前脚，改参数就能沿用同一份计算。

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

下面这个面板用的是前面那组 $A$、$B$。点「运行」，把预测步数留在 8，状态和终点权重都留在 100，输入权重 R 取 0.1。先不勾「用输入增量加权」，点「设为基准」。再把增量加权勾上，看看第 60 步时两条输入曲线的末端。

上图的虚线是 400 和 −400。下图的两条线最后是不是停在了刚才手算的 −8800 和 1800 附近？可以把 R 调到 1 再试一遍。面板会保留最近 12 组记录，复制链接还能把当前和基准两组参数一起带过去。

<details class="article-derivation">
<summary>打开代码后，哪一行真正把输入发出去了？</summary>

找 `simulate()` 里的 `previous = U.slice(0,2)`。预测 8 步，每步两路，算出来有 16 个数。真正送进 `advance` 的只有前两个。下一轮用新的状态重算，上一轮剩下的 14 个数并没有接着往下发。

`solveMPC` 把两种代价都写成加权最小二乘。直接加权取各步输入，增量加权先减去上一拍实际执行的输入，后面再两两做差。代码用平面旋转消元，再回代求整串输入。前面旧图里画了输入上下限，这个小面板没有加限幅。

</details>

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
function plot(h) {
  var C1 = cssv('--accent', '#ff9d5c'), C2 = cssv('--accent-2', '#7aa2ff');
  var C3 = cssv('--tok-string', '#98c379'), C4 = cssv('--tok-number', '#d19a66');
  var GRID = cssv('--border', 'rgba(255,255,255,.12)'), TXT = cssv('--text-2', '#8b93a7');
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
window.addEventListener('demo-theme', () => plot(historyForPlot));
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

同一份代码从 $(0,0)$ 开始滚动算 60 次，读出来是下面这几组数，保留两位小数。

| R | 对哪一项加权 | 第 60 步的状态 | 最后施加的两路输入 |
| --- | --- | --- | --- |
| 0.1 | 输入大小 | 442.21，−264.85 | −4053.27，837.14 |
| 0.1 | 相邻两步的变化 | 400.00，−400.00 | −8800.00，1800.00 |
| 1 | 输入大小 | 472.10，−169.10 | −690.12，154.93 |
| 1 | 相邻两步的变化 | 400.00，−400.00 | −8800.00，1800.00 |

只看第一行和第三行。把 R 提高十倍，第一路输入的绝对值从四千多降到六百多，第二个状态离目标却从差 135 左右变成差 231 左右。再看第二行和第四行，最后两个输入和手算的对上了。这里比较的是第 60 步的读数，曲线还在走的时候，要再往后看才能判断稳态误差。

如果真的有一路执行器最多只能给到 1000，刚才手算的 −8800 就发不出去。这也是为什么读完这个算例，还得往下看支撑脚和关节的约束。

## WBC 控制简介

左前脚还在空中，MPC 给了另外几只支撑脚各一组力的参考。比如某只脚需要地面向上托它 100 N。这个 100 N 究竟该发给髋关节，还是发给膝关节？

拿尺子比一下就能看出来。假设力在关节的转动平面内，关节轴到这条力的作用线垂直距离是 5 cm，光这一项带来的力矩大小就是 100 × 0.05 = 5 N·m。腿弯一点，力臂变成 10 cm，同样 100 N，力矩就成了 10 N·m。

全身控制（WBC）要把这些力和此刻的关节姿势放到一起算。除了支撑身体，还有一条左前腿正要抬起来，它也得按轨迹走。

### 浮动基座模型

四足没有固定基座，机身自己就有 6 个自由度，所以广义坐标要写成
$\mathbf{q} = [\mathbf{q}_b^\top, \mathbf{q}_j^\top]^\top$，其中 $\mathbf{q}_b \in \mathbb{R}^6$
是机身位姿、$\mathbf{q}_j \in \mathbb{R}^{12}$ 是关节角。运动方程：

$$\mathbf{M}(\mathbf{q})\ddot{\mathbf{q}} + \mathbf{h}(\mathbf{q}, \dot{\mathbf{q}}) = \mathbf{S}^\top \boldsymbol{\tau} + \sum_i \mathbf{J}_{c_i}^\top \mathbf{f}_i$$

从右边往左看，电机给的是 12 个关节力矩 $\boldsymbol{\tau}$。选择矩阵 $\mathbf S=[\mathbf 0_{12\times6}\ \mathbf I_{12}]$ 的前 6 列是零，因为机身上没有一台电机可以直接让它沿世界坐标的 $z$ 轴升高。

右边第二项 $\mathbf{J}_{c_i}^\top\mathbf f_i$ 把第 $i$ 只脚受到的接触力换成广义力，刚才拿尺子量的力臂就藏在这个雅可比矩阵里。左边的 $\mathbf M$ 是质量矩阵，$\mathbf h$ 包括重力、科氏力和离心力等项。

理想静止接触还要求接触点不滑动、不弹跳，即加速度约束：

$$\mathbf{J}_{c_i}\ddot{\mathbf{q}} + \dot{\mathbf{J}}_{c_i}\dot{\mathbf{q}} = \mathbf{0}$$

### 把任务写成约束优化

比如机身还想往前加速，支撑脚已经快要打滑了，这一拍还能给多大的力？在下面几条限制内，一起求关节和机身加速度 $\ddot{\mathbf q}$、关节力矩 $\boldsymbol\tau$、接触力 $\mathbf f$，尽量跟上参考轨迹。

| 约束 | 数学形式 | 物理含义 |
|---|---|---|
| 浮动基座动力学 | 上面第一式 | 力与加速度必须自洽 |
| 接触不滑动 | 上面第二式 | 支撑脚在惯性系里不动 |
| 摩擦锥 | $\sqrt{f_x^2+f_y^2} \le \mu f_z,\ f_z \ge 0$ | 脚不打滑、只能推不能拉 |
| 力矩上限 | $\lvert\tau_j\rvert \le \tau_j^{\max}$ | 电机能力边界 |
| 关节限位 | $\mathbf{q}_j^{\min} \le \mathbf{q}_j \le \mathbf{q}_j^{\max}$ | 机械行程 |

拿后面仿真配置里的摩擦系数 0.3 算，假设一只脚承受 100 N 的法向力，按上面的理想模型，切向合力最多给到 30 N。换脚时这只脚只剩 20 N 的法向力，切向的上限也就只剩 6 N 了。表里的关节限位也要用当前角度和速度换算成对下一步运动的限制，才能约束这一拍解出来的加速度。

圆形摩擦锥可写成二阶锥约束。为了用线性不等式描述它，可以取内接的多棱锥。这样会排除一部分本来可行的切向力。观察到跟踪误差时，先看哪一条近似约束被触发。仅凭求解结果达到上限，无法断定足端已在滑动。

**怎样处理任务冲突？** 可以把质心、机身姿态和摆动足跟踪放在主要任务里，把关节姿态正则化放在次要任务里。加权求和允许两者互相补偿。若需要严格的优先级，可分层求解，在后续层中保留上一层已经达到的最优任务值。对于线性等式任务，也可以在主要任务的零空间内寻找次要任务的解。

### 一个容易踩的坑：接触计划与求解频率不匹配

举例来说，若 WBC 运行在 1 kHz，MPC 每秒更新 100 次，一份计划就要供约 10 次全身控制计算使用。假设摆动足在第 4 拍提前触地，后面 6 拍即便时间戳仍有效，接触假设也可能已经失效。先核对力传感器、估计器与接触标志的时序，再检查接触切换、重新规划与求解失败时的处理逻辑。

---

## 机器狗MPC-WBC控制原理

下面拿一组更新频率举例，看看从发出速度指令到电机出力，中间哪几步可以沿用上一轮的结果。具体仿真里用到的参数放在后面。

| 层 | 频率 | 输入 | 输出 |
|---|---|---|---|
| 步态 / 落脚点规划 | 5 ~ 20 Hz | 期望速度、地形 | 接触序列、落脚点 |
| MPC | 30 ~ 100 Hz | 接触序列、机身状态 | 质心轨迹、接触力、机身姿态参考 |
| WBC | 500 ~ 1000 Hz | MPC 参考 + 关节实测 | 12 个关节力矩 |
| 电机驱动 | 1 ~ 5 kHz | 关节力矩 | 电流环 |

### 单刚体 MPC 的简化边界

把四条腿的关节角藏起来，只留机身位姿、速度、四个着力点和它们的接触力，这就是这里用来说明问题的单刚体近似。给定一小段参考运动，线性化后可以把状态和输入的变化量写成下面的形式。这里用 $x,u$ 简写偏差量，重力在参考运动里已计入。若直接写绝对量的方程，还要保留重力等常数项。

$$\dot{\mathbf{x}} = \mathbf{A}\mathbf{x} + \mathbf{B}\mathbf{u},\qquad
\mathbf{x} = [\boldsymbol{\Theta}^\top, \mathbf{p}^\top, \boldsymbol{\omega}^\top, \dot{\mathbf{p}}^\top]^\top,\qquad
\mathbf{u} = [\mathbf{f}_1^\top, \dots, \mathbf{f}_4^\top]^\top$$

这里的 $\boldsymbol\Theta$ 是姿态角，$\mathbf p$ 是质心位置，$\boldsymbol\omega$ 是角速度。姿态变化小时可以作局部近似，角度大了就要按旋转顺序换算欧拉角速率。每个预测步里哪些脚着地、接触点在哪里，先按步态规划给的值来算。

这样做省掉了快速摆腿对整机角动量的影响。拿两段动作对比，一段是原地慢慢抬起左前脚，一段是迅速把腿甩出去。哪一段的机身姿态预测更容易偏？等到下一拍，把预测的姿态和仿真里读回的姿态叠在一起。要判断误差有多少来自腿的惯量，还得在同样的动作下换成完整质心模型再算一遍。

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

举个例子，`stamp` 是 120 ms，`valid_until` 是 130 ms。WBC 在 126 ms 读到它，时间还来得及。可是左前脚在 124 ms 已经碰到了台阶，`contact_mask` 里却还写着它在空中。计划刚生成 6 ms，接触状态已经对不上了。

所以回看这一段日志，既要有计划生成和读取的时刻，也要把实际触地、求解状态、切换处理一起打出来。遇到 `timeout` 或 `infeasible`，还得能追到这一拍最后用了哪条指令。比较时间之前，先把传感器时间戳和控制器时钟对齐。

### 怎么调

1. **先核对站立任务。** 固定质心和姿态参考，检查支撑脚、时钟、状态估计、模型与约束残差。
2. **再调 MPC 权重。** 先明确输入代价惩罚的是绝对值还是相邻拍差值，再比较误差、输入变化和求解时间。
3. **最后加入步态。** 每次只改变支撑重叠时间、抬脚高度或机身高度中的一项，记录足端跟踪误差、关节饱和与机身姿态。

在 [早期步态调参笔记](/posts/legacy-gait-tuning/) 里可以拿 400 ms 的小跑周期试出两段各 20 ms 的四脚支撑。想知道一次晚到的指令会挤掉多少支撑时间，再看 [运控回路的实时性](/posts/realtime-control-loop/)。

---

<div id="电机不是只能力矩一个接口"></div>

## 从关节力矩到五个电机指令

打开宇树 ROS 2 接口里的 [MotorCmd.msg](https://github.com/unitreerobotics/unitree_ros2/blob/master/cyclonedds_ws/src/unitree/unitree_go/msg/MotorCmd.msg)，除了模式和保留字段，里面有 `q`、`dq`、`tau`、`kp`、`kd` 这五个量。已经算出力矩了，角度和速度还用来做什么？

| 指令 | 含义 |
|---|---|
| $\tau_{ff}$ | 前馈力矩 |
| $q_{des}$ | 期望角度 |
| $\dot{q}_{des}$ | 期望角速度 |
| $K_p$ | 位置刚度 |
| $K_d$ | 阻尼系数 |

按文中采用的混合控制模型，先把前馈力矩、角度和速度反馈加在一起，再由底层电流环跟踪。

$$\tau = \tau_{ff} + K_p\,(q_{des} - q) + K_d\,(\dot{q}_{des} - \dot{q})$$

拿一个关节算一下。假设前馈给 2 N·m，角度还差 0.05 rad，速度比目标快了 0.2 rad/s。取 $K_p=20$ N·m/rad、$K_d=1$ N·m·s/rad，还没考虑限幅时，算出来是

$$
\tau=2+20\times0.05+1\times(-0.2)=2.8\ \mathrm{N\,m}.
$$

位置落后，补了 1 N·m。速度已经偏快，又收回来 0.2 N·m。这样就能看懂同一条消息怎么试不同的控制方式了。把两个增益设成 0，只剩前馈的 2 N·m。反过来去掉前馈，就只剩 0.8 N·m 的反馈。

![力位速混合控制框图](/assets/paper/quadruped-mpc/mix-control-block.webp) ![前馈 + PD 反馈的追踪曲线](/assets/paper/quadruped-mpc/mix-control-tracking.webp)

左图画的就是上面这道加法。右图是在 Simulink 里跟同一条 `desired` 轨迹。沿着时间轴看，单用前馈的曲线逐渐落到参考下面，单用 PID 的曲线起步慢了一点，追上后又冲过头。在这组参数下，两者合起来的 `feedforward-feedback` 离参考最近。

仿真里如果只把 `tau` 写进关节，刚才补的 0.8 N·m 就漏掉了。复现混合控制时，要确认哪一层算了 PD，别在控制器里加过一次，驱动模型里又加一次。限幅、摩擦和延迟也要按具体模型核对。

## 观测器：MPC 的状态是估出来的

在 MuJoCo 里想知道机身现在向前走多快，可以直接看仿真状态。换到真机，打开 [IMU 的消息](https://docs.ros.org/en/rolling/p/sensor_msgs/msg/Imu.html)，能读到角速度和加速度计的读数，哪一项是机身相对地面的前进速度呢？

**先看一只踩实的脚。** 假设机身水平往前走，姿态也不变。这只脚相对地面没动，关节编码器算出来脚尖相对机身以 0.3 m/s 向后退，那机身相对地面就是往前 0.3 m/s。脚要是一边撑着一边向后滑，这个推算就不准了。机身转动时还得把转动带来的速度算进去。

**再看关节反馈。** 读出 $q$、$\dot q$ 可以做正运动学和速度换算。可以把上一帧的角度加上这一小段时间内速度的积分，和新读到的角度比一比。力矩也要看字段的含义，指令值、驱动器估算值和传感器测量值，不能混作同一个数。

**IMU 提供什么？** 陀螺仪给出角速度测量，加速度计给出比力。即使机身静止也要处理重力和零偏。举例来说，若某一轴的角速度测量多出 0.1°/s，单独积分 60 秒就会积累约 6° 的角度误差。

**扩展卡尔曼滤波（EKF）。** 先用过程模型预测，再用测量与预测之差修正状态。接触可靠、足端近似静止时，可以利用关节运动学提供额外的速度约束。若脚在打滑，仍把零速度假设当成精确观测，估计就会被拉偏。把零偏加入状态只是第一步，还要有能区分零偏和真实运动的独立信息。

先在一维位置测量上看清增益的作用。保持噪声样本不变，逐渐增大测量方差 R，观察第 5 秒的位置突变要经过多久才能反映到估计值上。这里用标量卡尔曼滤波，方便单独观察这一步。

```lab kalman
```

## 仿真平台：MuJoCo + OCS2 + ROS 2

这套仿真分两次接。第一次只启动 OCS2 和 RViz2。给一个前进速度，先在 RViz2 里看左前脚打算落到哪儿、机身准备怎么走、接触力什么时候从这只脚上撤掉。有模型和控制器配置就能先看规划结果。

第二次把 [MuJoCo](https://github.com/unitreerobotics/unitree_mujoco) 接进来。用宇树 SDK 的 DDS 接口，把 12 个关节的指令发到模拟的 Go2，再把关节反馈和 IMU 数据读回来。这时候才看得见脚有没有提前碰到台阶、落地后有没有滑。

在 ROS 2 的 `hardware_interface` 里把读传感器、写电机这两件事封装好，在 URDF 里注册接口，上层就可以沿用相同的读写方式。切换后还要对一次关节顺序、方向、单位和刷新频率。这部分可以跟 [小型人形机器人的 SDK 和仿真](/posts/humanoid-0-to-1-toolchain/#小机器人mujoco仿真) 放在一起看。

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
| SQP 最大迭代 | 1 | 每轮最多做一次迭代，需另看残差 |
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

在 [Go2 的 URDF](https://github.com/unitreerobotics/unitree_ros/blob/master/robots/go2_description/urdf/go2_description.urdf) 里搜 `FL_calf_joint`。小腿的范围从 −2.7227 到 −0.83776 rad，两头都是负的。前面算出来的膝角 −60° 约等于 −1.047 rad，在这个范围里。要是把余弦定理算出的 +60° 直接填进去，长度关系没错，关节却转不到那儿。

再留意髋部和小腿的上限。髋部 23.7 N·m，小腿 45.43 N·m。给 12 路关节全填一个限制值，就丢掉了这项区别。

表里还有两个很容易混的时间。MPC 每秒重算 100 次，隔 **10 ms** 收一次新状态、重做计划。每次在计划内部往前推，用的离散间隔却是 **15 ms**。改变求解频率不等于改变预测步长，也不等于改变 1 秒的预测范围。

下面是同一份配置里的几组权重。

| 权重 | 值 | 作用 |
|---|---|---|
| 基座高度 $p_{base,z}$ | 1500 | 先保证机身不掉下去 |
| 基座水平位置 $p_{base,x/y}$ | 1000 | 抑制水平漂移 |
| 基座俯仰 / 横滚 | 300 | 维持机身水平 |
| 腿部关节角 | 2.5 ~ 5.0 | 关节跟踪（小腿权重更低） |
| 足端接触力 | 1.0 | 四足各方向均匀 |
| 足端相对速度 | 5000 | 抑制摆动腿抖动 |

只看 5000 和 1，容易觉得脚的速度比力重要五千倍。把误差也代进去试试。假设两项直接按表中单位做平方加权，速度误差 0.01 m/s 对应 $5000\times0.01^2=0.5$，力误差 1 N 对应 $1\times1^2=1$。这一拍反倒是后者贡献更大。调参时最好把各项实际算出来的代价也画出来。

还有个区别。前面为了说明四只脚怎样推着机身走，用的是单刚体近似。论文这组仿真选的是 OCS2 的 `FullCentroidalDynamics`，会随关节构型和运动计算整机质心动量关系。两种模型在 [OCS2 的模型定义](https://github.com/leggedrobotics/ocs2/blob/main/ocs2_pinocchio/ocs2_centroidal_model/include/ocs2_centroidal_model/CentroidalModelInfo.h) 里分开列了出来。

<div id="三种地形上的实测结果"></div>

## 三种地形上的仿真结果

![碎石地面](/assets/paper/quadruped-mpc/terrain-rubble.webp) ![粗糙地面](/assets/paper/quadruped-mpc/terrain-rough.webp) ![高度图生成的凹凸地面](/assets/paper/quadruped-mpc/terrain-heightmap.webp)

论文在 **MuJoCo** 中给同一套控制器换了三种地面。对照下表，区分仿真里已经观察到的现象与复现时还需要记录的量。

| 地面 | 观察结果 | 复现时最值得记录的量 |
|---|---|---|
| 堆积碎石 | 可以行走与旋转 | 预计接触与实际接触的时刻、支撑脚滑移 |
| 大块不规则起伏 | 能站能走，较高的边缘跨不过去 | 摆动足轨迹、边缘高度、碰撞时刻 |
| 高度图生成的凹凸地面 | 在所示场景中行走稳定 | 高度图的比例、速度指令、机身姿态误差 |

回到开头假设的那级 6 cm 台阶。把脚尖经过边缘的那一帧停下来，假如规划轨迹这时候只抬了 4 cm，后面哪怕能抬到 8 cm，这一脚也已经撞上了。换一种情况，规划轨迹在边缘处留了空隙，实际脚尖却比规划低了几厘米，才需要去找跟踪误差、提前触地或关节饱和。

这套配置把抬脚高度固定在 0.08 m，规划器没有拿到前方边缘的高度。上面 6 cm 和 4 cm 用来举例，原图没有标出那块边缘的实际尺寸。要分清是哪一种情况，还缺碰撞那一刻的地形截面、期望轨迹和实测轨迹，三者得画在同一坐标系里。

**受到外力后也可能出现求解不收敛或轨迹偏离。** 两者要分开查。先看求解状态、约束残差和时间戳，再看接触计划与实际触地是否一致。引入外力估计是一种可验证的改进方案，效果需要在相同的施力点、方向、幅值和持续时间下复测。

### 怎样和强化学习策略对照

若要比较两类控制器，先统一机器人模型、观测输入、关节限制、初始状态和地形。下面是对照试验的记录方法，不能据此给两类方案排出胜负。

| 问题 | 两边都要记录 | 进一步排查 |
|---|---|---|
| 足端有没有滑动 | 支撑期足端相对地面的速度和接触时间 | 检查策略的接触行为或规划器的摩擦约束 |
| 完成任务的代价 | 相同路线与速度下的完成率、耗时和能量 | 区分机械功估计与实测电能 |
| 受扰后怎样恢复 | 恢复时间、峰值偏差、失败次数 | 对照训练覆盖范围或估计器与模型误差 |
| 更换平台后要做什么 | 重新标定、验证所需的数据和工作量 | 核对观测与动作映射、参数及接口假设 |

如果把同一条路交给强化学习策略再走一次，我最想把两段录像都停在左前脚经过边缘的那一帧。两边能看见的地形一样吗？脚尖留了多少空隙？往前倒几十毫秒，哪一边已经开始抬脚了？先把这三件事对上，再比较谁能跨过去。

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
