---
title: SLAM 入门
slug: slam-intro
tags: [SLAM, ROS2, 激光雷达, 定位, 视觉组教程]
summary: 用三个位姿理解 20 cm 的回环偏差如何分摊。再检查 ROS 2 的激光消息、TF 与时钟，用同一段墙评估地图一致性。
featured: false
draft: false
archived: false
order: 5
collection: vision
---

# 绕一圈回到起点，地图为什么对不上？

--

机器人绕走廊一圈，又看见出发时的门，里程计却说还差 **20 cm**。该挪动地图上的门，还是修正轨迹？

--

SLAM（Simultaneous Localization and Mapping）即**同步定位与建图**，同时估计机器人轨迹和周围地图。

先用一维算例看误差如何分摊，再用 ROS 2 Jazzy、二维激光和 SLAM Toolbox 核查建图输入。

--

![回到同一扇门前，两次估计的位置差了多少？](assets/docs/lab/frames.webp "三维实验中的两个参考坐标系和同一个目标点")

----
## 让机器人去电梯口，需要回答哪几个问题？

--

| 你想知道什么 | 用到什么 |
|---|---|
| 从刚才那扇门到现在，走了多远、转了多少？ | 里程计 |
| 手里已有楼层图，我现在站在哪儿？ | 定位 |
| 第一次进这层楼，能边走边画图，同时记下自己的路线吗？ | SLAM |
| 哪条路能到电梯口？前面有人时怎么绕过去？ | 导航 |

--

SLAM 画出的地图可以交给导航用。路线怎么选、怎样控制速度和避开行人，还要由导航等模块处理。

----
## 只差一点，怎么走完就差了 20 cm？

--

假设每走 1 m，轮子都多报 1 cm。沿直线走 20 m，里程计就会多报 20 cm。这种偏差会一点点累积。

--

- **轮子打滑时**，轮子在转，车身却没走那么远。对着前方的墙打一束激光，能发现距离没缩短多少。
- **走在长直走廊里**，如果激光只能照到两侧平行的墙，往前走几米，左右距离几乎没变。这时又得靠轮子估计走了多远。

--

要把两份读数放到一起比，得知道传感器装在哪里，还得对上采样时刻。

--

![轮子空转时，里程计和激光各看到了什么？](assets/docs/brand/ros.svg "ROS 标志")

----
## 门长得一样，就算回到起点了吗？

--

波奇绕了一圈，又看见一扇绿门。门边的盆栽换成了纸箱。她走回来了，还是遇到了另一扇门？

盆栽和纸箱都能搬走。**量一量门到墙角的距离**，再对照附近几段墙的位置和朝向，证据会更可靠。

![长得像，先记作回环候选](assets/docs/lessons/bocchi-doors.webp "波奇拿着地图，两扇相似的绿门旁分别摆着盆栽和纸箱")

--

1. **前端**对齐相邻两次观测，估计刚才走了多远。
2. **回环检测**找出以前见过的地方，再用几何关系验证。证据不够就先不连。
3. **后端**把验证过的回环和沿途测量放在一起，调整轨迹和地图。认错门会把地图拉歪。

----
## 把走过的路线画成一张图

--

1. 出发、折返、回到门口，各画**一个点**。点记录位置和朝向，也叫位姿。
2. 用**边**连起前两个点，写上里程计测到的 1 m。认出起点的门，再连起点和终点。
3. 图上只隔 0.9 m，减去实测的 1 m，差了 **−0.1 m**。这个差叫残差。

--

为什么要**固定起点**？把整张图挪开半米，点之间的相对位置没变，光看边就分不出来。

--

优化器会挪动其余的点，尽量让各条边都对得上。

要是认错了门，鲁棒损失能减轻这条边的影响。回头还得查是哪两扇门弄混了。

----
## 把 20 cm 的偏差分给谁？

--

在直线上把起点固定为 0，折返点记为 `a`，终点记为 `b`，单位都是米。

