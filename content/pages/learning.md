---
title: 学习路线
slug: learning
date: 2026-10-02
summary: 沿着消息、运动和部署三条路线，从课件读到工程实例，再用交互实验检验自己的判断。
cover: assets/uploads/13dz2g-13dz2g-6126e628a2.webp
featured: false
draft: false
archived: false
order: 80
---

<div class="learning-intro"><span class="direction-number">LEARNING PATHS</span><p>选一个手头的问题。先猜结果，再调一次参数，看看曲线是否支持你的判断。阅读进度保存在当前浏览器。</p><a href="/graph/">在知识图谱中探索 ↗</a></div>

<div class="route-controls" data-route-controls role="group" aria-label="选择学习方向" hidden><button type="button" data-route-filter="all" aria-pressed="true">全部</button><button type="button" data-route-filter="middleware" aria-pressed="false">中间件</button><button type="button" data-route-filter="motion" aria-pressed="false">运动控制</button><button type="button" data-route-filter="rl" aria-pressed="false">仿真与部署</button></div>

<section class="learning-path" id="middleware" data-learning-path="middleware">
<header class="path-heading">
<svg class="route-logo" viewBox="0 0 144 48" role="img" aria-label="ROS"><use href="#logo-middleware"/></svg>
<div class="path-tools"><span class="direction-number">01 / ROS 2 &amp; DDS</span><a class="path-demo" href="/?orbit=signal">信号演示</a></div>
<h2>消息到了，还够快吗？</h2>
<p>沿一条传感器消息从采样走到控制计算。画出它在哪些地方排队，标出每一段该记录的时间戳。</p>
</header>
<ol class="path-steps">
<li><a href="/docs/linux-intro/" data-reading-url="/docs/linux-intro/"><span class="path-kind">前置 · 课件</span><h3>初识 Linux</h3><p>建立练习环境，熟悉路径、权限与命令行。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/docs/cpp-build-packages/" data-reading-url="/docs/cpp-build-packages/"><span class="path-kind">工具 · 课件</span><h3>C++ 构建与包管理</h3><p>从空目录配置、编译，再运行一次测试。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/docs/ros-intro/" data-reading-url="/docs/ros-intro/"><span class="path-kind">通信 · 课件</span><h3>ROS 2 通信基础</h3><p>启动发布者和订阅者，确认谁在往哪个话题发消息。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/dds-qos-tuning/" data-reading-url="/posts/dds-qos-tuning/"><span class="path-kind">通信 · 文章与实验</span><h3>DDS 与 QoS</h3><p>把接收队列从 1 条加到 8 条，比较淘汰数和数据年龄。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/ros2-latency-benchmark/" data-reading-url="/posts/ros2-latency-benchmark/"><span class="path-kind">专题 · 文章与实验</span><h3>ROS 2 通信性能分析</h3><p>丢掉最慢的一包，看看 P99 和最大值各变了多少。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/realtime-control-loop/" data-reading-url="/posts/realtime-control-loop/"><span class="path-kind">验证 · 文章与实验</span><h3>控制回路的实时性</h3><p>每轮只有 1 ms，计算用去 730 μs，最晚能何时唤醒？</p><span data-reading-status>未开始</span></a></li>
</ol>
<a class="path-result" href="/projects/joysonrobot_comm/">项目 <strong>看 joysonrobot_comm 怎样接入 ROS 2</strong><span aria-hidden="true">↗</span></a>
</section>

