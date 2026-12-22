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

export const ACCENT = '#a78bfa';
const TAU = Math.PI * 2;

export function materials() {
  const M = (o) => new THREE.MeshStandardMaterial({side: THREE.DoubleSide, ...o});
  return {
    caseM: M({color: '#9aa1ab', metalness: 0.85, roughness: 0.42, envMapIntensity: 0.6}),
    caseIn: M({color: '#3b3f46', metalness: 0.3, roughness: 0.8}),
    dark: M({color: '#2a2d33', metalness: 0.7, roughness: 0.5}),
    nozzle: M({color: '#2f3136', metalness: 0.55, roughness: 0.55}),
    throat: M({color: '#6b4a3a', metalness: 0.2, roughness: 0.7}),
    grainPBAN: M({color: '#8a7c6a', metalness: 0, roughness: 0.92}),
    grainAPCP: M({color: '#6e6f73', metalness: 0.05, roughness: 0.85}),
    grainKNSU: M({color: '#d8cfb8', metalness: 0, roughness: 0.75}),
    paraffin: M({color: '#e8e2cf', metalness: 0, roughness: 0.55}),
    htpb: M({color: '#3a3633', metalness: 0, roughness: 0.9}),
    tank: M({color: '#c9ced6', metalness: 0.75, roughness: 0.32, envMapIntensity: 0.6}),
    copper: M({color: '#b8734a', metalness: 0.9, roughness: 0.35}),
    ceramic: M({color: '#ece8e0', metalness: 0, roughness: 0.6}),
    grid: M({color: '#55595f', metalness: 0.8, roughness: 0.4}),
    burn: new THREE.MeshBasicMaterial({color: '#ff9a3c', side: THREE.DoubleSide, transparent: true, opacity: 0.9}),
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

// ---------------------------------------------------------------- plume
function plumeMesh(re, len, color) {
  const g = new THREE.ConeGeometry(re * 1.25, len, 48, 1, true);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -len / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: {uI: {value: 1}, uC: {value: new THREE.Color(color)}, uT: {value: 0}, uL: {value: len}},
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP=position; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform float uI; uniform vec3 uC; uniform float uT; uniform float uL; varying vec3 vP; varying vec3 vN; varying vec3 vV;' +
      'void main(){ float s=clamp(-vP.z/uL,0.,1.); float f=pow(abs(dot(vN,vV)),1.5); float flick=0.9+0.1*sin(uT*37.);' +
      ' float a=0.4*uI*f*pow(1.-s,3.)*flick; gl_FragColor=vec4(uC*a*1.3,a); }',
  });
  const m = new THREE.Mesh(g, mat);
  m.layers.enable(1);
  return m;
}

