import test from 'node:test';
import assert from 'node:assert/strict';
import {validPersonalPage} from '../src/lib/personal-views.mjs';

const contact = {id: 1, name: null, organization: null, email: null, phone: null};
const subscription = {id: 2, name: null, amount: 0, currency: null, status: null, interval: null, provider: null};
const page = {total: 1, limit: 25, offset: 0, next_offset: null, items: [contact]};

test('accept only the requested page with coherent totals, cursor and ascending IDs', () => {
  assert.ok(validPersonalPage(page, true, 0));
  assert.ok(validPersonalPage({...page, items: [], offset: 25}, true, 25));
  for (const patch of [{total: -1}, {total: 2}, {limit: 1}, {offset: 25}, {next_offset: 1},
    {items: [{...contact, email: {}}]}, {items: [null]}, {items: [subscription]},
    {total: 2, items: [contact, contact]}, {total: 2, items: [contact, {...contact, id: 0}]}]) {
    assert.equal(validPersonalPage({...page, ...patch}, true, 0), false);
  }
});

test('accept zero or missing monthly amount and known statuses without guessing currency', () => {
  const valid = patch => validPersonalPage({...page, items: [{...subscription, ...patch}]}, false, 0);
  for (const status of [null, 'unconfirmed', 'confirmed', 'inactive']) assert.ok(valid({status}));
  assert.ok(valid({amount: null}));
  for (const patch of [{amount: '12'}, {amount: Infinity}, {status: 'active'}, {provider: 7}, {id: 1.5}]) {
    assert.equal(valid(patch), false);
  }
});
