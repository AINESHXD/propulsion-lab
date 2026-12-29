/* The validation page. One request brings every record; the address holds what is on show, so a refresh, a shared link and
   the back button all return to it, and the cards, charts and tables are always drawn from the same record. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const {el, download} = window.DASWorkspace;
  const LABS = {propulsion: 'PropulsionLab', piston: 'PistonLab', thrust: 'ThrustLab'};
  const HUE = {propulsion: 'var(--jet)', piston: 'var(--piston)', thrust: 'var(--thrust)'};
  // display units for a quantity stored in SI-based units; the statistics in per cent do not change with them
  const UNITS = {'kg/(kN h)': [['kg/(kN h)', 1, 2], ['lb/(lbf h)', 0.00980665, 4], ['g/(kN s)', 1 / 3.6, 3]]};
  const CHARTS = [['pair', 'Predicted against reference'], ['error', 'Error against reference'], ['spread', 'Distribution of errors'], ['bypass', 'Error against bypass ratio'], ['paired', 'Constant against variable']];
  let D = null;
  let S = {};
  let sort = {key: null, down: false};
  let find = '';
  const sign = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${Math.abs(v).toFixed(d)}`;
  const fix = (v, d) => (v == null || !isFinite(v) ? 'not available' : v.toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d}));
  const sib = (r) => D.records.find((x) => x.id !== r.id && x.id.replace(/l[01]$/, '') === r.id.replace(/l[01]$/, ''));

  // ---------------------------------------------------------------- the address
  const read = () => {
    const q = new URLSearchParams(location.search);
    const lab = LABS[q.get('lab')] ? q.get('lab') : null;
    const known = (id) => D.records.some((r) => r.id === id);
    let id = q.get('record');
    let note = '';
    if (id && !known(id)) {
      note = `There is no record called ${id}. Showing the first one.`;
      id = null;
    }
    id ??= lab ? D.records.find((r) => r.lab === lab && r.kind !== 'missing')?.id : 'jet-tsfc-l0';
    const model = q.get('model');
    if (model && !q.get('record') && /l[01]$/.test(id)) {
      if (model === 'variable') id = id.replace(/l0$/, 'l1');
      else if (model !== 'constant') note = `There is no gas model called ${model}. Showing constant properties.`;
    } else if (model && /l[01]$/.test(id)) id = id.replace(/l[01]$/, model === 'variable' ? 'l1' : 'l0');
    const chart = CHARTS.some(([k]) => k === q.get('chart')) ? q.get('chart') : 'pair';
    return {lab, id, chart, unit: Number(q.get('unit')) || 0, note};
  };
  const write = (next, push = true) => {
    S = {...S, note: '', ...next};
    const q = new URLSearchParams();
    if (S.lab) q.set('lab', S.lab);
    q.set('record', S.id.replace(/-l[01]$/, '-l0'));
    if (/l[01]$/.test(S.id)) q.set('model', S.id.endsWith('l1') ? 'variable' : 'constant');
    if (S.chart !== 'pair') q.set('chart', S.chart);
    if (S.unit) q.set('unit', S.unit);
    history[push ? 'pushState' : 'replaceState'](null, '', `?${q}${push ? '' : location.hash}`);
    paint();
  };

  // ---------------------------------------------------------------- overview and list
  const matrix = () => {
    const kinds = Object.entries(D.kinds).filter(([k]) => D.records.some((r) => r.kind === k));
    const t = el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Laboratory'), ...kinds.map(([, n]) => el('th', {scope: 'col'}, n)))));
    t.append(el('tbody', {}, ...Object.entries(LABS).map(([lab, name]) => el('tr', {}, el('th', {scope: 'row'}, name), ...kinds.map(([k, n]) => {
      const rs = D.records.filter((r) => r.lab === lab && r.kind === k);
      return el('td', {}, rs.length ? el('button', {class: 'btn', type: 'button', style: 'min-height:26px;padding:0 10px', 'aria-label': `${rs.length} records: ${n}, ${name}`, onclick: () => {
        write({lab, id: rs[0].id});
        $('#vvRecord').scrollIntoView({block: 'start'});
      }}, String(rs.length)) : el('span', {class: 'faint'}, 'None'));
    })))));
    $('#vvMatrix').replaceChildren(t);
  };
  const list = () => {
    const pick = el('div', {class: 'seg', role: 'group', 'aria-label': 'Laboratory', style: 'margin-bottom:8px'}, ...[[null, 'All'], ...Object.entries(LABS).map(([k, n]) => [k, n.replace('Lab', '')])].map(([k, n]) =>
      el('button', {type: 'button', 'aria-pressed': String(S.lab === k), onclick: () => {
        const cur = D.records.find((r) => r.id === S.id);
        write({lab: k, id: !k || cur.lab === k ? S.id : D.records.find((r) => r.lab === k).id});
      }}, n)));
    const kids = [pick];
    for (const [lab, name] of Object.entries(LABS)) {
      if (S.lab && S.lab !== lab) continue;
      kids.push(el('h3', {}, name));
      for (const r of D.records) {
        if (r.lab !== lab || r.id.endsWith('-l1')) continue;
        const on = S.id.replace(/-l1$/, '-l0') === r.id;
        kids.push(el('button', {type: 'button', 'aria-current': on ? 'true' : null, onclick: () => write({id: r.id})}, r.title.replace(/, constant gas properties$/, ''), el('small', {}, r.kind_name)));
      }
    }
    $('#vvList').replaceChildren(...kids);
  };

  // ---------------------------------------------------------------- one record
  const unitOf = (r) => UNITS[r.unit]?.[S.unit] ?? [r.unit || '', 1, r.cases.length && Math.max(...r.cases.map((c) => Math.abs(c.reference ?? 0))) < 5 ? 4 : 1];
  const cards = (r) => {
    const s = r.statistics;
    if (!s || !s.evaluated) return null;
    const pc = Math.round(s.confidence_level * 100);
    const band = (k, d, f) => (s.intervals?.[k] ? `${pc}% interval ${f(s.intervals[k][0], d)} to ${f(s.intervals[k][1], d)}${k === 'rank_correlation' ? '' : '%'}` : '');
    const [u, k, d] = unitOf(r);
    const abs = (v, dd) => v.toFixed(dd);
    const rows = [[D.metrics.mspe.name, `${sign(s.mspe)}%`, `${s.over} of ${s.evaluated} read high, ${s.under} low. ${band('mspe', 1, sign)}`],
      [D.metrics.mape.name, `${s.mape.toFixed(1)}%`, band('mape', 1, abs)], [D.metrics.mdape.name, `${s.mdape.toFixed(1)}%`, band('mdape', 1, abs)],
      [D.metrics.maxape.name, `${s.maxape.toFixed(1)}%`, 'The largest single disagreement. One case, so no interval.'],
      [`${D.metrics.rmse.name}, ${u}`, fix(s.rmse * k, d), 'In the units of the quantity'],
      ...(s.rank_correlation == null || s.evaluated < 5 ? [] : [[D.metrics.rank_correlation.name, s.rank_correlation.toFixed(2), band('rank_correlation', 2, abs)]])];
    const out = [...(s.failed ?? []).map((f) => `${f.name}: ${f.reason ?? f.failed ?? 'the solver found no solution'}`), ...(s.excluded ?? []).map((f) => `${f.name}: ${f.reason ?? f.excluded}`)];
    return [el('dl', {class: 'stats'}, ...rows.map(([a, b, c]) => el('div', {}, el('dt', {}, a), el('dd', {}, b), el('small', {}, c)))),
      el('p', {class: 'cap'}, `${s.evaluated} of ${s.attempted} cases evaluated${s.failed.length ? `, ${s.failed.length} failed` : ''}${s.excluded.length ? `, ${s.excluded.length} left out` : ''}. ${Object.keys(s.intervals ?? {}).length ? 'Intervals come from resampling these cases; they do not cover doubt about the assumptions.' : ''}`),
      out.length ? el('ul', {class: 'cap'}, ...out.map((t) => el('li', {}, t))) : null];
  };
  const spec = (r) => {
    const cs = r.cases.filter((c) => c.predicted != null && c.percent != null && !c.excluded && !c.failed);
    const [u, k, d] = unitOf(r);
    const color = HUE[r.lab];
    const groups = [...new Set(cs.map((c) => c.group ?? r.quantity))];
    const shape = ['circle', 'square', 'triangle'];
    const of = (f, names) => groups.map((g, i) => {
      const q = cs.filter((c) => (c.group ?? r.quantity) === g);
      return {name: groups.length > 1 ? g : 'One case', color: i ? 'var(--text)' : color, shape: shape[i % 3], scatter: true, pts: q.map(f), names: q.map((c) => c.name), cases: q};
    });
    const xy = {label: `Reference ${r.quantity.toLowerCase()}`, unit: u};
    const all = cs.flatMap((c) => [c.reference, c.predicted]).map((v) => v * k);
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    const pad = (hi - lo || hi) * 0.06;
    const zero = (a, b, name = 'No error') => ({name, color: 'var(--text-3)', dash: '5 4', quiet: true, pts: [[a, 0], [b, 0]]});
    const more = (q, i) => (q.cases ? `Error ${sign(q.cases[i].percent, 2)}%` : '');
    const refs = cs.map((c) => c.reference * k);
    const [ra, rb] = [Math.min(...refs), Math.max(...refs)];
    if (S.chart === 'error') return {title: `${r.title}: error against reference`, x: xy, y: [{label: 'Signed error', unit: '%', zero: true}], series: [zero(ra, rb), ...of((c) => [c.reference * k, c.percent])], origin: 'Calculated'};
    if (S.chart === 'bypass') return {title: `${r.title}: error against bypass ratio`, x: {label: 'Bypass ratio', unit: ''}, y: [{label: 'Signed error', unit: '%', zero: true}], series: [zero(0, 12), ...of((c) => [c.bypass_ratio, c.percent])], origin: 'Calculated'};
    if (S.chart === 'spread') {
      const w = Math.max(1, Math.ceil((Math.max(...cs.map((c) => c.percent)) - Math.min(...cs.map((c) => c.percent))) / 9));
      const a = Math.floor(Math.min(...cs.map((c) => c.percent)) / w) * w;
      const n = Math.floor((Math.max(...cs.map((c) => c.percent)) - a) / w) + 1;
      const bins = Array.from({length: n}, (_, i) => cs.filter((c) => Math.floor((c.percent - a) / w) === i).length);
      return {title: `${r.title}: distribution of signed errors`, x: {label: 'Signed error', unit: `%, bins of ${w}`, cats: bins.map((_, i) => `${sign(a + i * w, 0)} to ${sign(a + (i + 1) * w, 0)}`)}, y: [{label: 'Cases', unit: '', zero: true}],
        series: [{name: 'Cases', color, bars: true, pts: bins.map((b, i) => [i, b])}], origin: 'Calculated'};
    }
    if (S.chart === 'paired' && sib(r)) {
      const [a, b] = [r, sib(r)].sort((p, q) => (p.id < q.id ? -1 : 1));
      const both = a.cases.map((c) => [c, b.cases.find((q) => q.id === c.id)]).filter(([p, q]) => p.percent != null && q?.percent != null);
      const m = Math.max(...both.flatMap(([p, q]) => [Math.abs(p.percent), Math.abs(q.percent)])) * 1.05;
      return {title: 'Size of the error with constant and variable gas properties', x: {label: 'Absolute error, constant properties', unit: '%', min: 0, max: m}, y: [{label: 'Absolute error, variable properties', unit: '%', min: 0, max: m}],
        series: [{name: 'Same size of error', color: 'var(--text-3)', dash: '5 4', quiet: true, pts: [[0, 0], [m, m]]}, {name: 'One engine', color, scatter: true, pts: both.map(([p, q]) => [Math.abs(p.percent), Math.abs(q.percent)]), names: both.map(([p]) => p.name)}], origin: 'Calculated'};
    }
    return {title: `${r.title}: predicted against reference`, x: {...xy, min: lo - pad, max: hi + pad}, y: [{label: `Predicted ${r.quantity.toLowerCase()}`, unit: u, min: lo - pad, max: hi + pad}],
      series: [{name: 'Perfect agreement', color: 'var(--text-3)', dash: '5 4', quiet: true, pts: [[lo - pad, lo - pad], [hi + pad, hi + pad]]}, ...of((c) => [c.reference * k, c.predicted * k])], more, origin: 'Calculated'};
  };
  const says = (r) => {
    const s = r.statistics;
    if (S.chart === 'pair') return `Each mark is one case. On the dashed line the model and the reference agree; above it the model reads high. ${s.over} of ${s.evaluated} sit above it.`;
    if (S.chart === 'error') return 'A slope here would mean the error depends on the size of the quantity. The chart shows a pattern if there is one; it cannot say what causes it.';
    if (S.chart === 'bypass') return 'Older low-bypass engines are on the left, recent high-bypass ones on the right. Bypass ratio, date and pressure ratio rise together in this set, so the chart cannot separate their effects.';
    if (S.chart === 'spread') return `The middle half of the errors spans ${s.iqr.toFixed(1)} percentage points.`;
    const p = D.paired_jets;
    return `Below the dashed line, variable properties are closer to the measurement. They are closer for ${p.improved} of ${p.cases} engines and further for ${p.worsened}. The absolute error changes by ${sign(p.mean_change_points)} percentage points on average (95% interval ${sign(p.mean_change_interval[0])} to ${sign(p.mean_change_interval[1])}); a sign test gives p = ${p.sign_test_p.toPrecision(1)}. Every other input is the same, so for this set the difference comes from the property model.`;
  };
  const table = (r) => {
    const [u, k, d] = unitOf(r);
    const one = r.unit !== '' || r.statistics;
    const has = (f) => r.cases.some((c) => c[f] != null);
    const cols = [['name', 'Case'], ...(has('manufacturer') ? [['manufacturer', 'Manufacturer']] : []), ...(has('bypass_ratio') ? [['bypass_ratio', 'Bypass ratio', 2]] : []), ...(has('overall_pressure_ratio') ? [['overall_pressure_ratio', 'Pressure ratio', 1]] : []),
      ['reference', one ? `Reference${u ? `, ${u}` : ''}` : 'Reference', d], ...(has('reference_sd') ? [['reference_sd', 'Reported spread', d]] : []), ['predicted', one ? `Predicted${u ? `, ${u}` : ''}` : 'Predicted', d], ...(has('percent') ? [['percent', 'Error, %']] : []),
      ...(has('unit') ? [['unit', 'Unit']] : []), ...(has('passed') ? [['passed', 'Passed']] : []), ...(has('source') ? [['source', 'Source']] : []), ...(has('note') ? [['note', 'Note']] : [])];
    const num = new Set(['bypass_ratio', 'overall_pressure_ratio', 'reference', 'predicted', 'reference_sd', 'percent']);
    const wrap = el('div', {class: 'scroll'});
    const draw = () => {
      let rows = r.cases.filter((c) => !find || `${c.name} ${c.manufacturer ?? ''}`.toLowerCase().includes(find.toLowerCase()));
      if (sort.key) rows = [...rows].sort((a, b) => (sort.down ? -1 : 1) * (num.has(sort.key) ? (a[sort.key] ?? -Infinity) - (b[sort.key] ?? -Infinity) : String(a[sort.key] ?? '').localeCompare(String(b[sort.key] ?? ''))));
      const t = el('table', {}, el('thead', {}, el('tr', {}, ...cols.map(([c, n]) => el('th', {class: num.has(c) ? 'r' : '', scope: 'col', 'aria-sort': sort.key === c ? (sort.down ? 'descending' : 'ascending') : null}, el('button', {type: 'button', onclick: () => {
        sort = {key: c, down: sort.key === c ? !sort.down : false};
        draw();
      }}, n))))));
      const show = (c, key, dd) => {
        const v = c[key];
        if (key === 'percent') return v == null ? 'not defined' : sign(v, 2);
        if (key === 'passed') return v ? 'Yes' : v === false ? 'No' : '';
        if (!num.has(key)) return v ?? '';
        if (v == null) return c.failed ? 'no solution' : 'not available';
        const conv = ['reference', 'predicted', 'reference_sd'].includes(key) ? v * k : v;
        return Math.abs(conv) < 1e-4 && conv !== 0 ? conv.toExponential(1) : fix(conv, one ? dd : Math.abs(conv) < 5 ? 3 : 1);
      };
      t.append(el('tbody', {}, ...rows.map((c) => el('tr', {}, ...cols.map(([key, , dd]) => (key === 'name' ? el('th', {scope: 'row'}, c.name, /^\d\w{4,6}$/.test(c.id) ? el('small', {class: 'faint', style: 'display:block'}, `ICAO UID ${c.id}`) : null) : el('td', {class: num.has(key) ? 'r' : ''}, show(c, key, dd))))))));
      if (!rows.length) t.append(el('tbody', {}, el('tr', {}, el('td', {colspan: String(cols.length)}, 'No case matches.'))));
      wrap.replaceChildren(t);
    };
    draw();
    const q = el('input', {type: 'search', placeholder: 'Find a case', 'aria-label': 'Find a case', value: find, oninput: (e) => ((find = e.target.value), draw())});
    return [el('div', {class: 'bar', style: 'margin:26px 0 10px'}, el('h3', {style: 'margin:0'}, 'Every case'), r.cases.length > 8 ? q : null,
      el('button', {class: 'btn', type: 'button', onclick: async (e) => {
        const text = [...wrap.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ')).join('\t')).join('\n');
        try {
          await navigator.clipboard.writeText(text);
          e.target.textContent = 'Copied';
        } catch {
          e.target.textContent = 'Could not copy';
        }
        setTimeout(() => (e.target.textContent = 'Copy table'), 1600);
      }}, 'Copy table'), el('a', {class: 'btn', href: `/validation/benchmarks/${r.id}.csv`, download: ''}, 'Download, CSV'),
      el('button', {class: 'btn', type: 'button', onclick: () => download(`daslabs-${r.id}.json`, JSON.stringify({solver_version: D.solver_version, generated: D.generated, ...r}, null, 2), 'application/json')}, 'Download, JSON')), wrap];
  };
  const para = (h, v) => (v && v.length ? el('div', {}, el('h3', {}, h), Array.isArray(v) ? el('ul', {}, ...v.map((t) => el('li', {}, t))) : el('p', {}, v)) : null);

  const paint = () => {
    list();
    const r = D.records.find((x) => x.id === S.id);
    const box = $('#vvRecord');
    const plain = (r.cases ?? []).filter((c) => c.percent != null && !c.excluded && !c.failed);
    const kids = [];
    if (S.note) kids.push(el('p', {class: 'err', role: 'status'}, S.note));
    kids.push(el('p', {class: 'kind', style: 'margin:0'}, `${r.lab_name}. ${r.kind_name}`), el('h2', {style: 'margin:2px 0 10px'}, r.title));
    if (r.model) kids.push(el('p', {class: 'dim'}, [r.model, r.conditions, r.reference_kind].filter(Boolean).join('. ').replace(/\.\./g, '.') + '.'));
    const bar = el('div', {class: 'bar'});
    if (sib(r) && r.kind !== 'missing') bar.append(el('div', {class: 'seg', role: 'group', 'aria-label': 'Gas properties'}, ...[['l0', 'Constant gas properties'], ['l1', 'Variable gas properties']].map(([k, n]) => el('button', {type: 'button', 'data-model': k, 'aria-pressed': String(r.id.endsWith(k)), onclick: () => write({id: r.id.replace(/l[01]$/, k)})}, n))));
    if (UNITS[r.unit]) bar.append(el('div', {class: 'seg', role: 'group', 'aria-label': 'Units'}, ...UNITS[r.unit].map(([n], i) => el('button', {type: 'button', 'aria-pressed': String(S.unit === i), onclick: () => write({unit: i})}, n))));
    if (bar.children.length) kids.push(bar);
    if (r.passed != null) kids.push(el('p', {}, el('b', {}, r.passed ? 'Passed. ' : 'Failed. '), r.criterion));
    else if (r.criterion) kids.push(el('p', {}, `Criterion: ${r.criterion}.`));
    if (r.needs) kids.push(el('p', {}, r.needs));
    const c = cards(r);
    if (c) kids.push(...c);
    let host = null;
    if (r.statistics && plain.length > 2) {
      const choice = CHARTS.filter(([k]) => (k !== 'bypass' || plain.some((q) => q.bypass_ratio)) && (k !== 'paired' || sib(r)));
      if (!choice.some(([k]) => k === S.chart)) S.chart = 'pair';
      host = el('div', {class: 'chart', id: 'vvChart'});
      kids.push(el('div', {class: 'seg', role: 'group', 'aria-label': 'Chart', style: 'margin-top:14px'}, ...choice.map(([k, n]) => el('button', {type: 'button', 'data-chart': k, 'aria-pressed': String(S.chart === k), onclick: () => write({chart: k}, false)}, n))), host, el('p', {class: 'cap'}, says(r)));
    } else if (r.study?.length) {
      host = el('div', {class: 'chart', id: 'vvChart', style: `height:${Math.max(300, r.study.length * 40 + 60)}px`});
      kids.push(host, el('p', {class: 'cap'}, 'One assumption moved at a time, everything else held. None is adopted because it agrees better.'));
    } else if (r.ladder?.length) {
      host = el('div', {class: 'chart', id: 'vvChart'});
      kids.push(host, el('p', {class: 'cap'}, `${r.summary?.replace(' ;', ';') ?? ''}${r.observed_order ? ` Observed order of convergence ${r.observed_order.toFixed(2)}.` : ''}`));
    }
    if (r.cases?.length) kids.push(...table(r));
    if (r.study?.length) {
      const keys = Object.keys(r.study[0]).filter((k) => /mspe|mape|evaluated|rank/.test(k) && k !== 'attempted');
      const name = {mspe: 'Mean signed error, %', mape: 'Mean absolute error, %', rank_correlation: 'Rank correlation', shift_mspe_points: 'Shift in the bias, points', evaluated: 'Cases solved', mspe_torque: 'Torque, mean signed error, %', mspe_bsfc: 'Fuel consumption, mean signed error, %'};
      kids.push(el('div', {class: 'scroll', style: 'margin-top:16px'}, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Change'), ...keys.map((k) => el('th', {class: 'r'}, name[k] ?? k)))), el('tbody', {}, ...r.study.map((q) => el('tr', {}, el('th', {scope: 'row'}, q.change), ...keys.map((k) => el('td', {class: 'r'}, q[k] == null ? '' : k === 'evaluated' ? `${q[k]} of ${q.attempted}` : k === 'rank_correlation' ? q[k].toFixed(3) : sign(q[k], 2)))))))));
    }
    kids.push(el('div', {class: 'facts', style: 'margin-top:14px'}, para('What this shows', r.shows), para('What it does not show', r.does_not_show), para('How to read it', r.reading), para('Assumptions', r.assumptions), para('Cautions about the data', r.cautions), para('Not reported by the source', r.not_reported),
      r.history ? para('What changed', Array.isArray(r.history) ? r.history.map((h) => (typeof h === 'string' ? h : Object.values(h).join(': '))) : r.history) : null, r.licence ? para('Licence of the data', r.licence) : null,
      r.references?.length ? el('div', {}, el('h3', {}, 'Sources'), el('ul', {}, ...r.references.map((id) => {
        const f = D.references.find((x) => x.id === id);
        return el('li', {}, f.url ? el('a', {href: f.url, target: '_blank', rel: 'noopener'}, f.title) : f.title, `. ${[f.authors, f.year].filter(Boolean).join(', ')}. `, el('span', {class: 'faint'}, {read: 'Read.', record: 'Record confirmed, text not read.', named: 'Not checked.'}[f.status]));
      }))) : null));
    kids.push(el('p', {class: 'cap', style: 'margin-top:20px'}, `Solver ${D.solver_version}. Solved ${D.generated}. A test solves every record again and fails if a number here is not the solver's own.`));
    box.replaceChildren(...kids.filter(Boolean));
    if (!host) return;
    const P = window.DASPlot;
    if (r.study?.length) {
      const two = 'mspe_torque' in r.study[0];
      const rows = two ? r.study.slice(1) : r.study;
      const base = r.study[0];
      P.draw(host, {title: r.title, rows: true, x: {label: 'Change', cats: rows.map((q) => q.change.length > 46 ? `${q.change.slice(0, 44)}...` : q.change)}, y: [{label: 'Shift in the mean signed error', unit: 'percentage points'}], origin: 'Calculated',
        series: two ? [{name: 'Torque', color: HUE[r.lab], pts: rows.map((q, i) => [i, q.mspe_torque - base.mspe_torque])}, {name: 'Fuel consumption', color: 'var(--text-2)', pts: rows.map((q, i) => [i, q.mspe_bsfc - base.mspe_bsfc])}] : [{name: 'Shift', color: HUE[r.lab], pts: rows.map((q, i) => [i, q.shift_mspe_points])}]});
    } else if (r.ladder?.length) P.draw(host, {title: r.title, x: {label: 'Crank-angle step', unit: 'deg'}, y: [{label: r.quantity, unit: r.unit}], series: [{name: r.quantity, color: HUE[r.lab], dots: true, pts: r.ladder.map((q) => [q.step, q.value])}], origin: 'Calculated'});
    else P.draw(host, spec(r));
  };

  // ---------------------------------------------------------------- go
  fetch('/validation/benchmarks').then((r) => {
    if (!r.ok) throw new Error();
    return r.json();
  }).then((d) => {
    D = d;
    S = read();
    matrix();
    $('#vvTerms').replaceChildren(...Object.values(D.metrics).map((m) => el('div', {}, el('dt', {style: 'font-weight:550;margin-top:10px'}, m.name), el('dd', {class: 'dim', style: 'margin:0;font-size:14px'}, m.means))));
    addEventListener('popstate', () => {
      S = read();
      paint();
    });
    paint();
    document.body.dataset.ready = '1';
  }).catch(() => {
    $('#vvList').replaceChildren();
    $('#vvRecord').replaceChildren(el('p', {class: 'err', role: 'alert'}, 'The records could not be loaded.'), el('button', {class: 'btn', type: 'button', onclick: () => location.reload()}, 'Try again'));
  });
  // the scope sentences are the report's own
  fetch('/validation/report?level=0').then((r) => r.json()).then((r) => {
    $('#vValidated').textContent = r.validated_quantity;
    $('#vNotValidated').textContent = r.not_validated;
  }).catch(() => {});
})();
