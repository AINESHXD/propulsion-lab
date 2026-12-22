// ThrustLab 3D motors: the solid, hybrid and electric presets, each solved by its ThrustLab route and posed from the
// solved burn. A solid grain burns back along the solver's web, a hybrid port opens along the solver's port
// diameter, and the plume follows the solved thrust. Time runs through the burn; the scrubber holds any instant.
// The stage, the pointer, the inspection tools and photo mode are the ones the liquid-engine viewer uses.
import {createStage} from '../thrustlab-3d/stage.js';
import {ENVIRONMENTS} from '../shared/environments.js';
import {initInspect} from '../shared/inspect.js';
import {initPhoto} from '../shared/photo.js';
import {initRig} from '../shared/rig.js';
import {LAYERS, buildMotor, layerOf} from './model.js';
import {ACCENT, interp} from './motors.js';
import {Vector3} from 'three';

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

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

const app = document.getElementById('app');
app.setAttribute('role', 'main');
const canvas = el('canvas');
canvas.id = 'gl';
canvas.setAttribute('role', 'img');
canvas.setAttribute('aria-label', 'Interactive 3D motor cutaway. Drag to orbit, scroll to zoom, click a part to inspect it.');
app.appendChild(canvas);
const st = createStage({canvas, build: buildMotor});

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
    <div class="pl-title"><b id="t-name" role="heading" aria-level="1">Motor</b><span id="t-sub"></span></div>
    <div class="tools">
      <div class="seg" role="group" aria-label="Camera view" id="g-view"></div>
      <div class="seg" role="group" aria-label="Cutaway" id="g-cut"></div>
      <div class="seg" role="group" aria-label="Overlays">
        <button id="b-explode" aria-pressed="false" title="Pull the parts apart">Explode</button>
        <button id="b-photo" title="Photo mode: presets, focal length, depth of field, high-resolution stills">Photo</button>
        <button id="b-labels" aria-pressed="false" title="Name the main parts">Labels</button>
      </div>
      <a class="ghost" href="/thrust/3d/">Liquid engines</a>
      <a class="ghost" href="/thrust/">Console</a>
    </div>
  </header>
  <nav class="pl-side panel" id="side" aria-label="Motors and parts">
    <div class="tabs" role="tablist">
      <button role="tab" id="tab-eng" aria-selected="true">Motors</button>
      <button role="tab" id="tab-lay" aria-selected="false">Assembly</button>
      <button role="tab" id="tab-view" aria-selected="false">View</button>
    </div>
    <div id="pane-eng"><div id="list"></div><dl class="facts" id="facts"></dl></div>
    <div id="pane-lay" hidden>
      <div class="lbl">Explode</div>
      <input type="range" id="explode" min="0" max="100" value="0" aria-label="Pull the parts apart">
      <div id="layers"></div>
      <div class="lbl envlbl">Lighting</div>
      <div class="quick" id="envs"></div>
      <label class="envrow"><span class="lbl">Rotate</span><input type="range" id="env-rot" min="0" max="360" value="0" aria-label="Rotate the environment"></label>
      <label class="envrow"><span class="lbl">Exposure</span><input type="range" id="env-exp" min="60" max="200" value="130" aria-label="Exposure"></label>
    </div>
  </nav>
  <section class="rightcol" id="right"><div class="panel cyl">
    <div class="lbl" id="r-lbl">At this instant</div>
    <div class="stroke"><b id="r-t">0.00 s</b><span class="mono" id="r-state"></span></div>
    <div class="grid mono" id="r-grid"></div>
    <canvas class="chart" id="chart" aria-label="Solved curve with the current instant marked"></canvas>
    <p class="note" id="r-note"></p>
  </div>
  <section class="panel part" id="pcard" hidden aria-live="polite" aria-label="Part"></section></section>
  <div class="bottom keep panel" id="bottom">
    <div class="play"><button id="b-play" aria-label="Pause">Pause</button></div>
    <label class="speed scrub"><span class="lbl">Burn time</span><input type="range" id="scrub" min="0" max="1000" value="0" aria-label="Time through the burn"><output class="mono" id="scrub-t">0 s</output></label>
  </div>
  <div class="mobtabs"><button id="m-eng" aria-expanded="false">Motors</button><button id="m-lay" aria-expanded="false">Assembly</button></div>
  <div class="msg panel" id="msg" role="status" hidden></div>`;
const $ = (id) => document.getElementById(id);
const [side, right, top] = [$('side'), $('right'), ui.querySelector('.bar')];
// ?embed=ws: inside the ThrustLab console, which has the inputs and the results
const ws = new URLSearchParams(location.search).get('embed') === 'ws';

// ---------------------------------------------------------------- picture quality
const TIERS = [
  {samples: 8, ao: true, shadow: 4096, pr: 3, glow: true, every: 1},
  {samples: 4, ao: true, shadow: 2048, pr: 2, glow: true, every: 4},
  {samples: 2, ao: false, shadow: 1024, pr: 1.5, glow: true, every: 12},
  {samples: 0, ao: false, shadow: 1024, pr: 1, glow: false, every: 0},
];
const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
let tier = coarse ? 2 : 1;
let auto = true;
const fit = () => st.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, TIERS[tier].pr));
const applyTier = () => {
  const {pr, every, ...q} = TIERS[tier];
  st.setQuality(q);
  st.setShadowEvery(every);
  st.setHaze(tier < 3);
  fit();
};
applyTier();
addEventListener('resize', fit);

// ---------------------------------------------------------------- state
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = {kind: null, preset: null, res: null, model: null, t: 0, playing: !calm, cut: 'Cutaway'};
const VIEWS = {'3/4': {az: 1.88, el: 0.3}, Side: {az: Math.PI / 2, el: 0.05}, Nozzle: {az: Math.PI - 0.3, el: 0.12}, Top: {az: 1.8, el: 1.25}};
const CUTS = ['Cutaway', 'Solid'];
const K0 = 0.62;
const cam = {...VIEWS['3/4'], k: K0, target: null};
const camTo = {...cam};
const shownLayers = Object.fromEntries(LAYERS.map((l) => [l.id, true]));
let view = '3/4';
let explode = 0;
let explodeTo = 0;
let selected = null;
let labelsOn = false;
let wall = 0;
let presets = {solid: [], hybrid: [], electric: []};
const press = (id, on) => $(id).setAttribute('aria-pressed', String(on));

function showMsg(text) {
  $('msg').hidden = !text;
  $('msg').textContent = text ?? '';
}

// ---------------------------------------------------------------- motors
async function loadPresets() {
  const get = async (k) => {
    const r = await fetch(`/thrust/${k}/presets`);
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  const [solid, hybrid, electric] = await Promise.all([get('solid'), get('hybrid'), get('electric')]);
  presets = {solid, hybrid, electric};
  const list = $('list');
  list.innerHTML = '';
  for (const [kind, title] of [['solid', 'Solid motors'], ['hybrid', 'Hybrid motors'], ['electric', 'Electric thrusters']]) {
    list.appendChild(el('div', 'lbl grp', title));
    for (const p of presets[kind]) {
      const b = el('button', 'eng', `<b>${p.name}</b><small>${p.vehicle ?? ''}</small>`);
      b.dataset.id = `${kind}:${p.id}`;
      b.onclick = () => {
        side.classList.remove('open');
        $('m-eng').setAttribute('aria-expanded', 'false');
        load(kind, p);
      };
      list.appendChild(b);
    }
  }
}

let seq = 0;
async function load(kind, p) {
  const mine = ++seq;
  const same = state.kind === kind && state.preset?.id === p.id;
  if (p.id !== 'console') history.replaceState(null, '', `${location.search}#m=${kind}:${p.id}`);
  document.querySelectorAll('.eng').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === `${kind}:${p.id}`)));
  if (!state.model) showMsg('Solving the motor');
  let res;
  try {
    const r = await fetch(`/thrust/${kind}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(pick(p, KEYS[kind]))});
    res = await r.json();
    if (!r.ok) throw new Error(typeof res.detail === 'string' ? res.detail : `The ${kind} solver refused this motor (${r.status}).`);
  } catch (e) {
    if (mine === seq) showMsg(`Could not solve ${p.name}: ${e.message}`);
    return;
  }
  if (mine !== seq) return;
  showMsg(null);
  Object.assign(state, {kind, preset: p, res, t: same ? Math.min(state.t, res.burn_time_s ?? 0) : 0});
  if (!same) {
    camTo.target = null;
    camTo.k = K0;
  }
  rebuild(same);
  facts();
}

function rebuild(keep = true) {
  if (keep && selected) inspect.leaving();
  select(null);
  state.model = {kind: state.kind, preset: state.preset, res: state.res, cut: state.cut.toLowerCase()};
  const eng = st.setEngine(state.model);
  for (const L of LAYERS) eng.setLayer(L.id, shownLayers[L.id]);
  eng.setExplode(explode);
  const {kind, preset: p} = state;
  $('t-name').textContent = p.name;
  $('t-sub').textContent = kind === 'electric' ? `${p.kind === 'hall' ? 'Hall' : 'Gridded ion'} thruster${p.vehicle ? `, ${p.vehicle}` : ''}` : p.vehicle ?? '';
  $('bottom').hidden = kind === 'electric';
  drawLabels();
  inspect.solved();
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
  g.fillStyle = 'rgba(244,244,245,0.6)';
  g.font = '10px JetBrains Mono, monospace';
  g.fillText(kind === 'electric' ? `thrust vs voltage, ${Math.round(x0)}-${Math.round(pts[pts.length - 1][0])} V` : `thrust vs time, peak ${kN(y1 / 1.1)}`, 6, h - 3);
}

// ---------------------------------------------------------------- labels
let labelEls = [];
function drawLabels() {
  const box = $('labels');
  box.innerHTML = '';
  labelEls = labelsOn && st.eng ? st.eng.labels.map((l) => [box.appendChild(el('span', 'tag', l.name)), l]) : [];
}
const v = new Vector3();
function placeLabels() {
  for (const [d, l] of labelEls) {
    const at = st.eng.labelAt(l);
    if (at) v.copy(at).project(st.camera);
    d.hidden = !at || Math.abs(v.z) > 1;
    if (!d.hidden) d.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
  }
}

// ---------------------------------------------------------------- part inspector
// The card's figures come from the preset and the solve; the live ones follow the burn.
const partInfo = (id) => {
  const I = st.eng?.partInfo(id) ?? {name: id, text: '', rows: []};
  return {...I, layer: layerOf(id)};
};
function select(hit) {
  selected = hit;
  st.highlight(hit?.obj ?? null);
  const card = $('pcard');
  card.hidden = !hit;
  right.classList.toggle('has-part', !!hit);
  if (hit) {
    const I = partInfo(hit.id);
    card.innerHTML = `<div class="phead"><div><div class="lbl">${esc(LAYERS.find((l) => l.id === I.layer).name)}</div><b>${esc(I.name)}</b></div><button class="x" id="p-close" aria-label="Close part details">&times;</button></div><div class="pbody"><p>${esc(I.text)}</p><dl>${I.rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl></div>`;
    $('p-close').onclick = () => select(null);
    inspect.card(card);
  }
  inspect.selected(hit);
}
// the live figures change in place; a card whose rows change (the motor burns out) is written again
function liveCard() {
  if (!selected) return;
  const dd = $('pcard').querySelectorAll('.pbody > dl > dd');
  const {rows} = partInfo(selected.id);
  if (dd.length !== rows.length) return select(selected);
  rows.forEach(([, b], i) => dd[i].textContent !== String(b) && (dd[i].textContent = b));
}

// ---------------------------------------------------------------- controls
const segs = (id, items, get, set) => {
  for (const it of items) {
    const b = el('button', null, it);
    b.onclick = () => {
      set(it);
      refreshSegs();
    };
    $(id).appendChild(b);
  }
  return () => {
    for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.textContent === get()));
  };
};
const setView = (name) => {
  view = name;
  Object.assign(camTo, VIEWS[name], {k: K0, target: null});
};
const setCut = (c) => {
  state.cut = c;
  if (state.model) rebuild();
};
const syncs = [segs('g-view', Object.keys(VIEWS), () => view, setView), segs('g-cut', CUTS, () => state.cut, setCut)];
const refreshSegs = () => syncs.forEach((f) => f());
refreshSegs();
const tab = (which) => {
  for (const k of ['eng', 'lay', 'view']) {
    $(`tab-${k}`).setAttribute('aria-selected', String(which === k));
    $(`pane-${k}`).hidden = which !== k;
  }
};
const setExplode = (x) => {
  explodeTo = x;
  $('explode').value = Math.round(x * 100);
  press('b-explode', x > 0.01);
};
$('b-explode').onclick = () => setExplode(explodeTo > 0.01 ? 0 : 1);
$('explode').oninput = (e) => setExplode(e.target.value / 100);
$('b-labels').onclick = () => {
  labelsOn = !labelsOn;
  press('b-labels', labelsOn);
  drawLabels();
};
const setPlay = (on) => {
  state.playing = on;
  $('b-play').textContent = on ? 'Pause' : 'Play';
  $('b-play').setAttribute('aria-label', on ? 'Pause' : 'Play');
};
$('b-play').onclick = () => setPlay(!state.playing);
$('scrub').oninput = (e) => {
  setPlay(false);
  state.t = (e.target.value / 1000) * cycleLength();
  showTime();
};
// the burn, and a little after it
const cycleLength = () => (state.res?.burn_time_s ?? 1) * 1.15;
const showTime = () => {
  $('scrub').value = String(Math.round((state.t / cycleLength()) * 1000));
  const said = `${state.t.toFixed(cycleLength() < 20 ? 2 : 1)} s`;
  $('scrub-t').textContent = state.t > (state.res?.burn_time_s ?? Infinity) ? 'Burnt out' : said;
  $('scrub').setAttribute('aria-valuetext', said);
};
for (const [id, E] of Object.entries(ENVIRONMENTS)) {
  const b = el('button', null, E.name);
  b.onclick = () => {
    st.setEnvironment(id);
    for (const x of $('envs').children) x.setAttribute('aria-pressed', String(x === b));
  };
  b.setAttribute('aria-pressed', String(id === 'studio'));
  $('envs').appendChild(b);
}
$('env-rot').oninput = (e) => st.setEnvRotation((e.target.value * Math.PI) / 180);
$('env-exp').oninput = (e) => st.setExposure(e.target.value / 100);
const setLayer = (id, on) => {
  shownLayers[id] = on;
  st.eng?.setLayer(id, on);
  st.markShadows();
};

// ---------------------------------------------------------------- framing and the inspection tools
const freeArea = () => {
  if (ws) return inspect.freeArea();
  const [W, H] = [innerWidth, innerHeight];
  const narrow = W <= 700;
  const r = (e) => e.getBoundingClientRect();
  const seen = (e) => !e.hidden && e.getClientRects().length > 0;
  const l = !narrow && seen(side) ? r(side).right : 0;
  const rt = narrow ? 0 : W - r(right).left;
  const tp = r(top).bottom;
  const b = narrow ? H - r(right).top : seen($('bottom')) ? H - r($('bottom')).top : 0;
  return {sx: (l - rt) / 2, sy: (tp - b) / 2, fill: Math.max(W / Math.max(120, W - l - rt), H / Math.max(120, H - tp - b)), l, rt, t: tp, b};
};
const drawFrame = (fa) => {
  // while it is open, frame the opened motor
  const xf = st.eng.explodeFit;
  const c = {...cam, ...fa};
  if (explode > 1e-3) {
    if (!cam.target) c.target = st.fit.center.clone().lerp(xf.center, explode);
    c.k = cam.k * (1 + (Math.max(1, xf.ratio) - 1) * explode);
  }
  st.frame(state.t, c, {wall});
};
const restudio = () => {
  st.setExposure($('env-exp').value / 100);
  fit();
};
const INPUT = /^(Shape|Outer diameter|Length|Star tip \/ valley radius|Core diameter|Ends|Throat diameter|Area ratio|Half-angle|Inner diameter|Grain length|Oxidiser loaded|Oxidiser flow|Ambient|Discharge voltage|Discharge current|Beam voltage)$/;
const noScale = () => (state.kind === 'electric' ? 'This thruster is drawn at schematic proportions, so there is no size to measure. Notes still work.' : '');
const inspect = initInspect({
  st, app, side, right, top, canvas, cam, camTo, K0, ws, lab: 'ThrustLab', takeOver: () => {}, select,
  faces: {front: 'Forward', back: 'Nozzle'},
  layers: LAYERS, layerOn: (id) => shownLayers[id], setLayer, info: partInfo,
  engine: () => ({id: `${state.kind}-${state.preset?.id}`, name: state.preset?.name ?? 'Motor', sub: state.preset?.vehicle ?? ''}), fidelity: () => state.res?.model_status?.fidelity_label,
  get geometry() {
    return state.kind === 'electric' ? 'illustrative. Drawn at schematic proportions; the solver models performance, not dimensions.' : 'representative. Grain, throat and nozzle exit as given; case, closures and stand drawn to suit.';
  },
  origin: (label) => (INPUT.test(label) ? 'Input' : /drawn/.test(label) ? 'Estimated' : 'Calculated'),
  unit: () => st.eng?.scale ?? 1, noScale, centre: () => ({x: 0, y: 0}),
  home: () => VIEWS['3/4'], viewName: (n) => {
    view = n;
    refreshSegs();
  },
  explode: () => explodeTo, setExplode, reExplode: () => {
    st.eng?.setExplode(explode);
    st.markShadows();
  },
  render: (jx, jy, k) => {
    const fa = freeArea();
    drawFrame({...fa, sx: fa.sx * k + jx, sy: fa.sy * k + jy});
  }, restore: fit,
  quality: {names: ['Ultra', 'High', 'Balanced', 'Low'], get: () => (auto ? 'auto' : tier), set: (q) => {
    auto = q === 'auto';
    tier = auto ? (coarse ? 2 : 1) : q;
    applyTier();
  }}, solved: () => !!state.model, selected: () => selected, exploded: () => explode > 0.04,
  commands: () => [...Object.entries(presets).flatMap(([kind, ps]) => ps.map((p) => ({group: 'Motor', name: p.name, run: () => load(kind, p)}))),
    ...Object.keys(VIEWS).map((n) => ({group: 'Camera', name: n, run: () => {
      setView(n);
      refreshSegs();
    }})), ...CUTS.map((c) => ({group: 'Cutaway', name: c, run: () => {
      setCut(c);
      refreshSegs();
    }})), {group: 'View', name: 'Explode', run: () => $('b-explode').click()}, {group: 'View', name: 'Labels', run: () => $('b-labels').click()}, {group: 'View', name: 'Photo mode', run: () => $('b-photo').click()}],
});
for (const k of ['eng', 'lay', 'view']) $(`tab-${k}`).onclick = () => tab(k);
for (const k of ['eng', 'lay']) $(`m-${k}`).onclick = () => {
  const open = !(side.classList.contains('open') && !$(`pane-${k}`).hidden);
  side.classList.toggle('open', open);
  tab(k);
  for (const j of ['eng', 'lay']) $(`m-${j}`).setAttribute('aria-expanded', String(open && j === k));
};
const rig = initRig({canvas, st, camTo, takeOver: () => {}, ready: () => !!state.model, inspect: () => inspect, dragged: () => {
  view = '';
  refreshSegs();
}});
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,select,textarea')) return;
  if (e.key === ' ' && state.kind !== 'electric') {
    e.preventDefault();
    if (!e.target.closest?.('button')) setPlay(!state.playing);
  } else if (e.key === 'Escape') select(null);
  else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && state.kind !== 'electric') {
    // one frame of the burn at a time
    setPlay(false);
    state.t = Math.min(cycleLength(), Math.max(0, state.t + (e.key === 'ArrowLeft' ? -1 : 1) * cycleLength() / 200));
  }
});
const nozzle = () => {
  const o = inspect.tree.parts.find((p) => ['nozzle', 'channel', 'grids'].includes(p.id))?.obj;
  return o ? st.focusOf(o).center : st.fit.center.clone();
};
const photo = initPhoto({st, cam, camTo, app, name: () => `${state.kind}-${state.preset?.id ?? 'motor'}`, takeOver: () => setPlay(false),
  presets: () => [{name: 'Hero 3/4', az: 1.9, el: 0.3, k: K0}, {name: 'Side', az: Math.PI / 2, el: 0.04, k: K0}, {name: 'Nozzle end', az: Math.PI - 0.4, el: 0.15, k: 0.5},
    {name: 'Forward end', az: 0.45, el: 0.2, k: 0.55}, {name: 'Top down', az: 1.8, el: 1.3, k: 0.7}, {name: 'Close on the nozzle', az: 2.2, el: 0.2, k: 0.2, target: nozzle}],
  renderFrame: (jx, jy) => st.frame(state.t, {...cam, sx: jx, sy: jy, fill: 1}, {wall}), restore: restudio});
$('b-photo').onclick = () => (photo.active ? photo.leave() : photo.enter());

// ---------------------------------------------------------------- the loop
// a whole burn plays in about 12 s of wall time whatever its real length; the clock shows solver time
let last = performance.now();
let frames = 0;
let slow = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if (st.hold || !state.model || (inspect.idle(!state.playing) && Math.abs(explodeTo - explode) < 1e-3)) return;
  if (state.playing) {
    wall += dt;
    if (state.kind !== 'electric') {
      state.t += (dt * cycleLength()) / 12;
      if (state.t > cycleLength()) state.t = 0;
      showTime();
    }
  }
  const ease = calm ? 1 : 1 - Math.exp(-dt * 5);
  for (const k of ['az', 'el', 'k']) cam[k] += (camTo[k] - cam[k]) * ease;
  if (cam.target) {
    const goal = camTo.target ?? st.fit.center;
    cam.target.lerp(goal, ease);
    if (!camTo.target && cam.target.distanceTo(goal) < 1e-4) cam.target = null;
  }
  const ex = Math.abs(explodeTo - explode) < 1e-3 ? explodeTo : explode + (explodeTo - explode) * (calm ? 1 : 1 - Math.exp(-dt * 4));
  if (ex !== explode) {
    explode = ex;
    st.eng.setExplode(explode);
    st.markShadows();
  }
  const fa = freeArea();
  drawFrame(fa);
  inspect.afterFrame(fa);
  if ((frames & 7) === 0) liveCard();
  if (!ws) {
    readouts(state.model.pt);
    chart();
  }
  placeLabels();
  const over = rig.hover();
  if (over) canvas.style.cursor = st.pick(...over) ? 'pointer' : '';
  if (dt > 0.034) slow += dt;
  if (++frames > 120) {
    if (auto && slow > 2 && tier < TIERS.length - 1) {
      tier++;
      applyTier();
    }
    frames = slow = 0;
  }
}

/** the console's motor: a preset as it stands, or the console's own inputs, which carry every size that is drawn */
let sent = '';
const setTime = (x) => {
  setPlay(false);
  state.t = Math.min(cycleLength(), Math.max(0, x));
  showTime();
  inspect.poke();
};
const showConsoleEngine = (kind, input, name, preset) => {
  const key = JSON.stringify([kind, input, preset]);
  if (key === sent) return;
  sent = key;
  const p = presets[kind]?.find((x) => x.id === preset);
  return load(kind, p ?? {...input, id: 'console', name});
};
window.LIVE = {inspect, ws, state, st, cam, camTo, setExplode, select, showConsoleEngine, setTime, rebuild, get J() {
  return state.model;
}, get tier() {
  return tier;
}, photo: () => photo};

const start = () => loadPresets().then(() => {
  const want = /#m=(\w+):([\w-]+)/.exec(location.hash);
  const kind = want && presets[want[1]] ? want[1] : 'solid';
  return load(kind, presets[kind].find((x) => x.id === want?.[2]) ?? presets[kind][0]);
}).catch(() => {
  showMsg('The motor presets could not be loaded. Check the connection.');
  $('msg').appendChild(Object.assign(el('button', 'ghost', 'Try again'), {onclick: start}));
});
setPlay(state.playing);
start();
requestAnimationFrame(tick);
