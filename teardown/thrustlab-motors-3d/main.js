// ThrustLab 3D motors: the solid, hybrid and electric presets, each solved by its ThrustLab route and posed from the
// solved burn. A solid grain burns back along the solver's web, a hybrid port opens along the solver's port
// diameter, and the plume follows the solved thrust. Time runs through the burn; the scrubber holds any instant.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {BokehPass} from 'three/addons/postprocessing/BokehPass.js';
import {initPhoto} from '../shared/photo.js';
import {ENVIRONMENTS, backdrop} from '../shared/environments.js';
import {ACCENT, buildElectric, buildHybrid, buildSolid, interp, materials} from './motors.js';

const KEYS = {
  solid: ['propellant', 'segments', 'throat_diameter_m', 'area_ratio', 'divergence', 'half_angle_deg', 'altitude_m'],
  hybrid: ['propellants', 'ox_mass_flow_kg_s', 'ox_mass_kg', 'port_diameter_m', 'grain_outer_diameter_m', 'grain_length_m', 'ports', 'throat_diameter_m', 'area_ratio', 'altitude_m'],
  electric: ['kind', 'propellant', 'voltage_V', 'current_A'],
};
const pick = (o, ks) => Object.fromEntries(ks.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));
const el = (tag, cls, html) => Object.assign(document.createElement(tag), cls ? {className: cls} : {}, html ? {innerHTML: html} : {});
const fmt = (v, d = 3) => (Math.abs(v) >= 1e4 ? v.toExponential(2) : Number(v.toPrecision(d)).toString());
const kN = (N) => (N >= 1e6 ? `${fmt(N / 1e6)} MN` : N >= 1e3 ? `${fmt(N / 1e3)} kN` : N >= 1 ? `${fmt(N)} N` : `${fmt(N * 1e3)} mN`);
const MPa = (p) => `${fmt(p / 1e6)} MPa`;
const mm = (m) => (m >= 1 ? `${fmt(m)} m` : `${fmt(m * 1000)} mm`);

const app = document.getElementById('app');
const canvas = el('canvas');
canvas.id = 'gl';
canvas.setAttribute('role', 'img');
canvas.setAttribute('aria-label', 'Interactive 3D motor cutaway. Drag to orbit, scroll to zoom.');
app.appendChild(canvas);

// ---------------------------------------------------------------- stage
const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(12 / 52)), 16 / 9, 0.01, 100);   // 52 mm equivalent, photo mode's default
const E = ENVIRONMENTS.studio;
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(E.build(), 0.02).texture;
scene.environmentIntensity = 0.95;
scene.background = backdrop(E.bg);
const sun = new THREE.DirectionalLight(E.sun.color, E.sun.intensity);
sun.position.set(-1.2, 3.2, 1.6);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.5, far: 8});
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 10;
sun.shadow.bias = -0.0004;
scene.add(sun, new THREE.HemisphereLight('#dfe6ee', '#15171b', E.hemi));
const rim = new THREE.DirectionalLight(E.rim.color, E.rim.intensity);
rim.position.set(2.5, 1.2, -2.5);
scene.add(rim);
const shade = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -4}));
shade.rotation.x = -Math.PI / 2;
shade.receiveShadow = true;
const grid = new THREE.GridHelper(20, 200, '#2a2e35', '#1b1e23');
grid.material.transparent = true;
grid.material.opacity = 0.55;
scene.add(shade, grid);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.55, 0.5, 0.95);
composer.addPass(bloom);
// depth of field for photo mode only, focused on the orbit target
const bokeh = new BokehPass(scene, camera, {focus: 1, aperture: 0.002, maxblur: 0.012});
bokeh.enabled = false;
composer.addPass(bokeh);
composer.addPass(new OutputPass());
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 0.4;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.49;
const mats = materials();

