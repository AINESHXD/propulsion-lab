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
