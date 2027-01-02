# UR5e 避障实验的模型和规划器

## 规划器

- [arm-motion-planner](https://github.com/luoyebai/arm-motion-planner) 提供 C++17 实现与浏览器接口。[runtime.json](runtime.json) 记录实际源码提交和文件校验值，[LICENSE.txt](LICENSE.txt) 为 MIT 许可。OMPL 仅用在独立对照测试里。
- `armplan-core.wasm` 和 `armplan-core.mjs` 由 Emscripten 4.0.22 生成。`armplan.mjs` 是输入、输出和回放接口。三者随页面版本一起加载，Worker 内计算，不发送场景到服务器。
- Emscripten 构建依赖沿用站内的 [Emscripten](../g2-mpc/licenses/emscripten.txt)、[作者名单](../g2-mpc/licenses/emscripten-authors.txt)、[musl](../g2-mpc/licenses/musl.txt)、[libc++](../g2-mpc/licenses/libcxx.txt)、[libc++abi](../g2-mpc/licenses/libcxxabi.txt) 与 [compiler-rt](../g2-mpc/licenses/compiler-rt.txt) 许可文本。

## 机械臂

- 碰撞体与关节来自 [MuJoCo Menagerie 的 UR5e](https://github.com/google-deepmind/mujoco_menagerie/tree/75baad4273c9baa79bbafd158a96098831a96b3a/universal_robots_ur5e)，版权归 ROS Industrial Consortium，保留 [BSD 三条款许可](../kinematics/robots/ur5e-LICENSE.txt)。规划器补了固定基座，法兰圆柱用胶囊包住。展示模型复用[三维运动学中的 UR5e](../kinematics/robots/ur5e.glb)和 [Three.js](../../vendor/three/LICENSE)。
- [模型与规划器的交叉核对](https://github.com/luoyebai/arm-motion-planner/tree/main/results)使用另外安装的 MuJoCo。读者访问实验不需要下载完整物理引擎。

## 更新与复现

日常构建只用站内文件。在博客根目录运行 `python tools/sync-arm-planner.py` 检查固定文件，可直接用 `node --test tools/test-arm-planner.mjs` 验证默认工位。

升级时，在单独的仓库检出需要的提交，激活 emsdk，执行 `python web/build.py`。再回博客根目录执行下面两步。脚本会先跑上游测试，然后同步三个运行文件和许可，最后更新固定版本记录。

```sh
python tools/sync-arm-planner.py --from-build ../arm-motion-planner
node --test tools/test-arm-planner.mjs
```

`state.mjs` 负责从厘米、毫米和百分比换算到 m、rad、s。前三个场景导出的 JSON 可以直接交给源码库的 `web/replay.mjs`。导出的 CSV 里 `trajectory` 是规划结果，`reference`、`raw` 用于对照，`alternative` 是另一种可行时序，`rejectedBrake` 是没有通过的刹车预演。先读 `status`，只有 `ok` 表示到达目标。

实时往返使用 `shuttle-worker.mjs`。两个独立的规划器实例同时推进 10 ms，收到同一组挡板目标。导出最近 30 秒的 CSV 时，`requested` 列记录目标，`flow`、`stop` 分别记录边走边改和先停再算两组的实际状态。`limited` 标记挡板保护。挡板移动受限时应分别核对两组实际位置。完整用例和独立复查见[实时往返记录](https://github.com/luoyebai/arm-motion-planner/blob/main/results/README.md#实时往返)。
