"""Write app/engine_core/thermo/data/nasa7_species.json from Cantera's bundled NASA data.

The runtime property library (app/engine_core/thermo/) must not need Cantera, which the hosted image does not
install. This script copies the NASA 7-coefficient polynomials for the species the Level 1 cycle uses out of
Cantera's `nasa_gas.yaml`, together with their provenance, into a small JSON file the app ships.

Source of the data: B.J. McBride, S. Gordon and M.A. Reno, "Coefficients for Calculating Thermodynamic and
Transport Properties of Individual Species", NASA TM-4513, October 1993, https://ntrs.nasa.gov/citations/19940013151,
as distributed in Cantera's `nasa_gas.yaml` (converted by ck2yaml from nasa_gas.dat). Each species keeps the
`note` field (data source and date, as given by McBride et al.).

Run: .venv/Scripts/python scripts/build_nasa7_species.py
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import cantera as ct

SPECIES = ["N2", "O2", "Ar", "CO2", "H2O", "Jet-A(g)"]
OUT = Path(__file__).resolve().parents[1] / "app" / "engine_core" / "thermo" / "data" / "nasa7_species.json"


def main() -> None:
    src = os.path.join(os.path.dirname(ct.__file__), "data", "nasa_gas.yaml")
    by_name = {s.name: s for s in ct.Species.list_from_file(src)}
    raw = {}
    import yaml  # PyYAML ships with Cantera's dependencies

    for entry in yaml.safe_load(open(src, encoding="utf-8"))["species"]:
        raw[entry["name"]] = entry
    species = {}
    for name in SPECIES:
        s, r = by_name[name], raw[name]
        species[name] = {
            "composition": dict(r["composition"]),
            "molar_mass_kg_per_kmol": s.molecular_weight,
            "temperature_ranges_K": r["thermo"]["temperature-ranges"],
            "coefficients": r["thermo"]["data"],   # NASA7: a1..a7 per range, low range first
            "note": r["thermo"].get("note", ""),
        }
    doc = {
        "description": "NASA 7-coefficient polynomials, cp/R = a1 + a2 T + a3 T^2 + a4 T^3 + a5 T^4, "
                       "h/RT = a1 + a2 T/2 + a3 T^2/3 + a4 T^3/4 + a5 T^4/5 + a6/T, "
                       "s0/R = a1 ln T + a2 T + a3 T^2/2 + a4 T^3/3 + a5 T^4/4 + a7 (reference pressure 1 bar).",
        "source": "McBride, Gordon and Reno, NASA TM-4513 (1993), https://ntrs.nasa.gov/citations/19940013151, "
                  "via Cantera nasa_gas.yaml",
        "cantera_version_used_to_extract": ct.__version__,
        "reference_pressure_Pa": 1.0e5,
        "species": species,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    print(f"wrote {OUT} ({len(species)} species)")


if __name__ == "__main__":
    main()
