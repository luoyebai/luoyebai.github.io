---
title: 初识 ROS
slug: ros-intro
tags: [ROS, ROS2, 机器人, 中间件, 视觉组教程]
summary: 让 C++ 发布者和 Python 订阅者互通。用第三个终端核对话题类型、端点和频率，最后通过重映射恢复中断的通信。
featured: false
draft: false
archived: false
order: 1
collection: vision
---

# 两个终端，第一条 ROS 2 消息

--

C++ 发出一句问候，另一个终端里的 Python 程序就能收到。它们如何找到彼此，又怎样读懂同一条消息？

--

请按官方说明安装 **Ubuntu 24.04 和 ROS 2 Jazzy**。

ROS 提供通信接口、开发工具和约定。调度进程、管理内存的工作仍由操作系统负责。

--

![停掉发布端，再查一次 /chatter 的端点数量。](assets/docs/brand/ros.svg "ROS 标志")

----
## 相机看见一个杯子，机械臂怎么去拿？

--

<!--fig:ros-graph-->

--

1. 相机驱动发来一张图，检测节点先找出**杯子在图里的位置**。
2. 结合深度和标定结果，把位置换算到**机器人底座坐标系**，才知道手要往哪儿伸。
3. 规划器算出一条**抓取轨迹**，控制器让关节跟着这条轨迹走。

--

换相机后，记得核对分辨率、标定参数和时间戳。否则认出了杯子，手也可能伸偏。

----
## 节点不等于进程

--

Tux 把相机和检测器装在一个箱子里，两盏灯共用一个插头。拔掉插头，哪盏灯还能亮？

在 ROS 2 里，拍照、识别可以各是一个**节点**，却在同一个**进程**里运行。进程崩溃，两项工作都会停。

![两个节点，可以共用一个进程](assets/docs/lessons/tux-nodes.webp "箱子里有相机和检测器，Tux 握住它们共用的电源插头")

--

- **节点怎么分工？** 一个发图，一个收图。两边先约好话题名和消息类型，各自可以有不同的名字和参数。
- **进程怎么分？** 放在一起有机会省下传图的开销。希望检测器崩溃后相机还能录图，可以分开运行。

--

还有个词叫**包**。源码、接口、配置和可执行程序可以放在一个包里。包的数量推不出运行时有几个节点。

----
## 先运行官方示例

--

