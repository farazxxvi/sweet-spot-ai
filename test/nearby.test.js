import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class Element {
  constructor(tag = '') { this.tag = tag; this.children = []; this.hidden = false; this.value = ''; this.listeners = {}; this.attributes = {}; this.textContent = ''; }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...elements) { for (const element of elements) { const at = this.children.indexOf(element); if (at !== -1) this.children.splice(at, 1); this.children.push(element); } }
  replaceChildren() { this.children = []; }
  dispatchEvent() {}
  focus() { this.focused = true; }
}
const build = async ({ response, responses, positionError, withMap = false } = {}) => {
  const els = Object.fromEntries(['nearby-status','nearby-content','nearby-map','nearby-list'].map(id => [id, new Element()]));
  const document = { getElementById: id => els[id], createElement: tag => new Element(tag) };
  const navigator = { geolocation: { getCurrentPosition: (yes, no) => positionError ? no(positionError) : yes({ coords: { latitude: 40, longitude: -73 } }) } };
  const window = { isSecureContext: true };
  const layerGroup = { items: [], addTo() { return this; }, clearLayers() { this.items = []; }, removeLayer(item) { this.items = this.items.filter(x => x !== item); } };
  const marker = (kind, coords) => ({ kind, coords, bindPopup() { return this; }, addTo(group) { group.items.push(this); return this; } });
  const map = { setView() { return this; }, invalidateSize() {} };
  const L = { map: () => map, tileLayer: () => ({ addTo() {} }), layerGroup: () => layerGroup,
    marker: coords => marker('shop', coords), circleMarker: coords => marker('location', coords) };
  if (withMap) window.L = L;
  let sent;
  const calls = [];
  const fetch = async (...args) => { sent = args; calls.push(args); return responses?.[calls.length - 1] || response || { ok: true, json: async () => ({ elements: [
    { lat: 40.01, lon: -73, tags: { name: 'Candy Shop', shop: 'confectionery', website: 'https://example.org' } },
    { lat: 40.02, lon: -73, tags: { name: 'Grocery', shop: 'supermarket', website: 'javascript:bad()' } },
  ] }) }; };
  const script = await readFile(new URL('../public/nearby.js', import.meta.url), 'utf8');
  vm.runInNewContext(script, { window, document, navigator, fetch, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, Event, console, L, requestAnimationFrame: fn => fn() });
  return { els, window, getSent: () => sent, calls, layerGroup };
};
test('nearby search orders shops and displays matching price results', async () => {
  const { els, window, getSent } = await build(); const shops = await window.findNearbyShops();
  assert.equal(els['nearby-list'].children.length, 2);
  assert.equal(els['nearby-list'].children[0].children[0].textContent, 'Grocery');
  assert.equal(els['nearby-list'].children[0].children[3].children.length, 1, 'unsafe website is omitted');
  assert.equal(shops[0].name, 'Grocery');
  window.updateNearbyPrice(0, {text:'Online price: $4.00'});
  assert.equal(els['nearby-list'].children[0].children[2].children[0].textContent, 'Online price: $4.00');
  assert.match(String(getSent()[1].body), /confectionery/);
});
test('priced shops rise above unpriced shops, cheapest prices lead and only priced shops get pins', async () => {
  const { els, window, layerGroup } = await build({ withMap: true });
  const names = () => els['nearby-list'].children.map(card => card.children[0].textContent);
  const pins = () => layerGroup.items.filter(item => item.kind === 'shop');
  await window.findNearbyShops();
  assert.deepEqual(names(), ['Grocery', 'Candy Shop']);
  assert.equal(pins().length, 0);
  window.updateNearbyPrice(1, { text: '$2', hasPrice: true, price: 2 });
  assert.deepEqual(names(), ['Candy Shop', 'Grocery']);
  assert.equal(pins().length, 1);
  window.updateNearbyPrice(0, { text: '$3', hasPrice: true, price: 3 });
  assert.deepEqual(names(), ['Candy Shop', 'Grocery']);
  assert.equal(pins().length, 2);
  window.updateNearbyPrice(1, { text: 'Unavailable', hasPrice: false });
  assert.equal(pins().length, 1);
  await window.findNearbyShops();
  assert.deepEqual(names(), ['Grocery', 'Candy Shop']);
  assert.equal(pins().length, 0, 'new searches clear prior shop pins');
});
test('recognizes a major chain even when tagged as a variety store', async () => {
  const response = {ok:true,json:async()=>({elements:[
    {lat:40.001,lon:-73,tags:{name:'Corner Mini Mart',shop:'convenience'}},
    {lat:40.02,lon:-73,tags:{name:'Target',shop:'variety_store'}}
  ]})};
  const { window } = await build({ response });
  const shops = await window.findNearbyShops();
  assert.deepEqual(Array.from(shops, shop=>shop.name), ['Target','Corner Mini Mart']);
});
test('declined permission is handled without sending location', async () => {
  const { els, window, getSent } = await build({ positionError: { code: 1 } }); await assert.rejects(() => window.findNearbyShops({ useDevice: true }), /declined/i);
  assert.match(els['nearby-status'].textContent, /declined/i); assert.equal(getSent(), undefined);
});
test('nearby search retries another service after an upstream failure', async () => {
  const { window, calls } = await build({ responses: [
    { ok: false, status: 406 },
    { ok: true, json: async () => ({ elements: [{ lat: 40.01, lon: -73, tags: { name: 'Candy Shop', shop: 'confectionery' } }] }) }
  ] });
  const shops = await window.findNearbyShops();
  assert.equal(shops[0].name, 'Candy Shop');
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0][0], calls[1][0]);
});
test('nearby search reports an error if all services fail', async () => {
  const { window, calls } = await build({ response: { ok: false, status: 429 } });
  await assert.rejects(() => window.findNearbyShops(), /busy/i);
  assert.equal(calls.length, 3);
});
test('preview shows all discovered shop pins and a treat search clears them', async () => {
  const { window, layerGroup } = await build({ withMap: true });
  const pins = () => layerGroup.items.filter(item => item.kind === 'shop');
  await window.findNearbyShops({ preview: true, defaultLocation: true });
  assert.equal(pins().length, 2);
  await window.findNearbyShops();
  assert.equal(pins().length, 0);
});
test('discovers additional dessert shop types and allows up to 100 shops', async () => {
  const elements=Array.from({length:110},(_,i)=>({lat:40+i/10000,lon:-73,tags:{name:`Shop ${i}`,shop:i===0?'bakery':'supermarket'}}));
  const { window, getSent } = await build({response:{ok:true,json:async()=>({elements})}});
  const shops=await window.findNearbyShops();
  assert.equal(shops.length,100);
  const query=new URLSearchParams(String(getSent()[1].body)).get('data');
  assert.match(query,/bakery/); assert.match(query,/ice_cream/);
});
