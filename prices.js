// Search results are treated as untrusted data. Only a matching retailer's own
// product page and an explicitly reported price can be presented to visitors.
import { fetchOpenPrices } from './prices/adapters/openPrices.js';
import { fetchKrogerPrices } from './prices/adapters/kroger.js';

export const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = value => normalize(value).split(' ').filter(Boolean);

const MAX_STORE_ITEMS = 36;
const MAX_PRODUCT_CANDIDATES = 5;
const SERP_CACHE_TTL_MS = 45 * 60 * 1000;
const ADAPTER_TIMEOUT_MS = 5000;

const SEASONAL_TERMS = [
  'christmas', 'holiday', 'valentine', 'valentines', 'easter', 'halloween',
  'thanksgiving', 'hanukkah', 'xmas', 'santa', 'reindeer', 'gingerbread',
  'pumpkin spice', 'peppermint bark', 'advent', 'trick or treat', 'spooky',
  'bunny', 'cupid', 'stocking stuffer', 'snowball', 'snowman', 'ornament',
  'seasonal', 'nutcracker', 'st patrick', 'mardi gras', '4th of july', 'fourth of july'
];

const NICHE_BULK_TERMS = [
  'gift basket', 'party pack', 'bulk case', 'case of', 'pack of 24', 'pack of 36',
  'pack of 48', 'sampler', 'variety tin', 'gift tin', 'corporate gift', 'wholesale'
];

const retailers = [
  [['walmart', 'walmart supercenter', 'walmart neighborhood market'], 'walmart.com'],
  [['target', 'target express'], 'target.com'], [['cvs', 'cvs pharmacy'], 'cvs.com'],
  [['walgreens', 'walgreens pharmacy'], 'walgreens.com'], [['kroger'], 'kroger.com'],
  [['safeway'], 'safeway.com'], [['albertsons'], 'albertsons.com'], [['publix', 'publix supermarket'], 'publix.com'],
  [['wegmans'], 'wegmans.com'], [['shoprite', 'shop rite'], 'shoprite.com'],
  [['stop shop', 'stop and shop'], 'stopandshop.com'], [['whole foods', 'whole foods market'], 'wholefoodsmarket.com'],
  [['aldi'], 'aldi.us'], [['costco', 'costco wholesale'], 'costco.com'], [['food lion'], 'foodlion.com'],
  [['giant', 'giant food'], 'giantfood.com'], [['7 eleven'], '7-eleven.com'], [['king kullen'], 'kingkullen.com']
];

const SAFE_IMAGE_HOSTS = /(?:^|\.)(?:gstatic\.com|googleusercontent\.com|openfoodfacts\.org|walmartimages\.com|scene7\.com|kroger\.com|albertsons-media\.com|walgreens\.com|cvs\.com|wegmans\.com|media-amazon\.com|costco-static\.com|d2lnr5mha7bycj\.cloudfront\.net)$/i;

function urlOf(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}
function sellerHost(shop) {
  const known = retailers.find(([names]) => names.includes(normalize(shop.name)));
  return known?.[1] || urlOf(shop.website)?.hostname.replace(/^www\./, '') || null;
}
function directUrl(value, shop) {
  let url = urlOf(value);
  if (!url) return null;
  if ((url.hostname === 'google.com' || url.hostname === 'www.google.com') && url.pathname === '/url') {
    url = urlOf(url.searchParams.get('url') || url.searchParams.get('q'));
  }
  const host = sellerHost(shop);
  if (!url || !host || !(url.hostname === host || url.hostname.endsWith(`.${host}`))) return null;
  if (url.pathname.length < 5 || /^\/(?:search|s|q|c|category|categories|collections?)(?:\/|$)/i.test(url.pathname) || /(?:-reviews|\/reviews)\/?$/i.test(url.pathname)) return null;
  return url.href;
}
function sameSeller(source, shop) {
  const sourceName = normalize(source), shopName = normalize(shop.name);
  if (!sourceName || !shopName) return false;
  if (sourceName === shopName) return true;
  const match = retailers.find(([names]) => names.includes(shopName));
  if (match) {
    const hostNorm = normalize(match[1]).replace(/\s+com$/, '');
    if (match[0].includes(sourceName) || sourceName === normalize(match[1])) return true;
    if (match[0].some(n => sourceName === n || sourceName.startsWith(`${n} `) || sourceName.endsWith(` ${n}`) || (n.length >= 4 && sourceName.includes(n)))) return true;
    if (hostNorm.length >= 4 && sourceName.includes(hostNorm)) return true;
  }
  return shopName.length >= 4 && (sourceName.startsWith(`${shopName} `) || sourceName.endsWith(` ${shopName}`));
}

