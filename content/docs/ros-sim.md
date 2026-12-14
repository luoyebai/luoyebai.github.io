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

同一个控制器，仿真步长从 1 ms 减到 0.5 ms，跟踪误差就变小了。是因为积分更准了吗？

--

先看控制器的**更新周期有没有跟着变**，再核对模型参数和记录方式。弄清差异，才能解释结果。

--

![物理引擎多走了一步，控制器也要跟着加班吗？](assets/docs/memes/bot-ruler.webp "机器人拿着尺子量步长")

----
## 先定义要验证的事情

--

- 联调系统时，核对节点、话题、坐标系和启动配置。

--

- 测控制器时，关注给定动力学和噪声下的跟踪误差与稳定性。

--

- 测感知时，看渲染结果能否覆盖真实光照、视角和材质。

--

- 训练策略时，检查训练分布能否覆盖部署条件。

--

记下版本、随机种子、时间步和初始状态。即便如此，换了硬件或引擎版本，计算结果也未必逐位相同。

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

ROS 2 Jazzy 可配 Gazebo Harmonic。比较速度时，注明机器人和接触点数量、硬件与渲染设置。

----
## 三种时间要分清楚

--

<!--fig:sim-loop-->

--

物理步长为 1 ms，控制周期为 10 ms，控制器就每 10 步发一次指令。画面可以按自己的节奏刷新。

--

固定步长时，**控制周期 = 物理步长 × 两次更新间的步数**。更新步数不变，步长减半，周期也减半。

用自适应积分时，每步推进的时间可能不同，应按实际仿真时间调度控制器。

--

需要仿真时间的 ROS 节点应设置 `use_sim_time=true`，并确认能收到 `/clock`。

----
## 40 ms 内更新了几次？

--

每个点代表一次更新，计入 0 ms，不计 40 ms。把步长调到 0.5 ms，再勾选固定控制周期，点数怎么变？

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

每 10 步更新，点数就从 **4 个变成 8 个**。若要保持 10 ms 的周期，就得每 20 步更新，点数回到 4 个。

这里算的是仿真时间内的更新频率。电脑实际花了多久，还得另测。

----
## URDF 描述结构

--

<!--fig:urdf-tree-->

--

URDF 里，link 表示刚体，joint 约束父子刚体的相对运动。把它们连起来，通常就得到一棵树。

--

| joint 类型 | 自由度 |
|---|---|
| fixed | 0 |
| revolute / continuous / prismatic | 1 |
| planar | 3：平面内两平移、一旋转 |
| floating | 6 |

--

导入前先确认解析器和仿真插件支持模型里的关节类型。

----
## 惯性、可视与碰撞是三件事

--

用质量 1 kg、边长 0.2 m 的均匀立方体，分别检查惯性、外观和碰撞几何。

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

三条轴都过质心，分别平行于立方体的三条棱。由于对称性，三个对角项都等于 `m × (a² + a²) / 12`。

代入 `m = 1 kg` 和 `a = 0.2 m`，每项约为 `0.006667 kg·m²`，正好可以和模型里的数值核对。

----
## origin 与 axis 各在哪个坐标系

--

- joint 的 `origin` 给出关节相对父 link 的位姿，`axis` 在**关节坐标系**中表示。
- inertial 的 origin 给出质心位置和惯性坐标系的朝向。
- visual 和 collision 可以各自设置几何偏移。

--

Ubuntu 24.04 的 `liburdfdom-tools` 提供 `check_urdf`。展开 Xacro 文件还需安装 `ros-jazzy-xacro` 并加载 Jazzy 环境。

上页的立方体可直接存为 `robot.urdf`，只运行第二行。

--

```bash
xacro robot.urdf.xacro > robot.urdf
check_urdf robot.urdf
```

--

`check_urdf` 检查文件解析和树结构。总质量和惯量还要单独核算。

----
## 可视化不等于物理验证

--

RViz 只展示模型和数据，不计算刚体动力学。所以模型没掉下来，也不能证明质量参数正确。

--

要找出异常最早出现在哪一步，可以按下面的顺序检查。

--

1. 在 RViz 里核对 TF、关节轴和几何位置。

--

2. 对照 CAD 数据或独立计算结果，核对质量、质心和惯量。

--

3. 在物理仿真器里测试静止支撑、自由运动和接触。

--

4. 逐个加入执行器、传感器和控制器，每加一个就复测。

--

![在 RViz 里站得稳，是因为重力没来上班。](assets/docs/memes/bot-gravity.webp "机器人一头栽倒在地")

----
## sim2real 差距来自具体机制

--

<!--fig:domain-random-->

--

- 机械结构方面，检查摩擦、接触、背隙和柔性。
- 驱动与通信方面，检查执行器饱和、计算和通信延迟。
- 观测有偏差时，也要核对传感器噪声。

--

实机动作总慢半拍？假设测得链路延迟为 20 ms，控制周期为 10 ms，那就整整落后了**两次更新**。

试着把这段延迟加进仿真，看看响应相位能否与实机对上。

----
## 系统辨识与域随机化

--

先用实测数据估计参数和不确定范围，再做随机化训练或鲁棒性验证。

--

- 留出一组独立轨迹用于验证，避免和训练样本混用。

--

- 记录每个参数的分布、范围以及参数间的相关性。

--

- 除了奖励，还要看误差、饱和、接触和超时。

--

- 单独分析表现最差的场景，复查每个失败案例。

--

随机化范围太窄会漏掉真实工况，太宽又可能让策略过于保守。可以根据验证结果逐步调整。

----
## 练习与验收

--

三组实验固定初始状态、输入轨迹、随机种子和时长，按仿真时间对齐误差、能量趋势和接触状态。

--

| 组别 | 物理步长 | 每次更新的步数 | 控制周期 |
|---|---|---|---|
| A | 1 ms | 10 | 10 ms |
| B | 0.5 ms | 10 | 5 ms |
| C | 0.5 ms | 20 | 10 ms |

--

- A 和 C 的控制周期相同，可以看物理步长的影响。
- B 和 C 的物理步长相同，可以看控制更新频率的影响。

**只看 A 和 B，无法解释误差为什么变小**，因为两组同时改变了物理步长和控制周期。

--

在 [并联踝实验台](/lab/ankle/) 分别调节两台电机，观察足端姿态怎样变化，再把运动方向和模型里的 `axis` 对照。

--

参考：[Gazebo 与 ROS 版本配对](https://gazebosim.org/docs/harmonic/ros_installation/)、[MuJoCo 计算模型](https://mujoco.readthedocs.io/en/stable/computation/index.html)、[URDF](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/URDF/URDF-Main.html)。
