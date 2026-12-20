# SweetSpot

SweetSpot finds shops using OpenStreetMap and looks for online dessert prices with Groq browser search. The static frontend runs on GitHub Pages and the Node/Express backend runs on Render. Nutrition lookup uses USDA FoodData Central and Open Food Facts. Prices are online estimates from the linked retailer, not a guarantee of in-store price or stock. Search providers can return incomplete or inaccurate information; check the retailer.

## Configuration

Set `GROQ_API_KEY` on the server (never in the frontend or repository). Set `FRONTEND_ORIGIN` to the exact frontend origin, for example `https://farazxxvi.github.io`. Optionally set `GROQ_MODEL` to a Groq model supporting browser search; the default is `openai/gpt-oss-20b`. Use a Groq plan that supports the browser-search tool. The Groq API has rate limits and may charge for usage; review the current provider terms and set account spending limits.

The GitHub Pages URL uses the backend specified in `public/config.js`. Location defaults to Port Jefferson, New York. A user can enter a US ZIP or explicitly request a one-time device location. OpenStreetMap, Overpass, ZIP lookup and the price provider receive data needed for their respective searches.

## Run locally

Use Node 20 or later, install dependencies with `npm install`, set `GROQ_API_KEY` in your environment, and run `npm start`. Open http://localhost:3000. Run the tests with `npm test`. Never commit API keys.

The server batches up to 12 shops per price request and caches each batch for 30 minutes. A direct product link on the expected retailer's site and a matching item name are required before displaying a price. The provider may still return stale or incorrect prices; the link lets visitors confirm details. Results depend on map coverage, retailer websites, provider availability and quotas.
