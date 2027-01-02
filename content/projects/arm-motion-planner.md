---
title: arm-motion-planner
slug: arm-motion-planner
tagline: 给机械臂找一条能走、能等、来得及停下的路
date: 2027-01-02
updated: 2027-01-02
tags: [机械臂, 运动规划, C++]
summary: 让 UR5e 在 A、B 之间往返，随时拖动挡板。看它什么时候能顺势改道，什么时候必须等。
cover: assets/paper/arm-planner/route.webp
featured: false
draft: false
archived: false
order: 1
status: 维护中
stack: [C++17, WebAssembly, URDF, CMake]
links:
  - { label: 实时往返, href: /lab/arm-planner/?scene=shuttle }
  - { label: GitHub, href: "https://github.com/luoyebai/arm-motion-planner" }
---

桌上的工装是固定的，可以绕开。挡板只停一小会儿，可以等。要是走到半路才发现，先得算算还能不能停住。

## 先选一个工位

| 在图里做什么 | 重点看哪里 |
| --- | --- |
| [在运动中拖挡板](/lab/arm-planner/?scene=shuttle&demo=1#ap-stage) | 手指按住挡板来回拖，看两条关节速率曲线。哪一条先降到了零？ |
| [俯视前臂和挡板](/lab/arm-planner/?scene=avoid&preset=elbow&path=reference&cam=top&t=1.11#ap-stage) | 红虚线绕开了，前臂为什么还是红的？打开「碰撞体」看一眼。 |
| [在两道闸门之间等](/lab/arm-planner/?scene=moving&preset=gates&t=2#ap-stage) | 后闸已经占住 A，前闸还没开。分别点「停下等待」和「继续走」。 |
| [自己放下挡板](/lab/arm-planner/?scene=replan&plot=speed#ap-stage) | 点「我来放挡板」。等手腕动起来再放，试试早一点和晚一点差多少。 |

## 从浏览器回到代码

1. 在实时往返里可以导出最近 30 秒的 CSV，里面有两组关节位置、速度和挡板指令。在另外三个场景下展开「本次求解和关节读数」。导出 JSON 可以保留起终点、障碍物、关节速度比例和随机种子。想画自己的曲线，可以导出 CSV。
2. 按[复现说明](https://github.com/luoyebai/arm-motion-planner#replay)编译 WebAssembly，在本地用 `node web/replay.mjs` 加上 JSON 文件路径重算。原生 C++ 工程可以直接链接 `armplan::armplan`。
3. 换机械臂时，先用[两根转轴、一根升降轴的例子](https://github.com/luoyebai/arm-motion-planner/blob/main/docs/urdf.md)试一下。它从 URDF 读取关节和碰撞体，末端会在越过挡板前抬起来。

## 结果怎么核对

- [静态避障笔记](/posts/ur5e-rrt-connect/)里把连杆检查接到 OMPL，用同一个工位各跑 50 次，比较初解与简化后的关节路程。
- [动态避障笔记](/posts/ur5e-moving-obstacles/)里保留每个时间点的挡板位置，分别比较绕行、等候和中途刹停。
- [原始记录与复查脚本](https://github.com/luoyebai/arm-motion-planner/tree/main/results)里用 MuJoCo 重算关节位置和几何间隙，也保留了一次故意刹晚的反例。

实验只验证给定模型和时间表。换成真实机械臂，还要考虑工具、负载、观测误差和控制器的实际响应。
