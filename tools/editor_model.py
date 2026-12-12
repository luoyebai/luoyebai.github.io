"""Lossless source slices and conservative, editable Markdown block models.

The source slices, not the editor JSON, are the authority for unchanged blocks.
This module never renders HTML: unsupported syntax stays in an inert rawBlock.
"""
from __future__ import annotations

from html.parser import HTMLParser
import re

import mdparse


ESCAPABLE = frozenset(r"\`*_{}[]()#+-.!|><$~:")
HTML_TAG = re.compile(r"<!--|</?[A-Za-z][\w-]*(?:\s[^<>]*)?/?>")
DOC_SEPARATOR = re.compile(r"^\s*(?:-{3,}|\+{4,})\s*$")
EDITOR_LINK = re.compile(r'\[((?:\\.|[^\]\\])+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)')
EDITOR_IMAGE = re.compile(r'!\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)')
EDITOR_MARK = re.compile(r"<(strong|em|del)>(.*?)</\1>", re.S)


class Unsupported(ValueError):
    """Source needs an opaque block rather than a lossy editor conversion."""


def _text(value: str, marks: list[dict] | None = None) -> dict:
    result = {"type": "text", "text": value}
    if marks:
        result["marks"] = marks
    return result


def _append(nodes: list[dict], node: dict) -> None:
    if (nodes and node["type"] == "text" and nodes[-1]["type"] == "text"
            and node.get("marks") == nodes[-1].get("marks")):
        nodes[-1]["text"] += node["text"]
    else:
        nodes.append(node)


def _safe_destination(value: str) -> bool:
    # The editor must not turn a source URL into active script or HTML.
    return not re.match(r"\s*(?:javascript|vbscript|data):", value, re.I)


def inline(text: str, marks: list[dict] | None = None, depth: int = 0) -> list[dict]:
    """Parse the editable subset directly from Markdown, never from HTML."""
    if depth > 20:
        raise Unsupported("复杂行内格式")
    marks = marks or []
    nodes: list[dict] = []
    i = 0
    emphasis = ((mdparse.BOLD_ITALIC, ("bold", "italic")),
                (mdparse.BOLD, ("bold",)), (mdparse.ITALIC, ("italic",)),
                (mdparse.STRIKE, ("strike",)))
    while i < len(text):
        if text[i] == "\\" and i + 1 < len(text) and text[i + 1] in ESCAPABLE:
            _append(nodes, _text(text[i + 1], marks))
            i += 2
            continue
        match = mdparse.INLINE_CODE.match(text, i)
        if match:
            _append(nodes, _text(mdparse.inline_code_text(match.group(2)), marks + [{"type": "code"}]))
            i = match.end()
            continue
        match = mdparse.MATH_INLINE.match(text, i)
        if match:
            if marks:
                raise Unsupported("带格式的公式")
            nodes.append({"type": "inlineMath", "attrs": {"tex": match.group(1)}})
            i = match.end()
            continue
        if EDITOR_IMAGE.match(text, i):
            raise Unsupported("行内图片")
        match = EDITOR_LINK.match(text, i)
        if match:
            if match.group(3) or not _safe_destination(match.group(2)):
                raise Unsupported("带标题或特殊地址的链接")
            nodes.extend(inline(match.group(1), marks + [
                {"type": "link", "attrs": {"href": match.group(2)}}], depth + 1))
            i = match.end()
            continue
        match = mdparse.ANGLE_LINK.match(text, i) or mdparse.AUTOLINK.match(text, i)
        if match:
            _append(nodes, _text(match.group(1), marks + [
                {"type": "link", "attrs": {"href": match.group(1)}}]))
            i = match.end()
            continue
        match = EDITOR_MARK.match(text, i)
        if match:
            mark = {"strong": "bold", "em": "italic", "del": "strike"}[match.group(1)]
            nodes.extend(inline(match.group(2), marks + [{"type": mark}], depth + 1))
            i = match.end()
            continue
        if HTML_TAG.match(text, i):
            raise Unsupported("HTML / 扩展格式")
        found = False
        for pattern, names in emphasis:
            match = pattern.match(text, i)
            if match:
                nodes.extend(inline(match.group(1), marks + [
                    {"type": name} for name in names], depth + 1))
                i = match.end()
                found = True
                break
        if found:
            continue
        if text[i] == "\n" and i >= 2 and text[i - 2:i] == "  ":
            if nodes and nodes[-1]["type"] == "text":
                nodes[-1]["text"] = nodes[-1]["text"].rstrip(" ")
                if not nodes[-1]["text"]:
                    nodes.pop()
            nodes.append({"type": "hardBreak"})
            i += 1
            continue
        _append(nodes, _text(text[i], marks))
        i += 1
    return nodes


