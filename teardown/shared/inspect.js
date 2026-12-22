// The inspection tools of the 3D viewers, in one place: cameras and the orientation cube (navigate.js), the assembly
// tree (assembly.js), measuring, notes and pictures (markup.js), and here the drawing modes, section planes, station
// planes, live cross-section, design-point comparison, saved views, picture quality, shortcuts, the origin of every
// figure on a part card, and the compact layout used inside the consoles (?embed=ws). The drawing itself is in
// viewtools.js. Nothing here changes a solver input or result.
//
// h, from each viewer:
//   st, app, side, right, top, canvas, cam, camTo, K0, ws, takeOver()     the stage and the page's own pieces
//   solved(), exploded(), selected(), select(hit)                         its state
//   layers, layerOn(id), setLayer(id, on), info(id, meta)                 its parts
//   engine(): {id, name, sub}, home(): {az, el}, faces?, lab, fidelity()  what is on show
//   explode(): number, setExplode(v), render(jx, jy, scale), restore()    the opened engine, and a frame on demand
//   stations?(), station(), setStation(i), sectionAt(), compare?()        the solved stations
//   origin(label, id): kind of figure, geometry: one line on where the shapes come from
//   thermal?(on), quality: {names, get(), set(n | 'auto')}, commands(), unit?, toModel?, toModelSize?
import '../../app/static/workstation.js';
import {Box3, Vector3} from 'three';
import {moduleOf} from './explode.js';
import {MODES as DRAWINGS} from './viewtools.js';
import {NAV_CSS, STANDARD, initNavigate} from './navigate.js';
import {TREE_CSS, initAssembly} from './assembly.js';
import {MARK_CSS, initMarkup} from './markup.js';

