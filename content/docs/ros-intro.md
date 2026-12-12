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

一个 C++ 程序每隔一会儿发出一句问候，Python 程序负责接收。它们用什么名字找到对方，怎样约定数据格式？


--

本系列使用 **Ubuntu 24.04 和 ROS 2 Jazzy**。ROS 提供通信、工具和开发约定，进程调度与内存管理由操作系统负责。先按官方说明安装 ROS 2。

--

![C++ 喊了声 hello，Python 在隔壁话题等了一宿。](assets/docs/memes/cat-hello.webp "三花猫用喇叭喊话")

----
## 一台机器人由哪些部分协作


--

<!--fig:ros-graph-->


--

相机驱动发布图像，检测模块输出目标，规划器生成轨迹，控制器跟踪指令。


--

统一消息接口与通信机制，可以让模块分别开发与替换。
ROS 生态包含驱动和算法包，但具体硬件兼容性、控制性能和系统可靠性仍需验证。

----
## 节点不等于进程


--

- **节点**：有名称、参数和通信接口的逻辑组件。

--

- **进程**：操作系统管理的执行容器，一个进程可以包含多个节点。

--

- **话题**：按名称与消息类型组织的数据流。

--

- **包**：源码、接口、配置和可执行程序的组织单位。


--

独立进程便于隔离故障；组合节点可以减少部分通信开销，但共享崩溃影响与执行资源。

----
## 先运行官方示例


--

安装了示例包后，在两个终端分别执行：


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

第二个终端会陆续打印带递增编号的 `Hello World`。先保持两个程序运行，下一页会用到它们。若提示找不到包，先对照 [Jazzy 安装文档](https://docs.ros.org/en/jazzy/Installation/Ubuntu-Install-Debs.html) 检查环境和示例包。

----
## 让通信可观察


--

打开第三个终端，按从上到下的顺序查看节点、话题、端点和实际消息。


--

```bash
source /opt/ros/jazzy/setup.bash
ros2 node list
ros2 topic list -t
ros2 topic info /chatter --verbose
ros2 topic echo /chatter --once
```


--

在列表里找 `/chatter [std_msgs/msg/String]`。只有上面两个示例运行时，应能看到一个发布端和一个订阅端。最后一条命令收到一条消息就退出。

--

按 Ctrl+C 停下第一个终端里的 talker，保留 listener。等发现信息更新后，再查 `topic info`。即使还能看到话题名，发布端计数也会降为 0。

----
## 时间戳不是所有消息都有


--

`std_msgs/msg/String` 只有字符串内容，没有 Header。
图像和点云等常用消息包含 Header，供接收方解释采样时间与坐标系。


--

录包时的接收时间，也不一定等于传感器采样时间。
多机时钟和仿真 `/clock` 必须统一，否则数据可能存在却无法在对应时间查询 TF。

----
## 一个完整的 Python 发布节点


--

把下面的代码保存为 `talker.py`，在刚才第一个终端运行 `python3 talker.py`。第二个终端的 listener 可以继续使用。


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

listener 现在收到的是 `hello`。`0.5` 是以秒为单位的定时周期，`spin` 负责调度回调。用 `ros2 topic hz /chatter` 观察几秒，接收频率应接近 2 Hz，个别间隔会波动。

----
## ROS 1 与 ROS 2 的区别


--

ROS 1 Noetic 已于 2025 年 5 月 31 日结束官方支持。新项目应结合驱动与依赖优先评估受支持的 ROS 2 发行版。


--

ROS 2 通过 RMW 抽象通信实现，常见实现基于 DDS；具体发现与传输配置取决于所用 RMW。
QoS、生命周期与安全机制提供配置能力，但不会自动带来硬实时性或完整系统安全。


--

ROS 1 的 master 故障会影响注册与发现；已建立的连接不一定立即停止。ROS 1 也存在 nodelet 组合方式。

----
## 发现与 QoS 是不同的检查层


--

1. 网络、域与发现配置决定端点是否能够看见彼此。

--

2. 话题名和类型决定要连接哪种数据。

--

3. QoS 兼容规则决定端点能否通信。

--

4. Executor 与回调执行决定数据何时被业务处理。


--

可靠发布者可以匹配 best-effort 订阅者；best-effort 发布者不能满足 reliable 订阅者。
不兼容可通过事件或部分实现的警告发现，不能一概说“默认永远不报错”。

--

![话题名对上了，QoS 还没谈拢。](assets/docs/memes/cat-plugs.webp "三花猫用力对接两个插头")

----
## 浏览器实验：取消一个订阅


--

这里模拟同步发布订阅关系，不模拟 DDS 的网络、队列或 QoS。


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

预期：检测器收到第 1、2 帧；录制器收到全部 4 帧。修改订阅关系不需要改变发布循环。

----
## 练习与参考


--

把 `talker.py` 里的 `chatter` 改成 `status` 并重启它。原 listener 还能收到 `hello` 吗？怎样在不改 listener 源码的情况下恢复通信？


--

原 listener 仍订阅 `/chatter`，收不到新消息。按 Ctrl+C 停止它，在第二个终端用重映射重新启动。中间的 `:=` 左侧是程序使用的旧名，右侧是新名。

--

```bash
ros2 run demo_nodes_py listener --ros-args -r chatter:=status
```

--

listener 应再次打印 `hello`。用第三个终端运行 `ros2 topic info /status --verbose` 复核端点。实验结束后，用 Ctrl+C 分别停止程序。


--

接着阅读 [节点和工具](/docs/ros-tools/)。


--

延伸阅读可从 [Jazzy Python 发布示例](https://github.com/ros2/demos/blob/jazzy/demo_nodes_py/demo_nodes_py/topics/talker.py)、[ROS 2 节点概念](https://docs.ros.org/en/jazzy/Concepts/Basic/About-Nodes.html)、[QoS](https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html)、[Noetic 支持结束公告](https://www.ros.org/blog/noetic-eol/)。