export function wordVariants(word) {
  const forms = [word];
  if (/ies$/.test(word) && word.length > 4) forms.push(`${word.slice(0, -3)}y`);
  if (/s$/.test(word) && word.length > 3 && !/(?:ss|us|is)$/.test(word)) forms.push(word.slice(0, -1));
  return forms;
}

export function matchingItem(title, item) {
  const requested = words(item), titleWords = words(title).flatMap(wordVariants);
  return requested.length > 0 && requested.every(word => wordVariants(word).some(form => titleWords.includes(form)));
}

export function hasSeasonalTerm(text) {
  const norm = ` ${normalize(text)} `;
  return SEASONAL_TERMS.some(term => norm.includes(` ${term} `));
}

export function isSeasonalExcluded(title, item) {
  return !hasSeasonalTerm(item) && hasSeasonalTerm(title);
}

export function relevanceScore(title, item) {
  const normTitle = normalize(title);
  const normItem = normalize(item);
  if (!normTitle || !normItem) return 0;
  let score = 0;
  if (normTitle.includes(normItem)) score += 40;
  if (normTitle.startsWith(normItem)) score += 15;
  const reqWords = words(item);
  const titleWords = words(title);
  const titleVariants = new Set(titleWords.flatMap(wordVariants));
  const matched = reqWords.filter(w => wordVariants(w).some(f => titleVariants.has(f))).length;
  score += reqWords.length ? (matched / reqWords.length) * 30 : 0;
  // Slightly prefer concise, mainstream product titles over bloated SEO titles.
  if (titleWords.length > 14) score -= Math.min(10, titleWords.length - 14);
  if (isSeasonalExcluded(title, item)) score -= 100;
  if (!NICHE_BULK_TERMS.some(t => normItem.includes(t)) && NICHE_BULK_TERMS.some(t => normTitle.includes(t))) {
    score -= 20;
  }
  return score;
}

function extractSizeToken(title) {
  const match = String(title || '').match(/\b(\d+(?:\.\d+)?)\s*(oz|fl oz|lb|lbs|g|kg|ct|count|pack|pk)\b/i);
  return match ? `${match[1]}${match[2].toLowerCase().replace(/\s+/g, '')}` : '';
}

function validPrice(value) { return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10000; }
function validPageToken(value) { return typeof value === 'string' && /^[A-Za-z0-9_+=\/-]{1,4096}$/.test(value); }

function explicitPrice(result) {
  if (validPrice(result.extracted_price)) return result.extracted_price;
  const raw = typeof result.price === 'string' ? result.price.trim() : '';
  const match = raw.match(/^(?:from\s*)?(?:US\s*)?\$\s*(\d{1,4}(?:\.\d{2})?)\+?$/i);
  const amount = match ? Number(match[1]) : null;
  return validPrice(amount) ? amount : null;
}

function priceFromSnippet(result, item) {
  const content = String(result.content || '');
  // Reject ambiguous snippets, such as a sale alongside the old price.
  const matches = [...content.matchAll(/\$\s*(\d{1,4}(?:\.\d{2})?)(?!\d|\.\d)/g)];
  if (matches.length !== 1) return null;
  const match = matches[0], amount = Number(match[1]);
  const around = content.slice(Math.max(0, match.index - 100), Math.min(content.length, match.index + 100));
  if (!validPrice(amount) || !matchingItem(around, item) || /\b(?:shipping|delivery|coupon|cashback|savings|off|per\s+(?:oz|lb|ounce|pound)|unit\s+price)\b|\/\s*(?:oz|lb|ounce|pound)\b|\bfrom\s*\$/i.test(around)) return null;
  return amount;
}

