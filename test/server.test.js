import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, findRecommendation } from '../server.js';
const sample = { productName: 'Cookies', store: 'Target', price: 4.25, currency: 'USD', unitSize: '12 oz', sourceUrl: 'https://example.com/item', notes: 'Check store.' };
test('requests a small JSON candy recommendation from Groq without exposing the key',async()=>{
  const recommendation=await findRecommendation({craving:'chocolate',candidates:['Kit Kat','Snickers']},{apiKey:'private-test-key',request:async(url,options)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer private-test-key');
    const payload=JSON.parse(options.body);assert.equal(payload.model,'openai/gpt-oss-20b');assert.equal(payload.response_format.type,'json_object');
    assert.deepEqual(JSON.parse(payload.messages[1].content).candidates,['Kit Kat','Snickers']);
    return {ok:true,json:async()=>({choices:[{message:{content:'{"recommendation":"Kit Kat"}'}}]})};
  }});
  assert.equal(recommendation,'Kit Kat');
  await assert.rejects(findRecommendation({craving:'x',candidates:['Kit Kat']},{apiKey:'',request:async()=>{throw Error('unexpected request');}}),error=>error.status===503);
  await assert.rejects(findRecommendation({craving:'x',candidates:['Kit Kat']},{apiKey:'test',request:async()=>({ok:false,status:429})}),error=>error.status===429);
});

test('recommendation endpoint only returns an allowed choice and caches it',async t=>{
  let calls=0;
  const server=createApp({recommendationLookup:async({craving})=>{calls++;return craving==='invalid output'?'Invented Candy':'Kit Kat';}}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));t.after(()=>server.close());
  const post=body=>fetch(`http://127.0.0.1:${server.address().port}/api/recommendations`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({craving:'',candidates:['Kit Kat']})).status,400);
  assert.equal((await post({craving:'chocolate',candidates:['Invented Candy']})).status,400);
  const body={craving:'chocolate',candidates:['Kit Kat','Snickers']};
  const first=await post(body);assert.equal(first.status,200);assert.equal((await first.json()).recommendation,'Kit Kat');
  assert.equal((await post(body)).status,200);assert.equal(calls,1);
  assert.equal((await post({craving:'invalid output',candidates:['Kit Kat']})).status,502);
});

test('availability checks are on demand and disclose cached online-only data',async t=>{
  let calls=0;
  const availabilityLookup=async ({item,store})=>{
    calls++;assert.equal(item,'Oreo cookies');assert.equal(store,'Walmart');
    return {productName:item,price:4,sourceUrl:'https://www.walmart.com/ip/oreo-cookies/123',availability:{online:'in_stock',local:'in_stock'}};
  };
  const server=createApp({availabilityLookup,now:()=>0}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));t.after(()=>server.close());
  const post=body=>fetch(`http://127.0.0.1:${server.address().port}/api/check-availability`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({item:'',store:'Walmart'})).status,400);
  for(let i=0;i<2;i++) {
    const result=await (await post({item:'Oreo cookies',store:'Walmart'})).json();
    assert.deepEqual(result.availability,{online:'in_stock',local:'unknown'});
    assert.equal(result.providerMayBeCached,true);assert.match(result.note,/cached.*hour/i);
  }
  assert.equal(calls,2);
});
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
  let calls = 0;const queries=[];
  const shopFetch = async (_url,options) => {
    queries.push(options.body.get('data'));
    return ++calls === 1 ? {ok:false,status:503} : {ok:true,json:async()=>({elements:[{lat:40,lon:-73,tags:{name:'Test shop',shop:'supermarket'}}]})};
  };
  const server = createApp({shopFetch}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=body=>fetch(`${base}/api/shops`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({lat:'bad',lon:0})).status,400);
  for (const radius of [0, 5001, 30000, '5000', null]) assert.equal((await post({lat:40,lon:-73,radius})).status,400);
  const response=await post({lat:40,lon:-73}); assert.equal(response.status,200);
  const first=await response.json();assert.equal(first.elements[0].tags.name,'Test shop');assert.equal(first.radius,5000);
  assert.match(queries[0],/around:5000,40,-73/);
  const cached=await (await post({lat:40,lon:-73})).json();assert.equal(cached.radius,5000);assert.equal(calls,2);
  for (const radius of [10000,20000]) {
    const result=await (await post({lat:40,lon:-73,radius})).json();assert.equal(result.radius,radius);
    assert.match(queries.at(-1),new RegExp(`around:${radius},40,-73`));
  }
  assert.equal(calls,4);
  const cachedLarger=await (await post({lat:40,lon:-73,radius:10000})).json();assert.equal(cachedLarger.radius,10000);assert.equal(calls,4);
});

test('paces price batches, permits cached results, and respects the provider retry delay', async t => {
  let time=100000, calls=0;
  const batchLookup=async ({stores})=>{calls++; if(calls===2) throw Object.assign(new Error('rate limit'), {status:429,retryAfterSeconds:42}); return stores.map(s=>({store:s.name,price:4,sourceUrl:'https://example.com/product'}));};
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

test('empty and partial batches can recover while fully priced batches stay cached',async t=>{
  const previous=process.env.SERPAPI_API_KEY;
  process.env.SERPAPI_API_KEY='dummy-test-key';
  let time=0,calls=0;
  const batchLookup=async ({stores})=>{
    calls++;
    return stores.map((s,i)=>({store:s.name,price:calls===1 || (calls===2 && i===1) ? null : 4,sourceUrl:calls===1 || (calls===2 && i===1) ? null : 'https://example.com/product'}));
  };
  const server=createApp({batchLookup,now:()=>time}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>{server.close();if(previous===undefined)delete process.env.SERPAPI_API_KEY;else process.env.SERPAPI_API_KEY=previous;});
  const post=()=>fetch(`http://127.0.0.1:${server.address().port}/api/find-prices`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({item:'cookies',stores:[{name:'Walmart'},{name:'CVS'}]})}).then(r=>r.json());
  let result=await post();assert.equal(result.cached,false);assert.deepEqual(result.results.map(row=>row.price),[null,null]);
  result=await post();assert.equal(result.cached,false);assert.deepEqual(result.results.map(row=>row.price),[4,null]);assert.equal(calls,2);
  time=59999;result=await post();assert.equal(result.cached,true);assert.equal(calls,2);
  time=60000;result=await post();assert.equal(result.cached,false);assert.deepEqual(result.results.map(row=>row.price),[4,4]);assert.equal(calls,3);
  time=60000+30*60*1000-1;result=await post();assert.equal(result.cached,true);assert.equal(calls,3);
  time=60000+30*60*1000;result=await post();assert.equal(result.cached,false);assert.equal(calls,4);
});
