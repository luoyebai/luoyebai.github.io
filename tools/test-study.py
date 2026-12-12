"""Exercise authored and automatic reading guides against real rendered Markdown."""
import json
import unittest

import mdparse
import study


def guide(markdown, **groups):
    markup, toc = mdparse.render(markdown)
    post = dict(html=markup, toc=toc, minutes=6, url="/posts/a/", tags=["控制"])
    return study.guide(post, groups.get("docs", []), groups.get("projects", []),
                       groups.get("posts", []), groups.get("pages", []))


class StudyTests(unittest.TestCase):
    def test_default_sections_preserve_markup_and_prefer_first_sentence(self):
        article = """## 起点

从输入和输出辨认系统。下面接着做一次实验。

### 准备

## 终点

最后核对结果是否符合假设。
"""
        result = guide(article)
        self.assertEqual(result["html"], mdparse.render(article)[0])
        self.assertEqual([s["anchor"] for s in result["sections"]], ["起点", "终点"])
        self.assertEqual(result["sections"][0]["summary"], "从输入和输出辨认系统。")
        self.assertTrue(all("分钟" in s["duration"] for s in result["sections"]))
        self.assertEqual(result["path"], [])

    def test_scoped_symbols_and_named_summary_do_not_change_rendered_content(self):
        article = """## 起点
<!-- 摘要：观察输入。 -->
<!-- 符号：z=预测值 -->
正文

## 终点
正文

<div hidden data-study>
<!-- 前置：矩阵乘法 -->
<!-- 摘要@终点：对照结果。 -->
<!-- 符号@终点：z=测量值；N=步数；x= -->
<!-- 符号@删除的段落：z=不要覆盖 -->
</div>
"""
        result = guide(article)
        self.assertEqual(result["primer"], "矩阵乘法")
        self.assertEqual([s["summary"] for s in result["sections"]], ["观察输入。", "对照结果。"])
        self.assertEqual(json.loads(result["data"])["symbols"],
                         {"": {"z": "预测值"}, "终点": {"z": "测量值", "N": "步数"}})
        self.assertNotIn("data-study", result["html"])
        self.assertNotIn("<!--", result["html"])
        self.assertEqual(result["html"].count("正文"), 2)

    def test_hidden_demo_source_cannot_dominate_time_estimates(self):
        initial = "## 例子\n\n这段代码能运行。\n\n~~~js run\n"
        tail = "\n~~~\n\n## 复盘\n\n" + "观察每个值是否变化。" * 20
        short = guide(initial + "run();" + tail)
        long = guide(initial + "run();\n" * 300 + tail)
        self.assertEqual(short["sections"], long["sections"])
        self.assertIn("data-demo-src", long["html"])

    def test_highlighting_entities_and_demo_steps_use_the_correct_code_block(self):
        result = guide("""<!-- 讲解：1=赋值；2-3=检查边界；0=忽略；3-8=忽略 -->
~~~python
x = 3
if x < 4:
    print(x)
~~~

~~~js run
const y = 5;
~~~

<div hidden data-study>
<!-- 讲解@const y：1=设置起始值 -->
<!-- 对比@if x：x < 4⇒x < 2 -->
</div>""")
        examples = json.loads(result["data"])["examples"]
        self.assertEqual(examples["0"]["steps"], [
            {"start": 1, "end": 1, "text": "赋值"},
            {"start": 2, "end": 3, "text": "检查边界"},
        ])
        self.assertEqual(examples["0"]["variant"], ["x < 4", "x < 2"])
        self.assertEqual(examples["1"]["steps"][0]["text"], "设置起始值")
        self.assertIn("tok-keyword", result["html"])

    def test_ambiguous_example_and_repeated_search_text_are_not_applied(self):
        result = guide("""~~~js
let i = 1;
i++;
~~~

~~~js
let j = 1;
~~~

<!-- 讲解@let：1=无法定位 -->
<!-- 对比@i++：i⇒n -->
""")
        examples = json.loads(result["data"])["examples"]
        self.assertTrue(all(not e.get("steps") and not e.get("variant") for e in examples.values()))

    def test_json_data_cannot_close_its_script_element(self):
        result = guide("<!-- 符号：x=</script><b>&</b> -->")
        self.assertNotIn("<", result["data"])
        self.assertNotIn("&", result["data"])
        self.assertEqual(json.loads(result["data"])["symbols"][""]["x"], "</script><b>&</b>")

    def test_explicit_route_can_select_an_archive_and_a_scene(self):
        posts = [dict(slug="archive", url="/posts/archive/", title="旧版", archived=True),
                 dict(slug="a", url="/posts/a/", title="正文", tags=["控制"])]
        lab = dict(slug="lab", title="实验室", url="/lab/")
        result = guide("<!-- 路线：missing / archive / missing / 四足步态 -->", posts=posts, pages=[lab])
        self.assertEqual([item["href"] for item in result["path"]],
                         ["/posts/archive/", "/lab/kinematics/?scene=gait"])
        self.assertEqual(guide("正文", posts=posts)["path"], [])

    def test_prefer_a_linked_target_to_an_unlinked_tag_match(self):
        docs = [dict(slug="a", url="/docs/a/", title="同标签", tags=["控制"]),
                dict(slug="b", url="/docs/b/", title="已引用")]
        self.assertEqual(guide("[参考课件](/docs/b/)", docs=docs)["path"][0]["title"], "已引用")
        self.assertEqual(guide("正文", docs=docs)["path"][0]["title"], "同标签")


if __name__ == "__main__":
    unittest.main(verbosity=2)
