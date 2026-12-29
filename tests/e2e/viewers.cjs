/* Drives the four 3D viewers in a real browser and checks that every shared inspection tool does what it says.
   node tests/e2e/viewers.cjs [chromium|firefox|webkit] [jet|piston|rocket|solid|electric ...]
   Needs the app on localhost:8000 and Playwright (PLAYWRIGHT=path to its folder if it is not installed here). */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const [kind = 'chromium', ...only] = process.argv.slice(2);
const PAGES = {
  jet: {url: '/jet/3d/', part: 'Fan', stations: true, thermal: true},
  piston: {url: '/piston/3d/', part: 'Piston 1'},
  rocket: {url: '/thrust/3d/', part: 'Nozzle', stations: true, thermal: true},
  solid: {url: '/thrust/3d/motors/', part: 'Nozzle'},
  electric: {url: '/thrust/3d/motors/#m=electric:spt100', part: 'Anode', unsized: true},
};
const results = [];
(async () => {
  const b = await pw[kind].launch(kind === 'chromium' ? {channel: process.env.CHANNEL || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']} : {});
  // every accessory of every turbofan lies under the skin it belongs to, and so do those of odd engines from the console
  const accessories = async () => {
    const p = await b.newPage({viewport: {width: 700, height: 450}});
    p.on('pageerror', (e) => results.push(['jet accessories', 'no page errors', false, e.message]));
    await p.goto('http://localhost:8000/jet/3d/#g=cfm56');
    await p.waitForFunction(() => window.LIVE?.J, null, {timeout: 30000});
    const check = () => p.evaluate(() => {
      const R = LIVE.J.D / 2;
      const root = LIVE.st.eng.root;
      root.updateMatrixWorld(true);
      const inv = root.matrixWorld.clone().invert();
      const skin = {nacelle: [], 'core-cowl': []};
      const bits = [];
      root.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.userData.cap) return;
        let q = o;
        while (q && !q.userData.pick) q = q.parent;
        const id = q?.userData.pick.id;
        const own = ['agb', 'starter', 'fuel-pump', 'idg', 'hyd-pump', 'oil-pump', 'fadec'].includes(id);
        if (!own && !skin[id]) return;
        const m = inv.clone().multiply(o.matrixWorld);
        const v = o.position.clone();
        const at = o.geometry.attributes.position;
        for (let i = 0; i < at.count; i++) {
          v.fromBufferAttribute(at, i).applyMatrix4(m);
          (own ? bits : skin[id]).push([v.z / R, Math.hypot(v.x, v.y) / R, id]);
        }
      });
      // the skin's outer radius around z. Its points are up to 0.1 apart, over which it narrows by less than 0.02
      const top = (list, z) => Math.max(...list.filter((s) => Math.abs(s[0] - z) < 0.12).map((s) => s[1]));
      const out = {};
      const cache = {};
      for (const [z, r, id] of bits) {
        const on = r > 0.9 ? 'nacelle' : 'core-cowl';
        const lim = (cache[on + z.toFixed(2)] ??= top(skin[on], z));
        if (!(r < lim)) out[id] = `${r.toFixed(3)} against ${lim.toFixed(3)}`;
      }
      return {n: new Set(bits.map((q) => q[2])).size, out: Object.keys(out).length ? out : null};
    });
    for (const id of ['cfm56', 'leap', 'gtf', 'v2500', 'pw4000', 'ge90', 'trentxwb']) {
      await p.evaluate((g) => (location.hash = `g=${g}`), id);
      await p.waitForTimeout(1500);
      const r = await check().catch((e) => ({out: e.message}));
      results.push(['jet accessories', id, r.n === 7 && !r.out, JSON.stringify(r)]);
    }
    // the gas can be followed through the whole core: in every tenth of its length most streaks lie in the opened
    // quarter, not round the closed side where the rotors' swirl used to leave them
    for (const id of ['cfm56', 'gtf', 'j85', 'turboprop']) {
      await p.evaluate((g) => (location.hash = `g=${g}`), id);
      await p.waitForTimeout(1500);
      const r = await p.evaluate(() => {
        let core = null;
        LIVE.st.eng.root.traverse((o) => o.userData.pick?.meta.stream === 'core' && (core = o));
        const at = core.geometry.attributes.aA.data.array;
        const [z0, z1] = [LIVE.J.coreStations[0].z, LIVE.J.coreStations.at(-1).z];
        const n = Array(10).fill(0);
        const open = Array(10).fill(0);
        for (let i = 0; i < at.length; i += 72) {
          const k = Math.min(9, Math.max(0, Math.floor(((z0 - at[i + 2]) / (z0 - z1)) * 10)));
          const a = Math.atan2(at[i + 1], at[i]);
          n[k]++;
          if (a > 0 && a < Math.PI / 2) open[k]++;
        }
        return n.map((q, k) => +(open[k] / Math.max(1, q)).toFixed(2));
      }).catch((e) => e.message);
      results.push(['jet gas path', id, Array.isArray(r) && r.every((q) => q > 0.6), JSON.stringify(r)]);
    }
    const {body} = require('../../teardown/jetlab-3d/gallery.json')[0];
    for (const [what, set] of [['low bypass', {bypass_ratio: 0.4}], ['high bypass', {bypass_ratio: 14}], ['low pressure ratio', {compressor_pressure_ratio: 6}]]) {
      await p.evaluate(([q, n]) => LIVE.showConsoleEngine('turbofan', q, n), [{...body, ...set}, what]);
      await p.waitForTimeout(1800);
      const r = await check().catch((e) => ({out: e.message}));
      results.push(['jet accessories', `from the console, ${what}`, !r.out, JSON.stringify(r)]);
    }
    await p.close();
  };
  const run = async ([name, P]) => {
    const c = await b.newContext({viewport: {width: 1100, height: 720}, acceptDownloads: true, reducedMotion: 'reduce'});
    const p = await c.newPage();
    const t = async (what, f) => {
      try {
        const r = await f();
        results.push([name, what, r === true, r === true ? '' : JSON.stringify(r)]);
      } catch (e) {
        results.push([name, what, false, e.message.split('\n')[0]]);
      }
    };
    p.on('pageerror', (e) => results.push([name, 'no page errors', false, e.message]));
    const [path, hash] = P.url.split('#');
    await p.goto(`http://localhost:8000${path}?embed=ws${hash ? `#${hash}` : ''}`);
    await p.waitForFunction(() => window.LIVE?.J && LIVE.inspect.tree.parts.length > 3, null, {timeout: 30000});
    await p.waitForTimeout(600);
    const J = (f, a) => p.evaluate(f, a);
    const key = (k) => p.keyboard.press(k);
    await J(() => {
      window.at = () => ({...LIVE.inspect.capture(), sel: LIVE.inspect.tree.selection.map((x) => x.name)});
      window.vis = () => LIVE.inspect.tree.parts.filter((x) => { let m = false; x.obj.traverse((o) => o.isMesh && o.layers.mask && (m = true)); return m; }).length;
    });
    await t('the assembly tree lists named parts', () => J(() => LIVE.inspect.tree.parts.every((x) => x.name && x.name !== x.id) || LIVE.inspect.tree.parts.filter((x) => !x.name || x.name === x.id).map((x) => x.id)));
    await t('the panels open and close from the toolbar', async () => {
      const q = p.locator('.wsbar button[data-p=lay]');
      await q.click();
      const on = await p.locator('#layers').isVisible();
      await q.click();
      const off = !(await p.locator('#layers').isVisible());
      await q.click();
      return (on && off) || [on, off];
    });
    await t('searching the tree finds a part, and clicking it selects it', async () => {
      const box = p.locator('#pane-lay input[type=search], #pane-lay input[placeholder="Find a part"]').first();
      await box.fill(P.part);
      await p.locator('#layers .tr-name', {hasText: P.part}).last().click();
      const s = await J(() => at().sel);
      await box.fill('');
      await box.blur();
      return s.some((n) => n.includes(P.part)) || s;
    });
    await t('the part card says where each figure comes from', () => J(() => [...document.querySelectorAll('.part .pbody > dl > dt')].every((d) => d.querySelector('.og')) && !!document.querySelector('.part .ogs')));
    await t('I isolates, I again brings the rest back', async () => {
      const n = await J(() => vis());
      await key('i');
      const one = await J(() => vis());
      await key('i');
      return (one < n && (await J(() => vis())) === n) || [n, one];
    });
    await t('H hides the part and A shows everything', async () => {
      const n = await J(() => vis());
      await key('h');
      const less = await J(() => vis());
      await key('a');
      return (less < n && (await J(() => vis())) === n) || [n, less];
    });
    await t('F frames the part, R goes back to the opening view', async () => {
      const k = await J(() => at().k);
      await J((n) => LIVE.inspect.tree.set(LIVE.inspect.tree.parts.filter((x) => x.name.includes(n)).slice(0, 1)), P.part);
      await key('f');
      const near = await J(() => at());
      await key('r');
      const far = await J(() => at());
      return (near.k <= k && !!near.target && far.k === k && !far.target) || [k, near.k, far.k];
    });
    await t('Escape clears the selection', async () => {
      await key('Escape');
      return J(() => at().sel.length === 0 && document.querySelector('.part').hidden);
    });
    await t('1 to 7 give the standard views', async () => {
      const seen = new Set();
      for (const k of '1234567') {
        await key(k);
        seen.add(await J(() => `${((at().az % 6.2832) + 6.2832) % 6.2832},${at().el}`.replace(/(\.\d{2})\d+/g, '$1')));
      }
      return seen.size === 7 || [...seen];
    });
    await t('the cube turns the view', async () => {
      await key('7');
      await p.waitForTimeout(150);
      await p.locator('.cube button[data-v=top]').click();
      return J(() => at().el > 1.5);
    });
    await key('r');
    await t('C cuts with a plane and clears it', async () => {
      await key('c');
      const on = await J(() => LIVE.st.tools.planes.length);
      await key('c');
      return (on === 1 && (await J(() => LIVE.st.tools.planes.length)) === 0) || on;
    });
    await t('a plane can be placed by number, turned over, sliced and tilted', async () => {
      await p.locator('.wsbar button[data-p=view]').click();
      await p.locator('[data-p=slice]').click();
      const two = await J(() => LIVE.st.tools.planes.length);
      await p.locator('[data-p=none]').click();
      await p.locator('.plane').nth(3).locator('button').first().click();
      if (!P.unsized) {
        const n = p.locator('.plane').nth(3).locator('.pn input').first();
        await n.fill('10');
        await n.dispatchEvent('change');
      }
      const s = await J(() => LIVE.st.tools.state.planes.o);
      await p.locator('.plane').nth(3).locator('.pr button').nth(1).click();
      const f = await J(() => LIVE.st.tools.state.planes.o.flip);
      await p.locator('[data-p=none]').click();
      return (two === 2 && !!s && f === true && (await J(() => LIVE.st.tools.planes.length)) === 0) || [two, s, f];
    });
    const lit = () => J(async () => {
      LIVE.inspect.poke();
      // three drawn frames, however long a busy machine takes over them
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => setTimeout(r, 120));
      const g = document.createElement('canvas');
      g.width = 110;
      g.height = 72;
      const q = g.getContext('2d');
      q.drawImage(LIVE.st.renderer.domElement, 0, 0, 110, 72);
      const d = q.getImageData(0, 0, 110, 72).data;
      let [n, h] = [0, 0];
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
        h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0;
      }
      return [n, h];
    });
    await t('every drawing mode draws something of its own', async () => {
      if (await J(() => document.querySelector('#b-play').textContent === 'Pause')) await p.locator('#b-play').click();
      const seen = new Map();
      const modes = await J(() => [...document.querySelector('#vw-mode').options].map((o) => o.value));
      for (const m of modes) {
        await J((k) => LIVE.inspect.setMode(k), m);
        const [n, h] = await lit();
        if (n < 40) return `${m} is blank (${n})`;
        seen.set(h, [...(seen.get(h) ?? []), m]);
      }
      await J(() => LIVE.inspect.setMode('shaded'));
      return seen.size === modes.length || [...seen.values()].filter((x) => x.length > 1);
    });
    await t('orthographic and back', async () => {
      await key('o');
      const on = await J(() => LIVE.st.tools.state.ortho);
      await lit();
      const flag = await J(() => LIVE.st.camera.isOrthographicCamera);
      await key('o');
      return on && flag && !(await J(() => LIVE.st.tools.state.ortho));
    });
    await t('E opens the engine and closes it to exactly where it was', async () => {
      const pos = () => J(() => LIVE.st.eng.explodable.map((m) => m.g.position.toArray().map((x) => +x.toFixed(6))).flat());
      const a = await pos();
      await key('e');
      await p.waitForTimeout(1200);
      const o = await pos();
      for (const w of ['turn', 'one', 'all']) await p.locator('#ex-how').selectOption(w, {force: true}).catch(() => J((v) => { const s = document.querySelector('#ex-how'); s.value = v; s.dispatchEvent(new Event('change')); }, w));
      await key('e');
      await p.waitForFunction(() => LIVE.inspect.capture().explode === 0, null, {timeout: 3000});
      await p.waitForTimeout(2600);
      const z = await pos();
      const off = Math.max(...a.map((x, i) => Math.abs(x - z[i])));
      return (a.some((x, i) => Math.abs(x - o[i]) > 1e-3) && off === 0) || off;
    });
    await t(P.unsized ? 'a thruster with no published size refuses to be measured' : 'a distance and a size are measured in millimetres', async () => {
      await key('r');
      await p.waitForTimeout(200);
      await key('m');
      if (P.unsized) return J(() => !LIVE.inspect.marks.tool && /schematic/.test(document.querySelector('#mk-hint').textContent));
      const pts = await J(() => {
        const out = [];
        for (let y = 150; y < 640 && out.length < 2; y += 14) for (let x = 330; x < 1000 && out.length < 2; x += 14) if (LIVE.st.pick(x, y) && document.elementFromPoint(x, y).id === 'gl' && (!out.length || x - out[0][0] > 60)) out.push([x, y]);
        return out;
      });
      for (const [x, y] of pts) await p.mouse.click(x, y);
      await J((n) => LIVE.inspect.tree.set(LIVE.inspect.tree.parts.filter((x) => x.name.includes(n)).slice(0, 1)), P.part);
      await p.locator('#mk-tools [data-t=size]').click();
      const l = await p.locator('#mk-list li b').allTextContents();
      return (l.length === 2 && l.every((s) => /\d.*mm/.test(s))) || l;
    });
    await t('a note is kept for this engine after a reload', async () => {
      await key('Escape');
      await J(() => document.querySelector('#mk-clear').click());
      await key('n');
      const [x, y] = await J(() => {
        for (let y = 200; y < 640; y += 14) for (let x = 400; x < 1000; x += 14) if (LIVE.st.pick(x, y) && document.elementFromPoint(x, y).id === 'gl') return [x, y];
      });
      await p.mouse.click(x, y);
      await p.locator('.mk-in').fill('Check this seal');
      await key('Enter');
      const h = await p.locator('#mk-list li b').allTextContents();
      return h.includes('Check this seal') && (await J(() => JSON.stringify(localStorage).includes('Check this seal')));
    });
    await t('a saved view comes back', async () => {
      await key('Escape');
      await key('3');
      await J(() => LIVE.inspect.setPlane('x', {t: 0.4}));
      await p.locator('#vw-save').click();
      await key('r');
      await J(() => LIVE.inspect.setPlane('x', null));
      await p.locator('#vw-saved button').first().click();
      const s = await J(() => at());
      await J(() => LIVE.inspect.setPlane('x', null));
      return (Math.abs(s.planes.x.t - 0.4) < 1e-6 && s.el === 0) || s;
    });
    await t('a picture is saved', async () => {
      const [d] = await Promise.all([p.waitForEvent('download', {timeout: 12000}), J(() => { document.querySelector('#ex-bg').value = 'white'; document.querySelector('#ex-go').click(); })]);
      await d.saveAs(`${process.env.SHOTS || require('os').tmpdir()}/viewer-${name}.png`);
      return d.suggestedFilename().endsWith('-3d.png');
    });
    if (P.stations) await t('station planes and the live cross-section show', async () => {
      await key('r');
      await key('s');
      await key('v');
      await lit();
      return J(() => [...document.querySelectorAll('.stn')].filter((x) => x.getClientRects().length).length > 3 && !document.querySelector('.secbox').hidden);
    });
    await t('typing in a field does not trigger shortcuts', async () => {
      await J(() => document.querySelector('.wsbar button[data-p=lay]').getAttribute('aria-pressed') === 'true' || document.querySelector('.wsbar button[data-p=lay]').click());
      const n = await J(() => vis());
      await p.locator('#pane-lay input[placeholder="Find a part"]').fill('');
      await p.locator('#pane-lay input[placeholder="Find a part"]').pressSequentially('hic');
      return J((k) => vis() === k && LIVE.st.tools.planes.length === 0, n);
    });
    await t('losing the graphics context is explained and recovered from', async () => {
      await J(() => { window.ext = LIVE.st.renderer.getContext().getExtension('WEBGL_lose_context'); ext.loseContext(); });
      await p.waitForSelector('.ctxmsg:not([hidden])', {timeout: 3000});
      await J(() => ext.restoreContext());
      await p.waitForSelector('.ctxmsg', {state: 'hidden', timeout: 5000});
      await p.waitForTimeout(400);
      return (await lit())[0] > 40;
    });
    // on its own, and on a phone
    await p.setViewportSize({width: 390, height: 844});
    await p.goto(`http://localhost:8000${path}${hash ? `#${hash}` : ''}`);
    await p.waitForFunction(() => window.LIVE?.J, null, {timeout: 30000});
    await p.waitForTimeout(500);
    await t('the page fits a phone', () => J(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.tools button, .mobtabs button')].filter((x) => x.getClientRects().length).every((x) => x.getBoundingClientRect().right <= innerWidth + 1)));
    await t('a note survives the reload', async () => {
      await J(() => document.querySelector('#m-lay').click());
      return J(() => LIVE.inspect.marks.marks.some((m) => m.text === 'Check this seal'));
    });
    await t('the page shows a cover while it loads, and says why when it cannot draw', async () => {
      const q = await c.newPage();
      await q.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (k, ...a) {
          return /webgl/.test(k) ? null : get.call(this, k, ...a);
        };
      });
      await q.goto(`http://localhost:8000${path}`);
      const no = await q.locator('#cover[role=alert]').innerText({timeout: 4000});
      const pic = await q.waitForFunction(() => document.querySelector('#cover img').naturalWidth > 300, null, {timeout: 4000}).then(() => true, () => false);
      const ways = await q.locator('#cover nav button, #cover nav a').count();
      await q.close();
      const w = await c.newPage();
      await w.goto(`http://localhost:8000${path}`);
      await w.waitForSelector('#cover', {state: 'detached', timeout: 20000});
      await w.close();
      return (/WebGL 2/.test(no) && pic && ways === 3) || [no, pic, ways];
    });
    await c.close();
  };
  const list = Object.entries(PAGES).filter(([k]) => !only.length || only.includes(k));
  // three at a time: each page runs its own GPU scene
  await Promise.all([0, 1, 2].map(async (w) => {
    for (let i = w; i < list.length; i += 3) await run(list[i]).catch((e) => results.push([list[i][0], 'loads', false, e.message.split('\n')[0]]));
  }));
  if (!only.length || only.includes('jet')) await accessories().catch((e) => results.push(['jet accessories', 'loads', false, e.message.split('\n')[0]]));
  await b.close();
  if (process.env.SHOW) results.filter((r) => r[0] === 'jet accessories').forEach((r) => console.log(...r));
  const bad = results.filter((r) => !r[2]);
  for (const r of bad) console.log('FAIL', ...r);
  console.log(`${kind}: ${results.length - bad.length} of ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
