/* PropulsionLab in the shared workspace. */
(function () {
  'use strict';
  const P = window.PropulsionLab;
  const {el} = window.DASWorkspace;
  const $ = (s) => document.querySelector(s);
  const TJ = '#turbojetWorkspace';
  const ADV = '#advancedEngineWorkspace';
  const ENGINE = {turbojet: 'j85', turbofan: 'cfm56', turboprop: 'turboprop', ramjet: 'ramjet', scramjet: 'scramjet'};
  const tab = (id, label, panel, group, note) => ({id, label, group, note, nodes: [`#${panel}`], onShow: () => {
    const b = $(`.tab-button[data-tab="${id}"]`);
    if (b && !b.classList.contains('active')) b.click();
  }});
  let ws = null;
  let linking = false;
  // the engine opened by name: whether it is still that one, and whether its inputs were touched
  const E = window.DASEngines;
  const own = () => (E.open?.family === P.engine() ? E.open : null);
  const name3d = () => (own() ? `${own().name}${E.unchanged(P.solvedInput()) ? '' : ', changed'}` : `${P.label()} from the console`);
  const link = (live) => {
    if (!live?.J || !P.result()) return;
    return live.showConsoleEngine(P.engine(), P.solvedInput(), name3d(), own()?.id, !!own() && E.unchanged(P.solvedInput()));
  };
  const table = () => Object.values(P.result()?.station_table ?? {});
  const heat = (s) => s.stagnation_temperature_K ?? s.Tt_K;
  const press = (s) => s.stagnation_pressure_Pa ?? s.Pt_Pa;
  // Pick the console's station for a point of the 3D model: the one with the same total temperature and pressure
  const follow = (q) => {
    let best = null;
    let d0 = 0.05;
    for (const s of table()) {
      const d = Math.abs(heat(s) / q.T - 1) + Math.abs(press(s) / q.p - 1);
      if (d < d0) [d0, best] = [d, s];
    }
    if (!best) return;
    linking = true;
    P.setStation(best.station);
    linking = false;
  };
  // a rotor or combustor picked in 3D: the station it delivers to is the first one behind it
  const behind = (live) => {
    const part = live.inspect.tree.selection.at(-1);
    if (!part || !['rotor', 'combustor'].includes(part.layer)) return;
    const {center} = live.st.focusOf(part.obj);
    const i = live.J.stations.findIndex((s) => s.kind !== 'bypass' && s.z < center.z);
    if (i < 0) return;
    follow({T: live.J.stations[i].Tt, p: live.J.stations[i].Pt});
    live.setStation(i);
  };
  // station numbers the solver uses, against the 3D model's station names
  const near = (live) => {
    const s = table().find((x) => x.station === P.station());
    if (!s || !live?.J) return;
    const [T, p] = [heat(s), press(s)];
    let best = -1;
    let d0 = Infinity;
    live.J.stations.forEach((q, i) => {
      const d = Math.abs(q.Tt / T - 1) + Math.abs(q.Pt / p - 1);
      if (d < d0) [d0, best] = [d, i];
    });
    if (best >= 0 && d0 < 0.05) live.setStation(best);
  };
  ws = window.DASWorkspace.mount({
    lab: 'propulsion', name: 'PropulsionLab', wordmark: '/lab/assets/propulsionlab_wordmark.png',
    drop: ['#bootScreen', '.hero-embed', '.hero-reserved'],
    left: ['.engine-card-grid', {sel: '#simulationForm', mirror: TJ}, {sel: '#advancedEngineForm', mirror: ADV}],
    right: [{sel: `${TJ} > .results-panel`, mirror: TJ}, {sel: `${ADV} > .results-panel`, mirror: ADV}],
    views: [
      {id: 'engine', label: 'Engine', nodes: ['.viewer-panel']},
      {id: '3d', label: '3D', src: () => `/jet/3d/?embed=ws#g=${own()?.id ?? ENGINE[P.engine()] ?? 'cfm56'}`, still: () => (own() ? {id: own().id, name: own().name} : {id: ENGINE[P.engine()], name: E.list[ENGINE[P.engine()]]?.name ?? P.label(), like: true}), title: 'The engine in 3D',
        onReady: (live, w) => {
          w.addEventListener('das:pick', (e) => {
            if (e.detail) behind(live);
            ws.select(e.detail?.name);
          });
          w.addEventListener('das:station3d', (e) => !linking && follow(e.detail));
          return Promise.resolve(link(live)).then(() => near(live));
        }},
      tab('graphs', 'Graphs', 'graphsTab'),
      tab('compare', 'Engine comparison', 'compareTab', 'Studies'), tab('offdesign', 'Off-design', 'offDesignTab', 'Studies'), tab('mission', 'Mission', 'missionTab', 'Studies'),
      tab('compressormap', 'Compressor map', 'compressorMapTab', 'Studies'), tab('optimize', 'Optimise', 'optimizeTab', 'Studies'), tab('sensitivity', 'Sensitivity', 'sensitivityTab', 'Studies'),
      tab('transient', 'Transient', 'transientTab', 'Studies'), tab('vargeo', 'Variable geometry', 'vargeoTab', 'Studies'),
      tab('casestudies', 'Case studies', 'caseStudiesTab', 'Reference'), {...tab('manual', 'User manual', 'manualTab', 'Reference'), doc: true},
      {id: 'about', label: 'About and assumptions', group: 'Reference', doc: true, nodes: ['.hero-copy', '.concept-strip', '.assumptions-panel', '#creator', '.mission-footer']},
    ],
    analysis: [
      {id: 'stations', label: 'Stations', nodes: [{sel: '#stationTableWrap', mirror: TJ}, {node: $('#advancedStationTableBody').closest('.table-wrap'), mirror: ADV}]},
      {id: 'chart', label: 'Station chart', nodes: [{node: $('#stationCanvas').parentElement, mirror: TJ}, {node: $('#advancedStationCanvas').parentElement, mirror: ADV}]},
      {id: 'sweep', label: 'Parameter sweep', nodes: ['.sweep-panel', '.advanced-sweep-panel']},
    ],
    researchSplit: 'graphs',
    engine: () => (own() ? `${own().name}${E.unchanged(P.input()) ? '' : ', changed'}` : P.label()),
    family: () => P.engine(),
    openEngine: (e) => P.setState(P.engineState(e)),
    sameEngine: (e) => e.family === P.engine(),
    changedEngine: () => !E.unchanged(P.input()),
    setStation: (n) => {
      const s = table().find((x) => String(x.station) === String(n));
      if (s) P.setStation(s.station);
      return !!s;
    },
    fidelity: () => P.result()?.model_status?.fidelity_label ?? 'Level 0: constant properties, ideal components',
    changed: () => !!P.solvedInput() && JSON.stringify(P.input()) !== JSON.stringify(P.solvedInput()),
    solver: () => window.DAS_VERSION ?? '',
    warnings: () => [$('#warnings'), $('#advancedWarnings')],
    warningCount: () => (P.result()?.warnings ?? []).length,
    results: () => {
      const r = P.result();
      if (!r) return [];
      const q = [['thrust', 'Net thrust', r.thrust_kN, 'kN', 2], ['tsfc', 'TSFC', r.TSFC_kg_per_kN_hr, 'kg/(kN h)', 2], ['st', 'Specific thrust', r.specific_thrust_N_per_kg_s, 'N s/kg', 1], ['far', 'Fuel-air ratio', r.fuel_air_ratio, '', 5],
        ['wf', 'Fuel flow', r.fuel_flow_kg_s, 'kg/s', 3], ['v9', 'Exit velocity', r.exit_velocity_m_s, 'm/s', 1], ['eth', 'Thermal efficiency', r.thermal_efficiency_estimate == null ? null : r.thermal_efficiency_estimate * 100, '%', 2],
        ['ep', 'Propulsive efficiency', r.propulsive_efficiency_estimate == null ? null : r.propulsive_efficiency_estimate * 100, '%', 2], ['eo', 'Overall efficiency', r.overall_efficiency_estimate == null ? null : r.overall_efficiency_estimate * 100, '%', 2], ['psh', 'Shaft power', r.shaft_power_kW, 'kW', 0]];
      return q.filter((x) => x[2] != null).map(([id, label, value, unit, digits]) => ({id, label, value, unit, digits}));
    },
    aliases: {eo: ['Overall η'], eth: ['Thermal η'], ep: ['Propulsive η']},
    request: () => (P.solvedInput() ? {route: `/simulate/${P.engine()}`, input: P.solvedInput()} : null),
    state: {get: P.getState, set: P.setState, check: (s) => (typeof s.tj === 'object' && (s.e == null || ENGINE[s.e]) ? null : 'The engine in that file is not one PropulsionLab knows.')},
    exports: () => [
      {label: 'Station table, CSV', run: () => $(P.engine() === 'turbojet' ? '#exportStationCsvButton' : '#exportAdvancedStationCsvButton')?.click()},
      {label: 'Python script', run: () => $('#exportPythonButton').click()},
      {label: 'Copy link to this engine', run: () => $(P.engine() === 'turbojet' ? '#shareLinkButton' : '#shareAdvancedLinkButton')?.click()}],
    links: [['3D viewer', '/jet/3d/'], ['Inverse solver', '/lab/inverse.html'], ['Validation', '/validation/'], ['Methodology', '/lab/methodology.html'], ['API reference', '/docs'], ['DAS LABS home', '/']],
    help: [{label: 'Guided tour', run: () => $('#tutorialButton')?.click()}, {label: 'User manual', run: () => ws.show('manual')}, {label: 'Methodology', href: '/lab/methodology.html'}, {label: 'Validation', href: '/validation/'}],
    commands: () => [...document.querySelectorAll('.engine-card')].map((b) => ({group: 'Engine', name: b.querySelector('.ec-name').textContent, run: () => b.click()}))
      .concat([...document.querySelectorAll('#presetSelect option')].filter((o) => o.value).map((o) => ({group: 'Preset', name: o.textContent, run: () => {
        if (P.engine() !== 'turbojet') $('.engine-card[data-engine="turbojet"]').click();
        $('#presetSelect').value = o.value;
        $('#presetSelect').dispatchEvent(new Event('change', {bubbles: true}));
      }}))),
    onSolved: (live) => {
      attachFields();
      return Promise.resolve(link(live)).then(() => live && near(live));
    },
  });
  const attachFields = () => window.DASFields.attach(ws.root.querySelector('.wk-left'), {key: (i) => (i.name && !i.closest('.profile-tools') ? i.name : null), from: (s) => (s.e !== P.engine() ? null : s.e === 'turbojet' ? s.tj : s.adv)});
  attachFields();
  addEventListener('das:tab', (e) => ws.show(e.detail === 'dashboard' ? 'engine' : e.detail));
  addEventListener('das:station', (e) => {
    ws.select(e.detail.name);
    if (!linking) near(ws.live());
  });
  fetch('/api').then((r) => r.json()).then((j) => {
    window.DAS_VERSION = j.version;
    ws.refresh();
  }).catch(() => {});
})();
