"""目录页共用的操作入口和筛选项。URL 保持站内相对路径，模板统一加 basePath。"""

EMBED_SCENES = {
    "arm": ("机械臂逆运动学", "/lab/kinematics/?scene=arm"),
    "gait": ("四足步态", "/lab/kinematics/?scene=gait"),
    "frames": ("坐标系变换", "/lab/kinematics/?scene=frames"),
    "trajectory": ("机械臂轨迹规划", "/lab/kinematics/?scene=trajectory"),
    "pid": ("PID 调参", "/lab/workbench/?scene=pid"),
    "pendulum": ("倒立摆", "/lab/workbench/?scene=pendulum"),
    "kalman": ("卡尔曼滤波", "/lab/workbench/?scene=kalman"),
    "astar": ("A* 路径规划", "/lab/workbench/?scene=astar"),
}

LINKS = {
    "tags": ("全部标签", "/tags/", "M9 4 5 20M19 4l-4 16M4 9h17M3 15h17"),
    "archive": ("时间归档", "/archive/", "M3 4h18v5H3zM5 9v11h14V9m-9 4h4"),
    "learning": ("学习路线", "/learning/", "M4 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 6h8a3 3 0 0 1 0 6H8a3 3 0 1 0 0 6h8m-2-3 3 3-3 3"),
    "graph": ("知识图谱", "/graph/", "M9 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M10 8l-4 7m8-7 4 7M8 18h8"),
    "demos": ("编写实验", "/posts/runnable-demos/", "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"),
    "ankle": ("阅读推导", "/posts/parallel-ankle-kinematics/", "M6 18 18 6M6 6h12v12"),
}


def _route(slug, mode, label, topic, eyebrow, lines, summary, trial, article, title):
    """首屏切换、路线卡片与文章入口共用同一个方向。"""
    return dict(slug=slug, mode=mode, label=label, topic=topic, eyebrow=eyebrow,
                question="，".join(lines), titleLines=list(lines), summary=summary,
                subtitle=summary + "\n" + trial,
                primaryCta=dict(label=topic + "路线", href=f"/learning/#{slug}"),
                secondaryCta=dict(label=title, href=f"/posts/{article}/"))


LEARNING_ROUTES = (
    _route("middleware", "signal", "信号", "中间件", "01 / ROS 2 & DDS",
           ("消息到了", "还够快吗？"), "追踪一条 ROS 2 消息，找出延迟。",
           "加长 DDS 队列，消息更新鲜吗？",
           "dds-qos-tuning", "DDS 与 QoS"),
    _route("motion", "motion", "轨迹", "运动控制", "02 / MOTION CONTROL",
           ("电机转了", "脚底怎么动？"), "从关节角推算足端的运动轨迹。",
           "让电机反向转，看看脚底往哪偏。",
           "parallel-ankle-kinematics", "并联踝运动学"),
    _route("rl", "policy", "策略", "仿真与部署", "03 / SIM2REAL",
           ("仿真跑通了", "真机也行吗？"), "对照训练和部署时的关节数据。",
           "回放同一帧，找出第一处偏差。",
           "sim2real-policy-checklist", "策略部署清单"),
)


def learning_routes(lab):
    """沿用实验室的文章锚点，章节改名时不用再单独更新首屏。"""
    index = experiments(lab or {})
    demos = {item["href"].split("#")[0]: item["href"] for item in index["experiments"]}
    demos["/posts/parallel-ankle-kinematics/"] = index["ankle"]["href"]
    return [dict(route, demoHref=demos.get(route["secondaryCta"]["href"], "/lab/"))
            for route in LEARNING_ROUTES]


def links(*names):
    return [dict(label=LINKS[key][0], href=LINKS[key][1], path=LINKS[key][2]) for key in names]


def controls(name, search_hint, filters):
    """三维图谱与普通列表共用控件，视图和筛选逻辑由各自的运行时处理。"""
    return dict(name=name, search_hint=search_hint,
                tabs=[dict(value=val, label=label, active=val == "all") for val, label in filters])


def experiments(page):
    """实验室首屏与目录的数据也是站内搜索的入口。保留旧章节锚点。"""
    ankle = dict(title="并联踝实验台", group="MuJoCo", href="/lab/ankle/",
                 summary="分别驱动两台电机，观察脚底的俯仰与侧倾。")
    response = dict(title="阻尼与振荡", group="调参挑战", href="/lab/#把控制环调稳",
                    summary="从静止到 1 米，调整阻尼比，看它何时能停稳。")
    scenes = [
        dict(scene=key, group="三维运动学", title=EMBED_SCENES[key][0], summary=summary,
             href=EMBED_SCENES[key][1])
        for key, summary in (
            ("arm", "移动目标点，观察肘部如何弯曲，试探末端可达的边界。"),
            ("trajectory", "设置三个路点，回放末端轨迹，检查越界时的误差。"),
            ("gait", "调整支撑时间，比较两组对角腿何时交替、何时重叠。"),
            ("frames", "平移和旋转坐标轴，看同一个点在不同参考系中的位置。"),
        )
    ]
    entries, groups = [], []
    for item in page.get("experiments") or []:
        if not isinstance(item, dict) or not item.get("title"):
            continue
        href = str(item.get("href", ""))
        if not href.startswith("/") or href.startswith("//") or "\\" in href:
            continue
        group = str(item.get("group") or "其他")
        first = group not in groups
        entries.append(dict(item, group=group, anchor=group if first else "",
                            href=href, number=f"{len(entries) + 1:02}"))
        if first:
            groups.append(group)
    tabs = [("all", "全部")] + [(name, name) for name in groups]
    return dict(ankle=ankle, response=response, experiments=entries, scenes=scenes,
                controls=controls("lab", "搜索实验或关键词", tabs))
