// Optional Postgres/SQL price cache layer (100% disabled when DATABASE_URL is not set).
// Matches repo ESM module style ("type": "module" in package.json).

let pool = null;
let poolInitPromise = null;
let pgUnavailable = false;

export function normalizeQuery(q) {
  return String(q || '').toLowerCase().trim().replace(/\s+/g, ' ');
}

function normalizeStoreKey(store) {
  return String(store || '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function parsePriceCents(offer) {
  if (!offer || typeof offer !== 'object') return null;
  if (typeof offer.price_cents === 'number' && Number.isFinite(offer.price_cents) && offer.price_cents > 0) {
    return Math.round(offer.price_cents);
  }
  const raw = offer.price ?? offer.extracted_price ?? offer.minPrice;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 100);
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed * 100);
  }
  return null;
}

export function isCacheEnabled() {
  const url = (process.env.DATABASE_URL || '').trim();
  return Boolean(url) && !pgUnavailable;
}

async function getPool() {
  if (!isCacheEnabled()) return null;
  if (pool) return pool;
  if (poolInitPromise) return poolInitPromise;

  poolInitPromise = (async () => {
    try {
      const connectionString = (process.env.DATABASE_URL || '').trim();
      const mod = await import('pg');
      const Pool = mod?.Pool || mod?.default?.Pool;
      if (!Pool) throw new Error('pg Pool export not found');
      const isLocal = /(?:^|[@/])(?:localhost|127\.0\.0\.1)(?::|\/|$)/i.test(connectionString);
      pool = new Pool({
        connectionString,
        ssl: isLocal ? false : { rejectUnauthorized: false },
        max: 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000
      });
      pool.on('error', (err) => {
        console.warn('[priceCache] Pool error:', String(err?.message || err).slice(0, 140));
      });
      return pool;
    } catch (err) {
      pgUnavailable = true;
      console.warn('[priceCache] Disabled (could not initialize pg):', String(err?.message || err).slice(0, 140));
      return null;
    }
  })();

  return poolInitPromise;
}

