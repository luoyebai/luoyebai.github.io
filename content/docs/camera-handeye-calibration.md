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

把标定板固定在桌上。机械臂换一个姿态，相机里的角点会移动，但把它们换算到机器人基座坐标系后，同一个角点应回到原处。


--

用 OpenCV 4.x 和 Python 3 做一次**眼在手上**的标定。先从像素求出板相对相机的位姿，再用多组机器人姿态求相机相对末端的安装关系。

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

镜头重新对焦、图像尺寸或裁剪区域变化后，要复核内参。相机支架移动后，要复核手眼外参。

----
## 用明确记号避免方向混乱


--

记 `T_A_B` 为“把 B 坐标变换到 A 坐标”的 4×4 齐次矩阵。


--

```text
p_A = T_A_B · p_B
T_A_C = T_A_B · T_B_C
inverse(T_A_B) = T_B_A
```


--

其中点使用齐次形式 `[x, y, z, 1]`。
组合前检查中间坐标标签是否相同；长度统一使用米，旋转明确使用矩阵、旋转向量或四元数及其约定。

----
## 相机投影模型


--

在相机坐标系中取一个位于镜头前方的点，令 `Zc > 0`。先忽略畸变。


--

```text
u = fx · Xc / Zc + cx
v = fy · Yc / Zc + cy
K = [[fx, 0, cx], [0, fy, cy], [0, 0, 1]]
```


--

焦距和主点以像素计。透视投影需要深度，单个像素不能唯一确定空间点。
普通针孔与鱼眼使用的畸变模型不同，应按镜头选接口。

----
## 同一个横向偏移，为什么越远越靠近主点？

--

设 `fx = 600 px`、`cx = 320 px`，点始终在光轴右侧 `0.1 m`。拖动滑块改变深度，看看它在图像上的横坐标。虚线标出主点，图中只画了附近的一段横轴。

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

深度从 1 m 变成 2 m，横坐标从 380 px 变为 350 px。减半的是相对主点的偏移量，从 60 px 变成 30 px。

----
## 采集内参图像


--

使用平整标定板，记录**内角点**的列数、行数与方格边长。


--

- 覆盖图像中心、边缘和角落。

--

- 改变倾角、距离和位置，避免全部正对且距离相同。

--

- 保持焦距、分辨率和对焦策略一致。

--

- 排除严重模糊、遮挡和错误角点；保留原图供复查。


--

可以从二十张左右的多姿态图像开始，但有效覆盖比固定张数更重要。

--

![同个角度连拍二十张，标定板只摆了一个姿势。](assets/docs/memes/cat-camera.webp "三花猫按下快门")

----
## 建立对应点


--

棋盘有 10 列、7 行方格，每格边长 25 mm。去掉外边界，相邻格线在内部相交得到 9 列、6 行，共 54 个角点。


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

每张有效图像配对一组板面三维点与同序像素角点。
本课提供 [完整内参脚本](/assets/docs/camera-handeye-calibration/calibrate_camera.py)：检测、校验尺寸、计算误差并保存参数。

----
## 运行内参实验


--

在新虚拟环境中运行 `python -m pip install "opencv-python>=4.8,<5"`，再把拟合图放进 `images/`。另留一张同分辨率的 `check.jpg`，放在脚本旁边，避免参与拟合。脚本至少需要 5 张成功检出角点的图片。


--

```bash
python calibrate_camera.py --images images --cols 9 --rows 6 --square 0.025 --output camera.npz
```


--

输出总体 RMS、逐帧重投影 RMS，并保存 `K`、`dist`、图像尺寸等数据。
RMS 的单位是像素，无法直接换成末端的毫米误差。先找出误差偏大的原始图像，再看是否有角点错序或视角过于集中。

----
## 留出独立图像验证


--

用未参与内参拟合的标定板图像，固定 K 与畸变，通过 PnP 估计每张图的位姿，再比较观测角点与重投影。


--

