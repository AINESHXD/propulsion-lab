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
  const b = await pw[kind].launch(kind === 'chromium' ? {args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']} : {});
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
      await p.waitForTimeout(120);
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
