// The page you drive (adapted from JetLab 3D). One clock poses the engine and feeds every readout: each turbopump
// turns at its own speed, the gas moves at the solver's velocities, and the station panel reads the same layout the
// parts were placed on. Drag to orbit, wheel or pinch to zoom, click a part to inspect it, pick a station to follow
// the propellants and gas through the engine, switch layers off, pull the modules apart. Change the chamber
// pressure, mixture ratio or altitude and the engine is solved and rebuilt. Left alone for 25 s it tours itself.
import {warmComposer} from 'teardown-kit/warm.js';
import {Box3, Vector3} from 'three';
import {LAYERS, buildEngine} from './engine.js';
import {GALLERY} from './gallery.js';
import {partInfo} from './info.js';
import {makeRocket} from './kin.js';
import {createStage} from './stage.js';
import {ENVIRONMENTS} from '../shared/environments.js';
import {initPhoto} from '../shared/photo.js';
import {initRig} from '../shared/rig.js';
import {initInspect} from '../shared/inspect.js';
import {SHARED_CSS, buildBOM, renderBOM} from '../shared/bom.js';
import {STATES as WEAR_STATES} from '../shared/wear.js';

const IDLE = 25;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const PLAYS = [1 / 10000, 1 / 3000, 1 / 1000, 1 / 300, 1 / 100, 1 / 30, 1 / 10];
// the cycle inputs a visitor can move, per family: [field, label, min, max, step, unit, default]. Ranges sit inside
// the solver's own validation limits.
// [field, label, min, max, step, unit, default, display scale]: inside the solver's validation limits and the
// chemistry tables' mixture-ratio range for each propellant pair
const OF_RANGE = {'LOX/RP1': [1.8, 3.2], 'LOX/LH2': [4, 7.5], 'LOX/LCH4': [2.6, 4.2]};
const cycleInputs = (g) => [['chamber_pressure_Pa', 'Chamber pressure', 2e6, 35e6, 0.1e6, 'MPa', g.body.chamber_pressure_Pa, 1e-6],
  ['mixture_ratio', 'Mixture ratio O/F', ...(OF_RANGE[g.body.propellants] ?? [1.5, 7]), 0.01, '', g.body.mixture_ratio, 1],
  ['altitude_m', 'Altitude', 0, 100000, 500, 'km', g.body.altitude_m ?? 0, 1e-3]];
const VIEWS = {
  '3/4': {az: 2.05, el: 0.3},
  Side: {az: Math.PI / 2, el: 0.05},
  Nozzle: {az: Math.PI - 0.2, el: 0.12},
  Top: {az: 1.8, el: 1.25},
};
const CUTS = ['Cutaway', 'Half', 'Solid'];
const FAMILY = {gas_generator: 'Gas generator', staged: 'Staged combustion', full_flow: 'Full-flow staged combustion', expander: 'Expander'};
const api = () => new URLSearchParams(location.search).get('api') || '';
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '-' : v.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const sizeCanvas = (c) => {
  const w = Math.max(1, Math.round(c.clientWidth));
  const h = Math.max(1, Math.round(c.clientHeight));
  const pr = Math.min(3, devicePixelRatio || 1);
  const bw = Math.min(2048, Math.round(w * pr));
  const bh = Math.min(2048, Math.round(h * pr));
  if (c.width !== bw || c.height !== bh) {
    c.width = bw;
    c.height = bh;
  }
  const g = c.getContext('2d');
  g.setTransform(bw / w, 0, 0, bh / h, 0, 0);
  return {g, w, h};
};

