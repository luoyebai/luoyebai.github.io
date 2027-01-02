"""目录页共用的操作入口和筛选项。URL 保持站内相对路径，模板统一加 basePath。"""

EMBED_SCENES = {
    "frames": ("坐标系变换", "/lab/kinematics/?scene=frames"),
    "arm": ("UR5e 机械臂逆解", "/lab/kinematics/?scene=arm"),
    "trajectory": ("UR5e 轨迹规划", "/lab/kinematics/?scene=trajectory"),
    "gait": ("Unitree Go2 四足步态", "/lab/kinematics/?scene=gait"),
    "pid": ("PID 调参", "/lab/workbench/?scene=pid"),
    "pendulum": ("倒立摆", "/lab/workbench/?scene=pendulum"),
    "kalman": ("卡尔曼滤波", "/lab/workbench/?scene=kalman"),
    "astar": ("A* 路径规划", "/lab/workbench/?scene=astar"),
    "avoid": ("静态避障", "/lab/arm-planner/?scene=avoid"),
    "moving": ("移动障碍", "/lab/arm-planner/?scene=moving"),
    "replan": ("途中重规划", "/lab/arm-planner/?scene=replan"),
    "shuttle": ("实时往返", "/lab/arm-planner/?scene=shuttle"),
}


def lab_toolbar(tool: str, prefix: str, reset_label: str) -> dict:
    """Keep the order of a lab's tabs in sync with the article embed catalog."""
    short = {"arm": "机械臂逆解", "trajectory": "轨迹规划", "gait": "四足步态"}
    tabs = [dict(id=key, name=short.get(key, title))
            for key, (title, href) in EMBED_SCENES.items() if href.startswith(f"/lab/{tool}/")]
    return dict(lab_id=prefix, lab_tabs=tabs, reset_label=reset_label, embed_class="kine-embed")


# 旧文章的「路线」注释仍使用不带型号的实验名。
SCENE_ALIASES = {"UR5e 机械臂避障规划": "shuttle", "精灵 G2 全身 MPC": "g2",
                 "机械臂逆运动学": "arm", "机械臂轨迹规划": "trajectory", "四足步态": "gait"}

LINKS = {
    "tags": ("全部标签", "/tags/", "M9 4 5 20M19 4l-4 16M4 9h17M3 15h17"),
    "archive": ("时间归档", "/archive/", "M3 4h18v5H3zM5 9v11h14V9m-9 4h4"),
    "learning": ("学习路线", "/learning/", "M4 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 6h8a3 3 0 0 1 0 6H8a3 3 0 1 0 0 6h8m-2-3 3 3-3 3"),
    "graph": ("知识图谱", "/graph/", "M9 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M10 8l-4 7m8-7 4 7M8 18h8"),
    "demos": ("编写实验", "/posts/runnable-demos/", "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"),
    "ankle": ("阅读推导", "/posts/parallel-ankle-kinematics/", "M6 18 18 6M6 6h12v12"),
}


def _route(slug, mode, label, topic, brand, eyebrow, lines, summary, trial, article, title):
    """首屏切换、路线卡片与文章入口共用同一个方向。"""
    return dict(slug=slug, mode=mode, label=label, topic=topic, brand=brand, eyebrow=eyebrow,
                question="，".join(lines), titleLines=list(lines), summary=summary,
                subtitle=summary + "\n" + trial,
                primaryCta=dict(label=topic + "路线", href=f"/learning/#{slug}"),
                secondaryCta=dict(label=title, href=f"/posts/{article}/"))


