---
title: 仿真
slug: ros-sim
tags: [仿真, Gazebo, MuJoCo, URDF, sim2real, 视觉组教程]
summary: 把仿真步长减半，观察控制频率会不会翻倍。再核算 URDF 里的立方体惯量，用三组对照分清步长与控制周期的影响。
featured: false
draft: false
archived: false
order: 3
collection: vision
---

# 物理步长减半，控制器也变快了吗？


--

两次实验使用同一个控制器，第二次把仿真步长从 1 ms 调到 0.5 ms。跟踪误差变小了，能把改善归给积分精度吗？


--

先检查控制器多久更新一次，再核对模型参数与记录方式。只有知道两次实验具体改了什么，结果才有可比性。

--

![物理引擎多走了一步，控制器也要跟着加班吗？](assets/docs/memes/bot-ruler.webp "机器人拿着尺子量步长")

----
## 先定义要验证的事情


--

- 系统集成：节点、话题、坐标和启动配置是否正确？

--

- 控制：在设定的动力学与噪声下，跟踪误差和稳定性怎样？

--

- 感知：渲染数据是否覆盖实际光照、视角与材质？

--

- 学习：训练分布是否覆盖部署条件？


--

记录版本、随机种子、时间步和初始状态；不同硬件或引擎版本不保证逐位相同结果。

----
## 按能力选择工具


--

| 工具 | 常见用途 | 选择时核对 |
|---|---|---|
| Gazebo | ROS 系统、传感器与场景联调 | ROS/发行版配对、插件 |
| MuJoCo | 机器人动力学与控制实验 | 接触模型、执行器参数 |
| Isaac Sim / Isaac Lab | 传感器合成、机器人与学习工作流 | GPU、显存、并行方式 |
| PyBullet | 快速物理原型 | API、模型导入与维护需求 |


--

本课使用 ROS 2 Jazzy，可搭配 Gazebo Harmonic。比较不同工具的速度时，记录机器人数量、接触数量、硬件和渲染设置。

----
## 三种时间要分清楚


--

<!--fig:sim-loop-->


--

物理步长、控制周期、渲染周期可以不同。例如物理 1 ms、控制 10 ms，控制每 10 个物理步更新一次。


--

固定步长下，控制周期等于物理步长乘以相邻控制更新之间的步数。每 10 步更新一次，物理步长减半，控制周期也会减半。若使用自适应积分，应按实际仿真时间调度。


--

ROS 节点需要仿真时间时设置 `use_sim_time=true`，并确认 `/clock` 确实发布。

----
## 40 ms 内更新了几次？

--

每个点代表一次控制更新，计入 0 ms，截止到 40 ms 之前。先把物理步长调成 0.5 ms，再勾选固定控制周期。

--

```js run
const root = demo.root;
root.innerHTML = `
  <label>物理步长
    <select aria-label="物理步长，毫秒">
      <option>1</option><option>0.5</option><option>0.25</option>
    </select> ms
  </label>
  <p><label><input type="checkbox">把控制周期固定为 10 ms</label></p>
  <svg viewBox="0 0 360 46" role="img" aria-label="40 毫秒内每次控制更新的位置"></svg>
  <output aria-live="polite"></output>`;
function redraw() {
  const step = Number(root.querySelector('select').value);
  const n = root.querySelector('input').checked ? 10 / step : 10;
  const period = n * step;
  const svg = root.querySelector('svg');
  svg.innerHTML = '<path d="M8 24H352" stroke="currentColor" opacity=".3"/>';
  for (let t = 0; t < 40; t += period) {
    const dot = document.createElementNS(svg.namespaceURI, "circle");
    dot.setAttribute("cx", 8 + t * 8.6);
    dot.setAttribute("cy", 24);
    dot.setAttribute("r", 4);
    dot.setAttribute("fill", "var(--accent)");
    svg.append(dot);
  }
  root.querySelector('output').textContent =
    `每 ${n} 步更新，周期 ${period} ms，频率 ${1000 / period} Hz`;
}
root.addEventListener('change', redraw);
redraw();
```

--

每 10 步更新时，点数由 4 个变成 8 个。每 20 步更新才会恢复到 4 个。这里计算的是仿真时间内的频率，电脑实际花了多少时间要另行测量。

----
## URDF 描述结构


--

<!--fig:urdf-tree-->


--