<section class="learning-path" id="motion" data-learning-path="motion">
<header class="path-heading">
<svg class="route-logo" viewBox="0 0 144 48" role="img" aria-label="MuJoCo"><use href="#logo-motion"/></svg>
<div class="path-tools"><span class="direction-number">02 / MOTION CONTROL</span><a class="path-demo" href="/?orbit=motion">轨迹演示</a></div>
<h2>电机转了，脚底怎么动？</h2>
<p>先看两台电机怎样带动脚底，再看机械臂碰到桌面时怎样让一让。想把多个关节放到一起看，可以从<a href="/posts/agibot-g2-whole-body-mpc/">精灵 G2 送横杆</a>读到<a href="/posts/servoid-position-loop-identification/">关节收到指令后多久能跟上</a>。</p>
</header>
<ol class="path-steps">
<li><a href="/docs/ros-tools/" data-reading-url="/docs/ros-tools/"><span class="path-kind">前置 · 课件</span><h3>ROS 2 工具与坐标</h3><p>查话题和坐标变换，确认足端位置相对哪个坐标系。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/parallel-ankle-kinematics/" data-reading-url="/posts/parallel-ankle-kinematics/"><span class="path-kind">模型 · 文章与实验</span><h3>并联踝运动学</h3><p>让两台电机先同向、再反向转动，观察脚底姿态。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/quadruped-mpc-kinematics/" data-reading-url="/posts/quadruped-mpc-kinematics/"><span class="path-kind">规划 · 文章与实验</span><h3>四足运动学与 MPC</h3><p>调大权重，比较惩罚输入和惩罚输入增量时第 60 步的误差。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/mpc-qp-workshop/" data-reading-url="/posts/mpc-qp-workshop/"><span class="path-kind">专题 · 文章与实验</span><h3>MPC 的两步规划</h3><p>第一步最多走 60 厘米，第二步还能照旧走吗？</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/arm-impedance-control/" data-reading-url="/posts/arm-impedance-control/"><span class="path-kind">接触 · 文章与实验</span><h3>阻抗与力位混合控制</h3><p>桌面高了 2 毫米，机械臂和海绵各要让多少？</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/mujoco-dynamics-viewer/" data-reading-url="/posts/mujoco-dynamics-viewer/"><span class="path-kind">专题 · 文章与实验</span><h3>MuJoCo 动力学可视化</h3><p>停在第 1 秒，找出哪股力让滑块慢了下来。</p><span data-reading-status>未开始</span></a></li>
</ol>
<a class="path-result" href="/lab/ankle/">实验 <strong>用 MuJoCo 对比电机通电和断电时的脚底姿态</strong><span aria-hidden="true">↗</span></a>
</section>

<section class="learning-path" id="rl" data-learning-path="rl">
<header class="path-heading">
<svg class="route-logo" viewBox="0 0 144 48" role="img" aria-label="ONNX"><use href="#logo-rl"/></svg>
<div class="path-tools"><span class="direction-number">03 / SIM2REAL</span><a class="path-demo" href="/?orbit=policy">策略演示</a></div>
<h2>仿真跑通了，真机也行吗？</h2>
<p>把仿真里的关节、传感器和更新频率逐项对到真机接口。用同一段状态回放训练端和部署端的输出，找出第一处偏差。</p>
</header>
<ol class="path-steps">
<li><a href="/docs/python-first/" data-reading-url="/docs/python-first/"><span class="path-kind">前置 · 课件</span><h3>从 Python 入手</h3><p>掌握环境、对象、异常和可执行测试。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/docs/ros-sim/" data-reading-url="/docs/ros-sim/"><span class="path-kind">仿真 · 课件</span><h3>仿真步长与控制周期</h3><p>算一算每次控制更新之间，仿真器推进了几步。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/small-humanoid-consensus/" data-reading-url="/posts/small-humanoid-consensus/"><span class="path-kind">硬件 · 文章</span><h3>小型人形机器人的系统约束</h3><p>把关节、算力、传感器与通信接口放在一起看。</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/humanoid-0-to-1-toolchain/" data-reading-url="/posts/humanoid-0-to-1-toolchain/"><span class="path-kind">部署 · 文章与实验</span><h3>从 URDF 到真机工具链</h3><p>状态包每秒发 500 次，为什么两包会用到同一次 IMU 采样？</p><span data-reading-status>未开始</span></a></li>
<li><a href="/posts/sim2real-policy-checklist/" data-reading-url="/posts/sim2real-policy-checklist/"><span class="path-kind">专题 · 文章与实验</span><h3>强化学习策略的离线回放</h3><p>把左右膝的角度对调，再试试两边角度相同的情况。</p><span data-reading-status>未开始</span></a></li>
</ol>
<a class="path-result" href="/lab/#把控制环调稳">实验 <strong>把控制环调稳，再到第 3、4 关加入延迟和噪声</strong><span aria-hidden="true">↗</span></a>
</section>

<div class="learning-outro"><h2>怎样记下一次实验</h2><p>用三句话记下条件、预测和结果。例如，固定质量 1 kg、刚度 18 N/m，把阻尼从 2 调到 8 N·s/m。我预计回弹会减小。实验中最大超调从 46.6% 降到接近零，但第一次到达目标附近也慢了。</p><a class="btn ghost" href="/lab/">打开机器人实验室 ↗</a></div>
