import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPriceFinder} from '../prices.js';
const shop = (name, website = null) => ({name,website});
const input = {item:'Oreo cookies',stores:[shop('Walmart'),shop('CVS Pharmacy')],zip:'11777'};
const walmart = {title:'Oreo cookies 13 oz',source:'Walmart',price:'$4.00',extracted_price:4,link:'https://www.walmart.com/ip/oreo-cookies/12345'};
const cvs = {title:'Oreo cookies 10 oz',url:'https://www.cvs.com/shop/oreo-cookies-prodid-12345',content:'Oreo cookies 10 oz. Current price $5.25.'};
function response(body,status=200){return {ok:status===200,status,headers:{get:()=>null},json:async()=>body};}
test('combines shopping prices with direct retailer results and shares requests across shop batches', async () => {
  let serpCalls=0,tavilyCalls=0;
  const request=async(url,options)=>{
    if(String(url).startsWith('https://serpapi.com/')){serpCalls++; const q=new URL(url).searchParams;assert.equal(q.get('engine'),'google_shopping');assert.equal(q.get('api_key'),'serp-test');return response({shopping_results:[walmart]});}
    tavilyCalls++;assert.equal(options.headers.Authorization,'Bearer tavily-test');assert.equal(JSON.parse(options.body).search_depth,'basic');return response({results:[cvs]});
  };
  const find=createPriceFinder({request,serpKey:()=> 'serp-test',tavilyKey:()=> 'tavily-test'});
  let result=await find(input); assert.equal(result[0].price,4);assert.equal(result[1].price,5.25);
  result=await find({...input,stores:[shop('Target'),shop('Walmart')]}); assert.equal(result[0].price,null);assert.equal(result[1].price,4);
  assert.equal(serpCalls,1);assert.equal(tavilyCalls,1);
});
test('rejects wrong sellers, unsafe or non-product links, mismatched items and ambiguous snippets',async()=>{
  const request=async url=>String(url).includes('serpapi.com')?response({shopping_results:[
    {...walmart,source:'Target'}, {...walmart,link:'https://evil.example/ip/12345'}, {...walmart,title:'Chocolate cake'},
    {...walmart,link:'https://www.walmart.com/search?q=oreo'}, {...walmart,multiple_sources:true}
  ]}):response({results:[
    {...cvs,content:'Oreo cookies: was $9.99 now $5.25'}, {...cvs,url:'javascript:alert(1)'},
    {...cvs,content:'Shipping $5.25 for Oreo cookies'}, {...cvs,title:'Chocolate cake'},
    {...cvs,url:'https://www.cvs.com/search?q=oreo'}
  ]});
  const find=createPriceFinder({request,serpKey:()=> 'x',tavilyKey:()=> 'y'});
  const result=await find(input);assert.equal(result[0].price,null);assert.equal(result[1].price,null);
});
test('uses fallback if the shopping provider is unavailable and reports when both fail',async()=>{
  const good=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=> 'y',request:async url=>String(url).includes('serpapi.com')?response({},429):response({results:[cvs]})});
  assert.equal((await good(input))[1].price,5.25);
  const bad=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=> 'y',request:async()=>response({},429)});
  await assert.rejects(bad(input),error=>error.status===429 && error.retryAfterSeconds===60);
  const noKeys=createPriceFinder({serpKey:()=>'',tavilyKey:()=>''});
  await assert.rejects(noKeys(input),error=>error.status===503);
});
test('allows retailer links wrapped in Google URL redirects and ignores Google Shopping pages',async()=>{
  const target='https://www.walmart.com/ip/oreo-cookies/12345';
  const link='https://www.google.com/url?url='+encodeURIComponent(target);
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async()=>response({shopping_results:[{...walmart,link}]})});
  const result=await find({...input,stores:[shop('Walmart')]});assert.equal(result[0].sourceUrl,target);
});

test('coalesces simultaneous searches for the same dessert',async()=>{
  let calls=0;
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,5));return response({shopping_results:[walmart]});}});
  const [a,b]=await Promise.all([find({...input,stores:[shop('Walmart')]}),find({...input,stores:[shop('Target')]})]);
  assert.equal(calls,1);assert.equal(a[0].price,4);assert.equal(b[0].price,null);
});

