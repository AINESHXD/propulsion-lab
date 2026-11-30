// ThrustLab engine layout for the 3D page. Everything comes from one /thrust/simulate response: the throat and exit
// the solver sized, the chamber pressure and temperature, the gas properties for the expansion, and the cycle's pump
// pressures, turbine powers and flows. Engine space is metres: the engine axis on z, the injector toward +z and the
// nozzle exit toward -z, the throat at z = 0, y up. The engine lies on a horizontal test stand.
export const mod = (a, n) => ((a % n) + n) % n;
const D2R = Math.PI / 180;
const RU = 8314.46;
// liquid densities at their storage temperatures (kg/m^3) and those temperatures (K)
const RHO = {LOX: 1141, RP1: 810, LH2: 71, LCH4: 422, NTO: 1440, MMH: 875, UDMH: 790, N2O: 750};
const TSTORE = {LOX: 90, RP1: 293, LH2: 20, LCH4: 112, NTO: 293, MMH: 293, UDMH: 293, N2O: 280};
// characteristic chamber length L* (m), by fuel: chamber volume over throat area
const LSTAR = {LH2: 0.85, RP1: 1.1, LCH4: 0.95, MMH: 0.8, UDMH: 0.8};

/** supersonic (or subsonic) Mach number for an area ratio */
export function machAt(eps, g, sup) {
  const ar = (M) => (1 / M) * ((2 / (g + 1)) * (1 + ((g - 1) / 2) * M * M)) ** ((g + 1) / (2 * (g - 1)));
  if (eps <= 1) return 1;
  let lo = sup ? 1 : 1e-4;
  let hi = sup ? 40 : 1;
  for (let i = 0; i < 70; i++) {
    const M = 0.5 * (lo + hi);
    if ((ar(M) > eps) === sup) hi = M;
    else lo = M;
  }
  return 0.5 * (lo + hi);
}

/**
 * The nozzle contour, Rao's approximation of an 80 % bell: a 30-degree convergence entered and left on arcs of
 * 1.5 and 0.382 throat radii, then a parabola from the initial wall angle to the exit angle, both read from the
 * area ratio. Returns points [r, z] from the injector face to the exit.
 */
function contour(rt, rc, eps, Lcyl) {
  const re = rt * Math.sqrt(eps);
  const thc = 30 * D2R;
  const thn = (25 + 2.9 * Math.log(eps)) * D2R;
  const the = Math.max(3, 14 - 1.8 * Math.log(eps)) * D2R;
  const R1 = 1.5 * rt;
  const R2 = 0.382 * rt;
  const Ln = (0.8 * (re - rt)) / Math.tan(15 * D2R);
  const r1 = rt + R1 * (1 - Math.cos(thc));
  const z1 = R1 * Math.sin(thc);
  // a fillet of 0.4 rc where the cone meets the cylinder
  const Rf = 0.4 * rc;
  const rf = rc - Rf * (1 - Math.cos(thc));
  const zcone = z1 + (rf - r1) / Math.tan(thc);
  const zf = zcone + Rf * Math.sin(thc);
  const zinj = zf + Lcyl;
  const pts = [[rc, zinj]];
  for (let i = 0; i <= 8; i++) {
    const p = thc * (1 - i / 8);
    pts.push([rc - Rf * (1 - Math.cos(p)), zcone + Rf * Math.sin(p)]);
  }
  for (let i = 0; i <= 12; i++) {
    const p = thc * (1 - i / 12);
    pts.push([rt + R1 * (1 - Math.cos(p)), R1 * Math.sin(p)]);
  }
  const zA = -R2 * Math.sin(thn);
  const rA = rt + R2 * (1 - Math.cos(thn));
  for (let i = 1; i <= 8; i++) {
    const p = (thn * i) / 8;
    pts.push([rt + R2 * (1 - Math.cos(p)), -R2 * Math.sin(p)]);
  }
  // parabola (quadratic Bezier) from (rA, zA) at the angle thn to (re, -Ln) at the angle the
  const tn = Math.tan(thn);
  const te = Math.tan(the);
  // where the wall line leaving A at thn meets the line reaching the exit at the (r grows as z falls)
  const qz = (re - te * Ln - rA - tn * zA) / (te - tn);
  const qr = rA + tn * (zA - qz);
  for (let i = 1; i <= 40; i++) {
    const t = i / 40;
    const a = (1 - t) ** 2;
    const b = 2 * t * (1 - t);
    const c = t * t;
    pts.push([a * rA + b * qr + c * re, a * zA + b * qz + c * -Ln]);
  }
  return {pts, re, Ln, zinj, zcyl: zf, thn, the};
}

/**
 * g: the gallery entry; input: the body that was solved; out: the /thrust/simulate response.
 * Returns the engine description every other module reads.
 */
