"""目录组件、跨页筛选和移动阅读。只向临时目录构建，安装 Edge 时运行交互测试。"""
from contextlib import contextmanager, suppress
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import tempfile
import threading
import unittest
from unittest.mock import patch

import build
import catalog
import cdp
import mdparse


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def preview(directory):
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=directory)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/blog"
        try:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            with cdp.Browser(base + "/posts/?motion=off", port=port, wait_load=0.6) as browser:
                try:
                    yield base, browser
                finally:
                    with suppress(OSError, RuntimeError):
                        browser.call("Browser.close")
        finally:
            server.shutdown()


class LibraryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory(dir=build.ROOT)
        cls.addClassCleanup(folder.cleanup)
        cls.root = Path(folder.name, "blog")
        cfg = build.load_config()
        cfg["build"].update(basePath="/blog", outDir=str(cls.root), postsPerPage=2,
                            stripBackgrounds=True, enableSearch=False)
        cls.site = build.Builder(cfg)
        cls.site.build_posts()

    def test_index_matches_visible_posts_and_preserves_static_pager(self):
        index = (self.root / "posts/library.html").read_text(encoding="utf-8")
        page = (self.root / "posts/index.html").read_text(encoding="utf-8")
        self.assertIn('data-index="/blog/posts/library.html"', page)
        self.assertIn('href="/blog/posts/page/2/"', page)
        self.assertIn('src="/blog/assets/library.js?', page)
        self.assertIn('href="/blog/assets/ui/select.css?', page)
        self.assertEqual(page.count("data-minutes="), 2)
        self.assertEqual(index.count("data-minutes="), len(self.site.listed_posts))
        for post in self.site.posts:
            link = f'href="/blog{post["url"]}"'
            self.assertEqual(link in index, not post["archived"])

    def test_single_page_does_not_need_an_index(self):
        captured = {}
        with patch.dict(self.site.cfg["build"], postsPerPage=len(self.site.listed_posts)), \
                patch.object(self.site, "emit", captured.__setitem__):
            self.site.build_posts()
        self.assertNotIn("posts/library.html", captured)
        self.assertNotIn("data-index=", captured["posts/index.html"])

    def test_shared_catalogs_and_lab_search_use_the_same_subpath_links(self):
        captured = {}
        with patch.object(self.site, "emit", captured.__setitem__):
            self.site.build_pages()
            self.site.build_graph()
            self.site.build_tools()
            self.site.build_docs()
            self.site.build_search()
        for slug in ("graph", "lab", "lab/ankle", "lab/kinematics", "lab/workbench", "docs"):
            page = captured[f"{slug}/index.html"]
            self.assertEqual(page.count('class="list-head catalog-head"'), 1)
            self.assertIn('href="/blog/assets/catalog.css?', page)
        lab = captured["lab/index.html"]
        graph = captured["graph/index.html"]
        for name, html in [("lab", lab), ("graph", graph)]:
            self.assertIn(f'id="{name}-kind"', html)
            self.assertIn(f'id="{name}-q"', html)
            self.assertIn(f'id="{name}-clear"', html)
            self.assertNotIn('data-sort', html)
        self.assertIn('data-view="list"', lab)
        self.assertNotIn('data-view="list"', graph)
        self.assertNotIn('data-library-tools', graph)
        self.assertIn('id="graph-layout"', graph)
        self.assertIn('class="ankle-sketch"', lab)
        self.assertIn('class="ankle-sketch"', captured["lab/ankle/index.html"])
        entries = [row for row in json.loads(captured["search-index.json"]) if row["t"] == "lab"]
        scenes = {"/blog/lab/kinematics/?scene=" + scene for scene in ("arm", "gait", "frames", "trajectory")}
        self.assertEqual({row["url"] for row in entries if "/kinematics/" in row["url"]}, scenes)
        self.assertEqual(len(entries), lab.count('data-group="') + len(scenes) + 2)
        for row in entries:
            url = row["url"]
            self.assertTrue(url.startswith("/blog/"))
            if url.startswith("/blog/lab/#"):
                self.assertIn(f'id="{url.split("#")[1]}"', lab)
            else:
                self.assertIn(f'href="{url}"', lab)

    def test_experiment_metadata_round_trip_and_anchor_order(self):
        items = [
            dict(group="控制", title="阶跃", href="/posts/a/#step"),
            dict(group="动画", title="弹簧", href="/posts/b/#弹簧"),
            dict(group="控制", title="误差", href="/posts/a/#error"),
        ]
        meta, _ = mdparse.parse_front_matter(mdparse.dump_front_matter(dict(experiments=items)))
        self.assertEqual(meta["experiments"], items)
        meta["experiments"].extend([None, dict(title="外链", href="//example.org/")])
        directory = catalog.experiments(meta)
        self.assertEqual([item["anchor"] for item in directory["experiments"]], ["控制", "动画", ""])
        self.assertEqual([item["number"] for item in directory["experiments"]], ["01", "02", "03"])
        self.assertEqual([tab["label"] for tab in directory["controls"]["tabs"]], ["全部", "控制", "动画"])

    @unittest.skipUnless(Path(cdp.EDGE).is_file(), "未安装 Edge")
    def test_cross_page_sort_filter_and_mobile_navigation(self):
        self.site.copy_static()
        with preview(self.root.parent) as (base, browser):
            self.assertTrue(browser.evaluate("""(async () => {
              for (let i=0; i<160 && !document.querySelector('[data-sort] option:checked'); i++)
                await new Promise(r => setTimeout(r,50));
              if (!document.querySelector('[data-sort] option:checked')) return false;
              if (document.readyState === 'loading') await new Promise(r =>
                document.addEventListener('DOMContentLoaded',r,{once:true}));
              const sort = document.querySelector('[data-sort]');
              const custom = CSS.supports('appearance: base-select') && CSS.supports('selector(::picker(select))');
              return !custom || (getComputedStyle(sort).appearance === 'base-select' &&
                getComputedStyle(sort.querySelector('option:checked')).backgroundColor !==
                getComputedStyle(sort.querySelector('option:not(:checked)')).backgroundColor);
            })()"""))
            minutes = browser.evaluate("""(async () => {
              const sort = document.querySelector('[data-sort]');
              sort.value = 'short'; sort.dispatchEvent(new Event('change'));
              const pager = document.querySelector('.pager');
              for (let i = 0; i < 100 && !pager.hidden; i++) await new Promise(r => setTimeout(r, 30));
              return Array.from(document.querySelectorAll('[data-library-grid] .post-card'),
                c => Number(c.dataset.minutes));
            })()""")
            self.assertEqual(minutes, sorted(p["minutes"] for p in self.site.listed_posts))
            self.assertEqual(browser.evaluate("""(() => {
              document.querySelector('[data-filter="featured"]').click();
              const count = () => document.querySelectorAll('[data-library-grid] .post-card').length;
              const featured = count();
              const q = document.querySelector('[data-query]');
              q.value = '__no_such_post__'; q.dispatchEvent(new Event('input'));
              const empty = count();
              document.querySelector('[data-clear]').click();
              return [featured, empty, count(), document.querySelector('.pager').hidden];
            })()"""), [sum(bool(p.get("featured")) for p in self.site.listed_posts), 0, 2, False])
            post = max(self.site.listed_posts, key=lambda p: p["toc_count"])
            browser.call("Emulation.setDeviceMetricsOverride",
                         dict(width=375, height=800, deviceScaleFactor=1, mobile=True))
            browser.call("Page.navigate", {"url": base + post["url"] + "?motion=off"})
            self.assertTrue(browser.evaluate("""(async () => {
              for (let i = 0; i < 100 && !document.querySelector('.mobile-toc a'); i++)
                await new Promise(r => setTimeout(r, 30));
              await document.fonts.ready;
              const toc = document.querySelector('.mobile-toc');
              toc.open = true;
              const link = toc.querySelectorAll('a')[2];
              link.click();
              await new Promise(r => setTimeout(r, 200));
              return !toc.open && link.getAttribute('aria-current') === 'location' &&
                document.documentElement.scrollWidth <= innerWidth &&
                document.getElementById(decodeURIComponent(link.hash.slice(1))).getBoundingClientRect().top >=
                  toc.getBoundingClientRect().bottom;
            })()"""))



if __name__ == "__main__":
    unittest.main()
