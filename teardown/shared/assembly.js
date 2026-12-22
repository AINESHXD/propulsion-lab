// The assembly tree, shared by every 3D viewer. It is read from the model itself: every object the engine builder
// tagged as a part becomes an entry, under the layer that holds it, named by the same function that writes the part
// cards. Keys are built from the tag, so what is hidden or selected survives a new solve.
//
// h: {st, box, crumbs, layers: [{id, name}], info(id, meta): {name}, layerOn(id), setLayer(id, on), pick(hit|null), nav, takeOver, onChange}
export const TREE_CSS = `
.tr-find { width: 100%; box-sizing: border-box; height: 28px; padding: 0 9px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--surface-2); color: var(--text); font: inherit; font-size: 12.5px; margin: 0 0 6px; }
.tr-find::placeholder { color: var(--text-3); }
.tr-crumbs { min-height: 18px; margin: 0 2px 4px; font-size: 11.5px; color: var(--text-3); line-height: 1.5; }
.tr-crumbs button { color: var(--text-2); padding: 0; text-decoration: underline; text-decoration-color: var(--line-emphasis); text-underline-offset: 2px; }
.tr-crumbs b { font-weight: 500; color: var(--text); }
.tr-act button:disabled { opacity: .4; cursor: default; }
.tr, .tr ul { list-style: none; margin: 0; padding: 0; }
.tr ul { margin-left: 17px; border-left: 1px solid var(--line); }
.tr-row { display: flex; align-items: center; min-height: 26px; border-radius: 4px; font-size: 12.5px; color: var(--text-2); }
.tr-row:hover { background: rgba(255,255,255,.04); color: var(--text); }
.tr-row.sel { background: var(--accent-soft); color: var(--text); box-shadow: inset 2px 0 0 var(--accent); }
.tr-row.off .tr-name { color: var(--text-4); }
.tr-tw { width: 18px; height: 26px; flex: none; color: var(--text-3); font-size: 10px; transition: transform .12s; }
.tr-tw[aria-expanded="true"] { transform: rotate(90deg); }
.tr-tw.none { visibility: hidden; }
.tr-name { flex: 1; min-width: 0; text-align: left; padding: 4px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tr-n { font-size: 11px; color: var(--text-3); padding-right: 4px; font-variant-numeric: tabular-nums; }
.tr-row input { accent-color: var(--accent); margin: 0 6px 0 2px; flex: none; width: 14px; height: 14px; }
.tr-none { font-size: 12px; color: var(--text-3); padding: 8px 2px; }
@media (prefers-reduced-motion: reduce) { .tr-tw { transition: none; } }
@media (pointer: coarse) { .tr-row { min-height: 36px; } .tr-tw { width: 30px; } .tr-row input { width: 20px; height: 20px; } }
`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

