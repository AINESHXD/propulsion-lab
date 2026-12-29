/* Tools for every data table of a workspace: sort by a heading, find a row, copy, save as CSV, full screen. The page keeps
   drawing its own tables; this only adds to them, and a table drawn again after a new solution returns to its own order. */
(function () {
  'use strict';
  const {el, openMenu, toast, download, slug} = window.DASWorkspace;
  const text = (c) => c.innerText.replace(/\s+/g, ' ').trim();
  const value = (s) => {
    const m = s.replace(/[,\u202f\u00a0]/g, '').replace(/\u2212/g, '-').match(/^[+-]?\d*\.?\d+(?:e[+-]?\d+)?/i);
    return m ? Number(m[0]) : null;
  };
  const rowsOf = (t) => [...(t.tBodies[0]?.rows ?? [])];
  const cells = (t) => [t.tHead.rows[t.tHead.rows.length - 1], ...rowsOf(t).filter((r) => !r.hidden)].map((r) => [...r.cells].map(text));

  function equip(t) {
    t.dataset.tools = '1';
    const wrap = t.closest('.table-wrap, .state-wrap, .wk-tblwrap') ?? t;
    const name = t.getAttribute('aria-label') || wrap.getAttribute('aria-label') || document.querySelector('.wk-bottom [role=tab][aria-selected=true]')?.textContent || 'table';
    const said = el('span', {role: 'status'});
    const sift = () => {
      const q = find.value.trim().toLowerCase();
      const all = rowsOf(t);
      for (const r of all) r.hidden = !!q && !r.textContent.toLowerCase().includes(q);
      const n = all.filter((r) => !r.hidden).length;
      said.textContent = q ? (n ? `${n} of ${all.length} rows` : 'No row matches') : '';
    };
    const find = el('input', {type: 'search', placeholder: 'Find a row', 'aria-label': `Find a row in ${name}`, oninput: sift});
    const copy = (rows, what) => navigator.clipboard.writeText(rows.map((r) => r.join('\t')).join('\n')).then(() => toast(`${what} copied, ready to paste into a spreadsheet.`), () => toast('The browser did not allow copying. Save the table as CSV instead.'));
    const more = el('button', {class: 'wk-btn line', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => {
      const on = rowsOf(t).find((r) => r.matches('.active-station-row, .active, [aria-selected=true], [aria-current]'));
      openMenu(more, [{label: 'Copy the table', run: () => copy(cells(t), find.value ? 'The rows shown were' : 'The table was')}, {label: 'Copy the selected row', disabled: !on, run: () => copy([cells(t)[0], [...on.cells].map(text)], 'The row was')},
        {label: 'Data, CSV', run: () => download(`${slug(name)}.csv`, cells(t).map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n'), 'text/csv')},
        {label: 'Original order', disabled: !t.querySelector('th[aria-sort]'), run: () => order(null)}, '-',
        {label: document.fullscreenElement ? 'Leave full screen' : 'Full screen', run: () => (document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen?.())}]);
    }}, 'Table');
    const bar = el('div', {class: 'wk-tblbar'}, find, said, more);
    const box = el('div', {class: 'wk-tblbox'});
    wrap.before(box);
    box.append(bar, wrap);

    let first = rowsOf(t); // the page's own order
    let busy = false;
    const order = (i, down) => {
      busy = true;
      t.querySelectorAll('th[aria-sort]').forEach((h) => h.removeAttribute('aria-sort'));
      const rows = i == null ? first : [...rowsOf(t)].sort((a, b) => {
        const [x, y] = [text(a.cells[i] ?? a), text(b.cells[i] ?? b)];
        const [u, v] = [value(x), value(y)];
        if (u == null || v == null) return u == null && v == null ? x.localeCompare(y, 'en-GB') * (down ? -1 : 1) : u == null ? 1 : -1; // what has no value stays last
        return (u - v) * (down ? -1 : 1);
      });
      t.tBodies[0].append(...rows);
      if (i != null) heads()[i].setAttribute('aria-sort', down ? 'descending' : 'ascending');
      queueMicrotask(() => (busy = false));
    };
    const heads = () => [...(t.tHead?.rows[t.tHead.rows.length - 1]?.cells ?? [])];
    const dress = () => heads().forEach((h, i) => {
      if (h.querySelector('button') || !h.textContent.trim()) return;
      const b = el('button', {type: 'button', title: 'Sort by this column', onclick: () => order(i, h.getAttribute('aria-sort') === 'ascending')});
      b.append(...h.childNodes);
      h.append(b);
    });
    const look = () => {
      dress();
      find.hidden = rowsOf(t).length < 7;
    };
    new MutationObserver(() => {
      if (busy) return;
      first = rowsOf(t);
      t.querySelectorAll('th[aria-sort]').forEach((h) => h.removeAttribute('aria-sort'));
      look();
      if (find.value) sift();
    }).observe(t, {childList: true, subtree: true});
    look();
  }
  let due = 0;
  const scan = () => {
    due = 0;
    for (const t of document.querySelectorAll('.wk table:not([data-tools])')) if (!t.closest('dialog, .wk-right') && (t.tHead?.rows[0]?.cells.length ?? 0) >= 4 && rowsOf(t).length > 1) equip(t);
  };
  const root = document.querySelector('.wk');
  if (!root) return;
  new MutationObserver(() => (due ||= setTimeout(scan, 250))).observe(root, {childList: true, subtree: true});
  scan();
  // a list too narrow for its choice says all of it when pointed at
  const full = (s) => s.selectedOptions[0] && (s.title = s.selectedOptions[0].textContent);
  root.addEventListener('pointerover', (e) => e.target.matches?.('select') && full(e.target));
  root.addEventListener('focusin', (e) => e.target.matches?.('select') && full(e.target));
})();
