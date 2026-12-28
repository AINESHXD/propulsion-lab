/* Drives the home page in a real browser: its films, the charts that follow them, the motion switch, and the page without motion.
   node tests/e2e/home.cjs [chromium|firefox|webkit]
   Needs the app on localhost:8000 and Playwright (PLAYWRIGHT=path to its folder if it is not installed here).
   Films need a browser with H.264: set CHANNEL=msedge or chrome. Without it the page must still be whole, on its pictures. */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const kind = process.argv[2] || 'chromium';
const results = [];
(async () => {
  const b = await pw[kind].launch(kind === 'chromium' ? {channel: process.env.CHANNEL || undefined} : {});
  const run = async (name, opts, f, prep) => {
    const c = await b.newContext(opts);
    const p = await c.newPage();
    p.on('pageerror', (e) => results.push([name, 'no page errors', false, e.message]));
    p.on('response', (r) => r.status() >= 400 && results.push([name, 'nothing missing', false, r.url()]));
    const t = async (what, g) => {
      try {
        const r = await g();
        results.push([name, what, r === true, r === true ? '' : JSON.stringify(r)]);
      } catch (e) {
        results.push([name, what, false, e.message.split('\n')[0]]);
      }
    };
    await prep?.(p);
    await p.goto('http://localhost:8000/');
    await f(p, t).catch((e) => results.push([name, 'runs', false, e.message.split('\n')[0]]));
    await c.close();
  };
  const films = await (async () => {
    const p = await b.newPage();
    const r = await p.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"') !== '');
    await p.close();
    return r;
  })();
  const fits = async (p) => (([w, h]) => w <= h || [w, h])([await p.evaluate(() => document.documentElement.scrollWidth), p.viewportSize().width]);
  const to = (p, q) => p.evaluate((s) => document.querySelector(s).scrollIntoView({block: 'center', behavior: 'instant'}), q);
  const time = (p, clip) => p.evaluate((c) => document.querySelector(`[data-clip="${c}"] video`)?.currentTime ?? null, clip);
  const x = (p) => p.evaluate(() => parseFloat(document.querySelector('#path').style.getPropertyValue('--x')));

  const common = async (p, t) => {
    await t('nothing is wider than the screen', () => fits(p));
    if (films) {
      for (const [clip, at] of [['hero', 'h1'], ['gas', '[data-clip="gas"]'], ['piston', '[data-clip="piston"]'], ['flow', '[data-clip="flow"]']]) await t(`the ${clip} film plays when it is on screen`, async () => {
        await to(p, at);
        await p.waitForFunction((c) => document.querySelector(`[data-clip="${c}"].live video`)?.currentTime > 0.2, clip, {timeout: 8000});
        return true;
      });
      await t('a film out of sight is stopped', async () => {
        const a = await time(p, 'hero');
        await p.waitForTimeout(400);
        return a === (await time(p, 'hero')) || 'still playing';
      });
    }
    await t('the marker travels along the engine and both readings follow it', async () => {
      await to(p, '#path');
      const read = () => p.evaluate(() => [...document.querySelectorAll('#path output')].map((o) => o.textContent).join());
      const [x0, r0] = [await x(p), await read()];
      await p.waitForTimeout(900);
      const [x1, r1] = [await x(p), await read()];
      return (x1 !== x0 && /^[\d,]+ K,[\d.]+ bar$/.test(r1) && (r1 !== r0 || x1 < 21)) || [x0, x1, r0, r1];
    });
    await t('the slider reads the engine at any place, and the marker stands over the thumb', async () => {
      const s = p.locator('.scrub');
      await s.focus();
      await p.keyboard.press('End');
      const end = await s.getAttribute('aria-valuetext');
      await p.keyboard.press('Home');
      const home = await s.getAttribute('aria-valuetext');
      for (let i = 0; i < 5; i++) await p.keyboard.press('PageUp');
      const gap = await p.evaluate(() => {
        const r = document.querySelector('.scrub').getBoundingClientRect();
        const v = document.querySelector('.scrub').value / 1000;
        return Math.abs(r.left + 8 + (r.width - 16) * v - document.querySelector('.cursor').getBoundingClientRect().left);
      });
      await s.evaluate((e) => e.blur());
      return (end === 'Core nozzle exit, 911 K, 1.22 bar' && home === 'Inlet, 250 K, 0.39 bar' && gap < 2) || [end, home, gap];
    });
    await t('the specific impulse climbs to its vacuum value', async () => {
      await to(p, '#climb');
      await p.waitForFunction(() => document.querySelector('#isp').textContent === '309 s at 40 km', null, {timeout: 8000});
      return true;
    });
    await t('the jet errors move to the better gas model, and back when asked', async () => {
      await to(p, '#jets');
      const on = () => p.evaluate(() => document.querySelector('.pick [aria-pressed="true"]').textContent);
      const spread = () => p.evaluate(() => [...document.querySelectorAll('#jets i')].map((d) => d.style.transform).join());
      await p.waitForFunction(() => document.querySelector('.pick [aria-pressed="true"]').textContent === 'Variable', null, {timeout: 5000});
      const a = await spread();
      await p.locator('.pick button', {hasText: 'Constant'}).click();
      return ((await on()) === 'Constant' && (await spread()) !== a && (await p.locator('#jets i').count()) === 26) || (await on());
    });
    await t('one button stops everything that moves', async () => {
      await p.evaluate(() => scrollTo({top: 0, behavior: 'instant'}));
      await p.locator('.motion').click();
      await to(p, '#path');
      await p.waitForTimeout(300);
      const a = [await x(p), await time(p, 'gas')];
      await p.waitForTimeout(600);
      const z = [await x(p), await time(p, 'gas')];
      return (a.join() === z.join() && (await p.locator('.motion').textContent()) === 'Play motion') || [a, z];
    });
  };
  await Promise.all([
    run('desktop', {viewport: {width: 1440, height: 900}}, async (p, t) => {
      await common(p, t);
      await t('pointing at the engine reads that place', async () => {
        const r = await p.locator('[data-clip="gas"]').boundingBox();
        await p.mouse.move(r.x + r.width * 0.6086, r.y + r.height / 2);
        const v = await p.evaluate(() => [document.querySelector('.cursor b').textContent, document.querySelector('#path output').textContent]);
        return (v[0] === 'Turbine inlet' && /^1,5[23]\d K$/.test(v[1])) || v;
      });
      await t('a dot says which engine it is and how far off', async () => {
        await to(p, '#rockets');
        await p.waitForTimeout(200);
        const r = await p.evaluate(() => {
          const d = document.querySelector('#rockets i');
          const q = d.getBoundingClientRect();
          return [q.left, q.top + q.height / 2 + parseFloat(d.style.getPropertyValue('--y'))];
        });
        await p.mouse.move(...r);
        const v = await p.locator('#rockets em').textContent();
        return /^.+, [+\u2212]?\d+\.\d%$/.test(v) || v;
      });
      await t('a film can be fetched in parts, which Safari insists on, and is kept once fetched', async () => {
        const r = await p.request.get('http://localhost:8000/lab/home/piston.mp4?v=6', {headers: {Range: 'bytes=0-99'}});
        return (r.status() === 206 && (await r.body()).length === 100 && /immutable/.test(r.headers()['cache-control'])) || [r.status(), r.headers()];
      });
      await t('every link on the page answers', async () => {
        const bad = [];
        for (const u of await p.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/"]')].map((a) => a.href))])) {
          const s = (await p.request.get(u)).status();
          if (s >= 400) bad.push([u, s]);
        }
        return bad.length === 0 || bad;
      });
    }),
    run('phone', {viewport: {width: 390, height: 844}, ...(kind === 'firefox' ? {} : {isMobile: true}), hasTouch: true}, async (p, t) => {
      await common(p, t);
      if (films) await t('it gets the upright film, not the wide one', () => p.evaluate(() => document.querySelector('[data-clip="hero"] video').src.includes('hero-tall')));
    }),
    run('changing shape', {viewport: {width: 420, height: 800}}, async (p, t) => {
      for (const [w, h, want] of films ? [[420, 800, 'tall'], [1300, 720, 'wide'], [1024, 1366, 'tall'], [1300, 720, 'wide']] : []) await t(`at ${w} by ${h} the ${want} film plays, and only that one`, async () => {
        await p.setViewportSize({width: w, height: h});
        await p.waitForFunction((k) => { const v = document.querySelectorAll('[data-clip="hero"].live video'); return v.length === 1 && v[0].src.includes(`hero-${k}`) && v[0].currentTime > 0.1; }, want, {timeout: 8000});
        return p.evaluate((k) => document.querySelector('[data-clip="hero"] img').currentSrc.includes(`hero-${k}`), want);
      });
    }),
    run('reduced motion', {viewport: {width: 1280, height: 720}, reducedMotion: 'reduce'}, async (p, t) => {
      await t('nothing plays until it is asked to', async () => {
        await p.waitForTimeout(1200);
        return p.evaluate(() => !document.querySelector('video') && document.querySelector('.motion').textContent === 'Play motion');
      });
      await t('the charts rest on something worth reading', () => p.evaluate(() => document.querySelector('.cursor b').textContent === 'Turbine inlet' && document.querySelector('#isp').textContent === '309 s at 40 km'));
      if (films) await t('and the button starts it', async () => {
        await p.locator('.motion').click();
        await p.waitForFunction(() => document.querySelector('.clip.live video')?.currentTime > 0.1, null, {timeout: 8000});
        return true;
      });
    }),
    run('films blocked', {viewport: {width: 1280, height: 720}}, async (p, t) => {
      await t('the pictures stay and the charts still run', async () => {
        await p.waitForTimeout(1200);
        await to(p, '#path');
        const a = await x(p);
        await p.waitForTimeout(500);
        return (a !== (await x(p)) && (await p.evaluate(() => !document.querySelector('.clip.live') && document.querySelector('[data-clip="gas"] img').naturalWidth === 1920))) || a;
      });
    }, (p) => p.route('**/*.mp4*', (r) => r.abort())),
    run('no scripts', {viewport: {width: 1280, height: 720}, javaScriptEnabled: false}, async (p, t) => {
      await t('the words, pictures and links are all there', async () => (await p.locator('h1').isVisible()) && (await p.locator('.labs a').count()) === 3 && (await p.locator('.motion').isHidden()) && (await p.locator('.pick').isHidden()));
    }),
  ]);
  await b.close();
  const bad = results.filter((r) => !r[2]);
  for (const r of bad) console.log(`FAILED  ${r[0]}: ${r[1]}  ${r[3]}`);
  console.log(`${process.env.CHANNEL || kind}${films ? '' : ' (no H.264: pictures only)'}: ${results.length - bad.length} of ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