export function initAssembly(h) {
  const {st} = h;
  let parts = []; // {key, id, meta, name, layer, obj}
  let sel = [];
  let state = {hidden: new Set(), iso: null};
  let past = [];
  let future = [];
  const open = new Set();
  let query = '';
  const box = h.box;
  box.innerHTML = `
    <input class="tr-find" type="search" placeholder="Find a part" aria-label="Find a part by name">
    <div class="quick tr-act" role="group" aria-label="Selected parts">
      <button data-a="focus" title="Fly to the selection (F)">Focus</button><button data-a="hide" title="Hide the selection (H)">Hide</button>
      <button data-a="isolate" title="Show only the selection (I)">Isolate</button><button data-a="show" title="Show every part and layer">Show all</button>
      <button data-a="back" title="Undo the last change of visibility">Back</button><button data-a="fwd" title="Redo it">Forward</button>
    </div>
    <div class="tr-crumbs" aria-live="polite"></div>
    <ul class="tr"></ul>`;
  const [find, act, crumbs, list] = box.children;

  const layerOf = (o) => {
    for (let x = o; x; x = x.parent) for (const [id, g] of Object.entries(st.eng.layers)) if (g === x) return id;
    return h.layers[0].id;
  };
  const collect = () => {
    parts = [];
    const count = new Map();
    st.eng.root.traverse((o) => {
      const pk = o.userData.pick;
      if (!pk) return;
      const flat = Object.entries(pk.meta ?? {}).filter(([, v]) => v === null || typeof v !== 'object').map(([k, v]) => `${k}=${v}`).join(',');
      const base = `${pk.id}(${flat})`;
      const n = count.get(base) ?? 0;
      count.set(base, n + 1);
      parts.push({key: `${base}#${n}`, id: pk.id, meta: pk.meta ?? {}, name: h.info(pk.id, pk.meta ?? {}).name, layer: layerOf(o), obj: o});
    });
  };
  const byKey = (k) => parts.find((p) => p.key === k);
  const apply = () => {
    const T = st.tools;
    T.show(st.eng.root, true);
    if (state.iso) {
      T.show(st.eng.root, false);
      for (const p of parts) if (state.iso.has(p.key)) T.show(p.obj, true);
    }
    for (const p of parts) if (state.hidden.has(p.key)) T.show(p.obj, false);
    st.markShadows?.();
    paint();
    h.onChange?.();
  };
  const change = (next) => {
    h.takeOver();
    past.push(state);
    future = [];
    state = next;
    apply();
  };
  const visible = (p) => !state.hidden.has(p.key) && (!state.iso || state.iso.has(p.key));
  const act1 = {
    focus: () => h.nav.focus(sel.map((p) => p.obj)),
    hide: () => {
      if (!sel.length) return;
      const hidden = new Set(state.hidden);
      for (const p of sel) hidden.add(p.key);
      const gone = sel;
      change({...state, hidden});
      if (gone.length) set([]);
    },
    isolate: () => {
      if (!sel.length) return;
      if (state.iso && sel.every((p) => state.iso.has(p.key)) && state.iso.size === sel.length) return change({hidden: new Set(), iso: null});
      const hidden = new Set([...state.hidden].filter((k) => !sel.some((p) => p.key === k)));
      change({hidden, iso: new Set(sel.map((p) => p.key))});
    },
    show: () => {
      for (const l of h.layers) if (!h.layerOn(l.id)) h.setLayer(l.id, true);
      change({hidden: new Set(), iso: null});
    },
    back: () => {
      if (!past.length) return;
      future.push(state);
      state = past.pop();
      apply();
    },
    fwd: () => {
      if (!future.length) return;
      past.push(state);
      state = future.pop();
      apply();
    },
  };
  act.onclick = (e) => act1[e.target.dataset.a]?.();

  // ---------------------------------------------------------------- selection: one part, or several with Ctrl
  let quiet = false;
  const set = (next) => {
    sel = next;
    quiet = true;
    const p = sel[sel.length - 1];
    h.pick(p ? {obj: p.obj, id: p.id, meta: p.meta} : null);
    quiet = false;
    if (sel.length > 1) st.highlight(sel.map((q) => q.obj));
    paint();
    tell();
  };
  const toggle = (ps) => {
    const all = ps.every((p) => sel.includes(p));
    set(all ? sel.filter((p) => !ps.includes(p)) : [...sel.filter((p) => !ps.includes(p)), ...ps]);
  };
  const tell = () => dispatchEvent(new CustomEvent('das:pick', {detail: sel.length ? {name: sel[sel.length - 1].name, id: sel[sel.length - 1].id, meta: sel[sel.length - 1].meta, layer: sel[sel.length - 1].layer, count: sel.length} : null}));
  /** the viewer selected something by another route (a click in the view, a label, the parts list) */
  const follow = (hit) => {
    if (quiet) return;
    sel = hit ? parts.filter((p) => p.obj === hit.obj) : [];
    paint();
    tell();
  };

  // ---------------------------------------------------------------- the list
  const groupsOf = (ps) => {
    const m = new Map();
    for (const p of ps) m.has(p.name) ? m.get(p.name).push(p) : m.set(p.name, [p]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0], undefined, {numeric: true}));
  };
  const row = (ps, name, id, deep) => {
    const on = ps.some(visible);
    return `<div class="tr-row${ps.some((p) => sel.includes(p)) ? ' sel' : ''}${on ? '' : ' off'}" data-k="${esc(id)}">
      <button class="tr-tw${deep ? '' : ' none'}" ${deep ? `aria-expanded="${open.has(id)}" aria-label="Show each ${esc(name)}"` : 'tabindex="-1" aria-hidden="true"'}>&#9656;</button>
      <input type="checkbox" ${on ? 'checked' : ''} aria-label="Show ${esc(name)}"><button class="tr-name" title="${esc(name)}" aria-pressed="${ps.every((p) => sel.includes(p))}">${esc(name)}</button>${ps.length > 1 ? `<span class="tr-n">${ps.length}</span>` : ''}</div>`;
  };
  let rows = new Map();
  let drawn = '';
  const paint = () => {
    const q = query.trim().toLowerCase();
    rows = new Map();
    let html = '';
    for (const L of h.layers) {
      const mine = parts.filter((p) => p.layer === L.id);
      const hits = q ? mine.filter((p) => p.name.toLowerCase().includes(q) || L.name.toLowerCase().includes(q)) : mine;
      if (!hits.length) continue;
      const id = `L:${L.id}`;
      const wide = q || open.has(id);
      html += `<li><div class="tr-row" data-k="${id}"><button class="tr-tw" aria-expanded="${!!wide}" aria-label="Show the parts in ${esc(L.name)}">&#9656;</button><input type="checkbox" id="ly-${L.id}" ${h.layerOn(L.id) ? 'checked' : ''} aria-label="Show ${esc(L.name)}"><button class="tr-name">${esc(L.name)}</button><span class="tr-n">${mine.length}</span></div>`;
      rows.set(id, {layer: L.id, parts: mine});
      if (wide) {
        html += '<ul>';
        for (const [name, ps] of groupsOf(hits)) {
          const gid = `G:${L.id}:${name}`;
          rows.set(gid, {parts: ps});
          html += `<li>${row(ps, name, gid, ps.length > 1)}`;
          if (ps.length > 1 && open.has(gid)) html += `<ul>${ps.map((p, i) => (rows.set(`P:${p.key}`, {parts: [p]}), `<li>${row([p], `${name} ${i + 1}`, `P:${p.key}`, false)}</li>`)).join('')}</ul>`;
          html += '</li>';
        }
        html += '</ul>';
      }
      html += '</li>';
    }
    html ||= `<li class="tr-none">No part is called that in this engine.</li>`;
    if (html !== drawn) {
      const keep = document.activeElement?.closest?.('.tr-row')?.dataset.k;
      const cls = document.activeElement?.className.split(' ')[0];
      list.innerHTML = drawn = html;
      if (keep) list.querySelector(`[data-k="${CSS.escape(keep)}"] ${cls ? `.${cls}` : 'input'}`)?.focus({preventScroll: true});
    }
    const n = sel.length;
    const p = sel[n - 1];
    crumbs.innerHTML = !n ? 'Click a part here or in the view. Ctrl adds to the selection.' : n > 1 ? `<b>${n} parts selected</b>`
      : `<button data-l="${p.layer}">${esc(h.layers.find((l) => l.id === p.layer)?.name)}</button> / <b>${esc(p.name)}</b>`;
    for (const b of act.children) b.disabled = {focus: false, hide: !n, isolate: !n && !state.iso, show: false, back: !past.length, fwd: !future.length}[b.dataset.a];
  };
  find.oninput = () => {
    query = find.value;
    paint();
  };
  crumbs.onclick = (e) => {
    const l = e.target.dataset.l;
    if (l) {
      open.add(`L:${l}`);
      paint();
      list.querySelector(`[data-k="L:${l}"]`)?.scrollIntoView({block: 'nearest'});
    }
  };
  const unfold = (k) => {
    open.has(k) ? open.delete(k) : open.add(k);
    paint();
  };
  list.onclick = (e) => {
    const r = e.target.closest('.tr-row');
    const it = r && rows.get(r.dataset.k);
    if (!it) return;
    if (e.target.closest('.tr-tw')) unfold(r.dataset.k);
    else if (e.target.closest('.tr-name')) {
      h.takeOver();
      if (it.layer) unfold(r.dataset.k);
      else if (e.ctrlKey || e.metaKey) toggle(it.parts);
      else set(sel.length === it.parts.length && it.parts.every((p) => sel.includes(p)) ? [] : it.parts);
    }
  };
  list.onchange = (e) => {
    const it = rows.get(e.target.closest('.tr-row').dataset.k);
    h.takeOver();
    if (it.layer) {
      h.setLayer(it.layer, e.target.checked);
      return paint();
    }
    const hidden = new Set(state.hidden);
    const iso = state.iso && new Set(state.iso);
    for (const p of it.parts) {
      if (e.target.checked) {
        hidden.delete(p.key);
        iso?.add(p.key);
      } else hidden.add(p.key);
    }
    change({hidden, iso});
  };

  return {
    act: act1, set, toggle, follow, paint,
    get parts() {
      return parts;
    },
    get selection() {
      return sel;
    },
    get busy() {
      return state.hidden.size > 0 || !!state.iso;
    },
    /** open the tree at the selection */
    reveal() {
      const p = sel[sel.length - 1];
      if (!p) return;
      open.add(`L:${p.layer}`);
      paint();
      list.querySelector('.tr-row.sel')?.scrollIntoView({block: 'nearest'});
    },
    /** a new model has been built: the same parts stay hidden and selected */
    rebuilt(keep) {
      collect();
      apply();
      const again = keep.map(byKey).filter(Boolean);
      if (again.length) set(again);
      else {
        sel = [];
        paint();
      }
    },
    get keys() {
      return sel.map((p) => p.key);
    },
    /** parts by a test on their tag, for selections that arrive from the console */
    where: (test) => parts.filter((p) => test(p.id, p.meta, p)),
    save: () => ({hidden: [...state.hidden], iso: state.iso && [...state.iso]}),
    load(s) {
      past.push(state);
      state = {hidden: new Set(s?.hidden ?? []), iso: s?.iso ? new Set(s.iso) : null};
      apply();
    },
  };
}
