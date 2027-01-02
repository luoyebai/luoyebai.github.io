---
title: 早期四足步态调参笔记（已归档）
slug: legacy-gait-tuning
date: 2023-06-11
updated: 2027-01-02
tags: [四足, 步态, 调参]
summary: 走同样一小步，支撑时间从 55% 改成 45%，哪两段会腾空？拿 400 ms 的小跑周期画四只脚，再看抬脚那一下速度为什么会跳。
cover: assets/uploads/42dyl6-42dyl6-10220f2d81.webp
featured: false
draft: false
archived: true
---

这篇是早期做四足时记的笔记，留在归档里。那会儿先给每只脚画一条轨迹，让四条腿按顺序走起来。现在回头看，有两处光看脚尖画出来的弧线很容易漏掉。四只脚有没有一瞬间全离开地面？脚刚要抬起来，速度又变了多少？

## Trot 的相位关系

拿一个 400 ms 的小跑周期来算。左前腿和右后腿一起动，暂且叫第一组。右前腿和左后腿是第二组，晚半拍，也就是晚 200 ms。

如果第一组在第 0 ms 落地，第 200 ms 抬脚，第二组正好接上。这时一条腿用一半时间支撑身体，另一半时间往前摆，支撑占空比就是 50%。把支撑时间加到 220 ms，另外一组还是在第 200 ms 落地，这 20 ms 里有几只脚在地上？

| 参数 | 改变什么 | 需要一起观察 |
|---|---|---|
| 周期 | 支撑与摆动的时间尺度 | 驱动速度、冲击、跟踪误差 |
| 占空比 | 支撑时间比例 | 接触重叠、力分配和滑移 |
| 步幅 | 单周期的水平运动范围 | 关节可达性与速度限制 |
| 抬脚高度 | 摆动净空 | 地形、关节行程与落地速度 |
| 身体高度 | 腿部姿态与工作空间 | 力矩余量、奇异位置 |

### 占空比调到 55%，多出来的 5% 在哪？

点「运行」，滑块先留在 55%。有颜色的地方表示这两条腿按计划应该踩在地上，空白的地方表示在摆腿。注意右前和左后那一行，开头怎么还有一小截？

```js run
const root = demo.root;
root.innerHTML = `
<style>
  .gait {font:14px/1.6 system-ui}
  .gait label {display:flex;align-items:center;gap:10px;margin-bottom:16px}
  .gait input {flex:1;min-width:88px}
  .gait .leg {display:grid;grid-template-columns:5.5em 1fr;align-items:center;margin:8px 0}
  .gait .bar {height:24px;background:var(--surface-3);border-radius:6px;overflow:hidden;position:relative}
  .gait .support {height:100%;background:var(--accent);position:absolute}
  .gait .leg + .leg .support {background:var(--accent-2)}
  .gait .axis {margin-left:5.5em;display:flex;justify-content:space-between;color:var(--text-2);font-size:12px}
  .gait p {margin:12px 0 0}
</style>
<section class="gait" aria-label="两组对角腿的支撑相">
  <label>支撑占比 <input id="duty" type="range" min="35" max="70" value="55"><output for="duty"></output></label>
  <div class="leg">左前＋右后<div class="bar"></div></div>
  <div class="leg">右前＋左后<div class="bar"></div></div>
  <div class="axis"><span>0</span><span>0.5</span><span>1 周期</span></div>
  <p role="status"></p>
</section>`;
const slider = root.querySelector('input');
function paint() {
  const duty = slider.valueAsNumber;
  root.querySelector('output').value = duty + '%';
  slider.setAttribute('aria-valuetext', duty + '%');
  root.querySelectorAll('.bar').forEach((bar,i) => {
    bar.replaceChildren();
    for (const start of [i*50-100, i*50]) {
      const left = Math.max(0,start), right = Math.min(100,start+duty);
      if (right <= left) continue;
      const span = document.createElement('span');
      span.className = 'support';
      span.style.left = left + '%';
      span.style.width = right-left + '%';
      bar.append(span);
    }
  });
  const overlap = duty*2-100;
  root.querySelector('p').textContent = overlap === 0 ? '两组恰好交接。' :
    (overlap > 0 ? '两组同时支撑' : '两组都处于摆动相') +
    '的时间占整个周期的 ' + Math.abs(overlap) + '%。';
}
slider.addEventListener('input',paint);
paint();
```

