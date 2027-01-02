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

![换个角度再拍，标定板在基座坐标系里的位置变了吗？](assets/docs/brand/opencv.png "OpenCV 标志")

----
## 看到一个角点，离算出它的位置还差几步？

--

假设相机装在机械臂末端，棋盘固定在桌上。机器人要知道棋盘在哪里，先回答三个问题。

--

| 问题 | 用什么求 | 得到什么 |
|---|---|---|
| 空间里的点会落在哪个像素？ | 相机标定 | 内参矩阵 K 和畸变系数 |
| 这张照片里的棋盘相对相机在哪儿？ | 单帧位姿估计 PnP | 棋盘到相机的变换 |
| 相机固定在手腕的什么位置？ | 手眼标定 | 相机到末端的变换 |

--

- 换分辨率、裁剪画面或重新对焦，复核内参。
- 松过相机支架，即便照片依然清晰，也得复核手眼外参。

----
## 变换方向，看下标怎么读

--

`T_A_B` 把点的坐标**从 B 系换到 A 系**。它是一个 4 × 4 矩阵。点写成列向量 $[x,y,z,1]^\mathsf{T}$。

--

$$
\begin{aligned}
p_A &= T_{AB}\,p_B \\
T_{AC} &= T_{AB}\,T_{BC}
\end{aligned}
$$

--

1. 点在 C 里，从右往左读。先经过 $T_{BC}$ 到 B，再经过 $T_{AB}$ 到 A。
2. 从 A 回 B，用逆矩阵 $T_{BA}=T_{AB}^{-1}$。
3. 所有长度统一用米。使用旋转向量或四元数时，先核对约定。

--

[在三维视图里试一下](/lab/kinematics/)，把 C 挂在 B 下，转动 B，观察点 P 在 A 里的读数。实验室界面用厘米。

----
## 同一个像素，可能对应多远的点？

--

暂时忽略畸变。把相机前方的点 $(X_c,Y_c,Z_c)$ 投到图像上，深度 $Z_c>0$。

--

$$
\begin{aligned}
u &= f_x\frac{X_c}{Z_c}+c_x \\
v &= f_y\frac{Y_c}{Z_c}+c_y
\end{aligned}
$$

--

- 焦距 $f_x=600$ 像素，主点横坐标 $c_x=320$。点在光轴右侧 0.1 m，深度 1 m，算得 $u=380$。
- 把横向距离和深度同时变成两倍，比例没变，$u$ 仍是 380。竖直方向同理。**知道像素，还缺深度。**

--

$$
K=\begin{bmatrix}f_x & 0 & c_x\\0 & f_y & c_y\\0&0&1\end{bmatrix}
$$

真实图像还要处理畸变。针孔和鱼眼镜头应选对应的模型和接口。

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
## 拍 20 张正面的棋盘，够吗？

--

波奇把棋盘举在画面中央，连拍 20 张。照片很多，角点却都落在差不多的位置，画面边缘几乎没测到。

**换位置，也换角度。** 把板移向四角，左右倾斜，换几个距离。每张都要看清完整的内角点。

![同一块板，多拍几个不同的角度](assets/docs/lessons/bocchi-calibrate.webp "波奇把平整的黑白棋盘倾斜举在相机镜头前")

--

1. 拍照前先**数清内角点**的列数和行数，量好方格边长。固定焦距、分辨率和对焦设置。
2. 先拍约 20 张，翻一遍照片，看看**中心、边缘和四角**有没有漏掉的地方。
3. 保留原图，标定时**剔除坏样本**，比如棋盘模糊、被遮挡或角点找错的照片。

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
## 手在动，桌上的棋盘会跟着动吗？

--

标定板固定在桌上，相机装在手腕上。把同一角点换算到基座坐标系，两次读数应该接近。

--

$$
T_{\mathrm{base,board}}=G_i\,X\,C_i
$$

--

从右往左读这条链，`i` 表示第几次拍照。

1. $C_i$ 把点从**棋盘坐标系变到相机坐标系**。用照片里的角点和 PnP 算出它。
2. $X$ 把点从**相机变到末端**。支架把两者固定在一起，这个不变的量就是我们要标定的。
3. $G_i$ 把点从**末端变到基座**。从机器人读取，接口给的方向相反就先求逆。

--

刚才为算内参可以移动棋盘。从这一步开始，**固定棋盘，只动机械臂**。

----
## 两张照片，怎么写出 AX = XB？

--

**第一步，写两次。** 用第 $i$ 帧和第 $j$ 帧算出的棋盘位姿应该相同。

$$
G_i X C_i = G_j X C_j
$$

--

**第二步，整理等式。** 左乘 $G_j^{-1}$，右乘 $C_i^{-1}$。顺序不能换。

$$
\underbrace{G_j^{-1}G_i}_{A}\,X = X\,\underbrace{C_j C_i^{-1}}_{B}
$$

--

**第三步，多拍几组。** 一对照片只给出一组相对运动。只平移或绕同一根轴转，约束不够。

采集时要绕多根不平行的轴旋转，再把这些数据放在一起求解。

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
## 算出矩阵以后，怎样知道准不准？

--

1. 用几个新姿态再拍几张，**这批照片不参与求解**。逐张计算棋盘在基座中的位姿 $H_i=G_i X C_i$。
2. 每张都**和第一张比**，算出 $D_i=H_0^{-1}H_i$。棋盘一直没动，结果应该接近单位矩阵。
3. 具体差多少？把**位置偏差**和**角度偏差**分开算。

--

- 平移看最后一列的前三项。比如 `[0.003, 0.004, 0]` 米，向量长度就是 **5 mm**。
- 旋转看 `cv2.Rodrigues(D_i[:3, :3])[0]` 的模长，单位为弧度。

--

再用位置已知的独立目标核对绝对误差。偏差大时，检查姿态覆盖、对时、格子尺寸和机器人运动学。

如果相机固定在手外，坐标链也要跟着改。

----
## 练习与答案

--

方格实际边长是 25 mm，错填成 25 m 会怎样？

--

PnP 估计的平移随边长一起放大 **1000 倍**，就和机器人按实际米数报告的平移对不上了。

这时重投影误差仍可能很小，所以还得单独核验尺度。

--

参考：[OpenCV 相机与手眼标定接口](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html)、[相机标定教程](https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html)。
