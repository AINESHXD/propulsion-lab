// Films the home page's clips and their posters into app/static/home, and where the solved stations fall across the gas
// clip into film.json. Needs a graphics card and Microsoft Edge or Chrome, whose H.264 encoder it uses:
//   python teardown/build_home.py; node teardown/home-3d/film.cjs [clip ...] [--stills dir t,t,...]
const fs = require('fs');
const os = require('os');
const path = require('path');
const kit = process.env.TEARDOWN_DIR || path.join(os.homedir(), '.claude', 'skills', 'teardown');
const {chromium} = require(path.join(kit, 'node_modules', 'playwright'));
const out = path.join(__dirname, '..', '..', 'app', 'static', 'home');
const args = process.argv.slice(2);
const cut = args.indexOf('--stills');
const [dir, times] = cut < 0 ? [] : [args[cut + 1], args[cut + 2].split(',').map(Number)];
const names = cut < 0 ? args : args.slice(0, cut);
(async () => {
  const {pathToFileURL} = require('url');
  const {DEPS, fromDeps} = await import(pathToFileURL(path.join(kit, 'paths.mjs')));
  const js = (await fromDeps('esbuild').build({entryPoints: [path.join(__dirname, 'film.js')], bundle: true, write: false, format: 'iife', target: 'es2022', nodePaths: [DEPS], logLevel: 'warning'})).outputFiles[0].text;
  const b = await chromium.launch({channel: process.env.CHANNEL || 'msedge', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu']});
  const p = await b.newPage();
  p.setDefaultTimeout(0);
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  // a secure address, which the browser's video encoder asks for; nothing leaves the machine
  await p.route('https://film.test/', (r) => r.fulfill({contentType: 'text/html', body: '<!doctype html><title>film</title>'}));
  await p.goto('https://film.test/');
  await p.addScriptTag({content: js});
  const clips = await p.evaluate(() => window.FILM.clips);
  const save = (file, data) => {
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`${path.basename(file)}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  };
  for (const n of names.length ? names : [...clips, 'flow']) {
    if (n === 'flow') {
      await p.evaluate(() => {
        window.HELD = [];
        window.requestAnimationFrame = (f) => window.HELD.push(f);
      });
      await p.addScriptTag({path: path.join(out, '..', 'thrust', 'cfd.js')});
      const r = await p.evaluate(() => window.FILM.flow(32));
      save(path.join(out, 'flow.webp'), r.poster);
      save(path.join(out, 'flow.mp4'), r.video);
      console.log('  ', JSON.stringify(r.note));
      continue;
    }
    if (dir) {
      for (const t of times) save(path.join(dir, `${n}-${t}.webp`), await p.evaluate(([k, s]) => window.FILM.still(k, s), [n, t]));
      continue;
    }
    const t0 = Date.now();
    save(path.join(out, `${n}.webp`), await p.evaluate((k) => window.FILM.still(k, 0, 0.82), n));
    save(path.join(out, `${n}.mp4`), await p.evaluate((k) => window.FILM.shoot(k), n));
    console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    if (n === 'gas') fs.writeFileSync(path.join(__dirname, 'film.json'), JSON.stringify(await p.evaluate(() => window.FILM.stations())) + '\n');
  }
  await b.close();
})();
