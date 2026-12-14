---
title: 运控回路的实时性：1 kHz 到底能不能跑满
slug: realtime-control-loop
date: 2025-12-18
updated: 2026-12-13
tags: [实时系统, ROS 2, 运控]
summary: 计算只用 730 微秒，1 毫秒的周期为什么还会超时？拖动时间轴上的两个参数，再用 C++ 记录唤醒、完成和丢样。
cover: assets/bg/void.jpg
featured: false
draft: false
archived: false
---

“控制器运行在 1 kHz”说明目标周期是 1 ms，却没有说明输入多旧、计算何时结束、驱动何时执行。讨论实时性时，需要把这些时间分开。

## 四个时间概念

| 指标 | 定义 | 作用 |
|---|---|---|
| 唤醒抖动 | 实际开始减去计划开始 | 定位调度与定时问题 |
| 执行时间 | 本次计算结束减去开始 | 评估计算预算 |
| 数据年龄 | 使用时刻减去采样时刻 | 判断反馈是否新鲜 |
| 截止时间违约 | 结束时刻晚于本周期 deadline | 判断按时完成的比例 |

同一时钟域内使用单调时钟测间隔。跨设备测数据年龄要说明同步精度；ROS 时间发生暂停或跳变时，也不能直接拿它替代所有实时计时。

## 算得够快，为什么还会迟到？

假设这一轮计划在 **0 μs** 开始，必须在 **1000 μs** 之前或恰好在该时刻交出结果。线程晚了 80 μs 才开始，计算用去 730 μs。结束时刻就是 810 μs，余量为 190 μs。若输入是在计划唤醒前 300 μs 采集的，开始计算时数据已经有 380 μs 的历史，等结果算出来更是过去了 1110 μs。

点 **运行**，保持计算耗时不变，把唤醒延迟拖到 270 μs，再往右一格。图中虚线是截止时刻，斜纹是等待，实色是计算。这里把计算结束当作交付点，暂不计发送和驱动耗时。

```js run
// 一个假想的 1 kHz 周期。时间都相对计划唤醒时刻，单位为 μs。
const root = demo.root;
root.innerHTML = `
<style>
  .budget {font:14px/1.6 system-ui}
  .budget label {display:grid;grid-template-columns:1fr auto;gap:4px 8px}
  .budget input {grid-column:1/-1;width:100%;margin:0}
  .budget .row {display:grid;grid-template-columns:repeat(auto-fit,minmax(152px,1fr));gap:10px 22px}
  .budget .track {position:relative;display:flex;background:var(--surface-3);border-radius:6px;height:24px;margin:14px 0 5px}
  .budget .limit {position:absolute;left:66.6667%;top:-7px;bottom:-7px;border-left:2px dashed currentColor}
  .budget .axis {display:flex;justify-content:space-between;position:relative;color:var(--text-2);font-size:12px}
  .budget .axis span {position:absolute;left:66.6667%;transform:translateX(-50%)}
  .budget .late {background:repeating-linear-gradient(-45deg,var(--accent-softer) 0 4px,var(--accent) 4px 6px);border-radius:6px 0 0 6px}
  .budget .work {background:var(--accent-2);border-radius:0 6px 6px 0}
  .budget p {margin:14px 0 0}
</style>
<section class="budget" aria-label="截止时间实验">
  <div class="row">
    <label>唤醒延迟 · 斜纹 <output for="late"></output>
      <input id="late" type="range" min="0" max="500" step="10" value="80"></label>
    <label>计算耗时 · 实色 <output for="work"></output>
      <input id="work" type="range" min="100" max="1000" step="10" value="730"></label>
  </div>
  <div class="track" aria-hidden="true"><span class="late"></span><span class="work"></span><span class="limit"></span></div>
  <div class="axis" aria-hidden="true">0<span>截止 1 ms</span><b>1.5 ms</b></div>
  <p role="status"></p>
