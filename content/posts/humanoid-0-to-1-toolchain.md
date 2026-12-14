---
title: 小型人形机器人 0→1：从 URDF 到真机部署的工具链
slug: humanoid-0-to-1-toolchain
date: 2026-02-14
updated: 2026-12-13
tags: [人形, 工具链, DDS, 仿真]
summary: 一份 SDK 怎么同时接仿真和真机？从 URDF 检查、Fast DDS 通信到 MuJoCo 验证和后台分层。
cover: assets/uploads/3l17mv-3l17mv-e9cda3a5fa.webp
featured: false
draft: false
archived: false
---

## 小型人形机器人研发0到1方案介绍

如果想在真机到位前就跑部署代码，仿真器该给它什么数据，又该以多快的速度更新？这套工具链让仿真和真机共用一份 SDK。可以先看 [切换演示](#最终效果)，再回来逐项核对接口。

| 阶段 | 需要核对的问题 |
| --- | --- |
| [导出 URDF](#小机器人导出urdf展示) | 零件的惯量、质心和关节轴向是否和设计一致？ |
| [定义通信 SDK](#小机器人通讯sdk) | 一条底层状态里包含哪些传感器和电机数据？ |
| [接入 MuJoCo](#小机器人mujoco仿真) | 分别调整 IMU、电机和通信频率，策略还能正常运行吗？ |
| [拆分真机后台](#小机器人真机后台程序) | 更换硬件时，哪些接口能保持不变？ |
| [部署与调试](#小机器人部署调试代码) | 如何记录并回看策略收到的观测量？ |

本文保留接口示例、后台目录结构和设计取舍，完整 SDK 源码不随文提供。

### 小机器人导出URDF展示

结构设计前先确定关节电机、传感器和硬件架构，可以对照 [四款小型人形机器人的硬件配置](/posts/small-humanoid-consensus/#硬件上的共同点)。结构设计完成后，导出 URDF（Universal Robot Description Format）。它用 XML 描述连杆、关节、运动学参数和可视化模型等信息。

可以把 [URDF 的结构定义](https://wiki.ros.org/urdf) 放在查看器旁边，点一个关节就回到对应的 `joint` 和父子 `link`。

导出后可以用 [模型查看器](https://viewer.robotsfan.com/) 检查零件和关节，再对照设计逐项核对质心、惯量与碰撞属性。

#### 零件检查

- 零件是否齐全，有没有错位或装错？
- 各零件的惯量数值与实际一致吗？
- 质心在预期的位置吗？

![正视图中逐件核对躯干、左右腿与足部装配位置](/assets/feishu/humanoid-0-to-1-toolchain/fig-01.webp) ![蓝色几何体叠加在零件模型上，用于检查包络范围](/assets/feishu/humanoid-0-to-1-toolchain/fig-02.webp) ![透明视图中的黑白标记显示各部件的质心](/assets/feishu/humanoid-0-to-1-toolchain/fig-03.webp)

#### 关节检查

- 各关节是否统一使用右手坐标系？
- 按这套模型的约定，旋转轴是否都指向对应坐标轴的正方向？
- 关节限位是否符合机械结构和电气软件的实际要求？

![右手坐标系的轴向及绕轴正向旋转规则](/assets/feishu/humanoid-0-to-1-toolchain/fig-04.webp)

![关节处的三色局部坐标轴](/assets/feishu/humanoid-0-to-1-toolchain/fig-05.webp)![关节上的弧线标出可旋转方向](/assets/feishu/humanoid-0-to-1-toolchain/fig-06.webp)![关节列表和逐轴调整位置的滑块](/assets/feishu/humanoid-0-to-1-toolchain/fig-07.webp)

---

### 小机器人通讯SDK

#### 小机器人通讯中间件

这里选 [Fast DDS](https://github.com/eProsima/Fast-DDS) 传递数据，用 IDL（接口定义语言）统一消息结构。先写清每个字段的单位、顺序和采样时刻，再生成语言绑定。下面是按用途拆开的接口文件。

```text
idl
├── BmsState.idl
├── ButtonEventType.idl
├── ImuState.idl
├── LowCmd.idl
├── LowState.idl
├── MotorCmd.idl
├── MotorState.idl
├── RpcReqMsg.idl
└── RpcRespMsg.idl
```

| 消息 | 谁会用到 |
| --- | --- |
| `BmsState`、`ButtonEventType`、`ImuState` | 读取电池、遥控按钮和惯性测量单元（IMU）的状态 |
| `MotorCmd`、`MotorState` | 向单个关节发送指令，读取该关节的反馈 |
| `LowCmd`、`LowState` | 汇总一轮底层控制指令和多路传感器状态 |
| `RpcReqMsg`、`RpcRespMsg` | 包装一次远程过程调用的请求和响应 |

特别要区分 `LowState` 的发布时间和各传感器的采样时间。新的状态包里可能装着上一次 IMU 读数。若想在日志中分清两者，建议为各路采样保留独立时间戳或序号。

#### 小机器人SDK封装

[Fast DDS-Gen](https://github.com/eProsima/Fast-DDS-Gen) 把 IDL 转为 C++ 类型和序列化代码。应用层还需要管理通道、发布者、订阅者与回调。为了让 Python 调试工具也能复用这套实现，我们用 [pybind11](https://github.com/pybind/pybind11) 暴露 C++ 接口，再用自定义 `.stg` 模板生成重复的类型绑定。

![按 IDL 消息定义生成 Python 类型绑定的模板片段](/assets/feishu/humanoid-0-to-1-toolchain/fig-08.webp)

以底层状态订阅器 `LRLowStateSubscriber` 为例，下面只展示构造、开通道和关通道的绑定关系，省略命名空间和回调实现。

```cpp
// 具体实现
class __attribute__((visibility("hidden"))) LRLowStateSubscriber
    : public std::enable_shared_from_this<LRLowStateSubscriber> {
   public:
    explicit LRLowStateSubscriber(const py::function& py_handler) : py_handler_(py_handler) {}
    void InitChannel() {
      // ......
    }
    void CloseChannel() {
      // ......
    }
   private:
      // ......
};

// 绑定到python
py::class_<robot::little_robot::LRLowStateSubscriber, std::shared_ptr<robot::little_robot::LRLowStateSubscriber>>(
    m, "LRLowStateSubscriber")
    .def(py::init<const py::function&>(), py::arg("handler"), R"pbdoc(
            // ...注释
        )pbdoc")
    .def("InitChannel", &robot::little_robot::LRLowStateSubscriber::InitChannel, "Init low state subscription channel")
    .def("CloseChannel", &robot::little_robot::LRLowStateSubscriber::CloseChannel,
         "Close low state subscription channel");
```

安装扩展后，Python 调试程序可以注册自己的处理函数。也可以直接用 Python 的 DDS 接口实现订阅。无论选哪条路径，先用同一条录制消息核对两端解码后的关节顺序、数组长度与单位。

拿到 SDK 后就能编写可视化调试程序，界面见 [小机器人客户端](#小机器人客户端)。如果想看从 IDL 生成代码的具体流程，可以参考 [joysonrobot_comm 的构建记录](/projects/joysonrobot_comm/#idl-与代码生成)。

---

### 小机器人MuJoCo仿真

以 [unitree_mujoco](https://github.com/unitreerobotics/unitree_mujoco) 为模板，把 `unitree_sdk2` 换成小机器人的 SDK。仿真时可以单独设置三种频率。

```yaml
dds_hz: 500    # 底层状态发布频率
imu_hz: 400    # IMU 采样频率
motor_hz: 500  # 电机更新与控制频率
```

#### URDF导出为MJCF

MuJoCo 的 [compile 示例程序](https://mujoco.readthedocs.io/en/stable/programming/samples.html#compile) 可以读入 URDF，输出 MJCF。下面假设 `compile` 已经加入可执行文件搜索路径。

```bash
compile model.urdf model.xml
```

对照 [MJCF 格式说明](https://mujoco.readthedocs.io/en/stable/XMLreference.html) 检查坐标、质量和关节范围，尤其留意模型转换后关节顺序有没有变化。先用平地验证基本动作，再用 [地形生成工具](https://github.com/unitreerobotics/unitree_mujoco/tree/main/terrain_tool) 加入浮空楼梯、普通楼梯、斜坡、圆柱台阶、碎石、粗糙地面或图片生成的地表。

![仿真中并排摆放的楼梯、斜坡、台阶和不同粗糙度的地面](/assets/feishu/humanoid-0-to-1-toolchain/fig-09.webp)

#### 提前验证

**为什么 500 Hz 的状态包里会有重复的 IMU 数据？** 两路都从 0 ms 开始，先采样再发布，忽略传输与线程延迟。DDS 每 2 ms 发一包，400 Hz 的 IMU 每 2.5 ms 更新一次。第 2 ms 的包只能继续使用第 0 ms 的采样。

| 状态包时刻（ms） | 0 | 2 | 4 | 6 | 8 | 10 |
| --- | --- | --- | --- | --- | --- | --- |
| 最近的 IMU 采样（ms） | 0 | 0 | 2.5 | 5 | 7.5 | 10 |
| 采样年龄（ms） | 0 | 2 | 1.5 | 1 | 0.5 | 0 |

下面把时间窗拉长到 50 ms。试着在 20 ms 和 22 ms 之间切换，再把 IMU 从 50 Hz 调到 45 Hz。只差 5 Hz，哪一包能收到新样本却变了。

```js run
demo.root.innerHTML = `
<section style="font:14px/1.6 system-ui">
  <div class="demo-controls">
    <label>IMU 采样频率
      <select id="imu-rate">
        <option value="400">400 Hz</option>
        <option value="50">50 Hz</option>
        <option value="45">45 Hz</option>
      </select>
    </label>
    <label for="imu-packet">状态包时刻 <output id="imu-time"></output></label>
  </div>
  <input type="range" id="imu-packet" style="width:100%" min="0" max="50" step="2" value="20">
  <div id="imu-timeline" aria-hidden="true"></div>
  <output id="imu-reading" style="display:block" aria-live="polite"></output>
</section>`;
const ui = id => demo.root.querySelector('#imu-' + id);
function redraw() {
  const rate = Number(ui('rate').value), t = Number(ui('packet').value);
  // 比较整数乘积，避免在两个时刻恰好重合时受浮点舍入影响。
  const k = Math.floor(t * rate / 1000);
  const sample = k * 1000 / rate;
  const repeat = t > 0 && Math.floor((t - 2) * rate / 1000) === k;
  const x = ms => 56 + ms * 5.2;
  const row = (label, hz, y, active) => {
    let svg = '<text x="0" y="' + (y + 4) + '">' + label + '</text>';
    for (let i = 0; i * 1000 <= 50 * hz; ++i) {
      svg += '<circle cx="' + x(i * 1000 / hz) + '" cy="' + y +
        '" r="' + (i === active ? 5 : 2.4) + '" opacity="' + (i === active ? 1 : .36) + '"/>';
    }
    return svg;
  };
  ui('time').textContent = t + ' ms';
  ui('timeline').innerHTML = '<svg viewBox="0 0 328 98" width="100%" fill="currentColor" font-size="12">' +
    '<path d="M' + x(sample) + ' 20 L' + x(t) + ' 58" stroke="var(--accent)" stroke-width="2"/>' +
    row('IMU', rate, 20, k) + row('DDS', 500, 58, t / 2) +
    '<text x="56" y="87">0 ms</text><text x="316" y="87" text-anchor="end">50 ms</text></svg>';
  ui('reading').textContent = '采样 ' + sample.toFixed(2) + ' ms · 年龄 ' +
    (t - sample).toFixed(2) + ' ms · ' + (repeat ? '沿用上包读数' : '新采样');
}
ui('rate').onchange = ui('packet').oninput = redraw;
redraw();
```

50 Hz 时，20 ms 恰好产生下一次采样。45 Hz 时，要到约 22.22 ms 才有新读数，最早由 24 ms 的包带走。实际部署还要叠加时钟偏移、网络延迟和调度抖动。可以接着做 [接收队列实验](/posts/dds-qos-tuning/#小实验消息到了为什么还是旧的)，看缓冲如何进一步改变数据年龄。

**再用完整的部署代码验证响应。** 让控制程序和 MuJoCo 异步通信，一次只改变一种更新频率。保留同一组初始条件和参考动作，对照每轮输入的时间戳、跟踪误差和力矩曲线。

![仿真里跑部署代码：完全异步的控制回路](/assets/feishu/humanoid-0-to-1-toolchain/video-01.mp4)

把这段回放中的峰值和持续负载分开看。若某个关节长时间超过额定力矩，回查模型参数与负载假设，再评估是否需要换电机。如果不同控制参数下都无法完成相同的目标动作，还要回到机构行程和算法假设查原因。

---

### 小机器人真机后台程序

后台要同时处理硬件读写、通信、日志和进程管理。这里按职责分成四层，让硬件替换和协议变化各有明确的修改位置。

小机器人采用的目录结构（`include/` 放头文件，实现在 `src/`）：

```text
include
├── common                       // 通用工具，与具体机器人无关
│   ├── dds/                     // DDS 通讯封装
│   ├── robotlog/                // 日志管理
│   ├── serial.hpp               // 串口通讯
│   ├── can_utils.hpp            // CAN 通讯
│   └── time/
│       ├── fps_counter.hpp      // 帧率与丢包率统计
│       └── high_timer.hpp       // 高精度定时器
├── component                    // 硬件相关
│   ├── hal_interface/           // HAL 接口定义（纯虚基类 + 错误码）
│   │   ├── common.hpp           // 错误码、CRC 等通用功能
│   │   ├── ibms.hpp  idcu.hpp  iimu.hpp  imotor.hpp
│   └── hal_impl/                // HAL 实现，一种硬件一个实现
│       ├── bms/                 //   电池
│       ├── dcu/                 //   驱动控制单元（含 USB 转 CAN）
│       └── imu/                 //   惯性测量单元
├── idl                          // 通讯数据类型（由 .idl 生成）
│   ├── little_robot/
│   └── rpc/                     // RpcReqMsg / RpcRespMsg
└── robot                        // 机器人本体相关
    ├── channel/                 // 发布者 / 订阅者 / 通道工厂
    ├── common/                  // 状态机、通用参数、类型转换
    ├── little_robot/            // 常量、API 定义、脚踝并联解算、客户端封装
    └── rpc/                     // RPC 客户端与服务端实现
```

加上进程与系统配置：

```text
daemons
├── daemon.hpp                       // 通用后台封装（看门狗 + SocketServer + 崩溃处理）
├── daemon_test.cpp
├── robot_lr_daemon_lowctrl.cpp      // 底层控制主程序
├── robot_lr_daemon_lowctrl.hpp
├── robot_lr_daemon_lowctrl_config.hpp
└── robot_lr_daemon_lowctrl_server.hpp   // 对外的 RPC 服务端

config
├── daemons/
│   ├── robot_lowctrl.service        // systemd 单元
│   └── robot_lr_daemon_lowctrl.json // 运行参数
└── rules/
    ├── usb_can.rules                // udev 规则：固定设备名
    └── usb_to_4ttl.rules
```

#### 四层各自负责什么

**通用层（common）。** 与机器人无关的工具，换一台机器人可以直接搬走。

- **日志**：封装 spdlog，异步写、按大小轮转、限制总量，避免长时间运行把磁盘写满。
  日志目录固定（`/var/log/robot/`），轮转交给日志库自己管，不要指望 systemd。
- **周期定时器**。Linux 的 [timerfd](https://man7.org/linux/man-pages/man2/timerfd_create.2.html) 可按固定间隔到期。一次读取返回自上次读取以来的到期次数。读到 3 时，即便处理线程刚刚被唤醒，定时器也已走过三个周期。把这个计数和线程实际唤醒时间都记下来，才能区分定时器到期和任务按时完成。
- **帧率和丢帧统计**。采集线程成功时调 `Tick()`，失败时调 `TickLost()`。日志还要区分采样失败、反馈帧丢失和控制指令发送失败，单看一个总丢包率无法判断哪一段出了问题。

- **物理层通讯**：分两种情况 —— 厂商给了 Linux SDK 的（如 USB 转 CAN 模块）直接引；
  需要自己搓的（CAN 电机）就封装成统一接口。这一层封装一次，同协议的硬件以后都能复用。

**硬件抽象层（component）。** 这一层是整个架构里回报最高的地方。

思路很简单：为每类硬件定义一个纯接口（`ibms` / `iimu` / `idcu` / `imotor`），
硬件相关的代码只实现接口，上层只认接口。换电机、换 IMU 时只动 `hal_impl/` 下的一个文件。

有两个细节值得单独说：

- **先约定快照由谁写、谁读。** 对固定大小的状态快照，可以优先选可平凡复制的类型。可平凡复制并不保证并发读写安全。即便满足 [`std::atomic<T>` 的类型要求](https://eel.is/c++draft/atomics.types.generic)，也要通过 `is_always_lock_free` 或 `is_lock_free()` 核对实现。需要跨进程传输时，另按 IDL 核对序列化和布局。

- **接口要按「能力」而不是「型号」设计**。比如不是所有电机都支持 PD 控制，
  如果接口里写了 `SetPD()`，遇到不支持的电机就只能返回失败或者假装成功。
  更稳妥的做法是把这类能力做成接口的一部分（如 `SupportsPD()`），
  让上层能真的分支处理，而不是靠约定。

**机器人通讯层（robot）。** DDS 数据面 + RPC 控制面。

- **状态机**用「注册表 + 回调」实现，而不是一大堆 `if/else`：
  定义每个状态允许跳到哪里，切换时回调注册的函数。

  ```cpp
  enum class Mode { Damping, Prepare, Walking, Custom };
  using ChangeStatePath = std::set<Mode>;
  const ChangeStatePath DAMPING_PATH{Mode::Damping, Mode::Prepare, Mode::Custom};
  const ChangeStatePath PREPARE_PATH{Mode::Damping, Mode::Prepare, Mode::Walking};
  const ChangeStatePath WALKING_PATH{Mode::Damping, Mode::Prepare, Mode::Walking};
  const ChangeStatePath CUSTOM_PATH{Mode::Damping, Mode::Prepare, Mode::Custom};
  ```

  这里用 `<set>` 演示允许到达的目标集合。比如 `DAMPING_PATH.count(Mode::Walking)` 返回 0，调度器应拒绝直接从阻尼跳到行走。表里只说明模式之间有没有这条路径，真正切换前还要由具体实现判断当前条件是否满足。

- **常量参数**（关节数、关节顺序、话题名）集中在一个头文件里。
  更好的做法是直接从 URDF 生成 —— 结构改了不用改两处。
- **脚踝并联解算**放在这一层，因为它是「关节角 ↔ 末端位姿」的映射，属于本体知识。
- **API 层**：对外的通道、话题、服务 ID 和给二次开发的客户端封装都收在这里。

**这一层的 RPC 接口。** 用 DDS 自己实现 RPC，而不是引入 gRPC：DDS 已经在跑，再加一套 gRPC
就多一份依赖和一套序列化。请求与响应都用 IDL 定义、数据体是 JSON，
服务端把请求的 UUID 带回响应，客户端据此找到对应的调用。

```cpp
const int64_t RpcStatusCodeSuccess = 0;
const int64_t RpcStatusCodeTimeout = 100;                 // 请求超时
const int64_t RpcStatusCodeBadRequest = 400;              // 参数非法
const int64_t RpcStatusCodeInternalServerError = 500;     // 服务端内部错误
const int64_t RpcStatusCodeServerRefused = 501;           // 服务端拒绝
const int64_t RpcStatusCodeStateTransitionFailed = 502;   // 状态机不允许这次跳转
const int64_t RpcStatusCodeInvalid = -1;                  // 尚未发送
```

注意 `502` 这一条：**把「状态机不允许」单独做成一个错误码**，
调用方才能区分「我发错了」和「现在时机不对」。很多系统把这类失败都归到 400，
上层只能靠重试碰运气。

这套 RPC 当前部署在局域网内。若将来需要跨网段通信或远程视频，先划清哪些消息是请求与响应，哪些是连续媒体流，再评估发现机制、路由和连接管理。这里的部署范围不能推断为 DDS 本身的限制。

**后台执行层（daemons）。** 这一层把前面的工具、硬件接口与通信逻辑组合成进程。

- **故障现场**。平时记录构建版本、最近一次成功处理的序号和状态切换。发生崩溃时，优先通过系统的转储机制保存现场，离线解析调用栈。信号处理器能调用的函数有限，普通格式化日志和分配内存的函数可能重入，详见 [signal-safety](https://man7.org/linux/man-pages/man7/signal-safety.7.html)。
- **软看门狗**。下面是旧实现中检查任务标记的片段。它只演示了观察和复位标记的过程。

  ```cpp
  void Watchdog() {
      while (wd_running_.load()) {
          if (task_running_.exchange(true) == false) {
              ROBOT_INFO("[Watchdog] Daemon stopped, restarting.");
              failed_count_.store(0);
          }
          std::this_thread::sleep_for(std::chrono::seconds(1));
      }
  }
  ```

  看到日志里的 `restarting`，能确定任务恢复了吗？这几行没有创建线程，也没有确认新任务的第一帧。若线程仍存活却卡住，它甚至不会把标记清零。实际记录应当区分「发现退出」「发起恢复」和「新数据恢复」。系统服务的 `Restart=` 处理进程退出，识别存活但失去响应的进程还需独立心跳，例如正确接入 [systemd 服务看门狗](https://man7.org/linux/man-pages/man5/systemd.service.5.html)。

- **本机 SocketServer**：在本地 Unix socket 上收字符串命令，
  用来在不重启进程的前提下暂停/恢复底层控制、重新加载配置。
  用 Unix domain socket 而不是 TCP：不占端口、天然只能本机访问、权限由文件系统管。

- **systemd 单元**。下方是配置结构示例。把启动频率限制放在 `[Unit]`，把进程参数放在 `[Service]`。开机启用还需要安装配置与启用步骤。

  ```ini
  [Unit]
  Description=Robot low-level service
  StartLimitIntervalSec=60
  StartLimitBurst=5

  [Service]
  ExecStart=/usr/local/bin/robot_lr_daemon_lowctrl
  Restart=on-failure
  RestartSec=5s
  CPUAccounting=yes

  [Install]
  WantedBy=multi-user.target
  ```

  [启动频率限制](https://man7.org/linux/man-pages/man5/systemd.unit.5.html) 统计窗口内的启动次数，包括手动启动。进程重启和恢复运动应分开处理。原项目还评估了 `CPUQuota=100%`、`CPUAffinity=2 3` 和 FIFO 实时调度。配额、可运行的 CPU 集合和调度策略解决不同问题，不能据此保证控制周期。目标板上应当实测 [唤醒抖动和超期率](/posts/realtime-control-loop/)。

- **udev 规则**给硬件固定设备名。USB 转 CAN 模块插上去可能是 `/dev/ttyACM0`，
  也可能是 `/dev/ttyACM1`，重新插拔还会换。按序列号绑定到固定名字：

  ```text
  KERNEL=="ttyACM*", ATTRS{idVendor}=="1483", ATTRS{idProduct}=="1110", ATTRS{serial}=="2061316C4D4D", GROUP="robot", MODE="0660", SYMLINK+="USB2CAN0"
  KERNEL=="ttyACM*", ATTRS{idVendor}=="1483", ATTRS{idProduct}=="1110", ATTRS{serial}=="2073316C4D4D", GROUP="robot", MODE="0660", SYMLINK+="USB2CAN1"
  ```

  两条 [udev 规则](https://man7.org/linux/man-pages/man7/udev.7.html) 的序列号各不相同。示例假定系统已经有 `robot` 设备组。部署时请按本机的设备标识和服务账号配置权限，并在重新插拔后核对别名指向。

#### 这套架构的取舍

**做对了的**：

- **高模块化**。硬件控制、上层逻辑、通讯三者完全分离，
  换硬件只动 HAL 实现、换通讯只动 DDS 封装，其余代码不用碰。
- **每一层都能单独测**。HAL 可以用假硬件做单元测试，
  后台程序可以在没有实机的情况下接入 [MuJoCo 仿真](#小机器人mujoco仿真)。
- **技术栈是主流选择**：CMake + C++17/Python + DDS，
  招人和接手成本都低。

**相比成熟产品还缺什么**（这些缺口在真实交付里都会变成需求）：

| 缺口 | 后果 | 补法 |
|---|---|---|
| WebRTC / gRPC | 没法从公网控制，也没有实时视频回传 | 先划清 RPC 边界，之后替换实现 |
| GStreamer、RTSP | 视频只能本机看，多路视频要自己搓编码 | 引入统一媒体流接口 |
| OTA 升级 | 改一版软件要人工上机，出错没法回滚 | A/B 分区 + 版本校验，优先级最高 |
| 可观测性 | 现场只能靠日志文件事后翻 | 加状态上报与指标导出 |

其中 **OTA 是最该早做的**：一台部署在客户现场的机器人，
每改一次参数都要人跑一趟，这个成本很快会超过开发本身的成本。

### 小机器人部署调试代码

#### 部署代码

部署代码从 [booster_gym 的 deploy 目录](https://github.com/BoosterRobotics/booster_gym/tree/main/deploy) 起步，重新组织了硬件封装，加入策略日志和模仿动作的策略（mimic policy）。

不同机器人的 SDK 由硬件封装层适配。想看接口和具体实现如何拆分，可以回到 [四层各自负责什么](#四层各自负责什么)。

#### 调试代码

用 [Streamlit](https://streamlit.io/) 按字段分组查看策略观测量。下面是原项目里启动调试工具的命令，需要本地有 `plot_policy_obs.py` 和对应的日志读取代码。

```text
streamlit run plot_policy_obs.py
```

![日志可视化工具按观测分组列出可选字段](/assets/feishu/humanoid-0-to-1-toolchain/fig-11.webp)

![同一时间轴上的两组观测量曲线](/assets/feishu/humanoid-0-to-1-toolchain/fig-12.webp)

---

### 小机器人客户端

基于前面的 [通信 SDK](#小机器人通讯sdk)，可以实现带控制功能的调试客户端。

![调试客户端同时显示状态曲线和控制选项](/assets/feishu/humanoid-0-to-1-toolchain/fig-13.webp)

另一种做法是在 Qt 里并排显示关节反馈驱动的模型和仿真画面，这样更容易看出左右腿映射或关节正方向的问题。

![Qt 客户端中的机器人模型与仿真画面对照](/assets/feishu/humanoid-0-to-1-toolchain/fig-14.webp)

---

### 最终效果

这次演示中，仿真和真机使用同一套 SDK 通信，切换时部署代码保持不变。实际调试时还要分别核对两端的数据更新频率、关节方向和限位。

![同一份 SDK 通讯，仿真直接切真机](/assets/feishu/humanoid-0-to-1-toolchain/video-02.mp4)

---

<div hidden data-study>
<!-- 前置：熟悉关节和坐标系，知道发布者会把一组状态打包发给订阅者。 -->
<!-- 路线：ros-sim / small-humanoid-consensus / joysonrobot_comm / IMU 采样时序 -->
<!-- 摘要@小型人形机器人研发0到1方案介绍：仿真和真机共用 SDK，先约定部署代码需要的字段与时序。 -->
<!-- 摘要@小机器人导出urdf展示：从零件和关节两级核查质量、惯量、父子关系和转轴方向。 -->
<!-- 摘要@小机器人通讯sdk：用 IDL 统一数据结构，再让 C++ 与 Python 解码同一条消息核对顺序和单位。 -->
<!-- 摘要@小机器人mujoco仿真：独立设置采样、控制和发布频率，逐包核对 IMU 数据是否更新。 -->
<!-- 摘要@小机器人真机后台程序：把硬件读写、状态传递和进程管理分开，梳理各层的职责与依赖。 -->
<!-- 摘要@小机器人部署调试代码：把策略观测与动作保存在同一条时间线上，方便回看一次运行。 -->
<!-- 摘要@小机器人客户端：客户端通过 SDK 查看状态和发送调试请求，核查通信接口。 -->
<!-- 摘要@最终效果：观察切换前后的消息与动作，区分接口兼容和动力学一致性。 -->
<!-- 讲解@dds_hz：1=每秒发布 500 个状态包，相邻两包相隔 2 毫秒。；2=IMU 每 2.5 毫秒更新一次，因此部分状态包会重复同一读数。；3=电机控制频率与发包频率相同，仍需要分别核对时刻。 -->
<!-- 对比@dds_hz：400⇒500 -->
<!-- 讲解@enable_shared_from_this：1-3=订阅器实例由共享指针管理，C++ 与 Python 需要约定好所有权。；4-5=构造函数接收并保存 Python 回调，消息到达后才需要调用它。；6-11=打开与关闭通信通道是两个独立动作。省略号处需要实际实现。；12-14=私有数据成员没有在这段接口示例里展开。；16-18=为 C++ 的订阅器绑定 Python 类名及共享指针持有方式。；19-21=向 Python 暴露以 handler 为参数的构造函数。；22=绑定打开通道的方法。；23-24=绑定关闭通道的方法，使调用者可以主动停止订阅。 -->
</div>
