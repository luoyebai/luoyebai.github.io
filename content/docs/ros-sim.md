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

![控制器仍然每 1 ms 更新一次，中间要走几个物理步？](assets/docs/brand/mujoco.svg "MuJoCo 字标")

----
## 让机器人在仿真里走一遍，具体看什么？

--

同一段直线行走，换个问题，要记的东西就不同。

--

| 想检查什么 | 这次要看什么 |
|---|---|
| 程序接对了吗 | 哪个节点发指令，谁收到，坐标系对不对 |
| 控制器跟得上吗 | 目标走 1 m，最后差多少，中途有没有摆动 |
| 相机认得出路标吗 | 逆光、斜视和反光时，漏掉了多少个 |
| 换地面还能走吗 | 训练时见过哪些摩擦条件，换一组会不会滑 |

--

记下版本、随机种子、时间步和初始状态，方便重跑。换硬件或物理引擎版本后，结果可能有细微差别。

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
## 画面刷了一帧，控制器算了几次？

--

<!--fig:sim-loop-->

--

1. 把**物理步长**设为 1 ms，仿真每算一步，里面的时钟就走 1 ms。
2. 每 10 步发一次指令，**控制周期**就是 10 ms。
3. 假设每 30 步才**画一帧**，画面刷新一次，控制器已经更新了 **3 次**。

--

步长减到 0.5 ms，仍然每 10 步更新，控制周期就变成 **5 ms**。想保持 10 ms，改成每 20 步更新。

--

步长会变时，按实际仿真时间调度。需要仿真时间的 ROS 节点应设 `use_sim_time=true`，并确认能收到 `/clock`。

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
## 写一个方块，为什么要填三份数据？

--

方块重 1 kg，边长 0.2 m。`inertial` 决定推它时怎么动，`visual` 决定看见什么，`collision` 决定碰到哪里。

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

三条轴都过质心，分别平行于三条棱。均匀立方体绕各轴的转动惯量均为 $ma^2/6$。

代入质量和边长，每项约为 0.006667 kg·m²。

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
## 已经碰到地面了，方块怎么还悬着？

--

把第 7 页的碰撞盒改成边长 22 cm，画出来的方块仍是 20 cm。两个盒子中心重合，底面都平行于地面。

黄框先碰地。上下各多出 **(22 − 20) ÷ 2 = 1 cm**，所以理想刚性接触时，波奇看见下方有 1 cm 的缝。

![引擎拿黄框判断接触](assets/docs/lessons/bocchi-collision.webp "波奇观察青色方块和更大的黄色碰撞框，黄框底边已经贴地")

--

1. 在 RViz 里把外观和碰撞体一起打开，检查尺寸、坐标和关节轴。
2. 对照 CAD 或手算结果，检查质量、质心和惯量。RViz 只展示数据，静止画面验证不了动力学。
3. 在物理引擎里先看自由下落和静止接触，再逐个加入执行器、传感器和控制器。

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
## 换一块地板，机器人就打滑了怎么办？

--

假设仿真里总能停在线上，真机换到光滑地砖上却滑过了线。怎样让训练覆盖这种情况？

--

1. 先做**系统辨识**。用几组实测刹车轨迹估计摩擦参数的范围，留一组轨迹不用来拟合。
2. 训练时，每轮从这个范围里抽一个摩擦参数，这叫**域随机化**。记下抽取规则和会一起变化的参数。
3. 最后做**独立验证**。用留下的轨迹核对模型，再换一批没练过的地面，量一下停车点和目标线相差多远。

--

专门看滑得最远的几次。范围太窄可能漏掉真实地面，太宽也可能让机器人走得过分保守。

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
