import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {PAGES, build, rebase} from '../demo/build.mjs';

const data = JSON.parse(readFileSync(new URL('../demo/data.json', import.meta.url), 'utf8'));

test('absolute paths and location.pathname move below the folder of the demo', () => {
  assert.equal(rebase('import("/_astro/a.js");fetch("/api/tasks")', '/demo', '.js'), 'import("/demo/_astro/a.js");fetch("/api/tasks")');
  assert.equal(rebase('a=window.location.pathname;b=location.pathname;c=url.pathname', '/demo', '.js'),
    'a=window.mile201DemoPath();b=window.mile201DemoPath();c=url.pathname');
  assert.equal(rebase(String.raw`x=/^\/_astro\/[a-z]+$/`, '/demo', '.js'), String.raw`x=/^\/demo\/_astro\/[a-z]+$/`);
  assert.equal(rebase('(`modulepreload`:`preload`})(),t=function(e){return`/`+e}', '/demo', '.js'),
    '(`modulepreload`:`preload`})(),t=function(e){return`/demo/`+e}');
  assert.equal(rebase('url(/assets/x.png)', '/demo', '.css'), 'url(/demo/assets/x.png)');
});

test('the demo contains only the chosen pages', () => {
  const root = mkdtempSync(join(tmpdir(), 'gui-demo-'));
  try {
    for (const page of [...PAGES, '/kontakte']) {
      const file = join(root, 'dist', page === '/' ? 'index.html' : page.slice(1) + '.html');
      mkdirSync(dirname(file), {recursive: true});
      writeFileSync(file, '<!doctype html><html><head><title>x</title></head><body></body></html>');
    }
    writeFileSync(join(root, 'data.json'), '{}');
    build({dist: join(root, 'dist'), data: join(root, 'data.json'), out: join(root, 'out'), base: '/demo'});
    assert.match(readFileSync(join(root, 'out', 'agenten', 'running.html'), 'utf8'), /<script src="\/demo\/demo\.js">/);
    assert.equal(existsSync(join(root, 'out', 'kontakte.html')), false);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('the recorded answers hold no access token, no home folder and no personal area', () => {
  const text = JSON.stringify(data);
  assert.doesNotMatch(text, /\/Users\/|\/home\/|[A-Z]:\\\\Users|Bearer /);
  assert.deepEqual(Object.keys(data).filter(path => /contact|finan|health|tax|foerder|device-auth/.test(path)), []);
  assert.ok(data['/api/tasks'].body.tasks.length > 0);
});
