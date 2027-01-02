---
title: 1 kHz 控制循环里，消失的 270 微秒
slug: realtime-control-loop
date: 2025-12-18
updated: 2027-01-02
tags: [实时系统, ROS 2, 运控]
summary: 计算只用 730 微秒，1 毫秒的周期为什么还会超时？拖动时间轴上的两个参数，再用 C++ 记录唤醒、完成和丢样。
cover: assets/bg/void.jpg
featured: false
draft: false
archived: false
---

控制程序每秒跑 1,000 次，一轮有 1,000 微秒。把计算部分单独拎出来计时，跑了 730 微秒。看起来还剩 270 微秒。

要是这一轮线程晚醒了 280 微秒呢？

**280 + 730 = 1,010。** 下一轮已经该开始了，这一轮还差 10 微秒才交得出结果。要找出这 10 微秒是怎么丢的，光在计算函数前后各打一次时间戳就不够了。

<div id="四个时间概念"></div>

## 把一轮控制放在时间轴上

先看一轮赶得上的。把计划开始的时刻记作 0，传感器在这之前 300 微秒已经采好了关节角。为了好算，这里把计算结束当成交付点，暂时还没加上发送和驱动执行的时间。

| 时刻 | 这一轮发生了什么 |
|---|---|
| −300 μs | 编码器采到关节角 |
| 0 μs | 线程原计划在这里开始 |
| 80 μs | 线程真正开始，读入刚才的角度 |
| 810 μs | 计算结束 |
| 1,000 μs | 这一轮的截止时刻 |

从 80 到 810，计算还是用了 730 微秒。算完以后，离截止时刻还剩 190 微秒。这次按时交了。

但用来计算的关节角有多旧？开始读时就已经过去 $80-(-300)=380$ 微秒。算完时，离采样已经过去 **1,110 微秒**。同一轮控制可以准时完成，也可以用着一毫秒以前的数据。

## 算得够快，为什么还会迟到？

点「运行」，保持计算时间为 730 μs。把唤醒延迟拖到 270 μs，再往右一格。斜纹是线程等着运行的时间，实色是计算，虚线就是下一轮开始的时刻。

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

停在 270 μs 时正好赶上，往右一格就晚了 10 μs。把计算时间往左拖也能救回这 10 μs，但如果问题出在等候，就该回头看线程为什么醒得这么晚。

还有一种等候不在图上。[DDS 队列实验](/posts/dds-qos-tuning/)里，消息早就到了，程序却忙着处理前面的旧消息。要查这种延迟，需要把采样、回调和控制取值的时间都留下来。

## 测量不要成为新的抖动来源

想找最慢的那一轮，很容易顺手在循环里加一行打印。偏偏这次写终端可能要等，原来想测的 730 微秒里就多了打印时间。

下面用一个只能装两行的记录器做实验。每轮只往已经分配好的数组里填三个数，等循环结束再输出。复制到 C++17 工程里就能运行，里面三次的时间是手填的示例。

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

运行会得到 `missed=1, dropped=1`。注意这两个 1 算的是不同的事。

| 写入 | 完成时刻 | 截止时刻 | 记录器里留下什么 |
|---|---:|---:|---|
| 第一次 | 800 μs | 1,000 μs | 按时 |
| 第二次 | 2,100 μs | 2,000 μs | 晚了 100 μs |
| 第三次 | 2,700 μs | 3,000 μs | 数组满了，丢掉这一行 |

读源码知道第三次其实没迟到。可若手里只有运行结束后的日志，就只知道丢了一行，没法断定那一轮有没有超时。把 `TraceBuffer<2>` 改成 `TraceBuffer<3>`，再跑一次，变的是 `dropped`。

长时间采集时，可以用固定大小的环形缓冲区。写满后覆盖旧记录还是拒绝新记录，要让读日志的人能分清。如果另一个线程同时读，还需要处理好读写同步。

<div id="从应用热路径开始"></div>

## 哪一段偶尔会多花几百微秒？

把最慢一轮和紧挨着的正常一轮摆在一起，先对照开始和结束时间。