function onlineAvailability(offer) {
  const details = Array.isArray(offer?.details_and_offers) ? offer.details_and_offers : [];
  const phrases = details.filter(detail => typeof detail === 'string').map(detail => detail.trim().toLowerCase());
  const available = phrases.includes('in stock online');
  const unavailable = phrases.includes('out of stock online');
  return available === unavailable ? 'unknown' : available ? 'in_stock' : 'out_of_stock';
}

export function safeImage(value) {
  const url = typeof value === 'string' && value.length <= 2000 ? urlOf(value) : null;
  if (!url || !SAFE_IMAGE_HOSTS.test(url.hostname)) return null;
  // Avoid low-resolution Spanish-market placeholder crops.
  if (/front_es\.\d+\.200\.jpg/i.test(url.pathname)) return null;
  return url.href;
}

function empty(shop, item) {
  return {
    store: shop.name,
    productName: item,
    price: null,
    minPrice: null,
    maxPrice: null,
    optionCount: 0,
    items: [],
    currency: null,
    sourceUrl: null,
    imageUrl: null,
    availability: { online: 'unknown', local: 'unknown' },
    notes: 'No direct price found.'
  };
}

function listed(shop, name, price, url, availability = 'unknown', image = null) {
  return {
    store: shop.name,
    productName: String(name || '').slice(0, 200),
    price,
    currency: 'USD',
    sourceUrl: url,
    imageUrl: safeImage(image),
    availability: { online: availability, local: 'unknown' },
    notes: 'Check the retailer for current price and availability.'
  };
}

