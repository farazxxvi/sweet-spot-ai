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
  const fields={item:{value:'Cookies'},size:{value:'12 oz'}};
  els['#search-form'].elements={namedItem:key=>fields[key]}; els['#search-form'].reportValidity=()=>true;
  els['#submit'].firstElementChild=new Element();
  const window={SWEET_TREAT_API_BASE:'https://api.example',findNearbyShops:async()=>[{name:'Shop A'},{name:'Shop B'}],updateNearbyPrice:(i,result)=>updates.push([i,result])};
  const updates=[]; const queries=[];
  const fetch=async (url,options)=>{ const q=JSON.parse(options.body); queries.push(q); return {ok:true,json:async()=>q.store==='Shop A'?{price:4.5,currency:'USD',unitSize:'12 oz',notes:'Check store.',sourceUrl:'https://example.com/item'}:{price:null,notes:'No price found.'}}; };
  const data=new Map(); const localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const document={querySelector:s=>els[s],createElement:()=>new Element()};
  const code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  vm.runInNewContext(code,{window,document,localStorage,location:{hostname:'localhost'},fetch,AbortController,setTimeout,clearTimeout,Intl,URL,console});
  await els['#search-form'].listeners.submit({preventDefault(){}});
  assert.equal(queries.length,2); assert.equal(queries[0].item,'Cookies 12 oz');
  assert.equal(updates.length,2); assert.match(updates[0][1].text,/4\.50/); assert.match(updates[1][1].text,/No current price/);
  assert.match(els['#status'].textContent,/Finished checking 2/); assert.equal(els['#submit'].disabled,false);
});
