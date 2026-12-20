import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
const sample = { productName: 'Cookies', store: 'Target', price: 4.25, currency: 'USD', unitSize: '12 oz', sourceUrl: 'https://example.com/item', notes: 'Check store.' };
test('validates input, caches normalized lookups, and expires after six hours', async t => {
  let calls = 0, time = 0;
  const app = createApp({ lookup: async () => { calls++; return sample; }, now: () => time });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(`${base}/api/find-price`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await post({ store: '', item: 'cookies' })).status, 400);
  assert.equal((await post({ store: 'Target', item: 'cookies', zip: 'wrong' })).status, 400);
  const first = await (await post({ store: ' Target ', item: 'Cookies 12 oz', zip: '10001' })).json();
  assert.equal(first.cached, false); assert.equal(first.price, 4.25);
  const second = await (await post({ store: 'target', item: 'cookies   12 OZ', zip: '10001' })).json();
  assert.equal(second.cached, true); assert.equal(calls, 1);
  time = 6 * 60 * 60 * 1000;
  assert.equal((await (await post({ store: 'target', item: 'cookies 12 oz', zip: '10001' })).json()).cached, false);
  assert.equal(calls, 2);
  await post({ store: 'target', item: 'cookies 24 oz', zip: '10001' }); assert.equal(calls, 3);
});

test('allows the configured Pages origin and rejects other browser origins', async t => {
  const original = process.env.FRONTEND_ORIGIN;
  process.env.FRONTEND_ORIGIN = 'https://example.github.io';
  const server = createApp({ lookup: async () => sample }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); if (original === undefined) delete process.env.FRONTEND_ORIGIN; else process.env.FRONTEND_ORIGIN = original; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ok = await fetch(`${base}/api/find-price`, { method: 'OPTIONS', headers: { origin: 'https://example.github.io', 'access-control-request-method': 'POST' } });
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), 'https://example.github.io');
  const bad = await fetch(`${base}/api/find-price`, { method: 'OPTIONS', headers: { origin: 'https://other.example' } });
  assert.equal(bad.status, 403); assert.equal(bad.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('limits repeated requests to the public endpoint', async t => {
  const server = createApp({ lookup: async () => sample }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (let i = 0; i < 120; i++) assert.equal((await fetch(`${base}/api/find-price`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({store:'Target',item:`cookies ${i}`}) })).status, 200);
  assert.equal((await fetch(`${base}/api/find-price`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({store:'Target',item:'cookies'}) })).status, 429);
});

test('reports upstream quota errors as rate limits', async t => {
  const server = createApp({ lookup: async () => { throw Object.assign(new Error('quota'), { status: 429 }); } }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/find-price`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({store:'Target',item:'cookies'}) });
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /quota/i);
});

test('nutrition endpoint validates, caches and reports upstream unavailability', async t => {
  let calls=0, time=0;
  const nutritionLookup=async item=>{calls++; return {status:item==='broken'?'unavailable':'ok',query:item,match:{name:item,caloriesPer100g:400},alternatives:[],warnings:[]};};
  const server=createApp({nutritionLookup,now:()=>time}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=item=>fetch(`${base}/api/nutrition`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({item})});
  assert.equal((await post('')).status,400);
  assert.equal((await post(' Candy ')).status,200); assert.equal((await post('candy')).status,200); assert.equal(calls,1);
  time=6*60*60*1000; await post('candy'); assert.equal(calls,2);
  assert.equal((await post('broken')).status,503);
});

test('shop endpoint validates coordinates, falls back and caches results', async t => {
  let calls = 0;
  const shopFetch = async () => ++calls === 1 ? {ok:false,status:503} : {ok:true,json:async()=>({elements:[{lat:40,lon:-73,tags:{name:'Test shop',shop:'supermarket'}}]})};
  const server = createApp({shopFetch}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=body=>fetch(`${base}/api/shops`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({lat:'bad',lon:0})).status,400);
  const response=await post({lat:40,lon:-73}); assert.equal(response.status,200);
  assert.equal((await response.json()).elements[0].tags.name,'Test shop');
  assert.equal((await post({lat:40,lon:-73})).status,200); assert.equal(calls,2);
});

test('paces price batches, permits cached results, and respects the provider retry delay', async t => {
  let time=100000, calls=0;
  const batchLookup=async ({stores})=>{calls++; if(calls===2) throw Object.assign(new Error('rate limit'), {status:429,retryAfterSeconds:42}); return stores.map(s=>({store:s.name,price:null}));};
  const server=createApp({batchLookup,now:()=>time}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const post=name=>fetch(`http://127.0.0.1:${server.address().port}/api/find-prices`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({item:'cookies',stores:[{name}]})});
  assert.equal((await post('A')).status,200);
  assert.equal((await (await post('A')).json()).cached,true);
  let response=await post('B'); assert.equal(response.status,429); assert.equal((await response.json()).retryAfterSeconds,20); assert.equal(calls,1);
  time+=20000; response=await post('B'); assert.equal(response.status,429); assert.equal((await response.json()).retryAfterSeconds,42);
  time+=41000; response=await post('C'); assert.equal(response.status,429); assert.equal((await response.json()).retryAfterSeconds,1);
  time+=1000; assert.equal((await post('C')).status,200); assert.equal(calls,3);
});

test('new search providers are not delayed by the old Groq pacing', async t => {
  const previous=process.env.SERPAPI_API_KEY;
  process.env.SERPAPI_API_KEY='dummy-test-key';
  const batchLookup=async ({stores})=>stores.map(s=>({store:s.name,price:null}));
  const server=createApp({batchLookup,now:()=>100000}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>{server.close();if(previous===undefined)delete process.env.SERPAPI_API_KEY;else process.env.SERPAPI_API_KEY=previous;});
  const post=name=>fetch(`http://127.0.0.1:${server.address().port}/api/find-prices`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({item:'cookies',stores:[{name}]})});
  assert.equal((await post('A')).status,200);const second=await post('B');assert.equal(second.status,200);
  assert.doesNotMatch(await second.text(),/dummy-test-key/);
});
