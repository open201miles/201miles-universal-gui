import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {formatCatalogTime, SKILL_LIBRARY_PAGE_SIZE, skillLibraryPage} from '../src/lib/skill-library.mjs';

const rows = Array.from({length: 157}, (_, index) => ({
  id: 'skill-' + (index + 1),
  name: index % 2 ? 'Prüfung' : 'Entwurf',
  description: index === 156 ? 'Übergeordnetes Thema' : '',
}));

test('catalog timestamps show local German dates and never invent a last update', () => {
  const sample = '2026-10-10T12:00:00+00:00';
  const display = formatCatalogTime(sample);
  assert.match(display, /\d+\.\d+\.2026.*\d+:\d+/);
  assert.doesNotMatch(display, /T|\+00:00/);
  for (const invalid of ['', null, undefined, 'invalid', false, 0]) {
    assert.equal(formatCatalogTime(invalid), 'Zeitpunkt unbekannt');
  }
});

test('large catalogs have bounded, navigable pages, including the final result', () => {
  const size = SKILL_LIBRARY_PAGE_SIZE;
  const first = skillLibraryPage(rows, '');
  assert.equal(first.items.length, size);
  assert.equal(first.first, 1);
  assert.equal(first.last, size);
  assert.equal(first.total, 157);
  const last = skillLibraryPage(rows, '', 999);
  assert.equal(last.page, Math.ceil(157 / size));
  assert.equal(last.last, 157);
  assert.equal(last.items.at(-1), rows.at(-1));
});

test('search applies to the whole catalogue before pagination and clamps the visible page', () => {
  const data = skillLibraryPage(rows, ' übergeordnetes ', 4);
  assert.deepEqual(data, {items: [rows.at(-1)], page: 1, pages: 1, total: 1, first: 1, last: 1});
  assert.equal(skillLibraryPage(rows, 'Prüfung').total, 78);
  assert.equal(skillLibraryPage(rows, 'fehlender Skill').total, 0);
});

test('catalog text is rendered with text nodes and the library is mounted only under Anleitungen', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  assert.doesNotMatch(read('src/lib/skill-library.mjs'), /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.match(read('src/pages/skills.astro'), /slot="skill-library"><SkillLibrary/);
  assert.doesNotMatch(read('src/components/CatalogViews.astro'), /data-part="skill-search"|data-part="skills"/);
  assert.match(read('src/components/CatalogViews.astro'), /\/skills#skill-library/);
});
