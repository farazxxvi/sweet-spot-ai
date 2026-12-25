
/* SS_NOISE_DOMAINS_V20 */
const SS_NOISE_URL_RE = /(?:\/blog\/|\/recipes?\/|\/news\/|\/article|\/review|\/wiki|allrecipes\.com|foodnetwork\.com|delish\.com|epicurious\.com|seriouseats\.com|reddit\.com|youtube\.com|pinterest\.com|tiktok\.com|wikipedia\.org)/i;
function isNoiseResultUrl(url) { return SS_NOISE_URL_RE.test(String(url || '')); }

// Search results are treated as untrusted data. Only a matching retailer's own
// product page and an explicitly reported price can be presented to visitors.
import { fetchOpenPrices } from './prices/adapters/openPrices.js';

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
  [['amazon', 'amazon fresh', 'amazon.com'], 'amazon.com'],
  [['ebay', 'ebay.com'], 'ebay.com'],
  [['uber eats', 'ubereats'], 'ubereats.com'],
  [['bjs', 'bj s', 'bjs wholesale', 'bj s wholesale club'], 'bjs.com'],
  [['sams club', 'sam s club'], 'samsclub.com'],
  [['target', 'target express'], 'target.com'], [['cvs', 'cvs pharmacy'], 'cvs.com'],
  [['walgreens', 'walgreens pharmacy'], 'walgreens.com'], [['kroger'], 'kroger.com'],
  [['safeway'], 'safeway.com'], [['albertsons'], 'albertsons.com'], [['publix', 'publix supermarket'], 'publix.com'],
  [['wegmans'], 'wegmans.com'], [['shoprite', 'shop rite'], 'shoprite.com'],
  [['stop shop', 'stop and shop'], 'stopandshop.com'], [['whole foods', 'whole foods market'], 'wholefoodsmarket.com'],
  [['aldi'], 'aldi.us'], [['costco', 'costco wholesale'], 'costco.com'], [['food lion'], 'foodlion.com'],
  [['giant', 'giant food'], 'giantfood.com'], [['7 eleven'], '7-eleven.com'], [['king kullen'], 'kingkullen.com']
];

const SAFE_IMAGE_HOSTS = /(?:^|\.)(?:gstatic\.com|googleusercontent\.com|openfoodfacts\.org|walmartimages\.com|scene7\.com|kroger\.com|albertsons-media\.com|walgreens\.com|cvs\.com|wegmans\.com|media-amazon\.com|images-na\.ssl-images-amazon\.com|ebayimg\.com|tb-static\.uber\.com|costco-static\.com|d2lnr5mha7bycj\.cloudfront\.net)$/i;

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

