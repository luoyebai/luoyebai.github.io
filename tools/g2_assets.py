"""Files distributed with the public G2 experiment. Never recurse into experiment folders."""
from pathlib import Path

LAB = 'assets/tools/g2-mpc/'
MEDIA = 'assets/paper/g2-mpc/'
PUBLIC = frozenset(LAB + item for item in """
    SOURCES.md app.mjs cases.json lab.css report.mjs runner.mjs tinympc.mjs tinympc.wasm view.mjs worker.mjs
    model/arms.xml model/upper.xml model/mobile.xml model/robot.json model/surfaces.bin model/surfaces.json
    results/controllers.csv results/summary.csv results/timing.csv results/timing-check.csv
    src/build.py src/check.mjs src/compare.py src/controller.cpp src/meshes.py src/prepare.py
    src/replay.py src/stress.mjs src/paired.py src/paired.mjs src/verify_qp.py
    licenses/Agibot-LICENSE.txt licenses/Agibot-THIRD_PARTY_NOTICES.txt licenses/Eigen-MPL2.txt
    licenses/KaTeX-LICENSE licenses/TinyMPC-MIT.txt licenses/compiler-rt.txt
    licenses/emscripten-authors.txt licenses/emscripten.txt licenses/libcxx.txt
    licenses/libcxxabi.txt licenses/musl.txt
""".split()) | frozenset(MEDIA + item for item in (
    'cover.webp', 'transfer-comparison.png', 'reach-comparison.png', 'g2-comparison.jpg', 'g2-comparison.mp4',
))


def allowed(rel):
    """Leave all other site assets to the normal site build."""
    rel = rel.replace('\\', '/')
    return not rel.lower().startswith((LAB, MEDIA)) or rel in PUBLIC


def checked_file(root, rel):
    path = Path(root).resolve() / rel
    if rel not in PUBLIC or path.resolve() != path or not path.is_file():
        raise ValueError(f'Expected a public G2 asset at {rel}')
    return path
