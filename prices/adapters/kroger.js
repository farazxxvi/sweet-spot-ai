// Official Kroger OAuth2 Products API adapter.
// Silently returns [] when KROGER_CLIENT_ID / KROGER_CLIENT_SECRET are not set,
// and only runs for Kroger-family store banners.
const TOKEN_URL = 'https://api.kroger.com/v1/connect/oauth2/token';
const PRODUCTS_URL = 'https://api.kroger.com/v1/products';
const LOCATIONS_URL = 'https://api.kroger.com/v1/locations';

const KROGER_BANNERS = new Set([
  'kroger',
  'ralphs',
  'fred meyer',
  'king soopers',
  'smiths',
  'smith s',
  'frys',
  'fry s',
  'qfc',
  'harris teeter',
  'marianos',
  'mariano s',
  'pick n save',
  'metro market',
  'dillons',
  'city market',
  'food 4 less',
  'foods co',
  'bakers',
  'gerbes',
  'jay c',
  'pay less',
  'owens'
]);

const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function isKrogerBanner(shopName) {
  const norm = normalize(shopName);
  if (!norm) return false;
  if (KROGER_BANNERS.has(norm)) return true;
  for (const banner of KROGER_BANNERS) {
    if (norm.startsWith(`${banner} `) || norm === banner) return true;
  }
  return false;
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : null;
  } catch {
    return null;
  }
}

function pickKrogerImage(product) {
  const images = Array.isArray(product?.images) ? product.images : [];
  const front = images.find(img => img?.perspective === 'front') || images[0];
  const sizes = Array.isArray(front?.sizes) ? front.sizes : [];
  const preferred = sizes.find(s => s?.size === 'large') || sizes.find(s => s?.size === 'medium') || sizes[0];
  return safeHttpsUrl(preferred?.url);
}

let cachedToken = null;
let cachedTokenExpiresAt = 0;

async function getAccessToken({ clientId, clientSecret, request, now, timeoutMs }) {
  if (cachedToken && now() < cachedTokenExpiresAt) return cachedToken;
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const response = await request(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials&scope=product.compact',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (!data?.access_token) return null;
  const ttlMs = Math.max(60, Number(data.expires_in || 1800) - 60) * 1000;
  cachedToken = data.access_token;
  cachedTokenExpiresAt = now() + ttlMs;
  return cachedToken;
}

async function resolveLocationId({ token, zip, request, timeoutMs }) {
  if (!zip || !/^\d{5}$/.test(String(zip))) return null;
  try {
    const params = new URLSearchParams({
      'filter.zipCode.near': String(zip),
      'filter.limit': '1'
    });
    const response = await request(`${LOCATIONS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return null;
    const data = await response.json();
    const id = data?.data?.[0]?.locationId;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

export async function fetchKrogerPrices({
  shop,
  item,
  zip = '',
  matchingItem,
  request = fetch,
  now = Date.now,
  clientId = process.env.KROGER_CLIENT_ID,
  clientSecret = process.env.KROGER_CLIENT_SECRET,
  timeoutMs = 5000
}) {
  if (!clientId || !clientSecret || !isKrogerBanner(shop?.name)) return [];
  try {
    const token = await getAccessToken({ clientId, clientSecret, request, now, timeoutMs });
    if (!token) return [];
    const locationId = await resolveLocationId({ token, zip, request, timeoutMs });
    const params = new URLSearchParams({
      'filter.term': item,
      'filter.limit': '40'
    });
    if (locationId) params.set('filter.locationId', locationId);

    const response = await request(`${PRODUCTS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return [];
    const data = await response.json();
    const products = Array.isArray(data?.data) ? data.data : [];
    const results = [];

    for (const product of products) {
      const description = String(product?.description || '').trim();
      if (!description) continue;
      if (typeof matchingItem === 'function' && !matchingItem(description, item)) continue;
      const entry = Array.isArray(product?.items) ? product.items[0] : null;
      const priceObj = entry?.price;
      const promo = typeof priceObj?.promo === 'number' && priceObj.promo > 0 ? priceObj.promo : null;
      const regular = typeof priceObj?.regular === 'number' && priceObj.regular > 0 ? priceObj.regular : null;
      const price = promo ?? regular;
      if (!price || !Number.isFinite(price) || price <= 0 || price > 10000) continue;

      const size = typeof entry?.size === 'string' && entry.size.trim() ? ` (${entry.size.trim()})` : '';
      const productName = `${description}${size}`.slice(0, 200);
      const upc = typeof product?.upc === 'string' && product.upc ? product.upc : product?.productId;
      const slug = normalize(description).replace(/\s+/g, '-') || 'product';
      const sourceUrl = upc ? `https://www.kroger.com/p/${slug}/${upc}` : null;
      if (!sourceUrl || !safeHttpsUrl(sourceUrl)) continue;

      const stockLevel = entry?.inventory?.stockLevel;
      const online = stockLevel === 'HIGH' || stockLevel === 'LOW' ? 'in_stock' : stockLevel === 'TEMPORARILY_OUT_OF_STOCK' ? 'out_of_stock' : 'unknown';

      results.push({
        store: shop.name,
        productName,
        price,
        currency: 'USD',
        sourceUrl,
        imageUrl: pickKrogerImage(product),
        availability: { online, local: online },
        notes: 'Official Kroger catalog price; check store for current availability.',
        source: 'kroger_api'
      });
    }
    return results;
  } catch {
    return [];
  }
}

export function _resetKrogerTokenCache() {
  cachedToken = null;
  cachedTokenExpiresAt = 0;
}
