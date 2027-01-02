---
title: ServoID 测到的 15.52 毫秒，都是延迟吗？
slug: servoid-position-loop-identification
date: 2027-01-01
updated: 2027-01-02
tags: [系统辨识, 运动控制, MPC, MuJoCo, C++]
summary: 仿真里把电机指令推迟了 13 毫秒，肩关节却测出 15.52 毫秒。去掉这段等待再跑一遍，看看多出的时间从哪来。
cover: assets/uploads/m3vo2y-m3vo2y-0a4a5a79d8.webp
coverPos: 62% 44%
featured: false
draft: false
archived: false
---

[让 G2 往前送横杆](/posts/agibot-g2-whole-body-mpc/)时，程序每隔 20 毫秒就给电机发一次目标角度。现在只看其中一个关节。发完指令，过了 20 毫秒，编码器显示它只动了一点点。

有两种可能。电机很早就收到指令，一直在慢慢转。也可能是指令在路上等了很久，电机刚刚才开始转。只读这一个角度，分得清吗？

## 一条指令，三个时间点

先把电机想得简单一点。给它一个新的目标角度，等它慢慢转过去。用下面这组假设，看看前 20 毫秒发生了什么。

| 时刻 | 发生了什么 |
|---|---|
| 0 ms | 发出新指令 |
| 13.5 ms | 指令开始起作用，关节开始动 |
| 60.5 ms | 又过了 47 ms，关节走完最终变化量的约 63% |

前面等的 13.5 毫秒叫延迟 $L$。动作开始后，用了 47 毫秒走完约 63%，这段时间叫时间常数 $\tau$。**一段管什么时候开始，另一段管开始后走得多快。**

把这两个数代进去，第 20 毫秒读编码器，电机实际上只动了 6.5 毫秒，走完约 **12.9%**。点「运行」，只把延迟拖到 0，关节还是原来那么快，同一时刻却已经走完了 **34.7%**。

```js run
demo.root.innerHTML=`
<div class="demo-controls">
 <label>延迟 L <input type="range" min="0" max="60" step="0.5" value="13.5"><output></output></label>
 <label>时间常数 τ <input type="range" min="10" max="180" step="1" value="47"><output></output></label>
</div>
<canvas width="640" height="284" style="width:100%;height:auto;max-width:720px;margin:auto" role="img" aria-label="蓝色为单位阶跃响应，橙色为第一个控制周期的采样点"></canvas>
<div role="status" style="font:14px/1.8 system-ui;font-variant-numeric:tabular-nums;margin:4px 8px"></div>`;
const [L,T]=demo.root.querySelectorAll('input'),o=demo.root.querySelectorAll('output');
const c=demo.root.querySelector('canvas'),ctx=c.getContext('2d');
const status=demo.root.querySelector('[role=status]');
function draw(){
  const l=+L.value,t=+T.value;
  const y=x=>x<=l?0:1-Math.exp(-(x-l)/t);
  o[0].value=l.toFixed(1)+' ms'; o[1].value=t+' ms';
  const X=x=>60+x*550/400,Y=q=>238-200*q;
  ctx.clearRect(0,0,640,284);ctx.font='16px system-ui';
  function line(x,y,u,v,color,width=1){
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  ctx.fillStyle='#77869e';ctx.textAlign='right';
  for(const q of [0,.25,.5,.75,1]){
    line(60,Y(q),610,Y(q),'#94a3b84d');ctx.fillText(100*q+'%',52,Y(q)+5);
  }
  ctx.textAlign='center';
  for(let j=0;j<=400;j+=100){
    line(X(j),38,X(j),238,'#94a3b84d');ctx.fillText(j+' ms',X(j),266);
  }
  ctx.setLineDash([5,4]);line(X(l+t),Y(y(l+t)),X(l+t),Y(0),'#109780',2);
  line(X(20),38,X(20),238,'#da7825',2);ctx.setLineDash([]);
  for(let j=0;j<400;j++)line(X(j),Y(y(j)),X(j+1),Y(y(j+1)),'#397ede',3);
  for(const [time,color] of [[20,'#da7825'],[l+t,'#109780']]){
    ctx.beginPath();ctx.arc(X(time),Y(y(time)),5,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
  }
  ctx.fillStyle='#109780';ctx.fillText('63.2%',X(l+t)+34,Y(y(l+t))+24);
  ctx.fillStyle='#da7825';ctx.fillText('20 ms',X(20),23);
  status.textContent='第一拍走完 '+(100*y(20)).toFixed(1)+'%，到 '+(l+t).toFixed(1)+' ms 走完 63.2%，到 240 ms 走完 '+(100*y(240)).toFixed(1)+'%。';
}
L.oninput=T.oninput=draw;draw();
```

