---
title: 用 SAM3 与 FoundationPose 做工件 6D 姿态估计
slug: sam3-foundationpose-6d-pose
date: 2025-12-26
updated: 2026-12-13
tags: [机器视觉, 机械臂, ROS 2]
summary: 用 SAM3 分割工件，交给 FoundationPose 跟踪位姿。记录注册耗时、显存占用和 G2 相机上的精度问题。
cover: assets/uploads/8xvppo-8xvppo-a9ab39deb6.webp
featured: false
draft: false
archived: false
---

## 概述

换一种工件，能省去重新训练模型这一步吗？这次用 [SAM 3](https://github.com/facebookresearch/sam3) 根据文字提示或示例图分出工件，再让 FoundationPose 估计并跟踪它相对于相机的位置和朝向。三维平移加上三维旋转，就是标题里的 6D 位姿。

FoundationPose 支持基于模型和无模型两种设置，可以提供 CAD 模型或少量参考图像。这里用工件的三维数模（OBJ、STL 等），无需针对每个新工件微调。

### 一张掩码能告诉我们什么？

掩码标出了工件占据的像素。要知道它在相机前多远、哪一面朝上，还要把这些像素和深度、相机内参、工件模型对应起来。可以按 [官方示例的两次调用](https://github.com/NVlabs/FoundationPose/blob/main/run_demo.py) 读下面的视频。

| 时机 | 输入 | 观察什么 |
| --- | --- | --- |
| 首次注册 `register` | 同帧的 RGB、深度、内参和工件掩码，模型已载入 | 三维框投回画面后，棱边和孔位是否与工件吻合 |
| 逐帧跟踪 `track_one` | 上次估计的位姿和新一帧 RGB、深度、内参 | 工件转动后，坐标轴能否连续跟随，遮挡后有没有突然翻转 |

例如，一个两端轮廓相同、只有一端有孔的工件，旋转 180° 后仍可能被三维框完整包围。对照孔的位置，才容易发现朝向估反了。若几何和外观都对称，还需先约定哪些旋转对当前任务等价。

先看 [桌面测试](#效果图) 里的分割和跟踪效果，再对照 [G2 本体相机](#g2-本体测试)。在 G2 上已经能分出工件，位姿精度还有待验证。

---

## 效果图

先用 SAM2 和 FoundationPose 做对照。

![SAM2 + FoundationPose 的分割与跟踪效果](/assets/feishu/sam3-foundationpose-6d-pose/video-01.mp4)

单独运行 SAM3 时，先记录显存占用。

![SAM3 分割时的显存读数和 RealSense 相机画面](/assets/feishu/sam3-foundationpose-6d-pose/fig-01.webp)

接入 FoundationPose 后，可以从工件上的三维框和坐标轴观察姿态变化。

![SAM3 + FoundationPose 的分割与跟踪效果](/assets/feishu/sam3-foundationpose-6d-pose/video-02.mp4)

![跟踪画面中，绿色三维框包围工件，彩色坐标轴标出朝向](/assets/feishu/sam3-foundationpose-6d-pose/fig-02.webp)

这组测试使用 ROS 2 Humble、RealSense 相机和 4070 TiS 显卡。各阶段分开看，SAM3 的推理耗时只覆盖分割这一步。

| 阶段 | 这次测到的数值 |
| --- | --- |
| SAM3 分割 | 显存约 4 GB，推理约 20～25 ms |
| FoundationPose 首次注册 | [调整旋转网格参数后](#c绑定和性能优化) 约 700 ms |
| FoundationPose 跟踪 | 显存约 3 GB |

这次相机帧率为 30 fps。工件快速移动时，RGB 图像会出现严重拖影，FoundationPose 也会跟错姿态。

30 fps 意味着每隔约 33 ms 来一帧。700 ms 的首次注册跨过了约 21 个采样间隔。若这段时间内工件仍在运动，就要同时记录图像时间戳和位姿输出时间，才能判断拿到的结果落后了多少。表中没有逐帧跟踪耗时，不能从分割耗时推算整条链路的帧率。

---

## 代码与模型

原方案的两份代码压缩包与 SAM3 权重（约 3 GB）都不随本文转载。复现时，分割部分可以参考 [Ultralytics SAM 3](https://docs.ultralytics.com/zh/models/sam-3)，姿态估计用 NVlabs 的 [FoundationPose](https://github.com/NVlabs/FoundationPose) 官方实现。

---

## 环境搭建

按 FoundationPose 仓库的 README 建环境：CUDA + PyTorch + nvdiffrast，外加 RealSense 的 ROS 2 驱动。这套依赖里最费时间的是 nvdiffrast 与 PyTorch / CUDA 的版本对齐，建议直接用仓库自带的镜像起，别在裸机上从零配。

---

## C++绑定和性能优化

![终端按阶段打印姿态优化、评分和注册的耗时](/assets/feishu/sam3-foundationpose-6d-pose/fig-03.webp)

这次分段计时中，耗时最长的调用是 `make_crop_data_batch`。先看它接收的候选位姿批次，再决定是减少候选数量，还是优化单个候选的处理开销。下面保留原实现的参数名，便于对照性能日志。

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

首次注册时，下面的函数按旋转网格生成候选姿态。默认配置在这次测试中生成了 252 个姿态。把 `min_n_views` 改为 12、`inplane_step` 改为 90 后，注册耗时约 700 ms。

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

[旋转网格实现](https://github.com/NVlabs/FoundationPose/blob/main/estimater.py) 有一个容易忽略的细节。`min_n_views` 是视点采样的下限，实际数量要读 `len(cam_in_obs)`。每个视点再绕视线旋转一圈，步长 60°、90°、120° 分别产生 6、4、3 个角度。最后还会按工件对称性聚类，所以要分别记录聚类前后的数量。复测时应确认初始化调用实际传入的值，显式实参会覆盖函数定义里的默认值。

下面这段视频对比了不同 `inplane_step` 下的注册效果。

![inplane_step 取不同值时的注册效果对比](/assets/feishu/sam3-foundationpose-6d-pose/video-03.mp4)

把 `inplane_step` 调到 120 时，姿态估计出现了明显错误。对这次测试的工件，90° 左右的效果最好。换另一种工件时，可以固定同一段录像，逐档对照注册耗时和朝向错误次数。

---

## G2 本体测试

![G2 相机视野中的料箱、工件与机械臂](/assets/feishu/sam3-foundationpose-6d-pose/fig-04.webp) ![同一场景的深度图](/assets/feishu/sam3-foundationpose-6d-pose/fig-05.webp)

![机械臂本体相机上的分割结果](/assets/feishu/sam3-foundationpose-6d-pose/video-04.mp4)

这段视频展示的是分割结果。姿态估计还存在问题，下一步要测试相机靠近工件后，深度估计能改善多少。需要把相机坐标转换到机械臂坐标时，可以参看 [相机与手眼标定](/docs/camera-handeye-calibration/)。

---

## 精度优化方案

先做一轮可复现的对照，再决定要不要加传感器。下面是下一轮计划，尚未得到 G2 的精度结论。

### 先区分偏心和距离的影响

固定同一件工件、光照和相机配置，每次只改一个条件。

| 对照 | 保持不变 | 改变什么 |
| --- | --- | --- |
| 画面位置 | 相机与工件的距离 | 让目标从视野边缘移到光学中心附近 |
| 拍摄距离 | 工件在画面中的中心位置、观察方向 | 比较远处粗定位与近处二次定位 |

每个位置都留一段静止录像，统计掩码内有效深度像素占比、注册成功次数和位姿抖动。静止时抖动变小只说明结果更稳定。要报告绝对精度，还得用独立测得的工件参考位姿做比较，分别列出平移误差和角度误差。

### 外接传感器

若近距离确有改善，再评估手部加装 RealSense 的方案。头部相机给出大致位置，手部相机补拍局部细节。比较两次估计前，先用手眼标定和对应时刻的关节状态，把结果转换到同一个机器人基坐标系。

<span id="vl-方案"></span>

### VLM 方案

视觉语言模型（VLM）可以先在离线录像上尝试选择下一步观察动作，例如继续跟踪、重新分割或请求另一视角。单独统计遮挡、误分割和跟踪丢失时的选择是否合理。定位置信度不足时回到观测步骤，保留失败帧供复查。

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