</section>`;
function update() {
  let finish = 0;
  for (const input of root.querySelectorAll('input')) {
    const us = input.valueAsNumber;
    input.previousElementSibling.value = us + ' μs';
    input.setAttribute('aria-valuetext', us + ' 微秒');
    root.querySelector('.' + input.id).style.width = us / 1500 * 100 + '%';
    finish += us;
  }
  const margin = 1000 - finish;
  root.querySelector('p').textContent = '第 ' + finish + ' μs 完成，' +
    (margin === 0 ? '恰好赶上截止时刻。' :
     margin > 0 ? '还剩 ' + margin + ' μs。' : '超时 ' + (-margin) + ' μs。');
}
root.addEventListener('input', update);
update();
```

即使计算只用掉 73% 的周期，晚醒 280 μs 也会让这轮超时 10 μs。反过来，即便每一轮都准时结束，传感器队列里积压的旧数据仍然会使反馈滞后。可以用 [DDS 队列实验](/posts/dds-qos-tuning/) 单独观察这个问题。

## 测量不要成为新的抖动来源

在控制循环里写文件、打印日志或让 `std::vector` 不断扩容，会改变正在测量的系统。初始化时分配固定容量，运行时只写入，结束后再导出，是最简单的起点。

下面是 **C++17 独立示例**。它演示有界记录，不运行控制器，也不证明操作系统已经满足实时要求。

```cpp
#include <array>
#include <cstddef>
#include <cstdint>
#include <iostream>

struct Timing { std::uint64_t start_us, finish_us, deadline_us; };

template<std::size_t N>
struct TraceBuffer {
    std::array<Timing, N> rows{};
    std::size_t used = 0, dropped = 0;
    void record(Timing row) noexcept {
        if (used < N) rows[used++] = row;
        else ++dropped;
    }
};

int main() {
    TraceBuffer<2> trace;
    trace.record({0, 800, 1000});
    trace.record({1000, 2100, 2000});
    trace.record({2000, 2700, 3000});
    // 仅在采样结束后读取；并发读写需要另外设计同步协议。
    std::size_t missed = 0;
    for (std::size_t i = 0; i < trace.used; ++i)
        missed += trace.rows[i].finish_us > trace.rows[i].deadline_us;
    std::cout << "missed=" << missed << ", dropped=" << trace.dropped << '\n';
}
```

预期输出是 `missed=1, dropped=1`。第二条记录在 2100 μs 完成，晚于 2000 μs 的截止时刻。第三条因为缓冲区已满而丢失。统计只能说明保留的两条里有一次超时，缺失样本的耗时无法从日志中恢复。

长时间运行可使用有界环形缓冲或单生产者队列，但必须明确满缓冲策略和线程间的内存同步。

## 从应用热路径开始

