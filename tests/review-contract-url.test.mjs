import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {isReviewPullUrl} from '../src/lib/review-contract-url.mjs';

const component = readFileSync(fileURLToPath(new URL('../src/components/GitHubReviewEvidence.astro', import.meta.url)), 'utf8');

test('the review contract accepts the BACH pull request address before and after the move', () => {
  assert.equal(isReviewPullUrl('https://github.com/ellmos-ai/bach/pull/123'), true);
  assert.equal(isReviewPullUrl('https://github.com/open201miles/mile200/pull/123'), true);
});

test('the review contract rejects every other address (negative control)', () => {
  for (const url of [
    'https://github.com/evil/bach/pull/1',
    'https://github.com/open201miles/mile200-fork/pull/1',
    'https://github.com/open201miles/bach/pull/1',
    'https://github.com/ellmos-ai/mile200/pull/1',
    'https://github.com/open201miles/mile200x/pull/1',
    'https://github.com/open201miles/mile200/../evil/pull/1',
    'https://github.com/open201miles/mile200/pull/../1',
    'https://github.com/open201miles/mile200/pull/0',
    'https://github.com/open201miles/mile200/pull/01',
    'https://github.com/open201miles/mile200/pull/1/files',
    'https://github.com/open201miles/mile200/pull/1?x=1',
    'http://github.com/open201miles/mile200/pull/1',
    'https://github.com.evil.example/open201miles/mile200/pull/1',
    'https://github.com/open201miles/other/pull/1',
    ' https://github.com/open201miles/mile200/pull/1',
    42, null, undefined,
  ]) {
    assert.equal(isReviewPullUrl(url), false, String(url));
  }
});

test('the component validates through the shared helper, not an inline address', () => {
  assert.match(component, /isReviewPullUrl\(value\.pull_url\)/);
  assert.doesNotMatch(component, /github\\\.com\\\/ellmos-ai/);
});
