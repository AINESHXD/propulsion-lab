// Inspection tools shared by the jet, piston and rocket viewers. attachViewTools(st) adds to a stage:
//   projection   perspective or a true orthographic matrix
//   planes       up to three movable section planes (X, Y, Z), with the cut faces of closed solids hatched
//   slant        a fourth section plane at any angle; every plane can also keep only a slice of set thickness
//   mode         how the same solved geometry is drawn (MODES below), from the material look to a line drawing
//   hidden       parts switched off one by one, by their stable keys
//   context      what happens to everything but the selected parts: solid or ghost
//   section      a small orthographic view of the cross-section at one axial position, drawn into a corner
//   baseline     the design-point engine drawn as a pale outline over the modified one
// None of these touch a solver result: they only change how the same solved geometry is drawn.
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

const V3 = THREE.Vector3;
// these shaders write straight to the screen, so their colours stay in display space
const display = (c) => new THREE.Color(c).convertLinearToSRGB();
const AXES = {x: new V3(1, 0, 0), y: new V3(0, 1, 0), z: new V3(0, 0, 1)};

const ghostMaterial = (color, strength, over = false) => new THREE.ShaderMaterial({
  uniforms: {uC: {value: display(color)}, uA: {value: strength}},
  vertexShader: `
    #include <common>
    #include <clipping_planes_pars_vertex>
    varying vec3 vN; varying vec3 vV;
    void main() {
      #include <beginnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <project_vertex>
      #include <clipping_planes_vertex>
      vN = transformedNormal; vV = -mvPosition.xyz;
    }`,
  fragmentShader: `
    #include <clipping_planes_pars_fragment>
    uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vV;
    void main() {
      #include <clipping_planes_fragment>
      float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      gl_FragColor = vec4(uC, uA * (0.03 + 0.97 * f * f * f));
    }`,
  transparent: true, depthWrite: false, depthTest: !over, side: THREE.DoubleSide, clipping: true, toneMapped: false,
});

/** every drawing mode, with what it is for */
export const MODES = {
  shaded: 'Material', edges: 'Shaded with edges', neutral: 'Neutral shading', clear: 'Transparent casings', xray: 'X-ray',
  parts: 'Colour by component', alloys: 'Colour by material', mesh: 'Render mesh', wireframe: 'Wireframe', blueprint: 'Line drawing',
};
/** a steady, muted colour for the nth entry of a list (golden-angle hue steps keep neighbours apart) */
const swatch = (n) => new THREE.Color().setHSL((0.58 + n * 0.381966) % 1, 0.38, 0.52 + 0.08 * (n % 3 - 1));

