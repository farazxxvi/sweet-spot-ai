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

/* SS_OFF_MODAL_START */
(function () {
  var CACHE_PREFIX = 'ss_off_v4_';
  var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var FIELDS = 'code,product_name,brands,quantity,serving_size,selected_images,image_front_url,image_ingredients_url,image_nutrition_url,ingredients_text,ingredients_analysis_tags,labels_tags,allergens_tags,traces_tags,additives_tags,categories_tags,countries_tags,packaging,packaging_tags,nutriscore_grade,nova_group,ecoscore_grade,nutriments';

  var BARCODES = {
    'oreo cookies': '0044000032029', 'oreo': '0044000032029',
    'golden oreo': '0044000032036', 'double stuf oreo': '0044000033439',
    'chips ahoy! original': '0044000032234', 'chips ahoy! chewy': '0044000032258',
    'biscoff cookies': '5410126006957', 'nutter butter': '0044000031121',
    'pepperidge farm milano': '0014100074076', 'kinder bueno': '009800000555',
    "reese’s peanut butter cups": '034000004409', "reese's peanut butter cups": '034000004409',
    'snickers': '7896423414783', "m&m’s milk chocolate": '040000000310',
    "m&m's milk chocolate": '040000000310', 'kit kat': '7891000248799',
    'twix': '5000159559409', 'skittles': '040000001607',
    'sour patch kids': '070462098358', 'haribo goldbears': '042238302410',
    'milk': '0041383090364', 'whole milk': '0041383090364',
    'pop-tarts frosted strawberry': '0038000222603', 'swedish fish': '0070462035964',
    'starburst': '0040000424314', 'toblerone': '7614500010013',
    'ferrero rocher': '0009800120147'
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function cleanTag(t) { return String(t || '').replace(/^[a-z]{2}:/i, '').replace(/[-_]+/g, ' ').trim(); }
  function normKey(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  function generalizeOffQuery(raw) {
    var s = String(raw || '');
    s = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    s = s.replace(/\s+(?:at|from|sold by|on)\s+(?:walmart|target|amazon(?:\s+fresh)?|ebay|uber\s*eats|instacart|doordash|stop\s*&\s*shop|shoprite|aldi|lidl|costco|cvs|walgreens|king\s*kullen|whole\s*foods|trader\s*joe'?s|7-?eleven|meat\s*farms).*$/i, '');
    s = s.replace(/\s*[\-|–—•|:]\s*(?:walmart|target|amazon(?:\s+fresh)?|ebay|uber\s*eats|instacart|doordash|stop\s*&\s*shop|shoprite|aldi|lidl|costco|cvs|walgreens|king\s*kullen|whole\s*foods|trader\s*joe'?s|7-?eleven|meat\s*farms).*$/i, '');
    s = s.replace(/\b(?:pack\s+of\s+\d+|\d+\s*[- ]?(?:pack|pk|ct|count|cans?|bottles?|bars?|boxes?|bags?|oz|fl\.?\s*oz|fluid\s+ounces?|ounces?|lb|lbs|pounds?|g|kg|ml|l|liters?|gal|gallon|qt|pt)\b)/gi, ' ');
    s = s.replace(/\b(?:family|party|mega|value|bonus|share|king|fun|snack|travel|club|bulk|economy|giant|jumbo|super)\s+size\b/gi, ' ');
    s = s.replace(/\b(?:value\s+pack|variety\s+pack|twin\s+pack|multi[- ]?pack|single\s+serve|half\s+gallon|resealable|limited\s+edition|new\s+look)\b/gi, ' ');
    s = s.replace(/[^\w\s'&!+-]/g, ' ').replace(/\s+/g, ' ').trim();
    return s;
  }

  function buildCandidates(raw) {
    var clean = generalizeOffQuery(raw);
    var out = [];
    function push(q) {
      var k = normKey(q);
      if (!k) return;
      if (!out.some(function (x) { return normKey(x) === k; })) out.push(q.trim());
    }
    if (clean) push(clean);
    var words = clean ? clean.split(/\s+/).filter(Boolean) : [];
    if (words.length > 4) push(words.slice(0, 4).join(' '));
    if (words.length > 3) push(words.slice(0, 3).join(' '));
    if (words.length > 2) push(words.slice(0, 2).join(' '));
    if (!out.length && String(raw || '').trim()) push(String(raw).trim());
    return out;
  }

  function cacheGet(key) {
    try {
      var obj = JSON.parse(localStorage.getItem(CACHE_PREFIX + key) || 'null');
      if (!obj || (Date.now() - obj.ts) > CACHE_TTL_MS) return null;
      return obj.data;
    } catch (e) { return null; }
  }
  function cacheSet(key, data) {
    try {
      if (data && data.product && data.product.product_name) {
        localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), data: data }));
      }
    } catch (e) {}
  }

  function pickImg(p, slot) {
    if (!p) return '';
    var sel = p.selected_images && p.selected_images[slot] && p.selected_images[slot].display;
    if (sel) {
      var u = sel.en || Object.values(sel)[0];
      if (u && u.indexOf('https://') === 0) return u;
    }
    var f = slot === 'front' ? (p.image_front_url || p.image_url) :
            slot === 'ingredients' ? p.image_ingredients_url : p.image_nutrition_url;
    return (f && f.indexOf('https://') === 0) ? f : '';
  }

  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 10000) : null;
    return fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (t) clearTimeout(t);
        if (r.status === 429) return { __err: 'rate_limited' };
        if (!r.ok) return { __err: 'http_' + r.status };
        return r.json();
      })
      .catch(function () { if (t) clearTimeout(t); return { __err: 'network' }; });
  }

  function pickBestHit(products) {
    if (!Array.isArray(products) || !products.length) return null;
    return products.find(function (p) { return p && p.product_name && pickImg(p, 'front'); }) ||
           products.find(function (p) { return p && p.product_name; }) || null;
  }

  window.generalizeOffQuery = generalizeOffQuery;
  window.ssPickOffImg = pickImg;

  window.ssFetchOff = function (name, barcode) {
    var raw = String(name || '').trim();
    var clean = generalizeOffQuery(raw);
    var bc = String(barcode || '').replace(/\D/g, '');
    if (!bc) bc = BARCODES[normKey(raw)] || BARCODES[normKey(clean)] || '';
    var ckey = bc ? ('bc:' + bc) : ('q:' + normKey(clean || raw));
    var cached = cacheGet(ckey);
    if (cached) return Promise.resolve(cached);

    var candidates = buildCandidates(raw);
    var chain = [];
    if (bc.length >= 8) {
      ['world', 'us'].forEach(function (host) {
        chain.push(function () {
          return fetchJson('https://' + host + '.openfoodfacts.org/api/v2/product/' + bc + '.json?fields=' + FIELDS, 9000)
            .then(function (j) {
              return (j && j.status === 1 && j.product)
                ? { p: j.product, q: raw || bc, gen: false }
                : { e: j && j.__err };
            });
        });
      });
    }
    candidates.forEach(function (cand) {
      var enc = encodeURIComponent(cand);
      var isGen = normKey(cand) !== normKey(raw);
      ['world', 'us'].forEach(function (host) {
        chain.push(function () {
          return fetchJson('https://' + host + '.openfoodfacts.org/cgi/search.pl?search_terms=' + enc + '&search_simple=1&action=process&json=1&page_size=3&fields=' + FIELDS, 12000)
            .then(function (j) {
              var hit = j && pickBestHit(j.products);
              return hit ? { p: hit, q: cand, gen: isGen } : { e: j && j.__err };
            });
        });
      });
    });

    var lastErr = null;
    function next(i) {
      if (i >= chain.length) return Promise.resolve({ product: null, error: lastErr, matchedQuery: null, generalized: false });
      return chain[i]().then(function (res) {
        if (res && res.p) {
          var out = { product: res.p, error: null, matchedQuery: res.q, generalized: !!res.gen };
          cacheSet(ckey, out);
          if (res.p.code) cacheSet('bc:' + res.p.code, out);
          if (clean) cacheSet('q:' + normKey(clean), out);
          return out;
        }
        if (res && res.e) lastErr = res.e;
        return next(i + 1);
      });
    }
    return next(0);
  };

  function ensureModal() {
    var m = document.getElementById('ss-off-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ss-off-modal';
    m.className = 'ss-off-modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-hidden', 'true');
    m.innerHTML =
      '<div class="ss-off-backdrop" data-ss-off-close></div>' +
      '<div class="ss-off-dialog" tabindex="-1">' +
        '<button type="button" class="ss-off-close" aria-label="Close" data-ss-off-close>&times;</button>' +
        '<div id="ss-off-body" class="ss-off-body"></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) {
      if (e.target && e.target.closest('[data-ss-off-close]')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && m.classList.contains('is-open')) closeModal();
    });
    return m;
  }

  function closeModal() {
    var m = document.getElementById('ss-off-modal');
    if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  function badgeHtml(label, cls) { return '<span class="ss-off-badge ' + (cls || '') + '">' + esc(label) + '</span>'; }

  function renderModal(body, queryName, res, bcArg) {
    var p = res && res.product;
    var err = res && res.error;
    var clean = generalizeOffQuery(queryName) || queryName;
    var offSearchUrl = 'https://world.openfoodfacts.org/cgi/search.pl?search_terms=' + encodeURIComponent(clean);
    if (!p) {
      var msg = err === 'rate_limited'
        ? 'Open Food Facts is temporarily rate-limiting requests. Wait a moment and retry.'
        : err ? 'Could not reach Open Food Facts right now (' + esc(err) + ').'
        : 'No Open Food Facts match found for this item (even after generalizing to “' + esc(clean) + '”).';
      body.innerHTML =
        '<div class="ss-off-source-badge">Source: Open Food Facts</div>' +
        '<h3 class="ss-off-title">' + esc(queryName) + '</h3>' +
        '<p class="ss-off-empty">' + msg + '</p>' +
        '<div class="ss-off-actions">' +
          '<button type="button" class="ss-off-search-btn" data-ss-retry="1">Retry</button>' +
          '<button type="button" class="ss-off-copy" data-ss-search="' + esc(clean) + '">Search prices</button>' +
          '<a class="ss-off-ext" href="' + esc(offSearchUrl) + '" target="_blank" rel="noopener">Open Food Facts ↗</a>' +
        '</div>';
      var rbtn = body.querySelector('[data-ss-retry]');
      if (rbtn) rbtn.addEventListener('click', function () { window.openProductInfo(queryName, bcArg || ''); });
      bindActions(body);
    /* SS_DRAW_BARCODES */
    if (typeof window.JsBarcode === 'function') {
      body.querySelectorAll('svg[data-ss-barcode]').forEach(function (svg) {
        var code = String(svg.getAttribute('data-ss-barcode') || '').replace(/\D/g, '');
        if (!code) { svg.remove(); return; }
        var fmt = code.length === 13 ? 'EAN13' : code.length === 12 ? 'UPC' : code.length === 8 ? 'EAN8' : 'CODE128';
        try { window.JsBarcode(svg, code, { format: fmt, width: 2, height: 48, displayValue: true, fontSize: 12, margin: 4, background: '#ffffff', lineColor: '#111827' }); }
        catch (e) { try { window.JsBarcode(svg, code, { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 12, margin: 4, background: '#ffffff', lineColor: '#111827' }); } catch (e2) { svg.remove(); } }
      });
    }
      return;
    }

    var name = p.product_name || queryName;
    var barcode = p.code || '';
    var front = pickImg(p, 'front');
    var ingImg = pickImg(p, 'ingredients');
    var nutImg = pickImg(p, 'nutrition');
    var scores = [];
    if (p.nutriscore_grade && /^[a-e]$/i.test(p.nutriscore_grade)) scores.push(badgeHtml('Nutri-Score ' + p.nutriscore_grade.toUpperCase(), 'ss-off-ns-' + p.nutriscore_grade.toLowerCase()));
    if (p.nova_group) scores.push(badgeHtml('NOVA ' + p.nova_group, 'ss-off-nova'));
    if (p.ecoscore_grade && /^[a-e]$/i.test(p.ecoscore_grade)) scores.push(badgeHtml('Eco-Score ' + p.ecoscore_grade.toUpperCase(), 'ss-off-eco-' + p.ecoscore_grade.toLowerCase()));

    var tags = (p.ingredients_analysis_tags || []).map(String);
    var diet = [];
    if (tags.indexOf('en:vegan') >= 0) diet.push(badgeHtml('Vegan', 'ss-off-good'));
    else if (tags.indexOf('en:non-vegan') >= 0) diet.push(badgeHtml('Not vegan', 'ss-off-warn'));
    if (tags.indexOf('en:vegetarian') >= 0) diet.push(badgeHtml('Vegetarian', 'ss-off-good'));
    if (tags.indexOf('en:palm-oil-free') >= 0) diet.push(badgeHtml('Palm-oil-free', 'ss-off-good'));
    else if (tags.indexOf('en:palm-oil') >= 0) diet.push(badgeHtml('Contains palm oil', 'ss-off-warn'));

    var labels = (p.labels_tags || []).slice(0, 8).map(cleanTag).filter(Boolean);
    var allergens = (p.allergens_tags || []).map(cleanTag).filter(Boolean);
    var traces = (p.traces_tags || []).map(cleanTag).filter(Boolean);
    var additives = (p.additives_tags || []).map(cleanTag).filter(Boolean);
    var categories = (p.categories_tags || []).slice(0, 6).map(cleanTag).filter(Boolean);
    var countries = (p.countries_tags || []).slice(0, 6).map(cleanTag).filter(Boolean);
    var packaging = p.packaging || (p.packaging_tags || []).slice(0, 6).map(cleanTag).join(', ');
    var nut = p.nutriments || {};
    var rows = [
      ['Calories', nut['energy-kcal_100g'], 'kcal', nut['energy-kcal_serving']],
      ['Fat', nut.fat_100g, 'g', nut.fat_serving],
      ['Saturated fat', nut['saturated-fat_100g'], 'g', nut['saturated-fat_serving']],
      ['Carbohydrates', nut.carbohydrates_100g, 'g', nut.carbohydrates_serving],
      ['Sugars', nut.sugars_100g, 'g', nut.sugars_serving],
      ['Fiber', nut.fiber_100g, 'g', nut.fiber_serving],
      ['Protein', nut.proteins_100g, 'g', nut.proteins_serving],
      ['Sodium', nut.sodium_100g != null ? (nut.sodium_100g * 1000).toFixed(0) : null, 'mg',
                 nut.sodium_serving != null ? (nut.sodium_serving * 1000).toFixed(0) : null]
    ].filter(function (r) { return r[1] != null || r[3] != null; });

    var matchNote = (res.generalized && res.matchedQuery)
      ? '<div class="ss-off-match-note">Matched from Open Food Facts for: “' + esc(res.matchedQuery) + '”</div>' : '';

    var html = '<div class="ss-off-source-badge">Source: Open Food Facts</div>' + matchNote +
      '<div class="ss-off-head">' +
      (front ? '<img class="ss-off-hero" src="' + esc(front) + '" alt="' + esc(name) + '" loading="lazy" referrerpolicy="no-referrer">' : '<div class="ss-off-hero ss-off-noimg">No photo</div>') +
      '<div class="ss-off-meta">' +
        '<h3 class="ss-off-title">' + esc(name) + '</h3>' +
        (p.brands || p.quantity ? '<div class="ss-off-sub">' + esc([p.brands, p.quantity].filter(Boolean).join(' · ')) + '</div>' : '') +
        (barcode ? '<div class="ss-off-barcode">Barcode: <code>' + esc(barcode) + '</code> <button type="button" class="ss-off-copy" data-ss-copy="' + esc(barcode) + '">Copy</button><svg class="ss-off-barcode-svg" data-ss-barcode="' + esc(barcode) + '"></svg></div>' : '') +
        (scores.length ? '<div class="ss-off-badges">' + scores.join('') + '</div>' : '') +
        (diet.length ? '<div class="ss-off-badges">' + diet.join('') + '</div>' : '') +
      '</div></div>';
    if (rows.length) {
      html += '<div class="ss-off-sec"><h4>Nutrition ' + (p.serving_size ? '(per 100g / ' + esc(p.serving_size) + ')' : '(per 100g)') + '</h4><table class="ss-off-table"><thead><tr><th>Nutrient</th><th>100g</th><th>Serving</th></tr></thead><tbody>' +
        rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + (r[1] != null ? esc(r[1]) + ' ' + r[2] : '—') + '</td><td>' + (r[3] != null ? esc(r[3]) + ' ' + r[2] : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    if (allergens.length || traces.length) {
      html += '<div class="ss-off-sec"><h4>Allergens &amp; Traces</h4>' +
        (allergens.length ? '<p><strong>Contains:</strong> ' + esc(allergens.join(', ')) + '</p>' : '') +
        (traces.length ? '<p><strong>May contain:</strong> ' + esc(traces.join(', ')) + '</p>' : '') + '</div>';
    }
    if (p.ingredients_text) html += '<div class="ss-off-sec"><h4>Ingredients</h4><p>' + esc(p.ingredients_text) + '</p></div>';
    if (additives.length) html += '<div class="ss-off-sec"><h4>Additives</h4><p>' + esc(additives.join(', ')) + '</p></div>';
    if (labels.length) html += '<div class="ss-off-sec"><h4>Labels</h4><div class="ss-off-badges">' + labels.map(function (l) { return badgeHtml(l, ''); }).join('') + '</div></div>';
    if (categories.length || countries.length || packaging) {
      html += '<div class="ss-off-sec"><h4>Details &amp; Packaging</h4>' +
        (packaging ? '<p><strong>Packaging:</strong> ' + esc(packaging) + '</p>' : '') +
        (categories.length ? '<p><strong>Categories:</strong> ' + esc(categories.join(', ')) + '</p>' : '') +
        (countries.length ? '<p><strong>Countries:</strong> ' + esc(countries.join(', ')) + '</p>' : '') + '</div>';
    }
    if (ingImg || nutImg) {
      html += '<div class="ss-off-sec"><h4>Label Photos</h4><div class="ss-off-thumbs">' +
        (ingImg ? '<a href="' + esc(ingImg) + '" target="_blank" rel="noopener"><img src="' + esc(ingImg) + '" alt="Ingredients label" referrerpolicy="no-referrer"><span>Ingredients</span></a>' : '') +
        (nutImg ? '<a href="' + esc(nutImg) + '" target="_blank" rel="noopener"><img src="' + esc(nutImg) + '" alt="Nutrition label" referrerpolicy="no-referrer"><span>Nutrition</span></a>' : '') +
      '</div></div>';
    }
    html += '<div class="ss-off-actions"><button type="button" class="ss-off-search-btn" data-ss-search="' + esc(clean) + '">Search prices</button>' +
      (barcode ? ' <a class="ss-off-ext" href="https://world.openfoodfacts.org/product/' + encodeURIComponent(barcode) + '" target="_blank" rel="noopener">Open Food Facts ↗</a>' : '') + '</div>';
    body.innerHTML = html;
    bindActions(body);
  }

  function bindActions(root) {
    root.querySelectorAll('[data-ss-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-ss-copy') || '';
        if (navigator.clipboard && val) navigator.clipboard.writeText(val).catch(function () {});
        var old = btn.textContent; btn.textContent = 'Copied!';
        setTimeout(function () { btn.textContent = old; }, 1200);
      });
    });
    root.querySelectorAll('[data-ss-search]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var q = btn.getAttribute('data-ss-search') || '';
        closeModal();
        var input = document.getElementById('search-input') || document.getElementById('item') || document.querySelector('input[type="search"]');
        if (input && q) {
          input.value = q;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          if (input.form) input.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      });
    });
  }

  window.openProductInfo = function (name, barcode) {
    var q = String(name || '').trim();
    if (!q && !barcode) return;
    var m = ensureModal();
    var body = document.getElementById('ss-off-body');
    body.innerHTML = '<div class="ss-off-source-badge">Source: Open Food Facts</div><div class="ss-off-loading">Loading details for <strong>' + esc(q || barcode) + '</strong>...</div>';
    m.classList.add('is-open'); m.setAttribute('aria-hidden', 'false');
    window.ssFetchOff(q, barcode || '').then(function (res) { renderModal(body, q || barcode, res, barcode); });
  };

  function enhanceOptionRows() {
    document.querySelectorAll('.ss-option-name').forEach(function (el) {
      if (el.getAttribute('data-ss-off-btn-added') === '1') return;
      var raw = (el.getAttribute('data-name') || el.textContent || '').trim();
      if (!raw) return;
      el.setAttribute('data-ss-off-btn-added', '1');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ss-off-row-btn';
      btn.textContent = 'i';
      btn.title = 'Open Food Facts info';
      btn.setAttribute('aria-label', 'Open Food Facts info for ' + raw);
      btn.setAttribute('data-name', raw);
      var bc = el.getAttribute('data-barcode') || '';
      if (bc) btn.setAttribute('data-barcode', bc);
      el.insertAdjacentElement('afterend', btn);
    });
    var card = document.getElementById('ss-off-nutrition-card');
    if (card && !card.hidden && !card.querySelector('.ss-off-source-badge')) {
      var badge = document.createElement('div');
      badge.className = 'ss-off-source-badge';
      badge.textContent = 'Source: Open Food Facts';
      card.insertBefore(badge, card.firstChild);
    }
  }

  var rowTimer = null;
  function debouncedEnhance() { clearTimeout(rowTimer); rowTimer = setTimeout(enhanceOptionRows, 200); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debouncedEnhance);
  else debouncedEnhance();
  if (document.body) new MutationObserver(debouncedEnhance).observe(document.body, { childList: true, subtree: true });

  if (!window.__ssOffClickBound) {
    window.__ssOffClickBound = true;
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('.ss-off-trigger, .ss-off-row-btn, .ss-info-btn, .ss-option-name');
      if (!btn) return;
      if (btn.tagName === 'A' && btn.classList.contains('ss-option-name')) return;
      var card = btn.closest('.discovery-sweet');
      var name = btn.getAttribute('data-name') || btn.getAttribute('data-product') ||
        (btn.getAttribute('aria-label') || '').replace(/^(?:Open Food Facts info for|Nutrition and details for)\s+/i, '').trim() ||
        (btn.textContent || '').trim();
      var barcode = btn.getAttribute('data-barcode') || (card && card.getAttribute('data-barcode')) || '';
      if (!name && !barcode) return;
      e.preventDefault(); e.stopPropagation();
      window.openProductInfo(name, barcode);
    }, true);
  }
})();
/* SS_OFF_MODAL_END */

