(() => {
  'use strict';

  const status = document.getElementById('nearby-status');
  const content = document.getElementById('nearby-content');
  const mapElement = document.getElementById('nearby-map');
  const list = document.getElementById('nearby-list'); const initialListNodes = Array.from(list.childNodes, node => node.cloneNode(true)); function restorePlaceholder() { list.replaceChildren(...initialListNodes.map(node => node.cloneNode(true))); }
  let map;
  let markers;
  let priceSlots = [];
  let shopCards = [];
  let searchGeneration = 0;
  let lastPosition = null;
  let locationRequest = null;
  let locationFailed = false;
  let openNowOnly = false;
  let previewMode = false;
  let selectedTown = null;
  let townCandidates = [];
  const areaCache = new Map();
  const shopRadii = [5000, 10000, 20000];
  const portJefferson = { coords: { latitude: 40.9457, longitude: -73.0611 } };
  let locationLabel = 'Port Jefferson, NY';

  function majorShop(shop) {
    const name = shop.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const chains = ['walmart', 'target', 'costco', 'sams club', 'sam s club', 'whole foods', 'trader joes', 'trader joe s', 'shoprite', 'stop shop', 'stop and shop', 'aldi', 'lidl', 'kroger', 'publix', 'wegmans', 'safeway', 'albertsons', 'food lion', 'giant', 'giant eagle', 'h mart', 'acme', 'king kullen', 'cvs', 'walgreens'];
    return shop.type === 'supermarket' || chains.some(chain => name === chain || name.startsWith(chain + ' '));
  }


  const SS_LOGO_DOMAINS = [
    ['walmart', 'walmart.com'], ['target', 'target.com'], ['costco', 'costco.com'],
    ['sam s club', 'samsclub.com'], ['sams club', 'samsclub.com'], ['samsclub', 'samsclub.com'],
    ['whole foods', 'wholefoodsmarket.com'], ['trader joe', 'traderjoes.com'],
    ['shoprite', 'shoprite.com'], ['stop and shop', 'stopandshop.com'], ['stop shop', 'stopandshop.com'],
    ['aldi', 'aldi.us'], ['lidl', 'lidl.com'], ['bjs', 'bjs.com'], ['wegmans', 'wegmans.com'],
    ['cvs', 'cvs.com'], ['walgreens', 'walgreens.com'],
    ['meat farms', 'instacart.com'], ['giunta', 'instacart.com'],
    ['uncle giuseppe', 'uncleg.com'], ['uncleg', 'uncleg.com'],
    ['7 eleven', '7-eleven.com'], ['7eleven', '7-eleven.com'], ['7 11', '7-eleven.com'],
    ['speedway', 'speedway.com'], ['family dollar', 'familydollar.com'],
    ['dollar tree', 'dollartree.com'], ['dollar general', 'dollargeneral.com'],
    ['h mart', 'hmart.com'], ['king kullen', 'kingkullen.com'], ['acme', 'acmemarkets.com'],
    ['publix', 'publix.com'], ['safeway', 'safeway.com'], ['amazon', 'amazon.com'],
    ['ebay', 'ebay.com'], ['uber eats', 'ubereats.com'], ['ubereats', 'ubereats.com']
  ];
  function ssLogoEl(name, website) {
    const raw = String(name || '').trim();
    const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const hit = SS_LOGO_DOMAINS.find(([k]) => norm.includes(k));
    let domain = hit ? hit[1] : '';
    if (!domain && website) { try { domain = new URL(website).hostname.replace(/^www\./, ''); } catch {} }
    const wrap = document.createElement('span');
    wrap.className = 'ss-chain-logo-wrap';
    const fb = document.createElement('span');
    fb.className = 'ss-chain-logo-fallback';
    fb.textContent = (raw || '?').charAt(0).toUpperCase();
    fb.setAttribute('aria-hidden', 'true');
    wrap.append(fb);
    if (domain) {
      const img = document.createElement('img');
      img.className = 'ss-chain-logo';
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      let triedFallback = false;
      img.addEventListener('error', () => {
        if (!triedFallback) {
          triedFallback = true;
          img.src = `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`;
        } else {
          img.remove();
        }
      });
      img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
      wrap.append(img);
    }
    return wrap;
  }

  function compareShops(a, b) {
    return Number(b.hasPrice) - Number(a.hasPrice)
      || (a.hasPrice && b.hasPrice ? (a.price - b.price) : Number(majorShop(b.shop)) - Number(majorShop(a.shop)))
      || a.shop.distance - b.shop.distance || a.shop.name.localeCompare(b.shop.name);
  }

  let savedOnlineSection = null;

  function getOnlineSection() {
    const live = document.getElementById('ss-online-section');
    if (live) {
      savedOnlineSection = live;
      return live;
    }
    return savedOnlineSection;
  }

  const SS_CANONICAL_CHAINS = [
    ['aldi', 'ALDI', 'aldi.us'],
    ['meat farms', "Giunta's Meat Farms", 'instacart.com'],
    ['giunta', "Giunta's Meat Farms", 'instacart.com'],
    ['guinta', "Giunta's Meat Farms", 'instacart.com'],
    ['stop and shop', 'Stop & Shop', 'stopandshop.com'],
    ['stop shop', 'Stop & Shop', 'stopandshop.com'],
    ['shoprite', 'ShopRite', 'shoprite.com'],
    ['walmart', 'Walmart', 'walmart.com'],
    ['target', 'Target', 'target.com'],
    ['costco', 'Costco', 'costco.com'],
    ['sam s club', "Sam's Club", 'samsclub.com'],
    ['sams club', "Sam's Club", 'samsclub.com'],
    ['samsclub', "Sam's Club", 'samsclub.com'],
    ['whole foods', 'Whole Foods Market', 'wholefoodsmarket.com'],
    ['trader joe', "Trader Joe's", 'traderjoes.com'],
    ['cvs', 'CVS Pharmacy', 'cvs.com'],
    ['walgreens', 'Walgreens', 'walgreens.com'],
    ['bjs', "BJ's Wholesale", 'bjs.com'],
    ['wegmans', 'Wegmans', 'wegmans.com'],
    ['uncle giuseppe', "Uncle Giuseppe's", 'uncleg.com'],
    ['uncleg', "Uncle Giuseppe's", 'uncleg.com'],
    ['7 eleven', '7-Eleven', '7-eleven.com'],
    ['7eleven', '7-Eleven', '7-eleven.com'],
    ['7 11', '7-Eleven', '7-eleven.com'],
    ['speedway', 'Speedway', 'speedway.com'],
    ['family dollar', 'Family Dollar', 'familydollar.com'],
    ['dollar tree', 'Dollar Tree', 'dollartree.com'],
    ['dollar general', 'Dollar General', 'dollargeneral.com'],
    ['king kullen', 'King Kullen', 'kingkullen.com'],
    ['acme', 'ACME Markets', 'acmemarkets.com'],
    ['h mart', 'H Mart', 'hmart.com'],
    ['lidl', 'Lidl', 'lidl.com']
  ];
  const ssExpandedChains = new Set();

  function ssChainInfo(shop) {
    const raw = String(shop?.name || '').trim();
    const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const hit = SS_CANONICAL_CHAINS.find(([k]) => norm.includes(k));
    if (hit) return { key: hit[1].toLowerCase(), label: hit[1], domain: hit[2] };
    return { key: norm || raw.toLowerCase(), label: raw, domain: '' };
  }

  function reorderShops() {
    const onlineSection = getOnlineSection();
    const groupsMap = new Map();
    for (const item of shopCards) {
      const info = ssChainInfo(item.shop);
      if (!groupsMap.has(info.key)) groupsMap.set(info.key, { info, entries: [] });
      groupsMap.get(info.key).entries.push(item);
    }
    const groups = [...groupsMap.values()].map(g => {
      g.entries.sort((a, b) => Number(b.hasPrice) - Number(a.hasPrice) || (a.hasPrice && b.hasPrice ? a.price - b.price : 0) || a.shop.distance - b.shop.distance);
      const priced = g.entries.filter(e => e.hasPrice && Number.isFinite(e.price));
      const hasPrice = priced.length > 0;
      const minPrice = hasPrice ? Math.min(...priced.map(e => e.price)) : Infinity;
      const maxPrice = hasPrice ? Math.max(...priced.map(e => e.maxPrice ?? e.price)) : -Infinity;
      const closest = Math.min(...g.entries.map(e => e.shop.distance));
      return { ...g, hasPrice, minPrice, maxPrice, closest };
    }).sort((a, b) =>
      Number(b.hasPrice) - Number(a.hasPrice)
      || (a.hasPrice && b.hasPrice ? a.minPrice - b.minPrice : 0)
      || a.closest - b.closest
      || a.info.label.localeCompare(b.info.label)
    );

    const frag = document.createDocumentFragment();
    let placedOnline = false;
    for (const g of groups) {
      if (onlineSection && !placedOnline && !g.hasPrice) {
        frag.append(onlineSection);
        placedOnline = true;
      }
      if (g.entries.length === 1) {
        frag.append(g.entries[0].card);
      } else {
        const wrap = document.createElement('article');
        wrap.className = 'nearby-card ss-chain-group';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ss-chain-toggle';
        const isOpen = ssExpandedChains.has(g.info.key);
        btn.setAttribute('aria-expanded', String(isOpen));

        const mainRow = document.createElement('span');
        mainRow.className = 'ss-chain-header-main';
        if (typeof ssLogoEl === 'function') mainRow.append(ssLogoEl(g.info.label, g.entries[0].shop.website));
        const nameEl = document.createElement('span');
        nameEl.className = 'ss-chain-name';
        nameEl.textContent = g.info.label;
        const badge = document.createElement('span');
        badge.className = 'ss-chain-count';
        badge.textContent = `${g.entries.length} branches`;
        mainRow.append(nameEl, badge);

        const sumEl = document.createElement('span');
        sumEl.className = 'ss-chain-summary';
        sumEl.textContent = g.hasPrice
          ? (g.maxPrice > g.minPrice ? `$${g.minPrice.toFixed(2)} – $${g.maxPrice.toFixed(2)}` : `$${g.minPrice.toFixed(2)}`)
          : 'No direct price found';

        const metaEl = document.createElement('span');
        metaEl.className = 'ss-chain-meta';
        metaEl.textContent = `Closest ${g.closest.toFixed(1)} mi · ${isOpen ? 'Hide branches ▴' : 'Show branches ▾'}`;
        btn.append(mainRow, sumEl, metaEl);

        const box = document.createElement('div');
        box.className = 'ss-chain-branches';
        box.hidden = !isOpen;
        for (const e of g.entries) box.append(e.card);

        btn.addEventListener('click', () => {
          const openNow = box.hidden;
          box.hidden = !openNow;
          if (openNow) ssExpandedChains.add(g.info.key); else ssExpandedChains.delete(g.info.key);
          btn.setAttribute('aria-expanded', String(openNow));
          metaEl.textContent = `Closest ${g.closest.toFixed(1)} mi · ${openNow ? 'Hide branches ▴' : 'Show branches ▾'}`;
        });
        wrap.append(btn, box);
        frag.append(wrap);
      }
    }
    if (onlineSection && !placedOnline) frag.append(onlineSection);
    list.replaceChildren(frag);
  }
  window.reorderNearbyShops = reorderShops;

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

  function safeProductImage(value) {
    if (typeof value !== 'string' || value.length > 2000) return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.port && /(?:^|\.)(?:gstatic\.com|googleusercontent\.com)$/i.test(url.hostname) ? url.href : null;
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

  function addRestockControl(entry, item) {
    if (typeof item !== 'string' || !item.trim()) return;
    const controls = entry.card.querySelector('.nearby-actions');
    if (!controls || controls.querySelector('.check-restock')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'check-restock';
    button.textContent = 'Check restock';
    button.setAttribute('aria-label', `Check online availability of ${item} at ${entry.shop.name}`);
    const message = document.createElement('p');
    message.className = 'restock-status';
    message.setAttribute('role', 'status');
    button.addEventListener('click', async () => {
      button.disabled = true;
      message.textContent = 'Checking online availability…';
      try {
        const base = String(window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
        const response = await fetch(`${base}/api/check-availability`, {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({item, store:entry.shop.name}), signal:AbortSignal.timeout(45000)
        });
        if (!response.ok) throw new Error('Availability check failed. Please try again later.');
        const data = await response.json();
        const online = data.availability?.online;
        message.textContent = `${online === 'in_stock' ? 'Reported in stock online.' : online === 'out_of_stock' ? 'Reported out of stock online.' : 'Online availability is unknown.'} Local store stock is unknown. The provider may show cached results.`;
        const source = safeWebsite(data.sourceUrl);
        if (source) message.append(document.createTextNode(' '), externalLink('Check retailer ↗', source));
      } catch (error) {
        message.textContent = error.name === 'AbortError' ? 'Availability check timed out. Please try again.' : 'Availability check failed. Please try again later.';
      } finally { button.disabled = false; }
    });
    controls.append(button);
    entry.card.append(message);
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

  // OSM schedules are only evaluated when they contain an explicit IANA time zone.
  // Unknown, holiday-dependent or unsupported schedules are never assumed open.
  function shopOpenNow(hours, timezone) {
    if (typeof hours !== 'string') return null;
    const value = hours.trim();
    if (value === '24/7') return true;
    if (typeof timezone !== 'string' || !timezone.trim()) return null;
    const dayNames = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    let parts;
    try {
      parts = new Intl.DateTimeFormat('en-US', { timeZone:timezone.trim(), weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(new Date());
    } catch { return null; }
    const weekDay = {Mon:0,Tue:1,Wed:2,Thu:3,Fri:4,Sat:5,Sun:6}[parts.find(part => part.type === 'weekday')?.value];
    const current = Number(parts.find(part => part.type === 'hour')?.value) * 60 + Number(parts.find(part => part.type === 'minute')?.value);
    if (weekDay === undefined || !Number.isFinite(current)) return null;
    const rules = [];
    for (const clause of value.split(';')) {
      const match = clause.trim().match(/^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)\s+(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
      if (!match) return null;
      const start = Number(match[2]) * 60 + Number(match[3]);
      const end = Number(match[4]) * 60 + Number(match[5]);
      if (Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 24 || Number(match[5]) > 59 || (Number(match[4]) === 24 && Number(match[5]) !== 0) || end <= start) return null;
      const days = [];
      for (const section of match[1].split(',')) {
        const [first, last] = section.split('-');
        let day = dayNames.indexOf(first), lastDay = dayNames.indexOf(last || first);
        while (true) { days.push(day); if (day === lastDay) break; day = (day + 1) % 7; }
      }
      rules.push({days, start, end});
    }
    return rules.some(rule => rule.days.includes(weekDay) && current >= rule.start && current < rule.end);
  }

  function candyMarker(coords, name) {
    const options = {title:name};
    if (typeof L.divIcon === 'function') options.icon = L.divIcon({className:'candy-marker', html:'<span aria-hidden="true">🍬</span>', iconSize:[36,36], iconAnchor:[18,18]});
    return L.marker(coords, options);
  }

  function refreshOpenFilter() {
    let visible = 0;
    for (const entry of shopCards) {
      // Re-evaluate schedules on every filter change; a tab can stay open for hours.
      entry.shop.openNow = shopOpenNow(entry.shop.openingHours, entry.shop.timezone);
      const shown = !openNowOnly || entry.shop.openNow === true;
      entry.card.hidden = !shown;
      if (shown) visible++;
      const shouldPin = shown && (previewMode || entry.hasPrice);
      if (!shouldPin && markers && entry.marker) { markers.removeLayer(entry.marker); entry.marker = null; }
      if (shouldPin && markers && !entry.marker && window.L) {
        try { entry.marker = candyMarker([entry.shop.lat, entry.shop.lon], entry.shop.name).bindPopup(shopPopup(entry.shop)).addTo(markers); } catch {}
      }
    }
    const note = document.getElementById('open-now-note');
    if (note) note.textContent = openNowOnly ? `${visible} ${visible === 1 ? 'shop is' : 'shops are'} reported open. Shops with unknown hours are hidden; check before visiting.` : '';
  }

  function showShops(shops, lat, lon, preview = false, radius = 5000) {
    const existingOnline = getOnlineSection();
    list.replaceChildren();
    if (existingOnline) savedOnlineSection = existingOnline;
    priceSlots = [];
    shopCards = [];
    previewMode = preview;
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
      heading.className = 'ss-card-title-row';
      heading.append(ssLogoEl(shop.name, shop.website), document.createTextNode(shop.name));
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
          marker = candyMarker([shop.lat, shop.lon], shop.name).bindPopup(shopPopup(shop)).addTo(markers);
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
    refreshOpenFilter();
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
    const items = Array.isArray(result.items) ? result.items : [];
    const effectivePrice = hasPrice && Number.isFinite(result.minPrice)
      ? result.minPrice
      : (hasPrice && Number.isFinite(result.price) ? result.price : null);
    const changed = hasPrice !== entry.hasPrice || (hasPrice && entry.price !== effectivePrice);
    entry.price = effectivePrice;
    if (hasPrice !== entry.hasPrice) {
      entry.hasPrice = hasPrice;
      if (markers && entry.marker) { markers.removeLayer(entry.marker); entry.marker = null; }
      if (hasPrice && (!openNowOnly || entry.shop.openNow === true) && markers && window.L) {
        try {
          entry.marker = candyMarker([entry.shop.lat, entry.shop.lon], entry.shop.name).bindPopup(shopPopup(entry.shop)).addTo(markers);
        } catch { entry.marker = null; }
      }
    }
    if (changed) reorderShops();
    slot.replaceChildren();
    const message = document.createElement('span');
    message.className = 'ss-price-summary';
    message.textContent = typeof result.text === 'string' ? result.text : 'Price unavailable.';
    slot.append(message);
    const url = safeWebsite(result.sourceUrl);
    if (url && items.length <= 1) slot.append(document.createTextNode(' '), externalLink('View price source ↗', url));
    if (hasPrice) {
      const imageUrl = safeProductImage(result.imageUrl || items[0]?.imageUrl);
      if (imageUrl) {
        const image = document.createElement('img');
        image.src = imageUrl;
        image.alt = '';
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.className = 'product-thumbnail';
        image.addEventListener('error', () => image.remove());
        slot.append(image);
      }
      const stock = document.createElement('span');
      stock.className = 'online-availability';
      const online = result.availability?.online;
      stock.textContent = online === 'in_stock' ? 'Online: in stock · Local stock unknown' : online === 'out_of_stock' ? 'Online: out of stock · Local stock unknown' : 'Online availability and local stock unknown';
      slot.append(stock);
      if (items.length > 1) {
        const panelId = `ss-options-${index}-${Math.random().toString(36).slice(2, 7)}`;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'ss-options-toggle';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', panelId);
        toggle.textContent = `View all ${items.length} options`;
        const panel = document.createElement('div');
        panel.id = panelId;
        panel.className = 'ss-options-panel';
        panel.hidden = true;
        const list = document.createElement('ul');
        list.className = 'ss-options-list';
        for (const option of items) {
          const row = document.createElement('li');
          row.className = 'ss-option-row';
          const thumbUrl = safeProductImage(option?.imageUrl);
          if (thumbUrl) {
            const thumb = document.createElement('img');
            thumb.src = thumbUrl;
            thumb.alt = option.productName || 'Product';
            thumb.loading = 'lazy';
            thumb.referrerPolicy = 'no-referrer';
            thumb.className = 'ss-option-thumb';
            thumb.addEventListener('error', () => thumb.remove());
            row.append(thumb);
          }
          const meta = document.createElement('div');
          meta.className = 'ss-option-meta';
          const name = document.createElement('span');
          name.className = 'ss-option-name';
          name.textContent = option.productName || 'Item';
          meta.append(name);
          const optStock = option?.availability?.online;
          if (optStock === 'in_stock' || optStock === 'out_of_stock') {
            const badge = document.createElement('span');
            badge.className = 'ss-option-stock';
            badge.textContent = optStock === 'in_stock' ? 'In stock online' : 'Out of stock online';
            meta.append(badge);
          }
          row.append(meta);
          const right = document.createElement('div');
          right.className = 'ss-option-right';
          const optPrice = document.createElement('span');
          optPrice.className = 'ss-option-price';
          optPrice.textContent = Number.isFinite(option?.price) ? `$${Number(option.price).toFixed(2)}` : '';
          right.append(optPrice);
          const optUrl = safeWebsite(option?.sourceUrl);
          if (optUrl) {
            const link = externalLink('View ↗', optUrl);
            link.className = 'ss-option-link';
            right.append(link);
          }
          row.append(right);
          list.append(row);
        }
        panel.append(list);
        toggle.addEventListener('click', () => {
          const expanded = toggle.getAttribute('aria-expanded') === 'true';
          toggle.setAttribute('aria-expanded', String(!expanded));
          toggle.textContent = expanded ? `View all ${items.length} options` : `Hide ${items.length} options`;
          panel.hidden = expanded;
        });
        slot.append(toggle, panel);
      }
    }
    addRestockControl(entry, result.item);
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
        selectedTown = null;
        clearLocationPrompt();
      } else if (!defaultLocation && !useDevice && selectedTown) {
        position = selectedTown.position;
        locationLabel = selectedTown.label;
      } else if (useDevice || (!defaultLocation && (!locationFailed || locationRequest) && !lastPosition)) {
        position = await requestPosition();
        if (generation !== searchGeneration) return [];
        clearLocationPrompt();
        if (clearZip) {
          selectedTown = null;
          if (document.getElementById('zip')) document.getElementById('zip').value = '';
        }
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
          return { name, type, lat: shopLat, lon: shopLon, distance: distanceMiles(lat, lon, shopLat, shopLon), website: safeWebsite(element.tags?.website || element.tags?.['contact:website']), openingHours: element.tags?.opening_hours, timezone: element.tags?.timezone };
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
      else if (error?.message === 'location-unsupported') message = 'Your browser cannot provide a location. Enter a ZIP code or town instead.';
      else if (error?.code === 1) message = 'Location access was declined. Enter a ZIP code or town to find nearby shops.';
      else if (error?.code === 2 || error?.code === 3 || error?.message === 'invalid-location' || error?.message === 'location-required') message = 'Your location is unavailable. Enter a ZIP code or town to find nearby shops.';
      else if (error?.message === 'rate-limit') message = 'The shop search service is busy. Please wait a little and try again.';
      else message = 'We couldn’t load nearby shops. Check your connection and try again.';
      status.textContent = message;
      if (locationFailed && !String(document.getElementById('zip')?.value || '').trim()) promptForZip('');
      if (locationFailed || !list.children.length) restorePlaceholder(); throw new Error(message);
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

  const townApply = document.getElementById('town-apply');
  const townOptions = document.getElementById('town-options');
  const townConfirm = document.getElementById('town-confirm');
  if (townApply && townOptions && townConfirm) {
    townApply.addEventListener('click', async () => {
      const query = String(document.getElementById('town')?.value || '').trim();
      const feedback = document.getElementById('location-feedback');
      if (query.length < 2 || query.length > 100) {
        if (feedback) feedback.textContent = 'Enter a town or city name.';
        return;
      }
      townApply.disabled = true;
      townOptions.hidden = true;
      townConfirm.hidden = true;
      if (feedback) feedback.textContent = 'Looking for matching towns…';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const params = new URLSearchParams({format:'jsonv2', limit:'5', countrycodes:'us', q:query});
        const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {signal:controller.signal});
        if (!response.ok) throw new Error('lookup failed');
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error('lookup failed');
        townCandidates = data.map(item => ({
          label: typeof item.display_name === 'string' ? item.display_name.trim().slice(0, 200) : '',
          position: {coords:{latitude:Number(item.lat),longitude:Number(item.lon)}}
        })).filter(item => item.label && Number.isFinite(item.position.coords.latitude) && Number.isFinite(item.position.coords.longitude) && Math.abs(item.position.coords.latitude) <= 90 && Math.abs(item.position.coords.longitude) <= 180);
        townOptions.replaceChildren();
        townCandidates.forEach((item, index) => {
          const option = document.createElement('option');
          option.value = String(index);
          option.textContent = item.label;
          townOptions.append(option);
        });
        if (!townCandidates.length) {
          if (feedback) feedback.textContent = 'No matching town found. Try a town and state.';
        } else {
          townOptions.hidden = false;
          townConfirm.hidden = false;
          if (feedback) feedback.textContent = 'Choose the correct location, then select Use selected town.';
        }
      } catch {
        if (feedback) feedback.textContent = 'Town search is unavailable. Try again or enter a ZIP code.';
      } finally { clearTimeout(timer); townApply.disabled = false; }
    });
    townConfirm.addEventListener('click', () => {
      const candidate = townCandidates[Number(townOptions.value)];
      if (!candidate) return;
      selectedTown = candidate;
      const input = document.getElementById('zip');
      if (input) input.value = '';
      clearLocationPrompt();
      const feedback = document.getElementById('location-feedback');
      if (feedback) feedback.textContent = `Selected: ${candidate.label}`;
      window.findNearbyShops({preview:true}).catch(() => {});
    });
  }

  const openToggle = document.getElementById('open-now-toggle');
  if (openToggle) openToggle.addEventListener('click', () => {
    openNowOnly = !openNowOnly;
    openToggle.setAttribute('aria-pressed', String(openNowOnly));
    refreshOpenFilter();
  });

  const zipApply = document.getElementById('zip-apply');
  if (zipApply) zipApply.addEventListener('click', () => {
    const zip = String(document.getElementById('zip')?.value || '').trim();
    if (!/^\d{5}$/.test(zip)) {
      promptForZip('Enter a valid 5-digit US ZIP code.');
      document.getElementById('zip')?.focus();
      return;
    }
    window.findNearbyShops({ preview: true, zip }).catch(() => {});
  });
})();

/* SS_NEARBY_OUTLIER_GUARD */
(function () {
  if (window.__ssNearbyOutlierWrapped) return;
  window.__ssNearbyOutlierWrapped = true;
  var orig = window.updateNearbyPrice;
  if (typeof orig === 'function') {
    window.updateNearbyPrice = function (store, data) {
      if (data && Array.isArray(data.items) && typeof window.__ssDropUnitOutliers === 'function') {
        data = Object.assign({}, data, { items: window.__ssDropUnitOutliers(data.items) });
      }
      return orig.call(this, store, data);
    };
  }
})();

/* SS_REAL_STORE_LOGOS_V16 */
(function () {
  var STORE_DOMAINS = [
    [/meat\s*farms|giunta'?s/i, 'meatfarms.com'],
    [/uncle\s*giuseppe/i, 'uncleg.com'],
    [/\baldi\b/i, 'aldi.us'],
    [/stop\s*&\s*shop/i, 'stopandshop.com'],
    [/shop\s*rite/i, 'shoprite.com'],
    [/walmart/i, 'walmart.com'],
    [/\btarget\b/i, 'target.com'],
    [/costco/i, 'costco.com'],
    [/sam'?s\s*club/i, 'samsclub.com'],
    [/whole\s*foods/i, 'wholefoodsmarket.com'],
    [/trader\s*joe/i, 'traderjoes.com'],
    [/7[\s-]*eleven|7[\s/]*11/i, '7-eleven.com'],
    [/\bcvs\b/i, 'cvs.com'],
    [/walgreens/i, 'walgreens.com'],
    [/\blidl\b/i, 'lidl.com'],
    [/h\s*mart/i, 'hmart.com'],
    [/king\s*kullen/i, 'kingkullen.com'],
    [/wegmans/i, 'wegmans.com'],
    [/bj'?s/i, 'bjs.com'],
    [/family\s*dollar/i, 'familydollar.com'],
    [/dollar\s*tree/i, 'dollartree.com'],
    [/dollar\s*general/i, 'dollargeneral.com'],
    [/speedway/i, 'speedway.com'],
    [/wild\s*by\s*nature/i, 'wildbynature.com'],
    [/key\s*food/i, 'keyfood.com'],
    [/ideal\s*food/i, 'idealfoodbasket.com'],
    [/c[\s-]*town/i, 'ctownsupermarkets.com'],
    [/best\s*yet/i, 'bestyetmarket.com'],
    [/quick\s*chek/i, 'quickchek.com'],
    [/cumberland\s*farms/i, 'cumberlandfarms.com'],
    [/ollie'?s/i, 'ollies.us'],
    [/kilwins/i, 'kilwins.com'],
    [/\bbp\b/i, 'bp.com'],
    [/bolla\s*market/i, 'bolla.com']
  ];
  var DELIVERY_RE = /(instacart|doordash|ubereats|grubhub|postmates)\./i;

  function domainForName(name) {
    var s = String(name || '').trim();
    for (var i = 0; i < STORE_DOMAINS.length; i++) {
      if (STORE_DOMAINS[i][0].test(s)) return STORE_DOMAINS[i][1];
    }
    return '';
  }

  function applyRealStoreLogos() {
    document.querySelectorAll('.ss-chain-group').forEach(function (grp) {
      var nameEl = grp.querySelector('.ss-chain-name');
      var domain = domainForName(nameEl && nameEl.textContent);
      if (!domain) return;
      var ddg = 'https://icons.duckduckgo.com/ip3/' + domain + '.ico';
      var gfav = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=64';
      grp.querySelectorAll('.ss-chain-logo-wrap img').forEach(function (img) {
        var cur = img.getAttribute('src') || '';
        if (!cur || DELIVERY_RE.test(cur) || cur.indexOf(domain) === -1) {
          img.onerror = function () {
            if (img.getAttribute('data-ss-fb') === '1') return;
            img.setAttribute('data-ss-fb', '1');
            img.src = gfav;
          };
          img.src = ddg;
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
        }
      });
    });
  }

  var t = null;
  function debounced() { clearTimeout(t); t = setTimeout(applyRealStoreLogos, 200); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debounced);
  else debounced();
  if (document.body) new MutationObserver(debounced).observe(document.body, { childList: true, subtree: true });
})();

/* SS_CHAIN_RANGE_HEADER_V15 */
(function () {
  function fmt(n) { return '$' + n.toFixed(2); }
  function updateChainRanges() {
    document.querySelectorAll('.ss-chain-group').forEach(function (grp) {
      var sumEl = grp.querySelector('.ss-chain-toggle .ss-chain-summary');
      var branches = grp.querySelector('.ss-chain-branches');
      if (!sumEl || !branches) return;
      var prices = [];
      branches.querySelectorAll('.ss-price-summary').forEach(function (ps) {
        var m = (ps.textContent || '').match(/\$\s*(\d+(?:\.\d{1,2})?)/g);
        if (m) m.forEach(function (x) {
          var v = parseFloat(x.replace(/[^0-9.]/g, ''));
          if (Number.isFinite(v) && v >= 0.75) prices.push(v);
        });
      });
      if (!prices.length) return;
      var lo = Math.min.apply(null, prices), hi = Math.max.apply(null, prices);
      var text = hi > lo + 0.005 ? (fmt(lo) + ' \u2013 ' + fmt(hi)) : fmt(lo);
      if (sumEl.textContent !== text) sumEl.textContent = text;
    });
  }
  var t = null;
  function debounced() { clearTimeout(t); t = setTimeout(updateChainRanges, 180); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debounced);
  else debounced();
  if (document.body) new MutationObserver(debounced).observe(document.body, { childList: true, subtree: true });
})();
