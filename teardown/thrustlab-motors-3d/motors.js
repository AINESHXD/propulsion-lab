// ThrustLab 3D motors: solid, hybrid and electric thrusters built from the ThrustLab solver's own inputs and outputs.
// Motor space is metres, the axis on z, forward closure toward +z, the nozzle exit toward -z, y up.
//
// What is sized from data and what is drawn schematically:
//  * solid: grain segments (outer diameter, length, core or star, inhibited ends), throat and area ratio come from the
//    preset; the port at each instant is posed from the solver's burned web, with the same rule the solver uses
//    (the port after a web w is everything within w of the initial port). Case wall, closures and nozzle
//    convergence are schematic proportions.
//  * hybrid: fuel grain (outer diameter, length) and throat/area ratio from the preset; the port diameter at each
//    instant from the solver's curve. Oxidiser tank volume from the oxidiser mass at a nitrous liquid density of
//    750 kg/m^3 (the console's figure); the tank's proportions, the injector and the chambers are schematic.
//  * electric: no physical dimensions are modelled or published here, so both thruster types are drawn at schematic
//    proportions and say so. The plume brightness follows the solved beam power.
import * as THREE from 'three';
import {COLOURS, beamPlume, jetShape, rocketPlume} from './plume.js';
import {alloy} from '../shared/alloys.js';
import {newHow, shares} from '../shared/explode.js';
import {horizontalStand, pedestalStand, standMaterials} from './stand.js';

export const ACCENT = '#a99be0';
const TAU = Math.PI * 2;

/** each material carries the name the "Colour by material" view shows for it */
export function materials() {
  const M = (alloy, o) => Object.assign(new THREE.MeshStandardMaterial({side: THREE.DoubleSide, ...o}), {userData: {alloy}});
  const F = {side: THREE.FrontSide};                                  // closed solids, so a section can cap them
  const metal = (id, name, repeat) => {
    const m = alloy(id, {repeat, side: THREE.DoubleSide});
    m.userData.alloy = name;
    return m;
  };
  return {
    caseM: metal('steel', 'Case metal', [24, 6]),
    face: M('Case metal', {color: '#a9764f', metalness: 0.55, roughness: 0.5}),        // where the cutaway opens the metal
    caseIn: M('Case lining', {color: '#3b3f46', metalness: 0.3, roughness: 0.8}),
    dark: M('Housing', {color: '#2a2d33', metalness: 0.7, roughness: 0.5}),
    nozzle: M('Nozzle liner', {color: '#2f3136', metalness: 0.35, roughness: 0.6}),
    throat: M('Throat insert', {color: '#6b4a3a', metalness: 0.2, roughness: 0.7}),
    grainPBAN: M('Propellant, PBAN composite', {color: '#8a7c6a', metalness: 0, roughness: 0.92, ...F}),
    grainAPCP: M('Propellant, AP composite', {color: '#6e6f73', metalness: 0.05, roughness: 0.85, ...F}),
    grainKNSU: M('Propellant, KN and sucrose', {color: '#d8cfb8', metalness: 0, roughness: 0.75, ...F}),
    paraffin: M('Fuel, paraffin', {color: '#cdc6b2', metalness: 0, roughness: 0.7, ...F}),
    htpb: M('Fuel, HTPB rubber', {color: '#3a3633', metalness: 0, roughness: 0.9, ...F}),
    tank: metal('alMachined', 'Tank metal', [24, 12]),
    copper: metal('bronze', 'Copper alloy', [12, 6]),
    ceramic: M('Ceramic', {color: '#cfcbc3', metalness: 0, roughness: 0.75}),
    grid: M('Grid and cathode metal', {color: '#55595f', metalness: 0.8, roughness: 0.4}),
  };
}

// A lathe from [r, z] points around z. LatheGeometry revolves about y, putting a point at angle phi at
// x = r sin(phi), z = r cos(phi); rotating +90 degrees about x sends y to z and that z to -y, so the point lands at
// (r sin(phi), -r cos(phi), z). The cutaway removes the x > 0, y > 0 quadrant (phi between pi/2 and pi), the same
// quadrant the grains and coils leave out.
function lathe(pts, cut, seg = 96) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg, cut ? Math.PI : 0, cut ? TAU * 0.75 : TAU);
  g.rotateX(Math.PI / 2);
  return g;
}

/** the two faces the cutaway leaves on a wall between an outer and an inner profile, each a list of [r, z] */
function cutFaces(outer, inner, mat) {
  const g = new THREE.Group();
  const s = new THREE.Shape([...outer, ...[...inner].reverse()].map(([r, z]) => new THREE.Vector2(r, z)));
  for (const x of [0, 1]) {
    const geo = new THREE.ShapeGeometry(s);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [r, z] = [p.getX(i), p.getY(i)];
      p.setXYZ(i, x ? r : 0, x ? 0 : r, z);
    }
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat));
  }
  return g;
}

/** conical nozzle: 30 degree convergence from rc to rt, half-angle divergence to re; returns [r, z] from z0 down */
function nozzlePts(rc, rt, re, z0, half = 15) {
  const Lc = (rc - rt) / Math.tan((30 * Math.PI) / 180);
  const Ld = (re - rt) / Math.tan((half * Math.PI) / 180);
  return {pts: [[rc, z0], [rt, z0 - Lc], [re, z0 - Lc - Ld]], zt: z0 - Lc, ze: z0 - Lc - Ld};
}

