"""Check lesson structure, runnable examples, downloads and course numbering.

Uses Node, playwright-core and Edge on Windows or Chromium elsewhere.
    npm install --prefix .cache/ui-review --no-save playwright-core@1.66.0
    node .cache/ui-review/node_modules/playwright-core/cli.js install --only-shell chromium
The second command is unnecessary on Windows with Edge already installed.
Does not replace ROS, C/C++ or OpenCV execution on the documented systems.
"""
import ast
import json
from pathlib import Path
import re
import subprocess
import sys
import zipfile

from build import load_config, load_docs
import mdparse
from proofread import Markup

ROOT = Path(__file__).resolve().parents[1]
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
docs, collections, missing = load_docs(load_config())
assert not missing, missing
for collection in collections:
    for position, doc in enumerate(collection['docs'], 1):
        assert doc['index'] == position, (doc['slug'], doc['index'], position)
        assert doc['sibling_count'] == len(collection['docs'])

demos = []
counts = {'python_syntax': 0, 'python_run': 0, 'javascript_run': 0}
for doc in docs:
    text = (ROOT / doc['source']).read_text(encoding='utf-8')
    meta, body = mdparse.parse_front_matter(text)
    assert not re.search(r'\b(?:TODO|TBD|FIXME)\b|待更新|待补充', body, re.I), doc['slug']
    assert all(slide['title'] and slide['plain'].strip() for slide in doc['slides']), doc['slug']
    assert body.count('```') % 2 == 0, f"Unclosed fence: {doc['slug']}"
    # Later slides reuse functions introduced earlier in the same lesson.
    scope = {'__name__': '__main__'}
    for code in re.findall(r'^```python\n(.*?)^```\s*$', body, re.M | re.S):
        ast.parse(code, filename=doc['slug'])
        counts['python_syntax'] += 1
        if doc['slug'] in {'what-is-programming', 'be-a-detective', 'python-first'}:
            if "average([]))" in code or 'from temperature import' in code:
                continue  # intentional failing example / multi-file import
            exec(compile(code, doc['slug'], 'exec'), scope)
            counts['python_run'] += 1
    # Use the same demo extraction and sandbox as the editor and published course.
    page = Markup('doc', doc['slug'], meta, body)
    for number, demo in enumerate(page.demos, 1):
        demos.append({'id': f"{doc['slug']}#{number}", 'html': mdparse.render_demo(demo['code'], demo['lang'])})
        counts['javascript_run'] += int(demo['lang'] == 'js')

sample = ROOT / 'assets/docs/camera-handeye-calibration/calibrate_camera.py'
ast.parse(sample.read_text(encoding='utf-8'), filename=str(sample))
starter = ROOT / 'assets/docs/cpp-build-packages/starter'
with zipfile.ZipFile(starter.parent / 'starter.zip') as archive:
    sources = {p.relative_to(starter).as_posix(): p.read_bytes() for p in starter.rglob('*') if p.is_file()}
    assert set(archive.namelist()) == set(sources), 'Starter ZIP file list differs'
    assert all(archive.read(name) == data for name, data in sources.items()), 'Starter ZIP is stale'

subprocess.run(['node', str(ROOT / 'tools/check-lesson-demos.cjs')], input=json.dumps(demos),
               text=True, encoding='utf-8', check=True, timeout=150)

print(json.dumps({'docs': len(docs), 'slides': sum(d['slide_count'] for d in docs),
                  'collections': len(collections), **counts, 'starter_zip': 'verified'}, ensure_ascii=False))
