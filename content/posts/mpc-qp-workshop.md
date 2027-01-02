---
title: MPC 只走第一步，为什么要算第二步？
slug: mpc-qp-workshop
date: 2026-12-13
updated: 2027-01-02
tags: [MPC, 运动控制, 优化, Python]
summary: 滑台要走 1 米，每次最多走 60 厘米。拖动上限，看第二步为什么从 18 厘米变成 27 厘米，再用 OSQP 验算。
cover: assets/bg/sakura.webp
thumbPos: "26% 50%"
featured: false
draft: false
archived: false
---

假设一台滑台停在刻度 0，要去 1 米处。你有两次下指令的机会，每次最多往前走 60 厘米。

最直接的走法是先走 60 厘米，再走 40 厘米，刚好到。可下面这个控制器算出的第二步只有 **26.7 厘米**。它还差 13.3 厘米，怎么就不走了？

这里要看我们给控制器出了什么题。如果规定第二步必须到终点，40 厘米当然得走完。这次的要求宽松一点，每一步结束都希望离终点近一些，同时也不想让滑台每次都大幅移动。第二步还差一点，可以留到下一轮补。

## 拖动边界看最优点

点「运行」，先保持权重 $R=0.5$ 不变。图里一个点代表一整套走法，横坐标是第一步走几米，纵坐标是第二步走几米。浅蓝色方框圈出了滑台做得到的走法。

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

把上限 $b$ 从 0.9 往下拖。开始时三个圆圈套在一起。拖到 0.6，橙圈和绿圈还在同一条竖线上，绿圈却比橙圈高。**两套走法的第一步一样，第二步变了。**

| 怎么处理上限 | 第一步 | 第二步 | 两步以后停在哪儿 |
|---|---:|---:|---:|
| 暂时不管上限 | 72.7 cm | 18.2 cm | 90.9 cm |
| 超出多少就截掉多少 | 60.0 cm | 18.2 cm | 78.2 cm |
| 按上限重新算 | 60.0 cm | 26.7 cm | 86.7 cm |

第二行少走了 12.7 厘米，第二步还按旧计划走，当然离终点更远。第三行让第二步多走了约 8.5 厘米。为什么只补回这么多？纸上算一行就够了。

## 把两步预测写进一个矩阵

把两次位移分别记作 $u_0$ 和 $u_1$，单位都用米。第一步走完，位置是 $u_0$。第二步走完，位置是 $u_0+u_1$。把两次位移写成一列 $U$，把两次到达的位置写成一列 $X$。两者之间只差一个做累加的矩阵 $S$。

$$
\begin{gathered}
U=\begin{bmatrix}u_0\\u_1\end{bmatrix},\quad
S=\begin{bmatrix}1&0\\1&1\end{bmatrix}\\
X=SU=\begin{bmatrix}u_0\\u_0+u_1\end{bmatrix}
\end{gathered}
$$

矩阵 $S$ 的第一列里有两个 1，因为第一步少走一点，两个时刻的位置都往后退。第二列只有下面那个 1，第二步怎么走都改不了第一步已经到过的位置。

现在给每套走法算一个分数。前两项是两次离终点的距离的平方，最后一项是两次移动距离的平方和乘上权重 $R$。我们选分数最小的走法。

$$
\begin{aligned}
J={}&(u_0-1)^2\\
&+(u_0+u_1-1)^2\\
&+R(u_0^2+u_1^2)
\end{aligned}
$$

先固定第一步为 0.6，权重为 0.5。跟第二步有关的就剩 $(u_1-0.4)^2+0.5u_1^2$。把它展开，配成平方。

$$
1.5\left(u_1-\frac{4}{15}\right)^2+\frac{4}{75}.
$$

括号为零时分数最低，所以第二步走 $4/15$ 米，约 26.7 厘米。再把滑块上的 $R$ 拖到 0，移动距离不再扣分，第二步就会回到开头想的 40 厘米。