export function runLive() {
  const app = document.getElementById('app');
  app.setAttribute('role', 'main');
  const canvas = el('canvas');
  canvas.id = 'gl';
  canvas.setAttribute('aria-label', 'Interactive 3D engine cutaway. Drag to orbit, scroll to zoom, click a part to inspect it.');
  canvas.setAttribute('role', 'img');
  app.appendChild(canvas);
  const st = createStage({canvas, build: buildEngine});

  // ------------------------------------------------------------ overlay
  const ui = el('div', 'ui');
  app.appendChild(ui);
  ui.appendChild(el('div', 'overlay', '<svg id="ov-svg" aria-hidden="true"></svg><div id="ov-labels"></div>'));
  const top = el('header', 'bar');
  top.innerHTML = `
    <a class="brand" href="/" aria-label="DAS LABS home">
      <img class="brand-mark" src="/lab/assets/das_labs_logo_dark.png?v=20260529-2" alt="DAS LABS" onerror="this.outerHTML='<b class=&quot;brand-txt&quot;>DAS LABS</b>'">
      <span class="brand-dot"></span>
      <img class="brand-product" src="/lab/assets/thrustlab_wordmark.png?v=20261202h" alt="ThrustLab" onerror="this.outerHTML='<span class=&quot;brand-txt2&quot;>ThrustLab</span>'">
      <span class="pill">3D</span>
    </a>
    <div class="pl-title"><b id="t-name" role="heading" aria-level="1">Engine</b><span id="t-sub"></span></div>
    <div class="tools">
      <div class="seg" role="group" aria-label="Camera view" id="g-view"></div>
      <div class="seg" role="group" aria-label="Cutaway" id="g-cut"></div>
      <div class="seg" role="group" aria-label="Overlays">
        <button id="b-explode" aria-pressed="false" title="Pull the modules apart">Explode</button>
        <button id="b-photo" title="Photo mode: presets, focal length, depth of field, high-resolution stills">Photo</button>
        <button id="b-labels" aria-pressed="false" title="Name the main parts">Labels</button>
      </div>
      <a class="ghost" href="/thrust/3d/motors/">Motors</a>
      <a class="ghost" href="/thrust/">Console</a>
    </div>`;
  ui.appendChild(top);

  const side = el('nav', 'pl-side panel');
  side.setAttribute('aria-label', 'Engines and layers');
  side.innerHTML = `
    <div class="tabs" role="tablist">
      <button role="tab" id="tab-eng" aria-selected="true">Engines</button>
      <button role="tab" id="tab-lay" aria-selected="false">Assembly</button>
      <button role="tab" id="tab-cyc" aria-selected="false">Cycle</button>
      <button role="tab" id="tab-bom" aria-selected="false">Parts</button>
      <button role="tab" id="tab-view" aria-selected="false">View</button>
    </div>
    <div id="pane-eng"></div>
    <div id="pane-bom" hidden></div>
    <div id="pane-cyc" hidden>
      <p class="cycnote">Move an input and the engine is solved again: the throat and bell resize for the same thrust, the turbopumps follow the new pump pressures, and the plume follows the new exit and outside pressures.</p>
      <div id="cyc"></div>
      <div class="cycstat mono" id="cyc-stat"></div>
      <button id="cyc-reset">Back to the design point</button>
      <div class="lbl envlbl">Flow colour</div>
      <div class="quick" id="flowc"></div>
      <div class="legend" id="flow-leg"></div>
      <div class="lbl envlbl">Analysis</div>
      <label class="layer"><input type="checkbox" id="an-thermal"><span>Thermal view (gas temperature on the chamber and nozzle)</span></label>
      <div class="legend" id="therm-leg" hidden></div>
      <label class="layer"><input type="checkbox" id="an-haze" checked><span>Heat haze</span></label>
    </div>
    <div id="pane-lay" hidden>
      <div class="lbl">Explode</div>
      <input type="range" id="explode" min="0" max="100" value="0" aria-label="Pull the modules apart">
      <div class="quick"><button id="l-all">Show all</button><button id="l-core">Gas path</button><button id="l-rot">Turbomachinery</button></div>
      <div id="layers"></div>
      <div class="lbl envlbl">Service state</div>
      <div class="quick" id="wears"></div>
      <div class="lbl envlbl">Lighting</div>
      <div class="quick" id="envs"></div>
      <label class="envrow"><span class="lbl">Rotate</span><input type="range" id="env-rot" min="0" max="360" value="0" aria-label="Rotate the environment"></label>
      <label class="envrow"><span class="lbl">Exposure</span><input type="range" id="env-exp" min="60" max="200" value="130" aria-label="Exposure"></label>
    </div>`;
  ui.appendChild(side);

  const right = el('div', 'rightcol');
  const panel = el('section', 'panel cyl');
  panel.setAttribute('aria-label', 'Station');
  panel.innerHTML = `
    <div class="lbl" id="p-cyl">Station</div>
    <div class="stroke"><b id="p-stroke">INLET</b><span class="mono" id="p-ang"></span></div>
    <div class="grid mono">
      <div><span class="lbl">Temperature</span><span class="v" id="p-T"></span></div>
      <div><span class="lbl">Pressure</span><span class="v" id="p-p"></span></div>
      <div><span class="lbl">Speed</span><span class="v" id="p-V"></span></div>
      <div><span class="lbl">Thrust here</span><span class="v" id="p-F"></span></div>
      <div><span class="lbl">Isp here</span><span class="v" id="p-sfc"></span></div>
      <div><span class="lbl" id="p-xl">Flow</span><span class="v" id="p-x"></span></div>
    </div>
    <canvas class="chart" id="c-tp" aria-label="Gas temperature and pressure from the chamber to the exit"></canvas>
    <div class="spools mono" id="spools"></div>`;
  const pcard = el('section', 'panel part');
  pcard.hidden = true;
  pcard.setAttribute('aria-live', 'polite');
  right.append(panel, pcard);
  ui.appendChild(right);

  const bottom = el('div', 'bottom panel');
  bottom.innerHTML = `
    <div><div class="lbl">Follow the propellants</div><div class="order" id="order" role="group" aria-label="Stations"></div></div>
    <div class="play">
      <button id="b-play" aria-label="Pause">Pause</button>
    </div>
    <label class="speed"><span class="lbl"><span class="long" id="s-lbl">Speed</span><span class="short" id="s-lbl2">Speed</span></span><input type="range" id="s-play" min="0" max="${PLAYS.length - 1}" step="1"></label>`;
  ui.appendChild(bottom);
  const mob = el('div', 'mobtabs');
  mob.innerHTML = '<button id="m-eng" aria-expanded="false">Engines</button><button id="m-lay" aria-expanded="false">Assembly</button>';
  ui.appendChild(mob);
  ui.appendChild(el('div', 'hint', 'Click a part to inspect it &middot; drag to orbit &middot; scroll to zoom'));
  const tourChip = el('button', 'tourchip', '<i></i>Auto tour');
  tourChip.setAttribute('aria-label', 'Auto tour running. Click to take control.');
  ui.appendChild(tourChip);
  const msg = el('div', 'msg panel');
  msg.hidden = true;
  ui.appendChild(msg);
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------ quality tiers
  // quality tiers: MSAA, ambient occlusion, shadow map size and cadence, pixel ratio, glow, model detail
  const TIERS = [
    {samples: 8, ao: true, shadow: 4096, pr: 3, glow: true, every: 1, detail: 1},
    {samples: 4, ao: true, shadow: 2048, pr: 2, glow: true, every: 4, detail: 1},
    {samples: 2, ao: false, shadow: 1024, pr: 1.5, glow: true, every: 12, detail: 1},
    {samples: 0, ao: false, shadow: 1024, pr: 1, glow: false, every: 0, detail: 0.5},
  ];
  const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
  // ?embed=1: a showcase inside another page's iframe. No controls, one quality tier down, the auto tour runs.
  // ?embed=ws: the 3D view inside a console, which keeps the inputs and results and leaves this page the model and its tools.
  const as = new URLSearchParams(location.search).get('embed');
  const ws = as === 'ws';
  const embed = as !== null && !ws;
  if (embed) document.body.classList.add('embed');
  let tier = coarse || embed ? 2 : 1;
  let auto = true;
  const fit = () => st.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, TIERS[tier].pr));
  const applyTier = () => {
    const {pr, every, detail, ...q} = TIERS[tier];
    st.setQuality(q);
    st.setShadowEvery(every);
    st.setHaze?.(tier < 3);
    fit();
    // the lowest tier rebuilds the model at half detail (fewer lathe segments, coarser blades, fewer tracers)
    // (window.LIVE exists only once the page is set up, so the first call, before the model loads, skips this)
    const Jn = window.LIVE?.J;
    if (Jn && (Jn.detail ?? 1) !== detail) {
      Jn.detail = detail;
      window.LIVE.rebuild();
    }
  };
  applyTier();
  addEventListener('resize', fit);

  // ------------------------------------------------------------ state
  let J = null;
  let t = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = calm;
  let playI = 2;
  let stationI = 0;
  let cut = 'Cutaway';
  let view = '3/4';
  let explode = 0;
  let explodeTo = 0;
  let selected = null;
  const shownLayers = Object.fromEntries(LAYERS.map((l) => [l.id, true]));
  // embedded in a narrower 5:4 panel the long engine needs the camera further back, or the inlet leaves the frame
  const K0 = embed ? 0.98 : 0.62;
  const cam = {...VIEWS['3/4'], k: K0, target: null};
  const camTo = {...cam};
  let current = null;
  let lastInput = -1e9;
  let tourOn = true;
  let tourT0 = 0;
  let T = 0;
  const press = (id, on) => $(id).setAttribute('aria-pressed', String(on));

  const segs = (box, items, get, set) => {
    box.innerHTML = '';
    for (const it of items) {
      const b = el('button', null, it);
      b.setAttribute('aria-pressed', String(get() === it));
      b.onclick = () => {
        takeOver();
        set(it);
        refreshSegs();
      };
      box.appendChild(b);
    }
  };
  const refreshSegs = () => {
    for (const [id, get] of [['g-view', () => view], ['g-cut', () => cut]]) for (const x of $(id).children) x.setAttribute('aria-pressed', String(x.textContent === get()));
  };
  const setView = (v) => {
    view = v;
    Object.assign(camTo, VIEWS[v], {k: K0});
    unfocus();
  };
  segs($('g-view'), Object.keys(VIEWS), () => view, setView);
  // a different cut is a different model: the cut is built into the casings' geometry
  const setCutMode = (c) => {
    cut = c;
    if (J) rebuild();
  };
  // a new cut rebuilds the geometry, which takes a moment: the button shows as pressed first
  segs($('g-cut'), CUTS, () => cut, (c) => {
    cut = c;
    requestAnimationFrame(() => setTimeout(() => cut === c && setCutMode(c)));
  });

  // ------------------------------------------------------------ side panel
  const showTab = (which) => {
    for (const k of ['eng', 'lay', 'cyc', 'bom', 'view']) {
      $(`tab-${k}`).setAttribute('aria-selected', String(which === k));
      $(`pane-${k}`).hidden = which !== k;
    }
  };
  $('tab-cyc').onclick = () => showTab('cyc');
  $('tab-view').onclick = () => showTab('view');
  $('tab-bom').onclick = () => {
    showTab('bom');
    refreshBOM();
  };
  $('tab-eng').onclick = () => showTab('eng');
  $('tab-lay').onclick = () => showTab('lay');
  const openSheet = (which) => {
    const open = !(side.classList.contains('open') && !$(`pane-${which}`).hidden);
    side.classList.toggle('open', open);
    showTab(which);
    $('m-eng').setAttribute('aria-expanded', String(open && which === 'eng'));
    $('m-lay').setAttribute('aria-expanded', String(open && which === 'lay'));
  };
  $('m-eng').onclick = () => openSheet('eng');
  $('m-lay').onclick = () => openSheet('lay');
  const renderLayers = () => {
    const box = $('layers');
    box.innerHTML = '';
    for (const L of LAYERS) {
      const row = el('label', 'layer', `<input type="checkbox" id="ly-${L.id}" ${shownLayers[L.id] ? 'checked' : ''}><span>${L.name}</span>`);
      row.querySelector('input').onchange = (e) => {
        takeOver();
        setLayer(L.id, e.target.checked);
      };
      box.appendChild(row);
    }
  };
  const setLayer = (id, on) => {
    shownLayers[id] = on;
    st.eng?.setLayer(id, on);
    st.markShadows();
    const box = $(`ly-${id}`);
    if (box) box.checked = on;
    if (!on && selected && partInfo(selected.id, selected.meta, J).layer === id) select(null);
  };
  const preset = (ids) => {
    takeOver();
    for (const L of LAYERS) setLayer(L.id, !ids || ids.includes(L.id));
  };
  $('l-all').onclick = () => preset(null);
  $('l-core').onclick = () => preset(['casing', 'injector', 'combustor', 'flow', 'plume']);
  $('l-rot').onclick = () => preset(['rotor', 'combustor', 'dress']);
  $('explode').oninput = (e) => {
    takeOver();
    explodeTo = Number(e.target.value) / 100;
    press('b-explode', explodeTo > 0.01);
  };
  renderLayers();
  // service state: from factory new to overhaul condition, without changing the geometry
  let wearId = 'new';
  const renderWears = () => {
    const box = $('wears');
    box.innerHTML = '';
    for (const s of WEAR_STATES) {
      const b = el('button', null, s.name);
      b.setAttribute('aria-pressed', String(wearId === s.id));
      b.onclick = () => {
        takeOver();
        wearId = s.id;
        st.setWear(s.wear);
        renderWears();
      };
      box.appendChild(b);
    }
  };
  renderWears();
  // the lighting environment: four presets, a rotation, an exposure
