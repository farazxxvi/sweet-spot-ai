import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
class Element {
  constructor() { this.children=[]; this.listeners={}; this.value=''; this.textContent=''; this.hidden=false; this.checked=false; }
  addEventListener(name, cb) { this.listeners[name]=cb; }
  replaceChildren() { this.children=[]; }
  append(...children) { this.children.push(...children); }
  requestSubmit() {}
}
test('searches discovered stores and reports prices and unavailable results', async () => {
  const ids=['#search-form','#status','#result','#submit','#recent-list','#clear-recent','#optional-unused'];
  const els=Object.fromEntries(ids.map(id => [id,new Element()]));
  const fields={item:{value:'Cookies'}};
  els['#search-form'].elements={namedItem:key=>fields[key]}; els['#search-form'].reportValidity=()=>true;
  els['#submit'].firstElementChild=new Element();
  const window={SWEET_TREAT_API_BASE:'https://api.example',findNearbyShops:async()=>[{name:'Shop A'},{name:'Shop B'}],updateNearbyPrice:(i,result)=>updates.push([i,result])};
  const updates=[]; const queries=[];
  const fetch=async (url,options)=>{ const q=JSON.parse(options.body); queries.push(q); return {ok:true,json:async()=>({results:q.stores.map(store => store.name==='Shop A'?{productName:'Chocolate Cookies',price:4.5,currency:'USD',sourceUrl:'https://example.com/item'}:{price:null})})}; };
  const data=new Map(); const localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const document={querySelector:s=>els[s],createElement:()=>new Element()};
  const code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  vm.runInNewContext(code,{window,document,localStorage,location:{hostname:'localhost'},fetch,AbortController,setTimeout,clearTimeout,Intl,URL,console});
  await els['#search-form'].listeners.submit({preventDefault(){}});
  assert.equal(queries.length,1); assert.equal(queries[0].item,'Cookies');
  assert.equal(updates.length,2); assert.match(updates[0][1].text,/4\.50/); assert.match(updates[1][1].text,/Price unavailable/);
  assert.match(updates[0][1].text,/Chocolate Cookies/);
  assert.equal(updates[0][1].hasPrice,true); assert.equal(updates[1][1].hasPrice,false);
  assert.match(els['#status'].textContent,/Finished checking 2/); assert.equal(els['#submit'].disabled,false);
});
test('stops new price requests when the service reports a rate limit', async () => {
  const ids=['#search-form','#status','#result','#submit','#recent-list','#clear-recent'];
  const els=Object.fromEntries(ids.map(id => [id,new Element()]));
  els['#search-form'].elements={namedItem:key=>({value:key==='item'?'Cookies':''})};
  els['#search-form'].reportValidity=()=>true;
  els['#submit'].firstElementChild=new Element();
  const updates=[]; let calls=0;
  const window={SWEET_TREAT_API_BASE:'https://api.example',findNearbyShops:async()=>Array.from({length:20},(_,i)=>({name:`Shop ${i}`})),updateNearbyPrice:(i,result)=>updates.push([i,result])};
  const fetch=async()=>{ calls++; return {ok:false,status:429,json:async()=>({error:'Quota reached'})}; };
  const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const document={querySelector:s=>els[s],createElement:()=>new Element()};
  const code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  vm.runInNewContext(code,{window,document,localStorage,location:{hostname:'localhost'},fetch,AbortController,setTimeout,clearTimeout,Intl,URL,console});
  await els['#search-form'].listeners.submit({preventDefault(){}});
  assert.equal(calls,1);
  assert.match(els['#status'].textContent,/quota/i);
  assert.equal(updates.filter(([,result])=>/Not checked/.test(result.text)).length,17);
});

test('waits and retries the same batch when the price service asks it to slow down', async () => {
  const ids=['#search-form','#status','#result','#submit','#recent-list','#clear-recent'];
  const els=Object.fromEntries(ids.map(id => [id,new Element()]));
  els['#search-form'].elements={namedItem:()=>({value:'Cookies'})};
  els['#search-form'].reportValidity=()=>true; els['#submit'].firstElementChild=new Element();
  const updates=[]; const waits=[]; let calls=0;
  const window={SWEET_TREAT_API_BASE:'https://api.example',findNearbyShops:async()=>[{name:'Target'}],updateNearbyPrice:(i,result)=>updates.push(result)};
  const fetch=async()=>++calls===1 ? {ok:false,status:429,json:async()=>({retryAfterSeconds:2})} : {ok:true,json:async()=>({results:[{price:4,currency:'USD',productName:'Cookies',sourceUrl:'https://target.com/p/cookies'}]})};
  const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const document={querySelector:s=>els[s],createElement:()=>new Element()};
  const timers=(fn,ms)=>{ if(ms<10000){waits.push(ms); queueMicrotask(fn);} return 1; };
  const code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  vm.runInNewContext(code,{window,document,localStorage,location:{hostname:'localhost'},fetch,AbortController,setTimeout:timers,clearTimeout:()=>{},Intl,URL,console});
  await els['#search-form'].listeners.submit({preventDefault(){}});
  assert.equal(calls,2); assert.deepEqual(waits,[2000]); assert.equal(updates[0].price,4); assert.match(els['#status'].textContent,/Finished checking/);
});

test('retries a temporary provider failure without discarding the batch', async () => {
  const ids=['#search-form','#status','#result','#submit','#recent-list','#clear-recent'];
  const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
  els['#search-form'].elements={namedItem:()=>({value:'Cookies'})}; els['#search-form'].reportValidity=()=>true; els['#submit'].firstElementChild=new Element();
  let calls=0; const waits=[]; const updates=[];
  const window={SWEET_TREAT_API_BASE:'https://api.example',findNearbyShops:async()=>[{name:'Target'}],updateNearbyPrice:(i,result)=>updates.push(result)};
  const fetch=async()=>++calls===1?{ok:false,status:502,json:async()=>({error:'Temporary error'})}:{ok:true,json:async()=>({results:[{price:4,productName:'Cookies',sourceUrl:'https://target.com/p/cookies'}]})};
  const document={querySelector:s=>els[s],createElement:()=>new Element()};
  const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const timers=(fn,ms)=>{if(ms===20000){waits.push(ms);queueMicrotask(fn);}return 1;};
  vm.runInNewContext(await readFile(new URL('../public/app.js',import.meta.url),'utf8'),{window,document,localStorage,location:{hostname:'localhost'},fetch,AbortController,setTimeout:timers,clearTimeout:()=>{},Intl,URL,console});
  await els['#search-form'].listeners.submit({preventDefault(){}});
  assert.equal(calls,2);assert.deepEqual(waits,[20000]);assert.equal(updates[0].price,4);
});
