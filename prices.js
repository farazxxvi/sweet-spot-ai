// Search results are treated as untrusted data. Only a matching retailer's own
// product page and an explicitly reported price can be presented to visitors.
const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = value => normalize(value).split(' ').filter(Boolean);
const retailers = [
  [['walmart','walmart supercenter','walmart neighborhood market'],'walmart.com'],
  [['target','target express'],'target.com'], [['cvs','cvs pharmacy'],'cvs.com'],
  [['walgreens','walgreens pharmacy'],'walgreens.com'], [['kroger'],'kroger.com'],
  [['safeway'],'safeway.com'], [['albertsons'],'albertsons.com'], [['publix','publix supermarket'],'publix.com'],
  [['wegmans'],'wegmans.com'], [['shoprite','shop rite'],'shoprite.com'],
  [['stop shop','stop and shop'],'stopandshop.com'], [['whole foods','whole foods market'],'wholefoodsmarket.com'],
  [['aldi'],'aldi.us'], [['costco','costco wholesale'],'costco.com'], [['food lion'],'foodlion.com'],
  [['giant','giant food'],'giantfood.com'], [['7 eleven'],'7-eleven.com'], [['king kullen'],'kingkullen.com']
];
function urlOf(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null; }
  catch { return null; }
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
  return Boolean(match && (match[0].includes(sourceName) || sourceName === normalize(match[1])));
}
function matchingItem(title, item) {
  const variants = word => {
    const forms = [word];
    if (/s$/.test(word) && word.length > 3 && !/(?:ss|us|is)$/.test(word)) forms.push(word.slice(0,-1));
    if (/ies$/.test(word) && word.length > 4) forms.push(`${word.slice(0,-3)}y`);
    return forms;
  };
  const requested = words(item), titleWords = words(title).flatMap(variants);
  return requested.length > 0 && requested.every(word => variants(word).some(form => titleWords.includes(form)));
}
function validPrice(value) { return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10000; }
function validPageToken(value) { return typeof value === 'string' && /^[A-Za-z0-9_+=\/-]{1,4096}$/.test(value); }
function explicitPrice(result) {
  const shown = typeof result.price === 'string' && /^(?:US\s*)?\$\s*\d{1,4}(?:\.\d{2})?$/.test(result.price.trim());
  const amount = shown ? Number(result.price.replace(/[^\d.]/g,'')) : null;
  return validPrice(result.extracted_price) && amount === result.extracted_price ? amount : null;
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
function safeImage(value) {
  const url = typeof value === 'string' && value.length <= 2000 ? urlOf(value) : null;
  return url && /(?:^|\.)(?:gstatic\.com|googleusercontent\.com)$/i.test(url.hostname) ? url.href : null;
}
function empty(shop, item) { return {store:shop.name,productName:item,price:null,currency:null,sourceUrl:null,imageUrl:null,availability:{online:'unknown',local:'unknown'},notes:'No direct price found.'}; }
function listed(shop, name, price, url, availability = 'unknown', image = null) { return {store:shop.name,productName:name.slice(0,200),price,currency:'USD',sourceUrl:url,imageUrl:safeImage(image),availability:{online:availability,local:'unknown'},notes:'Check the retailer for current price and availability.'}; }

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
    if (entries.size >= 100) entries.delete(entries.keys().next().value);
    const value = Promise.resolve().then(load);
    const entry = {expiresAt:now()+ttlMs,value};
    entries.set(key,entry);
    try {
      const result = await value;
      if (entries.get(key) === entry) entry.expiresAt = now() + valueTtl(result);
      return result;
    } catch (error) { if (entries.get(key) === entry) entries.delete(key); throw error; }
  };
  get.peek = peek;
  return get;
}
function providerError(status, retryHeader) {
  const code = status === 429 ? 429 : [401,402,403,432,433].includes(status) ? 503 : 502;
  const retryAfterSeconds = code === 429 ? (retryHeader == null ? 60 : Number(retryHeader)) : undefined;
  return Object.assign(new Error('Search provider unavailable.'), {status:code,retryAfterSeconds});
}
function providerResultTtl(result) {
  if (!result.error) return 15 * 60 * 1000;
  if (result.error.status !== 429) return 10 * 1000;
  const seconds = Number.isFinite(result.error.retryAfterSeconds) ? result.error.retryAfterSeconds : 60;
  return Math.max(1, Math.min(120, seconds)) * 1000;
}
export function createPriceFinder({request = fetch, now = Date.now, serpKey = () => process.env.SERPAPI_API_KEY, tavilyKey = () => process.env.TAVILY_API_KEY} = {}) {
  const getSerp = sharedCache(15 * 60 * 1000, now);
  // One product lookup per dessert, shared across every shop batch.
  const getProduct = sharedCache(15 * 60 * 1000, now, providerResultTtl);
  const getTavily = sharedCache(15 * 60 * 1000, now, providerResultTtl);
  async function serpSearch(item, key) {
    const params = new URLSearchParams({engine:'google_shopping',q:item,gl:'us',hl:'en',api_key:key});
    // The provider requires the key as a query parameter. Never log the URL.
    const response = await request(`https://serpapi.com/search.json?${params}`,{signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw providerError(response.status,response.headers?.get?.('retry-after'));
    const data = await response.json();
    // SerpApi can return an error message for a successful search with no
    // matches. Treat that as an empty result, not a failed request to retry.
    const noResults = data?.search_metadata?.status === 'Success' &&
      typeof data.error === 'string' && /^Google hasn't returned any results for this query\.?$/i.test(data.error);
    if (!data || (data.error && !noResults) || (data.search_metadata?.status && data.search_metadata.status !== 'Success') || (data.shopping_results !== undefined && !Array.isArray(data.shopping_results))) throw providerError(502);
    return data.shopping_results || [];
  }
  async function tavilySearch(item, key) {
    const response = await request('https://api.tavily.com/search',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
      body:JSON.stringify({query:`${item} price buy`,search_depth:'basic',max_results:20,include_answer:false,include_raw_content:false}),
      signal:AbortSignal.timeout(30000)
    });
    if (!response.ok) throw providerError(response.status,response.headers?.get?.('retry-after'));
    const data=await response.json();
    if (!Array.isArray(data?.results)) throw providerError(502);
    return data.results;
  }
  async function productSearch(candidate, key) {
    const params = new URLSearchParams({engine:'google_product',gl:'us',hl:'en',api_key:key});
    // The token selects the exact offer and variant returned by Shopping.
    if (validPageToken(candidate.immersive_product_page_token)) params.set('page_token',candidate.immersive_product_page_token);
    else params.set('product_id',candidate.product_id);
    const response = await request(`https://serpapi.com/search.json?${params}`,{signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw providerError(response.status,response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!data || data.error || (data.product_results !== undefined && (typeof data.product_results !== 'object' || !data.product_results))) throw providerError(502);
    return data.product_results || {};
  }
  return async ({item, stores, availabilityOnly = false, bypassCache = false}) => {
    // Tavily snippets do not provide reliable structured stock availability.
    const serp = serpKey(), tavily = availabilityOnly ? '' : tavilyKey();
    if (!serp && !tavily) throw Object.assign(new Error('Price service is not configured.'),{status:503});
    const cacheKey = normalize(item);
    let shopping = [], web = [], serpError, tavilyError, serpOK = false, tavilyOK = false;
    if (serp) {
      try { shopping = await (bypassCache ? serpSearch(item,serp) : getSerp(cacheKey,()=>serpSearch(item,serp))); serpOK = true; }
      catch (error) { serpError = error; }
    }
    const matches = stores.map(shop => {
      const candidates = shopping.flatMap(result => {
        if (result.multiple_sources || !sameSeller(result.source,shop) || !matchingItem(result.title,item)) return [];
        const price = explicitPrice(result), url = directUrl(result.link,shop) || directUrl(result.product_link,shop);
        return price && url ? [listed(shop,result.title,price,url,onlineAvailability(result),result.thumbnail)] : [];
      });
      return candidates.sort((a,b)=>a.price-b.price)[0] || null;
    });
    // Google Shopping frequently links to a Google product page instead of a
    // retailer. Fetch one matching product's offers, not one request per shop.
    if (serpOK && (availabilityOnly || matches.some(value=>!value))) {
      // Only spend the shared product-detail request on a seller that is
      // actually in this batch. Otherwise an unrelated first result could
      // occupy the cache and prevent a later nearby seller from being checked.
      const nearbySource = result => stores.some((shop,index)=>(availabilityOnly || !matches[index]) && sameSeller(result.source,shop));
      const candidates = shopping.filter(result => nearbySource(result) && matchingItem(result.title,item) && (
        (typeof result.product_id === 'string' && /^\d{1,32}$/.test(result.product_id)) ||
        validPageToken(result.immersive_product_page_token)
      ));
      candidates.sort((a,b)=>Number(Boolean(b.multiple_sources))-Number(Boolean(a.multiple_sources)));
      const priorProduct = bypassCache ? undefined : getProduct.peek(cacheKey);
      if (priorProduct || candidates.length) {
        // Reuse an existing lookup even if this batch has no matching shopping
        // source. Cache errors briefly to avoid repeated immediate quota calls.
        const loadProduct = async()=>{
          try { return {data:await productSearch(candidates[0],serp)}; }
          catch (error) { return {error}; }
        };
        const product = await (priorProduct || (bypassCache ? loadProduct() : getProduct(cacheKey,loadProduct)));
        if (product.error) serpError = product.error;
        const data = product.data;
        if (data && matchingItem(data.title,item) && Array.isArray(data.stores)) {
          stores.forEach((shop,index)=>{
            const offers = data.stores.flatMap(offer=>{
              if (!sameSeller(offer.name,shop) || (offer.title && !matchingItem(offer.title,item))) return [];
              const price = explicitPrice(offer), url = directUrl(offer.link,shop);
              return price && url ? [listed(shop,offer.title || data.title,price,url,onlineAvailability(offer),offer.thumbnail || (Array.isArray(data.thumbnails) ? data.thumbnails[0] : null))] : [];
            });
            if (matches[index]) offers.push(matches[index]);
            matches[index] = offers.sort((a,b)=>a.price-b.price)[0] || null;
          });
        }
      }
    }
    if (tavily && matches.some(value=>!value)) {
      try {
        const result = await getTavily(cacheKey,async()=>{
          try { return {data:await tavilySearch(item,tavily)}; }
          catch (error) { return {error}; }
        });
        if (result.error) throw result.error;
        web = result.data; tavilyOK = true;
      }
      catch (error) { tavilyError = error; }
    }
    if (availabilityOnly && serpError && !matches.some(value=>value?.availability?.online && value.availability.online !== 'unknown')) throw serpError;
    if ((!serpOK || ((serpError || tavilyError) && !matches.some(Boolean))) && !tavilyOK) throw tavilyError || serpError || Object.assign(new Error('No provider available.'),{status:503});
    return stores.map((shop,index) => {
      if (matches[index]) return matches[index];
      const candidates = web.flatMap(result=>{
        if (!matchingItem(result.title,item)) return [];
        const url=directUrl(result.url,shop), price=priceFromSnippet(result,item);
        return url && price ? [listed(shop,result.title,price,url)] : [];
      });
      return candidates.sort((a,b)=>a.price-b.price)[0] || empty(shop,item);
    });
  };
}