// ---------------------------------------------------------------- overlay
const ui = el('div', 'ui');
app.appendChild(ui);
ui.innerHTML = `
  <div class="labels" id="labels" aria-hidden="true"></div>
  <header class="bar">
    <a class="brand" href="/" aria-label="DAS LABS home">
      <img class="brand-mark" src="/lab/assets/das_labs_logo_dark.png?v=20260529-2" alt="DAS LABS" onerror="this.outerHTML='<b class=&quot;brand-txt&quot;>DAS LABS</b>'">
      <span class="brand-dot"></span>
      <img class="brand-product" src="/lab/assets/thrustlab_wordmark.png?v=20261202h" alt="ThrustLab" onerror="this.outerHTML='<span class=&quot;brand-txt2&quot;>ThrustLab</span>'">
      <span class="pill">3D</span>
    </a>
    <div class="pl-title"><b id="t-name">Motor</b><span id="t-sub"></span></div>
    <div class="tools">
      <div class="seg" role="group" aria-label="View">
        <button id="b-cut" aria-pressed="true">Cutaway</button>
        <button id="b-explode" aria-pressed="false" title="Pull the parts apart">Explode</button>
        <button id="b-labels" aria-pressed="false">Labels</button>
        <button id="b-photo" title="Photo mode: camera presets, focal length, depth of field, high-resolution stills">Photo</button>
      </div>
      <a class="ghost" href="/thrust/3d/">Liquid engines</a>
      <a class="ghost" href="/thrust/">Console</a>
    </div>
  </header>
  <nav class="pl-side panel" id="side" aria-label="Motors"><div id="list"></div><dl class="facts" id="facts"></dl></nav>
  <section class="rightcol"><div class="panel cyl" aria-live="polite">
    <div class="lbl" id="r-lbl">At this instant</div>
    <div class="stroke"><b id="r-t">0.00 s</b><span class="mono" id="r-state"></span></div>
    <div class="grid mono" id="r-grid"></div>
    <canvas class="chart" id="chart" aria-label="Solved curve with the current instant marked"></canvas>
    <p class="note" id="r-note"></p>
  </div>
  <section class="panel part" id="pcard" hidden aria-live="polite" aria-label="Part">
    <div class="phead"><div><div class="lbl">Part</div><b id="pc-name"></b></div><button class="x" id="pc-x" aria-label="Close the part card">&times;</button></div>
    <div class="pbody"><p id="pc-text"></p><dl id="pc-rows"></dl></div>
  </section></section>
  <div class="bottom panel" id="bottom">
    <div class="play"><button id="b-play" aria-label="Pause">Pause</button></div>
    <label class="speed scrub"><span class="lbl">Burn time</span><input type="range" id="scrub" min="0" max="1000" value="0" aria-label="Time through the burn"></label>
  </div>
  <div class="mobtabs"><button id="m-list" aria-expanded="false" aria-controls="side">Motors</button></div>
  <div class="msg panel" id="msg" hidden></div>`;
const $ = (id) => document.getElementById(id);
window.MOTORS = {state: null, scene, camera, controls};

// ---------------------------------------------------------------- motors
const state = {kind: null, preset: null, res: null, model: null, t: 0, playing: true, cut: true, labels: false, explode: false, ex: 0, part: null, pt: null};
window.MOTORS.state = state;
let presets = {solid: [], hybrid: [], electric: []};

async function loadPresets() {
  const get = (k) => fetch(`/thrust/${k}/presets`).then((r) => (r.ok ? r.json() : []));
  const [solid, hybrid, electric] = await Promise.all([get('solid'), get('hybrid'), get('electric')]);
  presets = {solid, hybrid, electric};
  const list = $('list');
  for (const [kind, title] of [['solid', 'Solid motors'], ['hybrid', 'Hybrid motors'], ['electric', 'Electric thrusters']]) {
    list.appendChild(el('div', 'lbl grp', title));
    for (const p of presets[kind]) {
      const b = el('button', 'eng', `<b>${p.name}</b><small>${p.vehicle ?? ''}</small>`);
      b.dataset.id = `${kind}:${p.id}`;
      b.onclick = () => {
        $('side').classList.remove('open');
        $('m-list').setAttribute('aria-expanded', 'false');
        select(kind, p);
      };
      list.appendChild(b);
    }
  }
}

function showMsg(text) {
  $('msg').hidden = !text;
  $('msg').textContent = text ?? '';
}

