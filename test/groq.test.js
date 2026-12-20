import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findWithGroq } from '../groq.js';
const stores = [{name:'Target'}, {name:'Walmart'}];
const input = {item:'Oreo cookies', stores, zip:'11777'};
function mock(results, check = () => {}) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    check(url, body);
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({results})}}]})};
  };
}
test('uses Groq browser search and accepts direct matching retailer prices', async () => {
  const results = await findWithGroq(input, {apiKey:'test',request:mock([
    {store:'Target',productName:'Oreo Cookies Family Size',price:4.99,currency:'USD',sourceUrl:'https://www.target.com/p/oreo-cookies/-/A-123'},
    {store:'Walmart',productName:null,price:null,currency:null,sourceUrl:null}
  ], (url, body) => { assert.equal(url,'https://api.groq.com/openai/v1/chat/completions'); assert.equal(body.tools[0].type,'browser_search'); })});
  assert.equal(results[0].price,4.99); assert.equal(results[1].price,null);
});
test('rejects other sellers, search pages, missing prices, and unrelated products', async () => {
  for (const result of [
    {productName:'Oreo Cookies',price:3,currency:'USD',sourceUrl:'https://evil.example/product/oreo'},
    {productName:'Oreo Cookies',price:3,currency:'USD',sourceUrl:'https://target.com/search?q=oreo'},
    {productName:'Oreo Cookies',price:null,currency:'USD',sourceUrl:'https://target.com/p/oreo'},
    {productName:'Milk chocolate',price:3,currency:'USD',sourceUrl:'https://target.com/p/chocolate'}
  ]) {
    const output = await findWithGroq({item:'Oreo cookies',stores:[stores[0]]}, {apiKey:'test',request:mock([{store:'Target',...result}])});
    assert.equal(output[0].price,null);
  }
});
test('reports missing credentials and quota errors', async () => {
  await assert.rejects(findWithGroq(input,{apiKey:''}), error => error.status===503);
  await assert.rejects(findWithGroq(input,{apiKey:'test',request:async()=>({ok:false,status:429})}),error=>error.status===429);
});

test('passes the service retry delay through and does not treat billing failures as a minute limit', async () => {
  const headers={get:name=>name==='retry-after'?'17':null};
  await assert.rejects(findWithGroq(input,{apiKey:'test',request:async()=>({ok:false,status:429,headers})}),error=>error.status===429 && error.retryAfterSeconds===17);
  await assert.rejects(findWithGroq(input,{apiKey:'test',request:async()=>({ok:false,status:402})}),error=>error.status===503);
});