- **开始得晚，计算用时差不多。** 看那一刻谁在占用 CPU。比如关节回调只要几十微秒，和图像处理排在同一个执行线程上，就可能得等一整张图处理完。分开回调组后，还要看它们实际交给了哪个[执行器](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Concepts/Intermediate/About-Executors.rst)，有没有独立的线程可用，退出时能不能正常等线程结束。
- **开始得准时，结束得晚。** 查这一轮有没有分配内存、触发缺页、等锁或者同步读写文件。上面那个数组只省了记录器自己扩容的时间，调用的库和驱动还得逐个量。[ROS 2 实时系统设计说明](https://design.ros2.org/articles/realtime_background.html)里有这些等待的例子。
- **两头都准时，动作却慢半拍。** 顺着消息序号往前找采样时刻，往后找驱动执行时刻。跨设备要先对时，在同一台机器里量间隔尽量用同一单调时钟。仿真时钟一暂停，拿它量真实耗时就会出错。

## 怎样核对调度策略是否生效

假设希望控制线程固定在一个核上。启动以后，先看正在运行的线程究竟允许在哪些核上跑，再看同一个核还有什么任务。只看配置文件，不知道设置调用有没有成功，也看不出网卡中断和驱动线程挤在哪个核。

Linux 上的 `SCHED_FIFO` 线程如果长时间不让出 CPU，低优先级的任务就可能等不到运行机会。控制线程如果又在等这些任务送数据，光提高它自己的优先级未必有帮助。检查设置返回值、权限、相关线程和[实时调度的时间预算](https://docs.kernel.org/scheduler/sched-rt-group.html)，再用同一段输入比较。

如果打算同时用 `chrt` 和 `taskset`，留意两条命令改的是不是同一个进程。分别带着程序名启动两次，会得到两份实例。把启动参数组合到同一次启动里，运行后按实际线程核对调度策略和 CPU 亲和性。

<div id="系统级测试如何分层"></div>

## 空循环准时，接上驱动后呢？

| 这轮多做了什么 | 若这时才开始超时，先看哪里 |
|---|---|
| 只定时唤醒 | 空闲和高负载时，实际开始比计划晚多久 |
| 加入控制计算 | 有没有扩容、缺页或等锁 |
| 接上消息和驱动 | 关节数据在哪儿排队，命令什么时候生效 |
| 持续运行并增加负载 | 温度升高、网络拥塞、节点重启后有何变化 |

`cyclictest` 能帮助观察第一行。后面几行得跑真正的程序。改 CPU 调速、PREEMPT_RT、内存锁定或隔离配置时，把对应的内核和配置版本跟结果一起保存。

<div id="怎样呈现结果才有意义"></div>

## 最慢的唤醒和最慢的计算在同一轮吗？

假设连续测 100 轮。前 98 轮都晚醒 50 μs、计算 730 μs。第 99 轮晚醒 280 μs，计算仍是 730 μs。第 100 轮只晚醒 50 μs，计算却用了 960 μs。

按[最近秩法](/posts/ros2-latency-benchmark/#看看最慢的那几包)，唤醒的 P99 是 50 μs，计算的 P99 是 730 μs。直接加起来才 780 μs。可把每一轮的时间先加起来，最后两轮都用了 1,010 μs，整轮 P99 就是 **1,010 μs**。

所以记录分布时要保留同一轮的时间戳。写清负载、测了多久、多少轮、超时几次，再列出中位数、P95、P99 和这次实际见过的最大值。下一次换了驱动，还能用相同输入重测。

<div id="周期由闭环需求和测量共同决定"></div>

## 改成 500 Hz 就好了吗？

改成 500 Hz，一轮有 2,000 微秒，刚才的 1,010 微秒当然放得下。代价是两次更新之间也多等了 1 毫秒。要不要换，得回到运动本身，看控制带宽、驱动行为和跟踪误差能否接受。

想接着追一条数据，可以从 [DDS 调参与测量](/posts/dds-qos-tuning/)看到关节状态怎么到达控制器，再看[四足 MPC 与 WBC 的接口](/posts/quadruped-mpc-kinematics/)如何使用它。

<div hidden data-study>
<!-- 前置：能读懂微秒和毫秒的换算。复现记录器需要支持 C++17 的编译器。 -->
<!-- 路线：ros-tools / dds-qos-tuning / joysonrobot_comm / 唤醒与截止时间 -->
<!-- 摘要@把一轮控制放在时间轴上：这轮计算提前 190 微秒结束，用的关节角却已经是 1,110 微秒前采的。 -->
<!-- 摘要@算得够快为什么还会迟到：计算耗时 730 微秒，晚醒 270 微秒刚好用完 1 毫秒预算。 -->
<!-- 摘要@测量不要成为新的抖动来源：循环中只写预分配的固定容量记录，结束后再统计超期和丢样。 -->
<!-- 摘要@哪一段偶尔会多花几百微秒？：把最慢一轮和正常一轮放在一起，分清晚醒、计算慢和输入过旧。 -->
<!-- 摘要@怎样核对调度策略是否生效：设置策略后核对线程的实际调度状态和运行位置。 -->
<!-- 摘要@空循环准时，接上驱动后呢？：从调度延迟到整条应用回路逐层测量，保留当时的系统负载。 -->
<!-- 摘要@最慢的唤醒和最慢的计算在同一轮吗？：分开算 P99 相加只得 780 微秒，整轮的 P99 却是 1,010 微秒。 -->
<!-- 摘要@改成 500 Hz 就好了吗？：调整控制频率后，重新验证计算余量与闭环表现。 -->
<!-- 讲解@TraceBuffer：1-4=依次使用固定数组、容量类型、定宽整数和最后的输出流。；6=每次保存起始、完成与截止三个绝对时刻，单位为微秒。；8-9=用模板参数 N 在编译期决定记录容量。；10=一次分配 N 个槽位，采样时不扩容。；11=分别统计写入和丢弃的条数。；12=记录函数承诺不抛异常，但这不等于实时保证。；13=还有空位时先写当前槽位，再递增已用计数。；14-16=没有空位时只加丢样数，不覆盖此前记录。；18-19=容量只有 2，第三次写入将被丢弃。；20=第一轮在 800 微秒完成，比截止时刻早 200 微秒。；21=第二轮到 2100 微秒才完成，比截止时刻晚 100 微秒。；22=第三轮来不及记录，不会计入下面的超期统计。；23-24=采样结束后才开始读取，示例没有并发读写。；25-26=只检查真实写入的槽位，完成时刻等于截止时刻仍算准时。；27-28=本例记录到一次超期和一次丢样。把第二次的完成时刻改到截止线上再比较。 -->
<!-- 对比@TraceBuffer：2100, 2000⇒2000, 2000 -->
</div>
