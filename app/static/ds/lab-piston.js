/* PistonLab in the shared workspace. */
(function () {
  'use strict';
  const P = window.PistonLab;
  const $ = (s) => document.querySelector(s);
  const cardOf = (s) => $(s).closest('.card');
  const b64 = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = () => {
    const b = P.input();
    delete b.include_trace;
    return b;
  };
  let ws = null;
  let sent = '';
  const link = (live) => {
    if (!live?.J) return;
    const j = JSON.stringify(body());
    if (j === sent) return;
    sent = j;
    return live.showConsoleEngine(JSON.parse(j), 'Your engine');
  };
  const FUEL = {gasoline: 'petrol', diesel: 'diesel', ethanol: 'ethanol', methanol: 'methanol'};
  const eng = () => {
    const b = P.input();
    const cc = (Math.PI / 4) * b.bore_m ** 2 * b.stroke_m * b.cylinders * 1000;
    return `${cc.toFixed(1)} L ${FUEL[b.fuel] ?? b.fuel} ${b.cylinders}-cylinder`;
  };
  ws = window.DASWorkspace.mount({
    lab: 'piston', name: 'PistonLab', wordmark: '/lab/assets/pistonlab_wordmark.png',
    drop: ['#bootScreen', '.hero-engine', '#open3d'],
    left: ['.controls'],
    right: [{node: $('#modeToggle')}, '#limitBanner', '#metricCards', '.model-status', '#summaryCard', '#configCard'],
    views: [
      {id: 'engine', label: 'Engine', fill: true, nodes: [{node: cardOf('#engineCanvas')}]},
      {id: '3d', label: '3D', src: () => {
        sent = JSON.stringify(body());
        return `/piston/3d/?embed=ws#e=${b64(body())}`;
      }, poster: '/lab/home/piston-entry-wide.webp?v=2', title: 'The engine in 3D', onReady: (live, w) => {
        live.setClock(P.crank);
        w.addEventListener('das:pick', (e) => ws.select(e.detail?.name));
        return link(live);
      }},
      {id: 'diagrams', label: 'Cycle diagrams', fill: true, nodes: ['#diagramsCard']},
      {id: 'feasibility', label: 'Feasibility', nodes: ['#feasCard']},
      {id: 'method', label: 'Method and limits', group: 'Reference', doc: true, nodes: ['#methodology']},
      {id: 'about', label: 'About PistonLab', group: 'Reference', doc: true, nodes: ['.hero-copy', '.concept-strip', '.mission-footer']},
    ],
    analysis: [
      {id: 'dyno', label: 'Dyno', nodes: [{node: cardOf('#dynoCanvas')}]},
      {id: 'work', label: 'Work and losses', cls: 'engineer-only', nodes: [{node: cardOf('#breakdownRows')}]},
      {id: 'energy', label: 'Energy balance', cls: 'engineer-only', nodes: [{node: cardOf('#energyBar')}]},
      {id: 'states', label: 'Crank states', cls: 'engineer-only', nodes: [{node: cardOf('#analysisRows')}]},
      {id: 'numerics', label: 'Numerics', cls: 'engineer-only', nodes: ['#numericsCard']},
    ],
    researchSplit: 'diagrams',
    engine: eng,
    fidelity: () => P.result()?.model_status?.fidelity_label ?? 'Level 1: variable properties or equilibrium tables',
    solver: () => window.DAS_VERSION ?? '',
    warnings: () => [$('#limitBanner')],
    warningCount: () => (P.result()?.operating_warnings ?? []).length,
    results: () => {
      const r = P.result();
      if (!r) return [];
      return [['p', 'Brake power', r.brake_power_W / 1e3, 'kW', 1], ['t', 'Brake torque', r.brake_torque_Nm, 'N m', 1], ['bmep', 'BMEP', r.bmep_Pa / 1e5, 'bar', 2], ['bsfc', 'BSFC', r.bsfc_g_per_kWh, 'g/kWh', 1],
        ['bte', 'Brake thermal efficiency', r.brake_thermal_efficiency * 100, '%', 2], ['ite', 'Indicated thermal efficiency', r.thermal_efficiency * 100, '%', 2], ['me', 'Mechanical efficiency', r.mechanical_efficiency * 100, '%', 2],
        ['pp', 'Peak pressure', r.peak_pressure_Pa / 1e5, 'bar', 1], ['tp', 'Peak mean gas temperature', r.peak_temperature_K, 'K', 0], ['tex', 'Exhaust temperature', r.exhaust_temperature_K, 'K', 0]]
        .filter((x) => x[2] != null && isFinite(x[2])).map(([id, label, value, unit, digits]) => ({id, label, value, unit, digits, origin: 'Calculated'}));
    },
    state: {get: P.getState, set: P.setState, check: (s) => (s.values && typeof s.values === 'object' ? null : 'That file has no PistonLab inputs in it.')},
    exports: () => [{label: 'Cycle trace, CSV', run: () => {
      const t = P.result()?.trace;
      if (!t?.length) return;
      const k = Object.keys(t[0]);
      window.DASWorkspace.download(`${window.DASWorkspace.slug(eng())}-trace.csv`, `${k.join(',')}\n${t.map((r) => k.map((c) => r[c] ?? '').join(',')).join('\n')}\n`, 'text/csv');
    }}],
    links: [['3D viewer', '/piston/3d/'], ['Validation', '/validation/'], ['Methodology', '/lab/methodology.html'], ['API reference', '/docs'], ['DAS LABS home', '/']],
    help: [{label: 'Guided tour', run: () => $('#tutorialButton')?.click()}, {label: 'Method and limits', run: () => ws.show('method')}],
    commands: () => [...document.querySelectorAll('#presetRow .preset')].map((b) => ({group: 'Preset', name: b.textContent, run: () => b.click()})).concat({group: 'Engine', name: 'Build a custom engine', run: () => $('#openBuilder').click()}),
    onPreset: (id) => P.setMode(id === 'explore' || id === 'presentation' ? 'enthusiast' : 'engineer'),
    onSolved: (live) => link(live),
  });
  window.DASFields.attach(ws.root.querySelector('.wk-left'), {key: (i) => i.dataset.key, from: (s) => s.values, meta: {
    equivalence_ratio: {def: 'Fuel-air ratio over the stoichiometric one. Below 1 is lean, above 1 is rich.'},
    combustion_efficiency: {def: 'Fraction of the fuel energy released in the cylinder.', source: 'Assumed default'},
    compression_ratio: {def: 'Cylinder volume at bottom dead centre over the volume at top dead centre.'},
    rod_ratio: {def: 'Connecting rod length over crank radius.'},
    wall_heat_transfer_multiplier: {def: 'Scales the Woschni wall heat loss. 1 is the correlation as published.', source: 'Assumed default'},
    friction_multiplier: {def: 'Scales the Chen-Flynn friction. 1 is the correlation as published.', source: 'Assumed default'},
    d_theta_deg: {def: 'Crank-angle step of the integration. Numerics, not physics.'},
    burn_duration_deg: {def: 'Crank angle over which the Wiebe function burns the charge.'}, combustion_start_deg: {def: 'Start of combustion, relative to top dead centre. Negative is before it.'},
  }});
  fetch('/api').then((r) => r.json()).then((j) => {
    window.DAS_VERSION = j.version;
    ws.refresh();
  }).catch(() => {});
})();
