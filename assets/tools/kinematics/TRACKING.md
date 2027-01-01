# UR5e 末端轨迹跟踪

[luoyebai/TinyMPC-portable](https://github.com/luoyebai/TinyMPC-portable/tree/3588f0283cfb198c154312cab8f86ad22aa30ac8) 的 C++ 求解器与 `tracker.cpp` 一起编译为 `tracker.mjs` 和 `tracker.wasm`。使用随仓库提供的 Eigen。与 G2 实验共用 [TinyMPC 的 MIT 许可](../g2-mpc/licenses/TinyMPC-MIT.txt)、[Eigen MPL 2.0](../g2-mpc/licenses/Eigen-MPL2.txt) 和 [Emscripten 运行时许可](../g2-mpc/licenses/emscripten.txt)。

A 到 B、B 到 C 各占总时长的一半，每一段为五次插值。两次求解均以起点和零速度初始化，采用独立的 X、Y、Z 二阶积分器，每轴限制加速度。预瞄组用后续 15 步目标，另一组在整个窗口内保持当前参考值。每次只应用第一个输入，20 ms 后重新求解。显示时以 UR5e 的法兰朝下逆解求各关节角，误差按实际几何末端与原路径目标的三维距离计算，包含工作空间边界造成的误差。

这是末端质点模型。没有仿真电机、负载、碰撞和实机通信。机器人外观与关节来源见 [Menagerie 模型说明](robots/SOURCES.md)。

复现时启用 Emscripten 4.0.22，在源码仓库根目录执行以下命令。常规构建直接复制已生成的模块。

```sh
python tools/compile-ur5e.py <TinyMPC-portable 的目录>
node --test tools/test-ur5e.mjs
```
