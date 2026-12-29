"""Build the combustor emissions table with Cantera (run locally; the hosted site only reads the result).

    .venv/Scripts/python scripts/build_emissions_table.py

Solves the two-zone reactor network of `app/engine_core/emissions.py`, at its default settings and fuel, over
combustor-inlet temperature, pressure and fuel-air ratio. The hosted site has no Cantera; reading this table gives it
the same answer as a machine that has. The last fuel-air ratio is just past the primary zone's own: from there the network
adds no dilution air, its composition is fixed, and richer mixtures follow from that column exactly.

Writes app/engine_core/data/emissions_table.json.gz.
"""

from __future__ import annotations

import gzip
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.engine_core import emissions as em  # noqa: E402

T3_K = [200.0 + 50.0 * i for i in range(21)]
P_ATM = [round(0.1 * (800.0 ** (i / 15)), 6) for i in range(16)]
FAR_SHARE = [0.04, 0.055, 0.07, 0.085, 0.1, 0.115, 0.13, 0.145, 0.16, 0.18, 0.2, 0.23, 0.26, 0.3, 0.36, 0.44, 0.53, 0.62,
             0.72, 0.82, 0.91, 0.96, 0.9999, 1.0001]


def solve(args: tuple[float, float]) -> list[list[float]]:
    t3, p = args
    far_pz = em.PHI_PRIMARY_DEFAULT * em.far_stoichiometric("CH4")
    rows = []
    for share in FAR_SHARE:
        r = em.combustor_emissions(t3, p * em.ATM_PA, share * far_pz)
        if r.source != "reactor-network" or any("truncated" in n for n in r.notes):
            raise RuntimeError(f"no clean solve at {t3} K, {p} atm, {share}: {r.notes}")
        rows.append([round(math.log(v), 5) for v in (r.ei_nox_g_per_kg, r.ei_co_g_per_kg)]
                    + [round(r.ei_co2_g_per_kg, 2), round(r.ei_h2o_g_per_kg, 2), round(r.primary_zone_temperature_K, 2)])
    return rows


def main() -> None:
    import cantera as ct

    points = [(t, p) for t in T3_K for p in P_ATM]
    with ProcessPoolExecutor(max_workers=8) as pool:
        flat = list(pool.map(solve, points, chunksize=8))
    n = len(P_ATM)
    table = {
        "about": "Two-zone reactor network, GRI-Mech 3.0, methane, default settings. Built by scripts/build_emissions_table.py.",
        "cantera": ct.__version__, "fuel": "CH4", "phi_primary": em.PHI_PRIMARY_DEFAULT,
        "tau_primary_s": em.TAU_PRIMARY_S_DEFAULT, "tau_secondary_s": em.TAU_SECONDARY_S_DEFAULT,
        "n_dilution": em.N_DILUTION_DEFAULT, "far_stoichiometric": em.far_stoichiometric("CH4"),
        "T3_K": T3_K, "p_atm": P_ATM, "far_share_of_primary": FAR_SHARE,
        "columns": ["ln EINOx", "ln EICO", "EICO2", "EIH2O", "primary zone K"],
        "values": [flat[i * n:(i + 1) * n] for i in range(len(T3_K))],
    }
    em.TABLE.parent.mkdir(exist_ok=True)
    with open(em.TABLE, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as fh:
        fh.write(json.dumps(table, separators=(",", ":")).encode())
    print(em.TABLE, em.TABLE.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
