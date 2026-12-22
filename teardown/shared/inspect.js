// The View panel of the 3D viewers: projection, drawing mode, section planes, context, station planes, the live
// cross-section and the design-point comparison, with their shortcuts and palette commands. The drawing itself is in
// viewtools.js; this file is the controls and the labels.
//
// h: {st, app, side, takeOver, solved(): bool, exploded(): bool, stations(): [{z, label, value}], station(): index,
//     setStation(i), sectionAt(): {z, label, r, centre}, compare?(): {engine, rows} | null, commands(): [...], right}
import '../../app/static/workstation.js';
import {Vector3} from 'three';

const CSS = `
.vw .lbl { margin: 14px 2px 6px; }
.vw .lbl:first-child { margin-top: 2px; }
.vw .quick button[aria-pressed="true"] { color: var(--text); border-color: var(--accent-line); background: var(--accent-soft); }
.vw .plane { display: grid; grid-template-columns: 30px 1fr 40px; gap: 8px; align-items: center; margin-bottom: 5px; }
.vw .plane button { border: 1px solid var(--line-strong); border-radius: 5px; font-size: 11px; padding: 3px 0; color: var(--text-2); }
.vw .plane button[aria-pressed="true"] { color: var(--text); border-color: var(--accent-line); background: var(--accent-soft); }
.vw .plane input { width: 100%; accent-color: var(--accent); }
.vw .plane input:disabled, .vw .plane button:disabled { opacity: .35; }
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
body.has-sec .secbox + * { }
@media (max-width: 980px) { .secbox { display: none; } body.has-sec .rightcol { max-height: 45%; } }
.tabs button { font-size: 11.5px; }
body.present .pl-side, body.present .bottom, body.present .tools, body.present .hint, body.present .tourchip, body.present .mobtabs { display: none !important; }
`;
const MODES = {shaded: 'Shaded', blueprint: 'Blueprint', wireframe: 'Wireframe'};
const CTX = {solid: 'Solid', ghost: 'Ghost', isolate: 'Isolate'};

