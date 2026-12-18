"""ThrustLab numerical verification: table interpolation, pressure-ratio grid and the frozen/shifting chemistry bracket.

These check that the code solves its own equations accurately. They say nothing about how close the equations are to
real engines; that is tests/test_rocket_liquid.py (validation), whose agreement must be read against the chemistry
bracket measured here.
"""

import math
import sys
from pathlib import Path

import numpy as np
import pytest

from app.engine_core.rocket import liquid as L
from app.engine_core.rocket import thermo as T
from app.engine_core.rocket.gallery import ENGINES

try:
    import cantera  # noqa: F401
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    import build_rocket_tables as B
except ImportError:
    B = None
needs_ct = pytest.mark.skipif(B is None, reason="Cantera not installed")


def _ideal(e: T.Expansion, eps: float) -> tuple[float, float]:
    """Ideal c* and vacuum Isp (no efficiencies) from an expansion, by the same steps liquid_performance uses."""
    xt, Gt = L._throat(e)
    xs, ys = L._supersonic(e, xt, Gt)
    xe = float(np.interp(math.log(eps), ys, xs))
    _, _, dhe = L._at(e, xe)
    ue = math.sqrt(2 * dhe)
    pe = math.exp(xe) * e.pc_Pa
    cstar = e.pc_Pa / Gt
    cf = (ue + pe / (L._density(e, xe) * ue)) * Gt / e.pc_Pa
    return cstar, cstar * cf / L.G0


def _direct(pair, of, pc, pr):
    o, f, _ = B.PAIRS[pair]
    saved = B.PR
    B.PR = list(pr)
    try:
        c = B.chamber_and_expansion(B.gas(), B.REACTANTS[o], B.REACTANTS[f], of, pc)
    finally:
        B.PR = saved
    ex = np.array(c["exp"], float)
    return T.Expansion(pc, c["chamber"]["T"], c["chamber"]["M"], c["chamber"]["gamma"], np.array(pr, float),
                       ex[:, 0], ex[:, 1], ex[:, 2])


FINE_PR = sorted(set(list(np.geomspace(1e-5, 1.0, 140)) + [0.5 + 0.005 * i for i in range(30)] + [1.0]), reverse=True)


@needs_ct
@pytest.mark.parametrize("eng", ENGINES, ids=[e["id"] for e in ENGINES])
def test_table_interpolation_error_is_small(eng):
    """Interpolated table against a direct Cantera solve at the engine's own (off-grid) O/F and Pc. Measured <= 0.10 %."""
    args = (eng["propellants"], eng["mixture_ratio"], eng["chamber_pressure_Pa"])
    t = _ideal(T.expansion(*args), eng["area_ratio"])
    d = _ideal(_direct(*args, B.PR), eng["area_ratio"])
    assert t[0] == pytest.approx(d[0], rel=2e-3)
    assert t[1] == pytest.approx(d[1], rel=2e-3)


@needs_ct
@pytest.mark.parametrize("eng", ENGINES, ids=[e["id"] for e in ENGINES])
def test_pressure_ratio_grid_error_is_small(eng):
    """The 28-point expansion grid against a 170-point one. Measured <= 0.08 % on Isp."""
    args = (eng["propellants"], eng["mixture_ratio"], eng["chamber_pressure_Pa"])
    coarse = _ideal(_direct(*args, B.PR), eng["area_ratio"])
    fine = _ideal(_direct(*args, FINE_PR), eng["area_ratio"])
    assert coarse[1] == pytest.approx(fine[1], rel=2e-3)


@pytest.mark.parametrize("eng", ENGINES, ids=[e["id"] for e in ENGINES])
def test_frozen_limit_is_below_shifting(eng):
    r = L.liquid_performance(eng["propellants"], eng["mixture_ratio"], eng["chamber_pressure_Pa"], eng["area_ratio"],
                             thrust_N=eng["thrust_N"], thrust_at=eng["thrust_at"])
    assert r["isp_vacuum_frozen_s"] < r["isp_vacuum_s"]
    # the bracket is several percent wide for every engine in the gallery (measured 3.8 to 6.1 % ideal)
    assert 0.02 < 1 - r["isp_vacuum_frozen_s"] / r["isp_vacuum_s"] < 0.08


def test_frozen_throat_matches_ideal_gas_relation():
    """Frozen composition is an ideal gas of fixed molar mass; its throat pressure ratio must be close to
    (2/(g+1))^(g/(g-1)) with the chamber's frozen gamma (gamma drifts slightly as T falls, hence 2 %)."""
    for pair, of, pc in [("LOX/LH2", 6.0, 20e6), ("LOX/RP1", 2.6, 10e6), ("LOX/LCH4", 3.4, 10e6)]:
        e = T.expansion(pair, of, pc, frozen=True)
        assert np.allclose(e.M, e.M_chamber)
        xt, _ = L._throat(e)
        g = e.gamma_chamber
        assert math.exp(xt) == pytest.approx((2 / (g + 1)) ** (g / (g - 1)), rel=0.02)


# --- out-of-range handling: reported, never passed off as a normal result ----------------------------------------

def test_hybrid_outside_chemistry_tables_is_marked_invalid():
    from app.engine_core.rocket.hybrid import hybrid_motor

    r = hybrid_motor("N2O/HTPB", ox_mass_flow_kg_s=1.2, ox_mass_kg=8, port_diameter_m=0.06, grain_outer_diameter_m=0.08,
                     grain_length_m=0.1, throat_diameter_m=0.026, area_ratio=5)
    assert r["valid"] is False and "chemistry tables" in r["invalid_reason"]


def test_gallery_hybrids_stay_inside_the_tables():
    from app.engine_core.rocket.gallery import HYBRID_MOTORS
    from app.engine_core.rocket.hybrid import hybrid_motor

    for h in HYBRID_MOTORS:
        k = {x: h[x] for x in h if x not in ("id", "name", "vehicle", "propellants", "altitude_m")}
        assert hybrid_motor(h["propellants"], **k)["valid"] is True, h["id"]


def test_solid_separation_is_warned():
    from app.schemas_rocket import ThrustSolidInput, run_solid

    seg = dict(kind="bates", outer_diameter=0.0485, length=0.072, core_diameter=0.018)
    big = run_solid(ThrustSolidInput(propellant="APCP", segments=[seg] * 3, throat_diameter_m=0.0105, area_ratio=60.0))
    assert any("Summerfield" in w for w in big.warnings)
    ok = run_solid(ThrustSolidInput(propellant="APCP", segments=[seg] * 3, throat_diameter_m=0.0105, area_ratio=6.0))
    assert not any("Summerfield" in w for w in ok.warnings)


def test_fitted_figures_are_declared():
    """T5: a published figure the model was chosen to reproduce must be marked, so the UI can label it a fit."""
    from app.engine_core.rocket.gallery import ELECTRIC_THRUSTERS, SOLID_MOTORS
    rsrm = next(m for m in SOLID_MOTORS if m["id"] == "rsrm")
    assert set(rsrm["fitted"]) == {"burn_time_s", "peak_pressure_Pa"}
    assert all(k in rsrm["published"] for k in rsrm["fitted"])
    ions = [t for t in ELECTRIC_THRUSTERS if t["kind"] == "ion"]
    assert ions and all(t.get("partly_fitted") for t in ions)
