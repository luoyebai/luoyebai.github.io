"""Read-only publication checks over the live manuscript, including unsaved input.

Use the renderer's source map for line hints. Never execute manuscript code
on the host. KaTeX and demo checks run in the editor's browser.
"""
import html.parser
import json
from pathlib import Path
import re
from urllib.parse import unquote, urljoin, urlsplit

import deck
import mdparse

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = {"post": "posts", "doc": "docs", "project": "projects", "page": "pages"}
# Deliberately short list of high-confidence mistakes common in the blog's subject matter.
# Show suggestions only; terminology and quotations stay under the author's control.
SUGGEST = {
    "以经": "已经", "因该": "应该", "必需先": "必须先", "在次运行": "再次运行", "在次启动": "再次启动",
    "数椐": "数据", "部暑": "部署", "布署": "部署", "配制文件": "配置文件", "安转软件": "安装软件",
    "己经": "已经", "俩个": "两个", "输人参数": "输入参数", "默任": "默认", "反溃": "反馈",
    "坐标糸": "坐标系", "仿真环镜": "仿真环境", "接囗": "接口", "内存泄露": "内存泄漏",
    "阀值": "阈值", "互斥琐": "互斥锁",
    "Pythom": "Python", "Pyhton": "Python", "Pythno": "Python", "Javscript": "JavaScript",
    "JavaScirpt": "JavaScript", "CMakeList.txt": "CMakeLists.txt", "CMakelists.txt": "CMakeLists.txt",
    "Mujoco": "MuJoCo", "GithHub": "GitHub", "Ubunutu": "Ubuntu", "Linxu": "Linux",
}
for word in ("的", "进行", "返回", "运行", "结果", "时间", "需要", "设置", "可以", "函数", "计算", "检查"):
    SUGGEST[word * 2] = word
TYPO = re.compile("|".join(map(re.escape, sorted(SUGGEST, key=len, reverse=True))))
FENCE = re.compile(r"^\s*(?:>\s*)*(\x60{3,}|~{3,})(.*)$")
REPEATED = re.compile(r"([，。；、：])\1+")
TECH = re.compile(mdparse.INLINE_CODE.pattern + r"|https?://[^\s)<]+|\$\$?.*?\$\$?"
                  r"|(?P<comment><!--)|<(?P<raw>pre|code|script|style)(?=[\s>]|$)|<[^<>]*>", re.I)
END_RAW = {tag: re.compile(r"</" + tag + r"\s*>", re.I) for tag in ("pre", "code", "script", "style")}
END_COMMENT = re.compile("-->")


def prose_text(text, closing=None):
    """Keep prose around inline examples, skipping raw code across line breaks."""
    parts, pos = [], 0
    while pos < len(text):
        if closing:
            end = closing.search(text, pos)
            if not end:
                break
            pos, closing = end.end(), None
            continue
        token = TECH.search(text, pos)
        if not token:
            parts.append(text[pos:])
            break
        parts.append(text[pos:token.start()])
        pos = token.end()
        if token["raw"]:
            closing = END_RAW[token["raw"].lower()]
        elif token["comment"]:
            closing = END_COMMENT
    return " ".join(parts), closing


def prose_lines(body, issue=None):
    """Skip fenced code, inline examples, links, comments and display math."""
    fence, equation, closing = "", 0, None
    for no, text in enumerate(body.splitlines(), 1):
        m = FENCE.match(text)
        if fence:
            if m and m[1][0] == fence[0] and len(m[1]) >= len(fence) and not m[2].strip():
                fence = ""
            continue
        if equation:
            if "$$" in text:
                equation = 0
            continue
        if not closing and m:
            fence, start = m[1], no
            continue
        if not closing and text.strip().startswith("$$"):
            if "$$" not in text.strip()[2:]:
                equation = no
            continue
        visible, closing = prose_text(text, closing)
        if visible.strip():
            yield no, visible
    if issue and equation:
        issue("公式", "块公式缺少结尾的 $$", equation)
    if issue and fence:
        issue("内容", f"代码块缺少结尾的 {fence}", start, "hint")


