"""Every comparison DAS LABS makes with something outside itself, and every check it makes on itself, as one list.

The validation page, its downloads and the home page all read from here. Solving the whole list takes about 20 seconds, so the
results are saved with the solver version (`python -m app.benchmarks`) and served from the file. tests/test_benchmarks.py
solves everything again and fails if a saved number is not the solver's own. A record says what kind of evidence it is, where
the reference came from, what was assumed, what came out and what it does not show. Kinds, in the usual vocabulary:

    code          does the program satisfy the equations it claims to solve (conservation, limits)
    numerical     is the answer independent of the step or grid
    analytical    does it reproduce a closed-form result
    experimental  how far is it from a measurement
    published     how far is it from a figure somebody published, whose own origin may not be known
    calibration   a figure the model was fitted to. Never counted as validation
    regression    do the solvers still return what they returned before
    uncertainty   how far the answer moves when an assumption moves
    missing       a comparison that cannot be made yet, and the data it needs
"""

from __future__ import annotations

import csv
import io
import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.engine_core import accuracy, validation

DATA = Path(__file__).resolve().parent / "data"
KINDS = {"code": "Code verification", "numerical": "Numerical solution verification", "analytical": "Analytical comparison",
         "experimental": "Comparison with measurements", "published": "Comparison with published figures",
         "calibration": "Calibration, not validation", "regression": "Regression testing", "uncertainty": "Sensitivity to assumptions", "missing": "Not yet possible"}
LABS = {"propulsion": "PropulsionLab", "piston": "PistonLab", "thrust": "ThrustLab"}
TSFC = 3.6e6  # kg/(N s) to kg/(kN h)


@lru_cache(maxsize=1)
def references() -> dict[str, Any]:
    return json.loads((DATA / "references.json").read_text(encoding="utf-8"))


def _record(id: str, lab: str, kind: str, title: str, *, cases: list[dict[str, Any]] | None = None, statistics: bool = True, **k: Any) -> dict[str, Any]:
    known = {r["id"] for r in references()["references"]}
    unknown = [r for r in k.get("references", []) if r not in known]
    if unknown:
        raise KeyError(f"{id}: unknown reference {unknown}")
    rec: dict[str, Any] = {"id": id, "lab": lab, "lab_name": LABS[lab], "kind": kind, "kind_name": KINDS[kind], "title": title, "cases": cases or [], **k}
    for c in rec["cases"]:
        if "predicted" in c and "percent" not in c:
            c["percent"] = accuracy.percentage_error(c["reference"], c["predicted"])
    if cases and statistics:
        rec["statistics"] = accuracy.agreement(cases)
    return rec


# --------------------------------------------------------------------------- PropulsionLab
def jet_tsfc(level: int) -> dict[str, Any]:
    about = {c["icao_uid"]: c for c in validation.load_cases()["cases"]}
    cases = [{**c, **{k: c[k] * TSFC for k in ("reference", "predicted") if k in c}, "manufacturer": about[c["id"]]["manufacturer"],
              "bypass_ratio": about[c["id"]]["bypass_ratio"], "overall_pressure_ratio": about[c["id"]]["overall_pressure_ratio"]} for c in validation.library(level)]
    return _record(
        f"jet-tsfc-l{level}", "propulsion", "experimental",
        f"Take-off fuel consumption of 26 turbofans, {('constant', 'variable')[level]} gas properties",
        quantity="Thrust-specific fuel consumption", unit="kg/(kN h)", model=f"Turbofan cycle, Level {level}", cases=cases, references=["icao-edb", "sun2020"],
        reference_kind="Measured: fuel flow and rated thrust from each engine's certification test",
        conditions="Sea level, static, take-off rating",
        assumptions=["One set of component efficiencies for every engine", "Turbine inlet temperature 1000 K + 16 K per unit of pressure ratio",
                     "Fan pressure ratio from the published bypass ratio", "Fuel heating value 43.0 MJ/kg"],
        shows="How closely the whole cycle, with typical component values, follows measured fuel consumption and its trend.",
        does_not_show="Thrust (it needs the air mass flow, which is not published), any temperature or pressure inside an engine, or cruise performance.")


