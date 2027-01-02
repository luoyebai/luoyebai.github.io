---
title: 小型人形机器人的关节和 SDK 有哪些区别？
slug: small-humanoid-consensus
date: 2026-02-20
updated: 2027-01-02
tags: [人形, 强化学习, 系统工程]
summary: 把 G1、PM01、T1 和 X2 放在一起看。两条腿只用 12 个电机，步态程序算出的 12 个数，该往 23 个关节里的哪几个发？
cover: assets/uploads/gpzko7-gpzko7-996c03172c.webp
featured: false
draft: false
archived: false
---

在做 [小型人形机器人 0→1](/posts/humanoid-0-to-1-toolchain/) 之前，先要定下来一件事，身上这二十多个电机分别装在哪里？

我翻了几款机器人的资料，发现一个挺有意思的地方。宇树 G1 基础款和加速进化 T1 都有 23 个自由度。对着下面的照片看，T1 的头可以左右转、上下点，G1 的头部却没分到这两路。两边总数一样，差的两个关节去哪了？

## 市面上常见的人形机器人产品

依次是 [宇树 G1](https://www.unitree.com/cn/g1)、[众擎 PM01](https://www.engineai.com.cn/product-pm01.html)、[加速进化 T1](https://docs.booster.tech/docs/product-manual/t1/getting-started/overview/) 和 [智元灵犀 X2](https://www.agibot.com.cn/products/X2)。下面两张大表是当时做方案时记下来的。同名机器后来有过改版，我把能查到的版本差异放在表后面，方便对照手上的机器。

![宇树 G1](/assets/feishu/small-humanoid-consensus/fig-01.webp) ![众擎 PM01](/assets/feishu/small-humanoid-consensus/fig-02.webp) ![加速进化 T1](/assets/feishu/small-humanoid-consensus/fig-03.webp) ![智元灵犀 X2](/assets/feishu/small-humanoid-consensus/fig-04.webp)

---

## 结构上的共同点

先把上半身挡住，只看一条腿。拿自己的腿比划一下，大腿可以往前抬、往外张，还能带着膝盖往里转，对应髋部（hip）的三个自由度。膝盖（knee）弯曲、伸直占一个。脚尖往上勾，或者把脚底往一边翻，踝关节（ankle）又占两个。

这样一条腿就是 3 + 1 + 2 = 6 个，两条腿用掉 12 个。23 个里面还剩 11 个，给腰部一个，上半身的其他地方就剩 10 个了。

![髋部、膝部与脚踝连成的双腿机构示意](/assets/feishu/small-humanoid-consensus/fig-05.webp)

![腿部连杆模型与原型机照片的尺寸对照](/assets/feishu/small-humanoid-consensus/fig-06.webp)

再看脚踝。下面 G1 的图上标了 Pitch 和 Roll，分别是勾脚和侧翻的方向。按照调研时的版本，G1、PM01 和 T1 用的是并联踝，X2 的结构不一样。同样是脚底能往两个方向转，把小腿外壳拆开看，电机和脚板之间的连接方式可能完全不同。

![G1 单腿各关节及脚踝 Pitch、Roll 两个转动方向](/assets/feishu/small-humanoid-consensus/fig-07.webp)

可以打开 [并联踝实验台](/lab/ankle/)，只改 Pitch，看看两根连杆会怎么动。为什么只想勾一下脚，两台电机都得转？这个问题我在 [并联踝正逆运动学](/posts/parallel-ankle-kinematics/#先统一坐标顺序和单位) 里单独算了一遍。实验台用来观察传动关系，尺寸和零位要看各自的机型。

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

回到开头那 10 个名额。把表里这两列的手臂和头部加一遍就清楚了。

- **G1 基础款**每条手臂 5 个，两条手臂刚好用完 10 个。
- **T1 这款配置**每条手臂 4 个，左右一共 8 个，多出来的两个放在头上。

这也是我后来对照表格时发现 X2 那一列有问题的原因。按旧表的上限去加，单腿 7、单臂 5、腰 3、头 1，总共是 28，和记录里的 29、30 都对不上。几份资料里有不同的版本，这一列保留原记录，实际选型要回到对应版本的图纸。

| 型号 | 回看产品资料时要注意的口径 |
| --- | --- |
| [G1 与 G1 EDU](https://www.unitree.com/cn/g1) | G1 基础款列 23 路。EDU 可增配腰部、手腕和手部关节，整机宣传的上限不能直接当作基础款的控制维数。 |
| [PM01 教育版](https://engineai.com.cn/open/docs/pm01/pm01/01?product=pm01) | 文档列出 24 个自由度和约 43 kg 的带电重量。原表的约 42 kg 没有注明是否含电池，称重条件应单独记录。 |
| [T1（23 自由度模型）](https://github.com/BoosterRobotics/booster_assets/blob/main/robots/T1/T1_23dof.xml) | 先按具体配置核对 23 路版本。选配手臂或手部模组后，重新检查模型和状态数组。 |
| [X2 焕新版](https://www.agibot.com.cn/products/X2) | 青春焕新版与旗舰焕新版分别为 30、31 个本体自由度。单臂均为 7、腰部 3、单腿 6，头部的 1 或 2 解释了总数之差。末端灵巧手另计。 |

当时想把小机器人做到 40 kg 以内。再看这四列，轻的约 30 kg，重的带电已经到 43 kg。把电池、末端、计算板都算进去再称重，才知道留给结构件的重量还有多少。

---

## 硬件上的共同点

关节定了，接下来选电机，算电池能撑多久，还得给计算板和相机留位置。表里带「可选」的要看具体采购配置，有两处电池电压当时没查到，先标成推测。

|机器人|G1|PM01|T1|X2|
|---|---|---|---|---|
|算力配置|8 核 CPU+NVIDIA Jetson Orin（可选）|4 核 CPU+NVIDIA Jetson Orin NX (16G) 157 TOPS|8 核 CPU（Express-i7、可选）+Jetson AGX Orin 32GB 200 TOPS|（RK3588 × 2）<br>+NVIDIA Jetson Orin NX 157 TOPS（可选）|
|传感器配置|深度相机（头部 RealSense D435i）+3D激光雷达（LIVOX-MID360）|深度相机 × 2（头部和腰部）|深度相机（头部）|RGB相机（交互）+ RGB相机 × 2（前后视）、双目RGB相机（前视）、3D激光雷达（可选）|
|电池容量|48 V 9 Ah|48 V（推测） 10 Ah|48 V 10.5 Ah|48 V（推测） 10.42 Ah|
|电机选型|双编码器旋转电机|双编码器全行星旋转电机|双编码器全行星旋转电机（因克斯）|未知|

**一块电池够走多久？** 拿第一列算，标称 48 V、9 Ah，乘起来是 432 Wh。假设整机平均消耗 216 W，把标称能量全部用完，理论上能用 2 小时。平均功率换成 432 W，就只剩 1 小时。这是举例算量级，做续航测试还要分开量站着、走路和搬东西时的功率。表里 PM01、X2 的电压没确认，就先不拿来算了。

**膝盖弯着不动，电机够用吗？** 站直时膝关节离地面反力的作用线近一些。保持半蹲，同样撑着这几十公斤，力臂变长，膝盖需要的力矩也会变大。选电机时，除了迈步那一下要多大的峰值力矩，还得看半蹲能持续输出多久、减速机构占多大空间。要换成直线执行器，还得按安装点重新算力臂和行程。

**板子留给谁用？** 如果先把步态跑起来，我会先找 IMU 和关节反馈从哪儿读、多久更新一次，策略能部署在哪块板子上。要做避障，再看相机装在头部还是腰部，靠近脚边时能不能看见障碍物。即使两块板子都标着 157 TOPS，跑一次自己的模型要几毫秒，还是得上板计时。

---

## 软件上的共同点

假设现在手上已经有一份走路的程序，每次算出 12 个动作，左腿 6 个在前，右腿 6 个在后。接进 T1 的仿真里，数组里的第一个数应该填到哪儿？

打开加速进化的 [T1_23dof.xml](https://github.com/BoosterRobotics/booster_assets/blob/main/robots/T1/T1_23dof.xml)，搜 `<actuator>`。只数这一段的执行器，从 0 开始，顺序是这样的。

| 模型里的下标 | 部位 | 顺着文件往下找 |
| --- | --- | --- |
| 0～1 | 头部 | 第一项是 `aahead_yaw_joint` |
| 2～9 | 左右手臂 | 左臂的 4 项在前，右臂的 4 项在后 |
| 10 | 腰 | `waist_yaw_joint` |
| 11～16 | 左腿 | 左髋俯仰、横滚、偏航，左膝，左踝俯仰、横滚 |
| 17～22 | 右腿 | 从 `right_hip_pitch_joint` 到 `right_ankle_roll_joint` |

如果第一个动作是左髋俯仰，按这份模型的顺序就对应下标 **11**。再往下数，左膝 `left_knee_pitch_joint` 在 **14**。把前 12 项顺手填满，头和两条胳膊倒是都填到了，右腿一个都没填着。

这里数的是 MuJoCo 的执行器。关节位置数组、真机 SDK 里的电机编号、训练时动作的排列，各自都可能有自己的顺序。实际写转换程序时，我会用同一个关节名把这几张表对起来，再检查正方向、零位和单位。

### SDK接口的共同点

当时接触到的开发环境有 Ubuntu 20.04、22.04，ROS 2 Foxy、Humble，Python 3.8 以上和 C++17。拿到开发包，先确认它对应的系统、ROS 2 版本以及编译目标是电脑还是机载板。

知道往哪一路发指令，还差一步，机器人现在归谁控制？看下面第三张图。关节控制、手柄行走、上层程序给速度，分别画在不同的框里。假如当前是手柄在控制，程序开始发速度，哪根箭头能让它接过去？

::: gallery 2 四款机器人的状态机与模式切换
![从开机、待机到运动模式的切换路径](/assets/feishu/small-humanoid-consensus/fig-08.webp)
![关节控制、行走和示教等模式之间的切换条件](/assets/feishu/small-humanoid-consensus/fig-09.webp)
![从阻尼、准备到行走和其他模式的状态转换图](/assets/feishu/small-humanoid-consensus/fig-10.webp)
![控制模式和控制权之间的切换流程](/assets/feishu/small-humanoid-consensus/fig-11.webp)
:::

第三张图右下角特意标了 `Message Timeout`。排查一次「刚才能走，过一会儿又停了」，我会把切换请求、返回值、当前模式和最后一包速度指令按时间排在一起。这样能看清是压根没切进去，还是切进去后指令断了。零力矩、阻尼、站立、行走这些名字在几张图里很相似，箭头却不能照搬。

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

再看 PM01 这张截图。找一下 `/hardware/joint_state` 和最下面的 `/motion/body_vel_cmd`，一个往外报告关节状态，一个往里给机身速度。

![PM01 消息话题的名称、类型、频率和用途](/assets/feishu/small-humanoid-consensus/fig-14.webp)

图上的关节状态标了 ≥500 Hz，机身速度指令标了 ≥5 Hz。假设按这两个数匀速收发，关节状态每 2 ms 来一包，速度指令每 200 ms 来一次。也就是说，两次速度指令之间，能收到 **100 包**关节状态。如果把上层改到 50 Hz，中间就只隔 10 包了。

所以日志里连续读了十次相同的前进速度，程序就卡住了吗？先看指令是什么时候生成的、关节状态是哪一帧、底层又是什么时候读的。这个可以在 [0→1 里的采样时间轴](/posts/humanoid-0-to-1-toolchain/#提前验证) 上改改频率试一下。

### 客户端的共同点

手机上按了一次「暂停」，请求先到哪儿，机载程序之间又怎么通知？我把自己用过的接口和可选做法放在下面。能在手机上看到图传，还看不出电机驱动器内部走的是什么总线。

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

上面举的 12 维例子就来自只控制下半身的行走任务。看训练配置时顺手再搜一下默认关节角。策略没输出手臂动作，演示里的胳膊却能保持一个姿势，这几路目标角是谁给的？从部署程序往回找，往往比只看网络的输出维数更直接。

#### 同一段演示，可能对应不同训练目标

- **速度跟踪与风格化行走。** 给定线速度、角速度命令，先看速度跟踪误差，再看落脚和摆臂是否接近参考动作。可以参考 [AMP_for_hardware](https://github.com/Alescontrela/AMP_for_hardware) 的思路。
- **全身动作跟踪。** 跳舞或遥操作可以把整段参考姿态作为输入，再检查躯干、手和脚的跟踪偏差。可对照 [BeyondMimic](https://github.com/HybridRobotics/whole_body_tracking) 和 [机器人跳舞技术路线概述](https://zhuanlan.zhihu.com/p/1973155848332280065)。

这两条只是解释演示效果的候选路线。公开仓库能帮助复现某项任务，仅凭视频无法确认出厂策略的训练算法、训练数据和模型版本。

#### 参考动作从哪里来

1. **动作捕捉数据。** [AMASS](https://amass.is.tue.mpg.de/) 汇集了多套人体动捕数据。[OMOMO](https://lijiaman.github.io/projects/omomo/) 关注人与物体的交互，[LAFAN1](https://github.com/ubisoft/ubisoft-laforge-animation-dataset) 可用于动作过渡研究。先核对许可、骨架、采样率和坐标定义。
2. **普通视频。** 可以先用 [GVHMR](https://github.com/zju3dv/GVHMR) 恢复人体运动，再用 [GMR](https://github.com/YanjieZe/GMR) 把动作重定向到目标机器人。先挑一段站立和一次迈步回放，检查脚底是否滑动、左右方向有没有颠倒、膝踝是否超出模型范围。
3. **遥操作录制。** 用 VR 手柄、外骨骼、力反馈机械臂等输入动作，分别记录操作指令、关节位置与速度、基座状态估计、末端轨迹以及可获得的力和力矩数据。保留每路时间戳，才能把「操作者想做什么」和「机器人最后做到了什么」对齐。

拿一段抬左脚的动作试一遍就很直观。把视频停在左脚刚离地的那一帧，右脚还贴着地吗？左膝在弯还是在往反方向伸？回到前面那份 T1 模型，看下标 14 对应的关节，再把参考角和仿真角画到一起。动作映射有问题时，换成行为克隆、强化学习微调或扩散策略，也还是会把这一帧教错。

---

[小型人形机器人 0→1](/posts/humanoid-0-to-1-toolchain/) 接着讲我们自己的小机器人，从导出 URDF、定义 SDK，一直到把仿真切到真机。

<div hidden data-study>
<!-- 前置：不需要编程。先区分自由度、关节类型和传感器在系统中的用途。 -->
<!-- 路线：ros-intro / humanoid-0-to-1-toolchain / joysonrobot_comm / IMU 采样时序 -->
<!-- 摘要@市面上常见的人形机器人产品：先核对 G1、PM01、T1 和 X2 的版本与重量口径，再比较参数。 -->
<!-- 摘要@结构上的共同点：沿髋、膝、踝到脚底的承重路径，观察关节与传动的取舍。 -->
<!-- 摘要@硬件上的共同点：把传感器、计算平台、电池和电机放在同一套系统里看。 -->
<!-- 摘要@软件上的共同点：SDK 能说明哪些数据可读取、哪些指令能下发，控制效果仍需单独验证。 -->
</div>
