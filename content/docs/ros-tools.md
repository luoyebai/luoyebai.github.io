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

在 ROS 2 Jazzy 里，相机驱动正在运行，话题列表里也有 `/image_raw`。检测器怎么还是没有输出？

先查接口和 QoS，再核对时间戳和 TF，看看消息在哪一步出了问题。

--

![只收一帧 /image_raw，能读到它的时间戳吗？](assets/docs/brand/ros.svg "ROS 标志")

----
## 给机器人发消息，什么时候该等它回答？

--

| 你想做什么 | 选哪种接口 | 你会收到什么 |
|---|---|---|
| 一直看相机画面 | Topic 话题 | 一帧又一帧图像 |
| 查一次当前曝光值 | Service 服务 | 针对这次请求的回复 |
| 让机器人去电梯口 | Action 动作 | 途中反馈和最终结果，还能申请取消 |

--

- **查曝光值**只要一次回复。服务也能异步调用，等回复时程序可以接着处理图像。
- **去电梯口**要跟踪进度。动作底层用了三个服务和两个话题。申请取消后，得看服务端接没接受、机器人最后停没停。

--

即便两个任务都只用一秒，查参数和跟踪一段运动也可能要选不同接口。

----
## 发出了使能命令，电机就已经使能了吗？

--

`reliable` 管的是消息传输。`publish` 返回后，顺着这条命令往下查。

--

1. 拿**请求编号**去驱动日志里找，确认它收到了这条请求。
2. 再看设备回传的**使能状态、故障码和时间戳**。上一轮的反馈不能说明这一次的结果。
3. 如果**迟迟没有反馈**，查清超时和重复请求的处理规则，确认当前状态后再决定下一步。

--

![哪条反馈能证明电机已经使能？](assets/docs/lab/arm.webp "实验室中的 UR5e 机械臂与末端目标")

----
## QoS 需要同时考虑兼容与资源

--

<!--fig:ros-qos-->

--

匹配要看 `reliability`、`durability` 等策略。`history` 和 `depth` 管理缓存，发布端的队列可以更浅。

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

**发布方要满足订阅方的最低要求。** 相机只提供尽力传输，要求可靠传输的检测器就接不上。

如果业务允许丢帧，可把检测器的订阅策略改为 `best_effort`。

--

双方都设了 `deadline` 时，订阅方若要求 10 ms 内更新一次，发布方承诺的 20 ms 就太长了。

----
## 地图只发了一次，晚来的 Tux 还能拿到吗？

--

地图在 9 点发布，Tux 在 9 点 05 分才来。想拿到这张旧地图，发布方得留一份，订阅方也得要求补收。

两边都选 `transient_local` 才有这个机会。原发布者还得在线，缓存里的地图也没有过期。

![绿灯还亮着，邮箱里也留着地图](assets/docs/lessons/tux-map.webp "Tux 从亮着绿灯的邮箱里取出一张提前放进去的地图")

--

| 发布方 | 订阅方 | 其他 QoS 兼容时 |
|---|---|---|
| `volatile` | `volatile` | 只收新消息 |
| `volatile` | `transient_local` | 无法匹配 |
| `transient_local` | `volatile` | 只收新消息 |
| `transient_local` | `transient_local` | 可补收缓存里的旧消息，也能收新消息 |

----
## 交互实验：让相机和检测器匹配

--

先勾选“发布方可靠传输”，再勾选“订阅方要求历史”。哪一步让通信再次中断？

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

第二步出现了**持久性不匹配**。让发布方保留历史，或让订阅方只收新消息，就能恢复通信。

这个实验只检查两项策略。实际排查时，还要核对 liveliness、deadline 等设置。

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

`--field header` 只显示消息头。若能读到时间戳和坐标系，业务回调却没触发，用 `--verbose` 核对订阅类型和 QoS。

--

- 发布端为 0 时，查驱动、实际命名空间和 `ROS_DOMAIN_ID`。
- 端点和 QoS 都正常，再看耗时回调是否阻塞了执行器。
- `hz` 测的是**命令行订阅者的接收速率**，受网络和负载影响。

----
## 相机拍到了杯子，底座离它多远？

--

<!--fig:ros-tf-->

--

沿 `map → odom → base_link → camera_link` 找到相机。每个子坐标系只能有一个父坐标系，也不能绕一圈指回自己。

--

```bash
ros2 run tf2_ros tf2_echo base_link camera_link
ros2 run tf2_tools view_frames
```

--

- 第一条读相机在底座中的位置和朝向。按 Ctrl+C 结束，再运行第二条查整棵树有没有断开。
- 消息太旧也会报 `TF_OLD_DATA`。看到它先核对时间，单靠这一条提示看不出有没有环。

--

[自己搭一棵 TF 树](/lab/kinematics/)，把点 P 当成杯子，切换到世界坐标系读位置。

----
## 明明收到了照片，为什么查不到 TF？

--

支架和相机固定在一起，这一段用**静态 TF**。底盘正转弯，底盘相对地面的位置和朝向要用**动态 TF**。

--

假设动态 TF 的缓存只覆盖第 8 到 12 秒。

--

| 照片的采样时刻 | 该查什么 |
|---|---|
| 第 7 秒 | 太早了。检查数据积压和缓存长度 |
| 第 10 秒 | 时间在范围内。继续检查整条坐标链是否齐全 |
| 第 13 秒 | 比最新变换还晚。核对时钟，再看发布是否落后 |

--

静态 TF 的持久性设置方便晚来的节点补收。多台主机要对时，仿真或回放时要统一 `use_sim_time` 和 `/clock`。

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

回放前停掉原始传感器和重复的 TF 发布者。让播放器发布 `/clock`，使用录包时间的节点统一设置 `use_sim_time=true`。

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

参数控制算法行为，命名空间和重映射决定节点怎样连接。

这里相机在 `robot1` 下发布图像，检测器把 `image_raw` 重映射到 `/robot1/image_raw`，两边就接上了。

要复查启动过程，记得在日志中保留节点名、时间和关键状态变化。

----
## 练习与参考

--

发布者选 reliable，depth 为 1。订阅者选 best_effort，depth 为 10。只看这两项，双方能匹配吗？

--

**能匹配。** 可靠性满足要求，depth 差异不影响匹配。数据能否及时处理，还得看其他策略和处理速度。

--

- 排查传输问题可参照 [Jazzy 录包和回放](https://docs.ros.org/en/jazzy/Tutorials/Beginner-CLI-Tools/Recording-And-Playing-Back-Data/Recording-And-Playing-Back-Data.html) 和 [ROS 2 QoS 官方说明](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html)。
- 任务取消与坐标查询可查阅 [Action 设计](https://design.ros2.org/articles/actions.html) 和 [tf2 教程](https://docs.ros.org/en/jazzy/Tutorials/Intermediate/Tf2/Tf2-Main.html)。
