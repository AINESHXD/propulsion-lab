"""ThrustLab's gallery of real liquid rocket engines: the inputs the solver is given, and the published figures it is
checked against (tests/test_rocket_liquid.py). Thrust targets size the throat; RD-180's two chambers share one
turbopump and are treated as one equivalent chamber.
"""

from __future__ import annotations

import math

ENGINES = [
    dict(id="rs25", name="RS-25", vehicle="Space Shuttle, SLS", propellants="LOX/LH2", mixture_ratio=6.03,
         chamber_pressure_Pa=20.64e6, area_ratio=69.0, cycle="staged_fuel_rich", thrust_N=2279e3, thrust_at="vacuum",
         published_isp_vacuum_s=452.3, published_isp_sea_level_s=366.0),
    dict(id="rd180", name="RD-180", vehicle="Atlas V", propellants="LOX/RP1", mixture_ratio=2.72,
         chamber_pressure_Pa=26.7e6, area_ratio=36.4, cycle="staged_ox_rich", thrust_N=4152e3, thrust_at="vacuum",
         published_isp_vacuum_s=338.0, published_isp_sea_level_s=311.0),
    dict(id="raptor2", name="Raptor 2", vehicle="Starship, Super Heavy", propellants="LOX/LCH4", mixture_ratio=3.6,
         chamber_pressure_Pa=30.0e6, area_ratio=34.0, cycle="full_flow", thrust_N=2256e3, thrust_at="sea_level",
         published_isp_vacuum_s=347.0, published_isp_sea_level_s=327.0),
    dict(id="rl10b2", name="RL10B-2", vehicle="Delta IV upper stage", propellants="LOX/LH2", mixture_ratio=5.88,
         chamber_pressure_Pa=4.41e6, area_ratio=285.0, cycle="expander", thrust_N=110e3, thrust_at="vacuum",
         published_isp_vacuum_s=465.5, published_isp_sea_level_s=None),
    dict(id="merlin1d", name="Merlin 1D", vehicle="Falcon 9", propellants="LOX/RP1", mixture_ratio=2.36,
         chamber_pressure_Pa=9.7e6, area_ratio=16.0, cycle="gas_generator", thrust_N=845e3, thrust_at="sea_level",
         published_isp_vacuum_s=311.0, published_isp_sea_level_s=282.0),
    dict(id="f1", name="F-1", vehicle="Saturn V", propellants="LOX/RP1", mixture_ratio=2.27,
         chamber_pressure_Pa=6.77e6, area_ratio=16.0, cycle="gas_generator", thrust_N=6770e3, thrust_at="sea_level",
         published_isp_vacuum_s=304.0, published_isp_sea_level_s=263.0),
    dict(id="vulcain2", name="Vulcain 2", vehicle="Ariane 5", propellants="LOX/LH2", mixture_ratio=6.1,
         chamber_pressure_Pa=11.5e6, area_ratio=58.5, cycle="gas_generator", thrust_N=1359e3, thrust_at="vacuum",
         published_isp_vacuum_s=431.0, published_isp_sea_level_s=318.0),
]


def ambient_pressure_Pa(altitude_m: float) -> float:
    """Ambient pressure from sea level to space: ISA to 25 km, then an exponential tail (scale height 7 km)."""

    from app.engine_core.atmosphere import isa_atmosphere

    if altitude_m <= 25_000.0:
        return isa_atmosphere(max(0.0, altitude_m)).pressure_Pa
    return isa_atmosphere(25_000.0).pressure_Pa * math.exp(-(altitude_m - 25_000.0) / 7_000.0)