def conservation() -> dict[str, Any]:
    from app.validation import run_conservation_suite

    rows = []
    for r in run_conservation_suite():
        for label, v in (("spool power", r.spool_power_residual_pct), ("combustor energy", r.combustor_energy_residual_pct), ("thrust from the exit state", r.thrust_reconstruction_residual_pct)):
            rows.append({"id": f"{r.name}: {label}", "name": f"{r.name}: {label}", "reference": 0.0, "predicted": v, "percent": None, "passed": v <= r.tolerance_pct})
    return _record("jet-conservation", "propulsion", "code", "Turbojet: conservation of power, energy and momentum", cases=rows, statistics=False,
                   quantity="Residual", unit="%", model="Turbojet cycle, Level 0", criterion="Each residual below 0.000001 %",
                   passed=all(r["passed"] for r in rows), references=[], reference_kind="The balance itself, rebuilt from the station table",
                   shows="The station-by-station solution adds up.", does_not_show="That the equations describe a real engine.")


# --------------------------------------------------------------------------- PistonLab
@lru_cache(maxsize=1)
def gx160_data() -> dict[str, Any]:
    d = json.loads((DATA / "piston_fei_gx160.json").read_text(encoding="utf-8"))
    d["rows"] = [dict(zip(d["columns"], p)) for p in d["points"]]
    return d


def _piston(**body: Any) -> Any:
    from app.schemas_piston import PistonSimulateInput, run_piston_simulation

    return run_piston_simulation(PistonSimulateInput(**{"include_trace": False, **body}))


def _best_timing(body: dict[str, Any]) -> Any:
    """The burn start with the greatest brake torque, by golden section: what the experiment did with its ignition."""

    lo, hi, g = -55.0, 5.0, (math.sqrt(5) - 1) / 2
    a, b = hi - g * (hi - lo), lo + g * (hi - lo)
    ra, rb = _piston(**body, combustion_start_deg=a), _piston(**body, combustion_start_deg=b)
    while hi - lo > 0.5:
        if ra.brake_torque_Nm > rb.brake_torque_Nm:
            hi, b, rb = b, a, ra
            a = hi - g * (hi - lo)
            ra = _piston(**body, combustion_start_deg=a)
        else:
            lo, a, ra = a, b, rb
            b = lo + g * (hi - lo)
            rb = _piston(**body, combustion_start_deg=b)
    return ra if ra.brake_torque_Nm > rb.brake_torque_Nm else rb


@lru_cache(maxsize=4)
def _gx160(timing: str = "best", ambient_Pa: float = 1.0e5) -> tuple[Any, ...]:
    d = gx160_data()
    out = []
    for r in d["rows"]:
        body = {"bore_m": d["engine"]["bore_m"], "stroke_m": d["engine"]["stroke_m"], "compression_ratio": r["compression_ratio"], "cylinders": 1,
                "rpm": float(r["rpm"]), "fuel": "ethanol", "equivalence_ratio": 1.0,
                "ambient_pressure_Pa": ambient_Pa, "intake_pressure_Pa": ambient_Pa, "exhaust_pressure_Pa": ambient_Pa}
        out.append(_best_timing(body) if timing == "best" else _piston(**body, combustion_start_deg=-float(r["spark_btdc_deg"])))
    return tuple(out)


_GX_ASSUMED = ["Ignition set for the model's own greatest torque, because the experiment set its ignition that way",
               "Every quantity the article does not report keeps PistonLab's default: rod ratio 3.5, no valve model (the cylinder fills completely), inlet at 330 K and 1.00 bar, burn over 50 degrees, wall at 450 K, friction multiplier 1",
               "These rules were written down before the comparison was run, and nothing was adjusted afterwards"]


