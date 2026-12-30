CREATE EXTENSION IF NOT EXISTS pg_trgm;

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
);

CREATE INDEX IF NOT EXISTS idx_price_offers_query_fetched
  ON price_offers (query_norm, fetched_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_offers_query_trgm
  ON price_offers USING GIN (query_norm gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_price_offers_store_product
  ON price_offers (store_key, product_title);

-- Lowest price seen per store/product in the last 30 days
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
GROUP BY store_key, store, product_title;
