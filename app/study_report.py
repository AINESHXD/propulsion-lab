"""The engineering report of all three laboratories: A4, numbered sections, figures and tables, vector charts, no dependencies.

The engine is solved here from the inputs in the request, so the figures in the report are the solver's own. What the reader
wrote, and the runs and reference values they recorded, are printed as theirs. Sections with nothing in them are left out.
"""

from __future__ import annotations

import json
import math
import re
import zlib
from datetime import UTC, datetime
from typing import Any

from app import benchmarks

W, H = 595.28, 841.89
LEFT, RIGHT, TOP, BOTTOM = 56.0, 56.0, 86.0, 64.0
INK, GREY, RULE, FILL = "0.09 0.10 0.12", "0.40 0.43 0.48", "0.80 0.82 0.85", "0.955 0.96 0.97"
SERIES = ["0.10 0.33 0.62", "0.76 0.36 0.10", "0.16 0.48 0.36", "0.48 0.27 0.60"]

# Advance widths of Helvetica and Helvetica-Bold, characters 32 to 126, in thousandths of the size
_R = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, *[556] * 10, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, *[556] * 10, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]
_GREEK = {"η": "eta", "φ": "phi", "λ": "lambda", "γ": "gamma", "θ": "theta", "Δ": "Delta ", "π": "pi", "ρ": "rho", "ṁ": "m-dot", "≈": "about ", "≤": "at most ", "≥": "at least ", "\u2212": "-", "₀": "0", "₉": "9", "₁": "1", "₂": "2", "→": "to", "\u202f": " ", "\u2009": " "}


def _clean(s: object) -> str:
    out = str(s)
    for a, b in _GREEK.items():
        out = out.replace(a, b)
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", out.encode("cp1252", "replace").decode("cp1252"))


def width(s: str, size: float, bold: bool = False) -> float:
    t = _B if bold else _R
    return sum(t[ord(c) - 32] if 32 <= ord(c) < 127 else 556 for c in s) * size / 1000


def _wrap(s: str, size: float, room: float, bold: bool = False) -> list[str]:
    lines: list[str] = []
    for para in _clean(s).split("\n"):
        cur = ""
        for word in para.split():
            while width(word, size, bold) > room:  # a word longer than the line, such as an address, is broken where it fits
                n = next(i for i in range(len(word), 0, -1) if width(word[:i], size, bold) <= room or i == 1)
                if cur:
                    lines.append(cur)
                    cur = ""
                lines.append(word[:n])
                word = word[n:]
            t = f"{cur} {word}".strip()
            if width(t, size, bold) <= room:
                cur = t
            else:
                lines.append(cur)
                cur = word
        lines.append(cur)
    return lines


def _nice(lo: float, hi: float, n: int = 5) -> list[float]:
    if not hi > lo:
        lo, hi = lo - (abs(lo) * 0.05 or 1), hi + (abs(hi) * 0.05 or 1)
    raw = (hi - lo) / n
    mag = 10 ** math.floor(math.log10(raw))
    step = next(m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw * 0.999)
    a = math.floor(lo / step + 1e-9) * step
    out = [a]
    while out[-1] < hi - 1e-9 * step:
        out.append(out[-1] + step)
    return out


def _tick(v: float, step: float) -> str:
    if v and abs(v) >= 1e6:
        return f"{v:.3g}"
    return f"{v:,.{max(0, -math.floor(math.log10(step) + 1e-9))}f}" if step < 1 or step % 1 else f"{v:,.0f}"


def sig(v: Any, n: int = 5) -> str:
    """A value as it is printed: n significant figures, never undefined or infinite."""

    if v is None or v == "":
        return "not set"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (int, float)):
        if not math.isfinite(v):
            return "not defined"
        if v == 0:
            return "0"
        if 1e9 <= abs(v) < 1e13:
            return f"{round(v, n - 1 - math.floor(math.log10(abs(v)))):,.0f}"
        if abs(v) >= 1e13 or abs(v) < 1e-4:
            return f"{v:.{n - 1}g}"
        s = f"{v:,.{max(0, n - 1 - math.floor(math.log10(abs(v))))}f}"
        return s.rstrip("0").rstrip(".") if "." in s else s
    return str(v).replace("_", " ")