async function select(kind, p) {
  history.replaceState(null, '', `#m=${kind}:${p.id}`);
  document.querySelectorAll('.eng').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === `${kind}:${p.id}`)));
  showMsg(null);
  let res;
  try {
    const r = await fetch(`/thrust/${kind}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(pick(p, KEYS[kind]))});
    res = await r.json();
    if (!r.ok) throw new Error(typeof res.detail === 'string' ? res.detail : `The ${kind} solver refused this motor (${r.status}).`);
  } catch (e) {
    showMsg(`Could not solve ${p.name}: ${e.message}`);
    return;
  }
  Object.assign(state, {kind, preset: p, res, t: 0});
  rebuild();
  facts();
}

function rebuild() {
  const {kind, preset: p, res} = state;
  if (state.model) {
    scene.remove(state.holder);
    state.model.root.traverse((o) => o.geometry?.dispose());
  }
  const m = kind === 'solid' ? buildSolid(p, res, mats, state.cut) : kind === 'hybrid' ? buildHybrid(p, res, mats, state.cut) : buildElectric(p, res, mats, state.cut);
  if (kind === 'electric') m.root.rotation.y = Math.PI;              // fire toward the nozzle side like the others
  m.root.traverse((o) => {
    if (o.isMesh && !o.material.isShaderMaterial) o.castShadow = o.receiveShadow = true;
  });
  // scale the motor to a common display length, lay it on its axis just above the floor, nozzle to the right
  // frame the hardware, not the plume (Box3.setFromObject counts hidden meshes, so add the solids one by one)
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  m.root.traverse((o) => o.isMesh && !o.material.isShaderMaterial && box.expandByObject(o));
  const size = box.getSize(new THREE.Vector3());
  const s = 1.6 / Math.max(size.z, size.x * 2.2, 1e-6);
  const holder = new THREE.Group();
  holder.add(m.root);
  holder.scale.setScalar(s);
  holder.rotation.y = -Math.PI / 2;
  const c = box.getCenter(new THREE.Vector3());
  m.root.position.set(-c.x, -c.y, -c.z);
  holder.position.y = (size.y / 2) * s + 0.001;                    // the stand's feet on the floor
  scene.add(holder);
  Object.assign(state, {model: m, holder, scale: s, extent: Math.max(size.z, size.x) * s, height: size.y * s});
  const keep = state.part;
  selectPart(null);
  m.explode(state.ex);
  holder.scale.setScalar(s / (1 + 0.3 * state.ex));
  if (keep && state.lastKind === kind && state.lastId === p.id) selectPart(keep);
  Object.assign(state, {lastKind: kind, lastId: p.id});
  controls.target.set(0, holder.position.y, 0);
  frame();
  $('t-name').textContent = p.name;
  $('t-sub').textContent = kind === 'electric' ? `${p.kind === 'hall' ? 'Hall' : 'Gridded ion'} thruster, ${p.vehicle}` : p.vehicle ?? '';
  $('bottom').hidden = kind === 'electric';
  drawLabels();
}

function frameDistance(free, hfov, vfov) {
  free ??= document.body.classList.contains('photo') ? 0.8 : Math.max(0.45, (innerWidth - (innerWidth > 980 ? 640 : 40)) / innerWidth);
  vfov ??= THREE.MathUtils.degToRad(camera.fov);
  hfov ??= 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  return Math.max(0.9, (state.extent * 1.25) / free / (2 * Math.tan(hfov / 2)), (state.height * 2.4) / (2 * Math.tan(vfov / 2)));
}

// back the camera off until the motor fills the gap between the side panels
function frame() {
  const free = Math.max(0.45, (innerWidth - (innerWidth > 980 ? 640 : 40)) / innerWidth);
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  // width between the panels, and height between the top bar and the bottom panel
  const d = frameDistance(free, hfov, vfov);
  const dir = new THREE.Vector3(-0.22, 0.32, 1).normalize();
  // chemical motors: aim a little downstream so the nozzle and the start of the plume sit in the open
  if (state.kind !== 'electric') controls.target.x = state.extent * 0.12;
  camera.position.copy(controls.target).addScaledVector(dir, d);
  controls.maxDistance = d * 2.5;
}

function facts() {
  const {kind, res, preset: p} = state;
  const rows = kind === 'solid'
    ? [['Burn time', `${fmt(res.burn_time_s)} s`], ['Total impulse', `${fmt(res.total_impulse_Ns)} N s (${res.impulse_class})`], ['Peak thrust', kN(res.peak_thrust_N)],
      ['Peak pressure', MPa(res.peak_pressure_Pa)], ['Isp (sea level)', `${fmt(res.isp_s)} s`], ['Propellant', `${fmt(res.propellant_mass_kg)} kg ${res.propellant}`]]
    : kind === 'hybrid'
      ? [['Burn time', `${fmt(res.burn_time_s)} s`], ['Total impulse', `${fmt(res.total_impulse_Ns)} N s`], ['Average thrust', kN(res.average_thrust_N)],
        ['Peak pressure', MPa(res.peak_pressure_Pa)], ['Isp', `${fmt(res.isp_s)} s`], ['O/F, start to end', `${fmt(res.initial_mixture_ratio)} to ${fmt(res.final_mixture_ratio)}`]]
      : [['Thrust', kN(res.thrust_N)], ['Isp', `${fmt(res.isp_s)} s`], ['Input power', `${fmt(res.power_W)} W`], ['Efficiency', `${fmt(res.efficiency * 100)} %`],
        ['Ion velocity', `${fmt(res.ion_velocity_m_s / 1000)} km/s`], ['Thrust per power', `${fmt(res.thrust_per_power_mN_kW)} mN/kW`]];
  const ms = res.model_status;
  const note = kind === 'electric'
    ? 'Drawn at schematic proportions: the solver models performance, not the thruster\'s dimensions. The plume brightness follows the solved power.'
    : 'Grain, throat and nozzle exit sized from the preset; the case wall, closures and nozzle convergence are schematic.' +
      (kind === 'hybrid' ? ' Tank volume from the oxidiser mass at 750 kg/m³.' : '') +
      ' The plume blooms or pinches into shock cells with the solved exit and outside pressures; its colour and smoke are illustrative. The test stand is drawn to suit, not a specific facility.';
  $('facts').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd class="mono">${b}</dd>`).join('') +
    `<p class="note">${ms ? `${ms.fidelity_label}. ${ms.valid ? '' : `Not valid: ${ms.invalid_reason}. `}${ms.validation}` : ''}</p><p class="note">${note}</p>`;
  if (kind === 'electric' && p.published) {
    const P = p.published;
    $('facts').innerHTML += `<p class="note">Published: ${kN(P.thrust_N)}, ${fmt(P.isp_s)} s, ${fmt(P.power_W)} W. ${p.note ?? ''} ${p.partly_fitted ?? ''}</p>`;
  }
}

