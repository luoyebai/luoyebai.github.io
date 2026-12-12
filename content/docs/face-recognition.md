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

一张照片里画出了两个人脸框，能知道两张脸分别属于谁吗？这节课先用 OpenCV 4.x 在本地检测人脸，再用一组虚构分数研究身份比对中的误判。


--

检测练习请用本人或已获授权的照片。阈值实验只用数字，不需要上传照片、采集人脸特征或建立身份库。

--

![我只学过画人脸框，怎么还考我认人？](assets/docs/memes/bot-search.webp "机器人拿着照片辨认小猫")

----
## 图像的形状与类型


--

<!--fig:image-pixels-->


--

常见 8 位彩色图像是 `(高, 宽, 3)` 的 uint8 数组，像素分量取值 0–255；灰度图通常是 `(高, 宽)` 二维数组。
图像也可以是浮点、16 位、带 alpha 或其他格式，不能把所有图像都限定为 0–255。


--

OpenCV 默认彩色 `imread` 得到 BGR；索引是 `img[y, x]`，`resize` 的尺寸参数是 `(宽, 高)`。

----
## 安装一个 OpenCV 包


--

在一个新的虚拟环境中安装 OpenCV 4.x。这里限定主版本，让下面的 `cv2.CascadeClassifier` 示例使用同一套接口。


--

```bash
python -m pip install "opencv-python>=4.8,<5"
python -c "import cv2; print(cv2.__version__)"
```


--

`opencv-python`、`opencv-contrib-python` 及其 headless 变体共享 `cv2` 命名空间，同一个环境选择一个，不要同时安装。
只有需要额外 contrib 模块时才换相应包；SIFT 已在现代 OpenCV 主模块中。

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

打开 `edges.png`，观察哪里出现了亮线。它们对应灰度变化明显的位置，背景轮廓也可能很亮。仅凭这些线条还不能判断哪些区域是人脸。

----
## 灰度化并非所有模型的第一步


--

常见转换使用近似权重 `Y = 0.299R + 0.587G + 0.114B`。
灰度化丢弃色彩信息，适合部分传统算法；深度模型应遵循训练时的通道顺序、归一化和尺寸要求。


--

不能为了“更快”把需要 RGB 输入的模型随意改成灰度输入。

--

![训练看的是彩照，考试只发黑白复印件？](assets/docs/memes/bot-selfie.webp "机器人展示自己的彩色照片")

----
## 图像处理不只有卷积


--

<!--fig:conv-kernel-->


--

线性滤波可以通过核与局部像素的加权和描述；OpenCV `filter2D` 实际计算相关运算，不自动翻转核。
中值滤波、形态学、几何变换和直方图方法不是简单的“换一个卷积核”。


--

计算可能出现负值的响应时，用浮点输出避免 uint8 截断：


--

```python
import numpy as np
kernel = np.array([[0, -1, 0], [-1, 4, -1], [0, -1, 0]], dtype=np.float32)
response = cv2.filter2D(gray, cv2.CV_32F, kernel)
```


--

这里 `gray` 来自前面的读图示例。

----
## 完整的人脸检测实验


--

保存为 `detect_faces.py`，准备一张 `input.jpg`：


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

运行 `python detect_faces.py`，将终端中的数量和 `faces.png` 对照。`minSize=(48, 48)` 会排除小于指定尺寸的候选框。若远处的小脸没被框出，先比较它在原图中的宽高和这个下限。

--

再把下限改为 `(24, 24)`，其他参数保持不变。记录新增的框里有多少张真实人脸、多少个背景区域。只看框的总数，无法判断检测有没有改进。

----
## 从检测走到识别


--

<!--fig:face-pipeline-->


--

| 阶段 | 输入与输出 |
|---|---|
| 检测 | 图像 → 人脸框及可选关键点 |
| 对齐 | 关键点 → 模型要求的脸部裁剪 |
| 特征 | 裁剪 → embedding |
| 比对 | 特征与参考样本 → 分数与决策 |


--

具体流程由模型约定决定。Haar 检测器不直接提供身份特征或五点关键点。

----
## 使用模型时保持预处理一致


--

OpenCV 官方 DNN 教程给出 YuNet 检测与 SFace 特征提取流程，配套模型需单独获取。


--

核心 API 顺序：`FaceDetectorYN.detect` → `FaceRecognizerSF.alignCrop` → `feature` → `match`。
阅读配套样例确认输入尺寸、输出关键点、模型文件与后端支持。


--

不要把其他模型的 112×112 尺寸或阈值直接搬过来；模型参数和预处理一起构成接口。

----
## 分数不等于概率


--

两个非零向量归一化后，点积才是余弦相似度。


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

预期约为 1 与 0；这只演示向量几何，不是人脸特征模型。

----
## 阈值需要独立验证


--

为每对图像计算一个相似度，约定分数大于或等于阈值就判为匹配。以下统计限于一次一对一比对，且每对都成功生成了特征。


--

- **误匹配率 FMR** 的分母是所有异人对，分子是其中被判为匹配的对数。

--

- **误不匹配率 FNMR** 的分母是所有同人对，分子是其中被判为不匹配的对数。

--

- 如果检测或特征提取失败，要另外统计失败次数，避免只展示最容易处理的样本。


--

用验证集选阈值，固定后再到独立测试集上报告结果。尽量按人员划分两个集合，记录采集设备、光照、姿态和样本量。

----
## 阈值调高，两类错误如何变化？

--

每个点代表一对照片的模拟分数。向右分数更高，竖线及右侧判为匹配。把阈值从 0.60 调到 0.90，留意两行各有几个点跨过了线。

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

误匹配数由 1 降到 0，误拒数由 1 增到 4。这里同人最低分是 0.52，异人最高分是 0.65，两个分布重叠。没有一条阈值线能把这十个样本完全分开。

----
## 练习与参考


--

1000 个异人测试对中有 3 个被接受，200 个同人对中有 8 个被拒绝。两类错误率各是多少？为什么不用 1200 作分母？


--

FMR 为 `3 / 1000 = 0.3%`，FNMR 为 `8 / 200 = 4%`。异人误匹配和同人误拒对应两种不同的输入条件，分母也要跟着条件选。


--

除了比对分数，完整流程还要考虑超时、未检出、多张脸和重试。报告整次操作的接受率或拒绝率时，先写清楚如何处理这些情况。


--

进一步阅读 [NIST 一对一比对指标定义](https://pages.nist.gov/frvt/html/frvt11.html)、[OpenCV 图像处理](https://docs.opencv.org/4.x/d2/d96/tutorial_py_table_of_contents_imgproc.html)、[DNN 人脸检测与识别](https://docs.opencv.org/4.x/d0/dd4/tutorial_dnn_face.html)、[OpenCV Python 包说明](https://pypi.org/project/opencv-python/)。
