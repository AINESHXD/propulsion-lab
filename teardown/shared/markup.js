// Measuring, notes and picture export for the 3D viewers.
//
// Points are taken from the drawn surface under the cursor and stay with the part they were taken on, so they follow
// it when the engine is pulled apart. Distances are the model's: the geometry is representative, and the panel and
// every exported picture say so.
//
// h: {st, ui, pane, store(): object, keep(), selection(): [obj], unit: world units per metre, takeOver, render(jx, jy, s),
//     restore(), title(): {name, sub, lab, fidelity, geometry}, explode(): number}
import {Box3, Vector3} from 'three';
import {renderStill} from './photo.js';

export const MARK_CSS = `
.mk { position: absolute; inset: 0; pointer-events: none !important; }
.mk svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.mk line, .mk path { fill: none; stroke: #e8edf4; stroke-width: 1.2; }
.mk .lead { stroke: rgba(232,237,244,.55); stroke-width: 1; }
.mk .live { stroke-dasharray: 4 3; }
.mk circle { fill: var(--accent-strong); }
.mk .cutp { stroke: var(--accent); stroke-width: 1; fill: var(--accent); fill-opacity: .05; }
.mk-tag { position: absolute; font: 500 11.5px/18px Inter, system-ui, sans-serif; font-variant-numeric: tabular-nums; color: #eef2f7; background: rgba(13,14,17,.9); border: 1px solid rgba(255,255,255,.22); border-radius: 3px; padding: 0 6px; white-space: nowrap; transform: translate(-50%, -50%); }
.mk-tag.note { transform: translate(0, -50%); max-width: 240px; white-space: normal; pointer-events: auto; }
.mk-in { position: absolute; width: 220px; height: 28px; padding: 0 8px; pointer-events: auto; border: 1px solid var(--accent); border-radius: 4px; background: #131418; color: var(--text); font: 13px Inter, system-ui, sans-serif; }
.mk-grab { position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%; border: 1.5px solid var(--accent); background: rgba(13,14,17,.8); pointer-events: auto; cursor: grab; touch-action: none; padding: 0; }
.mk-grab:active { cursor: grabbing; }
.mk-grab::after { content: ''; position: absolute; inset: 6px; border-radius: 50%; background: var(--accent); }
.mk-list { list-style: none; margin: 6px 0 0; padding: 0; font-size: 12px; }
.mk-list li { display: flex; gap: 8px; align-items: baseline; padding: 5px 2px; border-top: 1px solid var(--line); color: var(--text-2); }
.mk-list b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.mk-list small { display: block; color: var(--text-3); font-size: 11px; }
.mk-list div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.mk-list button { color: var(--text-3); padding: 0 4px; }
.mk-list button:hover { color: var(--text); }
.vw select, .vw input[type="number"] { height: 26px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--surface-2); color: var(--text); font: inherit; font-size: 12px; padding: 0 6px; }
body.marking #gl { cursor: crosshair !important; }
body.photo .mk, body.present .mk-grab { display: none; }
.vw .primary { border: 1px solid var(--line-emphasis); background: var(--surface-3); color: var(--text); border-radius: 5px; font-size: 12px; font-weight: 500; padding: 6px 12px; margin-top: 8px; }
.vw .primary:disabled { opacity: .5; }
.vw .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.vw .pair label { display: grid; gap: 3px; font-size: 11px; color: var(--text-3); }
.vw .pair select, .vw .pair input { width: 100%; box-sizing: border-box; }
`;
const UNITS = {mm: [1e3, 'mm'], m: [1, 'm'], in: [1 / 0.0254, 'in']};
const TOOLS = {dist: ['Distance', 2, 'Click two points.'], angle: ['Angle', 3, 'Click three points; the angle is at the second.'], point: ['Position', 1, 'Click a point.'], note: ['Note', 1, 'Click where the note belongs.']};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

