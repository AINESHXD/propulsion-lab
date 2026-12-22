/* Drives the home page in a real browser: the engine's shot, its controls, the laboratories, and the page without 3D.
   node tests/e2e/home.cjs [chromium|firefox|webkit]
   Needs the app on localhost:8000 and Playwright (PLAYWRIGHT=path to its folder if it is not installed here). */
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const kind = process.argv[2] || 'chromium';
const results = [];
(async () => {
  const b = await pw[kind].launch(kind === 'chromium' ? {channel: process.env.CHANNEL || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']} : {});
  const run = async (name, opts, f) => {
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
    await p.goto('http://localhost:8000/');
    await f(p, t).catch((e) => results.push([name, 'runs', false, e.message.split('\n')[0]]));
    await c.close();
  };
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const shot = async (p, t) => {
    await p.waitForSelector('.story.ready', {timeout: 25000});
    const on = () => p.evaluate(() => [document.querySelector('.ch.on')?.dataset.ch ?? '0', document.querySelector('.chap [aria-current]')?.textContent, Math.round(document.querySelector('#apart').value)]);
    await t('nothing is wider than the screen', () => fits(p));
    await t('"Open this one up" goes inside the engine', async () => {
      await p.locator('.open').click();
      await p.waitForFunction(() => document.querySelector('.ch.on')?.dataset.ch === '2', null, {timeout: 5000});
      return true;
    });
    await t('the labels show the solved states, each on screen and none over another', async () => {
      await p.waitForTimeout(700);
      return p.evaluate(() => {
        const r = [...document.querySelectorAll('.marks li.on')].map((m) => m.getBoundingClientRect());
        const off = r.filter((q) => q.left < 0 || q.right > innerWidth || q.top < 0);
        const hit = r.some((a, i) => r.some((c, j) => j > i && a.left < c.right && c.left < a.right && a.top < c.top + 32 && c.top < a.top + 32));
        return (r.length === 4 && !off.length && !hit) || [r.length, off.length, hit];
      });
    });
    for (const [label, ch] of [['Whole', '1'], ['Hot section', '3'], ['Apart', '4'], ['Front', '0']]) await t(`the ${label} button goes there`, async () => {
      if (ch === '0') await p.evaluate(() => scrollTo(0, HOME.to(1)));
      await p.waitForTimeout(300);
      await p.locator('.chap button', {hasText: label}).click();
      await p.waitForTimeout(1700);
      const r = await on();
      return r[0] === ch || r;
    });
    await t('the slider takes the engine apart and puts it back', async () => {
      await p.evaluate(() => scrollTo(0, HOME.to(4)));
      await p.waitForTimeout(700);
      const s = p.locator('#apart');
      await s.focus();
      const y0 = await p.evaluate(() => scrollY);
      for (let i = 0; i < 5; i++) await p.keyboard.press('PageDown');
      await p.waitForTimeout(600);
      const [y1, v] = await p.evaluate(() => [scrollY, Number(document.querySelector('#apart').value)]);
      return (y1 < y0 && Math.abs(v - 50) <= 2) || [y0, y1, v];
    });
    await t('the last chapter leads on to the laboratories', async () => {
      await p.locator('.chap a').click();
      await p.waitForTimeout(900);
      return p.evaluate(() => Math.abs(document.querySelector('#labs').getBoundingClientRect().top) < 4);
    });
  };
  await Promise.all([
    run('desktop', {viewport: {width: 1440, height: 900}}, async (p, t) => {
      await shot(p, t);
      await t('each laboratory shows its engine at the top, and the shot stays with the jet', async () => {
        await p.evaluate(() => scrollTo(0, 0));
        await p.evaluate(() => HOME.ready);
        await p.waitForTimeout(500);
        await p.locator('.labs a').nth(1).hover();
        await p.waitForTimeout(1200);
        const a = await p.evaluate(() => document.querySelector('.labs .on').dataset.show);
        await p.mouse.move(700, 300);
        await p.mouse.wheel(0, 700);
        await p.waitForTimeout(1300);
        const z = await p.evaluate(() => document.querySelector('.labs .on').dataset.show);
        return (a === 'piston' && z === 'jet') || [a, z];
      });
      await t('nothing is drawn while the page is still', async () => p.evaluate(async () => {
        const raf = window.requestAnimationFrame;
        await new Promise((r) => setTimeout(r, 900));
        let n = 0;
        window.requestAnimationFrame = (f) => (n++, raf(f));
        await new Promise((r) => setTimeout(r, 600));
        window.requestAnimationFrame = raf;
        return n === 0 || n;
      }));
      await t('losing the graphics context leaves the pictures', async () => {
        await p.evaluate(() => document.querySelector('#stage').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
        await p.waitForTimeout(400);
        return p.evaluate(() => !document.documentElement.classList.contains('gl') && [...document.querySelectorAll('.ch')].every((c) => getComputedStyle(c).visibility === 'visible'));
      });
    }),
    run('phone', {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: kind !== 'firefox'}, shot),
    run('reduced motion', {viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'}, async (p, t) => {
      await p.waitForTimeout(800);
      await t('no 3D is started', () => p.evaluate(() => !window.HOME && !document.documentElement.classList.contains('gl')));
      await t('every chapter, label and laboratory is there to read', () => p.evaluate(() => {
        const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
        return [...document.querySelectorAll('.ch .copy, .marks li, .copy .go, .proof tbody tr')].every(seen) || 'something is hidden';
      }));
      await t('controls that need the model are not offered', () => p.evaluate(() => !document.querySelector('.chap').getClientRects().length && !document.querySelector('.apart').getClientRects().length));
      await t('nothing is wider than the screen', () => fits(p));
    }),
    run('no JavaScript', {viewport: {width: 1366, height: 768}, javaScriptEnabled: false}, async (p, t) => {
      await t('the laboratories can be opened', async () => (await p.locator('a[href="/lab/"]').count()) >= 2 && (await p.locator('a[href="/thrust/"]').count()) >= 2);
      await t('the results table is in the page', async () => (await p.locator('.proof tbody tr').count()) === 3);
    }),
  ]);
  await b.close();
  const bad = results.filter((r) => !r[2]);
  for (const r of bad) console.log('FAIL', ...r);
  console.log(`${kind}: ${results.length - bad.length} of ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
