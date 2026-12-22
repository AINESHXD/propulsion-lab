// The home page's fallback pictures, taken from the page's own models (the site must be running):
//   node teardown/home-3d/stills.cjs [http://localhost:8000]
const fs = require('fs');
const os = require('os');
const path = require('path');
const kit = process.env.TEARDOWN_DIR || path.join(os.homedir(), '.claude', 'skills', 'teardown');
const {chromium} = require(path.join(kit, 'node_modules', 'playwright'));
const out = path.join(__dirname, '..', '..', 'app', 'static', 'home');
(async () => {
  const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
  for (const [kind, width, height] of [['wide', 1600, 900], ['tall', 720, 1280]]) {
    const p = await b.newPage({viewport: {width, height}});
    p.on('pageerror', (e) => console.log('PAGEERR', e.message));
    await p.goto((process.argv[2] || 'http://localhost:8000') + '/');
    await p.waitForFunction(() => window.HOME, null, {timeout: 30000});
    await p.evaluate(() => window.HOME.ready);
    for (const id of ['jet', 'piston', 'rocket']) {
      for (const entry of [false, true]) {
        const url = await p.evaluate(([k, e]) => window.HOME.still(k, k === 'jet' ? 1 : 0, e), [id, entry]);
        const buf = Buffer.from(url.split(',')[1], 'base64');
        const name = `${id}-${entry ? 'entry-' : ''}${kind}.webp`;
        fs.writeFileSync(path.join(out, name), buf);
        console.log(`${name}  ${(buf.length / 1024).toFixed(0)} KB`);
      }
    }
    for (const s of [1, 2, 3, 4]) {
      const url = await p.evaluate((q) => window.HOME.still('story', q, false, undefined, q === 3 ? 0.62 : 0.86), s);
      const buf = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(path.join(out, `story-${s}-${kind}.webp`), buf);
      console.log(`story-${s}-${kind}.webp  ${(buf.length / 1024).toFixed(0)} KB`);
    }
    await p.close();
  }
  await b.close();
})();
