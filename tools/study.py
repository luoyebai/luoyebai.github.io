"""Build article guides from the actual rendered headings, code and article metadata.

Author fields are optional single-line Markdown comments, for example
<!-- 前置：读过 ROS 2 的发布订阅示例。 -->
<!-- 摘要：这节的关键结论。 --> directly after the section heading
<!-- 符号：ζ=阻尼比；K=刚度 -->
<!-- 讲解：1=导入依赖；3-4=核对输入 -->
<!-- 对比：zeta=0.5⇒zeta=1.0 --> before the code, with a unique search string
<!-- 路线：doc-slug / article-slug / project-slug / 阻尼与振荡 -->
The @ suffix can target a heading or unique piece of source. This lets the
author keep all notes in a single <div hidden data-study> at the end.
"""
from __future__ import annotations

import html
import json
import re
from collections import Counter

import catalog


_EMPTY_GROUP = re.compile(r'^<div hidden data-study>\s*</div>\s*$', re.M)
_NOTE = re.compile(
    r"^<!--\s*(前置|摘要|符号|讲解|对比|路线)(?:@([^:：\r\n]+))?[:：]([^\r\n]*?)\s*-->[ \t]*$", re.M)
_HEADING = re.compile(r'<h([234]) id="([^"]+)">')
_CODE = re.compile(r'<pre class="code-pre"[^>]*><code\b[^>]*>(.*?)</code></pre>', re.S)
_NON_TEXT = re.compile(
    r"<(?:script|style|svg)\b[^>]*>[\s\S]*?</(?:script|style|svg)>"
    r'|<pre class="code-pre" data-demo-code[^>]*>[\s\S]*?</pre>'
    r"|<button\b[^>]*>[\s\S]*?</button>|<!--[\s\S]*?-->")
_TAG = re.compile(r'<[^>]*>')
_READING = re.compile(r"[\u3400-\u9fff]|[A-Za-z0-9_]+")
_SECTION = re.compile(r"<p(?: [^>]+)?>(.*?)</p>", re.S)


def _plain(text):
    return html.unescape(_TAG.sub("", text))


def _weight(markup):
    return sum(1 if word[0] >= "\u3400" else 1.9 for word in _READING.findall(_plain(markup)))


def _extract(markup):
    """Prefer a complete prose sentence over a caption or code block."""
    for para in _SECTION.findall(markup):
        if '<img ' in para or '<button ' in para:
            continue
        text = " ".join(_plain(para).split())
        if len(text) < 9:
            continue
        sentence = re.split(r"(?<=[。？！])", text)[0].strip()
        if len(sentence) < 9:
            sentence = text
        return sentence if len(sentence) <= 90 else sentence[:88] + "…"
    return ""


def _course(post, docs, projects, posts, pages, itinerary):
    """Use author choices when available. Never emit links to absent targets."""
    chosen = [s.strip() for s in itinerary.split("/")]
    chosen += [""] * max(0, 4 - len(chosen))
    tags = set(post.get("tags") or ())
    route = []

    def pick(group, slug, label):
        candidates = [item for item in group if item.get("url") != post.get("url")
                      and item.get("url") and (not item.get("archived") or item["slug"] == slug)]
        item = next((item for item in candidates if item["slug"] == slug), None)
        if item is None:
            linked = [item for item in candidates if 'href="' + item["url"] in post["html"]]
            scores = Counter({item["slug"]: len(tags.intersection(item.get("tags", [])))
                              for item in candidates})
            ranked = sorted(linked or candidates, key=lambda entry: -scores[entry["slug"]])
            if ranked and (linked or scores[ranked[0]["slug"]]):
                item = ranked[0]
        if item is not None:
            route.append(dict(kind=label, title=item["title"], href=item["url"]))

    pick(docs, chosen[0], "课件")
    pick(posts, chosen[1], "文章")
    pick(projects, chosen[2], "项目")
    lab = next((item for item in pages if item.get("slug") == "lab"), None)
    if lab:
        entries = catalog.experiments(lab)
        options = entries["experiments"]
        experiment = next((e for e in options if e["title"] == chosen[3]), None)
        if not experiment and chosen[3] in catalog.SCENE_ALIASES:
            scene = catalog.SCENE_ALIASES[chosen[3]]
            experiment = next((e for e in options if e.get("scene") == scene), None)
        if not experiment:
            experiment = next((e for e in options if e["href"].split("#")[0] == post["url"]), None)
        route.append(dict(kind="实验", title=experiment["title"] if experiment else lab["title"],
                          href=experiment["href"] if experiment else lab["url"]))
    return route


