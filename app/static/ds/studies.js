/* A study: the question, the runs that were recorded, the reference values they are held against, and what was concluded.
   It is kept in this browser as it is typed, and travels inside the project and its file. A recorded run is never rewritten:
   solving it again adds another run beside it. DASStudy.view() is the panel the workspace places; .start() brings it to life. */
(function () {
  'use strict';
  const {el, download, slug, store} = window.DASWorkspace;
  const TEXTS = [['question', 'Question', 'What is this study trying to find out?'], ['assumptions', 'Assumptions', 'What is taken as given, and why?'], ['notes', 'Notes', 'What was tried, in order'], ['conclusions', 'Conclusions', 'What the runs show, and what they do not']];
  const KINDS = ['Measured', 'Published reference', 'Estimated'];
  const blank = () => ({schema: 1, title: '', question: '', assumptions: '', notes: '', conclusions: '', author: '', runs: [], references: [], base: null});
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const text = (v, n) => String(v ?? '').slice(0, n);
  const fin = Number.isFinite;
  /** the parts of a study that can be read, from a file or an older version; anything else is dropped */
  const clean = (s) => {
    if (!s || typeof s !== 'object') return blank();
    const q = (r) => fin(r?.value) && {id: text(r.id, 40), label: text(r.label, 80), value: r.value, unit: text(r.unit, 20), digits: fin(r.digits) ? Math.min(8, Math.max(0, r.digits)) : 3, origin: text(r.origin, 30)};
    return {...blank(), ...Object.fromEntries(['title', 'author', ...TEXTS.map((t) => t[0])].map((k) => [k, text(s[k], k === 'title' || k === 'author' ? 120 : 12000)])),
      runs: (Array.isArray(s.runs) ? s.runs : []).slice(0, 60).filter((r) => r?.state && typeof r.state === 'object' && Array.isArray(r.results)).map((r) => ({id: text(r.id || uid(), 24), name: text(r.name, 80) || 'Run', at: fin(r.at) ? r.at : 0, engine: text(r.engine, 120), fidelity: text(r.fidelity, 160), solver: text(r.solver, 30), warnings: fin(r.warnings) ? r.warnings : 0, notes: text(r.notes, 2000), from: r.from ? text(r.from, 24) : null,
        state: r.state, request: r.request?.route && r.request.input ? {route: text(r.request.route, 80), input: r.request.input} : null, results: r.results.map(q).filter(Boolean)})),
      references: (Array.isArray(s.references) ? s.references : []).slice(0, 200).filter((r) => fin(r?.value)).map((r) => ({id: text(r.id || uid(), 24), quantity: text(r.quantity, 40), label: text(r.label, 80), value: r.value, unit: text(r.unit, 20), plus: fin(r.plus) && r.plus > 0 ? r.plus : null, kind: KINDS.includes(r.kind) ? r.kind : 'Estimated', source: text(r.source, 500), condition: text(r.condition, 300)})),
      base: s.base ? text(s.base, 24) : null};
  };
  const box = el('div', {class: 'wk-study'});
  let S = blank();

  function start(api, cfg, link) {
    const KEY = `das.${cfg.lab}.study`;
    S = clean(store.get(KEY, null));
    let savedAs = JSON.stringify(S);
    let warned = false;
    const keep = () => {
      if (!store.set(KEY, S) && !warned) {
        warned = true;
        api.toast('This browser would not store the study (storage is full or blocked). Export it to a file to keep it.', [], 9000);
      }
    };
    const when = (t) => (t ? new Date(t).toLocaleString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '');
    const num = (v, d) => Number(v).toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d});
    const pct = (v) => `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${Math.abs(v).toFixed(2)}%`;
    const btn = (label, run, cls = 'line') => el('button', {class: `wk-btn ${cls}`, type: 'button', onclick: run}, label);
    const base = () => S.runs.find((r) => r.id === S.base) ?? S.runs[0];
    const val = (run, id) => run.results.find((q) => q.id === id);

    const record = (extra = {}) => {
      const results = link.results();
      if (!results.length || cfg.changed?.()) {
        api.toast(results.length ? 'The inputs have changed since the last solve. Run it, then record.' : 'Solve the engine first; a run keeps its results.');
        return null;
      }
      const run = {id: uid(), name: `Study ${String(S.runs.length).padStart(2, '0')}`, at: Date.now(), engine: link.engine(), fidelity: cfg.fidelity(), solver: link.solver(), warnings: cfg.warningCount(), notes: '', from: null, state: cfg.state.get(), request: cfg.request?.() ?? null, results: results.map(({node, ...q}) => q), ...extra};
      if (!S.runs.length) run.name = 'Baseline';
      S.runs.push(run);
      S.base ??= run.id;
      keep();
      draw();
      return run;
    };
    const askDrop = (what, name, go) => api.dialog(`Delete ${what}?`, el('p', {}, `${name} will be removed from this study. This cannot be undone.`), [['Keep it', () => {}], ['Delete', go, true]]);
    const again = async (run) => {
      await link.apply(run.state);
      setTimeout(() => {
        const r = record({name: `${run.name}, solved again`.slice(0, 80), from: run.id});
        if (r) api.toast(`${run.name} is unchanged. The new solution is recorded beside it.`);
      }, 700);
    };
    /** the inputs that differ between two recorded states, by their own names */
    const inputs = (a, b) => {
      const flat = (o, p = '') => Object.entries(o ?? {}).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[p + k, v]]));
      const [x, y] = [new Map(flat(a.request?.input ?? a.state)), new Map(flat(b.request?.input ?? b.state))];
      return [...new Set([...x.keys(), ...y.keys()])].filter((k) => !/include_trace/.test(k) && String(x.get(k) ?? '') !== String(y.get(k) ?? '')).map((k) => [k.replace(/_/g, ' '), x.get(k) ?? 'not set', y.get(k) ?? 'not set']);
    };
    const table = (head, rows, label) => el('div', {class: 'wk-tblwrap', tabindex: '0', role: 'region', 'aria-label': label}, el('table', {class: 'wk-tbl'}, el('thead', {}, el('tr', {}, ...head.map((h, i) => el('th', {class: i ? 'r' : ''}, h)))), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', {class: i ? 'r' : ''}, c)))))));

    const runCard = (r) => {
      const old = r.solver && link.solver() && r.solver !== link.solver();
      const name = el('input', {type: 'text', value: r.name, maxlength: '80', 'aria-label': 'Name of this run'});
      name.onchange = () => {
        r.name = name.value.trim() || r.name;
        keep();
        draw();
      };
      const note = el('input', {type: 'text', value: r.notes, maxlength: '2000', placeholder: 'What was changed, or why', 'aria-label': `Note on ${r.name}`});
      note.onchange = () => {
        r.notes = note.value;
        keep();
      };
      return el('div', {class: 'wk-run'}, el('div', {class: 'h'}, name, r.id === base()?.id ? el('span', {class: 'tag'}, 'compared against') : btn('Compare against this', () => {
        S.base = r.id;
        keep();
        draw();
      }, ''), btn('Open', () => link.apply(r.state).then(() => api.toast(`${r.name} is back in the inputs`)), ''), btn('Delete', () => askDrop('this run', r.name, () => {
        S.runs = S.runs.filter((x) => x !== r);
        if (S.base === r.id) S.base = S.runs[0]?.id ?? null;
        keep();
        draw();
      }), '')),
      el('p', {class: 'meta'}, `${r.engine}. ${r.fidelity}. Recorded ${when(r.at)}${r.solver ? ` with solver ${r.solver}` : ''}.${r.warnings ? ` ${r.warnings} ${r.warnings === 1 ? 'warning' : 'warnings'} at the time.` : ''}`),
      old ? el('p', {class: 'meta warn'}, `The solver is now ${link.solver()}, so this run may not come out the same. `, btn('Solve again, beside it', () => again(r), '')) : null, note);
    };

    const compareBox = () => {
      if (S.runs.length < 2) return el('p', {class: 'none'}, S.runs.length ? 'Change an input, solve, and record a second run to see what moved.' : 'Nothing recorded yet. Solve an engine and record it: the first run becomes the baseline.');
      const b = base();
      const rest = S.runs.filter((r) => r !== b);
      const ids = b.results.map((q) => q.id);
      const lost = rest.filter((r) => !r.results.some((q) => ids.includes(q.id)));
      const mixed = rest.some((r) => r.solver !== b.solver || r.fidelity !== b.fidelity);
      const rows = b.results.map((q) => [`${q.label}${q.unit ? `, ${q.unit}` : ''}`, num(q.value, q.digits), ...rest.map((r) => {
        const v = val(r, q.id);
        if (!v) return '\u2013';
        const d = Math.abs(q.value) > 1e-12 ? 100 * (v.value / q.value - 1) : null;
        return el('span', {}, num(v.value, v.digits), d == null ? null : el('small', {}, ` ${pct(d)}`));
      })]);
      const most = Math.max(1e-9, ...rest.flatMap((r) => b.results.map((q) => Math.abs(100 * ((val(r, q.id)?.value ?? q.value) / q.value - 1)) || 0)).filter(fin));
      const bars = rest.length > 4 ? null : el('div', {class: 'wk-bars', role: 'img', 'aria-label': `Change from ${b.name} in percent; the same numbers are in the table above`}, ...b.results.filter((q) => Math.abs(q.value) > 1e-12).map((q) => el('div', {class: 'bar'}, el('span', {}, q.label), el('div', {}, ...rest.map((r, i) => {
        const v = val(r, q.id);
        const d = v ? 100 * (v.value / q.value - 1) : 0;
        return el('i', {class: `s${i}`, title: `${r.name}: ${pct(d)}`, style: `${d < 0 ? 'right' : 'left'}:50%;width:${(Math.abs(d) / most) * 48}%`});
      })))), el('p', {class: 'meta'}, ...rest.map((r, i) => el('span', {class: `key s${i}`}, r.name)), `Full width is ${most.toFixed(most < 1 ? 2 : 1)}% from ${b.name}.`));
      const diff = rest.map((r) => [r, inputs(b, r)]);
      return el('div', {}, table(['Quantity', b.name, ...rest.map((r) => r.name)], rows, 'Recorded runs side by side'),
        lost.length ? el('p', {class: 'meta warn'}, `${lost.map((r) => r.name).join(', ')} ${lost.length === 1 ? 'is' : 'are'} another kind of engine, with none of these quantities.`) : null,
        mixed ? el('p', {class: 'meta warn'}, 'These runs were not all made with the same solver version and fidelity, so part of the difference is the model.') : null, bars,
        el('h3', {}, 'What was changed'), ...diff.map(([r, d]) => (d.length ? table([`Input, ${r.name}`, b.name, r.name], d.slice(0, 40), `Inputs that differ in ${r.name}`) : el('p', {class: 'meta'}, `${r.name}: the same inputs as ${b.name}.`))));
    };

    const refBox = () => {
      const qs = (S.runs[0]?.results ?? link.results());
      const pick = el('select', {'aria-label': 'Quantity'}, ...qs.map((q) => el('option', {value: q.id}, `${q.label}${q.unit ? `, ${q.unit}` : ''}`)));
      const [v, u, src, cond] = [['Value', 'decimal'], ['Uncertainty, \u00b1', 'decimal'], ['Source, with page or table', 'text'], ['Operating condition', 'text']].map(([p, m]) => el('input', {type: 'text', inputmode: m, placeholder: p, 'aria-label': p}));
      const kind = el('select', {'aria-label': 'Kind of value'}, ...KINDS.map((k) => el('option', {}, k)));
      const err = el('p', {class: 'err', role: 'alert', hidden: true});
      const add = () => {
        const q = qs.find((x) => x.id === pick.value);
        const value = Number(v.value.trim().replace(',', '.'));
        const plus = u.value.trim() ? Number(u.value.trim().replace(',', '.')) : null;
        const bad = !q ? 'Solve an engine first.' : !v.value.trim() || !fin(value) ? 'Give the value as a number.' : plus != null && !(plus > 0) ? 'The uncertainty has to be a positive number.' : !src.value.trim() ? 'Say where the value is from. A value without a source is not evidence.' : null;
        err.hidden = !bad;
        err.textContent = bad ?? '';
        if (bad) return;
        S.references.push({id: uid(), quantity: q.id, label: q.label, unit: q.unit, value, plus, kind: kind.value, source: src.value.trim(), condition: cond.value.trim()});
        keep();
        draw();
      };
      const rows = S.references.flatMap((f) => {
        const runs = S.runs.filter((r) => val(r, f.quantity));
        const lead = [el('span', {}, `${f.label}, ${f.unit || 'no unit'}`, el('small', {class: 'src'}, `${f.kind}. ${f.source}${f.condition ? `. ${f.condition}` : ''}`)), `${f.value}${f.plus ? ` \u00b1 ${f.plus}` : ''}`];
        const del = btn('Remove', () => askDrop('this reference value', `${f.label}, ${f.value} ${f.unit}`, () => {
          S.references = S.references.filter((x) => x !== f);
          keep();
          draw();
        }), '');
        return runs.length ? runs.map((r, i) => {
          const x = val(r, f.quantity).value;
          const d = Math.abs(f.value) > 1e-12 ? 100 * (x / f.value - 1) : null;
          return [i ? '' : lead[0], i ? '' : lead[1], r.name, num(x, val(r, f.quantity).digits), d == null ? `${num(x - f.value, 3)} ${f.unit}` : pct(d), f.plus ? (Math.abs(x - f.value) <= f.plus ? 'inside' : 'outside') : '\u2013', i ? '' : del];
        }) : [[...lead, 'no run has it', '', '', '', del]];
      });
      return el('div', {}, rows.length ? table(['Reference', 'Value', 'Run', 'Calculated', 'Error', 'Stated range', ''], rows, 'Runs against reference values') : el('p', {class: 'none'}, 'No reference values yet.'),
        el('p', {class: 'meta'}, 'The error is signed: calculated minus reference, over reference. It is a comparison, not a validation, unless the reference was measured and the conditions match. Nothing here is fed back into the solver.'),
        el('div', {class: 'wk-form'}, pick, v, u, kind, src, cond, btn('Add reference value', add)), err);
    };

    const scriptOf = () => {
      const runs = S.runs.filter((r) => r.request);
      return `"""${(S.title || 'DAS LABS study').replace(/"/g, "'").replace(/\\/g, '/')}: solves every recorded run again and prints it beside the recorded value.\n\nNeeds only Python 3. Set BASE to http://localhost:8000 to use a copy of the code you run yourself.\n"""\nimport json\nimport urllib.request\n\nBASE = "${location.origin}"\nRUNS = json.loads(r'''${JSON.stringify(runs.map((r) => ({name: r.name, solver: r.solver, route: r.request.route, input: r.request.input})), null, 1).replace(/'''/g, "\\u0027\\u0027\\u0027")}''')\n\nfor run in RUNS:\n    req = urllib.request.Request(BASE + run["route"], json.dumps(run["input"]).encode(), {"Content-Type": "application/json"})\n    out = json.load(urllib.request.urlopen(req, timeout=60))\n    print(run["name"], "recorded with solver", run["solver"])\n    for key, value in out.items():\n        if isinstance(value, (int, float)) and not isinstance(value, bool):\n            print(f"  {key:36s} {value:.10g}")\n`;
    };
    const csv = () => {
      const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
      return ['Run,Recorded,Solver,Fidelity,Engine,Quantity,Value,Unit,Kind', ...S.runs.flatMap((r) => r.results.map((x) => [q(r.name), new Date(r.at).toISOString(), r.solver, q(r.fidelity), q(r.engine), q(x.label), x.value, q(x.unit), x.origin].join(','))), ...S.references.map((f) => [q('Reference'), '', '', '', q(f.condition), q(f.label), f.value, q(f.unit), f.kind].join(','))].join('\n') + '\n';
    };
    const report = async (b = {}) => {
      const run = cfg.request?.();
      if (!run) return api.toast('Solve the engine first; the report is built from a solution.');
      b.disabled = true;
      b.textContent = 'Writing the report';
      try {
        const res = await fetch(`/report/${cfg.lab}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({route: run.route, input: run.input, engine: link.engine(), units: 'SI', study: {...S, runs: S.runs.map(({state, request, ...r}) => ({...r, changed: r.id === base()?.id ? [] : inputs(base(), S.runs.find((x) => x.id === r.id)).slice(0, 12).map((x) => x.map(String))}))}})});
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail?.toString().slice(0, 200) || `the server answered ${res.status}`);
        const a = el('a', {href: URL.createObjectURL(await res.blob()), download: `${slug(S.title || link.engine())}-report.pdf`});
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        api.toast('Report saved to your downloads');
      } catch (e) {
        api.dialog('The report could not be made', el('p', {}, `${e.message}. Your study is unchanged.`), [['Close', () => {}]]);
      } finally {
        b.disabled = false;
        b.textContent = 'Report, PDF';
      }
    };

    const nav = [['runs', 'Runs'], ['compare', 'Comparison'], ['refs', 'Reference values'], ['text', 'Notes and conclusions']];
    let open = 'runs';
    function draw() {
      const title = el('input', {type: 'text', class: 'title', value: S.title, maxlength: '120', placeholder: 'Untitled study', 'aria-label': 'Title of the study'});
      title.onchange = () => {
        S.title = title.value.trim();
        keep();
      };
      const area = ([k, label, hint]) => {
        const t = el('textarea', {rows: '3', placeholder: hint, maxlength: '12000', id: `st-${k}`});
        t.value = S[k];
        t.oninput = () => {
          S[k] = t.value;
          clearTimeout(area.t);
          area.t = setTimeout(keep, 300);
        };
        t.onchange = keep;
        return el('div', {class: 'wk-text'}, el('label', {for: `st-${k}`}, label), t);
      };
      const author = el('input', {type: 'text', value: S.author, maxlength: '120', placeholder: 'Leave empty to print no name', id: 'st-author'});
      author.onchange = () => {
        S.author = author.value.trim();
        keep();
      };
      const body = {runs: () => el('div', {}, area(TEXTS[0]), ...S.runs.map(runCard), S.runs.length ? null : compareBox()), compare: compareBox, refs: refBox, text: () => el('div', {}, ...TEXTS.slice(1).map(area), el('div', {class: 'wk-text'}, el('label', {for: 'st-author'}, 'Author, for the report'), author))}[open];
      const rep = btn('Report, PDF', () => report(rep));
      box.replaceChildren(el('div', {class: 'wk-study-top'}, title, btn('Record this solution', () => record() && api.toast('Recorded. Its inputs, results and solver version are kept as they are now.'), 'solid'), rep,
        btn('Export', (e) => api.openMenu(e.currentTarget, [{label: 'Study with every run, JSON', run: () => download(`${slug(S.title || 'study')}.daslab-study.json`, JSON.stringify({app: 'DAS LABS', kind: 'study', lab: cfg.lab, exported: new Date().toISOString(), solver: link.solver(), study: S}, null, 2), 'application/json')},
          {label: 'Results of every run, CSV', disabled: !S.runs.length, run: () => download(`${slug(S.title || 'study')}.csv`, csv(), 'text/csv')}, {label: 'Script that repeats the runs, Python', disabled: !S.runs.some((r) => r.request), run: () => download(`${slug(S.title || 'study').replace(/-/g, '_')}.py`, scriptOf(), 'text/x-python')}, '-',
          {label: 'Open a study file', run: importStudy}, {label: 'Start an empty study', disabled: !S.runs.length && !S.question && !S.notes, run: () => api.dialog('Start an empty study?', el('p', {}, 'The runs, notes and reference values shown here will be cleared from this browser. Export the study first, or save the project, if you want to keep it.'), [['Keep it', () => {}], ['Clear it', () => set(null), true]])}]))),
      el('div', {class: 'wk-tabs wk-study-nav', role: 'tablist', 'aria-label': 'Study'}, ...nav.map(([id, label]) => el('button', {class: 'wk-btn', type: 'button', role: 'tab', 'aria-selected': String(id === open), onclick: () => {
        open = id;
        draw();
        box.querySelector('.wk-study-nav [aria-selected=true]').focus();
      }}, label, id === 'runs' && S.runs.length ? ` ${S.runs.length}` : ''))), body());
    }
    function importStudy() {
      const f = el('input', {type: 'file', accept: '.json,application/json'});
      f.onchange = async () => {
        try {
          const j = JSON.parse(await f.files[0].text());
          if (j?.app !== 'DAS LABS' || !j.study) throw new Error('That file is not a DAS LABS study.');
          if (j.lab !== cfg.lab) throw new Error('That study was made in another laboratory. Open it there.');
          const bad = (j.study.runs ?? []).map((r) => cfg.state.check?.(r.state ?? {})).find(Boolean);
          if (bad) throw new Error(bad);
          const go = () => set(j.study);
          if (S.runs.length || S.notes || S.question) api.dialog('Open this study?', el('p', {}, 'It replaces the study shown now. Export that one first if you want to keep it.'), [['Cancel', () => {}], ['Open it', go, true]]);
          else go();
        } catch (e) {
          api.dialog('Could not open that file', el('p', {}, e instanceof SyntaxError ? 'That file is not valid JSON.' : e.message), [['Close', () => {}]]);
        }
      };
      f.click();
    }
    const set = (s) => {
      S = clean(s);
      savedAs = JSON.stringify(S);
      keep();
      draw();
    };
    draw();
    return {get: () => S, set, report: () => report(), clean, record, solved: () => open === 'refs' && !S.runs.length && draw(), dirty: () => JSON.stringify(S) !== savedAs, kept: () => (savedAs = JSON.stringify(S)), empty: () => !S.runs.length && !S.notes && !S.question && !S.references.length, show: (id) => {
      open = id;
      draw();
    }};
  }
  window.DASStudy = {node: box, start};
})();
