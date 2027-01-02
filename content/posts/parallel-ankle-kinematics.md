---
title: 脚踝并联机构：正逆运动学与静力学解算
slug: parallel-ankle-kinematics
date: 2025-07-20
updated: 2027-01-02
tags: [运动控制, 运动学, 人形]
summary: 一台电机转 10°，另一台给 0° 和直接断电，脚底会差多少？在 MuJoCo 里试完，再从两根定长连杆算回电机角和力矩。
cover: assets/uploads/yxz3pd-yxz3pd-5f025e515c.webp
featured: false
draft: false
archived: false
---

做小机器人的时候，控制程序给脚踝的是两个角度。一个让脚尖抬起来或压下去，叫 Pitch。一个让脚底向左、向右翻，叫 Roll。拆开小腿，里面也正好是两台电机。那是不是把 Pitch 发给 A，Roll 发给 B 就行了？

先用下面的 **LimX HU-D04 左踝** 试一下。加载后点「只动 A」，再点「开始」。A 的目标是 10°，B 的目标是 0°。看第二张曲线，脚底到底动了几个方向？

```mujoco ankle
```

两个方向都动了。点「运行对照实验」，找到「只给 A」这一行，2 秒时 Roll 约 4.88°、Pitch 约 4.65°。输入图里的虚线是目标角，实线是电机实际转到的角度。

再看最后一行「B 断电」。A、B 的目标值和刚才一模一样，B 却转到了 **−8.99°** 左右。怎么回事？

- B 通电时，给 0° 就是让它守在零位。连杆来拉它，控制器会让电机出力抵住。
- 取消「电机 B 通电」，B 的驱动力矩变成 0，轴还能转。A 推动摇臂，力顺着连杆传到脚板，另一侧的连杆也就带着 B 动了。

点这两行各自的「观察」就能回放。手动改开关后如果还在暂停，点一次「单步」再看读数。想再试一次，给 B 通电，在「控制器与外力」里给脚底加一个力矩，看看电机为了守住原来的位置要多出多少力。

