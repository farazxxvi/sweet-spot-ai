import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class Element {
  constructor(tag = '') { this.tag = tag; this.children = []; this.hidden = false; this.value = ''; this.listeners = {}; this.attributes = {}; this.textContent = ''; }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...elements) { this.children.push(...elements); }
  replaceChildren() { this.children = []; }
  dispatchEvent() {}
  focus() { this.focused = true; }
}
const build = async ({ response, positionError } = {}) => {
  const els = Object.fromEntries(['nearby-status','nearby-content','nearby-map','nearby-list'].map(id => [id, new Element()]));
  const document = { getElementById: id => els[id], createElement: tag => new Element(tag) };
  const navigator = { geolocation: { getCurrentPosition: (yes, no) => positionError ? no(positionError) : yes({ coords: { latitude: 40, longitude: -73 } }) } };
  const window = { isSecureContext: true };
  let sent;
  const fetch = async (...args) => { sent = args; return response || { ok: true, json: async () => ({ elements: [
    { lat: 40.01, lon: -73, tags: { name: 'Candy Shop', shop: 'confectionery', website: 'https://example.org' } },
    { lat: 40.02, lon: -73, tags: { name: 'Grocery', shop: 'supermarket', website: 'javascript:bad()' } },
  ] }) }; };
  const script = await readFile(new URL('../public/nearby.js', import.meta.url), 'utf8');
  vm.runInNewContext(script, { window, document, navigator, fetch, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, Event, console });
  return { els, window, getSent: () => sent };
};
test('nearby search orders shops and displays matching price results', async () => {
  const { els, window, getSent } = await build(); const shops = await window.findNearbyShops();
  assert.equal(els['nearby-list'].children.length, 2);
  assert.equal(els['nearby-list'].children[0].children[0].textContent, 'Candy Shop');
  assert.equal(els['nearby-list'].children[1].children[3].children.length, 1, 'unsafe website is omitted');
  assert.equal(shops[0].name, 'Candy Shop');
  window.updateNearbyPrice(0, {text:'Online price: $4.00'});
  assert.equal(els['nearby-list'].children[0].children[2].children[0].textContent, 'Online price: $4.00');
  assert.match(String(getSent()[1].body), /confectionery/);
});
test('declined permission is handled without sending location', async () => {
  const { els, window, getSent } = await build({ positionError: { code: 1 } }); await assert.rejects(() => window.findNearbyShops(), /declined/i);
  assert.match(els['nearby-status'].textContent, /declined/i); assert.equal(getSent(), undefined);
});