LEARNING_ROUTES = (
    _route("middleware", "signal", "信号", "中间件", "ROS", "01 / ROS 2 & DDS",
           ("消息到了", "还够快吗？"), "追踪一条 ROS 2 消息，找出延迟。",
           "加长 DDS 队列，消息更新鲜吗？",
           "dds-qos-tuning", "DDS 与 QoS"),
    _route("motion", "motion", "轨迹", "运动控制", "MuJoCo", "02 / MOTION CONTROL",
           ("电机转了", "脚底怎么动？"), "从关节角推算足端的运动轨迹。",
           "让电机反向转，看看脚底往哪偏。",
           "parallel-ankle-kinematics", "并联踝运动学"),
    _route("rl", "policy", "策略", "仿真与部署", "ONNX", "03 / SIM2REAL",
           ("仿真跑通了", "真机也行吗？"), "交换左右膝的角度，看看哪里出错。",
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


# 实验名、顺序、说明和入口由实验室的 Markdown 维护。三维图和曲线均取自实验本身。
_SCENE_BY_URL = {url: key for key, (_, url) in EMBED_SCENES.items()}
_LAB_ART = {
    "/lab/go2/": "tools/go2/rings.webp",
    "/lab/go2/?course=narrow": "tools/go2/jump.webp",
    "/lab/ankle/": "docs/lab/hu-d04.webp",
    "/lab/ankle/?model=teaching": "docs/lab/teaching.webp",
    "/lab/g2-mpc/": "docs/experiments/g2.jpg",
    "/lab/#把控制环调稳": "docs/experiments/challenge.jpg",
    **{f"/assets/tools/servoid/{name}/index.html": f"docs/experiments/{name}.jpg"
       for name in ("joint", "multi")},
    **{url: f"docs/lab/{key}.webp" if "/kinematics/" in url else f"docs/experiments/{key}.jpg"
       for url, key in _SCENE_BY_URL.items()},
}
_LAB_WORDS = {
    "shuttle": "动态避障 在线重规划 实时拖动",
    "avoid": "RRT-Connect OMPL 碰撞检测",
    "frames": "坐标变换 RViz TF2",
    "arm": "IK 逆运动学 余弦定理",
    "trajectory": "MPC 机械臂",
    "astar": "A星 Astar 寻路",
    "kalman": "Kalman",
    "/lab/#把控制环调稳": "阻尼与振荡 调参挑战",
    "/lab/go2/": "四足 ONNX MuJoCo",
    "/lab/go2/?course=narrow": "四足 跳跃 ONNX MuJoCo 机器狗",
    "/lab/ankle/": "MuJoCo 并联踝 运动学",
    "/lab/ankle/?model=teaching": "并联踝 教学模型 运动学",
}


def experiments(page):
    """目录、首页、文章路线、搜索只收录每个入口一次。未知工具也能作为新卡片加入。"""
    entries, cards, examples, groups, topics, seen = [], [], [], [], [], set()
    for item in page.get("experiments") or []:
        if not isinstance(item, dict) or not item.get("title"):
            continue
        href = str(item.get("href", ""))
        if not href.startswith("/") or href.startswith("//") or "\\" in href or href in seen:
            continue
        seen.add(href)
        group = str(item.get("group") or "其他")
        scene = _SCENE_BY_URL.get(href, "g2" if href == "/lab/g2-mpc/" else "")
        local = href.startswith("/lab/#")
        direct = not local and href.startswith(("/lab/", "/assets/tools/"))
        bucket = cards if direct or local else examples
        entry = dict(item, href=href, group=group, scene=scene, direct=direct,
                     image=_LAB_ART.get(href), model=href.startswith("/lab/kinematics/"),
                     words=_LAB_WORDS.get(scene or href, ""),
                     number=f"{len(bucket) + 1:02}", anchor=group if group not in groups else "",
                     jump=href == "/lab/go2/?course=narrow", frames=scene == "frames")
        bucket.append(entry)
        entries.append(entry)
        if group not in groups:
            groups.append(group)
        if bucket is cards and group not in topics:
            topics.append(group)
    tabs = [("all", "全部")]
    if cards:
        tabs += [("direct", "独立实验"), *((name, name) for name in topics)]
        if examples:
            tabs.append(("examples", "文内示例"))
    else:
        tabs.extend((name, name) for name in groups)
    ankle = next((e for e in cards if e["href"] == "/lab/ankle/"),
                 dict(title="并联踝实验台", href="/lab/ankle/", summary="分别驱动两台电机，观察脚底的俯仰与侧倾。"))
    response = dict(title="阻尼与振荡", summary="从静止到 1 米，调整阻尼比，看它何时能停稳。")
    return dict(ankle=ankle, response=response, experiments=entries, cards=cards, examples=examples,
                direct_count=sum(e["direct"] for e in cards), local_count=sum(not e["direct"] for e in cards),
                example_count=len(examples), controls=controls("lab", "搜索实验或关键词", tabs))
