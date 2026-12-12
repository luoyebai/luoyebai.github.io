---
title: 节点和工具
slug: ros-tools
tags: [ROS2, QoS, tf2, launch, 视觉组教程]
summary: 相机话题能被发现，检测器却收不到图像。用两个可切换的 QoS 策略复现问题，再从消息头、坐标变换和录包中找线索。
featured: false
draft: false
archived: false
order: 2
collection: vision
---

# 看得见话题，为什么收不到数据？


--

在 ROS 2 Jazzy 中，相机驱动正在运行，`/image_raw` 也出现在列表里，检测器却一直没有输出。先确认接口和传输约定，再检查消息时间与坐标变换。

--

![话题听了半天，耳机还没插上。](assets/docs/memes/bot-headphones.webp "机器人戴着没插线的耳机")

----
## 按任务语义选择接口


--

| 接口 | 用途 | 例子 |
|---|---|---|
| Topic | 连续流、状态广播 | 图像、里程计 |
| Service | 较快完成的请求与响应 | 查询配置、复位请求 |
| Action | 有反馈、结果和取消请求的任务 | 导航到目标、执行轨迹 |


--

服务可以异步调用，不必阻塞线程；动作的取消也需要服务端接受并实施。
Action 协议由三个服务与两个话题组成。不要按固定的“10 Hz / 1 秒”阈值机械分类。

----
## 可靠传输不等于任务已完成


--

`reliable` 处理的是通信层可靠性，不代表执行器已成功动作。


--

重要命令应有明确的确认、结果、超时和重复请求处理方式。
周期性发布状态有助于观察当前情况，但状态消息同样可能丢失或过期。


--

例如“使能”应结合设备反馈判断，不应只凭 publish 返回就认定成功。

--

![消息已签收。机械臂说它还没动。](assets/docs/memes/bot-inbox.webp "机器人抱着信封等回音")

----
## QoS 需要同时考虑兼容与资源


--

<!--fig:ros-qos-->


--

Reliability 与 durability 等策略参与端点兼容；history/depth 控制缓存，**不是发布深度必须大于订阅深度**。


--

Deadline 用于表达期望周期及检测错过期限，不负责强制调度回调。
Lifespan 限制消息有效期；可靠传输不能使过期数据重新有效。

----
## 可靠性怎样匹配？


--

| 发布可靠性 | 订阅可靠性 | 兼容 |
|---|---|---|
| best_effort | best_effort | 是 |
| best_effort | reliable | 否 |
| reliable | best_effort | 是 |
| reliable | reliable | 是 |


--

发布者提供的保证至少要达到订阅者的要求。要求可靠传输的检测器接不上只提供尽力传输的相机。若业务允许丢帧，可把订阅者调整为 `best_effort`。


--

双方都明确设置了 deadline 时，发布方提供的间隔应不大于订阅方请求的间隔。例如发布方承诺每 20 ms 更新，无法满足每 10 ms 更新的要求。

----
## 晚加入的订阅者能收到什么？

--

| 发布方 | 订阅方 | 结果 |
|---|---|---|
| volatile | volatile | 只收新消息 |
| volatile | transient_local | 不匹配 |
| transient_local | volatile | 只收新消息 |
| transient_local | transient_local | 可收缓存中的旧消息与新消息 |

--

设想一张只发布一次的地图。订阅者启动得晚，双方都选 `transient_local` 时才有机会补收旧地图。还要确认原发布者仍在运行、样本还在缓存中且没有过期。

----
## 交互实验：让相机和检测器匹配


--

先勾选发布方的可靠传输，再让订阅方要求历史消息。哪一步会让通信再次中断？

--

```js run
function compatible(pub, sub) {
  return !(sub.reliability === 'reliable' && pub.reliability === 'best_effort')
    && !(sub.durability === 'transient_local' && pub.durability === 'volatile');
}
const cases = [
  ['reliable', 'best_effort', 'volatile', 'volatile', true],
  ['best_effort', 'reliable', 'volatile', 'volatile', false],
  ['reliable', 'reliable', 'volatile', 'transient_local', false],
  ['reliable', 'reliable', 'transient_local', 'transient_local', true],
];
for (const [p, s, pd, sd, expected] of cases) {
  const result = compatible({reliability:p, durability:pd}, {reliability:s, durability:sd});
  if (result !== expected) throw new Error('compatibility regression');
}
const root = demo.root;
root.innerHTML = `
  <div class="demo-controls">
    <label><input id="pubR" type="checkbox">发布方可靠传输</label>
    <label><input id="subR" type="checkbox" checked>订阅方要求可靠</label>
  </div>
  <div class="demo-controls">
    <label><input id="pubD" type="checkbox">发布方保留历史</label>
    <label><input id="subD" type="checkbox">订阅方要求历史</label>
  </div>
  <output aria-live="polite"></output>`;
function policy(side) {
  const on = key => root.querySelector('#' + side + key).checked;
  return {
    reliability: on('R') ? 'reliable' : 'best_effort',
    durability: on('D') ? 'transient_local' : 'volatile'
  };
}
function inspect() {
  const p = policy('pub'), s = policy('sub');
  const missing = [];
  if (p.reliability !== s.reliability && s.reliability === 'reliable') missing.push('可靠传输');
  if (p.durability !== s.durability && s.durability === 'transient_local') missing.push('历史样本');
  root.querySelector('output').textContent = compatible(p, s)
    ? s.durability === 'volatile' ? '匹配，只收新消息' : '匹配，可接收仍在缓存中的历史消息'
    : '不匹配，发布方未提供' + missing.join('和');
}
root.addEventListener('change', inspect);
inspect();
```