// ---------------------------------------------------------------- readouts and chart
function readouts(pt) {
  const {kind, res} = state;
  let cells;
  if (kind === 'electric') {
    $('r-lbl').textContent = 'Operating point';
    $('r-t').textContent = `${fmt(state.preset.voltage_V)} V`;
    $('r-state').textContent = `${fmt(state.preset.current_A)} A`;
    cells = [['Thrust', kN(res.thrust_N)], ['Isp', `${fmt(res.isp_s)} s`], ['Power', `${fmt(res.power_W)} W`],
      ['Mass flow', `${fmt(res.mass_flow_kg_s * 1e6)} mg/s`], ['Beam current', `${fmt(res.beam_current_A)} A`], ['Efficiency', `${fmt(res.efficiency * 100)} %`]];
    $('r-note').textContent = 'Thrust against voltage at this current, from the same solver.';
  } else {
    const burning = state.t < res.burn_time_s;
    $('r-lbl').textContent = 'At this instant';
    $('r-t').textContent = `${state.t.toFixed(2)} s`;
    $('r-t').className = burning ? 'hot' : '';
    $('r-state').textContent = burning ? 'burning' : 'burnt out';
    cells = kind === 'solid'
      ? [['Thrust', kN(pt.thrust_N)], ['Chamber p', MPa(pt.chamber_pressure_Pa)], ['Web burned', mm(pt.web_m)],
        ['Burn rate', `${fmt(pt.burn_rate_m_s * 1000)} mm/s`], ['Kn', fmt(pt.kn)], ['Mass flow', `${fmt(pt.mass_flow_kg_s)} kg/s`]]
      : [['Thrust', kN(pt.thrust_N)], ['Chamber p', MPa(pt.chamber_pressure_Pa)], ['Port', mm(pt.port_diameter_m)],
        ['O/F', fmt(pt.mixture_ratio)], ['Regression', `${fmt(pt.regression_rate_m_s * 1000)} mm/s`], ['Ox flux', `${fmt(pt.ox_flux_kg_m2_s)} kg/m²s`]];
    $('r-note').textContent = kind === 'solid' ? 'The port shown is the solver\'s burned web at this instant.' : 'The port shown is the solver\'s port diameter at this instant.';
  }
  $('r-grid').innerHTML = cells.map(([a, b]) => `<div><span class="lbl">${a}</span><span class="v">${b}</span></div>`).join('');
}

