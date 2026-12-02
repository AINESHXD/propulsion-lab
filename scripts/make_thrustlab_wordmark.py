"""Build assets/thrustlab_wordmark.png from the letters of the PistonLab and PropulsionLab wordmarks.

The three lab wordmarks share one extended face. THRUST LAB reuses S, T, L, A, B from PISTON LAB and R, U from
PROPULSION LAB (scaled to the same cap height); H, which neither has, is two of L's stems joined by a stretch of T's bar.
"""

from pathlib import Path

import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parents[1] / "app" / "static" / "assets"
pis = Image.open(ASSETS / "pistonlab_wordmark.png").convert("RGBA")
pro = Image.open(ASSETS / "propulsionlab_wordmark.png").convert("RGBA")
H = pis.height  # 93; glyphs occupy rows 17..72


def p(x0, x1):
    return pis.crop((x0, 0, x1, H))


def q(x0, x1):  # propulsion glyph rows 40..96 mapped onto piston rows 17..72
    g = pro.crop((x0, 40, x1, 97))
    g = g.resize((round((x1 - x0) * 56 / 57), 56), Image.LANCZOS)
    out = Image.new("RGBA", (g.width, H))
    out.alpha_composite(g, (0, 17))
    return out


S, T, L, A, B = p(172, 241), p(267, 339), p(606, 669), p(682, 762), p(780, 847)
R, U = q(141, 211), q(434, 505)

# H: stems from L's stem (606-619) above its foot and T's stem (295-308) below, joined by a stretch of T's top bar (rows
# 16-31, left of its stem), the bar laid first so the stems' edges stay crisp
h = Image.new("RGBA", (72, H))
bar = pis.crop((270, 16, 293, 32)).resize((50, 16), Image.LANCZOS)
h.alpha_composite(bar, (11, 37))
lst = np.asarray(pis.crop((606, 0, 620, H)), dtype=float)   # L's stem; its foot starts at row 61
tst = np.asarray(pis.crop((295, 0, 309, H)), dtype=float)   # T's stem; its bar ends at row 30
k = np.clip((np.arange(H) - 50) / 10, 0, 1)[:, None, None]  # cross-fade from L to T over rows 50-60
full = Image.fromarray(np.round(lst * (1 - k) + tst * k).astype(np.uint8), "RGBA")
h.alpha_composite(full, (0, 0))
h.alpha_composite(full, (58, 0))
seq = [(T, 24), (h, 28), (R, 28), (U, 28), (S, 27), (T, 70), (L, 14), (A, 18), (B, 0)]
W = 10 + sum(g.width + gap for g, gap in seq) + 10
out = Image.new("RGBA", (W, H))
x = 10
for g, gap in seq:
    out.alpha_composite(g, (x, 0))
    x += g.width + gap
out.save(ASSETS / "thrustlab_wordmark.png", optimize=True)
print(out.size)
