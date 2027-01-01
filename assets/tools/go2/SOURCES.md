# Go2 驾驶挑战

首页、实验室和单独的挑战页共用一套仿真。预览图取自这一仿真中的两个状态。开始后，浏览器在独立 Worker 中运行 ONNX Runtime Web 和 MuJoCo，Three.js 读取浮动基座的位置、四元数和 12 个关节角。全程不发送实机命令。

## 模型

训练策略、归一化统计、碰撞与惯性参数取自 [Safe Robotics Lab · go2_atomic_skills](https://github.com/SafeRoboticsLab/go2_atomic_skills/tree/ce0169d179525c72c712df8e62475e2a0536d124)，保留了 [MIT 许可](policies/LICENSE.txt)。三组权重由该项目提供。Unitree 是机器人型号所属的厂商。

| 用途 | 上游文件 | 网页文件 | 输入维数 |
| --- | --- | --- | --- |
| 行走、转弯和助跑 | walker_actor.pt 与 walker_norm.npz | policies/walk.onnx | 47 |
| 12 cm 窄沟 | jump_actor_w12.pt 与 jump_norm_w12.pt | policies/narrow.onnx | 1175 |
| 30 cm 宽沟 | jump_actor_hando_w30.pt 与 jump_norm_hando_w30.pt | policies/wide.onnx | 1175 |

ONNX 包含归一化、前馈网络、输出钳位和三倍控制增益。每个目标角为默认角加上输出的四分之一。跳跃策略使用 5 帧历史，按观测项分别堆叠，含 17 × 11 个地形高度读数。地形是平面或者两块相隔 12 或 30 厘米的平台，沟底比台面低 1 米。高度通过与这些平面的交点直接计算。

`go2.xml` 从上游的 `go2_atomic_skills/assets/go2_mjcf/go2.xml` 保留碰撞体、刚体惯性和传感器，移除可视网格并加入位置执行器。每 20 ms 选择一次策略并推理，执行 4 个 5 ms 的 MuJoCo 步。玩家在绿区内发出请求，临近沟边交接，随后切回行走。这里使用定时交接，没有使用上游的价值网络。能否通过取决于仿真结果。12 cm 窄沟有时仅靠行走也能跨过。

可视网格复用 [MuJoCo Menagerie 中的 Unitree Go2](../kinematics/robots/SOURCES.md) 和 [BSD-3-Clause 许可](../kinematics/robots/go2-LICENSE.txt)。游戏使用米，运动学实验使用厘米。

## 本地运行时

- [ONNX Runtime Web 1.31.1](https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz) 的 `dist/ort.wasm.min.mjs`、`dist/ort-wasm-simd-threaded.mjs` 和 `dist/ort-wasm-simd-threaded.wasm`。仅启用单线程 WASM。[MIT](../../vendor/onnx/LICENSE) 和 [第三方声明](../../vendor/onnx/ThirdPartyNotices.txt) 取自 [微软的 v1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1)。
- npm 包校验值为 `sha512-5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==`。
- [MuJoCo 3.14.0](../../vendor/mujoco/PROVENANCE.md) 与 [Three.js](../../vendor/three/SOURCES.md) 复用站内已有资源。

## 复现

在源码仓库根目录执行下列命令。使用 CPU 版 PyTorch、NumPy、ONNX 和 ONNX Runtime。导出器仅解析固定校验值的模型、统计文件和 XML，不导入外部项目的代码。每份 ONNX 用 128 个样本和 PyTorch 前向计算对照。

```sh
python tools/pack-go2-policies.py <go2_atomic_skills 的目录>
node --test tools/test-go2.mjs
```
