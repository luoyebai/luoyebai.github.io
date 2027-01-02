"""File ownership and content-addressed caches for local incremental builds."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def save(path: Path, data: bytes | Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            if isinstance(data, bytes):
                f.write(data)
        if isinstance(data, Path):
            shutil.copyfile(data, temporary)
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def read_json(path):
    try:
        obj = json.loads(path.read_bytes())
        if isinstance(obj, dict):
            return obj
    except (OSError, ValueError):
        pass
    return {}


class Output:
    def __init__(self, root, out, incremental):
        self.out = Path(out).resolve()
        self.cache = Path(root) / ".cache" / "compiled"
        name = hashlib.sha256(os.fsencode(os.path.normcase(self.out))).hexdigest()
        self.manifest = self.cache / (name + ".json")
        self.incremental = incremental
        self.previous = read_json(self.manifest) if incremental else {}
        self.files = {}
        self.skipped = self.removed = 0

    def resolve(self, rel):
        rel = rel.replace("\\", "/")
        if ":" in rel or any(x.lower() in ("", ".", "..", ".git") for x in rel.split("/")):
            raise ValueError(f"不安全的产物路径 {rel}")
        target = self.out / rel
        if target.resolve() != target or not target.is_relative_to(self.out):
            raise ValueError(f"产物路径包含链接 {rel}")
        return target

    def put(self, rel, data):
        rel = rel.replace("\\", "/")
        dest = self.resolve(rel)
        checksum = hashlib.sha256(data).hexdigest() if isinstance(data, bytes) else digest(data)
        if rel in self.files and self.files[rel] == checksum:
            return
        if self.incremental and dest.is_file() and digest(dest) == checksum:
            self.skipped += 1
        else:
            save(dest, data)
        self.files[rel] = checksum

    def finish(self):
        # Only a completed build can retire files. Never remove untracked paths,
        # edited stale outputs or anything through a directory link.
        current = {os.path.normcase(p) for p in self.files}
        for rel, checksum in self.previous.items():
            if os.path.normcase(rel) in current:
                continue
            path = self.resolve(rel)
            if path.is_file() and digest(path) == checksum:
                path.unlink()
                self.removed += 1
                for parent in path.parents:
                    if parent == self.out:
                        break
                    try:
                        parent.rmdir()
                    except OSError:
                        break
        save(self.manifest, json.dumps(self.files, ensure_ascii=False, sort_keys=True).encode())


class RenderCache:
    """Cache the parser output, never cross-page navigation or computed metadata."""
    def __init__(self, root):
        self.folder = Path(root) / ".cache" / "compiled" / "render"
        self.version = hashlib.sha256()
        for name in ("build.py", "mdparse.py", "catalog.py", "siteicons.py", "site-icons.json",
                     "deck.py", "docfigs.py", "highlight.py"):
            path = Path(__file__).with_name(name)
            if path.is_file():
                self.version.update(path.read_bytes())
        self.hits = 0

    def render(self, kind, text, producer):
        key = self.version.copy()
        key.update((kind + "\0" + text).encode("utf-8"))
        path = self.folder / (key.hexdigest() + ".json")
        cached = read_json(path)
        if "result" in cached:
            self.hits += 1
            return cached["result"]
        result = producer(text)
        save(path, json.dumps({"result": result}, ensure_ascii=False).encode())
        return result