如果更在意这一步和上一步差了多少，就得改成对输入增量计分，同时记住上次发出的指令。[四足 MPC 跟踪实验](/posts/quadruped-mpc-kinematics/#一个可以自己拖的-mpc-例子)里可以直接比较这两种计分方式。

## 把代价翻译给求解器

刚才暂时认定了第一步就该走到上限。有没有可能第一步再少走一点，最后分数更低？图里的小程序会把方框的四条边逐条检查。换成更多步，手算很快就不划算了。

[OSQP 的标准形式](https://osqp.org/docs/solver/index.html)用 $\tfrac12 U^\top P U+q^\top U$ 表示目标，约束写成 $l\le AU\le h$。展开上式，扔掉不影响最优位置的常数 2，得到

$$
\begin{gathered}
P=2\begin{bmatrix}2+R&1\\1&1+R\end{bmatrix},\\
q=\begin{bmatrix}-4\\-2\end{bmatrix},\quad A=I
\end{gathered}
$$

这里 $U$ 装的是两次位移，$X$ 装的是两次位置。$A$ 取单位阵，约束就变成每次都满足 $0\le u_k\le b$。这种目标函数是二次式、约束是线性的优化问题，叫二次规划，常写成 QP。

<details class="article-derivation"><summary>怎样确认第一步确实该走满 60 厘米？</summary>

取 $R=0.5$。先解不带上限的 $PU+q=0$，得到 $(8/11,2/11)$，也就是表中第一行。第一步超过了 0.6 米。再把刚才算出的 $(0.6,4/15)$ 代进 $PU+q$，得到 $(-7/15,0)$。

第二个分量为零，说明在这条边上已经找到了最小值。第一个分量是负的，沿允许的方向减小第一步只会让分数变高。这道题是凸的，所以这个点就是整个方框内的最优点。

</details>

## 用 Python 复核一次

装好 `numpy scipy osqp` 就能运行。示例用 OSQP 1.x。求解器省略了常数 2，所以代码在最后把它加回来，和原来那套计分方法对上。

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

算了这么久，滑台只收到一条指令，往前走 60 厘米。第二步的 26.7 厘米先留在计划里。

读回位置。假设真的到了 0.6 米，还剩 0.4 米。这时控制器又向前看两步，相当于把最初那道题里的 1 米换成 0.4 米。矩阵 $P$ 不动，向量 $q$ 乘以 0.4。新的第一步是 $0.4\times8/11$ 米，约 **29.1 厘米**，已经和刚才计划的 26.7 厘米不同了。

这就是模型预测控制（MPC）里的滚动预测。算第二步是为了知道第一步会给后面留下多少距离。等第二次真的要走时，得用新读数再算一次。如果第一次只走到 0.55 米，这时就该从剩下的 0.45 米算起。

[精灵 G2 的双手实验](/posts/agibot-g2-whole-body-mpc/)把两步换成了 12 步，每 20 毫秒重算一次。想看代码如何更新初始状态，可以对照 [OSQP 的 MPC 示例](https://osqp.org/docs/examples/mpc.html)。这里的脚本只做离线验算，若求解失败会直接报错。

<div hidden data-study>
<!-- 前置：把每一步的位移加起来就能读懂图。后面再展开平方、用矩阵和 Python 验算。 -->
<!-- 路线：python-first / quadruped-mpc-kinematics / arm-impedance-ctrl / 两步约束优化 -->
<!-- 符号：R=输入幅值的惩罚权重；b=每一步允许的最大位移；S=把位移累加成预测位置的矩阵；u=单步位移；x=当前位置；U=待求的两步输入；X=两个预测位置；P=二次项矩阵；q=线性项系数；J=两次跟踪误差和输入惩罚之和；A=约束矩阵；l=约束下界；h=约束上界 -->
<!-- 摘要@把两步预测写进一个矩阵：第一步同时影响两个预测时刻，代价里因此出现交叉项。 -->
<!-- 摘要@把代价翻译给求解器：把计分公式展开成二次规划，再确认第一步确实应该走到上限。 -->
<!-- 摘要@拖动边界看最优点：把可行域缩小，观察简单截断与约束最优点怎样分开。 -->
<!-- 摘要@用 Python 复核一次：用原始代价、边界与求解状态三项检查矩阵是否写对。 -->
<!-- 摘要@下一轮从哪开始：只执行第一步，再按测得的位置更新下一轮目标。 -->
<!-- 讲解@solver.setup：5-8=把预测关系代入跟踪目标，构造二次项与一次项。；9-12=单位阵让每个决策变量各自服从上下界。；13-16=检查求解状态后才取结果。；17-20=回到原问题，检查可行性并补回常数项。 -->
<!-- 对比@solver.setup：R, b = 0.5, 0.6⇒R, b = 0.5, 0.9 -->
</div>
