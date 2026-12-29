/* The exercises page. Each one is a record in learn.json: aims, an equation, a prediction, a run on the live solvers, questions.
   Answers are written in words; every number in a table comes back from the solver when the reader asks for it. */
(async function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const {el, download} = window.DASWorkspace;
  const LABS = {propulsion: ['PropulsionLab', 'var(--jet)'], piston: ['PistonLab', 'var(--piston)'], thrust: ['ThrustLab', 'var(--thrust)']};
  const host = $('#exercises');
  const get = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
  const show = (v, d) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d}) : 'not available');
  const post = async (route, body) => {
    const r = await fetch(route, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    if (!r.ok) throw new Error(`The solver answered ${r.status}.`);
    return r.json();
  };
  let all;
  try {
    all = await (await fetch('/lab/ds/learn.json?v=1')).json();
  } catch {
    return void host.replaceChildren(el('p', {class: 'err'}, 'The exercises could not be loaded. Reload the page to try again.'));
  }

  const card = (x) => {
    const [lab, hue] = LABS[x.lab];
    const R = x.run;
    const [question, options, right] = x.predict;
    const said = el('p', {class: 'cap', role: 'status'});
    const name = `p-${x.id}`;
    const guess = el('fieldset', {class: 'guess'}, el('legend', {}, question), ...options.map((o, i) => el('label', {}, el('input', {type: 'radio', name, value: String(i)}), ` ${o}`)));
    const out = el('div', {class: 'answer', hidden: true});
    const run = el('button', {class: 'btn', type: 'button', onclick: async () => {
      const g = host.querySelector(`input[name="${name}"]:checked`);
      if (!g) return void (said.textContent = 'Choose a prediction first. Being wrong is useful here.');
      run.disabled = true;
      said.textContent = 'Solving.';
      try {
        const sol = await Promise.all(R.values.map((v) => post(R.route, {...R.base, [R.key]: v})));
        const rows = sol.map((o) => R.columns.map(([path, , , k]) => { const v = get(o, path); return typeof v === 'number' ? v * k : null; }));
        const head = [R.name, ...R.columns.map(([, n, u]) => (u ? `${n}, ${u}` : n))];
        const chart = el('div', {class: 'chart', style: 'height:270px'});
        const pick = el('select', {class: 'sel', 'aria-label': 'Quantity on the chart', onchange: () => draw(Number(pick.value))}, ...R.columns.map(([, n], i) => el('option', {value: String(i)}, n)));
        const draw = (i) => window.DASPlot.draw(chart, {title: `${R.columns[i][1]} against ${R.name.toLowerCase()}`, x: {label: R.name}, y: [{label: R.columns[i][1], unit: R.columns[i][2]}], origin: 'Calculated',
          series: [{name: R.columns[i][1], color: hue, dots: true, pts: R.values.map((v, j) => [v, rows[j][i]])}]});
        const csv = [head, ...R.values.map((v, j) => [v, ...rows[j]])].map((q) => q.map((c) => (/[",]/.test(c) ? `"${c}"` : c ?? '')).join(',')).join('\r\n');
        out.replaceChildren(
          el('p', {}, el('b', {}, Number(g.value) === right ? 'Your prediction holds. ' : `The solver says otherwise: ${options[right].toLowerCase()}. `), 'Look at the numbers before the questions.'),
          el('div', {class: 'scroll'}, el('table', {}, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {scope: 'col'}, h)))),
            el('tbody', {}, ...R.values.map((v, j) => el('tr', {}, el('th', {scope: 'row'}, String(v)), ...R.columns.map((c, i) => el('td', {class: 'r'}, show(rows[j][i], c[4])))))))),
          el('div', {class: 'bar', style: 'margin-top:14px'}, pick, el('button', {class: 'btn', type: 'button', onclick: () => download(`${x.id}.csv`, csv, 'text/csv')}, 'Table, CSV'), el('a', {class: 'btn', href: x.open}, 'Continue in the laboratory')), chart,
          el('h3', {}, 'Questions'), el('ol', {}, ...x.questions.map(([q, a]) => el('li', {}, el('p', {}, q), el('details', {}, el('summary', {}, 'One answer'), el('p', {}, a))))));
        out.hidden = false;
        draw(0);
        said.textContent = `Solved ${R.values.length} times just now by the same solver the laboratory uses.`;
      } catch (e) {
        said.textContent = `${e.message} Nothing is shown in its place.`;
      }
      run.disabled = false;
    }}, 'Run the solver');
    return el('section', {id: x.id, class: 'exercise', style: `--accent:${hue}`}, el('p', {class: 'cap'}, `${lab}, about ${x.time} minutes`), el('h2', {}, x.title), el('ul', {}, ...x.aims.map((a) => el('li', {}, a))),
      el('p', {}, x.background), el('p', {class: 'eq'}, x.equation), guess, el('div', {class: 'bar'}, run), said, out,
      el('div', {class: 'lines', 'aria-hidden': 'true'}, el('p', {}, `Vary: ${R.name} = ${R.values.join(', ')}. Record: ${R.columns.map((c) => c[1]).join(', ')}.`), ...x.questions.map(([q]) => el('p', {}, q))));
  };
  $('#exerciseList').replaceChildren(...all.map((x) => el('li', {}, el('a', {href: `#${x.id}`}, x.title), el('span', {class: 'faint'}, ` ${LABS[x.lab][0]}`))));
  host.replaceChildren(...all.map(card));
  $('#printSheet').onclick = () => print();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
})();
