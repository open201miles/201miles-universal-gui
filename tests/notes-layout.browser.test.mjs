import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const entry = {
  id: 3, entry_type: 'logbook', created_at: '2026-02-19 08:00', is_archived: false,
  title: 'Themenübersicht'.repeat(7), category: 'مشروع'.repeat(12), content: 'Schritt'.repeat(22),
};

// A card can clip fields even when the document itself fits the viewport.
async function measure(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth) problems.push('document');
    const cards = [...document.querySelectorAll('main .card')];
    for (const card of cards) {
      const area = card.getBoundingClientRect();
      if (area.left < -1 || area.right > innerWidth + 1) problems.push('card');
      for (const el of card.querySelectorAll('button, input, select, textarea, article, article *')) {
        const box = el.getBoundingClientRect();
        if (box.width && (box.left < area.left - 1 || box.right > area.right + 1)) {
          problems.push(el.id || el.localName);
        }
      }
      if (card.scrollWidth > card.clientWidth + 1) problems.push('card content');
    }
    const form = document.querySelector('#note-create-form').closest('.card').getBoundingClientRect();
    const list = document.querySelector('#notes-list-container').closest('.card').getBoundingClientRect();
    return {problems, columns: Math.abs(form.top - list.top) < 1 ? 2 : 1};
  });
}

for (const lang of ['de', 'en', 'ar']) {
  test('notes and the previous route fit narrow screens in ' + lang, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const page = await open(t, '/help', {host: 'mile201', width: 320, height: 640});
    const requests = [], errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.addInitScript(value => localStorage.setItem('bach-lang', value), lang);
    let entries = [];
    await page.route(origin + '/api/notes**', route => {
      const req = route.request();
      requests.push([req.method(), new URL(req.url()).searchParams.get('entry_type')]);
      return route.fulfill({json: {
        backend: 'llm-note', entries, count: entries.length,
        stats: {total: entries.length, archived: 0, logbook: entries.length, note: 0}, categories: [],
      }});
    });
    const results = [];
    for (const path of ['/notizen', '/denkarium?kind=logbuch']) {
      await page.goto(origin + path);
      await page.locator('#notes-list-container > ' + (entries.length ? 'article' : 'p')).waitFor();
      assert.equal(new URL(page.url()).pathname, '/notizen');
      assert.equal(await page.evaluate(() => document.documentElement.lang.split('-')[0]), lang);
      if (lang === 'ar') assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
      if (entries.length) {
        const article = await page.locator('article').innerText();
        for (const text of [entry.title, entry.content, entry.category]) assert.ok(article.includes(text));
      }
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({width, height: 800});
        results.push({path, width, ...await measure(page)});
      }
      entries = [entry];
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, [['GET', null], ['GET', 'logbook']]);
    assert.deepEqual(results.filter(r => r.problems.length || r.columns !== (r.width === 1440 ? 2 : 1)), []);
  });
}