function nozzleMesh(rc, rt, re, z0, half, t, mats, cut) {
  const n = nozzlePts(rc, rt, re, z0, half);
  const outer = n.pts.map(([r, z]) => [r + t, z]);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(lathe(n.pts, cut), mats.nozzle));
  g.add(new THREE.Mesh(lathe(outer, cut), mats.dark));
  // throat insert ring
  if (cut) g.add(cutFaces(outer, n.pts, mats.face));
  g.add(new THREE.Mesh(lathe([[rt * 1.35, n.zt + rt * 0.5], [rt, n.zt], [rt * 1.35, n.zt - rt * 0.6]], cut), mats.throat));
  return {group: g, ...n};
}

// ---------------------------------------------------------------- grain burn-back (the solver's rule)
/** initial port boundary radius at angle th for a segment */
function portR0(seg, th) {
  if (seg.kind === 'star') {
    const k = seg.points;
    const ph = Math.abs((((th * k) / TAU) % 1 + 1) % 1 - 0.5) * 2;
    return seg.star_inner + (seg.star_outer - seg.star_inner) * ph;
  }
  return seg.kind === 'endburner' ? 0 : seg.core_diameter / 2;
}

/** the burned port after web w: on each ray, the largest radius within w of the initial port */
function portOutline(seg, w, n) {
  const R = seg.outer_diameter / 2;
  if (seg.kind !== 'star') {
    const r = Math.min(seg.core_diameter / 2 + w, R);
    return Array.from({length: n}, (_, i) => r);
  }
  // initial outline as a fine polygon
  const m = seg.points * 48;
  const P = Array.from({length: m}, (_, i) => {
    const th = (i / m) * TAU;
    const r = portR0(seg, th);
    return [r * Math.cos(th), r * Math.sin(th)];
  });
  const dist = (x, y) => {
    let best = Infinity;
    for (let i = 0; i < m; i++) {
      const [ax, ay] = P[i];
      const [bx, by] = P[(i + 1) % m];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return best;
  };
  return Array.from({length: n}, (_, i) => {
    const th = (i / n) * TAU;
    const c = Math.cos(th), s = Math.sin(th);
    const r0 = portR0(seg, th);
    if (w <= 0) return r0;
    let lo = r0, hi = Math.min(R, r0 + w);
    if (dist(hi * c, hi * s) <= w) return hi;
    for (let k = 0; k < 22; k++) {
      const mid = 0.5 * (lo + hi);
      if (dist(mid * c, mid * s) <= w) lo = mid;
      else hi = mid;
    }
    return lo;
  });
}

/** one grain segment after web w, as an extruded ring between the case and the burned port */
function grainGeometry(seg, w, cut) {
  const R = seg.outer_diameter / 2;
  const endsBurn = seg.kind === 'bates' && !seg.inhibit_ends;
  const L = Math.max(1e-6, seg.length - (endsBurn ? 2 * w : 0));
  const n = seg.kind === 'star' ? seg.points * 16 : 72;
  const rs = portOutline(seg, w, n);
  if (Math.min(...rs) >= R * 0.999) return null;                      // burned out
  const a0 = cut ? TAU * 0.25 : 0;
  const span = cut ? TAU * 0.75 : TAU;
  const shape = new THREE.Shape();
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const th = a0 + (span * i) / N;
    i ? shape.lineTo(R * Math.cos(th), R * Math.sin(th)) : shape.moveTo(R * Math.cos(th), R * Math.sin(th));
  }
  const rAt = (th) => {
    const u = ((((th / TAU) % 1) + 1) % 1) * n;
    const i = Math.floor(u) % n, f = u - Math.floor(u);
    return Math.min(R, rs[i] * (1 - f) + rs[(i + 1) % n] * f);
  };
  if (cut) {
    for (let i = N; i >= 0; i--) {
      const th = a0 + (span * i) / N;
      const r = rAt(th);
      shape.lineTo(r * Math.cos(th), r * Math.sin(th));
    }
  } else {
    const hole = new THREE.Path();
    for (let i = 0; i <= N * 2; i++) {
      const th = (TAU * i) / (N * 2);
      const r = rAt(th);
      i ? hole.lineTo(r * Math.cos(th), r * Math.sin(th)) : hole.moveTo(r * Math.cos(th), r * Math.sin(th));
    }
    shape.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(shape, {depth: L, bevelEnabled: false, curveSegments: 1});
  g.translate(0, 0, -L / 2);
  return g;
}

/** a new shape for a burning grain, and for the section cap drawn on it if there is one */
function reshape(mesh, g) {
  mesh.geometry.dispose();
  mesh.geometry = g ?? new THREE.BufferGeometry();
  for (const c of mesh.children) if (c.isMesh) c.geometry = mesh.geometry;
}

// ---------------------------------------------------------------- parts, explode and inspector plumbing
const f3 = (v, d = 3) => (Math.abs(v) >= 1e4 ? v.toExponential(2) : Number(v.toPrecision(d)).toString());
const N_ = (N) => (N >= 1e6 ? `${f3(N / 1e6)} MN` : N >= 1e3 ? `${f3(N / 1e3)} kN` : N >= 1 ? `${f3(N)} N` : `${f3(N * 1e3)} mN`);
const P_ = (p) => (p >= 1e5 ? `${f3(p / 1e6)} MPa` : `${f3(p / 1e3)} kPa`);
const L_ = (m) => (m >= 1 ? `${f3(m)} m` : `${f3(m * 1000)} mm`);
const ease = (e) => (e < 0.5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2);

/** what the nozzle is doing against the outside air at this instant */
function regime(pe, pa) {
  if (pa < 50) return 'vacuum: the jet blooms';
  const r = pe / pa;
  return Math.abs(Math.log(r)) < 0.04 ? 'close to matched' : r > 1 ? 'underexpanded: the jet blooms' : 'overexpanded: the air pinches the jet';
}

/**
 * Tags every mesh of a part with its id (the picker reads it) and records how far the part moves when the motor is
 * fully exploded, in motor space. Stand and plume are hidden while the motor is open.
 */
function makeKit(root) {
  const moves = [];
  const offs = new Map();
  const hidden = [];
  const how = newHow();
  let e = 0;
  return {
    add(id, obj, v = [0, 0, 0], parent = root) {
      obj.traverse((o) => {
        if (o.isMesh && id) o.userData.part ??= id;
      });
      parent.add(obj);
      const V = new THREE.Vector3(...v);
      if (V.lengthSq() > 0) {
        obj.userData.base = obj.position.clone();
        moves.push({g: obj, v: V});
      }
      if (id) obj.userData.pick = {id};
      if (id && !offs.has(id)) offs.set(id, V);
      return obj;
    },
    hideWhenOpen(...objs) {
      hidden.push(...objs);
    },
    moves,
    how,
    explode(x) {
      e = x;
      const u = shares(moves, x, how);
      moves.forEach((m, i) => m.g.position.copy(m.g.userData.base).addScaledVector(m.v, ease(u[i])));
      for (const h of hidden) h.visible = x < 0.02;
    },
    /** where a label on this part sits now, or null if the part is hidden */
    labelAt(l) {
      if (e >= 0.02 && (l.part === 'stand' || l.part === 'loadcell' || l.part === 'wall' || l.part === 'cradle')) return null;
      const i = moves.findIndex((m) => m.v === offs.get(l.part));
      return i < 0 ? l.at.clone() : l.at.clone().addScaledVector(moves[i].v, ease(shares(moves, e, how)[i]));
    },
  };
}

const STAND_INFO = (thrustNow, peak, extra = []) => ({
  loadcell: {name: 'Load cell', text: 'Sits between the forward end of the motor and the thrust wall and reads the force the motor pushes forward with. The reading shown is the solved thrust at this instant; a real cell adds its own calibration and dynamic response.',
    rows: [['Reading now', N_(thrustNow)], ['Peak', N_(peak)], ...extra]},
  wall: {name: 'Thrust wall', text: 'Takes the thrust through the load cell into the ground, braced on the far side. Drawn to suit the motor, not a specific facility.', rows: [['Peak thrust it carries', N_(peak)]]},
  cradle: {name: 'Cradles', text: 'Saddles strapped round the case that hold the motor level on the base rails and let it push forward onto the load cell. Drawn to suit, not a specific stand.', rows: []},
  stand: {name: 'Test stand', text: 'Base frame of the horizontal static-test stand. Drawn to suit the motor, not a specific facility.', rows: []},
});

function plumeInfo(J, pe, pa, burning) {
  return {name: 'Exhaust plume', text: 'Free jet from the nozzle exit. Its shape follows the solved exit and outside pressures with the same rule the liquid-engine viewer uses: it blooms when the exit pressure is above ambient and pinches into shock cells below it. Colour and smoke are illustrative.',
    rows: burning ? [['Exit / ambient pressure', f3(pe / Math.max(pa, 1))], ['Regime', regime(pe, pa)], ['Fully expanded jet Mach', f3(J.Mj)],
      ...(J.cells ? [['Shock-cell spacing, as drawn', L_(J.cells.spacing)]] : [])] : [['State', 'not firing']]};
}

// ---------------------------------------------------------------- builders
/**
 * Each builder returns {root, pose(t, wall), labels: [{name, at, part}], explode(e), info(id, point)}. info gives the
 * inspector card for a part: what it does, and figures from the preset and the solve (live ones from this instant).
 */
export function buildSolid(motor, res, mats, cut) {
  const root = new THREE.Group();
  const K = makeKit(root);
  const segs = motor.segments;
  const R = segs[0].outer_diameter / 2;
  const t = Math.max(0.0015, R * 0.04);                               // schematic case wall
  const gap = R * 0.04;
  const Ltot = segs.reduce((a, s) => a + s.length, 0) + gap * (segs.length - 1);
  const zTop = Ltot / 2;
  const zBot = -Ltot / 2;
  // case: cylinder, forward dome, aft closure
  const dome = Array.from({length: 13}, (_, i) => {
    const a = (Math.PI / 2) * (i / 12);
    return [R * Math.cos(a), zTop + R * 0.45 * Math.sin(a)];
  }).reverse();
  const casePts = [...dome, [R, zBot], [R * 0.55, zBot - R * 0.3]];
  const caseG = new THREE.Group();
  caseG.add(new THREE.Mesh(lathe(casePts.map(([r, z]) => [r + t, z]), cut), mats.caseM), new THREE.Mesh(lathe(casePts, cut), mats.caseIn));
  if (cut) caseG.add(cutFaces(casePts.map(([r, z]) => [r + t, z]), casePts, mats.face));
  K.add('case', caseG, [0, 2.6 * R, 0]);
  const rt = motor.throat_diameter_m / 2;
  const re = rt * Math.sqrt(motor.area_ratio);
  const noz = nozzleMesh(R * 0.55, rt, re, zBot - R * 0.3, motor.half_angle_deg ?? 15, t * 1.2, mats, cut);
  noz.group.children.at(-1).userData.part = 'throat';
  noz.group.children.at(-1).userData.pick = {id: 'throat'};
  const spread = 0.35 * R + 0.06 * Ltot / segs.length;
  K.add('nozzle', noz.group, [0, 0, -(1.6 * R + spread * segs.length / 2)]);
  // grains, fanned out along the axis when exploded
  const gm = {PBAN: mats.grainPBAN, APCP: mats.grainAPCP, KNSU: mats.grainKNSU}[motor.propellant] ?? mats.grainAPCP;
  const centres = [];
  let z = zTop;
  for (const s of segs) {
    centres.push(z - s.length / 2);
    z -= s.length + gap;
  }
  const mid = (segs.length - 1) / 2;
  const grains = segs.map((s, i) => {
    const m = new THREE.Mesh(grainGeometry(s, 0, cut) ?? new THREE.BufferGeometry(), gm);
    m.position.z = centres[i];
    m.castShadow = true;
    return K.add(`grain-${i}`, m, [0, 0, (mid - i) * spread]);
  });
  const smokeOf = {PBAN: 0.9, APCP: 0.75, KNSU: 0.85};
  const plume = rocketPlume({re, ze: noz.ze, colour: motor.propellant === 'KNSU' ? COLOURS.KNSU : COLOURS.aluminised, smoke: smokeOf[motor.propellant] ?? 0.7});
  K.add('plume', plume.group);
  plume.group.children[0].userData.part = null;                       // the smoke is not pickable
  const stand = horizontalStand({supports: [{z: zTop - Ltot * 0.18, r: R + t}, {z: zBot + Ltot * 0.18, r: R + t}], zFwd: zTop + R * 0.45 + t, zAft: noz.ze, M: standMaterials()});
  K.add(null, stand.group);
  K.hideWhenOpen(stand.group, plume.group);
  let lastW = -1;
  const curve = res.curve;
  const tB = res.burn_time_s;
  const peakF = res.peak_thrust_N;
  const web = (s) => {
    const Rs = s.outer_diameter / 2;
    if (s.kind === 'endburner') return s.length;
    if (s.kind === 'star') return Rs - s.star_inner;
    const w = Rs - s.core_diameter / 2;
    return s.kind === 'bates' && !s.inhibit_ends ? Math.min(w, s.length / 2) : w;
  };
  const shape = (s) => (s.kind === 'star' ? `star, ${s.points} points` : s.kind === 'bates' ? 'BATES (cylindrical core)' : s.kind === 'tube' ? 'tube' : 'end burner');
  return {
    root, duration: tB,
    labels: [
      {name: 'Case', at: new THREE.Vector3(0, R + t, zTop * 0.6), part: 'case'},
      {name: 'Propellant grain', at: new THREE.Vector3(0, R * 0.8, centres[0]), part: 'grain-0'},
      {name: 'Throat', at: new THREE.Vector3(0, -rt, noz.zt), part: 'nozzle'},
      {name: 'Nozzle', at: new THREE.Vector3(0, -re, noz.ze), part: 'nozzle'},
      ...stand.labels,
    ],
    explode: (e) => K.explode(e),
    labelAt: (l) => K.labelAt(l), moves: K.moves, how: K.how, plume,
    pose(time, wall) {
      const p = interp(curve, time);
      if (Math.abs(p.web_m - lastW) > 0.002 * segs[0].outer_diameter || (p.web_m === 0 && lastW !== 0)) {
        lastW = p.web_m;
        segs.forEach((s, i) => {
          const g = grainGeometry(s, p.web_m, cut);
          reshape(grains[i], g);
        });
      }
      plume.update({pc: p.chamber_pressure_Pa, pe: p.exit_pressure_Pa, pa: res.ambient_pressure_Pa, gamma: res.gamma, me: res.exit_mach,
        strength: time < tB ? Math.max(0.15, p.thrust_N / peakF) : 0, t: wall});
      return p;
    },
    info(id, p) {
      const burning = p.chamber_pressure_Pa > 0;
      if (id.startsWith('grain-')) {
        const i = +id.slice(6);
        const s = segs[i];
        const w = web(s);
        return {name: `Grain segment ${i + 1} of ${segs.length}`,
          text: `${res.propellant_name}. It burns on every exposed surface at the rate the propellant's burn-rate law gives at the chamber pressure; the port drawn is the solver's burned web at this instant, the same on every segment.`,
          rows: [['Shape', shape(s)], ['Outer diameter', L_(s.outer_diameter)], ['Length', L_(s.length)],
            ...(s.kind === 'star' ? [['Star tip / valley radius', `${L_(s.star_outer)} / ${L_(s.star_inner)}`]] : s.kind === 'endburner' ? [] : [['Core diameter', L_(s.core_diameter)]]),
            ['Ends', s.inhibit_ends || s.kind === 'tube' ? 'inhibited' : 'burning'], ['Web', L_(w)], ['Burned now', L_(Math.min(p.web_m, w))],
            ['Burn rate now', `${f3(p.burn_rate_m_s * 1000)} mm/s`]]};
      }
      if (id === 'case') return {name: 'Motor case', text: 'Pressure vessel round the grain. Its inner diameter is the grain\'s outer diameter from the preset; the wall, forward dome and aft closure are drawn at schematic proportions, not sized for strength.',
        rows: [['Inner diameter', L_(2 * R)], ['Grain length', L_(Ltot)], ['Chamber pressure now', P_(p.chamber_pressure_Pa)], ['Peak pressure', P_(res.peak_pressure_Pa)]]};
      if (id === 'throat') return {name: 'Throat', text: 'The narrowest section, where the flow reaches the speed of sound. For a given burning area its size sets the chamber pressure: the ratio of burning area to throat area is Kn.',
        rows: [['Throat diameter', L_(2 * rt)], ['Kn now', f3(p.kn)], ['Chamber pressure now', P_(p.chamber_pressure_Pa)], ['c*', `${f3(res.cstar_m_s)} m/s`]]};
      if (id === 'nozzle') return {name: 'Nozzle', text: 'Conical nozzle drawn from the preset\'s throat and area ratio; the convergent section is schematic. It turns chamber pressure into exhaust speed.',
        rows: [['Area ratio', f3(motor.area_ratio)], ['Exit diameter', L_(2 * re)], ['Half-angle', `${f3(motor.half_angle_deg ?? 15)}°`], ['Exit Mach', f3(res.exit_mach)],
          ['Exit pressure now', P_(p.exit_pressure_Pa)], ['Ambient', P_(res.ambient_pressure_Pa)], ['Now', burning ? regime(p.exit_pressure_Pa, res.ambient_pressure_Pa) : 'not firing']]};
      if (id === 'plume') return plumeInfo(jetShape({re, pc: p.chamber_pressure_Pa || 1, pe: p.exit_pressure_Pa || 1, pa: res.ambient_pressure_Pa, gamma: res.gamma, me: res.exit_mach}), p.exit_pressure_Pa, res.ambient_pressure_Pa, burning);
      return STAND_INFO(p.thrust_N, peakF, [['Total impulse', `${f3(res.total_impulse_Ns)} N s`]])[id];
    },
  };
}

export function buildHybrid(motor, res, mats, cut) {
  const root = new THREE.Group();
  const K = makeKit(root);
  const R = motor.grain_outer_diameter_m / 2;
  const t = Math.max(0.002, R * 0.05);
  const Lg = motor.grain_length_m;
  const pre = R * 0.8, post = R * 1.0;
  const zTop = Lg / 2 + pre;
  const zBot = -Lg / 2 - post;
  // combustion chamber case
  const casePts = [[R * 0.35, zTop + R * 0.15], [R, zTop], [R, zBot], [R * 0.6, zBot - R * 0.25]];
  const caseG = new THREE.Group();
  caseG.add(new THREE.Mesh(lathe(casePts.map(([r, z]) => [r + t, z]), cut), mats.caseM), new THREE.Mesh(lathe(casePts, cut), mats.caseIn));
  if (cut) caseG.add(cutFaces(casePts.map(([r, z]) => [r + t, z]), casePts, mats.face));
  K.add('case', caseG, [0, 2.6 * R, 0]);
  K.add('injector', new THREE.Mesh(lathe([[0, zTop - t], [R * 0.98, zTop - t], [R * 0.98, zTop - 3 * t], [0, zTop - 3 * t]], cut), mats.copper), [0, 0, 1.4 * R]);
  // fuel grain
  const fm = motor.propellants.includes('PARAFFIN') ? mats.paraffin : mats.htpb;
  const seg = {kind: 'tube', outer_diameter: 2 * R, length: Lg, core_diameter: motor.port_diameter_m, inhibit_ends: true};
  const grain = K.add('grain', new THREE.Mesh(grainGeometry(seg, 0, cut), fm));
  grain.castShadow = true;
  // oxidiser tank ahead: volume from the oxidiser mass at 750 kg/m^3, schematic length-to-diameter of 4
  const V = motor.ox_mass_kg / 750;
  const Rt = Math.cbrt(V / (8 * Math.PI));                           // cylinder of length 8 Rt (L/D 4)
  const Lt = 8 * Rt;
  const zt0 = zTop + R * 0.6;
  const dome = (z0, dir) => Array.from({length: 9}, (_, i) => {
    const a = (Math.PI / 2) * (i / 8);
    return [Rt * Math.sin(a), z0 + dir * Rt * 0.5 * Math.cos(a)];
  });
  const tankPts = [...dome(zt0 + Rt * 0.5, -1), ...dome(zt0 + Rt * 0.5 + Lt, 1).reverse()];
  K.add('tank', new THREE.Mesh(lathe(tankPts, cut), mats.tank), [0, 0, 2.6 * R + 0.6 * Rt]);
  // feed line and valve
  const feedG = new THREE.Group();
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.08, R * 0.08, zt0 - zTop + R * 0.1, 16), mats.caseM);
  feed.rotation.x = Math.PI / 2;
  feed.position.z = (zt0 + zTop) / 2;
  const valve = new THREE.Mesh(new THREE.BoxGeometry(R * 0.35, R * 0.35, R * 0.25), mats.dark);
  valve.position.z = (zt0 + zTop) / 2;
  feedG.add(feed, valve);
  K.add('valve', feedG, [0, 0, 2.0 * R]);
  const rt = motor.throat_diameter_m / 2;
  const re = rt * Math.sqrt(motor.area_ratio);
  const noz = nozzleMesh(R * 0.6, rt, re, zBot - R * 0.25, 15, t * 1.2, mats, cut);
  noz.group.children.at(-1).userData.part = 'throat';
  noz.group.children.at(-1).userData.pick = {id: 'throat'};
  K.add('nozzle', noz.group, [0, 0, -1.8 * R]);
  const plume = rocketPlume({re, ze: noz.ze, colour: motor.propellants.includes('PARAFFIN') ? COLOURS.PARAFFIN : COLOURS.HTPB, smoke: 0.3});
  K.add('plume', plume.group);
  plume.group.children[0].userData.part = null;
  const stand = horizontalStand({
    supports: [{z: zTop - (zTop - zBot) * 0.2, r: R + t}, {z: zBot + (zTop - zBot) * 0.2, r: R + t}, {z: zt0 + Rt * 0.5 + Lt * 0.2, r: Rt * 1.01}, {z: zt0 + Rt * 0.5 + Lt * 0.8, r: Rt * 1.01}],
    zFwd: zt0 + Lt + Rt, zAft: noz.ze, M: standMaterials()});
  K.add(null, stand.group);
  K.hideWhenOpen(stand.group, plume.group);
  const curve = res.curve;
  const tB = res.burn_time_s;
  const peakF = res.peak_thrust_N;
  let lastD = -1;
  return {
    root, duration: tB,
    labels: [
      {name: 'Oxidiser tank', at: new THREE.Vector3(0, Rt, zt0 + Lt * 0.5), part: 'tank'},
      {name: 'Valve', at: new THREE.Vector3(0, R * 0.2, (zt0 + zTop) / 2), part: 'valve'},
      {name: 'Injector', at: new THREE.Vector3(0, R, zTop - 2 * t), part: 'injector'},
      {name: 'Fuel grain', at: new THREE.Vector3(0, R * 0.8, 0), part: 'grain'},
      {name: 'Nozzle', at: new THREE.Vector3(0, -re, noz.ze), part: 'nozzle'},
      ...stand.labels,
    ],
    explode: (e) => K.explode(e),
    labelAt: (l) => K.labelAt(l), moves: K.moves, how: K.how, plume,
    pose(time, wall) {
      const p = interp(curve, time);
      if (Math.abs(p.port_diameter_m - lastD) > 0.002 * R) {
        lastD = p.port_diameter_m;
        reshape(grain, grainGeometry({...seg, core_diameter: p.port_diameter_m}, 0, cut));
      }
      plume.update({pc: p.chamber_pressure_Pa, pe: p.exit_pressure_Pa, pa: res.ambient_pressure_Pa, gamma: p.chamber_gamma ?? 1.2, me: p.exit_mach ?? 3,
        strength: time < tB ? Math.max(0.15, p.thrust_N / peakF) : 0, t: wall});
      return p;
    },
    info(id, p) {
      const burning = p.chamber_pressure_Pa > 0;
      if (id === 'tank') return {name: 'Oxidiser tank', text: 'Holds the nitrous oxide. Its volume is the preset\'s oxidiser mass at a liquid density of 750 kg/m³; its proportions (length four diameters) are schematic.',
        rows: [['Oxidiser loaded', `${f3(motor.ox_mass_kg)} kg`], ['Volume drawn', `${f3(V * 1000)} L`], ['Oxidiser flow', `${f3(motor.ox_mass_flow_kg_s)} kg/s`], ['Oxidiser used', `${f3(res.oxidiser_used_kg)} kg`]]};
      if (id === 'valve') return {name: 'Feed line and main valve', text: 'Carries the oxidiser from the tank to the injector. The solver holds the oxidiser flow at the preset value for the whole burn; the line and valve are schematic.',
        rows: [['Oxidiser flow', `${f3(motor.ox_mass_flow_kg_s)} kg/s`]]};
      if (id === 'injector') return {name: 'Injector', text: 'Sprays the oxidiser into the head end of the port. The fuel only burns where this flow meets it, so the oxidiser flux through the port sets how fast the grain regresses.',
        rows: [['Oxidiser flux now', `${f3(p.ox_flux_kg_m2_s)} kg/m²s`], ['Initial flux', `${f3(res.initial_flux_kg_m2_s)} kg/m²s`]]};
      if (id === 'grain') return {name: 'Fuel grain', text: `${res.fuel_name}. Fuel only, cast round ${motor.ports > 1 ? `${motor.ports} ports (one drawn)` : 'a single port'}; the surface vaporises and burns with the oxidiser at the regression rate the solver takes from the oxidiser flux. The port drawn is the solver's at this instant.`,
        rows: [['Outer diameter', L_(2 * R)], ['Length', L_(Lg)], ['Port now', L_(p.port_diameter_m)], ['Regression now', `${f3(p.regression_rate_m_s * 1000)} mm/s`],
          ['Fuel flow now', `${f3(p.fuel_mass_flow_kg_s)} kg/s`], ['O/F now', f3(p.mixture_ratio)], ['Fuel burned', `${f3(res.fuel_burned_kg)} kg`], ['Burned through', res.burned_through ? 'yes' : 'no']]};
      if (id === 'case') return {name: 'Combustion chamber', text: 'Case round the fuel grain, with pre- and post-combustion chambers. The inner diameter is the grain\'s; lengths of the end chambers and the wall are schematic.',
        rows: [['Chamber pressure now', P_(p.chamber_pressure_Pa)], ['Peak pressure', P_(res.peak_pressure_Pa)], ['Chamber temperature now', `${f3(p.chamber_temperature_K)} K`]]};
      if (id === 'throat') return {name: 'Throat', text: 'The narrowest section, where the flow reaches the speed of sound. With the total propellant flow it sets the chamber pressure.',
        rows: [['Throat diameter', L_(2 * rt)], ['c* now', `${f3(p.cstar_m_s)} m/s`], ['Chamber pressure now', P_(p.chamber_pressure_Pa)]]};
      if (id === 'nozzle') return {name: 'Nozzle', text: 'Drawn from the preset\'s throat and area ratio; the convergent section is schematic. Exit conditions come from the solver\'s equilibrium expansion.',
        rows: [['Area ratio', f3(motor.area_ratio)], ['Exit diameter', L_(2 * re)], ['Exit Mach now', f3(p.exit_mach ?? 0)], ['Exit velocity now', `${f3(p.exit_velocity_m_s ?? 0)} m/s`],
          ['Exit pressure now', P_(p.exit_pressure_Pa)], ['Ambient', P_(res.ambient_pressure_Pa)], ['Now', burning ? regime(p.exit_pressure_Pa, res.ambient_pressure_Pa) : 'not firing']]};
      if (id === 'plume') return plumeInfo(jetShape({re, pc: p.chamber_pressure_Pa || 1, pe: p.exit_pressure_Pa || 1, pa: res.ambient_pressure_Pa, gamma: p.chamber_gamma ?? 1.2, me: p.exit_mach ?? 3}), p.exit_pressure_Pa, res.ambient_pressure_Pa, burning);
      return STAND_INFO(p.thrust_N, peakF, [['Total impulse', `${f3(res.total_impulse_Ns)} N s`]])[id];
    },
  };
}

