// Builds the public demo from dist/ and data.json: chosen pages, no host, everything below one folder.
// Usage: npm run build && node demo/build.mjs [--base /demo] [--out demo-dist]
import {cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, extname, join, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

export const PAGES = ['/', '/tasks', '/agenten/running', '/agenten/blueprints', '/agenten/bibliothek', '/routinen', '/chat', '/notizen',
  '/modules', '/settings', '/help'];
const STYLE = '#mile201-demo-bar{margin:0;padding:.45rem 1rem;text-align:center;font:600 .9rem/1.3 sans-serif;background:#ffd166;color:#1b1b1b}'
  + '#mile201-demo-message{position:fixed;inset-inline:1rem;bottom:1rem;z-index:99999;margin:auto;max-width:34rem;padding:.8rem 1rem;'
  + 'border-radius:.6rem;font:.95rem/1.4 sans-serif;background:#1b1b1b;color:#fff;box-shadow:0 .4rem 1.4rem #0006}';

/** Absolute paths of the build ("/_astro/…", "/assets/…") below base, and location.pathname through the demo layer. */
export function rebase(source, base, type) {
  const text = source.replace(/(["'`(=])\/(_astro|assets|favicon|device-fetch\.js|page-reads)/g, `$1${base}/$2`);
  return type === '.css' ? text
    : text.replace(/(?<![\w$.])(?:(?:window|document|globalThis)\.)?location\.pathname/g, 'window.mile201DemoPath()');
}

export function build({dist, data, out, base}) {
  if (!/^(\/[a-z0-9-]+)+$/.test(base)) throw new Error('--base must look like /demo');
  rmSync(out, {recursive: true, force: true});
  for (const entry of readdirSync(dist, {withFileTypes: true, recursive: true})) {
    const file = join(entry.parentPath, entry.name), type = extname(file);
    if (!entry.isFile() || type === '.html') continue;
    const target = join(out, relative(dist, file));
    mkdirSync(dirname(target), {recursive: true});
    if (['.js', '.mjs', '.css'].includes(type)) writeFileSync(target, rebase(readFileSync(file, 'utf8'), base, type));
    else cpSync(file, target);
  }
  const head = `<meta name="robots" content="noindex"><style>${STYLE}</style><script>window.mile201Demo=${JSON.stringify({base, pages: PAGES})}</script>`
    + `<script src="${base}/demo.js"></script>`;
  for (const page of PAGES) {
    const name = page === '/' ? 'index.html' : page.slice(1) + '.html';
    if (!existsSync(join(dist, name))) throw new Error(`dist has no page for ${page}`);
    const html = rebase(readFileSync(join(dist, name), 'utf8'), base, '.html');
    if (!html.includes('<head>')) throw new Error(`${page}: no <head>`);
    mkdirSync(dirname(join(out, name)), {recursive: true});
    writeFileSync(join(out, name), html.replace('<head>', () => '<head>' + head));
  }
  writeFileSync(join(out, 'demo-data.json'), JSON.stringify(JSON.parse(readFileSync(data, 'utf8'))));
  cpSync(new URL('demo.js', import.meta.url), join(out, 'demo.js'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const {values} = parseArgs({options: {base: {type: 'string', default: '/demo'}, out: {type: 'string', default: join(root, 'demo-dist')}}});
  build({dist: join(root, 'dist'), data: fileURLToPath(new URL('data.json', import.meta.url)), out: resolve(values.out), base: values.base});
  console.log(`${PAGES.length} pages in ${resolve(values.out)}`);
}
