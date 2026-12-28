// Films the home page's clips from the viewers' own engine models. This runs on the machine that builds the site, never
// in a visitor's browser: the page plays the video (film.cjs drives this file and writes app/static/home).
//
// The models are posed from saved solver output (solved.json, written by build_home.py and checked against the solvers by
// tests/test_home.py). Shafts keep their solved speeds; each clip is slow motion. Every frame is the mean of several
// moments inside its exposure, so blades blur the way a camera would show them instead of appearing to turn backwards.
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {GTAOPass} from 'three/addons/postprocessing/GTAOPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {FullScreenQuad, Pass} from 'three/addons/postprocessing/Pass.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {ENVIRONMENTS} from '../shared/environments.js';
import {model as jet} from './jet.js';
import {mp4} from './mp4.js';
import {model as piston} from './piston.js';
import solved from './solved.json';

const V3 = THREE.Vector3;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (u) => u * u * u * (u * (6 * u - 15) + 10);
/** a value that rests at each key and eases to the next: [[time, value], ...]; values are numbers or poses */
const track = (keys, t) => {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [ta, a] = keys[i];
  const [tb, b] = keys[i + 1];
  const u = ease(clamp((t - ta) / (tb - ta)));
  if (typeof a === 'number') return a + (b - a) * u;
  return Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * u]));
};

const canvas = document.createElement('canvas');
const renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
// not the viewers' blurred kind, which lets the shadows of parts inside show faintly on the casing outside
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.localClippingEnabled = true;
const camera = new THREE.PerspectiveCamera(26, 1, 0.02, 120);
camera.layers.enable(2);
camera.layers.enable(3);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, samples: 4}));
const pass = new RenderPass(new THREE.Scene(), camera);
composer.addPass(pass);
const gtao = new GTAOPass(pass.scene, camera, 4, 4);
gtao.blendIntensity = 1;
// both faces: some casings are wound inside out, and this pass would otherwise shade what lies behind them
gtao.normalMaterial.side = THREE.DoubleSide;
gtao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16});
// the contact-shading pass draws the scene with one material of its own, which knows nothing of the plane that opens the
// jet's casing. The part it opens is drawn into that pass separately, with the plane
const plain = gtao._renderOverride.bind(gtao);
gtao._renderOverride = (r, mat, target, color, alpha) => {
  const lid = gtao.lid?.visible ? gtao.lid : null;
  if (lid) lid.visible = false;
  plain(r, mat, target, color, alpha);
  if (!lid) return;
  lid.visible = true;
  for (const [o, n] of gtao.lids) [o.userData.own, o.material] = [o.material, n];
  r.setRenderTarget(target);
  const auto = r.autoClear;
  r.autoClear = false;
  r.render(lid, camera);
  r.autoClear = auto;
  for (const [o] of gtao.lids) o.material = o.userData.own;
};
composer.addPass(gtao);
// what emits light, as the viewers show it (thrustlab-3d/stage.js): the emitters alone, behind the depth of everything
// that can hide them, blurred and added to the picture
const depthOnly = new THREE.MeshBasicMaterial({colorWrite: false});
const glow = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType}));
glow.renderToScreen = false;
class Emitters extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
  }
  render(r, _w, read) {
    const {scene, lid, eng, open} = glow.of;
    const auto = r.autoClear;
    const seen = lid?.visible;
    r.setRenderTarget(read);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.autoClear = false;
    if (seen) lid.visible = open < 0.5;
    camera.layers.set(0);
    scene.overrideMaterial = depthOnly;
    r.render(scene, camera);
    scene.overrideMaterial = null;
    if (seen) lid.visible = true;
    eng.setGlowPass?.(true);
    camera.layers.set(1);
    camera.layers.enable(3);
    r.render(scene, camera);
    eng.setGlowPass?.(false);
    camera.layers.set(0);
    camera.layers.enable(2);
    camera.layers.enable(3);
    r.autoClear = auto;
    r.setClearColor(0x000000, 0);
  }
}
glow.addPass(new Emitters());
glow.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.7, 0.5, 0));
composer.addPass(new ShaderPass(new THREE.ShaderMaterial({
  uniforms: {base: {value: null}, light: {value: glow.renderTarget2.texture}},
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D base, light; varying vec2 vUv; void main() { vec4 b = texture2D(base, vUv); vec3 l = texture2D(light, vUv).rgb; gl_FragColor = vec4(b.rgb + l, clamp(max(b.a, max(l.r, max(l.g, l.b)) * 2.0), 0.0, 1.0)); }',
}), 'base'));
composer.addPass(new OutputPass());
const studio = ENVIRONMENTS.studio;
const pm = new THREE.PMREMGenerator(renderer);
const env = pm.fromScene(studio.build(), 0.02).texture;

