/* The workspace shell shared by the three laboratories: top bar, input panel, central views, results panel, analysis
   panel, status bar, layouts, projects, undo. It moves the page's own elements into place at run time, so every control
   keeps its id and its handlers, the solvers' code does not know the shell exists, and a browser without JavaScript
   still gets the plain page. A lab describes itself in ds/lab-<name>.js and calls DASWorkspace.mount(). */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.filter((x) => x != null));
    return e;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const store = {
    get(k, d) {
      try {
        const v = JSON.parse(localStorage.getItem(k));
        return v ?? d;
      } catch {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch {
        return false; // storage full or blocked: the caller says so, the work itself is untouched
      }
    },
  };
  const icon = {
    undo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H7"/></svg>',
    redo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.5 3 3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h3"/></svg>',
    max: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"/></svg>',
    split: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1"/><path d="M8 3v10"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    left: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4 6 8l4 4"/></svg>',
    right: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg>',
    down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',
  };
  const LIMITS = {l: [250, 520], r: [250, 620], b: [140, 640]};
  const PRESETS = {
    explore: {label: 'Explore', note: 'Larger view, essentials only', l: 290, r: 290, b: 250, lo: true, ro: true, bo: false, density: 'comfortable', split: null},
    engineering: {label: 'Engineering', note: 'Every panel, compact', l: 310, r: 320, b: 260, lo: true, ro: true, bo: true, density: 'compact', split: null},
    research: {label: 'Research', note: 'Two views, tall analysis', l: 280, r: 310, b: 340, lo: true, ro: true, bo: true, density: 'compact', split: 'auto'},
    presentation: {label: 'Presentation', note: 'The view and the results', l: 290, r: 330, b: 260, lo: false, ro: true, bo: false, density: 'comfortable', split: null},
  };
  const SCHEMA = 1;
  const LAB_NAMES = {propulsion: 'PropulsionLab', piston: 'PistonLab', thrust: 'ThrustLab'};

  // ---------------------------------------------------------------- small shared widgets
  let toastEl = null;
  const toast = (text, actions = [], ms = 3200) => {
    toastEl?.remove();
    const t = (toastEl = el('div', {class: 'wk-toast', role: 'status'}, el('span', {}, text)));
    for (const [label, run] of actions) t.append(el('button', {class: 'wk-btn line', type: 'button', onclick: () => (t.remove(), run())}, label));
    document.body.append(t);
    if (ms) setTimeout(() => t.remove(), ms);
  };
  /** items: [{label, note, keys, checked, radio, disabled, href, run}] | {heading} | '-' */
  const openMenu = (btn, items) => {
    const old = $('.wk-menu');
    if (old) {
      const same = old.owner === btn;
      old.shut();
      if (same) return;
    }
    const m = el('div', {class: 'wk-menu', role: 'menu', 'aria-label': btn.getAttribute('aria-label') || btn.textContent.trim()});
    for (const it of items) {
      if (it === '-') m.append(el('hr'));
      else if (it.heading) m.append(el('h3', {role: 'presentation'}, it.heading));
      else {
        const b = el(it.href ? 'a' : 'button', {type: it.href ? null : 'button', href: it.href, tabindex: '-1', 'aria-disabled': it.disabled ? 'true' : null,
          role: it.checked == null ? 'menuitem' : it.radio ? 'menuitemradio' : 'menuitemcheckbox', 'aria-checked': it.checked == null ? null : String(!!it.checked)},
        el('span', {}, it.label), it.keys ? el('kbd', {}, it.keys) : it.note ? el('small', {}, it.note) : null);
        if (!it.href) b.onclick = () => {
          if (it.disabled) return;
          m.shut();
          it.run();
        };
        m.append(b);
      }
    }
    m.owner = btn;
    m.shut = (focus = true) => {
      m.remove();
      btn.setAttribute('aria-expanded', 'false');
      removeEventListener('pointerdown', away, true);
      if (focus) btn.focus({preventScroll: true});
    };
    const away = (e) => {
      if (!m.contains(e.target) && !btn.contains(e.target)) m.shut(false);
    };
    m.onkeydown = (e) => {
      const list = [...m.querySelectorAll('[role^=menuitem]')];
      const i = list.indexOf(document.activeElement);
      const go = {ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1}[e.key];
      e.stopPropagation();
      if (go != null) {
        e.preventDefault();
        list[go].focus();
      } else if (e.key === 'Escape' || e.key === 'Tab') m.shut();
    };
    document.body.append(m);
    const r = btn.getBoundingClientRect();
    m.style.left = `${clamp(r.left, 6, innerWidth - m.offsetWidth - 6)}px`;
    m.style.top = `${r.bottom + 4 + m.offsetHeight > innerHeight ? Math.max(6, r.top - m.offsetHeight - 4) : r.bottom + 4}px`;
    btn.setAttribute('aria-expanded', 'true');
    addEventListener('pointerdown', away, true);
    m.querySelector('[role^=menuitem]')?.focus({preventScroll: true});
  };
  const dialog = (title, body, buttons = []) => {
    const d = el('dialog', {class: 'wk-dlg', 'aria-label': title});
    const shut = () => {
      d.close();
      d.remove();
    };
    d.append(el('header', {}, el('h2', {}, title), el('button', {class: 'wk-btn', type: 'button', 'aria-label': 'Close', html: icon.close, onclick: shut})), el('div', {class: 'in'}, body));
    if (buttons.length) d.append(el('footer', {}, ...buttons.map(([label, run, solid]) => el('button', {class: `wk-btn ${solid ? 'solid' : 'line'}`, type: 'button', onclick: () => run() !== false && shut()}, label))));
    d.addEventListener('close', () => d.remove());
    d.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(d);
    d.showModal();
    return {d, shut};
  };
  const download = (name, text, type) => {
    const a = el('a', {href: URL.createObjectURL(new Blob([text], {type})), download: name});
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  const fmtN = (v, d) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-GB', {minimumFractionDigits: d ?? 0, maximumFractionDigits: d ?? 2}));

  // ---------------------------------------------------------------- mount
  function mount(cfg) {
    const K = `das.${cfg.lab}.`;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const typing = (e) => e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]');

    /** Moves an element in. `mirror` is the page's own container: the lab's code still hides and shows that container,
        so the moved piece copies its visibility. */
    const place = (spec, into) => {
      const s = typeof spec === 'string' ? {sel: spec} : spec;
      const nodes = s.node ? [s.node] : s.all ? [...document.querySelectorAll(s.sel)] : [$(s.sel)].filter(Boolean);
      for (const n of nodes) {
        const from = s.mirror && $(s.mirror);
        if (!from) {
          into.append(n);
          continue;
        }
        const w = el('div', {class: 'wk-mirror'}, n);
        const sync = () => (w.hidden = from.hidden || from.classList.contains('hidden'));
        new MutationObserver(sync).observe(from, {attributes: true, attributeFilter: ['hidden', 'class']});
        sync();
        into.append(w);
      }
    };

    if (window.DASStudy) cfg.views.splice(cfg.views.findIndex((v) => v.group === 'Reference'), 0, {id: 'study', label: 'Notebook', nodes: [{node: window.DASStudy.node}]});
    // ---- layout state
    const DEF = {preset: 'engineering', view: cfg.views[0].id, tab: cfg.analysis[0].id, max: null, swap: false, ...PRESETS.engineering, ...(cfg.layout ?? {})};
    const L = {...DEF, ...store.get(`${K}layout`, {})};
    if (!cfg.views.some((v) => v.id === L.view)) L.view = DEF.view;
    if (!cfg.analysis.some((v) => v.id === L.tab)) L.tab = DEF.tab;
    L.max = null;
    // what the address asks for is shown, but does not become the reader's saved layout until they change it themselves
    const E = window.DASEngines ?? {asked: {}, notes: [], list: {}, open: null, find: async () => null, unchanged: () => false};
    const lent = {};
    const lend = (o) => {
      for (const [k, v] of Object.entries(o)) if (!(k in lent)) lent[k] = [v, L[k]];
      Object.assign(L, o);
    };
    if (E.asked.layout) {
      if (PRESETS[E.asked.layout]) {
        const {label, note, split, ...p} = PRESETS[E.asked.layout];
        lend({...p, preset: E.asked.layout, split: null});
      } else E.notes.push(`There is no layout called ${E.asked.layout}. Your own is shown.`);
    }
    if (E.asked.view) {
      if (cfg.views.some((v) => v.id === E.asked.view)) lend({view: E.asked.view});
      else E.notes.push(`${cfg.name} has no view called ${E.asked.view}.`);
    }

    const root = el('div', {class: 'wk', 'data-lab': cfg.lab});
    const top = el('header', {class: 'wk-top'});
    const left = el('section', {class: 'wk-pane wk-left', 'aria-label': 'Inputs'});
    const mid = el('div', {class: 'wk-mid'});
    const center = el('main', {class: 'wk-pane wk-center', 'aria-label': 'Views'});
    const bottom = el('section', {class: 'wk-pane wk-bottom', 'aria-label': 'Analysis'});
    const right = el('section', {class: 'wk-pane wk-right', 'aria-label': 'Results'});
    const status = el('footer', {class: 'wk-status'});
    const dock = el('nav', {class: 'wk-dock', 'aria-label': 'Panels'});
    const panes = {l: left, r: right, b: bottom};
    // the panes sit in the document while they are filled, so a piece can be taken out of one that was already moved
    const hold = el('div', {hidden: true}, left, center, bottom, right);
    document.body.append(hold);

    // ---- side panels
    const sideHead = (title, k, ic) => el('div', {class: 'wk-head'}, el('h2', {}, title),
      el('button', {class: 'wk-btn wide-only', type: 'button', 'aria-label': `Hide ${title.toLowerCase()}`, title: `Hide ${title.toLowerCase()}`, html: ic, onclick: () => toggle(k)}),
      ...sheetButtons(k));
    const sheetButtons = (k) => [
      el('button', {class: 'wk-btn narrow-only', type: 'button', onclick: (e) => {
        const on = panes[k].classList.toggle('tall');
        e.currentTarget.textContent = on ? 'Shorter' : 'Taller';
        nudge();
      }}, 'Taller'),
      el('button', {class: 'wk-btn narrow-only', type: 'button', 'aria-label': 'Close panel', html: icon.close, onclick: () => sheet(null)})];
    const lScroll = el('div', {class: 'wk-scroll', tabindex: '-1'});
    const rScroll = el('div', {class: 'wk-scroll', tabindex: '-1'});
    left.append(sideHead('Inputs', 'l', icon.left), lScroll);
    right.append(sideHead('Results', 'r', icon.right), rScroll);
    cfg.left.forEach((s) => place(s, lScroll));
    cfg.right.forEach((s) => place(s, rScroll));

    // ---- views: a few always on show, the rest behind two menus
    const views = {};
    const viewBox = el('div', {class: 'wk-views'});
    center.append(viewBox);
    const tabs = el('div', {class: 'wk-tabs', role: 'tablist', 'aria-label': 'Views'});
    const groups = {};
    for (const v of cfg.views) {
      const box = el('div', {class: `wk-view ${v.fill ? 'fill' : ''}`, id: `wk-v-${v.id}`, role: 'tabpanel', 'aria-label': v.label});
      const into = v.doc ? el('div', {class: 'wk-doc'}) : box;
      if (v.doc) box.append(into);
      viewBox.append(box);
      (v.nodes ?? []).forEach((s) => place(s, into));
      views[v.id] = {...v, box};
      if (v.group) (groups[v.group] ??= []).push(v);
      else tabs.append((views[v.id].btn = el('button', {class: 'wk-btn', type: 'button', role: 'tab', 'aria-controls': box.id, onclick: () => show(v.id)}, v.label)));
    }
    for (const [g, list] of Object.entries(groups)) {
      const b = el('button', {class: 'wk-btn', type: 'button', role: 'tab', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(b, list.map((v) => ({label: v.label, note: v.note, radio: true, checked: L.view === v.id, run: () => show(v.id)})))});
      list.forEach((v) => (views[v.id].btn = b));
      b.dataset.group = g;
      tabs.append(b);
    }
    tabs.addEventListener('keydown', (e) => {
      const list = [...tabs.children];
      const i = list.indexOf(document.activeElement);
      const d = {ArrowRight: 1, ArrowLeft: -1}[e.key];
      if (d && i >= 0) {
        e.preventDefault();
        list[(i + d + list.length) % list.length].focus();
      }
    });
    const splitBtn = el('button', {class: 'wk-btn wide-only', type: 'button', 'aria-label': 'Split view', title: 'Show a second view beside this one', html: icon.split, onclick: () => {
      if (L.split) return setSplit(null);
      openMenu(splitBtn, [{heading: 'Show beside this view'}, ...cfg.views.filter((v) => v.id !== L.view && !v.doc).map((v) => ({label: v.label, run: () => setSplit(v.id)}))]);
    }});
    const maxBtn = (k, name) => el('button', {class: 'wk-btn wide-only', type: 'button', 'aria-pressed': 'false', 'aria-label': `Maximise ${name}`, title: `Maximise ${name}`, html: icon.max, onclick: () => maximise(L.max === k ? null : k)});
    const maxC = maxBtn('c', 'the view');
    const maxB = maxBtn('b', 'the analysis panel');
    // the list of named engines, one press from every view; the project menu holds it too
    const engBtn = cfg.engineButton && cfg.openEngine ? el('button', {class: 'wk-btn wk-open', type: 'button', 'aria-haspopup': 'dialog', title: 'Open a named engine', onclick: () => pickEngine()}, 'Engines') : null;
    center.append(el('div', {class: 'wk-head'}, tabs, ...(engBtn ? [engBtn] : []), splitBtn, maxC));
    center.prepend(center.lastChild);

    // ---- analysis panel
    const bTabs = el('div', {class: 'wk-tabs', role: 'tablist', 'aria-label': 'Analysis'});
    const bScroll = el('div', {class: 'wk-scroll', tabindex: '-1'});
    bottom.append(bScroll);
    const an = {};
    for (const t of cfg.analysis) {
      const box = el('div', {class: 'wk-tab', id: `wk-a-${t.id}`, role: 'tabpanel', 'aria-label': t.label});
      bScroll.append(box);
      (t.nodes ?? []).forEach((s) => place(s, box));
      const btn = el('button', {class: `wk-btn ${t.cls ?? ''}`, type: 'button', role: 'tab', 'aria-controls': box.id, onclick: () => showTab(t.id)}, t.label);
      bTabs.append(btn);
      an[t.id] = {...t, box, btn};
    }
    bottom.prepend(el('div', {class: 'wk-head'}, bTabs, maxB, el('button', {class: 'wk-btn wide-only', type: 'button', 'aria-label': 'Hide analysis', title: 'Hide analysis', html: icon.down, onclick: () => toggle('b')}), ...sheetButtons('b')));

    // ---- splitters: pointer, arrow keys, Enter or double click to fold
    const splitter = (k, label, vertical) => {
      const s = el('div', {class: `wk-splitter wk-split-${k}`, role: 'separator', tabindex: '0', 'aria-label': label, 'aria-orientation': vertical ? 'vertical' : 'horizontal', 'aria-controls': `wk-p-${k}`});
      panes[k].id = `wk-p-${k}`;
      const sign = () => (k === 'l' ? 1 : -1) * (L.swap && k !== 'b' ? -1 : 1);
      const set = (v) => {
        L[k] = Math.round(clamp(v, ...LIMITS[k]));
        L[`${k}o`] = true;
        apply();
      };
      s.onpointerdown = (e) => {
        s.setPointerCapture(e.pointerId);
        const p0 = vertical ? e.clientX : e.clientY;
        const v0 = L[`${k}o`] ? L[k] : 0;
        s.classList.add('drag');
        root.classList.add('dragging');
        s.onpointermove = (m) => {
          const v = v0 + sign() * ((vertical ? m.clientX : m.clientY) - p0);
          if (v < LIMITS[k][0] * 0.5) {
            if (L[`${k}o`]) {
              L[`${k}o`] = false;
              apply();
            }
          } else set(v);
        };
        s.onpointerup = s.onpointercancel = () => {
          s.onpointermove = null;
          s.classList.remove('drag');
          root.classList.remove('dragging');
          keep();
        };
      };
      s.ondblclick = () => toggle(k);
      s.onkeydown = (e) => {
        const step = e.shiftKey ? 64 : 16;
        const d = {ArrowRight: vertical && step, ArrowLeft: vertical && -step, ArrowDown: !vertical && step, ArrowUp: !vertical && -step}[e.key];
        if (d) set(L[k] + sign() * d);
        else if (e.key === 'Home') set(LIMITS[k][0]);
        else if (e.key === 'End') set(LIMITS[k][1]);
        else if (e.key === 'Enter') toggle(k);
        else return;
        e.preventDefault();
        e.stopPropagation();
        keep();
      };
      return s;
    };
    const sl = splitter('l', 'Resize inputs', true);
    const sr = splitter('r', 'Resize results', true);
    const sb = splitter('b', 'Resize analysis', false);
    mid.append(center, sb, bottom);
    const body = el('div', {class: 'wk-body'}, left, sl, mid, sr, right);

    // ---- applying the layout
    const narrow = () => innerWidth < 900;
    const keep = () => {
      const {max, ...rest} = L;
      for (const [k, [v, own]] of Object.entries(lent)) if (rest[k] === v) rest[k] = own;
      store.set(`${K}layout`, rest);
    };
    const ease = () => {
      root.classList.add('animate');
      setTimeout(() => {
        root.classList.remove('animate');
        nudge();
      }, 340);
    };
    function apply() {
      const n = narrow();
      const only = L.max;
      const l = !only && L.lo;
      const r = !only && L.ro;
      const b = only === 'b' || (!only && L.bo);
      // the centre never drops below a usable width: on a small window the side panels give way first
      const room = innerWidth - 10 - 420;
      let wl = l ? L.l : 0;
      let wr = r ? L.r : 0;
      if (wl + wr > room && room > 0) {
        const k = Math.max(room, 420) / (wl + wr);
        wl = Math.max(l ? 220 : 0, Math.round(wl * k));
        wr = Math.max(r ? 220 : 0, Math.round(wr * k));
      }
      body.style.setProperty('--wl', `${wl}px`);
      body.style.setProperty('--wr', `${wr}px`);
      const midH = innerHeight - 70 - 5;
      mid.style.gridTemplateRows = n ? '' : only === 'b' ? '0px 0px minmax(0,1fr)' : `minmax(0,1fr) 5px ${b ? Math.min(L.b, Math.max(140, midH - 200)) : 0}px`;
      root.classList.toggle('narrow', n);
      root.classList.toggle('no-l', !l && !n);
      root.classList.toggle('no-r', !r && !n);
      root.classList.toggle('no-b', !b && !n);
      root.classList.toggle('swap', L.swap && !n);
      root.classList.toggle('compact', L.density === 'compact');
      root.classList.toggle('presenting', L.preset === 'presentation' && !n);
      center.style.visibility = only === 'b' && !n ? 'hidden' : '';
      for (const [k, s, on] of [['l', sl, l], ['r', sr, r], ['b', sb, b]]) {
        s.setAttribute('aria-valuemin', LIMITS[k][0]);
        s.setAttribute('aria-valuemax', LIMITS[k][1]);
        s.setAttribute('aria-valuenow', on ? L[k] : 0);
        s.setAttribute('aria-valuetext', on ? `${L[k]} pixels` : 'Hidden');
      }
      maxC.setAttribute('aria-pressed', String(only === 'c'));
      maxB.setAttribute('aria-pressed', String(only === 'b'));
    }
    const toggle = (k) => {
      if (narrow()) return sheet(k);
      L.max = null;
      L[`${k}o`] = !L[`${k}o`];
      ease();
      apply();
      keep();
      if (!L[`${k}o`] && panes[k].contains(document.activeElement)) ({l: sl, r: sr, b: sb})[k].focus();
    };
    const maximise = (k) => {
      L.max = k;
      ease();
      apply();
    };
    let sheetOpen = null;
    const sheet = (k) => {
      sheetOpen = k === sheetOpen ? null : k;
      for (const [id, p] of Object.entries(panes)) p.classList.toggle('open', id === sheetOpen);
      for (const b of dock.children) b.setAttribute('aria-pressed', String((b.dataset.k || null) === sheetOpen));
      nudge();
    };
    for (const [k, label] of [['', 'View'], ['l', 'Inputs'], ['r', 'Results'], ['b', 'Analysis']]) dock.append(el('button', {type: 'button', 'data-k': k, 'aria-pressed': String(!k), onclick: () => (k ? sheet(k) : sheet(sheetOpen))}, label));

    const paintViews = () => {
      const second = !narrow() && L.split && L.split !== L.view ? L.split : null;
      viewBox.classList.toggle('two', !!second);
      for (const v of Object.values(views)) {
        const on = v.id === L.view || v.id === second;
        v.box.classList.toggle('on', on);
        v.box.classList.toggle('second', v.id === second);
      }
      for (const b of tabs.children) {
        const g = b.dataset.group;
        const cur = g ? groups[g].find((v) => v.id === L.view) : null;
        const on = g ? !!cur : views[L.view].btn === b;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (g) b.innerHTML = `${cur ? cur.label : g} ${icon.down}`;
        if (on) b.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
      splitBtn.setAttribute('aria-pressed', String(!!second));
      splitBtn.title = second ? 'Close the second view' : 'Show a second view beside this one';
      for (const id of [L.view, second]) if (id) open3d(views[id]), views[id].onShow?.();
      for (const v of Object.values(views)) v.frame?.contentWindow?.postMessage({hold: !v.box.classList.contains('on')}, location.origin);
      nudge();
    };
    function show(id) {
      if (!views[id]) return;
      const same = L.view === id;
      if (L.split === id) L.split = L.view;
      L.view = id;
      if (L.max === 'b') {
        L.max = null;
        apply();
      }
      if (!same) keep();
      paintViews();
    }
    const setSplit = (id) => {
      L.split = id;
      keep();
      paintViews();
    };
    function showTab(id) {
      if (!an[id]) return;
      L.tab = id;
      for (const t of Object.values(an)) {
        t.box.classList.toggle('on', t.id === id);
        t.btn.setAttribute('aria-selected', String(t.id === id));
        t.btn.tabIndex = t.id === id ? 0 : -1;
      }
      an[id].onShow?.();
      keep();
      nudge();
    }
    bTabs.addEventListener('keydown', (e) => {
      const list = [...bTabs.children].filter((b) => b.getClientRects().length);
      const d = {ArrowRight: 1, ArrowLeft: -1}[e.key];
      if (!d) return;
      e.preventDefault();
      const n = list[(list.indexOf(document.activeElement) + d + list.length) % list.length];
      n.focus();
      n.click();
    });
    const usePreset = (id) => {
      const {label, note, ...p} = PRESETS[id];
      const split = p.split === 'auto' ? cfg.researchSplit ?? null : p.split;
      Object.assign(L, p, {preset: id, split: split === L.view ? cfg.views.find((v) => v.id !== L.view && !v.doc && !v.group)?.id : split, max: null});
      ease();
      apply();
      paintViews();
      keep();
      cfg.onPreset?.(id);
      if (id === 'presentation') toast('Presentation layout. Escape returns to Engineering.');
    };
    // the charts redraw on a window resize; a panel that changes size says so the same way, and nothing is rebuilt
    let nudgeT = 0;
    function nudge() {
      clearTimeout(nudgeT);
      nudgeT = setTimeout(() => dispatchEvent(new Event('resize')), 60);
    }
    new ResizeObserver(nudge).observe(center);
    new ResizeObserver(nudge).observe(bottom);
    new ResizeObserver(nudge).observe(right);
    let lastW = 0;
    addEventListener('resize', () => {
      const k = `${innerWidth}x${innerHeight}`;
      if (k === lastW) return;
      const was = root.classList.contains('narrow');
      lastW = k;
      apply();
      if (was !== narrow()) {
        if (sheetOpen) sheet(sheetOpen);
        paintViews();
      }
    });

    // ---------------------------------------------------------------- the embedded 3D viewer
    function open3d(v) {
      if (!v.src || v.frame) return;
      const wait = el('div', {class: 'wk-wait'});
      // a still of the same engine, or of the nearest kind, which then says so
      let still = null;
      const paint = (v.paint = () => {
        still = v.still?.() ?? null;
        wait.style.backgroundImage = still ? `linear-gradient(rgba(7,9,12,.35),rgba(7,9,12,.35)),url(/lab/previews/${still.id}.webp?v=1)` : '';
        const of = wait.querySelector('.of');
        if (of) of.textContent = still ? (still.like ? `The picture is a similar engine, the ${still.name}.` : `The picture is the ${still.name}.`) : '';
      });
      const load = () => {
        wait.innerHTML = '<p>Loading the 3D model</p><div class="bar"><i></i></div>';
        v.frame?.remove();
        const f = (v.frame = el('iframe', {class: 'wk-frame', title: v.title ?? 'The engine in 3D', src: v.src()}));
        v.box.append(f);
        const t0 = Date.now();
        const poll = setInterval(() => {
          let live = null;
          try {
            live = f.contentWindow.LIVE;
          } catch { /* not there yet */ }
          if (live && (live.J || live.ready || Date.now() - t0 > 8000)) {
            clearInterval(poll);
            f.dataset.up = '1';
            // the cover stays until the model shows the console's own engine, not the one the page opens on
            const own = Promise.resolve(v.onReady?.(live, f.contentWindow)).catch(() => {});
            Promise.race([own, new Promise((go) => setTimeout(go, 8000))]).then(() => {
              f.classList.add('ready');
              if (v.frame === f) wait.remove();
              restore3d();
            });
          } else if (Date.now() - t0 > 30000) {
            clearInterval(poll);
            fail('The 3D model did not load.');
          }
        }, 150);
      };
      const fail = (why) => {
        v.frame?.remove();
        wait.innerHTML = '';
        wait.append(el('p', {}, `${why} Every number and chart works without it. `, el('span', {class: 'of'})), el('button', {class: 'wk-btn line', type: 'button', onclick: load}, 'Try again'));
        v.box.append(wait);
        paint();
      };
      paint();
      v.box.append(wait);
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) fail('This browser cannot draw 3D (no WebGL2).');
      else {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        load();
      }
    }
    const live = () => {
      const v = views['3d'];
      return v?.frame?.dataset.up ? v.frame.contentWindow.LIVE : null;
    };
    // a project remembers how its 3D model was left: camera, cuts, drawing mode, hidden parts, how far it is opened
    let view3d = null;
    let owed = false;
    const take3d = () => live()?.inspect?.capture() ?? view3d;
    const restore3d = () => {
      if (!owed || !view3d || !live()?.inspect) return;
      owed = false;
      live().inspect.restore(view3d);
    };

    // ---------------------------------------------------------------- state, undo, projects
    let hist = [];
    let at = -1;
    let busy = false;
    let saved = null; // the state as it was last saved, as a string
    let proj = {id: null, name: 'Untitled'};
    let baseline = store.get(`${K}baseline`, null);
    const snap = () => JSON.stringify(cfg.state.get());
    /** the solved quantities, each with the kind of number it is */
    const results = () => (cfg.results?.() ?? []).map((r) => ({...r, origin: window.DASProvenance?.of(cfg.lab, r.id).kind ?? 'Calculated'}));
    let study = null;
    const projBtn = el('button', {class: 'wk-btn wk-proj', type: 'button', title: 'Projects', onclick: () => openMenu(projBtn, projectMenu())});
    const undoBtn = el('button', {class: 'wk-btn', type: 'button', 'aria-label': 'Undo', title: 'Undo (Ctrl Z)', html: icon.undo, onclick: () => step(-1)});
    const redoBtn = el('button', {class: 'wk-btn', type: 'button', 'aria-label': 'Redo', title: 'Redo (Ctrl Shift Z)', html: icon.redo, onclick: () => step(1)});
    const dirty = () => saved !== null && (hist[at] !== saved || !!study?.dirty());
    // work that was never saved is set aside, not written over, when something else is opened
    const kept = () => store.get(`${K}kept`, []);
    const setAside = (a) => {
      if (!a?.state || kept().some((k) => JSON.stringify(k.state) === JSON.stringify(a.state))) return;
      store.set(`${K}kept`, [a, ...kept()].slice(0, 5));
    };
    const openKept = (a) => {
      proj = {id: a.id, name: a.name};
      E.open = null;
      address(null);
      return apply1(JSON.stringify(a.state)).then(() => {
        busy = false;
        store.set(`${K}kept`, kept().filter((k) => k.at !== a.at));
        commit();
      });
    };
    const paintProj = () => {
      projBtn.replaceChildren(el('b', {}, proj.name), el('span', {}, proj.id ? (dirty() ? 'Edited' : 'Saved') : dirty() ? 'Not saved' : ''));
      undoBtn.disabled = at <= 0;
      redoBtn.disabled = at >= hist.length - 1;
    };
    let commitT = 0;
    const commit = () => {
      if (busy) return;
      const s = snap();
      if (s === hist[at]) return;
      hist = [...hist.slice(Math.max(0, at - 98), at + 1), s];
      at = hist.length - 1;
      if (saved === null) saved = s;
      else store.set(`${K}autosave`, {at: Date.now(), name: proj.name, id: proj.id, state: JSON.parse(s)});
      paintProj();
    };
    const later = () => {
      clearTimeout(commitT);
      commitT = setTimeout(commit, 400);
    };
    const apply1 = async (s) => {
      busy = true;
      try {
        await cfg.state.set(JSON.parse(s));
      } finally {
        setTimeout(() => (busy = false), 450);
      }
    };
    const step = async (d) => {
      commit();
      if (!hist[at + d]) return;
      at += d;
      await apply1(hist[at]);
      store.set(`${K}autosave`, {at: Date.now(), name: proj.name, id: proj.id, state: JSON.parse(hist[at])});
      paintProj();
    };
    lScroll.addEventListener('input', later);
    lScroll.addEventListener('change', later);
    lScroll.addEventListener('click', later);

    const projects = () => store.get(`${K}projects`, []);
    const record = (name, id) => ({schema: SCHEMA, app: 'DAS LABS', lab: cfg.lab, id: id ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, updated: Date.now(), state: cfg.state.get(), summary: results() ?? [], baseline, study: study?.get() ?? null, view3d: take3d()});
    const write = (list) => {
      if (store.set(`${K}projects`, list)) return true;
      toast('This browser would not store the project (storage is full or blocked). Export it to a file instead.', [['Export file', exportFile]], 9000);
      return false;
    };
    const save = () => {
      if (!proj.id) return saveAs();
      commit();
      const list = projects();
      const i = list.findIndex((p) => p.id === proj.id);
      const rec = {created: list[i]?.created ?? Date.now(), ...record(proj.name, proj.id)};
      if (i >= 0) list[i] = rec;
      else list.push(rec);
      if (!write(list)) return;
      saved = hist[at];
      study?.kept();
      localStorage.removeItem(`${K}autosave`);
      paintProj();
      toast(`Saved ${proj.name} in this browser`);
    };
    const askName = (title, value, go) => {
      const inp = el('input', {type: 'text', maxlength: '80', value, 'aria-label': 'Project name'});
      const err = el('p', {class: 'err', role: 'alert', hidden: true}, 'Give the project a name.');
      const ok = () => {
        const n = inp.value.trim();
        if (!n) return (err.hidden = false), inp.focus(), false;
        go(n);
      };
      const {shut} = dialog(title, el('div', {}, inp, err), [['Cancel', () => {}], ['Save', ok, true]]);
      inp.onkeydown = (e) => e.key === 'Enter' && ok() !== false && shut();
      inp.select();
    };
    const saveAs = () => askName('Save project', proj.id ? `${proj.name} copy` : cfg.engine(), (name) => {
      proj = {id: record(name).id, name};
      save();
    });
    const openProject = async (p) => {
      proj = {id: p.id ?? null, name: p.name};
      baseline = p.baseline ?? null;
      view3d = p.view3d ?? null;
      owed = !!view3d;
      store.set(`${K}baseline`, baseline);
      study?.set(p.study);
      await apply1(JSON.stringify(p.state));
      setTimeout(restore3d, 1500);
      hist = [snap()];
      at = 0;
      saved = p.id ? hist[0] : '';
      paintProj();
      paintBaseline();
    };
    // ---- named engines: the address says which one is open, so a refresh, a shared link and the back button return to it
    const address = (id, push = false) => {
      const q = new URLSearchParams(location.search);
      for (const k of ['view', 'layout', 'station', 'units', 'v']) q.delete(k);
      id ? q.set('engine', id) : q.delete('engine');
      const to = `${location.pathname}${q.size ? `?${q}` : ''}`;
      if (to !== location.pathname + location.search || location.hash.startsWith('#p=')) history[push ? 'pushState' : 'replaceState'](null, '', to);
    };
    const openEngine = async (id, push = true) => {
      const was = E.open;
      const e = await E.find(id);
      if (!e) {
        E.open = was;
        return say();
      }
      if (hist[at] !== saved && saved !== null) setAside({at: Date.now(), name: proj.name, id: proj.id, state: JSON.parse(hist[at])});
      busy = true;
      proj = {id: null, name: e.name};
      try {
        await cfg.openEngine(e);
      } finally {
        setTimeout(() => {
          busy = false;
          hist = [snap()];
          at = 0;
          saved = hist[0];
          paintProj();
          paint();
        }, 450);
      }
      if (push) address(id, true);
      paintProj();
      paint();
    };
    const pickEngine = () => {
      const find = el('input', {type: 'text', placeholder: 'Find an engine', 'aria-label': 'Find an engine'});
      const box = el('div', {class: 'wk-engines'});
      const {shut} = dialog('Open an engine', el('div', {}, find, el('p', {style: 'margin:10px 0'}, 'Inputs are public figures where the reference notes give them and estimates elsewhere. The geometry is representative. None of these is a manufacturer\u2019s model.'), box));
      const draw = () => {
        const t = find.value.trim().toLowerCase();
        const hit = Object.entries(E.list).filter(([, e]) => `${e.name} ${e.about} ${e.family}`.toLowerCase().includes(t));
        box.replaceChildren(...(hit.length ? hit.map(([id, e]) => el('button', {class: 'wk-btn', type: 'button', 'aria-current': E.open?.id === id ? 'true' : null, onclick: () => (shut(), openEngine(id))}, el('b', {}, e.name), el('span', {}, e.about))) : [el('p', {}, Object.keys(E.list).length ? 'No engine matches.' : 'The list of engines could not be loaded.')]));
      };
      find.oninput = draw;
      find.onkeydown = (e) => e.key === 'Enter' && box.querySelector('button')?.click();
      draw();
      find.focus();
    };
    const copyLink = async () => {
      const s = btoa(unescape(encodeURIComponent(JSON.stringify(cfg.state.get())))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const plain = E.open && (cfg.changedEngine ? !cfg.changedEngine() : true);
      const url = `${location.origin}${location.pathname}${plain ? `?engine=${E.open.id}` : `#p=${s}`}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(plain ? `Link to ${E.open.name} copied` : 'Link to this setup copied. It holds every input.');
      } catch {
        dialog('Link to this setup', el('div', {}, el('input', {type: 'text', readonly: true, value: url, 'aria-label': 'Link'})), [['Close', () => {}]]);
      }
    };
    /** a setup carried in the address itself; checked like a project file before anything is applied */
    const fromLink = () => {
      const m = /(?:^#|&)p=([\w-]+)/.exec(location.hash);
      if (!m) return null;
      try {
        const s = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
        const bad = !s || typeof s !== 'object' ? 'it holds no inputs' : cfg.state.check?.(s);
        if (bad) throw new Error(bad);
        return s;
      } catch (e) {
        E.notes.push(`The setup in this link could not be read${/JSON|atob|URI|decode/i.test(e.message) ? '' : `: ${e.message}`}. The laboratory opened with its own starting engine.`);
        return null;
      }
    };
    /** anything the address asked for that could not be given */
    const say = () => {
      if (!E.notes.length) return;
      toast(E.notes.splice(0).join(' '), [['Choose an engine', pickEngine], ['Close', () => {}]], 14000);
    };
    addEventListener('popstate', () => {
      const id = new URLSearchParams(location.search).get('engine');
      if (id === (E.open?.id ?? null) || !hist.length) return;
      if (id) openEngine(id, false);
      else if (E.plain) {
        if (hist[at] !== saved && saved !== null) setAside({at: Date.now(), name: proj.name, id: proj.id, state: JSON.parse(hist[at])});
        E.open = null;
        proj = {id: null, name: 'Untitled'};
        apply1(JSON.stringify(E.plain)).then(() => setTimeout(() => {
          hist = [snap()];
          at = 0;
          saved = hist[0];
          paintProj();
        }, 500));
      }
    });
    const guard = (run) => (dirty() ? dialog('Unsaved changes', el('p', {}, `${proj.name} has changes that are not saved. Opening another project replaces them.`), [['Cancel', () => {}], ['Discard and continue', run], ['Save first', () => (proj.id ? (save(), run()) : saveAs()), true]]) : run());
    const exportFile = () => {
      download(`${slug(proj.name === 'Untitled' ? cfg.engine() : proj.name)}.daslab.json`, JSON.stringify({...record(proj.name === 'Untitled' ? cfg.engine() : proj.name, proj.id), exported: new Date().toISOString(), units: 'SI', solver: cfg.solver?.() ?? null}, null, 2), 'application/json');
      toast('Project file saved to your downloads');
    };
    /** Rejects anything that is not one of our files before a single value is applied. */
    const check = (text) => {
      if (text.length > 4e6) throw new Error('That file is too large to be a project.');
      let p;
      try {
        p = JSON.parse(text);
      } catch {
        throw new Error('That file is not valid JSON.');
      }
      if (!p || typeof p !== 'object' || p.app !== 'DAS LABS' || !p.state || typeof p.state !== 'object') throw new Error('That file is not a DAS LABS project.');
      if (!(p.schema >= 1 && p.schema <= SCHEMA)) throw new Error(`That project was saved by a newer version (format ${p.schema}).`);
      if (p.lab !== cfg.lab) throw new Error(`That is a ${LAB_NAMES[p.lab] ?? 'different'} project. Open it in that laboratory.`);
      const bad = cfg.state.check?.(p.state);
      if (bad) throw new Error(bad);
      return {schema: SCHEMA, app: 'DAS LABS', lab: cfg.lab, id: null, name: String(p.name ?? 'Imported').slice(0, 80), state: p.state, summary: Array.isArray(p.summary) ? p.summary : [], baseline: p.baseline?.results ? p.baseline : null, study: study ? study.clean(p.study) : null, view3d: ['az', 'el', 'k'].every((k) => Number.isFinite(p.view3d?.[k])) ? p.view3d : null};
    };
    const importFile = () => {
      const f = el('input', {type: 'file', accept: '.json,application/json'});
      f.onchange = async () => {
        try {
          const p = check(await f.files[0].text());
          guard(() => openProject(p).then(() => toast(`Opened ${p.name}. Save it to keep it in this browser.`)));
        } catch (e) {
          dialog('Could not open that file', el('p', {}, e.message), [['Close', () => {}]]);
        }
      };
      f.click();
    };
    const when = (t) => new Date(t).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
    const manage = () => {
      const box = el('div');
      const {shut} = dialog('Projects', box, [['Import file', importFile], ['Export current', exportFile], ['Save current as', saveAs, true]]);
      const draw = () => {
        const list = projects().sort((a, b) => b.updated - a.updated);
        box.replaceChildren(el('p', {}, 'Projects are stored in this browser only. Nothing is uploaded. Export a file to move one to another machine or to back it up.'));
        if (!list.length) return box.append(el('p', {}, 'No saved projects yet.'));
        const mark = new Set();
        const cmp = el('button', {class: 'wk-btn line', type: 'button', disabled: true, onclick: () => compare(...list.filter((p) => mark.has(p.id)))}, 'Compare the two ticked');
        const t = el('table', {}, el('thead', {html: '<tr><th></th><th>Name</th><th>Last saved</th><th></th></tr>'}));
        const tb = el('tbody');
        for (const p of list) {
          const act = (label, run) => el('button', {class: 'wk-btn', type: 'button', onclick: run}, label);
          tb.append(el('tr', {}, el('td', {}, el('input', {type: 'checkbox', 'aria-label': `Compare ${p.name}`, onchange: (e) => {
            e.target.checked ? mark.add(p.id) : mark.delete(p.id);
            cmp.disabled = mark.size !== 2;
          }})), el('td', {}, p.name), el('td', {}, when(p.updated)), el('td', {class: 'act'},
            act('Open', () => (shut(), guard(() => openProject(p)))),
            act('Rename', () => askName('Rename project', p.name, (n) => {
              write(projects().map((q) => (q.id === p.id ? {...q, name: n} : q)));
              if (proj.id === p.id) proj.name = n;
              paintProj();
              draw();
            })),
            act('Duplicate', () => {
              write([...projects(), {...p, id: record('x').id, name: `${p.name} copy`, updated: Date.now()}]);
              draw();
            }),
            act('Delete', () => dialog('Delete project', el('p', {}, `Delete ${p.name} from this browser? This cannot be undone.`), [['Cancel', () => {}], ['Delete', () => {
              write(projects().filter((q) => q.id !== p.id));
              if (proj.id === p.id) proj.id = null;
              paintProj();
              draw();
            }, true]])))));
        }
        t.append(tb);
        box.append(t, el('p', {style: 'margin-top:12px'}, cmp));
      };
      draw();
    };
    const flat = (o, pre = '', out = {}) => {
      for (const [k, v] of Object.entries(o ?? {})) v && typeof v === 'object' ? flat(v, `${pre}${k}.`, out) : (out[pre + k] = v);
      return out;
    };
    const compare = (a, b) => {
      const A = flat(a.state);
      const B = flat(b.state);
      const keys = [...new Set([...Object.keys(A), ...Object.keys(B)])].filter((k) => A[k] !== B[k]);
      const box = el('div');
      const table = (head, rows) => {
        const t = el('table', {style: 'margin-bottom:18px'}, el('thead', {}, el('tr', {}, ...head.map((h, i) => el('th', {class: i ? 'r' : ''}, h)))));
        t.append(el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', {class: i ? 'r' : ''}, String(c ?? '–')))))));
        return t;
      };
      box.append(el('h3', {}, 'Results when saved'), table(['Quantity', a.name, b.name, 'Change'], deltaRows(a.summary, b.summary)), el('h3', {}, `Inputs that differ (${keys.length})`), table(['Input', a.name, b.name], keys.slice(0, 80).map((k) => [cfg.inputName?.(k) ?? k, A[k], B[k]])));
      dialog(`${a.name} and ${b.name}`, box, [['Close', () => {}]]);
    };
    const deltaRows = (a = [], b = []) => b.map((q) => {
      const p = a.find((x) => x.id === q.id);
      const pct = p && p.value ? (100 * (q.value - p.value)) / Math.abs(p.value) : null;
      return [`${q.label}${q.unit ? `, ${q.unit}` : ''}`, p ? fmtN(p.value, q.digits) : '–', fmtN(q.value, q.digits), pct == null || !isFinite(pct) ? '–' : `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 2 : 1)} %`];
    });
    const projectMenu = () => {
      const recent = projects().sort((a, b) => b.updated - a.updated).slice(0, 5);
      return [
        {label: 'New from defaults', run: () => guard(async () => {
          proj = {id: null, name: 'Untitled'};
          study?.set(null);
          const plain = E.plain ? JSON.stringify(E.plain) : first;
          E.open = null;
          address(null);
          await apply1(plain);
          hist = [plain];
          at = 0;
          saved = plain;
          localStorage.removeItem(`${K}autosave`);
          paintProj();
        })},
        ...(cfg.openEngine ? [{label: 'Open an engine', run: pickEngine}] : []),
        {label: 'Save', keys: 'Ctrl S', run: save}, {label: 'Save as', run: saveAs}, {label: 'All projects', run: manage}, '-',
        {label: 'Import project file', run: importFile}, {label: 'Export project file', run: exportFile}, '-',
        {label: 'Set as baseline', note: 'compare against this', run: setBaseline}, {label: 'Clear baseline', disabled: !baseline, run: () => {
          baseline = null;
          store.set(`${K}baseline`, null);
          paintBaseline();
        }},
        ...(baseline ? [{label: 'Return to baseline inputs', run: () => apply1(JSON.stringify(baseline.state)).then(later)}] : []),
        ...(kept().length ? ['-', {heading: 'Set aside, not saved'}, ...kept().map((k) => ({label: k.name, note: when(k.at), run: () => guard(() => openKept(k))}))] : []),
        ...(recent.length ? ['-', {heading: 'Recent'}, ...recent.map((p) => ({label: p.name, note: when(p.updated), run: () => guard(() => openProject(p))}))] : []),
      ];
    };

    // ---- baseline: the same quantities, then and now
    const baseBox = el('div', {class: 'panel', hidden: true});
    rScroll.append(baseBox);
    const setBaseline = () => {
      const r = results() ?? [];
      if (!r.length) return toast('Solve the engine first; the baseline keeps its results.');
      baseline = {name: cfg.engine(), at: Date.now(), state: cfg.state.get(), results: r};
      store.set(`${K}baseline`, baseline);
      paintBaseline();
      toast('Baseline set. The results panel now shows the change from it.');
    };
    const paintBaseline = () => {
      const now = results() ?? [];
      baseBox.hidden = !baseline || !now.length;
      if (baseBox.hidden) return;
      const rows = deltaRows(baseline.results, now);
      baseBox.replaceChildren(el('div', {class: 'panel-heading'}, el('h2', {}, 'Change from baseline'), el('span', {class: 'hint'}, `${baseline.name}, ${when(baseline.at)}`)),
        el('table', {class: 'wk-tbl'}, el('thead', {html: '<tr><th>Quantity</th><th class="r">Baseline</th><th class="r">Now</th><th class="r">Change</th></tr>'}), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', {class: i ? 'r' : ''}, c)))))));
    };

    // ---- the inspector: every figure of the results panel opens what it is and where it comes from, and can be pinned to the top
    let pins = store.get(`${K}pins`, []);
    const pinBox = el('div', {class: 'panel wk-pins', hidden: true});
    rScroll.prepend(pinBox);
    const labelOf = (n) => {
      const c = (n.querySelector('.k') ?? n.firstElementChild)?.cloneNode(true);
      c?.querySelectorAll('.info,button,.unit,small').forEach((x) => x.remove());
      return (c?.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    };
    const tiles = () => [...rScroll.querySelectorAll('.metric,.rows .row,.row')].filter((n) => !pinBox.contains(n) && n.getClientRects().length);
    const names = (r) => [r.label, ...(cfg.aliases?.[r.id] ?? [])].map((x) => x.toLowerCase());
    const shownAs = (r, all = tiles()) => {
      const t = all.find((n) => names(r).includes(labelOf(n)));
      const v = t && (t.querySelector('.v,strong') ?? t.lastElementChild)?.cloneNode(true);
      v?.querySelectorAll('.wk-src').forEach((x) => x.remove());
      return v?.textContent.trim().replace(/(\d)([a-zA-Z])/g, '$1 $2') || `${fmtN(r.value, r.digits)} ${r.unit ?? ''}`.trim();
    };
    const source = (r) => window.DASProvenance.open(cfg.lab, r, {engine: cfg.engine(), model: cfg.fidelity(), solver: cfg.solver?.(), solved: S.solved?.toLocaleTimeString('en-GB'), family: cfg.family?.(), value: shownAs(r), pinned: pins.includes(r.id), pin: () => {
      pins = pins.includes(r.id) ? pins.filter((x) => x !== r.id) : [...pins, r.id];
      store.set(`${K}pins`, pins);
      inspect();
    }});
    const inspect = () => {
      views['3d']?.paint?.(); // a different engine, a different still
      const all = results();
      const seen = tiles();
      for (const n of seen) {
        const r = all.find((x) => names(x).includes(labelOf(n)));
        const old = n.querySelector(':scope .wk-src');
        if (!r) {
          old?.remove();
          continue;
        }
        if (old) old.r = r;
        else {
          const b = el('button', {class: 'wk-src', type: 'button', onclick: () => source(b.r)});
          b.r = r;
          (n.querySelector('.k') ?? n.firstElementChild).append(b);
        }
        const b = old ?? n.querySelector(':scope .wk-src');
        b.textContent = /Calculated|Derived/.test(r.origin) ? '···' : `${r.origin} ···`;
        b.title = `${r.origin}. ${window.DASProvenance.KINDS[r.origin]}`;
        b.setAttribute('aria-label', `${r.label}: ${r.origin.toLowerCase()}. Show where it comes from`);
      }
      const mine = pins.map((id) => all.find((r) => r.id === id)).filter(Boolean);
      pinBox.hidden = !mine.length;
      pinBox.replaceChildren(el('div', {class: 'panel-heading'}, el('h2', {}, 'Pinned')), ...mine.map((r) => el('button', {class: 'wk-pin', type: 'button', onclick: () => source(r)}, el('span', {}, r.label), el('b', {}, shownAs(r, seen)))));
    };

    // ---------------------------------------------------------------- top bar and status bar
    const meta = el('div', {class: 'wk-meta wide-only'});
    const labMenu = () => [{heading: 'Laboratories'}, ...[['PropulsionLab', '/lab/', 'propulsion'], ['PistonLab', '/piston/', 'piston'], ['ThrustLab', '/thrust/', 'thrust', 'in development']].map(([label, href, id, note]) => ({label, note, href, radio: true, checked: id === cfg.lab})), '-', ...cfg.links.map(([label, href]) => ({label, href}))];
    const exportMenu = () => [...cfg.exports().map((x) => (x === '-' ? x : {...x})), '-', ...(study ? [{label: 'Engineering report, PDF', run: () => study.report()}] : []), {label: 'Results, CSV', run: () => {
      const r = results() ?? [];
      download(`${slug(cfg.engine())}-results.csv`, `Quantity,Value,Unit,Origin\n${r.map((q) => `"${q.label}",${q.value},${q.unit ?? ''},${q.origin ?? 'Calculated'}`).join('\n')}\n`, 'text/csv');
    }}, {label: 'Project file, JSON', run: exportFile}, {label: 'Copy a link to this setup', run: copyLink}, {label: 'Charts as SVG or PNG', keys: 'Ctrl K', run: () => window.DASWorkstation?.open('export')}];
    const layoutMenu = () => {
      const mine = store.get(`${K}layouts`, []);
      return [
        {heading: 'Workspace'}, ...Object.entries(PRESETS).map(([id, p]) => ({label: p.label, note: p.note, radio: true, checked: L.preset === id, run: () => usePreset(id)})), '-',
        {label: 'Inputs', keys: '[', checked: L.lo, run: () => toggle('l')}, {label: 'Results', keys: ']', checked: L.ro, run: () => toggle('r')}, {label: 'Analysis', keys: '\\', checked: L.bo, run: () => toggle('b')},
        {label: 'Compact spacing', checked: L.density === 'compact', run: () => {
          L.density = L.density === 'compact' ? 'comfortable' : 'compact';
          apply();
          keep();
        }}, {label: 'Inputs on the right', checked: L.swap, run: () => {
          L.swap = !L.swap;
          apply();
          keep();
        }}, '-',
        ...mine.map((m) => ({label: m.name, note: 'saved', run: () => {
          Object.assign(L, m.layout, {max: null});
          ease();
          apply();
          paintViews();
          showTab(an[L.tab] ? L.tab : DEF.tab);
        }})),
        {label: 'Save this layout', run: () => askName('Name this layout', `Layout ${mine.length + 1}`, (name) => {
          const {max, ...layout} = L;
          store.set(`${K}layouts`, [...mine.filter((m) => m.name !== name), {name, layout}]);
          toast(`Saved the layout ${name}`);
        })},
        ...(mine.length ? [{label: 'Delete saved layouts', run: () => store.set(`${K}layouts`, [])}] : []),
        {label: 'Reset layout', run: () => {
          for (const k of Object.keys(L)) delete L[k];
          Object.assign(L, DEF);
          ease();
          apply();
          paintViews();
          showTab(L.tab);
        }},
      ];
    };
    const mb = (label, items, cls = '') => {
      const b = el('button', {class: `wk-btn ${cls}`, type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(b, items())}, label);
      return b;
    };
    const labBtn = el('button', {class: 'wk-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Laboratories and pages', html: icon.down, style: 'padding:0 5px', onclick: () => openMenu(labBtn, labMenu())});
    top.append(el('a', {class: 'brand', href: '/', 'aria-label': 'DAS LABS home', html: `<img src="/lab/assets/das_labs_logo_dark.png?v=20260529-2" alt="DAS LABS"><i></i><img src="${cfg.wordmark}" alt="${cfg.name}">`}), labBtn, el('span', {class: 'wk-sep'}), projBtn, undoBtn, redoBtn, el('span', {class: 'wk-sep wide-only'}), meta, el('span', {class: 'wk-grow'}));
    const pill = $('#apiStatus');
    if (pill) {
      pill.setAttribute('role', 'status');
      top.append(pill);
    }
    const units = $('#unitToggle');
    if (units) {
      units.classList.add('wide-only');
      top.append(units);
    }
    const saveBtn = el('button', {class: 'wk-btn line wide-only', type: 'button', title: 'Save project (Ctrl S)', onclick: save}, 'Save');
    top.append(saveBtn, mb('Export', exportMenu, 'wide-only'), mb('Layout', layoutMenu, 'wide-only'));
    const help = mb('Help', () => [{label: 'Command palette', keys: 'Ctrl K', run: () => window.DASWorkstation?.open()}, {label: 'Keyboard shortcuts', keys: '?', run: () => window.DASWorkstation?.help()}, ...(cfg.help ?? []), ...(narrow() ? ['-', {label: 'Save project', run: save}, ...exportMenu(), ...(units ? [{label: units.textContent, run: () => units.click()}] : [])] : [])]);
    top.append(help);

    const S = {solved: null, ms: null, selected: 'Nothing selected'};
    const sWarn = el('button', {type: 'button', class: 'warn', hidden: true, onclick: () => reveal(cfg.warnings().find((n) => n.getClientRects().length || n.textContent.trim()))});
    const sSolved = el('span');
    const sSel = el('span', {class: 'grow'});
    const sFid = el('span', {class: 'grow'});
    const sVer = el('span');
    const sUnit = el('span');
    status.append(sUnit, sSolved, sFid, sSel, sWarn, sVer);
    const paint = () => {
      const eng = cfg.engine();
      meta.innerHTML = '';
      if (eng !== proj.name) meta.append(el('b', {}, eng));
      meta.append(el('span', {class: 'opt'}, cfg.fidelity()));
      sUnit.innerHTML = `Units <b>${units ? units.textContent.replace(/.*:\s*/, '') : 'SI'}</b>`;
      sSolved.innerHTML = S.solved && cfg.changed?.() ? 'Inputs changed, <b>run to update</b>' : S.solved ? `Last solved <b>${S.solved.toLocaleTimeString('en-GB')}</b>` : 'Not solved yet';
      sFid.textContent = cfg.fidelity();
      sSel.innerHTML = '';
      sSel.append('Selected ', el('b', {}, S.selected));
      sVer.textContent = cfg.solver?.() ? `Solver ${cfg.solver()}` : '';
      sVer.hidden = !sVer.textContent;
      const n = cfg.warningCount();
      sWarn.hidden = !n;
      sWarn.textContent = `${n} ${n === 1 ? 'warning' : 'warnings'}`;
    };

    if (cfg.changed) for (const k of ['input', 'change']) root.addEventListener(k, () => setTimeout(paint));

    // ---------------------------------------------------------------- finding things: links, tours and the palette
    function reveal(node, now = false) {
      if (!node) return;
      const v = Object.values(views).find((x) => x.box.contains(node));
      const t = Object.values(an).find((x) => x.box.contains(node));
      if (v) show(v.id);
      if (t) showTab(t.id);
      for (const [k, p] of Object.entries(panes)) {
        if (!p.contains(node)) continue;
        if (narrow()) {
          if (sheetOpen !== k) sheet(k);
        } else if (!L[`${k}o`]) toggle(k);
      }
      if (narrow() && v && sheetOpen) sheet(sheetOpen);
      for (let d = node.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) d.open = true;
      node.scrollIntoView({block: 'center', behavior: now || calm.matches ? 'auto' : 'smooth'});
    }
    /** bring a part of the console on screen at once and say what stands there now; null when this setup does not show it */
    function spot(sel) {
      let n = root.querySelector(sel);
      if (n?.tagName === 'CANVAS' && n.nextElementSibling?.matches('.dp')) n = n.nextElementSibling;
      if (!n) return null;
      reveal(n, true);
      const r = n.getBoundingClientRect();
      return r.width && r.height ? n : null;
    }
    /** the part of it that can be seen inside its panel */
    function seen(n) {
      const r = n.getBoundingClientRect();
      const q = n.closest('.wk-view, .wk-scroll, .wk-pane')?.getBoundingClientRect() ?? r;
      const [left, top] = [Math.max(r.left, q.left), Math.max(r.top, q.top)];
      return {left, top, width: Math.max(0, Math.min(r.right, q.right) - left), height: Math.max(0, Math.min(r.bottom, q.bottom) - top)};
    }
    document.addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href^="#"]');
      if (!a || a.id === 'tutorialButton') return;
      const n = a.hash.length > 1 && document.getElementById(a.hash.slice(1));
      if (n) {
        e.preventDefault();
        reveal(n);
      }
    });

    // ---------------------------------------------------------------- keys
    addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's' && !e.shiftKey) {
        e.preventDefault();
        save();
      } else if (mod && k === 'z' && !typing(e)) {
        e.preventDefault();
        step(e.shiftKey ? 1 : -1);
      } else if (mod || e.altKey || typing(e)) return;
      else if (k === '[') toggle('l');
      else if (k === ']') toggle('r');
      else if (k === '\\') toggle('b');
      else if (e.key === 'Escape' && L.preset === 'presentation') usePreset('engineering');
      else if (e.key === 'Escape' && L.max) maximise(null);
      else if (e.key === 'Escape' && sheetOpen) sheet(sheetOpen);
      else if (views['3d']?.box.classList.contains('on') && views['3d'].frame && !e.target.closest('select,button,a,[role=separator]')) {
        // the 3D view answers its own keys while it is on show, wherever the focus is
        const w = views['3d'].frame.contentWindow;
        w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: e.key, code: e.code, shiftKey: e.shiftKey, bubbles: true}));
      }
    });
    const WS = window.DASWorkstation;
    if (WS) {
      WS.shortcut('Ctrl S', 'Save project');
      WS.shortcut('Ctrl Z', 'Undo; with Shift, redo');
      WS.shortcut('[  ]  \\', 'Show or hide inputs, results, analysis');
      WS.provide(() => [
        ...cfg.views.map((v) => ({group: 'View', name: v.label, run: () => show(v.id)})),
        ...cfg.analysis.map((v) => ({group: 'Analysis', name: v.label, run: () => {
          if (!L.bo && !narrow()) toggle('b');
          showTab(v.id);
        }})),
        ...Object.entries(PRESETS).map(([id, p]) => ({group: 'Workspace', name: `${p.label} layout`, run: () => usePreset(id)})),
        {group: 'Project', name: 'Save project', keys: 'Ctrl S', run: save}, {group: 'Project', name: 'Save project as', run: saveAs}, {group: 'Project', name: 'Open or manage projects', run: manage},
        {group: 'Project', name: 'Import project file', run: importFile}, {group: 'Project', name: 'Export project file', run: exportFile}, {group: 'Project', name: 'Set baseline', run: setBaseline},
        ...projects().map((p) => ({group: 'Saved project', name: p.name, run: () => guard(() => openProject(p))})),
        ...exportMenu().filter((x) => x !== '-' && !x.keys).map((x) => ({group: 'Export', name: x.label, run: x.run})),
        ...(results() ?? []).map((q) => ({group: 'Result', name: `${q.label}: ${fmtN(q.value, q.digits)} ${q.unit ?? ''}`, run: () => reveal(q.node?.() ?? rScroll.firstElementChild)})),
        ...(cfg.openEngine ? [{group: 'Engine', name: 'Open an engine', run: pickEngine}, ...Object.entries(E.list).map(([id, e]) => ({group: 'Engine', name: `${e.name}, ${e.about}`, run: () => openEngine(id)}))] : []),
        ...(window.DASFields?.commands(lScroll, reveal) ?? []), ...(cfg.commands?.() ?? []),
      ]);
      WS.present = () => usePreset(L.preset === 'presentation' ? 'engineering' : 'presentation');
    }

    // ---------------------------------------------------------------- go
    root.append(top, body, status, dock);
    document.body.prepend(root);
    hold.remove();
    cfg.drop?.forEach((s) => document.querySelectorAll(s).forEach((n) => n.remove()));
    document.querySelectorAll('body > .mission-bar, body > main.app-shell, body > .mission-footer').forEach((n) => (n.hidden = true, n.style.display = 'none'));
    document.documentElement.classList.add('wk-on');
    document.documentElement.classList.remove('wk-boot');
    apply();
    showTab(L.tab);
    paintViews();
    paint();
    if (location.hash.length > 1) {
      const n = document.getElementById(location.hash.slice(1));
      if (n) reveal(n);
    }
    let first = null;
    let met = false; // the named engine has been on screen: until then the lab is still on its way to it
    const onSolve = () => {
      S.solved = new Date();
      // choosing another kind of engine by hand leaves the named one
      if (E.open && !met) met = !cfg.sameEngine || cfg.sameEngine(E.open);
      if (first !== null && met && !busy && E.open && cfg.sameEngine && !cfg.sameEngine(E.open)) {
        E.open = null;
        if (proj.id === null) proj.name = 'Untitled';
        address(null);
        paintProj();
      }
      if (E.open && !met) return;
      if (first === null) {
        first = snap();
        if (E.open) proj.name = E.open.name;
        const sent = fromLink();
        if (sent) apply1(JSON.stringify(sent)).then(() => setTimeout(() => {
          hist = [snap()];
          at = 0;
          saved = hist[0];
          paintProj();
        }, 500));
        if (E.asked.station != null && !cfg.setStation?.(E.asked.station)) E.notes.push(`This engine has no station ${E.asked.station}.`);
        if (E.asked.units && !/^(SI|US)$/.test(E.asked.units)) E.notes.push(`There is no unit system called ${E.asked.units}.`);
        setTimeout(say, 400);
        const auto = store.get(`${K}autosave`, null);
        if (auto && (E.open || location.hash) && JSON.stringify(auto.state) !== first) {
          setAside(auto);
          localStorage.removeItem(`${K}autosave`);
          toast(`Your unsaved work from ${when(auto.at)} is kept in the project menu.`, [['Open it', () => openKept(kept()[0])], ['Close', () => {}]], 12000);
        } else if (auto && !location.hash && JSON.stringify(auto.state) !== first) toast(`Unsaved work from ${when(auto.at)}: ${auto.name}`, [['Restore', () => {
          proj = {id: auto.id, name: auto.name};
          apply1(JSON.stringify(auto.state)).then(() => {
            busy = false;
            commit();
          });
        }], ['Discard', () => localStorage.removeItem(`${K}autosave`)]], 15000);
      }
      root.classList.add('solved');
      later();
      paint();
      paintBaseline();
      setTimeout(inspect, 40);
      study?.solved();
      Promise.resolve(cfg.onSolved?.(live())).then(restore3d);
    };
    addEventListener('das:solved', onSolve);
    // the first solve can come back before this shell is ready to hear about it
    setTimeout(() => !S.solved && results().length && onSolve());
    if (pill) new MutationObserver(paint).observe(pill, {childList: true, characterData: true, subtree: true});
    if (units) units.addEventListener('click', () => setTimeout(() => {
      paint();
      paintBaseline();
      inspect();
    }, 30));
    const api = {show, showTab, reveal, spot, seen, usePreset, save, step, openProject, openEngine, pickEngine, copyLink, check, live, toast, dialog, openMenu, layout: L, views, analysis: an, root,
      /** name the thing the user picked, from any view; the status bar and the 3D model follow */
      select(name) {
        S.selected = name || 'Nothing selected';
        paint();
      }, refresh: paint, snapshot: () => cfg.state.get(), state: () => ({hist: hist.length, at, proj, dirty: dirty(), baseline})};
    window.WK = api;
    api.study = study = window.DASStudy?.start(api, cfg, {results, record: () => record(proj.name, proj.id), engine: () => cfg.engine(), solver: () => cfg.solver?.() ?? '', apply: (s) => apply1(JSON.stringify(s)), solved: () => S.solved, setBaseline}) ?? null;
    setTimeout(() => root.classList.add('solved'), 4000); // whatever the first solve did, the panels show
    cfg.onMount?.(api);
    dispatchEvent(new CustomEvent('das:workspace'));
    return api;
  }
  window.DASWorkspace = {mount, store, el, toast, openMenu, dialog, download, slug, icon};
})();
