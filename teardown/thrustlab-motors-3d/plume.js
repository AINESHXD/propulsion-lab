// Plumes for the motors page, in the liquid viewer's language (teardown/thrustlab-3d/engine.js): the same additive
// flame shader (noise carried downstream, brightest where the surface is seen face-on), the same free-jet shape rule
// and the same shock-cell spacing, driven here by each instant of the solver's burn.
//
// Shape: above ambient pressure (underexpanded, and always in vacuum) the jet blooms outward; below it
// (overexpanded) the outside air pinches it and shock cells show as bands, their spacing from the fully expanded jet
// Mach number. That number comes from the solved chamber pressure, the ambient pressure and the solver's gamma.
// Colour, smoke density and the speed the noise drifts at are visual choices, not solver output.
import * as THREE from 'three';

const TAU = Math.PI * 2;

const VS = `varying vec3 vL; varying vec3 vN; varying vec3 vV;
  void main() { vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal);
    vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const NOISE = `
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vn(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  float fbm(vec3 p) { float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;
const FLAME_FS = `uniform sampler2D uRamp; uniform float uT, uZ0, uZ1, uV, uK, uS, uG, uCell, uCells;
  varying vec3 vL; varying vec3 vN; varying vec3 vV;${NOISE}
  void main() {
    float u = clamp((uZ0 - vL.z) / (uZ0 - uZ1), 0.0, 1.0);
    vec3 q = vec3(vL.x, vL.y, vL.z + uT * uV * sign(uZ0 - uZ1)) / uK;
    float n = fbm(q);
    float edge = abs(dot(normalize(vN), normalize(vV)));
    float a = uS * uG * pow(edge, 1.3) * (0.25 + 1.3 * n * n) * smoothstep(0.0, 0.04, u) * (1.0 - smoothstep(0.75, 1.0, u));
    if (uCells > 0.5) {
      float d = max(0.0, abs(uZ0 - vL.z) / uCell);
      float band = pow(0.5 + 0.5 * cos(6.2831853 * d), 8.0);
      a *= (0.35 + 2.4 * band * exp(-d / uCells));
    }
    gl_FragColor = vec4(texture2D(uRamp, vec2(u, 0.5)).rgb * a, 1.0);
  }`;
// exhaust smoke: ordinary (not additive) blending, so it greys the backdrop instead of lighting it
const SMOKE_FS = `uniform float uT, uZ0, uZ1, uV, uK, uS; uniform vec3 uC;
  varying vec3 vL; varying vec3 vN; varying vec3 vV;${NOISE}
  void main() {
    float u = clamp((uZ0 - vL.z) / (uZ0 - uZ1), 0.0, 1.0);
    float n = fbm(vec3(vL.x, vL.y, vL.z + uT * uV) / uK);
    float edge = abs(dot(normalize(vN), normalize(vV)));
    float a = uS * pow(edge, 0.8) * smoothstep(0.0, 0.18, u) * pow(1.0 - u, 1.4) * clamp(1.6 * n - 0.35, 0.0, 1.0);
    gl_FragColor = vec4(uC * (0.75 + 0.35 * n), clamp(a, 0.0, 0.85));
  }`;

function ramp(rgb) {
  const N = 64;
  const data = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) data.set([...rgb(i / (N - 1)), 1], i * 4);
  const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// flame colour along the jet, u = 0 at the exit; visual, by propellant family
export const COLOURS = {
  // aluminised composites burn white-hot at the exit
  aluminised: (u) => [1.0, 0.86 - 0.3 * u, 0.6 - 0.45 * u].map((c) => c * 0.9 * (1 - u) ** 0.9),
  KNSU: (u) => [1.0, 0.55 - 0.2 * u, 0.3 - 0.2 * u].map((c) => c * 0.8 * (1 - u)),
  HTPB: (u) => [0.95, 0.52 * (1 - u) ** 1.3 + 0.08, 0.2 * (1 - u) ** 2 + 0.03].map((c) => c * 0.8 * (1 - 0.7 * u)),
  PARAFFIN: (u) => [1.0, 0.66 * (1 - u) ** 1.2 + 0.1, 0.28 * (1 - u) ** 2 + 0.04].map((c) => c * 0.85 * (1 - 0.7 * u)),
  xenonHall: (u) => [0.5 + 0.2 * u, 0.48, 1.0].map((c) => c * 0.5 * (1 - u) ** 1.3),
  xenonIon: (u) => [0.38, 0.58, 1.0].map((c) => c * 0.45 * (1 - u) ** 1.3),
};

function lathe(pts, seg = 72) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  return g;
}

function flameMat(rgb, z0, z1, K) {
  return new THREE.ShaderMaterial({
    uniforms: {uRamp: {value: ramp(rgb)}, uT: {value: 0}, uZ0: {value: z0}, uZ1: {value: z1}, uV: {value: 6 * K}, uK: {value: K}, uS: {value: 1}, uG: {value: 1},
      uCell: {value: 1}, uCells: {value: 0}},
    vertexShader: VS, fragmentShader: FLAME_FS, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/** the free-jet outline and shock-cell spacing from one instant of the solve (the liquid viewer's rule) */
export function jetShape({re, pc, pe, pa, gamma: g, me}) {
  const vac = pa < 50;
  const Mj = vac ? me : Math.sqrt(Math.max(1.01, (2 / (g - 1)) * ((pc / pa) ** ((g - 1) / g) - 1)));
  const spacing = 1.306 * re * Math.sqrt(Math.max(0.05, Mj * Mj - 1));
  const pr = pe / Math.max(pa, 1);
  const Lp = vac ? 7 * re : Math.max(8 * re, 6 * spacing);
  const ang = vac ? 0 : Math.max(-0.2, Math.min(0.45, 0.2 * Math.log(pr)));
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const s = u * Lp;
    const mean = vac ? re * (1 + 1.5 * Math.tanh(s / (2.2 * re))) : re * (1 + 0.8 * Math.tanh((s * Math.tan(ang)) / re) + 0.12 * u);
    pts.push([Math.max(0.35 * re, mean) * (1 - 0.85 * u ** 5) + 1e-4, s]);
  }
  return {pts, Lp, cells: vac || Math.abs(Math.log(pr)) < 0.04 ? null : {spacing, n: 3.5}, Mj};
}

/**
 * A chemical rocket's plume and smoke from the nozzle exit at z = ze, firing toward -z.
 * update({pc, pe, pa, gamma, me, strength, t}) reshapes it when the solved pressures move and sets its brightness.
 */
export function rocketPlume({re, ze, colour, smoke = 0}) {
  const group = new THREE.Group();
  const K = 0.7 * re;
  const flame = new THREE.Mesh(new THREE.BufferGeometry(), flameMat(colour, ze, ze - 8 * re, K));
  flame.renderOrder = 5;
  // a bright core just behind the exit plane
  const core = new THREE.Mesh(lathe([[1e-4, ze], [re * 0.92, ze - 0.02 * re], [re * 0.7, ze - 1.6 * re], [1e-4, ze - 2.6 * re]]), flameMat(colour, ze, ze - 2.6 * re, 0.4 * re));
  core.material.uniforms.uS.value = 1.4;
  core.renderOrder = 6;
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {uT: {value: 0}, uZ0: {value: ze}, uZ1: {value: ze - 28 * re}, uV: {value: 1.5 * re}, uK: {value: 1.6 * re}, uS: {value: 0}, uC: {value: new THREE.Color('#b9bcc2')}},
    vertexShader: VS, fragmentShader: SMOKE_FS, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide,
  });
  const smokeMesh = new THREE.Mesh(lathe([[re * 0.9, ze - 2 * re], [re * 1.6, ze - 7 * re], [re * 3.5, ze - 16 * re], [re * 5.5, ze - 28 * re]], 48), smokeMat);
  smokeMesh.renderOrder = 4;
  smokeMesh.layers.set(2);
  flame.userData.spark = core.userData.spark = true;
  group.add(smokeMesh, flame, core);
  let key = null;
  return {
    group,
    update({pc, pe, pa, gamma, me, strength, t}) {
      const on = strength > 0 && pc > 0;
      flame.visible = core.visible = on;
      smokeMesh.visible = smoke > 0 && strength > 0;
      if (on) {
        // reshape only when the pressure ratio has moved enough to see
        const k = Math.round(Math.log(pe / Math.max(pa, 1)) * 25) + ':' + Math.round(Math.log(pc) * 25);
        if (k !== key) {
          key = k;
          const J = jetShape({re, pc, pe, pa, gamma, me});
          flame.geometry.dispose();
          flame.geometry = lathe([[1e-4, ze], ...J.pts.map(([r, s]) => [r, ze - s]), [1e-4, ze - J.Lp]], 96);
          const U = flame.material.uniforms;
          U.uZ1.value = ze - J.Lp;
          U.uCell.value = J.cells?.spacing ?? 1;
          U.uCells.value = J.cells ? J.cells.n : 0;
        }
      }
      for (const m of [flame.material, core.material]) m.uniforms.uT.value = t;
      flame.material.uniforms.uS.value = strength;
      core.material.uniforms.uS.value = 1.4 * strength;
      smokeMat.uniforms.uT.value = t;
      smokeMat.uniforms.uS.value = smoke * Math.min(1, strength * 1.5);
    },
  };
}

/** an electric thruster's beam from the exit plane at z = 0, firing toward +z (schematic shape) */
export function beamPlume({kind, D, ro, ri}) {
  const group = new THREE.Group();
  const L = D * 2.4;
  const colour = kind === 'hall' ? COLOURS.xenonHall : COLOURS.xenonIon;
  const K = 0.12 * D;
  const parts = kind === 'hall'
    // an annular jet off the channel that fills in on the axis downstream
    ? [[[(ro + ri) / 2, 0.002], [ro * 1.15, D * 0.25], [ro * 1.9, D * 1.2], [ro * 2.6, L]], [[(ro + ri) / 2, 0.002], [ri * 0.75, D * 0.3], [1e-4, D * 0.9]]]
    : [[[ro * 0.86, 0.012], [ro * 1.0, D * 0.6], [ro * 1.6, L]], [[ro * 0.6, 0.012], [ro * 0.7, D * 0.8], [ro * 1.1, L]]];
  const mats = parts.map((pts) => {
    const m = flameMat(colour, 0, pts[pts.length - 1][1], K);
    m.uniforms.uV.value = 3 * K;
    const mesh = new THREE.Mesh(lathe(pts, 72), m);
    mesh.renderOrder = 5;
    mesh.userData.spark = true;
    group.add(mesh);
    return m;
  });
  return {
    group,
    update({strength, t}) {
      for (const m of mats) {
        m.uniforms.uS.value = strength;
        m.uniforms.uT.value = t;
      }
    },
  };
}

export {TAU};
