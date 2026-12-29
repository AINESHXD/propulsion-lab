/* ThrustLab in the shared workspace: four engine families, one shell. */
(function () {
  'use strict';
  const T = window.ThrustState;
  const {el, download, slug} = window.DASWorkspace;
  const $ = (s) => document.querySelector(s);
  const FAM = ['liquid', 'solid', 'hybrid', 'electric'];
  const cur = () => T[T.family()];
  const card = (f, n) => ({node: $(`#${f}Results`).querySelectorAll(':scope > section.card')[n], mirror: `#${f}Results`});
  const res = (f, sel) => ({sel, mirror: `#${f}Results`});
  const page = () => (T.family() === 'liquid' ? '/thrust/3d/' : '/thrust/3d/motors/');
  const src3d = () => {
    const f = T.family();
    return f === 'liquid' ? `${page()}?embed=ws#g=${T.liquid.preset() ?? 'merlin1d'}` : `${page()}?embed=ws#m=${f}:${cur().preset() ?? 'first'}`;
  };
  let ws = null;
  const E = window.DASEngines;
  const log = (lo, hi) => ({toValue: (v) => Math.exp(Math.log(lo) + (v / 1000) * Math.log(hi / lo)), fromValue: (x) => (1000 * Math.log(x / lo)) / Math.log(hi / lo)});
  const waitFor = (ok) => new Promise((go) => {
    const t0 = Date.now();
    const t = setInterval(() => (ok() || Date.now() - t0 > 8000) && (clearInterval(t), go()), 60);
  });
  const about = el('div', {class: 'hero-copy'});
  about.append(el('p', {class: 'note'}, 'ThrustLab is in development. Its solvers run and are checked against published engines where the Validation view says so; its tools and pages are still being finished.'));
  // every node is found before any is moved, since the moves empty the containers
  const flow = FAM.map((f) => card(f, 0));
  const chart = FAM.map((f) => card(f, 1));
  const rows = FAM.map((f) => card(f, 2));
  const cyc = card('liquid', 3);
  ws = window.DASWorkspace.mount({
    lab: 'thrust', name: 'ThrustLab', wordmark: '/lab/assets/thrustlab_wordmark.png?v=20261202h',
    drop: ['.boot-screen', '#hero3dFrame'],
    left: ['.controls'],
    right: [res('liquid', '#limitBanner'), res('liquid', '#liquidResults .model-status'), res('liquid', '#metrics'), res('solid', '#sWarn'), res('solid', '#sMetrics'), res('hybrid', '#hWarn'), res('hybrid', '#hMetrics'), res('electric', '#eMetrics'), ...rows],
    views: [
      {id: 'flow', label: 'Exhaust flow', nodes: flow},
      {id: '3d', label: '3D', src: src3d, still: () => { const id = cur().preset(); const e = E.list[id ?? {liquid: 'merlin1d', solid: 'rsrm', hybrid: 'htpb-large', electric: 'spt100'}[T.family?.() ?? 'liquid']]; return e ? {id: Object.keys(E.list).find((k) => E.list[k] === e), name: e.name, like: !id} : null; }, title: 'The engine in 3D', onReady: (live, w) => {
        w.addEventListener('das:pick', (e) => ws.select(e.detail?.name));
        w.addEventListener('das:station3d', (e) => ws.select(`${e.detail.label}, ${Math.round(e.detail.T)} K`));
        return link(live);
      }},
      {id: 'validation', label: 'Validation', nodes: ['#validation']},
      {id: 'method', label: 'Method and limits', group: 'Reference', doc: true, nodes: ['#methodology']},
      {id: 'about', label: 'About ThrustLab', group: 'Reference', doc: true, nodes: ['.hero-copy', {node: about}, '.concept-strip', '.mission-footer']},
    ],
    analysis: [{id: 'chart', label: 'Performance', nodes: chart}, {id: 'cycle', label: 'Engine cycle', cls: 'liquid-only', nodes: [cyc]}],
    researchSplit: 'validation',
    engine: () => cur()?.name() ?? 'Rocket engine',
    family: () => T.family(),
    openEngine: async (e) => {
      if (T.family() !== e.family) {
        T.setFamily(e.family);
        await waitFor(() => T[e.family].result());
      }
      T[e.family].load(e.id);
      await waitFor(() => T[e.family].preset() === e.id);
    },
    // a change to a preset turns it into a custom engine, which is no longer the named one
    sameEngine: (e) => T.family() === e.family && T[e.family].preset() === e.id,
    changedEngine: () => cur()?.preset() !== E.open?.id,
    fidelity: () => cur()?.result()?.model_status?.fidelity_label ?? 'Level 1: variable properties or equilibrium tables',
    solver: () => window.DAS_VERSION ?? '',
    warnings: () => [$('#limitBanner'), $('#sWarn'), $('#hWarn')],
    warningCount: () => {
      const r = cur()?.result();
      return r ? (r.warnings?.length ?? 0) + (r.separated_here ? 1 : 0) + (r.cycle_error ? 1 : 0) : 0;
    },
    results: () => {
      const r = cur()?.result();
      if (!r) return [];
      const f = T.family();
      const q = f === 'liquid' ? [['here', 'Isp here', r.isp_here_s, 's', 1], ['vac', 'Isp vacuum', r.isp_vacuum_s, 's', 1], ['sl', 'Isp sea level', r.isp_sea_level_s, 's', 1], ['f', 'Thrust here', r.thrust_here_N / 1e3, 'kN', 1], ['fv', 'Thrust vacuum', r.thrust_vacuum_N / 1e3, 'kN', 1],
        ['m', 'Propellant flow', r.mass_flow_kg_s, 'kg/s', 2], ['tc', 'Chamber temperature', r.chamber.chamber_temperature_K, 'K', 0], ['cs', 'c*', r.chamber.cstar_m_s, 'm/s', 0], ['me', 'Exit Mach number', r.chamber.exit_mach, '', 3], ['pe', 'Exit pressure', r.chamber.exit_pressure_Pa / 1e3, 'kPa', 2]]
        : f === 'electric' ? [['f', 'Thrust', r.thrust_N * 1e3, 'mN', 2], ['isp', 'Isp', r.isp_s, 's', 0], ['p', 'Input power', r.power_W / 1e3, 'kW', 3], ['eta', 'Efficiency', r.efficiency * 100, '%', 1], ['dv', 'Delta-v', r.delta_v_m_s / 1e3, 'km/s', 3]]
          : [['i', 'Total impulse', r.total_impulse_Ns, 'N s', 0], ['tb', 'Burn time', r.burn_time_s, 's', 2], ['fa', 'Average thrust', r.average_thrust_N, 'N', 1], ['fp', 'Peak thrust', r.peak_thrust_N, 'N', 1], ['pp', 'Peak pressure', r.peak_pressure_Pa / 1e6, 'MPa', 3], ['isp', 'Delivered Isp', r.isp_s, 's', 1]];
      return q.filter((x) => x[2] != null && isFinite(x[2])).map(([id, label, value, unit, digits]) => ({id: `${f}.${id}`, label, value, unit, digits}));
    },
    aliases: {'liquid.tc': ['Chamber temp'], 'liquid.me': ['Exit Mach'], 'liquid.pe': ['Exit pressure']},
    request: () => (cur()?.result() ? {route: T.family() === 'liquid' ? '/thrust/simulate' : `/thrust/${T.family()}`, input: cur().input()} : null),
    state: {
      get: () => ({family: T.family(), ...cur().get()}),
      set: async (s) => {
        if (T.family() !== s.family) {
          T.setFamily(s.family);
          await waitFor(() => T[s.family].result());
        }
        const before = T[s.family].result();
        T[s.family].set(s);
        await waitFor(() => T[s.family].result() !== before);
      },
      check: (s) => (FAM.includes(s.family) && s.f && typeof s.f === 'object' ? null : 'That file has no ThrustLab inputs in it.'),
    },
    exports: () => {
      const r = cur()?.result();
      const c = r?.altitude_curve ?? r?.curve;
      return c?.length ? [{label: T.family() === 'liquid' ? 'Altitude curve, CSV' : 'Burn curve, CSV', run: () => {
        const k = Object.keys(c[0]);
        download(`${slug(cur().name())}-curve.csv`, `${k.join(',')}\n${c.map((q) => k.map((x) => q[x] ?? '').join(',')).join('\n')}\n`, 'text/csv');
      }}] : [];
    },
    links: [['Liquid engines in 3D', '/thrust/3d/'], ['Solid, hybrid and electric in 3D', '/thrust/3d/motors/'], ['Validation', '/validation/'], ['Methodology', '/lab/methodology.html'], ['API reference', '/docs'], ['DAS LABS home', '/']],
    help: [{label: 'Method and limits', run: () => ws.show('method')}, {label: 'Validation', run: () => ws.show('validation')}],
    commands: () => [...document.querySelectorAll('.etype[data-family]')].map((b) => ({group: 'Engine family', name: b.querySelector('.etype-name').textContent, run: () => b.click()}))
      .concat([...document.querySelectorAll('.presets .preset')].filter((b) => !b.closest('[hidden]')).map((b) => ({group: 'Preset', name: b.textContent, run: () => b.click()}))),
    onSolved: (live) => link(live),
  });
  // the burn chart and the 3D motor show the same instant: the model's clock moves the cursor, a click moves the clock
  setInterval(() => {
    const m = ws.views['3d'].box.classList.contains('on') && ws.live()?.state;
    if (m?.res?.burn_time_s) window.DASPlot.cursor('burn', Math.min(m.t, m.res.burn_time_s));
  }, 100);
  addEventListener('das:burn', (e) => ws.live()?.setTime?.(e.detail));
  // liquids and the other three families have a viewer each: a change of family swaps the page in the frame
  function link(live) {
    const v = ws.views['3d'];
    if (!v.frame) return;
    if (!v.frame.src.includes(`${page()}?`)) {
      v.frame.remove();
      v.frame = null;
      if (v.box.classList.contains('on')) ws.show('3d');
      return;
    }
    if (!live?.showConsoleEngine) return;
    const c = cur();
    return T.family() === 'liquid' ? live.showConsoleEngine(c.input(), c.name(), c.preset()) : live.showConsoleEngine(T.family(), c.input(), c.name(), c.preset());
  }
  const sync = () => {
    ws.root.classList.toggle('fam-liquid', T.family() === 'liquid');
    if (T.family() !== 'liquid' && ws.layout.tab === 'cycle') ws.showTab('chart');
    ws.refresh();
  };
  addEventListener('thrust:family', () => {
    sync();
    // a family solved before is not solved again on the way back to it, so its model is asked for here
    if (cur()?.result()) link(ws.live());
  });
  sync();
  window.DASFields.attach(ws.root.querySelector('.wk-left'), {key: (i) => i.id || null, from: (s) => (s.family === T.family() ? s.f : null), meta: {
    of: {def: 'Oxidiser mass flow over fuel mass flow.'}, pc: {def: 'Stagnation pressure in the combustion chamber.', ...log(...window.ThrustState.ranges.pc), digits: 3},
    eps: {def: 'Nozzle exit area over throat area.', ...log(...window.ThrustState.ranges.eps), digits: 2}, alt: {def: 'Where the engine is running. Ambient pressure follows the standard atmosphere.'},
    etac: {def: 'Delivered c* over the ideal value for this mixture.', source: 'Typical value for the propellant pair'}, etap: {def: 'Hydraulic power out over shaft power in.', source: 'Assumed default'}, tit: {def: 'Gas temperature entering the turbine.', source: 'Typical value for the cycle'},
  }});
  fetch('/api').then((r) => r.json()).then((j) => {
    window.DAS_VERSION = j.version;
    ws.refresh();
  }).catch(() => {});
})();