const CSS = `
.vw .lbl { margin: 14px 2px 6px; }
.vw .lbl:first-child { margin-top: 2px; }
.vw .quick button[aria-pressed="true"] { color: var(--text); border-color: var(--accent-line); background: var(--accent-soft); }
.vw .plane { border-top: 1px solid var(--line); padding: 5px 0; }
.vw .plane:first-child { border-top: 0; }
.vw .pr { display: grid; grid-template-columns: 58px 1fr 40px; gap: 8px; align-items: center; }
.vw .pn { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 5px; }
.vw .pn label { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--text-3); }
.vw .pn input { flex: 1; width: 100%; min-width: 0; box-sizing: border-box; }
.vw .plane button { border: 1px solid var(--line-strong); border-radius: 5px; font-size: 11px; padding: 4px 0; color: var(--text-2); }
.vw .plane button[aria-pressed="true"] { color: var(--text); border-color: var(--accent-line); background: var(--accent-soft); }
.vw .plane input[type="range"] { width: 100%; accent-color: var(--accent); }
.vw .plane input:disabled, .vw .plane button:disabled { opacity: .35; }
.vw .wide { width: 100%; }
.vw.unsized .pn label:nth-child(-n+2) { display: none; }
.vw .saved { list-style: none; margin: 4px 0 0; padding: 0; }
.vw .saved li { display: flex; border-top: 1px solid var(--line); }
.vw .saved button { font-size: 12px; color: var(--text-2); padding: 5px 4px; text-align: left; }
.vw .saved button:first-child { flex: 1; }
.vw .saved button:hover { color: var(--text); }
.vw .hintline { font-size: 11px; line-height: 1.45; color: var(--text-3); margin: 6px 2px 0; }
.vw table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
.vw th { text-align: right; font-weight: 500; color: var(--text-3); font-size: 10.5px; padding: 3px 0; }
.vw th:first-child, .vw td:first-child { text-align: left; color: var(--text-2); }
.vw td { text-align: right; padding: 3px 0 3px 6px; border-top: 1px solid var(--line); font-family: 'JetBrains Mono', monospace; font-variant-numeric: tabular-nums; }
.vw td:first-child { font-family: inherit; padding-left: 0; }
.stn { position: absolute; transform: translate(-50%, -100%); pointer-events: auto; border: 1px solid var(--line-strong); border-radius: 4px; background: rgba(13, 14, 17, .86); color: var(--text-2); font: 500 11px/18px 'JetBrains Mono', monospace; padding: 0 6px; white-space: nowrap; }
.stn[aria-pressed="true"] { color: var(--text); border-color: var(--accent); z-index: 1; }
.stnsvg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.stnsvg path { fill: none; stroke: rgba(244, 244, 245, .28); stroke-width: 1; }
.stnsvg path.on { stroke: var(--accent); stroke-width: 1.6; fill: var(--accent-soft); }
.secbox { position: absolute; right: 16px; bottom: 16px; width: 300px; height: 226px; border: 1px solid var(--line-strong); border-radius: 10px; pointer-events: none; overflow: hidden; }
.secbox .cap { position: absolute; left: 0; right: 0; top: 0; height: 26px; line-height: 26px; padding: 0 10px; font-size: 11px; color: var(--text-2); background: rgba(13, 14, 17, .92); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
body.has-sec .rightcol { max-height: calc(100% - 330px); }
@media (max-width: 980px) { .secbox { display: none; } body.has-sec .rightcol { max-height: 45%; } }
.tabs button { font-size: 11.5px; }
.ghost { white-space: nowrap; }
/* on a narrow window the cube stands in for the camera buttons */
@media (max-width: 1080px) { body:not(.ws) #g-view, body:not(.ws) .pl-title { display: none; } }
@media (max-width: 700px) { body:not(.ws) .pl-title { display: flex; } }
@media (min-width: 701px) and (max-width: 920px) { body:not(.ws) .brand :is(.brand-mark, .brand-dot, .pill) { display: none; } body:not(.ws) .bar { gap: 8px; padding: 0 10px; } body:not(.ws) .bar .tools { min-width: 0; overflow-x: auto; scrollbar-width: none; gap: 6px; } }
body.present .pl-side, body.present .bottom, body.present .tools, body.present .hint, body.present .tourchip, body.present .mobtabs { display: none !important; }
.ex-how { width: 100%; height: 26px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--surface-2); color: var(--text); font: inherit; font-size: 12px; padding: 0 6px; }
#pane-lay .hintline { font-size: 11px; line-height: 1.45; color: var(--text-3); margin: 0 2px 12px; }
.key { position: absolute; left: 50%; bottom: 76px; transform: translateX(-50%); max-width: min(760px, 70%); display: flex; flex-wrap: wrap; gap: 3px 14px; justify-content: center; padding: 7px 12px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 5px; font-size: 11.5px; color: var(--text-2); }
.key i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; }
.key .ramp { width: 130px; vertical-align: middle; margin: 0 8px; background: linear-gradient(90deg,#0b0723,#51127c,#b63679,#fb8761,#fcfdbf); }
.og { font-style: normal; font: 500 10px Inter, sans-serif; color: var(--text-3); margin-left: 6px; border-bottom: 1px dotted var(--line-emphasis); cursor: help; }
.ogs { margin: 10px 0 0; padding-top: 8px; border-top: 1px solid var(--line); font-size: 11px; line-height: 1.5; color: var(--text-3); }
.ogs b { font-weight: 500; color: var(--text-2); }
.ctxmsg { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; gap: 10px; background: #08090b; color: var(--text-2); font-size: 14px; z-index: 40; }
.ctxmsg button { border: 1px solid var(--line-emphasis); border-radius: 5px; padding: 7px 14px; color: var(--text); justify-self: center; }
/* inside a console the console has the inputs and the results: here only the view and its tools */
body.ws .bar, body.ws .bottom:not(.keep), body.ws .hint, body.ws .tourchip, body.ws .mobtabs, body.ws .cyl, body.ws #tab-eng, body.ws #tab-cyc { display: none !important; }
body.ws .panel { backdrop-filter: none; -webkit-backdrop-filter: none; background: #0f1114; border-radius: 5px; border-color: var(--line-strong); }
body.ws .wsbar { position: absolute; left: 10px; right: 10px; top: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; pointer-events: none; }
body.ws .wsbar > * { pointer-events: auto; }
body.ws .wsbar .tools { margin: 0; flex-wrap: wrap; gap: 6px; }
body.ws .wsbar .ghost { display: none; }
body.ws .seg { background: #0f1114; border-radius: 5px; }
body.ws .seg button { border-radius: 3px; }
body.ws .seg button[aria-pressed="true"] { background: rgba(255,255,255,.12); color: var(--text); }
body.ws .pl-side { display: none; left: 10px; top: 50px; width: 270px; max-height: calc(100% - 62px); }
body.ws .pl-side.open { display: block; }
body.ws .rightcol { right: 10px; top: 104px; width: 270px; max-height: calc(100% - 116px); }
body.ws .key { bottom: 12px; }
body.ws .bottom.keep { bottom: 10px; padding: 6px 12px; }
body.ws .bottom.keep .play { display: none; }
body.ws .bottom.keep ~ .key { bottom: 62px; }
body.ws .secbox { right: 10px; bottom: 10px; width: 260px; height: 200px; border-radius: 5px; }
body.ws .stnbar { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); }
@media (max-width: 700px) {
  body.ws .wsbar { left: 6px; right: 6px; top: 6px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  body.ws .wsbar .tools { flex-wrap: nowrap; width: auto; }
  body.ws .pl-side.open { left: 0; right: 0; width: auto; top: auto; bottom: 0; max-height: 58%; }
  body.ws .rightcol { left: 0; right: 0; width: auto; top: auto; bottom: 0; max-height: 45%; }
  body.ws .cube { transform: scale(.8); transform-origin: 100% 0; }
  body.ws .seg button { padding: 8px 10px; }
}
`;
const CTX = {solid: 'Solid', ghost: 'Ghost'};
const NOTE = {
  mesh: (n) => `${n.toLocaleString()} triangles, drawn for the screen. This is not a CFD or FEA mesh.`,
  alloys: () => 'Colours name the alloy each surface is drawn as. Real engines use many more, chosen by their makers.',
  xray: () => 'Select a part to see it solid inside the rest.',
  thermal: () => 'Gas temperature at each axial position, from the solved cycle. Metal temperatures are not solved.',
};
// where a figure comes from, in the words used across DAS LABS
const ORIGIN = {
  Input: 'set by you, or by the engine chosen', 'Published reference': 'from the engine’s published data', Calculated: 'from the solved cycle and the layout it sizes',
  Estimated: 'an estimate from simplified relations', Assumed: 'a fixed typical value', Representative: 'typical of this kind of engine, not of this one',
};