# Solid motors: grain, nozzle and propellant as solver inputs, with the published figures they are checked against.
# The Shuttle RSRM's propellant, throat, area ratio, case diameter and layout (an 11-point star forward segment and
# three cylindrical-bore segments) are published; the bore diameters and which segment faces are inhibited were
# chosen within that layout to match its burn time and peak pressure, so those two are fitted, while its Isp, peak
# thrust and impulse follow. The two hobby motors are representative, not specific products.
SOLID_MOTORS = [
    dict(id="rsrm", name="Shuttle SRB (RSRM)", vehicle="Space Shuttle", propellant="PBAN",
         segments=[dict(kind="star", outer_diameter=3.71, length=8.3, points=11, star_outer=1.75, star_inner=0.75, inhibit_ends=True),
                   dict(kind="bates", outer_diameter=3.71, length=8.8, core_diameter=1.4, inhibit_ends=True),
                   dict(kind="bates", outer_diameter=3.71, length=8.8, core_diameter=1.5, inhibit_ends=True),
                   dict(kind="bates", outer_diameter=3.71, length=8.8, core_diameter=1.7, inhibit_ends=True)],
         throat_diameter_m=53.86 * 0.0254, area_ratio=7.72, divergence=0.99,
         published=dict(burn_time_s=123.6, peak_pressure_Pa=6.30e6, propellant_mass_kg=502_000.0, peak_thrust_N=14.7e6,
                        isp_vacuum_s=268.6, isp_sea_level_s=242.0, total_impulse_vacuum_Ns=1.32e9),
         # Published figures the grain was chosen to reproduce: a fit, not a check. Shown as such.
         fitted=["burn_time_s", "peak_pressure_Pa"]),
    dict(id="apcp54", name="54 mm APCP, 3 grains", vehicle="High-power hobby rocket (J class)", propellant="APCP",
         segments=[dict(kind="bates", outer_diameter=0.0485, length=0.072, core_diameter=0.018) for _ in range(3)],
         throat_diameter_m=0.0105, area_ratio=6.0, published=None),
    dict(id="knsu38", name="38 mm KNSU, 3 grains", vehicle="Amateur sugar motor (H class)", propellant="KNSU",
         segments=[dict(kind="bates", outer_diameter=0.0325, length=0.062, core_diameter=0.0127) for _ in range(3)],
         throat_diameter_m=0.009, area_ratio=6.0, published=None),
]


# Hybrid motors: representative, not specific motors. The large one is sized in the class of the nitrous-oxide/HTPB
# motor that flew SpaceShipOne (tens of kN for about 80 s at altitude); the small one is a university-scale
# paraffin motor. Regression constants are representative published values (hybrid.py).
HYBRID_MOTORS = [
    dict(id="htpb-large", name="N2O / HTPB, large", vehicle="Suborbital spaceplane class (representative)", propellants="N2O/HTPB",
         ox_mass_flow_kg_s=27.0, ox_mass_kg=2160.0, port_diameter_m=0.29, grain_outer_diameter_m=0.6, grain_length_m=3.3,
         ports=1, throat_diameter_m=0.11, area_ratio=20.0, altitude_m=15000.0),
    dict(id="paraffin-uni", name="N2O / paraffin, university", vehicle="Student sounding rocket (representative)", propellants="N2O/PARAFFIN",
         ox_mass_flow_kg_s=1.2, ox_mass_kg=8.0, port_diameter_m=0.055, grain_outer_diameter_m=0.11, grain_length_m=0.32,
         ports=1, throat_diameter_m=0.026, area_ratio=5.0, altitude_m=0.0),
]


# Electric thrusters at a published operating point, with the published thrust, Isp and input power.
ELECTRIC_THRUSTERS = [
    dict(id="nstar", name="NSTAR", vehicle="Deep Space 1, Dawn", kind="ion", propellant="Xe", voltage_V=1100.0, current_A=1.76,
         published=dict(thrust_N=92.7e-3, isp_s=3120.0, power_W=2325.0), note="Full-power throttle point TH15.",
         partly_fitted="The typical ion efficiencies sit close to this thruster's own, so this comparison is partly a fit, not an independent check."),
    dict(id="next", name="NEXT", vehicle="DART", kind="ion", propellant="Xe", voltage_V=1800.0, current_A=3.52,
         published=dict(thrust_N=236e-3, isp_s=4190.0, power_W=6900.0), note="Full-power point.",
         partly_fitted="The typical ion efficiencies sit close to this thruster's own, so this comparison is partly a fit, not an independent check."),
    dict(id="spt100", name="SPT-100", vehicle="Geostationary satellites", kind="hall", propellant="Xe", voltage_V=300.0, current_A=4.5,
         published=dict(thrust_N=83e-3, isp_s=1600.0, power_W=1350.0), note="Nominal point."),
    dict(id="pps5000", name="PPS-5000", vehicle="All-electric geostationary satellites", kind="hall", propellant="Xe", voltage_V=400.0, current_A=12.5,
         published=dict(thrust_N=300e-3, isp_s=1800.0, power_W=5000.0), note="Approximate operating point; a newer, more efficient thruster than the typical-efficiency model."),
]
