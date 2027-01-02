"""前台资源清单。页面只需声明它使用的模块，生成器自动打包和分发。"""
from pathlib import Path


SHARED = {
    "site.css": ("base.css", "components.css", "columns.css", "loading.css", "demo.css",
                 "effects.css", "performance.css", "reading.css", "reading-tools.css", "interface.css", "print.css"),
    "site.js": ("theme.js", "effects.js", "cursor.js", "search.js", "loading.js", "site.js", "card-actions.js", "offline.js"),
}

# 同一组模块可以挂在多个页面。阅读进度脚本要在课件初始化之后运行。
LAB = ("catalog.css", "lab-ui.css")
PAGES = {
    "page-home": (*LAB, "discovery.css", "go2-play.css", "orbit-hero.css", "home-flow.css",
                  "orbit-field.js",),
    "page-list": ("catalog.css", "library.css", "library.js"),
    "page-go2": (*LAB, "go2-play.css"),
    "page-lab": (*LAB, "go2-play.css", "ankle-preview.css", "step-chart.css", "lab.css", "library.js", "response.js"),
    "page-g2-mpc": LAB,
    "page-ankle": (*LAB, "ankle-preview.css"),
    "page-kinematics": LAB,
    "page-arm-planner": LAB,
    "page-workbench": LAB,
    "page-projects": ("catalog.css",),
    "page-tags": ("catalog.css",),
    "page-archive": ("catalog.css",),
    "page-post": ("library.css", "study.css", "library.js", "annotation-sync.js", "study.js"),
    "page-learning": ("discovery.css", "learning.js"),
    "page-links": ("links.css", "links.js"),
    "page-docs": ("catalog.css", "docs.css"),
    "page-doc": ("docs.css", "docs.js"),
    "page-404": ("404.css", "404.js"),
    "page-graph": ("catalog.css", "graph.css", "graph.js"),
}

# 根据最终 HTML 决定是否需要运行时，Markdown 中的代码示例不触发加载。
ENHANCEMENTS = {
    ' data-demo="': "demo.js",
    ' data-mujoco-tool="': "lab-embed.js",
    ' data-lab-tool="': "lab-embed.js",
    ' data-tex="': "math.js",
}


def for_page(body_class: str, markup: str = "") -> tuple[list[str], list[str]]:
    files = [name for key in body_class.split() for name in PAGES.get(key, ())]
    files += [name for marker, name in ENHANCEMENTS.items() if marker in markup]
    if ' data-notebook="' in markup:
        files += ["notebook.css", "notebook.js"]
    if ' data-dynamics="slide"' in markup:
        files += ["dynamics.css", "dynamics.js"]
    files = list(dict.fromkeys(files))
    return ([name for name in files if name.endswith(".css")],
            [name for name in files if name.endswith(".js")])


def bundles(static: str):
    """显式清单避免误发开发文件。缺失资源时在构建期直接指出源文件。"""
    def read(name):
        return (Path(static) / name.split(".")[-1] / name).read_text(encoding="utf-8")

    for target, names in SHARED.items():
        yield target, "\n".join(f"/* ===== {name} ===== */\n{read(name)}" for name in names)
    separate = {name for files in PAGES.values() for name in files}
    separate.update(ENHANCEMENTS.values())
    separate.add("reading.js")
    separate.update(("notebook.css", "notebook.js", "dynamics.css", "dynamics.js"))
    for name in sorted(separate):
        yield name, read(name)