link 描述刚体；joint 描述父子关系与运动约束。模型一般组织为树。


--

| joint 类型 | 自由度 |
|---|---|
| fixed | 0 |
| revolute / continuous / prismatic | 1 |
| planar | 3：平面内两平移、一旋转 |
| floating | 6 |


--

不同解析器或仿真插件对关节类型的支持可能不同。

----
## 惯性、可视与碰撞是三件事


--

下面是质量 1 kg、边长 0.2 m 的均匀立方体 link，可用于模型检查：


--

```xml
<robot name="box">
  <link name="base_link">
    <inertial>
      <mass value="1"/>
      <inertia ixx="0.006666667" iyy="0.006666667" izz="0.006666667"
               ixy="0" ixz="0" iyz="0"/>
    </inertial>
    <visual><geometry><box size="0.2 0.2 0.2"/></geometry></visual>
    <collision><geometry><box size="0.2 0.2 0.2"/></geometry></collision>
  </link>
</robot>
```


--

三个对角项为什么相同？均匀立方体绕过质心且平行于棱的任一轴，惯量均为 `m × (a² + a²) / 12`。代入 `m = 1 kg` 和 `a = 0.2 m`，得到约 `0.006667 kg·m²`。

----
## origin 与 axis 各在哪个坐标系


--

joint 的 `origin` 描述关节坐标系相对父 link 的位姿；`axis` 表达在关节坐标系中。
inertial 的 origin 描述质心与惯性坐标系；visual/collision 也各有自己的偏移。


--

使用 Xacro 复用参数和重复结构，然后展开为 URDF 检查。


--

```bash
xacro robot.urdf.xacro > robot.urdf
check_urdf robot.urdf
```


--

`check_urdf` 检查解析与树结构，不自动替你汇总质量或证明惯量正确。

----
## 可视化不等于物理验证


--

RViz 展示模型与数据，不执行刚体动力学，不能用“在 RViz 中是否掉落”判断质量。


--

分层检查：


--

1. RViz 中查看 TF、关节轴和几何位置。

--

2. 从 CAD 或独立计算核对质量、质心、惯性。

--

3. 在物理仿真器中检查静止支撑、自由运动与接触。

--

4. 逐个加入执行器、传感器和控制器，观察何时开始异常。

--

![在 RViz 里站得稳，是因为重力没来上班。](assets/docs/memes/bot-gravity.webp "机器人一头栽倒在地")

----
## sim2real 差距来自具体机制


--

<!--fig:domain-random-->


--

摩擦、接触、背隙、柔性、执行器饱和、通信与计算延迟、传感器噪声，都可能影响结果。


--

把“慢半拍”写成可验证的假设。若测得链路延迟约 20 ms，在 10 ms 的控制周期下，相当于两次更新。可以在仿真里加入这段延迟，观察响应相位能否对上。

----
## 系统辨识与域随机化


--

先用实测数据确定参数和不确定范围，再进行随机化训练或鲁棒性验证。


--

- 区分训练样本与验证轨迹。

--

- 记录随机分布、范围和相关性。

--

- 不只检查奖励，还检查误差、饱和、接触和超时。

--

- 对最差场景与失败案例单独分析。


--

区间太窄可能覆盖不足，太宽可能让任务过于保守；需要实验确定，而不是越随机越好。

----
## 练习与验收


--

把开头的问题做成三组实验。保持初始状态、输入轨迹、随机种子和仿真时长相同。用相同的仿真时间点比较跟踪误差、能量趋势和接触状态。

--

| 组别 | 物理步长 | 每次更新的步数 | 控制周期 |
|---|---|---|---|
| A | 1 ms | 10 | 10 ms |
| B | 0.5 ms | 10 | 5 ms |
| C | 0.5 ms | 20 | 10 ms |


--

比较 A 和 C 可以考察物理步长的影响，比较 B 和 C 可以考察控制更新频率。A 和 B 同时改变了两项条件，单靠这组对照无法解释误差改善。

--

在 [并联踝实验台](/lab/ankle/) 观察两台电机与足端姿态的关系，把看到的运动方向和模型中的 `axis` 对照。


--

参考：[Gazebo 与 ROS 版本配对](https://gazebosim.org/docs/harmonic/ros_installation/)、[MuJoCo 计算模型](https://mujoco.readthedocs.io/en/stable/computation/index.html)、[URDF](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/URDF/URDF-Main.html)。
