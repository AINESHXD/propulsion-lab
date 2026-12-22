// The DAS LABS home page in 3D. The models are the ones in the three viewers, built by the same buildEngine() from saved
// solver output (solved.json, written by build_home.py and checked against the solvers by tests/test_home.py).
//
// Nothing here runs by itself: the scroll position sets the camera, the opening of the assembly, the section plane and
// the shaft angle, and a frame is drawn only while that position is changing. Shafts keep their solved speed ratio.
// Each section already shows a still of its first pose, so the page is complete before, or without, this script.
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {GTAOPass} from 'three/addons/postprocessing/GTAOPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {ENVIRONMENTS} from '../shared/environments.js';
import solved from './solved.json';

const V3 = THREE.Vector3;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (u) => u * u * (3 - 2 * u);
const LOAD = {jet: () => import('./jet.js'), piston: () => import('./piston.js'), rocket: () => import('./rocket.js')};

/** the pose at progress p: keys are eased between their neighbours */
const poseAt = (keys, p) => {
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1].p) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const u = ease(clamp((p - a.p) / (b.p - a.p)));
  const out = {};
  for (const k of Object.keys(a)) out[k] = a[k] + (b[k] - a[k]) * u;
  return out;
};

export function start({canvas, sections}) {
  const renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: false, powerPreference: 'high-performance'});
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true;
  const camera = new THREE.PerspectiveCamera(26, 1, 0.02, 120);
  camera.layers.enable(2);
  camera.layers.enable(3);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, samples: 4}));
  const pass = new RenderPass(new THREE.Scene(), camera);
  composer.addPass(pass);
  // contact shading in the gaps between blades and casings; the first thing dropped on a slow device
  const gtao = new GTAOPass(pass.scene, camera, 4, 4);
  gtao.blendIntensity = 1;
  gtao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16});
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
  const studio = ENVIRONMENTS.studio;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(studio.build(), 0.02).texture;
  pm.dispose();
  // the sweep plane is always set (parked far away when it cuts nothing): adding a clipping plane changes every shader,
  // and compiling them again in the middle of a scroll stops the page for seconds
  const PARKED = 1e4;
  const sweep = new THREE.Plane(new V3(0, 0, -1), PARKED);
  renderer.clippingPlanes = [sweep];

  const stage = (model) => {
    const {eng, hardware} = model;
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = 0.95;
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
    const sun = new THREE.DirectionalLight(studio.sun.color, studio.sun.intensity);
    sun.position.copy(center).add(new V3(-1.2, 3.2, 1.6).multiplyScalar(Math.max(1, R)));
    sun.target.position.copy(center);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, {left: -R * 1.4, right: R * 1.4, top: R * 1.4, bottom: -R * 1.4, near: 0.5, far: 12 * Math.max(1, R)});
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 8;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.002;
    const rim = new THREE.DirectionalLight(studio.rim.color, studio.rim.intensity);
    rim.position.set(2.5, 1.2, -2.5);
    const hemi = new THREE.HemisphereLight('#dfe6ee', '#15171b', studio.hemi);
    // the entry's lamp: one hard light the pointer carries over the metal. Off (but present) everywhere else
    const lamp = new THREE.DirectionalLight('#f4f7ff', 0);
    lamp.target.position.copy(center);
    scene.add(sun, sun.target, rim, hemi, lamp, lamp.target);
    const light = (low) => {
      scene.environmentIntensity = low ? 0.16 : 0.95;
      sun.intensity = low ? 0.25 : studio.sun.intensity;
      hemi.intensity = low ? 0.02 : studio.hemi;
      rim.intensity = low ? 2.8 : studio.rim.intensity;
      for (const id of model.entry.hide) eng.setLayer(id, !low);
      const g = model.entry.lamp ?? 1; // a pale nozzle needs less light than black castings
      lamp.intensity = low ? 3.6 * g : 0;
      if (low) rim.intensity *= g;
    };
    // the plume and the opened assembly reach past the hardware box, so the sweep covers a wider span
    return {...model, scene, center, lamp, light, R, z0: center.z - 3.2 * R, z1: center.z + 3.2 * R, zb: [box.min.z, box.max.z]};
  };

  const stages = {};
  const size = {w: 1, h: 1};
  let pr = 1;
  const applySize = () => {
    renderer.setPixelRatio(pr);
    renderer.setSize(size.w, size.h, false);
    composer.setPixelRatio(pr);
    composer.setSize(size.w, size.h);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
  };
  const resize = () => {
    size.w = innerWidth;
    size.h = canvas.clientHeight || innerHeight;
    pr = Math.min(devicePixelRatio || 1, 2, prMax);
    applySize();
    wake();
  };

  // where the page is: the section across the middle of the screen, its progress, and how far it has come in or gone
  const where = (y) => {
    for (const s of sections) {
      const top = s.offsetTop;
      const h = s.offsetHeight;
      const a = (y - top) / size.h;
      const span = h / size.h;
      if (a >= -0.5 && a < span - 0.5) {
        return {
          id: s.dataset.scene,
          a,
          p: clamp(a / Math.max(0.01, span - 1)),
          into: s === sections[0] ? clamp(turn * 2 - 1) || (turn < 0.5 ? 1 : 0) : clamp((a + 0.5) / 0.6),
          out: s === sections[0] ? turn < 0.5 ? turn * 2 : 0 : clamp((a - (span - 1) + 0.05) / 0.5),
        };
      }
    }
    return null;
  };

  // the entry: which engine is on show, the change from one to the next, and where the pointer holds the lamp
  let choice = 'jet';
  let next = null;
  let turn = 1;
  const hand = {x: -0.25, y: 0.45, tx: -0.25, ty: 0.45};
  const right = new V3();
  const up = new V3();
  const back = new V3();

  const draw = (w) => {
    const entry = w?.id === 'entry';
    // the entry's engine leaves with its page; the later ones hold still while their copy goes by
    canvas.style.transform = entry && w.a > 0 ? `translateY(${-w.a * size.h}px)` : '';
    canvas.style.opacity = entry && w.a > 0 ? 1 - clamp(w.a / 0.45) : 1;
    const S = w && stages[entry ? choice : w.id];
    if (!S) {
      renderer.setRenderTarget(null);
      renderer.clear();
      return;
    }
    const narrow = size.w < 820;
    const c = entry ? (w.pose ?? S.entry[narrow ? 'narrow' : 'wide']) : poseAt(narrow ? S.narrow : S.wide, w.p);
    S.pose(entry ? S.entry.p : w.p, c.e);
    S.light(entry);
    const vf = (camera.fov * Math.PI) / 360;
    const hf = Math.atan(Math.tan(vf) * camera.aspect);
    const d = (S.R / Math.sin(Math.min(vf, hf))) * 1.02 * c.k;
    const x = S.center.x;
    const y = S.center.y;
    const z = S.center.z + c.dz * S.R;
    camera.position.set(x + d * Math.cos(c.el) * Math.sin(c.az), y + d * Math.sin(c.el), z + d * Math.cos(c.el) * Math.cos(c.az));
    camera.lookAt(x, y, z);
    camera.setViewOffset(size.w, size.h, -c.sx * size.w, -c.sy * size.h, size.w, size.h);
    if (entry) {
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right, up, back);
      S.lamp.position.copy(S.center).addScaledVector(right, hand.x * 5 * S.R).addScaledVector(up, hand.y * 5 * S.R).addScaledVector(back, 1.1 * S.R);
    }
    // a section plane travels along the engine's axis to bring it in and take it out
    const cut = w.into < 1 || w.out > 0;
    sweep.normal.set(0, 0, -1);
    sweep.constant = PARKED;
    if (cut) {
      const [lo, hi] = S.zb;
      const pad = 0.05 * (hi - lo) + (S.reach ?? 0) * c.e * S.R;
      if (w.into < 1) {
        sweep.normal.set(0, 0, 1);
        sweep.constant = -(hi + pad - (hi - lo + 2 * pad) * ease(w.into));
      } else {
        sweep.constant = hi + pad - (hi - lo + 2 * pad) * ease(w.out);
      }
    }
    if (w.into <= 0 || w.out >= 1) {
      renderer.setRenderTarget(null);
      renderer.clear();
      return;
    }
    renderer.shadowMap.needsUpdate = true;
    pass.scene = gtao.scene = S.scene;
    if (gtao.R !== S.R) gtao.updateGtaoMaterial({radius: 0.08 * (gtao.R = S.R), distanceExponent: 1.4, thickness: 0.6, scale: 1, samples: 16});
    composer.render();
  };

  // the position eases toward the scrollbar's; when it has arrived the loop ends and nothing is drawn until the next move
  let y = scrollY;
  let raf = 0;
  let last = 0;
  let slow = 0;
  let prMax = 2;
  const tick = (now) => {
    const dt = last ? now - last : 16;
    last = now;
    const to = scrollY;
    y += (to - y) * (1 - Math.exp(-dt / 90));
    if (Math.abs(to - y) < 0.4) y = to;
    hand.x += (hand.tx - hand.x) * (1 - Math.exp(-dt / 120));
    hand.y += (hand.ty - hand.y) * (1 - Math.exp(-dt / 120));
    const held = Math.abs(hand.tx - hand.x) + Math.abs(hand.ty - hand.y) < 0.002;
    if (next && turn >= 1 && next !== choice && stages[next]) turn = 0;
    if (turn < 1) {
      turn = Math.min(1, turn + Math.min(dt, 34) / 900);
      if (turn >= 0.5 && next) {
        choice = next;
        next = null;
      }
    }
    draw(where(y));
    // a device that cannot keep up gets fewer pixels, never a different picture
    if (dt < 250) slow = slow * 0.9 + dt * 0.1;
    if (slow > 30 && gtao.enabled) {
      gtao.enabled = false;
      slow = 16;
    } else if (slow > 30 && pr > 0.75) {
      prMax = pr = Math.max(0.75, pr * 0.8);
      slow = 16;
      applySize();
    } else if (slow > 70) return stills(); // still under 15 frames a second at the lowest resolution
    raf = 0;
    if (y !== to || !held || turn < 1 || (next && next !== choice && stages[next])) raf = requestAnimationFrame(tick);
    else last = 0;
  };
  function wake() {
    if (!raf && !off) raf = requestAnimationFrame(tick);
  }

  const load = async (id) => {
    if (stages[id] || !LOAD[id] || off) return;
    const S = stage((await LOAD[id]()).model(solved[id]));
    // compile against the target the frames are drawn to, then draw once out of sight: programs, shadow programs,
    // buffers and textures are all on the GPU before the section can be scrolled to
    renderer.setRenderTarget(composer.renderTarget2);
    await renderer.compileAsync(S.scene, camera).catch(() => {});
    renderer.setRenderTarget(null);
    pass.scene = gtao.scene = S.scene;
    S.pose(0, 0.5);
    camera.position.set(S.center.x + 3 * S.R, S.center.y + S.R, S.center.z + 3 * S.R);
    camera.lookAt(S.center);
    renderer.shadowMap.needsUpdate = true;
    composer.renderToScreen = false;
    composer.render();
    composer.renderToScreen = true;
    if (off) return;
    stages[id] = S;
    sections.find((s) => s.dataset.scene === id)?.classList.add('ready');
    if (id === choice) sections[0].classList.add('ready');
    wake();
  };
  // back to the stills, for good: the page is complete without the canvas
  let off = false;
  function stills() {
    off = true;
    for (const s of sections) s.classList.remove('ready');
    canvas.hidden = true;
  }
  canvas.addEventListener('webglcontextlost', stills);
  addEventListener('resize', resize);
  addEventListener('scroll', wake, {passive: true});
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || scrollY > size.h) return;
    hand.tx = (e.clientX / size.w) * 2 - 1;
    hand.ty = 1 - (e.clientY / size.h) * 2;
    wake();
  }, {passive: true});
  resize();
  const ready = (async () => {
    // the section on screen first, then the rest in the background
    const first = where(scrollY)?.id;
    const ids = Object.keys(LOAD).sort((a, b) => (b === first) - (a === first)); // the entry opens on the jet, which is first
    for (const id of ids) {
      await load(id);
      await new Promise((r) => (self.requestIdleCallback ? requestIdleCallback(r, {timeout: 1500}) : setTimeout(r, 200)));
    }
  })();
  return {
    ready,
    /** put another lab's engine on show in the entry */
    show(id) {
      next = id === choice && turn >= 0.5 ? null : id;
      wake();
    },
    /** one frame of a section at progress p, as a transparent WebP: the stills are made with this */
    still(id, p, entry, pose) {
      if (entry) choice = id;
      draw({id: entry ? 'entry' : id, p, pose, into: 1, out: 0});
      return canvas.toDataURL('image/webp', 0.86);
    },
  };
}