这一小截是上一轮留下来的。第二组在上一轮的第 200 ms 落地，要支撑 220 ms，所以跨到这一轮还得再撑 20 ms。这一轮的第 200～220 ms，两组又同时踩在地上。**两个 20 ms 加起来是 40 ms，占整个周期的 10%。**

再把滑块往回拖，盯住交接的地方。下面写的都是计划触地时间。

| 每条腿支撑占比 | 一次支撑多久 | 四条腿交接时会怎样 |
| --- | --- | --- |
| 55% | 220 ms | 0～20 ms、200～220 ms 四脚同时支撑 |
| 50% | 200 ms | 第 0、200 ms 两组正好交接 |
| 45% | 180 ms | 180～200 ms、380～400 ms 四脚都在摆动，计划腾空 |

有意思的是，滑块从 55% 拖到 45%，两段空白出现在交接点的**前面**，刚才重叠的两段在交接点的**后面**。上真机回看日志时，就拿这几个时间和触地信号对一下。假如第二组到了第 210 ms 才踩实，第一组还是在第 220 ms 抬脚，两组一起撑着身体的时间就只剩下 10 ms。

但日志里写着第 210 ms，脚就一定晚落地了 10 ms 吗？如果脚在第 200 ms 已经踩实，程序过了 10 ms 才读到信号，地上那段重叠时间一点也没少。这里要分清楚，记录的是传感器采样的时间，还是控制程序读数的时间。

下面是三维视图。把支撑占比也调到 55%，切到俯视，慢慢拖动相位。刚才那 20 ms 里，四个支撑点能围出一块面积。再往后拖一点，剩下的两个点只能连成一条对角线。

```lab gait
```

## 轨迹示例：从相位生成足端位置

再单独看左前脚。下面这段 Python 用跟着机身走的坐标来画脚尖，向前是水平正方向，向上是高度正方向。脚踩住地面，机身在往前走，从机身上看脚就一直在往后退。

把当前经过的时间除以 400 ms 就是这里的 `phase`，走完一个周期从头算。`stride` 取 0.12 m，`height` 取 0.06 m。先猜一下，脚离地最高的时候在身体前面还是后面？

```python
import math

def trot_trajectory(phase, stride=0.12, height=0.06, duty=0.55):
    if not all(math.isfinite(v) for v in (phase, stride, height, duty)):
        raise ValueError('参数必须有限')
    if not 0.0 < duty < 1.0 or height < 0:
        raise ValueError('占空比需在 0 与 1 之间，高度非负')
    phase %= 1.0
    if phase < duty:
        s = phase / duty
        return stride * (0.5 - s), 0.0
    s = (phase - duty) / (1.0 - duty)
    smooth = s * s * (3.0 - 2.0 * s)
    return stride * (smooth - 0.5), height * math.sin(math.pi * s) ** 2

for phase in (0.0, 0.275, 0.55, 0.775, 1.0):
    print(phase, trot_trajectory(phase))
```

程序打印的是米，换成厘米看方便一点。

| 时刻 | 相位 | 水平位置 | 高度 | 左前脚的位置 |
| --- | --- | --- | --- | --- |
| 0 ms | 0 | +6 cm | 0 | 刚落地 |
| 110 ms | 0.275 | 0 | 0 | 机身从脚上方经过 |
| 220 ms | 0.55 | −6 cm | 0 | 准备抬脚 |
| 310 ms | 0.775 | 0 | 6 cm | 摆到最高点 |
| 400 ms | 1 | +6 cm | 0 | 下一次落地 |

第 110 ms 和第 310 ms，脚在水平方向上都回到原点。前一次踩着地，后一次离地 6 cm。

现在把代码停在第 220 ms。前面 0.22 秒退了 0.12 米，水平速度一直是 **−0.545 m/s 左右**。刚跨进下面那段 `smooth`，起点的斜率为 0，水平速度一下子成了 0。两截轨迹的位置对上了，速度却接不上。只把抬脚高度从 6 cm 降到 3 cm，改不到这个水平速度的跳变。