// Per-store collection helper: deduplicates, excludes seasonal/holiday noise
// unless the user requested it, sorts by relevance then price, keeps up to
// maxItems (default 36), and computes minPrice, maxPrice, optionCount, and
// price (lowest price for backward compatibility and sorting).
export function summarizeStoreOffers(shop, item, rawOffers, { maxItems = MAX_STORE_ITEMS } = {}) {
  if (!Array.isArray(rawOffers) || !rawOffers.length) return empty(shop, item);
  const valid = rawOffers.filter(o => o && validPrice(o.price) && typeof o.sourceUrl === 'string' && o.sourceUrl);
  if (!valid.length) return empty(shop, item);

  // Exclude seasonal/holiday SKUs if the user did not search for them,
  // unless literally every result is seasonal (prevents returning empty when
  // a seasonal item is genuinely the only match).
  const nonSeasonal = valid.filter(o => !isSeasonalExcluded(o.productName, item));
  const pool = nonSeasonal.length ? nonSeasonal : valid;

  // Deduplicate by normalized productName + sourceUrl, AND by normalized
  // productName + price + extracted size token so identical offers across
  // Shopping + product-detail calls collapse cleanly.
  const seenUrlKeys = new Set();
  const seenPriceSizeKeys = new Set();
  const deduped = [];
  for (const offer of pool) {
    const normName = normalize(offer.productName);
    const urlKey = `${normName}|${offer.sourceUrl.split('?')[0].replace(/\/$/, '').toLowerCase()}`;
    const sizeToken = extractSizeToken(offer.productName);
    const priceSizeKey = `${normName}|${offer.price.toFixed(2)}|${sizeToken}`;
    if (seenUrlKeys.has(urlKey) || seenPriceSizeKeys.has(priceSizeKey)) continue;
    seenUrlKeys.add(urlKey);
    seenPriceSizeKeys.add(priceSizeKey);
    deduped.push({
      productName: String(offer.productName || item).slice(0, 200),
      price: offer.price,
      currency: offer.currency || 'USD',
      sourceUrl: offer.sourceUrl,
      imageUrl: safeImage(offer.imageUrl),
      availability: offer.availability || { online: 'unknown', local: 'unknown' },
      notes: offer.notes || 'Check the retailer for current price and availability.',
      _score: relevanceScore(offer.productName, item),
      _seasonal: isSeasonalExcluded(offer.productName, item) ? 1 : 0
    });
  }

  deduped.sort((a, b) => {
    if (a._seasonal !== b._seasonal) return a._seasonal - b._seasonal;
    if (b._score !== a._score) return b._score - a._score;
    return a.price - b.price;
  });

  const kept = deduped.slice(0, maxItems).map(({ _score, _seasonal, ...rest }) => rest);
  if (!kept.length) return empty(shop, item);

  const prices = kept.map(o => o.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const cheapest = kept.find(o => o.price === minPrice) || kept[0];

  return {
    store: shop.name,
    productName: cheapest.productName,
    price: minPrice,
    minPrice,
    maxPrice,
    optionCount: kept.length,
    items: kept,
    currency: 'USD',
    sourceUrl: cheapest.sourceUrl,
    imageUrl: cheapest.imageUrl || kept.find(o => o.imageUrl)?.imageUrl || null,
    availability: cheapest.availability,
    notes: kept.length > 1
      ? `${kept.length} matching options ($${minPrice.toFixed(2)} – $${maxPrice.toFixed(2)}). Check the retailer for current price and availability.`
      : cheapest.notes
  };
}

function sharedCache(ttlMs, now, valueTtl = () => ttlMs) {
  const entries = new Map();
  const peek = key => {
    const previous = entries.get(key);
    if (previous && now() < previous.expiresAt) return previous.value;
    if (previous) entries.delete(key);
    return undefined;
  };
  const get = async (key, load) => {
    const previous = peek(key);
    if (previous) return previous;
    if (entries.size >= 150) entries.delete(entries.keys().next().value);
    const value = Promise.resolve().then(load);
    const entry = { expiresAt: now() + ttlMs, value };
    entries.set(key, entry);
    try {
      const result = await value;
      if (entries.get(key) === entry) entry.expiresAt = now() + valueTtl(result);
      return result;
    } catch (error) {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    }
  };
  get.peek = peek;
  return get;
}

function providerError(status, retryHeader) {
  const code = status === 429 ? 429 : [401, 402, 403, 432, 433].includes(status) ? 503 : 502;
  const retryAfterSeconds = code === 429 ? (retryHeader == null ? 60 : Number(retryHeader)) : undefined;
  return Object.assign(new Error('Search provider unavailable.'), { status: code, retryAfterSeconds });
}

function providerResultTtl(result) {
  if (!result.error) return SERP_CACHE_TTL_MS;
  if (result.error.status !== 429) return 10 * 1000;
  const seconds = Number.isFinite(result.error.retryAfterSeconds) ? result.error.retryAfterSeconds : 60;
  return Math.max(1, Math.min(120, seconds)) * 1000;
}

export function createPriceFinder({
  request = fetch,
  now = Date.now,
  serpKey = () => process.env.SERPAPI_API_KEY,
  tavilyKey = () => process.env.TAVILY_API_KEY,
  openPricesAdapter = fetchOpenPrices,
  krogerAdapter = fetchKrogerPrices,
  maxStoreItems = MAX_STORE_ITEMS,
  maxProductCandidates = MAX_PRODUCT_CANDIDATES
} = {}) {
  // Cache SerpApi at (normalize(item), zip) for 45 minutes so 1 credit feeds all nearby chains.
  const getSerp = sharedCache(SERP_CACHE_TTL_MS, now);
  const getProduct = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getTavily = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);

  async function serpSearch(item, zip, key) {
    const params = new URLSearchParams({ engine: 'google_shopping', q: item, gl: 'us', hl: 'en', num: '100', api_key: key });
    // The provider requires the key as a query parameter. Never log the URL.
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    const noResults = data?.search_metadata?.status === 'Success' &&
      typeof data.error === 'string' && /^Google hasn't returned any results for this query\.?$/i.test(data.error);
    if (!data || (data.error && !noResults) || (data.search_metadata?.status && data.search_metadata.status !== 'Success') || (data.shopping_results !== undefined && !Array.isArray(data.shopping_results))) throw providerError(502);
    return data.shopping_results || [];
  }

  async function tavilySearch(item, key) {
    const response = await request('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: `${item} price buy`, search_depth: 'basic', max_results: 20, include_answer: false, include_raw_content: false }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!Array.isArray(data?.results)) throw providerError(502);
    return data.results;
  }

  async function walmartSearch(item, key) {
    const params = new URLSearchParams({ engine: 'walmart', query: item, api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!data || data.error || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function targetSearch(item, key) {
    const params = new URLSearchParams({ engine: 'target', q: item, api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!data || data.error || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  function extractDedicatedPrice(result) {
    const candidates = [
      result?.primary_offer?.offer_price,
      result?.price?.current_retail,
      result?.price?.extracted_price,
      result?.price?.extracted,
      result?.extracted_price,
      typeof result?.price === 'number' ? result.price : null
    ];
    for (const c of candidates) if (validPrice(c)) return c;
    const raw = typeof result?.price === 'string'
      ? result.price
      : (result?.price?.raw || result?.price?.formatted_current_price || '');
    const match = String(raw).match(/\$\s*(\d{1,4}(?:\.\d{2})?)/);
    return match && validPrice(Number(match[1])) ? Number(match[1]) : null;
  }

  async function productSearch(candidate, key) {
    const params = new URLSearchParams({ engine: 'google_product', gl: 'us', hl: 'en', api_key: key });
    if (validPageToken(candidate.immersive_product_page_token)) params.set('page_token', candidate.immersive_product_page_token);
    else params.set('product_id', candidate.product_id);
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!data || data.error || (data.product_results !== undefined && (typeof data.product_results !== 'object' || !data.product_results))) throw providerError(502);
    return data.product_results || {};
  }

  return async ({ item, stores, zip = '', availabilityOnly = false, bypassCache = false }) => {
    const serp = serpKey(), tavily = availabilityOnly ? '' : tavilyKey();
    if (!serp && !tavily) throw Object.assign(new Error('Price service is not configured.'), { status: 503 });

    const cleanZip = String(zip || '').trim().slice(0, 5);
    const itemKey = normalize(item);
    const serpCacheKey = `${itemKey}|${cleanZip}`;
    let shopping = [], web = [], serpError, tavilyError, serpOK = false, tavilyOK = false;

    // Collect per-store offers into arrays (never collapse to [0] early!).
    const offersByStore = stores.map(() => []);

    // Fire zero-key / optional direct store adapters in parallel with short timeout.
    const adapterPromises = stores.map(shop =>
      Promise.allSettled([
        openPricesAdapter({ shop, item, matchingItem, request, timeoutMs: ADAPTER_TIMEOUT_MS }),
        krogerAdapter({ shop, item, zip: cleanZip, matchingItem, request, now, timeoutMs: ADAPTER_TIMEOUT_MS })
      ])
    );

    if (serp) {
      try {
        shopping = await (bypassCache ? serpSearch(item, cleanZip, serp) : getSerp(serpCacheKey, () => serpSearch(item, cleanZip, serp)));
        serpOK = true;
      } catch (error) { serpError = error; }
    }

    // 1) Collect ALL matching direct offers from Shopping results per store.
    const googleShoppingUrl = (value) => {
      const url = urlOf(value);
      if (!url) return null;
      const host = url.hostname.toLowerCase();
      if ((host === 'www.google.com' || host === 'google.com' || host === 'shopping.google.com') &&
          (url.pathname.startsWith('/shopping/') || (url.pathname === '/search' && url.searchParams.get('tbm') === 'shop'))) {
        return url.href;
      }
      return null;
    };
    const addShoppingMatches = (results, targetIndexes) => {
      for (const index of targetIndexes) {
        const shop = stores[index];
        for (const result of results) {
          if (!sameSeller(result.source, shop) || !matchingItem(result.title, item)) continue;
          const price = explicitPrice(result);
          const url = directUrl(result.link, shop) || directUrl(result.product_link, shop) || googleShoppingUrl(result.product_link) || googleShoppingUrl(result.link);
          if (price && url) {
            offersByStore[index].push(listed(shop, result.title, price, url, onlineAvailability(result), result.thumbnail));
          }
        }
      }
    };
    addShoppingMatches(shopping, stores.map((_, i) => i));

    // 1a) Dedicated SerpApi engines for Walmart & Target (returns full category lists per store).
    if (serp) {
      const walmartIndexes = [], targetIndexes = [];
      stores.forEach((shop, index) => {
        const chainKey = normalize(shop.name);
        if (chainKey.includes('walmart')) walmartIndexes.push(index);
        else if (chainKey.includes('target')) targetIndexes.push(index);
      });

      const dedicatedTasks = [];
      if (walmartIndexes.length) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? walmartSearch(item, serp) : getSerp(`${itemKey}|engine:walmart`, () => walmartSearch(item, serp)));
            for (const index of walmartIndexes) {
              const shop = stores[index];
              for (const r of results) {
                if (!matchingItem(r.title, item)) continue;
                const price = extractDedicatedPrice(r);
                const url = urlOf(r.product_page_url)?.href || null;
                const avail = r.out_of_stock === true ? 'out_of_stock' : r.out_of_stock === false ? 'in_stock' : 'unknown';
                if (price && url) {
                  offersByStore[index].push(listed(shop, r.title, price, url, avail, r.thumbnail));
                }
              }
            }
          } catch {}
        })());
      }
      if (targetIndexes.length) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? targetSearch(item, serp) : getSerp(`${itemKey}|engine:target`, () => targetSearch(item, serp)));
            for (const index of targetIndexes) {
              const shop = stores[index];
              for (const r of results) {
                if (!matchingItem(r.title, item)) continue;
                const price = extractDedicatedPrice(r);
                const fallbackUrl = r.tcin ? `https://www.target.com/p/-/A-${r.tcin}` : null;
                const url = urlOf(r.link)?.href || urlOf(fallbackUrl)?.href || null;
                const image = r.thumbnail || r.main_image || (Array.isArray(r.images) ? r.images[0] : null);
                if (price && url) {
                  offersByStore[index].push(listed(shop, r.title, price, url, 'unknown', image));
                }
              }
            }
          } catch {}
        })());
      }
      if (dedicatedTasks.length) await Promise.allSettled(dedicatedTasks);
    }

    // 1b) If a major chain in this batch has <2 direct hits, do one cached retailer-scoped query (num=100).
    if (serpOK && serp) {
      const missingByChain = new Map();
      stores.forEach((shop, index) => {
        if (offersByStore[index].length >= 2) return;
        const chainKey = normalize(shop.name);
        if (!retailers.some(([names]) => names.includes(chainKey))) return;
        if (!missingByChain.has(chainKey)) missingByChain.set(chainKey, { name: shop.name, indexes: [] });
        missingByChain.get(chainKey).indexes.push(index);
      });
      await Promise.allSettled([...missingByChain.entries()].slice(0, 4).map(async ([chainKey, group]) => {
        const scopedQuery = `${item} ${group.name}`;
        const scopedKey = `${itemKey}|chain:${chainKey}`;
        try {
          const scopedResults = await (bypassCache ? serpSearch(scopedQuery, '', serp) : getSerp(scopedKey, () => serpSearch(scopedQuery, '', serp)));
          addShoppingMatches(scopedResults, group.indexes);
        } catch {}
      }));
    }

    // 2) Multi-SKU bottleneck fix: fetch top 3-5 DISTINCT matching Shopping products
    //    (excluding seasonal/holiday terms unless requested), and merge ALL offers
    //    across every matching store in this batch.
    if (serpOK && shopping.length) {
      const seenProductKeys = new Set();
      const eligibleCandidates = shopping.filter(result => {
        if (!matchingItem(result.title, item)) return false;
        const hasId = (typeof result.product_id === 'string' && /^\d{1,32}$/.test(result.product_id)) ||
          validPageToken(result.immersive_product_page_token);
        if (!hasId) return false;
        const fromNearby = stores.some(shop => sameSeller(result.source, shop));
        // Always include multi-source products or products from nearby sellers.
        return result.multiple_sources || fromNearby;
      });

      // Prefer non-seasonal products when query isn't seasonal.
      const nonSeasonalCandidates = eligibleCandidates.filter(r => !isSeasonalExcluded(r.title, item));
      const candidatePool = nonSeasonalCandidates.length ? nonSeasonalCandidates : eligibleCandidates;

      candidatePool.sort((a, b) => {
        const scoreDiff = relevanceScore(b.title, item) - relevanceScore(a.title, item);
        const multiDiff = Number(Boolean(b.multiple_sources)) - Number(Boolean(a.multiple_sources));
        if (multiDiff !== 0) return multiDiff;
        return scoreDiff;
      });

      const topCandidates = [];
      for (const candidate of candidatePool) {
        const idKey = validPageToken(candidate.immersive_product_page_token)
          ? `tok:${candidate.immersive_product_page_token}`
          : `id:${candidate.product_id}`;
        const titleKey = `title:${normalize(candidate.title)}`;
        if (seenProductKeys.has(idKey) || seenProductKeys.has(titleKey)) continue;
        seenProductKeys.add(idKey);
        seenProductKeys.add(titleKey);
        topCandidates.push({ candidate, idKey });
        if (topCandidates.length >= maxProductCandidates) break;
      }

      if (topCandidates.length) {
        const productSettled = await Promise.allSettled(
          topCandidates.map(({ candidate, idKey }) => {
            const pKey = `${serpCacheKey}|${idKey}`;
            const priorProduct = bypassCache ? undefined : getProduct.peek(pKey);
            const loadProduct = async () => {
              try { return { data: await productSearch(candidate, serp) }; }
              catch (error) { return { error }; }
            };
            return priorProduct || (bypassCache ? loadProduct() : getProduct(pKey, loadProduct));
          })
        );

        for (const outcome of productSettled) {
          if (outcome.status !== 'fulfilled') {
            serpError = serpError || outcome.reason;
            continue;
          }
          const product = outcome.value;
          if (product?.error) {
            serpError = serpError || product.error;
            continue;
          }
          const data = product?.data;
          if (data && matchingItem(data.title, item) && Array.isArray(data.stores)) {
            const fallbackThumb = Array.isArray(data.thumbnails) ? data.thumbnails[0] : null;
            stores.forEach((shop, index) => {
              for (const offer of data.stores) {
                if (!sameSeller(offer.name, shop)) continue;
                const offerTitle = offer.title || data.title;
                if (!matchingItem(offerTitle, item)) continue;
                const price = explicitPrice(offer);
                const url = directUrl(offer.link, shop);
                if (price && url) {
                  offersByStore[index].push(listed(shop, offerTitle, price, url, onlineAvailability(offer), offer.thumbnail || fallbackThumb));
                }
              }
            });
          }
        }
      }
    }

    // 3) Tavily fallback when any store still has no offers.
    if (tavily && offersByStore.some(list => list.length === 0)) {
      try {
        const result = await getTavily(itemKey, async () => {
          try { return { data: await tavilySearch(item, tavily) }; }
          catch (error) { return { error }; }
        });
        if (result.error) throw result.error;
        web = result.data;
        tavilyOK = true;
      } catch (error) { tavilyError = error; }
    }

    // Merge Tavily snippet matches.
    stores.forEach((shop, index) => {
      for (const result of web) {
        if (!matchingItem(result.title, item)) continue;
        const url = directUrl(result.url, shop);
        const price = priceFromSnippet(result, item);
        if (url && price) offersByStore[index].push(listed(shop, result.title, price, url));
      }
    });

    // 4) Merge per-store adapter results (Open Prices + Kroger API).
    const adapterResults = await Promise.all(adapterPromises);
    adapterResults.forEach((settledPair, index) => {
      for (const settled of settledPair) {
        if (settled.status === 'fulfilled' && Array.isArray(settled.value)) {
          offersByStore[index].push(...settled.value);
        }
      }
    });

    const anyOffers = offersByStore.some(list => list.length > 0);
    if (availabilityOnly && serpError && !offersByStore.some(list => list.some(o => o?.availability?.online && o.availability.online !== 'unknown'))) {
      throw serpError;
    }
    if ((!serpOK || ((serpError || tavilyError) && !anyOffers)) && !tavilyOK && !anyOffers) {
      throw tavilyError || serpError || Object.assign(new Error('No provider available.'), { status: 503 });
    }

    return stores.map((shop, index) => summarizeStoreOffers(shop, item, offersByStore[index], { maxItems: maxStoreItems }));
  };
}
