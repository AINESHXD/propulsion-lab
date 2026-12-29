"""Compare the reactor network's carbon monoxide with certified engines. Nothing is fitted.

    .venv/Scripts/python scripts/study_co_emissions.py

Take-off: the 26 turbofans of the validation library, each at the combustor inlet its cycle solution gives with the
library's fixed assumptions. Idle: the databank gives no combustor-inlet state, so the network is solved over a range
that covers idling engines and its highest value is set against the measured ones. The last block does the same for the
P3-T3 formula the hosted site used for CO until 29 December 2026.

Writes the results beside the measurements in docs/platform/data/co_databank.json.
"""

from __future__ import annotations

import json
import math
import statistics as st
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.engine_core import validation as val  # noqa: E402
from app.engine_core.emissions import ATM_PA, network_from_table  # noqa: E402
from app.engine_core.turbofan import simulate_turbofan_cycle  # noqa: E402
from app.schemas import TurbofanInput  # noqa: E402

DATA = ROOT / "docs" / "platform" / "data" / "co_databank.json"


def old_formula(t3: float) -> float:
    return 8.0 + 60.0 * math.exp(-(t3 - 450.0) / 110.0)


def combustor_inlet(case: dict) -> tuple[float, float, float]:
    bpr, opr = float(case["bypass_ratio"]), float(case["overall_pressure_ratio"])
    fpr = val.fan_pressure_ratio_for(bpr)
    r = simulate_turbofan_cycle(TurbofanInput(**{
        **val.ASSUMPTIONS, **val.SEA_LEVEL_STATIC, "bypass_ratio": bpr, "fan_pressure_ratio": fpr,
        "turbine_inlet_temperature_K": val.turbine_inlet_temperature_for(opr), "core_compressor_pressure_ratio": opr / fpr,
    }))
    s = r["station_table"][3]
    return s["stagnation_temperature_K"], s["stagnation_pressure_Pa"], r["fuel_air_ratio"]


def study() -> dict:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    measured = {e["icao_uid"]: e for e in data["engines"]}
    rows = []
    for c in val.load_cases()["cases"]:
        t3, p3, far = combustor_inlet(c)
        n = network_from_table(t3, p3, far)
        assert n is not None
        rows.append({"icao_uid": c["icao_uid"], "name": c["name"], "T3_K": round(t3, 1), "p3_atm": round(p3 / ATM_PA, 2),
                     "far": round(far, 5), "measured": measured[c["icao_uid"]]["take_off"],
                     "network": round(n.ei_co_g_per_kg, 3), "old_formula": round(old_formula(t3), 2)})
    idle = [network_from_table(t, p * ATM_PA, f).ei_co_g_per_kg
            for t in range(400, 541, 10) for p in (2.5, 3, 4, 5, 6, 7) for f in (0.006, 0.008, 0.010, 0.012, 0.015)]
    m = [r["measured"] for r in rows]
    return {
        "take_off": {"engines": rows, "median_measured": round(st.median(m), 2),
                     "median_network": round(st.median(r["network"] for r in rows), 2),
                     "median_old_formula": round(st.median(r["old_formula"] for r in rows), 2)},
        "idle": {"network_over": "T3 400 to 540 K, 2.5 to 7 atm, fuel-air ratio 0.006 to 0.015",
                 "network_range": [round(min(idle), 2), round(max(idle), 2)],
                 "median_measured": round(st.median(e["idle"] for e in data["engines"]), 1),
                 "lowest_measured": min(e["idle"] for e in data["engines"]),
                 "old_formula_range": [round(old_formula(540), 1), round(old_formula(400), 1)]},
    }


if __name__ == "__main__":
    out = json.loads(DATA.read_text(encoding="utf-8"))
    out["comparison"] = study()
    DATA.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(out["comparison"]["idle"], indent=1))
    t = out["comparison"]["take_off"]
    print({k: v for k, v in t.items() if k != "engines"})
    for r in t["engines"]:
        print(r)