function chart() {
  const c = $('chart');
  const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
  if (c.width !== w * dpr) [c.width, c.height] = [w * dpr, h * dpr];
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const {kind, res} = state;
  const pts = kind === 'electric' ? res.sweep.map((s) => [s.voltage_V, s.thrust_N]) : res.curve.map((s) => [s.time_s, s.thrust_N]);
  const x0 = pts[0][0], x1 = pts[pts.length - 1][0] * (kind === 'electric' ? 1 : 1.04);
  const y1 = Math.max(...pts.map((p) => p[1])) * 1.1 || 1;
  const X = (x) => 6 + ((x - x0) / (x1 - x0)) * (w - 12), Y = (y) => h - 16 - (y / y1) * (h - 26);
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  g.beginPath();
  g.moveTo(6, h - 16);
  g.lineTo(w - 6, h - 16);
  g.stroke();
  g.strokeStyle = ACCENT;
  g.lineWidth = 1.5;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
  g.stroke();
  const cx = kind === 'electric' ? state.preset.voltage_V : Math.min(state.t, x1);
  const cy = kind === 'electric' ? res.thrust_N : interp(res.curve, state.t).thrust_N;
  g.fillStyle = '#f4f4f5';
  g.beginPath();
  g.arc(X(cx), Y(cy), 3.5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(244,244,245,0.42)';
  g.font = '10px JetBrains Mono, monospace';
  g.fillText(kind === 'electric' ? `thrust vs voltage, ${Math.round(x0)}-${Math.round(pts[pts.length - 1][0])} V` : `thrust vs time, peak ${kN(y1 / 1.1)}`, 6, h - 3);
}

// ---------------------------------------------------------------- labels
function drawLabels() {
  const box = $('labels');
  box.innerHTML = '';
  if (!state.labels || !state.model) return;
  state.labelEls = state.model.labels.map((l) => {
    const d = el('span', 'tag', l.name);
    box.appendChild(d);
    return [d, l];
  });
}
function placeLabels() {
  if (!state.labels || !state.labelEls) return;
  const v = new THREE.Vector3();
  for (const [d, l] of state.labelEls) {
    const at = state.model.labelAt(l);
    d.hidden = !at;
    if (!at) continue;
    v.copy(at);
    state.model.root.localToWorld(v);
    v.project(camera);
    d.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
    d.hidden = v.z > 1;
  }
}

// ---------------------------------------------------------------- part inspector
// Click a part (a click, not the end of an orbit drag) to name it, tint it and open its card. The card's figures come
// from the preset and the solve; the live ones follow the burn.
const ray = new THREE.Raycaster();
const tint = new THREE.Color(ACCENT);
const shown = (o) => {
  for (let q = o; q; q = q.parent) if (!q.visible) return false;
  return true;
};
function selectPart(id) {
  if (state.tinted) for (const [m, mat] of state.tinted) m.material = mat;
  state.tinted = null;
  state.part = id;
  const card = $('pcard');
  document.querySelector('.rightcol').classList.toggle('has-part', !!id);
  if (!id || !state.model) {
    card.hidden = true;
    return;
  }
  state.tinted = [];
  state.model.root.traverse((o) => {
    if (o.isMesh && o.userData.part === id && !o.material.isShaderMaterial) {
      const c = o.material.clone();
      c.emissive = tint;
      c.emissiveIntensity = 0.1;
      state.tinted.push([o, o.material]);
      o.material = c;
    }
  });
  card.hidden = false;
  partCard(true);
}
function partCard(force = false) {
  if (!state.part || !state.model) return;
  const I = state.model.info(state.part, state.pt);
  if (!I) return selectPart(null);
  const html = I.rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  if (!force && html === state.cardHtml) return;
  state.cardHtml = html;
  $('pc-name').textContent = I.name;
  $('pc-text').textContent = I.text;
  $('pc-rows').innerHTML = html;
}
let down = null;
canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || !state.model) return;
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObject(state.model.root, true).find((h) => h.object.userData.part && shown(h.object));
  selectPart(hit ? (hit.object.userData.part === state.part ? null : hit.object.userData.part) : null);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.buttons || !state.model) return;
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObject(state.model.root, true).find((h) => h.object.userData.part && shown(h.object));
  canvas.style.cursor = hit ? 'pointer' : '';
});
$('pc-x').onclick = () => selectPart(null);
addEventListener('keydown', (e) => e.key === 'Escape' && selectPart(null));