检查误差在画面边缘是否明显变大，并看直线去畸变后的形状。
仅删除高误差图以压低训练 RMS，可能掩盖覆盖不足或模型不适合的问题。


--

图像缩放需相应缩放焦距与主点；裁剪还需平移主点坐标。

----
## 把留出的图像交给 solvePnP


--

在前面创建 `object_points` 的代码后接上这一段。运行目录里需要 `camera.npz` 和 `check.jpg`。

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

输出表示 **target → camera**，即 `T_camera_target`。三维点以米为单位，`tvec` 也用米。

----
## 把角点投回原图

--

把下面的代码接在上一步后面。先检查所有角点是否在相机前方。相减之前把两组像素坐标都整理成 54 行、2 列，避免数组广播把每个点与所有角点比较。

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

留出图没有参与内参拟合，但这张图的位姿仍由它自己的角点估计。这个 RMS 检查投影是否自洽。要评估绝对测量精度，还需另一个已知长度或位置作参照。

----
## 眼在手上的坐标链


--

标定板固定，相机固定在末端。每帧满足：


--

```text
T_base_gripper(i) · T_gripper_camera · T_camera_target(i)
    = T_base_target  （应保持不变）
```


--

已知机器人末端位姿与视觉 PnP 位姿，未知中间固定变换。
必须确认机器人接口给的是 gripper→base 还是反方向；不要只按变量名猜测。

----
## AX = XB 从哪里来


--

令 `G_i = T_base_gripper(i)`，`C_i = T_camera_target(i)`，未知 `X = T_gripper_camera`。


--

```text
G_i X C_i = G_j X C_j
A = inverse(G_j) G_i
B = C_j inverse(C_i)
A X = X B
```


--

成对运动消去了固定标定板在 base 中的位姿。
只有平移、或所有旋转都绕同一轴，会造成信息不足；应采集多个非平行旋转轴与丰富姿态。

----
## 调用手眼接口


--

对每帧保存对应的旋转矩阵和平移向量列表，长度与顺序必须一致：


--

```python
R_cam2gripper, t_cam2gripper = cv2.calibrateHandEye(
    R_gripper2base, t_gripper2base,
    R_target2cam, t_target2cam,
    method=cv2.CALIB_HAND_EYE_PARK)
```


--

输出正是 `T_gripper_camera`。这是数据接口片段，不包含机器人采集驱动。
拍照时等待机器人稳定，配对同一时刻的位姿，避免运动延迟混入空间外参。


--

所有帧还必须使用同一个标定板原点与轴方向。对称棋盘可能出现角点顺序翻转，手眼采集应标记方向或使用带唯一标识的标定板，并检查位姿连续性。

----
## 验证比“返回矩阵”更重要


--

对未参与求解的新姿态计算 `H_i = G_i X C_i`。取第一帧为参照，算相对变换 `D_i = inverse(H_0) H_i`。如果标定板保持静止，`D_i` 应接近单位矩阵。

--

平移偏差用 `D_i` 最后一列前三项的长度，乘 1000 换算为毫米。若三项是 `[0.003, 0.004, 0]` 米，偏差就是 5 mm。旋转偏差可取 `cv2.Rodrigues(D_i[:3, :3])[0]` 的模长，单位为弧度。


--

再用独立目标验证视觉点变换到 base 的位置，记录毫米误差与角度误差。
如果只有训练姿态好，检查覆盖、退化、时间同步、板尺寸和机器人运动学误差。


--

眼在手外的固定相机拓扑不同，不能原样套用上面的输入方向。

----
## 练习与答案


--

把方格边长从 25 mm 错填为 25 m，会发生什么？


--

**答案**：尺度扩大 1000 倍，PnP 平移也按该尺度变化；若机器人平移仍用米，手眼数据不再一致。
重投影误差仍可能很小，因此低像素误差不能证明尺度正确。


--

参考：[OpenCV 相机与手眼标定接口](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html)、[相机标定教程](https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html)。