def gx160(which: str) -> dict[str, Any]:
    d = gx160_data()
    label, unit, key, sd, get = {
        "torque": ("Brake torque", "N m", "torque_Nm", "torque_sd", lambda o: o.brake_torque_Nm),
        "bsfc": ("Brake specific fuel consumption", "g/kWh", "bsfc_g_kWh", "bsfc_sd", lambda o: o.bsfc_g_per_kWh),
    }[which]
    cases = [{"id": f"cr{r['compression_ratio']}-{r['rpm']}", "name": f"{r['rpm']} rpm, compression ratio {r['compression_ratio']}", "reference": float(r[key]), "predicted": float(get(o)),
              "reference_sd": float(r[sd]), "rpm": r["rpm"], "group": f"Compression ratio {r['compression_ratio']}"} for r, o in zip(d["rows"], _gx160())]
    return _record(
        f"piston-gx160-{which}", "piston", "experimental", f"Honda GX160 on ethanol: {label.lower()}", cases=cases, quantity=label, unit=unit,
        model="Crank-angle cycle, Level 1", references=["torres2024"], reference_kind="Measured on a dynamometer: mean of six readings, with their standard deviation",
        conditions="Wide open throttle, stoichiometric, 2,000 to 4,000 rpm, compression ratio 7.44 and 9.44", assumptions=_GX_ASSUMED, cautions=d["cautions"], not_reported=d["not_reported"], licence=d["licence"],
        shows="How a default PistonLab engine with this one's bore, stroke, compression ratio and fuel compares with a real small engine at full throttle.",
        does_not_show="Part load, petrol, larger or water-cooled engines, or cylinder pressure. One engine cannot establish an accuracy figure for the model.",
        reading=("The model has no throttling or valve loss here, so it traps more air than the engine did and makes too much torque. Fuel consumption per unit of work hardly depends on how much air is trapped, so it is the fairer test."))


def piston_sensitivity() -> dict[str, Any]:
    d = gx160_data()
    ref = [(r["torque_Nm"], r["bsfc_g_kWh"]) for r in d["rows"]]

    def row(id: str, change: str, outs: tuple[Any, ...]) -> dict[str, Any]:
        t = accuracy.agreement([{"id": i, "name": i, "reference": a[0], "predicted": o.brake_torque_Nm} for i, (a, o) in enumerate(zip(ref, outs))], with_intervals=False)
        b = accuracy.agreement([{"id": i, "name": i, "reference": a[1], "predicted": o.bsfc_g_per_kWh} for i, (a, o) in enumerate(zip(ref, outs))], with_intervals=False)
        return {"id": id, "change": change, "mspe_torque": t["mspe"], "mspe_bsfc": b["mspe"]}

    return _record("piston-gx160-sensitivity", "piston", "uncertainty", "Honda GX160: what the unreported conditions are worth", quantity="Mean signed percentage error", unit="%",
                   model="Crank-angle cycle, Level 1", references=["torres2024"],
                   study=[row("base", "As compared above", _gx160()), row("spark", "Burn starts at the measured ignition angle instead", _gx160("measured")),
                          row("ambient", "Ambient pressure 0.925 bar instead of 1.00 (about 760 m above sea level; the article does not say)", _gx160("best", 0.925e5))],
                   shows="How much of the disagreement could come from what the article leaves out.", does_not_show="Which of these is right. None is adopted because it agrees better.")


def otto_limit() -> dict[str, Any]:
    rows = []
    for r in (8.0, 10.0, 12.0):
        o = _piston(compression_ratio=r, wall_heat_transfer_multiplier=0.0, burn_duration_deg=5.01, combustion_start_deg=-2.5, variable_specific_heats=False, two_zone_combustion=False, gamma=1.35, d_theta_deg=0.1)
        rows.append({"id": f"r{r:g}", "name": f"Compression ratio {r:g}", "reference": 100 * (1 - r ** (1 - 1.35)), "predicted": 100 * o.thermal_efficiency})
    return _record("piston-otto", "piston", "analytical", "Air-standard Otto efficiency", cases=rows, quantity="Indicated thermal efficiency", unit="%", model="Crank-angle cycle with constant properties, no heat loss, 5 degree burn",
                   criterion="Within 1 % of 1 - r^(1 - gamma); a 5 degree burn is not quite instantaneous", passed=all(abs(c["predicted"] / c["reference"] - 1) < 0.01 for c in rows),
                   references=[], reference_kind="Closed form, constant specific heats", shows="The crank-angle march tends to the ideal cycle when the losses are removed.", does_not_show="Anything about the loss models.")


