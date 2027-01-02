---
title: 从仿真到实机，先查左右膝有没有接反
slug: sim2real-policy-checklist
date: 2026-12-13
updated: 2027-01-02
tags: [强化学习, Sim2Real, 仿真, Python]
summary: 给左右膝各填 0.4，交换两列也能通过测试。把左边改成 0.7，跟着这一帧走完采样、推理和下发，找到第一处差异。
cover: assets/bg/neon.webp
thumbPos: "4% 50%"
featured: false
draft: false
archived: false
---

假设你刚把一个走路策略从训练环境搬到机器人的电脑上。程序读到左右膝的角度，算出下一次希望它们弯到哪儿。模型能打开，输入有两列，输出也有两列。拿机器人站直时的一帧数据回放，两边的结果完全相同。

能放心说左右腿没弄反吗？

| 测试时的姿势 | 训练程序读到的左 / 右 | 部署程序把两列读反了 |
|---|---|---|
| 两条腿弯得一样多 | 0.4 / 0.4 | 0.4 / 0.4 |
| 只把左膝再弯一点 | 0.7 / 0.4 | 0.4 / 0.7 |

角度都用弧度。第一行即使接反也看不出来。第二行更有用，只动左边，变化却跑到了右边。下面就用这一帧做一次离线检查，整个过程不用给电机发指令。

## 训练结束时多存一份样本

只有导出的模型文件，出了问题很难知道它在训练时看见过什么。选定一个训练好的版本，让它在仿真里走几步、转个弯。关掉为了探索而加的随机扰动，固定用来处理输入的均值和标准差，把同一时刻的四份数据一起存下来。

| 保存的位置 | 这一帧的左 / 右 | 在部署程序里核对 |
|---|---|---|
| 刚采到的关节角 | 0.7 / 0.4 | 时间、关节名、单位、正方向 |
| 准备送进网络的数 | 1 / −0.5 | 排列顺序、归一化、历史帧 |
| 网络给出的动作 | 0.8 / −0.4 | 使用的模型、计算精度、内部状态 |
| 准备下发的目标角 | 0.7 / 0.4 | 动作放大了多少、加了什么偏置、发给哪个关节 |

第一行和最后一行碰巧一样。要是程序干脆把输入抄到输出，这一帧居然也能通过。下一段就来挑一帧让它露馅。

## 对齐时钟和关节

先确认「同一帧」指的是什么。假设仿真每 2.5 毫秒算一次，策略算出一个动作后，仿真连续用它走 8 步。这样每隔 $8\times 2.5=20$ 毫秒才需要一个新动作，一秒算 50 次。[Isaac Lab 的环境配置](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/envs/manager_based_env_cfg.py)里把这里的 8 叫作 `decimation`。

所以要按时间把传感器采样、策略更新和底层控制对到一起。拿仿真的第 8 个物理步去对策略的第 8 次输出，很可能已经在比较两个不同的时刻。

接着只看左膝。为了能在纸上算完，这里把策略缩成一个乘法加一道上下限。

1. 左膝现在是 0.7 rad。减去平均角度 0.5，再除以标准差 0.2，得到 **1**。也就是比平均值高一个标准差。
2. 把 1 乘以 0.8，得到动作 **0.8**。动作只能取 −1 到 1 之间的数，超出就停在边界。
3. 动作乘以 0.25 rad，再加上默认角度 0.5 rad，得到目标角 **0.7 rad**。

把左膝再弯到 **0.9 rad**。第一步算出 2，第二步算出 1.6，超过上限只能取 1。最后的目标角就停在 $0.5+0.25\times1=0.75$ rad。现在，直接抄输入的程序会给出 0.9，错误就能看见了。

<details class="article-derivation">
<summary>把这三步对应到代码里的 q、z 和 a</summary>

$$
\begin{aligned}
z&=(q-0.5)/0.2\\
a&=\operatorname{clip}(0.8z,-1,1)\\
q^*&=0.5+0.25a
\end{aligned}
$$

$q$ 是采到的角度，$z$ 是送进网络的数，$a$ 是限幅后的动作，$q^*$ 是目标角。这里输入的均值和输出的默认角度刚好都是 0.5，换个模型两者可以不同。

接自己的策略时，还要检查缩放、加偏置和限幅的先后顺序。用 Isaac Lab 的话，可以直接翻[关节动作实现](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/envs/mdp/actions/joint_actions.py)，对着变量看每一步在哪里发生。

