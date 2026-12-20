import test from 'node:test';
import assert from 'node:assert/strict';
import { findNutrition } from '../nutrition.js';

const food = (description, calories, extra = {}) => ({
  fdcId: 123, description, dataType: 'SR Legacy',
  foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: calories }], ...extra
});
function mockFetch(map, calls = []) {
  return async url => {
    const term = url.searchParams.get('query');
    calls.push(term);
    if (map[term] === 'error') return { ok: false };
    return { ok: true, json: async () => ({ foods: map[term] || [] }) };
  };
}

test('uses USDA values and returns only lower-calorie choices with source links', async () => {
  const calls = [];
  const result = await findNutrition('chocolate candy', { apiKey: 'test', fetchImpl: mockFetch({
    'chocolate candy': [food('Chocolate candy, milk', 500)],
    'strawberries raw': [food('Strawberries, raw', 32, { fdcId: 456 })],
    'apples raw with skin': [food('Apples, raw, with skin', 52)],
    'grapes raw': [food('Grapes, raw', 600)]
  }, calls) });
  assert.equal(result.status, 'ok');
  assert.equal(result.match.caloriesPer100g, 500);
  assert.deepEqual(result.alternatives.map(item => item.caloriesPer100g), [32, 52]);
  assert.equal(result.alternatives[0].sourceUrl, 'https://fdc.nal.usda.gov/food-details/456/nutrients');
  assert.equal(calls.length, 4);
  assert.match(result.warnings.join(' '), /not automatically mean healthier/);
});

test('does not mistake weak matches, missing kcal, or a milliliter record for reliable data', async () => {
  for (const candidate of [
    food('Chocolate ice cream', 150),
    food('Chocolate candy', 0, { foodNutrients: [] }),
    food('Chocolate candy', 120, { dataType: 'Branded', servingSizeUnit: 'ml' }),
    food('Chocolate candy', 120, { foodNutrients: [{ nutrientId: 1008, unitName: 'kJ', value: 120 }] })
  ]) {
    const result = await findNutrition('chocolate candy', { apiKey: 'test', fetchImpl: mockFetch({ 'chocolate candy': [candidate] }) });
    assert.equal(result.status, 'not_found');
    assert.equal(result.match, null);
  }
});

test('handles missing configuration, service errors, invalid input and partial outages', async () => {
  assert.equal((await findNutrition('candy', { apiKey: '', fetchImpl: async () => ({ok:false}) })).status, 'unavailable');
  assert.equal((await findNutrition('', { apiKey: 'x' })).status, 'invalid');
  assert.equal((await findNutrition('candy', { apiKey: 'x', fetchImpl: mockFetch({ candy: 'error' }) })).status, 'unavailable');
  const partial = await findNutrition('candy', { apiKey: 'x', fetchImpl: mockFetch({ candy: [food('Candy', 400)], 'strawberries raw': 'error' }) });
  assert.equal(partial.status, 'ok');
  assert.match(partial.warnings.join(' '), /temporarily unavailable/);
});

test('falls back to a matching Open Food Facts product when USDA is unavailable', async () => {
  const calls = [];
  const result = await findNutrition('kinder bueno', { apiKey: 'test', fetchImpl: async url => {
    calls.push(url.hostname);
    if (url.hostname === 'api.nal.usda.gov') return { ok: false };
    return {ok:true,json:async()=>({hits:[
      { code:'12345678', product_name:'Kinder Bueno', brands:['xx:kinder'], nutrition_data_per:'100g', nutriments:{'energy-kcal_100g':572} }
    ]})};
  }});
  assert.equal(result.status, 'ok');
  assert.equal(result.match.caloriesPer100g, 572);
  assert.equal(result.match.sourceUrl, 'https://world.openfoodfacts.org/product/12345678');
  assert.deepEqual(calls, ['api.nal.usda.gov','search.openfoodfacts.org']);
  assert.match(result.warnings.join(' '), /community database/);
});

test('does not use missing, mismatched, liquid or invalid community nutrition data', async () => {
  const base = {code:'12345678',product_name:'Kinder Bueno',nutrition_data_per:'100g',nutriments:{'energy-kcal_100g':572}};
  const hits = [
    {...base,product_name:'Kinder Chocolate'},
    {...base,quantity:'250 ml'},
    {...base,nutrition_data_per:'serving'},
    {...base,code:'bad'},
    {...base,nutriments:{'energy-kcal_100g':1200}},
  ];
  const result = await findNutrition('kinder bueno', {apiKey:'',fetchImpl:async()=>({ok:true,json:async()=>({hits})})});
  assert.equal(result.status, 'not_found');
  assert.equal(result.match, null);
});

test('selects a raw banana over dehydrated and overripe foods, regardless of USDA ordering', async () => {
  let bananaSearches = 0;
  const result = await findNutrition('banana', { apiKey: 'test', fetchImpl: async url => {
    const term = url.searchParams.get('query');
    if (term === 'banana') {
      bananaSearches++;
      assert.deepEqual(url.searchParams.getAll('dataType'), ['Foundation', 'SR Legacy']);
      return { ok: true, json: async () => ({foods: [
        food('Bananas, dehydrated, or banana powder', 346),
        food('Bananas, overripe, raw', 89),
        food('Bananas, raw', 89, { fdcId: 456 }),
        food('Peppers, banana, raw', 27)
      ]}) };
    }
    return { ok: true, json: async () => ({foods: []}) };
  }});
  assert.equal(result.status, 'ok');
  assert.equal(result.match.name, 'Bananas, raw');
  assert.equal(result.match.sourceUrl, 'https://fdc.nal.usda.gov/food-details/456/nutrients');
  assert.equal(bananaSearches, 1);
});

test('does not present a banana-flavored product as a banana when generic data is unavailable', async () => {
  const result = await findNutrition('banana', { apiKey: '', fetchImpl: async () => ({
    ok: true, json: async () => ({hits: [{ code:'12345678', product_name:'Banana flavored frozen dessert', brands:['xx:other'], nutrition_data_per:'100g', nutriments:{'energy-kcal_100g':220} }]})
  }) });
  assert.equal(result.status, 'not_found');
  assert.equal(result.match, null);
});

test('still accepts a one-word branded search that matches the brand itself', async () => {
  const result = await findNutrition('snickers', { apiKey: '', fetchImpl: async () => ({
    ok: true, json: async () => ({hits: [{ code:'12345678', product_name:'Snickers milk chocolate bar', brands:['xx:snickers'], nutrition_data_per:'100g', nutriments:{'energy-kcal_100g':488} }]})
  }) });
  assert.equal(result.status, 'ok');
  assert.equal(result.match.name, 'Snickers milk chocolate bar');
});
