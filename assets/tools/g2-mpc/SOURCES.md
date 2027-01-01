# 精灵 G2 双手跟踪实验

浏览器和原生复核使用同一份 C++ 控制器。四条物体轨迹、三种分工和两套跟踪控制器都可以重算。所有代码只读写 MuJoCo 状态，无硬件通信或机器人 SDK 依赖。

## 快速运行

解压离线包后，在含有 `index.html` 的目录运行以下命令，浏览器打开 [交互实验](http://127.0.0.1:4263/) 或 [配套文章](http://127.0.0.1:4263/article.html)。若该端口已占用，命令后加空闲端口号，例如 `python serve.py 8080`。直接双击 HTML 会受到浏览器的模块和 WASM 加载限制。

```sh
python serve.py
```

1. [同一分工切控制器](http://127.0.0.1:4263/?group=upper&frame=121)会停在 2.42 秒。实线是 MPC，长虚线是分部 QP，点线是逆解残差。点「定位最大差距」找两条实测曲线在同一拍的最大绝对差。
2. [看「腰腿 2」换向](http://127.0.0.1:4263/?group=upper&frame=108&trace=speed&axis=4&zoom=1#g2-comparison)。横坐标是发出指令的时刻。关节用相邻位置指令的差除以 20 ms，底盘直接读速度指令。点线是本拍到下一拍的逆解差分。图中画的是指令，实测位置在关节表里。
3. [只调 R](http://127.0.0.1:4263/?group=upper&frame=121&g2-rslew=10&panel=weights&trace=slew)。点预设立即重算，拖动滑块或直接输入数字后点「计算并对比」。改过权重时，多算一次原权重 MPC 供对照，其他参数相同。「原权重」仅还原四个数，「恢复默认」还原整个实验。

链接里的 `group` 可选 `arms`、`upper` 或 `mobile`，`controller` 可选 `mpc` 或 `qp`。`frame` 从 0 开始，每帧 20 ms。`trace=err|speed|slew` 和 `axis` 指定图表和轴序，轴序见 `model/robot.json`，从 0 开始。`zoom=1` 放大到一秒，`from` 指定窗口起始帧。`g2-preview=0…12` 指 MPC 能读到未来多少个目标，兼容旧链接 `preview=0`。`lag=1` 是页面勾选慢响应的开关，计算数据中相应的 `lag_factor` 为 2。分享与导出只在当前设置已算完后开放。

从博客源码运行时，在仓库根目录执行 `python tools/build.py --serve`，打开 http://127.0.0.1:4173/lab/g2-mpc/ 。下列命令都在 `assets/tools/g2-mpc` 目录执行。单独移动这个目录时需要一并保留 `assets/vendor/mujoco` 和 `assets/vendor/three` 的相对位置。

## 两种控制器怎样比

- **共享参考。** 同一分工先由 `g2_init` 生成一次全身逆解。网页用 `g2_configure` 切换下层，每次都重置指令、速度、求解器缓存和 MuJoCo 初始状态。独立闭环推进，两套方法不互相喂实测状态。每轮先取状态，再发指令。底盘 3 轴、腰腿 5 轴、左右臂各 7 轴。固定的部分不参与求解。
- **分部 QP。** 每组只读下一拍目标，变量是归一化指令速度之差。用与 MPC 相同的一阶模型预测一步。三个状态误差的权重是 3、0.08、3，速度变化的权重为 0.5。额外惩罚本组预测位置偏差经当前几何雅可比映射到双手的位姿偏差，转动部分乘 0.22 m/rad，再以 0.010 m 归一化。由此同组各轴互相影响。关节位置指令还保留以最大允许减速度刹停的距离。每组用活动集方法求解，检查可行性及投影残差。一个分组失败就丢弃整包。
- **逐轴 MPC。** 预测时域固定为 12 步。减少预瞄时，后面的参考停在最后可见的目标，参考速度归零。每根轴的 TinyMPC 只发第一步，保留自身的热启动。预瞄一拍仍然在算完整时域，适合与预瞄 12 拍做对照。
- **比较边界。** 两套控制器的关节范围、速度与加速度上限、初始姿势和任务都相同。组内耦合、代价、制动处理和看到的目标数有差别。要看预瞄本身的效果，请固定其余参数，只动 MPC 预瞄滑块。

### 可调权重

| 链接字段 | 默认 | 范围 | 加大后更重视 |
|---|---:|---:|---|
| `g2-qpos` | 3 | 0.1–12 | 关节或底盘位置误差 |
| `g2-qaux` | 0.08 | 0–1 | 关节的位置指令误差、底盘的实测速度误差 |
| `g2-qvel` | 0.22 | 0–3 | 指令速度与参考速度的差 |
| `g2-rslew` | 2 | 0.1–12 | 相邻两拍指令速度的变化 |

位置以该轴一个周期能走的最大距离归一化，速度以该轴速度上限归一化。上表前三项直接进入 TinyMPC 阶段权重 Q 的对角，第四项是 R。修改后按新的 Q、R 重建 Riccati 缓存。底盘代价系数属于上层逆解，两套控制器都会受它影响。

### 读数和导出

- 「指令变化」每帧把各活动轴的速度指令变化除以本轴速度上限，再取均方根，以百分比显示。表格合并运动和保持期间所有发指令的帧。「运动 RMS」只统计开始到运动终点，含首尾。
- `mean_control_us` 是浏览器用 `performance.now()` 围绕 `g2_control` 测量的本轮平均微秒数，包括共用的目标与正运动学输出，不含初始化、物理积分和绘图。首次编译、浏览器计时精度和后台负载都会影响它，计时不可用时显示「—」。
- CSV 的 `mode`、`controller`、`frame` 唯一标识一帧。`q_pos`、`q_aux`、`q_vel`、`r_slew` 记录实际使用的系数，分部 QP 的 `preview_ms` 固定为 20，`iteration_limit` 留空。`slew_rms_pct` 是当前拍读数，最后一帧没有新指令，留空。可用相同 `mode` 和 `frame` 对齐两种回放。默认 251 帧 × 3 种分工 × 2 种方法，共 1,506 行数据。失败的轨迹不会写入。改权重时额外算出的「MPC 原权重」只作表内参照。

## 复核数值

Node.js 22.23.3 实测通过。无需 npm 包，`src/check.mjs` 直接加载随包的两个 WASM 模块，调用与网页相同的 `runner.mjs`，不读取预录轨迹替代求解。它把 15 组结果和 `results/summary.csv` 中的原生结果做逐项对照。数值检查覆盖运动段 RMS、几何残差、保持误差、姿态、间距、行程、支撑余量、两臂净距、命令速度和加速度等。比较阈值为各字段自身单位的 0.002，不是 MPC 停止公差。

```sh
node src/check.mjs
node src/paired.mjs
node src/stress.mjs
```

`src/paired.mjs` 与 `results/controllers.csv` 的 34 条原生数据对比。包含 12 对同任务对照、1 对慢响应、2 个额外预瞄长度和 6 组改权重的 MPC。检查各指标的绝对差小于 0.00002，耗时和算法内部诊断单独看。还会核对共享轨迹、预瞄隔离、四个权重的生效与复位、关节换向、曲线与 CSV。

`stress.mjs` 包含静止轨迹、三条边界组合与 20 条固定种子的组合，分别跑三种模式并对照 400 和 4,000 轮上限。分部 QP 完成 72 / 72 条。MPC 默认有 68 / 72 条完成，余下 4 条均为关闭预瞄并放慢响应的组合。延长后 72 条完成，最难一拍为 1,718 轮。脚本检查重复运行的运动误差、关节余量、指令差分和失败路径，不要求所有目标都可达。网页的延长开关需在「模型」里手动启用。CSV 的 `iteration_limit` 会记录所用上限。

- `cases.json` 中平移以 m 计，偏航用度，时间用秒。左为正 y，前为正 x，向上为正 z。
- `model/arms.xml` 固定腰腿与底盘，`upper.xml` 固定底盘，`mobile.xml` 增加平面 X、Y 与偏航。第一个 keyframe 为初始姿态。位姿及惯量来自公开 URDF。模型里为普通查看器提供简化几何体，网页将单独打包的原始外观绑定到对应刚体。
- `src/controller.cpp` 用初始位姿导出的空间关节轴做正运动学与几何雅可比。参考轨迹每 20 ms 取一帧，最多 7 次带边界与回溯的高斯牛顿更新。为减小超出臂展时不同平台的舍入差对后续非线性求解的影响，更新后的逆解参考保留到 1 nm 或 1 nrad，再检查原来的边界。实测值和指令不做这个舍入。动作结束后继续求逆解 1 秒，预瞄窗也有相应的延伸段。MPC 模式下每轴一个独立 TinyMPC，状态数 3，输入数 1，13 个状态节点、12 个输入，ρ 为 0.5，原始和对偶公差均为 1e-3，默认上限 400 轮。额外的离线分析可手动提高至 4,000 轮，停止公差不变。任一轴失败则拒绝整包。`g2_lags` 是可选的仿真辨识入口，默认基准不用。
- 初始广义坐标、空间轴、两手工具、关节范围和左右臂的包围球见 `model/robot.json`。两侧工具在各自法兰处沿局部 z 加 0.105 m。腰腿和头部是不同链。头部与轮组关节锁定，公开 no_gripper 版本没有夹爪。
- 规划阶段臂关节取 URDF 行程内缩 0.05 rad。腰腿的五维规划下界为 [−0.82, 0.30, −1.20, −0.15, −0.50] rad，上界为 [−0.14, 1.55, 0.18, 0.15, 0.50] rad。跟踪层转动关节在规划窗口外再留 0.04 rad 制动空间。底盘位姿窗口为 x ∈ [−0.12, 0.90] m、y ∈ [−0.40, 0.40] m、偏航 ∈ [−0.50, 0.50] rad。
- 腰腿指令速率上限依次 0.55、0.55、0.55、0.38、0.52 rad/s，臂为 1.2 rad/s。底盘三分量上限为 0.32 m/s、0.25 m/s、0.48 rad/s。参考增量使用各轴上限的 80%。加速度对应单周期指令速度变化不超过满量程的 10%。这些是本实验的绝对值限制，未做真机参数标定。
- MuJoCo 用 `implicitfast` 积分，步长 2 ms，位置伺服与底盘速度伺服保持输入 10 步。每个刚体设置 `gravcomp=1`。关节执行器增益可查 `src/prepare.py`。底盘用世界系速度控制代替四舵轮接触动力学。未模拟碰撞力、物体惯性、夹爪接触、避障、噪声和通信。所有误差、间距、姿态和几何检查在 20 ms 采样点统计，无法保证采样点之间的边界。
- `motion_rms_mm` 合并两手的三维欧氏误差平方后取平均再开方，取运动段的首尾节点。`settled_mm` 为额外保持 1 秒后两手误差的均方根。`peak_hand_mm` 覆盖运动段和保持段，取所有帧中单手距离的最大值。`span_peak_mm` 只测两 TCP 间距变化。`com_margin_mm` 和 `arm_pair_gap_mm` 只作为离线诊断，分别对应质心投影到轮心矩形的最小有符号余量和两臂之间球面距离的最小值。`max_fk_difference` 汇总 C++ 运动学与独立 MuJoCo 正运动学在位置及旋转矩阵分量上的最大绝对差。
- `preview=0` 表示未来状态参考全部保持当前值。`lag=2` 把仿真中关节执行器的 kv 加倍，底盘速度控制器的增益减半，预测器不变。`travel_cost=4` 将上层底盘正则化系数乘 4。
- 实验页的「按误差筛选」可选保持结束时的双手 RMS 或全程单手峰值。按 14、19、22 维依次尝试，使用未四舍五入的结果比较上限。没有通过的方案时会标注最接近的一项，未求解成功的模式跳过。筛选不改变已算好的控制和轨迹。
- 实验页导出的 CSV 用 `measured_`、`ref_`、`command_` 区分实测、逆解参考和本次指令，最后一帧保留前一拍指令。关节列用 rad。底盘测量与参考用 m、rad，底盘命令用世界系 m/s、rad/s，旋转误差用度。

## 重新构建

先在新目录取得 TinyMPC Portable。使用下面的固定提交。Eigen 源码随该仓库提供。

```sh
git clone https://github.com/luoyebai/TinyMPC-portable.git
git -C TinyMPC-portable checkout --detach 3588f0283cfb198c154312cab8f86ad22aa30ac8
```

原生比对依赖 Python 3、NumPy 和 MuJoCo 3.14.0。建议使用独立虚拟环境。Windows 上在已配置 clang-cl 和 VS C++ 工具的 x64 开发者终端中运行。Linux 可把输出名换成 libg2ctrl.so，使用支持 C++17 的编译器。

```sh
python -m pip install numpy==2.2.5 mujoco==3.14.0
python src/build.py TinyMPC-portable --native g2ctrl.dll
python src/replay.py g2ctrl.dll --output check
python src/replay.py g2ctrl.dll --method qp --output check/qp
python src/replay.py g2ctrl.dll --weights 3 0.08 0.22 10 --output check/tuned
python src/verify_qp.py g2ctrl.dll
python src/paired.py g2ctrl.dll --repeats 10 --output check/controllers.csv
```

`src/verify_qp.py` 从发给 MuJoCo 的指令重建归一化速度，用 `mj_jacSite` 独立计算手部雅可比，逐拍复核分部 QP 的梯度、约束和最优性条件。四个预设的三种分工共 12 条回放，检查了 366 个位于边界的轴次。

`src/paired.py` 每种控制器先预热一轮，然后按轮次交替先后顺序。随包的 `results/controllers.csv` 在本机 Windows x64、clang-cl 20.1.8 下跑了 10 轮，`control_p50_us` 和 `control_p99_us` 是各轮单拍中位数与 P99 分别再取中位数。预瞄列以拍计，`lag` 是被控对象的响应系数。与下文比较 TinyMPC 内部两种求解路径的历史数据分开保存。

如需对比 G2 上的求解路径，另编译一份关闭加速分支的原生库。下列命令交替跑 60 条计时轨迹及 6 条预热轨迹。命令只会新写 `check/timing.csv`。固定 400 次迭代上限，遇到一轴超限就终止该条轨迹并保留停止拍号。各自闭环反馈，非完全相同的 QP 输入回放。随包的 `results/timing.csv` 为一次 Windows x64、clang-cl 20.1.8、Ryzen 5 9600X 的结果。`results/timing-check.csv` 是补上失败轴编号和迭代上限选项后独立重复的结果。两组均采用默认 400 轮。计时仅围绕 `g2_control`，单位为 µs，整段规划与初始化单独计为 ms。

```sh
python src/build.py TinyMPC-portable --native g2classic.dll --classic
python src/compare.py g2classic.dll g2ctrl.dll --repeats 10 --output check/timing.csv
```

`check/` 中有汇总和逐帧记录。原生检查单独创建一份 MjData，在每一帧做正运动学复核。`plan_ms` 与单拍用时只写到终端。表中未把模拟时钟频率当作实机吞吐率。

如需重建 `tinympc.mjs` 和 `tinympc.wasm`，先按 [Emscripten 安装说明](https://emscripten.org/docs/getting_started/downloads.html) 激活 4.0.22。脚本使用 C++17、单线程缓存、关闭 Eigen 向量化、默认活跃集预算 32。

```sh
python src/build.py TinyMPC-portable
node src/check.mjs
```

重建模型是可选步骤。生成器在临时目录解析 xacro 的包路径，不修改上游。命令会重新生成本目录 `model/` 的数据。

```sh
git clone https://github.com/AgibotTech/genie_sim_robot_model.git
git -C genie_sim_robot_model checkout --detach fb6de335f6a293605204a17608cf0b22b1fef6de
python -m pip install scipy xacro==2.2.0 pycollada==0.10.0
python src/prepare.py genie_sim_robot_model
```

## 第三方来源与修改

- [AgibotTech / genie_sim_robot_model](https://github.com/AgibotTech/genie_sim_robot_model/tree/fb6de335f6a293605204a17608cf0b22b1fef6de/robots/genie/g2) 的 G2 CRS no_gripper。按 Apache-2.0 使用。修改包括 xacro 转 MJCF、固定部分关节、平面底盘、简化显示几何、位置执行器、虚拟工具和初始姿态。DAE 三角面与法线转换为索引数组，链接局部坐标量化为 20 μm 单位，重新指定材质，仅供显示。许可证与上游声明在 `licenses/Agibot-*`。
- [TinyMPC Portable](https://github.com/luoyebai/TinyMPC-portable/tree/3588f0283cfb198c154312cab8f86ad22aa30ac8) 的求解器核心以 MIT 许可证使用，控制器采用仓库内未修改的核心文件。[Eigen 头文件](https://github.com/luoyebai/TinyMPC-portable/tree/3588f0283cfb198c154312cab8f86ad22aa30ac8/include/Eigen) 随源码版本提供，相关许可证见 `licenses/`。
- [MuJoCo 3.14.0](https://github.com/google-deepmind/mujoco/tree/3.14.0) 与 [Three.js r180](https://github.com/mrdoob/three.js/tree/r180) 沿用博客已有版本。许可和说明在 `assets/vendor/` 对应的两个目录。Emscripten、LLVM 运行时和 musl 的声明随包保留在 `licenses/`。离线文章沿用博客的 [KaTeX 0.16.11](https://github.com/KaTeX/KaTeX/tree/v0.16.11)，许可见 `licenses/KaTeX-LICENSE`。博客维护者可在博客仓库根目录运行 `python tools/package-g2-lab.py` 重新生成离线包。