export function makeRocket(g, input, out) {
  const hw = g.hardware;
  const ch = out.chamber;
  const cyc = out.cycle;
  const [ox, fuel] = ch.propellants.split('/');
  const nCh = hw.chambers ?? 1;
  const At = (Math.PI * ch.throat_diameter_m ** 2) / 4 / nCh;
  const rt = Math.sqrt(At / Math.PI);
  const eps = ch.area_ratio;
  const rc = rt * Math.sqrt(hw.contraction ?? 3);
  // the cylinder length that gives the chamber its L* volume, after the convergent's own volume
  const Lstar = LSTAR[fuel] ?? 1;
  const c0 = contour(rt, rc, eps, 0);
  let vconv = 0;
  for (let i = 1; i < c0.pts.length && c0.pts[i][1] >= 0; i++) {
    const [ra, za] = c0.pts[i - 1];
    const [rb, zb] = c0.pts[i];
    vconv += (Math.PI / 3) * (za - zb) * (ra * ra + ra * rb + rb * rb);
  }
  const Lcyl = Math.max(0.55 * rc, (Lstar * At - vconv) / (Math.PI * rc * rc));
  const C = contour(rt, rc, eps, Lcyl);
  const pts = C.pts;
  const rAt = (z) => {
    if (z >= pts[0][1]) return pts[0][0];
    for (let i = 1; i < pts.length; i++) {
      const [ra, za] = pts[i - 1];
      const [rb, zb] = pts[i];
      if (z >= zb) return ra + ((rb - ra) * (z - za)) / (zb - za || 1);
    }
    return C.re;
  };

  // ------------------------------------------------------------ the gas along the chamber and nozzle
  // Isentropic flow at the chamber's own ratio of specific heats, from the chamber state through the throat to the
  // exit area ratio. The exit is pinned to the solver's (shifting-equilibrium) exit state, so the two agree.
  const gam = ch.chamber_gamma ?? 1.2;
  const Rg = RU / (ch.chamber_molar_mass ?? 22);
  const Tc = ch.chamber_temperature_K;
  const Pc = ch.chamber_pressure_Pa;
  const gasAt = (z) => {
    const r = rAt(z);
    const e = (r / rt) ** 2;
    const M = z > 0 ? machAt(e, gam, false) : machAt(e, gam, true);
    let T = Tc / (1 + ((gam - 1) / 2) * M * M);
    let p = Pc * (T / Tc) ** (gam / (gam - 1));
    // blend toward the solver's exit state down the bell
    if (z < 0) {
      const u = Math.min(1, -z / C.Ln) ** 2;
      const Ti = Tc / (1 + ((gam - 1) / 2) * machAt(eps, gam, true) ** 2);
      const pi = Pc * (Ti / Tc) ** (gam / (gam - 1));
      T *= 1 + u * (ch.exit_temperature_K / Ti - 1);
      p *= 1 + u * (ch.exit_pressure_Pa / pi - 1);
    }
    const V = M * Math.sqrt(gam * Rg * T);
    return {T, p, V: Math.max(V, 40), M, Tt: T * (1 + ((gam - 1) / 2) * M * M)};
  };

  // ------------------------------------------------------------ turbomachinery
  const mdot = out.mass_flow_kg_s / nCh;
  const mdotEng = out.mass_flow_kg_s;
  const mr = cyc?.engine_mixture_ratio ?? ch.mixture_ratio;
  const mOx = (mdotEng * mr) / (1 + mr);
  const mFuel = mdotEng - mOx;
  const tank = 0.3e6;
  const pumpDp = {ox: (cyc?.pump_discharge_ox_Pa ?? 1.25 * Pc) - tank, fuel: (cyc?.pump_discharge_fuel_Pa ?? 1.4 * Pc) - tank};
  const power = {ox: cyc?.pump_power_ox_W ?? 0, fuel: cyc?.pump_power_fuel_W ?? 0};
  const rho = {ox: RHO[ox] ?? 1000, fuel: RHO[fuel] ?? 800};
  const tps = (cyc && cyc.cycle !== 'pressure_fed' ? hw.turbopumps ?? [] : []).map((t, k) => {
    const w = (t.rpm * 2 * Math.PI) / 60;
    // each pump: the head per stage a centrifugal stage can make at a head coefficient of 0.5 and tip speeds up to
    // about 600 m/s (hydrogen pumps need several stages); impeller radius from the tip speed and shaft speed
    const pumps = t.pumps.map((p) => {
      const ws = p === 'ox' && t.gear ? w / t.gear : w;
      const Uall = Math.sqrt(pumpDp[p] / (rho[p] * 0.5));
      const stages = Math.max(1, Math.ceil(Uall / 600));
      const U = Uall / Math.sqrt(stages);
      const r = Math.max(0.35 * rt, Math.min(2.2 * rt, U / ws));
      return {p, stages, U, r, w: ws, dp: pumpDp[p], power: power[p], rho: rho[p]};
    });
    // the turbine: blade speed about 450 m/s at its mean radius; the solver's turbine for this pump set
    const tb = (cyc?.turbines ?? []).find((x) => (t.pumps.length > 1 ? true : x.drives.startsWith(t.pumps[0] === 'ox' ? 'ox' : 'fuel'))) ?? cyc?.turbines?.[k] ?? cyc?.turbines?.[0];
    // gas-generator turbines run few stages at a high pressure ratio and lower blade speed than staged-combustion ones
    const rT = Math.max(0.5 * rt, Math.min(1.25 * rt, (cyc?.cycle === 'gas_generator' ? 300 : 450) / w));
    const rh = Math.max(...pumps.map((x) => x.r), rT) * 1.35;
    return {...t, w, pumps, turbine: {r: rT, ...tb}, rh, k};
  });
  // their places round the chamber: in the kept half of a cutaway (angles from +x toward +y), beside the barrel
  const tpAng = tps.length === 1 ? [150 * D2R] : [135 * D2R, 215 * D2R];
  const tpLen = (t) => 0.9 * t.turbine.r + t.pumps.reduce((a, p) => a + (0.7 + 0.45 * p.stages) * p.r, 0) + 0.6 * t.rh;
  tps.forEach((t, i) => {
    t.ang = tpAng[i];
    t.L = tpLen(t);
    t.R = rc * (nCh > 1 ? 2.2 : 1.12) + t.rh * 1.25;
    t.x = t.R * Math.cos(t.ang);
    t.y = t.R * Math.sin(t.ang);
    // turbine end toward the injector, pumps toward the nozzle
    t.z1 = C.zinj + 0.25 * rc;
    t.z0 = t.z1 - t.L;
  });
  const preburners = (hw.preburners ?? []).map((side, i) => {
    const t = tps.find((x) => x.pumps.includes(side)) ?? tps[i] ?? tps[0];
    return {side, tp: t, r: 0.55 * t.rh, L: 1.4 * t.rh};
  });
  const isGG = cyc?.cycle === 'gas_generator';

  // ------------------------------------------------------------ stations along the gas's path, for the readouts
  const T2 = TSTORE;
  const stations = [];
  const push = (s) => stations.push(s);
  const zInj = C.zinj;
  const tp0 = tps[0];
  push({id: 'feed', label: `${ox === 'LOX' ? 'Oxygen' : ox} at the pump inlet`, Tt: T2[ox] ?? 290, Pt: tank, V: 8, M: 0, z: tp0 ? tp0.z0 : zInj + rc, kind: 'liquid'});
  push({id: 'pump-ox', label: 'Oxidiser pump outlet', Tt: (T2[ox] ?? 290) + 4, Pt: cyc?.pump_discharge_ox_Pa ?? 1.25 * Pc, V: 25, M: 0, z: tp0 ? tp0.z0 + 0.3 * tp0.L : zInj, kind: 'liquid'});
  push({id: 'pump-fuel', label: 'Fuel pump outlet', Tt: (T2[fuel] ?? 290) + 6, Pt: cyc?.pump_discharge_fuel_Pa ?? 1.4 * Pc, V: 30, M: 0, z: tp0 ? tp0.z0 + 0.15 * tp0.L : zInj, kind: 'liquid'});
  const jacketOut = fuel === 'LH2' ? 250 : fuel === 'LCH4' ? 300 : 400;
  push({id: 'jacket', label: 'Coolant leaving the jacket', Tt: jacketOut, Pt: 0.85 * (cyc?.pump_discharge_fuel_Pa ?? 1.4 * Pc), V: 60, M: 0, z: zInj - 0.3 * Lcyl, kind: 'liquid'});
  push({id: 'injector', label: 'Oxidiser at the injector', Tt: (T2[ox] ?? 290) + 6, Pt: 1.2 * Pc, V: 30, M: 0, z: zInj, kind: 'liquid'});
  const add = (id, label, z) => {
    const s = gasAt(z);
    push({id, label, Tt: s.T, Pt: s.p, V: s.V, M: s.M, z, kind: 'gas'});
  };
  add('chamber', 'Combustion chamber', C.zcyl + 0.5 * Lcyl);
  add('throat', 'Throat', 0);
  add('bell', 'Bell, mid-way', -0.45 * C.Ln);
  push({id: 'exit', label: 'Nozzle exit', Tt: ch.exit_temperature_K, Pt: ch.exit_pressure_Pa, V: ch.exit_velocity_m_s, M: ch.exit_mach, z: -C.Ln, kind: 'gas'});
  const gasStations = stations.filter((s) => s.kind === 'gas' && s.id !== 'injector');

  const D = 2 * C.re;
  const span = Math.max(D, C.zinj + C.Ln);
  return {
    g, hw, input, out, ch, cyc, ox, fuel, nCh, rt, rc, re: C.re, eps, Lcyl, Ln: C.Ln, zinj: C.zinj, zcyl: C.zcyl, thn: C.thn, the: C.the,
    pts, rAt, gasAt, gam, Rg, Tc, Pc, mdot, mdotEng, mOx, mFuel, tps, preburners, isGG, stations, gasStations,
    D, span, ambient: out.ambient_pressure_Pa, separated: out.separated_here,
    // published or approximate turbopump speeds, for the readout
    spools: Object.fromEntries(tps.map((t) => [t.id, {rpm: t.rpm, w: t.w}])),
    at: (z) => gasAt(Math.max(-C.Ln, Math.min(C.zinj, z))),
  };
}
