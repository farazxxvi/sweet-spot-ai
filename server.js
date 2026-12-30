import express from 'express';
import { findWithGroq } from './groq.js';
import { createPriceFinder } from './prices.js';
import { findRecommendationWithFallback } from './ai.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { findNutrition } from './nutrition.js';
import * as priceCache from './priceCache.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TTL = 6 * 60 * 60 * 1000;
const CACHE_VERSION = 'v2';
const normalize = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const searchPrices = createPriceFinder();
const defaultPriceLookup = input => (process.env.TAVILY_API_KEY || process.env.HASDATA_API_KEY || process.env.BRIGHTDATA_API_KEY || process.env.EXA_API_KEY || process.env.SERPAPI_API_KEY || process.env.ZENSERP_API_KEY) ? searchPrices(input) : findWithGroq(input);
const defaultAvailabilityLookup = async ({ item, store }) => (await searchPrices({ item, stores: [{ name: store }], availabilityOnly: true, bypassCache: true }))[0];
const recommendationOptions = ['Oreo cookies', 'Kinder Bueno', 'Reese’s Peanut Butter Cups', 'Snickers', 'M&M’s', 'Kit Kat', 'Twix', 'Skittles', 'Sour Patch Kids', 'Haribo Goldbears'];

export async function findRecommendation({ craving, candidates }, { apiKey = process.env.GROQ_API_KEY, request = fetch, env = process.env } = {}) {
  const effectiveEnv = apiKey === process.env.GROQ_API_KEY ? env : { ...env, GROQ_API_KEY: apiKey };
  return findRecommendationWithFallback({ craving, candidates }, { env: effectiveEnv, request });
}

function withRangeFields(result) {
  if (!result || typeof result !== 'object') return result;
  const items = Array.isArray(result.items) ? result.items : [];
  const validPrices = items
    .map(i => i?.price)
    .filter(p => typeof p === 'number' && Number.isFinite(p) && p > 0);
  const singlePrice = typeof result.price === 'number' && Number.isFinite(result.price) && result.price > 0 ? result.price : null;
  const minPrice = typeof result.minPrice === 'number' && Number.isFinite(result.minPrice)
    ? result.minPrice
    : validPrices.length ? Math.min(...validPrices) : singlePrice;
  const maxPrice = typeof result.maxPrice === 'number' && Number.isFinite(result.maxPrice)
    ? result.maxPrice
    : validPrices.length ? Math.max(...validPrices) : singlePrice;
  const optionCount = typeof result.optionCount === 'number' && Number.isFinite(result.optionCount)
    ? result.optionCount
    : items.length || (singlePrice !== null ? 1 : 0);
  return { ...result, minPrice, maxPrice, optionCount, items };
}