class Markup(html.parser.HTMLParser):
    def __init__(self, kind, slug, front, body):
        super().__init__()
        self.front, self.body = front, body
        self.name = {"kind": kind, "slug": slug, "title": front.get("title") or slug}
        self.url = f"/{slug}/" if kind == "page" else f"/{FOLDERS[kind]}/{slug}/"
        self.line, self.ids, self.refs = 1, set(), []
        self.math, self.demos, self.issues = [], [], []
        self.lang, self.in_demo = "", False
        self.slide_number, self.paragraph, self.in_code = 0, None, False
        if kind == "doc":
            parsed = deck.parse(body, source_map=True, expand_figures=True)
            for name in parsed.get("missingFigures", []):
                self.issue("图片", f"找不到课件插图 {name}", self.find_line(str(name)))
            for number, slide in enumerate(parsed["slides"], 1):
                self.slide_number = number
                self.ids.add(str(number))  # The deck template uses one-based page anchors.
                self.line = slide["source_line"]
                self.feed(slide["html"])
        else:
            self.feed(mdparse.render(body, source_map=True)[0])
        self.close()
        if front.get("cover"):
            self.refs.append((0, str(front["cover"]), True))
        for item in (front.get("links") or []) + (front.get("experiments") or []):
            if isinstance(item, dict):
                self.refs.append((0, str(item.get("href") or ""), False))

    def find_line(self, target):
        return next((i for i, text in enumerate(self.body.splitlines(), 1) if target in text), 1)

    def issue(self, category, message, line=0, level="error"):
        self.issues.append(dict(self.name, category=category, message=message, line=line, level=level))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if str(a.get("data-source-line", "")).isdigit():
            self.line = int(a["data-source-line"])
        if self.slide_number and tag == "p":
            # Soft line breaks still render as one paragraph on the slide.
            self.paragraph, self.paragraph_line = [], self.line
        if tag == "code":
            self.in_code = True
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "img":
            if not a.get("alt", "").strip() and a.get("aria-hidden") != "true":
                self.issue("图片", "建议补充图片说明", self.line, "hint")
            self.refs.append((self.line, a.get("src") or "", True))
        if tag == "a" and "href" in a and "heading-anchor" not in a.get("class", ""):
            self.refs.append((self.line, a["href"] or "", False))
        if "data-tex" in a:
            self.math.append(dict(self.name, line=self.line, tex=a["data-tex"] or "",
                                  display="math-block" in a.get("class", "")))
        if a.get("data-demo"):
            self.lang = a["data-demo"]
        if tag == "script":
            self.in_demo = "data-demo-src" in a

    def handle_endtag(self, tag):
        if tag == "code":
            self.in_code = False
        if tag == "p" and self.paragraph is not None:
            text = "".join(self.paragraph)
            self.paragraph = None
            # Approximate line length in full-width characters. Keep this a
            # non-blocking suggestion, independent of the presentation zoom.
            width = sum(1 if c.isascii() else 2 for c in text if not c.isspace())
            if width >= 96:
                self.issue("文字", f"第 {self.slide_number} 页的这段讲解较长。可以精简铺垫，或在话题转换处另起一段。",
                           self.paragraph_line, "hint")
        if tag == "script":
            self.in_demo = False

    def handle_data(self, data):
        if self.paragraph is not None and not self.in_code and not self.in_demo:
            self.paragraph.append(data)
        if self.in_demo:
            try:
                code = json.loads(data)
                if not isinstance(code, str):
                    raise ValueError()
            except ValueError:
                self.issue("实验", "实验代码无法解析", self.line)
                return
            self.demos.append(dict(self.name, lang=self.lang, code=code, line=self.line))

    def proof(self):
        title = self.front.get("title", "").strip()
        if not title:
            self.issue("内容", "标题为空")
        elif len(title) > 34:
            self.issue("内容", "标题较长，请预览手机卡片的换行", level="hint")
        if not self.front.get("summary"):
            self.issue("内容", "建议补充摘要，便于搜索和阅读", level="hint")
        if self.name["kind"] != "doc" and not self.front.get("cover"):
            self.issue("图片", "未选择封面", level="hint")
        meta = [(0, prose_text(value)[0]) for value in (title, str(self.front.get("summary", "")))]
        for line, text in [*meta, *prose_lines(self.body, self.issue)]:
            for m in TYPO.finditer(text):
                if m[0] == "的的" and text[max(0,m.start()-1):m.start()] == "目":
                    continue
                self.issue("文字", f"「{m[0]}」是否应为「{SUGGEST[m[0]]}」？", line, "hint")
            if REPEATED.search(text):
                self.issue("文字", "检查重复标点", line, "hint")


