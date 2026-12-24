const form = document.querySelector('#search-form');
const status = document.querySelector('#status');
const resultBox = document.querySelector('#result');
const submit = document.querySelector('#submit');
const recentList = document.querySelector('#recent-list');
const clearButton = document.querySelector('#clear-recent');
const HISTORY_KEY = 'sweetspot.nearby-history.v2';
const API_BASE = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
const BATCH_SIZE = 12;
const locateButton = document.querySelector('#show-nearby');
function readStorage(key, fallback) { try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value); } catch { return fallback; } }
function writeStorage(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function removeStorage(key) { try { localStorage.removeItem(key); } catch {} }
function history() { const items = readStorage(HISTORY_KEY, []); return Array.isArray(items) ? items.filter(x => x && typeof x.item === 'string').map(x => ({ item: x.item })).slice(0, 6) : []; }
function renderHistory() {
  const items = history(); recentList.replaceChildren(); clearButton.hidden = !items.length;
  if (!items.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Your recent searches will appear here.'; recentList.append(p); return; }
  const grid = document.createElement('div'); grid.className = 'recent-items';
  for (const entry of items) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'recent-item';
    const name = document.createElement('strong'); name.textContent = entry.item;
    const detail = document.createElement('span'); detail.textContent = 'Nearby';
    button.append(name, detail); button.addEventListener('click', () => { form.elements.namedItem('item').value = entry.item; form.requestSubmit(); }); grid.append(button);
  }
  recentList.append(grid);
}
clearButton.addEventListener('click', () => { removeStorage(HISTORY_KEY); renderHistory(); });
function showStatus(message, isError = false) { status.textContent = message; status.className = `status${isError ? ' error' : ''}`; status.hidden = !message; }
/* sweet-spot-v2-display-price */
function displayPrice(data) {
  if (!data || typeof data.price !== 'number' || !Number.isFinite(data.price)) {
    return 'No direct price found';
  }
  const min = typeof data.minPrice === 'number' && Number.isFinite(data.minPrice) ? data.minPrice : data.price;
  const max = typeof data.maxPrice === 'number' && Number.isFinite(data.maxPrice) ? data.maxPrice : data.price;
  const count = Array.isArray(data.items) && data.items.length
    ? data.items.length
    : (typeof data.optionCount === 'number' ? data.optionCount : 1);
  if (count > 1 && max > min) {
    return `$${min.toFixed(2)} – $${max.toFixed(2)} · ${count} options`;
  }
  if (count > 1) {
    return `$${min.toFixed(2)} · ${count} options`;
  }
  return `$${data.price.toFixed(2)} · ${data.productName || 'Item'}`;
}
function renderSummary(found, missing, errors, total, skipped = 0) {
  resultBox.replaceChildren();
  const card = document.createElement('article'); card.className = 'result-card';
  const heading = document.createElement('h3'); heading.textContent = 'Your search, at a glance';
  const summary = document.createElement('p'); summary.className = 'result-notes'; summary.textContent = `${found} ${found === 1 ? 'price' : 'prices'} found · ${missing} unavailable · ${errors} ${errors === 1 ? 'lookup' : 'lookups'} failed${skipped ? ` · ${skipped} not checked` : ''}, out of ${total} nearby ${total === 1 ? 'shop' : 'shops'}. Online prices may be inaccurate or change; check the retailer. Local stock is not verified.`;
  card.append(heading, summary); resultBox.append(card); resultBox.hidden = false;
}
async function lookup(entry, groups, zip) {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(`${API_BASE}/api/find-prices`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({item:entry.item, zip, stores: groups.map(group => ({name:group.shop.name, website:group.shop.website || null}))}), signal:controller.signal });
    let data; try { data = await response.json(); } catch { throw new Error('The price service returned an unexpected response.'); }
    if (!response.ok) throw Object.assign(new Error(data.error || 'Price lookup failed.'), { status: response.status, retryAfterSeconds: data.retryAfterSeconds });
    return data;
  } finally { clearTimeout(timer); }
}
async function lookupWithRetry(entry, batch, zip) {
  let rateRetries = 0, temporaryRetries = 0;
  while (true) {
    try { return await lookup(entry, batch, zip); }
    catch (error) {
      const seconds = Number(error.retryAfterSeconds);
      if (error.status === 429 && Number.isFinite(seconds) && seconds >= 1 && seconds <= 120 && rateRetries++ < 5) {
        showStatus(`Taking a short break to stay within the search limit. Retrying in ${Math.ceil(seconds)} seconds…`);
        await new Promise(resolve => setTimeout(resolve, Math.ceil(seconds) * 1000));
      } else if (error.status === 502 && temporaryRetries++ < 1) {
        showStatus('The price service had a temporary problem. Retrying in 20 seconds…');
        await new Promise(resolve => setTimeout(resolve, 20000));
      } else throw error;
    }
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault(); if (submit.disabled || !form.reportValidity()) return;
  const entry = { item: form.elements.namedItem('item').value.trim() };
  if (!entry.item) { showStatus('Please enter a treat to search for.', true); return; }
  if (!API_BASE && location.hostname.endsWith('github.io')) { showStatus('The hosted price service is not configured yet. Add its URL to public/config.js.', true); return; }
  if (typeof window.findNearbyShops !== 'function') { showStatus('The nearby shop search did not load. Refresh the page and try again.', true); return; }
  submit.disabled = true; if (locateButton) locateButton.disabled = true; submit.firstElementChild.textContent = 'Finding nearby prices…'; resultBox.hidden = true;
  const zip = (document.querySelector('#zip')?.value || '').trim();
  showStatus('Finding nearby shops…');
  try {
    const shops = await window.findNearbyShops({ zip });
    if (!shops.length) { showStatus('No nearby shops were found. Try another location or check back later.'); return; }
    // Reuse an online seller result for branches with exactly the same name.
    const groups = new Map();
    shops.forEach((shop, index) => {
      const key = shop.name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!groups.has(key)) groups.set(key, { shop, indexes: [] });
      groups.get(key).indexes.push(index);
    });
    // Check chains that commonly publish product pages first.
    const chains = /\b(walmart|target|cvs|walgreens|stop\s*(?:and|&)\s*shop|shoprite|whole foods|costco|wegmans|kroger|aldi|publix)\b/i;
    const searches = [...groups.values()].sort((a, b) => Number(chains.test(b.shop.name)) - Number(chains.test(a.shop.name)));
    let done = 0, found = 0, missing = 0, errors = 0, stoppedForLimit = false;
    showStatus(`Looking for “${entry.item}” at ${shops.length} nearby shops.`);
    for (let next = 0; next < searches.length; next += BATCH_SIZE) {
      const batch = searches.slice(next, next + BATCH_SIZE);
      try {
        const response = await lookupWithRetry(entry, batch, zip);
        if (!Array.isArray(response.results) || response.results.length !== batch.length) throw new Error('The price service returned an unexpected response.');
        batch.forEach((group, i) => {
          const data = response.results[i] || {};
          const hasPrice = typeof data.price === 'number' && Number.isFinite(data.price) && data.price > 0 && typeof data.sourceUrl === 'string';
          if (hasPrice) found += group.indexes.length; else missing += group.indexes.length;
          for (const index of group.indexes) window.updateNearbyPrice(index, { text: displayPrice(data), sourceUrl: hasPrice ? data.sourceUrl : null, hasPrice, price: data.price, minPrice: data.minPrice, maxPrice: data.maxPrice, optionCount: data.optionCount, items: Array.isArray(data.items) ? data.items : [], imageUrl: data.imageUrl, availability: data.availability, item: entry.item });
        });
      } catch (error) {
        for (const group of batch) {
          errors += group.indexes.length;
          for (const index of group.indexes) window.updateNearbyPrice(index, { text: error.name === 'AbortError' ? 'Price search timed out.' : (error.message || 'Price lookup failed.'), item: entry.item });
        }
        if (error.status === 429) stoppedForLimit = true;
      }
      done += batch.reduce((count, group) => count + group.indexes.length, 0);
      showStatus(`Checked ${done} of ${shops.length} shops. Prices and stock can vary by location.`);
      renderSummary(found, missing, errors, shops.length);
      if (stoppedForLimit) {
        for (const group of searches.slice(next + BATCH_SIZE)) for (const index of group.indexes) window.updateNearbyPrice(index, { text: 'Not checked because the price service reached a limit.', item: entry.item });
        renderSummary(found, missing, errors, shops.length, shops.length - done);
        break;
      }
    }
    if (stoppedForLimit) showStatus('Price searches stopped because the service reached a rate limit or quota. Wait and try again.', true);
    else if (errors) showStatus(`Search completed, but ${errors} shop ${errors === 1 ? 'lookup' : 'lookups'} failed. Try again later.`, true);
    else showStatus(`Finished checking ${shops.length} nearby ${shops.length === 1 ? 'shop' : 'shops'}. Check each retailer for the latest details.`);
    const key = entry.item.toLowerCase();
    writeStorage(HISTORY_KEY, [entry, ...history().filter(x => x.item.toLowerCase() !== key)].slice(0, 6)); renderHistory();
  } catch (error) { showStatus(error.message || 'Could not find nearby shops. Please try again.', true); }
  finally { submit.disabled = false; if (locateButton) locateButton.disabled = false; submit.firstElementChild.textContent = 'Find nearby prices'; }
});
renderHistory();


