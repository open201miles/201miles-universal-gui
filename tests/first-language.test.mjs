import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// i18n.mjs as a data URL: Node needs an import attribute for JSON that the build does not.
const world = readFileSync(new URL('../src/i18n/world.json', import.meta.url), 'utf8');
const source = readFileSync(new URL('../src/lib/i18n.mjs', import.meta.url), 'utf8')
  .replace('import worldPack from "../i18n/world.json";', () => `const worldPack = ${world};`);
let copy = 0;
const load = () => import('data:text/javascript,' + encodeURIComponent(source + '//' + copy++));

function browser(languages, saved = null) {
  const root = {lang: 'de', setAttribute(name, value) { this[name] = value; }, getAttribute(name) { return this[name]; }};
  const store = {'bach-lang': saved};
  globalThis.window = {dispatchEvent() {}};
  globalThis.document = {documentElement: root, getElementById: () => null, querySelectorAll: () => []};
  globalThis.localStorage = {getItem: key => store[key], setItem(key, value) { store[key] = value; }};
  globalThis.CustomEvent ??= class {};
  Object.defineProperty(globalThis, 'navigator', {value: {languages}, configurable: true});
  return {root, store};
}

for (const [languages, saved, lang, dir] of [
  [['de-DE'], null, 'de', 'ltr'],
  [['en-US', 'de'], null, 'en', 'ltr'],
  [['nl-NL', 'fr-CA'], null, 'fr', 'ltr'],
  [['nl-NL'], null, 'en', 'ltr'],
  [['ar-EG'], null, 'ar', 'rtl'],
  [['en-US'], 'de', 'de', 'ltr'],
]) test(`first start with ${languages} and saved ${saved} is ${lang}`, async () => {
  const {root, store} = browser(languages, saved);
  const {initializeWorldI18n, getActiveLocale} = await load();
  initializeWorldI18n();
  assert.equal(root.lang, lang);
  assert.equal(root.dir, dir);
  assert.equal(getActiveLocale(), lang);
  assert.equal(store['bach-lang'], saved, 'only a choice of the reader is saved');
  window.bachI18n.setLocale('es', false);
  assert.equal(getActiveLocale(), saved ?? 'es');
});
