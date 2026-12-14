"""Incremental builds must be equivalent to a full build apart from unmanaged files."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import json
import re

import build
import build_output
import note_sync


class Outputs(unittest.TestCase):
    def test_only_remove_owned_unmodified_files(self):
        with tempfile.TemporaryDirectory() as root:
            out = Path(root, "site")
            first = build_output.Output(root, out, True)
            for name in ("article/index.html", "edited.txt", "keep.txt", "style.css"):
                first.put(name, b"first")
            first.finish()
            saved = (out / "keep.txt").stat().st_mtime_ns
            (out / "edited.txt").write_text("manual")
            (out / "unmanaged").write_text("local")
            second = build_output.Output(root, out, True)
            second.put("keep.txt", b"first")
            second.put("style.css", b"changed")
            for bad in ("../../escape.txt", ".git/config", "/bad", r"a\..\x", "a/./b"):
                with self.assertRaises(ValueError):
                    second.put(bad, b"unsafe")
            second.finish()
            self.assertEqual((out / "keep.txt").stat().st_mtime_ns, saved)
            self.assertEqual((out / "edited.txt").read_text(), "manual")
            self.assertEqual((out / "unmanaged").read_text(), "local")
            self.assertEqual((out / "style.css").read_text(), "changed")
            self.assertFalse((out / "article").exists())
            self.assertEqual((second.skipped,second.removed), (1,1))

    def test_article_change_refreshes_related_pages_and_retires_old_slug(self):
        with tempfile.TemporaryDirectory(dir=build.ROOT) as root:
            folder = Path(root, "posts")
            folder.mkdir()
            out = Path(root, "site")
            cfg = build.load_config()
            cfg["build"].update(outDir=str(out), basePath="/blog", stripBackgrounds=True, enableSearch=True)
            def write(slug, title):
                (folder / "entry.md").write_text(
                    f'---\ntitle: "{title}"\ndate: 2026-01-10\nslug: {slug}\n---\n\n文章正文\n', encoding="utf-8")
            def run():
                with patch.object(build, "CONTENT", root):
                    b = build.Builder(cfg, incremental=True)
                    b.build_posts()
                    b.build_search()
                    b.output.finish()
                    return b
            write("one","一")
            a = run()
            b = run()
            self.assertEqual(a.output.files, b.output.files)
            self.assertEqual(len(a.output.files), b.output.skipped)
            self.assertEqual(b.cache.hits,1)
            write("two", "二 </script>")
            c = run()
            self.assertEqual(c.output.removed,1)
            self.assertFalse((out/"posts/one/index.html").exists())
            self.assertIn("/blog/posts/two/",(out/"posts/index.html").read_text(encoding="utf-8"))
            self.assertIn("/blog/posts/two/",(out/"search-index.json").read_text(encoding="utf-8"))
            page = (out/"posts/two/index.html").read_text(encoding="utf-8")
            data = re.search(r'<script type="application/ld\+json">(.*?)</script>', page)[1]
            self.assertEqual(json.loads(data)["headline"], "二 </script>")

    def test_tag_alias_replaces_old_page_and_keeps_one_searchable_topic(self):
        with tempfile.TemporaryDirectory(dir=build.ROOT) as root, patch.object(build, "CONTENT", root):
            out = Path(root, "site")
            cfg = build.load_config()
            cfg["build"].update(outDir=str(out), basePath="/blog", enableSitemap=True)
            for kind, tags in (("posts", "ROS2, ROS 2"), ("projects", "ROS2")):
                folder = Path(root, kind)
                folder.mkdir()
                (folder / "item.md").write_text(
                    f"---\ntitle: {kind}\ndate: 2026-04-22\ntags: [{tags}]\n---\n正文\n", encoding="utf-8")

            def run(incremental):
                site = build.Builder(cfg, incremental=incremental)
                site.build_tags()
                site.build_redirects()
                site.build_search()
                site.build_feeds()
                site.output.finish()
                return site

            old = out / "tags/ros2/index.html"
            with patch.dict(build.TAG_ALIASES, clear=True):
                run(False)
                self.assertIn("#ROS2", old.read_text(encoding="utf-8"))
            for incremental in (True, False):
                site = run(incremental)
                self.assertEqual(site.tag_slugs, {"ROS 2": "ros-2"})
                self.assertEqual(len(site.tag_posts["ROS 2"]), 1)
                self.assertEqual(len(site.tag_projects["ROS 2"]), 1)
                self.assertIn('location.replace("/blog/tags/ros-2/"', old.read_text(encoding="utf-8"))
                sitemap = (out / "sitemap.xml").read_text(encoding="utf-8")
                self.assertIn("/blog/tags/ros-2/", sitemap)
                self.assertNotIn("/blog/tags/ros2/", sitemap)
                entries = json.loads((out / "search-index.json").read_text(encoding="utf-8"))
                self.assertEqual([item["tags"] for item in entries], [["ROS 2"], ["ROS 2"]])

    def test_sync_compare_and_swap(self):
        with tempfile.TemporaryDirectory() as root:
            db = Path(root, "notes.db")
            channel = "a"*64
            payload = {"revision":"", "data":"b"*64}
            self.assertEqual(note_sync.exchange(db,channel,None)[1], {"revision":"","data":""})
            code, first = note_sync.exchange(db,channel,payload)
            self.assertEqual(code,200)
            self.assertEqual(note_sync.exchange(db,channel,payload)[0],409)
            self.assertEqual(note_sync.exchange(db,channel,None)[1]["data"], payload["data"])
            self.assertEqual(note_sync.exchange(db,channel,dict(first,data="c"*64))[0],200)


if __name__ == "__main__":
    unittest.main()
