---
title: MuJoCo 动力学可视化，逐帧核对滑块受力
slug: mujoco-dynamics-viewer
date: 2026-12-13
tags: [MuJoCo, 仿真, 运动控制, Python]
summary: 在浏览器里运行 MuJoCo，拖动时间轴，逐帧核对驱动力、弹簧力、阻尼力和加速度。
cover: assets/bg/lantern.webp
featured: false
draft: false
archived: false
---

滑块向右运动，速度为正，加速度却已经是负值。此时把外力箭头画在屏幕上，最容易漏掉的是哪一支？

这里用 MuJoCo 运行一个小到可以手算的模型。先停在 0 秒核对质量，再往前拖到速度最大处，最后找一帧速度接近零、加速度却明显向左的画面。

## 一条导轨上的三种力

一个质量 $m=2$ kg 的滑块只能沿水平轴平移。零位是弹簧的自然位置，刚度 $k=8$ N/m，黏性阻尼 $d=2$ N·s/m。初始静止，电机沿正方向持续施加 $u=4$ N 的力。关节传动比为 1，没有接触、限位或摩擦损失。

$$
m a=u-kx-dv
$$

这里 $x$ 是位移，$v$ 是速度，$a$ 是加速度。开始时弹簧和阻尼都没有贡献，所以第一帧应是 2 m/s²。若运动最后停稳，则弹簧要承担全部外力，平衡点在 $u/k=0.5$ m。

[MuJoCo 动力学说明](https://mujoco.readthedocs.io/en/stable/computation/index.html)把被动力、驱动力和约束力分开。这个模型只有一个平移自由度，才能把各项直接按牛顿相加。多关节系统还要考虑质量矩阵、偏置项、传动与约束。

## 把时间停在回弹之前

点击「运行」下载本站的 MuJoCo WebAssembly 引擎。曲线是五秒内的位移，圆点标出当前时刻。可以暂停后按方向键逐帧查看，每帧间隔 10 ms。滑块没有碰到墙，图里的弹簧只表示它与原点的连接。

<div data-dynamics="slide" data-notebook="slide"><div class="slide-top"><button class="btn primary" type="button" data-demo-run>运行 MuJoCo</button><span role="status">首次加载约 10 MB</span></div><div data-demo-stage hidden></div></div>

先保留默认参数。把时间移到 1.00 s，判断弹簧和阻尼是否已经抵消了推力。再移到 1.62 s 左右。此时滑块接近最右端，阻尼力几乎消失，弹簧却仍然被拉长。使滑块掉头的主要是弹簧力。

点「设为基准」，只把阻尼调到 8 N·s/m。这个数刚好是 $2\sqrt{mk}$，对应临界阻尼。两组的平衡点相同，新曲线不会再越过它。把阻尼改为零则会持续振荡，平衡位置依然存在，滑块却不会在那里停下。

## 在同一时刻核对加速度

最容易误读的地方在积分前后。`mj_step` 会推进状态。若直接把新的位置与求解过程中留下的加速度并排画，二者未必对应同一个时刻。下面对当前状态再执行一次 `mj_forward`，重算派生量，不继续推进时间。参见 [MuJoCo 仿真循环与状态更新](https://mujoco.readthedocs.io/en/stable/programming/simulation.html)。

安装 Python 包 `mujoco` 后可以独立复核。浏览器和脚本使用相同质量、步长、驱动方式和 RK4 积分器。打印的每行依次为时间、位置、速度、加速度、受力平衡残差，均使用国际单位制。

```python
import mujoco as mj

xml = """
<mujoco>
  <option timestep="0.005" gravity="0 0 0" integrator="RK4"/>
  <worldbody><body>
    <joint name="x" type="slide" axis="1 0 0" stiffness="8" damping="2"/>
    <geom type="box" size=".1 .1 .1" mass="2"/>
  </body></worldbody>
  <actuator><motor joint="x" gear="1"/></actuator>
</mujoco>
"""
model = mj.MjModel.from_xml_string(xml)
data = mj.MjData(model)
data.ctrl[0] = 4
for i in range(1001):
    mj.mj_forward(model, data)
    x, v, a = data.qpos[0], data.qvel[0], data.qacc[0]
    error = data.ctrl[0] - 8*x - 2*v - 2*a
    assert abs(error) < 1e-9
    if i in (0, 200, 324, 1000):
        print(*(round(float(z), 5) for z in (data.time, x, v, a, error)))
    if i < 1000:
        mj.mj_step(model, data)
```

残差接近零，说明这些数在这一帧满足力平衡。它没有证明整条轨迹足够准确。把步长减半时，也要把总步数和取样序号加倍，才能在同一物理时刻比较位置。试着分别记录峰值、达到峰值的时间和 5 s 处的位移。

## 换成并联踝会多出什么

到[并联踝实验台](/lab/ankle/)切换电机状态，再观察脚底姿态。此时两个电机坐标通过机构闭环联系到脚底，电机侧的力矩不能直接当作脚底受力。先记录关节位置和约束残差，再看驱动输入与力矩方向。

如果实物和仿真差得很远，回到可分辨的量。先用慢速动作核对正方向和传动比例，再用自由衰减核对阻尼，最后引入接触。一次只引入一个新的力源，才知道哪一项改变了曲线。

<div hidden data-study>
<!-- 前置：理解速度、加速度和牛顿第二定律。浏览器可以直接运行实验，复核脚本另需 Python。 -->
<!-- 路线：ros-sim / parallel-ankle-kinematics / arm-impedance-ctrl / 滑块受力回放 -->
<!-- 符号：m=滑块质量；a=沿导轨的加速度；u=电机施加的恒定推力；k=弹簧刚度；x=从自然位置量起的位移；d=黏性阻尼系数；v=沿导轨的速度 -->
<!-- 摘要@一条导轨上的三种力：先用初始加速度与静态平衡位置检查质量和刚度。 -->
<!-- 摘要@把时间停在回弹之前：在最右端附近，阻尼随速度一起趋近零，弹簧力仍然能让滑块掉头。 -->
<!-- 摘要@在同一时刻核对加速度：积分后刷新派生量，分别检查逐帧力平衡和步长对轨迹的影响。 -->
<!-- 摘要@换成并联踝会多出什么：迁移到闭链时，先分清电机坐标、约束反力和末端作用力。 -->
<!-- 讲解@MjModel.from_xml_string：3-12=建立只有一个平移关节和一台电机的模型。；13-15=分开创建结构与可变状态，写入恒定控制输入。；16-20=先刷新当前状态的加速度，再用力平衡做独立检查。；21-24=指定帧输出后才推进一步，最后一帧停在五秒。 -->
<!-- 对比@MjModel.from_xml_string：data.ctrl[0] = 4⇒data.ctrl[0] = 6 -->
</div>
