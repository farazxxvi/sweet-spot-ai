// Zero-key Open Prices adapter (Open Food Facts crowdsourced price database).
// Queries https://prices.openfoodfacts.org/api/v1/prices when an OSM store ID
// is available, with a short timeout and clear User-Agent.
const OPEN_PRICES_ENDPOINT = 'https://prices.openfoodfacts.org/api/v1/prices';
const USER_AGENT = 'SweetSpotAI/2.0 (https://github.com/farazxxvi/sweet-spot-ai)';

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : null;
  } catch {
    return null;
  }
}

export function pickOpenFoodFactsImage(product) {
  const display = product?.selected_images?.front?.display;
  if (display && typeof display === 'object') {
    const preferred = display.en || Object.values(display).find(v => typeof v === 'string');
    const url = safeHttpsUrl(preferred);
    if (url && !/front_es\.\d+\.200\.jpg/i.test(url)) return url;
  }
  const front = safeHttpsUrl(product?.image_front_url);
  if (front && !/front_es\.\d+\.200\.jpg/i.test(front)) return front;
  const fallback = safeHttpsUrl(product?.image_front_small_url);
  if (fallback && !/front_es\.\d+\.200\.jpg/i.test(fallback)) return fallback;
  return null;
}

export async function fetchOpenPrices({ shop, item, matchingItem, request = fetch, timeoutMs = 5000 }) {
  const osmId = shop?.osmId ?? shop?.osm_id;
  if (osmId == null || !/^\d{1,20}$/.test(String(osmId))) return [];
  const rawType = String(shop?.osmType ?? shop?.osm_type ?? 'NODE').toUpperCase();
  const osmType = ['NODE', 'WAY', 'RELATION'].includes(rawType) ? rawType : 'NODE';

  const params = new URLSearchParams({
    location_osm_id: String(osmId),
    location_osm_type: osmType,
    currency: 'USD',
    size: '40',
    order_by: '-date'
  });

  try {
    const response = await request(`${OPEN_PRICES_ENDPOINT}?${params}`, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return [];
    const data = await response.json();
    const rows = Array.isArray(data?.items) ? data.items : [];
    const matches = [];
    for (const row of rows) {
      if (row?.currency !== 'USD') continue;
      const price = typeof row?.price === 'number' ? row.price : Number(row?.price);
      if (!Number.isFinite(price) || price <= 0 || price > 10000) continue;
      const productName = String(row?.product_name || row?.product?.product_name || '').trim();
      if (!productName) continue;
      if (typeof matchingItem === 'function' && !matchingItem(productName, item)) continue;
      const code = typeof row?.product_code === 'string' && /^\d{4,18}$/.test(row.product_code) ? row.product_code : null;
      const sourceUrl = code
        ? `https://world.openfoodfacts.org/product/${code}`
        : `https://prices.openfoodfacts.org/locations/${row?.location_id || ''}`;
      if (!safeHttpsUrl(sourceUrl)) continue;
      matches.push({
        store: shop.name,
        productName: productName.slice(0, 200),
        price,
        currency: 'USD',
        sourceUrl,
        imageUrl: pickOpenFoodFactsImage(row?.product),
        availability: { online: 'unknown', local: 'unknown' },
        notes: 'Community-reported price from Open Prices; verify in store.',
        source: 'open_prices',
        normalizedTitle: normalize(productName)
      });
    }
    return matches;
  } catch {
    return [];
  }
}