const stage = (model) => {
  const {eng, hardware} = model;
  const scene = new THREE.Scene();
  scene.environment = env;
  for (const o of eng.glowers) o.layers.set(o.userData.spark ? 3 : 1);
  eng.root.traverse((o) => {
    if (o.isMesh && o.material?.userData?.shell) o.layers.set(2);
  });
  scene.add(eng.root);
  model.pose(0, 0);
  const box = new THREE.Box3();
  for (const id of hardware) if (eng.layers[id]) box.expandByObject(eng.layers[id]);
  const center = box.getCenter(new V3());
  const R = box.getSize(new V3()).length() / 2;
  const sun = new THREE.DirectionalLight(studio.sun.color, 1);
  sun.position.copy(center).add(new V3(-1.2, 3.2, 1.6).multiplyScalar(Math.max(1, R)));
  sun.target.position.copy(center);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {left: -R * 1.4, right: R * 1.4, top: R * 1.4, bottom: -R * 1.4, near: 0.5, far: 12 * Math.max(1, R)});
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.002;
  const rim = new THREE.DirectionalLight(studio.rim.color, 1);
  rim.position.set(2.5, 1.2, -2.5);
  const hemi = new THREE.HemisphereLight('#dfe6ee', '#15171b', studio.hemi);
  const lamp = new THREE.DirectionalLight('#f4f7ff', 0);
  lamp.target.position.copy(center);
  scene.add(sun, sun.target, rim, hemi, lamp, lamp.target);
  const tint = new THREE.Color(model.tint);
  const white = new THREE.Color(studio.rim.color);
  /** low: 1 one hard lamp in the dark, 0 the studio. lab: how much of the laboratory's own edge light */
  const light = (low, lab) => {
    const mix = (a, b) => a + (b - a) * low;
    scene.environmentIntensity = mix(0.95 - 0.35 * lab, 0.16);
    sun.intensity = mix(studio.sun.intensity * (1 - 0.3 * lab), 0.25);
    hemi.intensity = mix(studio.hemi, 0.02);
    rim.intensity = mix(studio.rim.intensity + 1.5 * lab, 2.8);
    rim.color.lerpColors(white, tint, 0.6 * lab);
    lamp.intensity = 3.6 * low;
  };
  return {...model, scene, center, R, lamp, light};
};

const S = {
  jet: stage(jet(solved.jet)),
  piston: stage(piston(solved.piston)),
};