里程计测到前进 1 m、后退 0.8 m，算下来还差 0.2 m。回环观测却说终点和起点重合。

--

| 观测 | 预测减观测 |
|---|---|
| 去程位移 +1 m | $e_1=a-1$ |
| 回程位移 −0.8 m | $e_2=b-a+0.8$ |
| 回环位移 0 m | $e_3=b$ |

--

把三项差值各自平方再相加。回环那一项多乘一个 $w$。这个权重越大，就越希望终点贴近起点。

--

$$
J = e_1^2 + e_2^2 + w\,e_3^2
$$

让 $J$ 尽量小，下一页拖动滑块看哪两个点会跟着动。

----
## 只改回环权重，轨迹如何移动？

--

图中把同一条路的去程和回程分成上下两行。权重从 0 调到 1 时，除了终点，折返点也会移动吗？

--

```js run
const root = demo.root;
root.innerHTML = `
  <label>回环权重 <input type="range" min="0" max="4" step="0.1" value="0"></label>
  <svg viewBox="0 0 356 112" role="img" aria-label="上图出发到折返点，下图折返回终点，虚线为起点">
    <g fill="currentColor" font-size="14">
      <text x="3" y="34">去程</text><text x="3" y="76">回程</text>
      <text x="48" y="103" text-anchor="middle">0 m</text>
      <text x="320" y="103" text-anchor="middle">1 m</text>
    </g>
    <path d="M48 8V86M320 8V86" stroke="currentColor" stroke-dasharray="4 3" opacity=".55"/>
    <path id="track" stroke="var(--accent)" stroke-width="3" fill="none"/>
    <circle cx="48" cy="30" r="5" fill="currentColor"/>
    <circle id="end" cy="72" r="6" fill="var(--accent)"/>
  </svg>
  <output aria-live="polite"></output>`;
const input = root.querySelector('input');
function solve() {
  const w = input.valueAsNumber;
  const end = 0.2 / (1 + 2 * w);
  const turn = 0.9 + end / 2;
  const x = m => 48 + 272 * m;
  root.querySelector('#track').setAttribute('d',
    `M48 30H${x(turn)}V72H${x(end)}`);
  root.querySelector('#end').setAttribute('cx', x(end));
  root.querySelector('output').textContent =
    `权重 ${w.toFixed(1)}，折返点 ${turn.toFixed(3)} m，终点 ${end.toFixed(3)} m`;
}
input.addEventListener('input', solve);
solve();
```

--

令 `J` 对 `a` 和 `b` 的偏导都等于零，解得 `a = 0.9 + b / 2` 和 `b = 0.2 / (1 + 2w)`。

取 `w = 1`，终点从 0.2 m 移到约 0.067 m。**折返点也动了**，从 1 m 移到约 0.933 m。

--

回环权重越大，终点越靠近起点。可要是认错了门，权重越大，轨迹也会被拉得越偏。

真实系统还要估计方向，并用观测验证候选回环。

----
## 认出起点后，哪一段 TF 该改？

--

```text
map → odom → base_link → laser
```

--

从激光雷达往回看。要把扫描点画到地图上，需要三段变换。

--

1. `base_link → laser` 记录雷达装在哪儿，通常由机器人模型给出。
2. `odom → base_link` 记录机器人怎么走，里程计让它保持连续，但走久了会漂。
3. `map → odom` 由 SLAM 校正。回环后改这一段，就能修正地图上的位置，又不打断局部运动。

--

每条变换只指定一个发布者，避免定位和 SLAM 一起改 `map → odom`。[在 TF 树里搭一次这条链 →](/lab/kinematics/)

----
## 启动前先检查输入

--

```bash
ros2 topic info /scan --verbose
ros2 topic echo /scan --field header --once --qos-reliability best_effort
ros2 topic hz /scan
ros2 run tf2_ros tf2_echo odom base_link
ros2 run tf2_ros tf2_echo base_link laser
```

