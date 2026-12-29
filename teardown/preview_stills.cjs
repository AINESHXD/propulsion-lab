/* One still of every engine in the 3D viewers, for the places that cannot draw it: app/static/previews/<id>.png, which
   teardown/preview_stills.py turns into webp. Needs the site running and a real GPU.

       PLAYWRIGHT=<path to playwright> node teardown/preview_stills.cjs [id ...] */
const fs = require('fs');
const path = require('path');
const {chromium} = require(process.env.PLAYWRIGHT || 'playwright');
const out = path.join(__dirname, '..', 'app', 'static', 'previews');
const E = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app', 'static', 'ds', 'engines.json')));
const page = (lab, e) => (lab === 'propulsion' ? '/jet/3d/' : lab === 'piston' ? '/piston/3d/' : e.family === 'liquid' ? '/thrust/3d/' : '/thrust/3d/motors/');
const want = process.argv.slice(2);
const jobs = Object.entries(E).flatMap(([lab, all]) => Object.entries(all).map(([id, e]) => [id, `${page(lab, e)}?embed=ws#${/solid|hybrid|electric/.test(e.family) ? `m=${e.family}:` : 'g='}${id}`])).filter(([id]) => !want.length || want.includes(id));
(async () => {
  fs.mkdirSync(out, {recursive: true});
  const b = await chromium.launch({channel: process.env.CHANNEL || 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist']});
  const work = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const p = await b.newPage({viewport: {width: 960, height: 600}});
      await p.goto((process.env.BASE || 'http://localhost:8000') + j[1]);
      await p.waitForTimeout(6500);
      await p.addStyleTag({content: 'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}'});
      await p.screenshot({path: path.join(out, `${j[0]}.png`)});
      await p.close();
      console.log(j[0]);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  await b.close();
})();
