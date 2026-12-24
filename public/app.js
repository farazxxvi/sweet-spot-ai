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
    { name: 'Amazon', website: 'https://www.amazon.com' },
    { name: 'eBay', website: 'https://www.ebay.com' },
    { name: 'Uber Eats', website: 'https://www.ubereats.com' }
  ];

  function safeHttpsUrl(value) {
    if (typeof value !== 'string') return null;
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function makeExternalLink(label, href, className) {
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = label;
    if (className) link.className = className;
    return link;
  }

  function ensureOnlineSection() {
    const list = document.getElementById('nearby-list');
    if (!list) return null;
    let section = document.getElementById('ss-online-section');
    if (!section) {
      section = document.createElement('section');
      section.id = 'ss-online-section';
      section.className = 'ss-online-section';
      const heading = document.createElement('div');
      heading.className = 'results-heading ss-online-heading';
      const kicker = document.createElement('span');
      kicker.className = 'section-kicker';
      kicker.textContent = 'ONLINE RETAILERS';
      const title = document.createElement('h3');
      title.textContent = 'Online';
      heading.append(kicker, title);
      const grid = document.createElement('div');
      grid.id = 'ss-online-list';
      grid.className = list.className;
      section.append(heading, grid);
      list.append(section);
    }
    if (typeof window.reorderNearbyShops === 'function') window.reorderNearbyShops();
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
      title.className = 'ss-card-title-row';
      const logoWrap = document.createElement('span');
      logoWrap.className = 'ss-chain-logo-wrap';
      const logoFb = document.createElement('span');
      logoFb.className = 'ss-chain-logo-fallback';
      logoFb.textContent = store.name.charAt(0).toUpperCase();
      logoFb.setAttribute('aria-hidden', 'true');
      logoWrap.append(logoFb);
      try {
        const host = new URL(store.website).hostname.replace(/^www\./, '');
        const img = document.createElement('img');
        img.className = 'ss-chain-logo';
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        let tried = false;
        img.addEventListener('error', () => {
          if (!tried) { tried = true; img.src = `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`; }
          else img.remove();
        });
        img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
        logoWrap.append(img);
      } catch {}
      title.append(logoWrap, document.createTextNode(store.name));
      const meta = document.createElement('p');
      meta.textContent = 'Online retailer';

      const priceEl = document.createElement('p');
      priceEl.className = 'nearby-price';
      const summary = document.createElement('span');
      summary.className = 'ss-price-summary';
      summary.textContent = data ? formatRange(data) : 'Checking online prices…';
      priceEl.append(summary);

      const items = Array.isArray(data?.items) ? data.items : [];
      const hasPrice = Boolean(data && typeof data.price === 'number' && Number.isFinite(data.price) && data.price > 0);
      const sourceUrl = safeHttpsUrl(data?.sourceUrl);
      if (hasPrice && sourceUrl && items.length <= 1) {
        priceEl.append(document.createTextNode(' '), makeExternalLink('View price source ↗', sourceUrl));
      }

      if (hasPrice) {
        const imageUrl = safeHttpsUrl(data?.imageUrl || items[0]?.imageUrl);
        if (imageUrl) {
          const image = document.createElement('img');
          image.src = imageUrl;
          image.alt = '';
          image.loading = 'lazy';
          image.referrerPolicy = 'no-referrer';
          image.className = 'product-thumbnail';
          image.addEventListener('error', () => image.remove());
          priceEl.append(image);
        }
        const stock = document.createElement('span');
        stock.className = 'online-availability';
        const online = data?.availability?.online;
        stock.textContent = online === 'in_stock'
          ? 'Online: in stock'
          : online === 'out_of_stock'
            ? 'Online: out of stock'
            : 'Online availability unknown';
        priceEl.append(stock);

        if (items.length > 1) {
          const panelId = `ss-online-options-${idx}-${Math.random().toString(36).slice(2, 7)}`;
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

          const ul = document.createElement('ul');
          ul.className = 'ss-options-list';
          for (const option of items) {
            const row = document.createElement('li');
            row.className = 'ss-option-row';
            const thumbUrl = safeHttpsUrl(option?.imageUrl);
            if (thumbUrl) {
              const thumb = document.createElement('img');
              thumb.src = thumbUrl;
              thumb.alt = option.productName || item || 'Product';
              thumb.loading = 'lazy';
              thumb.referrerPolicy = 'no-referrer';
              thumb.className = 'ss-option-thumb';
              thumb.addEventListener('error', () => thumb.remove());
              row.append(thumb);
            }
            const optMeta = document.createElement('div');
            optMeta.className = 'ss-option-meta';
            const name = document.createElement('span');
            name.className = 'ss-option-name';
            name.textContent = option.productName || item || 'Item';
            optMeta.append(name);
            const optStock = option?.availability?.online;
            if (optStock === 'in_stock' || optStock === 'out_of_stock') {
              const badge = document.createElement('span');
              badge.className = 'ss-option-stock';
              badge.textContent = optStock === 'in_stock' ? 'In stock online' : 'Out of stock online';
              optMeta.append(badge);
            }
            row.append(optMeta);

            const right = document.createElement('div');
            right.className = 'ss-option-right';
            const optPrice = document.createElement('span');
            optPrice.className = 'ss-option-price';
            optPrice.textContent = Number.isFinite(Number(option?.price)) ? `$${Number(option.price).toFixed(2)}` : '';
            right.append(optPrice);
            const optUrl = safeHttpsUrl(option?.sourceUrl);
            if (optUrl) right.append(makeExternalLink('View ↗', optUrl, 'ss-option-link'));
            row.append(right);
            ul.append(row);
          }
          panel.append(ul);
          toggle.addEventListener('click', () => {
            const expanded = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', String(!expanded));
            toggle.textContent = expanded ? `View all ${items.length} options` : `Hide ${items.length} options`;
            panel.hidden = expanded;
          });
          priceEl.append(toggle, panel);
        }
      }

      const actions = document.createElement('div');
      actions.className = 'nearby-actions';
      const siteUrl = safeHttpsUrl(store.website);
      if (siteUrl) actions.append(makeExternalLink('Website ↗', siteUrl));

      card.append(title, meta, priceEl, actions);
      container.append(card);
    });
    if (typeof window.reorderNearbyShops === 'function') window.reorderNearbyShops();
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

