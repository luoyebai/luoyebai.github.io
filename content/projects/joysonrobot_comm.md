---
title: joysonrobot_comm
slug: joysonrobot_comm
tagline: 用 C++17 接入 Fast DDS 与 ROS 2
date: 2026-04-02
updated: 2026-09-30
tags: [DDS, 中间件, 系统工程]
summary: 从一条相机话题入手，核对 ROS 2 和 DDS 的命名、IDL 与 QoS，再排查运行时动态库不匹配的问题。
cover: assets/bg/neon.jpg
featured: true
draft: false
archived: false
order: 1
status: 维护中
stack: [C++17, Fast-DDS, gRPC, CMake]
links:
  - { label: GitHub, href: "https://github.com/luoyebai/joysonrobot_comm" }
  - { label: 调参笔记, href: /posts/dds-qos-tuning/ }
---

机器人换了一台电脑，发送端仍在发布，接收端却读不到消息。先把话题名、消息类型、生成代码和加载的库版本逐项对上，往往比直接修改应用逻辑更容易定位问题。

joysonrobot_comm 把基于 [Fast DDS](https://github.com/eProsima/Fast-DDS) 的发布订阅、RPC 和 IDL 代码生成整理成一个面向 Linux 的 C++17 库。工程用 CMake 构建，用 [Catch2](https://github.com/catchorg/Catch2) 测试。

模块划分参考了 [Booster Robotics SDK](https://github.com/BoosterRobotics/booster_robotics_sdk) 的组织方式，并按实际使用做了扩展。

## 仓库里有什么

| 目录 | 内容 |
|---|---|
| `include/` `src/` | COMM 的头文件与实现 |
| `idl/` | 通信用的 IDL 定义 |
| `third_party/scripts/ddsgen/` | 从 IDL 生成代码的脚本 |
| `tests/` | 测试代码 |
| `python/` | Python 接口绑定（2.1.0 之后已移到 jsrsdk） |

## IDL 与代码生成

类型定义集中在 `idl/`，生成器在 `third_party/scripts/ddsgen/`（需要 `openjdk17-jdk`）：先 `./gradlew assemble` 构建工具，再 `./run.sh <FILE_NAME>` 生成到 `idl/genfiles/`，随后用 `-DREGEN_IDL=ON` 构建，生成物会被拷到 `include/idl` 与 `src/idl`。

**标识符只用英文**：IDL 里写中文会被生成器拒绝，这一步要一次写对，否则报错信息很不直观。

## 与 ROS 2 互通

以机器人左侧相机为例。按 [ROS 2 默认 DDS 名称映射](https://design.ros2.org/articles/topic_and_service_names.html)，ROS 2 一侧看到的 `/robot/left/image`，在直接使用 DDS 的一侧对应 `rt/robot/left/image`。先确认自己正在填写哪一侧的配置，避免把前缀加两次。

| 现象 | 先检查 | 验证方法 |
|---|---|---|
| 没找到预期端点 | 域、发现范围和完整名称 | 核对双方运行时使用的配置，比较展开后的名称 |
| 看得见话题但收不到样本 | 消息类型和 QoS | 检查生成代码所依据的 IDL，再用 [QoS 练习](/docs/ros-tools/) 对照收发配置 |
| 能收到但数据过旧 | 发布频率、消费速度和队列 | 记录序号与采样时刻，用 [接收队列实验](/posts/dds-qos-tuning/#小实验消息到了为什么还是旧的) 比较不同深度 |

## 依赖与构建

```bash
sudo apt-get update
sudo apt-get install cmake build-essential python3-dev python3-pip
sudo apt-get install libtinyxml2-dev libssl-dev          # DDS 依赖
sudo apt-get install pkg-config libprotobuf-dev libgrpc++-dev
sudo apt-get install protobuf-compiler protobuf-compiler-grpc
```

```bash
mkdir build && cd build
cmake -DCMAKE_INSTALL_PREFIX=/usr ..
make -j$(nproc)
make test            # 在 build/tests 下跑测试
sudo make install
```

在别的工程里用有两种方式：装到系统里之后 `find_package(jsrcomm REQUIRED)`，再 `target_link_libraries(<TARGET> PRIVATE jsrcomm fastcdr fastrtps)`；或者直接放一份预编译产物到 `third_party/jsrcomm/{lib,include}` 里链接。

## 编译通过，启动时却找不到符号

先区分三个阶段。配置阶段检查 CMake 找到的依赖，链接阶段检查构建命令，启动阶段再核对实际加载的动态库路径。仓库 README 对其依赖组合注明了 tinyxml 9.0.0 的版本要求，示例安装包名为 `libtinyxml2-dev`。不同发行版的软件源不一定提供同一版本。

- 若出现 `undefined symbol: …fastcdr3Cdr9serializeEt`，先在未加载 ROS 2 环境的终端对照运行。在自己的构建产物上用 `ldd` 查看 `libfastcdr` 的实际路径，再与编译时的库版本比较。
- 若出现 `GLIBCXX_3.4.30 not found`，记录缺失符号的库和当前加载的 `libstdc++.so.6`。项目 README 提到 Ubuntu 20.04 下预编译 Fast DDS 的兼容问题，可在目标工具链中重新编译依赖并单独验证。

## 边界与后续

已支持 DDS 异步 RPC 与 gRPC；MQTT 和 WebRTC 还没做。动态类型可以走 `examples/cpp` 里的 `pub_json` / `sub_json` / `pub_dynamic` / `sub_dynamic`，但**目前不支持动态 map 类型**。Python 接口在 2.1.0 之后移到 jsrsdk，本仓库不再维护。

仓库：<https://github.com/luoyebai/joysonrobot_comm>（Apache-2.0）。上面的构建步骤、目录结构与限制来自项目 README；QoS 与延迟测量上的取舍见 [DDS 选型与调参](/posts/dds-qos-tuning/)。
