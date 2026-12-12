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

桌上的标定板没动。机械臂换个姿态，图像里的角点移动了，换算到基座坐标系后却应回到原处。

--

本课用 OpenCV 4.x 和 Python 3 做一次**眼在手上**的标定。

先从角点算出标定板相对相机的位姿，再结合多组机械臂姿态，求出相机相对末端的位置和朝向。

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

用 `[x, y, z, 1]` 表示点的齐次坐标。两段变换相乘时，先看中间的坐标系标签能不能对上。

长度统一用米。旋转可以用矩阵、旋转向量或四元数表示，要说明具体约定。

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

焦距和主点坐标都以像素为单位。反过来，想从一个像素确定空间点，还缺一个量，就是**深度**。

实际处理图像时，针孔镜头和鱼眼镜头要选用各自的畸变模型和接口。

----
## 同一个横向偏移，为什么越远越靠近主点？

--

设 `fx = 600 px`、`cx = 320 px`，让点始终位于光轴右侧 `0.1 m`。

图中只画了主点附近的一段横轴，虚线标出主点。拖动滑块改变深度，看看投影点的横坐标怎么变。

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

深度从 1 m 增至 2 m，横坐标从 380 px 变成 350 px。**减半的是相对主点的偏移量**，它从 60 px 缩到 30 px。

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

棋盘有 10 列、7 行方格，每格边长 25 mm。去掉外边界，内角点就只有 9 列、6 行，共 **54 个**。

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

每张图的像素角点与板面三维点要按**同一顺序**配对。

[完整内参脚本](/assets/docs/camera-handeye-calibration/calibrate_camera.py) 会检测角点、核对尺寸、计算误差并保存参数。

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

脚本保存 `K`、`dist` 和图像尺寸，输出总体和逐帧重投影 RMS。像素误差不能直接换算成末端的毫米误差。

先调出误差较大的原图检查角点顺序，再看采集视角是否过于集中。

----
## 留出独立图像验证

--

固定 K 和畸变系数，用 PnP 逐张求出留出图的位姿。把角点投回图像，和实际观测位置对比。

--

留意误差是否集中在画面边缘，去畸变后直线是否仍然弯曲。

如果只为降低拟合 RMS 就删掉高误差图，反而可能掩盖覆盖不足或模型选错的问题。

--

图像缩放了，焦距和主点坐标也要按比例缩放。若还做了裁剪，主点坐标要减去裁剪区域的起点坐标。

----
## 把留出的图像交给 solvePnP

--

把下面的代码接在创建 `object_points` 的代码后面。运行前确认目录里有 `camera.npz` 和 `check.jpg`。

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

输出 `T_camera_target` 的方向是 **target → camera**。三维点用米表示，所以平移向量 `tvec` 的单位也是米。

----
## 把角点投回原图

--

确认所有角点都在相机前方后，把两组像素坐标整理成 54 行、2 列再相减，避免数组广播造成错配。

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

留出图没有参与内参拟合，但它的位姿仍来自本图角点。因此这里的 RMS 只能检验投影是否自洽。

要评估绝对测量精度，还需要独立的已知长度或位置作参照。

----
## 眼在手上的坐标链

--

标定板固定在桌上，相机随末端移动。沿坐标链换算后，**同一点在基座中的位置应保持不变**。

--

```text
T_base_gripper(i) · T_gripper_camera · T_camera_target(i)
    = T_base_target  （应保持不变）
```

--

左边第一项是机器人末端位姿，第三项由 PnP 算出。中间那项就是要找的**相机到末端的固定变换**。

先查机器人接口给的是 gripper → base 还是反向变换，别只凭变量名判断。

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

联立两帧的方程，标定板相对基座的固定位姿就消去了。

只做平移或只绕同一根轴转动，约束都不够。采集时要**绕多根不平行的轴旋转**，覆盖不同姿态。

----
## 调用手眼接口

--

逐帧记录机器人和标定板各自的旋转矩阵与平移向量。调用接口前，核对四个列表的长度和帧顺序。

--

```python
R_cam2gripper, t_cam2gripper = cv2.calibrateHandEye(
    R_gripper2base, t_gripper2base,
    R_target2cam, t_target2cam,
    method=cv2.CALIB_HAND_EYE_PARK)
```

--

接口返回 `T_gripper_camera`。这段代码只演示接口调用，不含机器人采集驱动。

等机械臂停稳再拍照，把图像和同一时刻的机器人位姿配对，避免时间偏差影响外参。

--

对称棋盘的角点顺序可能翻转，导致标定板的原点和轴方向在不同帧里对不上。

可以标记方向或选用带唯一标识的标定板，采集后再检查相邻帧的位姿有没有异常跳变。

----
## 验证比“返回矩阵”更重要

--

选取未参与求解的新姿态，逐帧计算 `H_i = G_i X C_i`，再求相对首帧的变换 `D_i = inverse(H_0) H_i`。

标定板静止时，**`D_i` 应接近单位矩阵**。

--

- 平移偏差取 `D_i` 最后一列前三项的向量长度，乘 1000 换算为毫米。例如 `[0.003, 0.004, 0]` 米对应 5 mm。
- 旋转偏差取 `cv2.Rodrigues(D_i[:3, :3])[0]` 的模长，单位为弧度。

--

再选一个独立目标，验证视觉点在 base 坐标系中的位置，记录毫米误差和角度误差。

若只有训练姿态误差小，先查姿态覆盖和运动退化，再核对时间同步、标定板尺寸和机器人运动学误差。

--

眼在手外时，相机固定在机械臂外部，坐标链变了，要重新核对输入方向。

----
## 练习与答案

--

方格实际边长是 25 mm，错填成 25 m 会怎样？

--

PnP 估计的平移随边长一起放大 **1000 倍**，就和机器人按实际米数报告的平移对不上了。

这时重投影误差仍可能很小，所以还得单独核验尺度。

--

参考：[OpenCV 相机与手眼标定接口](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html)、[相机标定教程](https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html)。
