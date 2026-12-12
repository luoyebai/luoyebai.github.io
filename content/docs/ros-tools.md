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

- 在 ROS 2 Jazzy 中，相机驱动在运行，列表里也有 `/image_raw`。
- 检测器却没有输出。问题出在消息传输，还是坐标变换？
- 先查接口和 QoS，再核对时间戳和 TF。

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

- Service 支持异步调用，等待答复时线程可以继续工作。
- Action 底层使用三个服务和两个话题。
- 发出取消请求后，还要等服务端接受并执行。
- **按任务需要选接口**，别用 10 Hz 或 1 秒划分界线。

----
## 可靠传输不等于任务已完成

--

`reliable` 约定的是消息传输可靠性。执行器有没有动作，还要看反馈。

--

- 重要命令要约定如何确认接收、怎样报告执行结果。
- 还要规定等待多久算超时，重复请求如何处理。
- 周期状态能反映设备情况，但也可能丢失或过期。

--

例如，发送使能命令后，**以设备反馈确认是否使能**。仅看 publish 返回还不够。

--

![消息已签收。机械臂说它还没动。](assets/docs/memes/bot-inbox.webp "机器人抱着信封等回音")

----
## QoS 需要同时考虑兼容与资源

--

<!--fig:ros-qos-->

--

- 端点能否匹配，要看 reliability、durability 等策略。
- history 和 depth 控制缓存，**两端的 depth 不必相等**，发布端也可以更小。

--

- Deadline 约定更新周期，便于发现超期，但不强制调度回调。
- Lifespan 限制消息有效期，可靠传输也无法让过期数据重新有效。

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

- **发布方提供的保证，至少要达到订阅方的要求。**
- 相机只提供尽力传输，要求可靠传输的检测器就接不上。
- 业务允许丢帧时，可把检测器的订阅策略改为 `best_effort`。

--

- 如果双方都指定了 deadline，发布方承诺的间隔要小于或等于订阅方的要求。
- 例如，发布方只保证每 20 ms 更新一次，满足不了 10 ms 的要求。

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

- 地图只发一次，后来启动的订阅者怎样补收？
- 先确认**双方都选择了 `transient_local`**。
- 再确认原发布者仍在运行，缓存里的地图还没过期。

----
## 交互实验：让相机和检测器匹配

--

- 先勾选“发布方可靠传输”，再勾选“订阅方要求历史”。
- 观察输出，哪一步让通信再次中断？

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

- 第二步出现**持久性不匹配**。订阅方要旧消息，发布方却没有保留。
- 可以让发布方也保留历史，或让订阅方只收新消息。
- 实验只检查两项策略，实际还要核对 liveliness、deadline 等。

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

- `--field header` 只打印消息头，避免整帧图像刷屏。
- 能读到时间戳和坐标系，业务回调却没触发？
- 先用 `--verbose` 核对检测器订阅的类型和 QoS。

--

- 发布端为 0 时，查驱动、实际命名空间和 `ROS_DOMAIN_ID`。
- 端点和 QoS 都正常，再看耗时回调是否阻塞了执行器。
- `hz` 测的是**命令行订阅者的接收速率**，受网络和负载影响。

----
## TF 是带时间的坐标关系

--

<!--fig:ros-tf-->

--

- 常见链路为 `map → odom → base_link → camera_link`。
- 每个子坐标系只应有一个父坐标系，整棵树不能有环。
- 同一段变换也要避免多个节点重复发布。

--

```bash
ros2 run tf2_ros tf2_echo base_link camera_link
ros2 run tf2_tools view_frames
```

--

- 用树形图排查环路和断开的分支。
- `TF_OLD_DATA` 通常提示变换时间过旧，不能据此判定树中有环。

----
## 静态、动态与时钟

--

- 固定相机的安装位姿不变，用**静态 TF** 表达。
- 持久化策略让晚加入的节点也能取得这段变换。
- 关节角度和机器人位姿随时间变化，要用动态 TF。

--

- 多机运行先同步时钟。
- 仿真和 rosbag 回放要统一 `use_sim_time` 与 `/clock`。
- 收到消息却查不到 TF，先看采样时刻是否在变换缓存范围内。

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

- `scan_run` 是新建的录包目录，再录一次要换名。
- 回放前先看 `info`，确认 `/scan` 和 `/tf_static` 都录到了消息。
- 排查相机时，把 `/scan` 换成图像话题，按需加入 `/camera_info`。

--

- 回放前停掉原传感器和重复的 TF 发布者。
- 让播放器发布 `/clock`，使用录包时间的节点统一设置 `use_sim_time=true`。

----
## launch 描述接线

--

这是启动文件示例。请把 `camera`、`detector` 及对应的可执行程序名换成已安装的名称。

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

- 参数控制算法行为，命名空间和重映射决定节点怎样连接。
- 例如，相机在 `robot1` 下发布，检测器将 `image_raw` 重映射到 `/robot1/image_raw`。
- 日志要保留节点名、时间和关键状态变化，方便核对。

----
## 练习与参考

--

- 发布者选 reliable，depth 设为 1。
- 订阅者选 best_effort，depth 设为 10。
- 只考虑这两项，双方能匹配吗？

--

- **能匹配。** 发布端的可靠性满足要求，depth 差异不影响匹配。
- 要判断数据能否及时处理，还要查其他策略和实际处理速度。

--

- 排查传输问题可参照 [Jazzy 录包和回放](https://docs.ros.org/en/jazzy/Tutorials/Beginner-CLI-Tools/Recording-And-Playing-Back-Data/Recording-And-Playing-Back-Data.html) 和 [ROS 2 QoS 官方说明](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html)。
- 任务取消与坐标查询可查阅 [Action 设计](https://design.ros2.org/articles/actions.html) 和 [tf2 教程](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/Tf2/Tf2-Main.html)。