test('loads one Google product for all batches and accepts only direct matching offers',async()=>{
  let shoppingCalls=0,productCalls=0;
  const request=async url=>{
    const params=new URL(url).searchParams;
    if(params.get('engine')==='google_shopping'){
      shoppingCalls++;
      return response({shopping_results:[{title:'Oreo cookies 13 oz',product_id:'123456789',multiple_sources:true,product_link:'https://www.google.com/shopping/product/123'}]});
    }
    assert.equal(params.get('engine'),'google_product');assert.equal(params.get('product_id'),'123456789');
    productCalls++; await new Promise(resolve=>setTimeout(resolve,5));
    return response({product_results:{title:'Oreo cookies 13 oz',stores:[
      {name:'Walmart',title:'Oreo cookies 13 oz',price:'$4.00',extracted_price:4,link:walmart.link},
      {name:'CVS Pharmacy',title:'Oreo cookies 13 oz',price:'$5.25',extracted_price:5.25,link:cvs.url},
      {name:'Target',title:'Oreo cookies 13 oz',price:'$2.00',extracted_price:3,link:'https://www.target.com/p/oreo-cookies/12345'},
      {name:'Target',title:'Chocolate cake',price:'$2.00',extracted_price:2,link:'https://www.target.com/p/cake/12345'},
      {name:'Target',title:'Oreo cookies',price:'$2.00',extracted_price:2,link:'https://wrong.example/oreo'}
    ]}});
  };
  const find=createPriceFinder({request,serpKey:()=> 'x',tavilyKey:()=>''});
  const [first,second]=await Promise.all([find(input),find({...input,stores:[shop('Target'),shop('Walmart')]})]);
  assert.deepEqual(first.map(row=>row.price),[4,5.25]);
  assert.deepEqual(second.map(row=>row.price),[null,4]);
  assert.equal(first[0].sourceUrl,walmart.link);assert.equal(shoppingCalls,1);assert.equal(productCalls,1);
});

test('does not retry product quota failures for each shop batch',async()=>{
  let productCalls=0;
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async url=>{
    if(new URL(url).searchParams.get('engine')==='google_shopping') return response({shopping_results:[{title:'Oreo cookies',product_id:'123'}]});
    productCalls++;return response({},429);
  }});
  await assert.rejects(find(input),error=>error.status===429);
  await assert.rejects(find(input),error=>error.status===429);
  assert.equal(productCalls,1);
});

test('does not accept product offers when the product does not match the request',async()=>{
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async url=>{
    if(new URL(url).searchParams.get('engine')==='google_shopping') return response({shopping_results:[{title:'Oreo cookies',product_id:'123'}]});
    return response({product_results:{title:'Chocolate cake',stores:[{name:'Walmart',title:'Oreo cookies',price:'$4.00',extracted_price:4,link:walmart.link}]}});
  }});
  assert.equal((await find(input))[0].price,null);
});

test('prefers a shopping result from a nearby seller over an unrelated multi-seller product',async()=>{
  let chosenId,productCalls=0;
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async url=>{
    const params=new URL(url).searchParams;
    if(params.get('engine')==='google_shopping') return response({shopping_results:[
      {title:'Oreo cookies mini',source:'BevMo',product_id:'111',multiple_sources:true},
      {title:'Oreo cookies',source:'CVS Pharmacy',product_id:'222'}
    ]});
    productCalls++;chosenId=params.get('product_id');
    return response({product_results:{title:'Oreo cookies',stores:[{name:'CVS Pharmacy',title:'Oreo cookies',price:'$5.25',extracted_price:5.25,link:cvs.url}]}});
  }});
  const [result,other]=await Promise.all([find(input),find({...input,stores:[shop('Target')]})]);
  assert.equal(chosenId,'222');assert.equal(productCalls,1);assert.equal(result[1].price,5.25);assert.equal(other[0].price,null);
});

test('matches singular and plural food names without accepting unrelated products',async()=>{
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async()=>response({shopping_results:[
    {...walmart,title:'Oreo chocolate sandwich cookie'},
    {...walmart,title:'Chocolate cake',price:'$1.00',extracted_price:1}
  ]})});
  assert.equal((await find({...input,stores:[shop('Walmart')]}))[0].price,4);
});

test('prefers a shopping page token over a product id for the exact offer',async()=>{
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async url=>{
    const params=new URL(url).searchParams;
    if(params.get('engine')==='google_shopping') return response({shopping_results:[{title:'Oreo cookies',source:'CVS Pharmacy',product_id:'123',immersive_product_page_token:'exact_offer_abc='}]});
    assert.equal(params.get('page_token'),'exact_offer_abc=');assert.equal(params.has('product_id'),false);
    return response({product_results:{title:'Oreo cookies',stores:[{name:'CVS Pharmacy',title:'Oreo cookies',price:'$5.25',extracted_price:5.25,link:cvs.url}]}});
  }});
  assert.equal((await find(input))[1].price,5.25);
});

test('keeps successful shopping prices if product details are unavailable',async()=>{
  const find=createPriceFinder({serpKey:()=> 'x',tavilyKey:()=>'',request:async url=>{
    if(new URL(url).searchParams.get('engine')==='google_shopping') return response({shopping_results:[walmart,{title:'Oreo cookies',source:'CVS Pharmacy',product_id:'123'}]});
    return response({error:'Search failed'},500);
  }});
  const rows=await find(input);
  assert.equal(rows[0].price,4);assert.equal(rows[1].price,null);
  assert.equal((await find({...input,stores:[shop('CVS Pharmacy')]}))[0].price,null);
});
