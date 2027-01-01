"""Temporary manuscripts and mock-only offline checks for the writing desk."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import call, patch

import link_health
import proofread


class ScanTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cfg = {"site": {"url": "https://example.test"}, "build": {"basePath": "/blog"},
                    "docs": {"collections": [{"id": "robotics"}]}}
        assets = self.root / "assets"
        assets.mkdir()
        (assets / "cover.png").write_bytes(b"test image")
        self.front = dict(title="模型", summary="运行实例。", cover="assets/cover.png")

    def write(self, path, body, extra=""):
        file = self.root / "content" / (path + ".md")
        file.parent.mkdir(parents=True, exist_ok=True)
        meta = "".join(f"{k}: {v}\n" for k, v in self.front.items())
        file.write_text(f"---\n{meta}{extra}\n---\n\n{body}", encoding="utf8")
        return file

    def scan(self, body=None, *, kind="post", old="a", **front):
        current = None if body is None else dict(kind=kind, originalSlug=old,
                                                body=body, front={**self.front, **front})
        return proofread.scan(self.root, self.cfg, current)

    def test_unsaved_buffer_replaces_old_slug_and_does_not_write_files(self):
        path = self.write("posts/a", "[旧稿](/not-found/)\n\n## 旧标题")
        self.write("posts/private", "这篇是草稿。", "draft: true")
        original = path.read_bytes()
        self.assertEqual(self.scan()["count"], 1)
        result = self.scan("## 新标题\n\n[正确](#新标题)\n\n[错误](#旧标题)\n\n[草稿](/posts/private/)",
                           slug="b", title="未保存稿")
        self.assertEqual(result["count"], 1)
        self.assertEqual([(i["slug"], i["title"], i["line"]) for i in result["issues"]],
                         [("b", "未保存稿", 5), ("b", "未保存稿", 7)])
        self.assertIn("找不到章节锚点", result["issues"][0]["message"])
        self.assertEqual(path.read_bytes(), original)
        self.assertFalse(path.with_name("b.md").exists())

    def test_index_file_is_a_literal_asset_but_a_route_alias(self):
        report = self.root / "assets" / "reports" / "index.html"
        report.parent.mkdir()
        report.write_text("<title>Report</title>", encoding="utf8")
        self.write("posts/b", "## 运动学")
        result = self.scan("[报告](/assets/reports/index.html)\n"
                           "[相对根路径](/blog/assets/reports/index.html?a=1)\n"
                           "[文章](/posts/b/index.html#运动学)\n"
                           "[缺失](/assets/missing/index.html)")
        self.assertEqual([i["message"] for i in result["issues"]],
                         ["找不到附件 · /assets/missing/index.html"])

    def test_links_to_aliases_tags_collections_and_existing_assets(self):
        self.write("posts/b", "## 运动学", "tags: [控制]\naliases: [/posts/old/]")
        self.write("pages/about", "介绍")
        result = self.scan("""[别名](/posts/old/#运动学)
[同站绝对地址](https://example.test/blog/posts/b/index.html#运动学)
[相对路径](../b/)
[标签](/tags/控制/)
[页面](/about/)
[课件集](/docs/robotics/)
[实验室](/lab/kinematics/?scene=arm)
[全身控制](/lab/g2-mpc/)

```mujoco g2
```

![封面](/blog/assets/cover.png)

[外部链接](https://other.test/sample)
""")
        self.assertEqual(result["issues"], [])
        self.assertEqual([r["url"] for r in result["external"]], ["https://other.test/sample"])
        self.assertGreaterEqual(result["references"], 10)

    def test_missing_cover_picture_attachment_page_and_section_are_located(self):
        self.write("projects/model", "## 总览")
        result = self.scan("""![图](/assets/missing.png)

[手册](/assets/missing.pdf)

[丢失的页面](/posts/missing/)

[错误章节](/projects/model/#错误)
""", cover="assets/no-cover.png")
        errors = sorted((r["line"], r["category"], r["message"].split(" · ")[0])
                        for r in result["issues"] if r["level"] == "error")
        self.assertEqual(errors, [(0, "图片", "找不到图片"), (1, "图片", "找不到图片"),
                                  (3, "链接", "找不到附件"), (5, "链接", "找不到站内页面"),
                                  (7, "链接", "找不到章节锚点")])

    def test_formulas_and_demos_keep_body_lines_and_unescaped_text(self):
        result = self.scan(r"""内联 $a < b$。

$$
\mathbf{x} = A u
$$

~~~js run
throw new Error("不会在主机执行 </script>");
~~~

~~~html run
<strong>结果</strong>
~~~

~~~python
print("普通示例")
~~~
""")
        self.assertEqual([(f["tex"], f["display"], f["line"]) for f in result["formulas"]],
                         [("a < b", False, 1), (r"\mathbf{x} = A u", True, 3)])
        self.assertEqual([(d["lang"], d["line"], d["code"].strip()) for d in result["demos"]],
                         [("js", 7, 'throw new Error("不会在主机执行 </script>");'),
                          ("html", 11, "<strong>结果</strong>")])
        self.assertEqual(result["issues"], [])

    def test_deck_figure_and_formula_keep_original_line_numbers(self):
        result = self.scan("# 开始\n\n<!--fig:no-such-diagram-->\n\n---\n\n# 第二页\n\n公式 $x+y$。",
                           kind="doc", slug="intro")
        self.assertEqual([(i["category"], i["line"]) for i in result["issues"]], [("图片", 3)])
        self.assertEqual([(f["kind"], f["tex"], f["line"]) for f in result["formulas"]],
                         [("doc", "x+y", 9)])

    def test_deck_density_checks_rendered_paragraphs_and_maps_back_to_the_source(self):
        long = "这是课件中需要单独强调的内容。" * 2
        body = (f"# 开场\n\n----\n## 第二页\n\n--\n\n{long}\n**{long}**\n\n"
                f"`{long * 3}`\n\n```text\n{long * 3}\n```\n\n- {long}\n- {long}")
        result = self.scan(body, kind="doc", slug="intro")
        advice = [item for item in result["issues"] if "讲解较长" in item["message"]]
        self.assertEqual([(item["line"], item["level"]) for item in advice], [(8, "hint")])
        self.assertIn("第 2 页", advice[0]["message"])
        self.assertFalse(any("讲解较长" in item["message"] for item in self.scan(body)["issues"]))

    def test_typos_are_suggestions_and_exclude_fenced_code_inline_math_and_comments(self):
        text = """这个步骤以经完成。。

`以经` 和 $Pythom$ 保持原样。

~~~~js
"以经"
~~~
"以经"
~~~~

> ~~~text
> 以经
> ~~~

<!-- 隐藏说明
以经
-->

$$
Pythom
$$

[示例](https://other.test/Pythom) 目的是观察达成目的的方法。
"""
        result = self.scan(text, summary="仿真环镜")
        typos = [i for i in result["issues"] if i["category"] == "文字"]
        self.assertEqual([i["line"] for i in typos], [0, 1, 1])
        self.assertTrue(all(i["level"] == "hint" for i in typos))
        self.assertIn("仿真环境", typos[0]["message"])
        self.assertIn("已经", typos[1]["message"])

    def test_multiline_html_code_cannot_start_markdown_fences_or_equations(self):
        result = self.scan("""<PRE class="snippet"><code>
print("以经")
~~~js
$$
</code></pre>

<script>
const msg = "Pythom <!--";
</script>
<style>
.example::before { content: "数椐" }
</style>
<code>
内存泄露
</code>

这里因该检查。""")
        self.assertEqual([(i["line"], i["category"]) for i in result["issues"]], [(17, "文字")])
        self.assertIn("应该", result["issues"][0]["message"])

    def test_inline_examples_leave_surrounding_prose_intact(self):
        body = """使用 <code class="inline">以经</code> 时因该留意。
<code>Pythom</code> 以经运行。
示例 `<pre>` 和 ``含有 `以经` 的文本``。
即使通讯中断，传输速率越块的原句也保持不变。
备注 <!-- <script> --> 配制文件。"""
        result = self.scan(body, title="识别 `以经`", summary="<code>Pythom</code>")
        self.assertEqual([(i["line"], i["category"]) for i in result["issues"]],
                         [(1, "文字"), (2, "文字"), (5, "文字")])

    def test_open_equation_or_fence_keeps_its_original_line(self):
        for marker, category in [("$$", "公式"), ("~~~js", "内容")]:
            with self.subTest(marker=marker):
                result = self.scan("正文\n\n" + marker + "\n以经")
                self.assertEqual([(i["line"], i["category"]) for i in result["issues"]], [(3, category)])


class LinkHealthTests(unittest.TestCase):
    """Do not resolve or connect to real hosts, even when an assertion fails."""

    def setUp(self):
        def mock(name):
            patcher = patch.object(*name)
            self.addCleanup(patcher.stop)
            return patcher.start()

        self.resolve = mock((link_health.socket, "getaddrinfo"))
        self.connect = mock((link_health.socket, "create_connection"))
        self.http = mock((link_health.http.client, "HTTPConnection"))
        self.tls = mock((link_health.ssl, "create_default_context"))
        self.response = self.http.return_value.getresponse.return_value.__enter__.return_value
        self.response.status = 204
        self.response.getheader.return_value = None
        self.resolve.return_value = self.addresses("8.8.8.8")

    @staticmethod
    def addresses(*ips):
        return [(0, 0, 0, "", (ip, 443)) for ip in ips]

    def test_refuses_local_private_multicast_and_mixed_answers_before_connecting(self):
        for ip in ["127.0.0.1", "::1", "10.2.3.4", "192.168.0.1", "169.254.0.1",
                   "224.0.0.1", "fe80::1", "fc00::1", "::ffff:127.0.0.1"]:
            with self.subTest(ip=ip):
                self.resolve.return_value = self.addresses("8.8.8.8", ip)
                self.assertEqual(link_health.check("https://example.test/")["state"], "unknown")
        self.connect.assert_not_called()

    def test_bad_scheme_credentials_and_unexpected_ports_are_rejected_before_dns(self):
        for url in ["file:///sample", "http://u:p@example.test/", "https://example.test:80",
                    "http://example.test:8080", "http://example.test:invalid", "https://"]:
            with self.subTest(url=url):
                self.assertEqual(link_health.check(url)["state"], "unknown")
        self.resolve.assert_not_called()
        self.connect.assert_not_called()

    def test_validated_address_is_pinned_and_tls_uses_original_host(self):
        state = link_health.check("https://example.test/路径?q=标题#fragment")
        self.assertEqual(state["state"], "ok")
        self.connect.assert_called_once_with(("8.8.8.8", 443), timeout=4)
        self.tls.return_value.wrap_socket.assert_called_once_with(
            self.connect.return_value, server_hostname="example.test")
        self.assertEqual(self.http.return_value.request.call_args.args[:2],
                         ("HEAD", "/%E8%B7%AF%E5%BE%84?q=%E6%A0%87%E9%A2%98"))
        self.http.return_value.close.assert_called_once()

    def test_redirect_revalidates_the_new_host_and_cannot_connect_to_local_ip(self):
        self.resolve.side_effect = [self.addresses("8.8.8.8"), self.addresses("127.0.0.1")]
        self.response.status = 302
        self.response.getheader.return_value = "http://local.test/"
        self.assertEqual(link_health.check("https://example.test/")["state"], "unknown")
        self.assertEqual([c.args[0] for c in self.resolve.call_args_list], ["example.test", "local.test"])
        self.connect.assert_called_once_with(("8.8.8.8", 443), timeout=4)

    def test_relative_redirect_gone_errors_and_redirect_limit(self):
        with patch.object(link_health, "head", side_effect=[(301, "../new"), (410, None)]) as head:
            self.assertEqual(link_health.check("https://example.test/dir/old")["state"], "broken")
            self.assertEqual(head.call_args_list,
                             [call("https://example.test/dir/old"), call("https://example.test/new")])
        with patch.object(link_health, "head", return_value=(302, "/loop")) as head:
            self.assertEqual(link_health.check("https://example.test/loop")["state"], "unknown")
            self.assertEqual(head.call_count, 4)
        self.response.status = 405
        self.assertEqual(link_health.check("https://example.test/")["state"], "unknown")
        self.resolve.side_effect = TimeoutError
        self.assertEqual(link_health.check("https://example.test/")["state"], "unknown")


if __name__ == "__main__":
    unittest.main(verbosity=2)
