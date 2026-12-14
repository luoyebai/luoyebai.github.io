---
title: 强化学习从训练到实机部署，先回放一帧
slug: sim2real-policy-checklist
date: 2026-12-13
updated: 2026-12-15
tags: [强化学习, Sim2Real, 仿真, Python]
summary: 用一帧关节数据检查归一化、动作顺序和时延，再用 ONNX Runtime 对照训练端输出。
cover: assets/bg/neon.webp
featured: false
draft: false
archived: false
---

同一段录制动作，训练环境里左膝抬起，接到部署程序后却成了右膝。程序没报错，输入输出形状也完全正确。先把电机输出断开，拿同一帧原始观测分别喂给训练端和部署端，从第一个不同的数字查起。

## 训练结束时多存一份样本

训练过程中，策略根据观测产生动作，环境推进并计算奖励。奖励提高只说明策略适应了这套环境。在训练侧评估时，固定一个检查点，关闭探索噪声，冻结归一化统计量。保留一次转弯前后的一小段数据，连同模型版本一起交付。

| 存什么 | 回放时检查什么 |
| --- | --- |
| 时间与原始状态 | 时间基准、关节名、单位、符号、缺失值 |
| 策略输入 | 特征顺序、历史帧、均值、标准差与裁剪 |
| 网络输出 | 确定性动作、模型精度、循环网络隐状态 |
| 下发前目标 | 缩放、默认位姿、动作限幅和索引映射 |

将训练、验证场景分开。训练时可以在有依据的范围内改变质量、摩擦和延迟，验证时固定一组没见过的组合，按速度跟踪误差、跌倒次数和动作变化率分别看结果。若只保存总回报，部署时很难判断失效发生在哪个环节。

## 对齐时钟和关节

假设训练环境的物理步长为 2.5 ms，一次动作保持 8 个物理步。策略更新周期为 $T=8\Delta t=20$ ms，也就是 50 Hz。[Isaac Lab 的环境配置](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/envs/manager_based_env_cfg.py)把这类分频参数称作 `decimation`。采样频率、推理频率和底层控制频率要分开记录。

用两条腿的关节角做缩小版练习。左、右关节的参考角均为 0.5 rad，标准差均为 0.2 rad。下式只是一层线性映射加限幅，便于手算，实际训练模型会复杂得多。

$$
z=\frac{q-0.5}{0.2},\qquad
a=\operatorname{clip}(0.8z,-1,1),\qquad
q^*=0.5+0.25a
$$

当前角度为 $(0.7,0.4)$，归一化后是 $(1,-0.5)$，动作是 $(0.8,-0.4)$，对应的目标角为 $(0.7,0.4)$。这是特意选择的自检样本。把左侧输入换成 0.9，输出会碰到限幅，目标只到 0.75。输入输出相同只是第一组样本的巧合。

这里有两次缩放。先把归一化输入 $z$ 乘以 $0.8$，再将结果限制在 $[-1,1]$ 内，得到动作 $a$。最后把 $a$ 乘以 $0.25$，加上参考角 $0.5$，得到目标角 $q^*$。

实际项目要按训练时的动作接口核对缩放、偏置和限幅的先后顺序。使用 Isaac Lab 时，可以对照[关节动作实现](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/envs/mdp/actions/joint_actions.py)。

## 找到第一个不同的数

运行后只打开一个开关。换序时总长度仍为 2，使用旧帧时数据类型也完全正确。比较每一行，找到第一个发生变化的阶段。旧帧来自人为设定的上一组角度，页面只在本地算数，不连接控制器。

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

把左侧角度拖到 0.4，再单独交换左右。两边刚好相等，错误就藏起来了。回归样本要包含非对称姿态、接近零输入和刚好触发限幅的状态。再想想另一种漏检情形，两个不同的网络输出都被裁到了 1。

## 用 ONNX Runtime 核对推理

下面在内存里构造一个小型 ONNX 模型，仅包含乘法和裁剪。它用来验证回放程序，不包含训练得到的权重。安装 `numpy onnx onnxruntime` 后即可运行，不需要下载模型文件。[ONNX Runtime 的 Python 接口](https://onnxruntime.ai/docs/api/python/api_summary.html)支持从序列化模型创建推理会话。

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

第一行目标应是 `[0.7, 0.4]`，后两行分别是 `[0.75, 0.4]` 和 `[0.25, 0.5]`。把传入会话的两列反过来，断言应该失败。若接入自己的策略，把 `train` 换成训练端保存的独立参考输出。共用同一份错误预处理代码，会让两端同时算错又彼此一致。

## 从回放走到实机

先让部署进程只读设备状态，输出写入日志。记录每帧采样、开始推理、结束推理和预计下发时间。一次推理用 3 ms，若输入已在队列里放了 25 ms，输出产生时数据至少已有 28 ms，超过了示例里一个策略周期。

下一步把录得的延迟分布带回仿真，复测转弯和停止。实机测试需要依据具体硬件、控制接口和现场条件确定边界与退出方式，离线数值吻合无法替代这一步。每次保留模型、配置、输入日志和首次偏离的时间戳，换模型时重放同一段记录。

继续看[工具链里的 IMU 采样示例](/posts/humanoid-0-to-1-toolchain/#提前验证)，再用[通信延迟实验](/posts/ros2-latency-benchmark/#看看最慢的那几包)判断偶发慢帧来自哪里。

<div hidden data-study>
<!-- 前置：了解观测、动作与奖励的关系，能读懂 NumPy 数组。实验只用两维数据，不需要机器人。 -->
<!-- 路线：ros-sim / humanoid-0-to-1-toolchain / joysonrobot_comm / 策略逐帧回放 -->
<!-- 符号：q=两侧关节角，单位 rad；z=标准化后的输入；a=限幅后的策略动作；T=一次策略更新所用的时间间隔；t=时间 -->
<!-- 摘要@训练结束时多存一份样本：记录原始观测、预处理结果、网络动作和下发前目标，才能定位第一次偏离。 -->
<!-- 摘要@对齐时钟和关节：用仿真步长和动作保持步数算出策略频率，核对归一化、缩放和限幅的顺序。 -->
<!-- 摘要@找到第一个不同的数：用不对称样本暴露左右交换，再用限幅边界检查容易被掩盖的错误。 -->
<!-- 摘要@用 ONNX Runtime 核对推理：对三帧输入逐元素核对输出，再主动交换两列验证测试能够失败。 -->
<!-- 摘要@从回放走到实机：先只读状态并测量数据年龄，把真实时延带回仿真后再评估下一步。 -->
<!-- 讲解@session.run：6-10=每一帧两维，权重和限幅值用标量。；11-16=建立乘法和裁剪节点，检查模型后在 CPU 上创建会话。；18-20=准备非对称和限幅样本，独立计算参考动作。；21-23=逐项核对推理结果后才还原到关节角。 -->
<!-- 对比@session.run：{"z": z}⇒{"z": z[:, ::-1].copy()} -->
</div>
