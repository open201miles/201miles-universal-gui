// The page texts a language still lacks, in the form of its file: node scripts/page-copy.mjs fr > missing.json
// Translate the values, not the keys, and add them to src/i18n/pages/<code>.json. {0}, $1 and $<date> stay as they are.
// A missing entry appears in English. The menu has its own texts in src/i18n/world.json.
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {english} from '../src/lib/workspace-copy.mjs';
import {patterns} from '../src/lib/workspace-copy-pages.mjs';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const LITERAL = String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")`;
const TEXT = String.raw`(${LITERAL}(?:\s*\+\s*${LITERAL})*)`;
const CALL = String.raw`(?<!function )\b(?:pair|local)\(`;

/** Every call of pair() with its two texts, and how many calls there are in total. */
export function pairs(source) {
  const read = literal => Function('return ' + literal)();
  return {calls: source.match(new RegExp(CALL, 'g'))?.length ?? 0,
    texts: [...source.matchAll(new RegExp(CALL + String.raw`\s*${TEXT}\s*,\s*${TEXT}\s*[,)]`, 'g'))].map(([, de, en]) => [read(de), read(en)])};
}

/** All page texts: German key, English value. Patterns are known by their regular expression. */
export function pageCopy() {
  const texts = {}, unread = [];
  for (const name of readdirSync(src, {recursive: true}).sort()) {
    if (!/\.(mjs|astro)$/.test(name)) continue;
    const found = pairs(readFileSync(join(src, name), 'utf8'));
    if (found.calls !== found.texts.length) unread.push(name);
    Object.assign(texts, Object.fromEntries(found.texts));
  }
  return {texts: {...texts, ...Object.fromEntries(english)},
    patterns: Object.fromEntries(patterns.map(([known, text]) => [known.source, text])), unread};
}

const marks = text => (text.match(/\{\d\}|\$(?:\d|<\w+>)/g) ?? []).sort().join();

/** What is wrong with a language file. Missing entries are not: they appear in English. */
export function packErrors(pack, all = pageCopy()) {
  const errors = Object.keys(pack).filter(part => !['texts', 'patterns'].includes(part)).map(part => 'unknown part: ' + part);
  for (const part of ['texts', 'patterns']) for (const [key, text] of Object.entries(pack[part] ?? {})) {
    if (!Object.hasOwn(all[part], key)) errors.push('unknown: ' + key);
    else if (typeof text !== 'string' || !text.trim()) errors.push('empty: ' + key);
    // Some pages write these texts as HTML. Typographic quotation marks are fine.
    else if (/[<"]/.test(text.replace(/\$<\w+>/g, ''))) errors.push('markup: ' + key);
    else if (marks(text) !== marks(all[part][key])) errors.push('placeholders differ: ' + key);
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = join(src, 'i18n/pages', process.argv[2] + '.json');
  const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, {texts, patterns: sentences} = pageCopy();
  const missing = (all, have = {}) => Object.fromEntries(Object.entries(all).filter(([key]) => !Object.hasOwn(have, key)));
  console.log(JSON.stringify({texts: missing(texts, known.texts), patterns: missing(sentences, known.patterns)}, null, 1));
}
