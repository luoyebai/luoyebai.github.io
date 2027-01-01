---
title: 用 ServoID 辨识位置环，13 ms 怎么成了 15.52 ms？
slug: servoid-position-loop-identification
date: 2027-01-01
tags: [系统辨识, 运动控制, MPC, MuJoCo, C++]
summary: 用 ServoID 给两连杆做位置环辨识。设计小幅激励、对齐两条时间线、区分响应速度与延迟，再用 240 ms 的独立预测比较逐轴和耦合模型。
cover: assets/uploads/m3vo2y-m3vo2y-0a4a5a79d8.webp
coverPos: 62% 44%
featured: false
draft: false
archived: false
---

我在 MuJoCo 里搭了一条两连杆机械臂。积分步长 1 ms，让电机比平时晚 13 个积分步收到位置指令。只看下发记录和关节角，肩关节拟合出 **15.52 ms**，肘关节是 **14.21 ms**。

多出来的时间从哪儿来？我把这 13 个积分步拿掉，其他条件全部不变，又跑了一遍。

| 关节 | 没有额外等待 | 增加 13 ms | 两次拟合之差 |
|---|---:|---:|---:|
| 肩 | 2.55 ms | 15.52 ms | 12.97 ms |
| 肘 | 1.30 ms | 14.21 ms | 12.91 ms |

**同一个实验做两次，差值才接近人为加进去的延迟。** 连杆有惯量，驱动有阻尼，两根杆会互相影响。用一个一阶环节去解释这些过程，拟合器会把一部分相位差计入延迟。拿 15.52 ms 直接给网络定责，很可能查错地方。

