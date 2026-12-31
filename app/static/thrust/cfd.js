/* ThrustLab CFD: the engine's start-up and plume, solved live on the GPU.

   2D axisymmetric compressible Euler equations on a uniform (x, r) grid, finite volume:
     U_t + F(U)_x + G(U)_r = -(1/r) H(U),   U = [rho, rho u, rho v, E]
   with MUSCL reconstruction of the primitive variables (van Leer limiter), HLLC fluxes and a two-stage
   SSP Runge-Kutta step, all in WebGL2 fragment shaders on float textures. An exhaust mass fraction rides
   along as a passive scalar (upwind on the HLLC mass flux), so exhaust can be told from air.

   The nozzle is the one ThrustLab sized: chamber, throat and bell in throat radii, as reflecting walls on
   the grid. The injector face is a subsonic stagnation inflow: it takes its velocity from the gas beside it
   and sets pressure and temperature isentropically from the chamber's stagnation state, whose pressure is
   ramped up from ambient. So the run starts the engine: the starting shock and vortex ring leave the bell,
   and the plume settles into its shock train.

   One gas, with an effective ratio of specific heats chosen so this nozzle's exit-to-chamber pressure
   ratio equals ThrustLab's equilibrium result, and R*Tc set from c*, so the mass flow matches too. Air and
   exhaust share that gas, so the mixing layer's density is approximate. Variables are scaled by the
   ambient pressure and density, lengths by the throat radius.
*/
(function () {
  "use strict";
  const G0 = 9.80665, R_AIR = 287.05;

  const VS = `#version 300 es
layout(location = 0) in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0., 1.); }`;

  const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uIn; uniform sampler2D uInY; uniform sampler2D uMask; uniform ivec2 uN; uniform float uGam;
uniform vec2 uRes;   // chamber stagnation (p0 now, T0)
int maskAt(ivec2 c){ float m = texelFetch(uMask, c, 0).r; return m > 0.6 ? 2 : (m > 0.2 ? 1 : 0); }
vec4 prim(vec4 U){ float r = max(U.x, 1e-6); float u = U.y / r, v = U.z / r;
  return vec4(r, u, v, max((uGam - 1.) * (U.w - 0.5 * r * (u * u + v * v)), 1e-6)); }
vec4 cons(vec4 W){ return vec4(W.x, W.x * W.y, W.x * W.z, W.w / (uGam - 1.) + 0.5 * W.x * (W.y * W.y + W.z * W.z)); }
`;

  const STEP = COMMON + `
uniform sampler2D uBase; uniform sampler2D uBaseY; uniform float uDt, uDx, uA, uB;
layout(location = 0) out vec4 o; layout(location = 1) out vec4 oY;
// a cell's primitive state, with the axis mirrored. Beyond the far edges lies still ambient air: gas leaving faster than
// sound keeps its own state, slower gas meets the ambient pressure, and whatever is drawn in is ambient air. Copying the
// edge cell in every case would leave nothing to hold the surroundings at the ambient pressure, and they would drift
vec4 cellW(ivec2 c, out int m){
  bool mir = c.y < 0; if (mir) c.y = -c.y - 1;
  ivec2 e = clamp(c, ivec2(0), uN - 1); m = maskAt(e);
  vec4 W = prim(texelFetch(uIn, e, 0)); if (mir) W.z = -W.z;
  if (e != c) {
    float un = c.x < 0 ? -W.y : c.x >= uN.x ? W.y : W.z;
    if (un <= 0.) W = vec4(1., 0., 0., 1.); else if (un * un < uGam * W.w / W.x) W.w = 1.;
  }
  return W;
}
// exhaust fraction of a neighbour; walls take the cell's own value
float yAt(ivec2 c, float self){
  if (c.y < 0) c.y = -c.y - 1;
  if (c.x < 0 || c.x >= uN.x || c.y >= uN.y) return 0.;   // only read when gas flows in, and that is air
  if (maskAt(c) == 1) return self;
  return clamp(texelFetch(uInY, c, 0).x / max(texelFetch(uIn, c, 0).x, 1e-6), 0., 1.);
}
vec4 refl(vec4 W, int ax){ if (ax == 0) W.y = -W.y; else W.z = -W.z; return W; }
float vl(float a, float b){ return a * b > 0. ? 2. * a * b / (a + b) : 0.; }
vec4 lim(vec4 a, vec4 b){ return vec4(vl(a.x, b.x), vl(a.y, b.y), vl(a.z, b.z), vl(a.w, b.w)); }
// HLLC flux, normal velocity in .y and tangential in .z
vec4 hllc(vec4 L, vec4 R){
  float g = uGam, cL = sqrt(g * L.w / L.x), cR = sqrt(g * R.w / R.x);
  float SL = min(L.y - cL, R.y - cR), SR = max(L.y + cL, R.y + cR);
  float EL = L.w / (g - 1.) + 0.5 * L.x * (L.y * L.y + L.z * L.z), ER = R.w / (g - 1.) + 0.5 * R.x * (R.y * R.y + R.z * R.z);
  vec4 FL = vec4(L.x * L.y, L.x * L.y * L.y + L.w, L.x * L.y * L.z, (EL + L.w) * L.y);
  vec4 FR = vec4(R.x * R.y, R.x * R.y * R.y + R.w, R.x * R.y * R.z, (ER + R.w) * R.y);
  if (SL >= 0.) return FL; if (SR <= 0.) return FR;
  float SM = (R.w - L.w + L.x * L.y * (SL - L.y) - R.x * R.y * (SR - R.y)) / (L.x * (SL - L.y) - R.x * (SR - R.y));
  if (SM >= 0.) { float f = L.x * (SL - L.y) / (SL - SM);
    vec4 Us = f * vec4(1., SM, L.z, EL / L.x + (SM - L.y) * (SM + L.w / (L.x * (SL - L.y))));
    return FL + SL * (Us - vec4(L.x, L.x * L.y, L.x * L.z, EL)); }
  float f = R.x * (SR - R.y) / (SR - SM);
  vec4 Us = f * vec4(1., SM, R.z, ER / R.x + (SM - R.y) * (SM + R.w / (R.x * (SR - R.y))));
  return FR + SR * (Us - vec4(R.x, R.x * R.y, R.x * R.z, ER));
}
bool ok(vec4 W){ return W.x > 1e-5 && W.w > 1e-5; }
// the two face fluxes along one axis (0: x, 1: r), in conserved order [mass, x-mom, r-mom, energy]
void faces(ivec2 c, vec4 W0, int ax, out vec4 Fm, out vec4 Fp){
  ivec2 d = ax == 0 ? ivec2(1, 0) : ivec2(0, 1);
  int m; vec4 Wp1 = cellW(c + d, m), Wp2; bool sp = m == 1;
  if (sp) { Wp1 = refl(W0, ax); }
  vec4 Wm1 = cellW(c - d, m), Wm2; bool sm = m == 1;
  if (sm) { Wm1 = refl(W0, ax); }
  if (sp) Wp2 = sm ? refl(W0, ax) : refl(Wm1, ax); else { Wp2 = cellW(c + 2 * d, m); if (m == 1) Wp2 = refl(Wp1, ax); }
  if (sm) Wm2 = sp ? refl(W0, ax) : refl(Wp1, ax); else { Wm2 = cellW(c - 2 * d, m); if (m == 1) Wm2 = refl(Wm1, ax); }
  vec4 s0 = lim(W0 - Wm1, Wp1 - W0), sP = lim(Wp1 - W0, Wp2 - Wp1), sM = lim(Wm1 - Wm2, W0 - Wm1);
  vec4 aL = W0 + 0.5 * s0, aR = Wp1 - 0.5 * sP, bL = Wm1 + 0.5 * sM, bR = W0 - 0.5 * s0;
  if (!ok(aL) || !ok(aR)) { aL = W0; aR = Wp1; }
  if (!ok(bL) || !ok(bR)) { bL = Wm1; bR = W0; }
  if (ax == 0) { Fp = hllc(aL, aR); Fm = hllc(bL, bR); }
  else { vec4 f = hllc(aL.xzyw, aR.xzyw); Fp = f.xzyw; f = hllc(bL.xzyw, bR.xzyw); Fm = f.xzyw; }
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); int m = maskAt(c);
  if (m == 2) {  // injector face: subsonic stagnation inflow
    float g = uGam, p0 = uRes.x, T0 = uRes.y, u = 0.;
    for (int k = 1; k <= 4; k++) { ivec2 n = c + ivec2(k, 0); if (maskAt(n) == 0) { u = prim(texelFetch(uIn, n, 0)).y; break; } }
    u = clamp(u, 0., 0.6 * sqrt(g * T0));
    float T = T0 - 0.5 * (g - 1.) / g * u * u, p = p0 * pow(T / T0, g / (g - 1.));
    o = cons(vec4(p / T, u, 0., p)); oY = vec4(p / T, 0., 0., 0.); return;
  }
  if (m == 1) { o = cons(vec4(1., 0., 0., 1.)); oY = vec4(0.); return; }
  vec4 U = texelFetch(uIn, c, 0), W0 = prim(U);
  vec4 Fm, Fp, Gm, Gp; faces(c, W0, 0, Fm, Fp); faces(c, W0, 1, Gm, Gp);
  float r = (float(c.y) + 0.5) * uDx, E = U.w;
  vec4 H = vec4(W0.x * W0.z, W0.x * W0.y * W0.z, W0.x * W0.z * W0.z, (E + W0.w) * W0.z);
  vec4 L = -(Fp - Fm) / uDx - (Gp - Gm) / uDx - H / r;
  vec4 Un = uA * texelFetch(uBase, c, 0) + uB * (U + uDt * L);
  vec4 Wn = prim(Un); Wn.x = max(Wn.x, 1e-4); Wn.w = max(Wn.w, 1e-4);
  o = cons(Wn);
  // exhaust fraction, carried on the mass fluxes (upwind)
  float rY = texelFetch(uInY, c, 0).x, Y0 = clamp(rY / W0.x, 0., 1.);
  float yxp = yAt(c + ivec2(1, 0), Y0), yxm = yAt(c - ivec2(1, 0), Y0), yrp = yAt(c + ivec2(0, 1), Y0), yrm = yAt(c - ivec2(0, 1), Y0);
  float fp = Fp.x * (Fp.x > 0. ? Y0 : yxp), fm = Fm.x * (Fm.x > 0. ? yxm : Y0);
  float gp = Gp.x * (Gp.x > 0. ? Y0 : yrp), gm = Gm.x * (Gm.x > 0. ? yrm : Y0);
  float LY = -(fp - fm) / uDx - (gp - gm) / uDx - rY * W0.z / r;
  float rYn = uA * texelFetch(uBaseY, c, 0).x + uB * (rY + uDt * LY);
  oY = vec4(clamp(rYn, 0., Wn.x), 0., 0., 0.);
}`;

  // display: the field mirrored about the axis, sampled smoothly between cell centres (wall cells left out
  // of the blend), with the nozzle drawn from its true contour and anti-aliased, not from the stepped grid.
  // Exhaust (by its tracked mass fraction) is coloured by temperature, the mixing layer pink, air dark; the
  // density gradient (numerical schlieren) shows the shocks.
  const SHOW = COMMON + `
in vec2 uv; out vec4 o;
uniform float uT0; uniform sampler2D uWall; uniform int uNW;
uniform vec4 uGeo;   // x0 (injector face), lb (exit), tw (wall thickness), rc (chamber radius)
uniform vec3 uDom;   // xmin, dx, pixel size in throat radii
vec4 cellP(ivec2 c, out float y){
  if (c.y < 0) c.y = -c.y - 1;
  c = clamp(c, ivec2(0), uN - 1);
  vec4 U = texelFetch(uIn, c, 0); y = clamp(texelFetch(uInY, c, 0).x / max(U.x, 1e-6), 0., 1.);
  return prim(U);
}
bool wallCell(ivec2 c){ if (c.y < 0) c.y = -c.y - 1; c = clamp(c, ivec2(0), uN - 1); return maskAt(c) == 1; }
// bilinear over the fluid cells around q (cell units, centres at +0.5)
float samp(vec2 q, out vec4 Wo, out float Yo){
  vec2 f = q - 0.5; ivec2 b = ivec2(floor(f)); vec2 t = f - vec2(b);
  vec4 acc = vec4(0.); float ya = 0., ws = 0.;
  for (int k = 0; k < 4; k++) {
    ivec2 d = ivec2(k & 1, k >> 1), c = b + d;
    if (wallCell(c)) continue;
    float w = (d.x == 1 ? t.x : 1. - t.x) * (d.y == 1 ? t.y : 1. - t.y) + 1e-5;
    float y; vec4 Wc = cellP(c, y); acc += w * Wc; ya += w * y; ws += w;
  }
  if (ws < 1e-4) { Wo = vec4(1., 0., 0., 1.); Yo = 0.; return 0.; }
  Wo = acc / ws; Yo = ya / ws; return ws;
}
float rin(float X){
  float u = (X - uDom.x) / (float(uN.x) * uDom.y) * float(uNW - 1);
  int i = int(clamp(floor(u), 0., float(uNW - 2)));
  float a = texelFetch(uWall, ivec2(i, 0), 0).r, b = texelFetch(uWall, ivec2(i + 1, 0), 0).r;
  return mix(a, b, clamp(u - float(i), 0., 1.));
}
void main(){
  vec3 bg = vec3(0.027, 0.027, 0.06);
  float X = uDom.x + uv.x * float(uN.x) * uDom.y, R = abs(uv.y * 2. - 1.) * float(uN.y) * uDom.y, ps = uDom.z;
  // the nozzle wall, from the contour: coverage of this pixel, anti-aliased over one pixel
  float x0 = uGeo.x, lb = uGeo.y, tw = uGeo.z, rc = uGeo.w, cov = 0., shade = 0.;
  if (X > x0 - tw - ps && X < lb + ps) {
    float ri = rin(X), sl = (rin(X + ps) - rin(X - ps)) / (2. * ps), k = inversesqrt(1. + sl * sl);
    float d = min(min((R - ri) * k, (ri + tw - R) * k), min(lb - X, X - x0 + tw));
    float dp = min(min(X - (x0 - tw), rc + tw - R), x0 - X);   // injector plate
    cov = clamp(max(d, dp) / ps + 0.5, 0., 1.);
    shade = clamp((R - ri) / tw, 0., 1.);
  }
  vec2 q = vec2((X - uDom.x) / uDom.y, R / uDom.y);
  vec3 col = bg;
  if (q.x >= 0. && q.x < float(uN.x) && q.y < float(uN.y)) {
    vec4 w; float h;
    if (samp(q, w, h) > 0.) {
      float T = w.w / w.x, tn = clamp((T - 1.) / (uT0 - 1.), 0., 1.);
      vec4 a, b2, c2, d2; float yy;
      samp(q + vec2(1., 0.), a, yy); samp(q - vec2(1., 0.), b2, yy); samp(q + vec2(0., 1.), c2, yy); samp(q - vec2(0., 1.), d2, yy);
      float gx = log(a.x) - log(b2.x), gy = log(c2.x) - log(d2.x);
      float sch = clamp(sqrt(gx * gx + gy * gy) * 1.4, 0., 1.);
      vec3 cold = vec3(0.36, 0.30, 0.80), mid = vec3(0.66, 0.60, 1.0), hot = vec3(1.0, 0.95, 1.0), pink = vec3(0.92, 0.50, 0.84);
      vec3 core = tn < 0.4 ? mix(cold, mid, tn / 0.4) : mix(mid, hot, (tn - 0.4) / 0.6);
      vec3 gas = mix(pink, core, smoothstep(0.6, 0.95, h));
      col = mix(bg, gas, smoothstep(0.22, 0.75, h) * (0.55 + 0.45 * smoothstep(0.5, 0.9, h)));
      col += vec3(0.50, 0.46, 0.92) * sch * (0.12 + 0.55 * h);
    }
  }
  vec3 metal = mix(vec3(0.86, 0.86, 0.90), vec3(0.52, 0.52, 0.58), shade);
  o = vec4(mix(col, metal, cov), 1.);
}`;

  function compile(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }

  // effective gamma: the one for which this area ratio expands Pc to ThrustLab's exit pressure
  function gammaFor(eps, peOverPc) {
    const pr = (g) => {
      let lo = 1.0001, hi = 30; // supersonic Mach for the area ratio
      const ar = (M) => (1 / M) * ((2 / (g + 1)) * (1 + 0.5 * (g - 1) * M * M)) ** ((g + 1) / (2 * (g - 1)));
      for (let i = 0; i < 80; i++) { const M = 0.5 * (lo + hi); if (ar(M) > eps) hi = M; else lo = M; }
      const M = 0.5 * (lo + hi); return (1 + 0.5 * (g - 1) * M * M) ** (-g / (g - 1));
    };
    let lo = 1.03, hi = 1.45;   // down to two-phase sugar propellants (KNSU, 1.044)
    for (let i = 0; i < 60; i++) { const g = 0.5 * (lo + hi); if (pr(g) > peOverPc) lo = g; else hi = g; }
    return 0.5 * (lo + hi);
  }

  // the nozzle in throat radii, throat at x = 0
  function nozzle(eps) {
    const re = Math.sqrt(eps), rc = Math.sqrt(3), lconv = 1.6, lcyl = 1.6;
    const lb = (0.8 * (re - 1)) / Math.tan((15 * Math.PI) / 180);
    // downstream of the throat: a 0.382 rt arc to the initial bell angle, then a parabola (Bezier) to the exit
    const tn = (30 * Math.PI) / 180, te = (8 * Math.PI) / 180, ra = 0.382, xa = ra * Math.sin(tn), ya = 1 + ra * (1 - Math.cos(tn));
    const qx = (re - ya + xa * Math.tan(tn) - lb * Math.tan(te)) / (Math.tan(tn) - Math.tan(te)), qy = ya + (qx - xa) * Math.tan(tn);
    const bez = []; for (let i = 0; i <= 400; i++) { const t = i / 400, a = (1 - t) ** 2, b = 2 * t * (1 - t), c = t * t; bez.push([a * xa + b * qx + c * lb, a * ya + b * qy + c * re]); }
    const rin = (x) => {
      if (x <= -lconv) return rc;
      if (x <= 0) return 1 + (rc - 1) * 0.5 * (1 - Math.cos((Math.PI * -x) / lconv));
      if (x <= xa) return 1 + ra - Math.sqrt(ra * ra - x * x);
      for (let i = 1; i < bez.length; i++) if (bez[i][0] >= x) { const [x0, y0] = bez[i - 1], [x1, y1] = bez[i]; return y0 + ((y1 - y0) * (x - x0)) / Math.max(x1 - x0, 1e-9); }
      return re;
    };
    return { re, rc, lb, x0: -(lconv + lcyl), rin };
  }

  function create(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
    let progStep, progShow, vao;
    const ready = () => {
      progStep = compile(gl, VS, STEP); progShow = compile(gl, VS, SHOW);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    };
    try { ready(); } catch (e) { console.error(e); return null; }

    let S = null, raf = 0, running = false, visible = true, onStats = null, frame = 0;
    const ftex = (w, h, data) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      return t;
    };
    // one time level: the flow state and the exhaust fraction, written together (two colour attachments)
    const level = (w, h, U, Y) => {
      const t = ftex(w, h, U), y = ftex(w, h, Y), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, y, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return { t, y, fb };
    };
    const initial = (n, gam) => { const U = new Float32Array(n * 4); for (let k = 0; k < n; k++) { U[k * 4] = 1; U[k * 4 + 3] = 1 / (gam - 1); } return U; };

    function free() {
      if (!S) return;
      for (const b of S.buf) { gl.deleteTexture(b.t); gl.deleteTexture(b.y); gl.deleteFramebuffer(b.fb); }
      gl.deleteTexture(S.mask); gl.deleteTexture(S.wall); S = null;
    }

    // set up a run for this engine: e = {chamber, ambient_Pa, ambient_K, nx}
    let asked = null;   // the last case, to run again if the graphics card drops the page
    function setup(e) {
      asked = e;
      if (gl.isContextLost()) return;
      free();
      const ch = e.chamber, eps = ch.area_ratio, Pc = ch.chamber_pressure_Pa;
      const pa = Math.max(e.ambient_Pa, Pc / 3000), Ta = e.ambient_K;
      const gam = gammaFor(eps, ch.exit_pressure_Pa / Pc);
      const phi2 = (2 / (gam + 1)) ** ((gam + 1) / (gam - 1));
      const RTc = ch.cstar_m_s ** 2 * gam * phi2;                 // so the throat passes ThrustLab's mass flow
      const T0 = RTc / (R_AIR * Ta), p0 = Pc / pa, rho0 = p0 / T0; // scaled: ambient p = rho = 1
      const nz = nozzle(eps), rt = ch.throat_diameter_m / 2;
      const nx = e.nx || 640, xmin = nz.x0 - 0.9, plume = 1.7 * (nz.lb + nz.re);
      const Lx = nz.lb + plume - xmin, dx = Lx / nx, Rmax = Math.max(2.3 * nz.re, 0.3 * Lx), ny = Math.round(Rmax / dx);
      const tw = Math.max(0.3, 2.5 * dx);
      const mask = new Uint8Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const x = xmin + (i + 0.5) * dx, r = (j + 0.5) * dx;
        let m = 0;
        if (x >= nz.x0 - tw && x <= nz.lb) {
          const ri = nz.rin(Math.max(x, nz.x0));
          if (x < nz.x0) { if (r <= nz.rc + tw) m = 100; }          // injector plate
          // a cell is wall when its centre is outside the contour, so the stepped wall rounds to the nearest face
          else if (r >= ri && r <= ri + tw) m = 100;                  // chamber and nozzle wall
          else if (x < nz.x0 + 2 * dx && r < ri) m = 200;            // injector face
        }
        mask[j * nx + i] = m;
      }
      const mt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, mt);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, nx, ny, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      const NW = 2048, wall = new Float32Array(NW * 4);
      for (let i = 0; i < NW; i++) { const x = xmin + (i / (NW - 1)) * Lx; wall[i * 4] = x >= nz.x0 && x <= nz.lb + dx ? nz.rin(Math.min(x, nz.lb)) : 0; }
      const wt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, wt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NW, 1, 0, gl.RGBA, gl.FLOAT, wall);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      const U = initial(nx * ny, gam), Y = new Float32Array(nx * ny * 4);
      const buf = [level(nx, ny, U, Y), level(nx, ny, U, Y), level(nx, ny, U, Y)];
      const c0 = Math.sqrt(gam * T0), smax = c0 * (1 + Math.sqrt(2 / (gam - 1))) + 2;
      const dt = (0.22 * dx) / smax, vref = Math.sqrt(R_AIR * Ta);
      const ie = Math.min(nx - 1, Math.floor((nz.lb - xmin) / dx) - 1);
      const tFlow = Lx / (0.8 * c0 * Math.sqrt(2 / (gam - 1)));
      S = { nx, ny, dx, xmin, Lx, Rmax, nz, gam, T0, p0, rho0, pa, Ta, rt, Tc: ch.chamber_temperature_K, dt, t: 0, ramp: 0.15 * tFlow, tMin: 8 * tFlow, tWin: 3 * tFlow, tEnd: 60 * tFlow, hist: [], done: false, drift: null,
            buf, cur: 0, mask: mt, wall: wt, NW, tw, ie, vref, steps: 0, spf: 8 };
      canvas.dataset.grid = `${nx}×${ny}`;
      resize();
      return S;
    }

    function resize() {
      if (!S) return;
      const w = canvas.clientWidth, dpr = Math.min(window.devicePixelRatio || 1, 2);
      const h = Math.round((w * 2 * S.Rmax) / S.Lx);
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      draw();
    }

    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    function stepN(n) {
      const P = progStep; gl.useProgram(P.p); gl.bindVertexArray(vao); gl.viewport(0, 0, S.nx, S.ny);
      gl.uniform2i(P.u.uN, S.nx, S.ny); gl.uniform1f(P.u.uGam, S.gam); gl.uniform1f(P.u.uDx, S.dx); gl.uniform1f(P.u.uDt, S.dt);
      gl.uniform1i(P.u.uIn, 0); gl.uniform1i(P.u.uBase, 1); gl.uniform1i(P.u.uMask, 2); gl.uniform1i(P.u.uInY, 3); gl.uniform1i(P.u.uBaseY, 4);
      bind(2, S.mask);
      for (let s = 0; s < n; s++) {
        const x = Math.min(1, S.t / S.ramp), ramp = x * x * (3 - 2 * x);
        gl.uniform2f(P.u.uRes, 1 + (S.p0 - 1) * ramp, S.T0);
        const a = S.buf[S.cur], b = S.buf[(S.cur + 1) % 3], c = S.buf[(S.cur + 2) % 3];
        // stage 1: b = a + dt L(a)
        gl.uniform1f(P.u.uA, 0); gl.uniform1f(P.u.uB, 1);
        bind(0, a.t); bind(1, a.t); bind(3, a.y); bind(4, a.y);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        // stage 2: c = a/2 + (b + dt L(b))/2
        gl.uniform1f(P.u.uA, 0.5); gl.uniform1f(P.u.uB, 0.5);
        bind(0, b.t); bind(1, a.t); bind(3, b.y); bind(4, a.y);
        gl.bindFramebuffer(gl.FRAMEBUFFER, c.fb); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        S.cur = (S.cur + 2) % 3; S.t += S.dt; S.steps++;
      }
    }

    function draw() {
      if (!S) return;
      const P = progShow; gl.useProgram(P.p); gl.bindVertexArray(vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2i(P.u.uN, S.nx, S.ny); gl.uniform1f(P.u.uGam, S.gam); gl.uniform1f(P.u.uT0, S.T0);
      gl.uniform1i(P.u.uIn, 0); gl.uniform1i(P.u.uMask, 2); gl.uniform1i(P.u.uInY, 3); gl.uniform1i(P.u.uWall, 5); gl.uniform1i(P.u.uNW, S.NW);
      gl.uniform4f(P.u.uGeo, S.nz.x0, S.nz.lb, S.tw, S.nz.rc); gl.uniform3f(P.u.uDom, S.xmin, S.dx, S.Lx / canvas.width);
      bind(0, S.buf[S.cur].t); bind(2, S.mask); bind(3, S.buf[S.cur].y); bind(5, S.wall);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // mean pressure along the outer edge, as a share of the ambient pressure: about 1 as long as the surroundings hold
    function edge() {
      const { nx, ny, gam } = S, a = new Float32Array(nx * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.buf[S.cur].fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, ny - 1, nx, 1, gl.RGBA, gl.FLOAT, a);
      let m = 0; for (let k = 0; k < nx * 4; k += 4) m += (gam - 1) * (a[k + 3] - (0.5 * (a[k + 1] ** 2 + a[k + 2] ** 2)) / a[k]);
      return m / nx;
    }

    // read the axis and the exit plane back, and turn them into engine numbers
    function stats() {
      const { nx, ny, dx, gam, ie } = S;
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.buf[S.cur].fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      const axis = new Float32Array(nx * 4), col = new Float32Array(ny * 4), thr = new Float32Array(ny * 4), it = Math.round(-S.xmin / dx - 0.5);
      gl.readPixels(0, 0, nx, 1, gl.RGBA, gl.FLOAT, axis);
      gl.readPixels(ie, 0, 1, ny, gl.RGBA, gl.FLOAT, col);
      gl.readPixels(it, 0, 1, ny, gl.RGBA, gl.FLOAT, thr);
      const W = (a, k) => { const r = Math.max(a[k], 1e-6), u = a[k + 1] / r, v = a[k + 2] / r; return [r, u, v, Math.max((gam - 1) * (a[k + 3] - 0.5 * r * (u * u + v * v)), 1e-6)]; };
      const ri = S.nz.rin(S.nz.lb - dx);
      let F = 0, md = 0, pe = 0, an = 0;
      for (let j = 0; j < ny; j++) { const r = (j + 0.5) * dx; if (r > ri) break;
        const [rho, u, , p] = W(col, j * 4), dA = 2 * Math.PI * r * dx;
        F += (rho * u * u + p - 1) * dA; pe += p * dA; an += dA; }
      // mass flow through the throat: steady even when the bell separates and the exit plane is not
      const rt1 = S.nz.rin(0);
      for (let j = 0; j < ny; j++) { const r = (j + 0.5) * dx; if (r > rt1) break; const [rho, u] = W(thr, j * 4); md += rho * u * 2 * Math.PI * r * dx; }
      const M = []; for (let i = 0; i < nx; i++) { const [rho, u, , p] = W(axis, i * 4); M.push([Math.abs(u) / Math.sqrt(gam * p / rho), p / rho]); }
      // Mach disc: the sharpest fall in axis Mach number from supersonic to subsonic downstream of the exit
      let disc = null, best = 0;
      for (let i = ie + 3; i < nx - 3; i++) { const d = M[i - 2][0] - M[i + 2][0]; if (M[i - 2][0] > 1.4 && M[i + 2][0] < 0.95 && d > best) { best = d; disc = i; } }
      const scaleF = S.pa * S.rt * S.rt, scaleM = (S.pa / (R_AIR * S.Ta)) * S.vref * S.rt * S.rt;
      const Tk = (tt) => (S.Tc * tt) / S.T0;
      return {
        t_ms: S.t * (S.rt / S.vref) * 1000, thrust_N: F * scaleF, mdot: md * scaleM, isp_s: md > 0 ? (F * scaleF) / (md * scaleM * G0) : 0,
        exit_mach: M[ie][0], exit_p_Pa: (pe / an) * S.pa, done: S.done, drift: S.drift, settled: S.done && S.t < S.tEnd, grid: `${nx}×${ny}`, gamma: gam,
        disc: disc && { x: (disc + 0.5) / nx, M1: M[disc - 3][0], M2: M[disc + 3][0], T1: Tk(M[disc - 3][1]), T2: Tk(M[disc + 3][1]) },
        exitX: (ie + 1) / nx,
      };
    }

    // run until the flow has settled: thrust and throat flow both hold within 0.5% over the last three flow-through
    // times (and at least eight have passed), or give up at sixty, where some separated bells keep flapping
    function settle(st) {
      S.hist.push([S.t, st.thrust_N, st.mdot]);
      while (S.hist.length > 2 && S.hist[1][0] < S.t - S.tWin) S.hist.shift();
      if (S.hist[0][0] > S.t - S.tWin) { S.drift = null; return; }
      const span = (k) => { let lo = Infinity, hi = -Infinity, m = 0; for (const h of S.hist) { lo = Math.min(lo, h[k]); hi = Math.max(hi, h[k]); m += h[k]; } m /= S.hist.length; return m > 0 ? (hi - lo) / m : 1; };
      S.drift = Math.max(span(1), span(2));
      if ((S.t >= S.tMin && S.drift < 0.005) || S.t >= S.tEnd) S.done = true;
    }

    // as many steps per frame as the GPU finishes in about 15 ms. A frame is only handed over once the last one is done, so
    // work never piles up behind the page and its buttons; the step itself (dt, scheme, grid) does not depend on this
    let fence = null, sent = 0;
    function loop(now) {
      raf = 0;
      if (!S || !running || !visible) return;
      if (fence) {
        if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) { raf = requestAnimationFrame(loop); return; }
        gl.deleteSync(fence); fence = null;
        const ms = performance.now() - sent;
        S.spf = ms > 18 ? Math.max(2, Math.floor(S.spf * Math.max(0.5, 15 / ms))) : ms < 12 ? Math.min(S.spf + 2, 96) : S.spf;
      }
      sent = performance.now();
      stepN(S.t < S.ramp ? Math.min(S.spf, 12) : S.spf);
      draw();
      if (frame++ % 10 === 0) {
        const st = stats();
        settle(st);
        Object.assign(st, { done: S.done, drift: S.drift, settled: S.done && S.t < S.tEnd });
        if (onStats) onStats(st);
      }
      if (S.done) { running = false; return; }
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
      raf = requestAnimationFrame(loop);
    }
    const play = () => { running = true; if (!raf) raf = requestAnimationFrame(loop); };
    const pause = () => { running = false; };
    const restart = () => {
      if (!S) return;
      const U = initial(S.nx * S.ny, S.gam), Y = new Float32Array(S.nx * S.ny * 4);
      for (const b of S.buf) {
        gl.bindTexture(gl.TEXTURE_2D, b.t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S.nx, S.ny, gl.RGBA, gl.FLOAT, U);
        gl.bindTexture(gl.TEXTURE_2D, b.y); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S.nx, S.ny, gl.RGBA, gl.FLOAT, Y);
      }
      S.t = 0; S.steps = 0; S.hist = []; S.done = false; S.drift = null; frame = 0; play();
    };

    // a graphics reset (a driver update, a laptop waking) takes every texture with it: stop, and solve again when it is back
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      cancelAnimationFrame(raf); raf = 0; running = false; S = null; fence = null;
      canvas.parentElement.dataset.lost = "The graphics card dropped this view. It starts again on its own when the card is back.";
    });
    canvas.addEventListener("webglcontextrestored", () => {
      delete canvas.parentElement.dataset.lost;
      gl.getExtension("EXT_color_buffer_float");
      try { ready(); } catch (e) { console.error(e); return; }
      if (asked) setup(asked);
      play();
    });
    if ("IntersectionObserver" in window) new IntersectionObserver((en) => { visible = en[en.length - 1].isIntersecting; if (visible && running && !raf) raf = requestAnimationFrame(loop); }).observe(canvas);
    return {
      setup, play, pause, restart, resize, isRunning: () => running, state: () => S, edge,
      set onStats(f) { onStats = f; },
    };
  }

  window.ThrustCFD = { create, gammaFor, nozzle };
})();
