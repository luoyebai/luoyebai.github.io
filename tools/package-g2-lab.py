"""Assemble the article, G2 experiment, data and runtime without publishing the site."""
import html
from pathlib import Path
import re
import zipfile

import g2_assets
import mdparse


ROOT = Path(__file__).resolve().parents[1]
LAB = ROOT / 'assets/tools/g2-mpc'
ZIP = ROOT / 'assets/files/g2-mpc-lab.zip'
SLUG = 'agibot-g2-whole-body-mpc'
HEAD = """<!doctype html>
<html lang="zh-CN" data-mode="light"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<style>
:root{--text:#142c44;--text-2:#516c81;--font-sans:system-ui,"Microsoft YaHei",sans-serif}
*{box-sizing:border-box}
body{color:var(--text);font:16px/1.85 var(--font-sans);margin:0;background:#f5f9fd}
a{color:#0969bd;text-underline-offset:.22em;text-decoration-thickness:1px}
main{max-width:1220px;margin:auto;padding:clamp(12px,3vw,36px) clamp(12px,3vw,28px) 48px}
header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0 0 18px}
header a,.eyebrow,.mujoco-tag{font-size:14px;letter-spacing:.05em;font-weight:650;color:#0969bd}
h1,h2,h3{line-height:1.4;margin:1.65em 0 .75em}
h1{font-size:clamp(24px,4.8vw,36px);margin:0;letter-spacing:-.02em}
html.g2-embed header{display:none}
html.g2-embed main{padding:0}
</style>
"""
LAB_HEAD = """
<title>精灵 G2 · 全身 MPC 实验</title>
<link rel="stylesheet" href="./assets/tools/g2-mpc/lab.css">
<script type="importmap">{"imports":{"three":"./assets/vendor/three/three.module.min.js"}}</script>
<script>if(new URLSearchParams(location.search).get('embed')==='1')document.documentElement.classList.add('g2-embed');</script>
</head><body><main id="main"><header><div>
<div class="eyebrow">MuJoCo 3.14.0 · TinyMPC Portable</div>
<h1>精灵 G2 全身 MPC 实验</h1></div><a href="./article.html">阅读建模与实验记录 →</a></header>
"""
ARTICLE_HEAD = """
<link rel="stylesheet" href="./assets/vendor/katex/katex.min.css">
<script defer src="./assets/vendor/katex/katex.min.js"></script>
<script defer src="./math.js"></script><script defer src="./mujoco-embed.js"></script>
<style>
main{max-width:910px;padding-top:32px}body{background:#fff}
article{overflow-wrap:anywhere;font-size:clamp(16px,1.2vw,18px);font-variant-numeric:tabular-nums}
article h2{border-top:1px solid #dce8ef;padding-top:1.25em;font-size:1.42em}
article h3{font-size:1.15em}
button{cursor:pointer;font:inherit;border:0;background:#0969bd;color:white;padding:.43em .95em;border-radius:9px}
.math-copy,.code-tools,.docvideo button,.heading-anchor,article a svg{display:none}
.katex-display,.table-wrap,pre{overflow-x:auto;overflow-y:hidden;padding:.5em 0}
.katex{font-size:1.05em}
.callout,.mujoco-embed{background:#f0f7fd;padding:18px;border-radius:16px;margin:1.6em 0}
.callout-title{font-weight:700;color:#135e93}
.mujoco-embed h3{margin:.3em 0}.mujoco-embed a{margin-left:1em}
.mujoco-embed iframe{border:0;width:100%;height:1600px}
.mujoco-embed:has(iframe){padding:0;background:#fff}
table{border-collapse:collapse;line-height:1.55;font-size:.91em;width:100%;white-space:nowrap}
td,th{text-align:left;padding:.75em .9em;border-bottom:1px solid #dce8ef}th{background:#f0f7fd}
figure{margin:1.35em 0}video,img{display:block;width:100%;height:auto;border-radius:13px}
figcaption,.code-head{font-size:.85em;color:var(--text-2)}
pre{padding:1em;border-radius:12px;background:#f1f6fa;line-height:1.6;font-size:.86em}
code{font-family:Consolas,monospace}.tok-comment{color:#487368}
ul,ol{padding-left:1.45em}li+li{margin-top:.6em}
</style>
</head><body><main><header><span class="eyebrow">精灵 G2 · 控制笔记</span>
<a href="./index.html">打开交互实验 →</a></header>
"""
TAIL = '\n</main></body></html>\n'
SERVER = '''"""Serve the extracted article and lab on this computer only."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from io import BytesIO
from pathlib import Path
import re
import sys


class LabFiles(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".md": "text/plain; charset=utf-8",
                      ".cpp": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8"}

    def send_head(self):
        # Support the single byte ranges used when scrubbing the bundled MP4.
        path = Path(self.translate_path(self.path))
        if path.name != "g2-comparison.mp4" or not path.is_file():
            return super().send_head()
        size = path.stat().st_size
        request = re.fullmatch(r"bytes=([0-9]{0,12})-([0-9]{0,12})", self.headers.get("Range", ""))
        first, last = 0, size - 1
        if request and any(request.groups()):
            start, end = request.groups()
            if start:
                first = int(start)
                if end:
                    last = min(last, int(end))
            else:
                first = max(0, size - int(end))
            if first > last:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(last - first + 1))
        self.end_headers()
        with path.open("rb") as stream:
            stream.seek(first)
            return BytesIO(stream.read(last - first + 1))

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # A media seek or navigation can cancel the previous request.


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4263
    root = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else Path(__file__).resolve().parent
    handler = partial(LabFiles, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(f"Lab: http://127.0.0.1:{server.server_port}/", flush=True)
        if (root / "article.html").exists():
            print(f"Article: http://127.0.0.1:{server.server_port}/article.html", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
'''


