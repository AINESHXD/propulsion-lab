"""What the built 3D pages share: the typefaces as cached files, and a tidy stylesheet.

The teardown kit inlines four font files into every page as base64 (about 150 KB each time). The site serves versioned
assets as immutable, so the fonts are written once to app/static/assets/fonts and every page links to them: the
second viewer a visitor opens does not download them again, and the text shows in a fallback face until they arrive.
"""

from __future__ import annotations

import base64
import pathlib
import re

FONTS = pathlib.Path(__file__).resolve().parent.parent / "app" / "static" / "assets" / "fonts"
_FACE = re.compile(r"@font-face\{font-family:'([^']+)';font-weight:([\d ]+);font-style:normal;font-display:block;"
                   r"src:url\(data:font/woff2;base64,([^)]+)\) format\('woff2'\);\}")


def link_fonts(html: str) -> str:
    def swap(m: re.Match) -> str:
        family, weight, data = m.groups()
        name = f"{family.lower().replace(' ', '-')}-{weight.replace(' ', '-')}.woff2"
        FONTS.mkdir(parents=True, exist_ok=True)
        (FONTS / name).write_bytes(base64.b64decode(data))
        return (f"@font-face{{font-family:'{family}';font-weight:{weight};font-style:normal;font-display:swap;"
                f"src:url(/lab/assets/fonts/{name}?v=1) format('woff2');}}")

    out, n = _FACE.subn(swap, html)
    if n != 4:
        raise RuntimeError(f"expected the kit's 4 inlined fonts, found {n}")
    return out


def minify_css(html: str) -> str:
    """Drop comments and spare whitespace from the page's stylesheet (a space around ':' is left alone, since it can
    matter in a selector)."""

    def squeeze(m: re.Match) -> str:
        css = re.sub(r"/\*.*?\*/", "", m.group(2), flags=re.S)
        css = re.sub(r"\s+", " ", css)
        css = re.sub(r"\s*([{};,>])\s*", r"\1", css).replace(";}", "}")
        return f"{m.group(1)}{css.strip()}{m.group(3)}"

    return re.sub(r"(<style>)(.*?)(</style>)", squeeze, html, count=1, flags=re.S)


def finish(html: str) -> str:
    return minify_css(link_fonts(html))