def _target(sections, name, offset):
    if name:
        return next((s for s in sections if s["title"] == name or s["anchor"] == name), None)
    return next((s for s in reversed(sections) if s["_offset"] < offset), None)


def _example(blocks, name, offset):
    if name:
        matches = [i for i, (_, text) in enumerate(blocks) if name in text]
        return matches[0] if len(matches) == 1 else None
    return next((i for i, (start, _) in enumerate(blocks) if offset < start), None)


def _walkthrough(value, source):
    lines = source.split("\n")
    steps = []
    for raw in re.split("[;；]", value):
        m = re.fullmatch(r"\s*(\d+)(?:-(\d+))?\s*=\s*(.+?)\s*", raw)
        if not m:
            continue
        a, b = int(m[1]), int(m[2] or m[1])
        if 1 <= a <= b <= len(lines):
            steps.append(dict(start=a, end=b, text=m[3]))
    return steps


def without_notes(markup):
    """Omit authoring comments and their container in site and offline articles."""
    return _EMPTY_GROUP.sub("", _NOTE.sub("", markup))


def guide(post, docs, projects, posts, pages):
    """One pass over markup. Return trusted rendered article HTML and escaped data."""
    markup = post["html"]
    toc = {row["id"]: row for row in post.get("toc", [])}
    primary = 2 if sum(h["level"] == 2 for h in toc.values()) >= 2 else 3
    headings = [(m.start(), toc[m[2]]) for m in _HEADING.finditer(markup)
                if int(m[1]) <= primary and m[2] in toc]
    sections, weights = [], []
    for i, (offset, row) in enumerate(headings):
        end = headings[i + 1][0] if i + 1 < len(headings) else len(markup)
        segment = _NON_TEXT.sub(" ", markup[offset:end])
        weights.append(_weight(segment))
        title = re.sub(r"[*\x60]", "", row["text"])
        sections.append(dict(_offset=offset, title=title, anchor=row["id"],
                             summary=_extract(segment)))
    total = sum(weights) or 1
    for index, (section, weight) in enumerate(zip(sections, weights), 1):
        minutes = max(1, round(weight / total * post.get("minutes", 1)))
        section.update(number=f"{index:02d}", duration="约 " + str(minutes) + " 分钟"
                       if weight / total * post.get("minutes", 1) >= .75 else "不到 1 分钟")

    preface = ""
    itinerary = ""
    blocks = [(m.start(), _plain(m[1])) for m in _CODE.finditer(markup)]
    examples, symbols = {}, {}
    for note in _NOTE.finditer(markup):
        kind, name, value = (s.strip() if s else "" for s in note.groups())
        if kind == "前置":
            preface = value
        elif kind == "路线":
            itinerary = value
        elif kind == "摘要":
            target = _target(sections, name, note.start())
            if target:
                target["summary"] = value
        elif kind == "符号":
            scope = _target(sections, name, note.start()) if name else None
            if name and scope is None:
                continue
            table = symbols.setdefault(scope["anchor"] if scope else "", {})
            for entry in re.split("[;；]", value):
                key, _, definition = entry.partition("=")
                if key.strip() and definition.strip():
                    table[key.strip()] = definition.strip()
        elif kind in ("讲解", "对比"):
            index = _example(blocks, name, note.start())
            if index is None:
                continue
            source = blocks[index][1]
            example = examples.setdefault(index, {})
            if kind == "讲解":
                example["steps"] = _walkthrough(value, source)
            else:
                before, _, after = value.partition("⇒")
                if before.strip() and after.strip() and source.count(before.strip()) == 1:
                    example["variant"] = [before.strip(), after.strip()]

    data = dict(examples=examples, symbols=symbols, anchors=[s["anchor"] for s in sections])
    for section in sections:
        del section["_offset"]
    # Keep content editable in the source while eliminating duplicate copies of
    # the annotations from the generated article and its search text.
    cleaned = without_notes(markup)
    return dict(html=cleaned, sections=sections, primer=preface,
                path=_course(post, docs, projects, posts, pages, itinerary),
                data=json.dumps(data, ensure_ascii=False, separators=(",", ":"))
                .replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026"))