/* SS_BARCODE_SVG_RENDER_V15 */
(function () {
  function drawBarcodes() {
    if (typeof window.JsBarcode === 'function') {
      document.querySelectorAll('svg.ss-off-barcode-svg').forEach(function (svg) {
        if (svg.querySelector('rect')) return;
        var wrap = svg.closest('.ss-off-body, #ss-off-modal, #ss-off-nutrition-card');
        var codeEl = wrap && wrap.querySelector('.ss-off-barcode code, code');
        var code = (svg.getAttribute('data-barcode') || (codeEl && codeEl.textContent) || '').replace(/\D/g, '');
        if (code.length < 8) return;
        try {
          window.JsBarcode(svg, code, {
            format: 'CODE128', width: 1.5, height: 42, displayValue: true,
            fontSize: 12, margin: 6, background: '#ffffff', lineColor: '#111827'
          });
        } catch (e) {}
      });
    }
    var card = document.getElementById('ss-off-nutrition-card');
    if (card) {
      var badge = card.querySelector('.ss-off-source-badge');
      var kicker = card.querySelector('.ss-off-kicker, .kicker');
      if (badge && kicker && /open food facts/i.test(kicker.textContent || '')) kicker.style.display = 'none';
    }
  }
  var t = null;
  function debounced() { clearTimeout(t); t = setTimeout(drawBarcodes, 180); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', debounced);
  else debounced();
  if (document.body) new MutationObserver(debounced).observe(document.body, { childList: true, subtree: true });
})();

/* SS_OFF_V2_SAL_PATCH_V18 */
(function () {
  var CACHE_PREFIX = 'ss_off_v5_';
  var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var FIELDS = 'code,product_name,brands,quantity,serving_size,selected_images,image_front_url,image_ingredients_url,image_nutrition_url,ingredients_text,ingredients_analysis_tags,labels_tags,allergens_tags,traces_tags,additives_tags,categories_tags,countries_tags,packaging,packaging_tags,nutriscore_grade,nova_group,ecoscore_grade,nutriments';

  function normKey(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function cacheGet(k) {
    try {
      var o = JSON.parse(localStorage.getItem(CACHE_PREFIX + k) || 'null');
      return (!o || (Date.now() - o.ts) > CACHE_TTL_MS) ? null : o.data;
    } catch (e) { return null; }
  }
  function cacheSet(k, d) {
    try {
      if (d && d.product && d.product.product_name) {
        localStorage.setItem(CACHE_PREFIX + k, JSON.stringify({ ts: Date.now(), data: d }));
      }
    } catch (e) {}
  }
  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 9000) : null;
    return fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (t) clearTimeout(t);
        if (r.status === 429) return { __err: 'rate_limited' };
        if (!r.ok) return { __err: 'http_' + r.status };
        return r.json();
      })
      .catch(function () { if (t) clearTimeout(t); return { __err: 'network' }; });
  }
  function fetchByBarcodeV2(bc) {
    var code = String(bc || '').replace(/\D/g, '');
    if (code.length < 8) return Promise.resolve({ p: null, e: null });
    return fetchJson('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + FIELDS, 9000)
      .then(function (j) {
        if (j && j.status === 1 && j.product) return { p: j.product, e: null };
        var e1 = j && j.__err;
        return fetchJson('https://us.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + FIELDS, 9000)
          .then(function (j2) {
            if (j2 && j2.status === 1 && j2.product) return { p: j2.product, e: null };
            return { p: null, e: (j2 && j2.__err) || e1 };
          });
      });
  }
  function pickBestHit(hits) {
    if (!Array.isArray(hits) || !hits.length) return null;
    return hits.find(function (h) { return h && h.code && h.product_name && (h.image_front_url || (h.selected_images && h.selected_images.front)); }) ||
           hits.find(function (h) { return h && h.code && h.product_name; }) ||
           hits.find(function (h) { return h && h.code; }) || hits[0];
  }
  function buildQueries(raw) {
    var gen = typeof window.generalizeOffQuery === 'function' ? window.generalizeOffQuery(raw) : raw;
    var out = [];
    function push(q) {
      var k = normKey(q);
      if (k && !out.some(function (x) { return normKey(x) === k; })) out.push(q.trim());
    }
    push(gen || raw);
    var words = String(gen || raw || '').trim().split(/\s+/).filter(Boolean);
    if (words.length > 4) push(words.slice(0, 4).join(' '));
    if (words.length > 2) push(words.slice(0, Math.min(3, words.length)).join(' '));
    return out;
  }

  window.ssFetchOff = function (name, barcode) {
    var raw = String(name || '').trim();
    var clean = (typeof window.generalizeOffQuery === 'function' ? window.generalizeOffQuery(raw) : raw) || raw;
    var bc = String(barcode || '').replace(/\D/g, '');
    var ckey = bc.length >= 8 ? ('bc:' + bc) : ('q:' + normKey(clean));
    var cached = cacheGet(ckey);
    if (cached) return Promise.resolve(cached);

    var start = bc.length >= 8 ? fetchByBarcodeV2(bc) : Promise.resolve({ p: null, e: null });
    return start.then(function (r0) {
      if (r0.p) {
        var out0 = { product: r0.p, error: null, matchedQuery: raw || bc, generalized: false };
        cacheSet(ckey, out0); cacheSet('bc:' + (r0.p.code || bc), out0);
        return out0;
      }
      var queries = buildQueries(raw);
      var lastErr = r0.e || null;
      function tryQ(i) {
        if (i >= queries.length) return Promise.resolve({ product: null, error: lastErr, matchedQuery: null, generalized: false });
        var q = queries[i];
        var isGen = normKey(q) !== normKey(raw);
        var url = 'https://search.openfoodfacts.org/search?q=' + encodeURIComponent(q) + '&page_size=3';
        return fetchJson(url, 9000).then(function (j) {
          if (j && j.__err) { lastErr = j.__err; return tryQ(i + 1); }
          var hit = j && pickBestHit(j.hits || j.products);
          if (!hit) return tryQ(i + 1);
          var hitCode = String(hit.code || '').replace(/\D/g, '');
          if (hitCode.length >= 8) {
            return fetchByBarcodeV2(hitCode).then(function (full) {
              var prod = full.p || hit;
              var out = { product: prod, error: null, matchedQuery: q, generalized: isGen };
              cacheSet(ckey, out); cacheSet('bc:' + hitCode, out); cacheSet('q:' + normKey(clean), out);
              return out;
            });
          }
          var outFallback = { product: hit, error: null, matchedQuery: q, generalized: isGen };
          cacheSet(ckey, outFallback);
          return outFallback;
        });
      }
      return tryQ(0);
    });
  };
})();

