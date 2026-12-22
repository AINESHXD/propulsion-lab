// Inspection tools shared by the jet, piston and rocket viewers. attachViewTools(st) adds to a stage:
//   projection   perspective or a true orthographic matrix
//   planes       up to three movable section planes (X, Y, Z), with the cut faces of closed solids hatched
//   mode         shaded, blueprint (ink lines from depth and normal discontinuities) or wireframe
//   context      what happens to everything but the selected part: solid, ghost or isolate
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

export function attachViewTools(st, {accent = '#7ba7eb'} = {}) {
  const {renderer, scene, camera} = st;
  const S = {ortho: false, mode: 'shaded', context: 'solid', planes: {x: null, y: null, z: null}, sectionZ: null};
  const planes = [];
  let selected = null;
  let baseline = null;

  // ---------------------------------------------------------------- everything but the selected part
  const ghost = ghostMaterial('#b9c6d8', 0.2);
  const gone = new THREE.MeshBasicMaterial({visible: false});
  let swapped = [];
  const restore = () => {
    for (const [o, m, c] of swapped) {
      o.material = m;
      o.castShadow = c;
    }
    swapped = [];
  };
  const applyContext = () => {
    restore();
    st.markShadows?.();
    if (!selected || S.context === 'solid' || !st.eng) return;
    const mine = new Set();
    selected.traverse((o) => mine.add(o));
    st.eng.root.traverse((o) => {
      if (mine.has(o) || !o.material || o.userData.sectionCap) return;
      const lit = o.isMesh && !o.material.isShaderMaterial && !o.material.isMeshBasicMaterial;
      swapped.push([o, o.material, o.castShadow]);
      o.material = S.context === 'ghost' && lit ? ghost : gone;
      o.castShadow = false;
    });
  };
  const highlight0 = st.highlight;
  st.highlight = (obj) => {
    restore();
    highlight0(obj);
    selected = obj;
    applyContext();
  };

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
      o.add(c);
      caps.push(c);
    }
  };
  const box = new THREE.Box3();
  const syncPlanes = () => {
    planes.length = 0;
    for (const [k, p] of Object.entries(S.planes)) {
      if (!p) continue;
      const lo = box.min[k];
      const hi = box.max[k];
      const at = lo + (hi - lo) * p.t;
      const n = AXES[k].clone().multiplyScalar(p.flip ? 1 : -1);
      p.at = at;
      planes.push(new THREE.Plane(n, p.flip ? -at : at));
    }
    renderer.clippingPlanes = planes;
    planes.length ? addCaps() : dropCaps();
    st.markShadows?.();
  };
  const setPlane = (axis, opt) => {
    S.planes[axis] = opt ? {t: 0.5, flip: false, ...(S.planes[axis] ?? {}), ...opt} : null;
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
      uScale: {value: 1}, uMode: {value: 0}, uW: {value: 1}, uInk: {value: display('#cbd8ea')}, uBg: {value: display('#0f1722')}, uGrid: {value: 1}},
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tN, tD; uniform vec2 uPx, uNF; uniform float uOrtho, uScale, uMode, uW, uGrid; uniform vec3 uInk, uBg; varying vec2 vUv;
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
        vec3 fill = mix(bg, uInk, hit * (0.035 + 0.085 * max(n.z, 0.0)));
        gl_FragColor = vec4(mix(fill, uInk, line * 0.92), 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new FullScreenQuad(ink);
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
  const renderLines = (cam, into, material, extra) => {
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
    renderer.clippingPlanes = extra ? [...planes, extra] : planes;
    renderer.setRenderTarget(into);
    renderer.setClearColor(material === normalMat ? 0x8080ff : 0x000000, 0);
    renderer.clear();
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, cam);
    renderer.shadowMap.autoUpdate = auto;
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = keep;
    scene.overrideMaterial = null;
    scene.background = bg;
    renderer.setClearColor(clear, alpha);
    for (const o of hid) o.visible = true;
  };
  const setInk = (t, cam, w, h, scale) => {
    const u = ink.uniforms;
    u.tN.value = t.texture;
    u.tD.value = t.depthTexture;
    u.uPx.value.set(1 / w, 1 / h);
    u.uNF.value.set(cam.near, cam.far);
    u.uOrtho.value = cam.isOrthographicCamera ? 1 : 0;
    u.uScale.value = scale;
  };
  const size = new THREE.Vector2();
  const draw = () => {
    if (S.mode === 'shaded') return false;
    renderer.getDrawingBufferSize(size);
    if (!rt || rt.width !== size.x || rt.height !== size.y) {
      rt?.dispose();
      rt = target(size.x, size.y, 4);
    }
    const wire = S.mode === 'wireframe';
    renderLines(camera, rt, wire ? wireMat : normalMat);
    setInk(rt, camera, size.x, size.y, st.fit.radius);
    ink.uniforms.uMode.value = wire ? 1 : 0;
    ink.uniforms.uGrid.value = 1;
    ink.uniforms.uW.value = Math.max(0.75, renderer.getPixelRatio() * 0.6);
    quad.render(renderer);
    return true;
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
    st.gtao.enabled = st.aoWanted !== false && !S.ortho && !(selected && S.context === 'ghost') && S.mode === 'shaded';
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
    restore();
    dropCaps();
    selected = null;
    const e = setEngine0(E);
    box.setFromCenterAndSize(st.fit.center, new V3());
    for (const [id, g] of Object.entries(e.layers)) if (!/flow|plume|shock|charge|stand/.test(id)) box.expandByObject(g);
    syncPlanes();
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

  const tools = {state: S, before, draw, drawSection, clipped, setPlane, setBaseline, box,
    get hasBaseline() {
      return !!baseline;
    },
    setOrtho: (on) => (S.ortho = on),
    setMode: (m) => {
      S.mode = m;
      st.markShadows?.();
    },
    setContext: (c) => {
      S.context = c;
      applyContext();
    }};
  st.tools = tools;
  return tools;
}
