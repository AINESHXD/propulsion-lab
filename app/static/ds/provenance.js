/* What kind of number each result is, and where it comes from. The laboratories, their exports and their reports all read this
   one list. DASProvenance.of(lab, id) -> {kind, method, needs, limits, sources, check}; .open(lab, result, context) shows it. */
(function () {
  'use strict';
  const KINDS = {
    Measured: 'Read from an instrument, in a source that is named.',
    'Published reference': 'Printed by somebody else. Its own origin may not be known.',
    Calculated: 'The solver works it out from the inputs, by solving the model.',
    Derived: 'Arithmetic on calculated numbers, with no further physics.',
    Interpolated: 'Read between two calculated points by a straight line. The solver was not run there.',
    Assumed: 'Chosen as a typical value. No measurement of this engine stands behind it.',
    Representative: 'Typical of the class of engine, not this one.',
    Illustrative: 'Drawn to explain. It carries no information about the solution.',
  };
  const JET = 'One-dimensional energy and pressure balance from station to station, steady flow, with component efficiencies as inputs.';
  const PIS = 'First-law balance of the closed cylinder, marched in crank angle, with Wiebe heat release, Woschni wall heat loss and Chen-Flynn friction.';
  const LIQ = 'Tabulated chemical equilibrium in the chamber, one-dimensional shifting expansion, and a power balance of the engine cycle.';
  const JET_ASSUME = ['Component efficiencies and pressure losses are inputs, usually typical values', 'No blade rows, no swirl, no radial variation'];
  const PIS_ASSUME = ['Without valve timing and sizes the cylinder fills completely at every speed, so torque is high and nearly flat', 'The gas in the cylinder is one or two uniform zones'];
  const LIQ_ASSUME = ['Characteristic velocity efficiency is a typical value for the propellant pair: 1 % on it is 1 % on the answer', 'The gas stays in chemical equilibrium through the nozzle; freezing it lowers the answer by 4 to 6 %'];
  const q = (kind, method, extra = {}) => ({kind, method, ...extra});
  const jet = (kind, how, extra) => q(kind, how, {basis: JET, assumptions: JET_ASSUME, methodology: '/lab/methodology.html', ...extra});
  const pis = (kind, how, extra) => q(kind, how, {basis: PIS, assumptions: PIS_ASSUME, sources: ['woschni1967', 'chenflynn1965'], methodology: '/piston/#methodology', ...extra});
  const liq = (kind, how, extra) => q(kind, how, {basis: LIQ, assumptions: LIQ_ASSUME, sources: ['rp1311'], methodology: '/thrust/#methodology', ...extra});
  const D = {
    propulsion: {
      thrust: jet('Calculated', 'Momentum and pressure thrust at the nozzle exits, less the momentum of the air taken in.', {limits: 'Not compared with measurements: thrust scales with the air mass flow, which is an input.'}),
      tsfc: jet('Derived', 'Fuel flow divided by net thrust.', {check: {turbofan: ['jet-tsfc-l0', 'The turbofan model has been compared with 26 certified engines at take-off.']}, limits: 'The comparison is at sea level and take-off power. It does not give the error at another condition.'}),
      st: jet('Derived', 'Net thrust divided by total air mass flow.'),
      far: jet('Calculated', 'Energy balance of the combustor for the turbine inlet temperature you set.'),
      wf: jet('Derived', 'Fuel-air ratio times core air mass flow, with reheat fuel if there is any.'),
      v9: jet('Calculated', 'Isentropic expansion from the nozzle total pressure to its exit pressure, scaled by the nozzle efficiency.'),
      eth: jet('Derived', 'Rise in kinetic energy of the streams divided by the fuel energy.'),
      ep: jet('Derived', 'Thrust power divided by the rise in kinetic energy.'),
      eo: jet('Derived', 'Thrust power divided by the fuel energy.'),
      psh: jet('Calculated', 'Power balance of the free turbine after the compressor has taken its share.'),
    },
    piston: {
      p: pis('Calculated', 'Indicated work per cycle less friction work, times the cycles per second.', {check: ['piston-gx160-torque', 'Torque, and so power, reads about 43 % high against the one engine measured so far.']}),
      t: pis('Derived', 'Brake work per cycle divided by the crank angle of a cycle.', {check: ['piston-gx160-torque', 'Reads about 43 % high against the one engine measured so far.']}),
      bmep: pis('Derived', 'Brake work per cycle divided by the swept volume.'),
      bsfc: pis('Derived', 'Fuel flow divided by brake power.', {check: ['piston-gx160-bsfc', 'Reads about 13 % high against the one engine measured so far.']}),
      bte: pis('Derived', 'Brake power divided by the fuel energy flow.'), ite: pis('Derived', 'Indicated power divided by the fuel energy flow.'), me: pis('Derived', 'Brake work divided by indicated work.'),
      pp: pis('Calculated', 'Highest cylinder pressure over the cycle, at the crank-angle step set in the inputs.', {limits: 'No measured pressure trace has been compared yet.'}),
      tp: pis('Calculated', 'Highest mean gas temperature. The burned zone is hotter than the mean.'),
      tex: pis('Calculated', 'Gas temperature after blowdown to the exhaust pressure.'),
    },
    thrust: {
      'liquid.here': liq('Derived', 'Thrust at this altitude divided by the weight flow of propellant.', {check: ['rocket-isp-vacuum', 'Compared with seven published engines.']}),
      'liquid.vac': liq('Calculated', 'Momentum and pressure thrust into a vacuum, divided by the weight flow of propellant.', {check: ['rocket-isp-vacuum', 'Compared with seven published engines, most of whose figures still need a primary source.']}),
      'liquid.sl': liq('Calculated', 'As in vacuum, less the pressure of the air on the nozzle exit.', {check: ['rocket-isp-sea_level', 'Compared with published sea-level figures. A separated nozzle is outside the model.']}),
      'liquid.f': liq('Derived', 'Vacuum thrust less ambient pressure on the exit area.'), 'liquid.fv': liq('Derived', 'The engine is sized to the thrust you set, so this follows from it.'),
      'liquid.m': liq('Derived', 'Thrust divided by effective exhaust velocity.'), 'liquid.tc': liq('Interpolated', 'Read from equilibrium tables between calculated chamber pressures and mixture ratios.', {limits: 'The table spacing sets how fine this can be.'}),
      'liquid.cs': liq('Calculated', 'Ideal characteristic velocity from the tables times the efficiency you set.'), 'liquid.me': liq('Calculated', 'Where the expansion meets the area ratio you set.'), 'liquid.pe': liq('Calculated', 'Pressure at the area ratio you set, from the same expansion.'),
      ...Object.fromEntries([['i', 'Thrust summed over the burn.', 'Derived'], ['tb', 'When the grain has burned through or the pressure has fallen.', 'Calculated'], ['fa', 'Total impulse divided by burn time.', 'Derived'], ['fp', 'Highest thrust over the burn.', 'Calculated'], ['pp', 'Highest chamber pressure over the burn.', 'Calculated'], ['isp', 'Total impulse divided by the weight of propellant.', 'Derived']].flatMap(([id, m, k]) => ['solid', 'hybrid'].map((f) => [`${f}.${id}`, q(k, m, {basis: f === 'solid' ? 'Mass balance of the chamber with a burning-rate law, over the geometry of the grain.' : 'Regression-rate law for the fuel port with the oxidiser flow you set.', assumptions: ['Burning-rate or regression coefficients are published or typical values for the propellant'], check: f === 'solid' ? ['rocket-other', 'One large motor. Its burn time and peak pressure were fitted, so they are not evidence.'] : null, methodology: '/thrust/#methodology'})]))),
      ...Object.fromEntries([['f', 'Exhaust speed times ion mass flow, with a divergence factor.', 'Calculated'], ['isp', 'Thrust divided by the weight flow of propellant.', 'Derived'], ['p', 'Beam or discharge power plus the losses you set.', 'Derived'], ['eta', 'Jet power divided by input power.', 'Derived'], ['dv', 'Rocket equation for the masses you set.', 'Derived']].map(([id, m, k]) => [`electric.${id}`, q(k, m, {basis: 'Ion acceleration through the voltage you set, with efficiencies as inputs.', assumptions: ['Mass utilisation, divergence and power efficiencies are typical values'], check: ['rocket-other', 'Four published thrusters; two of them were used in the fit.'], sources: ['goebel'], methodology: '/thrust/#methodology'})])),
    },
  };
  const of = (lab, id) => D[lab]?.[id] ?? q('Calculated', 'Worked out by the solver from the inputs shown.');

  let known = null; // sources and comparison figures, fetched once when a card is first opened
  const facts = () => (known ??= fetch('/validation/benchmarks').then((r) => (r.ok ? r.json() : null)).catch(() => null));

  /** the card behind a number. ctx: {engine, model, solver, solved, family, value} */
  function open(lab, r, ctx) {
    const {el, dialog} = window.DASWorkspace;
    const p = of(lab, r.id);
    const row = (k, v) => (v ? el('tr', {}, el('td', {style: 'width:11em;color:var(--text-3)'}, k), el('td', {}, v)) : null);
    const list = (a) => el('ul', {style: 'margin:0;padding-left:16px'}, ...a.map((t) => el('li', {}, t)));
    const check = Array.isArray(p.check) ? p.check : p.check?.[ctx.family];
    const agree = el('span', {}, check ? check[1] : 'Not compared with measured data.');
    const src = el('span', {}, p.sources?.length ? 'Loading' : 'None named for this quantity');
    dialog(r.label, el('div', {}, el('p', {style: 'font-size:22px;color:var(--text);margin-bottom:2px;font-variant-numeric:tabular-nums'}, ctx.value), el('p', {}, el('b', {style: 'color:var(--text)'}, r.origin ?? p.kind), `. ${KINDS[r.origin ?? p.kind]}`),
      el('table', {}, el('tbody', {}, ...[row('How', p.method), row('Model', p.basis), row('Fidelity', ctx.model), row('Operating point', ctx.engine), row('Unrounded', r.value == null ? null : `${r.value} ${r.unit}`), row('Assumptions', p.assumptions ? list(p.assumptions) : null), row('Limits', p.limits), row('Checked', agree),
        row('Uncertainty', 'None is quoted for this point. The comparison above is at other conditions, and moving the inputs is the honest way to see how sure this is.'), row('Sources', src), row('Solver', [ctx.solver && `version ${ctx.solver}`, ctx.solved && `solved ${ctx.solved}`].filter(Boolean).join(', '))].filter(Boolean))),
      el('p', {style: 'margin-top:12px'}, ...(check ? [el('a', {href: `/validation/?record=${check[0]}`, target: '_blank'}, 'The comparison'), '   '] : []), p.methodology ? el('a', {href: p.methodology, target: '_blank'}, 'The method') : '')), [...(ctx.pin ? [[ctx.pinned ? 'Unpin from the top' : 'Pin to the top', ctx.pin]] : []), ['Close', () => {}]]);
    facts().then((d) => {
      if (!d) return void (src.textContent = p.sources?.length ? 'Could not be loaded' : src.textContent);
      if (check) {
        const s = d.records.find((x) => x.id === check[0])?.statistics;
        if (s?.evaluated) agree.textContent = `${check[1]} Mean signed percentage error ${s.mspe > 0 ? '+' : '\u2212'}${Math.abs(s.mspe).toFixed(1)}%, mean absolute ${s.mape.toFixed(1)}%, worst ${s.maxape.toFixed(1)}%, over ${s.evaluated} cases.`;
      }
      if (p.sources?.length) src.replaceChildren(...p.sources.flatMap((id, i) => {
        const f = d.references.find((x) => x.id === id);
        return f ? [i ? '; ' : '', `${f.title}${f.year ? ` (${f.year})` : ''}${f.status === 'read' ? '' : f.status === 'record' ? ', record confirmed, text not read' : ', not checked'}`] : [];
      }));
    });
  }
  window.DASProvenance = {KINDS, of, open, facts};
})();
