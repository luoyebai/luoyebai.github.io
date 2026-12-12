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

- 机器人绕走廊一圈，又看见了出发时的那扇门。
- 里程计却说还差 **20 cm** 才到起点。
- 该挪动地图上的门，还是修正走过的轨迹？

--

- SLAM 指同步定位与建图（Simultaneous Localization and Mapping）。
- 用一维算例看看，轨迹和地图一起估计时，误差如何分摊。
- 再用 ROS 2 Jazzy、二维激光和 SLAM Toolbox 核查建图输入。

--

![门说我到家了，里程计让我再走二十厘米。](assets/docs/memes/bot-drift.webp "机器人原地转晕了")

----
## 定位、建图、导航不是一件事

--

| 任务 | 主要问题 |
|---|---|
| 里程计 | 相邻时刻如何运动？ |
| 定位 | 相对于已有地图，我在哪里？ |
| SLAM | 地图未知时，轨迹和地图如何一起估计？ |
| 导航 | 如何规划并控制机器人到达目标？ |

--

导航可以使用 SLAM 生成的地图。路径规划、避障和运动安全仍需单独处理。

----
## 为什么会漂移

--

- 轮编码器、IMU、相机和激光都可能有噪声或偏差。
- 每次只错一点，局部误差不断累积，全局轨迹就会逐渐偏离。

--

- 轮子打滑时，按轮速推算的路程可能比实际走得更远。
- 在长直走廊里，激光很难凭两侧平行墙面判断前进了多远。
- 增加传感器后，仍要做好时间同步、标定和数据融合。

--

![轮子转了三圈，地板说我没动。](assets/docs/memes/bot-wheel.webp "机器人追赶滚走的轮子")

----
## 前端、后端与回环

--

```text
传感器 → 特征或扫描匹配 → 局部运动约束
历史观测 → 回环候选 → 几何验证
所有约束 → 后端优化 → 更新轨迹与地图
```

--

- 再次看见相似的门，只能提出一个**回环候选**。
- 先用几何关系验证，认错门反而会把地图拉歪。
- 轨迹画成闭环，并不能证明地图更准。

----
## 位姿图：点与边分别是什么

--

- 图里的点代表待估计的位姿。
- 连接两点的边，记录里程计或回环测得的相对变化。
- 优化器调整各点的位姿，让预测与观测之间的加权残差尽量小。

--

- **先固定一个参考位姿**，消除整张图平移和旋转的自由度。
- 越可信的观测，通常给越大的权重。
- 鲁棒损失能减弱异常边的影响，错在哪里还要单独查。

----
## 把 20 cm 的偏差分给谁？

--

- 在直线上把起点固定为 0，折返点记作 `a`，终点记作 `b`，单位为米。
- 里程计测到前进 1 m、倒退 0.8 m，算下来还差 0.2 m。
- 回环观测却说终点和起点重合。

--

| 观测 | 预测减观测 |
|---|---|
| 去程位移 +1 m | `a − 1` |
| 回程位移 −0.8 m | `b − a + 0.8` |
| 回环位移 0 m | `b` |

--

- 两段里程计的权重各取 1，回环权重取 `w`。
- 将三个残差分别平方、乘以权重再相加，求下面这个量的最小值。

--

```text
J = (a − 1)² + (b − a + 0.8)² + w × b²
```

----
## 只改回环权重，轨迹如何移动？

--

- 上下两行画的是同一条直路，上面是去程，下面是回程。
- 把权重从 0 调到 1，观察终点和折返点，两个点都会动吗？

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

- 令 `J` 对 `a` 和 `b` 的偏导都等于零。
- 解得 `a = 0.9 + b / 2` 和 `b = 0.2 / (1 + 2w)`。
- 取 `w = 1`，**折返点也会移动**，从 1 m 移到约 0.933 m。
- 终点则从 0.2 m 移到约 0.067 m。

--

- 回环权重越大，终点就越靠近起点。
- 一旦认错门，权重越大，轨迹被拉偏得越厉害。
- 实际系统还要估计方向，并用观测验证候选回环。

----
## 坐标树与发布责任

--

```text
map → odom → base_link → laser
```

--

- 里程计发布 `odom → base_link`，短期连续，长期可能漂移。

--

- SLAM 调整 `map → odom`，通过优化校正全局漂移。

--

- 机器人模型给出 `base_link → laser`，描述激光雷达的安装位姿。

--

**每条变换只指定一个发布者**，尤其要避免定位节点和 SLAM 同时发布 `map → odom`。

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

- 查到最新变换后，还要看**扫描时刻的 TF 是否可用**。
- 对照传感器实际安装方向，核对坐标系。
- 如果一直收不到消息，参照 [节点和工具](/docs/ros-tools/) 排查 QoS。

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

- 先回放或仿真一小段直路，看激光点是否贴合墙面。
- 回到起点附近时，对比同一扇门的两次观测。
- 同时查看 `map → odom` 有没有调整。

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

- 保存得到的 YAML 和栅格图像可用于定位与导航。
- 要继续优化或增量建图，用 SLAM Toolbox 序列化位姿图（pose graph）。
- **仅凭栅格地图，无法还原完整约束图。**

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

- 同一种现象可能有多种原因。
- 如果墙面双影只在转弯时加重，先对照扫描时间和 TF 时间。
- 用同一份录包，每次只改一项参数，保留前后结果。

----
## 验收与参考

--

选一段包含回环的录包，检查起终点附近的墙面、重复结构和轨迹连续性。

--

- 在回环前后各截一张图，保持比例尺一致。
- 选同一段墙或同一扇门，量两次观测之间隔了几格。
- 若每格为 0.05 m，双影从 4 格缩到 1 格，间隔就从 **20 cm 减到 5 cm**。

--

- 双影缩小说明两次观测更一致，不能据此断定定位误差只有 5 cm。
- 评估定位误差要对照独立真值，并说明时间同步和坐标对齐方法。

--

参考：[SLAM Toolbox 项目与说明](https://github.com/SteveMacenski/slam_toolbox)、[Jazzy 启动文件](https://github.com/SteveMacenski/slam_toolbox/blob/jazzy/launch/online_async_launch.py)、[REP-105 坐标约定](https://www.ros.org/reps/rep-0105.html)。
