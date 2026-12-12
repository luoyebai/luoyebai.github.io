---
title: 标定：相机与手眼
slug: camera-handeye-calibration
tags: [OpenCV, 相机标定, 手眼标定, 机器人, 视觉组教程]
summary: 用滑块观察深度怎样改变像素位置，运行相机标定脚本并检查留出图。把手眼结果接回坐标链，验证固定标定板的位置是否稳定。
featured: false
draft: false
archived: false
order: 6
collection: vision
---

# 相机跟着手走，标定板在基座中还静止吗？

--

- 把标定板固定在桌上，让机械臂换个姿态。
- 相机里的角点移动了，换算到机器人基座坐标系后，**同一个角点应回到原处**。

--

- 本课用 OpenCV 4.x 和 Python 3 做一次**眼在手上**的标定。
- 先从图像角点求出标定板相对相机的位姿。
- 再结合多组机械臂姿态，求出相机相对末端的安装位姿。

--

![相机说板子动了，板子说你先把手放下。](assets/docs/memes/bot-board.webp "机器人举着棋盘格标定板")

----
## 两次标定之间还差一个位姿

--

| 标定 | 输出 | 作用 |
|---|---|---|
| 相机内参 | K、畸变系数 | 连接相机三维坐标与像素 |
| 单帧目标位姿 | 目标到相机的变换 | 解释标定板相对相机的位置 |
| 手眼外参 | 相机到末端的固定变换 | 把视觉结果接到机器人坐标链 |

--

- 重新对焦、改变分辨率或裁剪图像后，复核内参。
- 相机支架移动过，就要复核手眼外参。

----
## 用明确记号避免方向混乱

--

`T_A_B` 是一个 4×4 齐次矩阵，把点的坐标**从 B 系变换到 A 系**。

--

```text
p_A = T_A_B · p_B
T_A_C = T_A_B · T_B_C
inverse(T_A_B) = T_B_A
```

--

- 把点写成齐次坐标 `[x, y, z, 1]`。
- 两段变换相乘时，检查相邻的坐标系标签是否相同。
- 长度统一用米，旋转要注明用矩阵、旋转向量还是四元数，并说明约定。

----
## 相机投影模型

--

先忽略畸变。在相机坐标系中选一个镜头前方的点，满足 `Zc > 0`。

--

```text
u = fx · Xc / Zc + cx
v = fy · Yc / Zc + cy
K = [[fx, 0, cx], [0, fy, cy], [0, 0, 1]]
```

--

- 焦距和主点坐标都以像素为单位。
- **一个像素无法唯一确定空间点**，还需要深度。
- 针孔镜头和鱼眼镜头的畸变模型不同，要选对应的接口。

----
## 同一个横向偏移，为什么越远越靠近主点？

--

- 设 `fx = 600 px`、`cx = 320 px`，点固定在光轴右侧 `0.1 m`。
- 图中只画出主点附近的一段横轴，虚线标出主点。
- 拖动滑块改变深度，观察投影点的横坐标。

--

```js run
const root = demo.root;
root.innerHTML = `
  <label>深度 Z（米）<input type="range" min="0.5" max="2" step="0.1" value="1"></label>
  <svg viewBox="0 0 400 74" role="img" aria-label="虚线是主点，圆点是投影位置">
    <path d="M8 36H392" stroke="currentColor" opacity=".35"/>
    <path d="M126 5V68" stroke="currentColor" stroke-dasharray="3 4"/>
    <path id="segment" stroke="var(--accent)" stroke-width="3"/>
    <circle cy="36" r="6" fill="var(--accent)"/>
    <text x="120" y="24" text-anchor="end" font-size="15" fill="currentColor">320 px</text>
  </svg>
  <output aria-live="polite"></output>`;
const depth = root.querySelector("input");
function project() {
  const z = depth.valueAsNumber;
  const u = 320 + 600 * 0.1 / z;
  const x = 126 + 2 * (u - 320);
  root.querySelector("circle").setAttribute("cx", x);
  root.querySelector("#segment").setAttribute("d", "M126 36H" + x);
  root.querySelector("output").textContent =
    `Z = ${z.toFixed(1)} m，u = ${u.toFixed(1)} px`;
}
depth.addEventListener("input", project);
project();
```

