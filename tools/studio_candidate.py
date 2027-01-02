"""Build a Pages candidate without moving the published branch.

Only a confirmed publication in the private studio can fast-forward gh-pages.
The UI verifies the parent, source, request ID and the live HTML digests.
"""
from __future__ import annotations

from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public"
SHA = re.compile(r"[a-f0-9]{40}")
SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,95}")


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def git(*args, data=None, cwd=ROOT, env=None):
    result = subprocess.run(["git", *args], cwd=cwd, input=data, env=env, capture_output=True)
    if result.returncode:
        # Git diagnostics from a runner can include a remote. Never serialize its configuration.
        raise SystemExit(f"Git operation failed ({args[0]}, {result.returncode}).")
    return result.stdout.decode("utf8").strip()


def validate():
    from mdparse import parse_front_matter
    data = json.loads((ROOT / "studio/index.json").read_text(encoding="utf8"))
    request, posts = data["release"], data["posts"]
    require(data["schema"] == 1 and request["kind"] in {"publish", "sync"}, "Unsupported source format")
    require(SHA.fullmatch(request["base"]) and re.fullmatch("[a-f0-9]{32}", request["id"]), "Invalid base or ID")
    require(SLUG.fullmatch(request["slug"]), "Invalid requested article")
    keys = set()
    for item in posts:
        slug = item["slug"]
        require(SLUG.fullmatch(slug) and slug not in keys, "Invalid or duplicate slug")
        keys.add(slug)
        path = ROOT / "content/posts" / (slug + ".md")
        require(path.is_file() and not path.is_symlink(), f"Missing article {slug}")
        meta, body = parse_front_matter(path.read_text(encoding="utf8"))
        require(not meta.get("draft") and body.strip(), f"Draft or empty article {slug}")
        require(git("hash-object", str(path)) == item["blob"], f"Stale article index for {slug}")
        for key in ("title", "slug", "date", "updated", "tags", "featured", "cover", "summary", "archived"):
            default = [] if key == "tags" else False if key in ("archived", "featured") else ""
            require((meta.get(key) or default) == (item.get(key) or default), f"Index mismatch in {slug} / {key}")
    require(request["slug"] in keys and keys == {p.stem for p in (ROOT / "content/posts").glob("*.md")},
            "Incomplete publication index")
    require(not any(row.get("archived") for row in posts if row["slug"] == request["slug"]),
            "The target article is archived")
    # A new release may include any of the four desktop collections. Nothing
    # marked as a private draft should be present even in the public source tree.
    for collection in ("docs", "projects", "pages"):
        for path in (ROOT / "content" / collection).glob("*.md"):
            meta, body = parse_front_matter(path.read_text(encoding="utf8"))
            require(not path.is_symlink() and not meta.get("draft") and body.strip(), f"Invalid document {path.name}")
            require((meta.get("slug") or path.stem) == path.stem, f"Unexpected slug for {path.name}")
    requested_removals(request)
    if os.environ.get("GITHUB_ACTIONS") == "true":
        require(os.getenv("GITHUB_REF") == "refs/heads/studio-source", "Unexpected source branch")
        require(os.getenv("GITHUB_SHA") == git("rev-parse", "HEAD"), "Unexpected source revision")
        git("fetch", "--quiet", "--no-tags", "--depth=1", "origin", "refs/heads/gh-pages")
        require(git("rev-parse", "FETCH_HEAD") == request["base"], "The published version changed. Refresh before publishing.")
    print("Source, metadata and release request checked:", len(keys), flush=True)
    return request


def restore_variants(base):
    # responsive.py names each encoded file after the full-size source digest
    # and its target width. Reuse the current branch's matching derivatives.
    dest = ROOT / ".cache/compiled/webp-82-v1"
    dest.mkdir(parents=True, exist_ok=True)
    count = 0
    for name in git("ls-tree", "-r", "--name-only", base, "--", "assets/responsive").splitlines():
        if not re.fullmatch(r"assets/responsive/[0-9a-f]{20}-(?:480|864|1280)\.webp", name):
            continue
        data = subprocess.check_output(["git", "show", base + ":" + name], cwd=ROOT)
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            (dest / Path(name).name).write_bytes(data)
            count += 1
    print(f"Reused {count} published WebP derivatives", flush=True)


def requested_removals(request):
    """Map explicitly confirmed source removals to exact routes, never to folders."""
    names = request.get("removed", [])
    require(isinstance(names, list), "Invalid removal list")
    routes = set()
    for path in names:
        match = re.fullmatch(r"content/(posts|projects|docs|pages)/([a-z0-9][a-z0-9_-]{0,95})\.md", path)
        require(match and not (ROOT / path).exists(), "Unconfirmed or invalid removal")
        kind, slug = match.groups()
        route = f"{slug}/" if kind == "pages" else f"{kind}/{slug}/"
        require(route not in ("lab/", "posts/", "docs/", "projects/", "assets/"), "Cannot remove a directory")
        routes.add(route + "index.html")
    require(len(routes) == len(names), "Duplicate removal")
    return routes