export function initMarkup(h) {
  const {st, ui, pane} = h;
  const layer = document.createElement('div');
  layer.className = 'overlay mk';
  layer.innerHTML = '<svg aria-hidden="true"></svg><div></div><div></div>';
  ui.insertBefore(layer, ui.children[1] ?? null);
  const [svg, tags, live] = layer.children;
  let marks = []; // {kind, pts: [{obj, local}], text?}
  let tool = null;
  let taking = [];
  let units = 'mm';

  pane.insertAdjacentHTML('beforeend', `
    <div class="lbl">Measure and note</div>
    <div class="quick" id="mk-tools">${Object.entries(TOOLS).map(([k, t]) => `<button data-t="${k}" aria-pressed="false">${t[0]}</button>`).join('')}<button data-t="size">Size of selection</button></div>
    <div class="quick"><select id="mk-unit" aria-label="Units"><option value="mm">Millimetres</option><option value="m">Metres</option><option value="in">Inches</option></select><button id="mk-clear">Clear all</button></div>
    <p class="hintline" id="mk-hint" aria-live="polite"></p>
    <ul class="mk-list" id="mk-list"></ul>
    <div class="lbl">Save a picture</div>
    <div class="pair"><label>Height<select id="ex-h"><option value="1080">1080 px</option><option value="1440">1440 px</option><option value="2160">2160 px</option></select></label>
    <label>Background<select id="ex-bg"><option value="scene">As shown</option><option value="white">White</option><option value="clear">Transparent</option></select></label></div>
    <label class="layer"><input type="checkbox" id="ex-marks" checked><span>Labels, notes and measurements</span></label>
    <label class="layer"><input type="checkbox" id="ex-title" checked><span>Title strip with source and date</span></label>
    <button class="primary" id="ex-go">Save PNG</button><p class="hintline" id="ex-stat" aria-live="polite"></p>`);
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- numbers
  const fmt = (m) => {
    const [k, u] = UNITS[units];
    const x = (m / h.unit()) * k;
    const d = units === 'm' ? 3 : Math.abs(x) >= 100 ? 0 : 1;
    return `${x.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d})} ${u}`;
  };
  const world = (p) => p.obj.localToWorld(p.local.clone());
  // coordinates a drawing would use: across and up from the engine's centreline, along from its front face
  const coords = (p) => {
    const q = h.toModel ? h.toModel(p) : p;
    return [q.x, q.y, st.tools.box.max.z - q.z];
  };
  const measure = (m) => {
    const p = m.pts.map(world);
    if (m.kind === 'dist') {
      const a = coords(p[0]);
      const b = coords(p[1]);
      return {value: fmt(p[0].distanceTo(p[1])), more: `across ${fmt(b[0] - a[0])}, up ${fmt(b[1] - a[1])}, along ${fmt(b[2] - a[2])}`};
    }
    if (m.kind === 'angle') {
      const u = p[0].clone().sub(p[1]);
      const w = p[2].clone().sub(p[1]);
      return {value: `${((u.angleTo(w) * 180) / Math.PI).toFixed(1)}°`, more: 'at the second point'};
    }
    if (m.kind === 'point') {
      const c = coords(p[0]);
      return {value: `${fmt(c[2])} from the front`, more: `across ${fmt(c[0])}, up ${fmt(c[1])} from the centreline`};
    }
    return {value: m.text, more: ''};
  };

  // ---------------------------------------------------------------- the list and the tools
  const paint = () => {
    for (const b of $('mk-tools').children) if (TOOLS[b.dataset.t]) b.setAttribute('aria-pressed', String(tool === b.dataset.t));
    $('mk-hint').textContent = tool ? `${TOOLS[tool][2]}${taking.length ? ` ${TOOLS[tool][1] - taking.length} to go.` : ''} Esc stops.` : 'Read off the drawn model, whose proportions are representative. Not for manufacture or inspection.';
    document.body.classList.toggle('marking', !!tool);
    $('mk-list').innerHTML = marks.map((m, i) => {
      const r = m.kind === 'size' ? {value: m.text, more: m.more} : measure(m);
      return `<li><div><b>${esc(r.value)}</b><small>${esc(m.kind === 'note' ? 'Note' : m.kind === 'size' ? 'Overall size' : TOOLS[m.kind][0])}${r.more ? `: ${esc(r.more)}` : ''}</small></div><button data-i="${i}" aria-label="Remove ${esc(r.value)}">&times;</button></li>`;
    }).join('');
    $('mk-clear').disabled = !marks.length;
  };
  // a model drawn to no known size has nothing to measure; notes still work
  const unsized = (t) => {
    const why = t !== 'note' && h.noScale?.();
    if (why) $('mk-hint').textContent = why;
    return why;
  };
  const setTool = (t) => {
    h.takeOver();
    if (unsized(t)) return;
    tool = tool === t ? null : t;
    taking = [];
    closeInput();
    paint();
  };
  $('mk-tools').onclick = (e) => {
    const t = e.target.dataset.t;
    if (t === 'size') return size();
    if (t) setTool(t);
  };
  $('mk-unit').onchange = (e) => {
    units = e.target.value;
    marks = marks.filter((m) => m.kind !== 'size' || resize(m));
    paint();
  };
  $('mk-clear').onclick = () => {
    marks = [];
    saveNotes();
    paint();
  };
  $('mk-list').onclick = (e) => {
    if (e.target.dataset.i == null) return;
    marks.splice(Number(e.target.dataset.i), 1);
    saveNotes();
    paint();
  };
  const bounds = (objs) => {
    const b = new Box3();
    for (const o of objs) b.expandByObject(o);
    const s = b.getSize(new Vector3());
    return h.toModelSize ? h.toModelSize(s) : [s.x, s.y, s.z];
  };
  const resize = (m) => {
    const [x, y, z] = bounds(m.objs);
    m.text = `${fmt(z)} long`;
    m.more = `${fmt(x)} across, ${fmt(y)} high`;
    return m;
  };
  const size = () => {
    if (unsized('size')) return;
    const objs = h.selection();
    if (!objs.length) return void ($('mk-hint').textContent = 'Select a part first.');
    marks.push(resize({kind: 'size', pts: [], objs}));
    paint();
  };

  // ---------------------------------------------------------------- notes: typed at the point, kept per engine
  let input = null;
  const closeInput = () => {
    const i = input;
    input = null;
    i?.remove();
  };
  const ask = (pt) => {
    closeInput();
    const p = screen(world(pt));
    if (!p) return;
    input = document.createElement('input');
    input.className = 'mk-in';
    input.maxLength = 140;
    input.setAttribute('aria-label', 'Note text');
    input.placeholder = 'Note, then Enter';
    input.style.left = `${Math.min(innerWidth - 236, p[0] + 14)}px`;
    input.style.top = `${p[1] - 14}px`;
    const me = input;
    me.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') closeInput();
      if (e.key !== 'Enter' || !me.value.trim()) return;
      marks.push({kind: 'note', pts: [pt], text: me.value.trim()});
      closeInput();
      saveNotes();
      paint();
    };
    layer.appendChild(me);
    me.focus({preventScroll: true});
  };
  const saveNotes = () => {
    h.store().notes = marks.filter((m) => m.kind === 'note').map((m) => ({text: m.text, key: h.keyOf(m.pts[0].obj), at: m.pts[0].local.toArray()}));
    h.keep();
  };
  /** the engine was rebuilt: measurements belonged to the old parts, notes find theirs again */
  const rebuilt = () => {
    taking = [];
    marks = (h.store().notes ?? []).map((n) => ({kind: 'note', text: n.text, pts: [{obj: h.objOf(n.key), local: new Vector3(...n.at)}]})).filter((m) => m.pts[0].obj);
    paint();
  };
  /** a click in the view while a tool is on; true if it was used */
  const click = (hit) => {
    if (!tool) return false;
    if (!hit) return true;
    taking.push({obj: hit.obj, local: hit.obj.worldToLocal(hit.point.clone())});
    if (taking.length >= TOOLS[tool][1]) {
      const pts = taking;
      taking = [];
      if (tool === 'note') ask(pts[0]);
      else marks.push({kind: tool, pts});
    }
    paint();
    return true;
  };

  // ---------------------------------------------------------------- drawing
  const v = new Vector3();
  const screen = (p) => {
    v.copy(p).project(st.camera);
    return Math.abs(v.z) > 1 ? null : [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
  };
  let cursor = null;
  addEventListener('pointermove', (e) => (cursor = [e.clientX, e.clientY]));
  let was = '';
  const frame = (extra = '') => {
    let lines = extra;
    let html = '';
    const dot = (p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.8"/>`;
    const seg = (a, b, c = '') => `<line class="${c}" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`;
    const notes = [];
    for (const [i, m] of marks.entries()) {
      if (m.kind === 'size' || m.pts.some((p) => !p.obj.layers.mask)) continue;
      const p = m.pts.map((q) => screen(world(q)));
      if (p.some((q) => !q)) continue;
      if (m.kind === 'note') {
        notes.push({i, m, p: p[0], y: p[0][1] - 26});
        continue;
      }
      lines += p.map(dot).join('') + p.slice(1).map((q, k) => seg(p[k], q)).join('');
      const at = m.kind === 'dist' ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2 - 12] : m.kind === 'angle' ? [p[1][0], p[1][1] - 16] : [p[0][0], p[0][1] - 16];
      html += `<span class="mk-tag" style="left:${at[0].toFixed(1)}px;top:${at[1].toFixed(1)}px">${esc(measure(m).value)}</span>`;
    }
    // notes keep clear of one another down the screen
    notes.sort((a, b) => a.y - b.y);
    notes.forEach((n, k) => {
      if (k && n.y < notes[k - 1].y + 26) n.y = notes[k - 1].y + 26;
      const x = Math.min(innerWidth - 60, n.p[0] + 34);
      lines += dot(n.p) + seg(n.p, [x, n.y], 'lead');
      html += `<span class="mk-tag note" style="left:${x.toFixed(1)}px;top:${n.y.toFixed(1)}px">${esc(n.m.text)}</span>`;
    });
    if (tool && taking.length) {
      const p = taking.map((q) => screen(world(q))).filter(Boolean);
      lines += p.map(dot).join('') + p.slice(1).map((q, k) => seg(p[k], q)).join('');
      if (cursor && p.length && tool !== 'note') lines += seg(p[p.length - 1], cursor, 'live');
    }
    if (lines + html === was) return;
    was = lines + html;
    svg.innerHTML = lines;
    tags.innerHTML = html;
  };

  // ---------------------------------------------------------------- the picture
  // The 3D view is rendered at the size asked for; what the page lays over it is drawn again at that scale.
  const overlay = (g, k, dark) => {
    const line = (e, d) => {
      const cs = getComputedStyle(e);
      g.lineWidth = Math.max(1, parseFloat(cs.strokeWidth) * k);
      g.strokeStyle = dark && !/accent|cutp|on\b|sel/.test(e.getAttribute('class') ?? '') ? '#39424d' : cs.stroke;
      g.stroke(new Path2D(d));
    };
    g.save();
    for (const e of ui.querySelectorAll('.overlay svg *')) {
      if (!e.getClientRects().length || getComputedStyle(e).stroke === 'none' && e.tagName !== 'circle') continue;
      g.setTransform(k, 0, 0, k, 0, 0);
      const a = (n) => e.getAttribute(n);
      if (e.tagName === 'line') line(e, `M${a('x1')} ${a('y1')}L${a('x2')} ${a('y2')}`);
      else if (e.tagName === 'polyline') line(e, `M${a('points').trim().split(/\s+/).join('L')}`);
      else if (e.tagName === 'path') line(e, a('d'));
      else if (e.tagName === 'circle') {
        g.fillStyle = dark ? '#1b2129' : getComputedStyle(e).fill;
        g.fill(new Path2D(`M${a('cx') - a('r')} ${a('cy')}a${a('r')} ${a('r')} 0 1 0 ${2 * a('r')} 0a${a('r')} ${a('r')} 0 1 0 ${-2 * a('r')} 0`));
      }
    }
    for (const e of ui.querySelectorAll('.overlay .tag, .overlay .stn, .overlay .mk-tag, .overlay .dimtxt')) {
      const r = e.getBoundingClientRect();
      if (!r.width) continue;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.fillStyle = dark ? '#ffffff' : 'rgba(13,14,17,.88)';
      g.fillRect(r.left, r.top, r.width, r.height);
      g.lineWidth = 1 / k;
      g.strokeStyle = dark ? '#8a95a3' : 'rgba(255,255,255,.25)';
      g.strokeRect(r.left, r.top, r.width, r.height);
      g.fillStyle = dark ? '#1b2129' : '#eef2f7';
      g.font = '500 11px Inter, system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText(e.textContent, r.left + 6, r.top + r.height / 2, r.width - 8);
    }
    g.restore();
  };
  const strip = (g, w, y, k, bg) => {
    const T = h.title();
    const dark = bg !== 'scene';
    const H = 74 * k;
    g.save();
    g.translate(0, y);
    g.fillStyle = dark ? '#ffffff' : '#0d0f12';
    g.fillRect(0, 0, w, H);
    g.fillStyle = dark ? '#c5ccd5' : '#2a2f37';
    g.fillRect(0, 0, w, Math.max(1, k));
    const text = (s, x, yy, size, color, weight = 400, align = 'left') => {
      g.font = `${weight} ${size * k}px Inter, system-ui, sans-serif`;
      g.fillStyle = color;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      g.fillText(s, x, yy * k);
    };
    const [ink, dim] = dark ? ['#161b22', '#55606e'] : ['#f1f4f8', '#9aa5b3'];
    const L = 20 * k;
    text(T.name, L, 28, 15, ink, 600);
    text([T.sub, T.fidelity].filter(Boolean).join('. '), L, 46, 11, dim);
    text(`Shape: ${T.geometry}`, L, 62, 11, dim);
    text(`DAS LABS ${T.lab}`, w - L, 28, 12, ink, 600, 'right');
    text(`${new Date().toLocaleDateString(undefined, {year: 'numeric', month: 'long', day: 'numeric'})}. Lengths in ${units}`, w - L, 46, 11, dim, 400, 'right');
    // the colour key, when the parts are coloured by what they are
    const key = st.tools.legend.slice(0, 8);
    let x = w - L;
    g.font = `400 ${11 * k}px Inter, system-ui, sans-serif`;
    for (const it of [...key].reverse()) {
      const tw = g.measureText(it.name).width;
      if (x - tw - 16 * k < w * 0.42) break;
      text(it.name, x, 62, 11, dim, 400, 'right');
      x -= tw + 12 * k;
      g.fillStyle = it.color;
      g.fillRect(x, 54 * k, 8 * k, 8 * k);
      x -= 14 * k;
    }
    g.restore();
  };
  const picture = async ({height = 1080, bg = 'scene', marks: withMarks = true, title = true, n = 12} = {}) => {
    // the line drawings paint their own ground
    if (['wireframe', 'blueprint', 'mesh'].includes(st.tools.state.mode)) bg = 'scene';
    const hh = height;
    const w = Math.round((hh * innerWidth) / innerHeight / 2) * 2;
    const k = hh / innerHeight;
    const c = await renderStill({st, w, h: hh, n, bg, draw: (jx, jy) => h.render(jx, jy, k), progress: (i) => ($('ex-stat').textContent = `Rendering ${w} x ${hh}, ${Math.round((100 * i) / n)} %`)});
    h.restore();
    const add = title ? Math.round(74 * k) : 0;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = hh + add;
    const g = out.getContext('2d');
    if (bg === 'white') {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, hh);
    }
    g.drawImage(c, 0, 0);
    if (withMarks) overlay(g, k, bg !== 'scene');
    if (title) strip(g, w, hh, k, bg);
    return out;
  };
  $('ex-go').onclick = async () => {
    const b = $('ex-go');
    b.disabled = true;
    h.takeOver();
    try {
      const c = await picture({height: Number($('ex-h').value), bg: $('ex-bg').value, marks: $('ex-marks').checked, title: $('ex-title').checked});
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      if (!blob) throw new Error('the browser could not encode a picture this large');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${h.title().name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-3d.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('ex-stat').textContent = `Saved ${a.download}, ${c.width} x ${c.height}.`;
    } catch (e) {
      $('ex-stat').textContent = `The picture could not be saved: ${e.message}.`;
    }
    b.disabled = false;
  };
  paint();
  return {click, frame, rebuilt, setTool, screen, picture, live, layer, paint, get tool() {
    return tool;
  }, get marks() {
    return marks;
  }, coords, fmt, stop: () => tool && setTool(tool)};
}
