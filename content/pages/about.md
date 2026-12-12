---
title: 关于我
slug: about
subtitle: 机器人软件 / 运动控制工程师 · 均普研究院
date: 2026-09-24
summary: 我是洛叶白，在均普研究院做机器人软件与运动控制。这里记录从消息传输到关节动作的工程问题，以及我怎样在仿真和实机上排查它们。
cover: assets/uploads/d6epog-d6epog-0e8f45d3d7.webp
featured: false
draft: false
archived: false
---

我是**洛叶白**，在**宁波均普人工智能与人形机器人研究院（均胜集团）**做机器人软件与运动控制。

一条消息从传感器发出，到关节真正动起来，中间会经过多少次等待？如果机械臂在接近工件时抖了一下，该先查时间戳、坐标系，还是控制参数？这里记录我怎样把这类问题拆开，一步步验证。

想先动手，可以从 [一毫秒的控制周期](/posts/realtime-control-loop/#算得够快为什么还会迟到) 开始。只改唤醒时间，看看一段耗时完全相同的计算，为什么有时能准时交付，有时会错过截止时间。

## 现在在做什么

我在智元 G2 轮式双臂机器人上做工业应用和工具链开发。把一个动作从程序带到现场，通常要处理这几件事。

- **现场对接**：标定、坐标关系、工艺要求与设备接口。
- **作业流程**：双臂协同、任务编排，以及执行中的状态反馈。
- **调试工具**：配置管理、状态监控、日志采集与回放。
- **部署验证**：把算法改动带到实机上验证，再把现场反馈带回开发过程。

## 技术方向与实践

### 中间件与实时通信

DDS 传输选型、QoS 配置、共享内存与零拷贝、发现机制，以及延迟和抖动的测量。我关心的是通信行为与控制需求是否匹配：哪些数据必须送达，哪些数据更需要保持新鲜，异常时系统如何响应。

[阅读 DDS 选型与调参](/posts/dds-qos-tuning/) · [查看中间件项目](/projects/joysonrobot_comm/)

### 四足与全身运动控制

围绕 MPC 与 WBC 的分层结构，处理接触力、落脚点、关节力矩与任务优先级，也涉及步态生成、状态估计和抗扰。算法之间的接口、约束和运行频率，是这条链路能否协同工作的关键。

[阅读四足 MPC 与腿部正逆运动学](/posts/quadruped-mpc-kinematics/) · [阅读早期步态调参](/posts/legacy-gait-tuning/)

### 强化学习与实机部署

使用 Isaac Lab 等工具进行仿真训练，关注 PPO 策略的观测与动作设计、域随机化、状态估计误差，以及策略导出和实机保护。仿真里的表现只是起点，部署时还需要逐项核对时序、尺度、限幅与反馈。

[阅读人形机器人 0→1 工具链](/posts/humanoid-0-to-1-toolchain/) · [阅读小型人形机器人的共识](/posts/small-humanoid-consensus/)

### 机械臂与接触控制

插孔时，沿孔轴推进和沿侧壁让位需要不同的响应。我从机器人开放的位置、速度或力矩接口出发，比较阻抗、导纳与力位混合控制，再结合力传感器标定和接触任务调整参数。

[阅读阻抗与力位混合控制](/posts/arm-impedance-control/) · [查看机械臂控制项目](/projects/arm-impedance-ctrl/)

## 技术栈

| 类别 | 内容 |
|---|---|
| 语言 | C++17/20、Python |
| 中间件 | DDS（CycloneDDS / Fast DDS）、iceoryx、ROS 2 |
| 数学与控制 | Eigen、qpOASES、Ceres、Pinocchio、OCS2 |
| 仿真与学习 | Isaac Lab、MuJoCo、PyTorch、PPO、ONNX |
| 工程 | CMake、Docker、PREEMPT_RT、perf / cyclictest / valgrind |

## 工具与开源

- [**joysonrobot_comm**](https://github.com/luoyebai/joysonrobot_comm) —— 基于 Fast DDS 的机器人通信库，支持发布订阅、RPC 和 IDL 代码生成。
- [**cordis-cpp**](https://github.com/luoyebai/cordis-cpp) —— C++20 插件框架，跟踪监听器等资源，在插件卸载时清理。
- [**git-vis**](https://github.com/luoyebai/git-vis) —— 可视化查看 Git 历史、分支与提交关系。
- 更多在 [github.com/luoyebai](https://github.com/luoyebai)

## 在这里可以读到什么

- [**学习路线**](/learning/)把课件、工程笔记和实验串起来，可以从中间件、运动控制或实机部署开始。
- [**机器人实验室**](/lab/)可以直接操作 [MuJoCo 并联踝](/lab/ankle/)，也可以给 [控制回路](/lab/#把控制环调稳) 加上负载和延迟。
- [**文章**](/posts/)记录设计取舍和调试过程，[**项目**](/projects/)介绍代码结构和关键模块。
- [**文档课程**](/docs/)里有 Linux、C/C++、ROS、机器视觉与编程基础，可以逐步播放幻灯片，也可以通读。
- [**知识图谱**](/graph/)能沿着标签找到相关的文章与项目。[**开发者书签**](/links/)收录了平时开发、查资料常用的链接。

读到带「运行」的代码块，可以先猜结果，改一个参数，再把输出和原文对照。文中的简化模型用来解释现象，实机数据和仿真结果会分开说明。

### 站点是怎么做的

本站由 Python 静态站点生成器构建，Markdown 解析、代码高亮、模板与本地写作后台都在项目源码中。公式由本地化的 KaTeX 渲染。

文章和课件都在本地后台编辑，保存后构建成静态页面。想知道曲线怎样画出来，可以从 [可运行的文章示例](/posts/runnable-demos/) 看起。

外观支持主题、明暗模式、壁纸与阅读设置，偏好保存在当前浏览器。阅读时可以按自己的习惯调整动效、字号和宽度。

## 联系

- GitHub：[@luoyebai](https://github.com/luoyebai)
- Gmail：[luoyebai4444@gmail.com](mailto:luoyebai4444@gmail.com)

欢迎交流机器人中间件、运动控制、强化学习部署，以及开发工具相关的问题。开源项目的问题可以在对应仓库提交 issue；文章勘误或技术讨论也可以发邮件，附上页面链接、问题背景和复现信息会更方便沟通。
