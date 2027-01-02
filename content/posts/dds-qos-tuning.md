---
title: DDS 队列从 1 条加到 8 条，消息怎么更旧了？
slug: dds-qos-tuning
date: 2026-04-12
updated: 2027-01-02
tags: [DDS, 中间件, 系统工程]
summary: 一条消息在路上只花 40 毫秒，控制器拿到时却可能已经过去 400 毫秒。跟着前三条消息找原因，再选 ROS 2 的 QoS。
cover: assets/uploads/o5g367-o5g367-7c1a3f136a.webp
coverPos: "61% 50%"
featured: true
draft: false
archived: false
---

假设机器人每秒发 20 次关节角，接收它的程序每秒只能处理 8 次。队列只留一条，旧消息很快就被挤掉了。把队列加到 8 条，丢掉的消息少了，程序就能多处理几条吗？

跑完下面的[接收队列实验](#小实验消息到了为什么还是旧的)，两边处理的消息一样多，都是 **64 条**。不过只留一条时，读到的角度平均是约 63 毫秒前的。改成 8 条后，平均已经过去了 **402 毫秒**。

从接收端第一次取到消息的时刻算起，就能看出区别。要在自己的程序上比较，还可以照着后面的[压测记录](#一份能复现的压测记录)留一份数据。

## 小实验，消息到了，为什么还是旧的？

发送端每 50 毫秒采一次样，接收端每 125 毫秒从队首取一次。为了让事情简单一点，每条消息都准时在路上走 40 毫秒，队列满了就挤掉最旧的那条。

| 消息 | 采样时刻 | 到达时刻 | 到 125 ms 时 |
|---|---:|---:|---|
| A | 0 ms | 40 ms | 已到 |
| B | 50 ms | 90 ms | 已到 |
| C | 100 ms | 140 ms | 还在路上 |

接收端在 0 毫秒扑了个空，到 125 毫秒再来取。A 和 B 都已经到达。两条还能不能都留在队列里，就看它的容量了。

- **只能放 1 条。** B 到的时候，A 被挤掉了。取出 B，读到的是 $125-50=75$ 毫秒前的角度。
- **能放 8 条。** A 排在 B 前面，先取 A，读到的是 $125-0=125$ 毫秒前的角度。

从采样到真正用上的这段时间，下面叫它**数据年龄**。两条消息都只传了 40 毫秒，剩下的时间花在了等待上。

点「运行」，再点「开始」，看看第 250 毫秒取到了谁。也可以直接展开「两种容量对照」，读完一整轮 8 秒的结果。这里模拟的是一个应用里的队列，不涉及网络丢包、重传和线程调度。

```js run
demo.root.innerHTML = `
<style>.queue-demo{font:13px/1.5 system-ui}.queue-demo canvas{width:100%;height:auto;background:#0c1624;border-radius:12px}.queue-fields{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0}.queue-fields label{flex:1;min-width:145px;display:grid;gap:4px}.queue-fields input,.queue-fields select{width:100%}.queue-actions{display:flex;gap:7px;flex-wrap:wrap}.queue-stats{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0;font-size:12px}.queue-status{min-height:36px;font-size:12px;margin:6px 0}.queue-pair{font-size:12px;line-height:1.7;font-variant-numeric:tabular-nums}.queue-pair summary{cursor:pointer;font-weight:600;padding-block:6px}.queue-pair table{width:100%;font:inherit;border-collapse:collapse}.queue-pair th,.queue-pair td{padding:4px 2px;text-align:right}.queue-pair th:first-child{text-align:left}.queue-pair thead{border-bottom:1px solid #8997aa66}</style>
<section class="queue-demo" aria-label="消息队列与数据年龄实验">
 <canvas id="queue-canvas" width="640" height="190" role="img" aria-label="消息从发送到队列再到处理端的动画，下方曲线为已处理消息的数据年龄"></canvas>
 <div class="queue-fields"><label>接收队列容量<select id="queue-depth" aria-label="接收队列容量"><option value="1">1 条 · 只留最新</option><option value="8">8 条 · 缓冲更多</option></select></label><label>固定传输时间 <output id="queue-delay-value"></output><input id="queue-delay" aria-label="固定传输时间，毫秒" type="range" min="0" max="250" step="10" value="40"></label></div>
 <div class="queue-actions"><button id="queue-start" type="button">开始</button><button id="queue-pause" type="button" disabled>暂停</button><button id="queue-reset" type="button">重置参数</button></div>
 <div class="queue-stats"><span>已处理 <output id="queue-consumed">0</output></span><span>队列淘汰 <output id="queue-dropped">0</output></span><span>平均数据年龄 <output id="queue-age">—</output></span></div>
 <p id="queue-status" class="queue-status" role="status" aria-live="polite">修改容量或传输时间后重新开始，比较相同 8 秒内的数据。滑块支持方向键与触屏。</p>
 <details class="queue-pair"><summary>两种容量对照 · 同一传输时间，模拟 8 秒</summary>
  <table aria-label="两种容量在 8 秒内的模拟结果">
   <thead><tr><th scope="col">容量</th><th scope="col">处理</th><th scope="col">淘汰</th><th scope="col">待处理</th><th scope="col">平均年龄</th></tr></thead>
   <tbody id="queue-pair"></tbody>
  </table>
  <p id="queue-balance"></p>
 </details>
</section>`;
const queueNode=id=>demo.root.querySelector('#queue-'+id);
const queueCanvas=queueNode('canvas'), queuePaint=queueCanvas.getContext('2d');
function newQueue(){return {steps:0,time:0,pending:0,nextPublish:0,nextConsume:0,created:0,consumed:0,dropped:0,ageTotal:0,lastAge:null,inflight:[],buffer:[],trace:[],mode:'ready'};}
function queueParameters(){return {depth:Number(queueNode('depth').value)===8?8:1,delay:Number(queueNode('delay').value)/1000};}
function stepQueue(s,p){
 if(s.mode!=='running')return;
 s.steps+=1;s.time=s.steps*0.005;
 while(s.nextPublish<=s.time+1e-9){
  const created=s.nextPublish;s.inflight.push({id:++s.created,created,arrival:created+p.delay});s.nextPublish=s.created/20;
 }
 while(s.inflight.length&&s.inflight[0].arrival<=s.time+1e-9){
  const message=s.inflight.shift();
  if(s.buffer.length>=p.depth){s.buffer.shift();s.dropped+=1;}
  s.buffer.push(message);
 }
 while(s.nextConsume<=s.time+1e-9){
  const time=s.nextConsume;s.nextConsume+=1/8;
  if(s.buffer.length&&s.buffer[0].arrival<=time+1e-9){
   const message=s.buffer.shift(),age=Math.max(0,time-message.created);
   s.consumed+=1;s.ageTotal+=age;s.lastAge=age;s.trace.push({t:time,age});
  }
 }
 if(s.steps>=1600)s.mode='done';
}
// 独立运行同一个模型。改变参数才重算，不干扰动画时钟。
function compareQueues(){
 const {delay}=queueParameters();
 const results=[1,8].map(depth=>{
  const state=newQueue();
  state.mode='running';
  while(state.mode==='running')stepQueue(state,{depth,delay});
  return {depth,...state};
 });
 queueNode('pair').innerHTML=results.map(s=>{
  const ms=(s.ageTotal*1000/s.consumed).toFixed(0);
  return '<tr><th scope="row">'+s.depth+' 条</th><td>'+s.consumed+'</td><td>'+s.dropped+'</td><td>'+s.buffer.length+'</td><td>'+ms+' ms</td></tr>';
 }).join('');
 const s=results[0];
 queueNode('balance').textContent='共发送 '+s.created+' 条，另有 '+s.inflight.length+' 条仍在传输。每行的处理、淘汰、待处理加上在途数，正好等于发送数。';
}

let queue=newQueue();
function drawQueue(){
 const g=queuePaint,p=queueParameters(),px=t=>45+t/8*569,py=age=>162-age/0.7*72;
 g.clearRect(0,0,640,190);g.font='11px system-ui';g.fillStyle='#bacada';
 g.fillText('发送 20 Hz',16,18);g.fillText('传输 '+Math.round(p.delay*1000)+' ms',115,18);g.fillText('队列 '+queue.buffer.length+' / '+p.depth,289,18);g.fillText('处理 8 Hz',542,18);
 g.strokeStyle='#354e61';g.lineWidth=2;g.beginPath();g.moveTo(55,42);g.lineTo(570,42);g.stroke();
 g.fillStyle='#6de0c4';g.fillRect(24,30,45,25);g.fillStyle='#cba5ed';g.fillRect(552,30,45,25);
 for(const message of queue.inflight){const progress=p.delay?Math.max(0,Math.min(1,(queue.time-message.created)/p.delay)):1;g.fillStyle='#e5c680';g.beginPath();g.arc(90+progress*166,42,4,0,Math.PI*2);g.fill();}
 for(let i=0;i<p.depth;i++){g.fillStyle=i<queue.buffer.length?'#5cc3ae':'#1c3041';g.fillRect(274+i*28,31,23,22);}
 g.fillStyle='#b6c8da';g.fillText('数据年龄 / ms',14,78);g.fillText('0',43,182);g.fillText('4',325,182);g.fillText('8 s',595,182);
 g.lineWidth=1;for(const age of [0,0.2,0.4,0.6]){g.strokeStyle='#243a4d';g.beginPath();g.moveTo(45,py(age));g.lineTo(614,py(age));g.stroke();g.fillText(String(Math.round(age*1000)),12,py(age)+4);}
 g.strokeStyle='#6de0c4';g.lineWidth=2;g.beginPath();queue.trace.forEach((s,i)=>{i?g.lineTo(px(s.t),py(s.age)):g.moveTo(px(s.t),py(s.age));});g.stroke();
 queueNode('delay-value').textContent=Math.round(p.delay*1000)+' ms';queueNode('consumed').textContent=String(queue.consumed);queueNode('dropped').textContent=String(queue.dropped);
 queueNode('age').textContent=queue.consumed?(queue.ageTotal/queue.consumed*1000).toFixed(0)+' ms':'—';
 queueNode('pause').disabled=queue.mode!=='running';queueNode('start').disabled=queue.mode==='running';queueNode('start').textContent=queue.mode==='paused'?'继续':'开始';
}
const queueLoop=demo.animate(({delta})=>{
 queue.pending+=delta;const p=queueParameters();while(queue.pending+1e-12>=0.005&&queue.mode==='running'){queue.pending-=0.005;stepQueue(queue,p);}drawQueue();
 if(queue.mode==='done'){queueNode('status').textContent='8 秒完成。较大缓存可能保留更多旧消息；容量 1 优先新鲜度，但会淘汰尚未消费的消息。';return false;}
});
function resetQueue(defaults){queueLoop.reset();if(defaults){queueNode('depth').value='1';queueNode('delay').value='40';}queue=newQueue();compareQueues();drawQueue();queueNode('status').textContent='已准备新实验。传输时间只影响到达时刻，处理端仍每 125 ms 取一条。';}
queueNode('start').onclick=()=>{if(queue.mode==='done')resetQueue(false);queue.mode='running';drawQueue();queueNode('status').textContent='观察黄点的传输、接收缓存与下方的数据年龄曲线。';queueLoop.start();};
queueNode('pause').onclick=()=>{if(queue.mode!=='running')return;queueLoop.pause();queue.mode='paused';drawQueue();queueNode('status').textContent='已暂停；再次开始会保留队列，从当前时刻继续。';};
queueNode('reset').onclick=()=>resetQueue(true);queueNode('depth').onchange=queueNode('delay').oninput=()=>resetQueue(false);compareQueues();drawQueue();
```

到 250 毫秒，小队列取到 200 毫秒采的样本，只隔了 50 毫秒。大队列这时才轮到 B，已经隔了 200 毫秒。

等 8 秒跑完，再把所有消息数一遍。0 秒和第 8 秒整都有一次采样，所以一共发了 161 条，最后一条还在路上。

| 容量 | 已处理 | 被新消息挤掉 | 留在队列 | 还在路上 |
|---|---:|---:|---:|---:|
| 1 条 | 64 | 96 | 0 | 1 |
| 8 条 | 64 | 89 | 7 | 1 |

大队列少挤掉的 7 条，正好还在后面排着。若控制器只想知道膝盖现在弯了多少，先把旧角度挨个读完可能反而耽误事。若要把每个角度存下来离线分析，就得想办法提高写入速度，或者允许积压后慢慢补完。

## 先画出消息经过的路径

在 ROS 2 中，DDS 负责很多节点间的数据传递。QoS 是发布者和订阅者各自给出的通信要求，包括保留几条、要不要可靠传输、后来加入的人能不能读到之前的消息。刚才我们只改了一个队列，实际程序里消息可能等好几次。

```text
采样 → 应用发布 → 中间件缓存 → 传输 → 接收缓存 → 执行器调度 → 控制计算
```

比如一条关节消息在 50 ms 采样，90 ms 已经到了，125 ms 回调才读，150 ms 才被控制器使用。看回调，数据年龄是 75 ms。看控制器，已经是 100 ms。要找出那 25 ms，就必须在控制程序真正取值的地方也记一次时间。

| 测量点 | 要回答的问题 | 一起记录的字段 |
|---|---|---|
| 采样到发布 | 驱动或上游处理是否积压 | 采样时间、序号 |
| 发布到接收 | 传输与缓存是否有长尾 | 消息大小、QoS、丢失序号 |
| 接收到回调 | 执行器是否被其他任务阻塞 | 回调起止时间、线程 |
| 采样到控制使用 | 控制器真正拿到多旧的数据 | 数据年龄、拒收原因 |

最好先在同一台机器上用同一个单调时钟记时间。跨设备测试时，两台机器各自的单调时钟起点不同，要先对时，记录还能差多少。可以接着看[用两个 ROS 2 进程测延迟](/posts/ros2-latency-benchmark/)，或在[机器人实验室的延迟关](/lab/#把控制环调稳)看反馈晚到会怎样影响控制。

## 怎样在两个 DDS 实现之间做选择

回到开头，如果接收程序还是每秒处理 8 条，换掉 DDS 也不会让它消化掉每秒 20 条消息。把这一段等待查清楚以后，比较 Fast DDS 和 Cyclone DDS 才好解释。

ROS 2 通过中间件接口（RMW）接入不同的实现。固定硬件、ROS 2 版本、消息内容、频率和 QoS，换一种 RMW 重放同一段数据。选哪个实现，取决于这台机器人最怕哪件事。

| 测试场景 | 两边都要记录 | 如何取舍 |
|---|---|---|
| 同机高频状态 | 控制器取数时的数据年龄、超期率、CPU 占用 | 先剔除超过业务时限的配置，再比较资源开销 |
| 跨机传图 | 固定带宽下的丢帧率、帧龄和内存峰值 | 同时检查图像积压是否拖慢控制消息 |
| 节点重启 | 从重启到重新收到有效样本的耗时 | 按系统允许的恢复时间判断 |

第一轮用共同支持的配置建立基线。第二轮再分别启用共享内存等优化，确认优化确实生效。把两轮结果分开记录，才能看出收益来自哪里。

## QoS 先保证匹配，再讨论取舍

在终端里能列出 `/joint_states`，回调里却一条也没有，先看发布者和订阅者能不能配成一对。

```bash
# 在已经配置 ROS 2 环境的终端里，检查两端实际生效的配置
ros2 topic info /joint_states --verbose
```

先核对消息类型、Domain ID 和节点的发现范围。然后在输出里找 `Reliability`。如果发布者给的是 `BEST_EFFORT`，订阅者却要求 `RELIABLE`，两端就配不上。反过来，发布者愿意可靠传输，订阅者只要求尽力送达，可靠性这一项就通过了。其他条件还得按 [ROS 2 QoS 文档](https://docs.ros.org/en/humble/Concepts/Intermediate/About-Quality-of-Service-Settings.html) 逐项核对。

换成一份只在启动时发一次的关节配置。配置节点先开，五秒后控制器才上线。这五秒里没丢过一包，为什么控制器还是等不到配置？这次要看 `Durability`，也就是发布者是否为晚来的订阅者保留旧消息。

| 发布者的持久性 | 订阅者的持久性 | 晚加入的订阅者能拿到什么 |
| --- | --- | --- |
| VOLATILE | VOLATILE | 匹配后的新样本 |
| VOLATILE | TRANSIENT_LOCAL | 两端不兼容 |
| TRANSIENT_LOCAL | VOLATILE | 能匹配，只收新样本 |
| TRANSIENT_LOCAL | TRANSIENT_LOCAL | 发布者仍保留的历史样本，以及新样本 |

表格假定其他策略兼容。可以先让发布者保持运行，晚开订阅者，再只改订阅者的持久性做一次对照。若发布者已经退出，不能指望 `TRANSIENT_LOCAL` 把旧进程里的快照带回来。详见 [ROS 2 Humble 的持久性兼容表](https://github.com/ros2/ros2_documentation/blob/humble/source/Concepts/Intermediate/About-Quality-of-Service-Settings.rst)。

<div id="不同消息需要不同的交付语义"></div>

## 关节角、配置和动作命令，哪些值得补发？

一条旧关节角可以让给更新的角度。最新配置要留给重启的节点。而一条「开始运动」的旧命令，节点重启后如果再执行一次，就可能做出意料之外的动作。

| 消息 | 可评估的起点 | 应用层仍需处理 |
|---|---|---|
| 周期传感器流 | BEST_EFFORT、较浅 KEEP_LAST、VOLATILE | 时间戳、丢帧统计、数据过期 |
| 周期控制参考 | 按失包容忍度比较 BEST_EFFORT 与 RELIABLE | 序号、有效期、超时降级 |
| 配置快照 | RELIABLE，需要给后来者保留时加 TRANSIENT_LOCAL | 版本号、校验、原子切换 |
| 一次性模式切换 | 带请求编号和结果确认的服务或协议 | 幂等、拒绝原因、超时状态 |
| 高频图像或点云 | 按处理吞吐选择队列和可靠性 | 丢弃策略、缓冲区所有权 |

下面两种配置都只保留最近一条。前一种给周期更新的状态，后一种给晚加入的节点也需要的配置快照。把片段放到已经包含 `rclcpp` 头文件的 C++ 节点里使用。

```cpp
auto sensor_qos = rclcpp::QoS(rclcpp::KeepLast(1))
    .best_effort()
    .durability_volatile();

auto config_qos = rclcpp::QoS(rclcpp::KeepLast(1))
    .reliable()
    .transient_local();
```

即使设置了 `KEEP_LAST(1)`，回调也可能把每条消息都塞进应用自己的队列。那样开头的积压会在下一个队列里重演。再加一个 `DEADLINE` 可以知道更新周期没达到预期，控制器超时后该怎么处理，仍要在应用里规定。

<div id="三种优化别混为一谈"></div>

## 同一张相机图，究竟复制了几次？

假设一张未经压缩的 1920 × 1080 RGB 图像，每像素 3 字节，不算行尾填充。拷贝一次要搬约 6.22 MB，每秒 30 张就是约 187 MB 的图像数据。哪怕传输本身很快，回调里多做一次整图复制，也值得单独计时。

- **发布和订阅在同一进程里。** 先查进程内通信。只有一个订阅者接手图像，和三个订阅者都需要修改图像，对缓冲区的用法就不同。
- **两个进程在同一台机器上。** 共享内存能改变进程之间传图的方式。图像进入和离开这块内存时，仍可能各有一次复制。
- **想让应用直接读写同一份样本。** 看发布端能不能借到缓冲区，读写端能不能共享历史样本，订阅端读完后何时归还。再查回调有没有把图像整块复制到另一个工作队列里。

Fast DDS 的 [Data-sharing 与共享内存传输](https://fast-dds.docs.eprosima.com/en/stable/fastdds/transport/datasharing.html) 和[零拷贝示例](https://fast-dds.docs.eprosima.com/en/stable/fastdds/use_cases/zero_copy/zero_copy.html)分别说明了这些路径的条件。先确认消息类型和实现版本支持，再在同一套进程布局下测前后差别。

## 一份能复现的压测记录

如果要比较两轮数据，我会把每轮的原始记录和当时的运行条件放在一起。

- CPU、系统与内核版本、ROS 2 / RMW / DDS 版本。
- 同进程、同机跨进程或跨机拓扑，以及网卡和链路条件。
- 消息类型、大小、频率、发布者与订阅者数量。
- 暖机时间、采样时长、后台负载与时钟同步方法。
- p50、p95、p99、观测最大值、丢失率、超期率与 CPU 占用。

先拿 5 个假设的延迟值试一下统计程序。上限 1000 微秒，最后一条是 1400 微秒。用 Python 3 就能算。

```python
import math

def summarize_us(samples, deadline_us):
    values = sorted(samples)
    if not values or not math.isfinite(deadline_us) or deadline_us <= 0:
        raise ValueError('需要非空样本和正的截止时间')
    if any(not math.isfinite(v) or v < 0 for v in values):
        raise ValueError('延迟必须是有限的非负值')
    p99 = values[math.ceil(0.99 * len(values)) - 1]
    return {
        'count': len(values),
        'p99_us': p99,
        'max_us': values[-1],
        'late_ratio': sum(v > deadline_us for v in values) / len(values),
    }

print(summarize_us([80, 90, 100, 110, 1400], 1000))
```

把五个数从小到大排序，取 $5\times0.99=4.95$，向上取整到第 5 个。这个数就是 p99，因此 p99 和最大值都是 1400 μs。严格超过 1000 μs 的有 1 个，超期率为 20%。没收到的消息没有延迟样本，要另外按序号统计缺口。正式比较需要更长时间和多轮重复测试。

## 发现与启动也要单独测试

假设运行时每条消息只花 1 毫秒，重启订阅节点后却要等两秒才重新收到关节角。把这两秒混进上万条消息算平均，很容易把问题藏起来。

把日志分开。冷启动记录进程开始、两端匹配、收到第一条有效消息的时间。重启再测一次恢复时间。等正常运行后，再统计每条消息从采样到使用过了多久。

固定网络里还可以测试静态对端。改动组播配置时，要把网卡、参与者端口、防火墙和重启后的表现一起核对。不同 DDS 实现需要的配置会有差异。

## 调整顺序

如果一条也收不到，查发现和 QoS。如果一直有回调，机器人却跟不上，像开头那样挑出一条关节消息，算算它在每个地方等了多久。如果时间主要花在搬运图像上，再查共享内存和复制次数。换过配置以后，用原来那段输入再跑一次。

接下来可以看[控制回路的实时性](/posts/realtime-control-loop/)，也可以对照[中间件项目记录](/projects/joysonrobot_comm/)里状态和命令是怎么分开的。

<div hidden data-study>
<!-- 前置：知道话题、发布者和订阅者怎样配对。看队列实验不需要安装 ROS 2。 -->
<!-- 路线：ros-intro / realtime-control-loop / joysonrobot_comm / 接收队列 -->
<!-- 摘要@小实验消息到了为什么还是旧的：两组都处理 64 条。容量变大后少淘汰的 7 条，还在排队。 -->
<!-- 摘要@怎样在两个 DDS 实现之间做选择：用同一段输入比较控制器取到的数据年龄、图像积压和重启恢复时间。 -->
<!-- 摘要@先画出消息经过的路径：记录采样、排队、传输和回调时刻，找出数据真正在哪一步等得最久。 -->
<!-- 摘要@qos-先保证匹配再讨论取舍：两端的可靠性与持久性要能匹配，否则调大缓存也收不到消息。 -->
<!-- 摘要@关节角、配置和动作命令，哪些值得补发？：关节角更看重新鲜程度，参数要留给后来者，动作命令要防止重复执行。 -->
<!-- 摘要@同一张相机图，究竟复制了几次？：每秒 30 张全高清 RGB 图像，多复制一遍就多搬约 187 MB 数据。 -->
<!-- 摘要@一份能复现的压测记录：同时报告样本数、分位数、最大值和超期比例，保留可复测的负载条件。 -->
<!-- 摘要@发现与启动也要单独测试：区分节点发现、首次收包和稳定运行，单独测量掉线重连。 -->
<!-- 摘要@调整顺序：先确认能通信，再查消息是否过期，最后优化传输和线程调度。 -->
<!-- 讲解@auto sensor_qos：1=最新的一条历史消息足以表示这类传感器的当前值。；2=允许少量消息丢失，避免把补发当成首要目标。；3=晚加入的订阅者从加入后的消息开始接收。；5=配置也只保留最近一条，但后两行改变了它的交付方式。；6=请求可靠传输，并不承诺到达时间。；7=发布端存活时保留历史，匹配的后来订阅者可以读取。 -->
<!-- 对比@auto sensor_qos：.best_effort()⇒.reliable() -->
<!-- 讲解@def summarize_us：1=分位数用到向上取整，输入校验还要排除非有限值。；3=所有时间都用微秒，包括超期阈值。；4=排序后才能按名次取出分位数。；5-6=空数组没有分位数，非正或无穷大的截止时间也不接受。；7-8=逐项排除负延迟、无穷大和非数。；9=按最近秩法向上取整，再减去 1 转成下标。；10-12=样本量和 p99 一起报告，避免把五个点误作大规模压测。；13=最后一个元素就是最大值。；14-15=每个严格超期的样本贡献一次计数，再除以样本量。；17=五次观测里一次超过 1000 微秒，超期比例为 20%。 -->
<!-- 对比@def summarize_us：1400⇒1000 -->
</div>
