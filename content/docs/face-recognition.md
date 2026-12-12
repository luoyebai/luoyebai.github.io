---
title: 人脸检测与特征比对
slug: face-recognition
tags: [OpenCV, 图像处理, 人脸识别, 视觉组教程]
summary: 用 OpenCV 在本地图片上画出人脸框，区分检测和比对。拖动阈值观察两类错误，理解怎样从同人对和异人对分别计算错误率。
featured: false
draft: false
archived: false
order: 4
collection: vision
---

# 从人脸框到相似度分数


--

一张照片上画出了两个人脸框。只看这两个框，能知道照片里的人是谁吗？

我们先用 OpenCV 4.x 在本地检测人脸，再用一组模拟分数，看看比对时为什么会认错人。


--

检测练习请用本人或已获授权的照片。阈值实验**只用数字**，无需上传照片、采集人脸特征或建库。

--

![我只学过画人脸框，怎么还考我认人？](assets/docs/memes/bot-search.webp "机器人拿着照片辨认小猫")

----
## 图像的形状与类型


--

<!--fig:image-pixels-->


--

常见的 8 位彩色图像用 `uint8` 数组存储，形状是 `(高, 宽, 3)`，每个分量取值 0–255。

灰度图通常只有 `(高, 宽)` 两维。有些彩色图还带 alpha 通道，浮点或 16 位图像的取值范围也会不同。


--

OpenCV 的 `imread` 默认按 BGR 读彩色图。**留意宽高顺序**，取像素用 `img[y, x]`，调用 `resize` 则传 `(宽, 高)`。

----
## 安装一个 OpenCV 包


--

在新的虚拟环境中安装 OpenCV 4.x，确保后面的 `cv2.CascadeClassifier` 示例使用同一套接口。


--

```bash
python -m pip install "opencv-python>=4.8,<5"
python -c "import cv2; print(cv2.__version__)"
```


--

`opencv-python`、`opencv-contrib-python` 和各自的 headless 版本都用 `cv2` 这个名字，所以**同一环境只装一个包**。

本课使用的版本已在主模块中提供 SIFT。需要额外的 contrib 模块时，再换用对应的包。

----
## 读入与处理时检查失败


--

```python
import cv2
image = cv2.imread('input.jpg')
if image is None:
    raise FileNotFoundError('Cannot read input.jpg')
gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
blurred = cv2.GaussianBlur(gray, (5, 5), 0)
edges = cv2.Canny(blurred, 80, 160)
if not cv2.imwrite('edges.png', edges):
    raise OSError('Cannot write edges.png')
```


--

这段程序读图失败时会抛出 `FileNotFoundError`，写入失败时会抛出 `OSError`。

打开 `edges.png` 看看。灰度变化明显的地方会出现亮线，背景轮廓也可能很亮。**单凭边缘无法确定人脸位置**。

----
## 灰度化并非所有模型的第一步


--

灰度转换常用的近似公式为 `Y = 0.299R + 0.587G + 0.114B`。

灰度化会丢失色彩，适合只用亮度的算法。深度模型应沿用训练时的通道顺序、归一化方式和尺寸。


--

如果模型训练时接收的是 RGB 图像，推理时也要**保留三个颜色通道**，别为了提速改成灰度输入。

--

![训练看的是彩照，考试只发黑白复印件？](assets/docs/memes/bot-selfie.webp "机器人展示自己的彩色照片")

----
## 图像处理不只有卷积


--

<!--fig:conv-kernel-->


--

线性滤波按图中核的权重对邻域像素求和。OpenCV 的 `filter2D` 做相关运算，**不会自动翻转核**。

中值滤波、形态学、几何变换和直方图方法各有自己的规则，光靠换核无法实现所有这些操作。


--

下面的滤波结果可能为负，所以用浮点数保存。如果用 `uint8`，负值就会被截到零。


--

