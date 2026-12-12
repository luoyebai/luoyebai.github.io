---
title: MPC 从公式到求解器，两步走多远
slug: mpc-qp-workshop
date: 2026-12-13
tags: [MPC, 运动控制, 优化, Python]
summary: 第一步碰到限幅，第二步还按原计划走吗？拖动可行域，手算最优点，再用 OSQP 复核。
cover: assets/bg/sakura.webp
featured: false
draft: false
archived: false
---

规划器算出第一步要走 0.727，执行器最多只能走 0.6。把第一步剪到 0.6 很容易。可第二步还该走原来的 0.182 吗？

用一个只有两个决策变量的例子，先在纸上找到答案，再把同一个问题交给 OSQP。最后把第一步送回模型，看下一轮怎样重算。

## 把两步预测写进一个矩阵

用归一化的位置 $x$ 和每周期的位移 $u$，模型为 $x_{k+1}=x_k+u_k$。初始位置为零，两个预测时刻的目标都是 1。每一步都要求 $0\le u_k\le b$。令决策向量为 $U$，预测向量为 $X$。

$$
U=\begin{bmatrix}u_0\\u_1\end{bmatrix},\qquad
X=SU,\qquad S=\begin{bmatrix}1&0\\1&1\end{bmatrix}
$$

$S$ 的第一列有两个 1，说明第一步会改变两次跟踪误差。写成代价函数就能看到这种耦合。

$$
J=(u_0-1)^2+(u_0+u_1-1)^2+R(u_0^2+u_1^2)
$$