[六组输入的完整读数](#怎样核对可视化确实来自并联机构) 放在文末。打算跟着 [公式](#先统一坐标顺序和单位) 一起算的话，记得换模型。

<details class="article-derivation">
<summary>为什么实验用 LimX，推公式又换成另一套模型？</summary>

默认的 **LimX HU-D04 左踝**截取自 [LimX 官方闭环模型](https://github.com/limxdynamics/humanoid-description)，保留电机、球铰连杆及被动脚底关节，小腿固定在实验台上。切到 **双杆教学模型**，可以对照本文的双 Y 轴电机推导，输入期望姿态并用 IK 生成电机目标；脚底依然由 MuJoCo 通过电机力矩和闭环约束求解。两套模型的轴向、零位和尺寸不同，教学参数不代表 LimX 或 Unitree G1 真机。

LimX 的模型把驱动器装在 A、B 上，两根杆子通过 `connect` 接到脚底，正好可以试前面这个断电实验。[Unitree 的 G1 mjlab 配置](https://github.com/unitreerobotics/unitree_rl_mjlab/blob/main/src/assets/robots/unitree_g1/g1_23dof_constants.py)则注明连杆准确几何未知，采用名义 1:1 传动比近似，并直接控制 Pitch/Roll；这份配置不能单独说明两台实体电机如何经连杆带动脚底。[社区 G1 并联踝示例](https://github.com/feidedao/Parallel_Ankle_Joint)有闭链运动学实现，但作者注明动力学参数不准确，因此本站没有把它当作 G1 力矩响应的依据。

</details>

## 脚踝并联解算需求

在 [导出 URDF](/posts/humanoid-0-to-1-toolchain/#小机器人导出urdf展示) 那一步，沿着小腿、摇臂、连杆一直往下找，会发现两条路最后都要接到同一块脚板上。标准 URDF 里的父子关节能画出一棵树，走到这里还差最后的闭环。MuJoCo 可以用额外的等式约束把它接上。换到自己写的控制程序里，这两个角度该怎么换算？

下面是当时留的一个 C++ 接口。把输出的三个量对着输入看，很容易看出哪一行用的是目标，哪一行用的是反馈。

| 已知量 | 要算的量 | 对应推导 |
| --- | --- | --- |
| 脚踝目标欧拉角 | 电机目标角度 | [逆运动学](#逆运动学姿态到两台电机) |
| 电机当前角度 | 脚踝当前欧拉角 | [正运动学](#正运动学电机到姿态) |
| 当前姿态、电机角度和转速 | 脚踝当前角速度 | [雅可比](#雅可比始终使用同一个方向) |

```cpp
ParallelCal::CalOutData ParallelCal::calculate(const ParallelCal::Euler& euler, const ParallelCal::Q& q, const ParallelCal::Dq& dq) const {
    ParallelCal::Q q_c = this->iKCal(euler);
    ParallelCal::Euler e_c = this->fKCal(q);
    ParallelCal::Gyro gyro = this->dqToGyro(e_c, q, dq);

    return ParallelCal::CalOutData{q_c, e_c, gyro};
}
```

第二行 `iKCal(euler)` 拿到的是希望脚底转到的角度，算出来的 `q_c` 要发给电机。下一行 `fKCal(q)` 读的是编码器反馈，哪怕脚底还在半路，也要用这一刻的 `q` 算出真实姿态的估计值 `e_c`。所以最后算角速度时传入的也是 `e_c`。

这几个函数怎么写？手头有采样表，可以先查表、插值或者拟合。手头有尺寸图，就能抓住两根杆子长度不变这一点来算。下面把两种做法都留着。

## 通过采集数据进行函数拟合

### 从 SOLIDWORKS 导出采样点

每个采样点记录两台电机的角度和对应的脚底 Pitch、Roll。拟合前先核对这四列的顺序和取值范围。

### 数据形式和脚本使用方式

#### 数据形式

仔细看下图第一行。原始列顺序是 `high_motor, pitch, low_motor, roll`，而下面的配置先列两台电机，再列两个姿态角。若按列位置直接解包，第二列就会被错当成另一台电机的角度。用列名显式重排，并核对角度单位。

![原始 CSV 表头依次为 high_motor、pitch、low_motor、roll](/assets/feishu/parallel-ankle-kinematics/fig-01.webp)

#### 脚本使用方式

原始拟合脚本和采样文件没有随文档导出。下面保留当时的环境、配置和结果，便于读图。若手头只有 CSV，可先执行这一段，核对表头、缺失值与范围。只有浏览器时，可以跳到 [并联踝实验台](/lab/ankle/)。

```python
import csv
import math

keys = ("high_motor", "low_motor", "pitch", "roll")
with open("data.csv", encoding="utf-8-sig", newline="") as source:
    rows = [tuple(float(row[k]) for k in keys) for row in csv.DictReader(source)]
if not rows or not all(math.isfinite(x) for row in rows for x in row):
    raise ValueError("数据为空或含非有限数值")
for key, values in zip(keys, zip(*rows)):
    print(key, min(values), max(values))
```

如果读出的范围超出历史配置中的 `min_max`，先检查正负方向、零位和角度单位。不要直接把超出范围的数据裁掉。

![符号回归拟合出的函数与评估结果](/assets/feishu/parallel-ankle-kinematics/video-01.mp4)

**历史脚本所用的依赖**

```bash
pip install pysr sympy pandas numpy matplotlib scikit-learn
```

**拟合配置**

```python
# 修改以下参数，n为迭代次数
config = {'data_path':'data.csv','name_dict':['high_motor','low_motor','pitch','roll'],'min_max':{'high':[0,180],'low':[0,180],'pitch':[-90,90],'roll':[-90,90]},'n':100,'figsize':(18,8)}
```

**已有脚本时的启动命令**

```bash
python3 pysr_sim.py
```

#### 从采样图里能读出什么

先看采样点覆盖了哪些区域。点云沿几条轨迹分布时，轨迹之间的空白区域没有直接观测。

![原始采样点在不同坐标组合下的三维投影](/assets/feishu/parallel-ankle-kinematics/fig-02.webp)

符号回归会给出一组候选函数。选取时同时比较表达式复杂度和留出数据上的误差。

![终端列出的候选函数和拟合指标](/assets/feishu/parallel-ankle-kinematics/fig-03.webp)

假设有 20 个点都偏了 1°。看右边的直方图，知道有多少点落在这里。再看按采样序号画的曲线，假如这 20 个点挨在一起，就可以拿着序号回到 CSV，看看当时脚板是不是正好翻到一侧。

![样本误差随序号的变化及对应直方图](/assets/feishu/parallel-ankle-kinematics/fig-04.webp)

最后把拟合曲面与采样范围叠在一起看。边缘处的陡升可能来自外推或表达式的分母趋近零。要判断机构是否真的接近奇异位形，还要回到几何约束和雅可比。

![拟合曲面在采样边界附近出现陡升](/assets/feishu/parallel-ankle-kinematics/fig-05.webp)

![第二组拟合曲面和原始采样分布](/assets/feishu/parallel-ankle-kinematics/fig-06.webp)

---

## 通过正逆运动学解算得到答案

画图时参考了 [这篇并联踝解算文章](https://zhuanlan.zhihu.com/p/702587845)。把下面两张图放在一起，先找电机轴朝哪儿。有的沿固定系的 $y$ 轴，有的沿 $x$ 轴。轴向一换，摇臂端点画出来的圆也就换了一个平面。

![两类并联踝结构示意](/assets/feishu/parallel-ankle-kinematics/fig-07.webp)![并联踝实物与坐标示意](/assets/feishu/parallel-ankle-kinematics/fig-08.webp)

### 先统一坐标、顺序和单位

换到实验台的 **双杆教学模型**，展开「文章公式对照」，Roll 留在 0°，Pitch 调到 5°，点「用 IK 生成电机目标」。这次两台电机的目标都是 **−6.56°** 左右。刚才 LimX 模型要让脚底只动 Pitch，两台电机却得反向转。差别就出在轴向和装配方式上。

下面只算两根电机轴都沿 $+y$ 的教学机构。推的时候先在一根杆上找三个点，电机中心 A、摇臂末端 B、脚板上的安装点 C。这里的 A、B、C 是几何点，下标 $i$ 才用来区分两台电机。

- 固定坐标系 $O$：$x$ 向前、$y$ 向左、$z$ 向上，使用右手系。
- 脚底姿态写作 $\boldsymbol\theta=[\psi,\phi]^T$：先列 roll，再列 pitch；旋转矩阵为 $R=R_y(\phi)R_x(\psi)$。
- $O_w$ 是脚底两转轴的交点，在固定系中的位置 $\mathbf p_0$ 不随姿态改变。选它作为 $O$ 的原点时，$\mathbf p_0=0$；若固定系另设在电机附近，必须保留其有符号平移量。
- $\mathbf q=[q_1,q_2]^T$ 是电机角；计算统一使用米、弧度、牛米，界面才转换为角度。

对于脚底局部安装点 $\mathbf c_i$，固定系中的点为

$$
\mathbf C_i(\boldsymbol\theta)=\mathbf p_0+R_y(\phi)R_x(\psi)\mathbf c_i
$$

$$
R_y(\phi)R_x(\psi)=
\begin{bmatrix}
\cos\phi & \sin\phi\sin\psi & \sin\phi\cos\psi \\
0 & \cos\psi & -\sin\psi \\
-\sin\phi & \cos\phi\sin\psi & \cos\phi\cos\psi
\end{bmatrix}
$$

电机中心为 $\mathbf A_i$，摇臂长度为 $a_i$。选 $q_i=0$ 时摇臂朝 $-x$，则

$$
\mathbf B_i(q_i)=\mathbf A_i+
\begin{bmatrix}-a_i\cos q_i\\0\\a_i\sin q_i\end{bmatrix}
$$

两根连杆长度 $\ell_i$ 固定，机构真正需要满足的是两个三维闭环约束：

$$
F_i(\boldsymbol\theta,\mathbf q)=\frac12\left(\|\mathbf C_i-\mathbf B_i\|^2-\ell_i^2\right)=0,
\quad i=1,2
$$

把教学模型的尺寸抄下来，先验算一下装配时两点能不能接上。

| 参数 | 左支链 | 右支链 |
| --- | --- | --- |
| $\mathbf A_i$，m | $(0,0.05,0.28)$ | $(0,-0.05,0.28)$ |
| $\mathbf c_i$，m | $(0.06,0.05,-0.015)$ | $(0.06,-0.05,-0.015)$ |
| 摇臂 $a_i$，m | $0.04$ | $0.04$ |
| 连杆 $\ell_i$，m | $\sqrt{0.10^2+0.295^2}\approx0.31149$ | 同左 |

拿左边这根杆算。零位时摇臂朝后伸了 40 mm，脚板上的安装点在前面 60 mm，前后相差 100 mm。上下相差 280 + 15 = 295 mm，左右坐标相同。拿勾股定理一算，杆长约 311.49 mm，和表里对上了。这就是 $\mathbf p_0=0$，$\boldsymbol\theta=0,\mathbf q=0$ 时的装配姿态。

### 逆运动学：姿态到两台电机

脚板先摆到想要的位置，安装点 $\mathbf C_i$ 也就定下来了。想象从 C 点拿着一根定长杆，另一头要碰到摇臂末端 B 画出来的圆。碰得上的位置，就是要求的电机角。先把 C 相对于电机中心 A 的位置写出来。

$$
\mathbf d_i=\mathbf C_i-\mathbf A_i,
\qquad
k_i=\frac{\|\mathbf d_i\|^2+a_i^2-\ell_i^2}{2a_i}
$$

将 $\mathbf B_i$ 代入长度约束，有

$$
-d_{ix}\cos q_i+d_{iz}\sin q_i=k_i
$$

这里 $\|\mathbf d_i\|^2$ 包含 $y$ 分量。脚底翻滚后，连杆通常不再处于单一 $xz$ 平面；仅对投影三角形套正弦公式会丢掉这一项。

令

$$
\rho_i=\sqrt{d_{ix}^2+d_{iz}^2},
\qquad
\beta_i=\operatorname{atan2}(d_{iz},-d_{ix})
$$

则候选角为

$$
q_i=\beta_i+s_i\arccos\left(\frac{k_i}{\rho_i}\right)+2n\pi,
\qquad s_i\in\{-1,+1\}
$$

![摇臂、连杆与脚底安装点的几何关系](/assets/feishu/parallel-ankle-kinematics/fig-09.webp)

拿刚才的 Pitch = 5° 代入，两边算出来都是 −6.559°。公式里明明有个正负号，程序怎么知道该选哪个？看杆端和圆有几个交点，再看机构装在了哪一边。

1. **可达性**：$|k_i|>\rho_i$ 时没有实数解，应返回不可达，不能把超界值强行截断成一个“看起来能运行”的角度。
2. **装配分支**：两组 $s_i$ 代表不同装配方式。教学例子从零姿态选择 $s_1=s_2=+1$，沿轨迹固定这个分支，再用上一帧角度做 $2\pi$ 解缠，避免突然跳到另一组解。
3. **奇异与限位**：$\rho_i\approx0$、$|k_i|\approx\rho_i$、电机超限或脚底超限都要显式报告。单轴合法并不意味着两个轴同时到极限仍可达。

### 雅可比：始终使用同一个方向

如果让脚底在零位附近慢慢转，Roll 每增加一点，A 和 B 各转多少？把 Roll、Pitch 分别试一次，把两台电机的变化率按列排起来，就得到下面的雅可比矩阵。

$$
\boldsymbol J=\frac{\partial\mathbf q}{\partial\boldsymbol\theta},
\qquad
\dot{\mathbf q}=\boldsymbol J\dot{\boldsymbol\theta}
$$

因此电机速度到姿态角速度是 $\dot{\boldsymbol\theta}=\boldsymbol J^{-1}\dot{\mathbf q}$，两者不能都记为同一个 $J$。

记 $\mathbf r_i=\mathbf C_i-\mathbf B_i$。对连杆长度约束求一阶微分：

$$
\mathbf r_i^T\left(
\frac{\partial\mathbf C_i}{\partial\psi}\,d\psi+
\frac{\partial\mathbf C_i}{\partial\phi}\,d\phi-
\frac{\partial\mathbf B_i}{\partial q_i}\,dq_i
\right)=0
$$

令

$$
\boldsymbol A_{i,:}=
\begin{bmatrix}
\mathbf r_i^T\frac{\partial\mathbf C_i}{\partial\psi}&
\mathbf r_i^T\frac{\partial\mathbf C_i}{\partial\phi}
\end{bmatrix},
\qquad
D_i=\mathbf r_i^T\frac{\partial\mathbf B_i}{\partial q_i}
$$

其中

$$
\frac{\partial\mathbf B_i}{\partial q_i}=
\begin{bmatrix}a_i\sin q_i\\0\\a_i\cos q_i\end{bmatrix},
\quad
\frac{\partial\mathbf C_i}{\partial\psi}=R_y(\phi)\frac{\partial R_x(\psi)}{\partial\psi}\mathbf c_i,
\quad
\frac{\partial\mathbf C_i}{\partial\phi}=\frac{\partial R_y(\phi)}{\partial\phi}R_x(\psi)\mathbf c_i
$$

于是

$$
\boldsymbol A\,d\boldsymbol\theta=\operatorname{diag}(D_1,D_2)\,d\mathbf q,
\qquad
\boxed{\boldsymbol J=\operatorname{diag}(D_1,D_2)^{-1}\boldsymbol A}
$$

当 $D_i$ 接近零时，姿态微小变化可能需要很大的电机角变化；当 $\boldsymbol A$ 秩亏时，电机角也不足以局部唯一确定脚底姿态。实现要检查这些退化条件及矩阵条件数，不能只测试 $\det J$ 是否恰好等于零。

把教学模型零位的尺寸代入，得到

$$
\boldsymbol J(0)\approx
\begin{bmatrix}
1.250&-1.373\\
-1.250&-1.373
\end{bmatrix}.
$$

先看第一列，脚底只动 Roll，两个数一正一负。再看第二列，只动 Pitch，两个数都是负的。拿第二列乘 5°，估计每台电机要转 −6.87°。怎么和刚才的 −6.56° 差了一点？这里用的是**零位附近的变化率**。脚板每转一点，连杆的角度跟着变，这张矩阵也得跟着更新。

### 正运动学：电机到姿态

现在反过来，两只编码器都读到 −6.559°，要算脚板停在哪儿。把电机读数记成 $\mathbf q^*$，两个摇臂末端 B 的位置就知道了。试着给脚板一个角度，算出两根杆各自还差多长，再把角度改一点，直到两个 $F_i(\boldsymbol\theta,\mathbf q^*)$ 都接近 0。用上面的几何参数，从零位出发会回到 Roll = 0°、Pitch ≈ 5°。

如果使用逆解函数迭代，可以在第 $k$ 步求出 $\mathbf q_k=\operatorname{IK}(\boldsymbol\theta_k)$，再解线性方程

$$
\boldsymbol J_k\,\Delta\boldsymbol\theta=\mathbf q^*-\mathbf q_k,
\qquad
\boldsymbol\theta_{k+1}=\boldsymbol\theta_k+\alpha\Delta\boldsymbol\theta
$$

$\alpha\in(0,1]$ 是线搜索步长。这里是**有限误差的 Newton 修正**，无需给误差加时间导数；实际程序应解线性方程，避免显式求逆。

工具的教学解算器直接迭代长度约束，使用等价的更新

$$
\boldsymbol A_k\,\Delta\boldsymbol\theta=-\mathbf F_k
$$

每一步限制角度增量，并缩短步长直到连杆误差减小。以上一帧姿态为初值，返回时再次核对装配分支、电机角误差与连杆长度误差；超出最大迭代次数或遇到奇异，返回失败而非伪造收敛。

还需要区分**姿态角速度**和**空间角速度**。在本旋转顺序下，固定系角速度为

$$
\boldsymbol\omega=
\begin{bmatrix}
\cos\phi&0\\0&1\\-\sin\phi&0
\end{bmatrix}
\begin{bmatrix}\dot\psi\\\dot\phi\end{bmatrix}
$$

因此 `dqToGyro` 若要输出陀螺仪对应的三维角速度，应先算 $\dot{\boldsymbol\theta}=J^{-1}\dot{\mathbf q}$，再变换到所需坐标系，不能直接把两个欧拉角导数当成三维 gyro。

### 静力学：力矩映射与外力符号

再回到实验台，脚板被外面按住了，电机要出多少力矩才能顶住？可以沿用上面那张速度关系表。理想传动里，电机和脚板两边算出来的瞬时功率应该相同。

令 $\boldsymbol\tau_q=[\tau_1,\tau_2]^T$ 为电机输出力矩，$\boldsymbol\tau_\theta=[\tau_\psi,\tau_\phi]^T$ 为与姿态坐标共轭的广义力矩。由虚功

$$
\delta W=\boldsymbol\tau_q^T\delta\mathbf q
=\boldsymbol\tau_\theta^T\delta\boldsymbol\theta,
\qquad
\delta\mathbf q=\boldsymbol J\,\delta\boldsymbol\theta
$$

得到

$$
\boxed{\boldsymbol\tau_\theta=\boldsymbol J^T\boldsymbol\tau_q},
\qquad
\boxed{\boldsymbol\tau_q=\boldsymbol J^{-T}\boldsymbol\tau_\theta^{\mathrm{des}}}
$$

右侧的 $\boldsymbol\tau_\theta^{\mathrm{des}}$ 是**希望执行器在脚底产生的广义力矩**。若给定的是环境施加在脚底的外力矩 $\boldsymbol\tau_\theta^{\mathrm{ext}}$ 和重力产生的广义力 $\boldsymbol\tau_\theta^{g}$，静止平衡应写成

$$
\boldsymbol J^T\boldsymbol\tau_q+
\boldsymbol\tau_\theta^{\mathrm{ext}}+
\boldsymbol\tau_\theta^{g}=0
$$

$$
\boldsymbol\tau_q=-\boldsymbol J^{-T}
\left(\boldsymbol\tau_\theta^{\mathrm{ext}}+\boldsymbol\tau_\theta^{g}\right)
$$

“外界施加的力矩”和“控制器要求抵消它的力矩”符号相反，必须先说明定义。空间三维力矩也不能直接截成两个分量：若 $\boldsymbol\omega=E\dot{\boldsymbol\theta}$，则与欧拉角共轭的力矩是 $\boldsymbol\tau_\theta=E^T\mathbf m$。

举个数值例子，先忽略重力。教学模型在零位，假设希望执行器在 Pitch 方向给出 +2 N·m，Roll 方向给 0。看零位矩阵的第一列，两台电机出一样大的力矩，Roll 方向正好抵消。第二列是两个 −1.373，所以每台约需 $2/(-1.373-1.373)\approx-0.728$ N·m。若要抵消的是外界施加的 +2 N·m，就要把上面两个电机力矩都反过来。

真正在仿真里点「开始」，还有重力、惯性、摩擦、限幅和控制器在起作用。这里算的是刚性机构的静态力矩关系，实验里是 PD 控制器先给电机力矩，MuJoCo 再算脚板怎么动。

### 怎样核对可视化确实来自并联机构

前面算了半天教学机构，现在切回 **LimX HU-D04 左踝**。点击「运行对照实验」，浏览器会另开一个独立的仿真实例，把六种输入各跑一遍。每组从静止零位开始，`Kp=180`、`Kd=6`，保留重力，外力矩为零。每步 1 ms，走 2000 步后读一次数。下面是本站模型跑出的结果，角度单位都是度。

| 输入 | 目标 A / B | 实际 A / B | 脚底 Roll / Pitch | 2 秒时闭环残差 |
| --- | --- | --- | --- | --- |
| 零目标 | 0 / 0 | 0.001 / −0.004 | −0.003 / 0.009 | 0.0045 mm |
| 只给 A | 10 / 0 | 9.992 / −0.005 | 4.884 / 4.653 | 0.0047 mm |
| 只给 B | 0 / 10 | 0.000 / 9.987 | 5.001 / −4.640 | 0.0072 mm |
| 同向 | 10 / 10 | 9.992 / 9.986 | 9.889 / 0.007 | 0.0074 mm |
| 反向 | 10 / −10 | 9.993 / −9.996 | −0.005 / 9.332 | 0.0019 mm |
| B 断电 | 10 / 0 | 9.993 / −8.995 | 0.480 / 8.865 | 0.0022 mm |

把「只给 A」和「只给 B」两行并排看。Roll 都是正的，Pitch 一正一负。所以同向输入时，Pitch 基本抵消，剩下的主要是 Roll。把 B 反过来，主要动的就成了 Pitch。再看最后一行，B 已经被带着转了接近 −9°，难怪脚板姿态反倒更像「反向」那一组。

<details class="article-derivation">
<summary>手动把目标改成 8°，对照原来的三组读数</summary>

每次先复位，两台电机都通电，其余条件同上。这里也是取第 2 秒的数据。

| 电机目标 A / B | 实际电机 A / B | 被动 Roll / Pitch | 2 秒时闭环残差 |
| --- | --- | --- | --- |
| 8 / 0 | 7.994 / −0.005 | 3.916 / 3.730 | 0.0046 mm |
| 8 / 8 | 7.994 / 7.988 | 7.911 / 0.008 | 0.0069 mm |
| 8 / −8 | 7.994 / −7.998 | −0.004 / 7.468 | 0.0024 mm |

</details>

读最后一列时注意，它量的是两根杆的连接点在仿真里还差多少，取 `connect` 约束各分量绝对值的最大值。MuJoCo 用的是软约束，运动中可以有小的残差。这一列看不出真机脚尖的位置能准到多少毫米。表格也只截了第 2 秒这一刻，尤其在断电那一行，脚板可能还在摆。

怎么确认网页没有直接给脚板写入一个角度？模型里只有两台电机带执行器。测试时去掉一条 `connect`，再给同样的输入，杆端就会和脚板分开，最后的姿态也变了。再把 B 断电，从同一初态分别给 B 两个不同的目标，算出来的运动轨迹会重合。能影响脚板的是电机实际施加的力矩。

本站对教学解算器做三类独立核对：在可达网格上执行 IK→FK 往返；用中心差分核对解析雅可比；用随机方向的速度与力矩检查 $\boldsymbol\tau_q^T\dot{\mathbf q}=\boldsymbol\tau_\theta^T\dot{\boldsymbol\theta}$。这些检查验证实现的一致性，不等同于真实硬件参数标定。

---

参考论文：

> *A Draft on the Comprehensive Kinematics Analysis of a Humanoid Parallel Ankle Mechanism.*
> 本文的几何关系与雅可比推导与它同源；原 PDF 是第三方论文，不随本文转载。


模型与实现参考：

- [LimX HU_D04 官方完整动力学模型（固定版本）](https://github.com/limxdynamics/humanoid-description/blob/80fbd2d650c43c38916979c2a6eab7a4c79e38de/HU_D04_description/xml/HU_D04_01.xml)：本站默认模型的来源。
- [LimX 官方并联关节映射说明](https://github.com/limxdynamics/humanoid-rl-deploy-python/blob/main/doc/parallel_joint_mapping_en.md)：区分实际 A/B 电机坐标与被动 Pitch/Roll 坐标。
- [社区 G1 并联踝项目](https://github.com/feidedao/Parallel_Ankle_Joint)：有闭环运动学示例，但作者明确说明动力学参数有误。因此本文没有将它作为可预测 G1 真实电机力矩响应的模型。

- [MuJoCo：闭环连接约束（connect）](https://mujoco.readthedocs.io/en/stable/XMLreference.html#equality-connect)
- [MuJoCo：模型坐标与约束求解参数](https://mujoco.readthedocs.io/en/stable/modeling.html)
- [MuJoCo：动力学与执行器模型](https://mujoco.readthedocs.io/en/stable/computation/index.html#actuation-model)

<div hidden data-study>
<!-- 前置：先确认角度单位、右手坐标系和旋转顺序。数值检查用到三角函数与矩阵求解。 -->
<!-- 路线：ros-sim / quadruped-mpc-kinematics / arm-impedance-ctrl / 并联踝实验台 -->
<!-- 摘要@脚踝并联解算需求：分清逆解的目标电机角、正解的当前姿态和由速度映射得到的角速度。 -->
<!-- 摘要@通过采集数据进行函数拟合：按列名读取采样，先核对量纲与范围，再用留出数据和残差图评估拟合。 -->
<!-- 摘要@通过正逆运动学解算得到答案：从两根连杆的定长约束推导正逆解、速度和力矩映射，检查装配分支与奇异位形。 -->
<!-- 符号：θ=脚底姿态向量，按 roll、pitch 排列；ψ=绕 x 轴的 roll 角；ϕ=绕 y 轴的 pitch 角；φ=绕 y 轴的 pitch 角；R=描述脚底姿态的旋转矩阵；q=电机角，计算时用弧度；O=固定坐标系原点，带下标 w 时表示脚底两轴交点；B=摇臂末端在固定坐标系中的位置；C=脚底安装点在固定坐标系中的位置；c=脚底安装点的局部坐标；ℓ=定长连杆的长度；a=摇臂长度；F=连杆长度的闭环约束残差；ρ=电机转动平面内的投影长度；β=由投影分量计算的基准角；α=正解迭代时的线搜索步长；J=从姿态角速率映射到电机角速率的雅可比；τ=广义力矩，下标区分电机与脚底；ω=三维空间角速度；E=从欧拉角速率映射到空间角速度的矩阵 -->
<!-- 讲解@dqToGyro：1=传入目标姿态、当前电机角和当前电机角速度。；2=根据目标姿态做逆解，计算两台电机的目标角。；3=由实际电机角做正解，恢复脚底当前姿态。；4=速度映射需要当前姿态，因此这里使用第三行算出的 e_c。；6-7=打包三种结果，避免把目标值与实际姿态混在一起。 -->
<!-- 讲解@csv.DictReader：1-2=分别导入 CSV 解析和有限数值检查工具。；4=把两列电机角放在前面，明确规定输出次序。；5=按 UTF-8 打开文件，并允许文件头有 BOM。；6=按字段名逐列读取，不依赖文件里原来的列顺序。；7-8=空数据和非有限数值不能用于拟合，应先修正来源。；9=转置后让同一字段的所有样本排到一起。；10=输出各列最小值和最大值，用来核对范围与单位。 -->
<!-- 对比@csv.DictReader："pitch", "roll"⇒"roll", "pitch" -->
</div>