</details>

## 找到第一个不同的数

点「运行」，保留默认的 0.7，只勾「左右顺序反了」。先别看最后的目标角，从上往下看哪一行最早变色。然后保持勾选，把左侧角度拖到 0.4，看那一行还在不在。

```js run
demo.root.innerHTML=`
<div class="demo-controls">
<label><input type="checkbox">取前一帧</label>
<label><input type="checkbox">左右顺序反了</label>
<label><input type="checkbox">跳过归一化</label>
</div>
<label>左侧角度（rad）<input type="range" min=".2" max=".9" step=".05" value=".7"><output></output></label>
<div id="pairs"></div><output role="status"></output>`;
const [old,swap,raw,angle]=demo.root.querySelectorAll('input');
const [value,info]=demo.root.querySelectorAll('output');
const area=demo.root.querySelector('#pairs');
function stages(q,deploy){
  const frame=deploy&&old.checked?[.6,.45]:q.slice();
  const order=deploy&&swap.checked?frame.slice().reverse():frame;
  const z=deploy&&raw.checked?order:order.map(x=>(x-.5)/.2);
  const a=z.map(x=>Math.max(-1,Math.min(1,.8*x)));
  return [frame,order,z,a,a.map(x=>.5+.25*x)];
}
function show(){
  const q=[+angle.value,.4], names=['采样角度','关节排序','策略输入','网络动作','目标角度'];
  value.value=q[0].toFixed(2);
  const left=stages(q,false),right=stages(q,true);
  let first='';
  area.replaceChildren();
  function row(...cells){
    const line=document.createElement('div');
    line.style='display:grid;grid-template-columns:minmax(0,.86fr) repeat(2,minmax(0,1.2fr));gap:4px;padding:8px 0;border-bottom:1px solid var(--border);font:13px/1.5 system-ui;font-variant-numeric:tabular-nums';
    for(const text of cells){
      const item=document.createElement('span');
      item.textContent=text;line.append(item);
    }
    area.append(line);return line;
  }
  row('阶段','训练侧','部署侧');
  const pair=xs=>xs.map(x=>x.toFixed(2)).join(' / ');
  names.forEach((name,i)=>{
    const mismatch=left[i].some((x,j)=>Math.abs(x-right[i][j])>1e-6);
    const mark=!first&&mismatch;
    if(mark) first=name;
    const line=row(name,pair(left[i]),pair(right[i]));
    if(mark){line.style.color='var(--accent)';line.style.fontWeight='700'}
  });
  info.value=first?'首次差异出现在「'+first+'」。':'这帧数值一致。换一组输入再试。';
}
demo.root.addEventListener('input',show);show();
```

把左边调回 0.7，取消刚才的勾选。每次只开一个选项，可以得到三种完全不同的排查方向。

| 第一次不一样的地方 | 这次动了什么 | 先去看哪里 |
|---|---|---|
| 采样角度 | 取了前一帧的 0.6 / 0.45 | 时间戳、缓存读到了哪一帧 |
| 关节排序 | 左右顺序反了 | 关节名到数组下标的对应关系 |
| 策略输入 | 跳过归一化 | 均值、标准差和预处理代码 |

三种情况都可能让目标角出错。只盯着最后一行，连该打开哪个文件都不好判断。如果前面几行不同，最后一行却相同，也别跳过。比如两个动作原本是 1.2 和 1.6，经过限幅就都成了 1。

## 用 ONNX Runtime 核对推理

假如两边已经给出了相同的策略输入，接下来才轮到检查模型。下面在内存里建一个只做乘法和限幅的 ONNX 模型，用 NumPy 单独算出参考动作，再让 ONNX Runtime 算一遍。

