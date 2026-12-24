(() => {
  const form = document.querySelector('#nutrition-form');
  const query = document.querySelector('#nutrition-query');
  const submit = document.querySelector('#nutrition-submit');
  const status = document.querySelector('#nutrition-status');
  const results = document.querySelector('#nutrition-results');
  const apiBase = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
  function addText(parent, tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; el.textContent = text; parent.append(el); return el; }
  function addCard(parent, food, label) {
    const card = document.createElement('article'); card.className = 'nutrition-card';
    addText(card, 'p', 'nutrition-label', label);
    addText(card, 'h3', '', food.name);
    if (food.brand) addText(card, 'p', 'nutrition-brand', food.brand);
    addText(card, 'p', 'nutrition-value', `${Number(food.caloriesPer100g).toLocaleString(undefined,{maximumFractionDigits:1})} calories`);
    addText(card, 'p', 'nutrition-measure', 'per 100 g');
    try { const url = new URL(food.sourceUrl); const label = url.hostname === 'fdc.nal.usda.gov' ? 'View USDA source' : url.hostname === 'world.openfoodfacts.org' ? 'View Open Food Facts source' : ''; if (url.protocol === 'https:' && label) { const a=addText(card,'a','nutrition-source',label); a.href=url.href; a.target='_blank'; a.rel='noopener noreferrer'; } } catch {}
    parent.append(card);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    status.hidden = false;
    const item = query.value.trim(); if (!item) { status.textContent='Enter a treat to look up.'; return; }
    results.replaceChildren(); submit.disabled = true; status.textContent = 'Looking up nutrition data…';
    try {
      if (!apiBase && location.hostname.endsWith('github.io')) throw new Error('The hosted service is not connected yet.');
      const response = await fetch(`${apiBase}/api/nutrition`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({item})});
      let data; try { data = await response.json(); } catch { throw new Error('The nutrition service returned an unexpected response.'); }
      if (!response.ok) throw new Error(data.error || data.warnings?.[0] || 'Nutrition data is unavailable.');
      if (!data.match) { status.textContent = data.warnings?.[0] || 'No matching food was found.'; return; }
      status.textContent = 'Possible match found. Check the product name and label.';
      const grid = document.createElement('div'); grid.className='nutrition-grid';
      addCard(grid,data.match,'POSSIBLE MATCH');
      for (const food of data.alternatives || []) addCard(grid,food,'LOWER-CALORIE OPTION');
      results.append(grid);
      for (const warning of data.warnings || []) addText(results,'p','nutrition-warning',warning);
    } catch (error) { status.textContent = error.message || 'Nutrition data is temporarily unavailable.'; }
    finally { submit.disabled = false; }
  });
})();
/* sweet-spot-nutrition-off-card */
(() => {
  'use strict';
  const CACHE_KEY = 'ss_off_cache_v2';
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const FIELDS = 'code,product_name,brands,quantity,serving_size,selected_images,image_front_url,ingredients_analysis_tags,allergens_tags,traces_tags,nutriscore_grade,nova_group,ecoscore_grade,nutriments';
  const readCache = () => { try { const v = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const writeCache = m => { try { const ks = Object.keys(m); if (ks.length > 60) ks.sort((a,b)=>(m[a]?.at||0)-(m[b]?.at||0)).slice(0,ks.length-60).forEach(k=>delete m[k]); localStorage.setItem(CACHE_KEY, JSON.stringify(m)); } catch {} };
  const cleanTag = t => String(t || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim();
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const pickImg = disp => (disp && (disp.en || Object.values(disp)[0])) || null;
  const fmt = (v, u = 'g') => { const n = Number(v); if (!Number.isFinite(n)) return '—'; return u === 'kcal' ? `${Math.round(n)} kcal` : `${Number(n.toFixed(n < 10 ? 1 : 0))}${u}`; };

  function ensureCard() {
    let card = document.getElementById('ss-off-nutrition-card');
    if (card) return card;
    const panel = document.querySelector('#nutrition .nutrition-panel');
    if (!panel) return null;
    card = el('div', 'ss-off-inline-card');
    card.id = 'ss-off-nutrition-card';
    card.hidden = true;
    card.setAttribute('aria-live', 'polite');
    panel.append(card);
    return card;
  }

  async function lookupOff(query) {
    const q = String(query || '').trim();
    if (!q) return null;
    const key = `|${q.toLowerCase()}`;
    const cache = readCache(), hit = cache[key];
    if (hit && Date.now() - hit.at < TTL_MS) return hit.product;
    const r = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=1&fields=${FIELDS}`, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
    if (!r.ok) return null;
    const d = await r.json();
    const product = Array.isArray(d?.products) ? (d.products[0] || null) : null;
    if (product) { cache[key] = { at: Date.now(), product }; writeCache(cache); }
    return product;
  }

  function renderInline(card, query, product) {
    card.replaceChildren();
    card.hidden = false;
    card.append(el('span', 'section-kicker', 'OPEN FOOD FACTS'));
    if (!product) {
      card.append(el('p', 'discovery-muted', `No Open Food Facts details found for “${query}”.`));
      return;
    }

    const top = el('div', 'ss-off-top');
    const imgUrl = pickImg(product?.selected_images?.front?.display) || product?.image_front_url;
    if (typeof imgUrl === 'string' && imgUrl.startsWith('https://')) {
      const img = el('img', 'ss-off-img');
      img.src = imgUrl; img.alt = product.product_name || query; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove(), { once: true });
      top.append(img);
    }

    const info = el('div', 'ss-off-info');
    info.append(el('h4', 'ss-off-inline-title', product.product_name || query));
    const meta = [product.brands, product.quantity && `Size: ${product.quantity}`, product.serving_size && `Serving: ${product.serving_size}`].filter(Boolean);
    if (meta.length) info.append(el('p', 'discovery-muted', meta.join(' · ')));

    if (product.code) {
      const brow = el('div', 'ss-off-barcode-row');
      brow.append(el('code', 'ss-off-code', product.code));
      const cp = el('button', 'ss-options-toggle ss-off-copy', 'Copy');
      cp.type = 'button';
      cp.addEventListener('click', () => navigator.clipboard?.writeText(String(product.code)).then(() => {
        cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = 'Copy'; }, 1500);
      }).catch(() => {}));
      brow.append(cp);
      info.append(brow);
    }

    const tags = el('div', 'ss-off-tags');
    const a = Array.isArray(product.ingredients_analysis_tags) ? product.ingredients_analysis_tags : [];
    if (a.includes('en:vegan')) tags.append(el('span', 'ss-off-tag ss-tag-good', 'Vegan'));
    else if (a.includes('en:non-vegan')) tags.append(el('span', 'ss-off-tag ss-tag-bad', 'Not vegan'));
    else if (a.includes('en:maybe-vegan')) tags.append(el('span', 'ss-off-tag ss-tag-warn', 'Maybe vegan'));
    if (a.includes('en:vegetarian')) tags.append(el('span', 'ss-off-tag ss-tag-good', 'Vegetarian'));
    else if (a.includes('en:non-vegetarian')) tags.append(el('span', 'ss-off-tag ss-tag-bad', 'Not vegetarian'));
    if (a.includes('en:palm-oil-free')) tags.append(el('span', 'ss-off-tag ss-tag-good', 'Palm-oil-free'));
    else if (a.includes('en:palm-oil')) tags.append(el('span', 'ss-off-tag ss-tag-warn', 'Contains palm oil'));
    if (product.nutriscore_grade && /^[a-e]$/i.test(product.nutriscore_grade)) tags.append(el('span', 'ss-off-tag ss-tag-info', `Nutri-Score ${product.nutriscore_grade.toUpperCase()}`));
    if (product.nova_group) tags.append(el('span', 'ss-off-tag ss-tag-muted', `NOVA ${product.nova_group}`));
    if (product.ecoscore_grade && /^[a-e]$/i.test(product.ecoscore_grade)) tags.append(el('span', 'ss-off-tag ss-tag-good', `Eco-Score ${product.ecoscore_grade.toUpperCase()}`));
    if (tags.children.length) info.append(tags);
    top.append(info);
    card.append(top);

    const allergens = [...new Set((Array.isArray(product.allergens_tags) ? product.allergens_tags : []).map(cleanTag).filter(Boolean))];
    const traces = [...new Set((Array.isArray(product.traces_tags) ? product.traces_tags : []).map(cleanTag).filter(Boolean))];
    if (allergens.length) card.append(el('p', 'ss-off-line', `Allergens: ${allergens.join(', ')}`));
    if (traces.length) card.append(el('p', 'ss-off-line', `May contain traces: ${traces.join(', ')}`));

    const n = product.nutriments || {};
    const snap = [
      ['Calories', n['energy-kcal_serving'] ?? n['energy-kcal_100g'], 'kcal'],
      ['Sugars', n.sugars_serving ?? n.sugars_100g, 'g'],
      ['Fat', n.fat_serving ?? n.fat_100g, 'g'],
      ['Carbs', n.carbohydrates_serving ?? n.carbohydrates_100g, 'g'],
      ['Protein', n.proteins_serving ?? n.proteins_100g, 'g'],
      ['Salt', n.salt_serving ?? n.salt_100g, 'g']
    ].filter(([, v]) => Number.isFinite(Number(v)));
    if (snap.length) {
      const grid = el('div', 'ss-off-snap-grid');
      snap.forEach(([label, val, unit]) => {
        const cell = el('div', 'ss-off-snap-item');
        cell.append(el('span', 'ss-off-snap-label', label), el('strong', 'ss-off-snap-val', fmt(val, unit)));
        grid.append(cell);
      });
      card.append(grid);
    }

    const actions = el('div', 'ss-off-actions');
    const fullBtn = el('button', 'ss-options-toggle', 'View full details & label photos');
    fullBtn.type = 'button';
    fullBtn.addEventListener('click', () => {
      if (typeof window.openProductInfo === 'function') {
        window.openProductInfo(product.product_name || query, product.code || '');
      } else if (product.code) {
        window.open(`https://world.openfoodfacts.org/product/${encodeURIComponent(product.code)}`, '_blank', 'noopener,noreferrer');
      }
    });
    actions.append(fullBtn);
    if (product.code) {
      const link = el('a', 'text-button', 'Open Food Facts ↗');
      link.href = `https://world.openfoodfacts.org/product/${encodeURIComponent(product.code)}`;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      actions.append(link);
    }
    card.append(actions);
  }

  let reqId = 0;
  async function loadIntoNutrition(query) {
    const q = String(query || '').trim();
    if (!q) return;
    const card = ensureCard();
    if (!card) return;
    const myId = ++reqId;
    card.hidden = false;
    card.replaceChildren(el('span', 'section-kicker', 'OPEN FOOD FACTS'), el('p', 'discovery-muted', `Loading details for “${q}”…`));
    try {
      const product = await lookupOff(q);
      if (myId !== reqId) return;
      renderInline(card, q, product);
    } catch {
      if (myId !== reqId) return;
      card.replaceChildren(el('span', 'section-kicker', 'OPEN FOOD FACTS'), el('p', 'discovery-muted', 'Could not load Open Food Facts details right now.'));
    }
  }

  function wire() {
    const nForm = document.getElementById('nutrition-form');
    const nInput = document.getElementById('nutrition-query');
    if (nForm && nInput) {
      nForm.addEventListener('submit', () => { setTimeout(() => loadIntoNutrition(nInput.value), 0); });
    }
    const sForm = document.getElementById('search-form');
    const sInput = document.getElementById('item');
    if (sForm && sInput) {
      sForm.addEventListener('submit', () => {
        const val = sInput.value.trim();
        if (!val) return;
        if (nInput) nInput.value = val;
        setTimeout(() => loadIntoNutrition(val), 250);
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
