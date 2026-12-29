/* Accessibility and layout checks for the main pages, at every screen size the site is meant to work on.
   node tests/e2e/access.cjs [chromium|firefox|webkit] [names|sizes] [page ...]
   names: every control has a name, ids are unique, headings and landmarks exist, text contrast is at least 4.5:1 (3:1
   when large), and targets are at least 24 px. sizes: nothing overflows sideways and no control is off the screen.
   Automated checks find some problems, not all of them: this is not a statement of conformance. */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const [kind = 'chromium', what = 'names', ...only] = process.argv.slice(2);
const PAGES = {home: '/', propulsion: '/lab/', phone: '/m', piston: '/piston/', thrust: '/thrust/', jet3d: '/jet/3d/', piston3d: '/piston/3d/', rocket3d: '/thrust/3d/', motors3d: '/thrust/3d/motors/', validation: '/validation/', methodology: '/lab/methodology.html', cases: '/lab/case-studies/', cfm56: '/lab/case-studies/cfm56.html', linked: '/lab/?engine=cfm56', research: '/research/', learn: '/learn/', documentation: '/documentation/', changelog: '/changelog/'};
const SIZES = [[3840, 2160], [3440, 1440], [2560, 1440], [1920, 1080], [1536, 864], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [768, 1024], [390, 844], [844, 390], [360, 640]];

const names = () => {
  const out = [];
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && e.checkVisibility({visibilityProperty: true, opacityProperty: true}) && !e.closest('[aria-hidden=true],[inert]');
  };
  const tag = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')} "${(e.textContent || '').trim().slice(0, 24)}"`;
  const add = (k, e, x = '') => out.push(`${k}: ${tag(e)} ${x}`);
  const ids = new Map();
  for (const e of document.querySelectorAll('[id]')) ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) out.push(`duplicate id: ${id} x${n}`);
  if (!document.documentElement.lang) out.push('no page language');
  if (!document.querySelector('main,[role=main]')) out.push('no main landmark');
  if (![...document.querySelectorAll('h1,[role=heading][aria-level="1"]')].length) out.push('no h1');
  for (const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=slider]')) {
    if (!seen(e)) continue;
    const by = (e.getAttribute('aria-labelledby') ?? '').split(' ').map((i) => document.getElementById(i)?.textContent ?? '').join('').trim();
    const img = [...e.querySelectorAll('img[alt],svg[aria-label]')].map((i) => i.alt || i.getAttribute('aria-label')).join('').trim();
    const name = by || e.getAttribute('aria-label')?.trim() || [...(e.labels ?? [])].map((l) => l.textContent).join('').trim() || (/INPUT|SELECT|TEXTAREA/.test(e.tagName) ? '' : e.textContent.trim()) || img || e.title;
    if (!name) add('no name', e);
    const r = e.getBoundingClientRect();
    const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline';
    if (!inline && !e.closest('.cube') && (r.width < 23.5 || r.height < 23.5) && !(e.labels?.length && /checkbox|radio/.test(e.type)) && e.type !== 'range') {
      // the cube's faces are also buttons in the View tab; small targets are allowed when nothing else is within 24 px of their centre
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      const near = [...document.querySelectorAll('button,a[href],input,select')].some((o) => {
        if (o === e || !seen(o) || o.contains(e) || e.contains(o)) return false;
        const q = o.getBoundingClientRect();
        return Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) < 12;
      });
      if (near) add('small target', e, `${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  for (const i of document.querySelectorAll('img')) if (!i.hasAttribute('alt')) add('image without alt', i);
  const cv = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true});
  const rgba = (c) => {
    cv.clearRect(0, 0, 1, 1);
    cv.fillStyle = c;
    cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const lum = (c) => c.slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const done = new Set();
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || done.has(e) || !seen(e) || e.closest('svg,script,style,noscript,option,[disabled],[aria-disabled=true]')) continue;
    done.add(e);
    const st = [];
    let pic = false;
    let op = 1;
    for (let n = e; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      op *= +s.opacity;
      if (s.backgroundImage !== 'none') pic = true;
      const b = rgba(s.backgroundColor);
      if (b[3]) st.push(b);
      if (b[3] === 1) break;
    }
    if (pic) continue; // text over a picture is judged from the screenshots
    const bg = st.reverse().reduce((u, b) => over(b, u), [7, 9, 12, 1]);
    const s = getComputedStyle(e);
    const f = rgba(s.color);
    f[3] *= op;
    const [a, b] = [lum(over(f, bg)), lum(bg)];
    const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const px = parseFloat(s.fontSize);
    if (k < (px >= 24 || (px >= 18.6 && +s.fontWeight >= 700) ? 3 : 4.5) - 0.02) add('contrast', e, `${k.toFixed(2)} ${s.color} ${px}px`);
  }
  return [...new Set(out)];
};
const sizes = () => {
  const out = [];
  const W = innerWidth;
  if (document.documentElement.scrollWidth > W + 1) out.push(`page is ${document.documentElement.scrollWidth} wide`);
  for (const e of document.querySelectorAll('button,a[href],input,select')) {
    if (!e.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || e.matches('.skip') || (r.right <= W + 1 && r.left >= -1)) continue;
    // inside something that scrolls sideways it can be reached
    let n = e.parentElement;
    while (n && !(/auto|scroll/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth)) n = n.parentElement;
    if (!n && !e.closest('[inert],[aria-hidden=true]')) out.push(`off screen: ${e.tagName}#${e.id}.${String(e.className).slice(0, 24)} "${(e.textContent || '').trim().slice(0, 18)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return out;
};
(async () => {
  const b = await pw[kind].launch(kind === 'chromium' ? {channel: process.env.CHANNEL || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']} : {});
  const list = Object.entries(PAGES).filter(([k]) => !only.length || only.includes(k));
  let bad = 0;
  let n = 0;
  await Promise.all([0, 1, 2].map(async (w) => {
    for (let i = w; i < list.length; i += 3) {
      const [name, url] = list[i];
      const c = await b.newContext({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'});
      await c.addInitScript(() => {
        for (const k of ['plab_tour_seen_v1', 'pl_tour_seen_v4', 'plabTourSeen']) localStorage.setItem(k, '1');
      });
      const p = await c.newPage();
      await p.goto(`http://localhost:8000${url}`);
      await p.waitForTimeout(2500);
      await p.waitForFunction(() => !document.querySelector('#cover'), null, {timeout: 20000});
      for (const [W, H] of what === 'names' ? [[1440, 900], [390, 844]] : SIZES) {
        await p.setViewportSize({width: W, height: H});
        await p.waitForTimeout(350);
        const r = await p.evaluate(what === 'names' ? names : sizes);
        n++;
        if (r.length) bad++;
        for (const x of r.slice(0, 14)) console.log(`${name} ${W}x${H}  ${x}`);
        if (r.length > 14) console.log(`${name} ${W}x${H}  and ${r.length - 14} more`);
        if (process.env.SHOTS) await p.screenshot({path: `${process.env.SHOTS}/${name}-${W}x${H}.png`});
      }
      await c.close();
    }
  }));
  await b.close();
  console.log(`${kind} ${what}: ${n - bad} of ${n} clean`);
  process.exit(bad ? 1 : 0);
})();