--

- 深度从 1 m 增至 2 m，横坐标从 380 px 变到 350 px。
- **相对主点的偏移量减半**，从 60 px 变到 30 px。

----
## 采集内参图像

--

选一块平整的标定板，记下**内角点**的列数、行数和方格边长。

--

- 移动标定板，让角点覆盖画面中心、边缘和四角。

--

- 改变倾角、距离和位置，别总在同一距离正对镜头。

--

- 各张图像保持相同的焦距、分辨率和对焦策略。

--

- 剔除严重模糊、遮挡或角点误检的样本，原图留作复查。

--

可以先拍约 20 张。验收时重点看视角和画面覆盖是否充分。

--

![同个角度连拍二十张，标定板只摆了一个姿势。](assets/docs/memes/cat-camera.webp "三花猫按下快门")

----
## 建立对应点

--

- 棋盘有 10 列、7 行方格，每格边长 25 mm。
- 去掉外边界，内部格线的交点共有 **9 列、6 行，也就是 54 个内角点**。

--

```python
import cv2
import numpy as np
pattern = (9, 6)
object_points = np.zeros((pattern[0] * pattern[1], 3), np.float32)
cols, rows = pattern
grid = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2)
object_points[:, :2] = grid * 0.025
```

--

- 每张有效图像都要把三维点和像素角点按相同顺序配对。
- [完整内参脚本](/assets/docs/camera-handeye-calibration/calibrate_camera.py) 会检测角点、核对尺寸、计算误差并保存参数。

----
## 运行内参实验

--

- 在新虚拟环境里运行 `python -m pip install "opencv-python>=4.8,<5"`。
- 把拟合图放进 `images/`，至少要有 5 张图能成功检出角点。
- 另留一张同分辨率的 `check.jpg`，放在脚本旁，**不要放入拟合目录**。

--

```bash
python calibrate_camera.py --images images --cols 9 --rows 6 --square 0.025 --output camera.npz
```

--

- 脚本输出总体和逐帧重投影 RMS，保存 `K`、`dist` 和图像尺寸等数据。
- RMS 的单位是像素，不能直接换算成末端的毫米误差。
- 先看高误差帧的原图，检查角点有无错序，再看采集视角是否过于集中。

----
## 留出独立图像验证

--

- 选用没参与拟合的图像，固定 K 和畸变系数。
- 逐张用 PnP 求出位姿，再把角点投回图像，与观测位置比较。

--

- 看误差是否集中在画面边缘，去畸变后直线是否仍然弯曲。
- 只靠删除高误差图降低拟合 RMS，可能掩盖覆盖不足或模型选错的问题。

--

- 缩放图像时，焦距和主点坐标也要按比例缩放。
- 如果还做了裁剪，要按裁剪区域的起点平移主点坐标。

----
## 把留出的图像交给 solvePnP

--

- 把以下代码接在创建 `object_points` 的代码后面。
- 确认运行目录中有 `camera.npz` 和 `check.jpg`。

--

```python
with np.load("camera.npz") as data:
    K, dist = data["K"], data["dist"]
    size = tuple(data["image_size"])
    if tuple(data["pattern"]) != pattern or not np.isclose(data["square_metres"], 0.025):
        raise ValueError("棋盘参数不一致")
gray = cv2.imread("check.jpg", cv2.IMREAD_GRAYSCALE)
if gray is None or gray.shape[::-1] != size:
    raise ValueError("检查文件路径与分辨率")
found, image_points = cv2.findChessboardCornersSB(gray, pattern)
if not found:
    raise ValueError("未检出完整棋盘")
ok, rvec, tvec = cv2.solvePnP(object_points, image_points, K, dist)
if not ok:
    raise RuntimeError('PnP failed')
R, _ = cv2.Rodrigues(rvec)
```

--

- 输出 `T_camera_target` 的方向为 **target → camera**。
- 三维点用米表示，平移向量 `tvec` 的单位也是米。

----
## 把角点投回原图

--

- 接着上一步，先确认所有角点都位于相机前方。
- 相减前，把两组像素坐标都整理成 **54 行、2 列**。
- 这样只比较同一对角点，避免数组广播把一个点与所有点相减。

--