// ---------------------------------------------------------------- builders
/** each builder returns {root, pose(state), labels: [{name, at: Vector3}], len} */
export function buildSolid(motor, res, mats, cut) {
  const root = new THREE.Group();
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
  root.add(new THREE.Mesh(lathe(casePts.map(([r, z]) => [r + t, z]), cut), mats.caseM));
  root.add(new THREE.Mesh(lathe(casePts, cut), mats.caseIn));
  const rt = motor.throat_diameter_m / 2;
  const re = rt * Math.sqrt(motor.area_ratio);
  const noz = nozzleMesh(R * 0.55, rt, re, zBot - R * 0.3, motor.half_angle_deg ?? 15, t * 1.2, mats, cut);
  root.add(noz.group);
  // grains
  const gm = {PBAN: mats.grainPBAN, APCP: mats.grainAPCP, KNSU: mats.grainKNSU}[motor.propellant] ?? mats.grainAPCP;
  const centres = [];
  let z = zTop;
  for (const s of segs) {
    centres.push(z - s.length / 2);
    z -= s.length + gap;
  }
  const grains = segs.map((s, i) => {
    const m = new THREE.Mesh(grainGeometry(s, 0, cut) ?? new THREE.BufferGeometry(), gm);
    m.position.z = centres[i];
    m.castShadow = true;
    root.add(m);
    return m;
  });
  // burning surface glow: a thin bright skin just inside each port
  const plume = plumeMesh(re, Math.max(re * 9, Ltot * 0.35), '#ffb066');
  plume.position.z = noz.ze;
  root.add(plume);
  let lastW = -1;
  const curve = res.curve;
  const tB = res.burn_time_s;
  const peakF = res.peak_thrust_N;
  return {
    root, len: Ltot + R * 0.75 + (zBot - R * 0.3 - noz.ze), duration: tB,
    labels: [
      {name: 'Case', at: new THREE.Vector3(0, R + t, zTop * 0.6)},
      {name: 'Propellant grain', at: new THREE.Vector3(0, R * 0.8, centres[0])},
      {name: 'Throat', at: new THREE.Vector3(0, -rt, noz.zt)},
      {name: 'Nozzle', at: new THREE.Vector3(0, -re, noz.ze)},
    ],
    pose(time) {
      const p = interp(curve, time);
      if (Math.abs(p.web_m - lastW) > 0.002 * segs[0].outer_diameter || (p.web_m === 0 && lastW !== 0)) {
        lastW = p.web_m;
        segs.forEach((s, i) => {
          const g = grainGeometry(s, p.web_m, cut);
          grains[i].geometry.dispose();
          grains[i].geometry = g ?? new THREE.BufferGeometry();
        });
      }
      plume.material.uniforms.uI.value = time < tB ? Math.max(0.08, p.thrust_N / peakF) : 0;
      plume.material.uniforms.uT.value = time;
      return p;
    },
  };
}

