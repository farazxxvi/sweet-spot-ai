<div align="center">
  <img src="./assets/sweetspot-banner.svg" alt="SweetSpot By Faraz — Hit the sweet spot on price" width="100%" />
  <br /><br />
  <img src="./assets/badges.svg" alt="Live App, Installable PWA, Open Food Facts, 72+ Treats Library, Dark & Modern Themes" width="88%" />
</div>

<br />

Life is short — buy the cheaper cookies. **SweetSpot By Faraz** helps you find the lowest price for your favorite treats and groceries at stores near you and online, then lets you peek inside the wrapper with instant nutrition facts, barcodes, allergens, and dietary tags.

**[→ Open the Live App](https://farazxxvi.github.io/sweet-spot-ai/)**  ·  Free forever  ·  No account needed  ·  Works on phone & desktop

## 🍭 How it works (that's a sweet deal in 3 steps)

<div align="center">
  <img src="./assets/how-it-works.svg" alt="3-step guide" width="100%" />
</div>

1. **Pick or search a treat:** Type any snack, cookie, candy, drink, or grocery — or tap a quick pick from the 72-item sweets library.
2. **Compare prices fast:** Enter your ZIP once to see nearby stores grouped neatly by chain alongside Amazon, eBay, and Uber Eats.
3. **Tap `i` for full facts:** Pop open a scannable barcode, nutrition table, ingredients, allergens, dietary tags, and label photos without leaving your search.

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

## ✨ Everything inside (no sugar-coating it)

| Feature | What makes it sweet |
| :--- | :--- |
| **Nearby & Online Price Finder** | Enter your ZIP once and compare real prices across local chains (ALDI, Stop & Shop, ShopRite, Walmart, Target, Costco, Sam's Club, Whole Foods Market, Trader Joe's, Giunta's Meat Farms, Uncle Giuseppe's, 7-Eleven, CVS, Walgreens, Lidl, and more) plus **Amazon**, **eBay**, and **Uber Eats**. |
| **Smart Chain Grouping** | Nearby branches of the same store roll up neatly into one card showing the branch count, closest distance, full `$min – $max` price range before you even tap, and real store logos. |
| **Clean, Honest Pricing** | Automatically strips out confusing per-ounce / per-count unit prices and recipe/blog noise so you only compare real package prices. |
| **72-Item Sweets Library** | Browse curated cookies, chocolates, candies, frozen treats, bakery picks, and drinks by category with photos and quick-search cards. |
| **Sort & Filter Controls** | Instantly sort by lowest price or closest distance and filter results to the stores you actually want to visit. |
| **Full Open Food Facts Popup (`ⓘ`)** | Tap `i` on any library card or searched item option to see product & label photos, scannable barcode (with one-tap copy), full nutrition table (per 100g & per serving), ingredients, allergens & traces, additives, labels, packaging, countries, and Nutri-Score / NOVA / Eco-Score / Vegan / Vegetarian / Palm-oil-free badges. |
| **Smart Match Picker ("Did you mean?")** | Shows top US-weighted Open Food Facts matches and strips noisy store prefixes so even messy product titles find the right nutrition facts. |
| **The Details Behind Your Treat** | An inline Open Food Facts nutrition card right on the page that updates automatically whenever you search a treat. |
| **Installable Phone App (PWA)** | Tap **Download the app** at the top or add it to your Home Screen to use it just like a native app. |
| **Light, Modern & Dark Themes** | Switch themes anytime for comfortable browsing day or night. |
| **Automatic Backup & Live Credits Bar** | Quietly cascades across backup price sources if one is busy, with a transparent live status footer at the bottom. |
<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

## 📱 Treat yourself, not your wallet — put it on your phone (20 seconds)

Skip the app store and pin SweetSpot right to your home screen — or just tap the **"Download the app"** button at the top of the site.

- **iPhone (Safari):** Open the app link above, tap the **Share** button (square with an arrow pointing up), then choose **Add to Home Screen**.
- **Android (Chrome):** Open the app link above, tap the **Menu (⋮)** button in the top corner, then choose **Install app** or **Add to Home screen**.

## 🛠️ For developers & curious minds

<details>
<summary><strong>How prices &amp; nutrition are fetched (Architecture diagram)</strong></summary>

```mermaid
flowchart LR
    User["User Browser<br/>(GitHub Pages PWA)"] --> Backend["Render Backend<br/>(server.js + /api/credits circuit breaker)"]
    Backend --> Cascade["Provider Cascade<br/>Tavily → HasData → Bright Data → SerpApi backup → Open Prices"]
    User --> OFF["Open Food Facts<br/>(Search-a-licious → API v2 hydrate → 7-day localStorage cache)"]
```

</details>

<details>
<summary><strong>Technical highlights</strong></summary>

- **Installable PWA & Service Worker:** Network-first service worker for fast repeat loads and offline shell resilience, paired with the `./logo.svg` favicon and top **"Download the app"** install button.
- **Canonical Chain Grouping:** Consolidates nearby branches across major grocery, club, and convenience chains into unified cards with branch count, closest distance, collapsed `$min – $max` price ranges, and canonical store-domain logos.
- **Unit-Price & Noise Filter:** Excludes per-ounce/per-count rates, recipes, blogs, and non-product pages so comparisons stay focused on real package prices.
- **Scannable Barcodes & Inline Nutrition:** Renders crisp vector barcodes via **JsBarcode** (SVG) with one-tap copy, backed by Open Food Facts `Search-a-licious` and `API v2` hydration.
- **Throttled Lazy Image Queue:** Loads Open Food Facts product photos cleanly via a throttled lazy queue with a 7-day `localStorage` cache to keep browsing snappy and polite to upstream APIs.

</details>

<details>
<summary><strong>Run locally &amp; deploy</strong></summary>

- **Frontend (GitHub Pages):** The static PWA lives in `public/` and deploys automatically to GitHub Pages.
- **Backend (Render):** `server.js` serves the price-search API and `/api/credits` circuit breaker status endpoint (configured via `render.yaml`).
- **Environment variable names** (set in your host dashboard — never commit real keys):
  - `TAVILY_API_KEY`
  - `HASDATA_API_KEY`
  - `BRIGHTDATA_API_KEY` / `BRIGHTDATA_ZONE`
  - `SERPAPI_API_KEY`
  - `GROQ_API_KEY`
  - `PORT` (optional, defaults by host)
- **Local quick start:**
  ```bash
  npm install
  npm start
  ```

</details>

<br />

<div align="center">
  Made with extra sprinkles by <strong>Faraz</strong> · <em>Life is short, buy the cheaper cookies.</em> · <a href="https://farazxxvi.github.io/sweet-spot-ai/">Open SweetSpot By Faraz →</a>
</div>
