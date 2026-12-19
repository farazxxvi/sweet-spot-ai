const form = document.querySelector('#search-form');
const status = document.querySelector('#status');
const resultBox = document.querySelector('#result');
const submit = document.querySelector('#submit');
const recentList = document.querySelector('#recent-list');
const clearButton = document.querySelector('#clear-recent');
const HISTORY_KEY = 'sweetspot.nearby-history.v2';
const API_BASE = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
const CONCURRENCY = 4;
const locateButton = document.querySelector('#show-nearby');
function readStorage(key, fallback) { try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value); } catch { return fallback; } }
function writeStorage(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function removeStorage(key) { try { localStorage.removeItem(key); } catch {} }
function history() { const items = readStorage(HISTORY_KEY, []); return Array.isArray(items) ? items.filter(x => x && ['item','size'].every(k => typeof x[k] === 'string')).slice(0, 6) : []; }
function renderHistory() {
  const items = history(); recentList.replaceChildren(); clearButton.hidden = !items.length;
  if (!items.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Your recent searches will appear here.'; recentList.append(p); return; }
  const grid = document.createElement('div'); grid.className = 'recent-items';
  for (const entry of items) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'recent-item';
    const name = document.createElement('strong'); name.textContent = entry.item;
    const detail = document.createElement('span'); detail.textContent = [entry.size, 'Nearby'].filter(Boolean).join(' · ');
    button.append(name, detail); button.addEventListener('click', () => { for (const key of ['item','size']) form.elements.namedItem(key).value = entry[key]; form.requestSubmit(); }); grid.append(button);
  }
  recentList.append(grid);
}
clearButton.addEventListener('click', () => { removeStorage(HISTORY_KEY); renderHistory(); });
function showStatus(message, isError = false) { status.textContent = message; status.className = `status${isError ? ' error' : ''}`; status.hidden = !message; }
function displayPrice(data) {
  if (typeof data.price !== 'number' || !Number.isFinite(data.price) || data.price < 0) return 'No current price confirmed.';
  let value;
  try { value = data.currency ? new Intl.NumberFormat(undefined, { style:'currency', currency:data.currency }).format(data.price) : `${data.price.toFixed(2)} (currency unspecified)`; }
  catch { value = `${data.price.toFixed(2)} ${data.currency || ''}`; }
  const name = typeof data.productName === 'string' && data.productName.trim() ? `${data.productName.trim()} — ` : '';
  return `Online listing: ${name}${value}${data.unitSize ? ` · ${data.unitSize}` : ''}. ${data.notes || 'Check the retailer for current details.'}${data.cached ? ' (Cached, up to 6 hours old.)' : ''}`;
}
function renderSummary(found, missing, errors, total, skipped = 0) {
  resultBox.replaceChildren();
  const card = document.createElement('article'); card.className = 'result-card';
  const heading = document.createElement('h3'); heading.textContent = 'Your search, at a glance';
  const summary = document.createElement('p'); summary.className = 'result-notes'; summary.textContent = `${found} ${found === 1 ? 'price' : 'prices'} found · ${missing} unavailable · ${errors} ${errors === 1 ? 'lookup' : 'lookups'} failed${skipped ? ` · ${skipped} not checked` : ''}, out of ${total} nearby ${total === 1 ? 'shop' : 'shops'}. Online prices and local availability may differ.`;
  card.append(heading, summary); resultBox.append(card); resultBox.hidden = false;
}
async function lookup(entry, shop) {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(`${API_BASE}/api/find-price`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({store:shop.name, item:[entry.item, entry.size].filter(Boolean).join(' '), zip:''}), signal:controller.signal });
    let data; try { data = await response.json(); } catch { throw new Error('The price service returned an unexpected response.'); }
    if (!response.ok) throw Object.assign(new Error(data.error || 'Price lookup failed.'), { status: response.status });
    return data;
  } finally { clearTimeout(timer); }
}
form.addEventListener('submit', async event => {
  event.preventDefault(); if (submit.disabled || !form.reportValidity()) return;
  const entry = Object.fromEntries(['item','size'].map(key => [key, form.elements.namedItem(key).value.trim()]));
  if (!entry.item) { showStatus('Please enter a treat to search for.', true); return; }
  if (!API_BASE && location.hostname.endsWith('github.io')) { showStatus('The hosted price service is not configured yet. Add its URL to public/config.js.', true); return; }
  if (typeof window.findNearbyShops !== 'function') { showStatus('The nearby shop search did not load. Refresh the page and try again.', true); return; }
  submit.disabled = true; if (locateButton) locateButton.disabled = true; submit.firstElementChild.textContent = 'Finding nearby prices…'; resultBox.hidden = true;
  showStatus('First, allow location access so we can find nearby shops.');
  try {
    const shops = await window.findNearbyShops();
    if (!shops.length) { showStatus('No nearby shops were found. Try another location or check back later.'); return; }
    // Reuse an online seller result for branches with exactly the same name.
    const groups = new Map();
    shops.forEach((shop, index) => {
      const key = shop.name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!groups.has(key)) groups.set(key, { shop, indexes: [] });
      groups.get(key).indexes.push(index);
    });
    const searches = [...groups.values()];
    let next = 0, done = 0, found = 0, missing = 0, errors = 0, stoppedForLimit = false;
    showStatus(`Looking for “${entry.item}” at ${shops.length} nearby shops. This may take a while.`);
    async function worker() {
      while (!stoppedForLimit && next < searches.length) {
        const group = searches[next++];
        try {
          const data = await lookup(entry, group.shop);
          const hasPrice = typeof data.price === 'number' && Number.isFinite(data.price) && data.price >= 0;
          if (hasPrice) found += group.indexes.length; else missing += group.indexes.length;
          for (const index of group.indexes) window.updateNearbyPrice(index, { text: displayPrice(data), sourceUrl: data.sourceUrl, searchSuggestions: data.searchSuggestions, hasPrice });
        } catch (error) {
          errors += group.indexes.length;
          for (const index of group.indexes) window.updateNearbyPrice(index, { text: error.name === 'AbortError' ? 'Price search timed out.' : (error.message || 'Price lookup failed.') });
          if (error.status === 429) stoppedForLimit = true;
        }
        done += group.indexes.length; showStatus(`Checked ${done} of ${shops.length} shops. Prices and stock can vary by location.`); renderSummary(found, missing, errors, shops.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(CONCURRENCY, searches.length)}, () => worker()));
    if (stoppedForLimit) {
      for (const group of searches.slice(next)) for (const index of group.indexes) window.updateNearbyPrice(index, { text: 'Not checked because the price service reached a limit.' });
      renderSummary(found, missing, errors, shops.length, shops.length - done);
      showStatus('Price searches stopped because the service reached a rate limit or quota. Wait and try again, or check your Serper credits and usage.', true);
    } else {
      showStatus(`Finished checking ${shops.length} nearby ${shops.length === 1 ? 'shop' : 'shops'}. Check each source for the latest details.`);
    }
    const key = JSON.stringify(['item','size'].map(k => entry[k].toLowerCase()));
    writeStorage(HISTORY_KEY, [entry, ...history().filter(x => JSON.stringify(['item','size'].map(k => x[k].toLowerCase())) !== key)].slice(0, 6)); renderHistory();
  } catch (error) { showStatus(error.message || 'Could not find nearby shops. Please try again.', true); }
  finally { submit.disabled = false; if (locateButton) locateButton.disabled = false; submit.firstElementChild.textContent = 'Find nearby prices'; }
});
renderHistory();