def path_index(root, cfg, pages):
    routes = {key: None for key in ("/", "/posts/", "/projects/", "/docs/", "/tags/", "/archive/", "/graph/",
                                     "/lab/ankle/", "/lab/g2-mpc/", "/lab/kinematics/", "/lab/go2/", "/lab/workbench/", "/lab/arm-planner/", "/feed.xml", "/sitemap.xml", "/404.html")}
    for col in cfg.get("docs", {}).get("collections", []):
        routes[f"/docs/{col['id']}/"] = None
    for page in pages:
        if page.name["kind"] in ("post", "project"):
            for tag in page.front.get("tags", []):
                routes[f"/tags/{mdparse.slugify(str(tag))}/"] = None
        routes[page.url] = page.ids
        for alias in page.front.get("aliases", []):
            routes[alias] = page.ids
        if page.url == "/lab/":
            page.ids.update(["lab-directory", "scene-directory", "mujoco-并联踝实验"])
            page.ids.update(e.get("group") for e in page.front.get("experiments", []) if isinstance(e, dict))
    return routes


def check_ref(page, raw, image, routes, assets, cfg):
    if not raw.strip():
        return "地址为空"
    if raw.startswith(("mailto:", "tel:", "data:image/")):
        return ""
    if raw.startswith("assets/"):
        raw = "/" + raw
    try:
        dst = urlsplit(urljoin("https://local.invalid" + page.url, raw))
        if dst.scheme not in ("https", "http") or not dst.hostname:
            return "地址格式无效"
        if dst.hostname not in ("local.invalid", urlsplit(cfg.get("site", {}).get("url", "")).hostname):
            return None
    except ValueError:
        return "地址格式无效"
    path = unquote(dst.path)
    base = cfg.get("build", {}).get("basePath", "").rstrip("/")
    if base and path.startswith(base + "/"):
        path = path[len(base):]
    if path.startswith("/assets/"):
        try:
            f = (assets / path[8:]).resolve()
            if f.is_relative_to(assets) and f.is_file():
                return ""
        except (OSError, ValueError):
            pass
        return "找不到图片" if image else "找不到附件"
    if image:
        return "找不到图片"
    # Normalize generated routes only. An asset may itself be named index.html.
    if path.endswith("/index.html"):
        path = path.removesuffix("index.html")
    if path not in routes:
        return "找不到站内页面"
    fragment = unquote(dst.fragment)
    if fragment and routes[path] is not None and fragment not in routes[path]:
        return "找不到章节锚点"
    return ""


def scan(root, cfg, current=None):
    """Use the current editor buffer in place of its on-disk edition, without saving it."""
    root = Path(root)
    pages = []
    for kind, directory in FOLDERS.items():
        for path in sorted((root / "content" / directory).glob("*.md")):
            front, body = mdparse.parse_front_matter(path.read_text(encoding="utf8"))
            slug = front.get("slug") or path.stem
            if front.get("draft") or (current and (kind, slug) == (current["kind"], current.get("originalSlug"))):
                continue
            pages.append(Markup(kind, slug, front, body.lstrip("\n")))
    targets = pages
    if current:
        front = current["front"]
        active = Markup(current["kind"], front.get("slug") or current.get("originalSlug") or "new",
                        front, current["body"])
        pages.append(active)
        targets = [active]
    routes = path_index(root, cfg, pages)
    assets = (root / "assets").resolve()
    out = dict(count=len(targets), issues=[], formulas=[], demos=[], external=[], references=0)
    for page in targets:
        page.proof()
        for line, href, image in page.refs:
            out["references"] += 1
            error = check_ref(page, href, image, routes, assets, cfg)
            if error is None:
                out["external"].append(dict(page.name, line=line, url=href, image=image))
            elif error:
                page.issue("图片" if image else "链接", error + " · " + href[:200], line)
        out["issues"].extend(page.issues)
        out["formulas"].extend(page.math)
        out["demos"].extend(page.demos)
    return out


def main():
    """Scan the published manuscripts without saving, executing code or fetching URLs."""
    cfg = json.loads((ROOT / "site.config.json").read_text(encoding="utf-8"))
    report = scan(ROOT, cfg)
    errors = 0
    for item in report["issues"]:
        errors += int(item["level"] == "error")
        where = f"正文第 {item['line']} 行" if item["line"] else "元数据"
        print(f"[{item['level']}] {item['kind']}/{item['slug']} {where} · {item['message']}")
    print(f"检查 {report['count']} 份内容、{report['references']} 条引用，"
          f"{errors} 处错误，{len(report['issues']) - errors} 条提示。")
    return int(errors > 0)


if __name__ == "__main__":
    raise SystemExit(main())
