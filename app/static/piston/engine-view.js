/* =============================================================
   DAS LABS · PistonLab — the lit cutaway of the running engine
   One WebGL2 pass over an exact front view of one cylinder.

   Nothing here solves anything. Every quantity comes from piston.js, which
   reads it from the solver's crank-angle trace:
     flame size   the sphere round the plug, cut by the cylinder, whose volume
                  is the solved burned volume (flameRadius below)
     burned glow  visible thermal radiation at the solved burned temperature,
                  times the solved gas density, compressed for a screen
     flame front  as bright as the solved rate of burning
     metal        lit by two studio lights and by that same gas
   What is representative, not solved: the wrinkles of the front, the swirl in
   the haze, the ports, springs, cams and coolant passages.
   ============================================================= */

/** Radius, in bore radii, of a sphere centred on the plug whose part inside a
 *  cylinder of radius 1 and height H fills the fraction f of that cylinder. */
export function flameRadius(f, H) {
  if (!(f > 0) || !(H > 0)) return 0;
  const far = Math.sqrt(1 + H * H);
  if (f >= 0.9995) return far * 1.02;
  const enclosed = (r) => {                    // integral of min(r^2 - y^2, 1) dy over the chamber
    const top = Math.min(r, H), flat = r > 1 ? Math.min(top, Math.sqrt(r * r - 1)) : 0;
    return flat + r * r * (top - flat) - (top ** 3 - flat ** 3) / 3;
  };
  let lo = 0, hi = far;
  for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (enclosed(m) < f * H) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** Linear RGB of a black body, scaled to a largest component of one. Fit of the
 *  Planckian locus between 1000 and 4000 K, enough for combustion gas. */
export function blackbody(T) {
  const t = Math.max(1000, Math.min(4000, T)) / 1000;
  return [1, Math.max(0, Math.min(1, 0.2 * t - 0.147)), t < 1.8 ? 0 : Math.min(1, 0.1 * (t - 1.8) ** 2)];
}

/** Visible radiance of the burned gas against a 2700 K, 60 bar reference:
 *  Wien's law at 600 nm times density. The 0.42 power is the screen's, not
 *  the engine's: the real range is about ten thousand to one. */
export function burnedGlow(T, p) {
  if (!(T > 600) || !(p > 0)) return 0;
  const wien = Math.exp(-23980 * (1 / T - 1 / 2700)), density = (p / 6e6) * (2700 / T);
  return Math.min(1.6, (wien * density) ** 0.42);
}

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uNoise;
uniform vec2 uRes; uniform vec3 uView;         // bore axis x, fire deck y, bore radius, all in device px
uniform vec4 uPis;                             // crown y, height, pin y, liner end
uniform vec4 uCrk;                             // centre y, throw, crank angle, case radius
uniform vec4 uVal;                             // intake lift, exhaust lift, intake cam angle, exhaust cam angle
uniform vec4 uCam;                             // intake half window, exhaust half window (cam rad), full lift, unused
uniform vec4 uGas;                             // flame radius, burned glow, front brightness, chamber height
uniform vec4 uMix;                             // haze, haze warmth, port flow in, port flow out
uniform vec3 uHot; uniform vec3 uFront; uniform vec3 uBg;
uniform vec4 uIgn;                             // diesel, spark or spray strength, spray reach, knock
uniform float uTime, uHW, uTurb;
#define PI 3.14159265
const float SA = .125, CA = .9922;             // the eye is 7 degrees above the horizontal
const float HH = .78, SP = .28;                // head height, spring height
const float VI = -.50, VE = .48, RI = .36, RE = .31;
const vec3 STEEL = vec3(.60, .61, .63), BRONZE = vec3(.70, .52, .33);
float px;
float aa(float d){ return clamp(.5 - d / px, 0., 1.); }
float sat(float x){ return clamp(x, 0., 1.); }
float h11(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
// value noise from one filtered lookup: green holds red's next layer up
float noise(vec3 x){ vec3 i = floor(x), f = x - i; f = f * f * (3. - 2. * f);
  vec2 rg = textureLod(uNoise, (i.xy + vec2(37., 113.) * i.z + f.xy + .5) / 256., 0.).xy; return mix(rg.x, rg.y, f.z); }
float fbm(vec3 p){ return .55 * noise(p) + .29 * noise(p * 2.13 + 7.1) + .16 * noise(p * 4.31 + 3.7); }
vec3 rough3(vec3 p){ return vec3(fbm(p) - .5, fbm(p + 13.7) - .5, 0.); }
float box(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
float rbox(vec2 p, vec2 b, float r){ return box(p, b - r) - r; }
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 bevel(float d, vec2 g, float w){ float t = 1. - sat(-d / w); t *= t; return normalize(vec3(g * t * 1.15, 1. - .55 * t)); }
vec3 turn(float u, float y){ return normalize(vec3(u, y, sqrt(max(.02, 1. - u * u)))); }  // a round bar seen side on

// ---- the surface under this pixel. Parts are laid over one another as
// material, and the result is lit once, at the end.
vec3 gP, gN, gA, gE; float gMe, gRo, gVi, gK, gM;
void put(float a, vec3 pos, vec3 n, vec3 alb, float me, float ro, float vis, float k){ a *= gM;
  n = normalize(n); gK *= 1. - 3. * a * (1. - a) * sat(1.6 - 1.6 * dot(normalize(gN), n)); k *= 1. - 3. * a * (1. - a) * sat(1.6 - 1.6 * dot(normalize(gN), n));   // half-covered edges: no glint from a direction neither part has
  gP = mix(gP, pos, a); gN = mix(gN, n, a); gA = mix(gA, alb, a); gE *= 1. - a; gMe = mix(gMe, me, a); gRo = mix(gRo, ro, a); gVi = mix(gVi, vis, a); gK = mix(gK, k, a); }
void flatc(float a, vec3 c){ a *= gM; gE = mix(gE, c, a); gK *= 1. - a; }
void dark(float k){ k = 1. - k * gM; gK *= k; gE *= k; }
void line(float d, float w, float k){ dark(k * smoothstep(w, 0., abs(d))); }

float lobe(vec3 r, vec3 l, float size, float ro){ return smoothstep(cos(size + ro * .9), cos(size * .35), dot(r, l)) / (1. + 5. * ro * ro); }
vec3 light(vec3 fc){                           // two softboxes, a floor bounce, and the burning gas
  vec3 n = normalize(gN), v = normalize(vec3(-gP.x * .17, SA - (gP.y + 1.8) * .13, CA)), r = reflect(-v, n); float nv = sat(dot(n, v));
  const vec3 L1 = vec3(-.617, .547, .557), L2 = vec3(.881, .100, .461), L3 = vec3(.05, -.861, .506);
  vec3 f0 = mix(vec3(.04), gA, gMe), fr = f0 + (max(vec3(1. - gRo), f0) - f0) * pow(1. - nv, 5.);
  vec3 env = vec3(.020, .023, .028) + vec3(.030, .034, .040) * sat(r.y * .5 + .5) + vec3(1.75, 1.72, 1.66) * lobe(r, L1, .42, gRo) + vec3(.84, .98, 1.2) * lobe(r, L2, .26, gRo) + vec3(.12, .13, .15) * lobe(r, L3, .6, gRo);
  vec3 c = gA * (1. - gMe * .82) * (vec3(.045) + vec3(.62, .61, .59) * sat(dot(n, L1)) + vec3(.18, .21, .26) * sat(dot(n, L2))) + env * fr;
  // the gas lights a surface as a glowing ball would, not as a point
  vec3 l = vec3(0., -min(uGas.w, uGas.x) * .5, -.18) - gP; float q = dot(l, l); l /= sqrt(q + 1e-4);
  c += gVi * fc * (gA * sat(dot(n, l) * .75 + .25) * 1.15 + fr * pow(sat(dot(r, l)), mix(60., 4., gRo)) * 2.2) / (q * 1.6 + .30);
  return c * gK + gE; }

vec3 sand(vec2 p){ return vec3(.37, .38, .40) * (.74 + .20 * noise(vec3(p * 92., 1.)) + .16 * noise(vec3(p.yx * 47. + p, 8.)) + .16 * noise(vec3(p * 6., 5.))); }
void cutFace(float a, vec2 p, float vis){      // a sawn and milled face: fine parallel tool marks
  float m = noise(vec3(p.x * 3. + p.y * 3., (p.y - p.x) * 95., 3.)); put(a, vec3(p, 0.), vec3((m - .5) * .16, (m - .5) * .16 + .03, 1.), vec3(.43, .44, .46) * (.86 + .20 * m), .75, .42, vis, 1.); }
void water(vec2 p, float d){ float w = noise(vec3(p * 5. + vec2(0., -uTime * .35), uTime * .3)), g = smoothstep(0., -.07, d);
  flatc(aa(d), mix(vec3(.004, .014, .022), vec3(.006, .040, .060), w) * (.45 + .75 * g) + vec3(.10, .17, .21) * pow(sat(1. - abs(w - .55) * 5.), 3.) * .12 * g + vec3(.03, .045, .05) * smoothstep(-.03, -.012, d)); line(d, .022, .6); }

// ---- shapes
float portD(vec2 q, float w, out float s, out vec2 dir, out float u){ // q.x runs outward from the valve
  const float A = .10, B = .33;
  if (q.y < A) { u = q.x; dir = vec2(1., 0.); s = q.y; }
  else if (q.x < B) { vec2 c = q - vec2(B, A); float l = length(c); u = l - B; dir = c / max(l, 1e-4); u = -u; dir = -dir; s = A + B * atan(c.y, -c.x); u = -u; dir = -dir; }
  else { u = q.y - A - B; dir = vec2(0., 1.); s = A + B * 1.5708 + q.x - B; }
  float ww = w + .12 * smoothstep(.11, 0., q.y), d = abs(u) - ww; u /= ww; return max(d, -q.y); }
float valveR(float y, float rv){ return y < .035 ? rv - .012 * sat(1. - y / .012) : .038 + (rv - .038) * exp(-(y - .035) * 13.); }
float rodD(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; float L = length(d); d /= L; vec2 q = p - a; float t = dot(q, d), k = sat(t / L);
  float beam = max(abs(dot(q, vec2(-d.y, d.x))) - mix(.115, .20, k), max(-t, t - L)); return smin(smin(length(q) - .20, beam, .14), length(p - b) - uCrk.y * .40, .22); }
float crankD(vec2 p){ vec2 q = rot(uCrk.z) * (p - vec2(0., uCrk.x)); float r = uCrk.y, k = sat(q.y / r);
  float cw = -smin(-(length(q) - r * 1.18), -(q.y + r * .02 + .10 * abs(q.x)), .16);
  return smin(cw, length(q - vec2(0., k * r)) - mix(r * .50, r * .36, k), r * .42); }

// ---- the gas, integrated along the line of sight through the rear half of the bore
vec4 gas(vec2 p, float back, float seed){
  float H = uGas.w, dz = back / 16., dens = 0., t = uTime; vec3 e = vec3(0.);
  for (int i = 0; i < 16; i++) {
    float z = -(float(i) + seed) * dz; vec3 q = vec3(p.x, (p.y + z * SA) / CA, z);
    float in0 = step(q.y, 0.) * step(-H - .002, q.y);
    float n2 = noise(q * 9. + vec3(t * .8, -t * .5, t * .6));
    vec3 wp = vec3(noise(q * 2.3 + vec3(t * .5, 3., 1.)), noise(q * 2.3 + vec3(8., t * .4, 5.)), n2 * .5) - .4;
    float n = fbm(q * 3.4 + vec3(0., t * .9 * uMix.z, t * .55) + wp * 1.9);
    // the thin gas; fresh charge arrives as a jet from under the open valve
    float ji = abs(length(q.xz - vec2(VI, 0.)) - RI * (1. - q.y * .45)), je = length(q.xz - vec2(VE, 0.));
    dens += in0 * dz * (.35 + 1.1 * smoothstep(.42, .75, n) + (uMix.z * 2.4 * exp(-ji * ji * 55. + q.y * 1.3) + uMix.w * 1.8 * exp(-je * je * 6. + q.y * 2.)) * (.4 + n2));
    // signed depth inside the flame
    float s = uGas.x - length(q) - (uTurb * (n - .5) * 2.2 + uTurb * .5 * (n2 - .5)) * min(uGas.x, 1.) * (1. - smoothstep(1.0, 1.42, uGas.x)), soot = .10 + 1.75 * pow(smoothstep(.34, .70, n), 2.);
    if (uIgn.x > .5) {                         // diesel: burning starts along the sprays and spreads from them
      // six sprays: fold the angle about the injector onto the nearest one
      float a = atan(q.z, q.x), sec = PI / 3.; a = mod(a - .35 + sec * .5, sec) - sec * .5; float rh = length(q.xz); vec2 c = vec2(rh * cos(a), rh * sin(a)); float l = clamp(c.x, .10, .92);
      s = uGas.x * .80 - length(vec3(c.x - l, c.y, q.y + .20 * l)) - .10 + .10 * l - .16 * (n - .5) - .10 * (n2 - .5); soot = .25 + 1.7 * smoothstep(.40, .72, n); }
    float lit = step(.001, uGas.x) * in0 * dz;
    e += lit * (uHot * uGas.y * smoothstep(-.012, .05, s) * soot * 1.15 + uFront * uGas.z * exp(-s * s / .0016) * (.55 + .9 * n2) * 5.0); }
  return vec4(e, dens); }

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }

void main(){
  vec2 f = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y); px = 1. / uView.z;
  vec2 p = vec2(f.x - uView.x, uView.y - f.y) * px; float x = p.x, y = p.y, ax = abs(x);
  float cr = uPis.x, H = uGas.w, r = uCrk.y; vec2 C = vec2(0., uCrk.x), pin = vec2(0., uPis.z), cp = C + r * vec2(sin(uCrk.z), cos(uCrk.z));
  float grain = fract(52.9829189 * fract(dot(f + 5.588238 * mod(floor(uTime * 60.), 64.), vec2(.06711056, .00583715))));
  float fill = sat(min(uGas.x, 1.)); vec3 flameC = (uHot * uGas.y * .95 + uFront * uGas.z * .35) * sat(fill * 1.25);   // the gas as a lamp
  float rr = sqrt(max(0., 1. - x * x)), hw = uHW, cR = uCrk.w;
  gP = vec3(p, 0.); gN = vec3(0., 0., 1.); gA = vec3(0.); gE = uBg; gMe = 0.; gRo = 1.; gVi = 0.; gK = 0.; gM = 1.;

  // ---- the block and crankcase as sawn in half
  float outer = smin(max(ax - hw, max(y, uCrk.x - y)), length(p - C) - cR, .22), inCase = length(p - C) - (cR - .13), inner = min(max(ax - 1., uCrk.x - y), inCase);
  gE += vec3(.010, .012, .015) * exp(-max(outer, 0.) * 2.5);
  if (y < px && outer < px) {
    float vis = y > cr ? .55 : .10 * exp((y - cr) * 2.); gM = aa(outer); cutFace(1., p, vis);
    put(aa(-(outer + .035)) * .8, gP, bevel(outer, vec2(sign(x), .0), .05), vec3(.5), .7, .35, 0., 1.);
    // cast liner pressed into the aluminium, and the water round it
    float ln = max(abs(ax - 1.045) - .045, uPis.w - y); put(aa(ln), gP, vec3(0., 0., 1.), vec3(.24, .245, .26) * (.9 + .2 * noise(vec3(p * 70., 4.))), .8, .5, vis, 1.); line(ln, px * 1.5, .55);
    float jt = -.10, jb = max(uPis.w * .74, uCrk.x + cR + .10); vec2 jh = vec2((hw - 1.09) * .5 - .075, (jt - jb) * .5); water(p, rbox(vec2(ax - (1.095 + hw) * .5, y - (jt + jb) * .5), jh, .07));
    // the crankcase, looking in
    if (inner < px) { put(aa(inner), vec3(p, -1.), rough3(vec3(p * 7., 9.)) * .8 + vec3(-x * .12, -(y - uCrk.x) * .10, 1.), sand(p) * .42, .35, .66, 0., .16 + .60 * smoothstep(0., .55, -inCase));
      float oil = y - (uCrk.x - cR + .42) - .010 * sin(x * 9. + uTime * 5.) - .006 * sin(x * 17. - uTime * 7.); put(aa(oil) * aa(inner), vec3(p, -.5), vec3(.1 * sin(x * 21. + uTime * 6.), .5, 1.), vec3(.055, .030, .008), .0, .12, 0., .8); }
    gM = 1.;
    if (inner < .02) {                         // the crank
      float d = crankD(p); dark(.55 * (1. - smoothstep(-.05, .16, crankD(p + vec2(-.07, .09)))) * step(0., d));
      float arc = length(p - C); vec2 q = (p - C) / max(arc, 1e-4), g = normalize(vec2(crankD(p + vec2(.006, 0.)), crankD(p + vec2(0., .006))) - d + 1e-6);
      put(aa(d), vec3(p, -.2), bevel(d, g, .085) + rough3(vec3(p * 40., 8.)) * .10, vec3(.33, .335, .35) * (.85 + .25 * noise(vec3(p * 40., 3.))), .85, .40, 0., 1.); dark(.30 * smoothstep(.012, 0., abs(arc - r * .62)) * aa(d));
      float mj = arc - r * .34; dark(.5 * smoothstep(.10, 0., mj) * step(0., mj) * aa(d)); put(aa(mj), vec3(p, .1), bevel(mj, q, .05) + vec3(q, 0.) * .10 * sin(arc * 230.), vec3(.58, .59, .61), .95, .26, 0., 1.); flatc(aa(arc - r * .10), vec3(.006)); } }

  // ---- the bore: honed iron, seen from inside, with the gas in front of it
  float boreD = max(ax - 1., max(y, uPis.w - y)), bA = aa(boreD);
  if (boreD < px) {
    float yb = (y - rr * SA) / CA, lit = smoothstep(cr - .02, cr + .03, yb), ang = asin(clamp(x, -1., 1.)), fine = 1. - smoothstep(.006, .02, px);
    float ho = (noise(vec3((yb + ang * .5) * 150., ang * 3., 1.)) + noise(vec3((yb - ang * .5) * 150., ang * 3., 7.)) - 1.) * fine;
    put(bA, vec3(x, yb, -rr), vec3(-x, ho * .07, rr), vec3(.40, .405, .42) * (1. + .15 * ho), .82, .30, lit, mix(.42, .80, lit) * (.35 + .65 * rr) * (1. - .75 * smoothstep(.55, 0., cr - uPis.y - yb) * (1. - lit)) * (.55 + .45 * smoothstep(0., .25, -yb))); }
  if (y < cr) {                                // the rod hangs in the bore and the case
    float d = rodD(p, pin, cp); if (inner < 0.) dark(.5 * (1. - smoothstep(-.04, .12, rodD(p + vec2(-.06, .08), pin, cp))) * step(0., d));
    if (d < px) { vec2 g = normalize(vec2(rodD(p + vec2(.006, 0.), pin, cp), rodD(p + vec2(0., .006), pin, cp)) - d + 1e-6), t2 = normalize(cp - pin), nr = vec2(-t2.y, t2.x), q = p - cp, lc = vec2(dot(q, nr), dot(q, t2)); float L = length(cp - pin), t = dot(p - pin, t2), u = dot(p - pin, nr), w = mix(.115, .20, sat(t / L)), be = r * .40, l = length(q); vec2 qn = q / max(l, 1e-4);
      // forged I-section: two flanges either side of a sunk web; then the cap, its bolts and the bearing shell
      float span = smoothstep(.22, .30, t) * smoothstep(be + .02, be + .12, L - t), sunk = smoothstep(.0, .025, w * .56 - abs(u)) * span, edge = smoothstep(.03, 0., abs(abs(u) - w * .56 + .012)) * span, sh = .30 + .70 * smoothstep(.05, .55, cr - uPis.y + .05 - y + .05);
      gM = aa(d); put(1., vec3(p, .15), bevel(d, g, .05) - vec3(nr * sign(u) * edge * .85, 0.) + rough3(vec3(p * 60., 12.)) * .05, vec3(.46, .465, .48) * (.86 + .24 * noise(vec3(p * 60., 2.))), .9, .33, 0., 1. - .34 * sunk);
      dark(.75 * smoothstep(px * 1.6, 0., abs(lc.y)) * step(l, be + .03) * step(r * .27, l));
      put(aa(max(abs(abs(lc.x) - r * .335) - .035, abs(lc.y) - r * .24)) * step(r * .27, l), vec3(p, .2), vec3(nr * (abs(lc.x) - r * .335) * 18., 1.), vec3(.62), .95, .25, 0., 1.);
      put(aa(l - r * .285), vec3(p, .2), vec3(qn * .5, 1.), BRONZE, .95, .30, 0., 1.);
      float jn = l - r * .245; put(aa(jn), vec3(p, .25), bevel(jn, qn, .04) + vec3(qn, 0.) * .09 * sin(l * 260.), STEEL, .96, .20, 0., 1.); flatc(aa(l - r * .055), vec3(.005)); line(jn, px * 1.5, .6); dark(1. - sh); gM = 1.; } }

  // ---- chamber: the crown seen from just above, and the gas over it
  if (boreD < px && y > cr - SA - .02) {
    float zc = (cr * CA - y) / SA, back = rr;
    if (abs(zc) < rr * .985) { vec3 q = vec3(x, cr, zc); float rad = max(length(q.xz), .01), soot = smoothstep(.30, .72, fbm(vec3(q.xz * 3.2, 4.)) + .22 * (1. - rad)), bowl = uIgn.x * (1. - smoothstep(.52, .60, rad)), rg = .07 * sin(rad * 170.) / rad;
      put(bA, q, vec3(q.x * rg, 1., q.z * rg), mix(vec3(.50, .49, .48), vec3(.10, .085, .075), soot), .55, .40, 1., 1. - .55 * bowl); back = max(-zc, 0.); }
    if (y > cr && back > .004) { vec4 g = gas(p, back, grain); vec3 hz = mix(vec3(.17, .21, .27), vec3(.27, .20, .15), uMix.y); float a = (1. - exp(-g.a * uMix.x)) * bA;
      dark(a); gE += a * hz * (.16 + .34 * sat(1. + y) + flameC * .22) + g.rgb * bA;
      gE += vec3(1., .42, .14) * smoothstep(.70, .99, ax) * uIgn.w * (.4 + .9 * noise(vec3(p * 14., uTime * 9.))) * bA;
      vec2 d = normalize(vec2(sign(x), -.20)); float t = dot(p, d), u = dot(p, vec2(-d.y, d.x)), w = .012 + t * .085; // the sprays, still liquid near the nozzle
      gE += uIgn.x * uIgn.y * vec3(.55, .63, .75) * (1. - smoothstep(w * .2, w, abs(u))) * (1. - smoothstep(uIgn.z * .55, uIgn.z, t)) * step(0., t) * (.35 + .8 * noise(vec3(t * 14. - uTime * 22., u * 30., 2.))) * bA; } }

  // ---- the piston, whole, standing in the sawn bore
  { const float R = .982; float z = sqrt(max(0., R * R - x * x)), y3 = (y + z * SA) / CA, d = cr - y3, dp = max(max(ax - R, -d), d - uPis.y);
    if (dp < px && z > 0.) { vec3 pos = vec3(x, y3, z), ro = vec3(x, 0., z) / R; float g1 = abs(d - .135) - .020, g2 = abs(d - .235) - .020, g3 = abs(d - .345) - .030, gv = min(g1, min(g2, g3)), glow = exp(-d * 7.);
      // the pin runs towards the eye: the skirt is cut back round its boss
      float win = rbox(vec2(x, d - (.47 + uPis.y) * .5 - .06), vec2(.60, (uPis.y - .47) * .5 + .06), .16), bl = length(vec2(x, y - uPis.z)), boss = bl - .235, low = step(.44, d); vec2 bq = vec2(x, y - uPis.z) / max(bl, 1e-4);
      float coat = smoothstep(.44, .50, d); gM = aa(dp);
      put(1., pos, ro + vec3(0., sin(d * 260.) * .05, 0.), mix(vec3(.56, .565, .58), vec3(.075, .078, .085), coat), mix(.88, .5, coat), mix(.30, .50, coat), .25 * glow, 1.);
      dark(.85 * smoothstep(px, -px, gv)); put(aa(gv + .008), pos, vec3(ro.x, .10, ro.z), vec3(.70, .71, .73), .96, .16, .3 * glow, 1.); dark(.6 * step(g3, 0.) * smoothstep(px, 0., abs(d - .345) - .003));
      put(aa(win) * low, vec3(x, y3, .4), rough3(vec3(p * 34., 3.)) * .16 + vec3(x * .25, -.05, 1.), sand(p) * .95, .55, .62, 0., .42 + .30 * smoothstep(0., .20, -win)); dark(low * .5 * smoothstep(.03, 0., abs(win))); dark(low * .4 * smoothstep(.10, 0., boss) * step(0., boss));
      float pn = bl - .165; put(aa(boss) * low, vec3(p, .8), bevel(boss, bq, .05), vec3(.58), .85, .30, 0., 1.); put(aa(pn), vec3(p, .8), bevel(pn, bq, .035) + vec3(bq, 0.) * .06 * sin(bl * 300.), vec3(.66, .67, .69), .97, .17, 0., 1.); line(pn, px * 1.6, .8); flatc(aa(bl - .085), vec3(.012));
      dark(.5 * smoothstep(.05, 0., uPis.y - d)); dark(.45 * smoothstep(.90, 1., ax)); gE += uHot * uGas.y * .55 * smoothstep(px * 2.2, 0., abs(d)) * gM * fill; gM = 1.; } }

  // ---- the head, sawn through both valves: intake to the left, exhaust to the right
  if (y > -.5 && y < 2.2 && ax < hw + .2) {
    bool in_ = x < -.01; float vx = in_ ? VI : VE, rv = in_ ? RI : RE, lift = in_ ? uVal.x : uVal.y, tx = x - vx, sg = in_ ? -1. : 1., head = max(rbox(vec2(x, y - HH * .5), vec2(hw, HH * .5), .05), -y);
    if (head < px) { float vis = .5 * exp(-y * 5.); gM = aa(head); cutFace(1., p, vis); dark(.45 * smoothstep(.05, 0., -head));
      water(p, min(rbox(vec2(ax - (hw - .17), y - .17), vec2(.10, .085), .06), min(rbox(vec2(x + .02 - sign(x + .02) * .145, y - .30), vec2(.042, .16), .04), rbox(vec2(ax - (hw - .20), y - .665), vec2(.12, .045), .04))));
      float s, u; vec2 dir; float d = portD(vec2(tx * sg, y), in_ ? .175 : .15, s, dir, u); dir.x *= sg; float nz = sqrt(max(0., 1. - u * u)), fl = in_ ? uMix.z : uMix.w;
      put(aa(d), vec3(p, -nz * .2), vec3(-dir * u, nz) + rough3(vec3(p * 38., 2.)) * .20, sand(p) * (in_ ? vec3(.9) : vec3(.52, .43, .37)), .5, .58, 4.8 * exp(-s * 6.) * lift, .30 + .55 * nz);
      float st = fbm(vec3((s - sg * uTime * 2.2) * 3.2, u * 3.5, uTime * .4)); flatc(aa(d) * sat(fl) * smoothstep(.42, .78, st) * .60 * nz, (in_ ? vec3(.20, .30, .42) : vec3(.46, .27, .15)) * (.35 + st)); line(d, .022, .55);
      float gd = max(abs(tx) - .068, max(.30 - y, y - HH - .05)); put(aa(gd), vec3(p, 0.), turn(tx / .085, 0.), BRONZE, .92, .34, 0., 1.);
      put(aa(max(abs(abs(tx) - rv - .012) - .030, max(-y, y - .075))), vec3(p, 0.), vec3(0., .1, 1.), STEEL, .95, .22, vis * 2., 1.);
      line(y - .012, px * 2., .6); put(aa(abs(y - .008) - .008) * step(1., ax), vec3(p, 0.), vec3(0., .3, 1.), vec3(.62, .34, .20), .9, .4, 0., .8); gM = 1.; }
    // valve, spring, tappet, cam
    float topY = HH + SP - lift, yl = y + lift, pitch = (topY - HH) / 4.5, t = tx / .15;
    if (y > HH - .01 && y < topY && abs(t) < 1.15) for (int b = 0; b < 2; b++) { float sl = b == 0 ? -1. : 1., e = (fract((y - HH) / pitch - sl * asin(clamp(t, -1., 1.)) / PI * .5 + (b == 0 ? .5 : 0.)) - .5) * pitch;
      put(aa(max(abs(e) - .021, abs(t) * .15 - .165)), vec3(p, 0.), vec3(t * .8, e / .021 * .8, .75), vec3(.44, .46, .52), .95, .24, 0., b == 0 ? .28 : 1.); }
    float r0 = yl < 0. ? 0. : valveR(yl, rv), vd = yl < 0. ? -yl + max(abs(tx) - rv, 0.) : max(abs(tx) - r0, y - topY), u = clamp(tx / max(r0, .02), -1., 1.), vA = aa(vd) * step(-px, yl) * (y > .30 && y < HH + .05 ? 0. : 1.);
    put(vA, vec3(x, y, r0 * .4 * sqrt(1. - u * u)), turn(u, yl > .035 && yl < .3 ? .55 : 0.), in_ ? STEEL : vec3(.50, .43, .38), .92, .24, y < .06 ? 1. : .25 * exp(-y * 8.), 1.); if (!in_) gE += vA * vec3(.090, .013, .002) * (1. - smoothstep(0., .16, yl));
    put(aa(rbox(vec2(tx, y - topY - .045), vec2(.205, .05), .02)), vec3(p, 0.), turn(tx / .205, .12), STEEL, .95, .20, 0., 1.);
    vec2 q = p - vec2(vx, HH + SP + .265); float l = length(q), an = mod(atan(q.x, -q.y) - (in_ ? uVal.z : uVal.w) + PI, 2. * PI) - PI, pr = sin(sat(1. - abs(an) / (in_ ? uCam.x : uCam.y)) * PI * .5), cd = (l - .17 - uCam.z * pr * pr) * .82, hub = l - .095; q /= max(l, 1e-4);
    gM = aa(cd); put(1., vec3(p, .1), bevel(cd, q, .022), vec3(.50, .505, .53), .95, .24, 0., 1.); put(aa(hub), vec3(p, .1), bevel(hub, q, .02) + vec3(q, 0.) * .1 * sin(l * 330.), vec3(.62), .96, .2, 0., 1.); line(hub, px * 1.6, .6); flatc(aa(l - .022), vec3(.006)); gM = 1.;
    if (ax < .16) {                            // spark plug or injector
      if (uIgn.x < .5) { float w = y < .40 ? .062 + .006 * sin(y * 190.) : y < .52 ? .098 : y < 1.12 ? .050 + .007 * smoothstep(.2, .9, sin(y * 62.)) * step(.75, y) : .026, u = clamp(x / w, -1., 1.), hex = step(.40, y) * step(y, .52), cer = step(.52, y) * step(y, 1.12);
        put(aa(max(ax - w, max(-y, y - 1.22))), vec3(p, 0.), mix(turn(u, 0.), vec3(abs(u) < .5 ? 0. : sign(u) * .8, .04, .75), hex), mix(STEEL, vec3(.80, .79, .76), cer), .95 - .95 * cer, mix(.28, .18, cer), y < .05 ? .6 : 0., 1.);
        put(aa(min(max(ax - .017, max(y - .01, -.045 - y)), min(box(vec2(x - .058, y + .045), vec2(.010, .055)), box(vec2(x - .024, y + .092), vec2(.044, .010))))), vec3(p, .1), vec3(0., .3, .95), vec3(.62, .60, .56), .9, .3, 1., 1.);
        // breakdown across the gap, struck again and again
        float sd = floor(uTime * 28.), tt = sat((-.045 - y) / .037), jx = (h11(sd + floor(tt * 4.)) - .5) * .022 * sin(tt * PI), qq = length(vec2(x - .004 * tt - jx, y + .045 + .037 * tt));
        gE += uIgn.y * (vec3(.75, .85, 1.) * 5. * exp(-qq * qq * 26000.) + vec3(.35, .52, 1.) * .020 / (qq * qq * 12. + .014));
      } else { float w = y < .06 ? .030 + .3 * max(y, 0.) : y < .42 ? .055 : y < .95 ? .090 : .055; put(aa(max(ax - w, max(-.035 - y, y - 1.20))), vec3(p, 0.), turn(clamp(x / w, -1., 1.), 0.), y > .95 ? vec3(.10) : STEEL, .93, .22, y < .05 ? 1. : 0., 1.); } } }

  vec3 col = light(flameC);
  // what the eye and the lens add: a little spill of the brightest gas
  { float d = length(vec2(max(ax - fill, 0.), max(max(y, cr - y), 0.))); col += flameC * (.10 * exp(-d * 5.) + .030 * exp(-d * 1.6)); }
  col = pow(aces(col * 1.12), vec3(1. / 2.2)); outColor = vec4(col + (grain - .5) / 255. * 1.5, 1.);
}`;

const NAMES = ["uRes", "uView", "uPis", "uCrk", "uVal", "uCam", "uGas", "uMix", "uHot", "uFront", "uBg", "uIgn", "uTime", "uHW", "uTurb", "uNoise"];

/** A renderer with its own canvas, or null where WebGL2 on real graphics
 *  hardware is not available. draw() returns false until the shader is ready,
 *  so the caller keeps its plain drawing up in the meantime. */
export function createEngineView() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  let prog = null, at = null, ready = false, dead = false, par = null, scale = 1, slow = 0, last = 0;

  const build = () => {
    ready = false; par = gl.getExtension("KHR_parallel_shader_compile"); prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
  };
  const finish = () => {
    if (par && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      dead = !gl.isContextLost();
      if (dead) console.warn("Engine view:", gl.getProgramInfoLog(prog), ...gl.getAttachedShaders(prog).map((s) => gl.getShaderInfoLog(s)));
      return false;
    }
    at = Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.useProgram(prog); gl.bindVertexArray(gl.createVertexArray());
    // 256 x 256 random values; green is red shifted by one layer, so a single
    // filtered lookup gives smooth noise in three dimensions.
    const N = 256, red = new Uint8Array(N * N), px = new Uint8Array(N * N * 2);
    let seed = 1973; for (let i = 0; i < red.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; red[i] = seed >>> 24; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { px[2 * (y * N + x)] = red[y * N + x]; px[2 * (y * N + x) + 1] = red[((y + 113) % N) * N + ((x + 37) % N)]; }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, N, N, 0, gl.RG, gl.UNSIGNED_BYTE, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(at.uNoise, 0);
    return (ready = true);
  };
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); ready = false; });
  canvas.addEventListener("webglcontextrestored", build);
  build();

  return {
    canvas,
    get ready() { return ready; },
    /** s: sizes in CSS px (w, h, cx, deckY, R) and everything else in bore radii. */
    draw(s) {
      if (dead || gl.isContextLost() || (!ready && !finish())) return false;
      // A weak graphics chip gets fewer pixels before it gets fewer frames.
      const now = performance.now(), gap = now - last; last = now;
      if (s.playing && gap < 200) { slow = slow * 0.96 + (gap > 27 ? 0.04 : 0); if (slow > 0.6 && scale > 0.5) { scale = Math.max(0.5, scale * 0.75); slow = 0; } }
      const k = s.dpr * scale, W = Math.max(2, Math.round(s.w * k)), H = Math.max(2, Math.round(s.h * k));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      gl.uniform2f(at.uRes, W, H); gl.uniform3f(at.uView, s.cx * k, s.deckY * k, s.R * k);
      for (const n of ["uPis", "uCrk", "uVal", "uCam", "uGas", "uMix", "uIgn"]) gl.uniform4fv(at[n], s[n]);
      for (const n of ["uHot", "uFront", "uBg"]) gl.uniform3fv(at[n], s[n]);
      gl.uniform1f(at.uTime, s.time % 600); gl.uniform1f(at.uHW, s.halfWall); gl.uniform1f(at.uTurb, s.turbulence);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
  };
}
