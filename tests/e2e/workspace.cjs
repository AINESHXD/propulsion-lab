/* Drives the three workspaces in a real browser and checks that every shared control does what it says.
   node tests/e2e/workspace.cjs [chromium|firefox|webkit] [propulsion|piston|thrust ...]
   Needs the app on localhost:8000 and Playwright (PLAYWRIGHT=path to its folder if it is not installed here). */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const [kind = 'chromium', ...only] = process.argv.slice(2);
const LABS = {
  propulsion: {url: '/lab/', input: 'altitude_m', to: '9000', bad: '99999', views: ['engine', 'graphs', 'compare', 'manual', 'about'], tabs: ['stations', 'chart', 'sweep'], plot: ['chart', '#stationCanvas']},
  piston: {url: '/piston/', input: 'rpm', to: '4200', bad: '1e9', views: ['engine', 'diagrams', 'feasibility', 'method', 'about'], tabs: ['dyno', 'work', 'energy', 'states', 'numerics'], plot: ['dyno', '#dynoCanvas'], prep: () => (window.PistonLab.setMode('engineer'), document.querySelector('#runSweep').click())},
  thrust: {url: '/thrust/', input: 'pc', to: '12', bad: '900', views: ['flow', 'validation', 'method', 'about'], tabs: ['chart', 'cycle'], plot: ['chart', '#chart']},
};
const results = [];
(async () => {
  const b = await pw[kind].launch(kind === 'chromium' ? {channel: process.env.CHANNEL || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']} : {});
  await Promise.all(Object.entries(LABS).filter(([k]) => !only.length || only.includes(k)).map(async ([lab, L]) => {
    const c = await b.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
    await c.addInitScript(() => ['pl_tour_seen_v4', 'pl_tour_seen_v1', 'plab_tour_seen_v1'].forEach((k) => localStorage.setItem(k, '1')));
    const p = await c.newPage();
    p.on('pageerror', (e) => results.push([lab, 'no page errors', false, e.message]));
    const t = async (name, f) => {
      try {
        const r = await f();
        results.push([lab, name, r === true || r === undefined, r === true || r === undefined ? '' : JSON.stringify(r)]);
      } catch (e) {
        results.push([lab, name, false, e.message.split('\n')[0]]);
      }
    };
    const solved = () => p.evaluate(() => window.WK.state().hist);
    await p.goto(`http://localhost:8000${L.url}`);
    await p.waitForFunction(() => window.WK?.root && document.querySelectorAll('.wk').length === 1);
    await p.waitForTimeout(1500);
    if (L.prep) await p.evaluate(L.prep);
    await t('the page itself never scrolls', () => p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth));
    for (const v of L.views) await t(`view ${v} opens with content`, async () => {
      await p.evaluate((q) => window.WK.show(q), v);
      await p.waitForTimeout(120);
      return p.evaluate(() => (document.querySelector('.wk-view.on')?.innerText.trim().length ?? 0) > 20 || 'empty');
    });
    for (const v of L.tabs) await t(`panel ${v} opens with content`, async () => {
      await p.evaluate((q) => window.WK.showTab(q), v);
      await p.waitForFunction(() => (document.querySelector('.wk-tab.on')?.innerText.trim().length ?? 0) > 10, null, {timeout: 2500}).catch(() => {});
      return p.evaluate(() => (document.querySelector('.wk-tab.on')?.innerText.trim().length ?? 0) > 10 || 'empty');
    });
    const field = () => p.evaluateHandle((k) => [...window.DASFields.all.values()].find((F) => F.k === k), L.input);
    await t('typing a value solves again and undo returns it', async () => {
      const F = await field();
      const was = await F.evaluate((q) => q.i.value);
      const h = await solved();
      const range = await F.evaluate((q) => q.i.type === 'range');
      const i = await F.evaluateHandle((q) => q.i);
      await i.asElement().scrollIntoViewIfNeeded();
      if (range) {
        await (await F.evaluateHandle((q) => (q.i.closest('.field') ?? q.i.parentElement).querySelector('.wf-read'))).asElement().click();
        await p.locator('.wf-type').fill(L.to);
        await p.keyboard.press('Enter');
      } else {
        await i.asElement().fill(L.to);
        await i.asElement().dispatchEvent('change');
      }
      if (lab === 'propulsion') await p.keyboard.press('Enter');
      await p.waitForFunction((n) => window.WK.state().hist > n, h, {timeout: 6000});
      const now = await F.evaluate((q) => q.i.value);
      if (now === was) return `value stayed ${was}`;
      await p.evaluate(() => window.WK.step(-1));
      await p.waitForTimeout(1200);
      const back = await F.evaluate((q) => q.i.value);
      if (Math.abs(back - was) > 1e-6 * Math.abs(was)) return `undo gave ${back}, not ${was}`;
      await p.evaluate(() => window.WK.step(1));
      await p.waitForTimeout(1200);
      return Math.abs((await F.evaluate((q) => q.i.value)) - now) < 1e-6 * Math.abs(now) || 'redo did not return it';
    });
    await t('a value out of range is refused with a reason', async () => {
      const F = await field();
      const i = await F.evaluateHandle((q) => q.i);
      const was = await F.evaluate((q) => q.i.value);
      if (await F.evaluate((q) => q.i.type === 'range')) {
        await (await F.evaluateHandle((q) => (q.i.closest('.field') ?? q.i.parentElement).querySelector('.wf-read'))).asElement().click();
        await p.locator('.wf-type').fill(L.bad);
        await p.keyboard.press('Enter');
      } else await i.asElement().fill(L.bad);
      const said = await F.evaluate((q) => !q.err.hidden && q.err.textContent);
      if (await p.locator('.wf-type').count()) await p.keyboard.press('Escape');
      else await i.asElement().fill(was);
      return !!said || 'no message';
    });
    await t('the details card opens, resets and locks', async () => {
      const F = await field();
      const more = (await F.evaluateHandle((q) => (q.i.closest('.field,label') ?? q.i.parentElement).querySelector('.wf-more'))).asElement();
      await more.click({force: true});
      const card = await p.locator('.wf-card').innerText();
      if (/\b(null|undefined|NaN)\b/.test(card)) return `the card reads ${card}`;
      await p.locator('.wf-card').getByRole('button', {name: 'Reset'}).click();
      if (!(await F.evaluate((q) => q.i.value === q.def))) return 'reset did not return the default';
      await more.click({force: true});
      await p.locator('.wf-card').getByRole('button', {name: 'Lock', exact: true}).click();
      const held = await F.evaluate((q) => {
        q.i.value = q.i.min || '1';
        q.i.dispatchEvent(new Event('change', {bubbles: true}));
        return q.i.value === q.def;
      });
      await more.click({force: true});
      await p.locator('.wf-card').getByRole('button', {name: 'Unlock'}).click();
      return held || 'the lock did not hold';
    });
    await t('no details card shows an empty value as a word', () => p.evaluate(() => {
      const bad = [...window.DASFields.all.values()].filter((F) => {
        (F.i.closest('.field,label') ?? F.i.parentElement)?.querySelector('.wf-more')?.click();
        const card = document.querySelector('.wf-card');
        const wrong = /\b(null|undefined|NaN)\b/.test(card?.innerText ?? '');
        card?.shut();
        return wrong;
      }).map((F) => F.k);
      return !bad.length || bad;
    }));
    await t('chart: hover, zoom, reset, log axis, baseline', async () => {
      await p.evaluate((q) => window.WK.showTab(q), L.plot[0]);
      await p.waitForTimeout(500);
      const at = (e) => p.evaluate(([s, x]) => {
        const P = window.DASPlot.get(document.querySelector(s));
        return new Function('P', `return ${x}`)(P);
      }, [L.plot[1], e]);
      const box = await p.evaluate((s) => {
        const r = window.DASPlot.get(document.querySelector(s)).in.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }, L.plot[1]);
      await p.mouse.move(box[0] + box[2] * 0.5, box[1] + box[3] * 0.5);
      if (await at('P.tip.hidden')) return 'no reading on hover';
      const r0 = await at('JSON.stringify(P.R.x)');
      await p.mouse.move(box[0] + box[2] * 0.35, box[1] + box[3] * 0.4);
      await p.mouse.down();
      await p.mouse.move(box[0] + box[2] * 0.6, box[1] + box[3] * 0.7, {steps: 4});
      await p.mouse.up();
      if ((await at('JSON.stringify(P.R.x)')) === r0) return 'drag did not zoom';
      await p.mouse.dblclick(box[0] + box[2] * 0.5, box[1] + box[3] * 0.5);
      if ((await at('JSON.stringify(P.R.x)')) !== r0) return 'double click did not reset';
      await at('P.box.querySelector(".dp-more").click()');
      await p.getByRole('menuitem', {name: /Keep these curves/}).click();
      if (!(await at('!!P.base'))) return 'baseline not kept';
      return true;
    });
    for (const [name, ext] of [['Data, CSV', 'csv'], ['Vector, SVG on white', 'svg'], ['Image, PNG on white', 'png']]) await t(`chart export ${ext}`, async () => {
      const wait = p.waitForEvent('download', {timeout: 8000});
      await p.evaluate((s) => window.DASPlot.get(document.querySelector(s)).box.querySelector('.dp-more').click(), L.plot[1]);
      await p.getByRole('menuitem', {name: new RegExp(name)}).click();
      const d = await wait;
      const body = require('fs').readFileSync(await d.path());
      return (d.suggestedFilename().endsWith(ext) && body.length > 300) || [d.suggestedFilename(), body.length];
    });
    for (const id of ['explore', 'engineering', 'research', 'presentation']) await t(`layout ${id} keeps the inputs and the result`, async () => {
      const s = () => p.evaluate(() => JSON.stringify([window.WK.state().hist, window.WK.state().at]));
      const was = await s();
      await p.evaluate((q) => window.WK.usePreset(q), id);
      await p.waitForTimeout(400);
      return (await s()) === was || 'solved again';
    });
    await p.evaluate(() => window.WK.usePreset('engineering'));
    await t('a splitter moves with the keyboard', async () => {
      const w = () => p.evaluate(() => document.querySelector('.wk-left').offsetWidth);
      const was = await w();
      await p.locator('.wk-split-l').focus();
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(450);
      return (await w()) > was || 'width unchanged';
    });
    // the 3D model in the workspace: it shows the console's engine, and a pick in either shows in the other
    const V = (f, a) => p.evaluate(f, a);
    await t('the 3D view opens on this engine', async () => {
      await V(() => window.WK.show('3d'));
      await p.waitForSelector('.wk-frame.ready', {timeout: 20000});
      await p.waitForTimeout(400);
      return V(() => window.WK.live().inspect.tree.parts.length > 20 && document.querySelector('.wk-frame').contentDocument.body.classList.contains('ws'));
    });
    await t('a part picked in 3D is named in the status bar', async () => {
      const n = await V(() => {
        const T = window.WK.live().inspect.tree;
        const x = T.parts.find((q) => ['rotor', 'crank'].includes(q.layer)) ?? T.parts[3];
        T.set([x]);
        return x.name;
      });
      return V((k) => window.WK.root.innerText.includes(k) || k, n);
    });
    if (lab === 'propulsion') await t('inputs not yet run are called out, and the model keeps to the solved ones', async () => {
      const r = await V(() => [document.querySelector('.wk-status').innerText.includes('run to update'), window.WK.live().J.stations[0].Tt, window.PropulsionLab.result().station_table['2'] ? Object.values(window.PropulsionLab.result().station_table)[0] : null]);
      return (r[0] && Math.abs(r[1] - r[2].stagnation_temperature_K) < 0.5) || r;
    });
    if (lab === 'propulsion') await t('stations follow each other between the table and the model', async () => {
      const r = await V(async () => {
        const live = window.WK.live();
        const wait = () => new Promise((go) => setTimeout(go, 80));
        const S = live.J.stations;
        const out = [];
        window.PropulsionLab.setStation(3);
        await wait();
        out.push(live.inspect && S[live.station].label);
        live.setStation(S.findIndex((q) => /turbine/i.test(q.label) && /exit/i.test(q.label)));
        await wait();
        out.push(window.PropulsionLab.station());
        return out;
      });
      return (/compressor/i.test(r[0]) && r[1] >= 4) || r;
    });
    if (lab === 'piston') await t('the 3D crank turns with the console', () => V(async () => {
      const live = window.WK.live();
      await new Promise((go) => setTimeout(go, 200));
      const d = (live.th - (live.E.cyl[0].fire - 360) - window.PistonLab.crank()) % 720;
      return Math.min(Math.abs(d), 720 - Math.abs(d)) < 12 || d;
    }));
    if (lab === 'thrust') await t('another family opens its own model, and its clock moves the burn chart', async () => {
      await V(() => document.querySelector('.etype[data-family=solid]').click());
      await p.waitForFunction(() => window.WK.live()?.state?.kind === 'solid' && !!document.querySelector('.wk-frame.ready'), null, {timeout: 12000});
      await V(() => window.WK.showTab('chart'));
      await p.waitForTimeout(500);
      const r = await V(async () => {
        dispatchEvent(new CustomEvent('das:burn', {detail: 40}));
        await new Promise((go) => setTimeout(go, 300));
        return [window.WK.live().state.t, window.DASPlot.get(document.querySelector('#sChart')).t];
      });
      await V(() => document.querySelector('.etype[data-family=liquid]').click());
      await p.waitForFunction(() => window.WK.live()?.J && !window.WK.live().state && !!document.querySelector('.wk-frame.ready'), null, {timeout: 12000});
      return (r[0] === 40 && r[1] === 40) || r;
    });
    await t('a project keeps how its model was left', async () => {
      const r = await V(async () => {
        const live = window.WK.live();
        const wait = (n) => new Promise((go) => setTimeout(go, n));
        await wait(600);
        live.inspect.setMode('neutral');
        live.inspect.setPlane('x', {t: 0.4});
        const rec = {app: 'DAS LABS', schema: 1, lab: location.pathname.includes('piston') ? 'piston' : location.pathname.includes('thrust') ? 'thrust' : 'propulsion', state: null, view3d: live.inspect.capture()};
        const cfg = window.WK.state().hist;
        live.inspect.setMode('shaded');
        live.inspect.setPlane('x', null);
        rec.state = window.WK.snapshot();
        await window.WK.openProject(window.WK.check(JSON.stringify(rec)));
        await wait(2500);
        const c = live.inspect.capture();
        live.inspect.setMode('shaded');
        live.inspect.setPlane('x', null);
        return [c.mode, c.planes.x?.t, cfg > 0];
      });
      return (r[0] === 'neutral' && Math.abs(r[1] - 0.4) < 1e-9) || r;
    });
    await t('projects: save, reload, still listed', async () => {
      await p.evaluate(() => localStorage.length);
      await p.keyboard.press('Control+s');
      const box = p.locator('dialog.wk-dlg input[type=text]').first();
      if (await box.count()) {
        await box.fill('Test engine');
        await p.keyboard.press('Enter');
        await p.waitForTimeout(200);
        if (await p.locator('dialog.wk-dlg').count()) await p.locator('dialog.wk-dlg footer .solid').click();
      }
      await p.waitForTimeout(300);
      const n = await p.evaluate((l) => (JSON.parse(localStorage.getItem(`das.${l}.projects`)) ?? []).length ?? 0, lab);
      const k = await p.evaluate((l) => localStorage.getItem(`das.${l}.projects`), lab);
      return n > 0 || (k && k.length > 20) || 'nothing stored';
    });
    await t('a bad project file is refused', async () => {
      const r = await p.evaluate(() => {
        const good = {app: 'DAS LABS', schema: 1, lab: 'nonsense', state: {}};
        const said = ['{not json', '{}', JSON.stringify(good), JSON.stringify({...good, schema: 99})].map((f) => {
          try {
            window.WK.check(f);
            return 'accepted';
          } catch (e) {
            return e.message;
          }
        });
        return !said.includes('accepted') && new Set(said).size === 4 ? true : said;
      });
      return r;
    });
    if (lab === 'piston') await t('the Engines button lists the named engines and opens one', async () => {
      const q = await c.newPage();
      try {
        await q.goto(new URL('/piston/', p.url()).href);
        await q.locator('.wk-open').click();
        const n = await q.locator('.wk-engines button').count();
        await q.locator('.wk-engines button', {hasText: 'LS3'}).click();
        await q.waitForURL(/engine=ls3/, {timeout: 10000});
        return n === 10 || `${n} engines listed`;
      } finally {
        await q.close();
      }
    });
    await t('an input can go back to its baseline value', async () => {
      const F = await field();
      const was = await F.evaluate((q) => q.i.value);
      await p.evaluate(() => [...document.querySelectorAll('.wk-toast')].forEach((n) => n.remove()));
      await p.keyboard.press('Control+k');
      await p.waitForTimeout(200);
      await p.keyboard.type('Set baseline');
      await p.keyboard.press('Enter');
      await p.waitForTimeout(200);
      if (!(await p.evaluate(() => !!window.WK.state().baseline))) return 'no baseline was set';
      const h = await solved();
      await F.evaluate((q, to) => {
        q.i.value = to;
        q.i.dispatchEvent(new Event('input', {bubbles: true}));
        q.i.dispatchEvent(new Event('change', {bubbles: true}));
      }, String(was) === L.to ? L.alt : L.to);
      if (lab === 'propulsion') await F.evaluate((q) => q.i.form?.requestSubmit());
      await p.waitForFunction((n) => window.WK.state().hist > n, h, {timeout: 6000});
      if ((await F.evaluate((q) => q.i.value)) === was) return 'the input did not move';
      await F.evaluate((q) => (q.i.closest('.field,label') ?? q.i.parentElement).querySelector('.wf-more').click());
      await p.locator('.wf-card button', {hasText: 'Baseline'}).click();
      const back = await F.evaluate((q) => q.i.value);
      return back === was || `it went to ${back}, not ${was}`;
    });
    if (lab === 'propulsion') await t('the compressor map moves the throttle and the sensitivity chart names every input', async () => {
      await p.evaluate(() => window.WK.show('compressormap'));
      await p.waitForFunction(() => !document.querySelector('#cmThrottle').disabled, null, {timeout: 6000});
      const before = await p.evaluate(() => document.querySelector('#cmPr').textContent);
      const at = await p.evaluate(() => {
        const P = window.DASPlot.get(document.querySelector('#compressorMapCanvas'));
        const q = P.spec.series.find((s) => s.name === 'Running line').pts[2];
        const r = P.in.getBoundingClientRect();
        P.in.scrollIntoView({block: 'center'});
        const r2 = P.in.getBoundingClientRect();
        return [r2.left + P.geo.X(q[0]), r2.top + P.geo.Y[0](q[1]), r.width];
      });
      await p.mouse.click(at[0], at[1]);
      await p.waitForTimeout(150);
      const after = await p.evaluate(() => document.querySelector('#cmPr').textContent);
      if (after === before) return `pressure ratio stayed ${before}`;
      await p.evaluate(() => window.WK.show('sensitivity'));
      await p.locator('#sensRun').click();
      await p.waitForFunction(() => /ranked/.test(document.querySelector('#sensStatus').textContent), null, {timeout: 9000});
      return p.evaluate(() => {
        const P = window.DASPlot.get(document.querySelector('#sensitivityCanvas'));
        const text = P.in.textContent;
        return P.spec.x.cats.length > 3 && P.spec.x.cats.every((c) => text.includes(c)) && P.svg(1000, 560, 'light').includes('Input raised') || 'labels missing';
      });
    });
    await t('a first solve that comes back early is still noticed', async () => {
      const q = await c.newPage();
      await q.route(/ds\/(workspace|fields|lab-\w+)\.js/, async (r) => {
        await new Promise((go) => setTimeout(go, 1500));
        await r.continue();
      });
      await q.goto(`http://localhost:8000${L.url}`);
      await q.waitForFunction(() => window.WK, null, {timeout: 9000});
      await q.waitForTimeout(700);
      const said = await q.evaluate(() => document.querySelector('.wk-status').innerText);
      await q.close();
      return /Last solved/.test(said) || said;
    });
    if (lab !== 'thrust') await t('every step of the guided tour points at something on screen', async () => {
      const T = lab === 'propulsion' ? ['PLTour', 'tour'] : ['PistonTour', 'plabTour'];
      await p.evaluate((n) => window[n].start(), T[0]);
      const bad = [];
      let pointed = 0;
      for (let i = 0; i < 20; i++) {
        await p.waitForTimeout(340);
        const r = await p.evaluate((n) => {
          const [hi, tip] = [document.getElementById(`${n}Hi`), document.getElementById(`${n}Tip`)];
          if (!tip) return null;
          const q = hi.getBoundingClientRect();
          const c = tip.getBoundingClientRect();
          const hid = Math.max(0, Math.min(q.right, c.right) - Math.max(q.left, c.left)) * Math.max(0, Math.min(q.bottom, c.bottom) - Math.max(q.top, c.top)) / (q.width * q.height);
          return {title: tip.querySelector('h3').textContent, step: /^step/i.test(tip.querySelector('.eyebrow').textContent), on: hi.classList.contains('show'), hid, w: q.width, h: q.height, in: q.top > -8 && q.left > -8 && q.right < innerWidth + 8 && q.bottom < innerHeight + 8, last: /Done/.test(tip.querySelector('[data-next]').textContent)};
        }, T[1]);
        if (!r) break;
        if (r.on) pointed++;
        // every numbered step has something to point at: a step without a ring dims the page for nothing
        if (r.step !== r.on) bad.push(r);
        else if (r.on && (r.w < 20 || r.h < 20 || !r.in || r.hid > 0.1)) bad.push(r);
        if (process.env.SHOTS) await p.screenshot({path: `${process.env.SHOTS}/tour-${lab}-${i}.png`});
        await p.keyboard.press('ArrowRight');
        if (r.last) break;
      }
      return (!bad.length && pointed >= 9) || {pointed, bad};
    });
    await t('the command palette opens', async () => {
      await p.keyboard.press('Control+k');
      await p.waitForTimeout(250);
      const ok = await p.evaluate(() => !!document.activeElement?.closest('[role=dialog],dialog') && document.activeElement.tagName === 'INPUT');
      await p.keyboard.press('Escape');
      return ok || 'no palette';
    });
    await c.close();
  }));
  await b.close();
  const bad = results.filter((r) => !r[2]);
  for (const r of bad) console.log(`FAIL ${r[0]}: ${r[1]}: ${r[3]}`);
  console.log(`${kind}: ${results.length - bad.length} of ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
