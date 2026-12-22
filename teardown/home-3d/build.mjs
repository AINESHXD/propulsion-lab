// node build.mjs <teardown skill dir> <out dir>: the home page's script, split so each engine loads on its own
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const [skill, out] = process.argv.slice(2);
const {DEPS, fromDeps} = await import(pathToFileURL(path.join(skill, 'paths.mjs')));
const here = path.dirname(fileURLToPath(import.meta.url));
await fromDeps('esbuild').build({
  entryPoints: {home: path.join(here, 'main.js')},
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'none',
  nodePaths: [DEPS],
  outdir: out,
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  logLevel: 'warning',
});