安装 `numpy onnx onnxruntime` 即可运行，不用下载权重文件。对照 [ONNX Runtime 的 Python 接口](https://onnxruntime.ai/docs/api/python/api_summary.html)可以看到怎样传入一组数组。这里传给 `session.run` 的是标准化后的 `z`，取回的是限幅后的动作 `a`。

```python
import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper as h, TensorProto as T

def port(name):
    return h.make_tensor_value_info(name, T.FLOAT, [None, 2])

constants = [h.make_tensor(n, T.FLOAT, [], [v])
             for n, v in [("w", 0.8), ("lo", -1.), ("hi", 1.)]]
nodes = [h.make_node("Mul", ["z", "w"], ["raw"]),
         h.make_node("Clip", ["raw", "lo", "hi"], ["a"])]
graph = h.make_graph(nodes, "replay", [port("z")], [port("a")], constants)
model = h.make_model(graph, opset_imports=[h.make_opsetid("", 13)], ir_version=8)
onnx.checker.check_model(model)
session = ort.InferenceSession(model.SerializeToString(), providers=["CPUExecutionProvider"])

q = np.array([[.7, .4], [.9, .4], [.2, .5]], dtype=np.float32)
z = (q - .5) / .2
train = np.clip(.8 * z, -1., 1.)
deploy = session.run(["a"], {"z": z})[0]
np.testing.assert_allclose(deploy, train, rtol=1e-6, atol=1e-6)
print(np.round(.5 + .25 * deploy, 3))
```

正常运行时，打印的是最后一步的目标角。第一行是 `[0.7, 0.4]`，第二行是 `[0.75, 0.4]`，第三行是 `[0.25, 0.5]`。第二行试了上限，第三行试了下限。

点「对比」，把传给 `session.run` 的两列反过来再运行。程序会在打印前报 `AssertionError`。三帧、每帧两列，六个动作值全都没对上。第一帧本来是 0.8 和 −0.4，现在读成了 −0.4 和 0.8，远远超过这段代码给浮点误差留的余量。

换成自己的策略，参考动作要从训练侧保存的记录里取。假如两边直接共用一段写错的排序代码，比较多少遍都可能一致。带记忆的策略还要恢复同一时刻的内部状态，或者从同一个起点把前面的帧按顺序放一遍。

## 从回放走到实机

最后多看一眼时间。假设策略每 20 毫秒算一次，电脑跑模型只用了 3 毫秒，听起来很宽裕。但如果它取到的是 25 毫秒前的角度，等结果出来，这条腿的状态已经是 **28 毫秒前** 的了。

先让部署程序只读设备状态，把准备下发的目标写进日志。给采样、开始推理、结束推理和准备下发分别记时间，看看最慢的几帧在哪里等。再把测到的延迟带回仿真，重放同一段转弯、停止动作。

训练时可以在有依据的范围内改变质量、摩擦和延迟。验证时留出训练没用过的组合，分别看速度误差、跌倒次数和动作变化有多快。离线回放能检查两段程序算得是否一致，真机接触地面后的表现，还要按硬件、控制接口和现场条件另行验证。

再看一眼开头那张表。下次存样本时，除了站直的那一帧，记得把迈出第一步的那一帧也存下来。

如果两边在第一行就对不上，可以接着看[工具链里的 IMU 采样示例](/posts/humanoid-0-to-1-toolchain/#提前验证)，或用[通信延迟实验](/posts/ros2-latency-benchmark/#看看最慢的那几包)查哪一帧来晚了。

<div hidden data-study>
<!-- 前置：了解观测、动作与奖励的关系，能读懂 NumPy 数组。实验只用两维数据，不需要机器人。 -->
<!-- 路线：ros-sim / humanoid-0-to-1-toolchain / joysonrobot_comm / 策略逐帧回放 -->
<!-- 符号：q=两侧关节角，单位 rad；z=标准化后的输入；a=限幅后的策略动作；q*=下发前的目标角，单位 rad -->
<!-- 摘要@训练结束时多存一份样本：记录原始观测、预处理结果、网络动作和下发前目标，才能定位第一次偏离。 -->
<!-- 摘要@对齐时钟和关节：用仿真步长和动作保持步数算出策略频率，核对归一化、缩放和限幅的顺序。 -->
<!-- 摘要@找到第一个不同的数：用不对称样本暴露左右交换，再用限幅边界检查容易被掩盖的错误。 -->
<!-- 摘要@用 ONNX Runtime 核对推理：对三帧输入逐元素核对输出，再主动交换两列验证测试能够失败。 -->
<!-- 摘要@从回放走到实机：先只读状态并测量数据年龄，把真实时延带回仿真后再评估下一步。 -->
<!-- 讲解@session.run：6-10=每一帧两维，权重和限幅值用标量。；11-16=建立乘法和裁剪节点，检查模型后在 CPU 上创建会话。；18-20=准备非对称和限幅样本，独立计算参考动作。；21-23=逐项核对推理结果后才还原到关节角。 -->
<!-- 对比@session.run：{"z": z}⇒{"z": z[:, ::-1].copy()} -->
</div>