export function initInspect(h) {
  const {st, side, app} = h;
  const T = st.tools;
  const WS = window.DASWorkstation;
  const css = document.createElement('style');
  css.textContent = CSS;
  document.head.appendChild(css);
  const ui = app.querySelector('.ui');

  // ---------------------------------------------------------------- the panel
  const pane = document.createElement('div');
  pane.id = 'pane-view';
  pane.className = 'vw';
  pane.hidden = true;
  pane.innerHTML = `
    <div class="lbl">Projection</div><div class="quick" id="vw-proj"></div>
    <div class="lbl">Drawing</div><div class="quick" id="vw-mode"></div>
    <div class="lbl">Around the selected part</div><div class="quick" id="vw-ctx"></div>
    <p class="hintline" id="vw-ctxhint">Click a part first, then ghost or isolate it.</p>
    <div class="lbl">Section planes</div><div id="vw-planes"></div>
    <p class="hintline">Hatched faces are cut metal.</p>
    <div class="lbl">Analysis</div>
    <label class="layer" ${h.stations ? '' : 'hidden'}><input type="checkbox" id="vw-stn"><span>Station planes</span></label>
    <label class="layer"><input type="checkbox" id="vw-sec"><span>Live cross-section</span></label>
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
  const setMode = (k) => {
    T.setMode(k);
    sync();
  };
  const setCtx = (k) => {
    T.setContext(k);
    sync();
  };
  syncs.push(group('vw-proj', {persp: 'Perspective', ortho: 'Orthographic'}, () => (T.state.ortho ? 'ortho' : 'persp'), setProj));
  syncs.push(group('vw-mode', MODES, () => T.state.mode, setMode));
  syncs.push(group('vw-ctx', CTX, () => T.state.context, setCtx));

  // three planes: on or off, where along the engine's own bounds, and which side is kept
  for (const [k, name] of [['x', 'X, side to side'], ['y', 'Y, height'], ['z', 'Z, along the axis']]) {
    const row = document.createElement('div');
    row.className = 'plane';
    row.innerHTML = `<button aria-pressed="false" aria-label="Section plane ${name}">${k.toUpperCase()}</button><input type="range" min="0" max="1000" value="500" aria-label="Position of the ${k.toUpperCase()} plane" disabled><button aria-label="Keep the other side of the ${k.toUpperCase()} plane" disabled>Flip</button>`;
    const [on, pos, flip] = row.children;
    on.onclick = () => {
      h.takeOver();
      T.setPlane(k, T.state.planes[k] ? null : {t: pos.value / 1000});
      syncRow();
    };
    pos.oninput = () => {
      h.takeOver();
      T.setPlane(k, {t: pos.value / 1000});
    };
    flip.onclick = () => T.setPlane(k, {flip: !T.state.planes[k].flip});
    const syncRow = () => {
      const p = T.state.planes[k];
      on.setAttribute('aria-pressed', String(!!p));
      pos.disabled = flip.disabled = !p;
      if (p) pos.value = Math.round(p.t * 1000);
    };
    syncs.push(syncRow);
    $('vw-planes').appendChild(row);
  }
  const togglePlane = (k) => {
    T.setPlane(k, T.state.planes[k] ? null : {});
    sync();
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
    if ($(id).closest('[hidden]:not(.vw)')) return;
    $(id).checked = !$(id).checked;
    $(id).dispatchEvent(new Event('change'));
  };
  const cycle = (o, now) => Object.keys(o)[(Object.keys(o).indexOf(now) + 1) % Object.keys(o).length];
  const KEYS = {
    o: ['Perspective or orthographic', () => setProj(T.state.ortho ? 'persp' : 'ortho')],
    b: ['Blueprint', () => setMode(T.state.mode === 'blueprint' ? 'shaded' : 'blueprint')],
    w: ['Wireframe', () => setMode(T.state.mode === 'wireframe' ? 'shaded' : 'wireframe')],
    g: ['Ghost, isolate or show what surrounds the selected part', () => setCtx(cycle(CTX, T.state.context))],
    x: ['Section plane X', () => togglePlane('x')],
    y: ['Section plane Y', () => togglePlane('y')],
    z: ['Section plane Z', () => togglePlane('z')],
    c: ['Live cross-section', () => flick('vw-sec')],
  };
  if (h.stations) KEYS.s = ['Station planes', () => flick('vw-stn')];
  if (h.compare) KEYS.d = ['Compare with the design point', () => flick('vw-base')];
  for (const [k, [what]] of Object.entries(KEYS)) WS.shortcut(k.toUpperCase(), what);
  WS.shortcut('Space', 'Play or pause');
  WS.shortcut('Left, Right', 'Step along the engine');
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || WS.typing(e)) return;
    const a = KEYS[e.key.toLowerCase()];
    if (!a) return;
    h.takeOver();
    a[1]();
  });
  WS.provide(() => [...h.commands(), ...Object.entries(KEYS).map(([k, [name, run]]) => ({group: 'View', name, keys: k.toUpperCase(), run: () => {
    h.takeOver();
    run();
  }}))]);

  return {
    /** after every frame the stage has drawn */
    afterFrame() {
      drawStations();
      if (!sec.hidden && h.solved() && getComputedStyle(sec).display !== 'none') {
        const s = h.sectionAt();
        const r = sec.getBoundingClientRect();
        T.drawSection([r.left + 1, r.top + 27, r.width - 2, r.height - 28], s.z, s.r, s.centre);
        const text = `Section at ${s.label}, looking aft`;
        if (sec.firstChild.textContent !== text) sec.firstChild.textContent = text;
      }
      $('vw-ctxhint').hidden = !!h.selected();
    },
    /** after a new solve has been built */
    solved: () => {
      compare();
      sync();
    },
  };
}
