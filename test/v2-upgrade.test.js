import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPriceFinder,
  matchingItem,
  isSeasonalExcluded,
  relevanceScore,
  safeImage,
  summarizeStoreOffers
} from '../prices.js';
import { findWithGroq } from '../groq.js';
import { fetchOpenPrices, pickOpenFoodFactsImage } from '../prices/adapters/openPrices.js';
import { fetchKrogerPrices, isKrogerBanner, _resetKrogerTokenCache } from '../prices/adapters/kroger.js';
import { buildProviderChain, getSearchCapableProviders, findRecommendationWithFallback } from '../ai.js';

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers }
  });
}

test('plural normalization matches cookies/cookie and candies/candy', () => {
  assert.equal(matchingItem('Oreo Chocolate Sandwich Cookie 14.3 oz', 'cookies'), true);
  assert.equal(matchingItem('Oreo Cookies Family Size', 'cookie'), true);
  assert.equal(matchingItem('Assorted Gummy Candy Bag', 'candies'), true);
  assert.equal(matchingItem('Sour Candies Variety Bag', 'candy'), true);
  assert.equal(matchingItem('Chocolate Chip Cookie Dough', 'brownies'), false);
});

test('seasonal/holiday SKUs are excluded unless user searches for them', () => {
  assert.equal(isSeasonalExcluded("Tate's Bake Shop Christmas Cookies", 'cookies'), true);
  assert.equal(isSeasonalExcluded("Holiday Oreo Cookies Limited Edition", 'cookies'), true);
  assert.equal(isSeasonalExcluded("Valentine's Sugar Cookies", 'cookies'), true);
  assert.equal(isSeasonalExcluded("Tate's Bake Shop Christmas Cookies", 'christmas cookies'), false);
  assert.equal(isSeasonalExcluded("Chips Ahoy Original Chocolate Chip Cookies", 'cookies'), false);

  const shop = { name: 'Target', website: 'https://www.target.com' };
  const summary = summarizeStoreOffers(shop, 'cookies', [
    { productName: "Tate's Christmas Cookies", price: 6.99, sourceUrl: 'https://www.target.com/p/tates-xmas' },
    { productName: 'Oreo Original Cookies 14.3 oz', price: 3.99, sourceUrl: 'https://www.target.com/p/oreo-orig' },
    { productName: 'Chips Ahoy Chocolate Chip Cookies 13 oz', price: 4.49, sourceUrl: 'https://www.target.com/p/chips-ahoy' }
  ]);
  assert.equal(summary.optionCount, 2);
  assert.equal(summary.minPrice, 3.99);
  assert.equal(summary.maxPrice, 4.49);
  assert.equal(summary.items.some(i => /christmas/i.test(i.productName)), false);
});

test('relevanceScore ranks mainstream cookies above seasonal or bulk packs', () => {
  const mainstream = relevanceScore('Oreo Original Chocolate Sandwich Cookies 14.3 oz', 'cookies');
  const bulk = relevanceScore('Cookies Bulk Case Gift Basket Party Pack of 36', 'cookies');
  const seasonal = relevanceScore("Tate's Christmas Holiday Cookies Tin", 'cookies');
  assert.ok(mainstream > bulk);
  assert.ok(mainstream > seasonal);
});

test('summarizeStoreOffers deduplicates and preserves up to 36 items with full price range', () => {
  const shop = { name: 'Walmart', website: 'https://www.walmart.com' };
  const offers = [];
  for (let i = 1; i <= 40; i++) {
    offers.push({
      productName: `Classic Cookies Pack ${i} (${8 + (i % 6)} oz)`,
      price: Number((2 + i * 0.25).toFixed(2)),
      sourceUrl: `https://www.walmart.com/ip/cookies-${i}`
    });
  }
  // Exact URL duplicate + exact price/size duplicate should collapse.
  offers.push({
    productName: 'Classic Cookies Pack 1 (9 oz)',
    price: 2.25,
    sourceUrl: 'https://www.walmart.com/ip/cookies-1?ref=dup'
  });

  const summary = summarizeStoreOffers(shop, 'cookies', offers);
  assert.equal(summary.optionCount, 36);
  assert.equal(summary.items.length, 36);
  assert.equal(summary.minPrice, 2.25);
  assert.equal(summary.price, 2.25);
  assert.ok(summary.maxPrice > summary.minPrice);
  assert.equal(summary.items.length, summary.optionCount);
});

