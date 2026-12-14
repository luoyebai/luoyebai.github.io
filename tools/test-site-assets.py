"""页面资源、插画回退和子路径部署的回归测试。"""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build
import mdparse
import site_assets


class PageAssets(unittest.TestCase):
    def test_cache_version_tracks_ui_and_bundle_order(self):
        with tempfile.TemporaryDirectory() as root, patch.multiple(build, ROOT=root, STATIC=Path(root, "theme/static")):
            for folder in ("js", "css"):
                (build.STATIC / folder).mkdir(parents=True)
            css = Path(root, "assets/ui/select.css")
            css.parent.mkdir(parents=True)
            css.write_text(".select{color:red}")
            first = build.asset_version({})
            css.write_text(".select{color:blue}")
            second = build.asset_version({})
            self.assertNotEqual(first, second)
            with patch.dict(site_assets.SHARED, {"site.js": site_assets.SHARED["site.js"][::-1]}):
                self.assertNotEqual(second, build.asset_version({}))

    def test_video_keeps_poster_and_native_controls_without_preloading(self):
        html, _ = mdparse.render("![演示](/assets/demo.mp4)")
        self.assertIn('preload="none"', html)
        self.assertIn('poster="/assets/demo.jpg"', html)
        self.assertIn('src="/assets/demo.mp4"', html)
        self.assertIn(' controls ', html)

    def test_bundles_and_page_dependencies(self):
        bundles = dict(site_assets.bundles(build.STATIC))
        css, js = site_assets.for_page("page-post page-list",
                                       '<span data-tex="a"></span><div data-demo="js"></div>')
        self.assertEqual(css, ["library.css", "study.css", "catalog.css"])
        self.assertEqual(js, ["library.js", "annotation-sync.js", "study.js", "demo.js", "math.js"])
        for name in css + js:
            self.assertIn(name, bundles)
            self.assertNotIn(name, site_assets.SHARED["site." + name.split(".")[-1]])
        self.assertEqual(site_assets.for_page("", '<code>$5 &lt;p data-demo=&quot;js&quot;&gt;</code>'),
                         ([], []))

    def test_notebook_and_mujoco_traces_are_opt_in(self):
        html = '<div data-notebook="slide" data-dynamics="slide">'
        css, js = site_assets.for_page("", html)
        self.assertEqual(css, ["notebook.css", "dynamics.css"])
        self.assertEqual(js, ["notebook.js", "dynamics.js"])
        bundles = dict(site_assets.bundles(build.STATIC))
        for name in css + js:
            self.assertIn(name, bundles)
            self.assertNotIn(name, site_assets.SHARED["site." + name.split(".")[-1]])
        self.assertEqual(site_assets.for_page("", '<div data-notebook="control">'),
                         (["notebook.css"], ["notebook.js"]))

    def test_subpath_applies_only_to_real_urls_and_only_once(self):
        source = """<a href="/posts/">链接</a>
<img alt="示例 src='/demo'" src='/assets/photo.webp'>
<video poster="/cover.png" src="//example.com/video"></video>
<main data-reading-url="/blog/posts/test/"></main>
<script type="application/json">{"html":"<a href='/test/'>test</a>"}</script>"""
        expected = (source.replace('"/posts/', '"/blog/posts/')
                    .replace("'/assets/", "'/blog/assets/").replace('"/cover.png', '"/blog/cover.png'))
        self.assertEqual(build.prefix_content_links(source, "/"), source)
        self.assertEqual(build.prefix_content_links(source, "/blog/"), expected)
        self.assertEqual(build.prefix_content_links(expected, "/blog"), expected)

    def test_illustration_fallback_and_crop(self):
        hero = {}
        cfg = {"hero": hero}
        self.assertFalse(build.hero_art(cfg)["illustration"])
        hero.update(illustration="assets/bg/missing.webp", illustrationX=0)
        with patch("build.os.path.isfile", return_value=False):
            self.assertFalse(build.hero_art(cfg)["illustration"])
        with patch("build.os.path.isfile", return_value=True):
            cfg["build"] = {"stripBackgrounds": True}
            self.assertFalse(build.hero_art(cfg)["illustration"])
            hero["illustration"] = "/assets/uploads/post.webp"
            self.assertEqual(build.hero_art(cfg), {"illustration": "assets/uploads/post.webp",
                                                   "illustrationX": 0})
            hero["illustrationX"] = 135
            self.assertEqual(build.hero_art(cfg)["illustrationX"], 100)


if __name__ == "__main__":
    unittest.main()