/* SS_OFF_RELEVANCE_FIX_V19 */
(function () {
  var CACHE_PREFIX = 'ss_off_v6_';
  var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var FIELDS = 'code,product_name,brands,quantity,serving_size,selected_images,image_front_url,image_ingredients_url,image_nutrition_url,ingredients_text,ingredients_analysis_tags,labels_tags,allergens_tags,traces_tags,additives_tags,categories_tags,countries_tags,packaging,packaging_tags,nutriscore_grade,nova_group,ecoscore_grade,nutriments';

  var STORE_PREFIX_RE = /^(?:(?:uncle\s+giuseppe(?:'s)?|giunta(?:'s)?(?:\s+meat\s+farms)?|guinta(?:'s)?|meat\s+farms|market\s+place|marketplace|stop\s*(?:&|and)\s*shop|shoprite|shop\s+rite|bowl\s*(?:&|and)\s*basket|nature(?:'s)?\s+promise|wholesome\s+pantry|kirkland(?:\s+signature)?|member(?:'s)?\s+mark|great\s+value|good\s*(?:&|and)\s*gather|market\s+pantry|favorite\s+day|365(?:\s+by\s+whole\s+foods\s+market|\s+everyday\s+value)?|whole\s+foods(?:\s+market)?|trader\s+joe(?:'s)?|wegmans|aldi|lidl|costco|sam(?:'s)?\s+club|walmart|target|cvs|walgreens|nice!|king\s+kullen|key\s+food|urban\s+meadow|best\s+yet|7[\s-]*eleven|7-select|family\s+dollar|dollar\s+tree|dollar\s+general|clover\s+valley|wild\s+by\s*nature|fresh\s+direct|freshdirect|amazon\s+fresh|happy\s+belly)\s*[:\-–—]?\s*)+/i;
  var STOP = { the:1, and:1, with:1, for:1, from:1, style:1, flavor:1, flavored:1, original:1, classic:1, brand:1, fresh:1, pack:1, count:1, size:1, mini:1, large:1, small:1, oz:1, lb:1, ct:1, in:1, of:1, by:1, a:1, an:1 };

  function normKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function tokens(s) {
    return normKey(s).split(' ').filter(function (w) { return w.length >= 3 && !STOP[w]; });
  }

  function generalizeGeneralItem(raw) {
    var s = String(raw || '');
    s = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    s = s.replace(/\s+(?:at|from|sold by|on)\s+(?:walmart|target|amazon(?:\s+fresh)?|ebay|uber\s*eats|instacart|doordash|stop\s*(?:&|and)\s*shop|shoprite|aldi|lidl|costco|cvs|walgreens|king\s*kullen|whole\s*foods|trader\s*joe'?s|7-?eleven|uncle\s*giuseppe'?s|meat\s*farms).*$/i, '');
    s = s.replace(/\s*[\-|–—•|:]\s*(?:walmart|target|amazon(?:\s+fresh)?|ebay|uber\s*eats|instacart|doordash|stop\s*(?:&|and)\s*shop|shoprite|aldi|lidl|costco|cvs|walgreens|king\s*kullen|whole\s*foods|trader\s*joe'?s|7-?eleven|uncle\s*giuseppe'?s|meat\s*farms).*$/i, '');
    s = s.replace(/\b(?:pack\s+of\s+\d+|\d+(?:\.\d+)?\s*[- ]?(?:pack|pk|ct|count|cans?|bottles?|bars?|boxes?|bags?|oz|fl\.?\s*oz|fluid\s+ounces?|ounces?|lb|lbs|pounds?|g|kg|ml|l|liters?|gal|gallon|qt|pt)\b)/gi, ' ');
    s = s.replace(/\b(?:family|party|mega|value|bonus|share|king|fun|snack|travel|club|bulk|economy|giant|jumbo|super)\s+size\b/gi, ' ');
    s = s.replace(/\b(?:value\s+pack|variety\s+pack|twin\s+pack|multi[- ]?pack|single\s+serve|half\s+gallon|resealable|limited\s+edition|new\s+look)\b/gi, ' ');
    s = s.replace(/[^\w\s'&!+-]/g, ' ').replace(/\s+/g, ' ').trim();
    var stripped = s.replace(STORE_PREFIX_RE, '').trim();
    if (stripped.length >= 3) s = stripped;
    return s;
  }

  function buildQueries(raw) {
    var gen = generalizeGeneralItem(raw);
    var out = [];
    function push(q) {
      var k = normKey(q);
      if (k && !out.some(function (x) { return normKey(x) === k; })) out.push(q.trim());
    }
    if (gen) push(gen);
    var words = gen ? gen.split(/\s+/).filter(Boolean) : [];
    // Prefer trailing food nouns (e.g. "Chocolate Chip Cookies") over leading adjectives/brands
    if (words.length > 3) push(words.slice(-3).join(' '));
    if (words.length > 2) push(words.slice(-2).join(' '));
    if (words.length > 4) push(words.slice(0, 4).join(' '));
    return out;
  }

  function scoreHit(query, hit) {
    var qToks = tokens(query);
    if (!qToks.length) return 0;
    var hay = normKey([hit.product_name, hit.brands, (hit.categories_tags || []).join(' ')].join(' '));
    var hSet = {};
    hay.split(' ').forEach(function (w) { if (w) hSet[w] = 1; });
    var matched = 0;
    qToks.forEach(function (t) {
      if (hSet[t] || (t.length >= 4 && hay.indexOf(t) !== -1)) matched++;
    });
    if (matched === 0) return 0;
    // Require at least 2 matches for longer queries (or all tokens for 1-word queries)
    if (qToks.length >= 3 && matched < 2) return 0;
    var score = matched / qToks.length;
    if (hit.image_front_url || (hit.selected_images && hit.selected_images.front)) score += 0.15;
    if (normKey(hit.product_name || '').indexOf(normKey(query)) !== -1) score += 0.25;
    return score;
  }

  function pickRelevantHit(query, hits) {
    if (!Array.isArray(hits) || !hits.length) return null;
    var best = null, bestScore = 0;
    hits.forEach(function (h) {
      if (!h || !h.product_name) return;
      var sc = scoreHit(query, h);
      if (sc > bestScore) { bestScore = sc; best = h; }
    });
    return bestScore >= 0.45 ? best : null;
  }

  function cacheGet(k) {
    try {
      var o = JSON.parse(localStorage.getItem(CACHE_PREFIX + k) || 'null');
      return (!o || (Date.now() - o.ts) > CACHE_TTL_MS) ? null : o.data;
    } catch (e) { return null; }
  }
  function cacheSet(k, d) {
    try {
      if (d && d.product && d.product.product_name) {
        localStorage.setItem(CACHE_PREFIX + k, JSON.stringify({ ts: Date.now(), data: d }));
      }
    } catch (e) {}
  }
  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 9000) : null;
    return fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (t) clearTimeout(t);
        if (r.status === 429) return { __err: 'rate_limited' };
        if (!r.ok) return { __err: 'http_' + r.status };
        return r.json();
      })
      .catch(function () { if (t) clearTimeout(t); return { __err: 'network' }; });
  }
  function fetchByBarcodeV2(bc) {
    var code = String(bc || '').replace(/\D/g, '');
    if (code.length < 8) return Promise.resolve({ p: null, e: null });
    return fetchJson('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + FIELDS, 9000)
      .then(function (j) {
        if (j && j.status === 1 && j.product) return { p: j.product, e: null };
        var e1 = j && j.__err;
        return fetchJson('https://us.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + FIELDS, 9000)
          .then(function (j2) {
            return (j2 && j2.status === 1 && j2.product)
              ? { p: j2.product, e: null }
              : { p: null, e: (j2 && j2.__err) || e1 };
          });
      });
  }

  window.generalizeOffQuery = generalizeGeneralItem;

  window.ssFetchOff = function (name, barcode) {
    var raw = String(name || '').trim();
    var clean = generalizeGeneralItem(raw) || raw;
    var bc = String(barcode || '').replace(/\D/g, '');
    var ckey = bc.length >= 8 ? ('bc:' + bc) : ('q:' + normKey(clean));
    var cached = cacheGet(ckey);
    if (cached) return Promise.resolve(cached);

    var start = bc.length >= 8 ? fetchByBarcodeV2(bc) : Promise.resolve({ p: null, e: null });
    return start.then(function (r0) {
      if (r0.p) {
        var out0 = { product: r0.p, error: null, matchedQuery: raw || bc, generalized: false };
        cacheSet(ckey, out0); cacheSet('bc:' + (r0.p.code || bc), out0);
        return out0;
      }
      var queries = buildQueries(raw);
      var lastErr = r0.e || null;
      function tryQ(i) {
        if (i >= queries.length) return Promise.resolve({ product: null, error: lastErr, matchedQuery: null, generalized: false });
        var q = queries[i];
        var isGen = normKey(q) !== normKey(raw);
        var url = 'https://search.openfoodfacts.org/search?q=' + encodeURIComponent(q) + '&page_size=6';
        return fetchJson(url, 9000).then(function (j) {
          if (j && j.__err) { lastErr = j.__err; return tryQ(i + 1); }
          var hit = j && pickRelevantHit(q, j.hits || j.products);
          if (!hit) return tryQ(i + 1);
          var hitCode = String(hit.code || '').replace(/\D/g, '');
          if (hitCode.length >= 8) {
            return fetchByBarcodeV2(hitCode).then(function (full) {
              var out = { product: full.p || hit, error: null, matchedQuery: q, generalized: isGen };
              cacheSet(ckey, out); cacheSet('bc:' + hitCode, out); cacheSet('q:' + normKey(clean), out);
              return out;
            });
          }
          var outFallback = { product: hit, error: null, matchedQuery: q, generalized: isGen };
          cacheSet(ckey, outFallback);
          return outFallback;
        });
      }
      return tryQ(0);
    });
  };
})();

/* SS_OFF_US_PICKER_V20 */
(function () {
  var CACHE_PREFIX = 'ss_off_v7_';
  var TTL = 7 * 24 * 60 * 60 * 1000;
  var FIELDS = 'code,product_name,brands,quantity,serving_size,selected_images,image_front_url,image_ingredients_url,image_nutrition_url,ingredients_text,ingredients_analysis_tags,labels_tags,allergens_tags,traces_tags,additives_tags,categories_tags,countries_tags,packaging,packaging_tags,nutriscore_grade,nova_group,ecoscore_grade,nutriments';
  var STOP = { the:1, and:1, with:1, for:1, from:1, style:1, flavor:1, original:1, classic:1, brand:1, fresh:1, pack:1, count:1, size:1, oz:1, lb:1, ct:1, in:1, of:1, by:1, a:1, an:1 };

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function toks(s) { return norm(s).split(' ').filter(function (w) { return w.length >= 3 && !STOP[w]; }); }
  function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function thumb(p) {
    var sel = p && p.selected_images && p.selected_images.front && p.selected_images.front.display;
    var u = sel ? (sel.en || Object.values(sel)[0]) : (p && (p.image_front_url || p.image_url));
    return (typeof u === 'string' && u.indexOf('https://') === 0) ? u : '';
  }
  function isUS(p) {
    var c = (p && p.countries_tags) || [];
    return c.some(function (t) { return /united-states|en:us\b/i.test(String(t)); });
  }
  function score(q, p) {
    var qt = toks(q);
    if (!qt.length || !p || !p.product_name) return 0;
    var hay = norm([p.product_name, p.brands, (p.categories_tags || []).join(' ')].join(' '));
    var hs = {}; hay.split(' ').forEach(function (w) { if (w) hs[w] = 1; });
    var matched = 0;
    qt.forEach(function (t) { if (hs[t] || (t.length >= 4 && hay.indexOf(t) !== -1)) matched++; });
    if (matched === 0) return 0;
    if (qt.length >= 3 && matched < 2) return 0;
    var sc = matched / qt.length;
    if (isUS(p)) sc += 0.35;
    if (thumb(p)) sc += 0.15;
    if (norm(p.product_name).indexOf(norm(q)) !== -1) sc += 0.25;
    return sc;
  }
  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 9000) : null;
    return fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (t) clearTimeout(t); if (!r.ok) return { __err: r.status === 429 ? 'rate_limited' : 'http_' + r.status }; return r.json(); })
      .catch(function () { if (t) clearTimeout(t); return { __err: 'network' }; });
  }
  function hydrateV2(bc) {
    var code = String(bc || '').replace(/\D/g, '');
    if (code.length < 8) return Promise.resolve(null);
    return fetchJson('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + FIELDS, 9000)
      .then(function (j) { return (j && j.status === 1 && j.product) ? j.product : null; });
  }
  function cGet(k) { try { var o = JSON.parse(localStorage.getItem(CACHE_PREFIX + k) || 'null'); return (!o || Date.now() - o.ts > TTL) ? null : o.data; } catch (e) { return null; } }
  function cSet(k, d) { try { localStorage.setItem(CACHE_PREFIX + k, JSON.stringify({ ts: Date.now(), data: d })); } catch (e) {} }

  function searchCandidates(raw) {
    var gen = (typeof window.generalizeOffQuery === 'function' ? window.generalizeOffQuery(raw) : raw) || raw;
    var ck = 'cands:' + norm(gen);
    var cached = cGet(ck);
    if (cached) return Promise.resolve(cached);
    var q = encodeURIComponent(gen);
    // Query US-filtered first, then global if <2 good matches
    return fetchJson('https://search.openfoodfacts.org/search?q=' + q + '&countries_tags_en=united-states&page_size=8', 9000)
      .then(function (j1) {
        var hits1 = (j1 && (j1.hits || j1.products)) || [];
        var scored1 = hits1.map(function (h) { return { h: h, s: score(gen, h) }; }).filter(function (x) { return x.s >= 0.45; });
        if (scored1.length >= 2) return scored1;
        return fetchJson('https://search.openfoodfacts.org/search?q=' + q + '&page_size=8', 9000)
          .then(function (j2) {
            var hits2 = (j2 && (j2.hits || j2.products)) || [];
            var seen = {};
            var all = [];
            scored1.concat(hits2.map(function (h) { return { h: h, s: score(gen, h) }; }).filter(function (x) { return x.s >= 0.45; })).forEach(function (x) {
              var id = x.h.code || norm(x.h.product_name);
              if (id && !seen[id]) { seen[id] = 1; all.push(x); }
            });
            return all;
          });
      })
      .then(function (list) {
        list.sort(function (a, b) { return b.s - a.s; });
        var top = list.slice(0, 5).map(function (x) { return x.h; });
        var out = { query: gen, items: top };
        if (top.length) cSet(ck, out);
        return out;
      });
  }

  function injectPicker(rawQuery, activeCode) {
    var body = document.getElementById('ss-off-body');
    var modal = document.getElementById('ss-off-modal');
    if (!body || !modal || !modal.classList.contains('is-open')) return;
    if (body.querySelector('.ss-off-picker')) return;
    searchCandidates(rawQuery).then(function (res) {
      if (!res.items || res.items.length < 2) return;
      if (body.querySelector('.ss-off-picker')) return;
      var wrap = document.createElement('div');
      wrap.className = 'ss-off-picker';
      wrap.innerHTML = '<div class="ss-off-picker-label">Did you mean? (' + res.items.length + ' matches)</div><div class="ss-off-picker-row"></div>';
      var row = wrap.querySelector('.ss-off-picker-row');
      res.items.forEach(function (item) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ss-off-pick' + (activeCode && item.code === activeCode ? ' is-active' : '');
        var img = thumb(item);
        b.innerHTML = (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
          '<span class="ss-off-pick-text"><span class="ss-off-pick-name">' + esc(item.product_name || 'Item') + '</span>' +
          '<span class="ss-off-pick-sub">' + esc([item.brands, item.quantity].filter(Boolean).join(' · ') || (isUS(item) ? 'US' : '')) + '</span></span>';
        b.addEventListener('click', function () {
          if (typeof window.openProductInfo === 'function') {
            window.openProductInfo(item.product_name || rawQuery, item.code || '');
          }
        });
        row.appendChild(b);
      });
      var head = body.querySelector('.ss-off-head');
      if (head) head.insertAdjacentElement('afterend', wrap);
      else body.appendChild(wrap);
    });
  }

  // Hook openProductInfo so picker renders after modal loads
  var origOpen = window.openProductInfo;
  if (typeof origOpen === 'function') {
    window.openProductInfo = function (name, barcode) {
      origOpen.call(this, name, barcode);
      setTimeout(function () { injectPicker(name, barcode); }, 700);
      setTimeout(function () { injectPicker(name, barcode); }, 1800);
    };
  }
})();
