<div align="center">
  <img src="./assets/sweetspot-banner.svg" alt="SweetSpot By Faraz — Find the sweetest deal on snacks and treats near you" width="100%" />

  <br />
  <br />

  <img src="./assets/badges.svg" alt="Roslyn HS Hackathon • Live Installable PWA • Open Food Facts • Local Store Radar • Built by Faraz" width="100%" />

  <br />

  <p>
    <img src="./public/logo.svg" alt="SweetSpot logo" width="46" height="46" />
  </p>

  <p>
    <strong>SweetSpot By Faraz</strong> is a snack &amp; treat price-comparison web app built so you never have to overpay for cookies, chips, candy, or late-night study fuel again. (Life's too short to pay full price for a donut.)
  </p>

  <p>
    <a href="https://farazxxvi.github.io/sweet-spot-ai/"><strong>Open the Live App</strong></a>
    &nbsp;•&nbsp;
    <a href="#features">Features</a>
    &nbsp;•&nbsp;
    <a href="#how-it-works">How It Works</a>
    &nbsp;•&nbsp;
    <a href="#tech-stack">Tech Stack</a>
    &nbsp;•&nbsp;
    <a href="#run-locally">Run Locally</a>
    &nbsp;•&nbsp;
    <a href="#roadmap">Roadmap</a>
  </p>
</div>

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="features">What Makes It Sweet (Features)</h2>

- **Current-Location-First Price Search:** Automatically uses your current location to find nearby supermarkets and online store prices around you — entering an address, town, or ZIP code is always optional.
- **Chain Grouping with `$min – $max` Ranges:** Automatically clusters multiple listings from the same store chain and displays clean `$min – $max` price ranges instead of clutter.
- **Unit / Per-Ounce Price Filtering:** Compare actual value across different bag sizes so you know which pack truly hits the *sweet spot*.
- **Results Sort & Filter Bar:** Instantly sort results by **Best match**, **Price (lowest/highest)**, **Distance (closest/furthest)**, **Value (cheapest/priciest nearby)**, or **Most options**, plus quick toggle chips (**All**, **Priced only**, **In-store only**, **Online only**, **Under $5**).
- **Canonical Store Logos:** Recognizes major chains and surfaces crisp, consistent store branding beside results.
- **Open Food Facts Nutrition, Photos & Scannable SVG Barcodes:** Pulls product images, nutrition panels, and generates crisp scannable SVG barcodes using **`JsBarcode`** (from Open Food Facts product codes — *note: live camera barcode scanning isn't built yet; see [Roadmap](#roadmap)*).
- **Fast Lazy-Loaded Library & Local Caching:** Heavy product/nutrition libraries load on demand, with a **7-day `localStorage` cache** to keep repeat lookups snappy.
- **Dark Mode & Classic View:** Flip between modern Light/Dark Mode and Classic View depending on your screen and lighting.
- **Installable PWA:** Tap **Download the app** in the header to install SweetSpot straight to your phone or desktop home screen.

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="how-it-works">How It Works &amp; Architecture</h2>

<p align="center">
  <img src="./assets/sweetspot-walkthrough.svg" alt="3-step SweetSpot walkthrough: Search Near You, Compare Store Ranges, Nutrition & SVG Barcode" width="100%" />
</p>

Under the hood, SweetSpot splits cleanly into a static **frontend** and a lightweight **Node.js/Express backend**:

1. **Browser Frontend (`GitHub Pages`) → Render Node Backend:** When you search for a treat using your current location (or an optional address/ZIP fallback), the app sends your query to the hosted Node.js API on Render.
2. **Search Provider Fallback Chain with Cooldown Circuit Breakers:** To keep results fast and resilient without burning through a single quota, the backend queries providers in priority order and automatically cools down failing or rate-limited ones:
   - **Primary:** Tavily → HasData → Bright Data
   - **Backup:** SerpApi
   - **Open Data Fallback:** Open Prices
3. **Open Food Facts Enrichment:** For nutrition, product photos, and barcode numbers, the app queries **Open Food Facts Search-a-licious + API v2**, strips noisy store prefixes, scores candidates for relevance, caches matches in **`localStorage` for 7 days**, and renders clean scannable SVG barcodes via **`JsBarcode`**.
4. **Installable PWA Shell:** A `manifest.webmanifest` and service worker (`sw.js`) cache core shell assets so the app installs cleanly and launches fast on mobile and desktop.

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="tech-stack">Tech Stack (What It Uses)</h2>

| Layer | Technologies |
| --- | --- |
| **Frontend** | Vanilla HTML, CSS, JavaScript, `JsBarcode` (SVG barcodes) |
| **Backend** | Node.js, Express |
| **Price & Data APIs** | Tavily, HasData, Bright Data, SerpApi (backup), Open Prices, Open Food Facts (Search-a-licious + API v2) |
| **PWA & Caching** | `manifest.webmanifest`, Service Worker (`sw.js`), 7-day `localStorage` cache |
| **Hosting** | GitHub Pages (frontend) + Render (backend) |

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="run-locally">How to Run Locally (Localhost)</h2>

Want to run SweetSpot on your own machine? Here's the sweet and simple setup:

### 1. Clone the repository
```bash
gh repo clone farazxxvi/sweet-spot-ai
cd sweet-spot-ai
```

### 2. Install backend dependencies
```bash
npm install
```

### 3. Configure environment variables (`.env`)
Create a `.env` file in the project root with your own API keys (never commit real keys):
```env
PORT=3000
TAVILY_API_KEY=your_tavily_api_key_here
HASDATA_API_KEY=your_hasdata_api_key_here
BRIGHTDATA_API_KEY=your_brightdata_api_key_here
SERPAPI_API_KEY=your_serpapi_api_key_here
```
*(You can leave unused providers blank — the backend will automatically skip or fall back across configured sources and Open Prices.)*

### 4. Start the backend server
```bash
npm start
```
Your local API runs on `localhost` port `3000` (or the `PORT` you set in `.env`).

### 5. Serve the frontend on localhost
In a second terminal window, serve the static frontend folder (`public/` or the repo root, depending on your setup):
```bash
npx serve public -l 5500
```
Then open `localhost:5500` in your browser. If you're testing local API calls, point the frontend's API base URL to `localhost:3000`.

<h2 id="deployment">Deployment</h2>

- **Frontend:** Deployed automatically as a static site via **GitHub Pages** (`farazxxvi.github.io/sweet-spot-ai/`).
- **Backend:** Deployed as a **Node.js Web Service on Render**, storing provider API keys securely as Render environment variables.

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="our-story">Our Story — Baked at the Roslyn High School Hackathon</h2>

SweetSpot started at the **Roslyn High School Hackathon** with a very relatable problem: snacks are getting way too expensive, and hopping between five store apps just to check the price of one box of cookies is a recipe for crumb-y frustration.

I built **SweetSpot By Faraz** to put nearby store prices, unit/per-oz comparisons, Open Food Facts nutrition info, and scannable SVG barcodes in one joyful place — and kept iterating until it became an installable PWA you can keep right on your home screen.

<p align="center">
  <img src="./assets/sweetspot-timeline.svg" alt="SweetSpot timeline: Roslyn High School Hackathon to Local Store Radar to Open Food Facts and JsBarcode to SweetSpot By Faraz PWA" width="100%" />
</p>

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2 id="roadmap">Future / Roadmap</h2>

- **Live camera barcode scanner** *(not built yet)* — scan a physical snack wrapper directly with your phone camera to jump straight to local prices and nutrition facts.
- Saved favorite snacks & price-drop watchlists.
- Expanded local grocery chain coverage and faster unit-price normalization.

<p align="center">
  <img src="./assets/sweet-divider.svg" alt="" width="100%" />
</p>

<h2>Built By</h2>

- **Faraz Hossain** (`@farazxxvi`)

<div align="center">
  <p>Thanks for stopping by — go treat yourself to a sweeter deal! 🍩</p>
</div>