/* sweet-spot-online-section */
(() => {
  const ONLINE_STORES = [
    { name: 'Amazon Fresh', website: 'https://www.amazon.com/alm/storefront?almBrandId=QW1hem9uIEZyZXNo' },
    { name: 'Amazon', website: 'https://www.amazon.com' },
    { name: 'eBay', website: 'https://www.ebay.com' },
    { name: 'Uber Eats', website: 'https://www.ubereats.com' }
  ];

  function ensureOnlineSection() {
    const list = document.getElementById('nearby-list');
    if (!list) return null;
    let section = document.getElementById('ss-online-section');
    if (!section) {
      section = document.createElement('section');
      section.id = 'ss-online-section';
      section.className = 'ss-online-section';
      section.style.marginTop = '1.5rem';
      const heading = document.createElement('h3');
      heading.textContent = 'Online';
      heading.style.marginBottom = '0.75rem';
      const grid = document.createElement('div');
      grid.id = 'ss-online-list';
      grid.className = list.className;
      section.append(heading, grid);
      list.insertAdjacentElement('afterend', section);
    }
    return section.querySelector('#ss-online-list');
  }

  function formatRange(data) {
    if (!data || typeof data.price !== 'number' || !Number.isFinite(data.price)) return 'No direct price found';
    const min = Number.isFinite(data.minPrice) ? data.minPrice : data.price;
    const max = Number.isFinite(data.maxPrice) ? data.maxPrice : data.price;
    const items = Array.isArray(data.items) ? data.items : [];
    const count = items.length || (typeof data.optionCount === 'number' ? data.optionCount : 1);
    if (count > 1 && max > min) return `$${min.toFixed(2)} – $${max.toFixed(2)} · ${count} options`;
    if (count > 1) return `$${min.toFixed(2)} · ${count} options`;
    return `$${data.price.toFixed(2)} · ${data.productName || 'Item'}`;
  }

  function renderOnlineCards(results, item) {
    const container = ensureOnlineSection();
    if (!container) return;
    container.replaceChildren();
    results.forEach((data, idx) => {
      const store = ONLINE_STORES[idx];
      const card = document.createElement('article');
      card.className = 'nearby-card';
      const title = document.createElement('h4');
      title.textContent = store.name;
      const meta = document.createElement('p');
      meta.textContent = 'Online retailer';
      const priceEl = document.createElement('p');
      priceEl.className = 'nearby-price';
      const summary = document.createElement('span');
      summary.className = 'ss-price-summary';
      summary.textContent = data ? formatRange(data) : 'Checking online prices…';
      priceEl.append(summary);

      const hasPrice = Boolean(data && typeof data.price === 'number' && Number.isFinite(data.price) && data.price > 0 && typeof data.sourceUrl === 'string');
      const items = Array.isArray(data?.items) ? data.items : [];
      if (hasPrice && items.length <= 1) {
        const link = document.createElement('a');
        link.href = data.sourceUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = ' View price source ↗';
        priceEl.append(link);
      }
      if (hasPrice && items.length > 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = `View all ${items.length} options`;
        btn.style.marginTop = '0.4rem';
        btn.style.display = 'inline-block';
        const panel = document.createElement('div');
        panel.className = 'ss-options-panel';
        panel.hidden = true;
        const ul = document.createElement('ul');
        ul.className = 'ss-options-list';
        items.forEach(opt => {
          const li = document.createElement('li');
          li.className = 'ss-option-row';
          const name = document.createElement('span');
          name.textContent = `${opt.productName || item} — $${Number(opt.price).toFixed(2)} `;
          li.append(name);
          if (typeof opt.sourceUrl === 'string' && opt.sourceUrl.startsWith('https://')) {
            const a = document.createElement('a');
            a.href = opt.sourceUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = 'View ↗';
            li.append(a);
          }
          ul.append(li);
        });
        panel.append(ul);
        btn.addEventListener('click', () => { panel.hidden = !panel.hidden; });
        priceEl.append(document.createElement('br'), btn, panel);
      }
      card.append(title, meta, priceEl);
      container.append(card);
    });
  }

  function runOnlineLookup(formEl) {
    const itemInput = formEl.querySelector('input[type="search"], input[name*="item" i], input[name*="treat" i], input[name*="query" i], input[type="text"]');
    const zipInput = formEl.querySelector('input[name*="zip" i], input[id*="zip" i]');
    const item = (itemInput?.value || '').trim();
    const zip = (zipInput?.value || '').trim().slice(0, 5);
    if (!item) return;
    const base = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
    renderOnlineCards(ONLINE_STORES.map(() => null), item);
    fetch(`${base}/api/find-prices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item, zip, stores: ONLINE_STORES })
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(payload => {
        const results = Array.isArray(payload?.results) ? payload.results : ONLINE_STORES.map(() => ({}));
        renderOnlineCards(results, item);
      })
      .catch(() => {
        renderOnlineCards(ONLINE_STORES.map(() => ({})), item);
      });
  }

  document.addEventListener('submit', event => {
    const target = event.target;
    if (target instanceof HTMLFormElement && target.closest('main, body')) {
      setTimeout(() => runOnlineLookup(target), 0);
    }
  });
})();
