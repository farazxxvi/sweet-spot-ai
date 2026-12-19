import express from 'express';
import { findWithSerper } from './serper.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { findNutrition } from './nutrition.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TTL = 6 * 60 * 60 * 1000;
const normalize = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase();

export function createApp({ lookup = findWithSerper, nutritionLookup = findNutrition, now = Date.now } = {}) {
  const app = express();
  const cache = new Map();
  const requests = new Map();
  const nutritionRequests = new Map();
  const nutritionCache = new Map();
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
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.sendStatus(204);
    }
    next();
  });
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(ROOT, 'public')));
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
  app.post('/api/find-price', async (req, res) => {
    const { store, item, zip = '' } = req.body ?? {};
    if (typeof store !== 'string' || typeof item !== 'string' || typeof zip !== 'string' || !store.trim() || !item.trim() || store.length > 120 || item.length > 200 || (zip && !/^\d{5}(?:-\d{4})?$/.test(zip.trim()))) {
      return res.status(400).json({ error: 'Enter a store and item, and use a valid US ZIP code if provided.' });
    }
    const values = { store: store.trim(), item: item.trim(), zip: zip.trim() };
    const key = JSON.stringify([values.store, values.item, values.zip].map(normalize));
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
      const result = await lookup(values);
      // Keep the process-local cache bounded and remove expired entries.
      for (const [k, entry] of cache) if (now() - entry.at >= TTL) cache.delete(k);
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now(), value: result });
      return res.json({ ...result, cached: false });
    } catch (error) {
      console.error('Price lookup failed:', error?.status || error?.message || 'unknown error');
      if (Number(error?.status) === 429) return res.status(429).json({ error: 'The price search service is rate-limited or has reached its quota. Try again later and check Serper credits and usage.' });
      return res.status(error.status === 503 ? 503 : 502).json({ error: error.status === 503 ? 'The price service needs a valid SERPER_API_KEY in its server settings.' : 'The price lookup failed. Check your API key, quota, and connection, then try again.' });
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
  createApp().listen(port, '0.0.0.0', () => console.log(`Sweet Treat Price Finder listening on port ${port}`));
}