--

- 从消息头读出 `frame_id`，用它替换命令里的 `laser`。
- `hz` 和 `tf2_echo` 会持续输出，观察片刻后按 Ctrl+C 再执行下一条。

--

查到最新变换还不够。要确认**扫描时刻的 TF 可用**，并对照传感器的安装方向核对坐标系。

如果一直收不到消息，可参照 [节点和工具](/docs/ros-tools/) 排查 QoS。

----
## 安装与复制参数

--

先配置好 ROS 官方 apt 源，确认传感器或仿真能提供上一页的输入。

--

```bash
sudo apt install ros-jazzy-slam-toolbox ros-jazzy-nav2-map-server
source /opt/ros/jazzy/setup.bash
mkdir -p "$HOME/slam-lab"
cd "$HOME/slam-lab"
cp "$(ros2 pkg prefix slam_toolbox)/share/slam_toolbox/config/mapper_params_online_async.yaml" mapper.yaml
```

--

- 只编辑刚复制的 `mapper.yaml`，保留系统安装目录中的原文件。
- 核对 `map_frame`、`odom_frame` 和 `base_frame`，让它们与 TF 树一致。
- 把 `scan_topic` 设为实际的激光话题名。

----
## 启动并观察

--

先在终端加载 ROS 环境。以下命令适用于仿真或发布 `/clock` 的录包回放。

--

```bash
ros2 launch slam_toolbox online_async_launch.py \
  slam_params_file:="$HOME/slam-lab/mapper.yaml" use_sim_time:=true
```

--

- 若实机使用系统时间，把参数改为 `use_sim_time:=false`，其他节点也要一致。
- 在 RViz 中把 Fixed Frame 设为 `map`，显示 Map、LaserScan 和 TF。

--

在仿真或回放中走直路时，看激光点是否贴墙。回到起点时，对比同一扇门的两次观测，留意 `map → odom` 的变化。

----
## 保存地图不等于保存全部 SLAM 状态

--

确认地图已发布，map saver 能正常订阅，再运行保存命令。

--

```bash
mkdir -p "$HOME/slam-lab/maps"
ros2 run nav2_map_server map_saver_cli -f "$HOME/slam-lab/maps/room"
```

--

保存得到的 YAML 和栅格图像可以用于定位与导航，但**栅格地图无法还原完整约束图**。

要继续优化或增量建图，还要用 SLAM Toolbox 序列化位姿图（pose graph）。

----
## 用失败现象定位问题

--

| 现象 | 优先检查 |
|---|---|
| 墙体双影 | 时间同步、外参、运动畸变 |
| 地图缓慢弯曲 | 里程计偏差、匹配退化、回环不足 |
| 回环后突然折叠 | 错误回环、异常约束 |
| TF 超时 | 时间源、缓冲范围、缺失变换 |

--

墙面双影可能有多种原因。如果只在转弯时加重，先对照扫描时间和 TF 时间。

排查时用同一份录包，每次只改一项参数，保留前后结果。

----
## 验收与参考

--

选一段包含回环的录包，检查起终点附近的墙面、重复结构和轨迹连续性。

--

在回环前后各截一张同尺度的图。选同一段墙或同一扇门，量两次观测之间隔了几格。

若每格为 0.05 m，双影从 4 格缩到 1 格，间隔就从 **20 cm 减到 5 cm**。

--

这 5 cm 只表示两次观测的间距。评估定位误差还得对照独立真值，并说明时间同步与坐标对齐方法。

--

参考：[SLAM Toolbox 项目与说明](https://github.com/SteveMacenski/slam_toolbox)、[Jazzy 启动文件](https://github.com/SteveMacenski/slam_toolbox/blob/jazzy/launch/online_async_launch.py)、[REP-105 坐标约定](https://www.ros.org/reps/rep-0105.html)。
