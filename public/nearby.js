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
  let lastPosition = null;
  let locationRequest = null;
  let locationFailed = false;
  const areaCache = new Map();
  const shopRadii = [5000, 10000, 20000];
  const portJefferson = { coords: { latitude: 40.9457, longitude: -73.0611 } };
  let locationLabel = 'Port Jefferson, NY';

  function majorShop(shop) {
    const name = shop.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const chains = ['walmart', 'target', 'costco', 'sams club', 'sam s club', 'whole foods', 'trader joes', 'trader joe s', 'shoprite', 'stop shop', 'stop and shop', 'aldi', 'lidl', 'kroger', 'publix', 'wegmans', 'safeway', 'albertsons', 'food lion', 'giant', 'giant eagle', 'h mart', 'acme', 'king kullen', 'cvs', 'walgreens'];
    return shop.type === 'supermarket' || chains.some(chain => name === chain || name.startsWith(chain + ' '));
  }

  function compareShops(a, b) {
    return Number(b.hasPrice) - Number(a.hasPrice)
      || (a.hasPrice && b.hasPrice ? (a.price - b.price) : Number(majorShop(b.shop)) - Number(majorShop(a.shop)))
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

  function shopPopup(shop) {
    const popup = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = shop.name;
    popup.append(name, document.createElement('br'), externalLink('Open in Google Maps ↗', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.lat},${shop.lon}`)}`));
    return popup;
  }

  function setupMap() {
    if (!window.L) return false;
    try {
      if (!map) {
        map = L.map(mapElement, { scrollWheelZoom: false }).setView([40.9457, -73.0611], 11);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
        markers = L.layerGroup().addTo(map);
      }
      return true;
    } catch { return false; }
  }
  // Show a neutral map while the browser requests a one-time location.
  if (!setupMap()) { mapElement.hidden = true; status.textContent = 'The map could not load. You can still search for nearby shops.'; }

  function showShops(shops, lat, lon, preview = false, radius = 5000) {
    list.replaceChildren();
    priceSlots = [];
    shopCards = [];
    let mapReady = setupMap();
    try {
      if (mapReady) {
        mapElement.hidden = false;
        markers.clearLayers();
        L.circleMarker([lat, lon], { radius: 8, color: '#c93270', fillOpacity: 0.8 }).bindPopup(locationLabel).addTo(markers);
        mapElement.setAttribute('aria-label', preview ? 'Map showing nearby shops' : 'Map showing shops with a found price');
        map.setView([lat, lon], radius > 10000 ? 10 : radius > 5000 ? 11 : 12);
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
          marker = L.marker([shop.lat, shop.lon]).bindPopup(shopPopup(shop)).addTo(markers);
        } catch {}
      }
      shopCards.push({ shop, card, marker, hasPrice: false, price: null });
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
      empty.textContent = `No matching named shops were found within ${Math.round(radius / 1609.344)} miles. OpenStreetMap coverage can vary.`;
      list.append(empty);
    }
    return mapReady;
  }

  function locate() {
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }));
  }

  function requestPosition() {
    if (!locationRequest) {
      locationRequest = Promise.resolve().then(async () => {
        if (!window.isSecureContext || !navigator.geolocation) throw new Error('location-unsupported');
        const position = await locate();
        const { latitude, longitude } = position.coords || {};
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error('invalid-location');
        lastPosition = position;
        locationFailed = false;
        return position;
      }).catch(error => {
        lastPosition = null;
        locationFailed = true;
        throw error;
      }).finally(() => { locationRequest = null; });
    }
    return locationRequest;
  }

  function promptForZip(message) {
    const field = document.getElementById('zip-field');
    const input = document.getElementById('zip');
    const toggle = document.getElementById('zip-toggle');
    const feedback = document.getElementById('location-feedback');
    if (field) field.hidden = false;
    if (input) input.required = true;
    if (toggle) { toggle.hidden = true; toggle.setAttribute('aria-expanded', 'true'); }
    if (feedback) feedback.textContent = message;
  }

  function clearLocationPrompt() {
    const input = document.getElementById('zip');
    const feedback = document.getElementById('location-feedback');
    if (input) input.required = false;
    if (feedback) feedback.textContent = '';
  }

  async function fetchShops(query, lat, lon, radius, deadline) {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)},${radius}`;
    const cached = areaCache.get(key);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.elements;
    const remember = elements => {
      if (areaCache.size >= 30) areaCache.delete(areaCache.keys().next().value);
      areaCache.set(key, {at: Date.now(), elements});
      return elements;
    };
    // The backend avoids browser-to-provider connection failures and caches nearby searches.
    try {
      const api = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
      const response = await fetch(`${api}/api/shops`, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({lat, lon, radius}), signal: AbortSignal.timeout(Math.max(1, Math.min(20000, deadline - Date.now())))
      });
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data.elements) && (data.radius === radius || (radius === 5000 && data.radius == null))) return remember(data.elements);
      }
    } catch { /* Try public mirrors directly if the backend is unreachable. */ }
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
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(10000, remaining));
      try {
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: new URLSearchParams({ data: query }), signal: controller.signal });
        if (response.status === 429) rateLimited = true;
        if (!response.ok) continue;
        const data = await response.json();
        if (Array.isArray(data.elements)) return remember(data.elements);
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
    const changed = hasPrice !== entry.hasPrice || (hasPrice && entry.price !== result.price);
    entry.price = hasPrice && Number.isFinite(result.price) ? result.price : null;
    if (hasPrice !== entry.hasPrice) {
      entry.hasPrice = hasPrice;
      if (markers && entry.marker) { markers.removeLayer(entry.marker); entry.marker = null; }
      if (hasPrice && markers && window.L) {
        try {
          entry.marker = L.marker([entry.shop.lat, entry.shop.lon]).bindPopup(shopPopup(entry.shop)).addTo(markers);
        } catch { entry.marker = null; }
      }
    }
    if (changed) reorderShops();
    slot.replaceChildren();
    const message = document.createElement('span');
    message.textContent = typeof result.text === 'string' ? result.text : 'Price unavailable.';
    slot.append(message);
    const url = safeWebsite(result.sourceUrl);
    if (url) slot.append(document.createTextNode(' '), externalLink('View price source ↗', url));

  };

  window.findNearbyShops = async ({ preview = false, defaultLocation = false, zip = '', useDevice = false, clearZip = false } = {}) => {
    const generation = ++searchGeneration;
    list.replaceChildren();
    if (markers) markers.clearLayers();
    priceSlots = [];
    shopCards = [];
    status.textContent = 'Finding your search area…';
    try {
      let position = portJefferson;
      const enteredZip = defaultLocation ? '' : String(zip || document.getElementById('zip')?.value || '').trim();
      if (enteredZip && !useDevice) {
        if (!/^\d{5}$/.test(enteredZip)) throw new Error('invalid-zip');
        const response = await fetch(`https://api.zippopotam.us/us/${enteredZip}`);
        if (!response.ok) throw new Error('invalid-zip');
        const data = await response.json();
        const place = data.places?.[0];
        if (!place) throw new Error('invalid-zip');
        position = { coords: { latitude: Number(place.latitude), longitude: Number(place.longitude) } };
        locationLabel = `${place['place name'] || 'ZIP'} ${enteredZip}`;
        clearLocationPrompt();
      } else if (useDevice || (!defaultLocation && (!locationFailed || locationRequest) && !lastPosition)) {
        position = await requestPosition();
        if (generation !== searchGeneration) return [];
        clearLocationPrompt();
        if (clearZip && document.getElementById('zip')) document.getElementById('zip').value = '';
        locationLabel = 'Your approximate location';
      } else if (!defaultLocation && lastPosition) {
        position = lastPosition;
        locationLabel = 'Your approximate location';
      } else if (defaultLocation) {
        locationLabel = 'Port Jefferson, NY';
      } else {
        throw new Error('location-required');
      }
      if (generation !== searchGeneration) return [];
      const lat = position.coords?.latitude;
      const lon = position.coords?.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('invalid-location');
      status.textContent = 'Looking for nearby shops…';
      const deadline = Date.now() + 60000;
      let shops = [], radiusUsed = shopRadii[0], haveResults = false, widerSearchFailed = false;
      for (const radius of shopRadii) {
        if (generation !== searchGeneration) return [];
        if (radius > shopRadii[0]) status.textContent = `Looking farther out (up to ${Math.round(radius / 1609.344)} miles) for more shops…`;
        const query = `[out:json][timeout:25];nwr["shop"~"^(confectionery|chocolate|supermarket|convenience|grocery|department_store|variety_store|wholesale|chemist|bakery|pastry|ice_cream|deli|general)$"](around:${radius},${lat},${lon});out center tags;`;
        let elements;
        try { elements = await fetchShops(query, lat, lon, radius, deadline); }
        catch (error) {
          if (generation !== searchGeneration) return [];
          if (!haveResults) throw error;
          widerSearchFailed = true;
          break;
        }
        if (generation !== searchGeneration) return [];
        const candidates = elements.map(element => {
          const shopLat = element.lat ?? element.center?.lat;
          const shopLon = element.lon ?? element.center?.lon;
          if (typeof shopLat !== 'number' || typeof shopLon !== 'number' || !Number.isFinite(shopLat) || !Number.isFinite(shopLon) || Math.abs(shopLat) > 90 || Math.abs(shopLon) > 180) return null;
          const name = typeof element.tags?.name === 'string' ? element.tags.name.trim() : '';
          if (!name) return null;
          const type = (typeof element.tags?.shop === 'string' ? element.tags.shop : 'shop').replace(/_/g, ' ');
          // Generic wholesale and department-store tags also cover clothing and industrial suppliers.
          if (['department store', 'wholesale'].includes(type) && !majorShop({ name, type })) return null;
          return { name, type, lat: shopLat, lon: shopLon, distance: distanceMiles(lat, lon, shopLat, shopLon), website: safeWebsite(element.tags?.website || element.tags?.['contact:website']) };
        }).filter(Boolean).sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name)).slice(0, 100);
        // A mirror can return fewer entries than an earlier response; keep the most complete result.
        if (!haveResults || candidates.length >= shops.length) { shops = candidates; radiusUsed = radius; }
        haveResults = true;
        if (shops.length >= 100 || Date.now() >= deadline) break;
      }
      shops.sort((a, b) => compareShops({shop:a, hasPrice:false}, {shop:b, hasPrice:false}));
      const mapReady = showShops(shops, lat, lon, preview, radiusUsed);
      const miles = Math.round(radiusUsed / 1609.344);
      status.textContent = shops.length ? `${locationLabel}: Found ${shops.length} possible ${shops.length === 1 ? 'shop' : 'shops'} within ${miles} miles (up to 100). ${preview ? 'Search for a treat to check prices.' : 'Price searches may take time and use API requests.'} Stock is not verified.` : `No named shops found within ${miles} miles. Map data may be incomplete.`;
      if (widerSearchFailed) status.textContent += ' A wider search was unavailable.';
      if (!mapReady && shops.length) status.textContent += ' The map could not load, but the shop list is available.';
      return shops;
    } catch (error) {
      if (generation !== searchGeneration) return [];
      let message;
      if (error?.message === 'invalid-zip') message = 'Please enter a valid US ZIP code.';
      else if (error?.message === 'location-unsupported') message = 'Your browser cannot provide a location. Enter a ZIP code instead.';
      else if (error?.code === 1) message = 'Location access was declined. Enter a ZIP code to find nearby shops.';
      else if (error?.code === 2 || error?.code === 3 || error?.message === 'invalid-location' || error?.message === 'location-required') message = 'Your location is unavailable. Enter a ZIP code to find nearby shops.';
      else if (error?.message === 'rate-limit') message = 'The shop search service is busy. Please wait a little and try again.';
      else message = 'We couldn’t load nearby shops. Check your connection and try again.';
      status.textContent = message;
      if (locationFailed && !String(document.getElementById('zip')?.value || '').trim()) promptForZip(message);
      throw new Error(message);
    }
  };

  const locateButton = document.getElementById('show-nearby');
  if (locateButton) {
    locateButton.addEventListener('click', async () => {
      locateButton.disabled = true;
      const pending = window.findNearbyShops({ preview: true, useDevice: true, clearZip: true });
      const generation = searchGeneration;
      try { await pending; } catch {} finally { if (generation === searchGeneration) locateButton.disabled = false; }
    });
    window.findNearbyShops({ preview: true, useDevice: true }).catch(() => {});
  }

  const zipApply = document.getElementById('zip-apply');
  if (zipApply) zipApply.addEventListener('click', () => {
    const zip = String(document.getElementById('zip')?.value || '').trim();
    if (!/^\d{5}$/.test(zip)) {
      promptForZip('Enter a valid 5-digit US ZIP code.');
      status.textContent = 'Enter a valid 5-digit US ZIP code.';
      document.getElementById('zip')?.focus();
      return;
    }
    window.findNearbyShops({ preview: true, zip }).catch(() => {});
  });
})();
