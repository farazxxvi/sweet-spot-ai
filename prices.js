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
function empty(shop, item) { return {store:shop.name,productName:item,price:null,currency:null,sourceUrl:null,notes:'No direct price found.'}; }
function listed(shop, name, price, url) { return {store:shop.name,productName:name.slice(0,200),price,currency:'USD',sourceUrl:url,notes:'Check the retailer for current price and availability.'}; }

function sharedCache(ttlMs, now) {
  const entries = new Map();
  return async (key, load) => {
    const previous = entries.get(key);
    if (previous && now() - previous.at < ttlMs) return previous.value;
    if (previous) entries.delete(key);
    if (entries.size >= 100) entries.delete(entries.keys().next().value);
    const value = Promise.resolve().then(load);
    entries.set(key,{at:now(),value});
    try { return await value; } catch (error) { if (entries.get(key)?.value === value) entries.delete(key); throw error; }
  };
}
function providerError(status, retryHeader) {
  const code = status === 429 ? 429 : [401,402,403,432,433].includes(status) ? 503 : 502;
  const retryAfterSeconds = code === 429 ? (retryHeader == null ? 60 : Number(retryHeader)) : undefined;
  return Object.assign(new Error('Search provider unavailable.'), {status:code,retryAfterSeconds});
}
export function createPriceFinder({request = fetch, now = Date.now, serpKey = () => process.env.SERPAPI_API_KEY, tavilyKey = () => process.env.TAVILY_API_KEY} = {}) {
  const getSerp = sharedCache(15 * 60 * 1000, now);
  // One product lookup per dessert, shared across every shop batch.
  const getProduct = sharedCache(15 * 60 * 1000, now);
  const getTavily = sharedCache(15 * 60 * 1000, now);
  async function serpSearch(item, key) {
    const params = new URLSearchParams({engine:'google_shopping',q:item,gl:'us',hl:'en',api_key:key});
    // The provider requires the key as a query parameter. Never log the URL.
    const response = await request(`https://serpapi.com/search.json?${params}`,{signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw providerError(response.status,response.headers?.get?.('retry-after'));
    const data = await response.json();
    if (!data || data.error || (data.shopping_results !== undefined && !Array.isArray(data.shopping_results))) throw providerError(502);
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
  return async ({item, stores}) => {
    const serp = serpKey(), tavily = tavilyKey();
    if (!serp && !tavily) throw Object.assign(new Error('Price service is not configured.'),{status:503});
    const cacheKey = normalize(item);
    let shopping = [], web = [], serpError, tavilyError, serpOK = false, tavilyOK = false;
    if (serp) {
      try { shopping = await getSerp(cacheKey,()=>serpSearch(item,serp)); serpOK = true; }
      catch (error) { serpError = error; }
    }
    console.info('Price diagnostic:', JSON.stringify({serpConfigured: Boolean(serp), tavilyConfigured: Boolean(tavily), serpOK, shoppingCount: shopping.length, examples: shopping.slice(0, 40).map(r => ({ title: r.title, source: r.source, multiple: Boolean(r.multiple_sources), hasId: Boolean(r.product_id), hasToken: Boolean(r.immersive_product_page_token), hasLink: Boolean(r.link), price: r.price }))}));
    const matches = stores.map(shop => {
      const candidates = shopping.flatMap(result => {
        if (result.multiple_sources || !sameSeller(result.source,shop) || !matchingItem(result.title,item)) return [];
        const price = explicitPrice(result), url = directUrl(result.link,shop) || directUrl(result.product_link,shop);
        return price && url ? [listed(shop,result.title,price,url)] : [];
      });
      return candidates.sort((a,b)=>a.price-b.price)[0] || null;
    });
    // Google Shopping frequently links to a Google product page instead of a
    // retailer. Fetch one matching product's offers, not one request per shop.
    if (serpOK && matches.some(value=>!value)) {
      const candidates = shopping.filter(result => matchingItem(result.title,item) && (
        (typeof result.product_id === 'string' && /^\d{1,32}$/.test(result.product_id)) ||
        validPageToken(result.immersive_product_page_token)
      ));
      // Prefer an offer already associated with a shop in this batch. A broad
      // multi-seller product from an unrelated retailer may not include any
      // nearby chain, even though it appears first in Shopping results.
      const nearbySource = result => stores.some((shop,index)=>!matches[index] && sameSeller(result.source,shop));
      candidates.sort((a,b)=>Number(nearbySource(b))-Number(nearbySource(a)) || Number(Boolean(b.multiple_sources))-Number(Boolean(a.multiple_sources)));
      if (candidates.length) {
        // Cache failures too, so a quota error does not trigger one retry per batch.
        const product = await getProduct(cacheKey,async()=>{
          try { return {data:await productSearch(candidates[0],serp)}; }
          catch (error) { return {error}; }
        });
        if (product.error) serpError = product.error;
        const data = product.data;
        console.info('Product diagnostic:', JSON.stringify({hasError: Boolean(product.error), status: product.error?.status, title: data?.title, offers: data?.stores?.map(s => ({name:s.name,title:s.title,price:s.price,hasLink:Boolean(s.link)})).slice(0, 10)}));
        if (data && matchingItem(data.title,item) && Array.isArray(data.stores)) {
          stores.forEach((shop,index)=>{
            const offers = data.stores.flatMap(offer=>{
              if (!sameSeller(offer.name,shop) || (offer.title && !matchingItem(offer.title,item))) return [];
              const price = explicitPrice(offer), url = directUrl(offer.link,shop);
              return price && url ? [listed(shop,offer.title || data.title,price,url)] : [];
            });
            if (matches[index]) offers.push(matches[index]);
            matches[index] = offers.sort((a,b)=>a.price-b.price)[0] || null;
          });
        }
      }
    }
    if (tavily && matches.some(value=>!value)) {
      try { web = await getTavily(cacheKey,()=>tavilySearch(item,tavily)); tavilyOK = true; }
      catch (error) { tavilyError = error; }
    }
    if ((!serpOK || (serpError?.status === 429 && !matches.some(Boolean))) && !tavilyOK) throw tavilyError || serpError || Object.assign(new Error('No provider available.'),{status:503});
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