--

第二步会让双方的持久性策略不匹配。恢复通信可以让发布方也保留历史，或让订阅方只收新消息。实验只检查两个策略，实际排查还需核对 liveliness、deadline 等设置。

----
## 收不到数据：逐层排查


--

```bash
ros2 node list
ros2 topic list -t
ros2 topic info /image_raw --verbose
ros2 topic echo /image_raw --field header --once \
  --qos-reliability best_effort
ros2 topic hz /image_raw
```


--

`--field header` 只打印消息头，避免整帧图像刷屏。如果能看到时间戳和坐标系，而业务回调没触发，先比对 `--verbose` 列出的订阅类型与 QoS。

--

若发布端计数为 0，检查驱动、实际命名空间与 `ROS_DOMAIN_ID`。若端点和 QoS 都正常，再查执行器是否被耗时回调阻塞。`hz` 反映命令行订阅者的接收速率，受网络和负载影响。

----
## TF 是带时间的坐标关系


--

<!--fig:ros-tf-->


--

常见链路：`map → odom → base_link → camera_link`。
每个子坐标系应只有一个父坐标系，避免环与重复发布者。


--

```bash
ros2 run tf2_ros tf2_echo base_link camera_link
ros2 run tf2_tools view_frames
```


--

环、断树和时间过期是不同问题。`TF_OLD_DATA` 通常指旧时间数据，不能直接当成“存在环”的诊断。

----
## 静态、动态与时钟


--

固定安装关系用静态 TF；关节和机器人位姿随时间变化，用动态 TF。
静态 TF 表达时间不变的关系，并通过持久化策略供晚加入者获取。


--

多机需同步时钟；仿真与 rosbag 回放按配置统一 `use_sim_time` 和 `/clock`。
消息存在却查询不到 TF，先检查采样时间是否落在变换缓冲范围内。

----
## 用录包保留现场


--

```bash
ros2 bag record -o scan_run --topics /scan /tf /tf_static /odom
# 待录够数据后按 Ctrl+C
ros2 bag info scan_run
ros2 bag play scan_run --clock
```


--

`scan_run` 是本次新建目录，重复录制时换一个名字。先在 `info` 输出中确认 `/scan` 与 `/tf_static` 有消息，再回放。排查相机时，把 `/scan` 换成实际图像话题，并按需加入 `/camera_info`。

--

回放时停掉原始传感器与重复的 TF 发布者。让使用录包时间的节点统一设置 `use_sim_time=true`，由播放器发布 `/clock`。

----
## launch 描述接线


--

下面是结构示意；`camera` 与 `detector` 需替换为实际安装的包和可执行程序。


--

```python
from launch import LaunchDescription
from launch_ros.actions import Node
def generate_launch_description():
    return LaunchDescription([
        Node(package='camera', executable='camera_node', namespace='robot1'),
        Node(package='detector', executable='detect_node',
             remappings=[('image_raw', '/robot1/image_raw')]),
    ])
```


--

参数配置算法行为，命名空间与重映射配置连接关系。日志中保留节点名、时间和关键状态变化。

----
## 练习与参考


--

发布者是 reliable、depth=1；订阅者是 best_effort、depth=10，仅这两项会导致不兼容吗？


--

**答案**：不会。可靠性组合兼容，depth 差异本身不是端点兼容条件；仍需检查其他策略与实际处理速度。


--

进一步查阅 [Jazzy 录包和回放](https://docs.ros.org/en/jazzy/Tutorials/Beginner-CLI-Tools/Recording-And-Playing-Back-Data/Recording-And-Playing-Back-Data.html)、[ROS 2 QoS 官方说明](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html)、[Action 设计](https://design.ros2.org/articles/actions.html)、[tf2 教程](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/Tf2/Tf2-Main.html)。