def _paragraph(text: str) -> dict:
    content = inline(text)
    return {"type": "paragraph", **({"content": content} if content else {})}


def _raw(raw: str, label: str) -> dict:
    return {"type": "rawBlock", "attrs": {"raw": raw, "label": label}}


def _list_node(items: list[dict]) -> dict:
    if not items:
        raise Unsupported("列表")
    tasks = [item["checked"] is not None for item in items]
    if any(tasks) and (not all(tasks) or items[0]["ordered"]):
        raise Unsupported("混合任务列表")
    task = all(tasks)
    kind = "taskList" if task else "orderedList" if items[0]["ordered"] else "bulletList"
    node = {"type": kind, "content": []}
    if kind == "orderedList":
        node["attrs"] = {"start": items[0].get("start") or 1}
    for item in items:
        child = {"type": "taskItem" if task else "listItem", "content": [_paragraph(item["text"])]}
        if task:
            child["attrs"] = {"checked": item["checked"]}
        if item["children"]:
            child["content"].append(_list_node(item["children"]))
        node["content"].append(child)
    return node


def _read_list(lines: list[str], start: int) -> tuple[list[dict], int]:
    """Task lists and ordinary bullets use different editable node schemas."""
    first = mdparse.UL.match(lines[start]) or mdparse.OL.match(lines[start])
    indentation = len(first.group(1))
    task = bool(re.match(r"^\[([ xX])\]\s+", first.group(3)))
    limit = len(lines)
    for index in range(start + 1, len(lines)):
        match = mdparse.UL.match(lines[index]) or mdparse.OL.match(lines[index])
        if match and len(match.group(1)) == indentation:
            next_task = bool(re.match(r"^\[([ xX])\]\s+", match.group(3)))
            if next_task != task:
                limit = index
                while limit > start + 1 and not lines[limit - 1].strip():
                    limit -= 1
                break
        elif lines[index].strip() and len(lines[index]) - len(lines[index].lstrip()) <= indentation:
            break
    return mdparse._parse_list(lines[:limit], start)


class _HTMLBalance(HTMLParser):
    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
            "meta", "param", "source", "track", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.stack: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag not in self.VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        if tag in self.stack:
            del self.stack[len(self.stack) - 1 - self.stack[::-1].index(tag):]


def _html_end(lines: list[str], start: int, end: int) -> int:
    """Keep HTML spanning blank lines/Markdown blocks in one protected slice."""
    tracker = _HTMLBalance()
    for line in lines[start:end]:
        # Literal tags in inline code and angle autolinks are not open HTML.
        masked = mdparse.INLINE_CODE.sub("", line)
        tracker.feed(mdparse.ANGLE_LINK.sub("", masked) + "\n")
    while end < len(lines) and (tracker.stack or tracker.rawdata.strip()):
        tracker.feed(lines[end] + "\n")
        end += 1
    return end


def _starts_block(lines: list[str], index: int, kind: str) -> bool:
    line = lines[index]
    return bool(not line.strip() or mdparse.FENCE.match(line)
                or line.strip().startswith("$$") or mdparse.HEADING.match(line)
                or mdparse.HR.match(line) or mdparse.CONTAINER_OPEN.match(line)
                or mdparse.QUOTE.match(line) or mdparse.UL.match(line) or mdparse.OL.match(line)
                or mdparse.RAW_BLOCK.match(line) or mdparse.HTML_BLOCK_OPEN.match(line)
                or mdparse.parse_media_line(line)
                or EDITOR_IMAGE.fullmatch(line.strip())
                or mdparse.SIZED_IMAGE.fullmatch(line.strip())
                or ("|" in line and index + 1 < len(lines) and mdparse.TABLE_SEP.match(lines[index + 1]))
                or (kind == "doc" and (line.strip() == "--" or DOC_SEPARATOR.match(line))))


