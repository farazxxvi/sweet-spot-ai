import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class Element {
  constructor(tag = '') { this.tag = tag; this.children = []; this.listeners = {}; this.value = ''; this.textContent = ''; this.hidden = false; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  append(...elements) { this.children.push(...elements); }
  replaceChildren() { this.children = []; }
}

test('renders the matching nutrition result and its Open Food Facts source', async () => {
  const ids = ['#nutrition-form','#nutrition-query','#nutrition-submit','#nutrition-status','#nutrition-results'];
  const els = Object.fromEntries(ids.map(id => [id, new Element()]));
  els['#nutrition-form'].reportValidity = () => true;
  els['#nutrition-query'].value = 'Kinder Bueno';
  const document = { querySelector: id => els[id], createElement: tag => new Element(tag) };
  const match = {name:'Kinder Bueno',brand:'Kinder',caloriesPer100g:572,sourceUrl:'https://world.openfoodfacts.org/product/03214747'};
  const fetch = async () => ({ok:true,json:async()=>({match,alternatives:[],warnings:['Check the label.']})});
  const code = await readFile(new URL('../public/nutrition-ui.js', import.meta.url), 'utf8');
  vm.runInNewContext(code,{document,window:{SWEET_TREAT_API_BASE:'https://api.example'},location:{hostname:'localhost'},fetch,URL});
  await els['#nutrition-form'].listeners.submit({preventDefault(){}});
  const card = els['#nutrition-results'].children[0].children[0];
  const source = card.children.find(element => element.tag === 'a');
  assert.equal(source.textContent, 'View Open Food Facts source');
  assert.equal(source.href, match.sourceUrl);
  assert.match(els['#nutrition-status'].textContent, /Possible match/);
  assert.equal(els['#nutrition-submit'].disabled, false);
});