```python
points_cam = R @ object_points.T + tvec.reshape(3, 1)
if np.any(points_cam[2] <= 0):
    raise ValueError("存在非正深度点")
uv, _ = cv2.projectPoints(object_points, rvec, tvec, K, dist)
error = uv.reshape(-1, 2) - image_points.reshape(-1, 2)
rms = np.sqrt(np.mean(np.sum(error ** 2, axis=1)))
print(f"RMS {rms:.3f} px")
```

--

- 留出图没参与内参拟合，但它的位姿仍由本图角点估计。
- 这里的 RMS 反映投影是否自洽。
- 要验证绝对精度，还得另找已知长度或位置作为参照。

----
## 眼在手上的坐标链

--

- 标定板固定在桌上，相机随机械臂末端移动。
- 每帧沿坐标链换算后，**同一点在基座中的位置应保持不变**。

--

```text
T_base_gripper(i) · T_gripper_camera · T_camera_target(i)
    = T_base_target  （应保持不变）
```

--

- 左边第一项来自机器人末端位姿，第三项来自视觉 PnP。
- 待求的是中间那项，即**相机到末端的固定变换**。
- 先查机器人接口给出的是 gripper → base 还是反向变换，不能只看变量名。

----
## AX = XB 从哪里来

--

- 机器人的末端位姿记作 `G_i = T_base_gripper(i)`。
- 标定板在相机中的位姿记作 `C_i = T_camera_target(i)`。
- 待求的固定变换为 `X = T_gripper_camera`。

--

```text
G_i X C_i = G_j X C_j
A = inverse(G_j) G_i
B = C_j inverse(C_i)
A X = X B
```

--

- 联立两帧的方程，就能消去标定板相对基座的固定位姿。
- 只做平移，或只绕同一根轴旋转，提供的约束都不够。
- 采集时要**绕多根不平行的轴旋转**，覆盖不同姿态。

----
## 调用手眼接口

--

- 每帧记录机器人和标定板各自的旋转矩阵与平移向量。
- 传入接口前，核对四个列表的长度和帧顺序是否一致。

--

```python
R_cam2gripper, t_cam2gripper = cv2.calibrateHandEye(
    R_gripper2base, t_gripper2base,
    R_target2cam, t_target2cam,
    method=cv2.CALIB_HAND_EYE_PARK)
```

--

- 接口返回 `T_gripper_camera`，这段代码不含机器人采集驱动。
- 等机械臂停稳再拍照，图像与机器人位姿按同一时刻配对。
- 否则运动中的时间偏差会影响空间外参。

--

- **每帧的标定板原点和轴方向必须一致。**
- 对称棋盘的角点顺序可能翻转，可标记方向或选带唯一标识的标定板。
- 采集后再检查相邻位姿有没有异常跳变。

----
## 验证比“返回矩阵”更重要

--

- 选一组未参与求解的新姿态，逐帧计算 `H_i = G_i X C_i`。
- 以首帧为参照，计算相对变换 `D_i = inverse(H_0) H_i`。
- 标定板保持静止时，**`D_i` 应接近单位矩阵**。

--

- 取 `D_i` 最后一列的前三项，求向量长度再乘 1000，得到毫米偏差。
- 例如 `[0.003, 0.004, 0]` 米，对应 **5 mm** 的平移偏差。
- 旋转偏差取 `cv2.Rodrigues(D_i[:3, :3])[0]` 的模长，单位为弧度。

--

- 再用独立目标核验视觉点在 base 坐标系中的位置，记录毫米误差和角度误差。
- 若只有训练姿态误差小，先查姿态覆盖和运动退化。
- 再核对时间同步、标定板尺寸和机器人运动学误差。

--

眼在手外时，相机固定在机械臂外部，坐标链变了，要重新核对输入方向。

----
## 练习与答案

--

方格实际边长是 25 mm，错填成 25 m 会怎样？

--

- 边长放大 **1000 倍**，PnP 估计的平移量也随之放大 1000 倍。
- 机器人仍按实际米数报告平移，手眼标定的两组数据就对不上了。
- 重投影误差却可能依然很小，所以还要单独核验尺度。

--

参考：[OpenCV 相机与手眼标定接口](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html)、[相机标定教程](https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html)。
