---
title: 在 MuJoCo 里看滑块怎样减速、掉头
slug: mujoco-dynamics-viewer
date: 2026-12-13
updated: 2027-01-02
tags: [MuJoCo, 仿真, 运动控制, Python]
summary: 电机一直向右推 4 N，滑块却掉了头。把回放停在第 1 秒和 1.62 秒，算算是哪股力把它拉了回来。
cover: assets/bg/lantern.webp
thumbPos: "72% 50%"
featured: false
draft: false
archived: false
---

电机从头到尾都在往右推，导轨上也没有挡块。可滑块往右跑了一段，自己停下来，又往左走了。

如果把回放停在第 1 秒，还会看到一件有点反直觉的事。速度是 **+0.585 m/s**，加速度却是 **−0.726 m/s²**。这和骑车捏刹车一样，车还在往前走，只是越来越慢。滑块的「刹车」在哪里？

## 一条导轨上的三种力

滑块的质量是 2 千克，左边连着一根弹簧。开始时弹簧处在原长，滑块静止。沿导轨看，滑块受三股力，向右记正，向左记负。

| 这股力从哪儿来 | 怎么算 | 第 1 秒 |
|---|---|---:|
| 电机一直向右推 | 恒定推力 $u$ | +4.00 N |
| 弹簧被拉长，想缩回去 | 每拉长 1 m 多拉 8 N | −4.28 N |
| 阻尼阻碍运动 | 每快 1 m/s 多阻碍 2 N | −1.17 N |

第 1 秒时，弹簧伸长了 0.535 米，光是弹簧往左拉的力就超过了电机推力。再加上阻尼，合力约为 −1.45 N。除以质量 2 kg，加速度约为 −0.73 m/s²。速度读数的正负说的是**现在往哪儿走**，加速度说的是**速度正往哪个方向变**。

把位移、速度、加速度分别写成 $x,v,a$，刚度是 $k=8$ N/m，阻尼系数是 $d=2$ N·s/m。刚才的心算就是牛顿第二定律。

$$
m a=u-kx-dv
$$

同一个式子还能算出两个容易核对的数。起步时 $x=v=0$，所以加速度是 $4/2=2$ m/s²。要是最后停稳，速度和加速度都为零，弹簧就得伸长 $4/8=0.5$ 米来抵消推力。

## 把时间停在回弹之前

点「运行 MuJoCo」。曲线画的是 5 秒内滑块走到的位置，圆点跟着时间轴走。暂停后选中时间滑块，用左右方向键每次挪 0.01 秒。先对照上表，再去找滑块掉头那一帧。

<div data-dynamics="slide" data-notebook="slide"><div class="slide-top"><button class="btn primary" type="button" data-demo-run>运行 MuJoCo</button><span role="status">首次加载约 10 MB</span></div><div data-demo-stage hidden></div></div>

保留默认参数，拖到 **1.62 秒**。滑块走到了约 0.722 米，速度只剩 0.002 m/s，阻尼力几乎为零。这时把它拉回去的主要是弹簧。弹簧向左拉了约 5.78 N，电机只往右推 4 N，滑块自然会掉头。

点「设为基准」，把阻尼调到 8 N·s/m。两次的平衡位置都是 0.5 米，第二次却不会冲过头。这个数刚好是 $2\sqrt{mk}$，叫临界阻尼。再把阻尼拖到 0。滑块还会一次次经过 0.5 米，但每次经过时都带着速度，停不下来。

## 在同一时刻核对加速度

如果拿到刚才的速度和位置，算出来的加速度总和画面差一点，先检查三个数是不是来自同一帧。

`mj_step` 会把仿真往前推。它返回时位置已经更新，计算过程中留下的加速度却未必对应这个新位置。下面的代码每次先用 `mj_forward` 根据当前位置和速度重新算一遍力与加速度，再把它们放在同一行输出。这个调用不会让时间往前走。参见 [MuJoCo 仿真循环与状态更新](https://mujoco.readthedocs.io/en/stable/programming/simulation.html)。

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

对照程序打印的第二行。时间是 1 秒，位置 0.53532，速度 0.585，加速度 −0.72629。最后一列把「三股力的和」减去「质量乘加速度」，结果接近零，说明这一帧的账对上了。

程序每 0.005 秒算一步，浏览器每两步画一帧，所以脚本里的第 200 步对应网页里的第 100 帧。想看看积分步长对结果的影响，可以把步长减半，同时把总步数和取数序号都翻倍，再比较同一秒的位置。

## 换成并联踝会多出什么

滑块只有一个平移方向，电机传动比是 1，也没有碰撞和限位，三股力都可以直接按牛顿相加。[并联踝实验台](/lab/ankle/)里有两台电机和一套闭环连杆。电机报的是轴上的力矩，脚底受到的力还取决于连杆当时怎么摆。

可以先切换电机状态，看脚底姿态跟着怎么变。核对模型时，先用慢动作查转动方向和传动比例，再用松开后的振荡查阻尼，最后才加接触。想知道这些力在仿真里分别存在哪儿，可以查 [MuJoCo 动力学说明](https://mujoco.readthedocs.io/en/stable/computation/index.html)。

<div hidden data-study>
<!-- 前置：理解速度、加速度和牛顿第二定律。浏览器可以直接运行实验，复核脚本另需 Python。 -->
<!-- 路线：ros-sim / parallel-ankle-kinematics / arm-impedance-ctrl / 滑块受力回放 -->
<!-- 符号：m=滑块质量；a=沿导轨的加速度；u=电机施加的恒定推力；k=弹簧刚度；x=从自然位置量起的位移；d=黏性阻尼系数；v=沿导轨的速度 -->
<!-- 摘要@一条导轨上的三种力：第 1 秒，弹簧和阻尼合起来向左拉了约 5.45 N，已经超过电机向右的 4 N 推力。 -->
<!-- 摘要@把时间停在回弹之前：在最右端附近，阻尼随速度一起趋近零，弹簧力仍然能让滑块掉头。 -->
<!-- 摘要@在同一时刻核对加速度：积分后刷新派生量，分别检查逐帧力平衡和步长对轨迹的影响。 -->
<!-- 摘要@换成并联踝会多出什么：迁移到闭链时，先分清电机坐标、约束反力和末端作用力。 -->
<!-- 讲解@MjModel.from_xml_string：3-12=建立只有一个平移关节和一台电机的模型。；13-15=分开创建结构与可变状态，写入恒定控制输入。；16-20=先刷新当前状态的加速度，再用力平衡做独立检查。；21-24=指定帧输出后才推进一步，最后一帧停在五秒。 -->
<!-- 对比@MjModel.from_xml_string：data.ctrl[0] = 4⇒data.ctrl[0] = 6 -->
</div>