/* sweet-spot-credits-footer */
(() => {
  let lastCreditsFetch = 0;

  function ensureFooter() {
    let footer = document.getElementById('ss-credits-footer');
    if (footer) return footer;
    footer = document.createElement('footer');
    footer.id = 'ss-credits-footer';
    footer.className = 'ss-credits-footer';
    footer.setAttribute('aria-label', 'API credit status');
    const main = document.querySelector('main');
    if (main && main.parentNode) {
      main.insertAdjacentElement('afterend', footer);
    } else {
      document.body.append(footer);
    }
    return footer;
  }

  function formatChipText(item) {
    if (item.status === 'unconfigured') return `${item.label}: off`;
    if (item.status === 'cooldown') {
      const rem = item.remaining != null ? (item.unit === 'usd' ? `$${Number(item.remaining).toFixed(2)}` : `${Number(item.remaining).toLocaleString()} left`) : 'paused';
      return `${item.label}: ${rem} · ${item.cooldownMinutes}m cooldown`;
    }
    if (item.source === 'live' && item.remaining != null) {
      if (item.unit === 'usd') return `${item.label}: $${Number(item.remaining).toFixed(2)} bal`;
      const lim = item.limit != null ? `/${Number(item.limit).toLocaleString()}` : '';
      return `${item.label}: ${Number(item.remaining).toLocaleString()}${lim} left`;
    }
    return `${item.label}: ${Number(item.used || 0).toLocaleString()} used (session)`;
  }

  function renderCredits(payload) {
    const footer = ensureFooter();
    footer.replaceChildren();
    const label = document.createElement('span');
    label.className = 'ss-credits-label';
    label.textContent = 'API credits';
    footer.append(label);
    const list = Array.isArray(payload?.providers) ? payload.providers : [];
    for (const item of list) {
      const chip = document.createElement('span');
      chip.className = `ss-credit-chip ss-credit-${item.status || 'ok'}`;
      chip.title = item.source === 'live' ? 'Live balance from provider API (cached 5 min)' : item.source === 'session' ? 'In-memory count since last server restart' : 'No API key configured';
      chip.textContent = formatChipText(item);
      footer.append(chip);
    }
  }

  function refreshCredits(force = false) {
    const nowMs = Date.now();
    if (!force && nowMs - lastCreditsFetch < 30000) return;
    lastCreditsFetch = nowMs;
    const base = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
    fetch(`${base}/api/credits`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(renderCredits)
      .catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => refreshCredits(true));
  } else {
    refreshCredits(true);
  }
  document.addEventListener('submit', () => {
    setTimeout(() => refreshCredits(false), 3500);
  });
})();

