import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findWithSerper } from '../serper.js';

const request = { store: 'Target', item: 'Kit Kat 1.5 oz', zip: '' };
const good = { source: 'Target', title: 'Kit Kat Chocolate 1.5 oz', price: '$1.99', link: 'https://target.example/item' };
const client = shopping => async () => ({ ok: true, json: async () => ({ shopping }) });

test('returns a linked online price only for a matching seller and item', async () => {
  let sent;
  const result = await findWithSerper(request, { apiKey: 'test-key', request: async (...args) => { sent = args; return client([good])(); } });
  assert.equal(sent[0], 'https://google.serper.dev/shopping');
  assert.equal(sent[1].headers['X-API-KEY'], 'test-key');
  assert.equal(JSON.parse(sent[1].body).q, 'Target Kit Kat 1.5 oz');
  assert.equal(result.price, 1.99);
  assert.equal(result.sourceUrl, 'https://target.example/item');
  assert.match(result.notes, /availability/);
});

test('rejects mismatched stores, product sizes, unsafe links, and ambiguous prices', async () => {
  for (const result of [
    { ...good, source: 'Walmart' },
    { ...good, title: 'Kit Kat Chocolate 3 oz' },
    { ...good, link: 'javascript:alert(1)' },
    { ...good, price: 'From $1.99' },
    { ...good, price: '$1.99 - $4.99' }
  ]) {
    const answer = await findWithSerper(request, { apiKey: 'test-key', request: client([result]) });
    assert.equal(answer.price, null);
    assert.equal(answer.sourceUrl, null);
  }
});

test('handles no matches and search-service errors', async () => {
  assert.equal((await findWithSerper(request, { apiKey: 'test-key', request: client([]) })).price, null);
  await assert.rejects(() => findWithSerper(request, { apiKey: '', request: client([]) }), error => error.status === 503);
  await assert.rejects(() => findWithSerper(request, { apiKey: 'test-key', request: async () => ({ok: false, status: 429}) }), error => error.status === 429);
  await assert.rejects(() => findWithSerper(request, { apiKey: 'test-key', request: async () => ({ok: false, status: 401}) }), error => error.status === 503);
});