class Doc:
    """Pages of drawing commands, with a cursor that moves down and starts a new page when it has to."""

    def __init__(self, title: str, lab: str, footer: str) -> None:
        self.title, self.lab, self.footer = _clean(title), lab, _clean(footer)
        self.pages: list[list[str]] = []
        self.sections: list[tuple[str, int]] = []
        self.nt = self.nf = 0
        self.new()

    def new(self) -> None:
        self.pages.append([])
        self.y = H - TOP

    def need(self, h: float) -> None:
        if self.y - h < BOTTOM:
            self.new()

    def put(self, s: str) -> None:
        self.pages[-1].append(s)

    def text(self, x: float, y: float, s: str, size: float = 9.5, bold: bool = False, color: str = INK, align: str = "l") -> None:
        s = _clean(s)
        x -= {"l": 0, "r": 1, "c": 0.5}[align] * width(s, size, bold)
        esc = s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        self.put(f"BT /{'B' if bold else 'R'} {size} Tf {color} rg {x:.2f} {y:.2f} Td ({esc}) Tj ET")

    def line(self, x1: float, y1: float, x2: float, y2: float, color: str = RULE, w: float = 0.5, dash: str = "") -> None:
        self.put(f"q {color} RG {w} w {f'[{dash}] 0 d' if dash else ''} {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S Q")

    def h(self, s: str) -> None:
        self.need(116)  # room for the heading and the first lines of a table under it
        self.y -= 14
        n = len(self.sections) + 1
        self.sections.append((_clean(s), len(self.pages) - 1))
        self.text(LEFT, self.y - 10, f"{n}", 13, True, GREY)
        self.text(LEFT + 22, self.y - 10, s, 13, True)
        self.y -= 26

    def p(self, s: str, size: float = 9.5, color: str = INK, gap: float = 6, indent: float = 0) -> None:
        lines = _wrap(s, size, W - LEFT - RIGHT - indent)
        if len(lines) < 5:
            self.need(size * 1.45 * len(lines))
        for ln in lines:
            self.need(size * 1.45)
            self.y -= size * 1.45
            self.text(LEFT + indent, self.y + 2, ln, size, color=color)
        self.y -= gap

    def bullets(self, items: list[str]) -> None:
        for s in items:
            self.need(9.5 * 1.45 * min(4, len(_wrap(s, 9.5, W - LEFT - RIGHT - 14))))
            self.text(LEFT + 2, self.y - 9.5 * 1.45 + 2, "\u2022", 9.5, color=GREY)
            self.p(s, indent=14, gap=2)
        self.y -= 5

    def caption(self, kind: str, s: str) -> None:
        if kind == "Table":
            self.nt += 1
            n = self.nt
        else:
            self.nf += 1
            n = self.nf
        label = f"{kind} {n}."
        lines = _wrap(f"{label} {s}", 8.5, W - LEFT - RIGHT)
        for i, ln in enumerate(lines):
            self.y -= 12
            if i == 0:
                self.text(LEFT, self.y, label, 8.5, True)
                self.text(LEFT + width(label + " ", 8.5, True), self.y, ln[len(label) + 1:], 8.5, color=GREY)
            else:
                self.text(LEFT, self.y, ln, 8.5, color=GREY)
        self.y -= 5

    def table(self, caption: str, head: list[str], rows: list[list[str]], cols: list[float], right: set[int] | None = None, size: float = 8.5) -> None:
        """cols are shares of the text width. The heading row is printed again on every page the table runs over."""

        if not rows:
            return
        right = right or set()
        room = W - LEFT - RIGHT
        w = [c / sum(cols) * room for c in cols]
        x = [LEFT + sum(w[:i]) for i in range(len(w))]
        cells = [[_wrap(c, size, w[i] - 8) for i, c in enumerate(r)] for r in rows]
        self.need(60 + 12 * max(len(c) for c in cells[0]))
        self.caption("Table", caption)

        def header() -> None:
            hd = [_wrap(c, size - 0.5, w[i] - 8, True) for i, c in enumerate(head)]
            h = 11 * max(len(c) for c in hd) + 5
            self.put(f"{FILL} rg {LEFT:.2f} {self.y - h:.2f} {room:.2f} {h:.2f} re f")
            for i, c in enumerate(hd):
                for j, ln in enumerate(c):
                    self.text(x[i] + (w[i] - 4 if i in right else 4), self.y - 11 * (j + 1), ln, size - 0.5, True, align="r" if i in right else "l")
            self.y -= h
            self.line(LEFT, self.y, LEFT + room, self.y, GREY, 0.7)

        header()
        for r in cells:
            h = 11.5 * max(len(c) for c in r) + 5
            if self.y - h < BOTTOM:
                self.new()
                header()
            for i, c in enumerate(r):
                for j, ln in enumerate(c):
                    self.text(x[i] + (w[i] - 4 if i in right else 4), self.y - 11.5 * (j + 1) + 0.5, ln, size, align="r" if i in right else "l")
            self.y -= h
            self.line(LEFT, self.y, LEFT + room, self.y)
        self.y -= 12

    def chart(self, caption: str, xl: str, yl: str, series: list[tuple[str, list[tuple[float, float]]]], points: bool = False, names: list[str] | None = None) -> None:
        """One chart with one vertical axis. names replaces the numbers of the horizontal axis, for stations."""

        series = [(n, [(float(a), float(b)) for a, b in q if a is not None and b is not None and math.isfinite(a) and math.isfinite(b)]) for n, q in series]
        series = [s for s in series if len(s[1]) > 1]
        if not series:
            return
        h = 190.0
        self.need(h + 52)
        xs, ys = [a for _, q in series for a, _ in q], [b for _, q in series for _, b in q]
        ty = _nice(min(ys), max(ys))
        tx = _nice(min(xs), max(xs), 7) if not names else [float(i) for i in range(len(names))]
        x0, x1 = (min(xs), max(xs)) if not names else (-0.3, len(names) - 0.7)
        y0, y1 = ty[0], ty[-1]
        px0, px1, py0, py1 = LEFT + 46, W - RIGHT - 6, self.y - h + 34, self.y - 24
        fx = lambda v: px0 + (v - x0) / (x1 - x0) * (px1 - px0)  # noqa: E731
        fy = lambda v: py0 + (v - y0) / (y1 - y0) * (py1 - py0)  # noqa: E731
        self.text(LEFT, self.y - 12, yl, 8, color=GREY)
        if len(series) > 1:
            lx = px1
            for i in range(len(series) - 1, -1, -1):
                lx -= width(_clean(series[i][0]), 8)
                self.text(lx, self.y - 12, series[i][0], 8)
                self.line(lx - 17, self.y - 9.5, lx - 4, self.y - 9.5, SERIES[i % 4], 1.6, "4 2" if i % 2 else "")
                lx -= 30
        for v in ty:
            self.line(px0, fy(v), px1, fy(v))
            self.text(px0 - 5, fy(v) - 2.8, _tick(v, ty[1] - ty[0]), 7.5, color=GREY, align="r")
        for i, v in enumerate(tx):
            if x0 <= v <= x1 + 1e-9:
                self.line(fx(v), py0, fx(v), py0 - 3, GREY)
                self.text(fx(v), py0 - 12, names[i] if names else _tick(v, tx[1] - tx[0]), 7.5, color=GREY, align="c")
        self.line(px0, py0, px1, py0, GREY, 0.7)
        self.text((px0 + px1) / 2, py0 - 25, xl, 8, color=GREY, align="c")
        for i, (_, q) in enumerate(series):
            q = q[:: max(1, len(q) // 500)] + ([q[-1]] if len(q) > 500 else [])
            path = " ".join(f"{fx(a):.2f} {fy(b):.2f} {'l' if k else 'm'}" for k, (a, b) in enumerate(q))
            self.put(f"q {SERIES[i % 4]} RG 1.3 w 1 j 1 J {'[4 2] 0 d' if i % 2 else ''} {path} S Q")
            if points:
                for a, b in q:
                    self.put(f"q {SERIES[i % 4]} rg {fx(a) - 2:.2f} {fy(b) - 2:.2f} 4 4 re f Q")
        self.y -= h
        self.caption("Figure", caption)
        self.y -= 8

    def bytes(self, author: str = "") -> bytes:
        n = len(self.pages)
        objs: list[bytes] = [b"", b"", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"]
        kids = []
        for i, cmds in enumerate(self.pages):
            self_page = self.pages[i]
            self.pages.append([])  # the running head is drawn through the same calls, on a page of its own that is then folded in
            self.text(LEFT, H - 40, "DAS LABS", 8.5, True)
            self.text(LEFT + 50, H - 40, self.lab, 8.5, color=GREY)
            if i:
                self.text(W - RIGHT, H - 40, self.title[:80], 8.5, color=GREY, align="r")
            self.line(LEFT, H - 48, W - RIGHT, H - 48)
            self.line(LEFT, 46, W - RIGHT, 46)
            self.text(LEFT, 34, self.footer, 7.5, color=GREY)
            self.text(W - RIGHT, 34, f"{i + 1} of {n}", 7.5, color=GREY, align="r")
            data = zlib.compress("\n".join(self.pages.pop() + self_page).encode("cp1252"))
            objs.append(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(data) + data + b"\nendstream")
            objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents {len(objs)} 0 R >>".encode())
            kids.append(len(objs))
        first = len(objs) + 2
        marks = [(f"{i + 1}  {s}", p) for i, (s, p) in enumerate(self.sections)]
        objs.append(f"<< /Type /Outlines /First {first} 0 R /Last {first + len(marks) - 1} 0 R /Count {len(marks)} >>".encode())
        lit = lambda s: "(" + _clean(s).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ")"  # noqa: E731
        for i, (s, p) in enumerate(marks):
            nav = (f"/Prev {first + i - 1} 0 R " if i else "") + (f"/Next {first + i + 1} 0 R " if i < len(marks) - 1 else "")
            objs.append(f"<< /Title {lit(s)} /Parent {first - 1} 0 R {nav}/Dest [{kids[p]} 0 R /Fit] >>".encode("cp1252"))
        objs.append((f"<< /Title {lit(self.title)} /Creator (DAS LABS {self.lab}) /CreationDate (D:{datetime.now(UTC):%Y%m%d%H%M%S}Z)" + (f" /Author {lit(author)}" if author else "") + " >>").encode("cp1252"))
        objs[0] = f"<< /Type /Catalog /Pages 2 0 R /Outlines {first - 1} 0 R /PageMode /UseOutlines /Lang (en-GB) /ViewerPreferences << /DisplayDocTitle true >> >>".encode()
        objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {n} >>".encode()
        out, at = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n"), []
        for i, o in enumerate(objs, 1):
            at.append(len(out))
            out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
        x = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % a for a in at)
        out += b"trailer\n<< /Size %d /Root 1 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, len(objs), x)
        return bytes(out)


# ------------------------------------------------------------------ what each laboratory reports
# id, label, path into the result, factor to the printed unit, unit, kind. The ids and kinds are those of ds/provenance.js (tests/test_study_report.py compares them).
Q = tuple[str, str, str, float, str, str]
QUANTITIES: dict[str, list[Q]] = {
    "propulsion": [
        ("thrust", "Net thrust", "thrust_N", 1e-3, "kN", "Calculated"), ("tsfc", "Thrust-specific fuel consumption", "TSFC_kg_per_kN_hr", 1, "kg/(kN h)", "Derived"), ("st", "Specific thrust", "specific_thrust_N_per_kg_s", 1, "N s/kg", "Derived"),
        ("far", "Fuel-air ratio", "fuel_air_ratio", 1, "", "Calculated"), ("wf", "Fuel flow", "fuel_flow_kg_s", 1, "kg/s", "Derived"), ("v9", "Exit velocity", "exit_velocity_m_s", 1, "m/s", "Calculated"), ("eth", "Thermal efficiency", "thermal_efficiency_estimate", 100, "%", "Derived"),
        ("ep", "Propulsive efficiency", "propulsive_efficiency_estimate", 100, "%", "Derived"), ("eo", "Overall efficiency", "overall_efficiency_estimate", 100, "%", "Derived"), ("psh", "Shaft power", "shaft_power_kW", 1, "kW", "Calculated")],
    "piston": [
        ("p", "Brake power", "brake_power_W", 1e-3, "kW", "Calculated"), ("t", "Brake torque", "brake_torque_Nm", 1, "N m", "Derived"), ("bmep", "Brake mean effective pressure", "bmep_Pa", 1e-5, "bar", "Derived"), ("bsfc", "Brake specific fuel consumption", "bsfc_g_per_kWh", 1, "g/kWh", "Derived"),
        ("bte", "Brake thermal efficiency", "brake_thermal_efficiency", 100, "%", "Derived"), ("ite", "Indicated thermal efficiency", "thermal_efficiency", 100, "%", "Derived"), ("me", "Mechanical efficiency", "mechanical_efficiency", 100, "%", "Derived"),
        ("pp", "Peak cylinder pressure", "peak_pressure_Pa", 1e-5, "bar", "Calculated"), ("tp", "Peak mean gas temperature", "peak_temperature_K", 1, "K", "Calculated"), ("tex", "Exhaust temperature", "exhaust_temperature_K", 1, "K", "Calculated")],
    "liquid": [
        ("liquid.here", "Specific impulse at this altitude", "isp_here_s", 1, "s", "Derived"), ("liquid.vac", "Specific impulse, vacuum", "isp_vacuum_s", 1, "s", "Calculated"), ("liquid.sl", "Specific impulse, sea level", "isp_sea_level_s", 1, "s", "Calculated"),
        ("liquid.f", "Thrust at this altitude", "thrust_here_N", 1e-3, "kN", "Derived"), ("liquid.fv", "Thrust, vacuum", "thrust_vacuum_N", 1e-3, "kN", "Derived"), ("liquid.m", "Propellant flow", "mass_flow_kg_s", 1, "kg/s", "Derived"),
        ("liquid.tc", "Chamber temperature", "chamber.chamber_temperature_K", 1, "K", "Interpolated"), ("liquid.cs", "Characteristic velocity", "chamber.cstar_m_s", 1, "m/s", "Calculated"), ("liquid.me", "Exit Mach number", "chamber.exit_mach", 1, "", "Calculated"), ("liquid.pe", "Exit pressure", "chamber.exit_pressure_Pa", 1e-3, "kPa", "Calculated")],
    "electric": [("electric.f", "Thrust", "thrust_N", 1e3, "mN", "Calculated"), ("electric.isp", "Specific impulse", "isp_s", 1, "s", "Derived"), ("electric.p", "Input power", "power_W", 1e-3, "kW", "Derived"), ("electric.eta", "Efficiency", "efficiency", 100, "%", "Derived"), ("electric.dv", "Velocity change", "delta_v_m_s", 1e-3, "km/s", "Derived")],
}
for _f in ("solid", "hybrid"):
    QUANTITIES[_f] = [(f"{_f}.i", "Total impulse", "total_impulse_Ns", 1, "N s", "Derived"), (f"{_f}.tb", "Burn time", "burn_time_s", 1, "s", "Calculated"), (f"{_f}.fa", "Average thrust", "average_thrust_N", 1e-3, "kN", "Derived"), (f"{_f}.fp", "Peak thrust", "peak_thrust_N", 1e-3, "kN", "Calculated"), (f"{_f}.pp", "Peak pressure", "peak_pressure_Pa", 1e-6, "MPa", "Calculated"), (f"{_f}.isp", "Delivered specific impulse", "isp_s", 1, "s", "Derived")]

BASIS = {
    "propulsion": ("One-dimensional energy and pressure balance from station to station, steady flow, with component efficiencies as inputs.", ["The efficiencies and pressure losses of the components are inputs, usually typical values, not measurements of this engine", "No blade rows, no swirl and no radial variation", "At Level 0 the gas properties are constant in each part of the engine"], []),
    "piston": ("First-law balance of the closed cylinder marched in crank angle, with Wiebe heat release, Woschni wall heat loss and Chen-Flynn friction.", ["Unless valve timing and sizes are given the cylinder fills completely at every speed, so torque reads high and nearly flat", "The gas in the cylinder is one or two uniform zones", "Burn duration and start are inputs, not predictions"], ["woschni1967", "chenflynn1965"]),
    "liquid": ("Tabulated chemical equilibrium in the chamber, one-dimensional shifting expansion, and a power balance of the engine cycle.", ["The characteristic velocity efficiency is a typical value for the propellant pair: 1 % on it is 1 % on the answer", "The gas stays in chemical equilibrium through the nozzle; freezing it lowers the answer by 4 to 6 %", "The nozzle flow stays attached; a separated nozzle is outside the model"], ["rp1311"]),
    "solid": ("Mass balance of the chamber with a burning-rate law, over the geometry of the grain as it burns back.", ["Burning-rate coefficients are published or typical values for the propellant", "The gas has one temperature and constant properties"], []),
    "hybrid": ("A regression-rate law for the fuel port with the oxidiser flow that is set.", ["Regression coefficients are published values from other motors", "The port stays round and burns evenly"], []),
    "electric": ("Ion acceleration through the voltage that is set, with efficiencies as inputs.", ["Mass utilisation, divergence and power efficiencies are typical values"], ["goebel"]),
}
_UNITS = [("_kg_per_kN_hr", "kg/(kN h)"), ("_J_per_kg_K", "J/(kg K)"), ("_J_per_kg", "J/kg"), ("_J_kg", "J/kg"), ("_kg_s", "kg/s"), ("_m_s", "m/s"), ("_m2", "m2"), ("_m3", "m3"), ("_deg", "deg"), ("_kPa", "kPa"), ("_Pa", "Pa"), ("_kN", "kN"), ("_kW", "kW"), ("_kg", "kg"), ("_K", "K"), ("_N", "N"), ("_V", "V"), ("_A", "A"), ("_W", "W"), ("_s", "s"), ("_m", "m")]


def split_unit(key: str) -> tuple[str, str]:
    """A field name as words and a unit: turbine_inlet_temperature_K gives (turbine inlet temperature, K)."""

    for end, unit in _UNITS:
        if key != "wiebe_m" and key.endswith(end) and len(key) > len(end):
            return key[: -len(end)].replace("_", " "), unit
    if key in ("outer_diameter", "core_diameter", "length", "star_outer", "star_inner"):  # a grain segment, whose fields carry no unit
        return key.replace("_", " "), "m"
    return ("engine speed", "rev/min") if key == "rpm" else (key.replace("_", " "), "")


def _at(d: Any, path: str) -> Any:
    for k in path.split("."):
        d = d.get(k) if isinstance(d, dict) else getattr(d, k, None)
    return d if isinstance(d, (int, float)) and not isinstance(d, bool) and math.isfinite(d) else None


def quantities(family: str, result: dict[str, Any]) -> list[tuple[Q, float]]:
    return [(q, v * q[3]) for q in QUANTITIES[family] if (v := _at(result, q[2])) is not None]


def _pct(v: float) -> str:
    return f"{'+' if v > 0 else ''}{v:.2f} %"


def build(lab: str, family: str, engine: str, inputs: dict[str, Any], defaults: dict[str, Any], route: str, result: dict[str, Any], study: dict[str, Any], version: str) -> bytes:
    """lab: propulsion, piston or thrust. family: a key of QUANTITIES. study: what the reader recorded, already checked."""

    name = {"propulsion": "PropulsionLab", "piston": "PistonLab", "thrust": "ThrustLab"}[lab]
    now = datetime.now(UTC)
    status = result.get("model_status") or {}
    title = study.get("title") or f"{engine}: engineering report"
    d = Doc(title, name + (", in development" if lab == "thrust" else ""), f"Solver {version}. Made {now:%d %B %Y, %H:%M} UTC at daslabs.uk. A preliminary analysis, not certified design data.")
    basis, assumed, used = BASIS[family]
    qs = quantities(family, result)
    refs: list[str] = list(used)

    for ln in _wrap(title, 20, W - LEFT - RIGHT, True):
        d.y -= 25
        d.text(LEFT, d.y, ln, 20, True)
    d.y -= 8
    if study.get("author"):
        d.p(study["author"], 10.5, gap=2)
    d.p(f"{engine}. {status.get('fidelity_label', '')}.", 10.5, GREY, 8)

    d.h("Summary")
    d.p(f"{status.get('model', basis).capitalize()}. The headline results are below; every value is in SI units and is calculated by the solver from the inputs in this report, not measured.")
    if status.get("valid") is False:
        d.p(f"Outside what the model covers: {status.get('invalid_reason')} The affected results should not be relied on.", color="0.62 0.16 0.10")
    d.table("Headline results", ["Quantity", "Value", "Unit"], [[q[1], sig(v), q[4]] for q, v in qs[:4]], [5, 2, 2], {1})
    if study.get("question"):
        d.h("Question")
        d.p(study["question"])

    d.h("Model and assumptions")
    d.p(basis)
    d.bullets(assumed)
    if study.get("assumptions"):
        d.p("Assumptions stated by the author of this study:", gap=2)
        d.p(study["assumptions"], indent=14)

    d.h("Inputs")
    rows = []

    def flat(o: dict[str, Any], base: dict[str, Any], pre: str = "") -> None:
        for k, v in o.items():
            if k == "include_trace" or v is None:
                continue
            b = base.get(k) if isinstance(base, dict) else None
            if isinstance(v, dict):
                flat(v, b or {}, f"{pre}{k.replace('_', ' ')}: ")
            elif isinstance(v, list):
                for i, x in enumerate(v):
                    flat(x, {}, f"{pre}{k.replace('_', ' ')} {i + 1}: ") if isinstance(x, dict) else rows.append([f"{pre}{k.replace('_', ' ')} {i + 1}", sig(x), "", "set"])
            else:
                lab_, unit = split_unit(k)
                rows.append([pre + lab_, sig(v), unit, "default" if k in base and base[k] == v else "set"])

    flat(inputs, defaults)
    d.table("Every input of the solution. A default is the solver's own typical value", ["Input", "Value", "Unit", "From"], rows, [6, 3, 1.6, 1.4], {1})

    d.h("Results")
    d.table("Results at the operating point", ["Quantity", "Value", "Unit", "Kind of number"], [[q[1], sig(v), q[4], q[5]] for q, v in qs], [5, 2, 1.6, 2], {1})
    d.p("Calculated: the solver works it out by solving the model. Derived: arithmetic on calculated numbers. Interpolated: read between two calculated points of a table.", 8.5, GREY)
    st = result.get("station_table") or {}
    st = [s if isinstance(s, dict) else s.model_dump() for s in (st.values() if isinstance(st, dict) else st)]
    if st:
        d.table("State of the gas at each station. A dash means the model does not calculate it there", ["Station", "Name", "Total temperature, K", "Total pressure, kPa", "Static temperature, K", "Static pressure, kPa", "Mach", "Velocity, m/s"],
                [[str(s["station"]), s["name"], *[("\u2013" if s.get(k) is None else sig(s[k] * f, 4)) for k, f in (("stagnation_temperature_K", 1), ("stagnation_pressure_Pa", 1e-3), ("static_temperature_K", 1), ("static_pressure_Pa", 1e-3), ("mach", 1), ("velocity_m_s", 1))]] for s in st],
                [1.1, 3.4, 1.8, 1.7, 1.7, 1.7, 1, 1.4], {2, 3, 4, 5, 6, 7}, 8)
        core = [s for s in st if s["station"] not in (13, 19)]
        nm = [str(s["station"]) for s in core]
        d.chart("Total temperature through the core. The solver gives the points; the lines between them only join them", "Station", "Total temperature, K", [("Total temperature", [(i, s.get("stagnation_temperature_K")) for i, s in enumerate(core)])], True, nm)
        d.chart("Total pressure through the core, points as in the figure before", "Station", "Total pressure, kPa", [("Total pressure", [(i, s["stagnation_pressure_Pa"] / 1e3) for i, s in enumerate(core) if s.get("stagnation_pressure_Pa")])], True, nm)
    if tr := result.get("trace"):
        d.chart("Cylinder pressure over the closed cycle", "Crank angle from top dead centre, deg", "Pressure, bar", [("Pressure", [(t["theta_deg"], t["pressure_Pa"] / 1e5) for t in tr])])
        d.chart("Pressure against volume over the closed cycle", "Cylinder volume, cm3", "Pressure, bar", [("Pressure", [(t["volume_m3"] * 1e6, t["pressure_Pa"] / 1e5) for t in tr])])
        d.chart("Mean gas temperature over the closed cycle", "Crank angle from top dead centre, deg", "Temperature, K", [("Mean gas", [(t["theta_deg"], t["temperature_K"]) for t in tr])])
    if c := result.get("altitude_curve"):
        d.chart("Specific impulse of this nozzle from sea level to vacuum", "Altitude, km", "Specific impulse, s", [("Specific impulse", [(p["altitude_m"] / 1e3, p["isp_s"]) for p in c])])
    if c := result.get("curve"):
        d.chart("Thrust over the burn", "Time, s", "Thrust, kN", [("Thrust", [(p["time_s"], p["thrust_N"] / 1e3) for p in c])])
        d.chart("Chamber pressure over the burn", "Time, s", "Chamber pressure, MPa", [("Pressure", [(p["time_s"], p["chamber_pressure_Pa"] / 1e6) for p in c])])
    if family == "electric" and (c := result.get("sweep")):
        d.chart("Thrust against voltage", "Voltage, V", "Thrust, mN", [("Thrust", [(p["voltage_V"], p["thrust_N"] * 1e3) for p in c])])

    warn = [w if isinstance(w, str) else w.get("message", "") for w in [*(result.get("warnings") or []), *(result.get("operating_warnings") or [])]]
    if warn:
        d.h("Warnings from the solver")
        d.bullets(warn)

    runs = study.get("runs") or []
    if len(runs) > 1:
        d.h("Comparison of the recorded runs")
        b = next((r for r in runs if r["id"] == study.get("base")), runs[0])
        rest = [r for r in runs if r is not b]
        d.p(f"These runs were recorded in the laboratory by the author, with the solver version shown. Percentages are changes from {b['name']}." + (" The runs were not all made with one solver version and fidelity, so part of the difference is the model." if len({(r["solver"], r["fidelity"]) for r in runs}) > 1 else ""))
        for i in range(0, len(rest), 3):
            part = rest[i : i + 3]
            rows = []
            for q in b["results"]:
                row = [f"{q['label']}{', ' + q['unit'] if q['unit'] else ''}", sig(q["value"])]
                for r in part:
                    v = next((x["value"] for x in r["results"] if x["id"] == q["id"]), None)
                    row.append("\u2013" if v is None else sig(v) + (f"\n{_pct(100 * (v / q['value'] - 1))}" if abs(q["value"]) > 1e-12 else ""))
                rows.append(row)
            d.table("Recorded runs side by side", ["Quantity", b["name"], *[r["name"] for r in part]], rows, [3.4, 1.8, *[1.8] * len(part)], set(range(1, 2 + len(part))))
        ch = [[r["name"], c[0], c[1], c[2]] for r in rest for c in r.get("changed", [])]
        d.table(f"Inputs that differ from {b['name']}", ["Run", "Input", b["name"], "Run's value"], ch, [2, 3, 2, 2], {2, 3})
        d.table("When and how each run was made", ["Run", "Engine", "Solver", "Fidelity", "Note"], [[r["name"], r["engine"], r["solver"], r["fidelity"], r["notes"] or "\u2013"] for r in runs], [2, 2.4, 1, 3, 3])

    values = study.get("references") or []
    if values:
        d.h("Comparison with reference values")
        d.p("The error is signed: calculated minus reference, divided by the reference. The reference values, their sources and what kind of value each one is were entered by the author. Nothing was adjusted to improve the agreement.")
        rows = []
        for f in values:
            cur = next((v for q, v in qs if q[0] == f["quantity"]), None)
            cases = [(r["name"], next((x["value"] for x in r["results"] if x["id"] == f["quantity"]), None)) for r in runs] or [("This solution", cur)]
            for run_name, v in cases:
                if v is not None:
                    rows.append([f"{f['label']}{', ' + f['unit'] if f['unit'] else ''}", sig(f["value"]) + (f" ± {sig(f['plus'])}" if f.get("plus") else ""), f["kind"], run_name, sig(v), _pct(100 * (v / f["value"] - 1)) if abs(f["value"]) > 1e-12 else "\u2013"])
        d.table("Calculated against reference", ["Quantity", "Reference", "Kind", "Run", "Calculated", "Error"], rows, [3, 1.8, 1.8, 1.8, 1.6, 1.4], {1, 4, 5})
        d.bullets([f"{f['label']}, {sig(f['value'])} {f['unit']}: {f['source']}{'. ' + f['condition'] if f['condition'] else ''}" for f in values])

    # only comparisons made with this kind of engine: a liquid rocket says nothing about a solid motor
    ours = {"turbofan": "jet-tsfc", "liquid": "rocket-isp"}.get(family, "piston" if lab == "piston" else "-")
    records = benchmarks.saved()["records"]
    known = [r for r in records if r["lab"] == lab and r["id"].startswith(ours) and (r.get("statistics") or {}).get("evaluated") and r["kind"] in ("experimental", "published")]
    single = [c for r in records if r["id"] == "rocket-other" for c in r["cases"] if c["id"].startswith({"solid": ("rsrm",), "electric": ("spt100", "pps5000")}.get(family, ("-",)))]
    if single:
        d.h("How this model has been checked")
        d.p("Against published figures for named engines, which the model was not fitted to. The sources of these figures have not been confirmed, and the quantities differ, so no average is given. Figures that helped choose the inputs, such as the RSRM burn time and those of NSTAR, are left out: agreeing with them proves nothing.")
        d.table("Calculated against published", ["Case", "Published", "Calculated", "Unit", "Difference"], [[c["name"], sig(c["reference"]), sig(c["predicted"]), c["unit"], _pct(c["percent"])] for c in single], [6, 2, 2, 1, 1.5], {1, 2, 4})
    elif not known:
        d.h("How this model has been checked")
        d.p(f"The {family} model has not been compared with a measured engine. Its results show trends, and their error is not known.")
    if known:
        d.h("How this laboratory has been checked")
        d.p("These comparisons were made once, with one fixed set of assumptions, and are not about this engine. They show how far the model has been from other people's numbers, at the conditions named.")
        d.table("Comparisons on record. MSPE is the mean signed percentage error, MAPE the mean absolute one", ["Comparison", "Cases", "MSPE", "MAPE", "Largest"], [[f"{r['title']}. {r.get('conditions', '')}", str(r["statistics"]["evaluated"]), _pct(r["statistics"]["mspe"]), f"{r['statistics']['mape']:.2f} %", f"{r['statistics']['maxape']:.2f} %"] for r in known], [6, 1, 1.4, 1.4, 1.4], {1, 2, 3, 4})
        for r in known:
            refs += [x["id"] if isinstance(x, dict) else x for x in r.get("references", [])]

    d.h("Limits")
    d.bullets(["No uncertainty is quoted for this operating point. The comparisons on record are at other conditions, and no interval can honestly be moved from there to here", "The inputs are not measurements of this engine unless the author says so above", "Nothing here is computational fluid dynamics or structural analysis, and it must not be used for certification or safety decisions", *(["ThrustLab is in development"] if lab == "thrust" else [])])
    for k, head in (("notes", "Notes"), ("conclusions", "Conclusions")):
        if study.get(k):
            d.h(head)
            d.p(study[k])

    d.h("How to repeat this")
    d.p(f"Send the inputs below to {route} at https://daslabs.uk, or to a copy of the code run locally, with solver version {version}. A later version may give another answer; the changelog says what changed.")
    d.p(json.dumps({k: v for k, v in inputs.items() if v is not None and k != "include_trace"}, ensure_ascii=False).replace(",", ", "), 8, GREY)

    by_id = {r["id"]: r for r in benchmarks.references()["references"]}
    cited = [by_id[i] for i in dict.fromkeys(refs) if i in by_id]
    if cited:
        d.h("References")
        state = {"read": "", "record": " (bibliographic record confirmed; the text was not read)"}
        d.bullets([f"{r.get('authors') + '. ' if r.get('authors') else ''}{r['title']}{', ' + str(r['year']) if r.get('year') else ''}.{' ' + r['publisher'] + '.' if r.get('publisher') else ''}{' https://doi.org/' + r['doi'] if r.get('doi') else ' ' + r['url'] if r.get('url') else ''}{state.get(r['status'], ' (not checked)')}" for r in cited])
    return d.bytes(study.get("author", ""))
