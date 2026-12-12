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

- 同一套控制器，把仿真步长从 1 ms 减到 0.5 ms，跟踪误差变小了。
- 能据此断定是积分精度提高了吗？

--

- **先查控制器多久更新一次**，再核对模型参数和记录方式。
- 弄清哪些条件发生了变化，才能解释误差差异。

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

- 记下版本、随机种子、时间步和初始状态。
- 更换硬件或引擎版本后，计算结果未必逐位相同。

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

- 本课用 ROS 2 Jazzy，可搭配 Gazebo Harmonic。
- 比较速度时，记下机器人和接触点数量、硬件与渲染设置。

----
## 三种时间要分清楚

--

<!--fig:sim-loop-->

--

- 物理引擎每步推进 1 ms，控制器每 10 ms 更新一次。
- 这样每走 10 个物理步，控制器才发一次新指令。
- 画面可以按自己的渲染周期刷新。

--

- 固定步长时，**控制周期 = 物理步长 × 两次更新间的步数**。
- 如果始终每 10 步更新，步长减半，控制周期也减半。
- 使用自适应积分时，应按实际仿真时间调度控制器。

--

需要仿真时间的 ROS 节点应设置 `use_sim_time=true`，并确认能收到 `/clock`。

----
## 40 ms 内更新了几次？

--

- 每个点代表一次控制更新，计入 0 ms，不计 40 ms。
- 把步长调到 0.5 ms，数一数点，再勾选固定控制周期。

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

- 每 10 步更新一次，点数就从 **4 个增加到 8 个**。
- 固定 10 ms 的控制周期后，每 20 步才更新一次，点数回到 4 个。
- 这只是仿真时间内的频率，电脑实际耗时要另测。

----
## URDF 描述结构

--

<!--fig:urdf-tree-->

--

- link 表示刚体，joint 连接父子刚体并约束它们的相对运动。
- 把这些连接画出来，通常就得到一棵树。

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

- 三条轴都过质心，且分别平行于立方体的三条棱。
- 由于对称性，三个对角项都等于 `m × (a² + a²) / 12`。
- 代入 `m = 1 kg` 和 `a = 0.2 m`，每项约为 `0.006667 kg·m²`。

----
## origin 与 axis 各在哪个坐标系

--

- joint 的 `origin` 给出关节坐标系相对父 link 的位姿。
- `axis` 的方向要在**关节坐标系**中读取。
- inertial 的 origin 给出质心位置和惯性坐标系的朝向。
- visual 和 collision 可以各自设置几何偏移。

--

用 Xacro 复用参数和重复结构，检查前先展开成 URDF。

--

```bash
xacro robot.urdf.xacro > robot.urdf
check_urdf robot.urdf
```

--

- `check_urdf` 能检查文件能否解析、树结构是否成立。
- 总质量要另外计算，惯量也要单独核对。

----
## 可视化不等于物理验证

--

- RViz 只展示模型和数据，不计算刚体动力学。
- **模型没有掉下来，不能证明质量参数正确。**

--

下面按顺序检查，看看异常最早出现在哪一步。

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

- 例如实机动作总慢半拍，先测链路延迟。
- 测得 20 ms 延迟，按 10 ms 控制周期算，就落后了**两次更新**。
- 在仿真里加上这段延迟，再看响应相位能否对上。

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

- 范围过窄会漏掉真实工况，过宽又可能让策略过于保守。
- **用验证结果来选范围**，逐步调整。

----
## 练习与验收

--

- 三组实验使用相同的初始状态、输入轨迹、随机种子和仿真时长。
- 在相同的仿真时刻对比跟踪误差、能量趋势和接触状态。

--

| 组别 | 物理步长 | 每次更新的步数 | 控制周期 |
|---|---|---|---|
| A | 1 ms | 10 | 10 ms |
| B | 0.5 ms | 10 | 5 ms |
| C | 0.5 ms | 20 | 10 ms |

--

- **对比 A 和 C**，控制周期相同，可以看物理步长的影响。
- 对比 B 和 C，物理步长相同，可以看控制更新频率的影响。
- A 和 B 两项都变了，单看这两组无法判断误差为什么变小。

--

- 在 [并联踝实验台](/lab/ankle/) 分别调节两台电机，观察足端姿态怎样变化。
- 把实际运动方向和模型中的 `axis` 对照。

--

参考：[Gazebo 与 ROS 版本配对](https://gazebosim.org/docs/harmonic/ros_installation/)、[MuJoCo 计算模型](https://mujoco.readthedocs.io/en/stable/computation/index.html)、[URDF](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/URDF/URDF-Main.html)。
