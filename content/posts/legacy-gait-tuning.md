---
title: 早期四足步态调参笔记（已归档）
slug: legacy-gait-tuning
date: 2023-06-11
updated: 2026-09-24
tags: [四足, 步态, 调参]
summary: 用一张可拖动的相位图读懂 Trot 的支撑重叠与腾空，再用 Python 核对足端轨迹的三个关键点。保留早期调参记录。
cover: assets/uploads/42dyl6-42dyl6-10220f2d81.webp
featured: false
draft: false
archived: true
---

::: note 归档说明
这篇保留早期从位置轨迹理解 Trot 的学习路径。当前内容修订了示例与表述，但仍归在历史笔记中。平台尺寸、驱动和接触条件不同，不能直接照搬参数。
:::

## Trot 的相位关系

对角腿成组交替，例如左前与右后同相，另一组相差半个周期。支撑相占空比决定一条腿在周期中被计划为支撑的时间比例，但计划接触与实际触地可能不一致。

| 参数 | 改变什么 | 需要一起观察 |
|---|---|---|
| 周期 | 支撑与摆动的时间尺度 | 驱动速度、冲击、跟踪误差 |
| 占空比 | 支撑时间比例 | 接触重叠、力分配和滑移 |
| 步幅 | 单周期的水平运动范围 | 关节可达性与速度限制 |
| 抬脚高度 | 摆动净空 | 地形、关节行程与落地速度 |
| 身体高度 | 腿部姿态与工作空间 | 力矩余量、奇异位置 |

### 占空比调到 55%，多出来的 5% 在哪？

把一个周期画成从 0 到 1 的横轴。第一组在 0 进入支撑，第二组在 0.5 进入支撑。两组各支撑 0.55 个周期，所以第二组会把上一周期的支撑延续到这轮的 0.05。另一次重叠出现在 0.50 到 0.55。两段合计占周期的 **10%**。

点运行，分别试试 45%、50% 和 55%。彩条表示计划支撑，空白表示摆动。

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

如果周期为 0.4 秒，55% 时有两段各 20 毫秒的四足支撑。改成 45% 后，同样的两段时间变成计划腾空。实测时把足端接触信号与彩条按时间对齐，才能看出提前触地或延迟离地。

把刚才的占空比带到三维视图。切到俯视，慢慢拖动相位，找出四个落脚点围成的支撑面缩成一条线的时刻。

```lab gait
```

## 轨迹示例：从相位生成足端位置

以下 Python 3 示例仅生成二维几何轨迹，**不是完整步态控制器**。相位已经归一化到一个周期，周期时长由调用方用于计算相位。示例在摆动端点使用零斜率形状，仍需按实际运动需求处理支撑与摆动切换的速度连续性。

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

可以先手算三个采样点核对代码。默认步幅为 12 cm，支撑中点（相位 0.275）的水平位置是 0。相位 0.55 时足端退到 −6 cm，刚开始抬脚。到了摆动中点 0.775，水平位置又回到 0，高度升至 6 cm。

支撑段水平速度恒定，摆动段两端的水平速度却为零，所以两段即使在同一个点接上，速度仍会跳变。足端坐标还需要经过坐标变换、逆运动学、限位和驱动接口才能执行。若要限制冲击，应进一步设计完整的速度、加速度轨迹，而不是只检查位置曲线是否平滑。

## 比调参数更早的检查

**零位与方向。** 核对编码器方向、关节顺序、零位与连杆参数。零位标定应使用该硬件支持的方法；不要把撞机械限位当成通用标定手段。

**接触判定。** 电流、关节速度、足端力等信号受惯性、摩擦与滤波影响。单个固定阈值通常不足以覆盖全部动作，接触状态需要迟滞、时序与异常处理。

**驱动余量。** 电压变化会影响可达转速、功率与饱和行为。在电流闭环未饱和且力矩常数近似不变时，不能简单断言同一实际电流因电池电压下降就必然产生更小力矩。

**机械误差。** 回差、弹性变形与腿长差异应尽量通过测量和模型校正定位。仅调整身体高度可能掩盖不对称，而不是消除原因。

## 一次只改一个因素

固定初始姿态、地面、负载和测试时长。每次记录参数版本、足端跟踪误差、关节饱和、机体姿态和失败时刻。用相同条件重复试验，才能区分参数作用与偶然接触差异。

没有给出作用点和持续时间的“最大侧推力”，或没有表面材料的“通过坡度”，都不适合跨平台比较。因此这里保留分析方法，不把早期性能数字作为当前能力承诺。

## 后续学习方向

位置轨迹提供了直观的入门，但接触力、状态估计与驱动约束决定了更多动态行为。进一步可阅读 [四足 MPC 与腿部运动学](/posts/quadruped-mpc-kinematics/)，并结合 [实时回路测量](/posts/realtime-control-loop/)理解参考、反馈和执行之间的时间关系。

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