试着把 $L$ 调到 20 ms 以上，橙点就落在零上了。再把 $L$ 调回 13.5 ms，单独增大 $\tau$。橙点会越来越低，关节仍然从 13.5 ms 开始动。这个阶跃只用来画图。

<details class="article-derivation"><summary>12.9% 和 63.2% 从哪里来？</summary>

把初始保持指令记作 $u_0$，停稳时的读数记作 $q_e$。受载荷和重力补偿影响，两个值可能不一样。用[带延迟的一阶模型](https://apmonitor.com/pdc/index.php/Main/FirstOrderSystems)近似关节的位置响应。

$$
\tau \dot q(t)+q(t)=q_e+K[u(t-L)-u_0].
$$

$K$ 是稳态增益。指令改变一个单位，等足够久，关节角就改变 $K$ 个单位。对一次阶跃，在 $t\ge L$ 时，已经走完的比例是 $1-e^{-(t-L)/\tau}$。代入 6.5 ms 和 47 ms 得到 12.9%。等够一个 $\tau$，比例就变成 $1-e^{-1}\approx63.2\%$。

</details>

## 明明只等了 13 毫秒，为什么测出 15.52？

现在反过来。假设手上只有发出去的指令和编码器读数，能不能找一组延迟、时间常数和增益，把刚才那条曲线画回来？这个过程就叫**位置环辨识**。

我在 MuJoCo 里搭了一台两连杆机械臂，肩和肘各有一个电机。仿真每步 1 ms，我让每条新指令多等 13 步才交给电机。把记录交给 [ServoID](/projects/servoid/) 去拟合，肩关节给出的延迟是 **15.52 ms**，肘关节是 **14.21 ms**。

两个电机等的时间明明一样。把那 13 步去掉，再用同一套动作试一遍。

| 关节 | 直接交给电机 | 多等 13 ms | 两次拟合值相减 |
|---|---:|---:|---:|
| 肩 | 2.55 ms | 15.52 ms | 12.97 ms |
| 肘 | 1.30 ms | 14.21 ms | 12.91 ms |

即使指令直接交给电机，拟合结果也没回到零。连杆有惯量，驱动有阻尼，肩和肘还会互相带动。拿刚才的简单模型去拟合这两个关节的运动，把曲线往右挪一点，往往贴得更好。拟合器就把这部分差别也算进了延迟。

所以读到 15.52 毫秒，我会先问它是怎么量出来的。这里能和人为加进去的 13 毫秒对上的，是两次结果的**差值**。如果要查网络里到底花了多久，还得在消息经过的地方分别记时间。

### 打开一行记录看看

[逐轴报告](/assets/tools/servoid/joint/index.html)里选肩关节，手指点一下曲线就能看读数。图上显示相对起始位置的变化量，单位是毫弧度。要看绝对角度，打开[肩关节的 CSV](/assets/tools/servoid/joint/traces/axis_0.csv)，找 `t_s` 为 2.5 和 2.74 的两行。

| 时间 | 指令角度 | 实际角度 | 模型算出的角度 |
|---|---:|---:|---:|
| 2.50 s | 0.183681 | 0.186908 | 0.186909 |
| 2.74 s | 0.183680 | 0.184096 | 0.184096 |

表里的单位是 rad。这 240 毫秒里，指令几乎没变，肩膀却还在转。它在追前面发出的指令。两行相差 240 毫秒，也正好是 G2 控制器向前看的时间。这里的模型列是整段轨迹的拟合回放，专门考察「从现在开始预测 240 毫秒」要看报告里的窗口末端误差。

如果只想拿系数接控制器，可以直接跳到[把结果放回 MPC](#把结果放回-mpc)。下面从已知答案的例子开始，走一遍 [C++ 工具](https://github.com/luoyebai/ServoID)的使用过程。

## 先验证自己的辨识器

两连杆到底该用多少毫秒描述，很难事先写出标准答案。先让程序自己造两根虚拟轴，一根快，一根慢。生成数据时把延迟和时间常数记下来，再加入固定偏移、采样抖动和少量噪声，最后只把指令和反馈交给拟合器。

```sh
git clone https://github.com/luoyebai/ServoID.git
cd ServoID
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
ctest --test-dir build -C Release --output-on-failure
./build/servoid demo --out out/demo
```

上面的程序路径按 Ninja 或 Make 写。Windows 默认 Visual Studio 生成器改用 `.\build\Release\servoid.exe demo --out out/demo`。双击 `out/demo/index.html`，选择 `fast` 或 `slow`。输出目录要为空，重复实验换一个目录名。

| 关节 | 仿真设定的 τ / L | 拟合出的 τ / L | 独立验证 FIT |
|---|---:|---:|---:|
| fast | 47 / 13.5 ms | 47.00 / 13.50 ms | 99.83% |
| slow | 320 / 24.25 ms | 320.00 / 24.25 ms | 99.82% |

比如快轴原来设的是 13.5 毫秒，程序找回了 13.50 毫秒，连半毫秒也保留下来了。最后一列 FIT 衡量模型在另一段动作上和记录有多贴近。这个例子是按同一种数学模型生成和拟合的，接下来再换成有惯量的连杆。

## 激励轨迹怎么设计

模拟两连杆时，我从一个静止姿态出发，一次只变一个位置目标，同时记录两根轴。训练约 23.60 s，验证约 18.53 s。可以先生成[示例配置](https://github.com/luoyebai/ServoID/blob/main/examples/axes.csv)里的轨迹，检查 `peaks.csv` 和 `offsets.csv`。

```sh
./build/servoid plan --axes examples/axes.csv --command-hz 100 --out out/plan
```

**先慢慢往返。** 从停住的位置往正方向走一点，回来，再往负方向走一点，回来。每到一个位置都等它停稳。往两边发一样大的变化量，最后走得一样远吗？从两边回到原点，编码器读数一样吗？这两次比较可以查增益和方向相关的迟滞。

<details class="article-derivation"><summary>一段往返至少要留多长时间？</summary>

从 $u_a$ 运动到 $u_b$，用五次曲线使起止速度和加速度为零。令 $s=t/T$，$d=|u_b-u_a|$。

$$
\begin{aligned}
P(s)&=10s^3-15s^4+6s^5,\\
u(t)&=u_a+(u_b-u_a)P(s).
\end{aligned}
$$

五次曲线的归一化最大速度是 1.875，最大加速度约为 5.774，最大加加速度是 60。给定运动范围和各项限制后，选择满足下面关系的段长，向上取整到一个指令周期。

$$
\begin{aligned}
T_v&=1.875d/v_{\max},\\
T_a&=\sqrt{5.774d/a_{\max}},\\
T_j&=\sqrt[3]{60d/j_{\max}},\\
T&\ge \max(T_v,T_a,T_j).
\end{aligned}
$$

</details>

**再让动作有快有慢。** 只来回慢慢走一遍，延迟多一点和电机转得慢一点，画出来很像。换几个频率再试，两种情况就更容易分开。我加了 7 个对数间隔的正弦，外面乘 $\sin^4(\pi t/T)$ 窗，频率范围 0.25–7 Hz。高频分量会显著放大加速度和加加速度，所以每个频率都单独限幅。这个频带只用于示例。

换成其他设备，可以先用小幅平滑往返粗估 $\tau$，再看 $f_c=1/(2\pi\tau)$。假如 $\tau=0.4$ s，拐点约 0.40 Hz，只扫 3–7 Hz 会丢掉关键低频信息。若 $\tau=0.04$ s，拐点接近 4 Hz，只有低频保持段也不够。先看实际采样和信噪比是否支持所选频带。

**留一段新动作做验证。** 这次先负后正，两边幅度不一样，再从低频一路扫到高频。整段都留到最后再用。相邻几帧往往很像，从同一条曲线里随机抽几个点来考模型，题目就太容易了。[独立验证数据的选择](https://www.mathworks.com/help/ident/ug/selecting-subsets-of-data.html)也适用于这里。

## 两条时间线怎样对齐

假设每 10 ms 发一条指令，每 5 ms 收一帧反馈，指令要等 13.5 ms 才起作用。收到 15 ms 那帧反馈时，离它最近的是 10 ms 发的指令。可它们能配成一对吗？

| 时间 | 指令和反馈 |
|---|---|
| 0 ms | 发出 A |
| 10 ms | 发出 B |
| 13.5 ms | A 开始起作用 |
| 15 ms | 读反馈，A 只作用了 1.5 ms |
| 23.5 ms | B 到现在才开始起作用 |

这帧反馈里甚至还看不到 B 的影响。两份日志按行号拼起来，或者给反馈找一条时间最近的指令，都会在这里配错。

我分两个文件记。下面是示意片段，命令和状态的时间戳分别递增。

```csv
joint,split,t_ns,seq,u_rad,accepted,limited,reply_ns
shoulder,train,1000000000,0,0.2,1,0,1000300000
shoulder,train,1010000000,1,0.2,1,0,1010300000
```

```csv
joint,split,t_ns,seq,q_rad,fault,rx_ns
shoulder,train,1001000000,0,0.1999,0,1001800000
shoulder,train,1006000000,1,0.2001,0,1006800000
```

`t_ns` 用同一个单调时基。设备时钟和主机时钟要先校准偏移和漂移。若拿不到采样时刻，只能用到达时间拟合，得到的延迟会包含反馈链路。接口返回时间 `reply_ns` 也不能证明电机在那一刻执行了命令。

程序会试很多组参数。每试一组，就按这组延迟去排 A 和 B 生效的先后顺序，画出一条预测的角度曲线，再和编码器记录比较。

<details class="article-derivation"><summary>指令在两帧反馈之间生效，怎样算出下一帧？</summary>

给定候选 $\tau,L$，把每条命令生效的时刻 $t_i+L$ 插入测量时间线，在两次事件之间按零阶保持精确推进。令 $z$ 表示单位增益、去工作点的响应。

$$
\begin{aligned}
\lambda&=e^{-\Delta/\tau},\\
z(t+\Delta)&=\lambda z(t)+(1-\lambda)(u-u_0).
\end{aligned}
$$

只剩 $\hat q=q_e+Kz$，一次线性最小二乘就能求出 $q_e,K$。对 $\log\tau,L$ 做网格搜索和局部细化，选择训练段整条位置曲线误差最小的那一组。这个做法无需对有噪声的编码器位置求导。

</details>

用前面生成的日志走一遍相同流程。真实记录只需按[采集协议](https://github.com/luoyebai/ServoID/blob/main/docs/logs.md)保存成 `commands.csv` 和 `feedback.csv`，再替换 `--logs` 目录。

```sh
./build/servoid check --logs out/demo/logs
./build/servoid fit --logs out/demo/logs --out out/fit --step-ms 20 --horizon 12
```

`quality.csv` 先看时间间隔和保持段噪声。`summary.csv` 再看拟合值、验证误差和复核标志。程序返回 2 表示报告已经写出，但有结果需要复核。返回 1 时先排查输入或计算错误。

## 复现开头的 MuJoCo 实验

从仓库根目录打开终端。用 [MuJoCo 的 Python 包](https://pypi.org/project/mujoco/3.14.0/)取得头文件和动态库，采集过程直接调用 C API。以下是 Windows 开发者 PowerShell 和 Ninja 的命令。Linux 命令在[项目 README](https://github.com/luoyebai/ServoID#原生-mujoco-复现)中。

```powershell
python -m pip install mujoco==3.14.0
$MJROOT = python -c "import mujoco,pathlib; print(pathlib.Path(mujoco.__file__).parent)"
cmake -S . -B sim -G Ninja -DSERVOID_MUJOCO=ON "-DMUJOCO_ROOT=$MJROOT" -DCMAKE_BUILD_TYPE=Release
cmake --build sim --parallel
ctest --test-dir sim --output-on-failure
```

两次运行只改变输入等待时间。第二次加上 `--frames 1`，会在逐轴试验之外，额外生成一条两轴同时运动的留出轨迹。

```powershell
.\sim\servoid_mj.exe --model examples/two_link.xml --axes examples/axes.csv --out out/zero
.\sim\servoid.exe fit --logs out/zero --out out/zero-fit
.\sim\servoid_mj.exe --model examples/two_link.xml --axes examples/axes.csv --lag-ms 13 --frames 1 --out out/arm
.\sim\servoid.exe fit --logs out/arm --out out/joint
```

在[逐轴报告](/assets/tools/servoid/joint/index.html)里选肩关节，辨识出的时间常数约 117.13 ms，肘关节约 48.53 ms。如果两个关节都写成 60 ms，肩的动作会被预测得过快，肘则相反。点开[完整拟合表](/assets/tools/servoid/joint/summary.csv)可以检查各自的窗口误差。

## 两个关节一起动，逐轴预测还够用吗？

想象前臂保持弯曲，只让大臂向前抬。即便没有给肘换目标，肩的运动也会带着前臂走，肘关节的读数可能跟着变。这种相互影响叫耦合。先打开 `coupling.csv`，比较未激励关节的最大偏移和本次输入峰值。这个比值随姿态、频带、负载变化。是否值得为它增加模型维数，最终还得看任务允许多少末端误差。

逐轴模型只看各自收到的指令。多轴模型还会看另一个关节刚才收到了什么指令、转了多少。这样就能用肩的变化去解释肘的偏移。

<details class="article-derivation"><summary>怎样让预测同时用到肩和肘最近 20 毫秒的指令？</summary>

设 $p_k=q_k-q_0$，$v_k=q_k-q_{k-1}$，$w_k=u_k-u_0$。这里的 $v_k$ 是相邻采样帧的角度差。

$$
v_{k+1}-v_k=Cp_k+Dv_k+\sum_{i=0}^{P-1}E_i w_{k-i}.
$$

非对角项允许肩的输入影响肘的响应。5 ms 一帧时，取 $P=5$，包括当前输入以及过去 5、10、15、20 ms 的输入，覆盖了示例的等待时间。回归前按特征列能量做缩放，用岭回归求系数，再检查无输入时预测是否衰减。

</details>

```powershell
.\sim\servoid.exe mimo --frames out/arm/frames.csv --taps 5 --compare-logs out/arm --out out/multi
```

我用逐轴运动训练两种模型，再在**同一条双关节同时运动的轨迹**上测试。例如从第 2 秒出发，只给模型当时已知的状态和后面 240 ms 的指令，先把这段里的编码器读数遮住。等模型算出第 2.24 秒的角度，再揭开答案。换很多个起点重复这个过程，把绝对误差从小到大排好，取排在 95% 位置的那个数（P95）。

| 预测 240 ms 后 | 逐轴模型 P95 | 耦合模型 P95 |
|---|---:|---:|
| 肩 | 26.131 µrad | 0.096 µrad |
| 肘 | 32.574 µrad | 0.432 µrad |

[打开多轴报告](/assets/tools/servoid/multi/index.html)可以切换关节。报告用 mrad，表格放大了 1000 倍换成 µrad。上面的差距来自无传感器噪声、无接触、小范围运动的仿真。即使是逐轴模型，32.574 µrad 对一根 0.5 m 的力臂也只对应约 0.016 mm 的局部位移。若工艺容许的误差远大于它，我会优先保留简单模型。

真机编码器有噪声，二阶差分会放大它。可以在训练段尝试 `--smooth-ms`，给指令和反馈同时施加相同的离线滤波。单独对反馈滤波容易改变输入输出的相位关系。保留原始验证数据，不要一边看最终测试结果一边调参数。

## 把结果放回 MPC

回到开头的 20 ms。假想的快轴要等 13.5 ms，前半段仍在执行旧指令，新指令只有最后 6.5 ms 能起作用。把延迟凑成一整拍，这 6.5 ms 就丢了。

实际两连杆的肩关节又是另一组数。打开 [mpc.csv](/assets/tools/servoid/joint/mpc.csv)，读第一行。`lag_steps` 写着 0，意思是还没等满一个周期。延迟的影响能在后面两列看到。

| 系数 | 肩关节的值 | 乘在哪个读数上 |
|---|---:|---|
| `a` | 0.84303 | 当前实测角度 |
| `b` | 0.03752 | 这次发出的指令 |
| `b_old` | 0.11945 | 上次发出的指令 |

把这三项加起来，再加上 `c_rad`，就是下一次预测的角度。保持当前角度和上次指令不变，假设只把本次指令增加 0.01 rad，下一帧的预测只增加约 **0.000375 rad**。仿真里这根轴的拟合延迟是 15.52 ms，新指令只赶上最后约 4.48 ms。

<details class="article-derivation"><summary>把一拍拆成新旧两段指令，计算上表的系数</summary>

令 $L=mh+r$，其中 $0\leq r<h$，$a=e^{-h/\tau}$，$\alpha=e^{-(h-r)/\tau}$。将前后两段常值输入分别积分得到

$$
q_{k+1}=a q_k+b u_{k-m}+b_{\rm old}u_{k-m-1}+c,
$$

$$
\begin{aligned}
b&=K(1-\alpha),\\
b_{\rm old}&=K(\alpha-a),\\
c&=(1-a)(q_e-Ku_0).
\end{aligned}
$$

</details>

若使用 C++ 库，`predict` 做的是同一件事。

```cpp
auto d = servoid::discretize(fit.model, 0.020);
double q_next = d.predict(q, command_at(k - d.lag),
                              command_at(k - d.lag - 1));
```

这里的 `command_at` 由应用提供。过去的指令从已发送历史取，未来的指令来自优化变量，启动时缺少的历史由真实保持值补齐。使用带符号的时间索引。若 TinyMPC 的优化量是位置增量，先把上次实际发出的位置指令并入状态，再累加增量。若伺服内部有插补，还要用插补后的输入规律复核预测。

多轴模式导出[矩阵 A](/assets/tools/servoid/multi/A.csv)、[矩阵 B](/assets/tools/servoid/multi/B.csv)和[工作点及轴顺序](/assets/tools/servoid/multi/offsets.csv)。状态依次是位置偏差、原始采样帧之间的角度差和过去的输入偏差。5 ms 模型升到 20 ms 时，输入在四个子步内保持不变。每拍的更新用 $A=F^4$ 和 $B=(I+F+F^2+F^3)G$。这里 $F,G$ 是原始帧周期下的状态和输入矩阵。

## 精灵 G2 的 19 个关节怎么安排

沿用上一篇的控制范围，两条手臂各 7 轴，躯干 5 轴。头部、夹爪和底盘另行处理。以下是实验设计建议，示例文件里的角度、频率和动力学参数不能当作 G2 的硬件配置。

::: note 真机前先确认
参照[智元 G2 用户手册](https://www.agibot.com.cn/support/manuals/genie/g2/user-manual)及实际版本的控制接口说明，由现场合格人员确认调试权限、底座状态、保持与制动、安全区、急停和停止流程。保留现有保护，避开夹点和碰撞区。出现异常或保护触发应立即按现场规程停机，紧急情况使用急停。ServoID 不接管机器人。
:::

1. **先静止采样。** 在批准的工况下确认 19 个名字、实际顺序、角度单位、零点和编码器所在侧。检查设备帧号和新鲜度。对外发布状态的时刻可能晚于真正的采样时刻。
2. **先选一根易观察的腕轴。** 其余轴保持。参考从当前已确认的保持指令开始，避免切换控制权时突跳。由小幅低速往返开始，在安全边界内确认响应高于静止噪声，再决定是否扩展频带。静止测量角和保持指令可能不同。
3. **按组推进。** 腕、肘、肩分别试，左右臂分别核对。躯干会改变两只手的位置、整机重心与稳定裕度，独立评估后再测。每次同时记录其余 18 轴的响应、速度、电流或力矩、温度、控制模式、限幅、故障和底座运动。
4. **按工况留数据。** 不同姿态、工具和负载分别建目录，做重复试验。丢帧、拒收、限幅、外部接触和模式变化单独标记，避免把保护动作拟合进正常模型。
5. **按双手任务验收。** 把同一时刻的整组预测关节角和实测角分别送进正运动学，计算两只手的位置、方向和相对位姿误差。先对耦合明显的小组增加模型维数。如果手上的误差已经满足任务预算，就没有必要把所有关节并成一个大模型。

回到最开始那次读数。只看 20 毫秒后转了多少，分不开「等得久」和「转得慢」。把前后几次指令和反馈放到同一条时间线上，才有机会分清它们。最后再拿一段没参与拟合的动作，看看模型能不能说准 12 个周期后手在哪里。

[项目源码](https://github.com/luoyebai/ServoID) · [日志与被动采集接口](https://github.com/luoyebai/ServoID/blob/main/docs/logs.md) · [完整模型推导](https://github.com/luoyebai/ServoID/blob/main/docs/model.md)

封面来自 [Wallhaven](https://wallhaven.cc/w/m3vo2y) · [插画原作](https://www.pixiv.net/en/artworks/86544307)。

<div hidden data-study>
<!-- 前置：从两条曲线开始。指令角度是想让电机转到哪儿，反馈角度是它真正转到了哪儿。 -->
<!-- 路线：ros-sim / agibot-g2-whole-body-mpc / servoid / 精灵 G2 全身 MPC -->
<!-- 符号：L=指令开始生效前的等待时间；τ=一阶响应走完最终变化量约 63% 所需的时间；K=关节停稳后的角度变化与指令变化的比值；q=编码器读到的角度；h=控制周期；u=位置指令 -->
<!-- 摘要@一条指令，三个时间点：20 毫秒里先等 13.5 毫秒，留给电机转动的就只剩 6.5 毫秒。 -->
<!-- 摘要@明明只等了 13 毫秒，为什么测出 15.52？：把额外等待去掉再测一次，肩关节仍拟合出 2.55 毫秒。两次相减，才接近设定值。 -->
<!-- 摘要@先验证自己的辨识器：用两根已知快慢的虚拟轴，看看能不能找回设定的半毫秒延迟。 -->
<!-- 摘要@激励轨迹怎么设计：先慢慢往返，再让关节快慢交替，最后留一整段新动作做验证。 -->
<!-- 摘要@两条时间线怎样对齐：15 毫秒时收到的反馈，还来不及反映第 10 毫秒发出的那条指令。 -->
<!-- 摘要@复现开头的 MuJoCo 实验：一组直接执行，一组多等 13 毫秒，比较同一条手臂的两份拟合结果。 -->
<!-- 摘要@两个关节一起动，逐轴预测还够用吗：把编码器读数遮住 240 毫秒，用同一段动作比较两种模型的预测。 -->
<!-- 摘要@把结果放回 MPC：一条新指令只赶上本周期最后几毫秒，预测时要把上一条指令也带上。 -->
<!-- 摘要@精灵 G2 的 19 个关节怎么安排：一根轴动时记录其余关节，最终回到两只手检查预测误差。 -->
</div>
