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

机器人从门口出发，沿走廊走一圈又看见同一扇门。里程计却说还差 20 cm 才到起点。该移动地图上的门，还是修正走过的轨迹？


--

SLAM 是同步定位与建图（Simultaneous Localization and Mapping）。它同时估计环境地图与运动轨迹。先用一维算例看误差如何分摊，再用 ROS 2 Jazzy、二维激光与 SLAM Toolbox 核查输入。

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

SLAM 地图可以供导航使用，但 SLAM 本身不保证避障、路径规划或运动安全。

----
## 为什么会漂移


--

轮编码器、IMU、图像和激光都存在噪声、偏差或退化条件。
把局部运动估计不断累积，会使全局轨迹逐渐偏离。


--

例如轮滑会破坏纯轮速里程计；长直走廊可能让激光匹配在某个方向约束不足。
增加传感器不自动消除问题，还需要时间同步、标定与合理融合。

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

回环表示“可能再次看到了同一个地方”，必须验证。
错误回环会把地图拉歪，不能只看是否出现闭合就判断系统变好了。

----
## 位姿图：点与边分别是什么


--

点代表待估计位姿，边代表里程计或回环测量的相对关系。
优化寻找一组位姿，让预测关系与观测关系的加权残差尽量小。


--

需要固定一个参考坐标来消除整体平移和旋转的不确定性。
权重来自测量可信程度；鲁棒损失可减弱异常边影响，但不能代替错误数据排查。

----
## 把 20 cm 的偏差分给谁？

--

在一条直线上，起点固定为 0，折返点坐标记为 `a`，终点记为 `b`，单位都是米。里程计说前进了 1 m，再倒退 0.8 m。回环观测说终点与起点重合。

--

| 观测 | 预测减观测 |
|---|---|
| 去程位移 +1 m | `a − 1` |
| 回程位移 −0.8 m | `b − a + 0.8` |
| 回环位移 0 m | `b` |

--

两段里程计权重都取 1，回环权重为 `w`。把三个残差平方后加权相加，得到需要最小化的量。

--

```text
J = (a − 1)² + (b − a + 0.8)² + w × b²
```

----
## 只改回环权重，轨迹如何移动？

--

两排线画的是同一条直路，分开画便于比较去程和回程。权重从 0 调到 1 时，除了终点，折返点也会移动吗？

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

令 `J` 对 `a` 和 `b` 的偏导为零，得到 `a = 0.9 + b / 2` 和 `b = 0.2 / (1 + 2w)`。取 `w = 1`，折返点从 1 m 移到约 0.933 m，终点从 0.2 m 移到约 0.067 m。

--

权重越大，终点越靠近起点。若认错了门，这条约束越强，错误修正也越大。真实系统还要估计方向，并用观测验证候选回环。

----
## 坐标树与发布责任


--

```text
map → odom → base_link → laser
```


--

- 里程计提供 `odom → base_link`：短期连续，允许慢慢漂移。

--

- SLAM 提供 `map → odom`：校正全局漂移，优化时可能调整。

--

- 机器人模型提供 `base_link → laser`：实际安装关系。


--

每条关系指定一个发布者，避免另一个定位节点同时发布冲突的 `map → odom`。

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

先从消息头读出 `frame_id`，把命令里的 `laser` 换成该值。`hz` 和 `tf2_echo` 会持续输出，观察一段时间后按 Ctrl+C，再运行下一条。

--

能查到最新变换，还要核对扫描时刻的 TF、实际安装方向和传感器坐标。若消息一直没有输出，可回到 [节点和工具](/docs/ros-tools/) 检查 QoS。

----
## 安装与复制参数


--

以下假设 ROS 官方 apt 源已配置，传感器或仿真已能提供上一页的输入。


--

```bash
sudo apt install ros-jazzy-slam-toolbox ros-jazzy-nav2-map-server
source /opt/ros/jazzy/setup.bash
mkdir -p "$HOME/slam-lab"
cd "$HOME/slam-lab"
cp "$(ros2 pkg prefix slam_toolbox)/share/slam_toolbox/config/mapper_params_online_async.yaml" mapper.yaml
```


--

检查文件中的 `map_frame`、`odom_frame`、`base_frame`、`scan_topic`，按实际系统修改，不直接改系统安装目录。

----
## 启动并观察


--

在仿真环境或使用 `/clock` 的录包回放中，从已加载 ROS 环境的终端启动建图。


--

```bash
ros2 launch slam_toolbox online_async_launch.py \
  slam_params_file:="$HOME/slam-lab/mapper.yaml" use_sim_time:=true
```


--

实机使用系统时间时改为 `use_sim_time:=false`，其他节点保持一致。
在 RViz 以 `map` 为 Fixed Frame，显示 Map、LaserScan 和 TF。


--

先在仿真或录包里看一小段直路，检查激光点能否贴住墙面。回到起点附近时，对照同一扇门的两次观测，同时观察 `map → odom` 有没有调整。

----
## 保存地图不等于保存全部 SLAM 状态


--

在地图已发布、map saver 可正常订阅后：


--

```bash
mkdir -p "$HOME/slam-lab/maps"
ros2 run nav2_map_server map_saver_cli -f "$HOME/slam-lab/maps/room"
```


--

输出 YAML 与栅格图像，可供地图定位与导航使用。
如果要继续优化或增量建图，还需 SLAM Toolbox 的 pose graph 序列化；栅格地图不能恢复完整约束图。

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

同一现象可能有多种原因。例如墙面双影仅在转弯时变重，可先比较扫描时间与 TF 时间。用同一份录包一次只改一项参数，保留前后结果。

----
## 验收与参考


--

练习：在一段包含回环的录包中，比较起终点附近墙面、重复结构和轨迹连续性。


--

在回环前后各保存一张同尺度截图。选同一段墙或同一扇门，量两次观测的间隔。如果地图分辨率是 0.05 m/格，双影从 4 格缩到 1 格，图上间隔就从 20 cm 减为 5 cm。

--

这说明两次观测在地图上更一致。定位误差要与独立真值比较，并注明时间同步和坐标对齐方式。


--

参考：[SLAM Toolbox 项目与说明](https://github.com/SteveMacenski/slam_toolbox)、[Jazzy 启动文件](https://github.com/SteveMacenski/slam_toolbox/blob/jazzy/launch/online_async_launch.py)、[REP-105 坐标约定](https://www.ros.org/reps/rep-0105.html)。