def stage(request, push):
    slug = request["slug"]
    source = git("rev-parse", "HEAD")
    base = request["base"]
    require(git("rev-parse", base + "^{commit}") == base, "Missing base revision")
    require(git("status", "--porcelain", "--untracked-files=no") == "", "Source changed during build")
    for path in OUT.rglob("*"):
        name = path.relative_to(OUT)
        require(not path.is_symlink() and not any(p.startswith(".") and p != ".nojekyll" for p in name.parts),
                f"Unexpected path under public/{name}")
    cfg = json.loads((ROOT / "site.config.json").read_text(encoding="utf8"))
    if cfg["build"].get("enableRss"):
        require((OUT / "feed.xml").is_file(), "Missing RSS feed")
    for theme in cfg["themes"]:
        meta = json.loads((ROOT / "assets/bg/manifest.json").read_text(encoding="utf8")).get(theme["id"], {})
        if meta.get("video"):
            require((OUT / meta["video"]).is_file(), "Missing wallpaper video")
    for name in (".nojekyll", "404.html", "assets/site.js", "lab/index.html",
                 "assets/tools/arm-planner/armplan-core.wasm", "sitemap.xml",
                 "posts/index.html", "search-index.json", "index.html"):
        require((OUT / name).is_file(), f"Missing site artifact {name}")
    article = f"posts/{slug}/index.html"
    require((OUT / article).is_file(), "The requested article was not built")
    url = f"/posts/{slug}/"
    entries = json.loads((OUT / "search-index.json").read_text(encoding="utf8"))
    require(any(item["url"] == url for item in entries), "Article missing from search")
    require(url in (OUT / "sitemap.xml").read_text(encoding="utf8"), "Article missing from sitemap")
    sha = lambda name: sha256((OUT / name).read_bytes()).hexdigest()
    note = (f"Publish {slug} from the private blog studio\n\n"
            f"Studio-Source: {source}\nStudio-Request: {request['id']}\n"
            f"Studio-Page: {sha(article)}\nStudio-Index: {sha('index.html')}\n")
    # An independent index reads only the freshly generated directory. The source checkout is untouched.
    with tempfile.TemporaryDirectory() as folder:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(folder) / "candidate-index"),
                   GIT_DIR=git("rev-parse", "--absolute-git-dir"), GIT_WORK_TREE=str(OUT))
        git("-c", "core.autocrlf=false", "add", "-f", "-A", "--", ".", cwd=OUT, env=env)
        tree = git("write-tree", cwd=OUT, env=env)
    previous = set(git("-c", "core.quotepath=false", "ls-tree", "-r", "--name-only", base).splitlines())
    current = set(git("-c", "core.quotepath=false", "ls-tree", "-r", "--name-only", tree).splitlines())
    require(current == {file.relative_to(OUT).as_posix() for file in OUT.rglob("*") if file.is_file()},
            "Unexpected output file list")
    if request["kind"] == "publish":
        removed = requested_removals(request)
        # Only a confirmed deletion or rename can drop a protected route.
        # Removing the last item on a paginated page also removes that page.
        article_removal = any(path.startswith("posts/") for path in removed)
        expected_pages = (sum(not item.get("archived") for item in json.loads(
            (ROOT / "studio/index.json").read_text(encoding="utf8"))["posts"]) - 1) // cfg["build"]["postsPerPage"] + 1
        protected = []
        for name in previous - current:
            if name in removed:
                continue
            number = re.fullmatch(r"posts/page/(\d+)/index\.html", name)
            if number and article_removal and int(number[1]) > expected_pages:
                continue
            if name.startswith(("assets/tools/", "assets/bg/")) or (
                name.startswith(("posts/", "projects/", "lab/", "docs/")) and name.endswith("index.html")):
                protected.append(name)
        require(not protected, f"Unexpected removals: {protected[:5]}")

    candidate = git("-c", "user.name=luoyebai studio", "-c",
                    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                    "commit-tree", tree, "-p", base, data=note.encode("utf8"))
    require(SHA.fullmatch(candidate), "Unexpected candidate ID")
    print(f"Prepared {candidate} based on {base}, {len(current)} files", flush=True)
    if push:
        require(os.environ.get("GITHUB_ACTIONS") == "true", "Only the build job can stage a remote revision")
        ref = "refs/heads/studio-ready/" + source
        require(git("ls-remote", "origin", "refs/heads/studio-source").split()[0] == source,
                "Superseded source. A newer revision already exists.")
        existing = git("ls-remote", "origin", ref)
        if existing:
            git("fetch", "--quiet", "--no-tags", "--depth=1", "origin", ref)
            require(git("show", "-s", "--format=%T", "FETCH_HEAD") == tree and
                    git("show", "-s", "--format=%B", "FETCH_HEAD") == note.strip(), "A different candidate exists")
        else:
            git("push", "--quiet", "origin", candidate + ":" + ref)
        print("Candidate ready. The published branch is unchanged.")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "validate"
    require(mode in ("validate", "stage", "dry-run"), "Unknown mode")
    info = validate()
    if mode == "validate":
        restore_variants(info["base"])
    else:
        stage(info, mode == "stage")