def lab():
    template = (ROOT / 'theme/templates/g2-mpc.html').read_text(encoding='utf8')
    body = template[template.index('<section class="section g2"'):template.index('{{> partials/foot.html}}')]
    body = body.replace('{{build.basePath}}/', './').replace('?v={{asset_version}}', '')
    body = body.replace('./posts/' + SLUG + '/', './article.html')
    if '{{' in body:
        raise ValueError('unresolved G2 template key')
    return HEAD + LAB_HEAD + body + TAIL


def article():
    source = (ROOT / f'content/posts/{SLUG}.md').read_text(encoding='utf8')
    meta, text = mdparse.parse_front_matter(source)
    title = html.escape(meta['title'])
    body, _ = mdparse.render(text)
    body = body.replace('/lab/g2-mpc/', './index.html')
    body = body.replace('href="/posts/', 'href="https://luoyebai.github.io/posts/')
    # Avoid a recursive link to the archive inside its own copy.
    body = re.sub(r'<a href="/assets/files/g2-mpc-lab.zip"[^>]*>[^<]*</a>',
                  '<a href="./README.md">离线实验说明与复现命令</a>', body)
    body = body.replace('="/assets/', '="./assets/')
    return (HEAD + f'<title>{title}</title>' + ARTICLE_HEAD +
            f'<article><h1>{title}</h1>\n{body}\n</article>' + TAIL)


def package():
    entries = {'index.html': lab(), 'article.html': article(), 'serve.py': SERVER,
               'README.md': (LAB / 'SOURCES.md').read_bytes()}
    for js in ['math.js', 'mujoco-embed.js']:
        entries[js] = (ROOT / 'theme/static/js' / js).read_bytes()
    for rel in g2_assets.PUBLIC:
        entries[rel] = g2_assets.checked_file(ROOT, rel).read_bytes()
    for folder in ('three', 'mujoco', 'katex'):
        vendor = ROOT / 'assets/vendor' / folder
        for file in vendor.rglob('*'):
            if not file.is_file() or file.resolve() != file or file.name.startswith('.'):
                continue
            entries[file.relative_to(ROOT).as_posix()] = file.read_bytes()
    for name in ['index.html', 'article.html']:
        for target in re.findall(r'\b(?:src|href|poster)="(\./[^"]+)"', entries[name]):
            if target[2:] not in entries:
                raise FileNotFoundError(f'{name} -> {target}')
    ZIP.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(ZIP, 'w') as bundle:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(2027, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=8)
    with zipfile.ZipFile(ZIP) as bundle:
        if (bad := bundle.testzip()) is not None:
            raise ValueError(f'corrupt file {bad}')
    print(f'{ZIP.name}  {len(entries)} files  {ZIP.stat().st_size:,} bytes')


if __name__ == '__main__':
    package()
