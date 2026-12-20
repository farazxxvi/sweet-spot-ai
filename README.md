# SweetSpot

SweetSpot finds shops using OpenStreetMap and looks for online dessert prices with SerpApi's Google Shopping results and Tavily Search. The static frontend runs on GitHub Pages and the Node/Express backend runs on Render. Nutrition lookup uses USDA FoodData Central and Open Food Facts. Prices may be out of date or inaccurate; an online price does not confirm an in-store price or stock. Check the retailer.

## Configuration

Set `SERPAPI_API_KEY` and `TAVILY_API_KEY` on the server, never in frontend files or the repository. Either provider can work alone; SerpApi supplies structured shopping listings, and Tavily searches for missing retailer listings. If neither is configured, the existing `GROQ_API_KEY` can continue to serve searches during migration. Set `FRONTEND_ORIGIN` to the exact frontend origin, such as `https://farazxxvi.github.io`.

The provider caches a broad search by dessert for 15 minutes and shares it across shop batches. A search normally uses one SerpApi Shopping request, plus at most one Google Product request through SerpApi when direct retailer offers are missing. If Tavily is configured, one basic-search request may also be used as a fallback. Retries, cache expiry or multiple server instances can use additional credits. SerpApi and Tavily have separate monthly quotas and rate limits; paid plans or enabled pay-as-you-go may incur charges. Free plans and terms can change. Do not enable billing unless intended.

The GitHub Pages frontend uses the backend specified in `public/config.js`. The app requests a one-time device location on startup. If it is unavailable, users are prompted to enter a US ZIP; they can also use a ZIP instead of their device location. ZIP and location identify nearby shops, while product searches return online listings that may not reflect local pricing. OpenStreetMap, Overpass, ZIP lookup and the search providers receive data needed for their respective requests.

## Run locally

Use Node 20 or later, install dependencies with `npm install`, set the provider API keys in your environment, and run `npm start`. Open http://localhost:3000. Run tests with `npm test`. Never commit API keys.

Prices are displayed only for an item with a matching retailer and a direct seller product link. Tavily snippets must also contain a single unambiguous price. Search results may nevertheless be stale or wrong; visitors should verify prices with the retailer. Retailer coverage, account limits and upstream availability affect results.
