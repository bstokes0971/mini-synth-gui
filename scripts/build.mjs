// Build a single self-contained HTML file (dist/index.html): scripts, styles,
// fonts and the AudioWorklet are all inlined, so the file can be opened
// directly, emailed, or hosted anywhere as one page.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const minify = !process.argv.includes('--no-minify');

const worklet = await build({
  entryPoints: ['src/dsp/worklet.js'],
  bundle: true, format: 'esm', write: false, minify, target: 'es2020',
});
const workletSource = worklet.outputFiles[0].text;

const app = await build({
  entryPoints: ['src/main.js'],
  bundle: true, format: 'iife', write: false, minify, target: 'es2020',
  define: { __WORKLET_SOURCE__: JSON.stringify(workletSource) },
  logOverride: { 'empty-import-meta': 'silent' },
});
const appSource = app.outputFiles[0].text;

let css = await readFile('src/styles.css', 'utf8');
const fontUrls = [...css.matchAll(/url\('(fonts\/[^']+\.woff2)'\)/g)].map((m) => m[1]);
for (const rel of new Set(fontUrls)) {
  const b64 = (await readFile(`src/${rel}`)).toString('base64');
  css = css.replaceAll(`url('${rel}')`, `url(data:font/woff2;base64,${b64})`);
}

let html = await readFile('index.html', 'utf8');
html = html.replace('<link rel="stylesheet" href="src/styles.css">', () => `<style>\n${css}</style>`);
html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>\n${appSource.replace(/<\/script/gi, '<\\/script')}</script>`);

await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB`);
