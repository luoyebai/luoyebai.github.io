"""Disposable writing-studio fixture server; all writes stay in a temp workspace.

    python tools/test-editor-server.py --port 4320

Uses real admin assets, Markdown and preview code. Content/config/history/uploads
are copies or temporary fixtures. Build/deploy are deliberately unavailable here.
"""
from pathlib import Path
import argparse
import json
import shutil
import tempfile
from urllib.parse import urlsplit

import admin


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4320)
    parser.add_argument('--site-port', type=int, default=4201)
    args = parser.parse_args()
    source = Path(admin.ROOT)
    with tempfile.TemporaryDirectory(prefix='blog-editor-test-') as temporary:
        root = Path(temporary)
        shutil.copytree(source / 'content', root / 'content')
        shutil.copy2(source / 'site.config.json', root / 'site.config.json')
        shutil.copytree(source / 'theme/static/js', root / 'theme/static/js')
        (root / 'assets/uploads').mkdir(parents=True)
        admin.ROOT = str(root)
        admin.CONFIG_PATH = str(root / 'site.config.json')
        admin.UPLOADS = str(root / 'assets/uploads')
        admin.load_config = lambda: json.loads((root / 'site.config.json').read_text(encoding='utf-8'))
        admin._site_port = args.site_port
        (root / 'content/posts/editor-fixture.md').write_text(
            '---\ntitle: 单栏编辑验证\nslug: editor-fixture\ndraft: true\n---\n\n'
            '# 写作从这里开始\n\n这是一段可以直接编辑的正文，包含 **粗体**、*斜体* 和 `code`。\n\n'
            '## 今日清单\n\n- 第一项\n- 第二项\n\n- [ ] 待完成\n- [x] 已完成\n\n'
            '> 一段引用\n\n| 名称 | 状态 |\n| --- | --- |\n| 编辑器 | 验证中 |\n\n'
            '```python\nprint("hello")\n```\n\n'
            '公式 $E=mc^2$ 在正文中显示。\n\n$$\na^2+b^2=c^2\n$$\n\n'
            '::: note 写作提示\n点击内容块可以编辑这段提示。\n:::\n', encoding='utf-8')

        class Handler(admin.Handler):
            def route_get(self):
                if urlsplit(self.path).path == '/responsive':
                    return self._send(200, b'<!doctype html><meta name="viewport" content="width=device-width"><title>390px editor layout</title><body style="margin:0;background:#222"><iframe title="390px editing viewport" src="/?open=post:editor-fixture&atheme=paper" style="display:block;width:390px;height:900px;border:0;margin:auto"></iframe>', 'text/html; charset=utf-8')
                return super().route_get()

            def serve_asset(self, path):
                if path.startswith('/assets/uploads/'):
                    local = (root / path.lstrip('/')).resolve()
                    if local.is_relative_to((root / 'assets/uploads').resolve()) and local.is_file():
                        return self.serve_file(str(local))
                return super().serve_asset(path)

            def api_build(self):
                return self.fail('测试工作区不构建或发布', 400)

            api_deploy = api_build

        server = admin.QuietThreadingHTTPServer(('127.0.0.1', args.port), Handler)
        print(f'Temporary editor test: http://127.0.0.1:{args.port}/?open=post:editor-fixture', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()


if __name__ == '__main__':
    main()