function matchedDomainUrl(value, domain) {
  let url = urlOf(value);
  if (!url) return null;
  if ((url.hostname === 'google.com' || url.hostname === 'www.google.com') && url.pathname === '/url') {
    url = urlOf(url.searchParams.get('url') || url.searchParams.get('q'));
  }
  const target = String(domain || '').toLowerCase();
  if (!url || !target || !(url.hostname === target || url.hostname.endsWith(`.${target}`))) return null;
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

function priceFromSnippet(text) {
  if (text && typeof text === 'object' && isNoiseResultUrl(text.url || text.link)) return null;
  const s = typeof text === 'object' && text !== null
    ? [text.title, text.snippet, text.content, text.description, text.text, text.raw_content, text.price].filter(Boolean).join(' ')
    : String(text || '');
  const beforeRe = /(?:[\(\[]\s*)?(?:\b(?:save|off|coupon|cashback|rebate|minimum|min|over|threshold|fee|shipping|delivery|unit\s+price|price\s+per|cost\s+per|avg\.?)\s*[:\-]?\s*)$/i;
  const afterRe = /^\$\s*\d{1,4}(?:\.\d{1,2})?\s*(?:\/\s*(?:fl\.?\s*oz|fluid\s+ounces?|oz|ounces?|lb|lbs|pounds?|ct|count|ea|each|unit|serving|servings|pack|pk|g|kg|ml|l|liters?|litres?)\b|per\s+(?:fl\.?\s*oz|fluid\s+ounces?|oz|ounces?|lb|lbs|pounds?|ct|count|ea|each|unit|serving|servings|pack|pk|g|kg|ml|l|liters?|litres?)\b|a\s+pound\b|an\s+ounce\b|fl\.?\s*oz\.?\b|each\b|cents?\b|¢|off\b|back\b|shipping\b|delivery\b|minimum\b)/i;
  const nearUnitRe = /(?:\/\s*(?:fl\.?\s*oz|oz|ct|ea|each|lb|unit|serving|g|kg|ml|l)\b|per\s+(?:fl\.?\s*oz|oz|ounce|lb|pound|count|each|unit|serving)\b|unit\s+price|¢\s*\/\s*oz)/i;
  const re = /\$\s*(\d{1,4}(?:\.\d{1,2})?)/g;
  const hits = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const amt = parseFloat(m[1]);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 500) continue;
    const before = s.slice(Math.max(0, m.index - 28), m.index);
    const after = s.slice(m.index, m.index + m[0].length + 32);
    if (beforeRe.test(before) || afterRe.test(after)) continue;
    const win = s.slice(Math.max(0, m.index - 12), m.index + m[0].length + 28);
    if (amt < 0.75 && nearUnitRe.test(win)) continue;
    hits.push(amt);
  }
  return hits.length ? hits[0] : null;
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

const TEMP_RATE_LIMIT_RE = /rate[\s_-]?limit|too many requests|per\s+(?:second|minute|hour)|\bqps\b/i; const MONTHLY_QUOTA_RE = /out of credits|no credits|insufficient credits|quota exceeded|quota exhausted|searches are exhausted|monthly quota|monthly limit|plan limit reached|credits exhausted/i; function providerError(status, retryHeader, extra) {
  const rawStatus = Number(status || 0); const rawMsg = String(extra?.message || ''); const isMonthlyQuota = [402, 432, 433].includes(rawStatus) || (!TEMP_RATE_LIMIT_RE.test(rawMsg) && MONTHLY_QUOTA_RE.test(rawMsg)); const code = rawStatus === 429 ? 429 : [401, 402, 403, 432, 433].includes(rawStatus) ? 503 : 502;
  const retryAfterSeconds = code === 429 ? (retryHeader == null ? 60 : Number(retryHeader)) : undefined;
  const msg = isMonthlyQuota ? 'Search provider monthly quota exhausted.' : (extra?.message || 'Search provider unavailable.'); return Object.assign(new Error(msg), { status: code, rawStatus, isMonthlyQuota, retryAfterSeconds });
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
  hasDataKey = () => process.env.HASDATA_API_KEY,
  brightDataKey = () => process.env.BRIGHTDATA_API_KEY,
  brightDataZone = () => process.env.BRIGHTDATA_SERP_ZONE || 'serp_api1',
  tavilyKey = () => process.env.TAVILY_API_KEY,
  exaKey = () => process.env.EXA_API_KEY,
  zenserpKey = () => process.env.ZENSERP_API_KEY,
  openPricesAdapter = fetchOpenPrices,
  maxStoreItems = MAX_STORE_ITEMS,
  maxProductCandidates = MAX_PRODUCT_CANDIDATES
} = {}) {
  // Cache SerpApi at (normalize(item), zip) for 45 minutes so 1 credit feeds all nearby chains.
  const getSerp = sharedCache(SERP_CACHE_TTL_MS, now);
  const getProduct = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getTavily = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getHasData = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getBrightData = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getExa = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const getZenserp = sharedCache(SERP_CACHE_TTL_MS, now, providerResultTtl);
  const providerCooldownUntil = new Map();
  const providerCalls = new Map();
  const isCoolingDown = name => now() < (providerCooldownUntil.get(name) || 0);
  const clearCooldown = name => {
    const until = providerCooldownUntil.get(name) || 0; if (!until || until <= now()) providerCooldownUntil.delete(name);
    providerCalls.set(name, (providerCalls.get(name) || 0) + 1);
  };
  const tripCooldown = (name, error) => {
    const rawStatus = Number(error?.rawStatus || error?.status || 0); const status = Number(error?.status || 0);
    const msg = String(error?.message || '');
    const isTempRateLimit = TEMP_RATE_LIMIT_RE.test(msg); const isMonthlyQuota = [402, 432, 433].includes(rawStatus) || (!isTempRateLimit && MONTHLY_QUOTA_RE.test(msg)); const isRateLimit = status === 429 || rawStatus === 429 || isTempRateLimit;
    const retryMs = Number.isFinite(error?.retryAfterSeconds) ? Math.max(0, error.retryAfterSeconds * 1000) : 0;
    const MONTH_MS = 30 * 24 * 60 * 60 * 1000; const shortRateLimitMs = retryMs > 0 ? Math.max(30 * 1000, Math.min(120 * 1000, retryMs)) : 90 * 1000; const ms = isMonthlyQuota ? MONTH_MS : isRateLimit ? shortRateLimitMs : (status >= 500 || status === 0 ? 5 * 60 * 1000 : 0);
    if (!ms) return;
    providerCooldownUntil.set(name, now() + ms);
    console.warn('[cooldown]', { provider: name, days: Math.round((ms / 86400000) * 10) / 10, minutes: Math.round(ms / 60000), rawStatus, status, isMonthlyQuota });
  };

  async function serpSearch(item, zip, key) {
    const params = new URLSearchParams({ engine: 'google_shopping', q: item, gl: 'us', hl: 'en', num: '100', api_key: key });
    // The provider requires the key as a query parameter. Never log the URL.
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    const noResults = data?.search_metadata?.status === 'Success' &&
      typeof data.error === 'string' && /^Google hasn't returned any results for this query\.?$/i.test(data.error);
    if (data?.error && !noResults) {
      const msg = String(data.error);
      const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg);
      throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) });
    }
    if (!data || (data.search_metadata?.status && data.search_metadata.status !== 'Success') || (data.shopping_results !== undefined && !Array.isArray(data.shopping_results))) throw providerError(502);
    return data.shopping_results || [];
  }

  async function tavilySearch(item, key, { includeDomains = null, query = `${item} price buy` } = {}) {
    const payload = { query, search_depth: 'basic', max_results: 20, include_answer: false, include_raw_content: false };
    if (Array.isArray(includeDomains) && includeDomains.length) payload.include_domains = includeDomains;
    const response = await request('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!Array.isArray(data?.results)) throw providerError(502);
    return data.results;
  }

  const ALL_CONCENTRATED_CHAINS = [
    ['walmart', 'walmart.com'],
    ['target', 'target.com'],
    ['amazon fresh', 'amazon.com'],
    ['amazon', 'amazon.com'],
    ['ebay', 'ebay.com'],
    ['uber eats', 'ubereats.com'],
    ['ubereats', 'ubereats.com'],
    ['shoprite', 'shoprite.com'],
    ['stop shop', 'stopandshop.com'],
    ['cvs', 'cvs.com'],
    ['walgreens', 'walgreens.com'],
    ['bjs', 'bjs.com'],
    ['wegmans', 'wegmans.com'],
    ['aldi', 'aldi.us'],
    ['whole foods', 'wholefoodsmarket.com'],
    ['costco', 'costco.com'],
    ['sams club', 'samsclub.com'],
    ['7 eleven', '7now.com'],
    ['7eleven', '7now.com'],
    ['seven eleven', '7now.com'],
    ['meat farms', 'giuntas.instacart.com'],
    ['giunta', 'giuntas.instacart.com'],
    ['guinta', 'giuntas.instacart.com'],
    ['uncle giuseppe', 'order.uncleg.com'],
    ['uncleg', 'order.uncleg.com'],
    ['family dollar', 'familydollar.com'],
    ['dollar tree', 'dollartree.com'],
    ['trader joe', 'traderjoes.com'],
    ['dollar general', 'dollargeneral.com'],
    ['7 11', '7now.com'],
    ['sam s club', 'samsclub.com'],
    ['samsclub', 'samsclub.com'],
    ['speedway', 'speedway.com'],
    ['trader joes', 'traderjoes.com'],
    ['traderjoes', 'traderjoes.com'],
    ['costco wholesale', 'costco.com']
  ];

  async function hasDataSearch(item, key) {
    const params = new URLSearchParams({ q: item, domain: 'google.com', gl: 'us', hl: 'en' });
    const response = await request(`https://api.hasdata.com/scrape/google/shopping?${params}`, {
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      console.warn('[hasdata]', { status: response.status });
      throw providerError(response.status, response.headers?.get?.('retry-after'));
    }
    const data = await response.json();
    const rows = [
      ...(Array.isArray(data?.shoppingResults) ? data.shoppingResults : []),
      ...(Array.isArray(data?.inlineShoppingResults) ? data.inlineShoppingResults : [])
    ];
    return rows.map(r => ({
      title: r.title,
      source: r.source,
      price: r.price,
      extracted_price: typeof r.extractedPrice === 'number' ? r.extractedPrice : r.extracted_price,
      link: r.link || r.productLink,
      product_link: r.productLink || r.link,
      thumbnail: r.thumbnail,
      product_id: r.productId,
      immersive_product_page_token: r.immersiveProductPageToken
    }));
  }

  async function brightDataSearch(query, key, zone, { shoppingTab = true } = {}) {
    const targetParams = new URLSearchParams({ q: query, gl: 'us', hl: 'en', brd_json: '1' });
    if (shoppingTab) targetParams.set('udm', '28');
    const response = await request('https://api.brightdata.com/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        zone,
        country: 'us',
        url: `https://www.google.com/search?${targetParams}`,
        format: 'raw'
      }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const bodyHint = (await response.text().catch(() => '')).slice(0, 160).replace(/\s+/g, ' ');
      console.warn('[brightdata]', { status: response.status, zone, shoppingTab, bodyHint });
      throw providerError(response.status, response.headers?.get?.('retry-after'));
    }
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { throw providerError(502); } let payload = data; if (payload && payload.body) { if (typeof payload.body === 'string') { try { payload = JSON.parse(payload.body); } catch {} } else if (typeof payload.body === 'object') { payload = payload.body; } }
    const rows = [
      ...(Array.isArray(payload?.shopping) && payload.shopping.length ? payload.shopping : (Array.isArray(data?.shopping) ? data.shopping : [])),
      ...(Array.isArray(payload?.shopping_results) && payload.shopping_results.length ? payload.shopping_results : (Array.isArray(data?.shopping_results) ? data.shopping_results : [])),
      ...(Array.isArray(payload?.organic) && payload.organic.length ? payload.organic : (Array.isArray(data?.organic) ? data.organic : [])), ...(Array.isArray(payload?.organic_results) && payload.organic_results.length ? payload.organic_results : (Array.isArray(data?.organic_results) ? data.organic_results : []))
    ];
    return rows.map(r => ({
      title: r.title,
      source: r.seller || r.source || r.merchant,
      price: r.price,
      extracted_price: typeof r.price_num === 'number' ? r.price_num : r.extracted_price,
      link: r.link || r.url,
      product_link: r.product_link || r.link || r.url,
      content: r.description || r.snippet || '',
      thumbnail: r.thumbnail || r.image
    }));
  }

  async function exaSearch(query, apiKey, opts = {}) {
    const response = await request('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, numResults: opts.num || 15, type: 'auto', contents: { text: { maxCharacters: 1200 }, highlights: { numSentences: 3, highlightsPerUrl: 3 } }, ...(opts.includeDomains ? { includeDomains: opts.includeDomains } : {}) }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const status = response.status;
      const bodyHint = (await response.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ');
      const isMonthlyQuota = [402, 432, 433].includes(status) || (status === 403 && /quota|credit|limit|exhaust|plan|insufficient/i.test(bodyHint)) || /quota|credit|limit|exhaust|insufficient/i.test(bodyHint);
      throw providerError(status, response.headers?.get?.('retry-after'), { isMonthlyQuota, message: bodyHint });
    }
    const data = await response.json();
    if (!Array.isArray(data?.results)) throw providerError(502);
    return data.results.map(r => { const txt = [Array.isArray(r.highlights) ? r.highlights.join(' ') : '', r.text || ''].filter(Boolean).join(' '); return { title: r.title, link: r.url, url: r.url, snippet: txt, content: txt }; });
  }

  async function zenserpSearch(query, apiKey, opts = {}) {
    const url = 'https://app.zenserp.com/api/v2/search?q=' + encodeURIComponent(query) + '&num=' + encodeURIComponent(opts.num || 15) + '&location=United+States' + (opts.shoppingTab ? '&tbm=shop' : '');
    const response = await request(url, {
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const status = response.status;
      const bodyHint = (await response.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ');
      const isMonthlyQuota = [402, 432, 433].includes(status) || (status === 403 && /quota|credit|limit|exhaust|plan|insufficient/i.test(bodyHint)) || /quota|credit|limit|exhaust|insufficient/i.test(bodyHint);
      throw providerError(status, response.headers?.get?.('retry-after'), { isMonthlyQuota, message: bodyHint });
    }
    const data = await response.json();
    if (data?.error) {
      const msg = String(data.error);
      const isMonthlyQuota = /quota|credit|limit|exhaust|insufficient/i.test(msg);
      throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) });
    }
    const shoppingRows = Array.isArray(data?.shopping_results) ? data.shopping_results.map(r => ({ title: r.title, link: r.link, price: r.price, source: r.source, extracted_price: r.price_parsed ?? r.extracted_price })) : [];
    const organicRows = Array.isArray(data?.organic) ? data.organic.map(r => { const d = r.description || ''; return { title: r.title, link: r.url, url: r.url, snippet: d, content: d }; }) : [];
    return [...shoppingRows, ...organicRows];
  }

  async function amazonFreshSearch(item, zip, key) {
    const params = new URLSearchParams({ engine: 'amazon_fresh', k: item, amazon_domain: 'amazon.com', api_key: key });
    if (/^\d{5}$/.test(zip)) params.set('delivery_zip', zip);
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function amazonSearch(item, key) {
    const params = new URLSearchParams({ engine: 'amazon', k: item, amazon_domain: 'amazon.com', api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function ebaySearch(item, zip, key) {
    const params = new URLSearchParams({ engine: 'ebay', _nkw: item, ebay_domain: 'ebay.com', api_key: key });
    if (/^\d{5}$/.test(zip)) params.set('_stpos', zip);
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function uberEatsGrocerySearch(item, key) {
    const params = new URLSearchParams({ engine: 'uber_eats', q: item, store_type: 'grocery', api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function walmartSearch(item, key) {
    const params = new URLSearchParams({ engine: 'walmart', query: item, api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
    return data.organic_results || [];
  }

  async function targetSearch(item, key) {
    const params = new URLSearchParams({ engine: 'target', q: item, api_key: key });
    const response = await request(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw providerError(response.status, response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (data?.error) { const msg = String(data.error); const isMonthlyQuota = /run out of searches|quota|limit exceeded|credits|exhausted/i.test(msg); throw providerError(isMonthlyQuota ? 429 : 502, null, { isMonthlyQuota, message: msg.slice(0, 140) }); } if (!data || (data.organic_results !== undefined && !Array.isArray(data.organic_results))) throw providerError(502);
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

  const lookup = async ({ item, stores, zip = '', availabilityOnly = false, bypassCache = false }) => {
    const serp = serpKey(), hasData = hasDataKey(), brightData = brightDataKey(), zone = brightDataZone(), exa = exaKey(), zenserp = zenserpKey();
    const tavily = availabilityOnly ? '' : tavilyKey();
    if (!serp && !hasData && !brightData && !tavily && !exa && !zenserp) throw Object.assign(new Error('Price service is not configured.'), { status: 503 });

    const cleanZip = String(zip || '').trim().slice(0, 5);
    const itemKey = normalize(item);
    const serpCacheKey = `${itemKey}|${cleanZip}`;
    let shopping = [], web = [];
    let serpError, hasDataError, brightDataError, tavilyError, exaError, zenserpError;
    let serpOK = false, hasDataOK = false, brightDataOK = false, tavilyOK = false, exaOK = false, zenserpOK = false;

    // Collect per-store offers into arrays (never collapse to [0] early!).
    const offersByStore = stores.map(() => []); const totalPricedOffers = () => { const seen = new Set(); for (const list of offersByStore) { for (const o of list) { if (o && validPrice(o.price) && typeof o.sourceUrl === 'string' && o.sourceUrl) { seen.add(normalize(o.store) + '|' + normalize(o.productName) + '|' + o.price.toFixed(2) + '|' + o.sourceUrl.split('?')[0].replace(/\/$/, '').toLowerCase()); } } } return seen.size; }; const needsMoreOffers = (minTotal = 20, minPerStore = 5) => totalPricedOffers() < minTotal;

    // Fire zero-key / optional direct store adapters in parallel with short timeout.
    const adapterPromises = stores.map(shop =>
      Promise.allSettled([
        openPricesAdapter({ shop, item, matchingItem, request, timeoutMs: ADAPTER_TIMEOUT_MS })
      ])
    );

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

    // 1) Tavily FIRST (primary always-on: general + concentrated per-store include_domains)
    const collectByDomain = (maxOffers) => {
      const groups = new Map();
      stores.forEach((shop, index) => {
        if (offersByStore[index].length >= maxOffers) return;
        const normName = normalize(shop.name);
        const match = ALL_CONCENTRATED_CHAINS.find(([key]) => normName.includes(key));
        if (!match) return;
        const domain = match[1];
        if (!groups.has(domain)) groups.set(domain, { domain, indexes: [] });
        groups.get(domain).indexes.push(index);
      });
      return [...groups.values()];
    };

    if (tavily && !isCoolingDown('tavily') && needsMoreOffers()) {
      try {
        const result = await getTavily(itemKey, async () => {
          try { return { data: await tavilySearch(item, tavily) }; }
          catch (error) { return { error }; }
        });
        if (result.error) throw result.error;
        web = result.data;
        tavilyOK = true;
        clearCooldown('tavily');
      } catch (error) { tavilyError = error; tripCooldown('tavily', error); }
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

    if (tavily && !isCoolingDown('tavily')) {
      await Promise.allSettled(collectByDomain(5).map(async ({ domain, indexes }) => {
        const tvKey = `${itemKey}|tavily-site:${domain}`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await tavilySearch(item, tavily, { includeDomains: [domain], query: `${item} price` }) }; } catch (error) { return { error }; } })()
            : getTavily(tvKey, async () => { try { return { data: await tavilySearch(item, tavily, { includeDomains: [domain], query: `${item} price` }) }; } catch (error) { return { error }; } }));
          if (result.error) { tavilyError = result.error; console.warn('[tavily-site]', { domain, status: result.error.status || 0 }); tripCooldown('tavily', result.error); return; }
          tavilyOK = true;
          clearCooldown('tavily');
          for (const index of indexes) {
            const shop = stores[index];
            for (const entry of result.data) {
              if (!matchingItem(entry.title, item)) continue;
              const url = directUrl(entry.url, shop) || matchedDomainUrl(entry.url, domain);
              const price = priceFromSnippet(entry, item);
              if (url && price) offersByStore[index].push(listed(shop, entry.title, price, url));
            }
          }
        } catch (err) { console.warn('[tavily-site]', { domain, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    // 2) HasData SECOND (concentrated site: search capped at 4 empty chains + Shopping fallback)
    if (hasData && !isCoolingDown('hasdata')) {
      await Promise.allSettled(collectByDomain(1).slice(0, 4).map(async ({ domain, indexes }) => {
        const q = `site:${domain} ${item}`;
        const hdKey = `${itemKey}|hd-site:${domain}`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await hasDataSearch(q, hasData) }; } catch (error) { return { error }; } })()
            : getHasData(hdKey, async () => { try { return { data: await hasDataSearch(q, hasData) }; } catch (error) { return { error }; } }));
          if (result.error) { hasDataError = result.error; console.warn('[hasdata-site]', { domain, status: result.error.status || 0 }); tripCooldown('hasdata', result.error); return; }
          hasDataOK = true;
          clearCooldown('hasdata');
          for (const index of indexes) {
            const shop = stores[index];
            for (const entry of result.data) {
              if (!matchingItem(entry.title, item)) continue;
              const url = directUrl(entry.link, shop) || directUrl(entry.product_link, shop) || matchedDomainUrl(entry.link, domain) || matchedDomainUrl(entry.product_link, domain);
              const price = explicitPrice(entry);
              if (price && url) offersByStore[index].push(listed(shop, entry.title, price, url, 'unknown', entry.thumbnail));
            }
          }
        } catch (err) { console.warn('[hasdata-site]', { domain, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    if (hasData && !isCoolingDown('hasdata') && needsMoreOffers()) {
      try {
        const result = await (bypassCache
          ? (async () => { try { return { data: await hasDataSearch(item, hasData) }; } catch (error) { return { error }; } })()
          : getHasData(itemKey, async () => { try { return { data: await hasDataSearch(item, hasData) }; } catch (error) { return { error }; } }));
        if (result.error) throw result.error;
        shopping = shopping.concat(result.data);
        hasDataOK = true;
        clearCooldown('hasdata');
        addShoppingMatches(shopping, stores.map((_, i) => i));
      } catch (error) { hasDataError = error; tripCooldown('hasdata', error); }
    }

    // 3) Bright Data THIRD (concentrated site: search for chains < 5 + Shopping fallback)
    if (brightData && !isCoolingDown('brightdata')) {
      await Promise.allSettled(collectByDomain(5).map(async ({ domain, indexes }) => {
        const q = `site:${domain} ${item}`;
        const bdKey = `${itemKey}|site:${domain}|zone:${zone}`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await brightDataSearch(q, brightData, zone, { shoppingTab: false }) }; } catch (error) { return { error }; } })()
            : getBrightData(bdKey, async () => { try { return { data: await brightDataSearch(q, brightData, zone, { shoppingTab: false }) }; } catch (error) { return { error }; } }));
          if (result.error) { brightDataError = result.error; console.warn('[brightdata-site]', { domain, status: result.error.status || 0 }); tripCooldown('brightdata', result.error); return; }
          brightDataOK = true;
          clearCooldown('brightdata');
          for (const index of indexes) {
            const shop = stores[index];
            for (const entry of result.data) {
              if (!matchingItem(entry.title, item)) continue;
              const url = directUrl(entry.link, shop) || directUrl(entry.product_link, shop) || matchedDomainUrl(entry.link, domain) || matchedDomainUrl(entry.product_link, domain);
              const price = explicitPrice(entry) || priceFromSnippet(entry, item);
              if (price && url) offersByStore[index].push(listed(shop, entry.title, price, url, 'unknown', entry.thumbnail));
            }
          }
        } catch (err) { console.warn('[brightdata-site]', { domain, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    if (brightData && !isCoolingDown('brightdata') && needsMoreOffers()) {
      try {
        const bdKey = `${itemKey}|zone:${zone}|shop`;
        const result = await (bypassCache
          ? (async () => { try { return { data: await brightDataSearch(item, brightData, zone, { shoppingTab: true }) }; } catch (error) { return { error }; } })()
          : getBrightData(bdKey, async () => { try { return { data: await brightDataSearch(item, brightData, zone, { shoppingTab: true }) }; } catch (error) { return { error }; } }));
        if (result.error) throw result.error;
        shopping = shopping.concat(result.data);
        brightDataOK = true;
        clearCooldown('brightdata');
        addShoppingMatches(shopping, stores.map((_, i) => i));
      } catch (error) { brightDataError = error; tripCooldown('brightdata', error); }
    }

    // 3a) Exa FOURTH (site/domain scoped search for chains < 4)
    if (exa && !isCoolingDown('exa') && needsMoreOffers()) {
      await Promise.allSettled(collectByDomain(4).map(async ({ domain, indexes }) => {
        const q = item + ' price';
        const exaKeyStr = itemKey + '|exa-site:' + domain;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await exaSearch(q, exa, { includeDomains: [domain] }) }; } catch (error) { return { error }; } })()
            : getExa(exaKeyStr, async () => { try { return { data: await exaSearch(q, exa, { includeDomains: [domain] }) }; } catch (error) { return { error }; } }));
          if (result.error) { exaError = result.error; console.warn('[exa-site]', { domain, status: result.error.status || 0 }); tripCooldown('exa', result.error); return; }
          exaOK = true;
          clearCooldown('exa');
          for (const index of indexes) {
            const shop = stores[index];
            for (const entry of result.data) {
              if (!matchingItem(entry.title, item) || isNoiseResultUrl(entry.link)) continue;
              const url = directUrl(entry.link, shop) || matchedDomainUrl(entry.link, domain);
              const price = priceFromSnippet(entry, item);
              if (price && url) offersByStore[index].push(listed(shop, entry.title, price, url));
            }
          }
        } catch (err) { exaError = err; tripCooldown('exa', err); console.warn('[exa-site]', { domain, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    // 3b) Delivery platform fallback (Instacart, DoorDash, Uber Eats) for local stores still at 0 offers.
    const DELIVERY_DOMAINS = ['instacart.com', 'doordash.com', 'ubereats.com'];
    const ONLINE_ONLY_NAMES = new Set(['amazon fresh', 'amazon', 'ebay', 'uber eats', 'ubereats']);
    const deliveryUrl = (value) => {
      const parsed = urlOf(value);
      if (!parsed) return null;
      const host = parsed.hostname.toLowerCase();
      return DELIVERY_DOMAINS.some(d => host === d || host.endsWith('.' + d)) ? parsed.href : null;
    };
    const isLikelyFoodStore = (shop) => /supermarket|grocery|convenience|chemist|pharmacy|wholesale|department|variety|discount|fuel|gas|bakery|deli|market|food/i.test(String(shop.type || ''))
      || /market|mart|deli|farm|food|grocer|pharmacy|drug|bakery|bagel|cafe|coffee|dairy|bodega|dollar|trader|7-eleven|7 eleven|7\/11|\bbp\b|shell|mobil|exxon|sunoco|wawa|cumberland|speedway/i.test(String(shop.name || ''));
    const storeMentioned = (entry, shopName) => {
      const hay = normalize(`${entry.title || ''} ${entry.url || entry.link || ''} ${entry.content || entry.snippet || ''}`);
      const tokens = normalize(shopName).split(' ').filter(t => t.length >= 3);
      return tokens.length > 0 && tokens.every(t => hay.includes(t));
    };
    const canonicalStoreKey = (name) => {
      const n = normalize(name);
      if (n.includes('meat farms') || n.includes('giunta') || n.includes('guinta')) return 'meat farms';
      return n;
    };
    const collectUnmatchedLocal = (maxStores) => {
      const groups = new Map();
      stores.forEach((shop, index) => {
        if (offersByStore[index].length > 0) return;
        const normName = canonicalStoreKey(shop.name);
        if (!normName || ONLINE_ONLY_NAMES.has(normName)) return;
        const isKnownChain = ALL_CONCENTRATED_CHAINS.some(([key]) => normName.includes(key));
        if (!isKnownChain && !isLikelyFoodStore(shop)) return;
        if (!groups.has(normName)) groups.set(normName, { name: shop.name, normName, isKnownChain, indexes: [] });
        groups.get(normName).indexes.push(index);
      });
      return [...groups.values()]
        .sort((a, b) => Number(b.isKnownChain) - Number(a.isKnownChain))
        .slice(0, maxStores);
    };

    if (tavily && !isCoolingDown('tavily')) {
      const targets = collectUnmatchedLocal(12);
      await Promise.allSettled(targets.map(async ({ name, normName, indexes }) => {
        const tvKey = `${itemKey}|delivery-tv:${normName}`;
        const q = `site:instacart.com "${name}" ${item} price OR "${name}" ${item} price`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await tavilySearch(item, tavily, { includeDomains: DELIVERY_DOMAINS, query: q }) }; } catch (error) { return { error }; } })()
            : getTavily(tvKey, async () => { try { return { data: await tavilySearch(item, tavily, { includeDomains: DELIVERY_DOMAINS, query: q }) }; } catch (error) { return { error }; } }));
          if (result.error) { tavilyError = result.error; console.warn('[delivery-tavily]', { store: name, status: result.error.status || 0 }); tripCooldown('tavily', result.error); return; }
          tavilyOK = true;
          clearCooldown('tavily');
          for (const entry of result.data) {
            if (!matchingItem(entry.title, item) || !storeMentioned(entry, name)) continue;
            const url = deliveryUrl(entry.url);
            const price = priceFromSnippet(entry, item);
            if (!url || !price) continue;
            for (const index of indexes) offersByStore[index].push(listed(stores[index], entry.title, price, url));
          }
        } catch (err) { console.warn('[delivery-tavily]', { store: name, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    if (hasData && !isCoolingDown('hasdata')) {
      const targets = collectUnmatchedLocal(4);
      await Promise.allSettled(targets.map(async ({ name, normName, indexes }) => {
        const q = `(site:instacart.com OR site:doordash.com OR site:ubereats.com) "${name}" ${item}`;
        const hdKey = `${itemKey}|delivery-hd:${normName}`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await hasDataSearch(q, hasData) }; } catch (error) { return { error }; } })()
            : getHasData(hdKey, async () => { try { return { data: await hasDataSearch(q, hasData) }; } catch (error) { return { error }; } }));
          if (result.error) { hasDataError = result.error; console.warn('[delivery-hasdata]', { store: name, status: result.error.status || 0 }); tripCooldown('hasdata', result.error); return; }
          hasDataOK = true;
          clearCooldown('hasdata');
          for (const entry of result.data) {
            if (!matchingItem(entry.title, item) || !storeMentioned(entry, name)) continue;
            const url = deliveryUrl(entry.link) || deliveryUrl(entry.product_link);
            const price = explicitPrice(entry);
            if (!url || !price) continue;
            for (const index of indexes) offersByStore[index].push(listed(stores[index], entry.title, price, url, 'unknown', entry.thumbnail));
          }
        } catch (err) { console.warn('[delivery-hasdata]', { store: name, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    if (brightData && !isCoolingDown('brightdata')) {
      const targets = collectUnmatchedLocal(4);
      await Promise.allSettled(targets.map(async ({ name, normName, indexes }) => {
        const q = `(site:instacart.com OR site:doordash.com OR site:ubereats.com) "${name}" ${item}`;
        const bdKey = `${itemKey}|delivery-bd:${normName}|zone:${zone}`;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await brightDataSearch(q, brightData, zone, { shoppingTab: false }) }; } catch (error) { return { error }; } })()
            : getBrightData(bdKey, async () => { try { return { data: await brightDataSearch(q, brightData, zone, { shoppingTab: false }) }; } catch (error) { return { error }; } }));
          if (result.error) { brightDataError = result.error; console.warn('[delivery-brightdata]', { store: name, status: result.error.status || 0 }); tripCooldown('brightdata', result.error); return; }
          brightDataOK = true;
          clearCooldown('brightdata');
          for (const entry of result.data) {
            if (!matchingItem(entry.title, item) || !storeMentioned(entry, name)) continue;
            const url = deliveryUrl(entry.link) || deliveryUrl(entry.product_link);
            const price = explicitPrice(entry) || priceFromSnippet(entry, item);
            if (!url || !price) continue;
            for (const index of indexes) offersByStore[index].push(listed(stores[index], entry.title, price, url, 'unknown', entry.thumbnail));
          }
        } catch (err) { console.warn('[delivery-brightdata]', { store: name, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    // 3c) SerpApi BACKUP ONLY (runs only when stores still have < 5 offers or availabilityOnly)
    const needSerpBackup = availabilityOnly || needsMoreOffers();
    if (needSerpBackup && serp && !isCoolingDown('serpapi')) {
      try {
        shopping = await (bypassCache ? serpSearch(item, cleanZip, serp) : getSerp(serpCacheKey, () => serpSearch(item, cleanZip, serp)));
        serpOK = true;
        clearCooldown('serpapi');
        addShoppingMatches(shopping, stores.map((_, i) => i));
      } catch (error) { serpError = error; tripCooldown('serpapi', error); }
    }

    // 1a) Dedicated SerpApi engines for Walmart, Target, Amazon Fresh, Amazon, eBay, Uber Eats.
    if (needSerpBackup && serp && !isCoolingDown('serpapi')) {
      const walmartIndexes = [], targetIndexes = [];
      stores.forEach((shop, index) => {
        const chainKey = normalize(shop.name);
        if (chainKey.includes('walmart')) walmartIndexes.push(index);
        else if (chainKey.includes('target')) targetIndexes.push(index);
      });

      const amazonFreshIndexes = [], amazonIndexes = [], ebayIndexes = [], uberEatsIndexes = [];
      stores.forEach((shop, index) => {
        const chainKey = normalize(shop.name);
        if (chainKey.includes('amazon fresh')) amazonFreshIndexes.push(index);
        else if (chainKey.includes('amazon')) amazonIndexes.push(index);
        else if (chainKey.includes('ebay')) ebayIndexes.push(index);
        else if (chainKey.includes('uber eats') || chainKey.includes('ubereats')) uberEatsIndexes.push(index);
      });
      const dedicatedTasks = [];
      if (amazonFreshIndexes.length && /^\d{5}$/.test(cleanZip)) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? amazonFreshSearch(item, cleanZip, serp) : getSerp(`${itemKey}|${cleanZip}|engine:amazon_fresh`, () => amazonFreshSearch(item, cleanZip, serp)));
            for (const index of amazonFreshIndexes) {
              const shop = stores[index];
              for (const r of results) {
                if (!matchingItem(r.title, item)) continue;
                const price = extractDedicatedPrice(r);
                const url = urlOf(r.link)?.href || (r.asin ? `https://www.amazon.com/dp/${r.asin}` : null);
                if (price && url) offersByStore[index].push(listed(shop, r.title, price, url, 'unknown', r.thumbnail));
              }
            }
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
        })());
      }
      if (amazonIndexes.length) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? amazonSearch(item, serp) : getSerp(`${itemKey}|engine:amazon`, () => amazonSearch(item, serp)));
            for (const index of amazonIndexes) {
              const shop = stores[index];
              for (const r of results) {
                if (!matchingItem(r.title, item)) continue;
                const price = extractDedicatedPrice(r);
                const url = urlOf(r.link)?.href || (r.asin ? `https://www.amazon.com/dp/${r.asin}` : null);
                if (price && url) offersByStore[index].push(listed(shop, r.title, price, url, 'unknown', r.thumbnail));
              }
            }
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
        })());
      }
      if (ebayIndexes.length) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? ebaySearch(item, cleanZip, serp) : getSerp(`${itemKey}|${cleanZip}|engine:ebay`, () => ebaySearch(item, cleanZip, serp)));
            for (const index of ebayIndexes) {
              const shop = stores[index];
              for (const r of results) {
                if (!matchingItem(r.title, item)) continue;
                const price = extractDedicatedPrice(r) || (typeof r?.price?.to?.extracted === 'number' && validPrice(r.price.to.extracted) ? r.price.to.extracted : null);
                const url = urlOf(r.link)?.href || null;
                if (price && url) offersByStore[index].push(listed(shop, r.title, price, url, 'unknown', r.thumbnail));
              }
            }
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
        })());
      }
      if (uberEatsIndexes.length) {
        dedicatedTasks.push((async () => {
          try {
            const results = await (bypassCache ? uberEatsGrocerySearch(item, serp) : getSerp(`${itemKey}|engine:uber_eats_grocery`, () => uberEatsGrocerySearch(item, serp)));
            for (const index of uberEatsIndexes) {
              const shop = stores[index];
              for (const storeEntry of results) {
                const entryItems = Array.isArray(storeEntry?.items) ? storeEntry.items : [];
                for (const prod of entryItems) {
                  const title = prod?.title || prod?.name;
                  if (!matchingItem(title, item)) continue;
                  const price = extractDedicatedPrice(prod);
                  const url = urlOf(prod?.link || storeEntry?.link)?.href || null;
                  const label = storeEntry?.title ? `${title} (${storeEntry.title})` : title;
                  if (price && url) offersByStore[index].push(listed(shop, label, price, url, 'unknown', prod?.image || prod?.thumbnail || storeEntry?.thumbnail));
                }
              }
            }
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
        })());
      }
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
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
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
          } catch (err) { serpError = err; tripCooldown('serpapi', err); }
        })());
      }
      if (dedicatedTasks.length) await Promise.allSettled(dedicatedTasks);
    }

    // 1b) If a major chain in this batch has <2 direct hits, do one cached retailer-scoped query (num=100).
    if (serpOK && serp && !isCoolingDown('serpapi')) {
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
        } catch (err) { serpError = err; tripCooldown('serpapi', err); }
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

    // 3d) Zenserp LAST-RESORT BACKUP (concentrated site: search capped at 4 chains + shopping fallback)
    if (zenserp && !isCoolingDown('zenserp') && needsMoreOffers()) {
      await Promise.allSettled(collectByDomain(5).map(async ({ domain, indexes }) => {
        const q = 'site:' + domain + ' ' + item;
        const zsKey = itemKey + '|zs-site:' + domain;
        try {
          const result = await (bypassCache
            ? (async () => { try { return { data: await zenserpSearch(q, zenserp, { shoppingTab: false }) }; } catch (error) { return { error }; } })()
            : getZenserp(zsKey, async () => { try { return { data: await zenserpSearch(q, zenserp, { shoppingTab: false }) }; } catch (error) { return { error }; } }));
          if (result.error) { zenserpError = result.error; console.warn('[zenserp-site]', { domain, status: result.error.status || 0 }); tripCooldown('zenserp', result.error); return; }
          zenserpOK = true;
          clearCooldown('zenserp');
          for (const index of indexes) {
            const shop = stores[index];
            for (const entry of result.data) {
              if (!matchingItem(entry.title, item) || isNoiseResultUrl(entry.link)) continue;
              const url = directUrl(entry.link, shop) || matchedDomainUrl(entry.link, domain);
              const price = explicitPrice(entry) || priceFromSnippet(entry, item);
              if (price && url) offersByStore[index].push(listed(shop, entry.title, price, url));
            }
          }
        } catch (err) { zenserpError = err; tripCooldown('zenserp', err); console.warn('[zenserp-site]', { domain, message: String(err?.message || err).slice(0, 120) }); }
      }));
    }

    if (zenserp && !isCoolingDown('zenserp') && needsMoreOffers()) {
      try {
        const zsShopKey = itemKey + '|zs-shop';
        const result = await (bypassCache
          ? (async () => { try { return { data: await zenserpSearch(item, zenserp, { shoppingTab: true }) }; } catch (error) { return { error }; } })()
          : getZenserp(zsShopKey, async () => { try { return { data: await zenserpSearch(item, zenserp, { shoppingTab: true }) }; } catch (error) { return { error }; } }));
        if (result.error) throw result.error;
        shopping = shopping.concat(result.data);
        zenserpOK = true;
        clearCooldown('zenserp');
        addShoppingMatches(shopping, stores.map((_, i) => i));
      } catch (error) { zenserpError = error; tripCooldown('zenserp', error); }
    }
    // 3e) Targeted retailer site: search fallback (Amazon, Walmart, Target, eBay, Uber Eats).
    const TARGET_RETAILER_DOMAINS = ['amazon.com', 'walmart.com', 'target.com', 'ebay.com', 'ubereats.com', '7now.com', 'giuntas.instacart.com', 'order.uncleg.com', 'familydollar.com', 'dollartree.com', 'dollargeneral.com', 'traderjoes.com'];
const serpUnavailable = !serp || !serpOK || isCoolingDown('serpapi');
const domainStoreIndexes = (domain) => {
  const idxs = [];
  stores.forEach((shop, index) => {
    const normName = normalize(shop.name);
    if (domain === 'amazon.com' && normName.includes('amazon')) idxs.push(index);
    else if (domain === 'walmart.com' && normName.includes('walmart')) idxs.push(index);
    else if (domain === 'target.com' && normName.includes('target')) idxs.push(index);
    else if (domain === 'ebay.com' && normName.includes('ebay')) idxs.push(index);
    else if (domain === 'ubereats.com' && (normName.includes('uber eats') || normName.includes('ubereats'))) idxs.push(index); else if (domain === '7now.com' && (normName.includes('7 eleven') || normName.includes('7eleven') || normName.includes('7 11') || normName.includes('seven eleven'))) idxs.push(index); else if (domain === 'giuntas.instacart.com' && (normName.includes('giunta') || normName.includes('guinta') || normName.includes('meat farms'))) idxs.push(index); else if (domain === 'order.uncleg.com' && (normName.includes('uncle giuseppe') || normName.includes('uncleg'))) idxs.push(index); else if (domain === 'familydollar.com' && normName.includes('family dollar')) idxs.push(index); else if (domain === 'dollartree.com' && normName.includes('dollar tree')) idxs.push(index); else if (domain === 'dollargeneral.com' && normName.includes('dollar general')) idxs.push(index); else if (domain === 'traderjoes.com' && (normName.includes('trader joe') || normName.includes('traderjoes'))) idxs.push(index);
  });
  return idxs;
};
const missingTargetDomains = TARGET_RETAILER_DOMAINS.filter(domain => {
  const idxs = domainStoreIndexes(domain);
  return idxs.length > 0 && idxs.every(i => offersByStore[i].length === 0);
});
const domainsToTarget = serpUnavailable ? TARGET_RETAILER_DOMAINS.filter(domain => domainStoreIndexes(domain).length > 0) : missingTargetDomains;
    if (domainsToTarget.length > 0) {
  const buildOfferDedupeKey = (o) => `${normalize(o.productName)}|${Number(o.price).toFixed(2)}|${String(o.sourceUrl || '').split('?')[0].replace(/\/$/, '').toLowerCase()}`;
  const seenTargetedKeys = stores.map((_, index) => new Set(offersByStore[index].map(buildOfferDedupeKey)));
  const recordProviderError = (name, err) => {
    if (name === 'tavily') tavilyError = err;
    else if (name === 'hasdata') hasDataError = err;
    else if (name === 'brightdata') brightDataError = err;
    else if (name === 'exa') exaError = err;
    else if (name === 'zenserp') zenserpError = err;
  };
  const recordProviderOK = (name) => {
    if (name === 'tavily') tavilyOK = true;
    else if (name === 'hasdata') hasDataOK = true;
    else if (name === 'brightdata') brightDataOK = true;
    else if (name === 'exa') exaOK = true;
    else if (name === 'zenserp') zenserpOK = true;
  };
  const runTargetedProvider = async (providerName, key, cacheFn, cacheKey, fn) => {
    if (!key || isCoolingDown(providerName)) return null;
    try {
      const load = async () => { try { return { data: await fn() }; } catch (error) { return { error }; } };
      const result = await (bypassCache ? load() : cacheFn(cacheKey, load));
      if (result?.error) {
        recordProviderError(providerName, result.error);
        console.warn(`[targeted-${providerName}]`, { status: result.error.status || 0 });
        tripCooldown(providerName, result.error);
        return null;
      }
      recordProviderOK(providerName);
      clearCooldown(providerName);
      return Array.isArray(result?.data) ? result.data : [];
    } catch (err) {
      recordProviderError(providerName, err);
      console.warn(`[targeted-${providerName}]`, { message: String(err?.message || err).slice(0, 120) });
      tripCooldown(providerName, err);
      return null;
    }
  };
  const mergeTargetedOffers = (domain, idxs, entries, { useExplicitFirst = true } = {}) => {
    let added = 0;
    for (const index of idxs) {
      const shop = stores[index];
      for (const entry of entries) {
        const rawUrl = entry.link || entry.product_link || entry.url;
        if (!matchingItem(entry.title, item) || isNoiseResultUrl(rawUrl)) continue;
        const url = directUrl(entry.link, shop) || directUrl(entry.product_link, shop) || directUrl(entry.url, shop)
          || matchedDomainUrl(entry.link, domain) || matchedDomainUrl(entry.product_link, domain) || matchedDomainUrl(entry.url, domain);
        const price = useExplicitFirst
          ? (explicitPrice(entry) || priceFromSnippet(entry, item))
          : (priceFromSnippet(entry, item) || explicitPrice(entry));
        if (!price || !url) continue;
        const offer = listed(shop, entry.title, price, url, 'unknown', entry.thumbnail);
        const dedupeKey = buildOfferDedupeKey(offer);
        if (seenTargetedKeys[index].has(dedupeKey)) continue;
        seenTargetedKeys[index].add(dedupeKey);
        offersByStore[index].push(offer);
        added++;
      }
    }
    return added;
  };
  await Promise.allSettled(domainsToTarget.map(async (domain) => {
    const idxs = domainStoreIndexes(domain);
    const q = `${item} site:${domain}`;
    const cascade = [
      { name: 'tavily', key: tavily, cacheFn: getTavily, cacheKey: `${itemKey}|target-tv:${domain}`, useExplicitFirst: false, fn: () => tavilySearch(item, tavily, { includeDomains: [domain], query: q }) },
      { name: 'hasdata', key: hasData, cacheFn: getHasData, cacheKey: `${itemKey}|target-hd:${domain}`, useExplicitFirst: true, fn: () => hasDataSearch(q, hasData) },
      { name: 'brightdata', key: brightData, cacheFn: getBrightData, cacheKey: `${itemKey}|target-bd:${domain}|zone:${zone}`, useExplicitFirst: true, fn: () => brightDataSearch(q, brightData, zone, { shoppingTab: false }) },
      { name: 'exa', key: exa, cacheFn: getExa, cacheKey: `${itemKey}|target-exa:${domain}`, useExplicitFirst: false, fn: () => exaSearch(q, exa, { includeDomains: [domain] }) },
      { name: 'zenserp', key: zenserp, cacheFn: getZenserp, cacheKey: `${itemKey}|target-zs:${domain}`, useExplicitFirst: true, fn: () => zenserpSearch(q, zenserp, { shoppingTab: false }) }
    ];
    for (const step of cascade) {
      const entries = await runTargetedProvider(step.name, step.key, step.cacheFn, step.cacheKey, step.fn);
      if (!entries || !entries.length) continue;
      const added = mergeTargetedOffers(domain, idxs, entries, { useExplicitFirst: step.useExplicitFirst });
      if (added > 0) break;
    }
  }));
    }
        /* 3f) Universal delivery-app fallback for any nearby local shop still at 0 offers (Tavily -> HasData -> Bright Data -> Exa -> SerpApi -> Zenserp). */ const deliveryFallbackGroups = new Map(); stores.forEach((shop, index) => { if (offersByStore[index].length > 0) return; const normName = canonicalStoreKey(shop.name); if (!normName || ONLINE_ONLY_NAMES.has(normName)) return; if (!deliveryFallbackGroups.has(normName)) deliveryFallbackGroups.set(normName, { name: shop.name, normName, indexes: [] }); deliveryFallbackGroups.get(normName).indexes.push(index); }); if (deliveryFallbackGroups.size > 0) { const buildOfferDedupeKey = (o) => `${normalize(o.productName)}|${Number(o.price).toFixed(2)}|${String(o.sourceUrl || '').split('?')[0].replace(/\/$/, '').toLowerCase()}`; const seenDeliveryKeys = stores.map((_, index) => new Set(offersByStore[index].map(buildOfferDedupeKey))); const skipFallbackProviders = new Set(); const recordDeliveryError = (name, err) => { if (name === 'tavily') tavilyError = err; else if (name === 'hasdata') hasDataError = err; else if (name === 'brightdata') brightDataError = err; else if (name === 'exa') exaError = err; else if (name === 'serpapi') serpError = err; else if (name === 'zenserp') zenserpError = err; }; const recordDeliveryOK = (name) => { if (name === 'tavily') tavilyOK = true; else if (name === 'hasdata') hasDataOK = true; else if (name === 'brightdata') brightDataOK = true; else if (name === 'exa') exaOK = true; else if (name === 'serpapi') serpOK = true; else if (name === 'zenserp') zenserpOK = true; }; const runDeliveryProvider = async (providerName, key, cacheFn, cacheKey, fn) => { if (!key || skipFallbackProviders.has(providerName) || isCoolingDown(providerName)) return null; try { const load = async () => { try { return { data: await fn() }; } catch (error) { return { error }; } }; const result = await (bypassCache ? load() : cacheFn(cacheKey, load)); if (result?.error) { recordDeliveryError(providerName, result.error); console.warn(`[delivery-fallback-${providerName}]`, { status: result.error.status || 0 }); tripCooldown(providerName, result.error); skipFallbackProviders.add(providerName); return null; } recordDeliveryOK(providerName); clearCooldown(providerName); return Array.isArray(result?.data) ? result.data : []; } catch (err) { recordDeliveryError(providerName, err); console.warn(`[delivery-fallback-${providerName}]`, { message: String(err?.message || err).slice(0, 120) }); tripCooldown(providerName, err); skipFallbackProviders.add(providerName); return null; } }; const mergeDeliveryFallbackOffers = (shopName, idxs, entries, { useExplicitFirst = true } = {}) => { let added = 0; for (const index of idxs) { const shop = stores[index]; for (const entry of entries) { const rawUrl = entry.link || entry.product_link || entry.url; if (!matchingItem(entry.title, item) || isNoiseResultUrl(rawUrl) || !storeMentioned(entry, shopName)) continue; const url = directUrl(entry.link, shop) || directUrl(entry.product_link, shop) || directUrl(entry.url, shop) || DELIVERY_DOMAINS.map(d => matchedDomainUrl(entry.link, d) || matchedDomainUrl(entry.product_link, d) || matchedDomainUrl(entry.url, d)).find(Boolean); const price = useExplicitFirst ? (explicitPrice(entry) || priceFromSnippet(entry, item)) : (priceFromSnippet(entry, item) || explicitPrice(entry)); if (!price || !url) continue; const offer = listed(shop, entry.title, price, url, 'unknown', entry.thumbnail); const dedupeKey = buildOfferDedupeKey(offer); if (seenDeliveryKeys[index].has(dedupeKey)) continue; seenDeliveryKeys[index].add(dedupeKey); offersByStore[index].push(offer); added++; } } return added; }; const fallbackGroups = [...deliveryFallbackGroups.values()]; for (let gi = 0; gi < fallbackGroups.length; gi++) { const { name, normName, indexes } = fallbackGroups[gi]; if (gi > 0) await new Promise(r => setTimeout(r, 200)); try { const q = `${item} "${name}" (site:instacart.com OR site:doordash.com OR site:ubereats.com)`; const cascade = [ { name: 'tavily', key: tavily, cacheFn: getTavily, cacheKey: `${itemKey}|univ-deliv-tv:${normName}`, useExplicitFirst: false, fn: () => tavilySearch(item, tavily, { includeDomains: DELIVERY_DOMAINS, query: q }) }, { name: 'hasdata', key: hasData, cacheFn: getHasData, cacheKey: `${itemKey}|univ-deliv-hd:${normName}`, useExplicitFirst: true, fn: () => hasDataSearch(q, hasData) }, { name: 'brightdata', key: brightData, cacheFn: getBrightData, cacheKey: `${itemKey}|univ-deliv-bd:${normName}|zone:${zone}`, useExplicitFirst: true, fn: () => brightDataSearch(q, brightData, zone, { shoppingTab: false }) }, { name: 'exa', key: exa, cacheFn: getExa, cacheKey: `${itemKey}|univ-deliv-exa:${normName}`, useExplicitFirst: false, fn: () => exaSearch(q, exa, { includeDomains: DELIVERY_DOMAINS }) }, { name: 'serpapi', key: serp, cacheFn: getSerp, cacheKey: `${itemKey}|univ-deliv-sp:${normName}`, useExplicitFirst: true, fn: () => serpSearch(q, cleanZip, serp) }, { name: 'zenserp', key: zenserp, cacheFn: getZenserp, cacheKey: `${itemKey}|univ-deliv-zs:${normName}`, useExplicitFirst: true, fn: () => zenserpSearch(q, zenserp, { shoppingTab: false }) } ]; for (const step of cascade) { if (skipFallbackProviders.has(step.name) || isCoolingDown(step.name)) continue; const entries = await runDeliveryProvider(step.name, step.key, step.cacheFn, step.cacheKey, step.fn); if (!entries || !entries.length) continue; const added = mergeDeliveryFallbackOffers(name, indexes, entries, { useExplicitFirst: step.useExplicitFirst }); if (added > 0) break; } } catch (err) { console.warn('[delivery-fallback]', { store: name, message: String(err?.message || err).slice(0, 120) }); } } }
    // 4) Merge per-store adapter results (Open Prices).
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
    const anyProviderOK = serpOK || hasDataOK || brightDataOK || exaOK || zenserpOK || tavilyOK;
    if (!anyProviderOK && !anyOffers) {
      throw tavilyError || hasDataError || brightDataError || exaError || serpError || zenserpError || Object.assign(new Error('No provider available.'), { status: 503 });
    }

    return stores.map((shop, index) => summarizeStoreOffers(shop, item, offersByStore[index], { maxItems: maxStoreItems }));
  };
  lookup.getStats = () => {
    const out = {};
    for (const name of ['tavily', 'hasdata', 'brightdata', 'exa', 'serpapi', 'zenserp']) {
      const remMs = Math.max(0, (providerCooldownUntil.get(name) || 0) - now());
      out[name] = {
        usedThisBoot: providerCalls.get(name) || 0,
        cooldownMinutes: remMs > 0 ? Math.ceil(remMs / 60000) : 0
      };
    }
    return out;
  };
  return lookup;
}
