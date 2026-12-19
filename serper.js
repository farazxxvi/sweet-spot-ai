const tokenize = value => (value.toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?/g) || []);
const normalized = value => tokenize(value).join(' ');

function listingUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function usdPrice(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^\$\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?$/);
  return match ? Number(match[1].replace(/,/g, '') + '.' + (match[2] || '00')) : null;
}

export async function findWithSerper({ store, item, zip }, { apiKey = process.env.SERPER_API_KEY, request = fetch } = {}) {
  if (!apiKey) throw Object.assign(new Error('SERPER_API_KEY is not set.'), { status: 503 });
  const response = await request('https://google.serper.dev/shopping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: `${store} ${item}`, gl: 'us', hl: 'en' }),
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {
    const status = response.status === 429 || response.status === 402 ? 429 : response.status === 401 || response.status === 403 ? 503 : 502;
    throw Object.assign(new Error('Serper search failed.'), { status });
  }
  const data = await response.json();
  if (!data || typeof data !== 'object' || data.error) throw Object.assign(new Error('Serper returned an invalid response.'), { status: 502 });
  const words = tokenize(item);
  const matching = (Array.isArray(data.shopping) ? data.shopping : []).find(result => {
    if (!result || typeof result.title !== 'string' || typeof result.source !== 'string') return false;
    const titleWords = tokenize(result.title);
    return words.length > 0 && normalized(result.source) === normalized(store)
      && words.every(word => titleWords.includes(word))
      && listingUrl(result.link) && usdPrice(result.price) !== null;
  });
  if (!matching) return { productName: item, store, price: null, currency: null, unitSize: null, sourceUrl: null, notes: 'No matching online listing from this seller was found.' };
  return {
    productName: matching.title.slice(0, 200), store, price: usdPrice(matching.price),
    currency: 'USD', unitSize: null, sourceUrl: listingUrl(matching.link),
    notes: 'Online search listing; check the source for the exact size, restrictions, local price, and availability.'
  };
}