test('createPriceFinder merges top multiple Shopping products and shares (item, zip) cache', async () => {
  let serpShoppingCalls = 0;
  let serpProductCalls = 0;
  const mockFetch = async url => {
    const parsed = new URL(url);
    const engine = parsed.searchParams.get('engine');
    if (engine === 'google_shopping') {
      serpShoppingCalls++;
      return jsonResponse({
        search_metadata: { status: 'Success' },
        shopping_results: [
          {
            title: "Tate's Christmas Cookies Holiday Tin",
            product_id: '100',
            multiple_sources: true,
            source: 'Target'
          },
          {
            title: 'Oreo Original Chocolate Sandwich Cookies 14.3 oz',
            product_id: '101',
            multiple_sources: true,
            source: 'Target'
          },
          {
            title: 'Chips Ahoy Original Cookies 13 oz',
            product_id: '102',
            multiple_sources: true,
            source: 'Walmart'
          },
          {
            title: 'Nutter Butter Peanut Butter Cookies 16 oz',
            product_id: '103',
            multiple_sources: true,
            source: 'Walmart'
          }
        ]
      });
    }
    if (engine === 'google_product') {
      serpProductCalls++;
      const pid = parsed.searchParams.get('product_id');
      if (pid === '101') {
        return jsonResponse({
          product_results: {
            title: 'Oreo Original Chocolate Sandwich Cookies 14.3 oz',
            stores: [
              { name: 'Target', price: '$3.49', extracted_price: 3.49, link: 'https://www.target.com/p/oreo-14oz', details_and_offers: ['In stock online'] },
              { name: 'Walmart', price: '$3.28', extracted_price: 3.28, link: 'https://www.walmart.com/ip/oreo-14oz' }
            ]
          }
        });
      }
      if (pid === '102') {
        return jsonResponse({
          product_results: {
            title: 'Chips Ahoy Original Cookies 13 oz',
            stores: [
              { name: 'Target', price: '$4.99', extracted_price: 4.99, link: 'https://www.target.com/p/chips-ahoy-13oz' },
              { name: 'Walmart', price: '$4.58', extracted_price: 4.58, link: 'https://www.walmart.com/ip/chips-ahoy-13oz' }
            ]
          }
        });
      }
      if (pid === '103') {
        return jsonResponse({
          product_results: {
            title: 'Nutter Butter Peanut Butter Cookies 16 oz',
            stores: [
              { name: 'Target', price: '$5.79', extracted_price: 5.79, link: 'https://www.target.com/p/nutter-butter-16oz' }
            ]
          }
        });
      }
      return jsonResponse({ product_results: { title: "Tate's Christmas Cookies", stores: [] } });
    }
    return jsonResponse({}, 404);
  };

  const finder = createPriceFinder({
    request: mockFetch,
    serpKey: () => 'test-serp-key',
    tavilyKey: () => '',
    openPricesAdapter: async () => [],
    krogerAdapter: async () => []
  });

  const first = await finder({
    item: 'cookies',
    zip: '11777',
    stores: [
      { name: 'Target', website: 'https://www.target.com' },
      { name: 'Walmart', website: 'https://www.walmart.com' }
    ]
  });

  // Should hit 3 distinct non-seasonal products (101, 102, 103), NOT seasonal 100!
  assert.equal(serpShoppingCalls, 1);
  assert.equal(serpProductCalls, 3);

  const target = first.find(s => s.store === 'Target');
  assert.equal(target.optionCount, 3);
  assert.equal(target.minPrice, 3.49);
  assert.equal(target.maxPrice, 5.79);
  assert.equal(target.price, 3.49);

  // Second batch for the SAME (item, zip) should reuse cached SerpApi results (0 extra credits!)
  await finder({
    item: 'Cookies',
    zip: '11777',
    stores: [{ name: 'Walmart', website: 'https://www.walmart.com' }]
  });
  assert.equal(serpShoppingCalls, 1);
  assert.equal(serpProductCalls, 3);
});

test('safeImage enforces HTTPS allowlist and blocks low-res front_es crops', () => {
  assert.equal(safeImage('http://i5.walmartimages.com/asr/test.jpg'), null);
  assert.equal(safeImage('https://user:pass@i5.walmartimages.com/asr/test.jpg'), null);
  assert.equal(safeImage('https://images.openfoodfacts.org/images/products/123/front_es.3.200.jpg'), null);
  assert.equal(safeImage('https://evil.example.com/cookie.jpg'), null);
  assert.equal(
    safeImage('https://images.openfoodfacts.org/images/products/123/front_en.12.400.jpg'),
    'https://images.openfoodfacts.org/images/products/123/front_en.12.400.jpg'
  );
  assert.equal(
    safeImage('https://i5.walmartimages.com/asr/oreo.jpg'),
    'https://i5.walmartimages.com/asr/oreo.jpg'
  );
  assert.equal(
    pickOpenFoodFactsImage({
      selected_images: { front: { display: { en: 'https://images.openfoodfacts.org/images/products/1/front_en.1.400.jpg' } } },
      image_front_small_url: 'https://images.openfoodfacts.org/images/products/1/front_es.1.200.jpg'
    }),
    'https://images.openfoodfacts.org/images/products/1/front_en.1.400.jpg'
  );
});

