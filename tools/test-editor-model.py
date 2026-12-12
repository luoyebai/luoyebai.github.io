"""Markdown import must be editable where supported and lossless everywhere."""
from pathlib import Path
import json
import shutil
import subprocess
import unittest
from unittest.mock import patch

import admin
import editor_model
import mdparse


def rebuild(model):
    return "".join(block["before"] + block["raw"] for block in model["blocks"]) + model["tail"]


def walk(node):
    yield node
    for child in node.get("content", []):
        yield from walk(child)


class Request(admin.Handler):
    def __init__(self, body=None):
        self.request_body = body or {}
        self.result = None
        self.status = None
        self.path = "/api/editor/parse"

    def read_body(self):
        return self.request_body

    def json_out(self, value, status=200):
        self.result, self.status = value, status


class ModelTests(unittest.TestCase):
    def parse(self, body, kind="post"):
        model = editor_model.parse(body, kind)
        self.assertEqual(rebuild(model), body)
        self.assertEqual(len({block["id"] for block in model["blocks"]}), len(model["blocks"]))
        return model

    def node(self, body, kind="post"):
        blocks = self.parse(body, kind)["blocks"]
        self.assertEqual(len(blocks), 1)
        return blocks[0]["node"]

    def test_columns_share_lossless_import_and_rendering(self):
        pair = "::: columns 1:2\n**说明**\n\n|||\n\n![图](/assets/sample.png)\n:::"
        for kind in ("post", "doc"):
            attrs = self.node(pair, kind)["attrs"]
            self.assertEqual(attrs["raw"], pair)
            self.assertEqual(attrs["label"], "双栏排版")
        markup, _ = mdparse.render(pair, source_map=True)
        self.assertIn('data-layout="wide-right"', markup)
        self.assertIn('data-source-line="1"', markup)
        self.assertEqual(markup.count('class="column-content"'), 2)
        self.assertIn('<strong>说明</strong>', markup)
        self.assertIn('src="/assets/sample.png"', markup)
        for bad in (pair.replace("1:2", "999:1"), pair.replace("|||", ""), pair.replace("|||", "|||\n|||")):
            with self.assertRaises(ValueError):
                mdparse.render(bad)

    def test_all_repository_content_round_trips_without_rendering(self):
        paths = list((Path(__file__).resolve().parents[1] / "content").rglob("*.md"))
        self.assertGreater(len(paths), 20)
        kinds = {"posts": "post", "projects": "project", "pages": "page", "docs": "doc"}
        with patch.object(mdparse, "render", side_effect=AssertionError("Do not render imported HTML")):
            for path in paths:
                original = path.read_bytes().decode("utf-8")
                kind = kinds[path.parent.name]
                with self.subTest(path=path.name):
                    self.parse(original, kind)
                    self.parse(mdparse.parse_front_matter(original)[1], kind)

    def test_whitespace_crlf_emoji_and_unicode_line_separator_are_exact(self):
        for body in ("", " \r\n\t\n", "\r\n## 中文 🛰️\r\n\r\n正文🙂\r\n  \r\n",
                     "# first\rtext\r\rnext", "one\u2028two\n\nlast", "without a final newline"):
            with self.subTest(body=body):
                self.parse(body)
        model = self.parse("\r\n# 🛰️\r\n\r\ntext\r\n\t\r\n")
        self.assertEqual(model["blocks"][0]["before"], "\r\n")
        self.assertEqual(model["blocks"][0]["raw"], "# 🛰️\r\n")
        self.assertEqual(model["tail"], "\t\r\n")

    def test_headings_paragraphs_marks_links_and_math(self):
        heading = self.node("### 中文标题\n")
        self.assertEqual(heading["attrs"]["level"], 3)
        node = self.node("普通 **粗体** *斜体* ~~删除~~ `x < y` [链接](https://example.test/) $x_1$。")
        mark_types = {mark["type"] for child in node["content"] for mark in child.get("marks", [])}
        self.assertEqual(mark_types, {"bold", "italic", "strike", "code", "link"})
        self.assertIn({"type": "inlineMath", "attrs": {"tex": "x_1"}}, node["content"])
        triple = self.node("***粗斜体***")
        self.assertEqual([m["type"] for m in triple["content"][0]["marks"]], ["bold", "italic"])

    def test_ordered_nested_and_task_lists(self):
        ordered = self.node("3. 三\n4. 四\n  - 子项\n")
        self.assertEqual(ordered["type"], "orderedList")
        self.assertEqual(ordered["attrs"]["start"], 3)
        self.assertEqual(ordered["content"][1]["content"][1]["type"], "bulletList")
        tasks = self.node("- [x] 完成\n- [ ] 继续\n")
        self.assertEqual(tasks["type"], "taskList")
        self.assertEqual([item["attrs"]["checked"] for item in tasks["content"]], [True, False])
        self.assertEqual([block["node"]["type"] for block in self.parse("- [x] 完成\n- 普通\n")["blocks"]],
                         ["taskList", "bulletList"])

    def test_list_task_transitions_split_without_losing_blank_lines(self):
        body = "- 第一项\n- 第二项\n\n- [ ] 待完成\n- [x] 已完成\n"
        blocks = self.parse(body)["blocks"]
        self.assertEqual([block["node"]["type"] for block in blocks], ["bulletList", "taskList"])
        self.assertEqual(blocks[1]["before"], "\n")
        self.assertEqual(blocks[0]["raw"], "- 第一项\n- 第二项\n")
        self.assertEqual(len(blocks[1]["node"]["content"]), 2)

    def test_hard_breaks_stay_editable_after_saving(self):
        paragraph = self.node("first  \nsecond")
        self.assertEqual(paragraph["content"], [{"type": "text", "text": "first"},
                                              {"type": "hardBreak"}, {"type": "text", "text": "second"}])
        self.assertIn("first<br>\nsecond", mdparse.render("first  \nsecond")[0])
        self.assertEqual(self.node("- first  \n  second")["content"][0]["content"][0], paragraph)

    def test_safe_inline_mark_boundaries_do_not_require_raw_blocks(self):
        body = "pre<em>mid</em>post <strong>a</strong><em>b</em><strong><em>c</em></strong><strong>d</strong>"
        content = self.node(body)["content"]
        self.assertEqual("".join(node["text"] for node in content), "premidpost abcd")
        styled = [node for node in content if node.get("marks")]
        self.assertEqual([[mark["type"] for mark in node["marks"]] for node in styled],
                         [["italic"], ["bold"], ["italic"], ["bold", "italic"], ["bold"]])
        self.assertIn("pre<em>mid</em>post", mdparse.render(body)[0])
        for unsafe in ('<em onclick="alert(1)">text</em>', '<strong>unclosed', '<script>text</script>'):
            self.assertEqual(self.node(unsafe)["type"], "rawBlock")

    def test_escaped_link_labels_and_image_alts_reopen_as_editable_nodes(self):
        body = r"[\[a\]](https://example.test/a%28b%29?q=x%20y)"
        link = self.node(body)["content"][0]
        self.assertEqual(link["text"], "[a]")
        self.assertEqual(link["marks"][0]["attrs"]["href"], "https://example.test/a%28b%29?q=x%20y")
        self.assertIn(">[a]</a>", mdparse.render(body)[0])
        image = self.node(r"![\[a\]](/a.png)")
        self.assertEqual(image["type"], "image")
        self.assertEqual(image["attrs"]["alt"], "[a]")

    def test_inline_code_padding_keeps_literal_ticks_and_space_only_content(self):
        fixtures = [("`` `x < y & z` ``", "`x < y & z`"), ("`  `", "  "),
                    ("` left`", " left"), ("`right `", "right "), ("`  both  `", " both ")]
        for source, expected in fixtures:
            with self.subTest(source=source):
                self.assertEqual(self.node(source)["content"][0]["text"], expected)
                escaped = expected.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                self.assertEqual(mdparse.inline(source), "<code>" + escaped + "</code>")

    def test_table_code_pipes_do_not_create_columns_and_incomplete_spans_do(self):
        body = "| A | B |\n| --- | --- |\n| `x|y` | $|z|$ |\n"
        table = self.node(body)
        self.assertEqual([len(row["content"]) for row in table["content"]], [2, 2])
        self.assertEqual(table["content"][1]["content"][0]["content"][0]["content"][0],
                         {"type": "text", "text": "x|y", "marks": [{"type": "code"}]})
        rendered = mdparse.render(body)[0]
        self.assertIn("<code>x|y</code>", rendered)
        self.assertEqual(rendered.count("<td>"), 2)
        self.assertEqual(len(mdparse._split_row("| `unclosed | still separate |")), 2)
        self.assertEqual(len(mdparse._split_row(r"| literal \| pipe | $|x|$ |")), 2)

    @unittest.skipUnless(shutil.which("node"), "Node is required for the editor serialization integration")
    def test_real_editor_serializer_reopens_new_content_and_renders_it(self):
        def text(value, *marks):
            return {"type": "text", "text": value, **({"marks": [{"type": mark} for mark in marks]} if marks else {})}

        def paragraph(*content):
            return {"type": "paragraph", "content": list(content)}

        fixtures = {
            "word italic": paragraph(text("pre"), text("mid", "italic"), text("post")),
            "adjacent marks": paragraph(text("a", "bold"), text("b", "italic"), text("c", "bold", "italic"), text("d", "bold")),
            "overlapping marks": paragraph(text("ab", "bold"), text("cd", "bold", "italic"), text("ef", "bold")),
            "literal code": paragraph(text("`x < y & z`", "code")),
            "hard break": paragraph(text("first"), {"type": "hardBreak"}, text("second")),
            "nested list": {"type": "bulletList", "content": [{"type": "listItem", "content": [
                paragraph(text("parent")), {"type": "orderedList", "attrs": {"start": 3}, "content": [
                    {"type": "listItem", "content": [paragraph(text("child"))]}]}]}]},
            "table code and math": {"type": "table", "content": [
                {"type": "tableRow", "content": [{"type": "tableHeader", "content": [paragraph(text("A"))]},
                                                   {"type": "tableHeader", "content": [paragraph(text("B"))]}]},
                {"type": "tableRow", "content": [{"type": "tableCell", "content": [paragraph(text("x|y", "code"))]},
                                                   {"type": "tableCell", "content": [paragraph({"type": "inlineMath", "attrs": {"tex": "|z|"}})]}]}]},
            "escaped link": paragraph({"type": "text", "text": "[a]", "marks": [
                {"type": "link", "attrs": {"href": "https://example.test/a%28b%29?q=x%20y"}}]}),
            "literal boundaries": paragraph(text("---\n----\n--\n++++\n::: note\n<em>literal</em>")),
        }
        script = """import fs from 'node:fs';
import {serializeNode} from './tools/editor/src/markdown.js';
const fixtures = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(Object.fromEntries(Object.entries(fixtures).map(([key,node]) => [key,serializeNode(node)]))));"""
        result = subprocess.run([shutil.which("node"), "--input-type=module", "-e", script],
                                input=json.dumps(fixtures), text=True, encoding="utf-8", capture_output=True,
                                cwd=Path(__file__).resolve().parents[1], check=True)
        serialized = json.loads(result.stdout)

        def comparable(node):
            # Adjacent text-node coalescing and mark order are editor details.
            if node["type"] == "text":
                marks = sorted(json.dumps(mark, sort_keys=True) for mark in node.get("marks", []))
                return [("text", char, tuple(marks)) for char in node["text"]]
            return [(node["type"], json.dumps(node.get("attrs", {}), sort_keys=True),
                     tuple(item for child in node.get("content", []) for item in comparable(child)))]

        for name, original in fixtures.items():
            with self.subTest(name=name):
                self.assertEqual(comparable(self.node(serialized[name], "doc")), comparable(original))
        rendered = {name: mdparse.render(value)[0] for name, value in serialized.items()}
        self.assertIn("pre<em>mid</em>post", rendered["word italic"])
        self.assertIn("<strong>a</strong><em>b</em><strong><em>c</em></strong><strong>d</strong>", rendered["adjacent marks"])
        self.assertIn("<code>`x &lt; y &amp; z`</code>", rendered["literal code"])
        self.assertIn("first<br>\nsecond", rendered["hard break"])
        self.assertIn('<ol start="3"><li>child</li></ol>', rendered["nested list"])
        self.assertEqual(rendered["table code and math"].count("<td>"), 2)
        self.assertIn("<code>x|y</code>", rendered["table code and math"])
        self.assertIn(">[a]</a>", rendered["escaped link"])
        self.assertNotIn("<aside", rendered["literal boundaries"])
        self.assertNotIn("<hr", rendered["literal boundaries"])

    @unittest.skipUnless(shutil.which("node"), "Node is required for the editor serialization integration")
    def test_editing_one_block_does_not_rewrite_neighboring_raw_source(self):
        original = "First\r\n\r\n::: tip 保留\r\n**内容**\r\n:::\r\n\r\nLast\r\n"
        script = """import fs from 'node:fs';
import {SourceDocument} from './tools/editor/src/markdown.js';
const request = JSON.parse(fs.readFileSync(0, 'utf8'));
const nodes = request.parsed.blocks.map(block => ({...block.node, attrs: {...block.node.attrs, sourceId:block.id}}));
const source = new SourceDocument(request.body, request.parsed, nodes);
nodes[0].content[0].text = 'Changed <literal>';
console.log(JSON.stringify(source.get(nodes)));"""
        result = subprocess.run([shutil.which("node"), "--input-type=module", "-e", script],
                                input=json.dumps({"body": original, "parsed": self.parse(original)}),
                                text=True, encoding="utf-8", capture_output=True, cwd=Path(__file__).resolve().parents[1], check=True)
        changed = json.loads(result.stdout)
        self.assertIn("::: tip 保留\r\n**内容**\r\n:::\r\n", changed)
        self.assertTrue(changed.endswith("Last\r\n"))
        self.assertEqual(self.parse(changed)["blocks"][0]["node"]["content"][0]["text"], "Changed <literal>")
        self.assertIn("Changed &lt;literal&gt;", mdparse.render(changed)[0])

    def test_quotes_code_and_rules(self):
        quote = self.node("> **引用**\n>\n> - 列表\n")
        self.assertEqual(quote["type"], "blockquote")
        self.assertEqual([n["type"] for n in quote["content"]], ["paragraph", "bulletList"])
        code = self.node("````python\nprint('``` <div>')\n````\n")
        self.assertEqual(code["type"], "codeBlock")
        self.assertEqual(code["attrs"]["language"], "python")
        self.assertEqual(code["content"][0]["text"], "print('``` <div>')")
        self.assertEqual(self.node("***")["type"], "horizontalRule")

    def test_lab_scenes_are_allowlisted_and_use_preview_or_deployment_prefix(self):
        fence = chr(96) * 3
        for scene, (title, path) in mdparse.EMBED_SCENES.items():
            for block in (f"{fence}lab {scene}\n{fence}", f"{fence}lab\n{scene}\n{fence}"):
                self.assertEqual(self.node(block)["type"], "rawBlock")
                html, _ = mdparse.render(block)
                self.assertIn(title, html)
                self.assertIn(f'data-lab-tool="{scene}"', html)
                first = mdparse.mujoco_tool_links(html, "/deploy")
                self.assertIn(f'href="/deploy{path}"', first)
                again = mdparse.mujoco_tool_links(first, "http://127.0.0.1:4201/")
                self.assertIn(f'href="http://127.0.0.1:4201{path}"', again)
        unsafe, _ = mdparse.render(f"{fence}lab https://example.test/\n{fence}")
        self.assertNotIn('data-lab-load', unsafe)
        self.assertNotIn('example.test', unsafe)

    def test_image_width_and_live_column_content_round_trip(self):
        text = '![示例](/assets/x.webp "提示"){width=60%}'
        self.assertEqual(self.node(text)["attrs"]["widthPercent"], 60)
        self.assertIn("width:60%", mdparse.render(text)[0])
        self.assertNotIn("width:160%", mdparse.render(text.replace("60%", "160%"))[0])
        raw = '::: columns 2:1\n\n|||\n\n' + text + '\n\n**文字**\n:::'
        block = self.parse(raw)["blocks"][0]
        self.assertEqual(block["node"]["attrs"]["raw"], raw)
        self.assertEqual(block["editable"]["attrs"]["ratio"], "2:1")
        left, right = block["editable"]["content"]
        self.assertEqual(left["content"], [{"type": "paragraph"}])
        self.assertEqual([x["type"] for x in right["content"]], ["image", "paragraph"])

    def test_grid_table_keeps_spans_and_rejects_non_rectangular_rows(self):
        rows = ('[[2,1,true,"center",["**标题**"]]]\n'
                '[[1,2,false,null,["左","下"]],[1,1,false,"right",["右上"]]]\n'
                '[[1,1,false,null,["右下"]]]')
        text = '::: gridtable\n' + rows + '\n:::'
        table = self.node(text)
        self.assertEqual(table["type"], "table")
        self.assertEqual(table["content"][1]["content"][0]["attrs"]["rowspan"], 2)
        markup = mdparse.render(text)[0]
        self.assertIn('<th colspan="2" style="text-align:center"><strong>标题</strong></th>', markup)
        self.assertIn('<td rowspan="2">左<br>下</td>', markup)
        for bad in (text.replace('2,1,true', '3,1,true'), text.replace('1,2,false', '1,3,false'),
                    text.replace('center', 'justify'), text.replace('1,1,false', 'false,1,false')):
            self.assertEqual(self.node(bad)["type"], "rawBlock")
            with self.assertRaises(ValueError):
                mdparse.render(bad)

    def test_tables_keep_headers_alignment_and_math_pipes(self):
        table = self.node("| A | B |\n| :--- | ---: |\n| **值** | $|x|$ |\n")
        self.assertEqual(table["type"], "table")
        self.assertEqual([c["type"] for c in table["content"][0]["content"]], ["tableHeader"] * 2)
        self.assertEqual([c["attrs"]["textAlign"] for c in table["content"][1]["content"]], ["left", "right"])
        math = table["content"][1]["content"][1]["content"][0]["content"][0]
        self.assertEqual(math, {"type": "inlineMath", "attrs": {"tex": "|x|"}})
        self.assertEqual(self.node("| A | B |\n| -- | -- |\n| one |\n")["type"], "rawBlock")

    def test_single_images_are_editable_and_media_groups_stay_opaque(self):
        image = self.node('![说明](/assets/x.png "标题")\n')
        self.assertEqual(image, {"type": "image", "attrs": {"src": "/assets/x.png", "alt": "说明", "title": "标题"}})
        for text in ("![a](a.png) ![b](b.png)", "前文 ![a](a.png)", "![视频](a.mp4)"):
            self.assertEqual(self.node(text)["type"], "rawBlock")

    def test_custom_syntax_and_incomplete_blocks_are_preserved(self):
        samples = ["::: tip 提示\n**重点**\n:::\n", "::: gallery 2\n![a](a.png)\n:::\n",
                   "```js run\nconsole.log('<div>')\n```\n", "```mujoco ankle\n```\n",
                   "<!--fig:ros-graph-->\n", "$$\nx_1 = \\{2\\}\n$$\n",
                   "```python\nunterminated", "::: note\nnot closed", "$$\nunclosed", "<!-- comment"]
        for text in samples:
            with self.subTest(text=text):
                node = self.node(text)
                self.assertEqual(node["type"], "rawBlock")
                self.assertEqual(node["attrs"]["raw"], text)
        code = "```js run\nconsole.log('<div>')\n```\n\nAfter\n"
        self.assertEqual([b["node"]["type"] for b in self.parse(code)["blocks"]], ["rawBlock", "paragraph"])

    def test_html_spanning_blocks_is_one_inert_slice(self):
        html = '<div onclick="fetch(\'/api/delete\')">\n\n# not an editable heading\n\n<section>x</section>\n</div>\n'
        model = self.parse(html + "\nAfter\n")
        self.assertEqual(len(model["blocks"]), 2)
        self.assertEqual(model["blocks"][0]["raw"], html)
        self.assertEqual(model["blocks"][0]["node"]["type"], "rawBlock")
        self.assertEqual(model["blocks"][1]["node"]["type"], "paragraph")
        for body in ("before <blue>color\n\n# middle\n\n</blue>\n", '<script>alert("x")</script>',
                     "<!-- comment\n\n# hidden\n-->\n", "<div>unclosed\n\nrest"):
            self.assertEqual(self.node(body)["type"], "rawBlock")

    def test_doc_steps_and_page_separators_keep_source_spelling(self):
        model = self.parse("# A\n\n--\n\nB\n\n----\n\nC\n\n++++\n", "doc")
        self.assertEqual([b["node"]["type"] for b in model["blocks"]],
                         ["heading", "stepBreak", "paragraph", "rawBlock", "paragraph", "rawBlock"])
        self.assertEqual(model["blocks"][1]["node"]["attrs"], {"raw": "--"})
        self.assertEqual(self.node("--", "post")["type"], "paragraph")

    def test_markdown_escape_support_keeps_code_math_and_destinations(self):
        source = r"\*字面\* \[括号\] \`代码符\` \$美元 \~横线 \! \<tag\>"
        node = self.node(source)
        self.assertEqual(node["content"], [{"type": "text", "text": "*字面* [括号] `代码符` $美元 ~横线 ! <tag>"}])
        rendered = mdparse.inline(source)
        self.assertEqual(rendered, "*字面* [括号] `代码符` $美元 ~横线 ! &lt;tag&gt;")
        code = r"`\* \_ \{ \\`"
        self.assertEqual(mdparse.inline(code), r"<code>\* \_ \{ \\</code>")
        self.assertEqual(self.node(code)["content"][0]["text"], code[1:-1])
        tex = r"x_1 + \{y\} + \\ z"
        self.assertIn('data-tex="' + tex + '"', mdparse.inline("$" + tex + "$"))
        self.assertEqual(self.node("$" + tex + "$")["content"][0]["attrs"]["tex"], tex)
        self.assertIn(r'href="assets/a\_b.html"', mdparse.inline(r"[label](assets/a\_b.html)"))
        self.assertIn(r'src="assets/a\_b.png"', mdparse.inline(r"![label](assets/a\_b.png)"))
        self.assertIn("*label*", mdparse.inline(r"[\*label\*](https://example.test/)"))

    def test_api_route_is_read_only_and_rejects_invalid_input(self):
        body = "## 标题\r\n\r\n内容😀\r\n"
        request = Request({"kind": "post", "body": body})
        with patch.object(admin, "atomic_write", side_effect=AssertionError("No writes")), \
                patch.object(mdparse, "render", side_effect=AssertionError("No rendering")):
            request.route_post()
        self.assertEqual(request.status, 200)
        self.assertTrue(request.result["ok"])
        self.assertEqual(rebuild(request.result), body)
        for data in ({"kind": "invalid", "body": body}, {"kind": "post", "body": []},
                     {"kind": ["post"], "body": body}, []):
            request = Request(data)
            request.api_editor_parse(data)
            self.assertEqual(request.status, 400)


if __name__ == "__main__":
    unittest.main()