[Jazzy Desktop](https://docs.ros.org/en/jazzy/Installation/Ubuntu-Install-Debs.html) 已含这两个示例。先在终端一启动发布者，再在终端二启动订阅者。

--

```bash
source /opt/ros/jazzy/setup.bash
ros2 run demo_nodes_cpp talker
```

--

```bash
source /opt/ros/jazzy/setup.bash
ros2 run demo_nodes_py listener
```

--

终端二应连续打印编号递增的 `Hello World`。先让两个程序继续运行，下一页会用到它们。

只装了 ROS Base 时，先确认已补装 `demo_nodes_cpp` 和 `demo_nodes_py`。

----
## 让通信可观察

--

打开第三个终端，依次查看节点、话题、通信端点和消息内容。

--

```bash
source /opt/ros/jazzy/setup.bash
ros2 node list
ros2 topic list -t
ros2 topic info /chatter --verbose
ros2 topic echo /chatter --once
```

--

在话题列表里找 `/chatter [std_msgs/msg/String]`。只运行这两个示例时，应有一个发布端和一个订阅端。

最后一条命令收到一条消息就会退出。

--

在终端一按 Ctrl+C 停掉 talker，保留 listener。等发现信息更新后再查 `topic info`。

这时仍能看到话题名，但**发布端计数已降为 0**。

----
## 第 10 秒拍的照片，第 11 秒收到，该用哪一刻的姿态？

--

假设设备已对时。第 10 秒拍照，第 11 秒录包程序才收到图像。这一秒里机器人还在转弯。

--

1. 先找**采样时间**。图像和点云通常在 `Header` 里记着时间和坐标系。`std_msgs/msg/String` 就只有字符串。
2. 把照片里的点放到地图上，查的是**第 10 秒的 TF**。用第 11 秒的姿态，会把这一秒里转过的角度也算进去。
3. **查不到那一帧怎么办？** 核对设备时钟和 TF 缓存的时间范围。用仿真时间时，还要确认各节点共用同一个 `/clock`。

----
## 一个完整的 Python 发布节点

--

保存为 `talker.py`。终端一运行 `python3 talker.py`，终端二保留 listener。

--

```python
import rclpy
from rclpy.node import Node
from rclpy.executors import ExternalShutdownException
from std_msgs.msg import String

def main():
    rclpy.init()
    node = Node('lesson_talker')
    publisher = node.create_publisher(String, 'chatter', 10)
    def greet():
        publisher.publish(String(data='hello'))

    node.create_timer(0.5, greet)
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()

if __name__ == '__main__':
    main()
```

--

`spin` 调度定时器回调，listener 约每 0.5 秒收到一次 `hello`。

在终端三运行 `ros2 topic hz /chatter` 几秒，频率应接近 **2 Hz**。

----
## 从 ROS 1 换到 ROS 2，哪些地方要重新检查？

--

ROS 1 Noetic 已于 2025 年 5 月 31 日结束官方支持。新项目宜选驱动兼容、依赖齐全且仍受支持的 ROS 2 版本。

--

1. **怎么找到对方**？ROS 1 的 master 故障会影响注册与发现，已有连接仍可能继续通信。ROS 2 通过 RMW 接入通信实现，常见的是 DDS。
2. **谁和谁一起运行**？ROS 1 有 nodelet，ROS 2 可以把多个组件装到同一个进程。两边都要考虑故障会影响谁。
3. **消息能否按时到**？选好 QoS 以后还得测实际延迟。对硬实时和安全有要求时，按系统要求单独验证。

----
## 话题名对了，为什么还收不到消息？

--

1. 先看双方能不能发现彼此，核对网络、域和发现配置。

--

2. 再比对话题名和消息类型。

--

3. 接下来只改 QoS 里的可靠性，其余设置都保持兼容。

--

| 发布端提供 | 订阅端要求 | 能匹配吗 |
|---|---|---|
| `reliable` | `best_effort` | 能，发布端满足要求 |
| `best_effort` | `reliable` | 不能，订阅端要求更高 |

--

可以监听 QoS 不兼容事件。已经匹配却迟迟没处理，再检查 Executor 何时调度回调、业务代码何时读消息。

----
## 浏览器实验：取消一个订阅

--

这个实验只演示同步发布和订阅，省略了 DDS 网络、队列和 QoS。

--

```js run
const listeners = new Set();
const subscribe = callback => {
  listeners.add(callback);
  return () => listeners.delete(callback);
};
const publish = message => listeners.forEach(fn => fn(message));
const stopDetection = subscribe(n => demo.log('检测器收到', n));
subscribe(n => demo.log('录制器收到', n));
for (let frame = 1; frame <= 4; frame++) {
  publish(frame);
  if (frame === 2) stopDetection();
}
```

--

第 2 帧发出后，检测器退订，只收到前两帧。发布循环没有变，录制器仍能收到全部 4 帧。

----
## 练习与参考

--

把 `talker.py` 里的 `chatter` 改成 `status`，重启发布者。原 listener 还能收到 `hello` 吗？怎样才能不改源码就恢复通信？

--

listener 还在订阅 `/chatter`，自然收不到新消息。在终端二按 Ctrl+C 停掉它，再用下面的命令重启。

这里用到了**话题重映射**。`:=` 左边写程序里的旧名，右边写新名。

--

```bash
ros2 run demo_nodes_py listener --ros-args -r chatter:=status
```

--

listener 应再次打印 `hello`。在终端三运行 `ros2 topic info /status --verbose` 核对端点，结束后在各终端按 Ctrl+C 停止程序。

--

接着阅读 [节点和工具](/docs/ros-tools/)。

--

- 示例和概念见 [Jazzy Python 发布示例](https://github.com/ros2/demos/blob/jazzy/demo_nodes_py/demo_nodes_py/topics/talker.py) 与 [ROS 2 节点概念](https://docs.ros.org/en/jazzy/Concepts/Basic/About-Nodes.html)。
- 另可查阅 [QoS](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html) 和 [Noetic 支持结束公告](https://www.ros.org/blog/noetic-eol/)。