def _block(lines: list[str], start: int, kind: str) -> tuple[int, dict | None, str]:
    """Return exclusive end, editable JSON (or None), and opaque-block label."""
    line, end, total = lines[start], start + 1, len(lines)
    match = mdparse.FENCE.match(line)
    if match:
        _indent, fence, language, flags = match.groups()
        close = re.compile(r"^\s*" + re.escape(fence[0]) + "{" + str(len(fence)) + r",}\s*$")
        while end < total and not close.match(lines[end]):
            end += 1
        closed = end < total
        code = "\n".join(lines[start + 1:end])
        if closed:
            end += 1
        if language.lower() == "lab":
            return end, None, "实验室 · " + mdparse.EMBED_SCENES.get((flags or code).strip(), ("未知实验",))[0]
        if not closed or flags or language.lower() == "mujoco":
            return end, None, "可运行示例" if "run" in flags.split() else "代码 / 扩展块"
        node = {"type": "codeBlock", "attrs": {"language": language or None}}
        if code:
            node["content"] = [_text(code)]
        return end, node, "代码"
    if line.strip().startswith("$$"):
        rest = line.strip()[2:]
        if not (rest.endswith("$$") and len(rest) > 2):
            while end < total and "$$" not in lines[end]:
                end += 1
            if end < total:
                end += 1
        return end, None, "数学公式"
    match = mdparse.CONTAINER_OPEN.match(line)
    if match:
        depth = 1
        while end < total:
            if mdparse.CONTAINER_OPEN.match(lines[end]):
                depth += 1
            elif lines[end].strip() == ":::":
                depth -= 1
            end += 1
            if not depth:
                break
        kind_name = match.group(1).lower()
        if kind_name == "gridtable" and not depth:
            try:
                rows = []
                for row in mdparse.grid_rows(lines[start + 1:end - 1]):
                    cells = [{"type": "tableHeader" if header else "tableCell",
                              "attrs": {"colspan": cols, "rowspan": height, "textAlign": align},
                              "content": [_paragraph(text) for text in paragraphs]}
                             for cols, height, header, align, paragraphs in row]
                    rows.append({"type": "tableRow", "content": cells})
                return end, {"type": "table", "content": rows}, "表格"
            except (ValueError, Unsupported, RecursionError):
                return end, None, "合并表格"
        if kind_name == "columns":
            return end, None, "双栏排版"
        return end, None, "图组" if kind_name in mdparse.GALLERY_KINDS else "提示容器"
    if kind == "doc" and line.strip() == "--":
        return end, {"type": "stepBreak", "attrs": {"raw": "--"}}, "分步"
    if kind == "doc" and DOC_SEPARATOR.match(line):
        return end, None, "分页"
    match = mdparse.HEADING.match(line)
    if match:
        return end, {"type": "heading", "attrs": {"level": len(match.group(1))},
                     "content": inline(match.group(2).strip())}, "标题"
    if mdparse.HR.match(line):
        return end, {"type": "horizontalRule"}, "分隔线"
    if mdparse.QUOTE.match(line):
        quoted = [mdparse.QUOTE.match(line).group(1)]
        while end < total and mdparse.QUOTE.match(lines[end]):
            quoted.append(mdparse.QUOTE.match(lines[end]).group(1))
            end += 1
        children = parse("\n".join(quoted), kind)["blocks"]
        if any(child["node"]["type"] in ("rawBlock", "stepBreak") for child in children):
            return end, None, "引用 / 扩展格式"
        return end, {"type": "blockquote", "content": [child["node"] for child in children]
                    or [{"type": "paragraph"}]}, "引用"
    if "|" in line and end < total and mdparse.TABLE_SEP.match(lines[end]):
        aligns = []
        for separator in mdparse._split_row(lines[end]):
            separator = separator.strip()
            aligns.append("center" if separator.startswith(":") and separator.endswith(":") else
                          "right" if separator.endswith(":") else "left" if separator.startswith(":") else "")
        rows = [mdparse._split_row(line)]
        end += 1
        while end < total and "|" in lines[end] and lines[end].strip():
            rows.append(mdparse._split_row(lines[end]))
            end += 1
        if len(aligns) != len(rows[0]) or any(len(row) != len(rows[0]) for row in rows):
            return end, None, "不规则表格"
        content = []
        for number, row in enumerate(rows):
            cells = []
            for index, cell in enumerate(row):
                node = {"type": "tableHeader" if number == 0 else "tableCell",
                        "content": [_paragraph(cell.strip())]}
                if aligns[index]:
                    node["attrs"] = {"textAlign": aligns[index]}
                cells.append(node)
            content.append({"type": "tableRow", "content": cells})
        return end, {"type": "table", "content": content}, "表格"
    if mdparse.UL.match(line) or mdparse.OL.match(line):
        items, end = _read_list(lines, start)
        return end, _list_node(items), "列表"
    sized = mdparse.SIZED_IMAGE.fullmatch(line.strip())
    image = sized or EDITOR_IMAGE.fullmatch(line.strip())
    if image and not image.group(2).lower().endswith(mdparse.VIDEO_EXT) and _safe_destination(image.group(2)):
        alt = re.sub(r"\\([\\`*_{}\[\]()#+\-.!|><$~])", r"\1", image.group(1))
        attrs = {"src": image.group(2), "alt": alt, "title": image.group(3) or None}
        if sized:
            attrs["widthPercent"] = int(sized.group(4))
        return end, {"type": "image", "attrs": attrs}, "图片"
    media = mdparse.parse_media_line(line)
    if media:
        if len(media) == 1 and not media[0][3] and _safe_destination(media[0][0]):
            source, alt, title, _ = media[0]
            return end, {"type": "image", "attrs": {"src": source, "alt": alt, "title": title or None}}, "图片"
        return end, None, "视频" if any(item[3] for item in media) else "图组"
    if mdparse.RAW_BLOCK.match(line) or mdparse.HTML_BLOCK_OPEN.match(line) or line.lstrip().startswith("<!--"):
        return _html_end(lines, start, end), None, "插图" if "<!--fig:" in line else "HTML / 扩展块"
    while end < total and not _starts_block(lines, end, kind):
        end += 1
    return end, _paragraph("\n".join(lines[start:end])), "Markdown / 扩展格式"


