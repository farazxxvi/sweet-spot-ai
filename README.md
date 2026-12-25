<div align="center">
  <img src="./assets/sweetspot-banner.svg" alt="SweetSpot By Faraz banner" width="100%" />
</div>

SweetSpot By Faraz helps you find the cheapest price for your favorite treats and groceries — both at stores near you and online — while letting you check nutrition, barcodes, allergens, and dietary tags in one tap.

**[→ Open the Live App](https://farazxxvi.github.io/sweet-spot-ai/)**  ·  Free · No account needed · Works on phone & desktop

## How it works

<div align="center">
  <img src="./assets/how-it-works.svg" alt="3-step visual guide: Pick or search a treat, Compare prices fast, Tap i for full facts" width="100%" />
</div>

- **1. Pick or search a treat:** Type any snack, cookie, drink, or grocery — or tap a favorite from the 72-item library.
- **2. Compare prices fast:** Enter your ZIP once to see nearby stores grouped by chain alongside Amazon, eBay, and Uber Eats.
- **3. Tap `i` for full facts:** Open a scannable barcode, nutrition table, allergens, Vegan/Palm-oil tags, and label photos right inside the page.

## Put it on your phone (20 seconds)

You can put SweetSpot right on your home screen so it opens like a regular app — or just tap the **"Download the app"** button inside the site.

- **iPhone (Safari):** Open the app link above, tap the **Share** button (square with an arrow pointing up), then choose **Add to Home Screen**.
- **Android (Chrome):** Open the app link above, tap the **Menu (⋮)** button in the top corner, then choose **Add to Home screen** or **Install app**.

## Why people like using it

- **Grouped chain cards with price ranges & real logos:** Nearby stores are neatly grouped by chain with `$min–$max` price ranges and real store logos — no messy duplicate listings.
- **No confusing per-oz prices:** Filters out tiny unit rates (like `$0.34/oz`) and blog/recipe noise so you only see real item prices.
- **Amazon + Amazon Fresh merged cleanly:** Online deals from Amazon and Amazon Fresh appear together in one clean card alongside eBay and Uber Eats.
- **Instant `i` info popup with scannable barcode & vegan/allergen tags:** Check nutrition facts, allergens, traces, Vegan/Vegetarian/Palm-oil tags, ratings, and label photos without leaving your search.
- **Works smoothly from your home screen:** Installs in seconds on any phone with a clean app icon and fast repeat loads.

## For developers & curious minds

<details>
<summary><strong>How prices & nutrition are fetched (Architecture diagram)</strong></summary>

```mermaid
flowchart LR
    User["User Browser\n(GitHub Pages PWA)"] --> Backend["Render Backend\n(server.js + /api/credits circuit breaker)"]
    Backend --> Cascade["Provider Cascade\nTavily → HasData → Bright Data → SerpApi backup → Open Prices"]
    User --> OFF["Open Food Facts\n(Search-a-licious → API v2 hydrate → 7-day localStorage cache)"]
```

</details>

<details>
<summary><strong>Key technical features</strong></summary>

- **Installable PWA & Service Worker:** Network-first service worker for fast repeat loads and offline shell resilience, paired with the `./logo.svg` favicon and top **"Download the app"** install button.
- **Canonical Chain Grouping:** Consolidates listings across major chains (ALDI, Giunta's Meat Farms, Uncle Giuseppe's, Stop & Shop, ShopRite, Walmart, Target, Costco, Sam's Club, Whole Foods Market, Trader Joe's, 7-Eleven, CVS, Walgreens, Lidl, and more) with collapsed `$min–$max` ranges and real canonical store-domain logos.
- **Global Unit-Price & Noise Filtering:** Rejects per-oz / per-ct / per-lb unit rates and strips blog/recipe noise across both offline and online results, with Amazon and Amazon Fresh merged cleanly.
- **Open Food Facts Integration:** Search-a-licious + API v2 hydration with a 7-day `localStorage` cache, lazy-loaded 72-item library photos, a **top-5 US-weighted picker** with store-prefix stripping, **JsBarcode SVG** rendering, full nutrition table, allergens/traces, Vegan/Vegetarian/Palm-oil-free badges, Nutri-Score/NOVA/Eco-Score ratings, and label photos inside `#ss-off-modal` and `#ss-off-nutrition-card`.
- **Provider Cooldowns & Credits Circuit Breaker:** Automatic fallback cascade (`Tavily → HasData → Bright Data → SerpApi backup → Open Prices`) with built-in cooldown circuit breakers and a live `/api/credits` footer monitor (no keys or secrets exposed client-side).

</details>

<details>
<summary><strong>Run locally & deploy</strong></summary>

### Run locally

1. Install Node.js 20+ and dependencies:
   ```bash
   npm install
   ```
2. Set environment variables (never commit secrets or place API keys in frontend files):
   - `TAVILY_API_KEY`
   - `HASDATA_API_KEY`
   - `BRIGHTDATA_API_KEY`
   - `SERPAPI_API_KEY` (backup provider)
   - `FRONTEND_ORIGIN` (e.g. `https://farazxxvi.github.io`)
3. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`. Run tests with `npm test`.

### Deploy

- **Frontend (`public/`):** Deployed via GitHub Pages at `https://farazxxvi.github.io/sweet-spot-ai/`.
- **Backend (`server.js`):** Deployed on Render using the environment variable names listed above (zero secrets/keys committed).

</details>

---

Ready to save on your next snack run? **[Open SweetSpot By Faraz →](https://farazxxvi.github.io/sweet-spot-ai/)**

<sub>Prices shown are based on online/cached listings and do not confirm in-store price or stock. Always verify with the retailer.</sub>
