<div align="center">

  <img src="./public/logo.svg" alt="SweetSpot By Faraz" width="96" />

  <h1>SweetSpot By Faraz</h1>

  <p><strong>Find the lowest local &amp; online prices for treats and groceries — with live Open Food Facts nutrition, barcodes, allergens &amp; dietary tags.</strong></p>

  <p>
    <a href="https://farazxxvi.github.io/sweet-spot-ai/"><strong>Open Live App &rarr;</strong></a>
  </p>

  <p>
    <code>Live App: sweet-spot-ai</code> &bull;
    <code>PWA Ready</code> &bull;
    <code>Open Food Facts</code> &bull;
    <code>Node.js</code> &bull;
    <code>Vanilla JS</code>
  </p>

</div>

---

## What's Inside / Key Features

- **Installable PWA**
  - Top **&ldquo;Download the app&rdquo;** button with `./logo.svg` favicon &amp; app icon.
  - Safe network-first service worker for fast repeat loads and offline shell resilience.

- **Grouped Canonical Chain Cards**
  - Consolidates listings across major chains — **ALDI**, **Giunta's Meat Farms**, **Uncle Giuseppe's**, **Stop &amp; Shop**, **ShopRite**, **Walmart**, **Target**, **Costco**, **Sam's Club**, **Whole Foods Market**, **Trader Joe's**, **7-Eleven**, **CVS**, **Walgreens**, **Lidl**, and more.
  - Collapsed **`$min – $max`** price ranges per chain with real canonical store-domain logos (no Instacart or delivery-aggregator icons).

- **Combined Online Section**
  - Merges **Amazon** + **Amazon Fresh** into a single **Amazon** card alongside **eBay** and **Uber Eats**.

- **Global Unit-Price &amp; Noise Filtering**
  - Rejects per-oz / per-ct / per-lb unit rates (e.g., `$0.34/oz`) and strips blog/recipe noise across both offline and online stores.

- **Sort &amp; Filter Toolbar**
  - Quickly sort by price or distance and filter results to surface the best deal.

- **Live Open Food Facts Integration**
  - Powered by **Search-a-licious** + **API v2 hydration** with a 7-day `localStorage` cache.
  - Lazy-loaded **72-item library photos** with polite request throttling.
  - Per-item **`i` info buttons** on every option row opening the **`#ss-off-modal`** popup with:
    - Scannable SVG **JsBarcode**
    - Full **nutrition table**
    - **Allergens &amp; traces**
    - **Vegan / Vegetarian / Palm-oil-free** dietary badges
    - **Nutri-Score**, **NOVA**, and **Eco-Score** ratings
    - **Additives**, **labels**, **packaging**, and **label photos**
    - **Top-5 US-weighted match picker** with automatic store-prefix stripping
  - Inline **`#ss-off-nutrition-card`** rendered inside **&ldquo;The details behind your treat.&rdquo;**

- **Resilient Provider Cascade &amp; Credits Monitor**
  - Automatic fallback cascade: **Tavily &rarr; HasData &rarr; Bright Data &rarr; SerpApi *(backup only)* &rarr; Open Prices**.
  - Built-in cooldown circuit breaker to gracefully route around exhausted or failing providers.
  - Live **`/api/credits`** footer bar monitoring quota usage — with no API keys or secrets exposed client-side.

---

## Architecture &amp; Tech Stack

| Layer | Hosting / Stack | Notes |
| :--- | :--- | :--- |
| **Frontend** | GitHub Pages (`public/`) | Vanilla HTML, CSS, and JavaScript; installable PWA with `./logo.svg` and network-first service worker |
| **Backend** | Render (`server.js`, `prices.js`) | Node.js / Express API handling search cascade, filtering, caching, and `/api/credits` |
| **Data Sources** | Open Food Facts, OpenStreetMap / Overpass, Tavily, HasData, Bright Data, SerpApi *(backup)*, Open Prices | Live nutrition/barcodes via Open Food Facts; local shops via OpenStreetMap; resilient price lookup cascade |

---

## Local Run &amp; Deploy

### Run Locally

1. Install **Node.js 20+** and dependencies:
   ```bash
   npm install
   ```
2. Configure your provider API keys and allowed origin strictly as **environment variables** (never commit secrets or place keys in frontend files):
   - `TAVILY_API_KEY`
   - `HASDATA_API_KEY`
   - `BRIGHTDATA_API_KEY`
   - `SERPAPI_API_KEY` *(backup provider)*
   - `FRONTEND_ORIGIN` (e.g. `https://farazxxvi.github.io`)
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3000`. Run tests with `npm test`.

### Deploy

- **Frontend (`public/`)** &rarr; Deployed via **GitHub Pages** at [`https://farazxxvi.github.io/sweet-spot-ai/`](https://farazxxvi.github.io/sweet-spot-ai/).
- **Backend (`server.js`)** &rarr; Deployed on **Render** using the environment variables above. Never expose or commit secret key values.

> *Prices shown are based on online/cached listings and do not confirm in-store price or stock. Always verify with the retailer.*

---

<div align="center">
  <p>Built with care by <strong>Faraz</strong> &bull; <a href="https://farazxxvi.github.io/sweet-spot-ai/">sweet-spot-ai</a></p>
</div>
