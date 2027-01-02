---
title: 用三条消息看懂 ROS 2 通信的频率和延迟
slug: ros2-latency-benchmark
date: 2026-12-13
updated: 2027-01-02
tags: [ROS 2, DDS, 中间件, 实时性]
summary: 把发送和接收时刻排成三行，分清消息频率和延迟。再从 100 条记录里找出最慢的一包，看看 P99 为什么会漏掉它。
cover: assets/uploads/x6ryxz-x6ryxz-62aca69edd.webp
thumbPos: "0% 50%"
featured: false
draft: false
archived: false
---

假设订阅回调每隔 10 毫秒运行一次，每次都能读到一条关节消息。在终端里看 `ros2 topic hz`，接收频率也稳定在 100 Hz。能据此说控制器拿到的是最近 10 毫秒的关节角吗？

先看三条假设的记录。左边是发布前记下的时刻，右边是订阅回调真正开始运行的时刻。两边用同一台电脑的单调时钟，起点也选在同一个地方。

| 消息序号 | 发送 | 回调开始 |
|---|---:|---:|
| 100 | 0 ms | 80 ms |
| 101 | 10 ms | 90 ms |
| 102 | 20 ms | 100 ms |

沿着最后一列往下减，$90-80=10$，$100-90=10$，接收频率确实是 100 Hz。换个方向，沿着序号 101 那一行从右往左减，$90-10=80$。**回调每 10 毫秒来一次，每次拿到的却都是 80 毫秒前发出的消息。**

