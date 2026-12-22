// The rocket engine built from code, sized from one makeRocket() layout: the thrust chamber and bell on the contour
// the solver's throat and exit give, with its copper liner and jacket, tube-wall or channel-wall cooling and any
// nozzle extension; the injector (coaxial elements, a pintle or a baffled face) under its dome; the turbopumps with
// inducers, impellers, volutes and turbine rows, sized from the pump pressure rise and shaft speed; preburners or the
// gas generator; the propellant lines, valves and coolant manifolds; the gimbal and its actuators; a test stand; the
// gas itself as tracers moving at the solver's velocities; and the plume, whose shape and shock diamonds follow the
// exit-to-ambient pressure ratio.
//
// update(t) poses everything for simulated time t (seconds): every turbopump turns at its own speed, the tracers'
// positions are a pure function of t.
import * as THREE from 'three';
import {blackbody, bladeGeometry, glowIntensity, instances, revolve, ringOf, roundedBox} from './detail.js';
import {mod} from './kin.js';
import {alloy} from '../shared/alloys.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
import {newHow, shares} from '../shared/explode.js';
export const ACCENT = '#a99be0';

export const LAYERS = [
  {id: 'casing', name: 'Thrust chamber and nozzle'},
  {id: 'injector', name: 'Injector and dome'},
  {id: 'rotor', name: 'Turbopumps'},
  {id: 'combustor', name: 'Preburners and gas generator'},
  {id: 'dress', name: 'Lines, valves and manifolds'},
  {id: 'gimbal', name: 'Gimbal and actuators'},
  {id: 'flow', name: 'Propellant and gas flow'},
  {id: 'plume', name: 'Exhaust plume'},
  {id: 'stand', name: 'Test stand'},
];

const phys = (o) => new THREE.MeshPhysicalMaterial({envMapIntensity: 1, ...o});
const tube = (pts, r, seg = 64) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), seg, r, 12, false);