test('openPrices adapter returns [] without OSM ID and maps USD rows when present', async () => {
  assert.deepEqual(await fetchOpenPrices({ shop: { name: 'Target' }, item: 'cookies', matchingItem }), []);

  const items = await fetchOpenPrices({
    shop: { name: 'Target', osmId: '123456', osmType: 'NODE' },
    item: 'cookies',
    matchingItem,
    request: async () => jsonResponse({
      items: [
        {
          currency: 'USD',
          price: 4.29,
          product_name: 'Oreo Cookies',
          product_code: '0044000032029',
          product: {
            selected_images: { front: { display: { en: 'https://images.openfoodfacts.org/images/products/004/front_en.1.400.jpg' } } }
          }
        },
        { currency: 'EUR', price: 3.5, product_name: 'Oreo Cookies', product_code: '0044000032029' }
      ]
    })
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].price, 4.29);
  assert.equal(items[0].sourceUrl, 'https://world.openfoodfacts.org/product/0044000032029');
});

test('kroger adapter silently skips when unconfigured or non-Kroger banner', async () => {
  assert.equal(isKrogerBanner('Target'), false);
  assert.equal(isKrogerBanner('Ralphs'), true);
  assert.equal(isKrogerBanner('Kroger'), true);
  assert.deepEqual(await fetchKrogerPrices({ shop: { name: 'Kroger' }, item: 'cookies', clientId: '', clientSecret: '' }), []);

  _resetKrogerTokenCache();
  const items = await fetchKrogerPrices({
    shop: { name: 'Kroger' },
    item: 'cookies',
    zip: '45202',
    clientId: 'id',
    clientSecret: 'sec',
    matchingItem,
    request: async url => {
      if (url.includes('/oauth2/token')) return jsonResponse({ access_token: 'tok', expires_in: 1800 });
      if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400441' }] });
      return jsonResponse({
        data: [
          {
            description: 'Oreo Chocolate Sandwich Cookies',
            upc: '0004400003202',
            items: [{ size: '14.3 oz', price: { regular: 4.99, promo: 3.99 }, inventory: { stockLevel: 'HIGH' } }],
            images: [{ perspective: 'front', sizes: [{ size: 'large', url: 'https://www.kroger.com/product/images/large/front/0004400003202' }] }]
          }
        ]
      });
    }
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].price, 3.99);
  assert.equal(items[0].availability.online, 'in_stock');
});

test('groq.js supports plural normalization and multi-item items[] output', async () => {
  const results = await findWithGroq(
    { item: 'cookies', stores: [{ name: 'Target', website: 'https://www.target.com' }] },
    {
      apiKey: 'groq-test',
      request: async () => jsonResponse({
        choices: [{
          message: {
            content: JSON.stringify({
              results: [{
                store: 'Target',
                items: [
                  { productName: 'Oreo Original Cookie 14.3 oz', price: 3.99, currency: 'USD', sourceUrl: 'https://www.target.com/p/oreo-14oz' },
                  { productName: 'Chips Ahoy Cookies 13 oz', price: 5.49, currency: 'USD', sourceUrl: 'https://www.target.com/p/chips-ahoy' },
                  { productName: "Tate's Christmas Cookies", price: 6.99, currency: 'USD', sourceUrl: 'https://www.target.com/p/tates-xmas' }
                ]
              }]
            })
          }
        }]
      })
    }
  );
  assert.equal(results[0].optionCount, 2);
  assert.equal(results[0].minPrice, 3.99);
  assert.equal(results[0].maxPrice, 5.49);
  assert.equal(results[0].price, 3.99);
});

test('ai.js falls back across providers on 429/500 and filters search-capable providers', async () => {
  const env = {
    GROQ_API_KEY: 'g',
    GEMINI_API_KEY: 'gem',
    CF_ACCOUNT_ID: 'acct',
    CF_API_TOKEN: 'cftok',
    OPENROUTER_API_KEY: 'or',
    SAMBANOVA_API_KEY: 'sn'
  };
  assert.deepEqual(
    buildProviderChain(env).map(p => p.id),
    ['groq', 'gemini', 'cloudflare', 'openrouter', 'sambanova']
  );
  assert.deepEqual(
    getSearchCapableProviders(env).map(p => p.id),
    ['groq', 'gemini']
  );

  const called = [];
  const pick = await findRecommendationWithFallback(
    { craving: 'something peanut butter', candidates: ['Snickers', 'Twix'] },
    {
      env,
      request: async url => {
        if (url.includes('groq.com')) { called.push('groq'); return jsonResponse({}, 429); }
        if (url.includes('googleapis.com')) { called.push('gemini'); return jsonResponse({}, 503); }
        if (url.includes('cloudflare.com')) {
          called.push('cloudflare');
          return jsonResponse({ choices: [{ message: { content: '{"recommendation":"Snickers"}' } }] });
        }
        throw new Error('Should not reach later provider');
      }
    }
  );
  assert.equal(pick, 'Snickers');
  assert.deepEqual(called, ['groq', 'gemini', 'cloudflare']);
});