export function buildHybrid(motor, res, mats, cut) {
  const root = new THREE.Group();
  const R = motor.grain_outer_diameter_m / 2;
  const t = Math.max(0.002, R * 0.05);
  const Lg = motor.grain_length_m;
  const pre = R * 0.8, post = R * 1.0;
  const zTop = Lg / 2 + pre;
  const zBot = -Lg / 2 - post;
  // combustion chamber case
  const casePts = [[R * 0.35, zTop + R * 0.15], [R, zTop], [R, zBot], [R * 0.6, zBot - R * 0.25]];
  root.add(new THREE.Mesh(lathe(casePts.map(([r, z]) => [r + t, z]), cut), mats.caseM));
  root.add(new THREE.Mesh(lathe(casePts, cut), mats.caseIn));
  // injector plate
  const inj = new THREE.Mesh(lathe([[0, zTop - t], [R * 0.98, zTop - t], [R * 0.98, zTop - 3 * t], [0, zTop - 3 * t]], cut), mats.copper);
  root.add(inj);
  // fuel grain
  const fm = motor.propellants.includes('PARAFFIN') ? mats.paraffin : mats.htpb;
  const seg = {kind: 'tube', outer_diameter: 2 * R, length: Lg, core_diameter: motor.port_diameter_m, inhibit_ends: true};
  const grain = new THREE.Mesh(grainGeometry(seg, 0, cut), fm);
  grain.castShadow = true;
  root.add(grain);
  // oxidiser tank above: volume from the oxidiser mass at 750 kg/m^3, schematic length-to-diameter of 4
  const V = motor.ox_mass_kg / 750;
  const Rt = Math.cbrt(V / (8 * Math.PI));                           // cylinder of length 8 Rt (L/D 4)
  const Lt = 8 * Rt;
  const zt0 = zTop + R * 0.6;
  const dome = (z0, dir) => Array.from({length: 9}, (_, i) => {
    const a = (Math.PI / 2) * (i / 8);
    return [Rt * Math.sin(a), z0 + dir * Rt * 0.5 * Math.cos(a)];
  });
  const tankPts = [...dome(zt0 + Rt * 0.5, -1), ...dome(zt0 + Rt * 0.5 + Lt, 1).reverse()];
  root.add(new THREE.Mesh(lathe(tankPts, cut), mats.tank));
  // feed line and valve
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.08, R * 0.08, zt0 - zTop + R * 0.1, 16), mats.caseM);
  feed.rotation.x = Math.PI / 2;
  feed.position.z = (zt0 + zTop) / 2;
  root.add(feed);
  const valve = new THREE.Mesh(new THREE.BoxGeometry(R * 0.35, R * 0.35, R * 0.25), mats.dark);
  valve.position.z = (zt0 + zTop) / 2;
  root.add(valve);
  const rt = motor.throat_diameter_m / 2;
  const re = rt * Math.sqrt(motor.area_ratio);
  const noz = nozzleMesh(R * 0.6, rt, re, zBot - R * 0.25, 15, t * 1.2, mats, cut);
  root.add(noz.group);
  const plume = plumeMesh(re, Math.max(re * 9, Lg * 0.6), '#ff8a4c');
  plume.position.z = noz.ze;
  root.add(plume);
  const curve = res.curve;
  const tB = res.burn_time_s;
  const peakF = res.peak_thrust_N;
  let lastD = -1;
  return {
    root, len: zt0 + Lt + Rt - noz.ze, duration: tB,
    labels: [
      {name: 'Oxidiser tank', at: new THREE.Vector3(0, Rt, zt0 + Lt * 0.5)},
      {name: 'Valve', at: new THREE.Vector3(0, R * 0.2, (zt0 + zTop) / 2)},
      {name: 'Injector', at: new THREE.Vector3(0, R, zTop - 2 * t)},
      {name: 'Fuel grain', at: new THREE.Vector3(0, R * 0.8, 0)},
      {name: 'Nozzle', at: new THREE.Vector3(0, -re, noz.ze)},
    ],
    pose(time) {
      const p = interp(curve, time);
      if (Math.abs(p.port_diameter_m - lastD) > 0.002 * R) {
        lastD = p.port_diameter_m;
        grain.geometry.dispose();
        grain.geometry = grainGeometry({...seg, core_diameter: p.port_diameter_m}, 0, cut) ?? new THREE.BufferGeometry();
      }
      plume.material.uniforms.uI.value = time < tB ? Math.max(0.08, p.thrust_N / peakF) : 0;
      plume.material.uniforms.uT.value = time;
      return p;
    },
  };
}