def _editable_columns(lines: list[str], kind: str) -> dict | None:
    """Expose valid pairs as live blocks without changing the source-mode contract."""
    ratio = mdparse.CONTAINER_OPEN.match(lines[0])[2].strip() or "1:1"
    cuts = [i for i, line in enumerate(lines) if line.strip() == "|||"]
    if len(cuts) != 1 or ratio not in mdparse.COLUMN_RATIOS or lines[-1].strip() != ":::":
        return None
    cells = []
    for side in (lines[1:cuts[0]], lines[cuts[0] + 1:-1]):
        parts = parse("\n".join(side), kind, columns=False)["blocks"]
        if any(part["node"].get("attrs", {}).get("label") in {"双栏排版", "分页"} for part in parts):
            return None
        cells.append({"type": "column", "content": [p["node"] for p in parts] or [_paragraph("")]})
    return {"type": "columns", "attrs": {"ratio": ratio}, "content": cells}


def parse(body: str, kind: str = "post", *, columns: bool = True) -> dict:
    """Return blocks and tail; concatenating before+raw and tail equals body."""
    if kind not in ("post", "project", "page", "doc"):
        raise ValueError("kind 非法")
    # Only CR/LF are Markdown newlines. splitlines would also split Unicode
    # separators such as U+2028; preserve them as ordinary text instead.
    source_lines = re.findall(r"[^\r\n]*(?:\r\n|\r|\n|$)", body)
    if source_lines and source_lines[-1] == "":
        source_lines.pop()
    lines = [line.rstrip("\r\n") for line in source_lines]
    blocks: list[dict] = []
    cursor, before = 0, ""
    while cursor < len(lines):
        if not lines[cursor].strip():
            before += source_lines[cursor]
            cursor += 1
            continue
        try:
            end, node, label = _block(lines, cursor, kind)
        except (Unsupported, RecursionError):
            # Find the full original structural block even if its inline
            # conversion failed, rather than splitting its trailing lines.
            end, node, label = _opaque_end(lines, cursor, kind), None, "Markdown / 扩展格式"
        raw = "".join(source_lines[cursor:end])
        if (not mdparse.FENCE.match(lines[cursor])
                and not mdparse.CONTAINER_OPEN.match(lines[cursor])
                and not lines[cursor].strip().startswith("$$")
                and HTML_TAG.search(mdparse.INLINE_CODE.sub("", "\n".join(lines[cursor:end])))):
            extended = _html_end(lines, cursor, end)
            if extended != end:
                end, node = extended, None
                raw = "".join(source_lines[cursor:end])
        blocks.append({"id": "block-" + str(len(blocks)), "raw": raw, "before": before,
                       "node": node or _raw(raw, label)})
        if columns and label == "双栏排版":
            pair = _editable_columns(lines[cursor:end], kind)
            if pair:
                blocks[-1]["editable"] = pair
        before, cursor = "", max(cursor + 1, end)
    return {"blocks": blocks, "tail": before}


def _opaque_end(lines: list[str], start: int, kind: str) -> int:
    """Recover a structural span after inline conversion rejects its syntax."""
    end = start + 1
    if mdparse.UL.match(lines[start]) or mdparse.OL.match(lines[start]):
        return _read_list(lines, start)[1]
    if mdparse.QUOTE.match(lines[start]):
        while end < len(lines) and mdparse.QUOTE.match(lines[end]):
            end += 1
    elif "|" in lines[start] and end < len(lines) and mdparse.TABLE_SEP.match(lines[end]):
        end += 1
        while end < len(lines) and lines[end].strip() and "|" in lines[end]:
            end += 1
    elif not mdparse.HEADING.match(lines[start]):
        while end < len(lines) and not _starts_block(lines, end, kind):
            end += 1
    return end
