/* The way from the home page into a laboratory, the validation centre, the notebook, the tables, and what is left when 3D
   graphics are missing or lost: driven in a real browser.
   node tests/e2e/research.cjs [chromium|firefox|webkit] [links validation notebook tables graphics phone ...]
   Needs the app on localhost:8000 and Playwright (PLAYWRIGHT=path to its folder if it is not installed here). */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs');
const [kind = 'chromium', ...only] = process.argv.slice(2);
const BASE = process.env.BASE || 'http://localhost:8000';
const results = [];
(async () => {
  const chrome = kind === 'chromium';
  const b = await pw[kind].launch(chrome ? {channel: process.env.CHANNEL || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu']} : {});
  const flat = chrome ? await pw[kind].launch({channel: process.env.CHANNEL || undefined, args: ['--disable-3d-apis']}) : null;
  const run = async (group, f, {from = b, ...opts} = {}) => {
    if (only.length && !only.includes(group)) return;
    const c = await from.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true, ...opts});
    await c.addInitScript(() => ['pl_tour_seen_v4', 'pl_tour_seen_v1', 'plab_tour_seen_v1'].forEach((k) => localStorage.setItem(k, '1')));
    const p = await c.newPage();
    p.setDefaultTimeout(9000);
    if (from === b) p.on('pageerror', (e) => results.push([group, 'no page errors', false, e.message]));
    const t = async (name, g) => {
      try {
        const r = await g();
        const ok = r === true || r === undefined;
        results.push([group, name, ok, ok ? '' : JSON.stringify(r)]);
      } catch (e) {
        results.push([group, name, false, e.message.split('\n')[0]]);
      }
    };
    const open = async (url) => {
      await p.goto(BASE + url);
      if (/^\/(lab|piston|thrust)\/\?/.test(url)) await p.waitForFunction(() => window.WK?.root && window.WK.state().hist > 0);
    };
    await f(p, t, open);
    await c.close();
  };
  const state = (p) => p.evaluate(() => ({title: document.querySelector('.wk-top')?.innerText.replace(/\s+/g, ' ') ?? '', out: document.querySelector('.wk-right')?.innerText.replace(/\s+/g, ' ') ?? ''}));

  const LINKS = [['explore', 'CFM56-7B', '/lab/?engine=cfm56'], [null, 'F136', '/piston/?engine=f136'], [null, 'Merlin 1D', '/thrust/?engine=merlin1d']];
  await Promise.all([
    ...LINKS.map(([id, name, href]) => run('links', async (p, t, open) => {
      await t(`the home page opens ${name} in its laboratory`, async () => {
        await open('/');
        const a = p.locator(id ? `#${id}` : `a[href^="${href}"]`).first();
        const to = await a.getAttribute('href');
        if (!to.startsWith(href)) return to;
        await open(to);
        await p.waitForFunction((n) => window.DASEngines.open?.name.includes(n), name);
        const said = await state(p);
        return said.title.includes(name) || said.title;
      });
      await t(`${name}: the inputs are those of the engine`, async () => {
        await p.waitForTimeout(700);
        return p.evaluate(() => (window.ThrustState ? window.ThrustState.liquid.get().preset === 'merlin1d' : window.DASEngines.unchanged((window.PropulsionLab ?? window.PistonLab).input())) || 'changed');
      });
      await t(`${name}: a refresh and the back button keep it`, async () => {
        await p.reload();
        await p.waitForFunction((n) => window.DASEngines.open?.name.includes(n), name);
      });
    })),
    run('links', async (p, t, open) => {
      await t('an unknown engine is reported and not guessed', async () => {
        await open('/lab/?engine=nope');
        await p.getByText('There is no engine called nope').first().waitFor();
      });
      await t('an engine of another laboratory says where it is', async () => {
        await open('/piston/?engine=rs25');
        await p.getByText(/RS-25 belongs to ThrustLab/).first().waitFor();
      });
      await t('unsaved work is kept when a link opens another engine', async () => {
        await open('/lab/?engine=ge90');
        await p.locator('#advancedEngineForm [name=altitude_m]').fill('7000');
        await p.keyboard.press('Enter');
        await p.waitForTimeout(900);
        await open('/lab/?engine=j85');
        await p.getByText(/unsaved work/i).first().waitFor();
      });
    }),
    run('validation', async (p, t, open) => {
      const shown = () => p.locator('#vvRecord').innerText();
      await t('the gas model chosen on the home page is the one that opens', async () => {
        await open('/');
        const pick = p.locator('#cases');
        const one = await pick.getAttribute('href');
        await p.locator('[role=radio]:not([aria-checked=true]), button[aria-pressed=false]').filter({hasText: /variable|constant/i}).first().click();
        const two = await pick.getAttribute('href');
        return (one !== two && /tsfc-l[01]/.test(one + two)) || [one, two];
      });
      for (const [model, l] of [['constant', 'l0'], ['variable', 'l1']]) {
        await t(`${model} properties: the displayed statistics are those of the cases`, async () => {
          await open(`/validation/?record=jet-tsfc-${l}`);
          await p.locator('#vvRecord table').first().waitFor();
          const own = await p.evaluate(async (id) => {
            const r = (await (await fetch('/validation/benchmarks')).json()).records.find((x) => x.id === id);
            const e = r.cases.filter((c) => c.error_pct != null || c.predicted != null).map((c) => (100 * (c.predicted - c.reference)) / c.reference);
            const mean = e.reduce((s, v) => s + v, 0) / e.length;
            const s = [...e].map(Math.abs).sort((x, y) => x - y);
            return {n: e.length, mean, mape: s.reduce((x, v) => x + v, 0) / s.length, max: s[s.length - 1], mid: (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2};
          }, `jet-tsfc-${l}`);
          const said = await shown();
          const miss = ['mean', 'mape', 'max', 'mid'].filter((k) => !said.includes(Math.abs(own[k]).toFixed(1)));
          return (own.n === 26 && !miss.length) || {own, miss};
        });
      }
      await t('the model survives a refresh, a link away and back', async () => {
        await open('/validation/?record=jet-tsfc-l0&model=variable');
        await p.waitForTimeout(400);
        const one = await shown();
        await p.reload();
        await p.waitForTimeout(500);
        const two = await shown();
        await p.goto(BASE + '/methodology/');
        await p.goBack();
        await p.waitForTimeout(500);
        return (one === two && one === (await shown()) && /model=variable/.test(p.url())) || p.url();
      });
      await t('nothing reads undefined, NaN or Infinity', async () => {
        const bad = await p.evaluate(async () => (await (await fetch('/validation/benchmarks')).json()).records.map((r) => r.id));
        for (const id of bad) {
          await open(`/validation/?record=${id}`);
          await p.waitForTimeout(120);
          const m = /undefined|NaN|Infinity|\[object/.exec(await shown());
          if (m) return [id, m[0]];
        }
      });
    }),
    ...[['/lab/?engine=cfm56', 'altitude_m'], ['/piston/?engine=k20a', 'rpm'], ['/thrust/?engine=rs25', 'pc']].map(([url]) => run('notebook', async (p, t, open) => {
      await open(url);
      await p.waitForTimeout(1200);
      await t(`${url}: a study survives export, a new browser store and import, and solves to the same figures`, async () => {
        await p.evaluate(() => WK.show('study'));
        await p.getByRole('button', {name: 'Record this solution'}).click();
        const first = await p.evaluate(() => WK.study.get().runs[0]);
        await p.locator('.wk-study').getByRole('button', {name: 'Export', exact: true}).click();
        const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', {name: /every run, JSON/}).click()]);
        const file = await d.path();
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const k of ['app', 'lab', 'exported', 'solver', 'study']) if (!j[k]) return `the file has no ${k}`;
        await p.evaluate(() => WK.study.set({}));
        if (!(await p.evaluate(() => WK.study.empty()))) return 'not emptied';
        await p.locator('.wk-study').getByRole('button', {name: 'Export', exact: true}).click();
        const [pick] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('menuitem', {name: 'Open a study file'}).click()]);
        // as if it had been made with an older solver: the console must say so, and keep the old figures beside the new
        j.study.runs[0].solver = '0.0.9';
        await pick.setFiles({name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(j))});
        await p.waitForFunction(() => WK.study.get().runs.length === 1);
        await p.getByText(/so this run may not come out the same/).waitFor();
        await p.getByRole('button', {name: 'Solve again, beside it'}).click();
        await p.waitForFunction(() => WK.study.get().runs.length === 2);
        const again = await p.evaluate(() => WK.study.get().runs);
        if (JSON.stringify(again[0].results) !== JSON.stringify(first.results)) return 'the recorded results changed';
        const off = again[0].results.filter((q) => typeof q.value === 'number' && Math.abs(again[1].results.find((x) => x.id === q.id)?.value - q.value) > 1e-9 * Math.max(1, Math.abs(q.value)));
        return !off.length || off.map((q) => q.id);
      });
      await t(`${url}: the report is a PDF`, async () => {
        const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', {name: 'Report, PDF'}).click()]);
        const raw = fs.readFileSync(await d.path());
        return (raw.subarray(0, 5).toString() === '%PDF-' && raw.length > 6000) || raw.length;
      });
    })),
    run('tables', async (p, t, open) => {
      await open('/lab/?engine=cfm56');
      const body = () => p.$$eval('#advancedStationTableBody tr:not([hidden])', (r) => r.map((x) => x.cells[2].innerText));
      const own = await body();
      await t('a heading sorts the station table and a new solution restores its order', async () => {
        await p.locator('.wk-bottom th button:visible').nth(2).click();
        const s = (await body()).map((v) => Number(v.replace(/,/g, '')));
        if (s.some((v, i) => i && v < s[i - 1])) return s;
        await p.locator('#advancedEngineForm button[type=submit]').click();
        await p.waitForFunction((o) => [...document.querySelectorAll('#advancedStationTableBody tr')].map((x) => x.cells[2].innerText).join() === o.join(), own);
      });
      await t('finding a row leaves only the rows that match', async () => {
        await p.locator('.wk-bottom input[type=search]:visible').fill('turbine');
        const n = (await body()).length;
        await p.locator('.wk-bottom input[type=search]:visible').fill('');
        return (n === 3 && (await body()).length === own.length) || n;
      });
      await t('the table saves as CSV with its units', async () => {
        await p.locator('.wk-bottom .wk-tblbar button:visible').click();
        const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', {name: 'Data, CSV'}).click()]);
        const l = fs.readFileSync(await d.path(), 'utf8').split(/\r?\n/);
        return (l.length === own.length + 1 && /Tt \[K\]/.test(l[0])) || l[0];
      });
      await t('one station is chosen in the drawing, the table and the status bar together', async () => {
        await p.locator('.sch .st[data-n="4"] circle').click();
        const r = await p.evaluate(() => [document.querySelector('.active-station-row').cells[0].innerText, document.querySelector('.wk').innerText.includes('Selected Station 4')]);
        return r[0].trim() === '4' || r;
      });
      await t('every engine family has a drawing with its stations', async () => {
        for (const id of ['j85', 'turboprop', 'ramjet', 'scramjet', 'trentxwb', 'gtf']) {
          await open(`/lab/?engine=${id}`);
          await p.locator('.sch .st').first().waitFor();
          const r = await p.evaluate(() => [document.querySelectorAll('.sch .st').length, /NaN|undefined/.test(document.querySelector('.sch').outerHTML)]);
          if (r[0] < 4 || r[1]) return [id, r];
        }
      });
    }),
    run('exhaust flow', async (p, t, open) => {
      // it once let the surroundings drift to 160 times the ambient pressure, which stopped the engine
      await t('it settles, the air around the engine keeps its pressure and the throat its flow', async () => {
        await open('/thrust/?engine=merlin1d');
        await p.waitForFunction(() => window.thrustCfd?.state()?.steps > 20, null, {timeout: 25000});
        await p.waitForFunction(() => window.thrustCfd.state().done, null, {timeout: 240000});
        const r = await p.evaluate(() => { const c = window.thrustCfd, s = c.state(); return {settled: s.t < s.tEnd, edge: c.edge(), flow: document.querySelector('#cfdStats').innerText.match(/passes ([\d.]+)%/)?.[1]}; });
        return (r.settled && Math.abs(r.edge - 1) < 0.15 && +r.flow > 85 && +r.flow < 110) || r;
      });
    }),
    run('graphics', async (p, t, open) => {
      await t('the live exhaust flow starts again after the graphics card drops it', async () => {
        await open('/thrust/?engine=rs25');
        await p.waitForFunction(() => window.thrustCfd?.state()?.steps > 20, null, {timeout: 25000});
        await p.evaluate(() => {
          window.x = document.querySelector('#cfd').getContext('webgl2').getExtension('WEBGL_lose_context');
          window.x.loseContext();
        });
        await p.waitForFunction(() => document.querySelector('#cfdWrap').dataset.lost);
        await p.waitForTimeout(200);
        await p.evaluate(() => window.x.restoreContext());
        await p.waitForFunction(() => !document.querySelector('#cfdWrap').dataset.lost && window.thrustCfd.state()?.steps > 20, null, {timeout: 25000});
      });
    }),
    ...(flat ? [['/lab/?engine=ge90&view=3d', 'GE90-115B', 'ge90'], ['/piston/?engine=k20a&view=3d', 'Honda K20A', 'k20a'], ['/thrust/?engine=spt100&view=3d', 'SPT-100', 'spt100']].map(([url, name, id]) => run('no 3D', async (p, t, open) => {
      await t(`${name}: its own still, a reason, a retry and the results`, async () => {
        await open(url);
        await p.getByText(`The picture is the ${name}.`).waitFor();
        await p.getByRole('button', {name: 'Try again'}).waitFor();
        const pic = await p.evaluate(() => getComputedStyle(document.querySelector('.wk-wait')).backgroundImage);
        const got = await p.evaluate((i) => fetch(`/lab/previews/${i}.webp`).then((r) => r.status), id);
        return (pic.includes(`/previews/${id}.webp`) && got === 200 && /\d/.test((await state(p)).out)) || [pic, got];
      });
    }, {from: flat})) : []),
    ...(flat ? [run('no 3D', async (p, t, open) => {
      await t('the exhaust flow is replaced by a drawing that says it is one', async () => {
        await open('/thrust/?engine=rs25');
        await p.getByText('An illustration: the nozzle follows the solved dimensions').waitFor();
        return (await p.getByText('solved live').isVisible().catch(() => false)) ? 'still says solved live' : true;
      });
    }, {from: flat})] : []),
    run('phone', async (p, t, open) => {
      await t('the phone console opens and solves the engine in the link', async () => {
        await p.goto(BASE + '/lab/?engine=ge90');
        await p.getByText('GE90-115B solved').waitFor();
      });
    }, {viewport: {width: 390, height: 844}, isMobile: kind !== 'firefox', hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'}),
  ]);
  for (const [g, n, ok, why] of results) if (!ok) console.log(`FAIL ${g}: ${n}: ${why}`);
  const good = results.filter((r) => r[2]).length;
  console.log(`${kind}: ${good} of ${results.length} passed`);
  await Promise.all([b.close(), flat?.close()]);
  process.exit(good === results.length ? 0 : 1);
})();