// the turbine inlet, as a share of the engine's own size from its middle
const HOT_Z = (S.jet.J.modules.find((m) => m.kind === 'hpt').z0 - S.jet.center.z) / S.jet.R;
const [FRONT, WHOLE, INSIDE, HOT] = [
  {wide: {az: 0.24, el: 0.03, k: 0.46, sx: 0.235, sy: -0.04, dz: 0.45}, tall: {az: 0.24, el: 0.03, k: 0.5, sx: 0.05, sy: -0.2, dz: 0.45}},
  {wide: {az: 0.8, el: 0.17, k: 0.68, sx: 0.19, sy: -0.04, dz: 0}, tall: {az: 0.8, el: 0.18, k: 0.92, sx: 0, sy: -0.2, dz: 0}},
  {wide: {az: 1.12, el: 0.27, k: 0.69, sx: 0.19, sy: -0.03, dz: 0}, tall: {az: 1.15, el: 0.27, k: 1.0, sx: 0.01, sy: -0.2, dz: 0}},
  {wide: {az: 1.3, el: 0.3, k: 0.33, sx: 0.22, sy: -0.04, dz: HOT_Z}, tall: {az: 1.25, el: 0.3, k: 0.4, sx: 0.02, sy: -0.2, dz: HOT_Z}},
];
const hero = (kind) => ({
  on: 'jet', dur: 16,
  at(t) {
    return {
      cam: track([[0, FRONT[kind]], [0.6, FRONT[kind]], [3.6, WHOLE[kind]], [6, INSIDE[kind]], [6.4, INSIDE[kind]], [8.8, HOT[kind]], [10, HOT[kind]], [12.4, INSIDE[kind]], [15.6, FRONT[kind]], [16, FRONT[kind]]], t),
      e: 0,
      o: track([[0, 0], [3.2, 0], [5.6, 1], [11.6, 1], [13.8, 0], [16, 0]], t),
      low: track([[0, 1], [0.6, 1], [3.4, 0], [12, 0], [15.4, 1], [16, 1]], t),
      // the fan makes two whole turns in the clip, so its last frame leads into its first
      p: (t / 16) * 4 + 0.3, lab: 0, hide: ['stand'], flow: false,
      lamp: [-0.25 + 0.5 * Math.sin((2 * Math.PI * t) / 16), 0.45],
    };
  },
});

/** Each clip: which engine, how long, and its pose at a time. `blend`: seconds of the end dissolved into the start,
 *  for motion that does not repeat by itself (the gas) */
const CLIPS = {
  'hero-wide': {w: 1920, h: 1080, sub: 8, qp: 30, ...hero('wide')},
  'hero-tall': {w: 900, h: 1350, sub: 8, qp: 30, ...hero('tall')},
  // side on, opened, with the gas shown: the page's station chart is laid under this one
  gas: {w: 1920, h: 720, sub: 6, qp: 32, on: 'jet', dur: 8, blend: 0.8, at: (t) => ({cam: {az: Math.PI / 2, el: 0.2, k: 0.4, sx: 0, sy: 0.02, dz: 0}, e: 0, o: 1, low: 0, lab: 0.25, p: (t / 8) * 2, hide: ['stand'], flow: true})},
  // one whole four-stroke cycle of the sectioned cylinder, from bottom dead centre with the valves shut
  piston: {w: 960, h: 600, sub: 6, qp: 29, on: 'piston', dur: 6, at: (t) => ({cam: {az: 0.12, el: 0.06, k: 0.4, sx: 0, sy: 0.05, dz: 0.2}, e: 0, low: 0, lab: 1, th: -180 + (720 * t) / 6, hide: []})},
};

