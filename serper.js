const tokenize = value => (value.toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?/g) || []);
const normalized = value => tokenize(value).join(' ');

// Explicit aliases keep a marketplace or unrelated merchant from being mistaken for a local chain.
const retailers = [
  { names: ['walmart', 'walmart supercenter', 'walmart neighborhood market'], sources: ['walmart', 'walmart com'], domain: 'walmart.com' },
  { names: ['target', 'target express'], sources: ['target', 'target com'], domain: 'target.com' },
  { names: ['cvs', 'cvs pharmacy'], sources: ['cvs', 'cvs pharmacy', 'cvs com'], domain: 'cvs.com' },
  { names: ['walgreens', 'walgreens pharmacy'], sources: ['walgreens', 'walgreens com'], domain: 'walgreens.com' },
  { names: ['kroger'], sources: ['kroger', 'kroger com'], domain: 'kroger.com' },
  { names: ['safeway'], sources: ['safeway', 'safeway com'], domain: 'safeway.com' },
  { names: ['albertsons'], sources: ['albertsons', 'albertsons com'], domain: 'albertsons.com' },
  { names: ['publix', 'publix supermarket'], sources: ['publix', 'publix com'], domain: 'publix.com' },
  { names: ['wegmans'], sources: ['wegmans', 'wegmans com'], domain: 'wegmans.com' },
  { names: ['shoprite', 'shop rite'], sources: ['shoprite', 'shop rite', 'shoprite com'], domain: 'shoprite.com' },
  { names: ['stop shop', 'stop and shop'], sources: ['stop shop', 'stop and shop', 'stopandshop com'], domain: 'stopandshop.com' },
  { names: ['whole foods', 'whole foods market'], sources: ['whole foods', 'whole foods market', 'wholefoodsmarket com'], domain: 'wholefoodsmarket.com' },
  { names: ['aldi'], sources: ['aldi', 'aldi us'], domain: 'aldi.us' },
  { names: ['costco', 'costco wholesale'], sources: ['costco', 'costco wholesale', 'costco com'], domain: 'costco.com' },
  { names: ['food lion'], sources: ['food lion', 'foodlion com'], domain: 'foodlion.com' },
  { names: ['giant', 'giant food'], sources: ['giant', 'giant food', 'giantfood com'], domain: 'giantfood.com' },
  { names: ['7 eleven'], sources: ['7 eleven', '7 eleven com'], domain: '7-eleven.com' }
];

function listingUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function usdPrice(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^\$\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?$/);
  return match ? Number(match[1].replace(/,/g, '') + '.' + (match[2] || '00')) : null;
}

function matchingTitle(title, words) {
  if (typeof title !== 'string' || !words.length) return false;
  const titleWords = tokenize(title);
  return words.every(word => titleWords.includes(word));
}

async function search(endpoint, body, apiKey, request) {
  const response = await request(`https://google.serper.dev/${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {
    const status = response.status === 429 || response.status === 402 ? 429 : response.status === 401 || response.status === 403 ? 503 : 502;
    throw Object.assign(new Error('Serper search failed.'), { status });
  }
  const data = await response.json();
  if (!data || typeof data !== 'object' || data.error) throw Object.assign(new Error('Serper returned an invalid response.'), { status: 502 });
  return data;
}

// Share the broad product query across nearby shops and concurrent lookups.
const broadSearches = new Map();
async function broadShopping(item, apiKey, request) {
  const key = normalized(item);
  const cacheable = request === globalThis.fetch && apiKey === process.env.SERPER_API_KEY;
  const existing = cacheable && broadSearches.get(key);
  if (existing && Date.now() - existing.at < 10 * 60 * 1000) return existing.promise;
  const promise = search('shopping', { q: item, gl: 'us', hl: 'en', num: 100 }, apiKey, request);
  if (cacheable) {
    if (broadSearches.size >= 100) broadSearches.delete(broadSearches.keys().next().value);
    broadSearches.set(key, { at: Date.now(), promise });
    promise.catch(() => { if (broadSearches.get(key)?.promise === promise) broadSearches.delete(key); });
  }
  return promise;
}

function organicPrice(snippet) {
  if (typeof snippet !== 'string' || /\b(from|starting at|was|regularly|save|up to)\b/i.test(snippet)) return null;
  const amounts = snippet.match(/\$\s*\d[\d,]*(?:\.\d{2})?(?!\d|\.\d)/g) || [];
  return amounts.length === 1 ? usdPrice(amounts[0]) : null;
}

export async function findWithSerper({ store, item, zip }, { apiKey = process.env.SERPER_API_KEY, request = fetch } = {}) {
  if (!apiKey) throw Object.assign(new Error('SERPER_API_KEY is not set.'), { status: 503 });
  const retailer = retailers.find(candidate => candidate.names.includes(normalized(store)));
  const searchName = retailer ? retailer.names[0] : store;
  const words = tokenize(item);
  const data = await search('shopping', { q: `${searchName} ${item}`, gl: 'us', hl: 'en', num: 40 }, apiKey, request);
  const selectMatch = results => (Array.isArray(results) ? results : []).find(result => {
    if (!result || typeof result.source !== 'string') return false;
    const sellerMatches = retailer ? retailer.sources.includes(normalized(result.source)) : normalized(result.source) === normalized(store);
    return sellerMatches && matchingTitle(result.title, words) && listingUrl(result.link) && usdPrice(result.price) !== null;
  });
  let matching = selectMatch(data.shopping);
  if (!matching) {
    try { matching = selectMatch((await broadShopping(item, apiKey, request)).shopping); }
    catch (error) { if (error.status === 429 || error.status === 503) throw error; }
  }
  if (matching) return {
    productName: matching.title.slice(0, 200), store, price: usdPrice(matching.price), currency: 'USD', unitSize: null, sourceUrl: listingUrl(matching.link),
    notes: 'Online search listing; check the source for the exact size, restrictions, local price, and availability.'
  };

  // A retailer's own indexed product page can fill gaps in Shopping results.
  // Only accept a single unambiguous price and a matching title from its official domain.
  if (retailer) {
    let organic;
    try { organic = await search('search', { q: `site:${retailer.domain} ${item}`, gl: 'us', hl: 'en', num: 20 }, apiKey, request); }
    catch (error) { if (error.status === 429 || error.status === 503) throw error; }
    const match = (Array.isArray(organic?.organic) ? organic.organic : []).find(result => {
      const url = listingUrl(result?.link);
      if (!url || !matchingTitle(result.title, words) || organicPrice(result.snippet) === null) return false;
      const hostname = new URL(url).hostname.toLowerCase();
      return hostname === retailer.domain || hostname.endsWith(`.${retailer.domain}`);
    });
    if (match) return {
      productName: match.title.slice(0, 200), store, price: organicPrice(match.snippet), currency: 'USD', unitSize: null, sourceUrl: listingUrl(match.link),
      notes: 'Price found in an indexed retailer page; confirm the current price, size, and local availability at the source.'
    };
  }
  return { productName: item, store, price: null, currency: null, unitSize: null, sourceUrl: null, notes: 'No matching online listing from this seller was found.' };
}