/** o: {accent, shells: layer ids that count as casings, alloyName(id)} */
export function attachViewTools(st, {accent = '#8cb8e8', shells = ['casing', 'nacelle', 'block', 'head', 'case'], alloyName = (a) => a} = {}) {
  const {renderer, scene, camera} = st;
  const S = {ortho: false, mode: 'shaded', context: 'solid', planes: {x: null, y: null, z: null, o: null}, sectionZ: null};
  const planes = [];
  let selected = null;
  let baseline = null;

  // ---------------------------------------------------------------- everything but the selected part
  const ghost = ghostMaterial('#b9c6d8', 0.2);
  const gone = new THREE.MeshBasicMaterial({visible: false});
  // Three layers of material swaps, always applied and undone in the same order: the drawing mode, the highlight on
  // the selection, then the ghosting of everything else.
  let modeSwap = [];
  let swapped = [];
  const undo = (list) => {
    for (const [o, m, c] of list) {
      o.material = m;
      o.castShadow = c;
    }
    list.length = 0;
  };
  const highlight0 = st.highlight;
  const strip = () => {
    undo(swapped);
    highlight0(null);
    undo(modeSwap);
  };
  const isLit = (o) => o.isMesh && !o.material.isShaderMaterial && !o.material.isMeshBasicMaterial;
  const hardware = (o) => isLit(o) && !o.userData.spark && !o.userData.sectionCap && !(o.material.transparent && o.material.opacity < 0.95 && !o.material.userData.shell);
  const mats = new Map();
  const plain = (color, side, extra) => {
    const key = `${color}|${side}`;
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({color, side, metalness: 0.05, roughness: 0.62, envMapIntensity: 0.55, ...extra}));
    const m = mats.get(key);
    const cut = st.sectionCut?.() ?? null;
    if (m.clippingPlanes !== cut) {
      m.clippingPlanes = cut;
      m.needsUpdate = true;
    }
    return m;
  };
  const xray = ghostMaterial('#c9d6e6', 0.34);
  let legend = [];
  const picked = () => {
    const set = new Set();
    selected?.traverse((o) => set.add(o));
    return set;
  };
  const applyMode = () => {
    legend = [];
    if (!st.eng || ['shaded', 'edges', 'wireframe', 'blueprint', 'mesh'].includes(S.mode)) return;
    const put = (o, m, shadow = o.castShadow) => {
      modeSwap.push([o, o.material, o.castShadow]);
      o.material = m;
      o.castShadow = shadow;
    };
    const mine = picked();
    if (S.mode === 'neutral') return st.eng.root.traverse((o) => hardware(o) && put(o, plain('#b4bac2', o.material.side)));
    if (S.mode === 'xray') return st.eng.root.traverse((o) => hardware(o) && !mine.has(o) && put(o, xray, false));
    if (S.mode === 'clear') {
      for (const id of shells) st.eng.layers[id]?.traverse((o) => hardware(o) && !mine.has(o) && put(o, xray, false));
      return;
    }
    // one colour per component or per alloy, listed in the legend in the order they are met
    const seen = new Map();
    const walk = (o, id) => {
      const pk = o.userData.pick?.id ?? o.userData.part ?? id;
      if (o.material && hardware(o)) {
        const key = S.mode === 'alloys' ? [].concat(o.material)[0].userData?.alloy ?? null : pk;
        const name = key == null ? 'Not assigned' : S.mode === 'alloys' ? alloyName(key) : st.partName?.(key) ?? key;
        if (!seen.has(name)) seen.set(name, key == null ? '#5d646d' : `#${swatch(seen.size).getHexString()}`);
        put(o, plain(seen.get(name), o.material.side));
      }
      for (const c of o.children) walk(c, pk);
    };
    walk(st.eng.root, null);
    legend = [...seen].map(([name, color]) => ({name, color}));
  };
  const applyContext = () => {
    st.markShadows?.();
    if (!selected || S.context === 'solid' || !st.eng) return;
    const mine = picked();
    st.eng.root.traverse((o) => {
      if (mine.has(o) || !o.material || o.userData.sectionCap) return;
      swapped.push([o, o.material, o.castShadow]);
      o.material = isLit(o) ? ghost : gone;
      o.castShadow = false;
    });
  };
  /** run fn (which may swap materials itself) on the engine's own materials, then put the drawing back on top */
  const redress = (fn) => {
    strip();
    fn?.();
    applyMode();
    highlight0(selected);
    applyContext();
  };
  /** obj: one object, several, or null */
  st.highlight = (obj) => {
    const list = [].concat(obj ?? []);
    selected = list.length > 1 ? {list, traverse: (f) => list.forEach((o) => o.traverse(f))} : list[0] ?? null;
    redress();
  };

  // ---------------------------------------------------------------- parts switched off one by one
  // A part is hidden through its render layers, not its visible flag, which the engines and the small-part culling
  // drive themselves. Objects that hide are remembered with the layers they had.
  const show = (obj, on) => obj.traverse((o) => {
    if (!on && o.userData.mask === undefined) {
      o.userData.mask = o.layers.mask;
      o.layers.mask = 0;
    } else if (on && o.userData.mask !== undefined) {
      o.layers.mask = o.userData.mask;
      delete o.userData.mask;
    }
  });

  // ---------------------------------------------------------------- section planes
  // The inside of a closed solid shows as its back faces once a plane has opened it. Drawing those faces flat and
  // hatched, as a drawing office would, reads as the cut surface. Open sheets are double-sided and are left alone.
  const hatch = new THREE.MeshBasicMaterial({color: '#77808d', side: THREE.BackSide, toneMapped: false});
  hatch.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float hl = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0) - 0.5) * 2.0;
      outgoingLight *= 0.42 + 0.5 * smoothstep(0.72, 0.9, hl);
      #include <opaque_fragment>`);
  };
  let caps = [];
  const dropCaps = () => {
    for (const c of caps) c.removeFromParent();
    caps = [];
  };
  const addCaps = () => {
    if (caps.length || !st.eng) return;
    const list = [];
    st.eng.root.traverse((o) => {
      const m = o.material;
      if (o.isMesh && !o.userData.cap && (m.isMeshStandardMaterial) && m.side === THREE.FrontSide && !m.transparent) list.push(o);
    });
    for (const o of list) {
      let c;
      if (o.isInstancedMesh) {
        c = new THREE.InstancedMesh(o.geometry, hatch, 0);
        c.instanceMatrix = o.instanceMatrix;
        c.count = o.count;
        c.frustumCulled = false;
      } else c = new THREE.Mesh(o.geometry, hatch);
      c.userData.sectionCap = true;
      c.raycast = () => {};
      c.layers.mask = o.layers.mask;
      if (o.userData.mask !== undefined) c.userData.mask = o.userData.mask;
      o.add(c);
      caps.push(c);
    }
  };
  const box = new THREE.Box3();
  /** the direction a plane faces, before flipping: its own axis, or for the slanted one a yaw and a tilt */
  const normalOf = (k, p) => (k === 'o' ? new V3(Math.cos(p.tilt) * Math.sin(p.yaw), Math.sin(p.tilt), Math.cos(p.tilt) * Math.cos(p.yaw)) : AXES[k].clone());
  const corner = new V3();
  /** how far the engine's bounds reach along n */
  const span = (n) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 8; i++) {
      const d = corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).dot(n);
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    return [lo, hi];
  };
  const syncPlanes = () => {
    planes.length = 0;
    for (const [k, p] of Object.entries(S.planes)) {
      if (!p) continue;
      const n = normalOf(k, p);
      const [lo, hi] = span(n);
      const at = lo + (hi - lo) * p.t;
      Object.assign(p, {at, lo, hi, n});
      planes.push(new THREE.Plane(n.clone().multiplyScalar(p.flip ? 1 : -1), p.flip ? -at : at));
      // a slice keeps only this much material behind the cut
      if (p.slab > 0) planes.push(new THREE.Plane(n.clone().multiplyScalar(p.flip ? -1 : 1), p.flip ? at + p.slab : p.slab - at));
    }
    renderer.clippingPlanes = planes;
    planes.length ? addCaps() : dropCaps();
    st.markShadows?.();
  };
  const setPlane = (axis, opt) => {
    S.planes[axis] = opt ? {t: 0.5, flip: false, slab: 0, yaw: 0.6, tilt: 0.3, ...(S.planes[axis] ?? {}), ...opt} : null;
    // a position given in metres along the plane's direction
    if (opt?.at !== undefined) {
      const p = S.planes[axis];
      const [lo, hi] = span(normalOf(axis, p));
      p.t = Math.min(1, Math.max(0, (opt.at - lo) / (hi - lo || 1)));
    }
    syncPlanes();
  };

  // ---------------------------------------------------------------- blueprint and wireframe
  const target = (w, h, samples) => {
    const t = new THREE.WebGLRenderTarget(w, h, {samples, type: THREE.HalfFloatType});
    t.depthTexture = new THREE.DepthTexture(w, h);
    t.depthTexture.type = THREE.UnsignedIntType;
    return t;
  };
  let rt = null;
  let insetRT = null;
  const normalMat = new THREE.MeshNormalMaterial({side: THREE.DoubleSide});
  const wireMat = new THREE.MeshBasicMaterial({wireframe: true, color: '#aebdd2', toneMapped: false, transparent: true, opacity: 0.32});
  const ink = new THREE.ShaderMaterial({
    uniforms: {tN: {value: null}, tD: {value: null}, uPx: {value: new THREE.Vector2()}, uNF: {value: new THREE.Vector2()}, uOrtho: {value: 0},
      uScale: {value: 1}, uMode: {value: 0}, uA: {value: 1}, uW: {value: 1}, uInk: {value: display('#cbd8ea')}, uBg: {value: display('#0f1722')}, uGrid: {value: 1}},
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tN, tD; uniform vec2 uPx, uNF; uniform float uOrtho, uScale, uMode, uW, uGrid, uA; uniform vec3 uInk, uBg; varying vec2 vUv;
      float lin(vec2 u) {
        float d = texture2D(tD, u).x;
        return uOrtho > 0.5 ? mix(uNF.x, uNF.y, d) : uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x));
      }
      vec3 nrm(vec2 u) { return texture2D(tN, u).xyz * 2.0 - 1.0; }
      void main() {
        vec2 f = gl_FragCoord.xy;
        vec2 m1 = abs(fract(f / 24.0) - 0.5), m5 = abs(fract(f / 120.0) - 0.5);
        float g = max(step(0.479, max(m1.x, m1.y)) * 0.022, step(0.4958, max(m5.x, m5.y)) * 0.05) * uGrid;
        vec3 bg = uBg + uInk * g;
        vec4 c = texture2D(tN, vUv);
        if (uMode > 0.5) { gl_FragColor = vec4(mix(bg, c.rgb / max(c.a, 1e-3), c.a), 1.0); return; }
        vec2 x = vec2(uPx.x * uW, 0.0), y = vec2(0.0, uPx.y * uW);
        float d = lin(vUv), dl = lin(vUv - x), dr = lin(vUv + x), du = lin(vUv + y), dd = lin(vUv - y);
        // second difference: a flat face seen at a glancing angle has a slope but no step, so it draws no line
        float ed = max(abs(dl + dr - 2.0 * d), abs(du + dd - 2.0 * d)) / uScale;
        vec3 n = nrm(vUv);
        float en = max(1.0 - dot(nrm(vUv - x), nrm(vUv + x)), 1.0 - dot(nrm(vUv - y), nrm(vUv + y)));
        float hit = step(d, uNF.y * 0.98);
        float line = clamp(max(smoothstep(0.006, 0.02, ed), 0.7 * hit * smoothstep(0.12, 0.45, en)), 0.0, 1.0);
        if (uMode < -0.5) { gl_FragColor = vec4(uInk, line * uA); return; }
        vec3 fill = mix(bg, uInk, hit * (0.035 + 0.085 * max(n.z, 0.0)));
        gl_FragColor = vec4(mix(fill, uInk, line * 0.92), 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new FullScreenQuad(ink);
  // the same line finder laid over a shaded picture, dark and see-through
  const over = ink.clone();
  over.transparent = true;
  over.uniforms.uMode.value = -1;
  over.uniforms.uInk.value = display('#05070a');
  over.uniforms.uA.value = 0.8;
  const overQuad = new FullScreenQuad(over);
  // a thin line round the selection, seen through whatever stands in front of it
  const flat = new THREE.MeshBasicMaterial({color: '#ffffff', side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false});
  const rimMat = new THREE.ShaderMaterial({
    uniforms: {t: {value: null}, uPx: {value: new THREE.Vector2()}, uC: {value: display(accent)}},
    vertexShader: ink.vertexShader,
    fragmentShader: `uniform sampler2D t; uniform vec2 uPx; uniform vec3 uC; varying vec2 vUv;
      void main() {
        float c = texture2D(t, vUv).r, m = 0.0;
        for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; m = max(m, texture2D(t, vUv + uPx * 1.6 * vec2(cos(a), sin(a))).r); }
        gl_FragColor = vec4(uC, clamp(m - c, 0.0, 1.0));
      }`,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const rimQuad = new FullScreenQuad(rimMat);
  let rimRT = null;
  // the render mesh: plain facing-light grey with the triangles' edges on top
  const facing = new THREE.ShaderMaterial({
    vertexShader: ghost.vertexShader, clipping: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      varying vec3 vN; varying vec3 vV;
      void main() {
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(vec3(0.16, 0.18, 0.21) + 0.22 * abs(dot(normalize(vN), normalize(vV))), 1.0);
      }`,
  });
  const triMat = new THREE.MeshBasicMaterial({wireframe: true, color: display('#9fc3e8'), toneMapped: false, transparent: true, opacity: 0.55});
  const copy = new THREE.ShaderMaterial({uniforms: {t: {value: null}}, vertexShader: ink.vertexShader, fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = texture2D(t, vUv); }', depthTest: false, depthWrite: false, toneMapped: false});
  const copyQuad = new FullScreenQuad(copy);
  // gas, flames and helper lines are not hardware: they are left out of a line drawing. Castings shown as glass are
  // hardware, and are drawn solid
  const drawing = (o) => {
    if (o.userData.sectionCap || o.isPoints || o.isLine || o.isSprite) return false;
    if (!o.isMesh) return true;
    const m = o.material;
    if (o.userData.cap) return true;
    return m === ghost ? false : !(m.isShaderMaterial || m.visible === false || (m.transparent && m.opacity < 0.95 && !m.userData.shell) || o.userData.spark || m.isMeshBasicMaterial);
  };
  const renderLines = (cam, into, material, extra, second) => {
    const hid = [];
    scene.traverse((o) => {
      if (o.visible && (o === baseline?.root || !st.eng || (o.material && !drawing(o)) || (o.parent === scene && o !== st.eng.root && !o.isLight))) {
        hid.push(o);
        o.visible = false;
      }
    });
    const bg = scene.background;
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const keep = renderer.clippingPlanes;
    scene.background = null;
    scene.overrideMaterial = material;
    material.clippingPlanes = st.sectionCut?.() ?? null;
    if (second) second.clippingPlanes = material.clippingPlanes;
    renderer.clippingPlanes = extra ? [...planes, extra] : planes;
    renderer.setRenderTarget(into);
    renderer.setClearColor(material === normalMat ? 0x8080ff : 0x000000, 0);
    renderer.clear();
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, cam);
    if (second) {
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      scene.overrideMaterial = second;
      renderer.render(scene, cam);
      renderer.autoClear = ac;
    }
    renderer.shadowMap.autoUpdate = auto;
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = keep;
    scene.overrideMaterial = null;
    scene.background = bg;
    renderer.setClearColor(clear, alpha);
    for (const o of hid) o.visible = true;
  };
  const setInk = (t, cam, w, h, scale, mat = ink) => {
    const u = mat.uniforms;
    u.tN.value = t.texture;
    u.tD.value = t.depthTexture;
    u.uPx.value.set(1 / w, 1 / h);
    u.uNF.value.set(cam.near, cam.far);
    u.uOrtho.value = cam.isOrthographicCamera ? 1 : 0;
    u.uScale.value = scale;
  };
  const size = new THREE.Vector2();
  const lineRT = () => {
    renderer.getDrawingBufferSize(size);
    if (!rt || rt.width !== size.x || rt.height !== size.y) {
      rt?.dispose();
      rt = target(size.x, size.y, 4);
    }
    return rt;
  };
  const lineWidth = () => Math.max(0.75, renderer.getPixelRatio() * 0.6);
  /** the modes that are a drawing rather than a picture; true if it drew the frame */
  const draw = () => {
    if (!['wireframe', 'blueprint', 'mesh'].includes(S.mode)) return false;
    lineRT();
    if (S.mode === 'mesh') renderLines(camera, rt, facing, null, triMat);
    else renderLines(camera, rt, S.mode === 'wireframe' ? wireMat : normalMat);
    setInk(rt, camera, size.x, size.y, st.fit.radius);
    ink.uniforms.uMode.value = S.mode === 'blueprint' ? 0 : 1;
    ink.uniforms.uGrid.value = S.mode === 'mesh' ? 0 : 1;
    ink.uniforms.uW.value = lineWidth();
    quad.render(renderer);
    return true;
  };
  /** laid over the finished frame: feature edges, and the outline of the selection */
  const after = () => {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    if (S.mode === 'edges') {
      renderLines(camera, lineRT(), normalMat);
      setInk(rt, camera, size.x, size.y, st.fit.radius, over);
      over.uniforms.uW.value = lineWidth();
      overQuad.render(renderer);
    }
    if (selected && !tools.noOutline) {
      renderer.getDrawingBufferSize(size);
      if (!rimRT || rimRT.width !== size.x || rimRT.height !== size.y) {
        rimRT?.dispose();
        rimRT = new THREE.WebGLRenderTarget(size.x, size.y, {samples: 4, depthBuffer: false});
      }
      const on = [];
      selected.traverse((o) => {
        if (o.isMesh && o.layers.mask && !o.material.isShaderMaterial && !o.userData.sectionCap) {
          on.push([o, o.layers.mask]);
          o.layers.enable(9);
        }
      });
      const [mask, bg, sh] = [camera.layers.mask, scene.background, renderer.shadowMap.autoUpdate];
      const [cc, ca] = [renderer.getClearColor(new THREE.Color()), renderer.getClearAlpha()];
      camera.layers.set(9);
      scene.background = null;
      flat.clippingPlanes = st.sectionCut?.() ?? null;
      scene.overrideMaterial = flat;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(rimRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(cc, ca);
      renderer.shadowMap.autoUpdate = sh;
      scene.overrideMaterial = null;
      scene.background = bg;
      camera.layers.mask = mask;
      for (const [o, m] of on) o.layers.mask = m;
      rimMat.uniforms.t.value = rimRT.texture;
      rimMat.uniforms.uPx.value.set(renderer.getPixelRatio() / size.x, renderer.getPixelRatio() / size.y);
      rimQuad.render(renderer);
    }
    renderer.autoClear = auto;
  };

  // ---------------------------------------------------------------- the cross-section inset
  const secCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  let secFrame = 0;
  let secKey = '';
  /** rect: [left, top, width, height] in CSS pixels; r: half-height of the view in metres; centre: [x, y] */
  const drawSection = (rect, z, r, centre = [0, 0]) => {
    if (!rect || z == null) return;
    const pr = renderer.getPixelRatio();
    const [l, t, w, h] = rect;
    const W = Math.max(8, Math.round(w * pr));
    const H = Math.max(8, Math.round(h * pr));
    if (!insetRT || insetRT.width !== W || insetRT.height !== H) {
      insetRT?.dispose();
      insetRT = target(W, H, 4);
      secKey = '';
    }
    const key = `${z.toFixed(4)}|${r.toFixed(4)}`;
    if (key !== secKey || secFrame++ % 6 === 0) {
      secKey = key;
      const a = w / h;
      Object.assign(secCam, {left: -r * a, right: r * a, top: r, bottom: -r, far: 20 * st.fit.radius});
      secCam.position.set(centre[0], centre[1], z + 8 * st.fit.radius);
      secCam.lookAt(centre[0], centre[1], z);
      secCam.layers.enable(2);
      secCam.updateProjectionMatrix();
      secCam.updateMatrixWorld();
      renderLines(secCam, insetRT, normalMat, new THREE.Plane(new V3(0, 0, -1), z));
    }
    setInk(insetRT, secCam, W, H, st.fit.radius);
    ink.uniforms.uMode.value = 0;
    ink.uniforms.uGrid.value = 0;
    ink.uniforms.uW.value = Math.max(0.75, pr * 0.6);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    const y = st.size.h - t - h;
    renderer.setViewport(l, y, w, h);
    renderer.setScissor(l, y, w, h);
    renderer.setScissorTest(true);
    quad.render(renderer);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, st.size.w, st.size.h);
    renderer.autoClear = auto;
  };

  // ---------------------------------------------------------------- hooks the stage calls
  /** after the camera is placed: d is its distance from the point it looks at */
  const before = (d) => {
    st.gtao.enabled = st.aoWanted !== false && !S.ortho && !(selected && S.context === 'ghost') && !['wireframe', 'blueprint', 'mesh', 'xray'].includes(S.mode);
    camera.isOrthographicCamera = S.ortho;
    camera.isPerspectiveCamera = !S.ortho;
    if (S.ortho) {
      // the same framing the perspective view has at its target, with parallel rays
      const h = d * Math.tan((camera.fov * Math.PI) / 360);
      const w = h * camera.aspect;
      const v = camera.view;
      const ox = v?.enabled ? (v.offsetX / v.fullWidth) * 2 * w : 0;
      const oy = v?.enabled ? (v.offsetY / v.fullHeight) * 2 * h : 0;
      camera.projectionMatrix.makeOrthographic(-w + ox, w + ox, h - oy, -h - oy, camera.near, camera.far);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  };
  const setEngine0 = st.setEngine;
  st.setEngine = (E) => {
    strip();
    dropCaps();
    selected = null;
    const e = setEngine0(E);
    if (e.setThermal) {
      const thermal = e.setThermal;
      e.setThermal = (on) => redress(() => thermal(on));
    }
    box.setFromCenterAndSize(st.fit.center, new V3());
    for (const [id, g] of Object.entries(e.layers)) if (!/flow|plume|shock|charge|stand/.test(id)) box.expandByObject(g);
    syncPlanes();
    applyMode();
    return e;
  };
  // Raycaster tells the two projections apart by these flags, so the pick has to run with the camera as drawn
  const clipped = (p) => planes.some((q) => q.distanceToPoint(p) < 0);

  /** the design-point engine as a pale outline (solved by the same solver), or null to take it away */
  const setBaseline = (engine) => {
    if (baseline) {
      scene.remove(baseline.root);
      baseline.root.traverse((o) => o.geometry?.dispose());
    }
    baseline = engine;
    if (!engine) return;
    const m = ghostMaterial(accent, 0.42, true);
    for (const [id, g] of Object.entries(engine.layers)) if (!/casing|nacelle|combustor|injector/.test(id)) g.visible = false;
    engine.root.traverse((o) => {
      if (!o.material) return;
      const solid = o.isMesh && !o.material.isShaderMaterial && !o.material.isMeshBasicMaterial && !(o.material.transparent && o.material.opacity < 0.3);
      o.material = solid ? m : gone;
      o.castShadow = o.receiveShadow = false;
      o.renderOrder = 5;
      o.raycast = () => {};
    });
    scene.add(engine.root);
  };

  const tools = {state: S, before, draw, after, drawSection, clipped, setPlane, setBaseline, box, show, noOutline: false,
    get legend() {
      return legend;
    },
    get planes() {
      return planes;
    },
    get hasBaseline() {
      return !!baseline;
    },
    setOrtho: (on) => (S.ortho = on),
    setMode: (m) => {
      strip();
      S.mode = m;
      redress();
      st.markShadows?.();
    },
    setContext: (c) => {
      S.context = c;
      redress();
    }};
  st.tools = tools;
  return tools;
}