// ---------------------------------------------------------------- controls
const toggle = (b, key, after) => (b.onclick = () => {
  state[key] = !state[key];
  b.setAttribute('aria-pressed', String(state[key]));
  after();
});
toggle($('b-cut'), 'cut', () => state.model && rebuild());
toggle($('b-labels'), 'labels', drawLabels);
toggle($('b-explode'), 'explode', () => {});
$('m-list').onclick = () => {
  const open = $('side').classList.toggle('open');
  $('m-list').setAttribute('aria-expanded', String(open));
};
$('b-play').onclick = () => {
  state.playing = !state.playing;
  $('b-play').textContent = state.playing ? 'Pause' : 'Play';
  $('b-play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
};
$('scrub').oninput = (e) => {
  state.playing = false;
  $('b-play').textContent = 'Play';
  state.t = (e.target.value / 1000) * cycleLength();
};
const cycleLength = () => (state.res?.burn_time_s ?? 1) * 1.15;

function resize(reframe = true) {
  const pr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (state.model && reframe) frame();
}
addEventListener('resize', () => resize());
resize();

// a whole burn plays in about 12 s of wall time whatever its real length; the clock shows solver time
let last = performance.now(), wall = 0, frameNo = 0;
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  wall += dt;
  if (state.model) {
    if (state.kind !== 'electric' && state.playing) {
      state.t += (dt * cycleLength()) / 12;
      if (state.t > cycleLength()) state.t = 0;
      $('scrub').value = String(Math.round((state.t / cycleLength()) * 1000));
    }
    const target = state.explode ? 1 : 0;
    if (state.ex !== target) {
      state.ex = target > state.ex ? Math.min(1, state.ex + dt / 0.9) : Math.max(0, state.ex - dt / 0.6);
      state.model.explode(state.ex);
      // shrink a little while open so the spread-out parts still fit between the panels
      const k = state.ex < 0.5 ? 4 * state.ex ** 3 : 1 - (-2 * state.ex + 2) ** 3 / 2;
      state.holder.scale.setScalar(state.scale / (1 + 0.3 * k));
    }
    const pt = state.model.pose(state.t, wall);
    state.pt = pt;
    if (state.part && (frameNo++ & 7) === 0) partCard();
    readouts(pt);
    chart();
    placeLabels();
  }
  controls.update();
  if (!stage.hold) {
    if (bokeh.enabled) bokeh.uniforms.focus.value = camera.position.distanceTo(controls.target);
    composer.render();
  }
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- photo mode
// The shared photo panel (teardown/shared/photo.js) drives a small stage adapter: focal length as a 35 mm-equivalent
// field of view, exposure, environment rotation, depth of field, and a background that can be swapped to plain
// black or white so the panel can pull a transparent still by difference matting.
const bg = scene.background;
const stage = {
  renderer, hold: false,
  get fit() {
    return {center: controls.target.clone()};
  },
  setFocal(mm) {
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));     // 24 mm frame height
    camera.updateProjectionMatrix();
  },
  setExposure: (e) => (renderer.toneMappingExposure = e),
  setEnvRotation: (a) => scene.environmentRotation.set(0, a, 0),
  setDOF(on, ap = 0.3) {
    bokeh.enabled = on;
    bokeh.uniforms.aperture.value = 0.0004 + 0.006 * ap * ap;
  },
  resize(w, h) {
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(1);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  },
  setTransparent(on, white = false) {
    scene.background = on ? new THREE.Color(white ? '#ffffff' : '#000000') : bg;
    shade.visible = grid.visible = !on;
    // bloom spreads light over the background, which difference matting reads as a solid halo
    bloom.enabled = !on;
  },
};
// camera presets: azimuth from the nozzle side round to the forward end, elevation, and distance as a share of the
// framing distance (k = 0.62 is the default view)
const camTo = {};
let camBusy = false;
const applyPreset = () => {
  camBusy = false;
  const T = camTo.target ?? controls.target;
  controls.target.copy(T);
  const d = (frameDistance() * camTo.k) / 0.62;
  camera.position.set(T.x + d * Math.cos(camTo.el) * Math.cos(camTo.az), T.y + d * Math.sin(camTo.el), T.z + d * Math.cos(camTo.el) * Math.sin(camTo.az));
  controls.update();
};
const camProxy = new Proxy(camTo, {set(o, k, v) {
  o[k] = v;
  if (!camBusy) {
    camBusy = true;
    queueMicrotask(applyPreset);
  }
  return true;
}});
const photo = initPhoto({st: stage, cam: {}, camTo: camProxy, app, name: () => `${state.kind}-${state.preset?.id ?? 'motor'}`,
  takeOver: () => {
    state.playing = false;
    $('b-play').textContent = 'Play';
  },
  presets: () => [{name: 'Hero 3/4', az: 1.35, el: 0.3, k: 0.62}, {name: 'Side', az: Math.PI / 2, el: 0.04, k: 0.62},
    {name: 'Nozzle end', az: 0.35, el: 0.15, k: 0.5}, {name: 'Forward end', az: Math.PI - 0.45, el: 0.2, k: 0.55}, {name: 'Top down', az: Math.PI / 2, el: 1.3, k: 0.7},
    {name: 'Close on the nozzle', az: 0.9, el: 0.2, k: 0.16, target: () => nozzleWorld()}],
  renderFrame: (jx, jy) => {
    const w = renderer.domElement.width, h = renderer.domElement.height;
    camera.setViewOffset(w, h, jx, jy, w, h);
    if (bokeh.enabled) bokeh.uniforms.focus.value = camera.position.distanceTo(controls.target);
    composer.render();
    camera.clearViewOffset();
  },
  restore: () => resize(false)});
