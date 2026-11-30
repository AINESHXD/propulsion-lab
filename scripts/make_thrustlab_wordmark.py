"""Build assets/thrustlab_wordmark.png from the letters of the PistonLab and PropulsionLab wordmarks.

The three lab wordmarks share one extended face. THRUST LAB reuses S, T, L, A, B from PISTON LAB and R, U from
PROPULSION LAB (scaled to the same cap height); H, which neither has, is N's two stems joined by S's middle bar.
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

# H: N's stems (465-478, 523-536) and B's middle bar (rows 39-50)
h = Image.new("RGBA", (72, H))
h.alpha_composite(pis.crop((465, 0, 479, H)), (0, 0))
h.alpha_composite(pis.crop((523, 0, 537, H)), (58, 0))
bar = pis.crop((805, 38, 806, 52)).resize((54, 14), Image.NEAREST)  # one column of B's middle bar, tiled
h.alpha_composite(bar, (9, 38))

seq = [(T, 24), (h, 28), (R, 28), (U, 28), (S, 27), (T, 70), (L, 14), (A, 18), (B, 0)]
W = 10 + sum(g.width + gap for g, gap in seq) + 10
out = Image.new("RGBA", (W, H))
x = 10
for g, gap in seq:
    out.alpha_composite(g, (x, 0))
    x += g.width + gap
out.save(ASSETS / "thrustlab_wordmark.png", optimize=True)
print(out.size)