def piston_convergence() -> dict[str, Any]:
    from app.schemas_piston import PistonSimulateInput, run_piston_convergence

    c = run_piston_convergence(PistonSimulateInput(fuel="gasoline"))
    return _record("piston-step", "piston", "numerical", "Crank-angle step refinement", quantity="Brake power", unit="W", model="Crank-angle cycle, default petrol engine",
                   criterion=f"Halving the finest step moves brake power by less than {c.tolerance_percent} %", passed=c.converged, references=["roache1994"], observed_order=c.observed_order,
                   ladder=[{"step": s.d_theta_deg, "value": s.brake_power_W, "change_percent": s.power_change_percent} for s in c.steps], summary=c.verdict.replace("—", ";"),
                   shows="How much of the answer is the step size.", does_not_show="Whether the model is right.")


# --------------------------------------------------------------------------- ThrustLab
_ISP_CHECKED = {"rs25": ("l3h-rs25", "Agrees with the manufacturer's page when rounded")}


def rocket_isp(where: str) -> dict[str, Any]:
    from app import main as api

    key, pub = {"vacuum": ("isp_vacuum_s", "published_isp_vacuum_s"), "sea_level": ("isp_sea_level_s", "published_isp_sea_level_s")}[where]
    rows = []
    for e in api.thrust_presets():
        base = {"id": e["id"], "name": e["name"]}
        if not e.get(pub):
            rows.append({**base, "excluded": "no published sea-level figure: an upper-stage engine"})
            continue
        r = api.thrust_simulate(api.ThrustSimulateInput(**{k: v for k, v in e.items() if k in api.ThrustSimulateInput.model_fields}))
        c = {**base, "reference": float(e[pub]), "predicted": float(getattr(r, key)), "source": _ISP_CHECKED.get(e["id"], (None, "Source not confirmed"))[1]}
        if where == "sea_level" and not r.model_status.valid:
            c["note"] = "The solver marks this nozzle flow as separated"
        rows.append(c)
    return _record(f"rocket-isp-{where}", "thrust", "published", f"Specific impulse of liquid engines, {where.replace('_', ' ')}", cases=rows, quantity="Specific impulse", unit="s",
                   model="Equilibrium chamber, shifting expansion, engine cycle, Level 1", references=["l3h-rs25", "rp1311"],
                   reference_kind="Published figures. Only the RS-25's has been traced to its manufacturer's page; the others are widely quoted and still need a source",
                   conditions="Each engine's published chamber pressure, mixture ratio and area ratio",
                   assumptions=["Typical c* efficiency for each propellant pair, not a measured one: 1 % on it is 1 % on the answer", "Combustion products stay in chemical equilibrium through the nozzle; freezing them lowers the answer by 4 to 6 %"],
                   shows="That the chemistry, nozzle and cycle together land close to the quoted figures.",
                   does_not_show="An accuracy to 1 or 2 %: the efficiency and chemistry assumptions are worth more than the errors in this table.")


def rocket_throat() -> dict[str, Any]:
    from app.engine_core.rocket import liquid as L
    from app.engine_core.rocket import thermo as T

    rows = []
    for pair, of, pc in (("LOX/LH2", 6.0, 20e6), ("LOX/RP1", 2.6, 10e6), ("LOX/LCH4", 3.4, 10e6)):
        e = T.expansion(pair, of, pc, frozen=True)
        g = e.gamma_chamber
        rows.append({"id": pair, "name": f"{pair} at mixture ratio {of:g}, {pc / 1e6:g} MPa", "reference": (2 / (g + 1)) ** (g / (g - 1)), "predicted": math.exp(L._throat(e)[0])})
    return _record("rocket-throat", "thrust", "analytical", "Throat pressure ratio of a frozen gas", cases=rows, quantity="Throat to chamber pressure", unit="", model="Tabulated frozen expansion",
                   criterion="Within 2 % of (2 / (gamma + 1))^(gamma / (gamma - 1)); gamma drifts as the gas cools", passed=all(abs(c["predicted"] / c["reference"] - 1) < 0.02 for c in rows), references=["rp1311"],
                   reference_kind="Closed form for an ideal gas of constant gamma", shows="The throat search and the expansion tables agree with theory where theory applies.", does_not_show="Finite-rate chemistry or boundary layers.")


