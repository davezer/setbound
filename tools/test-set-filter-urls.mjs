import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legacySetFilterLocation, readSetFilter } from '../src/lib/set-filter-url.js';
const url = (path) => new URL(path, 'https://setbound.app');
const base = '/sets/2026-bowman-baseball';

test('permanent redirect locations retain the original card query', () => {
  for (const query of ['Shohei Ohtani', 'BCP-12', 'A+B & #1 / José', '100%', '🚀', ' ']) {
    const oldUrl = url(base + '?q=' + encodeURIComponent(query));
    const redirected = url(legacySetFilterLocation(oldUrl));
    assert.equal(redirected.pathname, base);
    assert.equal(redirected.search, '');
    assert.equal(readSetFilter(redirected), query);
    assert.equal(legacySetFilterLocation(redirected), null, 'no redirect loop');
  }
  assert.equal(legacySetFilterLocation(url(base + '?q=Shohei+Ohtani')), base + '#q=Shohei%20Ohtani');
});

test('empty, repeated and unrelated query parameters', () => {
  assert.equal(legacySetFilterLocation(url(base + '?q=')), base);
  assert.equal(legacySetFilterLocation(url(base + '?q')), base);
  const redirected = url(legacySetFilterLocation(url(base + '?utm_source=example&q=A%2BB&q=second&x=1&x=2')));
  assert.equal(redirected.searchParams.has('q'), false);
  assert.equal(redirected.searchParams.get('utm_source'), 'example');
  assert.deepEqual(redirected.searchParams.getAll('x'), ['1', '2']);
  assert.equal(readSetFilter(redirected), 'A+B');
});

test('canonical pages, previews, other routes and renamed sets', () => {
  assert.equal(legacySetFilterLocation(url(base)), null);
  assert.equal(legacySetFilterLocation(url(base + '?utm_source=example')), null);
  assert.equal(legacySetFilterLocation(url('/admin/sets/preview/old?q=abc')), null);
  assert.equal(legacySetFilterLocation(url('/search?q=abc')), null);
  assert.equal(legacySetFilterLocation(url('/sets/old?q=abc'), base), base + '#q=abc');
  assert.equal(legacySetFilterLocation(url('/sets/old?q=abc'), '/subjects/123'), null);
});

test('client restores filter, clears filter, tolerates malformed hash, and supports preview query', () => {
  assert.equal(readSetFilter(url(base + '#q=JP%20Crawford')), 'JP Crawford');
  assert.equal(readSetFilter(url(base + '#q=A+B')), 'A+B');
  assert.equal(readSetFilter(url(base)), '');
  assert.equal(readSetFilter(url(base + '#q=')), '');
  assert.equal(readSetFilter(url(base + '#other')), '');
  assert.equal(readSetFilter(url(base + '#q=%bad')), '%bad');
  assert.equal(readSetFilter(url('/admin/sets/preview/old?q=abc')), 'abc');
  assert.equal(readSetFilter(url(base + '?q=old#q=new')), 'new');
});