export function buildElectric(th, res, mats, cut) {
  const root = new THREE.Group();
  const D = 0.1;                                                       // schematic: 100 mm class, not a specification
  const labels = [];
  let plume;
  if (th.kind === 'hall') {
    const ro = D / 2, ri = D * 0.3, depth = D * 0.25;
    // body and magnetic circuit
    root.add(new THREE.Mesh(lathe([[ro * 1.35, 0.0], [ro * 1.35, -depth * 1.6], [ri * 0.6, -depth * 1.6], [ri * 0.6, 0.0]], cut), mats.dark));
    // ceramic discharge channel walls
    root.add(new THREE.Mesh(lathe([[ro, 0.002], [ro, -depth], [ro * 1.06, -depth], [ro * 1.06, 0.002]], cut), mats.ceramic));
    root.add(new THREE.Mesh(lathe([[ri, 0.002], [ri, -depth], [ri * 0.94, -depth], [ri * 0.94, 0.002]], cut), mats.ceramic));
    // anode at the channel floor
    root.add(new THREE.Mesh(lathe([[ri, -depth * 0.95], [ro, -depth * 0.95], [ro, -depth], [ri, -depth]], cut), mats.copper));
    // outer coils
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      if (cut && Math.cos(a) > 0 && Math.sin(a) > 0) continue;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.09, D * 0.09, depth * 1.4, 24), mats.copper);
      c.rotation.x = Math.PI / 2;
      c.position.set(Math.cos(a) * ro * 1.55, Math.sin(a) * ro * 1.55, -depth * 0.8);
      root.add(c);
    }
    // cathode beside the exit
    const cat = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.05, D * 0.05, D * 0.5, 20), mats.grid);
    cat.rotation.z = Math.PI / 2;
    cat.position.set(0, ro * 1.35 + D * 0.05, -depth * 0.3);
    root.add(cat);
    // annular plume
    const g = new THREE.CylinderGeometry(ro * 2.6, (ro + ri) * 0.5, D * 1.8, 64, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, D * 0.9);
    plume = glow(g, '#8a7dff');
    labels.push({name: 'Discharge channel', at: new THREE.Vector3(0, ro, 0)},
      {name: 'Magnet coils', at: new THREE.Vector3(0, -ro * 1.55, -depth)},
      {name: 'Cathode', at: new THREE.Vector3(0, ro * 1.35 + D * 0.05, -depth * 0.3)},
      {name: 'Anode', at: new THREE.Vector3(0, -(ro + ri) / 2, -depth)});
  } else {
    const Rc = D / 2, L = D * 0.9;
    root.add(new THREE.Mesh(lathe([[Rc * 0.3, -L], [Rc, -L * 0.8], [Rc, 0], [Rc * 1.08, 0], [Rc * 1.08, -L * 0.8], [Rc * 0.35, -L * 1.02]], cut), mats.caseM));
    // two grids: perforated discs drawn with a hole pattern texture
    const tex = holes();
    for (const [z, m] of [[0.004, 0.9], [0.010, 0.86]]) {
      const disc = new THREE.Mesh(new THREE.RingGeometry(0, Rc * m, 64, 1, cut ? Math.PI / 2 : 0, cut ? TAU * 0.75 : TAU),
        new THREE.MeshStandardMaterial({color: '#7d828a', metalness: 0.85, roughness: 0.4, alphaMap: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide}));
      disc.position.z = z;
      root.add(disc);
    }
    // neutraliser
    const neu = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.04, D * 0.04, D * 0.4, 20), mats.grid);
    neu.rotation.z = Math.PI / 2;
    neu.position.set(0, Rc * 1.08 + D * 0.04, -D * 0.12);
    root.add(neu);
    const g = new THREE.CylinderGeometry(Rc * 1.5, Rc * 0.86, D * 2.2, 64, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, D * 1.11);
    plume = glow(g, '#6fa8ff');
    labels.push({name: 'Discharge chamber', at: new THREE.Vector3(0, Rc, -L * 0.5)},
      {name: 'Ion optics (grids)', at: new THREE.Vector3(0, -Rc * 0.8, 0.01)},
      {name: 'Neutraliser', at: new THREE.Vector3(0, Rc * 1.08 + D * 0.04, -D * 0.12)});
  }
  root.add(plume);
  const level = Math.min(1, 0.35 + 0.65 * Math.sqrt(res.power_W / 5000));
  return {
    root, len: D * 3, duration: 0, labels,
    pose(time) {
      plume.material.uniforms.uI.value = level;
      plume.material.uniforms.uT.value = time;
      return null;
    },
  };
}

function glow(geo, color) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: {uI: {value: 1}, uC: {value: new THREE.Color(color)}, uT: {value: 0}},
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP=position; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform float uI; uniform vec3 uC; uniform float uT; varying vec3 vP; varying vec3 vN; varying vec3 vV;' +
      'void main(){ float s=clamp(vP.z/0.22,0.,1.); float f=pow(abs(dot(vN,vV)),1.2); float a=uI*f*pow(1.-s,1.6)*(0.92+0.08*sin(uT*7.+vP.z*90.));' +
      ' gl_FragColor=vec4(uC*a*1.4,a); }',
  });
  const m = new THREE.Mesh(geo, mat);
  m.layers.enable(1);
  return m;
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