export function initInspect(h) {
  const {st, side, app} = h;
  const T = st.tools;
  const WS = window.DASWorkstation;
  const css = document.createElement('style');
  css.textContent = CSS + NAV_CSS + TREE_CSS + MARK_CSS;
  document.head.appendChild(css);
  const ui = app.querySelector('.ui');

  // ---------------------------------------------------------------- the panel
  const pane = document.createElement('div');
  pane.id = 'pane-view';
  pane.className = 'vw';
  pane.hidden = true;
  const Q = h.quality;
  pane.innerHTML = `
    <div class="lbl">Camera</div><div class="quick" id="vw-std">${Object.keys(STANDARD).map((k) => `<button data-v="${k}">${k === 'iso' ? 'Isometric' : ({front: 'Front', back: 'Rear', left: 'Left', right: 'Right', top: 'Top', bottom: 'Under', ...h.faces})[k]}</button>`).join('')}</div>
    <div class="quick" id="vw-proj"></div>
    <div class="quick"><button id="vw-fit" title="Frame the whole engine">Fit</button><button id="vw-reset" title="Back to the opening view (R)">Reset</button><button id="vw-save">Save this view</button></div>
    <ul class="saved" id="vw-saved"></ul>
    <div class="lbl">Drawing</div><select class="wide" id="vw-mode" aria-label="Drawing mode">${Object.entries(DRAWINGS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}${h.thermal ? '<option value="thermal">Gas temperature, calculated</option>' : ''}</select>
    <p class="hintline" id="vw-note"></p>
    <div class="lbl">Around the selected part</div><div class="quick" id="vw-ctx"></div>
    <div class="lbl">Section planes</div>
    <div class="quick" id="vw-pre"><button data-p="long">Lengthwise</button><button data-p="flat">Level</button><button data-p="across">Across</button><button data-p="quarter">Quarter</button><button data-p="slice">Slice</button><button data-p="none">Clear</button></div>
    <div id="vw-planes"></div>
    <label class="layer"><input type="checkbox" id="vw-show" checked><span>Draw the planes, with handles</span></label>
    <p class="hintline">Hatched faces are cut solid metal. Thin sheet and pipe is drawn as open surfaces, so those cuts are left unfilled.</p>
    <div class="lbl" ${h.stations || h.sectionAt || h.compare ? '' : 'hidden'}>Analysis</div>
    <label class="layer" ${h.stations ? '' : 'hidden'}><input type="checkbox" id="vw-stn"><span>Station planes</span></label>
    <label class="layer" ${h.sectionAt ? '' : 'hidden'}><input type="checkbox" id="vw-sec"><span>Live cross-section</span></label>
    <div ${h.compare ? '' : 'hidden'}><label class="layer"><input type="checkbox" id="vw-base"><span>Compare with the design point</span></label>
    <div id="vw-delta" aria-live="polite"></div></div>`;
  side.appendChild(pane);
  const $ = (id) => document.getElementById(id);

  const group = (id, items, get, set) => {
    const box = $(id);
    box.innerHTML = '';
    for (const [k, name] of Object.entries(items)) {
      const b = document.createElement('button');
      b.textContent = name;
      b.dataset.k = k;
      b.onclick = () => {
        h.takeOver();
        set(k);
      };
      box.appendChild(b);
    }
    const sync = () => {
      for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.k === get()));
    };
    sync();
    return sync;
  };
  const syncs = [];
  const sync = () => syncs.forEach((f) => f());
  const setProj = (k) => {
    T.setOrtho(k === 'ortho');
    sync();
  };
  const box = document.createElement('div');
  box.className = 'key';
  box.hidden = true;
  ui.appendChild(box);
  let hot = false;
  const triangles = () => {
    let n = 0;
    st.eng?.root.traverse((o) => {
      if (o.isMesh && o.layers.mask && !o.userData.sectionCap) n += ((o.geometry.index ?? o.geometry.attributes.position).count / 3) * (o.isInstancedMesh ? o.count : 1);
    });
    return Math.round(n);
  };
  const paintKey = () => {
    const k = hot ? 'thermal' : T.state.mode;
    $('vw-mode').value = k;
    $('vw-note').textContent = NOTE[k]?.(k === 'mesh' ? triangles() : 0) ?? '';
    const L = T.legend;
    const I = st.eng?.info;
    box.innerHTML = hot && I ? `<span>Gas temperature ${Math.round(I.Tmin)} K<i class="ramp"></i>${Math.round(I.Tmax)} K</span>` : L.slice(0, 18).map((x) => `<span><i style="background:${x.color}"></i>${x.name}</span>`).join('') + (L.length > 18 ? `<span>and ${L.length - 18} more</span>` : '');
    box.hidden = !box.innerHTML;
  };
  const setMode = (k) => {
    const heat = k === 'thermal';
    if (hot !== heat && h.thermal) h.thermal(heat);
    hot = heat;
    T.setMode(heat ? 'shaded' : k);
    paintKey();
    sync();
  };
  $('vw-mode').onchange = (e) => {
    h.takeOver();
    setMode(e.target.value);
  };
  const setCtx = (k) => {
    T.setContext(k);
    sync();
  };
  syncs.push(group('vw-proj', {persp: 'Perspective', ortho: 'Orthographic'}, () => (T.state.ortho ? 'ortho' : 'persp'), setProj));
  syncs.push(group('vw-ctx', CTX, () => T.state.context, setCtx));

  // Four planes: across each axis, and one at any angle. Positions read in millimetres, X and Y from the centreline and
  // Z from the front of the engine.
  const unit = h.unit ?? (() => 1);
  const PL = [['x', 'Side', 'across the engine'], ['y', 'Level', 'by height'], ['z', 'Across', 'along the axis'], ['o', 'Angled', 'at any angle']];
  const mm = (k, p) => {
    const q = k === 'z' ? p.hi - p.at : p.at - (h.centre?.()[k] ?? 0);
    return (q / unit()) * 1000;
  };
  const from = (k, v) => {
    const p = T.state.planes[k];
    const q = (v / 1000) * unit();
    return k === 'z' ? p.hi - q : q + (h.centre?.()[k] ?? 0);
  };
  let lastPlanes = {x: {t: 0.5}};
  const setPlane = (k, opt) => {
    T.setPlane(k, opt);
    const on = Object.entries(T.state.planes).filter(([, p]) => p);
    if (on.length) lastPlanes = Object.fromEntries(on.map(([a, p]) => [a, {t: p.t, flip: p.flip, slab: p.slab, yaw: p.yaw, tilt: p.tilt}]));
    sync();
  };
  const clearPlanes = () => Object.keys(T.state.planes).forEach((k) => T.setPlane(k, null));
  for (const [k, name, what] of PL) {
    const row = document.createElement('div');
    row.className = 'plane';
    row.innerHTML = `<div class="pr"><button aria-pressed="false" aria-label="${name} section plane, ${what}">${name}</button><input type="range" min="0" max="1000" value="500" aria-label="Position of the ${name.toLowerCase()} plane" disabled><button aria-label="Keep the other side of the ${name.toLowerCase()} plane" disabled>Flip</button></div>
      <div class="pn" hidden><label>At<input type="number" step="1" aria-label="${name} plane position in millimetres">mm</label><label>Slice<input type="number" min="0" step="1" aria-label="${name} plane slice thickness in millimetres, 0 for none">mm</label>
      ${k === 'o' ? '<label>Turn<input type="number" step="5" aria-label="Turn of the plane in degrees">°</label><label>Tilt<input type="number" step="5" min="-90" max="90" aria-label="Tilt of the plane in degrees">°</label>' : ''}</div>`;
    const [on, pos, flip] = row.firstChild.children;
    const [at, slab, yaw, tilt] = row.querySelectorAll('.pn input');
    on.onclick = () => {
      h.takeOver();
      setPlane(k, T.state.planes[k] ? null : {t: pos.value / 1000});
    };
    pos.oninput = () => {
      h.takeOver();
      setPlane(k, {t: pos.value / 1000});
    };
    flip.onclick = () => setPlane(k, {flip: !T.state.planes[k].flip});
    at.onchange = () => at.value !== '' && setPlane(k, {at: from(k, Number(at.value))});
    slab.onchange = () => setPlane(k, {slab: Math.max(0, (Number(slab.value) / 1000) * unit())});
    if (yaw) {
      yaw.onchange = () => setPlane(k, {yaw: (Number(yaw.value) * Math.PI) / 180});
      tilt.onchange = () => setPlane(k, {tilt: (Math.max(-90, Math.min(90, Number(tilt.value))) * Math.PI) / 180});
    }
    syncs.push(() => {
      const p = T.state.planes[k];
      on.setAttribute('aria-pressed', String(!!p));
      pos.disabled = flip.disabled = !p;
      row.lastChild.hidden = !p;
      if (!p) return;
      pos.value = Math.round(p.t * 1000);
      if (document.activeElement !== at) at.value = mm(k, p).toFixed(0);
      if (document.activeElement !== slab) slab.value = ((p.slab / unit()) * 1000).toFixed(0);
      if (yaw && document.activeElement !== yaw) yaw.value = ((p.yaw * 180) / Math.PI).toFixed(0);
      if (tilt && document.activeElement !== tilt) tilt.value = ((p.tilt * 180) / Math.PI).toFixed(0);
    });
    $('vw-planes').appendChild(row);
  }
  const togglePlane = (k) => setPlane(k, T.state.planes[k] ? null : {});
  const centred = (k) => ({at: h.centre?.()[k] ?? 0, flip: false, slab: 0});
  const PRE = {
    long: () => setPlane('x', centred('x')), flat: () => setPlane('y', centred('y')), across: () => setPlane('z', {t: 0.5, flip: false, slab: 0}),
    quarter: () => (setPlane('x', centred('x')), setPlane('y', centred('y'))),
    slice: () => setPlane('z', {t: 0.55, flip: false, slab: 0.08 * (T.box.max.z - T.box.min.z)}), none: () => sync(),
  };
  $('vw-pre').onclick = (e) => {
    const k = e.target.dataset.p;
    if (!k) return;
    h.takeOver();
    clearPlanes();
    PRE[k]();
  };
  const clip = () => {
    if (Object.values(T.state.planes).some(Boolean)) return clearPlanes(), sync();
    const again = lastPlanes;
    for (const [k, p] of Object.entries(again)) setPlane(k, p.at === undefined && k === 'x' && !('flip' in p) ? centred('x') : p);
  };
  $('vw-std').onclick = (e) => STANDARD[e.target.dataset.v] && nav.go(...STANDARD[e.target.dataset.v]);
  $('vw-fit').onclick = () => nav.fit();
  $('vw-reset').onclick = () => nav.reset();

  // ---------------------------------------------------------------- what is kept for each engine: views and notes
  const KEY = `das3d:${h.lab}`;
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch { /* first visit, or storage is off */ }
  const store = () => (kept[h.engine()?.id ?? ''] ??= {});
  const keep = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch { /* storage is off or full: the session still works */ }
  };
  const capture = () => ({az: h.camTo.az, el: h.camTo.el, k: h.camTo.k, target: h.camTo.target?.toArray() ?? null, ortho: T.state.ortho, mode: hot ? 'thermal' : T.state.mode, context: T.state.context, explode: h.explode(),
    planes: Object.fromEntries(Object.entries(T.state.planes).map(([k, p]) => [k, p && {t: p.t, flip: p.flip, slab: p.slab, yaw: p.yaw, tilt: p.tilt}])), parts: tree.save()});
  const restore = (s) => {
    h.takeOver();
    nav.go(s.az, s.el);
    nav.aim(s.target ? new Vector3(...s.target) : null);
    h.camTo.k = s.k;
    T.setOrtho(!!s.ortho);
    T.setContext(s.context in CTX ? s.context : 'solid');
    setMode(s.mode ?? 'shaded');
    clearPlanes();
    for (const [k, p] of Object.entries(s.planes ?? {})) if (p) T.setPlane(k, p);
    h.setExplode(s.explode ?? 0);
    tree.load(s.parts);
    sync();
  };
  const paintSaved = () => {
    $('vw-saved').innerHTML = '';
    for (const [i, s] of (store().views ?? []).entries()) {
      const li = document.createElement('li');
      li.innerHTML = '<button></button><button aria-label="Delete this view">&times;</button>';
      li.firstChild.textContent = s.name;
      li.firstChild.onclick = () => restore(s);
      li.lastChild.onclick = () => {
        store().views.splice(i, 1);
        keep();
        paintSaved();
      };
      $('vw-saved').appendChild(li);
    }
  };
  $('vw-save').onclick = () => {
    const v = (store().views ??= []);
    let n = v.length + 1;
    while (v.some((x) => x.name === `View ${n}`)) n++;
    v.push({name: `View ${n}`, ...capture()});
    keep();
    paintSaved();
  };

  // ---------------------------------------------------------------- the tree, the cube, measuring
  const nav = initNavigate({st, cam: h.cam, camTo: h.camTo, K0: h.K0, home: h.home, faces: h.faces, takeOver: h.takeOver, viewName: h.viewName});
  ui.appendChild(nav.box);
  const tree = initAssembly({st, box: $('layers'), layers: h.layers, info: h.info, layerOn: h.layerOn, setLayer: h.setLayer, pick: h.select, nav, takeOver: h.takeOver, onChange: () => paintKey()});
  const marks = initMarkup({st, ui, pane, store, keep, selection: () => tree.selection.map((p) => p.obj), unit, toModel: h.toModel, toModelSize: h.toModelSize, noScale: h.noScale, takeOver: h.takeOver, render: h.render, restore: h.restore,
    keyOf: (o) => tree.parts.find((p) => p.obj === o)?.key, objOf: (k) => tree.parts.find((p) => p.key === k)?.obj,
    title: () => ({...h.engine(), lab: h.lab, fidelity: h.fidelity?.() ?? '', geometry: h.geometry})});
  st.partName = (id) => tree.parts.find((p) => p.id === id)?.name;
  if (Q) {
    pane.insertAdjacentHTML('beforeend', `<div class="lbl">Picture quality</div><select class="wide" id="vw-q" aria-label="Picture quality"><option value="auto">Automatic</option>${Q.names.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select><p class="hintline" id="vw-qn"></p>`);
    let was = 'auto';
    try {
      was = localStorage.getItem('das3d:quality') ?? 'auto';
    } catch { /* storage is off */ }
    if (was !== 'auto' && Q.names[was]) Q.set(Number(was));
    else was = 'auto';
    $('vw-q').value = was;
    $('vw-q').onchange = (e) => {
      Q.set(e.target.value === 'auto' ? 'auto' : Number(e.target.value));
      try {
        localStorage.setItem('das3d:quality', e.target.value);
      } catch { /* storage is off */ }
    };
  }

  // the planes as outlines on the drawing, each with a handle that slides it along its own direction
  const grabs = {};
  const e3 = new Vector3();
  const EDGES = [];
  for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) if (!(i & b)) EDGES.push([i, i | b]);
  const vert = (i) => {
    const B = T.box;
    return new Vector3(i & 1 ? B.max.x : B.min.x, i & 2 ? B.max.y : B.min.y, i & 4 ? B.max.z : B.min.z);
  };
  const outline = (p) => {
    const pts = [];
    for (const [a, b] of EDGES) {
      const A = vert(a);
      const B = vert(b);
      const da = A.dot(p.n) - p.at;
      const db = B.dot(p.n) - p.at;
      if (da * db <= 0 && da !== db) pts.push(A.lerp(B, da / (da - db)));
    }
    if (pts.length < 3) return null;
    const c = pts.reduce((s, q) => s.add(q), new Vector3()).multiplyScalar(1 / pts.length);
    const u = pts[0].clone().sub(c).normalize();
    const w = p.n.clone().cross(u);
    const ang = (q) => Math.atan2(e3.copy(q).sub(c).dot(w), e3.dot(u));
    return {c, pts: pts.map((q) => [ang(q), q]).sort((a, b) => a[0] - b[0]).map((x) => x[1])};
  };
  const grabOf = (k) => (grabs[k] ??= (() => {
    const b = document.createElement('button');
    b.className = 'mk-grab';
    b.setAttribute('aria-label', `Drag to move the ${PL.find((x) => x[0] === k)[1].toLowerCase()} plane. Arrow keys move it too.`);
    let hold = null;
    b.onpointerdown = (e) => {
      const p = T.state.planes[k];
      const o = outline(p);
      const d = 0.05 * (p.hi - p.lo);
      const s0 = o && marks.screen(o.c);
      const s1 = o && marks.screen(o.c.clone().addScaledVector(p.n, d));
      if (!s0 || !s1) return;
      h.takeOver();
      b.setPointerCapture(e.pointerId);
      const dir = [(s1[0] - s0[0]) / d, (s1[1] - s0[1]) / d];
      hold = {x: e.clientX, y: e.clientY, at: p.at, dir, q: Math.max(1e-6, dir[0] ** 2 + dir[1] ** 2)};
    };
    b.onpointermove = (e) => {
      if (hold) setPlane(k, {at: hold.at + ((e.clientX - hold.x) * hold.dir[0] + (e.clientY - hold.y) * hold.dir[1]) / hold.q});
    };
    b.onpointerup = b.onpointercancel = () => (hold = null);
    b.onkeydown = (e) => {
      const s = {ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1}[e.key];
      if (!s) return;
      e.preventDefault();
      e.stopPropagation();
      setPlane(k, {t: Math.min(1, Math.max(0, T.state.planes[k].t + s * (e.shiftKey ? 0.05 : 0.01)))});
    };
    marks.live.appendChild(b);
    return b;
  })());
  // how the engine opens, and dashed lines from where each module sat to where it went
  if ($('explode')) {
    $('explode').insertAdjacentHTML('afterend', `<select class="ex-how" id="ex-how" aria-label="How the engine opens"><option value="all">All modules together</option><option value="turn">One after another</option><option value="one">Only the selected part’s module</option></select>
      <label class="layer"><input type="checkbox" id="ex-guide" checked><span>Lines back to where each module sits</span></label><p class="hintline">Opened positions are for viewing. They are not an assembly procedure.</p>`);
    $('ex-how').onchange = () => {
      h.takeOver();
      setHow();
      if (h.explode() < 0.02) h.setExplode(0.6);
    };
  }
  const setHow = () => {
    const w = st.eng?.explodeHow;
    if (!w || !$('ex-how')) return;
    w.mode = $('ex-how').value;
    w.only = w.mode === 'one' && h.selected() ? moduleOf(st.eng.explodable, h.selected().obj) ?? w.only : null;
    h.reExplode();
  };
  let homes = null;
  const O = new Vector3();
  const guides = () => {
    const X = st.eng?.explodable;
    if (!X || !h.exploded() || !$('ex-guide')?.checked) return '';
    if (homes?.of !== st.eng) {
      const b = new Box3();
      homes = {of: st.eng, at: X.map(({g}) => (b.makeEmpty().expandByObject(g).isEmpty() ? null : g.worldToLocal(b.getCenter(new Vector3()))))};
    }
    let out = '';
    X.forEach(({g}, i) => {
      const c = homes.at[i];
      if (!c || !g.visible || !g.layers.mask || e3.copy(g.position).sub(g.userData.base ?? O).length() < 1e-3) return;
      const to = g.localToWorld(c.clone());
      const from0 = g.parent.localToWorld(e3.clone()).sub(g.parent.localToWorld(new Vector3()));
      const p = marks.screen(to);
      const q = marks.screen(to.clone().sub(from0));
      if (p && q) out += `<line class="lead live" x1="${q[0].toFixed(1)}" y1="${q[1].toFixed(1)}" x2="${p[0].toFixed(1)}" y2="${p[1].toFixed(1)}"/>`;
    });
    return out;
  };
  const drawPlanes = () => {
    let out = guides();
    for (const [k, p] of Object.entries(T.state.planes)) {
      const o = p && $('vw-show').checked && !document.body.classList.contains('photo') ? outline(p) : null;
      const at = o && marks.screen(o.c);
      if (grabs[k] || at) grabOf(k).hidden = !at;
      if (!at) continue;
      const s = o.pts.map((q) => marks.screen(q));
      if (s.every(Boolean)) out += `<path class="cutp" d="M${s.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L')}Z"/>`;
      grabs[k].style.left = `${at[0].toFixed(1)}px`;
      grabs[k].style.top = `${at[1].toFixed(1)}px`;
    }
    return out;
  };

  // ---------------------------------------------------------------- station planes
  const layer = document.createElement('div');
  layer.className = 'overlay';
  layer.innerHTML = '<svg class="stnsvg" aria-hidden="true"></svg><div></div>';
  ui.insertBefore(layer, ui.children[1] ?? null);
  const [svg, tags] = layer.children;
  const v = new Vector3();
  const at = (x, y, z) => {
    v.set(x, y, z).project(st.camera);
    return Math.abs(v.z) > 1 ? null : [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
  };
  // built once per solve; every frame only moves them, so a click always lands on a live button
  let tagKey = '';
  const drawStations = () => {
    const on = $('vw-stn').checked && h.solved() && !h.exploded() && innerWidth > 700;
    layer.style.display = on ? '' : 'none';
    if (!on) return;
    const list = h.stations();
    const key = list.map((s) => s.label + s.z.toFixed(4)).join('|');
    if (key !== tagKey) {
      tagKey = key;
      tags.innerHTML = '';
      svg.innerHTML = '';
      for (const s of list) {
        const b = document.createElement('button');
        b.className = 'stn';
        b.onclick = () => {
          h.takeOver();
          h.setStation(s.i);
        };
        tags.appendChild(b);
        svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      }
    }
    list.forEach((s, n) => {
      const sel = s.i === h.station();
      let d = '';
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const p = at(s.r * Math.cos(a), s.r * Math.sin(a), s.z);
        if (!p) return;
        d += `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      }
      const path = svg.children[n];
      path.setAttribute('d', `${d}Z`);
      path.setAttribute('class', sel ? 'on' : '');
      const b = tags.children[n];
      const p = at(0, s.r, s.z);
      // neighbours that would overlap are stepped up in turn
      b.style.left = `${p[0].toFixed(1)}px`;
      b.style.top = `${(p[1] - 6 - (sel ? 0 : (n % 3) * 21)).toFixed(1)}px`;
      const text = sel ? `${s.i + 1} ${s.label}: ${s.value}` : String(s.i + 1);
      if (b.textContent !== text) b.textContent = text;
      b.setAttribute('aria-pressed', String(sel));
      b.setAttribute('aria-label', `Station ${s.i + 1}, ${s.label}, ${s.value}`);
    });
  };

  // ---------------------------------------------------------------- live cross-section
  const sec = document.createElement('div');
  sec.className = 'secbox';
  sec.hidden = true;
  sec.innerHTML = '<div class="cap"></div>';
  ui.appendChild(sec);
  $('vw-sec').onchange = (e) => {
    h.takeOver();
    sec.hidden = !e.target.checked;
    document.body.classList.toggle('has-sec', e.target.checked);
  };

  // ---------------------------------------------------------------- comparison with the design point
  const compare = () => {
    const want = h.compare && $('vw-base').checked;
    const c = want ? h.compare() : null;
    T.setBaseline(c?.engine ?? null);
    $('vw-delta').innerHTML = !want ? '' : !c ? '<p class="hintline">You are at the design point. Change an input in the Cycle tab to see what moved.</p>'
      : `<table><thead><tr><th scope="col"></th><th scope="col">Design</th><th scope="col">Now</th><th scope="col">Change</th></tr></thead><tbody>${c.rows.map(([n, a, b, dp]) => {
        const d = a ? ((b - a) / Math.abs(a)) * 100 : 0;
        const f = (x) => x.toLocaleString(undefined, {maximumFractionDigits: dp, minimumFractionDigits: dp});
        return `<tr><td>${n}</td><td>${f(a)}</td><td>${f(b)}</td><td>${Math.abs(d) < 0.05 ? '0 %' : `${d > 0 ? '+' : ''}${d.toFixed(1)} %`}</td></tr>`;
      }).join('')}</tbody></table><p class="hintline">Both points are solved by the same model. ${c.engine ? 'The outline is the design point.' : 'The hardware is the same at both, so there is no outline to draw.'}</p>`;
  };
  $('vw-base').onchange = () => {
    h.takeOver();
    compare();
  };

  // ---------------------------------------------------------------- shortcuts and palette
  const flick = (id) => {
    const at = $(id).closest('label');
    if (at.hidden || (at.parentElement !== pane && at.parentElement.hidden)) return;
    $(id).checked = !$(id).checked;
    $(id).dispatchEvent(new Event('change'));
  };
  const click = (id) => () => $(id)?.click();
  const KEYS = {
    f: ['Fly to the selected part, or fit the engine', () => tree.act.focus()],
    h: ['Hide the selected part', () => tree.act.hide()],
    i: ['Show only the selected part, or everything again', () => tree.act.isolate()],
    a: ['Show every part', () => tree.act.show()],
    r: ['Reset the camera', () => nav.reset()],
    c: ['Cut with the last section planes, or clear them', clip],
    e: ['Pull the engine apart, or close it', click('b-explode')],
    l: ['Labels', click('b-labels')],
    m: ['Measure a distance', () => marks.setTool('dist')],
    n: ['Write a note on a part', () => marks.setTool('note')],
    o: ['Perspective or orthographic', () => setProj(T.state.ortho ? 'persp' : 'ortho')],
    b: ['Line drawing', () => setMode(T.state.mode === 'blueprint' ? 'shaded' : 'blueprint')],
    w: ['Wireframe', () => setMode(T.state.mode === 'wireframe' ? 'shaded' : 'wireframe')],
    g: ['Ghost what surrounds the selected part', () => setCtx(T.state.context === 'ghost' ? 'solid' : 'ghost')],
    x: ['Side section plane', () => togglePlane('x')],
    y: ['Level section plane', () => togglePlane('y')],
    z: ['Section plane across the axis', () => togglePlane('z')],
  };
  if (h.sectionAt) KEYS.v = ['Live cross-section', () => flick('vw-sec')];
  if (h.stations) KEYS.s = ['Station planes', () => flick('vw-stn')];
  if (h.compare) KEYS.d = ['Compare with the design point', () => flick('vw-base')];
  const STD = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso'];
  for (const [k, [what]] of Object.entries(KEYS)) WS.shortcut(k.toUpperCase(), what);
  WS.shortcut('1 to 7', 'Front, rear, left, right, top, under, isometric');
  WS.shortcut('Esc', 'Stop measuring, or clear the selection');
  WS.shortcut('Shift + drag', 'Slide the view; the right button does the same');
  WS.shortcut('Space', 'Play or pause');
  WS.shortcut('Left, Right', 'Step along the engine');
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || WS.typing(e)) return;
    if (e.key === 'Escape' && marks.tool) {
      // the first Escape puts the tool down, the next clears the selection
      marks.stop();
      return e.stopImmediatePropagation();
    }
    const std = STANDARD[STD[Number(e.key) - 1]];
    if (std) return nav.go(...std);
    const a = KEYS[e.key.toLowerCase()];
    if (!a) return;
    h.takeOver();
    a[1]();
  }, true);
  WS.provide(() => [...h.commands(), ...Object.entries(DRAWINGS).map(([k, name]) => ({group: 'Drawing', name, run: () => (h.takeOver(), setMode(k))})),
    ...STD.map((k, i) => ({group: 'Camera', name: k === 'iso' ? 'Isometric' : `${nav.names[k]} view`, keys: String(i + 1), run: () => nav.go(...STANDARD[k])})),
    ...tree.parts.map((p) => ({group: 'Part', name: p.name, run: () => (h.takeOver(), tree.set([p]), tree.act.focus())})).filter((c, i, all) => all.findIndex((d) => d.name === c.name) === i),
    ...Object.entries(KEYS).map(([k, [name, run]]) => ({group: 'View', name, keys: k.toUpperCase(), run: () => {
    h.takeOver();
    run();
  }}))]);

  // ---------------------------------------------------------------- where each figure on a part card comes from
  const card = (el) => {
    const hit = h.selected();
    if (!hit || !el) return;
    const used = new Set();
    for (const dt of el.querySelectorAll('.pbody > dl > dt')) {
      const kind = h.origin?.(dt.textContent, hit.id) ?? 'Calculated';
      used.add(kind);
      dt.insertAdjacentHTML('beforeend', `<i class="og" title="${kind}: ${ORIGIN[kind]}">${kind === 'Published reference' ? 'Published' : kind}</i>`);
    }
    el.querySelector('.pbody')?.insertAdjacentHTML('beforeend', `<p class="ogs">${[...used].map((k) => `<b>${k}</b>: ${ORIGIN[k]}. `).join('')}<b>Shape</b>: ${h.geometry}</p>`);
  };

  // ---------------------------------------------------------------- inside a console
  if (h.ws) {
    document.body.classList.add('ws');
    const bar = document.createElement('div');
    bar.className = 'wsbar';
    const panes = document.createElement('div');
    panes.className = 'seg';
    panes.setAttribute('role', 'group');
    panes.setAttribute('aria-label', 'Panels');
    for (const [id, name] of [['lay', 'Assembly'], ['view', 'Inspect']]) {
      const b = document.createElement('button');
      b.textContent = name;
      b.dataset.p = id;
      b.onclick = () => {
        const on = side.classList.contains('open') && !$(`pane-${id}`).hidden;
        side.classList.toggle('open', !on);
        if (!on) $(`tab-${id}`).click();
        paintPanes();
      };
      panes.appendChild(b);
    }
    const paintPanes = () => {
      for (const b of panes.children) b.setAttribute('aria-pressed', String(side.classList.contains('open') && !$(`pane-${b.dataset.p}`).hidden));
    };
    side.addEventListener('click', paintPanes);
    paintPanes();
    const play = document.createElement('div');
    play.className = 'seg';
    play.appendChild($('b-play'));
    bar.append(panes, h.top.querySelector('.tools'), play);
    ui.appendChild(bar);
    h.bar = bar;
  }
  /** the part of the frame the panels leave free, when inside a console */
  const freeArea = () => {
    const [W, H] = [innerWidth, innerHeight];
    const small = W <= 700;
    const box1 = (e) => e.getBoundingClientRect();
    const l = !small && side.classList.contains('open') ? box1(side).right : 0;
    const cardOn = [...h.right.children].some((e) => e.getClientRects().length);
    const rt = !small && cardOn ? W - box1(h.right).left : 0;
    const t = box1(h.bar).bottom;
    const sheet = small && (side.classList.contains('open') ? box1(side) : cardOn ? box1(h.right) : null);
    const b = sheet ? H - sheet.top : 0;
    return {sx: (l - rt) / 2, sy: (t - b) / 2, fill: Math.max(W / Math.max(120, W - l - rt), H / Math.max(120, H - t - b)), l, rt, t, b};
  };
  // the page around the frame pauses it while it is off screen (same origin only)
  addEventListener('message', (e) => {
    if (e.origin === location.origin && e.data && typeof e.data.hold === 'boolean') st.hold = e.data.hold;
  });
  // The browser can take the graphics context away (a driver restart, too many tabs). Say so, and pick up again when
  // it comes back.
  const lost = document.createElement('div');
  lost.className = 'ctxmsg';
  lost.hidden = true;
  lost.setAttribute('role', 'alert');
  lost.innerHTML = '<span>The browser has paused the graphics. The model comes back by itself when it lets go.</span><button>Reload the model</button>';
  lost.lastChild.onclick = () => location.reload();
  app.appendChild(lost);
  h.canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    st.hold = true;
    lost.hidden = false;
  });
  h.canvas.addEventListener('webglcontextrestored', () => {
    st.restore?.();
    st.hold = false;
    lost.hidden = true;
    poke();
  });
  h.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // With the engine stopped and nothing being touched, there is nothing new to draw
  let stir = performance.now();
  const poke = () => (stir = performance.now());
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input', 'change', 'click', 'resize', 'das:pick', 'message']) addEventListener(ev, poke, {capture: true, passive: true});
  const settled = () => Math.abs(h.cam.az - h.camTo.az) + Math.abs(h.cam.el - h.camTo.el) + Math.abs(h.cam.k - h.camTo.k) < 1e-3;

  // when the frames are drawn by hand
  const again = {parts: []};
  return {
    /** after every frame the stage has drawn */
    afterFrame(fa) {
      nav.frame(fa ?? {rt: 0, t: 0});
      drawStations();
      marks.frame(drawPlanes());
      if (!sec.hidden && h.solved() && getComputedStyle(sec).display !== 'none') {
        const s = h.sectionAt();
        const r = sec.getBoundingClientRect();
        T.drawSection([r.left + 1, r.top + 27, r.width - 2, r.height - 28], s.z, s.r, s.centre);
        const text = `Section at ${s.label}, looking aft`;
        if (sec.firstChild.textContent !== text) sec.firstChild.textContent = text;
      }
    },
    /** after a new solve has been built */
    solved: () => {
      tree.rebuilt(again.parts);
      again.parts = [];
      if (hot) h.thermal(true);
      pane.classList.toggle('unsized', !!h.noScale?.());
      setHow();
      T.state.mode !== 'shaded' && T.setMode(T.state.mode);
      marks.rebuilt();
      compare();
      paintSaved();
      paintKey();
      sync();
      poke();
    },
    /** before the model is replaced: remember what was selected */
    leaving: () => (again.parts = tree.keys),
    /** a click in the view: a measuring point, an addition to the selection, or a new selection */
    click(hit, e) {
      if (marks.click(hit)) return;
      if (e && (e.ctrlKey || e.metaKey)) {
        const p = hit && tree.parts.find((q) => q.obj === hit.obj);
        if (p) tree.toggle([p]);
      } else h.select(hit);
    },
    selected: (hit) => {
      tree.follow(hit);
      if ($('ex-how')?.value === 'one') setHow();
      paintKey();
    },
    card, nav, tree, marks, setMode, clip, capture, restore, freeArea, poke, setPlane,
    get busy() {
      return tree.busy || !!marks.tool || marks.marks.length > 0 || hot;
    },
    idle: (paused) => paused && performance.now() - stir > 1500 && settled(),
  };
}
