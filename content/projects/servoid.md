---
title: ServoID
slug: servoid
tagline: 从关节位置指令和反馈辨识闭环响应
date: 2027-01-01
tags: [C++, 系统辨识, MPC, MuJoCo, 运动控制]
summary: 对齐异步指令和编码器反馈，估计时间常数、稳态增益和非整拍延迟。用独立运动比较逐轴模型与多轴模型，导出 MPC 预测矩阵。
cover: assets/uploads/m3vo2y-m3vo2y-0a4a5a79d8.webp
coverPos: 62% 44%
featured: false
draft: false
archived: false
order: 1
status: 维护中
stack: [C++17, CMake, MuJoCo]
links:
  - { label: GitHub, href: "https://github.com/luoyebai/ServoID" }
  - { label: 使用教程, href: /posts/servoid-position-loop-identification/ }
  - { label: 多轴报告, href: /assets/tools/servoid/multi/index.html }
---

MPC 每 20 ms 发一拍参考位置，编码器会在第几拍跟上？我做 ServoID 时给自己定了一个检验办法。留一条轨迹完全不参与拟合，拿实测状态作起点，向前连续预测 240 ms，再看末端那一拍差多少。

## 先看两组实验

- [逐轴报告](/assets/tools/servoid/joint/index.html)里，给两连杆模型的命令通道插入了 13 ms 延迟。切换肩和肘，可以看到两条不同的响应曲线。
- [多轴报告](/assets/tools/servoid/multi/index.html)里，两关节同时运动。逐轴模型只使用自己的输入，耦合模型还会考虑另一个关节的运动。两者使用相同的指令序列和反馈记录。

## 本机复现

```sh
git clone https://github.com/luoyebai/ServoID.git
cd ServoID
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
./build/servoid demo --out out/demo
```

单配置生成器使用上面的路径。Visual Studio 默认生成器下，最后一行使用 `.\build\Release\servoid.exe demo --out out/demo`。打开 `out/demo/index.html` 就能查看两个已知参数的合成关节。这个例子只依赖 C++17 标准库。

## 用在自己的控制器里

输入是两条带时间戳的指令与反馈记录。逐轴模式保留异步采样和非整拍延迟，输出 `mpc.csv`。若跨轴响应明显，可以把同步数据交给 `mimo` 模式，得到工作点、状态矩阵和输入矩阵。关节数和名字由配置与数据决定。

工具只采集仿真或分析已有日志，不直接下发硬件动作。接入步骤和模型约定见[完整教程](/posts/servoid-position-loop-identification/)及[采集协议](https://github.com/luoyebai/ServoID/blob/main/docs/logs.md)。

封面来自 [Wallhaven](https://wallhaven.cc/w/m3vo2y) · [插画原作](https://www.pixiv.net/en/artworks/86544307)。
