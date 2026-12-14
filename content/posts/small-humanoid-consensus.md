---
title: 小型人形机器人的结构、硬件与算法共识
slug: small-humanoid-consensus
date: 2026-02-20
updated: 2026-12-13
tags: [人形, 强化学习, 系统工程]
summary: 对照 G1、PM01、T1 和 X2 的关节、传感器与 SDK，看看四款人形机器人有哪些共同取舍。
cover: assets/uploads/gpzko7-gpzko7-996c03172c.webp
featured: false
draft: false
archived: false
---

::: note 怎么看这几张表
想把现有步态代码移到另一台机器人上，先问三个问题。能控制的关节有几路？每一帧状态从哪里来？切到目标模式后，谁持有控制权？下面依次看 [关节布局](#结构上的共同点)、[硬件配置](#硬件上的共同点) 和 [SDK 接口](#sdk接口的共同点)。原始对照表记录的是当时查到或接触到的配置，厂商后续改版单独注明。最后一节将开源代码可验证的内容与实机算法推测分开。
:::

## 市面上常见的人形机器人产品

本文对照 [宇树 G1](https://www.unitree.com/cn/g1)、[众擎 PM01](https://www.engineai.com.cn/product-pm01.html)、[加速进化 T1](https://docs.booster.tech/docs/product-manual/t1/getting-started/overview/) 和 [智元灵犀 X2](https://www.agibot.com.cn/products/X2)。同名产品也有多个版本。部署前先确定机型、版本和选配件，再选对应的模型与 SDK。

![宇树 G1](/assets/feishu/small-humanoid-consensus/fig-01.webp) ![众擎 PM01](/assets/feishu/small-humanoid-consensus/fig-02.webp) ![加速进化 T1](/assets/feishu/small-humanoid-consensus/fig-03.webp) ![智元灵犀 X2](/assets/feishu/small-humanoid-consensus/fig-04.webp)

---

## 结构上的共同点

读下肢结构时，可以沿着承重路径从髋关节（hip）走到膝关节（knee），再到踝关节（ankle）和脚底。腰部连接骨盆与躯干，手臂和头部的运动会改变整机的质量分布。

**先数一条腿。** 髋部俯仰、横滚、偏航各一轴，膝部屈伸一轴，踝部俯仰、横滚各一轴，合计 3 + 1 + 2 = 6 个自由度。到了并联踝，脚底的两个转动方向和两台电机的角度之间还要做一次转换。

![髋部、膝部与脚踝连成的双腿机构示意](/assets/feishu/small-humanoid-consensus/fig-05.webp)

![腿部连杆模型与原型机照片的尺寸对照](/assets/feishu/small-humanoid-consensus/fig-06.webp)

按下表记录的版本，G1、PM01 和 T1 的脚踝采用并联结构，X2 的设计有所不同。核对其他版本时要看关节传动图，单看踝部有两个自由度不能判断传动结构。

![G1 单腿各关节及脚踝 Pitch、Roll 两个转动方向](/assets/feishu/small-humanoid-consensus/fig-07.webp)

两台电机怎样配合才能让脚底只向一个方向转？可以在 [并联踝实验台](/lab/ankle/) 观察教学机构，再对照 [正逆运动学推导](/posts/parallel-ankle-kinematics/#先统一坐标顺序和单位)。实验台上的模型与这四款机器人的实际尺寸和零位有区别。

### 如何核对规格表

先看原始调研记录。P、R、Y 分别表示俯仰、横滚、偏航。G1 腰部沿用资料里的 X、Y、Z 轴标法。单侧关节角的正负依赖坐标系和零位定义，表中范围只用于对照，不能直接复制成另一台机器人的限位。

|机器人|G1|PM01|T1|X2|
|---|---|---|---|---|
|关节数（原记录，不含灵巧手）|23～25（腰部可选1～3）|24|23|25/29/30|
|头部关节数|0|1|2|0/1|
|腰部关节数|1～3|1|1|3|
|单腿关节数|6|6|6|6/7|
|单手臂关节数|5|5|4|5|
|腰部范围|Z±155°、X±45°、Y±30°|-230°～90°|Y±58°|P±18°、Y-196.5° ～ +136.5°、R±28°|
|髋部范围|P±154°、R-30～+170°、Y±158°|R-29°～+134°、P-180°～+140°、Y-90°～+230°|P±118°、R-21°～88°、Y±58°|P±146.5°、R-166.5°～+13.5°、Y-96.5°～196.5°|
|膝部范围|0～165°|-30°～+137°|0°～123°|0°～121.5°|
|踝部范围|P-50°～30°、R±15°|P-39°～41.5°、R±15°|P-50°～20°、R±25°|P-46°～26°、R±15°|
|外形尺寸（mm，高度在前）|1320 × 450 × 200|1400 × 535.55 × 252.66|1180 × 470 × 230|1310 × 460 × 210|
|大致重量（kg）|35|42|30|35|
|并联踝|是|是|是|否|

**用总数反查分项。** 按表中 T1 的构型，两条腿占 12 个自由度，两臂占 8 个，再加头部 2 个和腰部 1 个，得到 23。把同一算法套到 X2 的旧记录上，有些组合不能相加得到总数。这提示我们，当时的资料混有不同版本或统计口径，不能把同一列中每个最大值拼成一台机器。

| 型号 | 回看产品资料时要注意的口径 |
| --- | --- |
| [G1 与 G1 EDU](https://www.unitree.com/cn/g1) | G1 基础款列 23 路。EDU 可增配腰部、手腕和手部关节，整机宣传的上限不能直接当作基础款的控制维数。 |
| [PM01 教育版](https://www.engineai.com.cn/open/docs/pm01/pm01/01?entry=home) | 文档列出 24 个自由度和约 43 kg 的带电重量。原表的约 42 kg 没有注明是否含电池，称重条件应单独记录。 |
| [T1（23 自由度模型）](https://github.com/BoosterRobotics/booster_assets/blob/main/robots/T1/T1_23dof.xml) | 先按具体配置核对 23 路版本。选配手臂或手部模组后，重新检查模型和状态数组。 |
| [X2 焕新版](https://www.agibot.com.cn/products/X2) | 青春焕新版与旗舰焕新版分别为 30、31 个本体自由度。单臂均为 7、腰部 3、单腿 6，头部的 1 或 2 解释了总数之差。末端灵巧手另计。 |

原表中整机约重 30～42 kg。早期把 40 kg 作为目标的想法不能当成四款产品的共同上限。做结构设计时应先冻结关节名称、顺序、方向和可控范围。模型、SDK 和策略都从这份清单核对，脚底接触形状再单独检查。

---

## 硬件上的共同点

下面保留当时记录的计算平台、感知设备、电池和电机。选配件与推测值已标出。对比这张表时，先圈出实际交付清单中的项目。

|机器人|G1|PM01|T1|X2|
|---|---|---|---|---|
|算力配置|8 核 CPU+NVIDIA Jetson Orin（可选）|4 核 CPU+NVIDIA Jetson Orin NX (16G) 157 TOPS|8 核 CPU（Express-i7、可选）+Jetson AGX Orin 32GB 200 TOPS|（RK3588 × 2）<br>+NVIDIA Jetson Orin NX 157 TOPS（可选）|
|传感器配置|深度相机（头部 RealSense D435i）+3D激光雷达（LIVOX-MID360）|深度相机 × 2（头部和腰部）|深度相机（头部）|RGB相机（交互）+ RGB相机 × 2（前后视）、双目RGB相机（前视）、3D激光雷达（可选）|
|电池容量|48 V 9 Ah|48 V（推测） 10 Ah|48 V 10.5 Ah|48 V（推测） 10.42 Ah|
|电机选型|双编码器旋转电机|双编码器全行星旋转电机|双编码器全行星旋转电机（因克斯）|未知|

**电池。** Ah 表示电荷容量，Wh 才是能量单位。若铭牌标称电压为 48 V，容量为 9 Ah，标称能量约为 48 × 9 = 432 Wh。两列电压仍属推测，所以不能把四台都按 48 V 算续航。即使标称能量相同，站立、行走和上肢操作的平均功率也会不同。

**电机。** 这组样本以旋转关节为主，常见组合是电机、减速机构和编码器。选型时要把峰值扭矩、持续负载、速度范围和安装空间放在一起看。直线执行器是另一条机构路线，脱离具体传动与负载数据，很难仅凭构型判断效率高低。

**感知与计算。** 对步态控制，先列出 IMU 和关节反馈，标明时间戳与更新频率。对环境感知，再看深度相机、双目相机和激光雷达覆盖的视场。计算平台要分清哪一块板运行底层程序，哪一块给开发者部署模型。仅凭 TOPS 数值无法推算一次策略推理耗时。

---

## 软件上的共同点

从 SDK 能查到的，主要是程序和机器人之间的接口。比如应用能订阅关节状态，并不能说明电机驱动器内部用什么总线，也不能据此还原厂商的全部后台实现。

### SDK接口的共同点

原调研涉及 Ubuntu 20.04、22.04，ROS 2 Foxy、Humble，以及 Python 3.8 以上和 C++17 的开发环境。复现场景时，应把操作系统、SDK 版本、ROS 2 发行版和目标板架构写成一组记录，避免把不同平台的依赖混在一起。

先读状态机图。选中「行走」，逆着进入箭头往回看。程序要从哪个模式发起？切换请求被接受后，哪一路状态能证明切换完成？

::: gallery 2 四款机器人的状态机与模式切换
![从开机、待机到运动模式的切换路径](/assets/feishu/small-humanoid-consensus/fig-08.webp)
![关节控制、行走和示教等模式之间的切换条件](/assets/feishu/small-humanoid-consensus/fig-09.webp)
![从阻尼、准备到行走和其他模式的状态转换图](/assets/feishu/small-humanoid-consensus/fig-10.webp)
![控制模式和控制权之间的切换流程](/assets/feishu/small-humanoid-consensus/fig-11.webp)
:::

图中常见的模式有零力矩、阻尼、站立准备、行走或跑步，以及厂商定义的特殊模式。名字相同也不一定允许同样的跳转。调试日志应分开记录请求时刻、返回结果和实际状态变化。

#### 把接口和实现分开记

原始记录里有些列只查到了 ROS 2 接口，还有些列能查到具体的 DDS 实现。表中「支持」表示当时文档提到了相应功能，「未知」表示没有确认。

|通讯方案支持|G1|PM01|T1|X2|
|---|---|---|---|---|
|DDS 实现|Cyclone DDS|仅确认 ROS 2 接口|Fast DDS|支持，具体实现待核对|
|请求与应答|基于 DDS 的 RPC|ROS 2 服务接口|基于 DDS 的 RPC|支持|
|ROS 2 接口|支持|支持|支持|支持|
|自动类型发现|是|否|否|未知|
|关节通讯频率|500 Hz|500 Hz|500 Hz|未知|
|备注|![Unitree Explore App 与机载程序的通信关系](/assets/feishu/small-humanoid-consensus/fig-12.webp)|无|![客户端与底层服务之间的通信分层](/assets/feishu/small-humanoid-consensus/fig-13.webp)|无|

用 PM01 的话题表举例。读一个接口时，同时抄下话题名、类型、更新频率和行为说明。

![PM01 消息话题的名称、类型、频率和用途](/assets/feishu/small-humanoid-consensus/fig-14.webp)

原记录中，底层关节接口为 500 Hz，高层命令大约为 5～50 Hz。500 Hz 对应 2 ms 一包，50 Hz 对应 20 ms 一次更新。**十个底层周期可能都在使用同一条高层参考。** 要判断数据是不是过期，应分别记录高层生成时间、底层采样时间和实际读取时间。可以动手试试 [不同采样频率的时间轴](/posts/humanoid-0-to-1-toolchain/#提前验证)。

### 客户端的共同点

把通信链路分三段画，能避免把「有客户端」「支持 ROS 2」「内部用 DDS」混成同一件事。

| 范围 | 本文能说明什么 | 还需核对什么 |
| --- | --- | --- |
| 客户端与机器人 | 图形界面可查看状态或切换模式，部分机型支持手机连接、图形化编程或 AP 直连 | 实际开放的控制权限、支持的客户端版本 |
| 机载进程之间 | 自研小机器人的动态配置使用 Unix 域套接字（UDS），可做任务暂停、恢复等操作 | 其他产品是否使用共享内存、环形缓冲区、[LCM](https://lcm-proj.github.io/lcm/) 或 [ZeroMQ](https://github.com/zeromq/libzmq)，要看实现证据 |
| 远程服务与媒体 | 可以分别评估 [gRPC](https://grpc.io/docs/what-is-grpc/introduction/) 的结构化调用和 [WebRTC](https://webrtc.org/getting-started/peer-connections) 的实时通信 | 信令、媒体和业务消息各走什么通路，如何处理断开与重连 |

例如，WebRTC 信令可以由应用用 JSON 实现，连接建立时还可能涉及 ICE、STUN 或 TURN。gRPC 常用 Protocol Buffers 描述服务接口。这里列的是可选技术，不能由客户端截图反推四家厂商都采用了其中某一种。

### 行走/跳舞控制算法的共同点

模仿学习（IL）的论文与实现可以从 [Awesome Humanoid Robot Learning](https://github.com/YanjieZe/awesome-humanoid-robot-learning) 查起。阅读训练仓库时，先找目标机型、关节列表、观测量和奖励函数，再判断哪些部分能拿来做对照。

| 公开代码 | 可以拿来核对的问题 |
| --- | --- |
| 宇树 [unitree_rl_gym](https://github.com/unitreerobotics/unitree_rl_gym) 与 [unitree_rl_lab](https://github.com/unitreerobotics/unitree_rl_lab) | 前者沿用 Isaac Gym 与 [legged_gym](https://github.com/leggedrobotics/legged_gym) 路线，后者使用 Isaac Lab。换训练框架后，观测顺序和控制周期是否相同？ |
| 众擎 [engineai_rl_lab](https://github.com/engineai-robotics/engineai_rl_lab/blob/main/README_EN.md) | 原调研记录的是 `engineai_rl_workspace`。查看新仓库时先选 PM01 配置，避免把其他机型的动作维数搬过来。 |
| 加速进化 [booster_gym](https://github.com/BoosterRobotics/booster_gym) | 从训练环境追到部署程序，核对每个动作索引对应的关节，以及输出经过了哪些缩放。 |
| 智元 [agibot_x1_train](https://github.com/AgibotTech/agibot_x1_train) | 这是 X1 的训练参考，不能直接当作 X2 的出厂策略。 |

原调研中见过只控制下半身 12 个自由度的基础行走任务。若训练配置只输出 12 维，而一帧状态有 23 路关节反馈，先确认策略驱动的是哪 12 路，其他关节由谁控制。动作维数和硬件关节数可以不同。

#### 同一段演示，可能对应不同训练目标

- **速度跟踪与风格化行走。** 给定线速度、角速度命令，先看速度跟踪误差，再看落脚和摆臂是否接近参考动作。可以参考 [AMP_for_hardware](https://github.com/Alescontrela/AMP_for_hardware) 的思路。
- **全身动作跟踪。** 跳舞或遥操作可以把整段参考姿态作为输入，再检查躯干、手和脚的跟踪偏差。可对照 [BeyondMimic](https://github.com/HybridRobotics/whole_body_tracking) 和 [机器人跳舞技术路线概述](https://zhuanlan.zhihu.com/p/1973155848332280065)。

这两条只是解释演示效果的候选路线。公开仓库能帮助复现某项任务，仅凭视频无法确认出厂策略的训练算法、训练数据和模型版本。

#### 参考动作从哪里来

1. **动作捕捉数据。** [AMASS](https://amass.is.tue.mpg.de/) 汇集了多套人体动捕数据。[OMOMO](https://lijiaman.github.io/projects/omomo/) 关注人与物体的交互，[LAFAN1](https://github.com/ubisoft/ubisoft-laforge-animation-dataset) 可用于动作过渡研究。先核对许可、骨架、采样率和坐标定义。
2. **普通视频。** 可以先用 [GVHMR](https://github.com/zju3dv/GVHMR) 恢复人体运动，再用 [GMR](https://github.com/YanjieZe/GMR) 把动作重定向到目标机器人。先挑一段站立和一次迈步回放，检查脚底是否滑动、左右方向有没有颠倒、膝踝是否超出模型范围。
3. **遥操作录制。** 用 VR 手柄、外骨骼、力反馈机械臂等输入动作，分别记录操作指令、关节位置与速度、基座状态估计、末端轨迹以及可获得的力和力矩数据。保留每路时间戳，才能把「操作者想做什么」和「机器人最后做到了什么」对齐。

处理好这些差异后，才适合比较行为克隆、强化学习预训练或微调、扩散策略及多技能组合等方案。动作文件能被读取，只完成了最前面的一步。

---

选定关节和传感器之后，下一步是把这些信息写进模型和接口。可以接着看 [小型人形机器人 0→1](/posts/humanoid-0-to-1-toolchain/)，对照 URDF、通信 SDK 和仿真器中的同一组关节。

<div hidden data-study>
<!-- 前置：不需要编程。先区分自由度、关节类型和传感器在系统中的用途。 -->
<!-- 路线：ros-intro / humanoid-0-to-1-toolchain / joysonrobot_comm / IMU 采样时序 -->
<!-- 摘要@市面上常见的人形机器人产品：先核对 G1、PM01、T1 和 X2 的版本与重量口径，再比较参数。 -->
<!-- 摘要@结构上的共同点：沿髋、膝、踝到脚底的承重路径，观察关节与传动的取舍。 -->
<!-- 摘要@硬件上的共同点：把传感器、计算平台、电池和电机放在同一套系统里看。 -->
<!-- 摘要@软件上的共同点：SDK 能说明哪些数据可读取、哪些指令能下发，控制效果仍需单独验证。 -->
</div>