下面的程序会把每条消息的两个时刻都记下来。手边没有 ROS 2，也可以先打开[延迟分布实验](#看看最慢的那几包)，看最慢的一条怎么从统计里消失。

<div id="两块表分别在量什么"></div>

## 横着减和竖着减，各量到了什么？

按回调顺序给每条记录编号 $i$。同一条消息的发送和接收时刻分别记作 $s_i$、$r_i$。消息里还带一个单独的发送序号，用来查哪几条没收到。

$$
L_i=r_i-s_i,\qquad T_i=r_i-r_{i-1}
$$

横着减得到延迟 $L_i$。从打下发送时间戳起，消息打包、传输、接收端等候和线程调度都算在里面。竖着减得到回调间隔 $T_i$。如果两条消息积在队列里，线程一醒就接连取走，算出来的间隔可能接近零。

还有两个时间点没写进表里。驱动可能早在发布前就读过编码器，控制器也可能在回调结束之后才取值。要知道控制器手里的角度到底有多旧，得从真正取值的时刻往回减到**传感器采样**的时刻。

[ROS 2 Jazzy 话题统计](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Concepts/Intermediate/About-Topic-Statistics.rst)也将消息年龄和相邻消息的接收周期分开。下面用自定义时间戳做逐包分析，不依赖消息头统计。

## 采一段能重放的记录

准备一台装有 ROS 2 Jazzy、`rclpy` 和 `std_msgs` 的电脑，把下面的代码存成 `probe.py`。两个进程跑在同一台机器上，时间都取自 `time.monotonic_ns()`。

1. 在第一个终端执行 `python probe.py sub > trace.csv`。先让接收端等着，测试期间只记数据。
2. 在另一个终端执行 `python probe.py pub`。等它找到订阅者，就会每隔约 10 毫秒发一条。
3. 发送端结束后，等接收队列排空，再回第一个终端按 Ctrl+C。这时程序才把缓存的各行写入文件。一次记录只启动一个发布者，中途别重启。

```python
import sys, time
import rclpy
from rclpy.executors import ExternalShutdownException
from std_msgs.msg import UInt64MultiArray

role = sys.argv[1]
assert role in ("pub", "sub")
rclpy.init(args=[])
node = rclpy.create_node("probe_" + role)
rows, seq = [], 0
topic = "/latency_probe"

def receive(msg):
    now = time.monotonic_ns()
    number, sent = msg.data
    rows.append((number, sent, now))

def publish():
    global seq
    msg = UInt64MultiArray()
    msg.data = [seq, time.monotonic_ns()]
    pub.publish(msg)
    seq += 1

try:
    if role == "pub":
        pub = node.create_publisher(UInt64MultiArray, topic, 10)
        while not pub.get_subscription_count():
            rclpy.spin_once(node, timeout_sec=0.1)
        timer = node.create_timer(0.01, publish)
        while seq < 1100:
            rclpy.spin_once(node)
        timer.cancel()
        time.sleep(1)
    else:
        sub = node.create_subscription(UInt64MultiArray, topic, receive, 10)
        rclpy.spin(node)
except (KeyboardInterrupt, ExternalShutdownException):
    pass
finally:
    if role == "sub":
        print("seq,ms,sent_ns,received_ns")
        for n, sent, now in rows:
            if n >= 100:
                print(f"{n},{(now - sent) / 1e6:.6f},{sent},{now}")
    node.destroy_node()
    rclpy.try_shutdown()
```

打开 `trace.csv`，先别排序。前 100 个序号是预热，没写进文件。预期留下 100 到 1099 共 1,000 行数据。先看首尾和中间有无缺号、重号。程序最后多等了一秒，仍有必要数一遍。

列名 `sent_ns` 和 `received_ns` 对应开头表里的两列时间。把两者相减再除以一百万，就得到了 `ms` 那列。要算两次回调隔了多久，在原文件顺序下用相邻两行的 `received_ns` 相减。下面的实验只读序号和毫秒数，也能直接粘贴四列原始数据。

如果发布者一直在等，先核对两端的域和发现范围，再运行 `ros2 topic info /latency_probe --verbose` 查看类型与 [QoS 匹配条件](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Concepts/Intermediate/About-Quality-of-Service-Settings.rst)。

换成两台机器，单调时钟的起点就不一定相同。要测单程延迟，需要先对时并记录同步误差和漂移。只能量往返时，就保留往返读数，同时记下另一边花了多久处理请求。

## 看看最慢的那几包

点「运行」。输入框里有 100 条合成数据，序号从 100 到 199。预算先留在 5 ms。最慢的两条是 198 号和 199 号，分别用了 8 ms 和 21 ms。

从小到大排好，P99 取第 99 条，所以是 8 ms。最长的 21 ms 排在第 100 条。删掉最后一行 `199,21`，猜猜 P99 和最大值谁会变。

```js run
demo.root.innerHTML = `
<label style="display:grid">每行填写序号和延迟（毫秒）
<textarea rows="4" maxlength="500000" spellcheck="false" style="width:100%;resize:vertical;font:13px/1.5 monospace"></textarea></label>
<div class="demo-controls"><button>恢复合成数据</button><label>预算（ms）<input type="number" value="5" min="0" step=".1" style="width:6em"></label></div>
<canvas width="640" height="156" role="img" aria-label="按延迟从小到大排列的样本，虚线为预算"></canvas>
<output style="display:block;margin-top:10px"></output>`;
const [box,reset,budget,chart,result]=demo.root.querySelectorAll('textarea,button,input,canvas,output');
function draw(){
  const lines=box.value.trim().split(/\r?\n/);
  const full=/^seq,ms,sent_ns,received_ns$/i.test(lines[0]);
  if(full||/^seq\s*,\s*ms$/i.test(lines[0]))lines.shift();
  const limit=budget.valueAsNumber;
  const ctx=chart.getContext("2d");
  ctx.clearRect(0,0,chart.width,chart.height);
  if(!Number.isFinite(limit)||limit<0||!lines.length)return result.textContent="请检查预算和数据行。";
  const ids=new Set(), rows=[];
  for(const [i,s] of lines.entries()){
    const [key,time,...rest]=s.split(',').map(x=>x.trim());
    if(rest.length!==(full?2:0)||!/^\d+$/.test(key)||!Number.isSafeInteger(+key)||!time||!Number.isFinite(+time)||+time<0)
      return result.textContent='第 '+(i+1)+' 条数据有误，请用 100,0.84 这样的格式。';
    if(ids.has(+key))return result.textContent='序号 '+key+' 重复，请先按发布者和轮次拆分。';
    ids.add(+key);rows.push({n:+key,t:+time});
  }
  const n=rows.length;
  rows.sort((a,b)=>a.n-b.n);
  const gaps=rows[n-1].n-rows[0].n+1-n;
  rows.sort((a,b)=>a.t-b.t);
  const q=p=>rows[Math.ceil(n*p)-1].t.toFixed(3);
  const peak=rows[n-1], range=Math.max(1,peak.t,limit);
  const y=t=>136-118*(t/range);
  ctx.fillStyle='#111e30';ctx.fillRect(0,0,640,156);
  rows.forEach(({t},i)=>{
    ctx.fillStyle=t>limit?'#ffb182':'#84d5ee';
    ctx.fillRect(12+616*i/n,y(t),Math.max(1,616/n),136-y(t));
  });
  ctx.strokeStyle='#fce4bd';ctx.setLineDash([6,6]);
  ctx.beginPath();ctx.moveTo(8,y(limit));ctx.lineTo(632,y(limit));ctx.stroke();
  result.textContent=n+' 条 · 序号区间内缺 '+gaps+' 条 · 超预算 '+rows.filter(r=>r.t>limit).length+' 条\n'+
    ' P50 / P95 / P99 为 '+[.5,.95,.99].map(q).join(' / ')+' ms。峰值 '+peak.t+' ms，序号 '+peak.n+'。';
}
box.oninput=budget.oninput=draw;
reset.onclick=()=>{
  box.value='seq,ms\n'+Array.from({length:100},(_,i)=>(100+i)+','+(i===99?21:i===98?8:(.5+(17*i%55)/100).toFixed(2))).join('\n');
  draw();
};
reset.click();
```

| 输入 | P99 | 最大值 | 超过 5 ms |
|---|---:|---:|---:|
| 原来的 100 条 | 8 ms | 21 ms | 2 条 |
| 删掉最后一条 | 8 ms | 8 ms | 1 条 |

剩下 99 条，按最近秩法把 $99\times0.99$ 向上取整，还是第 99 条。**最慢的一包消失了，P99 却没变。** 对一台必须在 5 毫秒内给出响应的设备，超时次数和最长一次要另外看。

再点「恢复合成数据」，这次只删掉倒数第二条。图下面会显示序号区间内缺 1 条。刚才删掉最后一条时为什么没提示？因为输入区间现在到 198 就结束了。只有对过发送记录，才知道本来还应该有 199。中间缺号也可能来自缓存覆盖或采集程序漏记，得沿着这条消息走过的路径继续查。

## 做一次只改一个条件的对照

| 轮次 | 保持不变 | 只改变这一项 | 先检查什么 |
| --- | --- | --- | --- |
| A | RMW、消息大小、CPU 绑定、100 Hz | 空闲基线 | 核对样本数和预算 |
| B | 同 A | 接收端加入可记录的计算负载 | 峰值是否紧随长回调出现 |
| C | 同 B | 接收深度从 10 改为 1 | 延迟下降时缺样是否增加 |

逐轮保存分布和原始文件，多重复几轮，保留最差的一轮。不要把各轮 P99 的平均值当成合并后的 P99。若 C 看起来更快，同时缺了 30 条，先对照[接收队列实验](/posts/dds-qos-tuning/#小实验消息到了为什么还是旧的)，再决定业务能不能接受旧数据被替换。

<div hidden data-study>
<!-- 前置：会启动 ROS 2 节点，知道发布者和订阅者怎样匹配。可直接用合成数据做实验。 -->
<!-- 路线：ros-intro / dds-qos-tuning / joysonrobot_comm / 延迟分布 -->
<!-- 符号：L=消息发出前到回调入口的耗时；T=相邻回调的间隔；r=回调入口读到的时刻；s=发布前的时间戳；i=按实际回调顺序排列的样本编号 -->
<!-- 摘要@横着减和竖着减，各量到了什么？：固定延迟可以完全藏在稳定的接收周期里，测量时要记录两个时刻。 -->
<!-- 摘要@采一段能重放的记录：用单机双进程采集，略过预热段，结束后再打印，避免逐条输出干扰回调。 -->
<!-- 摘要@看看最慢的那几包：删掉 21 毫秒的最后一包，P99 仍是 8 毫秒。还得看最大值、缺号与超时次数。 -->
<!-- 摘要@做一次只改一个条件的对照：先加计算负载，再缩短队列，分别观察延迟和缺样的变化。 -->
<!-- 讲解@def publish()：13-16=先取接收时间，再解包。两端均用纳秒，最后换成毫秒。；18-23=每发一条就推进序号，让缺口可追溯。；27-33=等待匹配后再启动定时器，按发送次数结束。；36-37=另一个进程只运行订阅回调。；41-45=跳过预热样本，导出延迟与两端时间戳。 -->
<!-- 对比@def publish()：topic, receive, 10⇒topic, receive, 1 -->
</div>
