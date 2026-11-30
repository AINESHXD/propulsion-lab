/* PistonLab combustion CFD: one combustion event, solved live on the GPU.

   A 2D slice through the cylinder (across the bore, along the axis) with a grid that stretches with the piston:
   physical height y = y_crown(t) + eta * h(t), from PistonLab's exact slider-crank, so the gas is compressed and
   expanded by the moving crown itself. The compressible Euler equations in this moving frame,
     d(hU)/dt + d(hF)/dx + d(G - wU)/deta = h S,    w = y_crown'(t) (1 - eta),
   with MUSCL reconstruction (van Leer), HLLC fluxes in each face's own moving frame and a two-stage SSP
   Runge-Kutta step, in WebGL2 fragment shaders on float textures. Scalars (the flame's level set, the end gas's
   ignition integral, diesel fuel) ride along semi-Lagrangian.

   Petrol: a level-set flame front lit at the plug. Its burning speed is set every frame so the burned mass follows
   PistonLab's own Wiebe burn, so the heat release (net of PistonLab's wall loss) is the solver's. The unburned gas
   carries a Livengood-Wu ignition integral (Douaud-Eyzat delay), scaled so PistonLab's own end gas reaches 1 exactly
   at its knock limit: past the limit, pockets of end gas autoignite, burn at once, and ring across the bore.

   Diesel: two fuel jets from the central injector, at a speed from the injection pressure, starting one ignition
   delay (Wolfer) before PistonLab's start of combustion. Fuel self-ignites where it is mixed and hot enough for
   long enough, then burns where the mixture is near stoichiometric, at PistonLab's burn rate.

   Not modelled: turbulence, swirl and squish (a weak assumed tumble is all), flame wrinkling (the flame speed is
   imposed, not predicted), spray break-up and evaporation, and the bowl or pent roof (flat crown and head).
*/
(function () {
  "use strict";
  const D2R = Math.PI / 180;

  const VS = `#version 300 es
layout(location = 0) in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0., 1.); }`;

  const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uIn; uniform sampler2D uInS; uniform ivec2 uN; uniform float uGam;
vec4 prim(vec4 U){ float r = max(U.x, 1e-6); float u = U.y / r, v = U.z / r;
  return vec4(r, u, v, max((uGam - 1.) * (U.w - 0.5 * r * (u * u + v * v)), 1e-6)); }
vec4 cons(vec4 W){ return vec4(W.x, W.x * W.y, W.x * W.z, W.w / (uGam - 1.) + 0.5 * W.x * (W.y * W.y + W.z * W.z)); }
`;

  const STEP = COMMON + `
uniform sampler2D uBase; uniform sampler2D uBaseS;
uniform float uDt, uA, uB, uHin, uHbase, uHnew, uYd, uScal;
uniform float uQ, uST, uEps, uSpark, uR0, uIgn, uTau, uTref, uPref, uDtPhys, uDiesel, uRON;
uniform vec4 uInj;   // x: fuel mass rate per area in the nozzle cells, y: jet speed, z: jet angle, w: on
uniform float uKE;   // diesel: heat-release coefficient per unit weight
layout(location = 0) out vec4 o; layout(location = 1) out vec4 oS;
float dx(){ return 1. / float(uN.x); }
float de(){ return 1. / float(uN.y); }
// a cell's primitive state; outside the walls, the mirror image in the wall's own frame
vec4 cellW(ivec2 c){
  vec4 W;
  if (c.x < 0) { W = prim(texelFetch(uIn, ivec2(-c.x - 1, c.y), 0)); W.y = -W.y; return W; }
  if (c.x >= uN.x) { W = prim(texelFetch(uIn, ivec2(2 * uN.x - c.x - 1, c.y), 0)); W.y = -W.y; return W; }
  if (c.y < 0) { W = prim(texelFetch(uIn, ivec2(c.x, -c.y - 1), 0)); W.z = 2. * uYd - W.z; return W; }   // crown, moving
  if (c.y >= uN.y) { W = prim(texelFetch(uIn, ivec2(c.x, 2 * uN.y - c.y - 1), 0)); W.z = -W.z; return W; } // head
  return prim(texelFetch(uIn, c, 0));
}
float vl(float a, float b){ return a * b > 0. ? 2. * a * b / (a + b) : 0.; }
vec4 lim(vec4 a, vec4 b){ return vec4(vl(a.x, b.x), vl(a.y, b.y), vl(a.z, b.z), vl(a.w, b.w)); }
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
void recon(vec4 m2, vec4 m1, vec4 p1, vec4 p2, vec4 W0, out vec4 aL, out vec4 aR, out vec4 bL, out vec4 bR){
  vec4 s0 = lim(W0 - m1, p1 - W0), sP = lim(p1 - W0, p2 - p1), sM = lim(m1 - m2, W0 - m1);
  aL = W0 + 0.5 * s0; aR = p1 - 0.5 * sP; bL = m1 + 0.5 * sM; bR = W0 - 0.5 * s0;
  if (!ok(aL) || !ok(aR)) { aL = W0; aR = p1; }
  if (!ok(bL) || !ok(bR)) { bL = m1; bR = W0; }
}
// the flux through an eta face moving at w, in the absolute frame: HLLC on the relative velocity, then shifted
vec4 etaFlux(vec4 L, vec4 R, float w){
  vec4 f = hllc(vec4(L.x, L.z - w, L.y, L.w), vec4(R.x, R.z - w, R.y, R.w));   // (mass, normal mom, tangential mom, energy)
  return vec4(f.x, f.z, f.y + w * f.x, f.w + w * f.y + 0.5 * w * w * f.x);
}
float S(ivec2 c, int k){ c = clamp(c, ivec2(0), uN - 1); return texelFetch(uBaseS, c, 0)[k]; }
vec4 sampleS(vec2 q){   // bilinear, in cell units
  vec2 f = clamp(q - 0.5, vec2(0.), vec2(uN) - 1.001); ivec2 b = ivec2(floor(f)); vec2 t = f - vec2(b);
  vec4 a = texelFetch(uBaseS, b, 0), b1 = texelFetch(uBaseS, min(b + ivec2(1, 0), uN - 1), 0);
  vec4 c1 = texelFetch(uBaseS, min(b + ivec2(0, 1), uN - 1), 0), d1 = texelFetch(uBaseS, min(b + ivec2(1, 1), uN - 1), 0);
  return mix(mix(a, b1, t.x), mix(c1, d1, t.x), t.y);
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 U = texelFetch(uIn, c, 0), W0 = prim(U);
  float eta = (float(c.y) + 0.5) * de();
  // x faces
  vec4 aL, aR, bL, bR;
  recon(cellW(c - ivec2(2, 0)), cellW(c - ivec2(1, 0)), cellW(c + ivec2(1, 0)), cellW(c + ivec2(2, 0)), W0, aL, aR, bL, bR);
  vec4 Fp = hllc(aL, aR), Fm = hllc(bL, bR);
  // eta faces, each moving with the grid
  recon(cellW(c - ivec2(0, 2)), cellW(c - ivec2(0, 1)), cellW(c + ivec2(0, 1)), cellW(c + ivec2(0, 2)), W0, aL, aR, bL, bR);
  float wp = uYd * (1. - float(c.y + 1) * de()), wm = uYd * (1. - float(c.y) * de());
  vec4 Gp = etaFlux(aL, aR, wp), Gm = etaFlux(bL, bR, wm);
  vec4 L = -uHin * (Fp - Fm) / dx() - (Gp - Gm) / de();

  // ---- sources and scalars
  vec4 S0 = texelFetch(uBaseS, c, 0);
  float phi = S0.x, b = clamp(0.5 - phi / (2. * uEps), 0., 1.);
  float hp = (abs(phi) < uEps) ? 0.5 / uEps : 0.;
  // level-set gradient magnitude (Godunov, the front moving into phi > 0), in physical lengths
  float hx = dx(), hy = uHin * de();
  float dxm = (phi - S(c - ivec2(1, 0), 0)) / hx, dxp = (S(c + ivec2(1, 0), 0) - phi) / hx;
  float dym = (phi - S(c - ivec2(0, 1), 0)) / hy, dyp = (S(c + ivec2(0, 1), 0) - phi) / hy;
  float gx = max(max(dxm, 0.), -min(dxp, 0.)), gy = max(max(dym, 0.), -min(dyp, 0.));
  float grad = sqrt(gx * gx + gy * gy);
  float eSrc = 0.;
  float Z = S0.z, Yf = S0.w;
  float x = (float(c.x) + 0.5) * dx(), yph = eta * uHin;
  // diesel: the injector at the top of the bore, two jets mirrored about the axis
  vec4 mSrc = vec4(0.);
  if (uDiesel > 0.5) {
    float wgt = 0.;
    if (uInj.w > 0.5) {
      vec2 d = vec2(x - 0.5, uHin - yph);
      if (length(d) < 2.2 * hx + 0.012) wgt = 1.;
    }
    if (wgt > 0.) {
      vec2 dir = vec2(sign(x - 0.5 + 1e-6) * sin(uInj.z), -cos(uInj.z));
      float m = uInj.x;
      // fuel vapour enters at about 400 K, with the jet's kinetic energy
      mSrc = vec4(m, m * uInj.y * dir.x, m * uInj.y * dir.y, m * (0.5 * uInj.y * uInj.y + (400. / uTref) / (uGam - 1.)));
    }
    // heat release where fuel has ignited, weighted toward the stoichiometric mixture
    float ign = S0.y >= 1. ? 1. : 0.;
    float zst = 0.0667;
    float wz = ign * W0.x * Yf * (exp(-pow((Z - zst) / (0.9 * zst), 2.)) + 0.25);
    eSrc = uKE * wz;
  } else {
    eSrc = uQ * W0.x * hp * uST * grad;
  }
  L += uHin * (vec4(0., 0., 0., eSrc) + mSrc);
  vec4 Un = (uA * uHbase * texelFetch(uBase, c, 0) + uB * (uHin * U + uDt * L)) / uHnew;
  vec4 Wn = prim(Un); Wn.x = max(Wn.x, 1e-4); Wn.w = max(Wn.w, 1e-4);
  Un = cons(Wn);

  // scalars: carried in the second stage only (first order in time), from the step's start
  vec4 Sn = texelFetch(uInS, c, 0);
  if (uScal > 0.5) {
    // back-trace: x in bore units, eta through the stretching grid
    vec2 q = vec2(x - W0.y * uDt, eta - (W0.z - uYd * (1. - eta)) * uDt / uHin) * vec2(uN);
    vec4 sd = sampleS(q);
    float T = W0.w / W0.x;
    if (uDiesel > 0.5) {
      float z = sd.z, yf = sd.w, I = sd.y;
      if (mSrc.x > 0.) { float dm = mSrc.x * uDt; z = (W0.x * z + dm) / (W0.x + dm); yf = (W0.x * yf + dm) / (W0.x + dm); }
      yf = max(0., yf - eSrc * uDt / (W0.x * uIgn));     // uIgn carries the fuel's heating value (scaled)
      // ignition integral for fuel-bearing gas (Wolfer), scaled
      float pA = W0.w * uPref / 101325., TK = T * uTref;
      float tau = 0.44e-3 * pow(max(pA, 0.1), -1.19) * exp(4650. / TK);
      I = z > 0.004 ? (I >= 1. ? I : I + uDtPhys / tau) : 0.;
      Sn = vec4(1., I, z, yf);
    } else {
      float ph = sd.x - uDt * uST * grad;
      if (uSpark > 0.5) { vec2 d = vec2(x - 0.5, uHin - 0.04 * uHin - yph); ph = min(ph, length(d) - uR0); }
      ph = clamp(ph, -0.3, 0.3);
      float bb = clamp(0.5 - ph / (2. * uEps), 0., 1.);
      // end-gas ignition integral (Livengood-Wu, Douaud-Eyzat delay, scaled to PistonLab's knock limit)
      float pA = W0.w * uPref / 101325., TK = T * uTref;
      float tau = 17.68e-3 * pow(uRON / 100., 3.402) * pow(max(pA, 0.1), -1.7) * exp(3800. / TK);
      float I = bb < 0.5 ? sd.y + uTau * uDtPhys / tau : 0.;
      if (I >= 1. && bb < 0.5) {
        // autoignition: the pocket burns at once, at constant volume
        Un.w += uQ * Wn.x * (1. - bb);
        ph = -2. * uEps;
        I = 0.;
      }
      Sn = vec4(ph, I, 0., 0.);
    }
  }
  o = Un; oS = Sn;
}`;

  // display: the gas in its physical shape, the head, liner and crown drawn round it
  const SHOW = COMMON + `
in vec2 uv; out vec4 o;
uniform float uH, uHmax, uT0, uTb, uEps, uDiesel, uHead, uSpk;
uniform vec4 uView;   // x0, x1, y0, y1 in bore units, head face at y = 0
vec4 samp(vec2 q, out vec4 Sv){
  vec2 f = clamp(q - 0.5, vec2(0.), vec2(uN) - 1.001); ivec2 b = ivec2(floor(f)); vec2 t = f - vec2(b);
  ivec2 b1 = min(b + ivec2(1, 0), uN - 1), b2 = min(b + ivec2(0, 1), uN - 1), b3 = min(b + ivec2(1, 1), uN - 1);
  Sv = mix(mix(texelFetch(uInS, b, 0), texelFetch(uInS, b1, 0), t.x), mix(texelFetch(uInS, b2, 0), texelFetch(uInS, b3, 0), t.x), t.y);
  vec4 U = mix(mix(texelFetch(uIn, b, 0), texelFetch(uIn, b1, 0), t.x), mix(texelFetch(uIn, b2, 0), texelFetch(uIn, b3, 0), t.x), t.y);
  return prim(U);
}
vec3 fire(float k){ k = clamp(k, 0., 1.); return k < 0.5 ? mix(vec3(0.45, 0.07, 0.03), vec3(1.0, 0.45, 0.08), k * 2.) : mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.92, 0.6), (k - 0.5) * 2.); }
void main(){
  float X = mix(uView.x, uView.y, uv.x), Y = mix(uView.z, uView.w, uv.y);
  vec3 bg = vec3(0.035, 0.038, 0.047);
  vec3 metal = vec3(0.30, 0.31, 0.34), metalD = vec3(0.20, 0.21, 0.23);
  float lw = 0.055;
  // head
  if (Y > 0. && X > -lw && X < 1. + lw) {
    vec3 c = mix(metal, metalD, clamp(Y / uHead, 0., 1.));
    if (abs(X - 0.26) < 0.12 && Y < 0.035) c = vec3(0.42, 0.43, 0.46);     // valve heads, closed
    if (abs(X - 0.74) < 0.12 && Y < 0.035) c = vec3(0.42, 0.43, 0.46);
    if (abs(X - 0.5) < (uDiesel > 0.5 ? 0.022 : 0.03)) c = uDiesel > 0.5 ? vec3(0.55, 0.56, 0.6) : vec3(0.78, 0.78, 0.8);   // plug or injector
    o = vec4(Y > uHead ? bg : c, 1.); return;
  }
  // liner
  if ((X < 0. && X > -lw) || (X > 1. && X < 1. + lw)) { o = vec4(Y > -uHmax - 0.3 ? metalD : bg, 1.); return; }
  if (X < -lw || X > 1. + lw) { o = vec4(bg, 1.); return; }
  // piston below the crown
  if (Y < -uH) {
    float d = -uH - Y;
    vec3 c = vec3(0.36, 0.37, 0.4) * (1. - 0.25 * d);
    if (mod(d, 0.035) < 0.008 && d < 0.13) c = metalD;
    o = vec4(c, 1.); return;
  }
  // the spark plug's electrodes, or the injector tip, just below the head
  if (uDiesel < 0.5 && abs(X - 0.5) < 0.008 && Y > -0.03) { o = vec4(0.85, 0.85, 0.88, 1.); return; }
  vec2 q = vec2(X * float(uN.x), (1. + Y / uH) * float(uN.y));
  vec4 Sv; vec4 w = samp(q, Sv);
  float T = w.w / w.x;
  // schlieren: density gradient in physical lengths
  vec4 S2; vec4 a = samp(q + vec2(1., 0.), S2), b = samp(q - vec2(1., 0.), S2), cc = samp(q + vec2(0., 1.), S2), d = samp(q - vec2(0., 1.), S2);
  float gx = (log(a.x) - log(b.x)) * float(uN.x) * 0.5, gy = (log(cc.x) - log(d.x)) * float(uN.y) * 0.5 / uH;
  float sch = clamp(sqrt(gx * gx + gy * gy) * 0.05, 0., 1.);
  vec3 col;
  vec3 cold = mix(vec3(0.08, 0.09, 0.17), vec3(0.20, 0.17, 0.36), clamp((T - 1.) / 1.5, 0., 1.));
  if (uDiesel > 0.5) {
    float z = Sv.z, yf = Sv.w, ign = Sv.y >= 1. ? 1. : 0.;
    float burnt = clamp((z - yf) / 0.0667, 0., 1.);
    col = mix(cold, fire((T * uT0 - 1100.) / 1500.), clamp(burnt * 1.4, 0., 1.));
    col = mix(col, vec3(0.35, 0.78, 1.0), clamp(yf * 9., 0., 0.85));
    if (ign > 0.5 && yf > 0.003) col = mix(col, vec3(1.0, 0.72, 0.3), clamp(yf * 14., 0., 0.9));
  } else {
    float bb = clamp(0.5 - Sv.x / (2. * uEps), 0., 1.);
    float front = 1. - smoothstep(0., uEps * 1.4, abs(Sv.x));
    vec3 un = mix(cold, vec3(0.62, 0.42, 0.18), pow(clamp(Sv.y, 0., 1.), 3.));   // end gas warming toward autoignition
    col = mix(un, fire((T * uT0 - 1300.) / 1500.), bb);
    col = mix(col, vec3(1.0, 0.96, 0.82), front * 0.85);
  }
  col += vec3(0.75, 0.8, 0.95) * sch * 0.6;
  o = vec4(col, 1.);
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

  // the trace, interpolated in crank angle
  function tracer(tr) {
    const at = (th, key) => {
      if (th <= tr[0].theta_deg) return tr[0][key];
      for (let i = 1; i < tr.length; i++) if (tr[i].theta_deg >= th) {
        const a = tr[i - 1], b = tr[i], f = (th - a.theta_deg) / (b.theta_deg - a.theta_deg || 1);
        return (a[key] ?? 0) + ((b[key] ?? 0) - (a[key] ?? 0)) * f;
      }
      return tr[tr.length - 1][key];
    };
    return at;
  }

  function create(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
    let P, Q;
    try { P = compile(gl, VS, STEP); Q = compile(gl, VS, SHOW); } catch (e) { console.error(e); return null; }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ftex = (w, h, d) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, d);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      return t;
    };
    const level = (w, h, U, Sd) => {
      const t = ftex(w, h, U), s = ftex(w, h, Sd), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, s, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return { t, s, fb };
    };
    let E = null, raf = 0, running = false, visible = true, onStats = null, lastT = 0;

    function free() {
      if (!E) return;
      for (const b of E.buf) { gl.deleteTexture(b.t); gl.deleteTexture(b.s); gl.deleteFramebuffer(b.fb); }
      E = null;
    }

    /** e = {input, out}: the request PistonLab solved and its response (with trace) */
    function setup(e, nx = 128) {
      free();
      const inp = e.input, out = e.out, tr = out.trace;
      if (!tr || tr.length < 10) return null;
      const at = tracer(tr);
      const diesel = (inp.fuel || out.fuel) === "diesel";
      const B = out.bore_m ?? inp.bore_m, Sk = out.stroke_m ?? inp.stroke_m;
      const r = Sk / 2, Lr = (inp.rod_ratio ?? 3.5) * r, CR = inp.compression_ratio ?? 10.5;
      const omega = ((inp.rpm ?? 3000) * 2 * Math.PI) / 60;
      const hc = Sk / (CR - 1);
      const xp = (th) => r * (1 - Math.cos(th)) + Lr - Math.sqrt(Lr * Lr - (r * Math.sin(th)) ** 2);   // from TDC
      const H = (thDeg) => (hc + xp(thDeg * D2R)) / B;                                                       // bore units
      const Hd = (thDeg) => { const d = 0.05; return (H(thDeg + d) - H(thDeg - d)) / (2 * d); };              // per degree
      const soc = inp.combustion_start_deg ?? (diesel ? -5 : -15), dur = inp.burn_duration_deg ?? 50;
      // diesel: injection starts one ignition delay (Wolfer, at the gas state at start of combustion) earlier
      const pS = at(soc, "pressure_Pa"), TS = at(soc, "temperature_K");
      const tauId = 0.44e-3 * Math.pow(pS / 101325, -1.19) * Math.exp(4650 / TS);
      const idDeg = (tauId * omega) / D2R;
      const soi = diesel ? soc - idDeg : soc;
      const th0 = Math.max(-80, (diesel ? soi : soc) - 18);
      const th1 = Math.min(120, soc + dur + 25);
      const p0 = at(th0, "pressure_Pa"), T0 = at(th0, "temperature_K");
      const R = (p0 * at(th0, "volume_m3")) / (out.trapped_mass_kg * T0);
      const rho0 = p0 / (R * T0), vref = Math.sqrt(p0 / rho0);
      const gam = out.mean_gamma ?? 1.32;
      const ndt = B / vref;                                   // seconds per unit of solver time
      const thOfT = (t) => th0 + ((t * ndt * omega) / D2R);    // crank angle at solver time t
      const qNet = (out.heat_released_J - (out.wall_heat_loss_J ?? 0)) / out.trapped_mass_kg / (p0 / rho0);
      const ny = Math.max(28, Math.round(nx * 0.31));
      // initial state: uniform, at rest but for a weak tumble (an assumption: tumble ratio 1.2)
      const U = new Float32Array(nx * ny * 4), Sd = new Float32Array(nx * ny * 4);
      const h0 = H(th0), A = (1.2 * omega * 0.25 * B / vref) / Math.PI;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const x = (i + 0.5) / nx, et = (j + 0.5) / ny, k = (j * nx + i) * 4;
        const u = A * Math.PI * Math.sin(Math.PI * x) * Math.cos(Math.PI * et) / Math.max(h0, 0.1) * 0.3;
        const v = -A * Math.PI * Math.cos(Math.PI * x) * Math.sin(Math.PI * et) * 0.3;
        U.set([1, u, v, 1 / (gam - 1) + 0.5 * (u * u + v * v)], k);
        Sd.set([1, 0, 0, 0], k);
      }
      // Knock calibration: the Douaud-Eyzat integral along PistonLab's own end gas, to the end of the burn, scaled so
      // it reaches 1 exactly at the knock limit (the margin shifts the end gas temperature by that much).
      const RON = out.fuel === "ethanol" ? 108 : out.fuel === "methanol" ? 109 : 95;
      let tauScale = 1, I0 = 0, TuPk = 0;
      if (!diesel) {
        for (let th = soc; th <= soc + dur; th += 0.5) {
          const p = at(th, "pressure_Pa"), Tu = at(th, "unburned_temperature_K") || at(th, "temperature_K");
          TuPk = Math.max(TuPk, Tu);
          I0 += (0.5 * D2R / omega) / (17.68e-3 * Math.pow(RON / 100, 3.402) * Math.pow(p / 101325, -1.7) * Math.exp(3800 / Tu));
        }
        const margin = out.knock_margin_K ?? 50;
        tauScale = 1 / (I0 * Math.exp((3800 * margin) / (TuPk * TuPk)));
      }
      // diesel injection: fuel mass in the slice's share of the charge, over 70 % of the burn, as two gas jets
      const fuelFrac = (out.fuel_mass_per_cycle_kg ?? out.heat_released_J / 42.8e6) / out.trapped_mass_kg;
      const injDur = 0.7 * dur;
      const jetV = 0.6 * Math.sqrt((2 * 120e6) / 832) / vref;       // 120 MPa rail, discharge 0.6
      const nozA = Math.PI * (2.2 / nx + 0.012) ** 2 / 2;              // the source region's area (two half-discs)
      const lhv = 42.8e6 / (p0 / rho0);
      const buf = [level(nx, ny, U, Sd), level(nx, ny, U, Sd), level(nx, ny, U, Sd)];
      E = { nx, ny, B, H, Hd, th0, th1, soc, soi, dur, diesel, at, gam, T0, p0, rho0, vref, omega, ndt, thOfT, qNet, tauScale, RON,
        fuelFrac, injDur, jetV, nozA, lhv, buf, cur: 0, t: 0, th: th0, ST: 0, KE: 0, spark: false, spf: 6,
        hist: [], probe: [], knockAt: null, Tlimit: out.knock_limit_K, margin: out.knock_margin_K, idDeg, hmax: Math.max(H(th0), H(th1)), done: false };
      canvas.dataset.grid = `${nx}×${ny}`;
      resize();
      return E;
    }

    function resize() {
      if (!E) return;
      const w = canvas.clientWidth, dpr = Math.min(devicePixelRatio || 1, 2);
      const viewW = 1.2, viewH = E.hmax + 0.42;
      const h = Math.round((w * viewH) / viewW);
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      draw();
    }

    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    function dtNow() {
      // CFL in both directions, with the hottest gas's sound speed plus a margin for flame and knock waves
      const h = E.H(E.th);
      const cmax = Math.sqrt(E.gam * 3.4) * 1.5 + Math.abs(E.Hd(E.th) * E.omega / D2R * E.ndt);
      return 0.32 / (cmax * (E.nx + E.ny / h));
    }
    function stepN(n) {
      gl.useProgram(P.p); gl.bindVertexArray(vao); gl.viewport(0, 0, E.nx, E.ny);
      const u = P.u;
      gl.uniform2i(u.uN, E.nx, E.ny); gl.uniform1f(u.uGam, E.gam);
      gl.uniform1i(u.uIn, 0); gl.uniform1i(u.uBase, 1); gl.uniform1i(u.uInS, 2); gl.uniform1i(u.uBaseS, 3);
      gl.uniform1f(u.uQ, E.qNet); gl.uniform1f(u.uEps, 1.5 / E.nx); gl.uniform1f(u.uR0, 3 / E.nx);
      gl.uniform1f(u.uTau, E.tauScale); gl.uniform1f(u.uTref, E.T0); gl.uniform1f(u.uPref, E.p0); gl.uniform1f(u.uDiesel, E.diesel ? 1 : 0);
      gl.uniform1f(u.uRON, E.RON); gl.uniform1f(u.uIgn, E.lhv);
      for (let s = 0; s < n && E.th < E.th1; s++) {
        const dt = dtNow();
        const thA = E.th, thB = E.thOfT(E.t + dt);
        const hA = E.H(thA), hB = E.H(thB);
        const ydA = -E.Hd(thA) * (E.omega / D2R) * E.ndt, ydB = -E.Hd(thB) * (E.omega / D2R) * E.ndt;   // crown speed (up is +)
        // spark at the start of combustion; diesel injection window
        const spark = !E.diesel && thA >= E.soc && !E.spark;
        if (spark) E.spark = true;
        const inj = E.diesel && thA >= E.soi && thA < E.soi + E.injDur;
        // fuel mass rate per unit area in the nozzle region, so the slice receives its share of the charge
        // the slice's gas mass is rho0 * h(theta0) in solver units; its fuel share arrives over the injection
        const mdot = inj ? (E.fuelFrac * E.H(E.th0)) / ((E.injDur * D2R / E.omega) / E.ndt) / E.nozA : 0;
        gl.uniform4f(u.uInj, mdot, E.jetV, 72 * D2R, inj ? 1 : 0);
        gl.uniform1f(u.uST, E.ST); gl.uniform1f(u.uKE, E.KE);
        gl.uniform1f(u.uDtPhys, dt * E.ndt);
        const a = E.buf[E.cur], b = E.buf[(E.cur + 1) % 3], c = E.buf[(E.cur + 2) % 3];
        gl.uniform1f(u.uDt, dt);
        // stage 1
        gl.uniform1f(u.uA, 0); gl.uniform1f(u.uB, 1); gl.uniform1f(u.uHin, hA); gl.uniform1f(u.uHbase, hA); gl.uniform1f(u.uHnew, hB);
        gl.uniform1f(u.uYd, ydA); gl.uniform1f(u.uScal, 0); gl.uniform1f(u.uSpark, 0);
        bind(0, a.t); bind(1, a.t); bind(2, a.s); bind(3, a.s);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        // stage 2 (scalars carried here, from the step's start)
        gl.uniform1f(u.uA, 0.5); gl.uniform1f(u.uB, 0.5); gl.uniform1f(u.uHin, hB); gl.uniform1f(u.uHbase, hA); gl.uniform1f(u.uHnew, hB);
        gl.uniform1f(u.uYd, ydB); gl.uniform1f(u.uScal, 1); gl.uniform1f(u.uSpark, spark ? 1 : 0);
        bind(0, b.t); bind(1, a.t); bind(2, a.s); bind(3, a.s);
        gl.bindFramebuffer(gl.FRAMEBUFFER, c.fb); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        E.cur = (E.cur + 2) % 3; E.t += dt; E.th = thB;
      }
    }

    // read the field back: the burned share, the flame length, the mean pressure, a wall probe
    const rbU = { a: null }, rbS = { a: null };
    function readback() {
      const n = E.nx * E.ny;
      if (!rbU.a || rbU.a.length !== n * 4) { rbU.a = new Float32Array(n * 4); rbS.a = new Float32Array(n * 4); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, E.buf[E.cur].fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, E.nx, E.ny, gl.RGBA, gl.FLOAT, rbU.a);
      gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, E.nx, E.ny, gl.RGBA, gl.FLOAT, rbS.a);
      const U = rbU.a, S = rbS.a, g = E.gam, eps = 1.5 / E.nx, h = E.H(E.th);
      let M = 0, Mb = 0, Fl = 0, Pm = 0, Wz = 0, Fz = 0, Fy = 0, Tmax = 0;
      const dA = (1 / E.nx) * (h / E.ny);
      for (let j = 0; j < E.ny; j++) for (let i = 0; i < E.nx; i++) {
        const k = (j * E.nx + i) * 4, rho = U[k], u = U[k + 1] / rho, v = U[k + 2] / rho;
        const p = (g - 1) * (U[k + 3] - 0.5 * rho * (u * u + v * v));
        M += rho * dA; Pm += p * dA; Tmax = Math.max(Tmax, p / rho);
        if (E.diesel) {
          const z = S[k + 2], yf = S[k + 3], ign = S[k + 1] >= 1 ? 1 : 0;
          Fz += rho * z * dA; Fy += rho * yf * dA;
          Wz += ign * rho * yf * (Math.exp(-(((z - 0.0667) / (0.06)) ** 2)) + 0.25) * dA;
        } else {
          const phi = S[k];
          Mb += rho * Math.min(1, Math.max(0, 0.5 - phi / (2 * eps))) * dA;
          if (Math.abs(phi) < eps) {
            const L = S[k - 4] ?? phi, Rr = S[k + 4] ?? phi, Dn = S[k - E.nx * 4] ?? phi, Up = S[k + E.nx * 4] ?? phi;
            const gx = ((Rr - L) / 2) * E.nx, gy = ((Up - Dn) / 2) * E.ny / h;
            Fl += rho * (0.5 / eps) * Math.hypot(gx, gy) * dA;
          }
        }
      }
      const area = h;   // slice area, bore units squared
      const pMean = Pm / area;
      // the wall probe: near the liner, just under the head (where a knock sensor would hear the end gas)
      const pk = ((E.ny - 3) * E.nx + 2) * 4;
      const pr = (g - 1) * (U[pk + 3] - 0.5 * (U[pk + 1] ** 2 + U[pk + 2] ** 2) / U[pk]);
      return { M, Mb, Fl, pMean, pr, Fz, Fy, Wz, Tmax };
    }

    // steer the burn onto PistonLab's: flame speed (petrol) or heat-release coefficient (diesel)
    function control(rb) {
      const at = E.at, th = E.th, w = E.omega / D2R * E.ndt;   // degrees per unit solver time
      const xb = at(th, "burned_fraction"), dxb = (at(th + 0.5, "burned_fraction") - at(th - 0.5, "burned_fraction")) / 1.0;
      if (E.diesel) {
        const fuelTot = E.fuelFrac * rb.M;   // the fuel the slice will have received, in its own mass units
        const xc = Math.max(0, (rb.Fz - rb.Fy) / Math.max(fuelTot, 1e-9));
        const rate = Math.max(0, dxb * w + 0.25 * w * (xb - xc) / 2) * E.qNet * rb.M;   // energy per unit solver time
        E.KE = rb.Wz > 1e-9 && th >= E.soc - 1 ? rate / rb.Wz : 0;
        E.xc = xc;
      } else {
        const xc = rb.Mb / rb.M;
        E.ST = rb.Fl > 1e-9 ? Math.max(0, (dxb * w + 0.25 * w * (xb - xc) / 2) * rb.M / rb.Fl) : 0;
        E.xc = xc;
      }
      E.xb = xb;
    }

    function draw() {
      if (!E) return;
      gl.useProgram(Q.p); gl.bindVertexArray(vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      const u = Q.u, h = E.H(E.th);
      gl.uniform2i(u.uN, E.nx, E.ny); gl.uniform1f(u.uGam, E.gam);
      gl.uniform1i(u.uIn, 0); gl.uniform1i(u.uInS, 2);
      gl.uniform1f(u.uH, h); gl.uniform1f(u.uHmax, E.hmax); gl.uniform1f(u.uT0, E.T0); gl.uniform1f(u.uEps, 1.5 / E.nx);
      gl.uniform1f(u.uDiesel, E.diesel ? 1 : 0); gl.uniform1f(u.uHead, 0.16);
      gl.uniform4f(u.uView, -0.1, 1.1, -(E.hmax + 0.26), 0.16);
      bind(0, E.buf[E.cur].t); bind(2, E.buf[E.cur].s);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function loop(now) {
      raf = 0;
      if (!E || !running || !visible) return;
      if (lastT) { const ft = now - lastT; if (ft < 22) E.spf = Math.min(E.spf + 4, 400); else if (ft > 40) E.spf = Math.max(4, E.spf - 8); }
      lastT = now;
      if (E.th < E.th1) {
        // split the frame's steps so the controller follows the burn closely
        for (let k = 0; k < 4; k++) { stepN(Math.ceil(E.spf / 4)); const rb = readback(); control(rb); E.last = rb; }
        const rb = E.last;
        E.hist.push([E.th, rb.pMean * E.p0, E.at(E.th, "pressure_Pa")]);
        E.probe.push([E.t * E.ndt, rb.pr * E.p0, E.th]);
        // knock: the first frame the wall probe swings more than 8 % off the mean, after the spark
        if (!E.diesel && E.knockAt == null && E.spark && Math.abs(rb.pr / rb.pMean - 1) > 0.08) E.knockAt = E.th;
      }
      draw();
      if (onStats) onStats(stats());
      if (E.th >= E.th1) { running = false; E.done = true; if (onStats) onStats(stats()); return; }
      raf = requestAnimationFrame(loop);
    }

    // the ringing frequency at the wall probe, from zero crossings of the pressure less its running mean
    function ringing() {
      if (E.knockAt == null || E.probe.length < 20) return null;
      const P = E.probe.filter((q) => q[2] >= E.knockAt);
      if (P.length < 12) return null;
      const win = 6, xs = [];
      for (let i = win; i < P.length - win; i++) {
        let m = 0; for (let k = -win; k <= win; k++) m += P[i + k][1];
        xs.push([P[i][0], P[i][1] - m / (2 * win + 1)]);
      }
      const cr = [];
      for (let i = 1; i < xs.length; i++) if (xs[i - 1][1] < 0 && xs[i][1] >= 0) cr.push(xs[i][0]);
      if (cr.length < 3) return null;
      return (cr.length - 1) / (cr[cr.length - 1] - cr[0]);
    }

    function stats() {
      const h = E.hist, last = h[h.length - 1];
      const peakC = h.reduce((a, q) => Math.max(a, q[1]), 0), peak0 = h.reduce((a, q) => Math.max(a, q[2]), 0);
      // the end gas's sound speed, for the acoustic modes a ringing should land near
      const Tu = E.at(E.knockAt ?? E.soc + E.dur * 0.6, E.diesel ? "temperature_K" : "unburned_temperature_K") || E.T0;
      const c = Math.sqrt(E.gam * 287 * Tu * 1.2);
      return {
        th: E.th, grid: canvas.dataset.grid, done: E.done, diesel: E.diesel,
        pCfd: last ? last[1] : null, p0d: last ? last[2] : null, peakC, peak0,
        xb: E.xb, xc: E.xc, knockAt: E.knockAt, ring: ringing(), modePlanar: c / (2 * E.B), modeDraper: (1.841 * c) / (Math.PI * E.B),
        margin: E.margin, idDeg: E.idDeg, soi: E.soi, soc: E.soc, hist: h,
      };
    }

    const play = () => { running = true; lastT = 0; if (!raf) raf = requestAnimationFrame(loop); };
    const pause = () => { running = false; };
    if ("IntersectionObserver" in window) new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible && running && !raf) raf = requestAnimationFrame(loop); }).observe(canvas);
    return { setup, play, pause, resize, isRunning: () => running, state: () => E, set onStats(f) { onStats = f; } };
  }

  window.PistonCFD = { create };
})();
