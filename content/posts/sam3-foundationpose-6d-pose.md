---
title: 用 SAM3 和 FoundationPose 算工件的 6D 位姿
slug: sam3-foundationpose-6d-pose
date: 2025-12-26
updated: 2027-01-02
tags: [机器视觉, 机械臂, ROS 2]
summary: 相机每秒拍 30 帧，SAM3 分割一帧只要 20～25 ms，为什么第一次算出工件朝向还要等 700 ms？从桌面相机试到 G2 的料箱。
cover: assets/uploads/8xvppo-8xvppo-a9ab39deb6.webp
featured: false
draft: false
archived: false
---

## 概述

下面这张图里，绿色的框已经把桌上的工件套住了。假如现在要从开口这侧下夹爪，光看框，能看出来开口朝哪边吗？

![桌面上的金属工件。对照右侧的原图，找左下角绿框里工件的开口和孔位](/assets/feishu/sam3-foundationpose-6d-pose/fig-02.webp)

这次想做的是，换一款工件，给一份新的三维数模，尽量不用再为它单独训练模型。桌面上先用 RealSense 测，后面换成 [G2 本体的相机看料箱](#g2-本体测试)。

### 一张掩码能告诉我们什么？

给 [SAM 3](https://github.com/facebookresearch/sam3) 一段文字或者一张示例图，它能把属于工件的那部分像素标出来，这张图就是掩码。把原图其他地方都涂黑，剩下的工件在画面中占多大、在左边还是右边，一眼就能看出来。

再看开口。假设工件两头轮廓一样，只有一头打了孔，把工件在桌上掉个头，外面的框可能纹丝不动，孔已经跑到另一头了。我们还要知道工件离相机多远、转了多少。沿三个轴的位置，加上绕三个轴的转动，就是这里要算的 6D 位姿。

手里没有工件数模，也可以从多角度拍的参考图像入手，[FoundationPose 的仓库](https://github.com/NVlabs/FoundationPose)里有这种做法。这次有现成的三维图纸，直接读入工件的 OBJ 或 STL。

打开 [官方示例](https://github.com/NVlabs/FoundationPose/blob/main/run_demo.py)，看这两处调用就能分清第一次和后面的处理有什么区别。

| 相机拍到的画面 | 调用 | 具体在做什么 |
| --- | --- | --- |
| 第一次看到工件 | `register` | 用这一帧的彩色图、深度图、相机内参和掩码，把数模摆成不同的朝向，找出跟实物最吻合的一种。这一步叫注册 |
| 工件在桌上转了一点 | `track_one` | 从上一次的位姿接着算，用新一帧彩色图、深度图和内参修正位置和朝向 |

看 [两段桌面录像](#效果图) 时，可以挑一个孔或者一条短边盯着看。工件掉头了，坐标轴有没有跟着转？如果零件本身完全对称，还要看这个转角对实际装配有没有影响。

---

## 效果图

先用 SAM2 和 FoundationPose 做对照。

![SAM2 + FoundationPose 的分割与跟踪效果](/assets/feishu/sam3-foundationpose-6d-pose/video-01.mp4)

单独运行 SAM3 时，先记录显存占用。

![SAM3 分割时的显存读数和 RealSense 相机画面](/assets/feishu/sam3-foundationpose-6d-pose/fig-01.webp)

接入 FoundationPose 后，可以从工件上的三维框和坐标轴观察姿态变化。

![SAM3 + FoundationPose 的分割与跟踪效果](/assets/feishu/sam3-foundationpose-6d-pose/video-02.mp4)

这组测试使用 ROS 2 Humble、RealSense 相机和 4070 TiS 显卡。各阶段分开看，SAM3 的推理耗时只覆盖分割这一步。

| 阶段 | 这次测到的数值 |
| --- | --- |
| SAM3 分割 | 显存约 4 GB，推理约 20～25 ms |
| FoundationPose 首次注册 | [调整旋转网格参数后](#c绑定和性能优化) 约 700 ms |
| FoundationPose 跟踪 | 显存约 3 GB |

当时遇到两个问题。一是把工件挪快了，彩色图会拖影，跟踪也会跟错。二是工件就算拍清楚了，第一次算完位姿时，它还在原地吗？

这台相机开的是 30 fps，两帧之间大约隔 33 ms。第一次注册用掉 700 ms，相当于过了 **21 个拍摄间隔**。举个例子，假设传送带每秒走 10 cm，拿第一帧算出来的位置直接去找，工件已经往前走了 7 cm。

所以复测时我会把拍到图像的时刻和算出位姿的时刻一起记下来。表里的 20～25 ms 只算了 SAM3 分割，700 ms 是首次注册。后续每帧跟踪要花多久，这次没有单独测。

---

## 代码与模型

原方案的两份代码压缩包与 SAM3 权重（约 3 GB）都不随本文转载。复现时，分割部分可以参考 [Ultralytics SAM 3](https://docs.ultralytics.com/zh/models/sam-3)，姿态估计用 NVlabs 的 [FoundationPose](https://github.com/NVlabs/FoundationPose) 官方实现。

---

## 环境搭建

这边用的是 ROS 2 Humble。RealSense 用 ROS 2 驱动，FoundationPose 需要 CUDA、PyTorch 和 nvdiffrast。最费时间的是后面这几个库的版本匹配，可以直接从 [仓库给的 Docker 环境](https://github.com/NVlabs/FoundationPose#env-setup-option-1-docker-recommended) 起步。

接自己的相机前，先跑一遍示例数据。接进来以后我会先停在第一帧，找工件和桌面交界的一条边，把彩色图、掩码和对齐后的深度图叠起来看。彩色图上已经到桌面了，深度还落在工件上，拿这个掩码去取深度就会把桌面带进来。内参也要和这幅图的分辨率、坐标系对应。

还有个很容易漏掉的地方，数模导出时用的是什么单位？比如图纸上量出来长 120 mm，程序里按米读，模型对应的长度应该是 `0.12`。先把模型和相机的深度值换到同一个单位，再去调下面的参数。

---

## C++绑定和性能优化

![终端按阶段打印姿态优化、评分和注册的耗时](/assets/feishu/sam3-foundationpose-6d-pose/fig-03.webp)

截图里有一轮 `register` 用了 **1244.04 ms**。往上看两行，修正候选姿态的 `refiner` 用了 970.74 ms，给候选打分的 `scorer` 用了 257.67 ms。两项加起来 1228.41 ms，已经占了这一轮的大头。这里的注册时间是总时间，不能把三行再相加。

继续往里计时，花时间最多的地方是 `make_crop_data_batch`。看它的第二个参数 `B_in_cams`，传进去的是一批可能的位姿。假如只想找桌面上这一个工件，为什么还会传这么多组位姿进去？

```python
pose_data = make_crop_data_batch(
    self.cfg.input_resize, B_in_cams, mesh_centered,
    rgb_tensor, depth_tensor, K,
    crop_ratio=crop_ratio, normal_map=normal_map,
    xyz_map=xyz_map_tensor, cfg=self.cfg, glctx=glctx,
    mesh_tensors=mesh_tensors, dataset=self.dataset,
    mesh_diameter=mesh_diameter,
)
```

往前翻到 [生成旋转网格的代码](https://github.com/NVlabs/FoundationPose/blob/main/estimater.py)。可以想象把相机绕着数模挪到不同的位置，每到一个位置，再把相机原地转一圈。外层循环换观察位置，内层循环换转角。

```python
def make_rotation_grid(self, min_n_views=40, inplane_step=60):
        cam_in_obs = sample_views_icosphere(n_views=min_n_views)
        # logging.info(f'cam_in_obs:{cam_in_obs.shape}')
        rot_grid = []
        for i in range(len(cam_in_obs)):
            for inplane_rot in np.deg2rad(np.arange(0, 360, inplane_step)):
                cam_in_ob = cam_in_obs[i]
                R_inplane = euler_matrix(0, 0, inplane_rot)
                cam_in_ob = cam_in_ob @ R_inplane
                ob_in_cam = np.linalg.inv(cam_in_ob)
                rot_grid.append(ob_in_cam)

        rot_grid = np.asarray(rot_grid)
        # logging.info(f"rot_grid:{rot_grid.shape}")
        rot_grid = mycpp.cluster_poses(
            30, 99999, rot_grid, self.symmetry_tfs.data.cpu().numpy())
        rot_grid = np.asarray(rot_grid)
        # logging.info(f"after cluster, rot_grid:{rot_grid.shape}")
        self.rot_grid = torch.as_tensor(
            rot_grid, device='cuda', dtype=torch.float)
        # logging.info(f"self.rot_grid: {self.rot_grid.shape}")
```

把上面三处打印形状的注释放开，就能看到视点数、组合后的姿态数，以及调用 C++ 的 `mycpp.cluster_poses` 合并相近或对称的姿态后还剩多少组。

比如固定在一个视点，只改 `inplane_step`，内层循环实际取的角度如下。

| 步长 | 这一圈试哪些角度 | 每个视点试几次 |
| --- | --- | --- |
| 60° | 0°、60°、120°、180°、240°、300° | 6 |
| 90° | 0°、90°、180°、270° | 4 |
| 120° | 0°、120°、240° | 3 |

默认配置下这次看到了 252 组。为什么代码里写着 40，却不能直接算成 40 × 6？`min_n_views` 给的是最少采几个视点，实际采到多少看 `len(cam_in_obs)`。例如采到 42 个，聚类前正好就是 42 × 6 = 252 组。

我把 `min_n_views` 调到 12，`inplane_step` 调到 90，这时首次注册大约 **700 ms**。改的时候还要搜一下初始化里的 `self.make_rotation_grid(...)`。调用处传了参数，只改函数定义里的默认值，跑出来还是原来的配置。

再往下减，效果怎么样？

![inplane_step 取不同值时的注册效果对比](/assets/feishu/sam3-foundationpose-6d-pose/video-03.mp4)

步长调到 120° 时，这件工件的朝向已经明显估错了。上面几档里，90° 的效果最好。换一种工件，可以拿同一段录像，挑出正放、侧放、掉头的几帧，分别从头注册。除了记耗时，也数一下孔位跑到另一头的次数。

---

## G2 本体测试

![G2 相机视野中的料箱、工件与机械臂](/assets/feishu/sam3-foundationpose-6d-pose/fig-04.webp) ![同一场景的深度图](/assets/feishu/sam3-foundationpose-6d-pose/fig-05.webp)

![机械臂本体相机上的分割结果](/assets/feishu/sam3-foundationpose-6d-pose/video-04.mp4)

在桌面上，工件旁边是空的。换到 G2 上，往下看是整箱相似的工件。把上面两张图放大，沿着料箱边缘往里看，深度图上有些地方是空的。就算分割把工件圈出来了，能用来和数模对齐的深度点还有多少？

目前这段录像能确认 G2 上跑通了分割。工件位姿还有问题，暂时没有量出抓取点会偏多少毫米。

---

## 精度优化方案

最想试的一件事是让相机靠近一点，能不能把孔和边缘看清楚。这里有个麻烦，靠近的同时往往也把工件移到了画面中间。效果变好了，是哪个动作起的作用？

### 先区分偏心和距离的影响

固定同一件工件、光照和相机配置，每次只改一个条件。

| 对照 | 保持不变 | 改变什么 |
| --- | --- | --- |
| 画面位置 | 相机与工件的距离 | 让目标从视野边缘移到光学中心附近 |
| 拍摄距离 | 工件在画面中的中心位置、观察方向 | 比较远处粗定位与近处二次定位 |

每个位置都留一段静止录像，统计掩码内有效深度像素占比、注册成功次数和位姿抖动。举个例子，连续十次都算在孔中心左边 5 mm，十次的结果可以非常接近，夹爪仍然会偏 5 mm。所以还得单独量一个参考位姿，把位置差多少毫米、朝向差多少度分开记。这部分是接下来要做的实验。

### 外接传感器

若近距离确有改善，再评估手部加装 RealSense 的方案。头部相机给出大致位置，手部相机补拍局部细节。比较两次估计前，先用 [手眼标定](/docs/camera-handeye-calibration/) 和对应时刻的关节状态，把结果转换到同一个机器人基坐标系。

<span id="vl-方案"></span>

### VLM 方案

还有个想法，先把录像停在夹爪挡住工件的那一帧，给视觉语言模型（VLM）看。现在该接着跟踪，重新分割，还是换个角度再拍一张？可以把它选的动作和后面几帧对照，看看哪些遮挡会让它认成旁边那一件。这一步先离线试，抓取精度还得靠上面的测量来判断。

<div hidden data-study>
<!-- 前置：知道像素坐标、深度和相机内参怎样关联。读代码时用到矩阵乘法和求逆。 -->
<!-- 路线：camera-handeye-calibration / arm-impedance-control / arm-impedance-ctrl / 阻抗与阻尼 -->
<!-- 摘要@概述：分割提供工件区域，位姿估计再把模型配准到相机坐标系。 -->
<!-- 摘要@效果图：对比分割遮罩与姿态叠加图，区分轮廓正确和位姿准确。 -->
<!-- 摘要@代码与模型：从原仓库核对模型与代码版本，记录实验依赖和可获得的资源。 -->
<!-- 摘要@环境搭建：先检查深度与彩色图对齐、单位、内参和模型尺度，再评估注册。 -->
<!-- 摘要@c绑定和性能优化：按调用分段测量注册耗时，定位批量裁剪与候选姿态数量的影响。 -->
<!-- 摘要@g2-本体测试：视频能验证工件区域是否被识别，位姿误差仍需参照物和测量。 -->
<!-- 摘要@精度优化方案：先做同场景重复测量，分清掩码、深度和标定分别引入的误差。 -->
<!-- 讲解@make_crop_data_batch：1=这里调用一次批量裁剪，耗时应和整轮注册分开记录。；2=输入图像尺寸、候选位姿和已居中的网格。；3=彩色图、深度与内参 K 共同定义投影关系。；4=裁剪范围和法线图会影响生成的局部观测。；5=传入点坐标、配置和图形上下文。；6=提供网格张量与数据接口，复用已经准备好的模型。；7-8=用物体尺度约束裁剪范围，返回一批候选的观测数据。 -->
<!-- 讲解@make_rotation_grid：1=两个参数分别控制采样视点数量与平面内角度间隔。；2-4=先在球面上选视点，创建保存候选的列表。；5=外层逐个遍历视点。；6=内层从 0 度转到不足 360 度，按步长取样并转成弧度。；7-8=取出该视点，再构造绕视轴的旋转。；9=用矩阵乘法把两次变换组合起来。；10=对相机在物体系下的变换求逆，得到物体在相机系下的变换。；11=将当前候选加入列表。；13-14=候选转为数组，可在此处核对维度。；15-16=聚类时把物体的对称变换传进去，归并等价姿态。；17-18=核对聚类后剩余的候选数。；19-21=最终候选转换成 CUDA 上的浮点张量。 -->
<!-- 对比@make_rotation_grid：inplane_step=60⇒inplane_step=90 -->
</div>