export function buildElectric(th, res, mats, cut) {
  const root = new THREE.Group();
  const K = makeKit(root);
  const D = 0.1;                                                       // schematic: 100 mm class, not a specification
  const labels = [];
  const pol = (a) => [Math.cos(a), Math.sin(a)];
  let plume, stand;
  if (th.kind === 'hall') {
    const ro = D / 2, ri = D * 0.3, depth = D * 0.25;
    K.add('body', new THREE.Mesh(lathe([[ro * 1.35, 0.0], [ro * 1.35, -depth * 1.6], [ri * 0.6, -depth * 1.6], [ri * 0.6, 0.0]], cut), mats.dark));
    const ch = new THREE.Group();
    if (cut) {
      ch.add(cutFaces([[ro * 1.06, 0.002], [ro * 1.06, -depth]], [[ro, 0.002], [ro, -depth]], mats.ceramic));
      ch.add(cutFaces([[ri, 0.002], [ri, -depth]], [[ri * 0.94, 0.002], [ri * 0.94, -depth]], mats.ceramic));
    }
    ch.add(new THREE.Mesh(lathe([[ro, 0.002], [ro, -depth], [ro * 1.06, -depth], [ro * 1.06, 0.002]], cut), mats.ceramic),
      new THREE.Mesh(lathe([[ri, 0.002], [ri, -depth], [ri * 0.94, -depth], [ri * 0.94, 0.002]], cut), mats.ceramic));
    K.add('channel', ch, [0, 0, 0.9 * D]);
    K.add('anode', new THREE.Mesh(lathe([[ri, -depth * 0.95], [ro, -depth * 0.95], [ro, -depth], [ri, -depth]], cut), mats.copper), [0, 0, 0.45 * D]);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      if (cut && Math.cos(a) > 0 && Math.sin(a) > 0) continue;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.09, D * 0.09, depth * 1.4, 24), mats.copper);
      c.rotation.x = Math.PI / 2;
      const [x, y] = pol(a);
      c.position.set(x * ro * 1.55, y * ro * 1.55, -depth * 0.8);
      K.add('coils', c, [x * 0.5 * D, y * 0.5 * D, 0]);
    }
    const cat = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.05, D * 0.05, D * 0.5, 20), mats.grid);
    cat.rotation.z = Math.PI / 2;
    cat.position.set(0, ro * 1.35 + D * 0.05, -depth * 0.3);
    K.add('cathode', cat, [0, 0.6 * D, 0.3 * D]);
    plume = beamPlume({kind: 'hall', D, ro, ri});
    stand = pedestalStand({r: ro * 1.35, zBack: -depth * 1.6, M: standMaterials()});
    labels.push({name: 'Discharge channel', at: new THREE.Vector3(0, ro, 0), part: 'channel'},
      {name: 'Magnet coils', at: new THREE.Vector3(0, -ro * 1.55, -depth), part: 'coils'},
      {name: 'Cathode', at: new THREE.Vector3(0, ro * 1.35 + D * 0.05, -depth * 0.3), part: 'cathode'},
      {name: 'Anode', at: new THREE.Vector3(0, -(ro + ri) / 2, -depth), part: 'anode'});
  } else {
    const Rc = D / 2, L = D * 0.9;
    K.add('chamber', new THREE.Mesh(lathe([[Rc * 0.3, -L], [Rc, -L * 0.8], [Rc, 0], [Rc * 1.08, 0], [Rc * 1.08, -L * 0.8], [Rc * 0.35, -L * 1.02]], cut), mats.dark));
    const tex = holes();
    [[0.004, 0.9, 0.35], [0.010, 0.86, 0.7]].forEach(([z, m, dz]) => {
      const disc = new THREE.Mesh(new THREE.RingGeometry(0, Rc * m, 64, 1, cut ? Math.PI / 2 : 0, cut ? TAU * 0.75 : TAU),
        new THREE.MeshStandardMaterial({color: '#7d828a', metalness: 0.85, roughness: 0.4, alphaMap: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide}));
      disc.position.z = z;
      K.add('grids', disc, [0, 0, dz * D]);
    });
    const neu = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.04, D * 0.04, D * 0.4, 20), mats.grid);
    neu.rotation.z = Math.PI / 2;
    neu.position.set(0, Rc * 1.08 + D * 0.04, -D * 0.12);
    K.add('neutraliser', neu, [0, 0.6 * D, 0.3 * D]);
    plume = beamPlume({kind: 'ion', D, ro: Rc, ri: 0});
    stand = pedestalStand({r: Rc * 1.08, zBack: -L * 1.02, M: standMaterials()});
    labels.push({name: 'Discharge chamber', at: new THREE.Vector3(0, Rc, -L * 0.5), part: 'chamber'},
      {name: 'Ion optics (grids)', at: new THREE.Vector3(0, -Rc * 0.8, 0.01), part: 'grids'},
      {name: 'Neutraliser', at: new THREE.Vector3(0, Rc * 1.08 + D * 0.04, -D * 0.12), part: 'neutraliser'});
  }
  K.add('beam', plume.group);
  K.add(null, stand.group);
  stand.group.traverse((o) => o.isMesh && (o.userData.part = 'tstand'));
  K.hideWhenOpen(stand.group, plume.group);
  labels.push(...stand.labels.map((l) => ({...l, part: 'stand'})));
  // brightness rises with the solved input power (visual)
  const level = Math.min(0.75, 0.3 + 0.45 * Math.sqrt(res.power_W / 5000));
  const V = `${f3(th.voltage_V)} V`, I = `${f3(th.current_A)} A`;
  const hall = th.kind === 'hall';
  const INFO = {
    body: {name: 'Body and magnetic circuit', text: 'Iron pole pieces and housing that shape a radial magnetic field across the channel exit. The field traps electrons there, and they ionise the xenon flowing out of the channel.',
      rows: [['Discharge voltage', V], ['Discharge current', I], ['Input power', `${f3(res.power_W)} W`]]},
    channel: {name: 'Discharge channel', text: 'Annular ceramic channel. Ions born near the exit are accelerated out by the axial electric field between the anode and the electron cloud.',
      rows: [['Ion velocity', `${f3(res.ion_velocity_m_s / 1000)} km/s`], ['Beam current', `${f3(res.beam_current_A)} A`], ['Thrust', N_(res.thrust_N)]]},
    anode: {name: 'Anode and gas distributor', text: 'Positive electrode at the channel floor; the xenon is fed in through it.',
      rows: [['Discharge voltage', V], ['Propellant flow', `${f3(res.mass_flow_kg_s * 1e6)} mg/s`]]},
    coils: {name: 'Magnet coils', text: 'Drive the magnetic circuit. Their size and number here are schematic.', rows: []},
    cathode: {name: 'Hollow cathode', text: 'Emits electrons: some run upstream to sustain the discharge, the rest join the ion beam so it leaves electrically neutral.',
      rows: [['Beam current', `${f3(res.beam_current_A)} A`]]},
    chamber: {name: 'Discharge chamber', text: 'Xenon is ionised here by electrons from a hollow cathode inside, held off the walls by magnets.',
      rows: [['Propellant flow', `${f3(res.mass_flow_kg_s * 1e6)} mg/s`], ['Ion flow', `${f3(res.ion_mass_flow_kg_s * 1e6)} mg/s`], ['Input power', `${f3(res.power_W)} W`]]},
    grids: {name: 'Ion optics', text: 'Two perforated grids. The screen grid holds the plasma back; the accelerator grid sets up the field that pulls the ions out through the holes at the beam voltage.',
      rows: [['Beam voltage', V], ['Beam current', I], ['Ion velocity', `${f3(res.ion_velocity_m_s / 1000)} km/s`], ['Thrust factor', f3(res.thrust_factor)]]},
    neutraliser: {name: 'Neutraliser', text: 'A hollow cathode beside the grids that adds electrons to the ion beam so the spacecraft does not charge up.',
      rows: [['Beam current', I]]},
    beam: {name: hall ? 'Plume' : 'Ion beam', text: 'Fast xenon ions leaving the thruster. The shape is schematic; the figures are the solver\'s at this operating point.',
      rows: [['Thrust', N_(res.thrust_N)], ['Isp', `${f3(res.isp_s)} s`], ['Efficiency', `${f3(res.efficiency * 100)} %`], ['Thrust per power', `${f3(res.thrust_per_power_mN_kW)} mN/kW`]]},
    tstand: {name: 'Thrust stand', text: 'Electric thrusters are fired inside vacuum chambers on sensitive thrust stands, since their thrust is millinewtons. This one is schematic.',
      rows: [['Thrust to measure', N_(res.thrust_N)]]},
  };
  return {
    root, duration: 0, labels,
    explode: (e) => K.explode(e),
    labelAt: (l) => K.labelAt(l), moves: K.moves, how: K.how, plume,
    pose(time, wall) {
      plume.update({strength: level, t: wall});
      return null;
    },
    info: (id) => INFO[id],
  };
}

function holes() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#000';
  for (let i = 0; i < 22; i++) for (let j = 0; j < 22; j++) {
    x.beginPath();
    x.arc(6 + i * 11.6 + (j % 2) * 5.8, 6 + j * 10, 3.6, 0, TAU);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/** linear interpolation of a solver curve at time t (clamped) */
export function interp(curve, t) {
  if (t <= curve[0].time_s) return curve[0];
  const last = curve[curve.length - 1];
  if (t >= last.time_s) return {...last, thrust_N: 0, chamber_pressure_Pa: 0};
  let lo = 0, hi = curve.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid].time_s <= t) lo = mid;
    else hi = mid;
  }
  const a = curve[lo], b = curve[hi];
  const f = (t - a.time_s) / (b.time_s - a.time_s);
  const out = {};
  for (const k in a) out[k] = typeof a[k] === 'number' ? a[k] + (b[k] - a[k]) * f : a[k];
  return out;
}