export function createApp({ lookup = async ({ store, item, zip }) => (await defaultPriceLookup({ item, zip, stores: [{ name: store }] }))[0], batchLookup = defaultPriceLookup, availabilityLookup = defaultAvailabilityLookup, nutritionLookup = findNutrition, recommendationLookup = findRecommendation, shopFetch = fetch, now = Date.now } = {}) {
  const app = express();
  const cache = new Map();
  const requests = new Map();
  const nutritionRequests = new Map();
  const nutritionCache = new Map();
  const batchCache = new Map();
  const batchRequests = new Map();
  let nextPriceStart = 0;
  let priceRequestActive = false;
  const shopsCache = new Map();
  const shopsRequests = new Map();
  const recommendationRequests = new Map();
  const recommendationCache = new Map();
  const availabilityRequests = new Map();
  const frontendOrigin = process.env.FRONTEND_ORIGIN?.trim().replace(/\/$/, '');
  if (process.env.RENDER) app.set('trust proxy', 1);
  // CORS controls browser access; it is not authentication or an abuse barrier.
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    const ownOrigin = `${req.protocol}://${req.get('host')}`;
    res.vary('Origin');
    if (origin && origin !== ownOrigin && origin !== frontendOrigin) return res.status(403).json({ error: 'This site is not allowed to use the price service.' });
    if (origin) res.set('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.sendStatus(204);
    }
    next();
  });
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  const sweetPhotoCache = new Map();
  const BAD_PHOTO_RE = /(hand|holding|selfie|review|blog|reddit|pinterest|tiktok|instagram|youtube|flickr|imgur|ugc|unbox|eating|person|face|kitchen|table)/i;
  app.get('/api/sweet-photo', (req, res) => res.json({ url: null }));

  const CREDITS_TTL_MS = 5 * 60 * 1000;
  let creditsCache = { at: 0, payload: null };

  async function fetchJsonSafe(url, headers = {}) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function loadCreditsPayload() {
    const stats = typeof searchPrices.getStats === 'function' ? searchPrices.getStats() : {};
    const readStats = (name) => stats[name] || { usedThisBoot: 0, cooldownMinutes: 0 };
    const mk = (provider, label, configured, partial = {}) => {
      const st = readStats(provider);
      const cooldownMinutes = Number(st.cooldownMinutes || 0);
      const base = {
        provider,
        label,
        remaining: null,
        limit: null,
        used: Number(st.usedThisBoot || 0),
        unit: 'credits',
        status: !configured ? 'unconfigured' : (cooldownMinutes > 0 ? 'cooldown' : (partial.remaining === 0 ? 'exhausted' : 'ok')),
        cooldownMinutes,
        source: configured ? 'session' : 'none'
      };
      return { ...base, ...partial, cooldownMinutes, status: !configured ? 'unconfigured' : (cooldownMinutes > 0 ? 'cooldown' : (partial.status || (partial.remaining === 0 ? 'exhausted' : 'ok'))) };
    };

    const tvKey = (process.env.TAVILY_API_KEY || '').trim();
    const hdKey = (process.env.HASDATA_API_KEY || '').trim();
    const bdKey = (process.env.BRIGHTDATA_API_KEY || '').trim();
    const spKey = (process.env.SERPAPI_API_KEY || '').trim();
    const exaKey = (process.env.EXA_API_KEY || '').trim();
    const zsKey = (process.env.ZENSERP_API_KEY || '').trim();

    const tasks = [
      (async () => {
        if (!tvKey) return mk('tavily', 'Tavily', false);
        try {
          const d = await fetchJsonSafe('https://api.tavily.com/usage', { Authorization: `Bearer ${tvKey}` });
          const limit = Number(d?.key?.limit ?? d?.account?.plan_limit);
          const used = Number(d?.key?.usage ?? d?.account?.plan_usage);
          if (Number.isFinite(limit) && Number.isFinite(used)) {
            return mk('tavily', 'Tavily', true, { remaining: Math.max(0, limit - used), limit, used, source: 'live' });
          }
        } catch {}
        return mk('tavily', 'Tavily', true);
      })(),
      (async () => {
        if (!hdKey) return mk('hasdata', 'HasData', false);
        try {
          const d = await fetchJsonSafe('https://api.hasdata.com/user/me/usage', { 'x-api-key': hdKey });
          const limit = Number(d?.creditsLimit ?? d?.limit ?? d?.totalCredits ?? d?.monthlyLimit);
          const remRaw = d?.availableCredits ?? d?.creditsLeft ?? d?.remaining ?? d?.credits_left;
          const usedRaw = d?.usedCredits ?? d?.used ?? d?.creditsUsed;
          const remaining = remRaw != null && Number.isFinite(Number(remRaw)) ? Math.max(0, Number(remRaw))
            : (Number.isFinite(limit) && usedRaw != null && Number.isFinite(Number(usedRaw)) ? Math.max(0, limit - Number(usedRaw)) : null);
          const used = usedRaw != null && Number.isFinite(Number(usedRaw)) ? Number(usedRaw)
            : (Number.isFinite(limit) && remaining != null ? Math.max(0, limit - remaining) : readStats('hasdata').usedThisBoot);
          if (remaining != null) {
            return mk('hasdata', 'HasData', true, { remaining, limit: Number.isFinite(limit) ? limit : null, used, source: 'live' });
          }
        } catch {}
        return mk('hasdata', 'HasData', true);
      })(),
      (async () => {
        if (!bdKey) return mk('brightdata', 'Bright Data', false);
        try {
          const ft = await fetchJsonSafe('https://api.brightdata.com/trials/free_tier', { Authorization: `Bearer ${bdKey}` });
          const rem = Number(ft?.left ?? ft?.remaining ?? ft?.free_tier_left);
          const lim = Number(ft?.included ?? ft?.limit ?? ft?.total);
          const used = Number(ft?.used ?? (Number.isFinite(lim) && Number.isFinite(rem) ? lim - rem : NaN));
          if (Number.isFinite(rem)) {
            return mk('brightdata', 'Bright Data', true, { remaining: Math.max(0, rem), limit: Number.isFinite(lim) ? lim : null, used: Number.isFinite(used) ? used : readStats('brightdata').usedThisBoot, source: 'live' });
          }
        } catch {}
        try {
          const bal = await fetchJsonSafe('https://api.brightdata.com/customer/balance', { Authorization: `Bearer ${bdKey}` });
          const usd = Number(bal?.balance ?? 0) + Number(bal?.credit ?? 0);
          if (Number.isFinite(usd)) {
            return mk('brightdata', 'Bright Data', true, { remaining: Number(usd.toFixed(2)), limit: null, used: Number(bal?.pending_costs ?? readStats('brightdata').usedThisBoot), unit: 'usd', source: 'live' });
          }
        } catch {}
        return mk('brightdata', 'Bright Data', true);
      })(),
      (async () => {
        if (!spKey) return mk('serpapi', 'SerpApi', false);
        try {
          const d = await fetchJsonSafe(`https://serpapi.com/account.json?api_key=${encodeURIComponent(spKey)}`);
          const remaining = Number(d?.total_searches_left);
          const limit = Number(d?.searches_per_month);
          const used = Number(d?.this_month_usage);
          if (Number.isFinite(remaining)) {
            return mk('serpapi', 'SerpApi', true, { remaining: Math.max(0, remaining), limit: Number.isFinite(limit) ? limit : null, used: Number.isFinite(used) ? used : readStats('serpapi').usedThisBoot, source: 'live' });
          }
        } catch {}
        return mk('serpapi', 'SerpApi', true);
      })()
    ];

    tasks.push((async () => mk('exa', 'Exa', Boolean(exaKey)))());
    tasks.push((async () => mk('zenserp', 'Zenserp', Boolean(zsKey)))());
    const providers = await Promise.all(tasks);
    return { updatedAt: new Date().toISOString(), providers };
  }

  app.get('/api/credits', async (req, res) => {
    const t = now();
    if (creditsCache.payload && t - creditsCache.at < CREDITS_TTL_MS) {
      return res.json(creditsCache.payload);
    }
    try {
      const payload = await loadCreditsPayload();
      creditsCache = { at: now(), payload };
      return res.json(payload);
    } catch {
      return res.status(502).json({ error: 'Could not load provider credit status.' });
    }
  });
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(ROOT, 'public')));
  app.post('/api/check-availability', async (req, res) => {
    const { item, store } = req.body ?? {};
    if (typeof item !== 'string' || !item.trim() || item.length > 150 || typeof store !== 'string' || !store.trim() || store.length > 120) {
      return res.status(400).json({ error: 'Enter a treat and a shop name.' });
    }
    const current = now(), ip = req.ip || 'unknown';
    for (const [client, value] of availabilityRequests) if (current >= value.reset) availabilityRequests.delete(client);
    const limit = availabilityRequests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 10) return res.status(429).json({ error: 'Too many availability checks. Please try again later.' });
    limit.count++; availabilityRequests.set(ip, limit);
    if (availabilityRequests.size > 5000) availabilityRequests.delete(availabilityRequests.keys().next().value);
    try {
      const result = await availabilityLookup({ item: item.trim(), store: store.trim() });
      const status = ['in_stock', 'out_of_stock'].includes(result?.availability?.online) ? result.availability.online : 'unknown';
      return res.json({
        availability: { online: status, local: 'unknown' }, productName: result?.productName || item.trim(), price: result?.price ?? null, sourceUrl: result?.sourceUrl || null,
        requestedAt: new Date(now()).toISOString(), providerMayBeCached: true, note: 'Search results may be cached for up to an hour; the underlying data may be older or change. Local store stock is not verified; check the retailer.'
      });
    } catch (error) {
      const code = error?.status === 429 ? 429 : error?.status === 503 ? 503 : 502;
      return res.status(code).json({ error: code === 429 ? 'The availability service reached a usage limit. Please try again later.' : code === 503 ? 'The availability service is not configured or has no available usage.' : 'Availability could not be checked. Please try again.' });
    }
  });
  app.post('/api/recommendations', async (req, res) => {
    const { craving, candidates: requested = recommendationOptions } = req.body ?? {};
    if (typeof craving !== 'string' || !craving.trim() || craving.length > 160 || !Array.isArray(requested) || !requested.length || requested.length > recommendationOptions.length || requested.some(option => typeof option !== 'string' || !recommendationOptions.includes(option))) {
      return res.status(400).json({ error: 'Enter a craving and choose from the available treats.' });
    }
    const candidates = [...new Set(requested)];
    const key = JSON.stringify([normalize(craving), candidates]);
    const previous = recommendationCache.get(key), current = now();
    if (previous && current - previous.at < 15 * 60 * 1000) return res.json(previous.value);
    if (previous) recommendationCache.delete(key);
    for (const [client, value] of recommendationRequests) if (current >= value.reset) recommendationRequests.delete(client);
    const ip = req.ip || 'unknown';
    const limit = recommendationRequests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 10) return res.status(429).json({ error: 'Too many recommendations. Please try again later.' });
    limit.count++; recommendationRequests.set(ip, limit);
    if (recommendationRequests.size > 5000) recommendationRequests.delete(recommendationRequests.keys().next().value);
    try {
      const recommendation = await recommendationLookup({ craving: craving.trim(), candidates });
      if (!candidates.includes(recommendation)) throw Object.assign(new Error('Invalid recommendation.'), { status: 502 });
      const value = { recommendation, reason: 'A pick based on your craving from the treats shown.' };
      if (recommendationCache.size >= 200) recommendationCache.delete(recommendationCache.keys().next().value);
      recommendationCache.set(key, { at: now(), value });
      return res.json(value);
    } catch (error) {
      const code = error?.status === 429 ? 429 : error?.status === 503 ? 503 : 502;
      return res.status(code).json({ error: code === 429 ? 'Recommendations are temporarily rate limited. Try again later.' : code === 503 ? 'Recommendations are not configured or the service key is invalid.' : 'Recommendations are temporarily unavailable. Please try again.' });
    }
  });
  app.post('/api/nutrition', async (req, res) => {
    const item = req.body?.item;
    if (typeof item !== 'string' || !item.trim() || item.length > 120) return res.status(400).json({ error: 'Enter a food name of up to 120 characters.' });
    const current = now();
    for (const [ip, value] of nutritionRequests) if (current >= value.reset) nutritionRequests.delete(ip);
    const ip = req.ip || 'unknown';
    const limit = nutritionRequests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 10) return res.status(429).json({ error: 'Too many nutrition searches. Please try again later.' });
    limit.count++; nutritionRequests.set(ip, limit);
    if (nutritionRequests.size > 5000) nutritionRequests.delete(nutritionRequests.keys().next().value);
    const key = normalize(item);
    const existing = nutritionCache.get(key);
    if (existing && current - existing.at < TTL) return res.json(existing.value);
    if (existing) nutritionCache.delete(key);
    try {
      const result = await nutritionLookup(item.trim());
      if (result.status === 'unavailable') return res.status(503).json(result);
      if (result.status === 'invalid') return res.status(400).json(result);
      for (const [k, entry] of nutritionCache) if (now() - entry.at >= TTL) nutritionCache.delete(k);
      if (nutritionCache.size >= 300) nutritionCache.delete(nutritionCache.keys().next().value);
      nutritionCache.set(key, { at: now(), value: result });
      return res.json(result);
    } catch {
      return res.status(502).json({ error: 'Nutrition data is temporarily unavailable.' });
    }
  });
  app.post('/api/shops', async (req, res) => {
    const { lat, lon, radius = 5000 } = req.body ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return res.status(400).json({ error: 'Enter a valid location.' });
    }
    if (![5000, 10000, 20000].includes(radius)) return res.status(400).json({ error: 'Choose a valid search radius.' });
    const key = `${lat.toFixed(4)},${lon.toFixed(4)},${radius}`;
    const previous = shopsCache.get(key);
    if (previous && now() - previous.at < 5 * 60 * 1000) return res.json({ elements: previous.elements, radius });
    const current = now(), ip = req.ip || 'unknown';
    for (const [client, value] of shopsRequests) if (current >= value.reset) shopsRequests.delete(client);
    const limit = shopsRequests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 60) return res.status(429).json({ error: 'Too many shop searches. Please try again later.' });
    limit.count++; shopsRequests.set(ip, limit);
    if (shopsRequests.size > 5000) shopsRequests.delete(shopsRequests.keys().next().value);
    const query = `[out:json][timeout:20];nwr["shop"~"^(confectionery|chocolate|supermarket|convenience|grocery|department_store|variety_store|wholesale|chemist|bakery|pastry|ice_cream|deli|general)$"](around:${radius},${lat},${lon});out center tags;`;
    const northAmerica = lat >= 7 && lat <= 85 && lon >= -170 && lon <= -50;
    const endpoints = [northAmerica && 'https://ovp.dresel.systems/api-na/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'].filter(Boolean);
    for (const endpoint of endpoints) {
      try {
        const response = await shopFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(12000) });
        if (!response.ok) continue;
        const data = await response.json();
        if (!Array.isArray(data.elements)) continue;
        const elements = data.elements.slice(0, 2000);
        if (shopsCache.size >= 200) shopsCache.delete(shopsCache.keys().next().value);
        shopsCache.set(key, { at: now(), elements });
        return res.json({ elements, radius });
      } catch { /* Try another provider. */ }
    }
    return res.status(503).json({ error: 'Shop data is temporarily unavailable. Please try again.' });
  });
  app.post('/api/find-price', async (req, res) => {
    const { store, item, zip = '' } = req.body ?? {};
    if (typeof store !== 'string' || typeof item !== 'string' || typeof zip !== 'string' || !store.trim() || !item.trim() || store.length > 120 || item.length > 200 || (zip && !/^\d{5}(?:-\d{4})?$/.test(zip.trim()))) {
      return res.status(400).json({ error: 'Enter a store and item, and use a valid US ZIP code if provided.' });
    }
    const values = { store: store.trim(), item: item.trim(), zip: zip.trim() };
    // Versioned cache key so stale single-item entries are never served.
    const key = JSON.stringify([CACHE_VERSION, values.store, values.item, values.zip].map(normalize));
    const previous = cache.get(key);
    if (previous && now() - previous.at < TTL) return res.json({ ...previous.value, cached: true });
    if (previous) cache.delete(key);
    // Basic per-instance limit; use a shared gateway/limiter for public production.
    const current = now();
    for (const [ip, value] of requests) if (current >= value.reset) requests.delete(ip);
    const ip = req.ip || 'unknown';
    const limit = requests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 120) return res.status(429).json({ error: 'Too many searches. Please try again in a few minutes.' });
    limit.count++; requests.set(ip, limit);
    if (requests.size > 5000) requests.delete(requests.keys().next().value);
    try {
      const result = withRangeFields(await lookup(values));
      // Keep the process-local cache bounded and remove expired entries.
      for (const [k, entry] of cache) if (now() - entry.at >= TTL) cache.delete(k);
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now(), value: result });
      return res.json({ ...result, cached: false });
    } catch (error) {
      console.error('Price lookup failed:', error?.status || error?.message || 'unknown error');
      if (Number(error?.status) === 429) return res.status(429).json({ error: 'The price search service is rate-limited or has reached its quota. Try again later.' });
      return res.status(error.status === 503 ? 503 : 502).json({ error: error.status === 503 ? 'The price service needs a valid API key in its server settings.' : 'The price lookup failed. Check your API key, quota, and connection, then try again.' });
    }
  });
  app.post('/api/find-prices', async (req, res) => {
    const { item, stores, zip = '' } = req.body ?? {};
    if (typeof item !== 'string' || !item.trim() || item.length > 150 || typeof zip !== 'string' || (zip && !/^\d{5}$/.test(zip)) || !Array.isArray(stores) || !stores.length || stores.length > 12 || stores.some(s => !s || typeof s.name !== 'string' || !s.name.trim() || s.name.length > 120 || (s.website != null && (typeof s.website !== 'string' || s.website.length > 500)))) {
      return res.status(400).json({ error: 'Enter a dessert, up to 12 shops, and a valid ZIP code.' });
    }
    const clean = {
      item: item.trim(),
      zip,
      stores: stores.map(s => ({
        name: s.name.trim(),
        website: s.website || null,
        ...(s.osmId != null && /^\d{1,20}$/.test(String(s.osmId)) ? { osmId: String(s.osmId) } : {}),
        ...(s.osmType && ['NODE', 'WAY', 'RELATION'].includes(String(s.osmType).toUpperCase()) ? { osmType: String(s.osmType).toUpperCase() } : {})
      }))
    };
    // Versioned cache key so stale single-item cache entries are invalidated.
    const key = JSON.stringify([CACHE_VERSION, normalize(clean.item), clean.zip, clean.stores]);
    const prior = batchCache.get(key);
    if (prior && now() - prior.at < prior.ttl) return res.json({ results: prior.results, cached: true });
    if (prior) batchCache.delete(key);
    if (priceCache.isCacheEnabled()) {
      const dbOffers = await priceCache.getCachedOffers(clean.item, { locationHint: clean.zip });
      if (dbOffers.length > 0) {
        const byStore = new Map();
        const storeNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
        for (const o of dbOffers) {
          const sk = storeNorm(o.store);
          if (!sk || !(o.price > 0) || !o.url) continue;
          if (!byStore.has(sk)) byStore.set(sk, []);
          byStore.get(sk).push(o);
        }
        const matched = clean.stores.map((s) => {
          const list = byStore.get(storeNorm(s.name)) || [];
          if (!list.length) return null;
          list.sort((a, b) => a.price - b.price);
          const cheapest = list[0];
          const items = list.slice(0, 36).map((o) => ({
            productName: o.title || clean.item,
            price: o.price,
            currency: o.currency || 'USD',
            sourceUrl: o.url,
            imageUrl: null,
            availability: { online: o.is_online ? 'in_stock' : 'unknown', local: 'unknown' },
            notes: 'Served from SQL price cache. Check the retailer for current price and availability.'
          }));
          return withRangeFields({
            store: s.name,
            name: s.name,
            productName: cheapest.title || clean.item,
            price: cheapest.price,
            currency: cheapest.currency || 'USD',
            sourceUrl: cheapest.url,
            imageUrl: null,
            availability: { online: cheapest.is_online ? 'in_stock' : 'unknown', local: 'unknown' },
            notes: 'Served from SQL price cache. Check the retailer for current price and availability.',
            items
          });
        });
        if (matched.every(Boolean)) {
          return res.json({ results: matched, cached: true, cacheHit: true });
        }
      }
    }
    const current = now(), ip = req.ip || 'unknown';
    for (const [client, value] of batchRequests) if (current >= value.reset) batchRequests.delete(client);
    const paceForGroq = !process.env.TAVILY_API_KEY && !process.env.HASDATA_API_KEY && !process.env.BRIGHTDATA_API_KEY && !process.env.EXA_API_KEY && !process.env.SERPAPI_API_KEY && !process.env.ZENSERP_API_KEY;
    if (paceForGroq && (priceRequestActive || current < nextPriceStart)) {
      const retryAfterSeconds = priceRequestActive ? Math.max(20, Math.ceil((nextPriceStart - current) / 1000)) : Math.max(1, Math.ceil((nextPriceStart - current) / 1000));
      return res.status(429).json({ error: 'Price searches are being paced. Please wait.', retryAfterSeconds });
    }
    const limit = batchRequests.get(ip) || { count: 0, reset: current + 15 * 60 * 1000 };
    if (limit.count >= 60) return res.status(429).json({ error: 'Too many searches. Please try again later.' });
    limit.count++; batchRequests.set(ip, limit);
    if (batchRequests.size > 5000) batchRequests.delete(batchRequests.keys().next().value);
    if (paceForGroq) { priceRequestActive = true; nextPriceStart = current + 20000; }
    try {
      const rawResults = await batchLookup(clean);
      if (!Array.isArray(rawResults) || rawResults.length !== clean.stores.length) throw new Error('Unexpected result');
      const results = rawResults.map(withRangeFields);
      // No-price results may reflect an upstream outage or a later batch that
      // discovers new offers, so don't keep them in the server batch cache.
      const priced = results.filter(result => typeof result?.price === 'number' && Number.isFinite(result.price) && result.price > 0 && typeof result.sourceUrl === 'string' && result.sourceUrl).length;
      if (priced) {
        if (batchCache.size >= 200) batchCache.delete(batchCache.keys().next().value);
        const ttl = priced === results.length ? 30 * 60 * 1000 : 60 * 1000;
        batchCache.set(key, { at: now(), ttl, results });
      }
        if (priceCache.isCacheEnabled()) {
          const toCache = [];
          for (const r of results) {
            const storeName = r?.store || r?.name || '';
            const items = Array.isArray(r?.items) && r.items.length ? r.items : (r?.price ? [r] : []);
            for (const it of items) {
              if (typeof it?.price === 'number' && Number.isFinite(it.price) && it.price > 0) {
                toCache.push({
                  store: storeName,
                  title: it.productName || r?.productName || clean.item,
                  price: it.price,
                  currency: it.currency || r?.currency || 'USD',
                  url: it.sourceUrl || r?.sourceUrl || '',
                  source: 'live-cascade',
                  is_online: it.availability?.online === 'in_stock'
                });
              }
            }
          }
          if (toCache.length) priceCache.saveOffers(clean.item, toCache, { locationHint: clean.zip, source: 'live-cascade' }).catch(() => {});
        }
      return res.json({ results, cached: false });
    } catch (error) {
      const code = error?.status === 429 ? 429 : error?.status === 503 ? 503 : 502;
      const retryAfterSeconds = code === 429 && Number.isFinite(error?.retryAfterSeconds) ? Math.max(1, Math.ceil(error.retryAfterSeconds)) : undefined;
      if (paceForGroq && retryAfterSeconds && retryAfterSeconds <= 120) nextPriceStart = Math.max(nextPriceStart, now() + retryAfterSeconds * 1000);
      return res.status(code).json({ error: code === 429 ? 'The price service has reached a usage limit. Please try again later.' : code === 503 ? 'The price service needs a valid key and available usage.' : 'Prices could not be loaded. Please try again.', retryAfterSeconds });
    } finally {
      if (paceForGroq) priceRequestActive = false;
    }
  });
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request must contain valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    return res.status(500).json({ error: 'An unexpected server error occurred.' });
  });
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 3000;
if (priceCache.isCacheEnabled()) priceCache.initSchema().catch(() => {});
  createApp().listen(port, '0.0.0.0', () => console.log(`Sweet Treat Price Finder listening on port ${port}`));
}
