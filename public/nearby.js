(() => {
  'use strict';

  const status = document.getElementById('nearby-status');
  const content = document.getElementById('nearby-content');
  const mapElement = document.getElementById('nearby-map');
  const list = document.getElementById('nearby-list');
  let map;
  let markers;
  let priceSlots = [];
  let shopCards = [];
  let searchGeneration = 0;

  function majorShop(shop) {
    const name = shop.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const chains = ['walmart', 'target', 'costco', 'sams club', 'sam s club', 'whole foods', 'trader joes', 'trader joe s', 'shoprite', 'stop shop', 'stop and shop', 'aldi', 'lidl', 'kroger', 'publix', 'wegmans', 'safeway', 'albertsons', 'food lion', 'giant', 'giant eagle', 'h mart', 'acme', 'king kullen', 'cvs', 'walgreens'];
    return shop.type === 'supermarket' || chains.some(chain => name === chain || name.startsWith(chain + ' '));
  }

  function compareShops(a, b) {
    return Number(b.hasPrice) - Number(a.hasPrice) || Number(majorShop(b.shop)) - Number(majorShop(a.shop))
      || a.shop.distance - b.shop.distance || a.shop.name.localeCompare(b.shop.name);
  }

  function reorderShops() {
    for (const item of [...shopCards].sort(compareShops)) list.append(item.card);
  }

  function distanceMiles(aLat, aLon, bLat, bLon) {
    const radians = degrees => degrees * Math.PI / 180;
    const latDelta = radians(bLat - aLat);
    const lonDelta = radians(bLon - aLon);
    const h = Math.sin(latDelta / 2) ** 2 + Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * Math.sin(lonDelta / 2) ** 2;
    return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function safeWebsite(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const raw = value.trim();
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
      return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname ? url.href : null;
    } catch { return null; }
  }

  function externalLink(label, url) {
    const link = document.createElement('a');
    link.textContent = label;
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function setupMap() {
    if (!window.L) return false;
    try {
      if (!map) {
        map = L.map(mapElement, { scrollWheelZoom: false }).setView([40.7128, -74.0060], 11);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
        markers = L.layerGroup().addTo(map);
      }
      return true;
    } catch { return false; }
  }
  // Show a neutral preview immediately; device location is requested only after search.
  if (!setupMap()) { mapElement.hidden = true; status.textContent = 'The map could not load. You can still search for nearby shops.'; }

  function showShops(shops, lat, lon, preview = false, defaultLocation = false) {
    list.replaceChildren();
    priceSlots = [];
    shopCards = [];
    let mapReady = setupMap();
    try {
      if (mapReady) {
        mapElement.hidden = false;
        markers.clearLayers();
        L.circleMarker([lat, lon], { radius: 8, color: '#c93270', fillOpacity: 0.8 }).bindPopup(defaultLocation ? 'New York preview' : 'Your location').addTo(markers);
        mapElement.setAttribute('aria-label', preview ? 'Map showing nearby shops' : 'Map showing shops with a found price');
        map.setView([lat, lon], 13);
        requestAnimationFrame(() => map.invalidateSize());
      }
    } catch { mapReady = false; }
    if (!mapReady) mapElement.hidden = true;

    shops.forEach((shop, index) => {
      const card = document.createElement('article');
      card.className = 'nearby-card';
      const heading = document.createElement('h4');
      heading.textContent = shop.name;
      const detail = document.createElement('p');
      detail.textContent = `${shop.distance.toFixed(1)} mi away · ${shop.type}`;
      const price = document.createElement('p');
      price.className = 'nearby-price';
      price.id = `nearby-price-${index}`;
      price.setAttribute('aria-live', 'polite');
      price.textContent = preview ? 'Search for a treat to check prices.' : 'Waiting to search for a price…';
      priceSlots.push(price);
      let marker = null;
      if (preview && mapReady) {
        try {
          const popup = document.createElement('strong');
          popup.textContent = shop.name;
          marker = L.marker([shop.lat, shop.lon]).bindPopup(popup).addTo(markers);
        } catch {}
      }
      shopCards.push({ shop, card, marker, hasPrice: false });
      const controls = document.createElement('div');
      controls.className = 'nearby-actions';
      controls.append(externalLink('Directions ↗', `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${shop.lat},${shop.lon}`)}`));
      if (shop.website) controls.append(externalLink('Website ↗', shop.website));
      card.append(heading, detail, price, controls);
      list.append(card);
    });
    reorderShops();
    if (!shops.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'No matching named shops were found within 5 km. OpenStreetMap coverage can vary.';
      list.append(empty);
    }
    return mapReady;
  }

  function locate() {
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }));
  }

  async function fetchShops(query, lat, lon) {
    // The North American mirror only contains data for that region.
    const northAmerica = lat >= 7 && lat <= 85 && lon >= -170 && lon <= -50;
    const endpoints = [...new Set([
      window.SWEET_TREAT_OVERPASS_URL,
      northAmerica && 'https://ovp.dresel.systems/api-na/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://overpass-api.de/api/interpreter'
    ].filter(Boolean))];
    let rateLimited = false;
    for (const endpoint of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      try {
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: new URLSearchParams({ data: query }), signal: controller.signal });
        if (response.status === 429) rateLimited = true;
        if (!response.ok) continue;
        const data = await response.json();
        if (Array.isArray(data.elements)) return data.elements;
      } catch {
        // Try the next service if this one is unreachable or returns invalid data.
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(rateLimited ? 'rate-limit' : 'network');
  }

  // App updates each card as its independent price lookup completes.
  window.updateNearbyPrice = (index, result = {}) => {
    const slot = priceSlots[index];
    const entry = shopCards[index];
    if (!slot || !entry) return;
    const hasPrice = result.hasPrice === true;
    if (hasPrice !== entry.hasPrice) {
      entry.hasPrice = hasPrice;
      if (markers && entry.marker) { markers.removeLayer(entry.marker); entry.marker = null; }
      if (hasPrice && markers && window.L) {
        try {
          const popup = document.createElement('strong');
          popup.textContent = entry.shop.name;
          entry.marker = L.marker([entry.shop.lat, entry.shop.lon]).bindPopup(popup).addTo(markers);
        } catch { entry.marker = null; }
      }
      reorderShops();
    }
    slot.replaceChildren();
    const message = document.createElement('span');
    message.textContent = typeof result.text === 'string' ? result.text : 'Price unavailable.';
    slot.append(message);
    const url = safeWebsite(result.sourceUrl);
    if (url) slot.append(document.createTextNode(' '), externalLink('View price source ↗', url));
    if (typeof result.searchSuggestions === 'string' && result.searchSuggestions.trim()) {
      const frame = document.createElement('iframe');
      frame.className = 'search-suggestions';
      frame.title = 'Google Search suggestions';
      frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.srcdoc = result.searchSuggestions;
      slot.append(frame);
    }
  };

  window.findNearbyShops = async ({ preview = false, defaultLocation = false } = {}) => {
    const generation = ++searchGeneration;
    list.replaceChildren();
    if (markers) markers.clearLayers();
    priceSlots = [];
    shopCards = [];
    if (!defaultLocation && (!window.isSecureContext || !navigator.geolocation)) {
      const message = 'Location needs a secure HTTPS site and a browser that supports location.';
      status.textContent = message;
      throw new Error(message);
    }
    status.textContent = defaultLocation ? 'Loading a New York shop preview…' : 'Waiting for your location permission…';
    try {
      const position = defaultLocation ? { coords: { latitude: 40.758, longitude: -73.9855 } } : await locate();
      if (generation !== searchGeneration) return [];
      const lat = position.coords?.latitude;
      const lon = position.coords?.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('invalid-location');
      status.textContent = 'Looking for nearby shops…';
      const query = `[out:json][timeout:25];nwr["shop"~"^(confectionery|chocolate|supermarket|convenience|grocery|department_store|variety_store|wholesale|chemist|bakery|pastry|ice_cream|deli|general)$"](around:5000,${lat},${lon});out center tags;`;
      const elements = await fetchShops(query, lat, lon);
      if (generation !== searchGeneration) return [];
      const shops = elements.map(element => {
          const shopLat = element.lat ?? element.center?.lat;
          const shopLon = element.lon ?? element.center?.lon;
          if (typeof shopLat !== 'number' || typeof shopLon !== 'number' || !Number.isFinite(shopLat) || !Number.isFinite(shopLon) || Math.abs(shopLat) > 90 || Math.abs(shopLon) > 180) return null;
          const name = typeof element.tags?.name === 'string' ? element.tags.name.trim() : '';
          if (!name) return null;
          const type = (typeof element.tags?.shop === 'string' ? element.tags.shop : 'shop').replace(/_/g, ' ');
          // Generic wholesale and department-store tags also cover clothing and industrial suppliers.
          if (['department store', 'wholesale'].includes(type) && !majorShop({ name, type })) return null;
          return { name, type, lat: shopLat, lon: shopLon, distance: distanceMiles(lat, lon, shopLat, shopLon), website: safeWebsite(element.tags?.website || element.tags?.['contact:website']) };
      }).filter(Boolean).sort((a, b) => compareShops({shop:a, hasPrice:false}, {shop:b, hasPrice:false})).slice(0, 100);
      const mapReady = showShops(shops, lat, lon, preview, defaultLocation);
      status.textContent = shops.length ? `${defaultLocation ? 'New York preview: ' : ''}Found ${shops.length} possible ${shops.length === 1 ? 'shop' : 'shops'} nearby (up to 100). ${preview ? 'Search for a treat to check prices.' : 'Price searches may take time and use API requests.'} Stock is not verified.` : 'No named shops found within 5 km. Map data may be incomplete.';
      if (!mapReady && shops.length) status.textContent += ' The map could not load, but the shop list is available.';
      return shops;
    } catch (error) {
      if (generation !== searchGeneration) return [];
      let message;
      if (error?.code === 1) message = 'Location access was declined. Allow location in your browser settings to find nearby shops.';
      else if (error?.code === 2 || error?.code === 3 || error?.message === 'invalid-location') message = 'Your location could not be determined. Please try again.';
      else if (error?.message === 'rate-limit') message = 'The shop search service is busy. Please wait a little and try again.';
      else message = 'We couldn’t load nearby shops. Check your connection and try again.';
      status.textContent = message;
      throw new Error(message);
    }
  };

  const locateButton = document.getElementById('show-nearby');
  if (locateButton) {
    locateButton.addEventListener('click', async () => {
      locateButton.disabled = true;
      const pending = window.findNearbyShops({ preview: true });
      const generation = searchGeneration;
      try { await pending; } catch {} finally { if (generation === searchGeneration) locateButton.disabled = false; }
    });
    // Use a neutral city preview until a visitor has allowed their own location.
    (async () => {
      let granted = false;
      try { granted = (await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted'; } catch {}
      // A user action may have started another search while permission was checked.
      if (searchGeneration === 0) {
        try { await window.findNearbyShops({ preview: true, defaultLocation: !granted }); } catch {}
      }
    })();
  }
})();
