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

- C++ 定时发出问候，Python 在另一个终端接收。
- 两个程序怎样找到彼此，又怎样读懂同一条消息？

--

- 本系列使用 **Ubuntu 24.04 和 ROS 2 Jazzy**，请按官方说明安装。
- ROS 提供通信接口、开发工具和约定。
- 进程调度与内存管理仍由操作系统负责。

--

![C++ 喊了声 hello，Python 在隔壁话题等了一宿。](assets/docs/memes/cat-hello.webp "三花猫用喇叭喊话")

----
## 一台机器人由哪些部分协作

--

<!--fig:ros-graph-->

--

- 相机驱动发布图像，检测模块从图像中找出目标。
- 规划器据此生成轨迹，控制器跟踪轨迹。

--

- 约定好消息接口后，各模块就能独立开发和替换。
- 选用现成的驱动或算法包，也要验证硬件兼容性、控制性能和系统可靠性。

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

- 分进程运行，单个进程崩溃时更容易隔离故障。
- 同一进程内组合节点，可以减少部分通信开销。
- 组合节点共用执行资源，进程崩溃时也会一起停下。

----
## 先运行官方示例

--

安装好示例包后，先在终端一启动发布者，再在终端二启动订阅者。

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

- 终端二应连续打印 `Hello World`，每条消息的编号依次递增。
- **两个程序都先别关**，下一页还要查看它们的连接。
- 如果找不到包，按 [Jazzy 安装文档](https://docs.ros.org/en/jazzy/Installation/Ubuntu-Install-Debs.html) 核对环境和示例包。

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

- 在话题列表中找到 `/chatter [std_msgs/msg/String]`。
- 只运行这两个示例时，应有 **1 个发布端和 1 个订阅端**。
- 最后一条命令打印一条消息后就会退出。

--

- 在终端一按 Ctrl+C 停掉 talker，保留 listener。
- 等节点发现信息更新，再查 `topic info`。
- 此时话题名仍在，**发布端却已降为 0**。

----
## 时间戳不是所有消息都有

--

- `std_msgs/msg/String` 只含字符串，没有消息头。
- 图像和点云通常带有 Header，标明采样时间和坐标系。

--

- **录包接收时间与传感器采样时间可能不同。**
- 多台主机要对时，仿真节点要共用同一套 `/clock`。
- 时钟对不上，即使收到数据，也可能查不到采样时刻的 TF。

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

- `spin` 调度定时器回调，listener 约每 0.5 秒收到一次 `hello`。
- 终端三运行 `ros2 topic hz /chatter`。观察几秒，频率应接近 **2 Hz**。

----
## ROS 1 与 ROS 2 的区别

--

- ROS 1 Noetic 的官方支持已于 2025 年 5 月 31 日结束。
- 新项目先核对驱动和依赖，优先评估仍受支持的 ROS 2 发行版。

--

- ROS 2 用 RMW 统一通信接口，常见实现基于 DDS。
- 节点如何发现彼此、怎样传输数据，取决于所选的 RMW。
- 可配置 QoS、生命周期与安全机制，硬实时性和系统安全还需单独验证。

--

- ROS 1 的 master 故障会影响注册与发现，已有连接可能继续通信。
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

- reliable 发布者可以匹配 best-effort 订阅者。
- 反过来，best-effort 发布者**无法满足 reliable 订阅者的要求**。
- 可监听 QoS 不兼容事件，部分实现也会打印警告。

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

- 第 2 帧发布后，检测器退订，只收到前两帧。
- 录制器仍收到全部 4 帧，发布循环无需修改。

----
## 练习与参考

--

- 把 `talker.py` 里的 `chatter` 改为 `status`，重启发布者。
- 原 listener 还能收到 `hello` 吗？不改它的源码，怎么恢复通信？

--

- listener 仍在订阅 `/chatter`，所以收不到新消息。
- 在终端二按 Ctrl+C 停掉它，按下面的命令重启。
- 重映射符号 `:=` 左边写程序里的旧名，右边写新名。

--

```bash
ros2 run demo_nodes_py listener --ros-args -r chatter:=status
```

--

- listener 应再次打印 `hello`。
- 在终端三运行 `ros2 topic info /status --verbose`，核对两个端点。
- 实验结束后，在各终端按 Ctrl+C 停止程序。

--

接着阅读 [节点和工具](/docs/ros-tools/)。

--

- 示例和概念见 [Jazzy Python 发布示例](https://github.com/ros2/demos/blob/jazzy/demo_nodes_py/demo_nodes_py/topics/talker.py) 与 [ROS 2 节点概念](https://docs.ros.org/en/jazzy/Concepts/Basic/About-Nodes.html)。
- 另可查阅 [QoS](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html) 和 [Noetic 支持结束公告](https://www.ros.org/blog/noetic-eol/)。