$('b-photo').onclick = () => (photo.active ? photo.leave() : photo.enter());
// leaving photo mode (button, close or Escape) puts back the framed view and the default exposure and lighting
new MutationObserver(() => {
  const on = document.body.classList.contains('photo');
  if (on === state.inPhoto) return;
  state.inPhoto = on;
  if (!on) {
    renderer.toneMappingExposure = 1.3;
    scene.environmentRotation.set(0, 0, 0);
    frame();
  }
}).observe(document.body, {attributes: true, attributeFilter: ['class']});
// the nozzle exit in world space (the electric thrusters: the exit plane), for the close-up preset
function nozzleWorld() {
  const b = new THREE.Box3();
  state.model.root.traverse((o) => o.isMesh && ['nozzle', 'channel', 'grids'].includes(o.userData.part) && shown(o) && b.expandByObject(o));
  return b.isEmpty() ? controls.target.clone() : b.getCenter(new THREE.Vector3());
}

loadPresets().then(() => {
  const want = /#m=(\w+):([\w-]+)/.exec(location.hash);
  const kind = want && presets[want[1]] ? want[1] : 'solid';
  const p = presets[kind].find((x) => x.id === want?.[2]) ?? presets[kind][0] ?? presets.solid[0];
  if (p) select(kind, p);
  else showMsg('The motor presets could not be loaded. Check the connection and reload.');
}).catch(() => showMsg('The motor presets could not be loaded. Check the connection and reload.'));
requestAnimationFrame(tick);
