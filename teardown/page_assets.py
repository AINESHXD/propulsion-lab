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


# On the page before its script has run, so a visitor never looks at an empty screen: a picture of the engine while the
# model loads, and a plain explanation with a way on if it cannot be drawn. The consoles have their own cover, so an
# embedded viewer does without this one.
_COVER = """<div id="cover" role="status"><picture><img src="{still}" alt="{alt}"></picture><div><p>Loading the 3D model</p><i></i><nav hidden><button type="button">Try again</button><a href="{console}">{lab}, without 3D</a><a href="/">DAS LABS</a></nav></div></div>
<style>body:has(#cover:not([style])) .panel{{visibility:hidden}}#cover{{position:fixed;inset:0;z-index:99;background:#07090c;color:#d5dbe4;font:15px/1.5 Inter,system-ui,sans-serif;display:grid;place-items:end center;transition:opacity .22s}}#cover picture{{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden}}#cover img{{width:100%;height:100%;object-fit:contain;opacity:.55}}#cover>div{{position:relative;margin:0 20px 9vh;text-align:center;max-width:46ch}}#cover p{{margin:0 0 14px}}#cover i{{display:block;width:180px;height:2px;margin:auto;background:linear-gradient(90deg,#8cb8e8 0 0) 0/38% 100% no-repeat #232932;animation:cv 1.3s infinite ease-in-out}}@keyframes cv{{from{{background-position:-70% 0}}to{{background-position:170% 0}}}}#cover nav:not([hidden]){{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}}#cover button,#cover a{{font:inherit;color:#f1f4f8;background:#181d25;border:1px solid #3a4452;border-radius:4px;padding:8px 14px;cursor:pointer;text-decoration:none}}#cover :focus-visible{{outline:2px solid #8cb8e8;outline-offset:2px}}@media (prefers-reduced-motion:reduce){{#cover i{{animation:none}}}}</style>
<script>(function(){{var c=document.getElementById('cover'),t=Date.now(),n;if(/[?&]embed=/.test(location.search))return c.remove();
var w=/#(?:g=|m=\\w+:)([\\w-]+)/.exec(location.hash),q=c.querySelector('img'),d=q.src;if(w){{q.onerror=function(){{q.onerror=null;q.src=d}};q.alt='The engine that was asked for';q.src='/lab/previews/'+w[1]+'.webp?v=1'}}
function no(w){{clearInterval(n);c.setAttribute('role','alert');c.querySelector('img').style.opacity=.28;c.querySelector('p').textContent=w;c.querySelector('i').hidden=true;c.querySelector('i').style.display='none';c.querySelector('nav').hidden=false}}
c.querySelector('button').onclick=function(){{location.reload()}};
var g=document.createElement('canvas').getContext('webgl2');if(!g)return no('This browser cannot draw the 3D model, because WebGL 2 is switched off or not supported. The calculations and charts work without it.');
var x=g.getExtension('WEBGL_lose_context');if(x)x.loseContext();
n=setInterval(function(){{var L=window.LIVE;if(L&&L.J){{clearInterval(n);requestAnimationFrame(function(){{requestAnimationFrame(function(){{c.style.opacity=0;setTimeout(function(){{c.remove()}},240)}})}})}}else if(Date.now()-t>30000)no('The 3D model did not load. The connection may have dropped.')}},80);
addEventListener('error',function(e){{if(!window.LIVE&&e.error)no('The 3D model could not start in this browser.')}})}})()</script>
"""


def cover(html: str, still: str, alt: str, lab: str, console: str) -> str:
    return html.replace("<body>", "<body>\n" + _COVER.format(still=still, alt=alt, lab=lab, console=console), 1)
