/* Parameter controls shared by the three labs. Each existing slider, number box or menu keeps its element and handlers;
   this adds direct entry on a slider's readout, fine and coarse steps, reset, lock, range checks and a details card.
   DASFields.attach(root, {key(input), meta: {key: {...}}}); meta: label, def, unit, source, note, toValue, fromValue, digits */
(function () {
  'use strict';
  const {el, icon} = window.DASWorkspace;
  const all = new Map();
  let saved = () => null;
  const num = (v, d) => Number(v).toLocaleString('en-GB', {maximumFractionDigits: d ?? 4, useGrouping: false});
  const fire = (i) => {
    i.dispatchEvent(new Event('input', {bubbles: true}));
    i.dispatchEvent(new Event('change', {bubbles: true}));
  };
  const labelText = (i) => {
    const box = i.closest('.field,label') ?? i.parentElement;
    const l = i.labels?.[0] ?? box.querySelector('label,span');
    const c = l.cloneNode(true);
    c.querySelectorAll('b,small,.unit,.info-pop,button,input,select,.field-hint,.field-foot,[data-readout],option').forEach((n) => n.remove());
    const s = c.querySelector('span');
    return (s && l.tagName === 'LABEL' && l.contains(i) ? s.textContent : c.textContent).replace(/\s+/g, ' ').trim();
  };
  const unitText = (i) => {
    const box = i.closest('.field,label') ?? i.parentElement;
    return (box.querySelector('small,.unit')?.textContent ?? '').trim();
  };

  function attach(root, {key, meta = {}, defaults = null, from = null}) {
    // from(state): the inputs held in a saved state, by the same keys, or null when it is for another engine
    if (from) saved = from;
    for (const i of root.querySelectorAll('input[type=range],input[type=number],select')) {
      const k = key(i);
      if (!k || all.has(i)) continue;
      const m = {toValue: (x) => x, fromValue: (x) => x, ...(meta[k] ?? {})};
      const F = {i, k, m, label: m.label ?? labelText(i), unit: m.unit ?? unitText(i), def: i.value, locked: null};
      all.set(i, F);
      const box = i.closest('.field,label') ?? i.parentElement;
      const readout = i.type === 'range' ? box.querySelector('label b,b[data-readout]') : null;
      const lab = i.labels?.[0] ?? box.querySelector('label,span');
      const host = lab.tagName === 'LABEL' && lab.contains(i) ? lab.querySelector('span') ?? lab : lab;
      const more = el('button', {class: `wf-more${i.type === 'range' ? '' : ' abs'}`, type: 'button', 'aria-label': `About ${F.label}`, title: 'Definition, range, reset and lock'}, '···');
      more.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        card(F, more);
      };
      host.append(more);
      if (!i.getAttribute('aria-label') && !i.labels?.length) i.setAttribute('aria-label', F.label);
      const err = el('span', {class: 'wf-err', role: 'alert', hidden: true});
      i.insertAdjacentElement('afterend', err);
      F.err = err;
      F.fail = (t) => {
        err.hidden = !t;
        err.textContent = t ?? '';
        i.toggleAttribute('data-bad', !!t);
        if (t) i.setAttribute('aria-invalid', 'true');
        else i.removeAttribute('aria-invalid');
      };
      if (i.type === 'number') i.addEventListener('input', () => F.fail(problem(F, i.value)));
      if (readout) direct(F, readout);
      // arrow keys: Shift is ten steps, Alt a tenth of one
      i.addEventListener('keydown', (e) => {
        const d = {ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1}[e.key];
        if (!d || i.tagName === 'SELECT' || !(e.shiftKey || e.altKey) || (i.type === 'number' && /Left|Right/.test(e.key))) return;
        e.preventDefault();
        nudge(F, d * (e.shiftKey ? 10 : 0.1));
      });
      i.addEventListener('change', () => mark(F));
      i.addEventListener('input', () => mark(F));
    }
  }
  const range = (F) => {
    const {i, m} = F;
    const a = i.min === '' ? null : m.toValue(Number(i.min));
    const b = i.max === '' ? null : m.toValue(Number(i.max));
    return [a, b];
  };
  const problem = (F, raw) => {
    if (raw === '') return F.i.required || F.i.placeholder !== 'optional' ? 'Enter a number.' : null;
    const v = Number(raw);
    if (!isFinite(v)) return 'That is not a number.';
    const [a, b] = range(F);
    if (a != null && v < a) return `The lowest supported value is ${num(a)}.`;
    if (b != null && v > b) return `The highest supported value is ${num(b)}.`;
    return null;
  };
  const nudge = (F, n) => {
    const {i} = F;
    if (F.locked != null) return;
    const st = i.step && i.step !== 'any' ? Number(i.step) : Math.abs(Number(i.value)) >= 1 ? 10 ** (Math.floor(Math.log10(Math.abs(Number(i.value)))) - 1) : 0.01;
    const lo = i.min === '' ? -Infinity : Number(i.min);
    const hi = i.max === '' ? Infinity : Number(i.max);
    const v = Math.min(hi, Math.max(lo, Number(i.value) + st * n));
    if (i.type === 'range' && Math.abs(n) < 1) i.step = String(st * 0.1);
    i.value = String(+v.toPrecision(12));
    fire(i);
  };
  /** the slider's own readout becomes a box you can type into */
  const direct = (F, readout) => {
    readout.tabIndex = 0;
    readout.setAttribute('role', 'button');
    readout.setAttribute('aria-label', `Type a value for ${F.label}`);
    readout.title = 'Click to type a value';
    readout.classList.add('wf-read');
    const open = () => {
      if (F.locked != null) return;
      const inp = el('input', {type: 'text', inputmode: 'decimal', class: 'wf-type', 'aria-label': `${F.label}${F.unit ? `, ${F.unit}` : ''}`, value: num(F.m.toValue(Number(F.i.value)), 6)});
      let over = false; // removing the box blurs it, which must not finish it twice
      const done = (ok) => {
        if (over) return;
        if (ok) {
          const p = problem(F, inp.value.trim().replace(',', '.'));
          if (p) {
            F.fail(p);
            inp.focus();
            return;
          }
          over = true;
          F.i.step = 'any'; // a typed value is kept exactly, not rounded to the slider's step
          F.i.value = String(F.m.fromValue(Number(inp.value.trim().replace(',', '.'))));
          F.fail(null);
          inp.remove();
          readout.hidden = false;
          fire(F.i);
        } else {
          over = true;
          F.fail(null);
          inp.remove();
          readout.hidden = false;
        }
      };
      inp.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          done(true);
          if (!inp.isConnected) readout.focus();
        } else if (e.key === 'Escape') {
          done(false);
          readout.focus();
        }
      };
      inp.onclick = (e) => e.preventDefault();
      inp.onblur = () => done(!problem(F, inp.value.trim().replace(',', '.')));
      readout.hidden = true;
      readout.after(inp);
      inp.focus();
      inp.select();
    };
    readout.onclick = (e) => {
      e.preventDefault();
      open();
    };
    readout.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    };
  };
  const mark = (F) => {
    if (F.locked != null && F.i.value !== F.locked) {
      F.i.value = F.locked; // a preset or a restore must not move a locked input
      fire(F.i);
    }
    F.i.closest('.field,label')?.classList.toggle('wf-edited', F.i.value !== F.def);
  };
  const lock = (F, on) => {
    F.locked = on ? F.i.value : null;
    const box = F.i.closest('.field,label');
    box?.classList.toggle('wf-locked', on);
    F.i.toggleAttribute('data-locked', on);
    if (F.i.type === 'number') F.i.readOnly = on;
    F.i.setAttribute('aria-disabled', String(on));
  };
  const card = (F, btn) => {
    document.querySelector('.wf-card')?.shut();
    const {i, m} = F;
    const [a, b] = range(F);
    const c = el('div', {class: 'wf-card', role: 'dialog', 'aria-label': F.label});
    const row = (k, v) => (v ? el('div', {}, el('dt', {}, k), el('dd', {}, v)) : null);
    const isDef = i.value === F.def;
    const base = window.WK?.state().baseline?.state;
    const was = base && saved(base)?.[F.k];
    const shown = i.tagName === 'SELECT' ? i.selectedOptions[0]?.textContent : `${num(m.toValue(Number(i.value)), m.digits)} ${F.unit}`;
    const help = m.def ?? i.closest('.field,label')?.querySelector('.info-pop')?.dataset.tip;
    c.append(...[el('h3', {}, F.label), help ? el('p', {}, help) : null, el('dl', {},
      row('Value', shown), row('Range', i.tagName !== 'SELECT' && (a != null || b != null) ? `${a == null ? 'any' : num(a)} to ${b == null ? 'any' : num(b)} ${F.unit}` : ''),
      row('Default', i.tagName === 'SELECT' ? [...i.options].find((o) => o.value === F.def)?.textContent : `${num(m.toValue(Number(F.def)), m.digits)} ${F.unit}`),
      row('Origin', isDef ? m.source ?? 'Assumed default' : 'User input'), row('Solver name', F.k)), m.note ? el('p', {class: 'q'}, m.note) : null].filter(Boolean));
    const acts = el('div', {class: 'acts'});
    if (i.tagName !== 'SELECT') for (const [t, n, tip] of [['−−', -10, 'Coarse step down'], ['−', -1, 'Step down'], ['+', 1, 'Step up'], ['++', 10, 'Coarse step up']]) acts.append(el('button', {class: 'wk-btn line', type: 'button', 'aria-label': tip, title: tip, onclick: () => (nudge(F, n), card(F, btn))}, t));
    acts.append(...[el('button', {class: 'wk-btn line', type: 'button', onclick: () => {
      if (F.locked != null) lock(F, false);
      i.value = F.def;
      fire(i);
      c.shut();
    }}, 'Reset'), was != null && String(was) !== i.value ? el('button', {class: 'wk-btn line', type: 'button', title: 'The value this input had when the baseline was set', onclick: () => {
      if (F.locked != null) lock(F, false);
      if (i.type === 'range') i.step = 'any';
      i.value = String(was);
      fire(i);
      c.shut();
    }}, 'Baseline') : null,
    el('button', {class: 'wk-btn line', type: 'button', 'aria-pressed': String(F.locked != null), title: 'A locked input ignores edits and presets', onclick: () => (lock(F, F.locked == null), c.shut())}, F.locked != null ? 'Unlock' : 'Lock')].filter(Boolean));
    c.append(acts);
    c.shut = (focus = true) => {
      c.remove();
      removeEventListener('pointerdown', away, true);
      if (focus && btn.isConnected) btn.focus({preventScroll: true});
    };
    const away = (e) => !c.contains(e.target) && e.target !== btn && c.shut(false);
    c.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') c.shut();
    };
    document.body.append(c);
    const r = btn.getBoundingClientRect();
    c.style.left = `${Math.min(innerWidth - c.offsetWidth - 8, Math.max(8, r.left - 20))}px`;
    c.style.top = `${r.bottom + c.offsetHeight + 8 > innerHeight ? Math.max(8, r.top - c.offsetHeight - 6) : r.bottom + 6}px`;
    addEventListener('pointerdown', away, true);
    acts.querySelector('button')?.focus({preventScroll: true});
  };
  window.DASFields = {
    attach,
    /** the values now on the form become what Reset returns to */
    rebase: () => all.forEach((F) => ((F.def = F.i.value), mark(F))),
    settle: () => all.forEach(mark),
    commands: (root, reveal) => [...all.values()].filter((F) => root.contains(F.i) && !F.i.closest('[hidden]')).map((F) => ({group: 'Input', name: `${F.label}${F.unit ? `, ${F.unit}` : ''}`, run: () => {
      reveal(F.i);
      setTimeout(() => F.i.focus({preventScroll: true}), 60);
    }})),
    all,
  };
  const css = document.createElement('style');
  css.textContent = `
.wf-more{appearance:none;border:0;background:none;color:var(--text-3);font:600 11px/1 var(--font-sans);letter-spacing:.5px;cursor:pointer;padding:4px 5px;margin:-4px 0;border-radius:3px;opacity:0;vertical-align:baseline}
.field:hover .wf-more,label:hover>span>.wf-more,.wf-more:focus-visible,.wf-locked .wf-more{opacity:1}
@media(pointer:coarse){.wf-more{opacity:1;padding:10px 8px;margin:-10px 0}}
.wf-more.abs{position:absolute;right:0;top:0;margin:0;background:var(--surface)}.wk .field,.wk .input-grid label{position:relative}
.wk .info-pop{display:none}
.wf-read{cursor:text;border-bottom:1px dotted var(--line-emphasis)}.wf-read:hover{color:var(--accent-strong)}
.wk input.wf-type{width:84px;height:22px;min-height:22px;text-align:right;font:12.5px var(--font-mono);background:var(--bg);border:1px solid var(--accent);color:var(--text);padding:0 5px;border-radius:3px;float:right}
.wf-err{display:block;color:var(--err);font-size:12px;margin-top:3px}.wf-err::before{content:"\\25C6\\00a0";font-size:8px;vertical-align:1px}
.wk [data-bad]{border-color:var(--err)!important}
.wf-edited .wf-more::before{content:"";display:inline-block;width:5px;height:5px;background:var(--accent);border-radius:50%;margin-right:4px;vertical-align:1px}.wf-edited .wf-more{opacity:1}
.wf-locked input,.wf-locked select{opacity:.5;pointer-events:none}.wf-locked .wf-more::after{content:" Locked";font-weight:500;letter-spacing:0;color:var(--text-2)}
.wf-card{position:fixed;z-index:9450;width:286px;background:var(--surface-3);border:1px solid var(--line-emphasis);border-radius:6px;padding:12px 14px;font:12.5px/1.5 var(--font-sans);color:var(--text);box-shadow:0 14px 40px rgba(0,0,0,.5)}
.wf-card h3{font:600 13px var(--font-sans);margin:0 0 4px}.wf-card p{margin:0 0 8px;color:var(--text-2)}.wf-card .q{color:var(--text-3)}
.wf-card dl{margin:0 0 10px}.wf-card dl div{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-top:1px solid var(--line)}.wf-card dt{color:var(--text-3)}.wf-card dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.wf-card .acts{display:flex;gap:4px;flex-wrap:wrap}.wf-card .acts .wk-btn{padding:0 8px}`;
  document.head.append(css);
})();