export async function initSchema() {
  const p = await getPool();
  if (!p) return false;
  try {
    try {
      await p.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    } catch (extErr) {
      console.warn('[priceCache] pg_trgm extension unavailable:', String(extErr?.message || extErr).slice(0, 140));
    }

    await p.query(`
      CREATE TABLE IF NOT EXISTS price_offers (
        id BIGSERIAL PRIMARY KEY,
        query_norm TEXT NOT NULL,
        product_title TEXT NOT NULL DEFAULT '',
        store TEXT NOT NULL,
        store_key TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK (price_cents > 0),
        currency TEXT NOT NULL DEFAULT 'USD',
        url TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        is_online BOOLEAN NOT NULL DEFAULT FALSE,
        location_hint TEXT NOT NULL DEFAULT '',
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await p.query(`
      CREATE INDEX IF NOT EXISTS idx_price_offers_query_fetched
        ON price_offers (query_norm, fetched_at DESC)
    `);

    try {
      await p.query(`
        CREATE INDEX IF NOT EXISTS idx_price_offers_query_trgm
          ON price_offers USING GIN (query_norm gin_trgm_ops)
      `);
    } catch (idxErr) {
      console.warn('[priceCache] Trigram index skipped:', String(idxErr?.message || idxErr).slice(0, 140));
    }

    await p.query(`
      CREATE INDEX IF NOT EXISTS idx_price_offers_store_product
        ON price_offers (store_key, product_title)
    `);

    await p.query(`
      CREATE OR REPLACE VIEW price_history_30d AS
      SELECT
        store_key,
        store,
        product_title,
        MIN(price_cents) AS lowest_price_cents,
        MAX(price_cents) AS highest_price_cents,
        COUNT(*) AS observations,
        MAX(fetched_at) AS last_seen_at
      FROM price_offers
      WHERE fetched_at >= NOW() - INTERVAL '30 days'
      GROUP BY store_key, store, product_title
    `);

    return true;
  } catch (err) {
    console.warn('[priceCache] initSchema failed:', String(err?.message || err).slice(0, 140));
    return false;
  }
}

function mapRow(row) {
  return {
    store: row.store,
    title: row.product_title,
    price: Number(row.price_cents) / 100,
    price_cents: Number(row.price_cents),
    currency: row.currency || 'USD',
    url: row.url || '',
    source: row.source || '',
    is_online: Boolean(row.is_online),
    fetched_at: row.fetched_at
  };
}

export async function getCachedOffers(query, { maxAgeHours, locationHint } = {}) {
  const qNorm = normalizeQuery(query);
  if (!qNorm) return [];
  const p = await getPool();
  if (!p) return [];

  const hours = Number.isFinite(Number(maxAgeHours)) && Number(maxAgeHours) > 0
    ? Number(maxAgeHours)
    : (Number(process.env.PRICE_CACHE_TTL_HOURS) || 24);
  const loc = String(locationHint || '').trim();

  try {
    const exactRes = await p.query(
      `SELECT store, product_title, price_cents, currency, url, source, is_online, fetched_at
       FROM price_offers
       WHERE query_norm = $1
         AND fetched_at >= NOW() - ($2::numeric * INTERVAL '1 hour')
         AND ($3 = '' OR location_hint = $3 OR location_hint = '')
       ORDER BY fetched_at DESC
       LIMIT 100`,
      [qNorm, hours, loc]
    );
    if (exactRes.rows.length > 0) {
      return exactRes.rows.map(mapRow);
    }

    try {
      const fuzzyRes = await p.query(
        `SELECT store, product_title, price_cents, currency, url, source, is_online, fetched_at,
                similarity(query_norm, $1) AS sim
         FROM price_offers
         WHERE fetched_at >= NOW() - ($2::numeric * INTERVAL '1 hour')
           AND ($3 = '' OR location_hint = $3 OR location_hint = '')
           AND similarity(query_norm, $1) >= 0.55
         ORDER BY sim DESC, fetched_at DESC
         LIMIT 100`,
        [qNorm, hours, loc]
      );
      if (fuzzyRes.rows.length > 0) {
        return fuzzyRes.rows.map(mapRow);
      }
    } catch {
      // pg_trgm may not be installed; ignore fuzzy fallback error.
    }

    return [];
  } catch (err) {
    console.warn('[priceCache] getCachedOffers failed:', String(err?.message || err).slice(0, 140));
    return [];
  }
}

export async function saveOffers(query, offers, { locationHint = '', source = '' } = {}) {
  const qNorm = normalizeQuery(query);
  if (!qNorm || !Array.isArray(offers) || !offers.length) return 0;
  const p = await getPool();
  if (!p) return 0;

  const loc = String(locationHint || '').trim().slice(0, 64);
  const validRows = [];
  for (const offer of offers) {
    if (!offer || typeof offer !== 'object') continue;
    const priceCents = parsePriceCents(offer);
    if (!priceCents || priceCents <= 0) continue;
    const store = String(offer.store || offer.storeName || offer.name || '').trim().slice(0, 120);
    if (!store) continue;
    const storeKey = normalizeStoreKey(store);
    if (!storeKey) continue;
    const productTitle = String(offer.title || offer.productName || query).trim().slice(0, 240);
    const currency = String(offer.currency || 'USD').trim().slice(0, 12) || 'USD';
    const url = String(offer.url || offer.sourceUrl || '').trim().slice(0, 1000);
    const offerSource = String(offer.source || source || '').trim().slice(0, 64);
    const isOnline = Boolean(offer.is_online || offer.isOnline || offer.availability?.online === 'in_stock');
    validRows.push([qNorm, productTitle, store, storeKey, priceCents, currency, url, offerSource, isOnline, loc]);
  }

  if (!validRows.length) return 0;

  try {
    const placeholders = [];
    const values = [];
    validRows.forEach((row, i) => {
      const base = i * 10;
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10})`
      );
      values.push(...row);
    });

    await p.query(
      `INSERT INTO price_offers
        (query_norm, product_title, store, store_key, price_cents, currency, url, source, is_online, location_hint)
       VALUES ${placeholders.join(', ')}`,
      values
    );
    return validRows.length;
  } catch (err) {
    console.warn('[priceCache] saveOffers failed:', String(err?.message || err).slice(0, 140));
    return 0;
  }
}

export default { isCacheEnabled, initSchema, getCachedOffers, saveOffers, normalizeQuery };
