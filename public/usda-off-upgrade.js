/* Strict USA-only Open Food Facts + USDA FoodData Central upgrade (v1) */
(function () {
  'use strict';

  const USDA_CACHE_PREFIX = 'ss_usda_fdc_v1_';
  const OFF_US_CACHE_PREFIX = 'ss_off_us_strict_v1_';
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;

  const FIELDS = [
    'code', 'product_name', 'product_name_en', 'brands', 'quantity', 'serving_size',
    'image_front_url', 'image_front_small_url', 'selected_images',
    'ingredients_text', 'ingredients_analysis_tags',
    'allergens_tags', 'traces_tags', 'labels_tags',
    'nutriscore_grade', 'nova_group', 'ecoscore_grade',
    'nutriments', 'countries_tags', 'categories_tags'
  ].join(',');

  const STORE_PREFIX_RE = /^(?:uncle\s+giuseppe'?s|great\s+value|kirkland(?:\s+signature)?|stop\s*&?\s*shop|shoprite|bowl\s*&?\s*basket|trader\s+joe'?s|whole\s+foods(?:\s+market)?|365(?:\s+everyday\s+value)?|market\s+pantry|good\s*&?\s*gather|favorite\s+day|nature'?s\s+promise|wegmans|aldi|lidl|signature\s+select|private\s+selection|simple\s+truth|member'?s\s+mark|equate|up\s*&?\s*up)\s+/i;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanQuery(raw) {
    let q = String(raw || '').trim();
    q = q.replace(STORE_PREFIX_RE, '').trim();
    q = q.replace(/\b\d+(?:\.\d+)?\s*(?:oz|fl\.?\s*oz|g|kg|ml|l|lb|lbs|ct|pk|pack|count)\b/gi, '').trim();
    q = q.replace(/\s+/g, ' ');
    return q || String(raw || '').trim();
  }

  function cacheGet(prefix, key) {
    try {
      const raw = localStorage.getItem(prefix + key.toLowerCase());
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || !obj.ts || Date.now() - obj.ts > TTL_MS) return null;
      return obj.data;
    } catch (_) {
      return null;
    }
  }

  function cacheSet(prefix, key, data) {
    try {
      localStorage.setItem(prefix + key.toLowerCase(), JSON.stringify({ ts: Date.now(), data }));
    } catch (_) {}
  }

  function isStrictUS(p) {
    if (!p || typeof p !== 'object') return false;
    const tags = Array.isArray(p.countries_tags) ? p.countries_tags : [];
    return tags.some((t) => String(t).toLowerCase() === 'en:united-states');
  }

  function scoreUSProduct(p, qTokens) {
    let s = 0;
    const name = String(p.product_name_en || p.product_name || '').toLowerCase();
    const brand = String(p.brands || '').toLowerCase();
    const code = String(p.code || '');
    const hay = name + ' ' + brand;

    if (isStrictUS(p)) s += 50;
    if (p.image_front_url || p.image_front_small_url) s += 15;
    if (p.nutriments && Object.keys(p.nutriments).length > 3) s += 18;
    if (p.product_name_en) s += 8;
    if (/^[01]/.test(code) && code.length >= 10) s += 10;

    qTokens.forEach((tok) => {
      if (tok && hay.includes(tok)) s += 12;
    });
    return s;
  }

  function cleanTagLabel(tag) {
    return String(tag || '')
      .replace(/^[a-z]{2}:/i, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  }

  function usdaSearchUrl(query) {
    return 'https://fdc.nal.usda.gov/fdc-app.html#/?query=' + encodeURIComponent(cleanQuery(query));
  }

  async function fetchJson(url, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 6500) : null;
    try {
      const r = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (!r.ok) {
        const err = new Error('HTTP ' + r.status);
        err.status = r.status;
        throw err;
      }
      return await r.json();
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function fetchOffByBarcodeUS(code) {
    const c = String(code || '').replace(/\D/g, '');
    if (c.length < 8) return null;
    // Try us.openfoodfacts.org FIRST
    try {
      const j = await fetchJson('https://us.openfoodfacts.org/api/v2/product/' + encodeURIComponent(c) + '.json?fields=' + FIELDS, 6000);
      if (j && j.status === 1 && j.product && isStrictUS(j.product)) return j.product;
    } catch (_) {}
    try {
      const j = await fetchJson('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(c) + '.json?fields=' + FIELDS, 6000);
      if (j && j.status === 1 && j.product && isStrictUS(j.product)) return j.product;
    } catch (_) {}
    return null;
  }

  async function searchOffStrictUS(query) {
    const q = cleanQuery(query);
    if (!q) return null;
    const cached = cacheGet(OFF_US_CACHE_PREFIX, q);
    if (cached && cached.__miss) return null;
    if (cached) return cached;

    const qTokens = q.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
    const urls = [
      'https://search.openfoodfacts.org/search?q=' + encodeURIComponent(q) + '&countries_tags_en=united-states&page_size=10',
      'https://us.openfoodfacts.org/cgi/search.pl?search_terms=' + encodeURIComponent(q) + '&search_simple=1&action=process&json=1&page_size=8&fields=' + FIELDS
    ];

    const candidates = [];
    for (const url of urls) {
      try {
        const j = await fetchJson(url, 6500);
        const list = (j && (j.hits || j.products)) || [];
        for (const item of list) {
          if (isStrictUS(item)) candidates.push(item);
        }
        if (candidates.length > 0) break;
      } catch (_) {}
    }

    if (!candidates.length) {
      cacheSet(OFF_US_CACHE_PREFIX, q, { __miss: true });
      return null;
    }

    candidates.sort((a, b) => scoreUSProduct(b, qTokens) - scoreUSProduct(a, qTokens));
    let best = candidates[0];
    if (best && best.code && (!best.nutriments || !best.ingredients_text)) {
      const hydrated = await fetchOffByBarcodeUS(best.code);
      if (hydrated) best = hydrated;
    }
    if (best && isStrictUS(best)) {
      cacheSet(OFF_US_CACHE_PREFIX, q, best);
      return best;
    }
    cacheSet(OFF_US_CACHE_PREFIX, q, { __miss: true });
    return null;
  }

  function pickPreferredUsdaFood(foods) {
    if (!Array.isArray(foods) || !foods.length) return null;
    const rank = { 'Branded': 1, 'Survey (FNDDS)': 2, 'Foundation': 3, 'SR Legacy': 4 };
    const sorted = foods.slice().sort((a, b) => (rank[a.dataType] || 9) - (rank[b.dataType] || 9));
    return sorted[0];
  }

  function extractUsdaNutrients(food) {
    const map = [
      { label: 'Calories', ids: [1008], names: ['Energy'], unit: 'kcal' },
      { label: 'Total Fat', ids: [1004], names: ['Total lipid (fat)'], unit: 'g' },
      { label: 'Saturated Fat', ids: [1258], names: ['Fatty acids, total saturated'], unit: 'g' },
      { label: 'Trans Fat', ids: [1257], names: ['Fatty acids, total trans'], unit: 'g' },
      { label: 'Cholesterol', ids: [1253], names: ['Cholesterol'], unit: 'mg' },
      { label: 'Sodium', ids: [1093], names: ['Sodium, Na'], unit: 'mg' },
      { label: 'Total Carbs', ids: [1005], names: ['Carbohydrate, by difference'], unit: 'g' },
      { label: 'Fiber', ids: [1079], names: ['Fiber, total dietary'], unit: 'g' },
      { label: 'Total Sugars', ids: [2000], names: ['Sugars, total including NLEA', 'Total Sugars'], unit: 'g' },
      { label: 'Added Sugars', ids: [1235], names: ['Sugars, added'], unit: 'g' },
      { label: 'Protein', ids: [1003], names: ['Protein'], unit: 'g' },
    ];

    const list = Array.isArray(food.foodNutrients) ? food.foodNutrients : [];
    const rows = [];
    for (const def of map) {
      const hit = list.find((n) => {
        if (!n) return false;
        if (n.nutrientId && def.ids.includes(Number(n.nutrientId))) return true;
        const nm = String(n.nutrientName || '').toLowerCase();
        return def.names.some((dn) => nm === dn.toLowerCase());
      });
      if (hit && Number.isFinite(Number(hit.value))) {
        const val = Number(hit.value);
        const unit = hit.unitName ? String(hit.unitName).toLowerCase() : def.unit;
        rows.push({ label: def.label, value: Math.round(val * 10) / 10, unit });
      }
    }
    return rows;
  }

  async function fetchUsdaFood(query) {
    const q = cleanQuery(query);
    if (!q) return { status: 'empty', query: q };
    const cached = cacheGet(USDA_CACHE_PREFIX, q);
    if (cached) return cached;

    try {
      const url = 'https://api.nal.usda.gov/fdc/v1/foods/search?query=' + encodeURIComponent(q) + '&pageSize=5&api_key=DEMO_KEY';
      const j = await fetchJson(url, 7000);
      const best = pickPreferredUsdaFood(j && j.foods);
      if (!best) {
        const res = { status: 'not_found', query: q };
        cacheSet(USDA_CACHE_PREFIX, q, res);
        return res;
      }
      const res = {
        status: 'ok',
        query: q,
        fdcId: best.fdcId,
        description: best.description || q,
        brandOwner: best.brandOwner || best.brandName || '',
        foodCategory: best.foodCategory || '',
        dataType: best.dataType || '',
        servingSize: best.servingSize ? (best.servingSize + ' ' + (best.servingSizeUnit || '')).trim() : '',
        ingredients: best.ingredients || '',
        nutrients: extractUsdaNutrients(best),
      };
      cacheSet(USDA_CACHE_PREFIX, q, res);
      return res;
    } catch (err) {
      return {
        status: err && err.status === 429 ? 'rate_limited' : 'error',
        query: q,
      };
    }
  }

  function renderUsdaHtml(usda, rawQuery) {
    const searchLink = usdaSearchUrl(rawQuery || usda.query);
    if (usda.status !== 'ok') {
      const msg = usda.status === 'rate_limited'
        ? 'USDA FoodData Central DEMO_KEY is temporarily rate-limited right now.'
        : 'No verified US Open Food Facts match found.';
      return (
        '<div class="ss-usda-card">' +
          '<div class="ss-usda-badge-row"><span class="ss-usda-badge">Source: USDA FoodData Central</span></div>' +
          '<p class="ss-usda-msg">' + esc(msg) + '</p>' +
          '<a class="ss-usda-link" href="' + esc(searchLink) + '" target="_blank" rel="noopener noreferrer">Search USDA FoodData Central ↗</a>' +
        '</div>'
      );
    }

    const detailUrl = 'https://fdc.nal.usda.gov/fdc-app.html#/food-details/' + encodeURIComponent(usda.fdcId) + '/nutrients';
    const metaParts = [];
    if (usda.brandOwner) metaParts.push(esc(usda.brandOwner));
    if (usda.foodCategory) metaParts.push(esc(usda.foodCategory));
    if (usda.dataType) metaParts.push(esc(usda.dataType));
    metaParts.push('FDC ID: ' + esc(usda.fdcId));

    const tableRows = usda.nutrients.map((n) =>
      '<tr><td>' + esc(n.label) + '</td><td><strong>' + esc(n.value) + ' ' + esc(n.unit) + '</strong></td></tr>'
    ).join('');

    return (
      '<div class="ss-usda-card">' +
        '<div class="ss-usda-badge-row">' +
          '<span class="ss-usda-badge">Source: USDA FoodData Central</span>' +
          '<span class="ss-usda-sub-pill">Generalized US Nutrition</span>' +
        '</div>' +
        '<h4 class="ss-usda-title">' + esc(usda.description) + '</h4>' +
        '<p class="ss-usda-meta">' + metaParts.join(' · ') + '</p>' +
        (usda.servingSize ? '<p class="ss-usda-serving"><strong>Serving size:</strong> ' + esc(usda.servingSize) + '</p>' : '') +
        (tableRows ? '<table class="ss-off-table ss-usda-table"><tbody>' + tableRows + '</tbody></table>' : '') +
        (usda.ingredients ? '<p class="ss-usda-ingredients"><strong>Ingredients:</strong> ' + esc(usda.ingredients) + '</p>' : '') +
        '<div class="ss-usda-actions">' +
          '<a class="ss-usda-link" href="' + esc(detailUrl) + '" target="_blank" rel="noopener noreferrer">View full USDA details ↗</a>' +
          '<a class="ss-usda-link-secondary" href="' + esc(searchLink) + '" target="_blank" rel="noopener noreferrer">Search USDA FoodData Central ↗</a>' +
        '</div>' +
      '</div>'
    );
  }

  function appendUsdaLinkAndOffExtras(container, product, rawQuery) {
    if (!container || container.querySelector('.ss-usda-extras-done')) return;
    const marker = document.createElement('div');
    marker.className = 'ss-usda-extras-done';

    const extras = [];
    // Allergen & dietary badges from OFF product
    const badges = [];
    if (product) {
      const analysis = Array.isArray(product.ingredients_analysis_tags) ? product.ingredients_analysis_tags : [];
      if (analysis.includes('en:vegan')) badges.push('<span class="ss-off-tag ss-off-good">Vegan</span>');
      if (analysis.includes('en:vegetarian')) badges.push('<span class="ss-off-tag ss-off-good">Vegetarian</span>');
      const labels = Array.isArray(product.labels_tags) ? product.labels_tags : [];
      if (labels.some((l) => /gluten-free/i.test(l))) badges.push('<span class="ss-off-tag ss-off-good">Gluten-Free</span>');

      const allergens = Array.isArray(product.allergens_tags) ? product.allergens_tags : [];
      allergens.slice(0, 6).forEach((a) => {
        badges.push('<span class="ss-off-tag ss-off-warn">' + esc(cleanTagLabel(a)) + '</span>');
      });
    }
    if (badges.length) {
      extras.push('<div class="ss-off-badges ss-usda-extra-badges">' + badges.join('') + '</div>');
    }

    // Per serving / Per 100g toggle if both exist in nutriments
    if (product && product.nutriments) {
      const nm = product.nutriments;
      const hasServing = nm['energy-kcal_serving'] != null || nm.sugars_serving != null || nm.fat_serving != null;
      const has100g = nm['energy-kcal_100g'] != null || nm.sugars_100g != null || nm.fat_100g != null;
      if (hasServing && has100g) {
        const defs = [
          ['Calories', 'energy-kcal', 'kcal'],
          ['Total Fat', 'fat', 'g'],
          ['Saturated Fat', 'saturated-fat', 'g'],
          ['Sodium', 'sodium', 'g'],
          ['Carbs', 'carbohydrates', 'g'],
          ['Fiber', 'fiber', 'g'],
          ['Sugars', 'sugars', 'g'],
          ['Protein', 'proteins', 'g'],
        ];
        const buildRows = (suffix) =>
          defs.map(([lbl, key, unit]) => {
            const v = nm[key + '_' + suffix];
            if (v == null || !Number.isFinite(Number(v))) return '';
            const num = Math.round(Number(v) * 10) / 10;
            return '<tr><td>' + esc(lbl) + '</td><td><strong>' + esc(num) + ' ' + esc(unit) + '</strong></td></tr>';
          }).join('');
        extras.push(
          '<div class="ss-basis-toggle-wrap">' +
            '<div class="ss-basis-toggle" role="group" aria-label="Nutrition basis">' +
              '<button type="button" class="ss-basis-btn is-active" data-basis="serving">Per serving</button>' +
              '<button type="button" class="ss-basis-btn" data-basis="100g">Per 100g</button>' +
            '</div>' +
            '<table class="ss-off-table ss-basis-table" data-panel="serving"><tbody>' + buildRows('serving') + '</tbody></table>' +
            '<table class="ss-off-table ss-basis-table" data-panel="100g" hidden><tbody>' + buildRows('100g') + '</tbody></table>' +
          '</div>'
        );
      }
    }

    // Footer links: USDA search link + Fix/update on Open Food Facts
    const links = [
      '<a class="ss-usda-link-secondary" href="' + esc(usdaSearchUrl(rawQuery)) + '" target="_blank" rel="noopener noreferrer">Search USDA FoodData Central ↗</a>'
    ];
    if (product && product.code) {
      links.push('<a class="ss-usda-link-secondary" href="https://us.openfoodfacts.org/product/' + encodeURIComponent(product.code) + '" target="_blank" rel="noopener noreferrer">Fix / update on Open Food Facts ↗</a>');
    }
    extras.push('<div class="ss-usda-footer-links">' + links.join(' · ') + '</div>');

    marker.innerHTML = extras.join('');
    container.appendChild(marker);

    marker.querySelectorAll('.ss-basis-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const basis = btn.dataset.basis;
        marker.querySelectorAll('.ss-basis-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
        marker.querySelectorAll('.ss-basis-table').forEach((tbl) => {
          tbl.hidden = tbl.dataset.panel !== basis;
        });
      });
    });
  }

  function installWrappers() {
    const prevFetchOff = window.ssFetchOff;
    window.ssFetchOff = async function (name, barcode) {
      // Strict USA-only lookup first
      let product = null;
      if (barcode) product = await fetchOffByBarcodeUS(barcode);
      if (!product && name) product = await searchOffStrictUS(name);
      if (product) {
        return { product, source: 'off-us', matchNote: 'Verified USA Open Food Facts match' };
      }
      if (typeof prevFetchOff === 'function') {
        try {
          const fallback = await prevFetchOff(name, barcode);
          if (fallback && fallback.product && isStrictUS(fallback.product)) {
            return fallback;
          }
        } catch (_) {}
      }
      return { product: null, source: 'none' };
    };

    const prevOpen = window.openProductInfo;
    if (typeof prevOpen === 'function') {
      window.openProductInfo = async function (name, barcode) {
        const result = prevOpen.apply(this, arguments);
        setTimeout(async () => {
          const body = document.getElementById('ss-off-body');
          if (!body) return;
          const offRes = await window.ssFetchOff(name, barcode);
          if (offRes && offRes.product) {
            appendUsdaLinkAndOffExtras(body, offRes.product, name);
          } else {
            const usda = await fetchUsdaFood(name || barcode);
            const html = renderUsdaHtml(usda, name || barcode);
            const existingUsda = body.querySelector('.ss-usda-card');
            if (existingUsda) existingUsda.outerHTML = html;
            else body.insertAdjacentHTML('beforeend', html);
          }
        }, 900);
        return result;
      };
    }

    // Inline #ss-off-nutrition-card observer for USDA link
    const inlineObserver = new MutationObserver(() => {
      const card = document.getElementById('ss-off-nutrition-card');
      if (!card || card.querySelector('.ss-usda-inline-link')) return;
      const titleEl = card.querySelector('.ss-off-inline-title');
      const q = titleEl ? titleEl.textContent.trim() : '';
      if (!q) return;
      const a = document.createElement('a');
      a.className = 'ss-usda-inline-link ss-usda-link-secondary';
      a.href = usdaSearchUrl(q);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Search USDA FoodData Central ↗';
      card.appendChild(a);
    });
    inlineObserver.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installWrappers);
  } else {
    installWrappers();
  }
})();