/* SS_ONLINE_MERGE_GUARD */
(function () {
  function normPrice(p) {
    var n = typeof p === 'number' ? p : parseFloat(String(p || '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  window.__ssDropUnitOutliers = function (items) {
    if (!Array.isArray(items) || items.length < 2) return items || [];
    var hasReal = items.some(function (it) {
      var p = normPrice(it && it.price);
      return p !== null && p >= 0.75;
    });
    if (!hasReal) return items;
    return items.filter(function (it) {
      var p = normPrice(it && it.price);
      return p === null || p >= 0.75;
    });
  };
  var mo = new MutationObserver(function () {
    document.querySelectorAll('.ss-option-name').forEach(function (el) {
      if (!el.getAttribute('title')) el.setAttribute('title', 'Click for Open Food Facts nutrition & details');
    });
  });
  if (document.body) mo.observe(document.body, { childList: true, subtree: true });
})();

/* SS_ONLINE_OUTLIER_DOM_V17 */
(function () {
  function parseAmt(txt) {
    var m = String(txt || '').match(/\$\s*(\d+(?:\.\d{1,2})?)/);
    return m ? parseFloat(m[1]) : null;
  }
  function fmt(n) { return '$' + n.toFixed(2); }
  function scrubOnlineCards() {
    var cards = document.querySelectorAll('#ss-online-section .nearby-card, #ss-online-list .nearby-card');
    cards.forEach(function (card) {
      var rows = Array.prototype.slice.call(card.querySelectorAll('li.ss-option-row'));
      if (rows.length < 2) return;
      var parsed = rows.map(function (r) {
        var pe = r.querySelector('.ss-option-price');
        return { row: r, amt: pe ? parseAmt(pe.textContent) : null };
      });
      var real = parsed.filter(function (x) { return x.amt !== null && x.amt >= 0.75; });
      if (!real.length) return;
      var hid = 0;
      parsed.forEach(function (x) {
        if (x.amt !== null && x.amt < 0.75) {
          if (x.row.style.display !== 'none') x.row.style.display = 'none';
          hid++;
        }
      });
      if (hid > 0) {
        var vals = real.map(function (x) { return x.amt; });
        var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
        var sum = card.querySelector('.ss-price-summary');
        if (sum) {
          var next = hi > lo + 0.005
            ? (fmt(lo) + ' \u2013 ' + fmt(hi) + ' \u00b7 ' + real.length + ' options')
            : (fmt(lo) + ' \u00b7 ' + real.length + ' options');
          if (sum.textContent !== next) sum.textContent = next;
        }
      }
    });
  }
  var t = null;
  function debounced() { clearTimeout(t); t = setTimeout(scrubOnlineCards, 180); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debounced);
  else debounced();
  if (document.body) new MutationObserver(debounced).observe(document.body, { childList: true, subtree: true });
})();

/* SS_PRICE_RELEVANCE_GUARD_V20 */
(function () {
  var NOISE_RE = /(?:\/blog\/|\/recipes?\/|\/news\/|\/article|\/review|\/wiki|allrecipes\.com|foodnetwork\.com|delish\.com|epicurious\.com|seriouseats\.com|reddit\.com|youtube\.com|pinterest\.com|tiktok\.com)/i;
  function filterNoise() {
    document.querySelectorAll('li.ss-option-row').forEach(function (row) {
      var a = row.querySelector('a[href]');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (NOISE_RE.test(href) && row.style.display !== 'none') {
        row.style.display = 'none';
      }
    });
  }
  var t = null;
  function debounced() { clearTimeout(t); t = setTimeout(filterNoise, 220); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debounced);
  else debounced();
  if (document.body) new MutationObserver(debounced).observe(document.body, { childList: true, subtree: true });
})();
