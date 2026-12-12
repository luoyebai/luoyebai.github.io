---
title: ROS 2 通信性能分析，如何找到最慢的那几包
slug: ros2-latency-benchmark
date: 2026-12-13
tags: [ROS 2, DDS, 中间件, 实时性]
summary: 采一段单机双进程记录，把 CSV 粘进延迟分布图，核对 P99、最慢的一包和缺失序号。
cover: assets/uploads/x6ryxz-x6ryxz-62aca69edd.webp
featured: false
draft: false
archived: false
---

假设订阅回调每隔 10 ms 触发一次，速度曲线也很平滑。把所有消息统一推迟 80 ms，回调间隔仍然是 10 ms。机器人现在看到的，却是八个周期以前的世界。

做一次能区分这两种情况的测量。只有浏览器也可以从[延迟分布实验](#看看最慢的那几包)开始，试着把最后几包从统计里去掉。

## 两块表分别在量什么

按实际回调的先后次序给收到的样本编号 $i$。另给每条消息写入递增的发送序号和发布前的时间 $s_i$，在回调入口读时间 $r_i$。先用一台机器、两个进程和同一个单调时钟，保留每一行原始读数。

$$
L_i=r_i-s_i,\qquad T_i=r_i-r_{i-1}
$$

$L_i$ 覆盖打时间戳后的消息处理、传输、接收队列和执行器调度。它没有覆盖传感器采样到发布之间的开销。$T_i$ 描述回调节奏，短到接近零可能是积压后连续处理了两包。还想知道控制器实际用了多旧的数据，就在控制计算取值的地方再打一次点，并追溯到采样时间。

[ROS 2 Jazzy 话题统计](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Concepts/Intermediate/About-Topic-Statistics.rst)也将消息年龄和相邻消息的接收周期分开。下面用自定义时间戳做逐包分析，不依赖消息头统计。

## 采一段能重放的记录

在有 ROS 2 Jazzy、`rclpy` 和 `std_msgs` 的环境里，把代码保存为 `probe.py`。先在一个终端运行 `python probe.py sub > trace.csv`，再在另一个终端运行 `python probe.py pub`。发送端停止后，等接收端排空，再按 Ctrl+C 让它写出记录。示例缓存一轮数据，测试期间不要重启发布者。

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

这个探针以 100 Hz 为目标，略过前 100 个发送序号，计划分析 100 到 1099 共 1,000 条。CSV 的后两列保留纳秒读数，按文件顺序对最后一列做相邻差就能算回调周期。下方分布图只取前两列。先核对首尾序号、行数、重复和空洞。发送后多等一秒只给队列留出时间，无法证明接收完整。若程序卡在匹配阶段，用 `ros2 topic info /latency_probe --verbose` 检查域、类型和两端的 [QoS 匹配条件](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Concepts/Intermediate/About-Quality-of-Service-Settings.rst)。

跨机运行需要说明校时方法、同步残差与漂移。不同主机的单调时钟起点没有共同含义。若只能量往返，就报告往返时间，并单列响应端耗时。

## 看看最慢的那几包

点「运行」。初始数据是 100 条**合成样本**，最后两条分别为 8 和 21 ms。按最近秩法，P99 取升序第 99 条。删掉最后一行试试，看看样本数和最大值怎样影响你的判断。也可以把上面的 CSV 粘进来，数据留在浏览器里。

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

图按延迟排序，橙色表示超过预算。页面只知道输入区间内缺了多少序号。若序号 1099 根本没到，就要回看发送日志才知道尾部还少一条。同样，**序号空洞只能说明缺样**，单靠接收记录无法在网络、队列覆盖和采集程序之间定责。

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
<!-- 摘要@两块表分别在量什么：固定延迟可以完全藏在稳定的接收周期里，测量时要记录两个时刻。 -->
<!-- 摘要@采一段能重放的记录：用单机双进程采集，略过预热段，结束后再打印，避免逐条输出干扰回调。 -->
<!-- 摘要@看看最慢的那几包：用最近秩法算分位数，同时保留最大值、缺样数和超预算数。 -->
<!-- 摘要@做一次只改一个条件的对照：先加计算负载，再缩短队列，分别观察延迟和缺样的变化。 -->
<!-- 讲解@def publish()：13-16=先取接收时间，再解包。两端均用纳秒，最后换成毫秒。；18-23=每发一条就推进序号，让缺口可追溯。；27-33=等待匹配后再启动定时器，按发送次数结束。；36-37=另一个进程只运行订阅回调。；41-45=跳过预热样本，导出延迟与两端时间戳。 -->
<!-- 对比@def publish()：topic, receive, 10⇒topic, receive, 1 -->
</div>