这里惩罚的是每步的输入幅值。若更关心相邻输入的变化，换成增量就要带上上周期已经执行的输入，详见[四足 MPC 跟踪实验](/posts/quadruped-mpc-kinematics/#一个可以自己拖的-mpc-例子)。

## 把代价翻译给求解器

[OSQP 的标准形式](https://osqp.org/docs/solver/index.html)用 $\tfrac12 U^\top P U+q^\top U$ 表示目标，约束写成 $l\le AU\le h$。展开上式，扔掉不影响最优位置的常数 2，得到

$$
P=2\begin{bmatrix}2+R&1\\1&1+R\end{bmatrix},
\qquad q=\begin{bmatrix}-4\\-2\end{bmatrix},\qquad A=I
$$

当 $R=0.5$，先解没有边界的 $PU+q=0$，得到 $(8/11,2/11)$。若第一步上限为 0.6，第一个分量越界。沿着 $u_0=0.6$ 这条边对 $u_1$ 求导，导数为 $2(0.6+u_1-1)+2Ru_1$。令它为零，得到 $u_1=4/15$。

此时第一步方向的偏导约为 −0.467，说明沿着允许的方向减小第一步只会增大代价。第二步方向导数为零，两个输入都满足约束。这个凸问题的最优点就找到了。

## 拖动边界看最优点

运行后，横轴是第一步，纵轴是第二步，淡蓝区域是两步都能执行的范围。先把上限拉到 0.9，再收回 0.6。最后把上限压到 0.2，看第二步也碰到边界时会发生什么。

```js run
demo.root.innerHTML=`
<div class="demo-controls">
<label>上限 b <input type="range" min=".1" max="1" step=".05" value=".6"><output></output></label>
<label>权重 R <input type="range" min="0" max="3" step=".1" value=".5"><output></output></label>
</div>
<canvas role="img" aria-label="横轴为第一步，纵轴为第二步。曲线表示相同代价，蓝色方框表示可行域。" width="550" height="340" style="margin:auto"></canvas>
<div style="font:13px/1.75 system-ui;font-variant-numeric:tabular-nums;white-space:pre-line;margin-top:10px" role="status"></div>`;
const [bInput,rInput]=demo.root.querySelectorAll('input');
const labels=demo.root.querySelectorAll('output'), info=demo.root.querySelector('[role=status]');
const g=demo.root.querySelector('canvas').getContext('2d');
function solution(r,b){
  const a=2+r,d=1+r,det=a*d-1;
  const free=[(2*d-1)/det,(a-2)/det];
  const cost=([x,y])=>(x-1)**2+(x+y-1)**2+r*(x*x+y*y);
  const clip=x=>Math.max(0,Math.min(b,x));
  const clipped=free.map(clip), candidates=[clipped];
  for(const edge of [0,b]){
    candidates.push([edge,clip((1-edge)/d)],[clip((2-edge)/a),edge]);
  }
  const best=candidates.sort((u,v)=>cost(u)-cost(v))[0];
  return {free,clipped,best,cost};
}
function draw(){
  const b=+bInput.value,r=+rInput.value;
  labels[0].value=b.toFixed(2);labels[1].value=r.toFixed(1);
  const {free,clipped,best,cost}=solution(r,b);
  const X=x=>52+275*x,Y=y=>304-275*y;
  g.fillStyle='#101e31';g.fillRect(0,0,550,340);
  g.fillStyle='#62b2e539';g.strokeStyle='#6cb6e3';
  g.fillRect(X(0),Y(b),275*b,275*b);g.strokeRect(X(0),Y(b),275*b,275*b);
  g.save();g.beginPath();g.rect(X(0),Y(1),275,275);g.clip();
  for(const level of [.02,.08,.24,.5,.9,1.5,2.2]){
    g.beginPath();g.strokeStyle='#aabdd47a';
    for(let k=0;k<=240;k++){
      const dx=Math.cos(k*Math.PI/120),dy=Math.sin(k*Math.PI/120);
      const t=Math.sqrt(level/((1+r)*(dx*dx+dy*dy)+dx*dx+2*dx*dy));
      g.lineTo(X(free[0]+t*dx),Y(free[1]+t*dy));
    }
    g.stroke();
  }
  g.restore();g.strokeStyle='#aabdd4';g.strokeRect(52,29,275,275);
  g.fillStyle='#c1d5ea';g.font='18px system-ui';
  for(const t of [0,.5,1]){g.fillText(t,X(t)-6,328);g.fillText(t,12,Y(t)+5)}
  g.fillText('u₁',11,15);g.fillText('u₀',349,327);
  const points=[free,clipped,best], names=['无约束','逐项截断','约束最优'];
  info.textContent=points.map(([x,y],i)=>{
    const color=['#f0f3ff','#ffbf75','#60e3c5'][i];
    g.strokeStyle=g.fillStyle=color;g.lineWidth=3;
    g.beginPath();g.arc(X(x),Y(y),11-3*i,0,2*Math.PI);g.stroke();
    g.fillText(names[i],372,96+55*i);g.lineWidth=1;
    return names[i]+'  ('+x.toFixed(3)+', '+y.toFixed(3)+')   J = '+cost([x,y]).toFixed(4);
  }).join('\n');
}
bInput.oninput=rInput.oninput=draw;draw();
```

实验枚举四条边，各自求一个一维最小值并限幅。再和可行的截断点比较，代价最小的候选获胜。这个办法方便检查二维例子，预测步数增加后更适合用通用求解器。

## 用 Python 复核一次

安装 `numpy scipy osqp` 后运行。这里用 OSQP 1.x，主动收紧绝对与相对容差，用断言检查原问题的边界和代价。注意求解器输出的目标值少了前面删掉的常数。

```python
import numpy as np
import osqp
from scipy import sparse

S = np.tril(np.ones((2, 2)))
R, b = 0.5, 0.6
P = 2 * (S.T @ S + R * np.eye(2))
q = -2 * S.T @ np.ones(2)
solver = osqp.OSQP()
solver.setup(P=sparse.csc_matrix(P), q=q, A=sparse.eye(2, format="csc"),
             l=np.zeros(2), u=np.full(2, b), verbose=False,
             eps_abs=1e-9, eps_rel=1e-9)
out = solver.solve()
if out.info.status != "solved":
    raise RuntimeError(out.info.status)
u = out.x
J = np.sum((S @ u - 1)**2) + R * (u @ u)
assert np.all(u >= -1e-7) and np.all(u <= b + 1e-7)
assert np.isclose(J, out.info.obj_val + 2, atol=1e-7, rtol=0)
print(u.round(6), round(J, 6))
```

默认输出应接近 `[0.6  0.266667] 0.393333`。只把第一步截断会得到约 0.4041。差距虽小，却能检验矩阵里的交叉项和系数 2 有没有写对。

## 下一轮从哪开始

只执行 0.6。假设读回位置正好是 0.6，两步的剩余目标都变成 0.4。保持 $P$ 不变，把 $q$ 乘以 0.4，新的第一步约为 0.291，和上一轮计划中的第二步 0.267 并不相同。预测窗口末端又多看了一步。

真实闭环每轮都应读回状态，记录求解状态、约束残差和用时。上面的异常处理只适合离线验证。可继续读[官方 MPC 例子](https://osqp.org/docs/examples/mpc.html)，看保留状态变量时怎样用等式约束表示动力学，怎样滚动更新初始状态。

<div hidden data-study>
<!-- 前置：能读懂矩阵乘法和一元求导。纸笔推导和图形实验不需要安装求解器。 -->
<!-- 路线：python-first / quadruped-mpc-kinematics / arm-impedance-ctrl / 两步约束优化 -->
<!-- 符号：R=输入幅值的惩罚权重；b=每一步允许的最大位移；S=把位移累加成预测位置的矩阵；u=单步位移；x=当前位置；U=待求的两步输入；X=两个预测位置；P=二次项矩阵；q=线性项系数；J=两次跟踪误差和输入惩罚之和；A=约束矩阵；l=约束下界；h=约束上界 -->
<!-- 摘要@把两步预测写进一个矩阵：第一步同时影响两个预测时刻，代价里因此出现交叉项。 -->
<!-- 摘要@把代价翻译给求解器：按二次规划的二分之一系数构造矩阵，再沿边界解出第二步。 -->
<!-- 摘要@拖动边界看最优点：把可行域缩小，观察简单截断与约束最优点怎样分开。 -->
<!-- 摘要@用 Python 复核一次：用原始代价、边界与求解状态三项检查矩阵是否写对。 -->
<!-- 摘要@下一轮从哪开始：只执行第一步，再按测得的位置更新下一轮目标。 -->
<!-- 讲解@solver.setup：5-8=把预测关系代入跟踪目标，构造二次项与一次项。；9-12=单位阵让每个决策变量各自服从上下界。；13-16=检查求解状态后才取结果。；17-20=回到原问题，检查可行性并补回常数项。 -->
<!-- 对比@solver.setup：R, b = 0.5, 0.6⇒R, b = 0.5, 0.9 -->
</div>
