"""Local responsive image derivatives. Originals and animated images are untouched."""
from __future__ import annotations

import html
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
import re
from urllib.parse import unquote

from build_output import digest, save


class Images:
    def __init__(self, root, builder):
        self.root = Path(root)
        self.base = builder.cfg.get("build", {}).get("basePath", "").rstrip("/")
        self.builder = builder
        self.memo = {}

    def variants(self, url):
        if url not in self.memo:
            self.memo[url] = self._create(url)
        return self.memo[url]

    def _create(self, url):
        if not url.startswith(self.base + "/assets/"):
            return
        rel = unquote(url[len(self.base)+1:])
        if not re.fullmatch(r"assets/(?:uploads|images|bg|wallpapers|docs)/[^\\:?#]+\.(?:jpg|png|webp|jpeg)", rel, re.I):
            return
        if ".." in rel.split("/"):
            return
        src = self.root / rel
        if not src.is_file() or src.resolve() != src.absolute():
            return
        try:
            from PIL import Image, ImageOps
            with Image.open(src) as im:
                if getattr(im, "is_animated", False) or im.width * im.height > 40_000_000:
                    return
                w, h = im.size
                if im.getexif().get(274, 1) in (5,6,7,8):
                    w, h = h, w
                candidates = []
                if w > 540 and src.stat().st_size > 42_000:
                    stamp = digest(src)[:20]
                    original = None
                    for size in (480, 864, 1280):
                        if size > .9*w:
                            continue
                        name = f"{stamp}-{size}.webp"
                        cache = self.builder.output.cache / "webp-82-v1" / name
                        if not cache.exists():
                            if original is None:
                                original = ImageOps.exif_transpose(im)
                            small = original.resize((size, max(1, round(size*h/w))), Image.Resampling.LANCZOS)
                            stream = BytesIO()
                            small.save(stream, format="WEBP", quality=82, method=4)
                            save(cache, stream.getvalue())
                        if cache.stat().st_size >= src.stat().st_size:
                            continue
                        target = "assets/responsive/" + name
                        self.builder.copy_asset(target, cache)
                        candidates.append((self.base + "/" + target, size))
                return w, h, candidates
        except (ImportError, AttributeError, OSError, ValueError, KeyError):
            return

    def enhance(self, markup):
        if "<img" not in markup:
            return markup
        offsets, total, replacements = [], 0, []
        for line in markup.splitlines(keepends=True):
            offsets.append(total)
            total += len(line)

        class ImagesOnly(HTMLParser):
            def handle_starttag(parser, tag, attrs):
                if tag != "img":
                    return
                attrs = dict(attrs)
                url = attrs.get("src")
                if not url or "srcset" in attrs or not (info := self.variants(url)):
                    return
                w, h, variants = info
                additions = {}
                if "width" not in attrs and "height" not in attrs:
                    additions.update(width=w, height=h)
                if "decoding" not in attrs:
                    additions["decoding"] = "async"
                if "loading" not in attrs and attrs.get("fetchpriority") != "high":
                    additions["loading"] = "lazy"
                if variants and not re.search(r"[\s,]", url):
                    additions["srcset"] = ", ".join(f"{v} {size}w" for v, size in [*variants, (url,w)])
                    if "sizes" not in attrs:
                        if attrs.get("fetchpriority") == "high" or "hero-distance" in attrs.get("class", ""):
                            additions["sizes"] = "(max-width: 820px) 100vw, (max-width: 1440px) 53vw, 764px"
                        elif url.startswith(self.base + "/assets/docs/lessons/"):
                            # Slides use the measured image width when the browser supports it.
                            # The fallback follows the 31% illustration column or stacked layout.
                            slot = "(max-width: 700px) min(88vw, 360px), min(31vw, 560px)"
                            lazy = attrs.get("loading", additions.get("loading")) == "lazy"
                            additions["sizes"] = ("auto, " if lazy else "") + slot
                        elif "object-position" in attrs.get("style", ""):
                            additions["sizes"] = "(max-width: 640px) 95vw, (max-width: 980px) 48vw, 430px"
                        else:
                            additions["sizes"] = "(max-width: 900px) 94vw, 860px"
                if additions:
                    line, col = parser.getpos()
                    pos = offsets[line - 1] + col + 4
                    replacements.append((pos, "".join(
                        f' {k}="{html.escape(str(v), quote=True)}"' for k,v in additions.items())))

        parser = ImagesOnly(convert_charrefs=False)
        parser.feed(markup)
        parser.close()
        for pos, value in reversed(replacements):
            markup = markup[:pos] + value + markup[pos:]
        return markup
