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

![C++ 喊了声 hello，Python 在隔壁话题等了一宿。](assets/docs/memes/cat-hello.webp "三花猫用喇叭喊话")

----
## 一台机器人由哪些部分协作

--

<!--fig:ros-graph-->

--

相机驱动发出图像，检测模块从中找出目标。规划器据此生成轨迹，再交给控制器跟踪。

--

接口统一后，各模块可以独立开发。替换驱动或算法包时，仍要验证硬件兼容性、控制性能和可靠性。

----
## 节点不等于进程

--

- **节点**有自己的名称、参数和通信接口。

--

- 操作系统管理进程，一个进程可以运行多个节点。

--

- **话题**按名称和消息类型组织数据流。

--

- 一个包可以包含源码、接口、配置和可执行程序。

--

把节点放进同一进程能减少部分通信开销，但它们共用执行资源。进程一旦崩溃，里面的节点都会停下。

如果更看重故障隔离，可以让节点分进程运行。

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
## 时间戳不是所有消息都有

--

`std_msgs/msg/String` 只含字符串。图像和点云通常还带有 Header，记录采样时间和坐标系。

--

录包时收到消息的时刻，可能比传感器采样的时刻晚。

多台主机要对时，仿真节点也要共用 `/clock`。否则即使收到数据，也可能查不到采样时刻的 TF。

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
## ROS 1 与 ROS 2 的区别

--

ROS 1 Noetic 已于 2025 年 5 月 31 日结束官方支持。新项目宜选驱动兼容、依赖齐全且仍受支持的 ROS 2 版本。

--

ROS 2 通过 RMW 统一通信接口。所选实现决定发现和传输方式，常见实现基于 DDS。

即使配置了 QoS、生命周期与安全机制，硬实时性和系统安全也要单独验证。

--

- ROS 1 的 master 故障会影响注册与发现，已有连接仍可能继续通信。
- ROS 1 也能用 nodelet 在同一进程中组合多个组件。

----
## 发现与 QoS 是不同的检查层

--

1. **能发现对方吗？** 先核对网络、域和发现配置。

--

2. 双方的话题名和消息类型是否一致？

--

3. 发布端的 QoS 能满足订阅端的要求吗？

--

4. Executor 何时调度回调，业务代码何时处理消息？

--

只看可靠性，`reliable` 发布者能匹配 `best_effort` 订阅者。**调换双方的策略，匹配就会失败。**

要发现这种不匹配，可以监听 QoS 不兼容事件。部分实现也会打印警告。

--

![话题名对上了，QoS 还没谈拢。](assets/docs/memes/cat-plugs.webp "三花猫用力对接两个插头")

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