export function buildEngine(R) {
  const D = R.D;
  const rt = R.rt;
  const rc = R.rc;
  const hw = R.hw;
  const root = new THREE.Group();
  const cutMats = new Set();
  const hot = [];
  const movers = [];
  const rotors = [];
  const CUT = R.cut ?? 'cutaway';
  const KEEP = CUT === 'solid' ? null : CUT === 'half' ? [Math.PI / 2, Math.PI] : [Math.PI / 2, 1.5 * Math.PI];
  const keep = (a) => !KEEP || mod(a - KEEP[0], TAU) <= KEEP[1] + 1e-9;
  const DET = R.detail ?? 1;
  const segs = (n) => Math.max(24, Math.round(n * DET));
  const lc = (pts, seg0 = 128) => {
    const seg = segs(seg0);
    const g = KEEP ? revolve(pts, seg, KEEP[0] + Math.PI / 2, KEEP[1]) : revolve(pts, seg);
    g.userData.profile = pts;
    return g;
  };
  const lw = (pts, seg0 = 96) => revolve(pts, segs(seg0)); // a whole lathe, for rotating parts
  const torusC = (r, tr, ts = 10, n = 96) => {
    const g = new THREE.TorusGeometry(r, tr, ts, segs(n), KEEP ? KEEP[1] : TAU);
    if (KEEP) g.rotateZ(KEEP[0]);
    return g;
  };

  // ------------------------------------------------------------ materials
  const cut = (m) => {
    m.userData.cut = true;
    m.side = THREE.DoubleSide;
    cutMats.add(m);
    return m;
  };
  const DS = THREE.DoubleSide;
  const cryo = R.ox === 'LOX' || R.fuel === 'LH2' || R.fuel === 'LCH4';
  const mat = {
    liner: cut(alloy('bronze', {repeat: [30, 4]})),
    jacket: cut(alloy('inconel718', {repeat: [30, 4]})),
    tubes: alloy('stainlessHot', {repeat: [1, 6], side: DS}),
    nozzle: cut(alloy('inconel718', {repeat: [40, 6]})),
    ext: cut(alloy('cmc', {repeat: [30, 8]})),
    dome: cut(alloy('inconel718', {repeat: [16, 4]})),
    face: cut(alloy('bronze', {repeat: [6, 6]})),
    element: alloy('steel', {repeat: [1, 2]}),
    housing: cut(alloy('alCast', {repeat: [10, 3]})),
    hotHousing: cut(alloy('stainlessHot', {repeat: [10, 3]})),
    impeller: alloy('ti64', {repeat: [1, 2], side: DS}),
    turbine: alloy('inconel718', {repeat: [1, 2], side: DS}),
    shaft: alloy('steel', {repeat: [1, 6]}),
    vessel: cut(alloy('stainlessHot', {repeat: [8, 3]})),
    pipe: alloy('steel', {repeat: [1, 10]}),
    frost: phys({color: '#e9eef4', metalness: 0, roughness: 0.92, sheen: 0.5, sheenColor: '#ffffff'}),
    valve: alloy('alMachined', {repeat: [2, 2]}),
    actuator: alloy('paintBlack', {repeat: [2, 2]}),
    gimbal: alloy('steel', {repeat: [2, 2]}),
    stand: alloy('paintGrey', {repeat: [2, 2]}),
    bolt: alloy('steel'),
  };
  // radiation-cooled carbon runs near 1,400 K in vacuum and glows; the turbine-exhaust-cooled F-1 extension does not
  const extHot = hw.extension_from_eps && R.fuel === 'LH2';
  if (extHot) {
    mat.ext.emissive = blackbody(1450, new THREE.Color());
    mat.ext.emissiveIntensity = 0.55;
  }
  mat.liner.userData.T = 750;
  mat.tubes.userData.T = 700;
  mat.turbine.userData.T = R.cyc?.turbines?.[0]?.inlet_K ?? 900;

  // ------------------------------------------------------------ fire: the same additive flame shader as JetLab
  const flames = [];
  const rampTex = (Tof, rgb = null) => {
    const N = 96;
    const data = new Float32Array(N * 4);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      if (rgb) {
        data.set([...rgb(i / (N - 1)), 1], i * 4);
        continue;
      }
      const T = Tof(i / (N - 1));
      blackbody(Math.max(900, T), c);
      const k = T < 900 ? 0 : 0.25 + 0.4 * Math.log10(1 + glowIntensity(T, 1300));
      data.set([c.r * k, c.g * k, c.b * k, 1], i * 4);
    }
    const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const FLAME_VS = `varying vec3 vL; varying vec3 vN; varying vec3 vV;
    void main() { vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal);
      vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const FLAME_FS = `uniform sampler2D uRamp; uniform float uT, uZ0, uZ1, uV, uK, uS, uCell, uCells, uG;
    varying vec3 vL; varying vec3 vN; varying vec3 vV;
    float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vn(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
                 mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    float fbm(vec3 p) { float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
    void main() {
      float u = clamp((uZ0 - vL.z) / (uZ0 - uZ1), 0.0, 1.0);
      vec3 q = vec3(vL.x, vL.y, vL.z + uT * uV) / uK;
      float n = fbm(q);
      float edge = abs(dot(normalize(vN), normalize(vV)));
      float a = uS * pow(edge, 1.3) * (0.25 + 1.3 * n * n) * smoothstep(0.0, 0.04, u) * (1.0 - smoothstep(0.8, 1.0, u));
      if (uCells > 0.5) {
        float d = max(0.0, (uZ0 - vL.z) / uCell);
        float band = pow(0.5 + 0.5 * cos(6.2831853 * d), 8.0);
        a *= (0.35 + 2.4 * band * exp(-d / uCells));
      }
      gl_FragColor = vec4(texture2D(uRamp, vec2(u, 0.5)).rgb * a * uG, 1.0);
    }`;
  const flameMat = (Tof, z0, z1, V, strength = 1, cells = null, rgb = null, K = 0.07 * D) => {
    const m = new THREE.ShaderMaterial({
      uniforms: {uRamp: {value: rampTex(Tof, rgb)}, uT: {value: 0}, uZ0: {value: z0}, uZ1: {value: z1}, uV: {value: V}, uK: {value: K}, uS: {value: strength},
        uCell: {value: cells?.spacing ?? 1}, uCells: {value: cells ? cells.n : 0}, uG: {value: 1}},
      vertexShader: FLAME_VS,
      fragmentShader: FLAME_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    flames.push(m);
    return m;
  };

  // ------------------------------------------------------------ groups: one per layer and module, for the explode
  const layer = {};
  for (const L of LAYERS) {
    layer[L.id] = new THREE.Group();
    root.add(layer[L.id]);
  }
  const explodable = [];
  const groups = new Map();
  // The explode is an assembly drawing taken apart in order: each group moves by v when fully exploded, starting
  // once the explode passes its delay d, eased, so the gimbal and dome lift first, then the nozzle drops, then the
  // turbopumps swing out and come apart along their own shafts.
  const grp = (lay, key, v = new V3(), d = 0) => {
    const id = `${lay}/${key}`;
    if (!groups.has(id)) {
      const g = new THREE.Group();
      layer[lay].add(g);
      explodable.push({g, v, d});
      groups.set(id, g);
    }
    return groups.get(id);
  };
  /** a group inside another that moves by v (in its parent's frame) once the explode passes d */
  const sub = (parent, v, d) => {
    const g = new THREE.Group();
    parent.add(g);
    explodable.push({g, v, d});
    return g;
  };
  // plumbing, gas and plume join parts that pull apart, so they fade out as the engine opens
  const fades = [];
  const part = (obj, id, meta = {}) => {
    obj.userData.pick = {id, meta};
    return obj;
  };
  const add = (g, obj, id, meta) => {
    g.add(id ? part(obj, id, meta) : obj);
    return obj;
  };
  const mesh = (geo, m) => new THREE.Mesh(geo, m);
  const addFlame = (g, geo, m, id = 'flame', meta = {}) => {
    const f = add(g, mesh(geo, m), id, meta);
    f.userData.spark = true;
    f.renderOrder = 5;
    hot.push(f);
    return f;
  };

  // ------------------------------------------------------------ the thrust chamber(s)
  const pts = R.pts;
  const zinj = R.zinj;
  const zExit = -R.Ln;
  const zAt = (eps) => {
    // the z (below the throat) where the bell reaches an area ratio
    const r = rt * Math.sqrt(eps);
    for (let i = 1; i < pts.length; i++) if (pts[i][1] < 0 && pts[i][0] >= r) return pts[i][1];
    return zExit;
  };
  const tC = 0.06 * rc + 0.006; // liner plus jacket, chamber
  const tN = 0.025 * rt + 0.004; // nozzle wall
  const tube = hw.nozzle === 'tube';
  const zSplit = tube ? zAt(Math.min(5, R.eps * 0.5)) : zAt(Math.min(4, R.eps * 0.5));
  const zExt = hw.extension_from_eps && hw.extension_from_eps < R.eps ? zAt(hw.extension_from_eps) : null;
  const zRegenEnd = zExt ?? zExit;
  const seg = (z0, z1) => pts.filter(([, z]) => z <= z0 + 1e-9 && z >= z1 - 1e-9);
  const rAt = R.rAt;
  /** a closed wall profile between two axial positions: the inner contour, then the outer offset back up */
  const wallProfile = (z0, z1, t0, t1 = t0, inset = 0) => {
    const inner = [[rAt(z0) + inset, z0], ...seg(z0, z1).filter(([, z]) => z < z0 - 1e-6 && z > z1 + 1e-6).map(([r, z]) => [r + inset, z]), [rAt(z1) + inset, z1]];
    const t = (z) => t0 + ((t1 - t0) * (z0 - z)) / (z0 - z1 || 1);
    const outer = inner.slice().reverse().map(([r, z]) => [r + t(z), z]);
    return [...inner, ...outer, inner[0]];
  };
  const chamberCentres = R.nCh > 1 ? [new V3(-1.08 * R.re, 0, 0), new V3(1.08 * R.re, 0, 0)] : [new V3()];
  const tubeCount = Math.round((hw.tubes ?? 180) * (DET < 1 ? 0.6 : 1));

  // A tube-wall nozzle: brazed tubes, each one's width growing with the bell's circumference, drawn as one surface
  // whose radius rises over every tube's crown and dips into the braze joint between them.
  const tubeWall = (z0, z1, N) => {
    const nz = Math.max(40, Math.round(140 * DET));
    const per = 8;
    const arc0 = KEEP ? KEEP[0] : 0;
    const arcL = KEEP ? KEEP[1] : TAU;
    const nt = Math.max(8, Math.round((N * arcL) / TAU) * per);
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= nz; i++) {
      const z = z0 + ((z1 - z0) * i) / nz;
      const r0 = rAt(z) + 0.004 * rt;
      const a = (Math.PI * r0) / N; // tube radius: N tubes round the circumference
      for (let j = 0; j <= nt; j++) {
        const th = arc0 + (arcL * j) / nt;
        const f = (((th * N) / TAU) % 1 + 1) % 1;
        const bump = Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
        const r = r0 + a * (0.15 + bump);
        pos.push(r * Math.cos(th), r * Math.sin(th), z);
        uv.push(j / per, i / nz);
      }
    }
    for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) {
      const a = i * (nt + 1) + j;
      const b = a + nt + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  for (const [ci, cc] of chamberCentres.entries()) {
    const key = `ch${ci}`;
    // chamber: copper liner (the hot wall, with the coolant channels milled in it) inside a nickel jacket
    const gC = grp('casing', `${key}-chamber`, new V3(0, 0, 0));
    gC.position.copy(cc);
    add(gC, mesh(lc(wallProfile(zinj, zSplit, 0.45 * tC, 0.45 * tN)), mat.liner), 'liner', {ci});
    add(gC, mesh(lc(wallProfile(zinj, zSplit, 0.55 * tC, 0.6 * tN, 0.45 * tC)), mat.jacket), 'chamber', {ci});
    // coolant channels: ribs between the liner and jacket, shown in the section
    if (KEEP) {
      const nRib = Math.round(40 * DET);
      const ribPts = seg(zinj, zSplit);
      const rib = tubeGeo(ribPts.map(([r, z]) => new V3(0, r + 0.32 * tC, z)), 0.07 * tC);
      add(gC, ringOf(rib, mat.liner, nRib, 0, keep), 'channels', {ci});
    }
    // the nozzle below the joint: tube wall or a milled-channel shell
    const vNoz = new V3(0, 0, -(0.2 * R.Ln + 0.6 * rc));
    const gN = grp('casing', `${key}-nozzle`, vNoz, 0.08);
    gN.position.copy(cc);
    if (tube) {
      add(gN, mesh(tubeWall(zSplit, zRegenEnd, tubeCount), mat.tubes), 'tubes', {ci});
      add(gN, mesh(lc(wallProfile(zSplit, zRegenEnd, 0.004 * rt + 0.002)), mat.nozzle), 'nozzle', {ci});
    } else {
      add(gN, mesh(lc(wallProfile(zSplit, zRegenEnd, tN)), mat.nozzle), 'nozzle', {ci});
    }
    // stiffening hoops ("hat bands") down the bell
    for (const u of [0.3, 0.55, 0.8]) {
      const z = zSplit + (zRegenEnd - zSplit) * u;
      const r = rAt(z) + (tube ? (Math.PI * rAt(z)) / tubeCount * 1.3 : tN) + 0.012 * rt;
      add(gN, mesh(torusC(r, Math.max(0.006, 0.05 * rt), 6).translate(0, 0, z), mat.nozzle), 'hoop', {ci});
    }
    // the nozzle extension: carbon-carbon (radiation cooled) or, on the F-1, turbine-exhaust cooled
    if (zExt != null) {
      const gE = grp('casing', `${key}-ext`, new V3(0, 0, -(0.45 * R.Ln + 1.2 * rc)), 0.16);
      gE.position.copy(cc);
      const te = R.fuel === 'LH2' ? 0.004 * R.re + 0.003 : tN;
      const ext = add(gE, mesh(lc(wallProfile(zExt, zExit, te)), mat.ext), 'extension', {ci});
      if (extHot) hot.push(ext);
      add(gE, mesh(torusC(rAt(zExt) + te + Math.max(0.01, 0.07 * rt), Math.max(0.01, 0.07 * rt), 8).translate(0, 0, zExt), mat.nozzle), hw.gg_dump === 'extension' ? 'exhaust-manifold' : 'ext-flange', {ci});
    }
    // coolant manifolds: inlet at the bottom of the cooled section, outlet at the top of the chamber
    const gM = grp('dress', `${key}-man-in`, vNoz, 0.08);
    gM.position.copy(cc);
    const gMo = grp('dress', `${key}-man-out`);
    gMo.position.copy(cc);
    const rMan = Math.max(0.012, 0.11 * rt * Math.sqrt(hw.contraction ?? 3));
    const zInM = zRegenEnd + 1.2 * rMan;
    add(gM, mesh(torusC(rAt(zInM) + (tube ? (Math.PI * rAt(zInM)) / tubeCount * 1.2 : tN) + rMan, rMan, 10).translate(0, 0, zInM), mat.jacket), 'coolant-inlet', {ci});
    add(gMo, mesh(torusC(rc + tC + rMan * 0.9, rMan * 0.9, 10).translate(0, 0, zinj - 0.25 * rc), mat.jacket), 'coolant-outlet', {ci});

    // the gas inside: a glowing core from the injector face to the exit, at the temperatures along the expansion
    const gF = grp('casing', `${key}-gas`);
    gF.position.copy(cc);
    fades.push(gF);
    const inner = [[0.001, zinj - 0.02 * rc], ...pts.slice(1).map(([r, z]) => [r * 0.97, z]), [0.001, zExit]];
    const Tof = (u) => R.gasAt(zinj - 0.02 * rc - u * (zinj - 0.02 * rc - zExit)).T;
    addFlame(gF, lc(inner.filter((p, i, a) => i === 0 || p[1] < a[i - 1][1]), 96), flameMat(Tof, zinj, zExit, 0.35 * R.ch.exit_velocity_m_s, 0.5, null, null, 0.05 * D), 'core', {ci});

    // ------------------------------------------------------------ injector: faceplate, elements, dome
    const gI = grp('injector', `${key}-injector`, new V3(0, 0, 0.75 * rc), 0.05);
    gI.position.copy(cc);
    const gD = grp('injector', `${key}-dome`, new V3(0, 0, 1.7 * rc), 0);
    gD.position.copy(cc);
    const tf = 0.07 * rc;
    add(gI, mesh(lc([[0, zinj], [rc, zinj], [rc, zinj + tf], [0, zinj + tf], [0, zinj]], 96), mat.face), 'faceplate', {ci});
    const Rd = rc + tC;
    const domeH = 0.62 * Rd;
    const dome = [];
    for (let i = 0; i <= 12; i++) {
      const p = (Math.PI / 2) * (i / 12);
      dome.push([Rd * Math.cos(p), zinj + tf + domeH * Math.sin(p)]);
    }
    const tD = 0.05 * Rd;
    const domeIn = dome.map(([r, z]) => [Math.max(0, r - tD), z - (z - zinj - tf) * 0.08 - tD * 0.5]).reverse();
    add(gD, mesh(lc([[rc, zinj], ...dome, [0.0001, dome[12][1]], [0.0001, domeIn[0][1]], ...domeIn, [rc, zinj]], 96), mat.dome), 'dome', {ci});
    const elemLen = 0.38 * domeH;
    if (hw.injector === 'pintle') {
      const pr = 0.16 * rc;
      add(gI, mesh(lw([[0, zinj - 0.12 * rc], [pr * 1.25, zinj - 0.1 * rc], [pr * 1.25, zinj - 0.05 * rc], [pr, zinj - 0.03 * rc], [pr, zinj + tf + domeH * 0.9], [0, zinj + tf + domeH * 0.9]], 48), mat.element), 'pintle', {ci});
    } else {
      // coaxial (or impinging) elements on concentric rings, standing in the faceplate
      const nEl = Math.min(hw.elements ?? 300, Math.round(320 * DET));
      const K = Math.max(3, Math.round(Math.sqrt(nEl / 3)));
      const tot = (K * (K + 1)) / 2;
      const er = Math.max(0.004, (0.32 * rc) / K);
      const elGeo = new THREE.CylinderGeometry(er * 0.55, er * 0.55, elemLen, 8).translate(0, elemLen / 2, 0);
      const items = [];
      for (let k = 1; k <= K; k++) {
        const rho = (0.9 * rc * k) / K;
        const n = Math.max(3, Math.round((nEl * k) / tot));
        for (let j = 0; j < n; j++) {
          const a = (j / n) * TAU + k * 0.37;
          if (!keep(a) && KEEP) continue;
          items.push([new V3(rho * Math.cos(a), rho * Math.sin(a), zinj + tf), new V3(0, 0, 1)]);
        }
      }
      add(gI, instances(elGeo, mat.element, items), 'elements', {ci, n: hw.elements});
      if (hw.injector === 'baffled') {
        // radial and ring baffles proud of the face, to damp combustion instability (the F-1's cure)
        const bh = 0.22 * rc;
        const bGeo = roundedBox(0.03 * rc, bh, 0.82 * rc, 0.01 * rc).translate(0, 0, 0);
        const bItems = [];
        for (let j = 0; j < 12; j++) {
          const a = (j / 12) * TAU;
          if (KEEP && !keep(a)) continue;
          const b = mesh(bGeo, mat.face);
          b.position.set(0.5 * rc * Math.cos(a), 0.5 * rc * Math.sin(a), zinj - bh / 2);
          b.rotation.set(Math.PI / 2, 0, a + Math.PI / 2);
          bItems.push(b);
        }
        for (const b of bItems) add(gI, b, 'baffles', {ci});
        add(gI, mesh(lc([[0.36 * rc, zinj], [0.39 * rc, zinj], [0.39 * rc, zinj - bh], [0.36 * rc, zinj - bh], [0.36 * rc, zinj]], 64), mat.face), 'baffles', {ci});
      }
    }
    if (hw.igniter) add(gD, mesh(lw([[0, dome[12][1]], [0.07 * rc, dome[12][1]], [0.07 * rc, dome[12][1] + 0.25 * rc], [0, dome[12][1] + 0.25 * rc]], 24), mat.valve), 'igniter', {ci});
  }
  const zDomeTop = zinj + 0.07 * rc + 0.62 * (rc + tC);

  // ------------------------------------------------------------ turbopumps
  const tpGroups = [];
  for (const t of R.tps) {
    const dir = new V3(Math.cos(t.ang), Math.sin(t.ang), 0);
    t.vOut = dir.clone().multiplyScalar(1.3 * t.rh + 0.35 * rc);
    const g = grp('rotor', `tp-${t.id}`, t.vOut, 0.2);
    g.position.set(t.x, t.y, 0);
    tpGroups.push(g);
    const spin = new THREE.Group();
    g.add(spin);
    // the turbopump's own exploded stack, along its shaft: turbine housing and rotor up, pump stages and housing down
    const nStages = t.pumps.reduce((a, p) => a + p.stages, 0);
    const turbRot = sub(spin, new V3(0, 0, 0.55 * t.rh), 0.42);
    const turbHouse = sub(g, new V3(0, 0, 1.25 * t.rh), 0.38);
    const pumpHouse = sub(g, new V3(0, 0, -(0.75 + 0.55 * nStages) * t.rh), 0.5);
    let stageK = 0;
    t.explodeSpan = [1.25 * t.rh, (0.75 + 0.55 * nStages) * t.rh];
    rotors.push({obj: spin, w: t.w});
    let gearSpin = null;
    if (t.gear) {
      gearSpin = new THREE.Group();
      g.add(gearSpin);
      rotors.push({obj: gearSpin, w: -t.w / t.gear});
    }
    // turbine at the top (toward the injector)
    const rT = t.turbine.r;
    const nT = R.isGG ? 2 : 1;
    let z = t.z1 - 0.25 * rT;
    for (let k = 0; k < nT; k++) {
      const zr = z - k * 0.32 * rT;
      add(turbRot, mesh(lw([[0.001, zr + 0.05 * rT], [0.62 * rT, zr + 0.05 * rT], [0.62 * rT, zr - 0.05 * rT], [0.001, zr - 0.05 * rT]], 64), mat.turbine), 'turbine-disc', {tp: t.id});
      const nb = Math.round((R.isGG ? 70 : 50) * Math.min(1, DET + 0.3));
      const blade = bladeGeometry({rh: 0.6 * rT, rt: rT, chordH: 0.16 * rT, chordT: 0.14 * rT, stagH: 0.25, stagT: 0.35, camber: 0.14, thick: 0.12, nr: 3, nc: 8});
      blade.translate(0, 0, zr);
      add(turbRot, ringOf(blade, mat.turbine, nb, k * 0.1), 'turbine', {tp: t.id});
    }
    z -= nT * 0.32 * rT + 0.35 * rT;
    const zTurbBot = z;
    // pumps, top to bottom: each an impeller (and stages), with an inducer in front of the first
    const pumpZ = {};
    for (const p of t.pumps) {
      const target = p.p === 'ox' && gearSpin ? gearSpin : spin;
      const r = p.r;
      for (let s = 0; s < p.stages; s++) {
        const zc = z - 0.35 * r;
        const vSt = new V3(0, 0, -(0.35 + 0.55 * stageK++) * t.rh);
        const rotS = sub(target, vSt, 0.46);
        const statS = sub(g, vSt, 0.46);
        // hub and back shroud, a swept vane set, and the front shroud
        add(rotS, mesh(lw([[0.001, zc + 0.18 * r], [0.25 * r, zc + 0.16 * r], [r, zc + 0.04 * r], [r, zc - 0.02 * r], [0.001, zc - 0.02 * r]], 64), mat.impeller), 'impeller', {tp: t.id, pump: p.p, stage: s});
        const vane = new THREE.Shape();
        const nv = 7;
        for (let i = 0; i <= nv; i++) {
          const u = i / nv;
          const rr = 0.3 * r + 0.68 * r * u;
          const a = -0.9 * u * u;
          i ? vane.lineTo(rr * Math.cos(a), rr * Math.sin(a)) : vane.moveTo(rr * Math.cos(a), rr * Math.sin(a));
        }
        for (let i = nv; i >= 0; i--) {
          const u = i / nv;
          const rr = 0.3 * r + 0.68 * r * u;
          const a = -0.9 * u * u + 0.08 / (0.4 + u);
          vane.lineTo(rr * Math.cos(a), rr * Math.sin(a));
        }
        const vGeo = new THREE.ExtrudeGeometry(vane, {depth: 0.16 * r, bevelEnabled: false, curveSegments: 2}).translate(0, 0, zc - 0.02 * r);
        add(rotS, ringOf(vGeo, mat.impeller, 8), 'impeller', {tp: t.id, pump: p.p, stage: s});
        if (s === 0) {
          const ind = bladeGeometry({rh: 0.18 * r, rt: 0.5 * r, chordH: 0.5 * r, chordT: 0.55 * r, stagH: 1.25, stagT: 1.38, camber: 0.04, thick: 0.05, nr: 3, nc: 8});
          ind.translate(0, 0, zc + 0.5 * r);
          add(rotS, ringOf(ind, mat.impeller, 3), 'inducer', {tp: t.id, pump: p.p});
        }
        // the volute round it (cut, so the impeller shows)
        add(statS, mesh(torusC(1.22 * r, 0.3 * r, 10, 72).translate(0, 0, zc + 0.05 * r), mat.housing), 'volute', {tp: t.id, pump: p.p});
        pumpZ[p.p] = zc;
        z -= (0.7 + 0.45) * r;
      }
      z -= 0.15 * r;
    }
    // the shaft through it all, and the housings: hot turbine end, cold pump end
    add(spin, mesh(lw([[0.001, t.z1], [0.12 * rT, t.z1], [0.12 * rT, z], [0.001, z]], 32), mat.shaft), 'shaft', {tp: t.id});
    const rh = t.rh;
    add(turbHouse, mesh(lc([[0.75 * rh, t.z1 + 0.02 * rh], [1.02 * rT, t.z1], [1.06 * rT, zTurbBot], [0.85 * rh, zTurbBot - 0.05 * rh], [0.8 * rh, zTurbBot - 0.05 * rh], [0.98 * rT, zTurbBot + 0.02 * rh], [0.95 * rT, t.z1 - 0.03 * rh], [0.7 * rh, t.z1 - 0.01 * rh], [0.75 * rh, t.z1 + 0.02 * rh]], 64), mat.hotHousing), 'turbine-housing', {tp: t.id});
    const pr0 = Math.max(...t.pumps.map((p) => p.r));
    add(pumpHouse, mesh(lc([[0.95 * pr0, zTurbBot - 0.05 * rh], [1.06 * pr0, zTurbBot - 0.05 * rh], [1.06 * pr0, z + 0.1 * pr0], [0.62 * pr0, z - 0.25 * pr0], [0.55 * pr0, z - 0.25 * pr0], [0.98 * pr0, z + 0.1 * pr0], [0.98 * pr0, zTurbBot - 0.08 * rh], [0.95 * pr0, zTurbBot - 0.05 * rh]], 64), mat.housing), 'pump-housing', {tp: t.id});
    t.zIn = z - 0.25 * pr0;
    t.pumpZ = pumpZ;
    t.zTurbBot = zTurbBot;
    if (t.gear) add(g, mesh(lc([[0.001, (pumpZ.fuel + pumpZ.ox) / 2 + 0.2 * rh], [0.5 * rh, (pumpZ.fuel + pumpZ.ox) / 2 + 0.2 * rh], [0.5 * rh, (pumpZ.fuel + pumpZ.ox) / 2 - 0.2 * rh], [0.001, (pumpZ.fuel + pumpZ.ox) / 2 - 0.2 * rh]], 48).translate(0.9 * rh, 0, 0), mat.housing), 'gearbox', {tp: t.id});
  }

  // ------------------------------------------------------------ preburners, gas generator and their hot-gas ducts
  const gasDuct = (g, p, r, id, meta, m = mat.vessel) => add(g, mesh(tubeGeo(p, r, 48), m), id, meta);
  for (const pb of R.preburners) {
    const t = pb.tp;
    const g = grp('combustor', `pb-${pb.side}`, t.vOut.clone().add(new V3(0, 0, 1.25 * t.rh + 1.1 * pb.L)), 0.3);
    g.position.set(t.x, t.y, 0);
    const z0 = t.z1 + 0.02 * t.rh;
    const z1 = z0 + pb.L;
    const r = pb.r;
    const prof = [[0.001, z1 + 0.35 * r], [0.6 * r, z1 + 0.25 * r], [r, z1], [r, z0], [0.7 * r, z0 - 0.05 * r], [0.62 * r, z0 - 0.05 * r], [0.92 * r, z0 + 0.02 * r], [0.92 * r, z1 - 0.02 * r], [0.55 * r, z1 + 0.18 * r], [0.001, z1 + 0.27 * r], [0.001, z1 + 0.35 * r]];
    add(g, mesh(lc(prof, 64), mat.vessel), 'preburner', {side: pb.side});
    const T = (R.cyc?.turbines ?? []).find((x) => x.gas === pb.side)?.inlet_K ?? 900;
    addFlame(g, lc([[0.001, z1 - 0.05 * r], [0.85 * r, z1 - 0.1 * r], [0.85 * r, z0 + 0.05 * r], [0.001, z0 + 0.05 * r]], 48), flameMat(() => T + 250, z1, z0, 30, 0.8, null, null, 0.4 * r), 'preburner-flame', {side: pb.side});
  }
  // staged combustion: the turbine exhaust goes on to the main injector through a hot-gas duct
  if (R.preburners.length) {
    const g = grp('combustor', 'hgm');
    fades.push(g);
    for (const t of R.tps) {
      const c = chamberCentres.length > 1 ? new V3(0, 0, 0) : chamberCentres[0];
      const a = new V3(t.x, t.y, t.zTurbBot);
      const dirIn = new V3(t.x, t.y, 0).normalize();
      const pts2 = [a, new V3(t.x * 0.8, t.y * 0.8, t.zTurbBot - 0.1 * t.rh), c.clone().add(dirIn.clone().multiplyScalar(rc + 0.9 * t.rh)).setZ(zinj + 0.25 * rc), c.clone().add(dirIn.clone().multiplyScalar(0.85 * rc)).setZ(zinj + 0.45 * rc)];
      gasDuct(g, pts2, Math.min(0.55 * t.rh, 0.42 * rc), 'hot-gas-duct', {tp: t.id});
    }
  }
  // gas-generator cycle: the generator beside the turbine, and its exhaust duct down beside the nozzle
  if (R.isGG) {
    const t = R.tps[0];
    const ga0 = t.ang + 0.55;
    const g = grp('combustor', 'gg', t.vOut.clone().add(new V3(Math.cos(ga0), Math.sin(ga0), 0).multiplyScalar(0.9 * t.rh)).add(new V3(0, 0, 0.6 * t.rh)), 0.3);
    const gDuct = grp('combustor', 'gg-ducts');
    fades.push(gDuct);
    const ga = t.ang + 0.55;
    const rG = 0.32 * t.rh;
    const cx = t.x + 1.35 * t.rh * Math.cos(ga);
    const cy = t.y + 1.35 * t.rh * Math.sin(ga);
    const z0 = t.z1 - 0.2 * t.rh;
    const z1 = z0 + 1.1 * t.rh;
    const ggm = mesh(lc([[0.001, z1 + 0.3 * rG], [rG, z1], [rG, z0], [0.6 * rG, z0 - 0.4 * rG], [0.5 * rG, z0 - 0.4 * rG], [0.88 * rG, z0], [0.88 * rG, z1 - 0.02 * rG], [0.001, z1 + 0.2 * rG], [0.001, z1 + 0.3 * rG]], 48), mat.vessel);
    ggm.position.set(cx, cy, 0);
    add(g, ggm, 'gas-generator');
    const ggf = addFlame(g, lc([[0.001, z1 - 0.05 * rG], [0.8 * rG, z1 - 0.1 * rG], [0.8 * rG, z0 + 0.05 * rG], [0.001, z0 + 0.05 * rG]], 32), flameMat(() => 1250, z1, z0, 30, 0.9, null, null, 0.4 * rG), 'gg-flame');
    ggf.position.set(cx, cy, 0);
    gasDuct(gDuct, [new V3(cx, cy, z0 - 0.4 * rG), new V3((cx + t.x) / 2, (cy + t.y) / 2, z0 - 0.5 * rG), new V3(t.x, t.y, t.z1 - 0.2 * t.rh)], 0.22 * rG + 0.01, 'gg-feed');
    // exhaust: from the turbine outlet down the side of the bell
    const rx = 0.28 * t.rh + 0.01;
    const side = new V3(Math.cos(t.ang), Math.sin(t.ang), 0);
    if (hw.gg_dump === 'extension' && zExt != null) {
      const zE = zExt;
      const rE = rAt(zE) + tN + 0.07 * rt;
      gasDuct(gDuct, [new V3(t.x, t.y, t.zTurbBot), side.clone().multiplyScalar(t.R + 0.4 * t.rh).setZ(t.zTurbBot - 0.5 * t.rh), side.clone().multiplyScalar(rE + 0.3 * rt).setZ(zE + 0.5 * rt), side.clone().multiplyScalar(rE).setZ(zE)], 1.4 * rx, 'turbine-exhaust');
    } else {
      const zOut = zExit + 0.15 * R.Ln;
      const rOut = rAt(zOut) + 2.2 * rx + 0.05 * rt;
      const end = side.clone().multiplyScalar(rOut).setZ(zOut);
      gasDuct(gDuct, [new V3(t.x, t.y, t.zTurbBot), side.clone().multiplyScalar(t.R + 0.3 * t.rh).setZ(t.zTurbBot - 0.6 * t.rh), side.clone().multiplyScalar(rAt(0.5 * zOut) + 2.6 * rx).setZ(0.5 * zOut), end], rx, 'turbine-exhaust');
      // the dumped turbine gas: cool, fuel-rich, sooty for kerosene, nearly clear for hydrogen
      const lp = 2.4 * R.re;
      const sooty = R.fuel === 'RP1';
      const rgb = (u) => (sooty ? [0.9 * (1 - u) + 0.15, 0.4 * (1 - u) + 0.08, 0.08 * (1 - u) + 0.04].map((c) => c * 0.5) : [0.35 * (1 - u), 0.32 * (1 - u), 0.6 * (1 - u)]);
      const pl = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        pl.push([rx * (1 + 2.5 * u) * (1 - 0.9 * u ** 4) + 0.001, zOut - u * lp]);
      }
      const ex = addFlame(grp('plume', 'gg-plume'), revolve([[0.001, zOut], ...pl, [0.001, zOut - lp]], segs(48)), flameMat(null, zOut, zOut - lp, 80, 0.7, null, rgb, 0.3 * D), 'gg-plume');
      ex.position.set(end.x, end.y, 0);
    }
  }

  // ------------------------------------------------------------ propellant lines, valves
  // pipe bore from the flow at about 20 m/s (oxygen and kerosene) to 40 m/s (hydrogen)
  const lineR = (m, rho, V) => Math.max(0.012, Math.sqrt(m / (rho * V) / Math.PI));
  const rhoOx = R.tps[0]?.pumps.find((p) => p.p === 'ox')?.rho ?? 1141;
  const rhoF = R.tps.flatMap((t) => t.pumps).find((p) => p.p === 'fuel')?.rho ?? 800;
  const rOx = Math.min(0.6 * rc, lineR(R.mOx, rhoOx, 20));
  const rF = Math.min(0.6 * rc, lineR(R.mFuel, rhoF, R.fuel === 'LH2' ? 40 : 20));
  const gL = grp('dress', 'lines');
  fades.push(gL);
  const lines = [];
  const pipe = (ptsL, r, id, meta, m) => {
    const L = add(gL, mesh(tubeGeo(ptsL, r, 72), m), id, meta);
    lines.push({curve: new THREE.CatmullRomCurve3(ptsL, false, 'centripetal'), r, meta});
    return L;
  };
  const valve = (p, dir, r, id) => {
    const v = mesh(new THREE.CylinderGeometry(1.6 * r, 1.6 * r, 2.4 * r, 20), mat.valve);
    v.position.copy(p);
    v.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir.clone().normalize());
    add(gL, v, id);
    const a = mesh(roundedBox(1.4 * r, 1.8 * r, 1.4 * r, 0.2 * r), mat.actuator);
    a.position.copy(p).add(new V3(0, 2.2 * r, 0));
    add(gL, a, id);
  };
  const tOx = R.tps.find((t) => t.pumps.some((p) => p.p === 'ox'));
  const tF = R.tps.find((t) => t.pumps.some((p) => p.p === 'fuel'));
  const zIface = zDomeTop + 0.9 * rc;
  const cMain = chamberCentres.length > 1 ? new V3() : chamberCentres[0];
  if (tOx && tF) {
    const out = (t, k = 1.35) => new V3(t.x, t.y, 0).normalize().multiplyScalar(t.R + k * t.rh);
    // inlet ducts from the vehicle interface, frosted when cryogenic, down the outside to the pump inlets
    for (const [t, r, id, cold] of [[tOx, rOx, 'ox-inlet', R.ox === 'LOX'], [tF, rF, 'fuel-inlet', R.fuel !== 'RP1']]) {
      const o = out(t, tOx === tF ? (id === 'ox-inlet' ? 1.2 : 1.9) : 1.3);
      const ang = id === 'ox-inlet' || tOx !== tF ? 0 : 0.35;
      o.applyAxisAngle(new V3(0, 0, 1), ang);
      pipe([new V3(o.x * 0.7, o.y * 0.7, zIface), new V3(o.x, o.y, zIface - 0.3 * rc), new V3(o.x, o.y, t.zIn - 0.6 * t.rh), new V3(t.x, t.y, t.zIn - 0.9 * t.rh), new V3(t.x, t.y, t.zIn)], r * 1.15, id, {line: id}, cold && cryo ? mat.frost : mat.pipe);
    }
    // oxidiser: pump outlet, main oxidiser valve, into the dome
    const zo = tOx.pumpZ.ox;
    const vo = new V3(tOx.x, tOx.y, 0).normalize();
    const o1 = new V3(tOx.x, tOx.y, zo).add(vo.clone().multiplyScalar(1.5 * tOx.pumps.find((p) => p.p === 'ox').r));
    const mov = o1.clone().add(vo.clone().multiplyScalar(0.3 * tOx.rh)).setZ(zDomeTop * 0.6 + zo * 0.4);
    const domeIn = cMain.clone().add(vo.clone().multiplyScalar(0.25 * rc)).setZ(zDomeTop - 0.02 * rc);
    pipe([o1, mov, cMain.clone().add(vo.clone().multiplyScalar(0.5 * rc)).setZ(zDomeTop + 0.35 * rc), domeIn], rOx, 'ox-discharge', {line: 'ox'}, mat.pipe);
    valve(mov, new V3(0, 0, 1), rOx, 'mov');
    // fuel: pump outlet, main fuel valve, down to the coolant inlet manifold
    const zf = tF.pumpZ.fuel;
    const vf = new V3(tF.x, tF.y, 0).normalize();
    const f1 = new V3(tF.x, tF.y, zf).add(vf.clone().multiplyScalar(1.5 * tF.pumps.find((p) => p.p === 'fuel').r));
    const mfv = f1.clone().add(vf.clone().multiplyScalar(0.25 * tF.rh)).setZ(zf - 0.4 * tF.rh);
    const rIn = rAt(zRegenEnd) + tN + 0.15 * rt;
    const a2 = Math.atan2(vf.y, vf.x) + 0.25;
    const manPt = cMain.clone().add(new V3(Math.cos(a2), Math.sin(a2), 0).multiplyScalar(rIn + 0.05 * rt)).setZ(zRegenEnd);
    pipe([f1, mfv, cMain.clone().add(new V3(Math.cos(a2), Math.sin(a2), 0).multiplyScalar(rAt(0.4 * zRegenEnd) + 2.5 * rF)).setZ(0.4 * zRegenEnd), manPt], rF, 'fuel-discharge', {line: 'fuel'}, R.fuel === 'LH2' ? mat.frost : mat.pipe);
    valve(mfv, new V3(0, 0, 1), rF, 'mfv');
    // coolant return from the outlet manifold: to the turbine (expander), the preburners (staged) or the injector
    const ret = cMain.clone().add(vf.clone().multiplyScalar(rc + tC + 0.2 * rt)).setZ(zinj - 0.15 * rc);
    const dest = R.cyc?.cycle === 'expander' ? new V3(tF.x, tF.y, tF.z1 + 0.1 * tF.rh) : R.preburners.length ? new V3(R.preburners[0].tp.x, R.preburners[0].tp.y, R.preburners[0].tp.z1 + R.preburners[0].L * 0.6) : cMain.clone().add(vf.clone().multiplyScalar(0.7 * rc)).setZ(zDomeTop - 0.05 * rc);
    pipe([ret, ret.clone().add(vf.clone().multiplyScalar(0.5 * rc)).setZ(zinj + 0.1 * rc), dest.clone().add(vf.clone().multiplyScalar(0.3 * rc)).setZ(dest.z + 0.25 * rc), dest], 0.8 * rF, 'coolant-return', {line: 'coolant'}, mat.pipe);
  }

  // ------------------------------------------------------------ gimbal, actuators, test stand
  const gG = grp('gimbal', 'gimbal', new V3(0, 0, 2.6 * rc), 0);
  const gAct = grp('gimbal', 'actuators');
  fades.push(gAct);
  const gb = 0.55 * rc;
  const zg = zDomeTop + 0.15 * gb;
  const gimbal = mesh(roundedBox(gb, gb, 0.8 * gb, 0.12 * gb), mat.gimbal);
  gimbal.position.set(0, 0, zg + 0.4 * gb);
  add(gG, gimbal, 'gimbal');
  for (const a of [0, Math.PI / 2]) {
    const pin = mesh(new THREE.CylinderGeometry(0.12 * gb, 0.12 * gb, 1.3 * gb, 16), mat.bolt);
    pin.position.set(0, 0, zg + 0.4 * gb);
    pin.rotation.z = a;
    add(gG, pin, 'gimbal');
  }
  const zWall = zg + 0.8 * gb + 0.2 * rc;
  const actuators = [];
  for (const a of [0.62 * Math.PI, 1.12 * Math.PI]) {
    const d = new V3(Math.cos(a), Math.sin(a), 0);
    const p0 = d.clone().multiplyScalar(rc + tC + 0.05 * rc).setZ(0.15 * R.Ln > rc ? 0.25 * rc : 0.4 * rc);
    const p1 = d.clone().multiplyScalar(R.nCh > 1 ? 1.6 * R.re : rc + 1.1 * R.re).setZ(zWall);
    const len = p0.distanceTo(p1);
    const ra = Math.max(0.02, 0.09 * rc);
    const body = mesh(new THREE.CylinderGeometry(ra, ra, 0.55 * len, 20).translate(0, 0.725 * len, 0), mat.actuator);
    const rod = mesh(new THREE.CylinderGeometry(0.4 * ra, 0.4 * ra, 0.5 * len, 12).translate(0, 0.25 * len, 0), mat.gimbal);
    for (const o of [body, rod]) {
      o.position.copy(p0);
      o.quaternion.setFromUnitVectors(new V3(0, 1, 0), p1.clone().sub(p0).normalize());
      add(gAct, o, 'actuator');
    }
    actuators.push(p1);
  }
  // the stand: a thrust wall the gimbal bolts to, and the floor frame it stands on
  const gS = grp('stand', 'stand');
  const maxR = Math.max(R.re * (R.nCh > 1 ? 2.2 : 1), ...R.tps.map((t) => t.R + 1.6 * t.rh)) + 0.15 * rc;
  const yFloor = -maxR - 0.25 * D;
  const W = Math.max(maxR * 1.2, ...actuators.map((p) => Math.abs(p.x) + 0.2 * rc));
  const beam = 0.16 * rc + 0.04;
  const zw = zWall + beam;
  for (const x of [-W, W]) {
    const col = mesh(roundedBox(beam, maxR * 1.4 - yFloor, beam, 0.1 * beam), mat.stand);
    col.position.set(x, (maxR * 1.4 + yFloor) / 2, zw);
    add(gS, col, 'stand');
  }
  const cross = mesh(roundedBox(2 * W + beam, beam, beam, 0.1 * beam), mat.stand);
  cross.position.set(0, 0, zw);
  add(gS, cross, 'stand');
  const top = mesh(roundedBox(2 * W + beam, beam, beam, 0.1 * beam), mat.stand);
  top.position.set(0, maxR * 1.4, zw);
  add(gS, top, 'stand');
  // actuator brackets: plates from each actuator's anchor to the cross beam, on the wall
  for (const p of actuators) {
    const h = Math.abs(p.y) + beam;
    const br = mesh(roundedBox(1.2 * beam, h, 0.6 * beam, 0.1 * beam), mat.stand);
    br.position.set(p.x, p.y / 2, zw - 0.6 * beam);
    add(gS, br, 'stand');
    const lug = mesh(roundedBox(0.7 * beam, 0.7 * beam, zw - p.z, 0.1 * beam), mat.stand);
    lug.position.set(p.x, p.y, (zw + p.z) / 2 - 0.3 * beam);
    add(gS, lug, 'stand');
  }
  const mount = mesh(roundedBox(1.4 * gb, 1.4 * gb, zw - zg - 0.8 * gb, 0.05 * gb), mat.stand);
  mount.position.set(0, 0, (zw + zg + 0.8 * gb) / 2);
  add(gS, mount, 'stand');
  for (const x of [-W, W]) {
    const foot = mesh(roundedBox(beam * 1.2, beam, 1.4 * (zw - zExit) * 0.25 + 2 * beam, 0.1 * beam), mat.stand);
    foot.position.set(x, yFloor + beam / 2, zw - (zw - zExit) * 0.17);
    add(gS, foot, 'stand');
  }

  // ------------------------------------------------------------ the plume
  // Free jet from the exit. Above ambient pressure (underexpanded, and always in vacuum) it blooms outward; below it
  // (overexpanded) the outside air pinches it and the shock cells show as Mach diamonds, spaced by Pack's formula
  // from the fully expanded jet Mach number.
  const pe = R.ch.exit_pressure_Pa;
  const pa = R.ambient;
  const gam = R.gam;
  const vac = pa < 50;
  const Mj = vac ? R.ch.exit_mach : Math.sqrt(Math.max(1.01, (2 / (gam - 1)) * ((R.Pc / pa) ** ((gam - 1) / gam) - 1)));
  const spacing = 1.306 * 2 * R.re * Math.sqrt(Math.max(0.05, Mj * Mj - 1)) * 0.5;
  const pr = pe / Math.max(pa, 1);
  const Lp = vac ? 7 * R.re : Math.max(8 * R.re, 6 * spacing);
  const ang = vac ? 0 : Math.max(-0.2, Math.min(0.45, 0.2 * Math.log(pr)));
  const PCOL = {
    RP1: (u) => [0.95 * (1 - u) + 0.3, 0.55 * (1 - u) ** 1.4 + 0.07, 0.2 * (1 - u) ** 2 + 0.02].map((c) => c * 0.75 * (1 - 0.75 * u)),
    LH2: (u) => [0.55, 0.5, 0.95].map((c) => c * 0.55 * (1 - u)),
    LCH4: (u) => [0.45 + 0.35 * u, 0.36, 0.95 - 0.3 * u].map((c) => c * 0.6 * (1 - u)),
  };
  const pl = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const s = u * Lp;
    const mean = vac ? R.re * (1 + 1.5 * Math.tanh(s / (2.2 * R.re))) : R.re * (1 + 0.8 * Math.tanh((s * Math.tan(ang)) / R.re) + 0.12 * u);
    pl.push([Math.max(0.35 * R.re, mean) * (1 - 0.85 * u ** 5) + 0.001, zExit - s]);
  }
  for (const cc of chamberCentres) {
    const gp = grp('plume', `plume-${cc.x.toFixed(2)}`);
    gp.position.copy(cc);
    const cells = vac || Math.abs(Math.log(pr)) < 0.04 ? null : {spacing, n: 3.5};
    addFlame(gp, revolve([[0.001, zExit], ...pl, [0.001, zExit - Lp]], segs(96)), flameMat(null, zExit, zExit - Lp, 0.6 * R.ch.exit_velocity_m_s, R.fuel === 'LH2' ? 1.3 : 1, cells, PCOL[R.fuel] ?? PCOL.RP1, 0.09 * D), 'plume');
  }

  // ------------------------------------------------------------ the gas as tracers
  // Hot gas from the injector face to well past the exit at the solver's speeds: the transit time along the axis is
  // the integral of dz / V(z), and each tracer's place is a pure function of t through it. Propellants move through
  // the lines at their line speed.
  const NT = 220;
  const zA = zinj - 0.03 * rc;
  const zB = zExit - 0.6 * Lp;
  const tauZ = [0];
  const zs = [];
  for (let i = 0; i <= NT; i++) zs.push(zA + ((zB - zA) * i) / NT);
  const Vz = (z) => (z >= zExit ? R.gasAt(z).V : R.ch.exit_velocity_m_s);
  for (let i = 1; i <= NT; i++) tauZ.push(tauZ[i - 1] + (zs[i - 1] - zs[i]) / (0.5 * (Vz(zs[i - 1]) + Vz(zs[i]))));
  const tauTot = tauZ[NT];
  const zOfTau = (tau) => {
    let lo = 0;
    let hi = NT;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (tauZ[m] <= tau) lo = m;
      else hi = m;
    }
    const f = (tau - tauZ[lo]) / (tauZ[hi] - tauZ[lo] || 1);
    return zs[lo] + (zs[hi] - zs[lo]) * f;
  };
  const plumeR = (z) => {
    const s = zExit - z;
    const i = Math.min(40, Math.max(0, Math.round((s / Lp) * 40)));
    return pl[i][0];
  };
  const rng = (i, k) => {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const NG = Math.round(1600 * DET) * chamberCentres.length;
  const NP = Math.round(50 * DET);
  const nLine = lines.length * NP;
  const N = NG + nLine;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pgeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts3 = new THREE.Points(pgeo, new THREE.PointsMaterial({size: Math.max(0.006, 0.012 * rc), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true}));
  pts3.frustumCulled = false;
  pts3.renderOrder = 6;
  layer.flow.add(pts3);
  let flowMode = 'temperature';
  const ranges = {V: R.ch.exit_velocity_m_s, P: R.Pc};
  const VIRIDIS = [[0.267, 0.005, 0.329], [0.229, 0.322, 0.546], [0.128, 0.567, 0.551], [0.369, 0.789, 0.383], [0.993, 0.906, 0.144]];
  const ramp5 = (u, out) => {
    u = Math.min(1, Math.max(0, u)) * 4;
    const i = Math.min(3, Math.floor(u));
    const f = u - i;
    return out.setRGB(...VIRIDIS[i].map((c, j) => c + (VIRIDIS[i + 1][j] - c) * f));
  };
  // temperature on a log scale from cryogenic (blue) through white to flame (orange)
  const TEMP = [[0.56, 0.7, 1], [0.85, 0.93, 1], [1, 1, 1], [1, 0.7, 0.42], [1, 0.48, 0.12]];
  const tempColor = (T, out) => {
    const u = Math.min(1, Math.max(0, Math.log(T / 20) / Math.log(3800 / 20))) * 4;
    const i = Math.min(3, Math.floor(u));
    const f = u - i;
    return out.setRGB(...TEMP[i].map((c, j) => c + (TEMP[i + 1][j] - c) * f));
  };
  const ct = new THREE.Color();
  const lineState = {ox: [R.stations.find((s) => s.id === 'pump-ox'), 20], fuel: [R.stations.find((s) => s.id === 'pump-fuel'), R.fuel === 'LH2' ? 40 : 20], coolant: [R.stations.find((s) => s.id === 'jacket'), 60], 'ox-inlet': [R.stations[0], 8], 'fuel-inlet': [{Tt: (R.stations.find((s) => s.id === 'pump-fuel')?.Tt ?? 300) - 6, Pt: 0.3e6}, 8]};
  const updateFlow = (t) => {
    let o = 0;
    const perCh = NG / chamberCentres.length;
    for (let i = 0; i < NG; i++) {
      const cc = chamberCentres[Math.floor(i / perCh)];
      const ph = mod(rng(i, 1) + t / tauTot, 1);
      const z = zOfTau(ph * tauTot);
      const rr = (z >= zExit ? rAt(z) * 0.94 : plumeR(z) * 0.8) * Math.sqrt(rng(i, 2));
      const a = rng(i, 3) * TAU;
      pos[o] = cc.x + rr * Math.cos(a);
      pos[o + 1] = cc.y + rr * Math.sin(a);
      pos[o + 2] = z;
      const s = z >= zExit ? R.gasAt(z) : {T: R.ch.exit_temperature_K * (1 - 0.4 * Math.min(1, (zExit - z) / Lp)), V: R.ch.exit_velocity_m_s, p: pa};
      if (flowMode === 'velocity') ramp5(s.V / ranges.V, ct);
      else if (flowMode === 'pressure') ramp5(Math.log(Math.max(s.p, 1e3) / 1e3) / Math.log(R.Pc / 1e3), ct);
      else tempColor(s.T, ct);
      const fade = z < zExit ? Math.max(0, 1 - (zExit - z) / (0.6 * Lp)) : 1;
      col[o] = ct.r * fade;
      col[o + 1] = ct.g * fade;
      col[o + 2] = ct.b * fade;
      o += 3;
    }
    lines.forEach((L, li) => {
      const [st, V] = lineState[L.meta.line] ?? [R.stations[0], 20];
      const len = L.curve.getLength();
      for (let k = 0; k < NP; k++) {
        const u = mod(k / NP + (t * V) / len, 1);
        const p = L.curve.getPointAt(u);
        pos[o] = p.x;
        pos[o + 1] = p.y;
        pos[o + 2] = p.z;
        if (flowMode === 'velocity') ramp5(V / ranges.V, ct);
        else if (flowMode === 'pressure') ramp5(Math.log(Math.max(st?.Pt ?? 1e5, 1e3) / 1e3) / Math.log(R.Pc / 1e3), ct);
        else tempColor(st?.Tt ?? 300, ct);
        col[o] = ct.r;
        col[o + 1] = ct.g;
        col[o + 2] = ct.b;
        o += 3;
      }
      void li;
    });
    pgeo.attributes.position.needsUpdate = true;
    pgeo.attributes.color.needsUpdate = true;
  };

  // ------------------------------------------------------------ in a cut view, outside parts in the removed quadrant go
  if (KEEP) {
    const c = new V3();
    const drop = [];
    root.updateMatrixWorld(true);
    for (const id of ['dress', 'gimbal']) layer[id].traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.spark) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      o.geometry.boundingBox.getCenter(c).applyMatrix4(o.matrixWorld);
      if (Math.hypot(c.x, c.y) > 0.3 * rc && !keep(Math.atan2(c.y, c.x)) && o.userData.pick?.id !== 'coolant-inlet' && o.userData.pick?.id !== 'coolant-outlet') drop.push(o);
    });
    for (const o of drop) o.removeFromParent();
  }
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.transparent || m.isMeshBasicMaterial || m.isShaderMaterial) return;
    o.receiveShadow = true;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    o.castShadow = o.isInstancedMesh || o.geometry.boundingSphere.radius > 0.05 * D;
  });

  // ------------------------------------------------------------ section caps, hatched by material
  const CAP = {inconel718: '#b98a63', stainlessHot: '#a8805e', steel: '#9ea4aa', bronze: '#c7865a', alCast: '#a7afb8', alMachined: '#b9c0c7', ti64: '#8fa6c0', cmc: '#6d6a64', paintGrey: '#7c838b'};
  const capMats = {};
  const capMat = (name) => (capMats[name] ||= new THREE.ShaderMaterial({
    uniforms: {uC: {value: new THREE.Color(CAP[name] ?? '#9aa0a6')}, uS: {value: 90 / D}},
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uC; uniform float uS; varying vec3 vP; void main() { float h = fract((vP.z + length(vP.xy)) * uS); float line = 1.0 - smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.88, 1.0, h)); gl_FragColor = vec4(uC * (0.55 + 0.35 * (1.0 - line)), 1.0); }',
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  }));
  if (KEEP) {
    const caps = [];
    root.traverse((o) => {
      const prf = o.isMesh && o.geometry?.userData?.profile;
      const m = o.material;
      if (!prf || !m?.userData?.cut || m.transparent || m.isShaderMaterial || prf.length < 4) return;
      const a0 = prf[0];
      const a1 = prf[prf.length - 1];
      if (Math.hypot(a0[0] - a1[0], a0[1] - a1[1]) > 1e-6) return;
      caps.push(o);
    });
    for (const o of caps) {
      let geo;
      try {
        geo = new THREE.ShapeGeometry(new THREE.Shape(o.geometry.userData.profile.map(([r, z]) => new THREE.Vector2(r, z))), 2);
      } catch {
        continue;
      }
      if (!geo.attributes.position.count) continue;
      for (const a of [KEEP[0], KEEP[0] + KEEP[1]]) {
        const g = geo.clone();
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const r = p.getX(i);
          const z = p.getY(i);
          p.setXYZ(i, r * Math.cos(a), r * Math.sin(a), z);
        }
        p.needsUpdate = true;
        g.computeVertexNormals();
        const c = new THREE.Mesh(g, capMat(o.material.userData.alloy));
        c.userData.cap = true;
        o.add(c);
      }
    }
  }

  // ------------------------------------------------------------ glow twins for emitting parts
  const glowers = [];
  for (const o of hot) {
    if (o.userData.spark) {
      glowers.push(o);
      continue;
    }
    const tm = new THREE.MeshBasicMaterial({color: new THREE.Color(o.material.emissive).multiplyScalar(o.material.emissiveIntensity * 0.2), depthWrite: false, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide});
    const twin = new THREE.Mesh(o.geometry, tm);
    o.add(twin);
    glowers.push(twin);
  }

  // ------------------------------------------------------------ thermal view: gas temperature along the axis
  const zT0 = zExit;
  const zT1 = zinj;
  const tTex = (() => {
    const n = 256;
    const d = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) d.set([R.gasAt(zT0 + ((zT1 - zT0) * i) / (n - 1)).T, 0, 0, 1], i * 4);
    const t = new THREE.DataTexture(d, n, 1, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  })();
  const Tmin = R.ch.exit_temperature_K * 0.9;
  const Tmax = R.Tc;
  const thermalMat = new THREE.MeshLambertMaterial({side: THREE.DoubleSide});
  thermalMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {uTT: {value: tTex}, uZ0: {value: zT0}, uZ1: {value: zT1}, uTmin: {value: Tmin}, uTmax: {value: Tmax}});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vWP = wp.xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; uniform sampler2D uTT; uniform float uZ0, uZ1, uTmin, uTmax;
      vec3 magma(float t) {
        const vec3 c0 = vec3(-0.002136485053939582, -0.000749655052795221, -0.005386127855323933);
        const vec3 c1 = vec3(0.2516605407371642, 0.6775232436837668, 2.494026599312351);
        const vec3 c2 = vec3(8.353717279216625, -3.577719514958484, 0.3144679030132573);
        const vec3 c3 = vec3(-27.66873308576866, 14.26473078096533, -13.64921318813922);
        const vec3 c4 = vec3(52.17613981234068, -27.94360607168351, 12.94416944238394);
        const vec3 c5 = vec3(-50.76852536473588, 29.04658282127291, 4.23415299384598);
        const vec3 c6 = vec3(18.65570506591883, -11.48977351997711, -5.601961508734096);
        return c0 + t * (c1 + t * (c2 + t * (c3 + t * (c4 + t * (c5 + t * c6)))));
      }`).replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
      float Tz = texture2D(uTT, vec2(clamp((vWP.z - uZ0) / (uZ1 - uZ0), 0.0, 1.0), 0.5)).r;
      vec4 diffuseColor = vec4(magma(0.08 + 0.88 * clamp((Tz - uTmin) / (uTmax - uTmin), 0.0, 1.0)), 1.0);`);
  };
  const swapped = [];
  const setThermal = (on) => {
    for (const [o, m] of swapped) o.material = m;
    swapped.length = 0;
    if (!on) return;
    for (const id of ['casing', 'injector']) layer[id].traverse((o) => {
      if (!o.isMesh || o.userData.spark || o.userData.cap || !o.material || o.material.transparent || o.material.isShaderMaterial) return;
      swapped.push([o, o.material]);
      o.material = thermalMat;
    });
  };

  // ------------------------------------------------------------ pose, explode, layers
  const update = (t) => {
    for (const r of rotors) r.obj.rotation.z = mod(r.w * t, TAU);
    for (const f of movers) f(t);
    for (const m of flames) m.uniforms.uT.value = t;
    if (layer.flow.visible) updateFlow(t);
  };
  // ------------------------------------------------------------ guide lines: dashed centre lines, as on an assembly
  // drawing, along the engine axis and each turbopump's shaft, and from the engine to where each pump went
  const guideMat = new THREE.LineDashedMaterial({color: '#c9bff0', dashSize: 0.05 * D, gapSize: 0.035 * D, transparent: true, opacity: 0, depthWrite: false});
  const guides = new THREE.Group();
  guides.visible = false;
  root.add(guides);
  const dline = (a, b) => {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(geo, guideMat);
    l.computeLineDistances();
    guides.add(l);
    return l;
  };
  const zTopEx = zDomeTop + 3.4 * rc;
  const zBotEx = zExit - (zExt != null ? 0.45 * R.Ln + 1.2 * rc : 0.2 * R.Ln + 0.6 * rc) - 0.3 * rc;
  for (const cc of chamberCentres) dline(new V3(cc.x, cc.y, zTopEx), new V3(cc.x, cc.y, zBotEx));
  const radial = [];
  for (const [i, t] of R.tps.entries()) {
    const shaft = dline(new V3(0, 0, t.z1 + t.explodeSpan[0] + 0.3 * t.rh), new V3(0, 0, t.z0 - t.explodeSpan[1] - 0.3 * t.rh));
    tpGroups[i].add(shaft);
    const zm = 0.5 * (t.z0 + t.z1);
    radial.push({t, l: dline(new V3(0, 0, zm), new V3(t.x, t.y, zm)), zm});
  }
  const shown = Object.fromEntries(LAYERS.map((l) => [l.id, true]));
  let ex = 0;
  const applyVis = () => {
    const open = ex > 0.04;
    for (const f of fades) f.visible = !open;
    layer.flow.visible = shown.flow && !open;
    layer.plume.visible = shown.plume && !open;
    layer.stand.visible = shown.stand && !open;
  };
  const ease = (u) => u * u * (3 - 2 * u);
  const how = newHow();
  const setExplode = (e) => {
    ex = e;
    const at = how.mode === 'all' ? null : shares(explodable, e, how);
    for (const [i, {g, v, d}] of explodable.entries()) {
      const u = at ? at[i] : Math.min(1, Math.max(0, (e - d) / (1 - d)));
      g.position.copy(g.userData.base ??= g.position.clone()).addScaledVector(v, ease(u));
    }
    guides.visible = e > 0.04 && how.mode === 'all';
    guideMat.opacity = Math.min(0.75, e * 2.5);
    for (const {t, l, zm} of radial) {
      const u = Math.min(1, Math.max(0, (e - 0.2) / 0.8));
      const p = l.geometry.attributes.position;
      p.setXYZ(1, t.x + t.vOut.x * ease(u), t.y + t.vOut.y * ease(u), zm);
      p.needsUpdate = true;
      l.computeLineDistances();
    }
    applyVis();
  };
  const setLayer = (id, on) => {
    shown[id] = on;
    layer[id].visible = on;
    applyVis();
  };
  // the bounds of the fully exploded assembly, so the camera can frame it as it opens
  const explodeFit = (() => {
    const hwBox = () => {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      for (const id of ['casing', 'injector', 'rotor', 'combustor', 'gimbal']) box.expandByObject(layer[id]);
      return box;
    };
    const r0 = hwBox().getSize(new V3()).length() / 2;
    setExplode(1);
    const box = hwBox();
    setExplode(0);
    const radius = box.getSize(new V3()).length() / 2;
    // how much further back the camera must sit: the opened assembly against the closed one (the stand excluded)
    return {center: box.getCenter(new V3()), radius, ratio: radius / r0};
  })();
  return {root, update, setCut: () => null, setExplode, explodable, explodeHow: how, setLayer, glowers, layers: layer, info: {Tmin, Tmax}, explodeFit,
    setGlowPass: (on) => {
      for (const m of flames) m.uniforms.uG.value = on ? 0.22 : 1;
    },
    setFlowColor: (m) => (flowMode = m), setThermal, setGrowth: () => null, setPlayRate: () => null, setVibration: () => null, flowRange: ranges};

  function tubeGeo(p, r, n = 64) {
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'centripetal'), segs(n), r, 12, false);
  }
}
void tube;