检查动态内存分配、缺页、无界等待和同步 I/O。固定尺寸对象与预分配有帮助，但不能只凭用了 `std::array` 就宣布“零抖动”：库调用、消息传递、锁和驱动仍需要测量。ROS 的实时编程资料也强调避免缺页、动态分配及无界阻塞，见 [ROS 2 实时系统设计说明](https://design.ros2.org/articles/realtime_background.html)。

一个快回调如果排在慢回调后面，仍可能晚执行。ROS 2 中可以隔离 callback group 与 executor，但还应检查组是否被自动加入其他执行器，以及线程的启动、退出和 join 生命周期。不要用一个无管理的 detached 线程掩盖退出问题。

## 怎样核对调度策略是否生效

`SCHED_FIFO` 线程持续占用 CPU 时会影响较低优先级任务。设置策略后应检查返回值，并核对权限、实时带宽限制、依赖线程和中断线程的优先级。不存在适合所有设备的“统一优先级 80”。Linux 的 [实时调度文档](https://docs.kernel.org/scheduler/sched-rt-group.html)说明了相关预算机制。

绑核也要看任务之间的数据与中断路径。把全部中断搬走，可能增加跨核通信；把所有相关工作塞到一个核，又可能造成竞争。先明确拓扑，再对照测量。

不要把 `chrt ./controller` 和 `taskset ./controller` 分别执行当成同一进程的两个设置步骤，那会启动两份程序。正式启动配置应在服务或一个明确的启动命令中组合，并在运行后读取实际调度与亲和性确认。

## 系统级测试如何分层

1. 测定时唤醒延迟，记录系统空闲与压力负载两种条件。
2. 加入计算和内存访问，定位是否由应用热路径造成长尾。
3. 加入中间件与驱动，测端到端数据年龄及截止时间违约。
4. 覆盖长时间运行、热状态、网络拥塞和故障恢复。

`cyclictest` 等工具能提供调度延迟的线索，但不能替代完整控制回路测试。CPU 调速、PREEMPT_RT、内存锁定与隔离设置都应逐项评估，并保留版本与配置。

## 怎样呈现结果才有意义

报告样本量、时长、负载、p50/p95/p99、观测最大值与 deadline miss 次数。**各环节的 p99 不能简单相加当作整环 p99**；整环分布应从同一次循环的时间戳计算。

有限测试中的最大值是“已观察最大值”，不是最坏执行时间证明。一次 30 秒测试没有超时，也不能保证未来不会发生。

## 周期由闭环需求和测量共同决定

降低频率可能改善计算余量，但也会改变采样与控制带宽。是否从 1 kHz 改成 500 Hz，需要控制稳定性、驱动行为与任务表现的验证，不能仅凭较低的 p99 决定。

最终应留下三份可重复使用的产物：时间戳定义、固定条件的测试脚本，以及带版本号的结果记录。这样下一次换内核、驱动或中间件时，才能判断变化来自哪里。

继续阅读：[DDS 调参与测量](/posts/dds-qos-tuning/) · [四足 MPC 与 WBC 的接口](/posts/quadruped-mpc-kinematics/)。

<div hidden data-study>
<!-- 前置：能读懂微秒和毫秒的换算。复现记录器需要支持 C++17 的编译器。 -->
<!-- 路线：ros-tools / dds-qos-tuning / joysonrobot_comm / 唤醒与截止时间 -->
<!-- 摘要@四个时间概念：周期、执行时间、数据年龄和截止时间要分别定义，跨设备还要核对时钟。 -->
<!-- 摘要@算得够快为什么还会迟到：计算耗时 730 微秒，晚醒 270 微秒刚好用完 1 毫秒预算。 -->
<!-- 摘要@测量不要成为新的抖动来源：循环中只写预分配的固定容量记录，结束后再统计超期和丢样。 -->
<!-- 摘要@从应用热路径开始：逐项排查分配、缺页、无界等待与同步读写。 -->
<!-- 摘要@怎样核对调度策略是否生效：设置策略后核对线程的实际调度状态和运行位置。 -->
<!-- 摘要@系统级测试如何分层：从调度延迟到整条应用回路逐层测量，保留当时的系统负载。 -->
<!-- 摘要@怎样呈现结果才有意义：延迟分布、最坏观测值和超期次数要和样本量一起读。 -->
<!-- 摘要@周期由闭环需求和测量共同决定：调整控制频率后，重新验证计算余量与闭环表现。 -->
<!-- 讲解@TraceBuffer：1-4=依次使用固定数组、容量类型、定宽整数和最后的输出流。；6=每次保存起始、完成与截止三个绝对时刻，单位为微秒。；8-9=用模板参数 N 在编译期决定记录容量。；10=一次分配 N 个槽位，采样时不扩容。；11=分别统计写入和丢弃的条数。；12=记录函数承诺不抛异常，但这不等于实时保证。；13=还有空位时先写当前槽位，再递增已用计数。；14-16=没有空位时只加丢样数，不覆盖此前记录。；18-19=容量只有 2，第三次写入将被丢弃。；20=第一轮在 800 微秒完成，比截止时刻早 200 微秒。；21=第二轮到 2100 微秒才完成，比截止时刻晚 100 微秒。；22=第三轮来不及记录，不会计入下面的超期统计。；23-24=采样结束后才开始读取，示例没有并发读写。；25-26=只检查真实写入的槽位，完成时刻等于截止时刻仍算准时。；27-28=本例记录到一次超期和一次丢样。把第二次的完成时刻改到截止线上再比较。 -->
<!-- 对比@TraceBuffer：2100, 2000⇒2000, 2000 -->
</div>