const [right, up, back] = [new V3(), new V3(), new V3()];
const halton = (i, b) => {
  let [f, r] = [1, 0];
  for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b);
  return r - 0.5;
};
/** jog: which moment of the exposure this is; each looks from a slightly different part of the pixel, so edges come out smooth */
const draw = (clip, t, jog = 0) => {
  const m = S[clip.on];
  const q = clip.at(t);
  const c = q.cam;
  m.open?.(q.o ?? 1);
  if (clip.on === 'piston') m.turn(q.th);
  else m.pose(q.p, q.e);
  m.light(q.low, q.lab);
  for (const [id, on] of [['stand', !q.hide.includes('stand')], ['flow', !!q.flow]]) if (m.eng.layers[id]) m.eng.setLayer(id, on);
  const vf = (camera.fov * Math.PI) / 360;
  const hf = Math.atan(Math.tan(vf) * camera.aspect);
  const d = (m.R / Math.sin(Math.min(vf, hf))) * 1.02 * c.k;
  const {x, y} = m.center;
  const z = m.center.z + c.dz * m.R;
  camera.position.set(x + d * Math.cos(c.el) * Math.sin(c.az), y + d * Math.sin(c.el), z + d * Math.cos(c.el) * Math.cos(c.az));
  camera.lookAt(x, y, z);
  camera.setViewOffset(clip.w, clip.h, -c.sx * clip.w + (jog && halton(jog, 2)), -c.sy * clip.h + (jog && halton(jog, 3)), clip.w, clip.h);
  camera.updateMatrixWorld();
  if (q.lamp) {
    camera.matrixWorld.extractBasis(right, up, back);
    m.lamp.position.copy(m.center).addScaledVector(right, q.lamp[0] * 5 * m.R).addScaledVector(up, q.lamp[1] * 5 * m.R).addScaledVector(back, 1.1 * m.R);
  }
  renderer.shadowMap.needsUpdate = true;
  pass.scene = gtao.scene = m.scene;
  [gtao.lid, gtao.lids] = [m.lid, m.lids];
  gtao.updateGtaoMaterial({radius: 0.08 * m.R, distanceExponent: 1.4, thickness: 0.6, scale: 1, samples: 16});
  glow.of = {...m, open: q.o ?? 1};
  glow.render();
  composer.render();
};

