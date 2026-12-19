# Sweet Treat Price Finder

A responsive price finder with a static frontend for GitHub Pages and a Node.js/Express backend for Render. The backend uses Serper to search Google Shopping listings. The key stays on the backend. Search results can be incomplete or stale; always check the source and retailer before buying.

## Put it online

You need a GitHub account, a Serper API key, and a Render account. The site files are published on GitHub Pages; the Node server runs on Render because GitHub Pages only serves static files. Render/Serper plans and quotas can change and may incur charges; review current pricing before enabling public traffic.

### 1. Create the GitHub repository

1. Sign in to the GitHub account you want to use. Create a new **public** repository named `sweet-spot-finder`. Choose an empty repository (no README, .gitignore or license) if using the commands below.
2. Extract this project and open a terminal inside its folder. Replace `YOUR-USERNAME` with your GitHub username, then run:

```sh
git init
git add .
git commit -m "Add Sweet Treat Price Finder"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/sweet-spot-finder.git
git push -u origin main
```

Sign in to GitHub if prompted. The `node_modules` folder and `.env` files are ignored. The included `.github/workflows/pages.yml` publishes only `public/`; no server secrets should be placed there.

### 2. Create your hosted backend

1. Create a Serper API key at https://aistudio.google.com/apikey. Keep it private.
2. Sign in to https://dashboard.render.com/ with an account that can access the GitHub repository. Choose **New → Blueprint**, then select the repository. Render reads `render.yaml`.
3. When prompted for environment values, set `SERPER_API_KEY` to the key and `FRONTEND_ORIGIN` to `https://YOUR-USERNAME.github.io` (no repository name, path, or trailing slash). For a custom domain, use that site's complete origin, e.g. `https://treat.example.com`.
4. Create the service and wait for it to deploy. Copy its URL, for example `https://sweet-treat-price-api-xxxx.onrender.com`. Visit the URL followed by `/api/health`; you should see `{"ok":true}`.

Render's free instance may sleep and take time to wake up. The cache and basic per-instance rate limiter reset when it restarts.

### 3. Connect and publish the frontend

1. In `public/config.js`, put your actual Render URL between the quotes:

   ```js
   window.SWEET_TREAT_API_BASE = 'https://your-service.onrender.com';
   ```

   The backend URL is public configuration, not the API key. Never put the key in this file or in your repository.
2. Save, commit, and push the change:

   ```sh
   git add public/config.js
   git commit -m "Connect hosted price service"
   git push
   ```

3. On GitHub, open the repository’s **Settings → Pages**, and under **Build and deployment**, choose **GitHub Actions**. If the first deployment ran before Pages was enabled, go to **Actions**, open the Pages workflow, and choose **Run workflow**.
4. Open the site URL shown under **Settings → Pages**; normally it is `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`. Try a search with an exact treat and optional size; allow location access when prompted.

The browser uses location to find nearby shops, then sends each shop name and item to your backend, which sends each shop name and product to Serper for a Google Shopping search. Recent searches remain in the browser's local storage.

## Test locally

Install Node.js 20 or newer. In the project folder:

```sh
npm install
export SERPER_API_KEY='your-key-here'  # PowerShell: $env:SERPER_API_KEY = 'your-key-here'
npm start
```

Open http://localhost:3000. Leave `public/config.js` empty for same-origin local requests. Run `npm test` for local checks; tests use fake results and do not need an API key.

## Troubleshooting

- **Site says the service is not configured:** Set `public/config.js` to your Render URL, commit, push, and wait for the Pages workflow.
- **Browser cannot reach the service / CORS error:** Check the Render deployment and `/api/health`. Set `FRONTEND_ORIGIN` to the site's exact origin, with no path or final slash, then redeploy. GitHub Pages project paths share the same origin.
- **Missing or invalid API key:** Check `SERPER_API_KEY` in Render's environment settings, then redeploy. Do not put the key into GitHub or frontend files. Confirm Serper credits and quota.
- **No price found:** Retailer search results may omit a current matching price, require a location or sign-in, or lack a usable source. Try a precise product and package size, or check the store directly. Null results are cached up to six hours.
- **Rate limit:** Wait 15 minutes and retry. Limits and cache are process-local and reset on a restart.

## Public usage and costs

The API endpoint is public. CORS restricts participating browsers, not direct requests, and the in-memory per-IP limiter is only a basic single-instance measure. It can be bypassed or reset, and proxy/IP behavior depends on the host. For broader public launch, add a managed gateway with shared rate limiting and abuse controls, monitor usage, and configure spending/quota limits. Shopping results can be inaccurate or stale; a listing link does not independently verify local prices or stock.

Price lookups use Serper's shopping search. A price is shown only when the listing's seller matches the shop name, the product title contains the search terms, a dollar price is present, and a link is available. These checks do not establish local stock or an in-store price.

## Nearby sweet shops

Enter a treat and select **Find nearby prices**. The browser requests location permission and searches OpenStreetMap data for up to 40 named shops within 5 km, sorted by distance. Your location is sent to the configured Overpass service and map tile service. The app checks each discovered shop individually for a matching price, and shows an unavailable or failed result when it cannot find one. Nearby listings are not a stock check; prices can differ by location. Geolocation requires HTTPS or localhost.

For a small demonstration the project uses a public Overpass endpoint. Public services have strict usage limits and may be slow or unavailable. Each search may trigger up to 40 separate lookups and up to 40 Serper calls before caching, which can consume quota and incur charges. A basic server limit permits 50 lookups per IP per 15 minutes; repeat searches may hit that limit. For a frequently used or commercial deployment, select an appropriately provisioned provider or run your own service and set `window.SWEET_TREAT_OVERPASS_URL` in `public/config.js`; review its usage and privacy policies. Map tiles also have their own usage policy. See https://wiki.openstreetmap.org/wiki/Overpass_API and https://operations.osmfoundation.org/policies/tiles/.

## Uploading updates to an existing GitHub repository

Upload the contents of this project folder into the **root** of the repository, not inside an additional folder. This version updates `public/index.html`, `public/style.css`, `public/app.js`, `public/nearby.js`, `server.js`, and `public/config.js` while preserving the price finder. Your repository also needs `.github/workflows/pages.yml` for GitHub Actions. If a browser upload skips hidden folders, create that file directly on GitHub: choose **Add file → Create new file**, enter `.github/workflows/pages.yml` as its path, paste the contents of `pages-workflow.txt` from this package, and commit. Then set **Settings → Pages → Source** to **GitHub Actions**.

## Calorie comparison

The Nutrition section uses USDA FoodData Central for calorie values per 100 g and falls back to Open Food Facts when USDA is unavailable or has no matching result. Open Food Facts is a community database, so check the product label. The USDA public `DEMO_KEY` has a low shared quota; for regular use add your own `FDC_API_KEY` as a private environment variable in Render, obtained at https://fdc.nal.usda.gov/api-guide/. Do not paste keys into GitHub or the browser. Lower-calorie alternatives are shown when USDA comparisons are available; calories alone do not determine healthfulness. If no matching data is available, the app says so.

The map initially displays New York City as a neutral preview. When you search and allow location, it moves to your location and looks for nearby mapped shops. The optional ZIP field has been removed.
