/* One chart for the three labs. SVG, so it exports as vector and stays sharp at any size.

   DASPlot.draw(host, spec) -> handle {cursor(t), spec}
     host   a <div>, or an existing <canvas> (it is hidden and the chart sits in its place)
     spec   {title, x: {label, unit, cats?: [labels], log?}, y: [{label, unit, zero?, min?, max?}, ...one or two axes],
             series: [{name, pts: [[x, y, t?], ...], axis?: 0|1, color, dash?, dots?, area?, loop?, bars?, colors?, prev?}],
             marks?: [{x, label}], points?: [{x, y, axis?, label?, color?}], bands?: [{lo: [[x,y]], hi: [[x,y]], color, name}],
             link?: 'name', onPick?(t), origin?: 'Calculated', note?, empty?: 'text',
             rows?: true  a bar each way from zero for every x.cats entry, one per series, drawn lying down}
   A series with scatter: true is separate cases, not a curve: shape 'circle' | 'square' | 'triangle', names: [case names],
   err: [half-width of each error bar]. xq: {label, unit} on the spec names what x is in the tooltip.
   A series with quiet: true is background (a map's speed lines): the cursor does not read it.
   Points on charts with the same `link` share a cursor: t is the point's third value, or its x.
   Every number drawn is one the caller passed in. Nothing is smoothed or filled between them except the straight segments. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const plots = new Map();
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  const num = (v, n = 4) => {
    if (v == null || !isFinite(v)) return 'not available';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e6 || a < 1e-3) return v.toExponential(n - 1).replace('e+', 'e');
    return Number(v.toPrecision(n)).toLocaleString('en-GB', {maximumFractionDigits: 6});
  };
  const linTicks = (a, b, n) => {
    const raw = (b - a) / n;
    const p = 10 ** Math.floor(Math.log10(raw));
    const st = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw * 0.999) ?? 10 * p;
    const out = [];
    for (let i = Math.ceil(a / st - 1e-9); i * st <= b + st * 1e-9; i++) out.push(+(i * st).toPrecision(12));
    return out;
  };
  const logTicks = (a, b) => {
    const out = [];
    for (let e = Math.floor(Math.log10(a)); e <= Math.ceil(Math.log10(b)); e++) for (const k of b / a > 1e3 ? [1] : [1, 2, 5]) if (k * 10 ** e >= a * 0.999 && k * 10 ** e <= b * 1.001) out.push(k * 10 ** e);
    return out.length > 1 ? out : linTicks(a, b, 4);
  };
  /** a curve read at x by the straight line between its two nearest points; null outside it */
  const between = (pts, x) => {
    const v = pts.filter((p) => p[1] != null && isFinite(p[1])).sort((a, b) => a[0] - b[0]);
    const i = v.findIndex((p) => p[0] >= x);
    if (i < 0) return null;
    if (v[i][0] === x) return v[i][1];
    if (!i) return null;
    const [a, b] = [v[i - 1], v[i]];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  };
  const mark = (shape, x, y, r, style) => (shape === 'square' ? `<rect x="${(x - r * 0.88).toFixed(1)}" y="${(y - r * 0.88).toFixed(1)}" width="${(r * 1.76).toFixed(1)}" height="${(r * 1.76).toFixed(1)}" ${style}/>`
    : shape === 'triangle' ? `<path d="M${x.toFixed(1)} ${(y - r * 1.15).toFixed(1)}l${(r * 1.1).toFixed(1)} ${(r * 1.95).toFixed(1)}h${(-r * 2.2).toFixed(1)}Z" ${style}/>` : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${style}/>`);
  const resolve = (c, at) => {
    const m = /^var\((--[\w-]+)\)$/.exec(c ?? '');
    return m ? getComputedStyle(at).getPropertyValue(m[1]).trim() || '#888' : c;
  };
  /** the same hue, dark enough to read on white paper */
  const onWhite = (c) => {
    const x = document.createElement('canvas').getContext('2d');
    x.fillStyle = c;
    const h = x.fillStyle;
    if (h[0] !== '#') return '#333';
    let q = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = (r) => r.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (1.05 / (lum(q) + 0.05) < 4.5) q = q.map((v) => v * 0.93);
    return `rgb(${q.map(Math.round).join(',')})`;
  };

  class Plot {
    constructor(host) {
      this.host = host;
      const box = (this.box = document.createElement('div'));
      box.className = 'dp';
      if (host.tagName === 'CANVAS') {
        const asp = (host.getAttribute('height') ?? 280) / (host.getAttribute('width') ?? 640);
        box.style.height = `${Math.round(Math.max(230, Math.min(360, 760 * asp)))}px`;
        host.hidden = true;
        host.style.display = 'none';
        host.after(box);
      } else {
        host.replaceChildren(box);
        box.style.height = '100%';
      }
      box.innerHTML = '<div class="dp-top"><div class="dp-key"></div><button type="button" class="dp-more" aria-label="Chart options" aria-haspopup="menu" title="Axes, baseline and export">Chart</button></div><div class="dp-in" tabindex="0" role="img"></div><div class="dp-tip" hidden></div>';
      this.key = box.querySelector('.dp-key');
      this.in = box.querySelector('.dp-in');
      this.tip = box.querySelector('.dp-tip');
      box.querySelector('.dp-more').onclick = (e) => this.menu(e.currentTarget);
      this.off = new Set();
      this.log = {};
      this.view = null; // {x: [a, b], y: [[a, b], [a, b]]} when zoomed
      this.limits = {}; // typed axis limits
      this.base = null;
      this.t = null;
      new ResizeObserver(() => this.spec && this.render()).observe(this.in);
      this.pointer();
    }

    set(spec) {
      const was = this.raw;
      this.raw = spec;
      if (was && (was.x.label !== spec.x.label || was.title !== spec.title || was.series.length !== spec.series.length)) {
        this.view = null;
        this.limits = {};
        this.base = null;
        this.diff = null;
        this.notes = [];
        if (was.x.label !== spec.x.label || was.title !== spec.title) this.refs = null;
        this.off.clear();
        this.log = {};
      }
      this.derive();
      if (!this.over) this.t = spec.hold ?? null;
      this.render();
    }

    /** what is drawn: the caller's spec, with any measured points laid over it, or as a difference from the baseline curves */
    derive() {
      const s = this.raw;
      let series = s.series;
      let y = s.y;
      if (this.diff && this.base) {
        const pct = this.diff === 'percent';
        series = series.filter((q) => !q.prev && this.base.some((b) => b.name === q.name)).map((q) => {
          const b = this.base.find((c) => c.name === q.name);
          return {...q, pts: q.pts.map((p) => {
            const v = between(b.pts, p[0]);
            return [p[0], p[1] == null || v == null || (pct && v === 0) ? null : pct ? (100 * (p[1] - v)) / Math.abs(v) : p[1] - v, p[2]];
          })};
        });
        y = s.y.map((o) => ({label: `${o.label}, change from baseline`, unit: pct ? '%' : o.unit, zero: true}));
      } else if (this.refs) series = [...series, this.refs];
      this.spec = series === s.series ? s : {...s, series, y, bands: this.diff ? [] : s.bands, points: this.diff ? [] : s.points};
    }

    ranges() {
      const s = this.spec;
      const shown = s.series.filter((q) => !this.off.has(q.name));
      const pool = [...shown, ...(this.diff ? [] : this.base ?? []).filter((q) => !this.off.has(q.name))];
      const fin = (a) => a.filter((v) => v != null && isFinite(v));
      const fit = (vals, o, log) => {
        let v = fin(vals);
        if (log) v = v.filter((q) => q > 0);
        if (!v.length) return [0, 1];
        let a = v.reduce((m, q) => Math.min(m, q), Infinity);
        let b = v.reduce((m, q) => Math.max(m, q), -Infinity);
        if (o.zero && !log) [a, b] = [Math.min(0, a), Math.max(0, b)];
        const pad = log ? 0 : (b - a || Math.abs(a) || 1) * (o.pad ?? 0.07);
        const r = [o.min ?? (o.zero && a === 0 ? 0 : a - pad), o.max ?? (o.zero && b === 0 ? 0 : b + pad)];
        if (log) return a === b ? [a / 2, b * 2] : [a / 1.08, b * 1.08];
        return r;
      };
      const xs = pool.flatMap((q) => q.pts.map((p) => p[0])).concat((s.bands ?? []).flatMap((b) => b.lo.map((p) => p[0])));
      const bars = s.series.some((q) => q.bars);
      const x = s.x.cats ? [bars ? -0.5 : 0, s.x.cats.length - (bars ? 0.5 : 1)] : fit(xs, {pad: s.series.some((q) => q.loop) ? 0.05 : 0, ...s.x}, this.log.x);
      if (x[0] === x[1]) x[1] = x[0] + 1;
      const y = s.y.map((o, i) => fit(pool.filter((q) => (q.axis ?? 0) === i).flatMap((q) => q.pts.map((p) => p[1])).concat(i ? [] : (s.bands ?? []).flatMap((b) => [...b.lo, ...b.hi].map((p) => p[1])), (s.points ?? []).filter((p) => (p.axis ?? 0) === i).map((p) => p.y)), o, this.log[`y${i}`]));
      const L = this.limits;
      const use = (r, k) => [L[k]?.[0] ?? r[0], L[k]?.[1] ?? r[1]];
      return this.view ?? {x: use(x, 'x'), y: y.map((r, i) => use(r, `y${i}`))};
    }

    /** bars lying down, for ranked effects: a row for each category, a bar for each series, the number at its end */
    lying(W, H, file, col, T) {
      const s = this.spec;
      const shown = s.series.filter((q) => !this.off.has(q.name));
      const cats = s.x.cats;
      const l = Math.min(W * 0.4, cats.reduce((w, c) => Math.max(w, String(c).length * 6.4), 40) + 14);
      const [t, b, r] = [file ? 50 : 8, file ? 58 : 36, 16];
      const big = Math.max(...shown.flatMap((q) => q.pts.map((p) => Math.abs(p[1] ?? 0))), 0) || 1;
      const mid = l + (W - l - r) / 2;
      const k = ((W - l - r) / 2 - 46) / big; // the numbers stand outside the bars
      const h = (H - t - b) / cats.length;
      const bar = Math.max(3, Math.min(11, (h * 0.72) / shown.length));
      let g = file ? `<rect width="${W}" height="${H}" fill="${T.bg}"/><text x="16" y="20" font-size="13" font-weight="600" fill="${T.ink}">${esc(s.title ?? '')}</text>` : '';
      for (const v of linTicks(-big, big, 6)) g += `<line x1="${mid + v * k}" x2="${mid + v * k}" y1="${t}" y2="${H - b}" stroke="${v === 0 ? T.axis : T.grid}"/><text x="${mid + v * k}" y="${H - b + 15}" text-anchor="middle" fill="${T.faint}">${v > 0 ? '+' : ''}${esc(num(v))}</text>`;
      cats.forEach((c, i) => {
        const y = t + h * (i + 0.5);
        g += `<text x="${l - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${T.ink}">${esc(c)}</text>`;
        shown.forEach((q, j) => {
          const v = q.pts.find((p) => p[0] === i)?.[1];
          if (v == null || !isFinite(v)) return;
          const y0 = y + (j - shown.length / 2) * bar;
          g += `<rect x="${Math.min(mid, mid + v * k).toFixed(1)}" y="${(y0 + 0.5).toFixed(1)}" width="${Math.max(1, Math.abs(v * k)).toFixed(1)}" height="${bar - 1}" fill="${col(q.color)}"/>`;
          if (bar > 7) g += `<text x="${(mid + v * k + (v < 0 ? -5 : 5)).toFixed(1)}" y="${(y0 + bar / 2 + 3.5).toFixed(1)}" text-anchor="${v < 0 ? 'end' : 'start'}" font-size="10" fill="${T.dim}">${v > 0 ? '+' : ''}${esc(num(v, 3))}</text>`;
        });
      });
      g += `<text x="${mid}" y="${H - (file ? 26 : 5)}" text-anchor="middle" fill="${T.dim}">${esc(s.y[0].label)}${s.y[0].unit ? ` (${esc(s.y[0].unit)})` : ''}</text>`;
      if (file) shown.forEach((q, i) => (g += `<rect x="${16 + i * 190}" y="${H - 14}" width="12" height="8" fill="${col(q.color)}"/><text x="${34 + i * 190}" y="${H - 6}" fill="${T.dim}">${esc(q.name)}</text>`));
      return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter, Arial, sans-serif" font-size="11" style="font-variant-numeric:tabular-nums">${g}</svg>`;
    }

    /** the chart as SVG text. theme 'page' uses live CSS colours; 'dark' and 'light' are self-contained files */
    svg(W, H, theme = 'page') {
      const s = this.spec;
      const file = theme !== 'page';
      const col = (c) => {
        const r = file ? resolve(c, this.box) : c;
        return theme === 'light' ? onWhite(r) : r;
      };
      const T = theme === 'page' ? {ink: 'var(--text)', dim: 'var(--text-2)', faint: 'var(--text-3)', grid: 'var(--line)', axis: 'var(--line-strong)', bg: 'var(--surface)'}
        : theme === 'light' ? {ink: '#111', dim: '#333', faint: '#555', grid: '#e3e6ea', axis: '#8a919b', bg: '#fff'}
          : {ink: '#f1f4f8', dim: '#a7b0be', faint: '#8591a3', grid: '#1c222b', axis: '#353e4b', bg: '#0d1015'};
      if (s.rows) {
        if (!file) this.geo = null; // nothing to point at or zoom
        return this.lying(W, H, file, col, T);
      }
      const two = s.y.length > 1;
      const top = file ? 50 : 20;
      const m = {l: 56, r: two ? 56 : 16, t: top, b: file ? 58 : 36};
      const R = (this.R = this.ranges());
      const pw = W - m.l - m.r;
      const ph = H - m.t - m.b;
      const map = (r, log, a, len) => (log ? (v) => a + (Math.log(v / r[0]) / Math.log(r[1] / r[0])) * len : (v) => a + ((v - r[0]) / (r[1] - r[0])) * len);
      const X = map(R.x, this.log.x && !s.x.cats, m.l, pw);
      const Y = R.y.map((r, i) => map(r, this.log[`y${i}`], H - m.b, -ph));
      if (!file) this.geo = {m, W, H, X, Y, pw, ph};
      const f = (v) => v.toFixed(1);
      const path = (pts, ax, loop) => {
        let d = '';
        let pen = false;
        for (const p of pts) {
          const a = X(p[0]);
          const b = Y[ax](p[1]);
          if (p[1] == null || !isFinite(a) || !isFinite(b)) {
            pen = false; // a missing case is a gap, not a line across it
            continue;
          }
          d += `${pen ? 'L' : 'M'}${f(a)} ${f(b)}`;
          pen = true;
        }
        return d && loop ? `${d}Z` : d;
      };
      const id = `dp${(Plot.n = (Plot.n ?? 0) + 1)}`;
      let g = `<defs><clipPath id="${id}"><rect x="${m.l - 4}" y="${m.t - 4}" width="${Math.max(0, pw + 8)}" height="${Math.max(0, ph + 8)}"/></clipPath></defs>`;
      if (file) g += `<rect width="${W}" height="${H}" fill="${T.bg}"/><text x="${m.l}" y="20" font-size="13" font-weight="600" fill="${T.ink}">${esc(s.title ?? '')}</text>`;
      const nY = Math.max(2, Math.min(6, Math.floor(ph / 42)));
      const nX = Math.max(2, Math.min(9, Math.floor(pw / 78)));
      const axisCol = (i) => (two ? col(s.series.find((q) => (q.axis ?? 0) === i)?.color ?? T.dim) : T.faint);
      (this.log.y0 ? logTicks(...R.y[0]) : linTicks(...R.y[0], nY)).forEach((v) => {
        const y = Y[0](v);
        g += `<line x1="${m.l}" x2="${W - m.r}" y1="${f(y)}" y2="${f(y)}" stroke="${v === 0 ? T.axis : T.grid}"/><text x="${m.l - 7}" y="${f(y + 3.5)}" text-anchor="end" fill="${axisCol(0)}">${esc(num(v))}</text>`;
      });
      if (two) (this.log.y1 ? logTicks(...R.y[1]) : linTicks(...R.y[1], nY)).forEach((v) => (g += `<text x="${W - m.r + 7}" y="${f(Y[1](v) + 3.5)}" fill="${axisCol(1)}">${esc(num(v))}</text>`));
      if (s.x.cats) {
        const room = s.x.cats.reduce((w, c) => Math.max(w, String(c).length * 6.2 + 8), 14);
        const every = Math.max(1, Math.ceil((room * s.x.cats.length) / pw));
        s.x.cats.forEach((c, i) => i % every === 0 && i >= R.x[0] - 0.01 && i <= R.x[1] + 0.01 && (g += `<text x="${f(X(i))}" y="${H - m.b + 16}" text-anchor="middle" fill="${T.faint}">${esc(c)}</text>`));
      } else (this.log.x ? logTicks(...R.x) : linTicks(...R.x, nX)).forEach((v) => (g += `<line x1="${f(X(v))}" x2="${f(X(v))}" y1="${m.t}" y2="${H - m.b}" stroke="${T.grid}"/><text x="${f(X(v))}" y="${H - m.b + 16}" text-anchor="middle" fill="${T.faint}">${esc(num(v))}</text>`));
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="${T.axis}"/>`;
      const unit = (o) => esc(o.label) + (o.unit ? ` (${esc(o.unit)})` : '');
      g += `<text x="${m.l + pw / 2}" y="${H - (file ? 26 : 5)}" text-anchor="middle" fill="${T.dim}">${unit(s.x)}</text>`;
      g += `<text x="${file ? m.l : 4}" y="${m.t - 9}" fill="${two ? axisCol(0) : T.dim}">${unit(s.y[0])}</text>`;
      if (two) g += `<text x="${W - 4}" y="${m.t - 9}" text-anchor="end" fill="${axisCol(1)}">${unit(s.y[1])}</text>`;
      g += `<g clip-path="url(#${id})">`;
      for (const b of s.bands ?? []) g += `<path d="${path([...b.lo, ...[...b.hi].reverse()], 0, true)}" fill="${col(b.color)}" fill-opacity=".1"/>`;
      for (const k of s.marks ?? []) if (k.x != null && isFinite(X(k.x))) g += `<line x1="${f(X(k.x))}" x2="${f(X(k.x))}" y1="${m.t}" y2="${H - m.b}" stroke="${T.faint}" stroke-dasharray="3 4"/>${k.label ? `<text x="${f(X(k.x) + (X(k.x) > W - m.r - 90 ? -5 : 5))}" y="${m.t + 10}" text-anchor="${X(k.x) > W - m.r - 90 ? 'end' : 'start'}" fill="${T.dim}">${esc(k.label)}</text>` : ''}`;
      for (const q of this.diff ? [] : this.base ?? []) if (!this.off.has(q.name)) g += `<path d="${path(q.pts, q.axis ?? 0, q.loop)}" fill="none" stroke="${col(q.color)}" stroke-width="1.2" stroke-dasharray="2 4" stroke-opacity=".75"/>`;
      for (const q of s.series) {
        if (this.off.has(q.name)) continue;
        const ax = q.axis ?? 0;
        const c = col(q.color);
        if (q.bars) {
          q.pts.forEach((p, i) => {
            if (p[1] == null || !isFinite(p[1])) return;
            const w = Math.min(72, (X(1) - X(0)) * 0.6);
            const y0 = Y[ax](Math.max(R.y[ax][0], 0));
            const y = Y[ax](p[1]);
            g += `<rect x="${f(X(p[0]) - w / 2)}" y="${f(Math.min(y, y0))}" width="${f(w)}" height="${f(Math.abs(y0 - y))}" fill="${col(q.colors?.[i] ?? q.color)}"/><text x="${f(X(p[0]))}" y="${f(p[1] < 0 ? y + 13 : y - 5)}" text-anchor="middle" fill="${T.ink}">${esc(num(p[1]))}</text>`;
          });
          continue;
        }
        if (q.scatter) {
          q.pts.forEach((p, i) => {
            const [px, py] = [X(p[0]), Y[ax](p[1])];
            if (p[1] == null || !isFinite(px) || !isFinite(py)) return;
            const e = q.err?.[i];
            if (e > 0) {
              const [a, b] = [Y[ax](p[1] + e), Y[ax](p[1] - e)];
              g += `<path d="M${f(px)} ${f(a)}V${f(b)}M${f(px - 4)} ${f(a)}h8M${f(px - 4)} ${f(b)}h8" fill="none" stroke="${c}" stroke-width="1.2"/>`;
            }
            g += mark(q.shape, px, py, q.r ?? 4.2, `fill="${c}" stroke="${T.bg}" stroke-width="1.2"`);
          });
          continue;
        }
        const d = path(q.pts, ax, q.loop);
        if (q.loop) g += `<path d="${d}" fill="${c}" fill-opacity=".07"/>`;
        g += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${q.prev ? 1.2 : 1.8}" stroke-linejoin="round"${q.dash || q.prev ? ` stroke-dasharray="${q.dash ?? '4 4'}"` : ''}${q.prev ? ' stroke-opacity=".6"' : ''}/>`;
        if (q.dots) q.pts.forEach((p) => p[1] != null && isFinite(p[1]) && (q.dots === true || q.dots(p)) && (g += ax ? `<rect x="${f(X(p[0]) - 2.6)}" y="${f(Y[ax](p[1]) - 2.6)}" width="5.2" height="5.2" fill="${T.bg}" stroke="${c}" stroke-width="1.3"/>` : `<circle cx="${f(X(p[0]))}" cy="${f(Y[ax](p[1]))}" r="2.8" fill="${T.bg}" stroke="${c}" stroke-width="1.3"/>`));
      }
      const put = [];
      for (const p of s.points ?? []) {
        const px = X(p.x);
        const py = Y[p.axis ?? 0](p.y);
        if (!isFinite(px) || !isFinite(py)) continue;
        g += `<circle cx="${f(px)}" cy="${f(py)}" r="${p.r ?? 3.4}" fill="${p.fill ? col(p.color) : T.bg}" stroke="${col(p.color ?? 'var(--accent)')}" stroke-width="1.5"/>`;
        if (!p.label) continue;
        let ly = py - 7;
        for (let i = 1; i < 6 && put.some((q) => Math.abs(q[0] - px) < 24 && Math.abs(q[1] - ly) < 11); i++) ly = py - 7 + 12 * i * (i % 2 ? 1 : -1);
        put.push([px, ly]);
        const flip = px > W - m.r - 12 - String(p.label).length * 7;
        g += `<text x="${f(px + (flip ? -6 : 6))}" y="${f(ly)}"${flip ? ' text-anchor="end"' : ''} fill="${T.ink}">${esc(p.label)}</text>`;
      }
      for (const n of this.notes ?? []) {
        const [px, py] = [X(n.x), Y[0](n.y)];
        const flip = px > W - m.r - 20 - n.text.length * 6;
        g += `<path d="M${f(px)} ${f(py)}l${flip ? -10 : 10} -16" stroke="${T.ink}" stroke-width="1" fill="none"/><circle cx="${f(px)}" cy="${f(py)}" r="2.6" fill="${T.ink}"/><text x="${f(px + (flip ? -13 : 13))}" y="${f(py - 18)}"${flip ? ' text-anchor="end"' : ''} fill="${T.ink}">${esc(n.text)}</text>`;
      }
      g += '</g>';
      if (file) {
        let x = m.l;
        const keys = [...s.series.filter((q) => !this.off.has(q.name) && !q.bars), ...(this.base ? [{name: 'Dotted: baseline', color: 'var(--text-3)'}] : [])];
        for (const q of keys) {
          g += q.scatter ? mark(q.shape, x + 7, H - 10, 4, `fill="${col(q.color)}"`) + `<text x="${x + 19}" y="${H - 6}" fill="${T.dim}">${esc(q.name)}</text>`
            : `<line x1="${x}" x2="${x + 14}" y1="${H - 10}" y2="${H - 10}" stroke="${col(q.color)}" stroke-width="2"${q.dash || q.prev ? ' stroke-dasharray="4 3"' : ''}/><text x="${x + 19}" y="${H - 6}" fill="${T.dim}">${esc(q.name)}</text>`;
          x += 34 + q.name.length * 6;
        }
        const st = window.WK?.state?.() ?? {};
        g += `<text x="${W - 8}" y="20" text-anchor="end" fill="${T.faint}" font-size="10">${esc([s.origin ?? 'Calculated', st.fidelity, 'DAS LABS'].filter(Boolean).join(' · '))}</text>`;
      }
      return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter, Arial, sans-serif" font-size="11" style="font-variant-numeric:tabular-nums">${g}${file ? '' : '<g class="dp-cur"></g>'}</svg>`;
    }

    render() {
      const W = this.in.clientWidth;
      const H = this.in.clientHeight;
      if (W < 40 || H < 40) return;
      const s = this.spec;
      const any = s.series.some((q) => q.pts.some((p) => p[1] != null && isFinite(p[1])));
      if (any && !s.rows) this.last = this.lead()?.pts.find((p) => p[1] != null && isFinite(p[1])) ?? null;
      this.box.classList.toggle('none', !any);
      if (!any) {
        this.key.replaceChildren();
        this.in.innerHTML = `<p>${esc(s.empty ?? 'Nothing to plot yet.')}</p>`;
        return;
      }
      this.in.innerHTML = this.svg(W, H);
      this.in.setAttribute('aria-label', `${s.title ?? 'Chart'}. ${s.rows ? s.x.cats.map((c, i) => `${c}: ${s.series.map((q) => `${q.name.toLowerCase()} ${num(q.pts.find((p) => p[0] === i)?.[1], 3)}`).join(', ')}`).join('. ') : `${s.series.map((q) => q.name).join(', ')} against ${s.x.label}. Arrow keys read the points, plus and minus zoom, zero resets.`}`);
      const sig = JSON.stringify([s.series.map((q) => [q.name, q.color, q.dash, q.prev, q.shape]), [...this.off], !!this.base, !!this.view]);
      if (sig !== this.sig) {
        this.sig = sig;
        this.legend();
      }
      this.drawCursor();
    }

    legend() {
      const kids = this.spec.series.filter((q) => !q.bars && !(q.scatter && this.spec.series.length === 1)).map((q) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(!this.off.has(q.name)));
        b.title = 'Show or hide this curve';
        b.innerHTML = `<svg width="16" height="10" aria-hidden="true">${q.scatter ? mark(q.shape, 8, 5, 4, `fill="${q.color}"`) : `<line x2="16" y1="5" y2="5" stroke="${q.color}" stroke-width="2"${q.dash || q.prev ? ' stroke-dasharray="4 3"' : ''}/>`}</svg>${esc(q.name)}`;
        b.onclick = () => {
          this.off.has(q.name) ? this.off.delete(q.name) : this.off.size < this.spec.series.length - 1 && this.off.add(q.name);
          this.render();
        };
        return b;
      });
      if (this.base) {
        const n = document.createElement('span');
        n.textContent = 'Dotted: baseline';
        kids.push(n);
      }
      if (this.view) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dp-reset';
        b.textContent = 'Reset zoom';
        b.onclick = () => this.reset();
        kids.push(b);
      }
      this.key.replaceChildren(...kids);
    }

    reset() {
      this.view = null;
      this.render();
    }

    zoom(k) {
      const R = this.R;
      const z = (r, log) => {
        const [a, b] = log ? r.map(Math.log) : r;
        const c = (a + b) / 2;
        const h = ((b - a) / 2) * k;
        return log ? [Math.exp(c - h), Math.exp(c + h)] : [c - h, c + h];
      };
      this.view = {x: z(R.x, this.log.x), y: R.y.map((r, i) => z(r, this.log[`y${i}`]))};
      this.render();
    }

    /** separate cases only: the nearest one is read by itself, not every curve at one x */
    scat() {
      return this.spec.series.some((q) => q.scatter) && this.spec.series.every((q) => q.scatter || q.quiet);
    }

    lead() {
      return this.spec.series.find((q) => !this.off.has(q.name) && !q.prev && !q.quiet) ?? this.spec.series[0];
    }

    /** the point the cursor is on, for every visible curve */
    at(t) {
      if (this.scat() && this.hit) return [{...this.hit, d: 0}];
      return this.spec.series.filter((q) => !this.off.has(q.name) && !q.quiet).map((q) => {
        let best = null;
        let d0 = Infinity;
        for (const p of q.pts) {
          const d = Math.abs((p[2] ?? p[0]) - t);
          if (d < d0 && p[1] != null && isFinite(p[1])) [d0, best] = [d, p];
        }
        return {q, p: best, d: d0};
      }).filter((r) => r.p);
    }

    drawCursor(tip) {
      if (this.spec.rows) return;
      const c = this.in.querySelector('.dp-cur');
      if (!c) return;
      this.tip.hidden = true;
      if (this.t == null) return void c.replaceChildren();
      const {m, H, W, X, Y} = this.geo;
      const hits = this.at(this.t);
      if (!hits.length) return void c.replaceChildren();
      const loop = hits.some((h) => h.q.loop);
      const x = X(hits[0].p[0]);
      let g = x >= m.l - 1 && x <= W - m.r + 1 ? `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line-emphasis)"/>` : '';
      if (loop) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y[0](hits[0].p[1])}" y2="${Y[0](hits[0].p[1])}" stroke="var(--line-strong)"/>`;
      for (const h of hits) {
        const px = X(h.p[0]);
        const py = Y[h.q.axis ?? 0](h.p[1]);
        if (!h.q.bars && px >= m.l - 1 && px <= W - m.r + 1 && py >= m.t - 1 && py <= H - m.b + 1) g += `<circle cx="${px}" cy="${py}" r="4" fill="${h.q.color}" stroke="var(--surface)" stroke-width="1.5"/>`;
      }
      c.innerHTML = g;
      if (!tip) return;
      const s = this.spec;
      const x0 = hits[0].p[0];
      if (this.scat()) {
        const {q, p} = hits[0];
        const k = q.pts.indexOf(p);
        const u = (o) => (o.unit ? ` ${o.unit}` : '');
        this.tip.innerHTML = `<b>${esc(q.names?.[k] ?? q.name)}</b><div>${esc(s.xq?.label ?? s.x.label)}<span>${esc(num(x0))}${esc(u(s.xq ?? s.x))}</span></div><div>${esc(s.y[0].label)}<span>${esc(num(p[1]))}${esc(u(s.y[0]))}</span></div>${q.err?.[k] ? `<div>Reported spread<span>\u00b1 ${esc(num(q.err[k]))}${esc(u(s.y[0]))}</span></div>` : ''}${s.more ? esc(s.more(q, k)) : ''}`;
        this.tip.hidden = false;
        const bw = this.tip.offsetWidth;
        this.tip.style.left = `${Math.max(4, x + bw + 18 > W ? x - bw - 12 : x + 12)}px`;
        this.tip.style.top = `${this.in.offsetTop + m.t + 4}px`;
        return;
      }
      this.tip.innerHTML = `<b>${esc(s.x.cats ? `${s.x.label} ${s.x.cats[x0]}` : `${s.x.label} ${num(x0)}${s.x.unit ? ` ${s.x.unit}` : ''}`)}</b>${hits.map((h) => `<div><i style="background:${h.q.color}"></i>${esc(h.q.name)}<span>${esc(num(h.p[1]))} ${esc(s.y[h.q.axis ?? 0].unit ?? '')}</span></div>`).join('')}`;
      this.tip.hidden = false;
      const bw = this.tip.offsetWidth;
      this.tip.style.left = `${Math.max(4, x + bw + 18 > W ? x - bw - 12 : x + 12)}px`;
      this.tip.style.top = `${this.in.offsetTop + m.t + 4}px`;
    }

    share(t, tip) {
      this.t = t;
      this.drawCursor(tip);
      if (this.spec.link) for (const p of plots.values()) if (p !== this && p.spec?.link === this.spec.link && p.in.offsetParent) {
        p.t = t;
        p.drawCursor();
      }
    }

    pointer() {
      let drag = null;
      const pos = (e) => {
        const r = this.in.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
      };
      const inv = (px, py) => {
        const {m, pw, ph, H} = this.geo;
        const un = (r, log, k) => (log ? r[0] * (r[1] / r[0]) ** k : r[0] + (r[1] - r[0]) * k);
        return {x: un(this.R.x, this.log.x, (px - m.l) / pw), y: this.R.y.map((r, i) => un(r, this.log[`y${i}`], (H - m.b - py) / ph))};
      };
      const nearest = (px, py) => {
        if (this.scat()) {
          const {X, Y} = this.geo;
          let d0 = 40;
          this.hit = null;
          for (const q of this.spec.series) if (q.scatter && !this.off.has(q.name)) for (const p of q.pts) {
            const d = p[1] == null ? Infinity : Math.hypot(X(p[0]) - px, Y[q.axis ?? 0](p[1]) - py);
            if (d < d0) [d0, this.hit] = [d, {q, p}];
          }
          if (!this.hit) this.share(null);
          return this.hit && this.hit.p[0];
        }
        const q = this.lead();
        const {X, Y} = this.geo;
        let best = null;
        let d0 = Infinity;
        for (const p of q.pts) {
          if (p[1] == null || !isFinite(p[1]) || Number.isNaN(p[2])) continue;
          const d = q.loop || this.spec.points?.length > 3 ? Math.hypot(X(p[0]) - px, Y[q.axis ?? 0](p[1]) - py) : Math.abs(X(p[0]) - px);
          if (d < d0) [d0, best] = [d, p];
        }
        return best && (best[2] ?? best[0]);
      };
      const ready = () => this.geo && !this.box.classList.contains('none');
      this.in.addEventListener('pointerdown', (e) => {
        if (!ready() || e.button !== 0 || e.pointerType === 'touch') return;
        drag = {at: pos(e), pan: e.shiftKey, R: this.R, moved: false};
        this.in.setPointerCapture(e.pointerId);
      });
      this.in.addEventListener('pointermove', (e) => {
        if (!ready()) return;
        const [x, y] = pos(e);
        this.over = true;
        if (!drag) {
          const t = nearest(x, y);
          return void (t != null && this.share(t, true));
        }
        if (Math.hypot(x - drag.at[0], y - drag.at[1]) > 5) drag.moved = true;
        if (!drag.moved) return;
        if (drag.pan) {
          const {pw, ph} = this.geo;
          const mv = (r, log, k) => (log ? r.map((v) => v * (r[1] / r[0]) ** k) : r.map((v) => v + (r[1] - r[0]) * k));
          this.view = {x: mv(drag.R.x, this.log.x, -(x - drag.at[0]) / pw), y: drag.R.y.map((r, i) => mv(r, this.log[`y${i}`], (y - drag.at[1]) / ph))};
          this.t = null;
          this.render();
        } else {
          const c = this.in.querySelector('.dp-cur');
          this.tip.hidden = true;
          c.innerHTML = `<rect x="${Math.min(x, drag.at[0])}" y="${Math.min(y, drag.at[1])}" width="${Math.abs(x - drag.at[0])}" height="${Math.abs(y - drag.at[1])}" fill="var(--accent)" fill-opacity=".12" stroke="var(--accent)"/>`;
        }
      });
      const up = (e) => {
        if (!drag) return;
        const d = drag;
        drag = null;
        const [x, y] = pos(e);
        if (!d.moved) {
          const t = nearest(x, y);
          if (t != null) this.spec.onPick?.(t);
          return;
        }
        if (d.pan || e.type === 'pointercancel') return;
        const a = inv(...d.at);
        const b = inv(x, y);
        const so = (p, q) => [Math.min(p, q), Math.max(p, q)];
        // a flat drag is a selection along x only
        const flat = Math.abs(y - d.at[1]) < 14;
        if (Math.abs(x - d.at[0]) > 8) this.view = {x: so(a.x, b.x), y: flat ? this.R.y : a.y.map((v, i) => so(v, b.y[i]))};
        this.t = null;
        this.render();
      };
      this.in.addEventListener('pointerup', up);
      this.in.addEventListener('pointercancel', up);
      this.in.addEventListener('pointerleave', () => {
        this.over = false;
        if (!drag && this.t != null) this.share(this.spec.hold ?? null);
      });
      this.in.addEventListener('dblclick', () => this.reset());
      this.in.addEventListener('blur', () => this.t != null && this.share(this.spec.hold ?? null));
      this.in.addEventListener('keydown', (e) => {
        if (!ready() || e.ctrlKey || e.metaKey || e.altKey) return;
        const pts = this.lead().pts.filter((p) => p[1] != null && isFinite(p[1]) && !Number.isNaN(p[2]));
        const k = this.scat() ? pts.indexOf(this.hit?.p) : pts.findIndex((p) => (p[2] ?? p[0]) === this.t);
        const go = {ArrowRight: k + 1, ArrowLeft: k < 0 ? pts.length - 1 : k - 1, Home: 0, End: pts.length - 1}[e.key];
        if (go != null) {
          const p = pts[Math.max(0, Math.min(pts.length - 1, go))];
          if (this.scat()) this.hit = {q: this.lead(), p};
          this.share(p[2] ?? p[0], true);
        } else if (e.key === '+' || e.key === '=') this.zoom(0.7);
        else if (e.key === '-') this.zoom(1 / 0.7);
        else if (e.key === '0') this.reset();
        else if (e.key === 'Enter' && this.t != null) this.spec.onPick?.(this.t);
        else return;
        e.preventDefault();
        e.stopPropagation();
      });
    }

    menu(btn) {
      const W = window.DASWorkspace;
      const s = this.spec;
      if (!W || !s) return;
      const pos = (get) => s.series.every((q) => q.pts.every((p) => get(p, q) == null || get(p, q) > 0));
      const sw = (k, label, ok) => ({label, checked: !!this.log[k], disabled: !ok, note: ok ? '' : 'has values at or below zero', run: () => {
        this.log[k] = !this.log[k];
        this.view = null;
        this.render();
      }});
      const items = s.rows ? [] : [{heading: 'View'}, {label: 'Reset zoom', disabled: !this.view, run: () => this.reset()}, {label: 'Axis limits', run: () => this.askLimits()}];
      if (!s.rows && !s.series.some((q) => q.bars)) {
        if (!s.x.cats) items.push(sw('x', 'Logarithmic x axis', pos((p) => p[0])));
        s.y.forEach((o, i) => items.push(sw(`y${i}`, `Logarithmic ${s.y.length > 1 ? o.label.toLowerCase() : 'y'} axis`, pos((p, q) => ((q.axis ?? 0) === i ? p[1] : null)))));
        items.push({label: this.base ? 'Clear the baseline curves' : 'Keep these curves as a baseline', run: () => {
          this.base = this.base ? null : s.series.filter((q) => !q.prev && q !== this.refs).map((q) => ({...q, pts: q.pts.map((p) => [...p])}));
          this.diff = null;
          this.derive();
          this.reset();
        }});
        if (this.base && !s.series.some((q) => q.loop)) for (const [k, label] of [[null, 'Values'], ['units', 'Difference from the baseline'], ['percent', 'Difference from the baseline, %']]) items.push({label, radio: true, checked: (this.diff ?? null) === k, run: () => {
          this.diff = k;
          this.derive();
          this.reset();
        }});
        if (!s.x.cats && !this.diff && !this.scat()) items.push({label: this.refs ? 'Remove the measured points' : 'Lay measured points over it', run: () => {
          if (!this.refs) return this.askRefs();
          this.refs = null;
          this.derive();
          this.reset();
        }});
        if (!s.x.cats) items.push({label: 'Write a note on the chart', run: () => this.askNote()}, ...(this.notes?.length ? [{label: 'Remove the notes', run: () => {
          this.notes = [];
          this.render();
        }}] : []));
      }
      items.push(...(s.rows ? [] : ['-']), {heading: 'Export'}, {label: 'Data, CSV', run: () => this.csv()}, {label: 'Vector, SVG on white', run: () => this.file('svg', 'light')}, {label: 'Vector, SVG on dark', run: () => this.file('svg', 'dark')},
        {label: 'Image, PNG on white', note: '3200 px wide', run: () => this.file('png', 'light')}, {label: 'Image, PNG on dark', note: '3200 px wide', run: () => this.file('png', 'dark')});
      W.openMenu(btn, items);
    }

    askNote() {
      const {el, dialog} = window.DASWorkspace;
      const L = this.lead();
      const mid = L.pts[Math.floor(L.pts.length / 2)];
      const inp = (name, value) => el('input', {type: 'text', name, value});
      const f = el('div', {class: 'dp-lim'}, el('fieldset', {}, el('legend', {}, 'Where the note points'), el('label', {}, this.spec.x.label, inp('x', num(this.last?.[0] ?? mid[0]).replace(/,/g, ''))), el('label', {}, this.spec.y[0].label, inp('y', num(this.last?.[1] ?? mid[1]).replace(/,/g, '')))),
        el('label', {}, 'Note', el('input', {type: 'text', name: 'text', maxlength: '60'})), el('p', {class: 'dp-err', role: 'alert'}));
      const val = (n) => f.querySelector(`[name=${n}]`).value.trim();
      dialog('Write a note on the chart', f, [['Cancel', () => {}], ['Add', () => {
        const n = {x: Number(val('x')), y: Number(val('y')), text: val('text')};
        if (!n.text || !isFinite(n.x) || !isFinite(n.y)) {
          f.querySelector('.dp-err').textContent = 'A note needs a place and some text.';
          return false;
        }
        (this.notes ??= []).push(n);
        this.render();
      }, true]]);
    }

    /** measured points typed or loaded by the reader: x, y and, if known, the spread of y. They stay in this page. */
    askRefs() {
      const {el, dialog} = window.DASWorkspace;
      const s = this.spec;
      const t = el('textarea', {rows: '8', 'aria-label': 'Measured points', placeholder: '2000, 385, 9\n2500, 378, 7', style: 'width:100%;font:13px var(--font-mono);background:var(--bg);color:var(--text);border:1px solid var(--line-strong);border-radius:4px;padding:8px'});
      const file = el('input', {type: 'file', accept: '.csv,.txt,text/csv,text/plain', 'aria-label': 'Load a CSV file'});
      file.onchange = async () => (t.value = (await file.files[0].text()).slice(0, 200000));
      const name = el('input', {type: 'text', value: 'Measured', maxlength: '40'});
      const err = el('p', {class: 'dp-err', role: 'alert'});
      dialog('Lay measured points over the chart', el('div', {class: 'dp-lim'}, el('p', {}, `One point on each line: ${s.x.label.toLowerCase()}${s.x.unit ? ` in ${s.x.unit}` : ''}, then ${s.y[0].label.toLowerCase()}${s.y[0].unit ? ` in ${s.y[0].unit}` : ''}, then its spread if you know it. The points stay in this browser.`), t, file, el('label', {}, 'Name', name), err), [['Cancel', () => {}], ['Show', () => {
        const rows = t.value.split(/\r?\n/).map((l) => l.trim().split(/[,;\t]+|\s{1,}/).filter(Boolean).map(Number)).filter((v) => v.length >= 2 && v.every(isFinite));
        if (!rows.length) {
          err.textContent = 'No line held two numbers.';
          return false;
        }
        this.refs = {name: name.value.trim() || 'Measured', color: 'var(--text)', scatter: true, shape: 'square', pts: rows.map((v) => [v[0], v[1]]), err: rows.map((v) => v[2] ?? 0), measured: true};
        this.derive();
        this.reset();
        this.score();
      }, true]]);
    }

    /** the first curve read at each measured x, and how far off it is; the statistics are the site's own */
    async score() {
      const {el, dialog} = window.DASWorkspace;
      const L = this.lead();
      const cases = this.refs.pts.map((p) => ({name: `${this.spec.x.label} ${num(p[0])}`, reference: p[1], predicted: between(L.pts, p[0])}));
      const out = cases.filter((c) => c.predicted == null).length;
      const use = cases.filter((c) => c.predicted != null);
      if (!use.length) return window.DASWorkspace.toast('No measured point falls inside the range of the curve, so there is nothing to compare.', [], 6000);
      try {
        const r = await fetch('/validation/compare', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({cases: use})});
        if (!r.ok) throw new Error();
        const j = await r.json();
        const row = (k) => (j.statistics[k] == null ? null : el('tr', {}, el('td', {}, j.names[k].name), el('td', {class: 'r'}, `${num(j.statistics[k], 3)} ${j.names[k].unit || this.spec.y[0].unit || ''}`)));
        dialog(`${L.name} against ${this.refs.name}`, el('div', {}, el('p', {}, `${use.length} ${use.length === 1 ? 'point' : 'points'} compared. The curve is read between its own points by straight lines.${out ? ` ${out} outside its range left out.` : ''}`),
          el('table', {}, el('tbody', {}, ...['mspe', 'mape', 'mdape', 'maxape', 'rmse', 'mae'].map(row).filter(Boolean)))), [['Close', () => {}]]);
      } catch {
        window.DASWorkspace.toast('The comparison could not be calculated. The points are on the chart.', [], 6000);
      }
    }

    askLimits() {
      const {el, dialog} = window.DASWorkspace;
      const s = this.spec;
      const rows = [...(s.x.cats ? [] : [['x', s.x, this.R.x]]), ...s.y.map((o, i) => [`y${i}`, o, this.R.y[i]])];
      const err = el('p', {class: 'dp-err', role: 'alert'});
      const f = el('div', {class: 'dp-lim'}, ...rows.map(([k, o]) => el('fieldset', {}, el('legend', {}, `${o.label}${o.unit ? `, ${o.unit}` : ''}`),
        ...['Minimum', 'Maximum'].map((n, i) => el('label', {}, n, el('input', {type: 'text', inputmode: 'decimal', name: `${k}${i}`, placeholder: 'automatic', value: this.limits[k]?.[i] ?? ''}))))), err);
      dialog('Axis limits', f, [['Automatic', () => {
        this.limits = {};
        this.reset();
      }], ['Apply', () => {
        const next = {};
        for (const [k, o, r] of rows) {
          const v = [0, 1].map((i) => f.querySelector(`[name="${k}${i}"]`).value.trim()).map((t) => (t === '' ? null : Number(t)));
          const [a, b] = [v[0] ?? r[0], v[1] ?? r[1]];
          const bad = v.some((q) => q != null && !isFinite(q)) ? 'needs numbers' : a >= b ? 'needs a minimum below its maximum' : this.log[k] && a <= 0 ? 'is logarithmic, so its limits must be above zero' : null;
          if (bad) {
            err.textContent = `${o.label} ${bad}.`;
            return false;
          }
          if (v[0] != null || v[1] != null) next[k] = v;
        }
        this.limits = next;
        this.reset();
      }, true]]);
    }

    name() {
      return window.DASWorkspace.slug(`${window.WK?.state?.().engine ?? 'das-labs'} ${this.spec.title ?? 'chart'}`);
    }

    csv() {
      const s = this.spec;
      const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
      const u = (o) => `${o.label}${o.unit ? ` (${o.unit})` : ''}`;
      const out = [['Curve', u(s.x), 'Value', 'Unit', 'Origin'].map(q).join(',')];
      for (const [set, tag] of [[s.series, ''], [this.base ?? [], ', baseline']]) for (const c of set) for (const [k, p] of c.pts.entries()) if (p[0] != null) out.push([(c.names?.[k] ? `${c.name}: ${c.names[k]}` : c.name) + tag, s.x.cats ? s.x.cats[p[0]] : p[0], p[1] ?? '', s.y[c.axis ?? 0].unit ?? '', c.measured ? 'Measured, supplied by the reader' : s.origin ?? 'Calculated'].map(q).join(','));
      window.DASWorkspace.download(`${this.name()}.csv`, `${out.join('\n')}\n`, 'text/csv');
    }

    file(kind, theme) {
      const W = 1000;
      const H = 560;
      const R = this.R;
      const text = this.svg(W, H, theme);
      this.R = R;
      if (kind === 'svg') return window.DASWorkspace.download(`${this.name()}.svg`, text, 'image/svg+xml');
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = 3200;
        c.height = Math.round((3200 * H) / W);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        c.toBlob((b) => b ? window.DASWorkspace.download(`${this.name()}.png`, b, 'image/png') : window.DASWorkspace.toast('This browser could not make the image. The SVG export still works.'));
      };
      im.onerror = () => window.DASWorkspace.toast('This browser could not make the image. The SVG export still works.');
      im.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    }
  }

  const css = document.createElement('style');
  css.textContent = `
.dp{position:relative;display:flex;flex-direction:column;min-height:150px;width:100%;color:var(--text)}
.dp-top{display:flex;align-items:flex-start;gap:8px;min-height:26px}.dp-key{display:flex;flex-wrap:wrap;gap:2px 10px;flex:1;font:12px/1 var(--font-sans);color:var(--text-2);align-items:center;min-height:26px}
.dp-key button,.dp-more{appearance:none;background:none;border:0;border-radius:3px;font:12px/1 var(--font-sans);color:var(--text-2);padding:6px 4px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:24px}
.dp-key button[aria-pressed=false]{opacity:.45;text-decoration:line-through}.dp-key button:hover,.dp-more:hover{color:var(--text)}.dp-reset{color:var(--accent-strong)!important}
.dp-more{padding:6px 8px;border:1px solid var(--line)}.dp-more:hover{border-color:var(--line-emphasis)}.dp.none .dp-more{visibility:hidden}
.dp-in{flex:1;min-height:0;cursor:crosshair;border-radius:3px;overflow:hidden;position:relative}.dp-in>svg{display:block;position:absolute;inset:0;width:100%;height:100%;overflow:hidden}
.dp-in:focus-visible{outline:2px solid var(--accent);outline-offset:1px}.dp-in>p{margin:0;height:100%;display:grid;place-items:center;color:var(--text-3);font:13px/1.5 var(--font-sans);text-align:center;border:1px dashed var(--line-strong);border-radius:4px}.dp.none .dp-in{cursor:default}
.dp-in svg text{font-family:var(--font-sans);font-size:11px;letter-spacing:0;text-transform:none}
.dp-tip{position:absolute;z-index:5;pointer-events:none;background:var(--surface-3);border:1px solid var(--line-emphasis);border-radius:4px;padding:7px 9px;font:12px/1.5 var(--font-sans);font-variant-numeric:tabular-nums;max-width:280px}
.dp-tip b{font-weight:600}.dp-tip div{display:flex;align-items:center;gap:6px;color:var(--text-2)}.dp-tip i{width:8px;height:8px;border-radius:50%;flex:none}.dp-tip span{margin-left:auto;padding-left:14px;color:var(--text)}
.dp-lim fieldset{border:0;padding:0;margin:0 0 14px;display:grid;grid-template-columns:1fr 1fr;gap:10px}.dp-lim legend{font:600 13px var(--font-sans);padding:0 0 6px}.dp-lim label{display:grid;gap:4px;font:12px var(--font-sans);color:var(--text-2)}
.dp-lim input{height:32px;background:var(--bg);border:1px solid var(--line-strong);border-radius:4px;color:var(--text);padding:0 8px;font:13px var(--font-mono)}.dp-err{color:var(--err);margin:0;min-height:1.4em;font-size:13px}`;
  document.head.append(css);

  window.DASPlot = {
    draw(host, spec) {
      if (!host) return null;
      let p = plots.get(host);
      if (!p || !p.box.isConnected) plots.set(host, (p = new Plot(host)));
      p.set(spec);
      return p;
    },
    get: (host) => plots.get(host),
    /** put the shared cursor of a linked group at t, as when a station is picked somewhere else */
    cursor(link, t) {
      const mine = [...plots.values()].filter((p) => p.spec?.link === link);
      const reading = mine.some((p) => p.over && p.in.offsetParent); // the reader's own cursor wins
      for (const p of mine) {
        p.spec.hold = t;
        if (reading) continue;
        p.t = t;
        if (p.in.offsetParent) p.drawCursor();
      }
    },
    all: () => [...plots.values()],
  };
})();