def solid_and_electric() -> list[dict[str, Any]]:
    from app import main as api

    out: list[dict[str, Any]] = []
    fitted: list[dict[str, Any]] = []
    fields = {"isp_vacuum_s": ("vacuum specific impulse", "s"), "peak_thrust_N": ("peak thrust", "N"), "total_impulse_vacuum_Ns": ("total impulse", "N s"),
              "burn_time_s": ("burn time", "s"), "peak_pressure_Pa": ("peak pressure", "Pa"), "propellant_mass_kg": ("propellant mass", "kg")}
    checks = []
    for g in api.thrust_solid_presets():
        if not g.get("published"):
            continue
        r = api.thrust_solid(api.ThrustSolidInput(**{k: v for k, v in g.items() if k in api.ThrustSolidInput.model_fields}))
        for k, (label, unit) in fields.items():
            if k in g["published"] and getattr(r, k, None) is not None:
                (fitted if k in g.get("fitted", []) else checks).append({"id": f"{g['id']}-{k}", "name": f"{g['name']}: {label}", "reference": float(g["published"][k]), "predicted": float(getattr(r, k)), "unit": unit, "source": "Source not confirmed"})
    for g in api.thrust_electric_presets():
        r = api.thrust_electric(api.ThrustElectricInput(**{k: v for k, v in g.items() if k in api.ThrustElectricInput.model_fields}))
        for k, label, unit in (("thrust_N", "thrust", "N"), ("isp_s", "specific impulse", "s"), ("power_W", "input power", "W")):
            v = getattr(r, k, None)
            if v is not None and k in g["published"]:
                (fitted if g.get("partly_fitted") else checks).append({"id": f"{g['id']}-{k}", "name": f"{g['name']}: {label}", "reference": float(g["published"][k]), "predicted": float(v), "unit": unit, "source": "Source not confirmed"})
    common = {"quantity": "Several, each in its own unit", "unit": "", "references": ["spt100-ntrs", "goebel"], "statistics": False, "model": "Solid motor and electric thruster models"}
    out.append(_record("rocket-other", "thrust", "published", "Solid motor and Hall thrusters", cases=checks, reference_kind="Published figures whose sources are not confirmed",
                       shows="Predictions the models were not fitted to.", does_not_show="An average: the quantities differ, so none is quoted.", **common))
    out.append(_record("rocket-fitted", "thrust", "calibration", "Figures the ThrustLab models were fitted to", cases=fitted, reference_kind="Published figures used to choose the grain, or close to the typical efficiencies used",
                       shows="That the fit was made.", does_not_show="Any predictive accuracy.", **common))
    return out


# --------------------------------------------------------------------------- the list
def jet_sensitivity(level: int) -> dict[str, Any]:
    return _record(f"jet-sensitivity-l{level}", "propulsion", "uncertainty", f"26 turbofans: what each assumption is worth, {('constant', 'variable')[level]} gas properties", quantity="Mean signed percentage error", unit="%",
                   model=f"Turbofan cycle, Level {level}", references=[], study=[dict(r) for r in validation.condition_study(level)], history=validation.CONDITION_HISTORY,
                   shows="Which unpublished quantities can move the bias, and by how much.", does_not_show="Which values are right. None is adopted because it agrees better.")


MISSING = [
    ("propulsion", "Compressor and turbine maps", "The maps are synthetic. A comparison needs a measured map in the open literature with its corrected flow, pressure ratio and efficiency tables."),
    ("propulsion", "Flight performance, transients and internal temperatures", "Needs a published engine test with station temperatures and pressures at a stated condition."),
    ("propulsion", "Emissions", "The primary-zone setting was tuned to the ICAO band, so that band cannot test it. Needs engines held out from the tuning."),
    ("piston", "Cylinder pressure", "Needs a published pressure trace against crank angle, with the engine's rod length, valve timing and trapped conditions."),
    ("piston", "Petrol and diesel road engines", "The US EPA publishes dynamometer test packages for several, including the 2014 Mazda 2.0 L SKYACTIV-G. They are spreadsheets in zip files and have not been downloaded or used."),
    ("thrust", "Hybrid motors", "Needs one published firing with its regression rate, chamber pressure and thrust."),
    ("thrust", "Nozzle and plume flow fields", "The flow solver has been compared only with ThrustLab's own one-dimensional model. Needs measured wall pressures or a plume survey."),
]