const flat = document.createElement('canvas');
const g = flat.getContext('2d', {willReadFrequently: true});
let size = '';
const fit = ({w, h}) => {
  if (size === `${w}x${h}`) return;
  size = `${w}x${h}`;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(1);
  composer.setSize(w, h);
  glow.setPixelRatio(1);
  glow.setSize(w / 2, h / 2);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
};
const FPS = 30;
// the moments of one exposure are added up on the graphics card, over the page's background
const sum = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false});
const quad = (uniforms, frag, blend) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms, depthTest: false, depthWrite: false, blending: blend ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tex; uniform vec3 bg; uniform float k; varying vec2 vUv; void main() { vec4 c = texture2D(tex, vUv); ${frag} }`,
}));
const bg = {value: [7 / 255, 8 / 255, 11 / 255]};
const add = quad({tex: {value: null}, bg, k: {value: 1}}, 'gl_FragColor = vec4((clamp(c.rgb, 0.0, 1.0) + bg * (1.0 - clamp(c.a, 0.0, 1.0))) * k, k);', true);
const show = quad({tex: {value: sum.texture}, bg, k: {value: 1}}, 'gl_FragColor = vec4(c.rgb, 1.0);');
composer.renderToScreen = false;
/** the picture at frame i: the mean of its moments (the shutter is open for half the frame) */
const exposure = (clip, i, weight) => {
  for (let s = 0; s < clip.sub; s++) {
    draw(clip, (i + (0.5 * s) / clip.sub) / FPS, s + 1);
    add.material.uniforms.tex.value = composer.readBuffer.texture;
    add.material.uniforms.k.value = weight / clip.sub;
    renderer.autoClear = false;
    renderer.setRenderTarget(sum);
    add.render(renderer);
    renderer.autoClear = true;
  }
};
const frame = (clip, i) => {
  fit(clip);
  sum.setSize(clip.w, clip.h);
  renderer.setRenderTarget(sum);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  const n = clip.dur * FPS;
  const m = (clip.blend ?? 0) * FPS;
  const a = i < m ? (i + 0.5) / m : 1;
  exposure(clip, i, a);
  if (a < 1) exposure(clip, i + n, 1 - a);
  renderer.setRenderTarget(null);
  show.render(renderer);
};

const b64 = async (blob) => new Promise((go) => {
  const r = new FileReader();
  r.onload = () => go(r.result.split(',')[1]);
  r.readAsDataURL(blob);
});

/** n pictures, each put on the canvas by `put`, as an MP4 */
const record = async ({w, h, n, qp, put, from}) => {
  const chunks = [];
  let config = null;
  let bad = null;
  const enc = new VideoEncoder({
    output: (c, meta) => {
      const data = new Uint8Array(c.byteLength);
      c.copyTo(data);
      chunks.push({data, key: c.type === 'key', t: c.timestamp});
      config ??= meta?.decoderConfig;
    },
    error: (e) => (bad = e),
  });
  enc.configure({codec: 'avc1.640028', width: w, height: h, framerate: FPS, bitrateMode: 'quantizer', hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality', avc: {format: 'avc'}});
  for (let i = 0; i < n; i++) {
    put(i);
    const f = new VideoFrame(from, {timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS)});
    enc.encode(f, {keyFrame: i === 0, avc: {quantizer: qp}});
    f.close();
    if (enc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
    if (bad) throw bad;
  }
  await enc.flush();
  if (chunks.length !== n || chunks.some((c, i) => i && c.t <= chunks[i - 1].t)) throw new Error('frames lost or out of order');
  return b64(new Blob([mp4({chunks, w, h, fps: FPS, avcC: new Uint8Array(config.description), color: config.colorSpace})]));
};
const picture = async (from, q) => b64(await new Promise((go) => from.toBlob(go, 'image/webp', q)));

/** ThrustLab's own exhaust solution (app/static/thrust/cfd.js), one step count per frame: the engine starting, then the
 *  plume settling. The settled end dissolves into the start. film.cjs loads the solver with its frame loop held */
const flow = async (qp) => {
  const [w, n, m, first, steps] = [960, 270, 24, 236, 190];
  const c = document.createElement('canvas');
  c.style.cssText = `position:fixed;left:0;top:0;width:${w}px`;
  document.body.append(c);
  const cfd = window.ThrustCFD.create(c);
  const {chamber} = solved.rocket.output;
  cfd.setup({chamber, ambient_Pa: 101325, ambient_K: 288.15, nx: 1024});
  let last = null;
  cfd.onStats = (s) => (last = s);
  const h = c.height - (c.height % 2);
  Object.assign(flat, {width: w, height: h});
  const shots = [];
  cfd.play();
  for (let i = 0; i < n + m; i++) {
    for (let k = 0; k < steps / 10; k++) {
      Object.assign(cfd.state(), {spf: 10, done: false});
      if (!cfd.isRunning()) cfd.play();
      window.HELD.splice(0).forEach((f) => f(0));
    }
    g.drawImage(c, 0, 0);
    shots.push(g.getImageData(0, 0, w, h));
    if (i % 20 === 0) await new Promise((r) => setTimeout(r));
  }
  for (let i = 0; i < m; i++) {
    const [a, b, k] = [shots[i].data, shots[n + i].data, (i + 0.5) / m];
    for (let j = 0; j < a.length; j++) a[j] = a[j] * k + b[j] * (1 - k) + 0.5;
  }
  const put = (i) => g.putImageData(shots[(i + first) % n], 0, 0);
  put(0);
  const poster = await picture(flat, 0.82);
  return {poster, video: await record({w, h, n, qp, put, from: flat}), note: {w, h, t_ms: last.t_ms, isp: last.isp_s, exit_mach: last.exit_mach, drift: last.drift}};
};

window.FILM = {
  clips: Object.keys(CLIPS),
  flow,
  /** one frame as a picture */
  async still(name, t, q = 0.86) {
    frame(CLIPS[name], Math.round(t * FPS));
    return picture(canvas, q);
  },
  shoot(name, qp = CLIPS[name].qp) {
    const c = CLIPS[name];
    return record({w: c.w, h: c.h, n: c.dur * FPS, qp, put: (i) => frame(c, i), from: canvas});
  },
  /** where each solved station of the jet falls across the gas clip, 0 at its left edge and 1 at its right */
  stations() {
    const clip = CLIPS.gas;
    fit(clip);
    draw(clip, 0);
    const p = new V3();
    return S.jet.J.coreStations.map(({id, label, z, Tt, Pt}) => {
      p.set(0, 0, z).project(camera);
      return {id, label, x: Number(((p.x + 1) / 2).toFixed(4)), Tt, Pt};
    });
  },
};