```python
import numpy as np
kernel = np.array([[0, -1, 0], [-1, 4, -1], [0, -1, 0]], dtype=np.float32)
response = cv2.filter2D(gray, cv2.CV_32F, kernel)
```


--

这里的 `gray` 沿用前面读图示例生成的灰度图。

----
## 完整的人脸检测实验


--

准备 `input.jpg`，把这段代码保存为 `detect_faces.py`。


--

```python
import cv2
image = cv2.imread('input.jpg')
if image is None:
    raise FileNotFoundError('Cannot read input.jpg')
cascade = cv2.CascadeClassifier(
    cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
if cascade.empty():
    raise RuntimeError('Cannot load cascade')
gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
faces = cascade.detectMultiScale(gray, 1.1, 5, minSize=(48, 48))
for x, y, width, height in faces:
    cv2.rectangle(image, (x, y), (x + width - 1, y + height - 1), (0, 255, 0), 2)
if not cv2.imwrite('faces.png', image):
    raise OSError('Cannot write faces.png')
print(f'detected: {len(faces)}')
```


--

1. 运行 `python detect_faces.py`，对照终端计数和 `faces.png`。
2. `minSize=(48, 48)` 会排除过小的候选框。若漏掉远处的小脸，先量一下它在原图中的宽高。

--

3. 只把下限改为 `(24, 24)`，其他参数保持不变。
4. 分别统计新增框里有多少张人脸、多少处背景。**框变多，检测未必变准**。

----
## 从检测走到识别


--

<!--fig:face-pipeline-->


--

| 阶段 | 输入与输出 |
|---|---|
| 检测 | 在图像中定位人脸，部分模型同时给出关键点 |
| 对齐 | 根据关键点裁剪出模型要求的脸部图像 |
| 特征提取 | 将裁剪后的图像转成特征向量（embedding） |
| 比对 | 与参考样本比较，得到相似度并作出判断 |


--

检测结果取决于模型。这里的 Haar 检测器只给出人脸框，没有身份特征或五点关键点。

这也是我们还不能凭框认人的原因。

----
## 使用模型时保持预处理一致


--

OpenCV 的 DNN 教程使用两种模型，都需要单独下载。

YuNet 负责检测人脸，SFace 则从对齐后的图像中提取特征。


--

1. 调用 `FaceDetectorYN.detect` 检测人脸和关键点。
2. 用 `FaceRecognizerSF.alignCrop` 完成对齐和裁剪。
3. 用 `feature` 提取特征，再用 `match` 比对。

对照配套示例，核对输入尺寸、输出关键点、模型文件和后端支持。


--

**预处理要与模型配套**。其他模型用的 112×112 输入尺寸或判定阈值，未必适用于这里。

----
## 分数不等于概率


--

把两个非零向量分别除以各自的长度，再求点积，就得到余弦相似度。


--

```js run
function cosine(a, b) {
  if (a.length !== b.length || !a.length) throw new Error('维度不匹配');
  const norm = v => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  const denominator = norm(a) * norm(b);
  if (!denominator) throw new Error('零向量');
  return a.reduce((s, x, i) => s + x * b[i], 0) / denominator;
}
demo.log('相同方向:', cosine([1, 2], [2, 4]));
demo.log('正交方向:', cosine([1, 0], [0, 1]));
```


--

两个向量同向时，结果约为 1，正交时为 0。这里的数值描述的是**方向有多接近**。

即使分数为 1，也不能据此说两张照片属于同一人的概率是 100%。

----
## 阈值需要独立验证


--

每次只比一对照片。两张照片都成功提取特征后，再根据分数判断是否匹配。

本实验约定，**达到或超过阈值就算匹配**。


--

- **误匹配率 FMR** = 误判为匹配的异人对数 ÷ 全部异人对数。

--

- **误不匹配率 FNMR** = 被误拒的同人对数 ÷ 全部同人对数。

--

