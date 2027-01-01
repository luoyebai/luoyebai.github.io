# 三维运动学模型

来源为 Google DeepMind [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/75baad4273c9baa79bbafd158a96098831a96b3a)。两个模型均为 BSD-3-Clause。每份 GLB 内嵌原始版权声明和许可，旁边还保留了原始许可文件。

- [Unitree Go2](https://github.com/google-deepmind/mujoco_menagerie/tree/75baad4273c9baa79bbafd158a96098831a96b3a/unitree_go2) · [Unitree Robotics 许可](go2-LICENSE.txt)
- [Universal Robots UR5e](https://github.com/google-deepmind/mujoco_menagerie/tree/75baad4273c9baa79bbafd158a96098831a96b3a/universal_robots_ur5e) · [ROS Industrial Consortium 许可](ur5e-LICENSE.txt)

转换使用原始 MJCF 和 OBJ，保留刚体层级与固定变换，精简三角网格，按原材质分区重新设置颜色和粗糙度。GLB 的长度单位为米。加载时转成厘米，恢复 Z 轴向上的实验室坐标。

在仓库根目录执行 `python tools/pack-kinematics.py <mujoco_menagerie 目录>` 可重新打包。使用 Python 3.13、NumPy、SciPy、trimesh 5.2.6 和 fast-simplification 0.2.0。只需要上述提交里的两个模型子目录。正常构建、部署与网页访问均不下载原始网格。

UR5e 固定法兰朝向，求底座朝前时的两个肘部解。Go2 的髋侧摆角为零，机体坐标原点高度为 34 cm。每条小腿使用 MJCF 里半径为 2.2 cm 的触地球，球心相对小腿坐标原点向后偏 0.2 cm、向下偏 21.3 cm。本实验演示几何运动与接触计划，不含碰撞检测、动力学平衡和实机控制。
