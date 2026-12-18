# Sources read

Only sources that were actually opened and read for the DAS LABS platform work are listed here, with what was taken
from each and where it is used. A source recalled but not read does not go in this file (brief, section 1).

| Source | Read | Values taken | Used in |
|---|---|---|---|
| NIST Chemistry WebBook, SRD 69, ethanol, condensed-phase thermochemistry (https://webbook.nist.gov/cgi/cbook.cgi?ID=C64175&Mask=2) | 2026-12-18 | dcH liquid -1367.6 +/- 0.3 kJ/mol (row citing Chao and Rossini, 1965); M 46.0684 g/mol | `piston/fuel.py` ethanol LHV |
| NIST Chemistry WebBook, methanol, condensed phase (https://webbook.nist.gov/cgi/cbook.cgi?ID=C67561&Mask=2) | 2026-12-18 | dcH liquid -725.7 +/- 0.1 kJ/mol (Chao and Rossini, 1965); M 32.0419 g/mol | `piston/fuel.py` methanol LHV |
| NIST Chemistry WebBook, water, gas and condensed phase (Mask=1 and Mask=2 of ID C7732185) | 2026-12-18 | dfH gas -241.826 +/- 0.040 and dfH liquid -285.830 +/- 0.040 kJ/mol, both marked CODATA Review value (Cox, Wagman et al., 1984) | product-water vaporisation, 44.004 kJ/mol |

The NIST rows themselves cite primary calorimetry (Chao and Rossini 1965; Cox, Wagman et al. 1984). Those primary papers
were not read; the WebBook entries were.

Earlier work used Cantera's packaged data (`nasa_gas.yaml`, GRI-Mech 3.0) as files, not the papers behind them; the
provenance of those is recorded in ENGINEERING_AUDIT.md and the build scripts.
