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
  assert.equal(JSON.parse(sent[1].body).q, 'target Kit Kat 1.5 oz');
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


test('accepts known seller aliases without accepting another merchant', async () => {
  const result = await findWithSerper({store:'CVS Pharmacy',item:'Kit Kat 1.5 oz',zip:''}, {apiKey:'test',request:client([{...good,source:'CVS.com'}])});
  assert.equal(result.price, 1.99);
  const wrong = await findWithSerper(request, {apiKey:'test',request:client([{...good,source:'Target Marketplace'}])});
  assert.equal(wrong.price, null);
});

test('uses unambiguous prices from a matching official retailer page', async () => {
  const requestStub = async url => ({ok:true,json:async()=>url.endsWith('/shopping') ? {shopping:[]} : {organic:[
    {title:'Kit Kat Chocolate 1.5 oz',link:'https://www.target.com/p/kit-kat',snippet:'Chocolate candy. $2.49.'}
  ]}});
  const result = await findWithSerper(request, {apiKey:'test',request:requestStub});
  assert.equal(result.price, 2.49);
  assert.equal(result.sourceUrl, 'https://www.target.com/p/kit-kat');
});

test('rejects organic pages with an unrelated domain or ambiguous price', async () => {
  for (const entry of [
    {title:'Kit Kat Chocolate 1.5 oz',link:'https://target.com.evil.test/p',snippet:'$2.49'},
    {title:'Kit Kat Chocolate 1.5 oz',link:'https://target.com/p',snippet:'Was $3.99, now $2.49'},
    {title:'Kit Kat Chocolate 3 oz',link:'https://target.com/p',snippet:'$2.49'}
  ]) {
    const stub = async url => ({ok:true,json:async()=>url.endsWith('/shopping') ? {shopping:[]} : {organic:[entry]}});
    assert.equal((await findWithSerper(request,{apiKey:'test',request:stub})).price,null);
  }
});


test('finds additional matching sellers through a broad product search', async () => {
  const calls=[];
  const stub=async (url, options)=>{
    const body=JSON.parse(options.body); calls.push(body.q);
    return {ok:true,json:async()=>({shopping:body.q==='Kit Kat 1.5 oz' ? [{...good,source:'Target.com'}] : []})};
  };
  const result=await findWithSerper(request,{apiKey:'test',request:stub});
  assert.equal(result.price,1.99);
  assert.deepEqual(calls,['target Kit Kat 1.5 oz','Kit Kat 1.5 oz']);
});