要接到电机上，还要先把支撑和摆动交界处的速度、加速度接好，再做坐标变换、逆运动学和关节限位检查。上面这十几行只负责画一只脚的二维轨迹。

## 比调参数更早的检查

**同一个姿势，四只脚能一起落地吗？** 先在模型里把四条腿摆到同一高度，检查关节顺序、编码器方向、零位和连杆尺寸。若总有一只脚短一截，单改身体高度会让另外三条腿也跟着动。回差、受力变形和装配偏差要单独量。零位按对应硬件的标定方法来。

**日志里的触地时刻从哪儿来？** 足端力、电流、关节速度都能提供线索。摆腿猛地加速，电流也会升高。可以把原始信号、滤波后的信号和最后判定的触地时刻画在一起，看一下阈值附近有没有来回跳，滤波和连续多帧确认又晚了多少毫秒。

**电量低了，哪条曲线先跟不上？** 把目标速度、实际速度、目标电流和实际电流对齐。供电电压变化会影响能达到的转速和功率。如果力矩常数基本没变，实际电流也跟得上，单靠电池电压下降还解释不了同样电流下的力矩差。

## 一次只改一个因素

例如只试占空比，就把周期留在 400 ms，水平行程留在 12 cm。55% 时有 180 ms 把脚摆回来，45% 时有 220 ms。后者多了 40 ms 摆腿时间，也多了两段腾空。改完觉得某一步顺了，得分开看是关节速度跟上了，还是交接时的接触变了。

同一组换几次脚，地面、负载、初始姿态和记录时长都保持一致。把哪一刻发生打滑、哪一条腿跟不上、机身偏了多少，连同参数一起留着。早期记的侧推力没写作用点和持续时间，爬坡也没记地面材料，这里就不拿那几个数做比较了。

## 后续学习方向

两条对角腿撑着身体的时候，前脚和后脚各该出多大的力？这个问题接着看 [四足 MPC 与腿部运动学](/posts/quadruped-mpc-kinematics/)。如果是图上的 20 ms 重叠在日志里找不到了，可以先看 [实时回路测量](/posts/realtime-control-loop/)，把每条信号的采样时刻和读取时刻对齐。

<div hidden data-study>
<!-- 前置：把一轮步态看成从 0 到 1 的相位。轨迹示例只需 Python 3。 -->
<!-- 路线：ros-sim / quadruped-mpc-kinematics / arm-impedance-ctrl / 对角小跑的支撑相 -->
<!-- 摘要@trot-的相位关系：两组对角腿相差半个周期。每组支撑 55% 时，重叠总计 10%。 -->
<!-- 摘要@轨迹示例从相位生成足端位置：把支撑和摆动分别归一化，再核对交接处的位置和速度。 -->
<!-- 摘要@比调参数更早的检查：先检查关节顺序、方向、坐标变换与接触时序。 -->
<!-- 摘要@一次只改一个因素：保持初始状态、地面和负载一致，每轮只改一个变量。 -->
<!-- 摘要@后续学习方向：把几何轨迹接到接触力规划、状态估计和全身控制。 -->
<!-- 讲解@def trot_trajectory：1=标准库提供有限值判断和正弦函数。；3=输入全周期相位，输出二维足端位置，默认步幅 12 厘米。；4-5=相位和三个轨迹参数都要是有限数。；6-7=支撑、摆动各占非零时长，抬脚高度不能为负。；8=取小数部分，让相位 1 回到下一周期的起点。；9=用占空比分开支撑段和摆动段。；10=把支撑段映射到 0 至 1。；11=足端在支撑时匀速后移，高度保持为零。；12=减掉支撑时长，再除以摆动时长。；13=三次多项式让摆动的水平速度在两端归零。；14=摆动中点抬到最高，两端高度回到零。；16-17=分别检查起点、支撑中点、交接点、摆动中点与周期末。 -->
<!-- 对比@def trot_trajectory：duty=0.55⇒duty=0.50 -->
</div>