def frozen() -> dict[str, Any]:
    return _record("frozen-outputs", "propulsion", "regression", "37 frozen solutions across the three labs", references=[], model="Every engine in the 3D galleries and every motor preset",
                   criterion="Each number within one part in a billion of the saved copy, on every run of the test suite", summary="tests/test_solver_freeze.py",
                   shows="That a change to the site did not change an answer.", does_not_show="That the answers are right.")


BUILDERS: dict[str, Any] = {
    "jets": lambda: [jet_tsfc(0), jet_tsfc(1), jet_sensitivity(0), jet_sensitivity(1), conservation(), frozen()],
    "piston": lambda: [gx160("bsfc"), gx160("torque"), otto_limit(), piston_convergence()],
    "piston-sensitivity": lambda: [piston_sensitivity()],
    "thrust": lambda: [rocket_isp("vacuum"), rocket_isp("sea_level"), rocket_throat(), *solid_and_electric()],
    "missing": lambda: [_record(f"missing-{i + 1}", lab, "missing", title, needs=needs, references=[]) for i, (lab, title, needs) in enumerate(MISSING)],
}


def paired_jets() -> dict[str, Any]:
    """Constant against variable properties, engine by engine, over the engines both levels solved."""

    a, b = ({c["id"]: c for c in validation.library(level) if "predicted" in c} for level in (0, 1))
    ids = [i for i in a if i in b]
    out = accuracy.paired(tuple((a[i]["reference"], a[i]["predicted"]) for i in ids), tuple((b[i]["reference"], b[i]["predicted"]) for i in ids))
    return {**{k: v for k, v in out.items() if k != "change_points"}, "engines": [{"id": i, "name": a[i]["name"], "change_points": d} for i, d in zip(ids, out["change_points"])]}


@lru_cache(maxsize=1)
def saved() -> dict[str, Any]:
    """The saved results: {solver_version, generated, metrics, records, paired_jets}."""

    return json.loads((DATA / "benchmarks.json").read_text(encoding="utf-8"))


def find(id: str) -> dict[str, Any] | None:
    return next((r for r in saved()["records"] if r["id"] == id), None)


def as_csv(rec: dict[str, Any]) -> str:
    """The numbers of one record, unrounded, with enough at the top to know what they are."""

    f = io.StringIO()
    w = csv.writer(f, lineterminator="\n")
    refs = {r["id"]: r for r in references()["references"]}
    for k, v in (("Title", rec["title"]), ("Lab", rec["lab_name"]), ("Evidence", rec["kind_name"]), ("Model", rec.get("model", "")), ("Conditions", rec.get("conditions", "")),
                 ("Reference", "; ".join(f"{refs[r]['authors']}, {refs[r]['title']}, {refs[r].get('doi') or refs[r].get('url') or 'not checked'}" for r in rec.get("references", []))), ("Licence of the reference data", rec.get("licence", ""))):
        if v:
            w.writerow([f"# {k}", v])
    if rec["cases"]:
        w.writerow(["id", "case", "reference", "reference_sd", "predicted", "unit", "error", "percentage_error", "status"])
        for c in rec["cases"]:
            ok = "predicted" in c
            w.writerow([c["id"], c["name"], c.get("reference", ""), c.get("reference_sd", ""), c.get("predicted", ""), c.get("unit", rec.get("unit", "")), c["predicted"] - c["reference"] if ok else "", "" if c.get("percent") is None else c["percent"],
                        "evaluated" if ok else f"failed: {c['failed']}" if c.get("failed") else f"excluded: {c.get('excluded')}"])
    for name in ("study", "ladder"):
        if rec.get(name):
            keys = list(rec[name][0])
            w.writerow(keys)
            w.writerows([["" if r[k] is None else r[k] for k in keys] for r in rec[name]])
    return f.getvalue()


def build() -> dict[str, Any]:
    from datetime import date

    from app.version import APP_VERSION

    return {"solver_version": APP_VERSION, "generated": date.today().isoformat(), "metrics": accuracy.NAMES,
            "records": [r for f in BUILDERS.values() for r in f()], "paired_jets": paired_jets()}


if __name__ == "__main__":
    (DATA / "benchmarks.json").write_text(json.dumps(build(), ensure_ascii=False, allow_nan=False, indent=1) + "\n", encoding="utf-8", newline="\n")
