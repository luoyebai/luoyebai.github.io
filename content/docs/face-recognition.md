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

![确认画面里有两张脸，接下来还缺什么信息？](assets/docs/brand/opencv.png "OpenCV 标志")

----
## 图像宽 640、高 480，为什么先看到 480？

--

<!--fig:image-pixels-->

--

1. 先读 `img.shape`。这张彩色图有 **480 行、640 列**，OpenCV 默认读入的三个通道依次是 B、G、R。
2. 取横坐标 30、纵坐标 20 的像素，写 `img[20, 30]`。从左上角的零开始数，**行在前，列在后**。
3. 缩放时刚好反过来，`cv2.resize(img, (320, 240))` **先给宽度**。缩完再看形状，就是 `(240, 320, 3)`。

--

`uint8` 各通道取 0 到 255。灰度图一般是二维，带透明度的图可能有第四个通道。

浮点图和 16 位图还需核对数值范围。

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
## 一个红色像素，为什么算出了两种灰度？

--

OpenCV 默认按 BGR 读入彩色图。一个纯红像素的三个数依次是 `(0, 0, 255)`。

--

代入近似公式 `Y = 0.299R + 0.587G + 0.114B`，四舍五入后会得到什么？

--

| 怎么解释这三个数 | 哪一项起作用 | 灰度值 |
|---|---|---|
| 按 BGR 读 | `0.299 × 255` | **76** |
| 错当成 RGB | `0.114 × 255` | **29** |

--

模型训练时用的是 RGB，就把 BGR 换成 RGB，保留三个通道。尺寸和归一化也要和训练时一致。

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
## 画出一个人脸框，还差哪几步？

--

<!--fig:face-pipeline-->

--

| 步骤 | 这一步能回答什么 |
|---|---|
| 检测 | 脸在哪儿？有些模型还能找到眼睛、鼻尖等关键点 |
| 对齐 | 能否按关键点，把两张图里的脸转到相近角度、裁成一样的大小？ |
| 提取特征 | 怎么把一张脸变成一串能比较的数字？这串数叫特征向量 |
| 比对 | 两串数有多接近？按选好的阈值，这一对算不算匹配？ |

--

前面用的 Haar 检测器只给了框。做完第一步，还没有后面要用的五个关键点和身份特征。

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
## 余弦相似度是 1，能说有百分之百把握吗？


--

把 `[1, 2]` 画成箭头。`[2, 4]` 长了一倍，方向却相同。

两个非零向量各除以自己的长度，再求点积，结果是多少？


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

- 方向相同，余弦相似度约为 1。方向垂直，得到 0。
- 这个分数只描述**方向有多接近**。即使是 1，也不能当成「属于同一人的概率是 100%」。

----
## 同一个波奇，为什么也会被拒绝？

--

一张正脸，一张在侧光下转过了头。假设这一对得了 **0.52**，另一对不同人的照片却得了 **0.65**。

规定分数达到 **0.60** 就算匹配。两对都判错了，错在哪里？这里用的是下一页的模拟分数。

![姿态和光照都可能影响比对](assets/docs/lessons/bocchi-similarity.webp "同一个波奇在均匀照明下正对镜头，在侧光下转过脸")

--

- **0.52 < 0.60**，同一个人没认出来，叫误拒。所有同一个人的照片对里，被错拒的比例叫 **FNMR**。
- **0.65 ≥ 0.60**，两个人被认成了同一个，叫误匹配。所有不同人的照片对里，被错认的比例叫 **FMR**。

--

按人划分数据。用验证集选好阈值，固定后再用测试集评估。

记录设备、光照、姿态和样本量。检测或特征提取失败的次数单独统计。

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