检测或提取特征失败时，记得单独统计次数，避免只展示容易处理的样本。


--

尽量按人划分验证集和测试集，记下设备、光照、姿态和样本量。

在验证集上选好阈值，**固定下来**，再用独立的测试集评估。

----
## 阈值调高，两类错误如何变化？

--

每个点代表一对照片的模拟分数。越靠右，分数越高。落在竖线上或右侧的点都判为匹配。

把阈值从 **0.60 拖到 0.90**，看看两行各有几个点跨过了竖线。

--

```js run
const same = [0.52, 0.66, 0.74, 0.85, 0.94];
const other = [0.11, 0.26, 0.33, 0.48, 0.65];
const root = demo.root;
root.innerHTML = `
  <label>判定阈值 <input type="range" min="0" max="1" step="0.01" value="0.6"></label>
  <svg viewBox="0 0 340 92" role="img" aria-label="上排同人对，下排异人对，竖线及右侧判为匹配">
    <rect y="4" height="84" fill="var(--accent)" opacity=".12"/>
    <g fill="currentColor" font-size="14"><text x="2" y="31">同人</text><text x="2" y="71">异人</text></g>
    <path d="M45 26H330M45 66H330" stroke="currentColor" opacity=".35"/>
    <path id="threshold" stroke="currentColor" stroke-width="1.5"/>
  </svg>
  <output aria-live="polite"></output>`;
const x = score => 45 + 285 * score;
const svg = root.querySelector('svg');
for (const [row, group] of [same, other].entries()) {
  for (const score of group) {
    const dot = document.createElementNS(svg.namespaceURI, 'circle');
    dot.setAttribute('cx', x(score));
    dot.setAttribute('cy', row === 0 ? 26 : 66);
    dot.setAttribute('r', 5);
    dot.setAttribute('fill', row === 0 ? 'var(--accent)' : 'var(--accent-2)');
    svg.append(dot);
  }
}
const input = root.querySelector('input');
function compare() {
  const t = input.valueAsNumber;
  svg.querySelector('#threshold').setAttribute('d', 'M' + x(t) + ' 4V88');
  svg.querySelector('rect').setAttribute('x', x(t));
  svg.querySelector('rect').setAttribute('width', 330 - x(t));
  const fp = other.filter(score => score >= t).length;
  const fn = same.filter(score => score < t).length;
  root.querySelector('output').textContent =
    `阈值 ${t.toFixed(2)}，误匹配 ${fp}/5，误拒 ${fn}/5`;
}
input.addEventListener('input', compare);
compare();
```

--

随着阈值升高，异人误匹配从 1 对降到 0 对，**同人误拒却从 1 对升到 4 对**。

同人最低分 `0.52` 比异人最高分 `0.65` 还低。两组分数有重叠，竖线放在哪里都会判错。

----
## 练习与参考


--

在 1000 个异人测试对中，有 3 对被接受。在 200 个同人测试对中，有 8 对被拒绝。

两类错误率各是多少？为什么不用 1200 作分母？


--

- FMR 只看异人对，`3 / 1000 = 0.3%`。
- FNMR 只看同人对，`8 / 200 = 4%`。

**分母取决于测试对的类型**，不能把两组混在一起算。


--

如果改为统计整次操作的结果，还要先约定好怎么计数。

超时、没检出人脸或出现多张脸，算拒绝吗？如果允许重试，按尝试次数统计，还是只看最终结果？


--

- 比对指标见 [NIST 一对一比对指标定义](https://pages.nist.gov/frvt/html/frvt11.html)。
- 实现参考 [OpenCV 图像处理](https://docs.opencv.org/4.x/d2/d96/tutorial_py_table_of_contents_imgproc.html) 和 [DNN 人脸检测与识别](https://docs.opencv.org/4.x/d0/dd4/tutorial_dnn_face.html)。
- 安装方法见 [OpenCV Python 包说明](https://pypi.org/project/opencv-python/)。
