/* The research page: a comparison of the reader's own measurements with calculated values, and a filter over the sources. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const {el, download} = window.DASWorkspace;
  const box = $('#pairs');
  const out = $('#pairsOut');
  const say = $('#pairsSaid');
  const fix = (v, d = 2) => (v == null || !isFinite(v) ? 'not available' : v.toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d}));

  // "name, measured, calculated" to a line; tabs, semicolons and a heading line are all accepted
  const read = (text) => {
    const cases = [];
    const bad = [];
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const p = line.split(/[\t;,]/).map((s) => s.trim());
      const [m, c] = p.slice(-2).map((s) => (s === '' ? NaN : Number(s)));
      if (p.length >= 2 && isFinite(m) && isFinite(c)) cases.push({name: p.slice(0, -2).join(' ') || `Row ${i + 1}`, reference: m, predicted: c});
      else if (i || /\d/.test(line)) bad.push(i + 1);
    });
    return {cases, bad};
  };
  $('#pairsFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 2e6) return void (say.textContent = 'That file is over 2 MB.');
    box.value = await f.text();
    e.target.value = '';
  });
  $('#pairsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const {cases, bad} = read(box.value);
    if (bad.length) return void (say.textContent = `No two numbers at the end of line ${bad.slice(0, 5).join(', ')}. Correct it and compare again; nothing was left out quietly.`);
    if (cases.length < 2) return void (say.textContent = 'Enter at least two rows.');
    say.textContent = 'Comparing.';
    try {
      const res = await fetch('/validation/compare', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cases})});
      if (!res.ok) throw new Error(`The server answered ${res.status}.`);
      const d = await res.json();
      const s = d.statistics;
      const keys = Object.keys(s).filter((k) => typeof s[k] === 'number' && d.names[k]);
      const chart = el('div', {class: 'chart'});
      const all = cases.flatMap((c) => [c.reference, c.predicted]);
      const [lo, hi] = [Math.min(...all), Math.max(...all)];
      out.replaceChildren(
        el('dl', {class: 'facts'}, ...keys.map((k) => el('div', {}, el('dt', {}, typeof d.names[k] === 'string' ? d.names[k] : d.names[k].name ?? k), el('dd', {}, fix(s[k]) + (/pe$|ape|percent/.test(k) ? ' %' : ''))))), chart,
        el('div', {class: 'scroll'}, el('table', {}, el('thead', {}, el('tr', {}, ...['Case', 'Measured', 'Calculated', 'Error, %'].map((h) => el('th', {scope: 'col'}, h)))),
          el('tbody', {}, ...d.cases.map((c) => el('tr', {}, el('th', {scope: 'row'}, c.name), el('td', {class: 'r'}, String(c.reference)), el('td', {class: 'r'}, String(c.predicted)), el('td', {class: 'r'}, fix(c.percent))))))),
        el('div', {class: 'bar', style: 'margin-top:12px'}, el('button', {class: 'btn', type: 'button', onclick: () => download('comparison.json', JSON.stringify(d, null, 2), 'application/json')}, 'Result, JSON')));
      window.DASPlot.draw(chart, {title: 'Calculated against measured', x: {label: 'Measured'}, y: [{label: 'Calculated'}], series: [
        {name: 'Exact agreement', color: 'var(--text-3)', dash: true, pts: [[lo, lo], [hi, hi]]},
        {name: 'Cases', color: 'var(--accent)', scatter: true, shape: 'circle', names: cases.map((c) => c.name), pts: cases.map((c) => [c.reference, c.predicted])}]});
      say.textContent = `${cases.length} pairs compared. Errors are calculated minus measured, over measured.`;
    } catch (err) {
      say.textContent = `${err.message} The rows are still in the box.`;
    }
  });

  const rows = [...document.querySelectorAll('#sourceTable tbody tr')];
  const count = $('#sourceCount');
  const filter = () => {
    const q = $('#sourceFind').value.trim().toLowerCase();
    const st = $('#sourceState').value;
    let n = 0;
    for (const r of rows) {
      r.hidden = !((!q || r.textContent.toLowerCase().includes(q)) && (!st || r.dataset.status === st));
      n += !r.hidden;
    }
    count.textContent = `${n} of ${rows.length} sources`;
  };
  $('#sourceFind').addEventListener('input', filter);
  $('#sourceState').addEventListener('change', filter);
  filter();
})();