我把这套实验整理成了 [ServoID 项目](/projects/servoid/)。[C++17 源码](https://github.com/luoyebai/ServoID)、[逐轴报告](/assets/tools/servoid/joint/index.html)和[多轴报告](/assets/tools/servoid/multi/index.html)都能直接打开。本文的数值来自合成信号和仓库里的两连杆模型。文末讨论怎么把实验迁移到精灵 G2。

## 一条指令，三个时间点

[上一篇全身 MPC](/posts/agibot-g2-whole-body-mpc/)里，每 20 ms 给关节一个目标位置。现在只看一根轴。以保持指令 $u_0$ 为中心，实测平衡位置是 $q_e$，先拟合一个[带延迟的一阶模型](https://apmonitor.com/pdc/index.php/Main/FirstOrderSystems)。

$$
\tau \dot q(t)+q(t)=q_e+K[u(t-L)-u_0].
$$

$L$ 决定什么时候开始响应，$\tau$ 决定响应开始后跟得多快，$K$ 决定停稳后走多少。平衡位置 $q_e$ 可能因为载荷和重力补偿误差而偏离 $u_0$。

假设只做数学上的单位阶跃。下发时刻是 0，模型从 $L$ 开始动，到 $L+\tau$ 时走完最终变化量的 63.2%。下面把延迟和时间常数分开拖动，观察第一个 20 ms 控制周期结束时的位置。这里的阶跃只用于画图。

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

把 $L$ 拖过 20 ms，第一拍的变化就变成零。只把 $\tau$ 调大，同一拍仍能看到一点运动。这两种情况在 MPC 里需要不同的状态更新方式。

## 先验证自己的辨识器

直接上真机有个麻烦。即使程序稳定地给出一个数字，也不知道它离真值有多远。我的第一组输入来自代码生成的两个虚拟关节，有静态偏置、非整数拍延迟、两路采样抖动和小幅测量噪声。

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

这一步检查单位、符号、时间轴和求解器。真实机械系统的模型阶次是否合适，要换一组数据再看。

## 激励轨迹怎么设计

模拟两连杆时，我从一个静止姿态出发，一次只变一个位置目标，同时记录两根轴。训练约 23.60 s，验证约 18.53 s。可以先生成[示例配置](https://github.com/luoyebai/ServoID/blob/main/examples/axes.csv)里的轨迹，检查 `peaks.csv` 和 `offsets.csv`。

```sh
./build/servoid plan --axes examples/axes.csv --command-hz 100 --out out/plan
```

**先做低频往返。** 依次从保持点走到正偏移、回到保持点、走到负偏移、再回来。每次到位后停一段时间。正负方向的稳态增益、回到原点后的残余误差、是否有方向相关的迟滞，都能从这一段看出来。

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

**再补频带。** 单个很慢的往返里，较大的 $\tau$ 和较大的 $L$ 都能把曲线推迟，拟合器很难分清它们。我加了 7 个对数间隔的正弦，外面乘 $\sin^4(\pi t/T)$ 窗，频率范围 0.25–7 Hz。高频分量会显著放大加速度和加加速度，所以每个频率都单独限幅。这个频带只用于示例。

换成其他设备，可以先用小幅平滑往返粗估 $\tau$，再看 $f_c=1/(2\pi\tau)$。假如 $\tau=0.4$ s，拐点约 0.40 Hz，只扫 3–7 Hz 会丢掉关键低频信息。若 $\tau=0.04$ s，拐点接近 4 Hz，只有低频保持段也不够。先看实际采样和信噪比是否支持所选频带。

**最后换题。** 验证改成先负后正、幅值不对称的往返和线性扫频。我会把整条轨迹留出来，不从同一条时序里随机抽点凑验证集。[独立验证数据的选择](https://www.mathworks.com/help/ident/ug/selecting-subsets-of-data.html)也适用于这里。

## 两条时间线怎样对齐

假设位置命令 100 Hz，反馈 200 Hz，第一条命令在 0 ms 发送，下一条在 10 ms 发送。若第一条命令要等 13.5 ms，到 15 ms 采到反馈时，模型只受它影响了 1.5 ms。此时把 10 ms 的新指令和 15 ms 的反馈直接配对，因果关系就错了。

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

给定候选 $\tau,L$，把每条命令生效的时刻 $t_i+L$ 插入测量时间线，在两次事件之间按零阶保持精确推进。令 $z$ 表示单位增益、去工作点的响应。

$$
\begin{aligned}
\lambda&=e^{-\Delta/\tau},\\
z(t+\Delta)&=\lambda z(t)+(1-\lambda)(u-u_0).
\end{aligned}
$$

只剩 $\hat q=q_e+Kz$，一次线性最小二乘就能求出 $q_e,K$。对 $\log\tau,L$ 做网格搜索和局部细化，选择训练段整条位置曲线误差最小的那一组。这个做法无需对有噪声的编码器位置求导。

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

## 两个关节一起动，逐轴预测还够用吗

单独动肩时，肘的指令没有变化，肘的实测角却会变化。我会先打开 `coupling.csv`，比较未激励关节的最大偏移和本次输入峰值。这个比值随姿态、频带、负载变化。是否值得为它增加模型维数，最终还得看任务允许多少末端误差。

ServoID 还实现了一个多轴模型。设 $p_k=q_k-q_0$，$v_k=q_k-q_{k-1}$，$w_k=u_k-u_0$。这里的 $v_k$ 是相邻采样帧的角度差。

$$
v_{k+1}-v_k=Cp_k+Dv_k+\sum_{i=0}^{P-1}E_i w_{k-i}.
$$

非对角项允许肩的输入影响肘的响应。5 ms 一帧时，取 $P=5$，包括当前输入以及过去 5、10、15、20 ms 的输入，覆盖了示例的等待时间。回归前按特征列能量做缩放，用岭回归求系数，再检查无输入时预测是否衰减。

```powershell
.\sim\servoid.exe mimo --frames out/arm/frames.csv --taps 5 --compare-logs out/arm --out out/multi
```

我用逐轴运动训练两种模型，再在**同一条双关节同时运动的轨迹**上测试。每个起点用那一刻已知的状态，接下来 240 ms 只喂记录的输入。最后才拿预测角度和实测角度比较。下面取绝对误差的第 95 百分位，单位为微弧度。

| 预测 240 ms 后 | 逐轴模型 P95 | 耦合模型 P95 |
|---|---:|---:|
| 肩 | 26.131 µrad | 0.096 µrad |
| 肘 | 32.574 µrad | 0.432 µrad |

[打开多轴报告](/assets/tools/servoid/multi/index.html)可以切换关节。报告用 mrad，表格放大了 1000 倍换成 µrad。上面的差距来自无传感器噪声、无接触、小范围运动的仿真。即使是逐轴模型，32.574 µrad 对一根 0.5 m 的力臂也只对应约 0.016 mm 的局部位移。若工艺容许的误差远大于它，我会优先保留简单模型。

真机编码器有噪声，二阶差分会放大它。可以在训练段尝试 `--smooth-ms`，给指令和反馈同时施加相同的离线滤波。单独对反馈滤波容易改变输入输出的相位关系。保留原始验证数据，不要一边看最终测试结果一边调参数。

## 把结果放回 MPC

举个很容易写错的例子。$h=20$ ms、$L=13.5$ ms 时，第一拍的前 13.5 ms 仍然由上一条命令驱动。将延迟四舍五入到一拍，就把本拍最后 6.5 ms 的作用丢了。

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

这几列已经写进 [mpc.csv](/assets/tools/servoid/joint/mpc.csv)。若使用 C++ 库，`predict` 做的是同一件事。

```cpp
auto d = servoid::discretize(fit.model, 0.020);
double q_next = d.predict(q, command_at(k - d.lag),
                              command_at(k - d.lag - 1));
```

这里的 `command_at` 由应用提供。过去的指令从已发送历史取，未来的指令来自优化变量，启动时缺少的历史由真实保持值补齐。使用带符号的时间索引。若 TinyMPC 的优化量是位置增量，先把上次位置参考并入状态，再累加增量。若伺服内部有插补，还要用插补后的输入规律复核预测。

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

回到开头。要查网络，就对齐设备和主机的时钟，分段测传输、排队与执行。要做 MPC，最有用的检验是换一条动作，看 12 拍后两只手会出现在什么地方。

[项目源码](https://github.com/luoyebai/ServoID) · [日志与被动采集接口](https://github.com/luoyebai/ServoID/blob/main/docs/logs.md) · [完整模型推导](https://github.com/luoyebai/ServoID/blob/main/docs/model.md)

封面来自 [Wallhaven](https://wallhaven.cc/w/m3vo2y) · [插画原作](https://www.pixiv.net/en/artworks/86544307)。
