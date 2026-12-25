(function () {
  'use strict';

  const BAR_ID = 'ss-results-filter-bar';
  const EMPTY_ID = 'ss-filter-empty';

  let currentSort = 'default';
  let currentFilter = 'all';
  let origCounter = 0;
  let observer = null;
  let isApplying = false;
  let timer = null;

  function parsePriceRange(card) {
    const target =
      card.querySelector(':scope > .ss-chain-toggle .ss-chain-summary') ||
      card.querySelector(':scope > .nearby-price .ss-price-summary') ||
      card.querySelector(':scope > .nearby-price') ||
      card.querySelector('.ss-chain-summary, .ss-price-summary, .nearby-price');
    if (!target) return { hasPrice: false, min: null, max: null };
    const text = (target.textContent || '').replace(/,/g, '');
    const nums = [];
    const re = /\$\s*(\d+(?:\.\d{1,2})?)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const n = parseFloat(m[1]);
      if (Number.isFinite(n) && n > 0) nums.push(n);
    }
    if (!nums.length) return { hasPrice: false, min: null, max: null };
    return {
      hasPrice: true,
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }

  function parseDistance(card, isOnline) {
    if (isOnline) return null;
    const text = card.textContent || '';
    const m = text.match(/(?:Closest\s*)?(\d+(?:\.\d+)?)\s*mi\b/i);
    if (!m) return null;
    const d = parseFloat(m[1]);
    return Number.isFinite(d) ? d : null;
  }

  function parseOptionCount(card) {
    const branchCount = card.querySelectorAll('.ss-chain-branches > .nearby-card').length;
    if (branchCount > 0) return branchCount;
    const optRows = card.querySelectorAll('.ss-option-row').length;
    if (optRows > 0) return optRows;
    const countEl = card.querySelector('.ss-chain-count');
    if (countEl) {
      const m = (countEl.textContent || '').match(/(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
    return 1;
  }

  function ensureOrigIndex(card) {
    if (!card.dataset.ssOrigIdx) {
      card.dataset.ssOrigIdx = String(origCounter++);
    }
    return parseInt(card.dataset.ssOrigIdx, 10);
  }

  function valueScore(price, dist, dir) {
    if (price == null && dist == null) return dir === 'asc' ? Infinity : -Infinity;
    const p = price != null ? price : (dir === 'asc' ? 999 : 0);
    const d = dist != null ? dist : (dir === 'asc' ? 50 : 0);
    return p + d * 0.6;
  }

  function matchesFilter(meta) {
    if (currentFilter === 'all') return true;
    if (currentFilter === 'priced') return meta.hasPrice;
    if (currentFilter === 'in-store') return !meta.isOnline;
    if (currentFilter === 'online') return meta.isOnline;
    if (currentFilter === 'under-5') return meta.hasPrice && meta.minPrice != null && meta.minPrice < 5;
    return true;
  }

  function compareMeta(a, b) {
    switch (currentSort) {
      case 'price-asc': {
        const av = a.hasPrice ? a.minPrice : Infinity;
        const bv = b.hasPrice ? b.minPrice : Infinity;
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'price-desc': {
        const av = a.hasPrice ? a.maxPrice : -Infinity;
        const bv = b.hasPrice ? b.maxPrice : -Infinity;
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'dist-asc': {
        const av = a.distance != null ? a.distance : Infinity;
        const bv = b.distance != null ? b.distance : Infinity;
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'dist-desc': {
        const av = a.distance != null ? a.distance : -Infinity;
        const bv = b.distance != null ? b.distance : -Infinity;
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'value-best': {
        const av = valueScore(a.hasPrice ? a.minPrice : null, a.distance, 'asc');
        const bv = valueScore(b.hasPrice ? b.minPrice : null, b.distance, 'asc');
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'value-high': {
        const av = valueScore(a.hasPrice ? a.maxPrice : null, a.distance, 'desc');
        const bv = valueScore(b.hasPrice ? b.maxPrice : null, b.distance, 'desc');
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'options-desc': {
        return b.options !== a.options ? b.options - a.options : a.origIdx - b.origIdx;
      }
      default:
        return a.origIdx - b.origIdx;
    }
  }

  function applySortAndFilter() {
    if (isApplying) return;
    const list = document.getElementById('nearby-list');
    if (!list) return;

    const onlineSection = document.getElementById('ss-online-section');
    const onlineList = document.getElementById('ss-online-list');
    const inStoreCards = Array.from(list.querySelectorAll(':scope > article.nearby-card'));
    const onlineCards = onlineList ? Array.from(onlineList.querySelectorAll(':scope > article.nearby-card')) : [];

    const bar = document.getElementById(BAR_ID);
    const totalCards = inStoreCards.length + onlineCards.length;
    if (bar) {
      bar.hidden = totalCards === 0;
    }
    if (totalCards === 0) return;

    isApplying = true;
    try {
      const storeMeta = inStoreCards.map((card) => {
        const p = parsePriceRange(card);
        return {
          card,
          isOnline: false,
          hasPrice: p.hasPrice,
          minPrice: p.min,
          maxPrice: p.max,
          distance: parseDistance(card, false),
          options: parseOptionCount(card),
          origIdx: ensureOrigIndex(card),
        };
      });

      const onlineMeta = onlineCards.map((card) => {
        const p = parsePriceRange(card);
        return {
          card,
          isOnline: true,
          hasPrice: p.hasPrice,
          minPrice: p.min,
          maxPrice: p.max,
          distance: null,
          options: parseOptionCount(card),
          origIdx: ensureOrigIndex(card),
        };
      });

      let visibleCount = 0;

      storeMeta.forEach((m) => {
        const show = matchesFilter(m);
        m.card.hidden = !show;
        if (show) visibleCount++;
      });

      onlineMeta.forEach((m) => {
        const show = matchesFilter(m);
        m.card.hidden = !show;
        if (show) visibleCount++;
      });

      storeMeta.sort(compareMeta);
      onlineMeta.sort(compareMeta);

      // Reorder inside #nearby-list
      if (currentSort === 'default') {
        const firstUnpriced = storeMeta.find((m) => !m.hasPrice);
        storeMeta.forEach((m) => list.appendChild(m.card));
        if (onlineSection) {
          if (firstUnpriced && firstUnpriced.card.parentNode === list) {
            list.insertBefore(onlineSection, firstUnpriced.card);
          } else {
            list.appendChild(onlineSection);
          }
        }
      } else {
        storeMeta.forEach((m) => list.appendChild(m.card));
        if (onlineSection) list.appendChild(onlineSection);
      }

      if (onlineList) {
        onlineMeta.forEach((m) => onlineList.appendChild(m.card));
      }

      if (onlineSection) {
        const anyOnlineVisible = onlineMeta.some((m) => !m.card.hidden);
        onlineSection.hidden = !anyOnlineVisible;
      }

      // Empty state message if filter hides everything
      let emptyEl = document.getElementById(EMPTY_ID);
      if (visibleCount === 0) {
        if (!emptyEl) {
          emptyEl = document.createElement('p');
          emptyEl.id = EMPTY_ID;
          emptyEl.className = 'ss-filter-empty';
          emptyEl.textContent = 'No results match this filter. Try switching back to "All".';
        }
        list.appendChild(emptyEl);
      } else if (emptyEl && emptyEl.parentNode) {
        emptyEl.remove();
      }
    } finally {
      isApplying = false;
    }
  }

  function scheduleApply() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(applySortAndFilter, 120);
  }

  function injectBar() {
    if (document.getElementById(BAR_ID)) return;
    const list = document.getElementById('nearby-list');
    if (!list || !list.parentNode) return;

    const bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.className = 'ss-filter-bar';
    bar.hidden = true;
    bar.setAttribute('aria-label', 'Sort and filter results');

    bar.innerHTML = `
      <div class="ss-sort-wrap">
        <label for="ss-sort-select" class="ss-sort-label">Sort</label>
        <select id="ss-sort-select" class="ss-sort-select">
          <option value="default">Best match</option>
          <option value="price-asc">Price: Lowest to highest</option>
          <option value="price-desc">Price: Highest to lowest</option>
          <option value="dist-asc">Distance: Closest first</option>
          <option value="dist-desc">Distance: Furthest first</option>
          <option value="value-best">Value: Cheapest nearby</option>
          <option value="value-high">Value: Priciest nearby</option>
          <option value="options-desc">Most options</option>
        </select>
      </div>
      <div class="ss-chip-row" role="group" aria-label="Quick filters">
        <button type="button" class="ss-chip is-active" data-filter="all">All</button>
        <button type="button" class="ss-chip" data-filter="priced">Priced only</button>
        <button type="button" class="ss-chip" data-filter="in-store">In-store only</button>
        <button type="button" class="ss-chip" data-filter="online">Online only</button>
        <button type="button" class="ss-chip" data-filter="under-5">Under $5</button>
      </div>
    `;

    list.parentNode.insertBefore(bar, list);

    const select = bar.querySelector('#ss-sort-select');
    select.addEventListener('change', () => {
      currentSort = select.value;
      applySortAndFilter();
    });

    bar.querySelectorAll('.ss-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.filter || 'all';
        bar.querySelectorAll('.ss-chip').forEach((b) => b.classList.toggle('is-active', b === btn));
        applySortAndFilter();
      });
    });

    observer = new MutationObserver(() => {
      if (!isApplying) scheduleApply();
    });
    observer.observe(list, { childList: true, subtree: true, characterData: true });

    applySortAndFilter();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectBar);
  } else {
    injectBar();
  }
})();