const ENVS = Object.fromEntries(Object.entries(ENVIRONMENTS).map(([id, e]) => [id, e.name]));
  const renderEnvs = () => {
    const box = $('envs');
    box.innerHTML = '';
    for (const [id, name] of Object.entries(ENVS)) {
      const b = el('button', null, name);
      b.setAttribute('aria-pressed', String(st.envName === id));
      b.onclick = () => {
        takeOver();
        st.setEnvironment(id);
        renderEnvs();
      };
      box.appendChild(b);
    }
  };
  renderEnvs();
  $('env-rot').oninput = (e) => {
    takeOver();
    st.setEnvRotation((Number(e.target.value) * Math.PI) / 180);
  };
  $('env-exp').oninput = (e) => {
    takeOver();
    st.setExposure(Number(e.target.value) / 100);
  };

  const parseHash = () => {
    const h = new URLSearchParams(location.hash.slice(1));
    return GALLERY.find((x) => x.id === h.get('g')) ?? null;
  };
  const renderEngines = () => {
    const pane = $('pane-eng');
    pane.innerHTML = '';
    let fam = '';
    for (const g of GALLERY) {
      if (g.family !== fam) {
        fam = g.family;
        pane.appendChild(el('div', 'lbl famlbl', FAMILY[fam]));
      }
      const b = el('button', 'eng', `<b>${esc(g.name)}</b><small>${esc(g.sub)}</small>`);
      b.setAttribute('aria-current', String(current?.id === g.id));
      b.onclick = () => {
        takeOver();
        side.classList.remove('open');
        history.replaceState(null, '', `#g=${g.id}`);
        load(g);
      };
      pane.appendChild(b);
    }
    const facts = el('dl', 'facts');
    facts.id = 'facts';
    pane.appendChild(facts);
    if (J) fillFacts();
  };
  const fillFacts = () => {
    const o = J.out;
    const c = J.ch;
    const cy = J.cyc;
    const rows = [['Thrust, vacuum', `${fmt(o.thrust_vacuum_N / 1000)} kN`], ['Thrust, sea level', o.thrust_sea_level_N > 0 ? `${fmt(o.thrust_sea_level_N / 1000)} kN` : 'none'],
      ['Isp, vacuum', `${fmt(o.isp_vacuum_s, 1)} s`], ['Isp, sea level', o.isp_sea_level_s > 0 ? `${fmt(o.isp_sea_level_s, 1)} s` : 'none'],
      ['Chamber pressure', `${fmt(J.Pc / 1e6, 1)} MPa`], ['Chamber temperature', `${fmt(J.Tc)} K`], ['Mixture ratio', fmt(c.mixture_ratio, 2)],
      ['Area ratio', fmt(J.eps, 1)], ['Throat diameter', `${fmt(2 * J.rt * 1000)} mm`], ['Exit diameter', `${fmt(2 * J.re, 2)} m`], ['Propellant flow', `${fmt(o.mass_flow_kg_s, 1)} kg/s`]];
    if (cy?.gas_generator_fraction) rows.push(['Gas generator share', `${fmt(cy.gas_generator_fraction * 100, 1)} %`]);
    if (cy) rows.push(['Turbopump power', `${fmt(((cy.pump_power_ox_W ?? 0) + (cy.pump_power_fuel_W ?? 0)) / 1e6, 1)} MW`]);
    const f = $('facts');
    f.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd class="mono">${v}</dd>`).join('');
    const notes = [J.hw.note, o.cycle_error ? `Cycle: ${o.cycle_error}` : '',
      'The chamber, throat and bell come from ThrustLab’s solve at these inputs (L* chamber volume, Rao 80 % bell); turbopump sizes from the pump pressure rise and approximate shaft speeds. Thrust and Isp are ThrustLab’s model, not the maker’s data. Every model is representative, not the maker’s drawings.'];
    f.insertAdjacentHTML('beforeend', notes.filter(Boolean).map((n) => `<div class="note">${esc(n)}</div>`).join(''));
  };

  // ------------------------------------------------------------ part inspector
  const unfocus = () => {
    if (!camTo.target) return;
    camTo.target = null;
    camTo.k = K0;
  };
  const select = (hit) => {
    selected = hit;
    st.highlight(hit?.obj ?? null);
    if (!hit) {
      pcard.hidden = true;
      right.classList.remove('has-part');
      if (!ws) unfocus();
      inspect.selected(null);
      return;
    }
    // in a console a click only selects: F flies there
    if (!ws) {
      const f = st.focusOf(hit.obj);
      camTo.target = f.center;
      if (!cam.target) cam.target = st.fit.center.clone();
      camTo.k = clamp((Math.max(f.radius, 0.25 * J.D) / st.fit.radius) * 1.8, 0.16, K0);
    }
    const info = partInfo(hit.id, hit.meta, J);
    const lname = LAYERS.find((l) => l.id === info.layer)?.name ?? '';
    pcard.innerHTML = `<div class="phead"><div><div class="lbl">${esc(lname)}</div><b>${esc(info.name)}</b></div><button class="x" id="p-close" aria-label="Close part details">&times;</button></div><div class="pbody">${info.html}</div>`;
    pcard.hidden = false;
    right.classList.add('has-part');
    $('p-close').onclick = () => select(null);
    inspect.card(pcard);
    inspect.selected(hit);
  };

  // ------------------------------------------------------------ labels: one per major part, laid out in two columns
  let labelsOn = false;
  $('b-explode').onclick = () => {
    takeOver();
    explodeTo = explodeTo > 0.01 ? 0 : 1;
    $('explode').value = Math.round(explodeTo * 100);
    press('b-explode', explodeTo > 0.01);
  };
  $('b-labels').onclick = () => {
    takeOver();
    labelsOn = !labelsOn;
    press('b-labels', labelsOn);
  };
  const LABEL_IDS = ['chamber', 'nozzle', 'tubes', 'extension', 'dome', 'elements', 'pintle', 'gimbal', 'actuator', 'turbine', 'impeller', 'inducer', 'preburner', 'gas-generator', 'turbine-exhaust', 'hot-gas-duct', 'mov', 'mfv', 'ox-inlet', 'fuel-inlet', 'coolant-inlet', 'plume'];
  let anchors = [];
  const collectAnchors = () => {
    anchors = [];
    const seen = new Set();
    st.eng.root.updateMatrixWorld(true);
    st.eng.root.traverse((o) => {
      const pk = o.userData.pick;
      if (!pk || !LABEL_IDS.includes(pk.id) || seen.has(pk.id)) return;
      seen.add(pk.id);
      // the part's centre in its parent's frame, so it follows the explode
      const c = new Box3().setFromObject(o).getCenter(new Vector3());
      anchors.push({obj: o, id: pk.id, meta: pk.meta, local: o.parent.worldToLocal(c.clone())});
    });
  };
  const shownInScene = (o) => {
    if (!o.layers.mask) return false;
    for (let x = o; x; x = x.parent) if (!x.visible) return false;
    return true;
  };
  const proj = new Vector3();
  const toScreen = (v) => {
    proj.copy(v).project(st.camera);
    if (proj.z > 1 || Math.abs(proj.x) > 1.05 || Math.abs(proj.y) > 1.05) return null;
    return [(proj.x * 0.5 + 0.5) * innerWidth, (-proj.y * 0.5 + 0.5) * innerHeight];
  };
  const drawOverlay = (fa) => {
    let lines = '';
    let html = '';
    if (labelsOn && J && innerWidth > 700) {
      const Wd = innerWidth;
      const lx = fa.l + 14;
      const rx = Wd - fa.rt - 14;
      const cx = (fa.l + Wd - fa.rt) / 2;
      const items = [];
      for (const a of anchors) {
        if (!shownInScene(a.obj)) continue;
        const sp = toScreen(a.obj.parent.localToWorld(a.local.clone()));
        if (!sp) continue;
        items.push({a, sp, name: partInfo(a.id, a.meta, J).name, left: sp[0] < cx});
      }
      for (const sideL of [true, false]) {
        const col = items.filter((x) => x.left === sideL).sort((u, v) => u.sp[1] - v.sp[1]);
        const topY = fa.t + 16;
        const bot = innerHeight - fa.b - 16;
        let y = topY;
        for (const it of col) {
          it.y = Math.max(it.sp[1], y);
          y = it.y + 24;
        }
        let over = col.length ? col[col.length - 1].y - bot : 0;
        for (let i = col.length - 1; i >= 0 && over > 0; i--) {
          col[i].y -= over;
          over = i > 0 ? Math.max(0, col[i - 1].y + 24 - col[i].y) : 0;
        }
        for (const it of col) {
          const x = sideL ? lx : rx;
          const ex = sideL ? x + 150 : x - 150;
          const elbow = sideL ? ex + 24 : ex - 24;
          const sel = selected && selected.obj === it.a.obj ? 'sel' : '';
          lines += `<polyline points="${ex},${it.y} ${elbow},${it.y} ${it.sp[0]},${it.sp[1]}" class="${sel}"/><circle cx="${it.sp[0]}" cy="${it.sp[1]}" r="2.6" class="${sel}"/>`;
          html += `<button class="tag ${sideL ? 'l' : 'r'} ${sel}" style="top:${it.y - 10}px;${sideL ? `left:${x}px` : `right:${Wd - x}px`}" data-id="${it.a.id}">${esc(it.name)}</button>`;
        }
      }
    }
    // rewritten only when something changed, so a tag is not swapped out from under a click or the keyboard focus
    if (lines !== ovLast[0]) $('ov-svg').innerHTML = ovLast[0] = lines;
    if (html !== ovLast[1]) $('ov-labels').innerHTML = ovLast[1] = html;
  };
  // The tags follow the engine, so while it turns they are redrawn between a press and its release, and a click (which
  // needs both on the same element) never arrives. Act on the press instead; Enter on a focused tag still works.
  const ovLast = ['', ''];
  $('ov-labels').addEventListener('pointerdown', (e) => {
    if (e.button === 0) tagPick(e);
  });
  $('ov-labels').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tagPick(e);
    }
  });
  function tagPick(e) {
    const tg = e.target.closest('.tag');
    if (!tg) return;
    takeOver();
    const a = anchors.find((x) => x.id === tg.dataset.id);
    if (a) select({obj: a.obj, id: a.id, meta: a.meta});
  }

  // ------------------------------------------------------------ solve and build
  let loadSeq = 0;
  const showMsg = (html, retry) => {
    msg.innerHTML = html + (retry ? '<br><button id="m-retry">Try again</button>' : '');
    msg.hidden = false;
    if (retry) $('m-retry').onclick = retry;
  };
  const rebuild = () => {
    J.cut = cut.toLowerCase();
    if (selected) inspect.leaving();
    select(null);
    const eng = st.setEngine(J);
    for (const L of LAYERS) eng.setLayer(L.id, shownLayers[L.id]);
    eng.setExplode(explode);
    applyOverlays();
    collectAnchors();
    inspect.solved();
    // an open parts list follows the model (a new engine, cut or detail level)
    if (!$('pane-bom').hidden) refreshBOM();
  };
  // ------------------------------------------------------------ the cycle and physics overlays
  let overrides = {};
  let flowMode = 'temperature';
  const fmtIn = (v, step, unit, k) => `${fmt(v * k, step * k < 0.1 ? 2 : step * k < 1 ? 1 : 0)}${unit ? ` ${unit}` : ''}`;
  const renderCycle = () => {
    const box = $('cyc');
    box.innerHTML = '';
    for (const [key, label, lo, hi, step, unit, base, k] of cycleInputs(current)) {
      const v = overrides[key] ?? base;
      const row = el('label', 'cycrow', `<span class="lbl">${label}</span><span class="mono" id="cv-${key}">${fmtIn(v, step, unit, k)}</span><input type="range" min="${lo}" max="${hi}" step="${step}" value="${v}" aria-label="${label}">`);
      const inp = row.querySelector('input');
      inp.oninput = () => {
        takeOver();
        $(`cv-${key}`).textContent = fmtIn(Number(inp.value), step, unit, k);
        overrides[key] = Number(inp.value);
        resolveSoon();
      };
      box.appendChild(row);
    }
    cycStat();
  };
  const cycStat = () => {
    if (!J) return;
    const o = J.out;
    const pe = J.ch.exit_pressure_Pa;
    const pa = J.ambient;
    const state = pa < 50 ? 'in vacuum' : J.separated ? 'separation risk' : pe > 1.15 * pa ? 'underexpanded' : pe < 0.87 * pa ? 'overexpanded' : 'ideally expanded';
    $('cyc-stat').innerHTML = `Thrust here ${fmt(o.thrust_here_N / 1000)} kN &middot; Isp ${fmt(o.isp_here_s, 1)} s<br>Exit ${fmt(pe / 1000, 1)} kPa against ${fmt(pa / 1000, pa < 1000 ? 3 : 1)} kPa outside: ${state}${o.cycle_error ? `<br>${esc(o.cycle_error)}` : ''}`;
  };
  let resolveTimer = 0;
  const resolveSoon = () => {
    clearTimeout(resolveTimer);
    resolveTimer = setTimeout(() => load(current, true), 280);
  };
  $('cyc-reset').onclick = () => {
    takeOver();
    overrides = {};
    load(current, true).then(renderCycle);
  };
  const FLOW = {temperature: 'Temperature', velocity: 'Velocity', pressure: 'Pressure'};
  const renderFlow = () => {
    const box = $('flowc');
    box.innerHTML = '';
    for (const [id, name] of Object.entries(FLOW)) {
      const b = el('button', null, name);
      b.setAttribute('aria-pressed', String(flowMode === id));
      b.onclick = () => {
        takeOver();
        flowMode = id;
        st.eng?.setFlowColor(id);
        renderFlow();
      };
      box.appendChild(b);
    }
    if (!J) return;
    const r = st.eng?.flowRange ?? {V: 0, P: 0};
    const viridis = 'linear-gradient(90deg,#440154,#3b528b,#21918c,#5ec962,#fde725)';
    const temp = 'linear-gradient(90deg,#8fb2ff,#d9ecff,#ffffff,#ffb36b,#ff7a1f)';
    const [g, lo, hi] = flowMode === 'velocity' ? [viridis, '0', `${fmt(r.V)} m/s`] : flowMode === 'pressure' ? [viridis, '1 kPa', `${fmt(r.P / 1e6, 1)} MPa`] : [temp, '20 K', '3,800 K'];
    $('flow-leg').innerHTML = `<i style="background:${g}"></i><span>${lo}</span><span>${hi}</span>`;
  };
  $('an-thermal').onchange = (e) => {
    takeOver();
    st.eng?.setThermal(e.target.checked);
    thermLegend();
  };
  $('an-haze').onchange = (e) => st.setHaze(e.target.checked);
  const thermLegend = () => {
    const on = $('an-thermal').checked;
    $('therm-leg').hidden = !on;
    if (on && st.eng) $('therm-leg').innerHTML = `<i style="background:linear-gradient(90deg,#0b0723,#51127c,#b63679,#fb8761,#fcfdbf)"></i><span>${fmt(st.eng.info.Tmin)} K</span><span>${fmt(st.eng.info.Tmax)} K</span>`;
  };
  const applyOverlays = () => {
    const e = st.eng;
    e.setFlowColor(flowMode);
    e.setThermal($('an-thermal').checked);
    renderFlow();
    thermLegend();
  };
  async function load(g, resolve = false) {
    const seq = ++loadSeq;
    if (!resolve) overrides = {};
    current = g;
    if (selected) inspect.leaving();
    select(null);
    renderEngines();
    $('t-name').textContent = g.name;
    // every model is representative: engineering-plausible, not the maker's drawings
    $('t-sub').textContent = `${g.sub} · representative model`;
    document.title = `${g.name} in 3D | ThrustLab`;
    const body = {...g.body, ...overrides};
    if (resolve) $('cyc-stat').textContent = 'Solving...';
    else showMsg('Solving the engine...');
    let out;
    try {
      const res = await fetch(`${api()}/thrust/simulate`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(typeof e.detail === 'string' ? e.detail : `The solver answered ${res.status}.`);
      }
      out = await res.json();
    } catch (e) {
      if (seq !== loadSeq) return;
      if (resolve) {
        $('cyc-stat').textContent = `The solver could not run this point: ${e.message || ''}`;
        if (ws) showMsg(`The solver could not run this point. ${esc(e.message || '')}`);
        return;
      }
      return showMsg(`Could not solve this engine. ${esc(e.message || '')}`, () => load(g));
    }
    if (seq !== loadSeq) return;
    msg.hidden = true;
    J = makeRocket(g, body, out);
    if (!resolve) design = J;
    J.detail = TIERS[tier].detail;
    rebuild();
    if (resolve) {
      fillFacts();
      cycStat();
      return;
    }
    renderCycle();
    stationI = 0;
    buildStations();
    fillFacts();
    $('s-play').value = playI;
    await warmComposer(st.renderer, st.composer, st.scene, st.camera).catch(() => {});
  }

  const buildStations = () => {
    const box = $('order');
    box.innerHTML = '';
    J.stations.forEach((s, i) => {
      const b = el('button', 'chip mono', `${i + 1}<span class="flash"></span>`);
      b.dataset.i = i;
      b.title = s.label;
      b.setAttribute('aria-label', `Follow the flow at ${s.label}`);
      b.onclick = () => {
        takeOver();
        setStation(i, true);
      };
      box.appendChild(b);
    });
    setStation(0);
  };
  const setStation = (i, fly = false) => {
    // a console showing this view follows the station picked here
    if (ws && i !== stationI && J?.stations[i]) dispatchEvent(new CustomEvent('das:station3d', {detail: {label: J.stations[i].label, T: J.stations[i].Tt, p: J.stations[i].Pt}}));
    stationI = i;
    for (const b of $('order').children) b.setAttribute('aria-pressed', String(Number(b.dataset.i) === i));
    if (fly && !ws) {
      const s = J.stations[i];
      camTo.target = new Vector3(0, 0, s.z);
      if (!cam.target) cam.target = st.fit.center.clone();
      camTo.k = 0.42;
    }
  };

  // ------------------------------------------------------------ the station panel and its chart
  const INK = '#f4f4f5';
  const GRID = 'rgba(255,255,255,0.07)';
  const AXIS = 'rgba(244,244,245,0.42)';
  const HOT = '#c9bff0';
  const COLD = '#7fb6ff';
  const drawChart = () => {
    const c = $('c-tp');
    if (!c.clientWidth) return;
    const {g, w, h} = sizeCanvas(c);
    g.clearRect(0, 0, w, h);
    // static temperature and pressure along the axis, chamber to exit, sampled from the same expansion the gas uses
    const z0 = J.zcyl;
    const z1 = -J.Ln;
    const N = 60;
    const S = [];
    for (let i = 0; i <= N; i++) {
      const z = z0 + ((z1 - z0) * i) / N;
      const q = J.gasAt(z);
      S.push({z, T: q.T, p: q.p});
    }
    const L = 30;
    const X = (z) => L + ((z0 - z) / (z0 - z1)) * (w - L - 34);
    const Tm = J.Tc * 1.1;
    const Pm = J.Pc * 1.1;
    const YT = (v) => h - 18 - (v / Tm) * (h - 30);
    const YP = (v) => h - 18 - (v / Pm) * (h - 30);
    g.strokeStyle = GRID;
    g.lineWidth = 1;
    for (let k = 1; k <= 3; k++) {
      g.beginPath();
      g.moveTo(L, YT((Tm * k) / 4));
      g.lineTo(w - 34, YT((Tm * k) / 4));
      g.stroke();
    }
    g.font = '10px "JetBrains Mono", monospace';
    g.fillStyle = HOT;
    g.fillText('K', 4, 12);
    g.fillText(fmt(J.Tc), 2, YT(J.Tc) + 3);
    g.fillStyle = COLD;
    g.fillText('MPa', w - 30, 12);
    g.fillText(fmt(J.Pc / 1e6, 1), w - 30, YP(J.Pc) + 3);
    for (const [col, Y, key] of [[HOT, YT, 'T'], [COLD, YP, 'p']]) {
      g.strokeStyle = col;
      g.lineWidth = 1.5;
      g.beginPath();
      S.forEach((s, i) => (i ? g.lineTo(X(s.z), Y(s[key])) : g.moveTo(X(s.z), Y(s[key]))));
      g.stroke();
    }
    g.strokeStyle = 'rgba(244,244,245,0.18)';
    g.beginPath();
    g.moveTo(X(0), 6);
    g.lineTo(X(0), h - 16);
    g.stroke();
    g.fillStyle = AXIS;
    g.font = '9px Inter, sans-serif';
    g.fillText('chamber', L, h - 4);
    g.fillText('throat', X(0) + 4, 14);
    g.fillText('exit', w - 52, h - 4);
    const s = J.stations[stationI];
    if (s.kind === 'gas' && s.z <= z0) {
      const q = J.gasAt(s.z);
      g.fillStyle = INK;
      for (const [Y, v] of [[YT, q.T], [YP, q.p]]) {
        g.beginPath();
        g.arc(X(s.z), Y(v), 3.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  const readouts = () => {
    const s = J.stations[stationI];
    const o = J.out;
    $('p-cyl').textContent = `Station ${stationI + 1} of ${J.stations.length}`;
    $('p-stroke').textContent = s.label.toUpperCase();
    $('p-stroke').classList.toggle('hot', s.Tt > 1100);
    $('p-ang').textContent = s.kind === 'gas' ? `M ${fmt(s.M, 2)}` : 'liquid';
    $('p-T').textContent = `${fmt(s.Tt)} K`;
    $('p-p').textContent = `${fmt(s.Pt / 1e6, s.Pt < 1e6 ? 3 : 1)} MPa`;
    $('p-V').textContent = `${fmt(s.V)} m/s`;
    $('p-F').textContent = `${fmt(o.thrust_here_N / 1000)} kN`;
    $('p-sfc').textContent = o.isp_here_s > 0 ? `${fmt(o.isp_here_s, 1)} s` : 'none';
    $('p-xl').textContent = 'Flow';
    $('p-x').textContent = `${fmt(o.mass_flow_kg_s, 1)} kg/s`;
    drawChart();
    const p = PLAYS[playI];
    const names = {tp: 'Turbopump', fuel: 'Fuel turbopump', ox: 'Oxidiser turbopump'};
    $('spools').innerHTML = Object.entries(J.spools).map(([k, v]) => `<span><i>${names[k] ?? k}</i> ${fmt(v.rpm)} rpm</span>`).join('') || '<span>Pressure-fed: the tanks push the propellants, no turbopump</span>';
    $('s-lbl').textContent = `Speed: 1/${fmt(Math.round(1 / p))} of real time`;
    $('s-lbl2').textContent = `1/${fmt(Math.round(1 / p))} speed`;
  };

  // ------------------------------------------------------------ controls
  $('s-play').oninput = (e) => {
    takeOver();
    playI = Number(e.target.value);
  };
  $('b-play').onclick = () => {
    takeOver();
    paused = !paused;
    $('b-play').textContent = paused ? 'Play' : 'Pause';
    $('b-play').setAttribute('aria-label', paused ? 'Play' : 'Pause');
  };
  tourChip.onclick = () => takeOver();
  const takeOver = () => {
    lastInput = T;
    if (tourOn) {
      tourOn = false;
      tourChip.classList.remove('on');
      explodeTo = Number($('explode').value) / 100;
    }
  };
  const startTour = () => {
    tourOn = true;
    tourT0 = T;
    paused = false;
    $('b-play').textContent = 'Pause';
    tourChip.classList.add('on');
  };

  const rig = initRig({canvas, st, camTo, takeOver: () => takeOver(), ready: () => !!J, inspect: () => inspect, dragged: () => {
    view = '';
    refreshSegs();
  }});
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,select,textarea')) return;
    if (e.key === ' ') {
      e.preventDefault();
      $('b-play').click();
    } else if (e.key === 'ArrowLeft' && J) setStation(Math.max(0, stationI - 1), true);
    else if (e.key === 'ArrowRight' && J) setStation(Math.min(J.stations.length - 1, stationI + 1), true);
    else if (e.key === 'Escape') select(null);
  });
  addEventListener('hashchange', () => {
    const g = parseHash();
    if (g && g !== current) load(g);
  });

  const freeArea = () => {
    if (ws) return inspect.freeArea();
    // embedded: no panels, the whole frame is free
    if (embed) return {sx: 0, sy: 0, fill: 1, l: 0, rt: 0, t: 0, b: 0};
    const Wd = innerWidth;
    const H = innerHeight;
    const narrow = Wd <= 700;
    const r = (e) => e.getBoundingClientRect();
    const vis = (e) => getComputedStyle(e).display !== 'none' && !e.hidden;
    const l = !narrow && vis(side) && !side.classList.contains('open') ? r(side).right : 0;
    const rt = !narrow ? Wd - r(right).left : 0;
    const tp = r(top).bottom;
    const b = narrow ? H - r(right).top : H - r(bottom).top;
    const fw = Math.max(120, Wd - l - rt);
    const fh = Math.max(120, H - tp - b);
    return {sx: (l - rt) / 2, sy: (tp - b) / 2, fill: Math.max(Wd / fw, H / fh), l, rt, t: tp, b};
  };

  const drawFrame = (fa) => {
    // while exploded, frame the opened assembly: blend toward its centre and size
    const xf = st.eng.explodeFit;
    const view3 = {...cam, ...fa};
    if (xf && explode > 1e-3) {
      if (!cam.target) view3.target = st.fit.center.clone().lerp(xf.center, explode);
      view3.k = cam.k * (1 + (Math.max(1, xf.ratio) - 1 + 0.2) * explode);
    }
    st.frame(t, view3);
  };

  // ------------------------------------------------------------ the loop
  let last = performance.now();
  let slow = 0;
  let frames = 0;
  const loop = (now) => {
    if (st.hold) {
      last = now;
      requestAnimationFrame(loop);
      return;
    }
    // a frame timestamp can predate the start time (first frame inside an iframe), so never step backwards
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    T += dt;
    if (!ws && !tourOn && T - lastInput > IDLE && !busy()) startTour();
    if (J && msg.hidden && !(inspect.idle(paused) && Math.abs(explodeTo - explode) < 1e-3)) {
      if (!paused) t += dt * PLAYS[playI];
      st.eng.setPlayRate(paused ? 0 : PLAYS[playI]);
      if (tourOn) {
        const u = T - tourT0;
        camTo.az = VIEWS['3/4'].az + 0.55 * Math.sin(u * 0.07);
        camTo.el = 0.28 + 0.12 * Math.sin(u * 0.19);
        camTo.k = K0;
        camTo.target = null;
        // every 40 s the modules pull apart for a while; the followed station steps through the engine
        const ph = u % 40;
        explodeTo = ph > 22 && ph < 34 ? 1 : 0;
        press('b-explode', explodeTo > 0.01);
        const n = J.stations.length;
        const si = ((Math.floor(u / 3) % n) + n) % n;
        if (si !== stationI) setStation(si);
      }
      const ease = calm ? 1 : 1 - Math.exp(-dt * 5);
      for (const k of ['az', 'el', 'k']) cam[k] += (camTo[k] - cam[k]) * ease;
      if (cam.target) {
        const goal = camTo.target ?? st.fit.center;
        cam.target.lerp(goal, ease);
        if (!camTo.target && cam.target.distanceTo(goal) < 1e-4) cam.target = null;
      }
      // ends exactly where it was sent, so a closed engine is back on its own dimensions
      const ex = calm || Math.abs(explodeTo - explode) < 1e-3 ? explodeTo : explode + (explodeTo - explode) * (1 - Math.exp(-dt * 4));
      if (ex !== explode) {
        explode = ex;
        st.eng.setExplode(explode);
        st.markShadows();
        if (tourOn) $('explode').value = Math.round(explode * 100);
      }
      const fa = freeArea();
      drawFrame(fa);
      inspect.afterFrame(fa);
      readouts();
      drawOverlay(fa);
      const over = rig.hover();
      if (over) canvas.style.cursor = st.pick(...over) ? 'pointer' : '';
      frames++;
      if (dt > 0.034) slow += dt;
      if (frames > 120) {
        if (auto && slow > 2 && tier < TIERS.length - 1) {
          tier++;
          applyTier();
        }
        frames = 0;
        slow = 0;
      }
    }
    requestAnimationFrame(loop);
  };

  // ------------------------------------------------------------ photo mode and the bill of materials
  const sharedStyle = document.createElement('style');
  sharedStyle.textContent = SHARED_CSS;
  document.head.appendChild(sharedStyle);
  const photo = initPhoto({st, cam, camTo, app, takeOver: () => takeOver(), name: () => (current?.id ?? 'engine'),
    presets: () => [{name: 'Hero 3/4', az: 2.05, el: 0.3, k: 0.62}, {name: 'Injector end', az: 0.5, el: 0.15, k: 0.55}, {name: 'Side', az: Math.PI / 2, el: 0.04, k: 0.62},
      {name: 'Into the bell', az: Math.PI - 0.15, el: 0.08, k: 0.5}, {name: 'Top down', az: 1.8, el: 1.3, k: 0.7},
      {name: 'Turbopump', az: 1.2, el: 0.35, k: 0.3, target: () => (J.tps[0] ? new Vector3(J.tps[0].x, J.tps[0].y, (J.tps[0].z0 + J.tps[0].z1) / 2) : new Vector3(0, 0, J.zinj / 2))},
      {name: 'Chamber', az: 1.9, el: 0.25, k: 0.28, target: () => new Vector3(0, 0, J.zinj * 0.4)}],
    renderFrame: (jx, jy) => st.frame(t, {...cam, sx: jx, sy: jy, fill: 1}, {}),
    restore: () => fit()});
  $('b-photo').onclick = () => (photo.active ? photo.leave() : photo.enter());
  const refreshBOM = () => {
    if (!st.eng || !J) return;
    const rows = buildBOM(st.eng.root, (id, meta) => partInfo(id, meta, J), (l) => LAYERS.find((x) => x.id === l)?.name ?? '');
    renderBOM($('pane-bom'), rows, (hit) => {
      takeOver();
      select(hit);
    }, esc);
  };
  // the View panel: projection, drawing modes, section planes, station planes, cross-section, design comparison
  let design = null;
  const busy = () => !!selected || st.tools.state.mode !== 'shaded' || Object.values(st.tools.state.planes).some(Boolean) || st.tools.hasBaseline || inspect.busy;
  const inspect = initInspect({
    st, app, side, right, top, canvas, cam, camTo, K0, ws, lab: 'ThrustLab', takeOver: () => takeOver(), select,
    faces: {front: 'Forward', back: 'Nozzle'},
    layers: LAYERS, layerOn: (id) => shownLayers[id], setLayer, info: (id, meta) => partInfo(id, meta, J),
    engine: () => ({id: current?.id, name: current?.name ?? 'Engine', sub: current?.sub ?? ''}), fidelity: () => J?.out.model_status?.fidelity_label,
    geometry: 'representative. Chamber, throat and nozzle sized by the solution; pumps, lines and mounts drawn to suit.',
    origin: (label) => {
      if (/^(Mixture ratio|Chamber pressure|Area ratio)$/.test(label)) return 'Input';
      if (/representative/.test(label)) return 'Representative';
      if (/^(Tubes|Elements|Stages|Speed|Shaft speed|Contraction ratio|Starts at area ratio|Ends at area ratio)$/.test(label)) return current.id === 'console' ? 'Representative' : 'Published reference';
      return /Divergence factor/.test(label) ? 'Assumed' : 'Calculated';
    },
    thermal: (on) => {
      $('an-thermal').checked = on;
      st.eng?.setThermal(on);
      thermLegend();
    },
    home: () => VIEWS['3/4'], viewName: (v) => {
      view = v;
      refreshSegs();
    },
    explode: () => explodeTo, setExplode: (v) => {
      explodeTo = v;
      $('explode').value = Math.round(v * 100);
      press('b-explode', v > 0.01);
    }, reExplode: () => {
      st.eng?.setExplode(explode);
      st.markShadows();
    },
    render: (jx, jy, k) => {
      const fa = freeArea();
      drawFrame({...fa, sx: fa.sx * k + jx, sy: fa.sy * k + jy});
    }, restore: () => fit(),
    quality: {names: ['Ultra', 'High', 'Balanced', 'Low'], get: () => (auto ? 'auto' : tier), set: (q) => {
      auto = q === 'auto';
      tier = auto ? (coarse ? 2 : 1) : q;
      applyTier();
    }}, solved: () => !!J && msg.hidden, selected: () => selected, exploded: () => explode > 0.04,
    commands: () => [...GALLERY.map((g) => ({group: 'Engine', name: g.name, run: () => {
      takeOver();
      location.hash = `g=${g.id}`;
    }})), ...Object.keys(VIEWS).map((v) => ({group: 'Camera', name: v, run: () => {
      takeOver();
      setView(v);
      refreshSegs();
    }})), ...CUTS.map((c) => ({group: 'Cutaway', name: c, run: () => {
      takeOver();
      setCutMode(c);
      refreshSegs();
    }})), {group: 'View', name: 'Explode', run: () => $('b-explode').click()}, {group: 'View', name: 'Labels', run: () => $('b-labels').click()}, {group: 'View', name: 'Photo mode', run: () => $('b-photo').click()}],
    stations: () => J.stations.map((s, i) => ({i, z: s.z, r: Math.max(J.re, J.rc) * 1.15, label: s.label, value: `${fmt(s.Tt)} K, ${fmt(s.Pt / 1e6, s.Pt < 1e6 ? 3 : 1)} MPa`})).filter((s) => J.stations[s.i].kind === 'gas'),
    station: () => stationI, setStation: (i) => setStation(i),
    sectionAt: () => ({z: J.stations[stationI].z, r: Math.max(J.re, J.rc) * 1.25, label: J.stations[stationI].label}),
    compare: () => {
      if (!J || !design || !Object.keys(overrides).length) return null;
      design.cut = J.cut;
      const [a, b] = [design.out, J.out];
      return {engine: st.build(design), rows: [['Thrust here, kN', a.thrust_here_N / 1e3, b.thrust_here_N / 1e3, 0], ['Isp here, s', a.isp_here_s, b.isp_here_s, 1], ['Chamber, K', design.Tc, J.Tc, 0], ['Throat, mm', design.rt * 2000, J.rt * 2000, 1], ['Exit, m', design.re * 2, J.re * 2, 2], ['Flow, kg/s', a.mass_flow_kg_s, b.mass_flow_kg_s, 1]]};
    },
  });
  current = parseHash() || GALLERY[0];
  renderEngines();
  load(current).then(() => (calm || ws ? takeOver() : startTour()));
  $('b-play').textContent = paused ? 'Play' : 'Pause';
  requestAnimationFrame(loop);
  // The console's engine. A preset keeps its own hardware; changed or custom inputs borrow the nearest engine's.
  let sent = '';
  const showConsoleEngine = (input, name, preset) => {
    const key = JSON.stringify([input, preset]);
    if (key === sent) return;
    sent = key;
    takeOver();
    const base = GALLERY.find((x) => x.id === preset) ?? GALLERY.find((x) => x.body.propellants === input.propellants && x.body.cycle === input.cycle) ?? GALLERY.find((x) => x.body.propellants === input.propellants) ?? GALLERY[0];
    const same = current?.id === 'console' && current.base === base.id && J;
    const g = {...base, id: 'console', base: base.id, name, sub: `drawn on the ${base.name} layout`, body: input,
      hardware: {...base.hardware, note: `Your engine, drawn on the ${base.name} layout: chambers, injector pattern, turbopump arrangement and shaft speeds are that engine’s.`}};
    overrides = {};
    if (same) {
      current = g;
      return load(g, true);
    }
    return load(g);
  };
  window.LIVE = {showConsoleEngine, inspect, ws, get station() {
    return stationI;
  }, get tier() {
    return tier;
  }, rebuild: () => rebuild(), setTier: (n) => {
    tier = n;
    applyTier();
  }, photo: () => photo, refreshBOM: () => refreshBOM(), setPlay: (i) => {
    playI = i;
    $('s-play').value = i;
  }, setOverride: (k, v) => {
    overrides[k] = v;
    return load(current, true);
  }, setFlow: (m) => {
    flowMode = m;
    st.eng.setFlowColor(m);
    renderFlow();
  }, setWear: (id) => {
    const s = WEAR_STATES.find((x) => x.id === id);
    wearId = s.id;
    st.setWear(s.wear);
    renderWears();
  }, setEnv: (n) => (st.setEnvironment(n), renderEnvs()), st, cam, camTo, get J() {
    return J;
  }, setT: (v) => (t = v), takeOver, select, setLayer, setStation, setCut: (c) => setCutMode(c), setExplode: (v) => {
    explodeTo = explode = v;
    st.eng.setExplode(v);
  }};
}
